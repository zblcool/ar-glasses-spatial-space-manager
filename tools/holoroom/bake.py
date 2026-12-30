"""Bakes the holo room: its light, by group, into light maps, and its geometry into a GLB.

  python tools/holoroom/bake.py [--samples=96] [--shell=2048] [--detail=2048] [--groups=dusk,day,lamps,fire,holo] [--geometry | --reuse [--export]]

Writes tools/holoroom/build/light-<atlas>-<group>.npy (linear, as a white wall would look),
build/plants-<group>.json (the light round each plant) and app/assets/public/room/room.glb. pack.py makes
the app's pictures of them.

--geometry: only the GLB, and build/room.blend with it. --reuse: bake that very room.blend, leaving the
GLB alone. The light map is laid out a little differently each time the model is built, so the GLB and
its light must come from the same build: after --geometry, bake with --reuse. --reuse --export: write the
GLB again from room.blend, for a change that touches nothing light-mapped.
"""
import json
import struct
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
# What is on for each group: the sky, the lamps, the fire, the projection.
GROUPS = {'dusk': ('dusk', 0, 0, 0), 'day': ('day', 0, 0, 0), 'lamps': (None, 1, 0, 0), 'fire': (None, 0, 1, 0), 'holo': (None, 0, 0, 1)}


# Texels a metre for each material, against the others in its atlas.
DENSITY = {'terrazzo': 1.5, 'basalt': 1.6, 'carpet_dark': 1.3, 'oak': 0.62, 'oak_dark': 0.62, 'plaster': 0.7, 'plaster_dark': 0.35, 'walnut_dark': 0.8, 'boucle': 1.8, 'leather': 1.6, 'carpet': 1.3,
           'ceramic': 1.7, 'ceramic_dark': 1.3, 'ceramic_blue': 1.5, 'paving': 0.55, 'soil': 0.4, 'voile': 0.6, 'wool': 1.4, 'wool_blue': 1.5, 'carpet_edge': 1.3, 'coffee': 0.5, 'books': 0.8, 'paper': 0.7, 'soot': 0.7, 'bark': 0.6}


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
    if not me.uv_layers.get('Light'):
        # (A new layer starts as a copy of the last one.)
        me.uv_layers.new(name='Light').data.foreach_set('uv', np.zeros(len(me.loops) * 2, np.float32))
    me.uv_layers.active = me.uv_layers['Light']
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    # What brings charts of its own (kit.py) keeps them.
    charts = me.uv_layers['Light'].data
    for p in me.polygons:
        a = charts[p.loop_start].uv
        p.select = all((charts[i].uv - a).length < 1e-9 for i in p.loop_indices)
    print(f'{o.name}: {sum(not p.select for p in me.polygons)} faces with charts of their own')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.mesh.select_all(action='SELECT')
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
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', scale=True, margin_method='ADD', margin=2.2 / size, shape_method=arg('pack', 'CONCAVE'))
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


def balls(name):
    """The light round each plant, on a white ball where it stands, the plants themselves away: for each channel, its
    mean and which way it comes from (light = a + b . normal; the app's frame). """
    plants = [o for o in bpy.data.objects if o.name.startswith('plant-')]
    out, made = {}, []
    white = bpy.data.materials.get('white') or bpy.data.materials.new('white')
    for o in plants:
        o.hide_render = True
        x, y, z, r = o['ball']
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=r, location=(x, y, z))
        b = bpy.context.object
        b.data.shade_smooth()
        b.data.materials.append(white)
        b.data.color_attributes.new('light', 'FLOAT_COLOR', 'POINT')
        b.data.color_attributes.active_color_index = 0
        b.visible_diffuse = b.visible_shadow = False
        made.append((o.name[6:], b))
    s = bpy.context.scene
    s.cycles.samples = 256
    b_ = s.render.bake
    b_.use_pass_direct = b_.use_pass_indirect = True
    b_.use_pass_color = False
    b_.use_clear = True
    b_.target = 'VERTEX_COLORS'
    for k, b in made:
        bpy.ops.object.select_all(action='DESELECT')
        b.select_set(True)
        bpy.context.view_layer.objects.active = b
        bpy.ops.object.bake(type='DIFFUSE')
        n = len(b.data.vertices)
        c, v = np.empty(n * 4, np.float32), np.empty(n * 3, np.float32)
        b.data.color_attributes['light'].data.foreach_get('color', c)
        b.data.vertices.foreach_get('co', v)
        N = v.reshape(-1, 3)
        N = N / np.linalg.norm(N, axis=1, keepdims=True)
        A = np.concatenate([np.ones((n, 1)), N[:, [0]], N[:, [2]], -N[:, [1]]], 1)
        out[k] = np.linalg.lstsq(A, c.reshape(-1, 4)[:, :3], rcond=None)[0].round(6).tolist()
    b_.target = 'IMAGE_TEXTURES'
    for _, b in made:
        bpy.data.objects.remove(b)
    for o in plants:
        o.hide_render = False
    (HERE / f'build/plants-{name}.json').write_text(json.dumps(out))
    print(f'plants, {name}:', {k: round(sum(v[0]) / 3, 4) for k, v in out.items()}, flush=True)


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
    rest = [o for o in bpy.data.objects if o.type == 'MESH' and o not in atlases.values() and not o.name.startswith('plant-')]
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


def squeeze(path):
    """The GLB with its numbers in fewer bits (KHR_mesh_quantization): where a point is to a 65535th of its mesh, which way it
    looks to a 127th; texture coordinates as they were, but for the light map's (a 65535th of the map)."""
    b = path.read_bytes()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    raw = b[28 + n:]
    out, views, accs = bytearray(), [], []
    size = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}
    wide = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}

    def read(k):
        a = j['accessors'][k]
        v = j['bufferViews'][a['bufferView']]
        t = size[a['componentType']]
        return np.frombuffer(raw, t, a['count'] * wide[a['type']], v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, wide[a['type']])

    def put(a, kind, norm=False, target=34962, **more):
        code = {'uint16': 5123, 'int8': 5120, 'float32': 5126, 'uint32': 5125}[a.dtype.name]
        raw_ = a.tobytes()
        while len(out) % 4:
            out.append(0)
        views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw_), 'target': target} | ({'byteStride': a.strides[0]} if target == 34962 else {}))
        out.extend(raw_)
        accs.append({'bufferView': len(views) - 1, 'componentType': code, 'count': len(a), 'type': kind} | ({'normalized': True} if norm else {}) | more)
        return len(accs) - 1

    pad = lambda a: np.concatenate([a, np.zeros((len(a), 1), a.dtype)], 1)
    for node in j['nodes']:
        m = j['meshes'][node['mesh']]
        assert not {'matrix', 'translation', 'rotation', 'scale'} & set(node), node['name']
        ps = [read(p['attributes']['POSITION']) for p in m['primitives']]
        lo = np.min([p.min(0) for p in ps], 0)
        s = float(max(np.max([p.max(0) for p in ps], 0) - lo))
        for p, pos in zip(m['primitives'], ps):
            q = np.round((pos - lo) / s * 65535).astype(np.uint16)
            at = {'POSITION': put(pad(q), 'VEC3', True, min=q.min(0).tolist(), max=q.max(0).tolist()), 'NORMAL': put(pad(np.round(read(p['attributes']['NORMAL']) * 127).astype(np.int8)), 'VEC3', True), 'TEXCOORD_0': put(read(p['attributes']['TEXCOORD_0']), 'VEC2')}
            if 'TEXCOORD_1' in p['attributes']:
                at['TEXCOORD_1'] = put(np.round(np.clip(read(p['attributes']['TEXCOORD_1']), 0, 1) * 65535).astype(np.uint16), 'VEC2', True)
            i = read(p['indices'])
            p['attributes'], p['indices'] = at, put(i.astype(np.uint16 if i.max() < 65535 else np.uint32), 'SCALAR', target=34963)
        node['translation'], node['scale'] = lo.tolist(), [s, s, s]
    j['bufferViews'], j['accessors'], j['buffers'] = views, accs, [{'byteLength': len(out)}]
    for k in ('extensionsUsed', 'extensionsRequired'):
        j[k] = [*j.get(k, []), 'KHR_mesh_quantization']
    t = json.dumps(j, separators=(',', ':')).encode()
    t += b' ' * (-len(t) % 4)
    out += bytes(-len(out) % 4)
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(out)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(out), 0x004E4942) + bytes(out))


def export():
    """The GLB of what is open: room.blend, or what prepare() has just made."""
    extra = join(behind(), 'behind')
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*(o for o in bpy.data.objects if o.name in ('shell', 'detail', 'rest') or o.name.startswith('plant-')), extra]:
        o.select_set(True)
        for l in o.data.uv_layers:
            if l.name == 'UVMap':
                l.active_render = True
    bpy.ops.export_scene.gltf(filepath=str(OUT / 'room.glb'), export_format='GLB', use_selection=True, export_materials='VIEWPORT', export_yup=True, export_apply=False, export_tangents=False, export_animations=False, export_attributes=False)
    squeeze(OUT / 'room.glb')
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
    for g in arg('groups', 'dusk,day,lamps,fire,holo').split(','):
        sky, lamps, fire, holo = GROUPS[g]
        shade.setup(sky=sky, lamps=lamps, fire=fire, holo=holo, bake=True)
        balls(g)
        for k, o in atlases.items():
            bake(o, SIZE[k], f'{k}-{g}')
        if o := bpy.data.objects.get('holo-light'):
            bpy.data.objects.remove(o)


main()
