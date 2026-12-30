"""Blender materials and light for the holo room, from materials.py and textures.py's maps."""
import math
from pathlib import Path

import bpy
import numpy as np

from materials import MATERIALS

HERE = Path(__file__).resolve().parent
TEX = HERE / 'build/tex'


def image(path, colour):
    im = bpy.data.images.load(str(path), check_existing=True)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    return im


def world(sky, strength=1.0):
    """The graded panorama all round (exterior.py)."""
    w = bpy.data.worlds.get('sky') or bpy.data.worlds.new('sky')
    bpy.context.scene.world = w
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    nt.links.new(bg.outputs[0], out.inputs[0])
    if not sky:
        bg.inputs[0].default_value = (0, 0, 0, 1)
        return
    a = np.load(HERE / f'build/world-{sky}.npy')
    h, wd = a.shape[:2]
    im = bpy.data.images.new(f'world-{sky}', wd, h, float_buffer=True)
    im.colorspace_settings.name = 'Linear Rec.709'
    im.pixels.foreach_set(np.concatenate([a[::-1], np.ones((h, wd, 1), np.float32)], -1).ravel())
    im.update()
    env = nt.nodes.new('ShaderNodeTexEnvironment')
    env.image = im
    co = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    # The picture's middle ahead (+Y).
    mp.inputs['Rotation'].default_value = (0, 0, -math.pi / 2)
    nt.links.new(co.outputs['Generated'], mp.inputs[0])
    nt.links.new(mp.outputs[0], env.inputs[0])
    nt.links.new(env.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength


def materials(groups, bake=False):
    """groups: how strong each light group is. bake: no mirrors (metal as grey paint), so the maps hold plain diffuse light."""
    for m in bpy.data.materials:
        d = MATERIALS.get(m.name)
        if d is None:
            continue
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        if 'light' in d:
            e = nt.nodes.new('ShaderNodeEmission')
            e.inputs[0].default_value = (*d['light'], 1)
            e.inputs[1].default_value = d['power'] * groups.get(d['group'], 0)
            nt.links.new(e.outputs[0], out.inputs[0])
            continue
        if d.get('kind') == 'glass':
            tr = nt.nodes.new('ShaderNodeBsdfTransparent')
            tr.inputs[0].default_value = (0.90, 0.92, 0.91, 1)
            if bake:
                nt.links.new(tr.outputs[0], out.inputs[0])
                continue
            gl = nt.nodes.new('ShaderNodeBsdfGlossy')
            gl.inputs['Roughness'].default_value = 0.0
            fr = nt.nodes.new('ShaderNodeFresnel')
            fr.inputs[0].default_value = 1.5
            mx = nt.nodes.new('ShaderNodeMixShader')
            nt.links.new(fr.outputs[0], mx.inputs[0])
            nt.links.new(tr.outputs[0], mx.inputs[1])
            nt.links.new(gl.outputs[0], mx.inputs[2])
            nt.links.new(mx.outputs[0], out.inputs[0])
            continue
        b = nt.nodes.new('ShaderNodeBsdfPrincipled')
        nt.links.new(b.outputs[0], out.inputs[0])
        tint = (*d.get('tint', (1, 1, 1)), 1)
        metal = 0.0 if bake else d.get('metal', 0.0)
        b.inputs['Base Color'].default_value = tint
        b.inputs['Metallic'].default_value = metal
        b.inputs['Roughness'].default_value = d.get('rough', 1.0) if 'tex' not in d else 0.5
        t = d.get('tex')
        if not t:
            continue
        co = nt.nodes.new('ShaderNodeUVMap')
        co.uv_map = 'UVMap'

        def tex(kind, colour):
            n = nt.nodes.new('ShaderNodeTexImage')
            n.image = image(TEX / f'{t}_{kind}.png', colour)
            nt.links.new(co.outputs[0], n.inputs[0])
            return n

        a = tex('albedo', True)
        mul = nt.nodes.new('ShaderNodeVectorMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = tint[:3]
        nt.links.new(a.outputs[0], mul.inputs[0])
        nt.links.new(mul.outputs[0], b.inputs['Base Color'])
        if bake:
            continue
        o = tex('orm', False)
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(o.outputs[0], sep.inputs[0])
        ro = nt.nodes.new('ShaderNodeMath')
        ro.operation = 'MULTIPLY'
        ro.inputs[1].default_value = d.get('rough', 1.0)
        nt.links.new(sep.outputs[1], ro.inputs[0])
        nt.links.new(ro.outputs[0], b.inputs['Roughness'])
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.uv_map = 'UVMap'
        nm.inputs[0].default_value = d.get('normal', 1.0)
        nt.links.new(tex('normal', False).outputs[0], nm.inputs[1])
        nt.links.new(nm.outputs[0], b.inputs['Normal'])


def holo_light(power):
    """The projection's own light: a glowing cushion over the table, there for the bake only."""
    if power <= 0 or bpy.data.objects.get('holo-light'):
        return
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=12, location=(0, 3.5, 0.18))
    o = bpy.context.object
    o.name = 'holo-light'
    o.scale = (1.28, 1.28, 0.16)
    m = bpy.data.materials.new('holo-light')
    nt = m.node_tree
    nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission')
    e.inputs[0].default_value = (0.36, 0.86, 1.0, 1)
    e.inputs[1].default_value = power
    nt.links.new(e.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs[0])
    o.data.materials.append(m)
    o.visible_camera = o.visible_glossy = False


def setup(sky='dusk', sky_strength=1.0, lamps=1.0, holo=1.0, fire=1.0, bake=False):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 8
    s.cycles.diffuse_bounces = 6
    s.cycles.glossy_bounces = 3
    s.cycles.transparent_max_bounces = 8
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.cycles.sample_clamp_indirect = 6
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.render.use_persistent_data = True
    materials({'lamps': lamps, 'holo': holo, 'fire': fire}, bake)
    world(sky, sky_strength)
    holo_light(holo * 1.6)
