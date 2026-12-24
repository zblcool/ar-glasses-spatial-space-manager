"""Bakes the holo room: its light, by group, into light maps, and its geometry into a GLB.

  python tools/holoroom/bake.py [--samples=96] [--shell=2048] [--detail=2048] [--groups=dusk,day,lamps,holo] [--geometry | --reuse [--export]]

Writes tools/holoroom/build/light-<atlas>-<group>.npy (linear, as a white wall would look) and
app/assets/public/room/room.glb. pack.py makes the app's pictures of them.

--geometry: only the GLB, and build/room.blend with it. --reuse: bake that very room.blend, leaving the
GLB alone. The light map is laid out a little differently each time the model is built, so the GLB and
its light must come from the same build: after --geometry, bake with --reuse. --reuse --export: write the
GLB again from room.blend, for a change that touches nothing light-mapped.
"""
import sys
import time
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shade
from model import build

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'app/assets/public/room'
arg = lambda k, d: next((a.split('=', 1)[1] for a in sys.argv if a.startswith(f'--{k}=')), d)
SIZE = {'shell': int(arg('shell', 2048)), 'detail': int(arg('detail', 2048))}
SAMPLES = int(arg('samples', 96))
# What is on for each group: the sky, the lamps, the projection.
GROUPS = {'dusk': ('dusk', 0, 0), 'day': ('day', 0, 0), 'lamps': (None, 1, 0), 'holo': (None, 0, 1)}


# Texels a metre for each material, against the others in its atlas.
DENSITY = {'terrazzo': 1.5, 'basalt': 1.6, 'carpet_dark': 1.3, 'oak': 0.62, 'oak_dark': 0.62, 'plaster': 0.7, 'plaster_dark': 0.35, 'walnut_dark': 0.8, 'boucle': 1.8, 'leather': 1.6, 'carpet': 1.3,
           'ceramic': 1.5, 'books': 0.8, 'paper': 0.7, 'soot': 0.7, 'bark': 0.6}


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def unwrap(o, size):
    me = o.data
    lay = me.uv_layers.new(name='Light')
    me.uv_layers.active = lay
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    # Finer where light changes quickly near the eye, coarser overhead and behind.
    bpy.ops.object.mode_set(mode='OBJECT')
    lay = me.uv_layers['Light']
    k = np.array([DENSITY.get(m.name, 1.0) for m in me.materials], np.float32)
    uv = np.empty(len(me.loops) * 2, np.float32)
    lay.data.foreach_get('uv', uv)
    mi = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get('material_index', mi)
    n = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get('loop_total', n)
    lay.data.foreach_set('uv', (uv.reshape(-1, 2) * k[np.repeat(mi, n)][:, None]).ravel())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', scale=True, margin_method='ADD', margin=1.6 / size, shape_method=arg('pack', 'CONCAVE'))
    bpy.ops.object.mode_set(mode='OBJECT')
    lay = me.uv_layers['Light']
    uv = np.empty(len(me.loops) * 2, np.float32)
    lay.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    area = sum(p.area for p in me.polygons)
    a = 0.0
    for p in me.polygons:
        q = uv[p.loop_start:p.loop_start + p.loop_total]
        x, y = q[:, 0], q[:, 1]
        a += abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
    print(f'{o.name}: {len(me.polygons)} faces, {area:.0f} m2, map {a * 100:.0f} % full, {(a / area) ** 0.5 * size:.0f} texels a metre, uv {uv.min():.3f}..{uv.max():.3f}')


def bake(o, size, name):
    im = bpy.data.images.new(name, size, size, float_buffer=True, alpha=True)
    im.colorspace_settings.name = 'Non-Color'
    im.generated_color = (0, 0, 0, 0)
    for m in o.data.materials:
        nt = m.node_tree
        n = nt.nodes.get('target') or nt.nodes.new('ShaderNodeTexImage')
        n.name = 'target'
        n.image = im
        nt.nodes.active = n
    o.data.uv_layers.active = o.data.uv_layers['Light']
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    s = bpy.context.scene
    s.cycles.samples = SAMPLES
    b = s.render.bake
    b.use_pass_direct = b.use_pass_indirect = True
    b.use_pass_color = False
    b.margin = 0
    b.use_clear = True
    t = time.time()
    bpy.ops.object.bake(type='DIFFUSE', uv_layer='Light')
    a = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(size, size, 4)[::-1]
    np.save(HERE / f'build/light-{name}.npy', a.astype(np.float32))
    bpy.data.images.remove(im)
    print(f'baked {name}: {time.time() - t:.0f} s, mean {a[..., :3][a[..., 3] > 0.5].mean():.3f}', flush=True)


def prepare():
    """The atlases, unwrapped; the GLB. Packing isn't the same twice, so what the GLB was written with is kept (room.blend) for every bake after."""
    objs = build()
    shade.setup(sky=None, bake=True)
    if o := bpy.data.objects.get('holo-light'):
        bpy.data.objects.remove(o)
    atlases = {}
    lists = {k: [o for o in objs if o['atlas'] == k] for k in ('shell', 'detail')}
    for k, l in lists.items():
        t = time.time()
        atlases[k] = join(l, k)
        unwrap(atlases[k], SIZE[k])
        print(f'  unwrapped in {time.time() - t:.0f} s')
    rest = [o for o in bpy.data.objects if o.type == 'MESH' and o not in atlases.values()]
    bpy.ops.object.select_all(action='DESELECT')
    OUT.mkdir(parents=True, exist_ok=True)
    # The lights that are only there for the bake stay behind.
    keep = [o for o in rest if not o.name.startswith(('fire-light', 'roof', 'pool-wall', 'wall-right-back'))]  # (behind() stands in for the last two)
    # What isn't light mapped goes in one mesh: a draw for each material.
    rest = join(keep, 'rest')
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'build/room.blend'), compress=True)


def behind():
    """What one sees in the open joints of the stone and between the ceiling's boards: black, not the sky behind the
    hall. (The walls and the roof themselves are there for the bake only.)"""
    out = []
    for o in [o for o in bpy.data.objects if o.name.startswith('wall-right-back')]:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        c.data.flip_normals()
        out.append(c)
    r = bpy.data.objects['roof'].bound_box
    (x0, y0, z), (x1, y1, _) = r[0], r[6]
    me = bpy.data.meshes.new('roof-under')
    me.from_pydata([(x0, y0, z), (x0, y1, z), (x1, y1, z), (x1, y0, z)], [], [(0, 1, 2, 3)])
    me.uv_layers.new(name='UVMap')
    me.materials.append(bpy.data.materials['soot'])
    c = bpy.data.objects.new('roof-under', me)
    bpy.context.scene.collection.objects.link(c)
    return [*out, c]


def export():
    """The GLB of what is open: room.blend, or what prepare() has just made."""
    extra = join(behind(), 'behind')
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*(bpy.data.objects[k] for k in ('shell', 'detail', 'rest')), extra]:
        o.select_set(True)
        for l in o.data.uv_layers:
            if l.name == 'UVMap':
                l.active_render = True
    bpy.ops.export_scene.gltf(filepath=str(OUT / 'room.glb'), export_format='GLB', use_selection=True, export_materials='VIEWPORT', export_yup=True, export_apply=False, export_tangents=False, export_animations=False, export_attributes=False)
    print('room.glb', (OUT / 'room.glb').stat().st_size // 1024, 'kB')
    bpy.data.objects.remove(extra)


def main():
    if '--reuse' in sys.argv:
        bpy.ops.wm.open_mainfile(filepath=str(HERE / 'build/room.blend'))
    else:
        prepare()
    if '--reuse' not in sys.argv or '--export' in sys.argv:
        export()
    if '--geometry' in sys.argv or '--export' in sys.argv:
        return
    atlases = {k: bpy.data.objects[k] for k in ('shell', 'detail')}
    for g in arg('groups', 'dusk,day,lamps,holo').split(','):
        sky, lamps, holo = GROUPS[g]
        shade.setup(sky=sky, lamps=lamps, holo=holo, bake=True)
        for k, o in atlases.items():
            bake(o, SIZE[k], f'{k}-{g}')
        if o := bpy.data.objects.get('holo-light'):
            bpy.data.objects.remove(o)


main()
