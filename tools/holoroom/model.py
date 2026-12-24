"""The holo room's geometry (Blender, through the bpy module): a hall on an alpine terrace, a stepped
well in its floor with the projector table at the bottom, glass to the valley.

Metres, Z up, Y ahead (towards the glass), the viewer's feet at the origin. Every material's name is a
key of materials.py; every object says which light map it is baked into (its 'atlas': shell, detail,
or none).
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from materials import MATERIALS

TAU = math.tau
# The hall: half its width, its back and front walls, the ceiling; where the glass turns the corner.
HX, YB, YF, H, YS = 7.5, -4.6, 8.6, 4.8, 4.6
# The well: its centre ahead, its radius, its rings (radius, level), the table's radius and top.
CY, WELL_R = 3.5, 3.0
STEPS = [(3.0, 0.0), (2.45, -0.30), (1.95, -0.60)]
WELL_Z = -0.90
TABLE_R, TABLE_Z = 1.45, -0.50
BAY = 1.875

rnd = random.Random(5)
objs = []


def material(name):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        assert name in MATERIALS, name
    return m


def finish(bm, name, mats, atlas='shell', smooth=None, grain='z', uv=True, loc=None, rot=None):
    """A mesh object from bm. smooth: shade smooth below this angle (degrees). grain: the texture's down axis."""
    me = bpy.data.meshes.new(name)
    if isinstance(mats, str):
        mats = [mats]
    for m in mats:
        me.materials.append(material(m))
    if uv:
        box_uv(bm, mats, grain)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(smooth))
    o = bpy.data.objects.new(name, me)
    o['atlas'] = atlas
    M = Matrix.Identity(4)
    if rot:
        M = Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X')
    if loc:
        M = Matrix.Translation(loc) @ M
    me.transform(M)
    bpy.context.scene.collection.objects.link(o)
    objs.append(o)
    return o


def box_uv(bm, mats, grain):
    """World-size texture coordinates by the side each face looks to; the grain runs down the texture."""
    lay = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    g = {'x': 0, 'y': 1, 'z': 2}[grain]
    off = (rnd.random() * 7, rnd.random() * 7)
    for f in bm.faces:
        tw, th = MATERIALS[mats[min(f.material_index, len(mats) - 1)]].get('tile', (1, 1))
        n = f.normal if f.normal.length > 0.5 else Vector((0, 0, 1))
        k = max(range(3), key=lambda i: abs(n[i]))
        axes = [i for i in range(3) if i != k]
        v = g if g in axes else axes[1]
        u = axes[0] if axes[1] == v else axes[1]
        for l in f.loops:
            c = l.vert.co
            l[lay].uv = (c[u] / tw + off[0], c[v] / th + off[1])


def box(name, size, at, mat, atlas='shell', bevel=0.003, seg=1, grain='z', rot=None, smooth=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=seg, profile=0.5, affect='EDGES')
    return finish(bm, name, mat, atlas, smooth, grain, loc=at, rot=rot)


def boxes(name, items, mat, atlas='shell', bevel=0.003, grain='z'):
    """Many boxes as one object: items of (size, at)."""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    tw, th = MATERIALS[mat].get('tile', (1, 1))
    g = {'x': 0, 'y': 1, 'z': 2}[grain]
    for size, at in items:
        b2 = bmesh.new()
        bmesh.ops.create_cube(b2, size=1.0)
        bmesh.ops.scale(b2, vec=size, verts=b2.verts)
        if bevel:
            bmesh.ops.bevel(b2, geom=b2.edges[:], offset=min(bevel, min(size) * 0.4), segments=1, profile=0.5, affect='EDGES')
        b2.normal_update()
        off = (rnd.random() * 7, rnd.random() * 7)
        vs = {v: bm.verts.new(v.co + Vector(at)) for v in b2.verts}
        for f in b2.faces:
            nf = bm.faces.new([vs[v] for v in f.verts])
            k = max(range(3), key=lambda i: abs(f.normal[i]))
            axes = [i for i in range(3) if i != k]
            v = g if g in axes else axes[1]
            u = axes[0] if axes[1] == v else axes[1]
            for l in nf.loops:
                l[lay].uv = (l.vert.co[u] / tw + off[0], l.vert.co[v] / th + off[1])
        b2.free()
    return finish(bm, name, mat, atlas, uv=False)


def lathe(name, profile, mats, at=(0, 0, 0), seg=128, atlas='shell', smooth=35, close=False, a0=0.0, a1=TAU, matof=None, rot=None, up=False):
    """A profile of (r, z) turned round Z. matof(i): the material index of the ring from point i to i+1."""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    if isinstance(mats, str):
        mats = [mats]
    full = abs(a1 - a0 - TAU) < 1e-6
    n = seg if full else seg + 1
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))] * n)
        else:
            rings.append([bm.verts.new((r * math.cos(a0 + (a1 - a0) * k / seg), r * math.sin(a0 + (a1 - a0) * k / seg), z)) for k in range(n)])
    run = 0.0
    m = len(profile)
    for i in range(m if close else m - 1):
        j = (i + 1) % m
        (r0, z0), (r1, z1) = profile[i], profile[j]
        length = math.hypot(r1 - r0, z1 - z0)
        mi = matof(i) if matof else 0
        tw, th = MATERIALS[mats[mi]].get('tile', (1, 1))
        flat = abs(z1 - z0) < abs(r1 - r0)
        for k in range(seg):
            k1 = (k + 1) % n
            a, b, c, d = rings[i][k], rings[i][k1], rings[j][k1], rings[j][k]
            vs = [a, b, c, d]
            uvs = [(k, run), (k + 1, run), (k + 1, run + length), (k, run + length)]
            if a is b:
                vs, uvs = [a, c, d], [uvs[0], uvs[2], uvs[3]]
            elif c is d:
                vs, uvs = [a, b, c], uvs[:3]
            f = bm.faces.new(vs)
            f.material_index = mi
            rm = max(r0, r1, 0.02)
            for l, (uu, vv) in zip(f.loops, uvs):
                if flat:
                    l[lay].uv = (l.vert.co.x / tw, l.vert.co.y / th)
                else:
                    l[lay].uv = (uu / seg * (a1 - a0) * rm / tw, vv / th)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # An open shell has no outside of its own: a flat ring looks up, as does one asked to (the well). The app draws front faces only.
    zs = [z for _, z in profile]
    if (up or max(zs) - min(zs) < 0.003) and sum(f.normal.z * f.calc_area() for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return finish(bm, name, mats, atlas, smooth, uv=False, loc=at, rot=rot)


def tube(name, pts, r, mat, atlas='detail', seg=12, caps=True):
    """A round bar through pts."""
    bm = bmesh.new()
    pts = [Vector(p) for p in pts]
    rings = []
    up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        u = t.cross(up if abs(t.z) < 0.95 else Vector((1, 0, 0))).normalized()
        v = t.cross(u)
        rr = r[i] if isinstance(r, (list, tuple)) else r
        rings.append([bm.verts.new(p + (u * math.cos(TAU * k / seg) + v * math.sin(TAU * k / seg)) * rr) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, name, mat, atlas, 50)


def soft(name, size, at, mat, crown=0.12, atlas='detail', rot=None, cuts=2, inset=0.16):
    """A cushion: a rounded box, puffed a little."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    r = min(size) * 0.42
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=5, profile=0.55, affect='EDGES')
    big = [e for e in bm.edges if e.calc_length() > max(size) * 0.25]
    bmesh.ops.subdivide_edges(bm, edges=big, cuts=6, use_grid_fill=True)
    sx, sy, sz = (s / 2 for s in size)
    for v in bm.verts:
        u, w = v.co.x / sx, v.co.y / sy
        k = max(0, (1 - u * u)) * max(0, (1 - w * w))
        v.co.z += math.copysign(1, v.co.z) * crown * sz * k if abs(v.co.z) > sz * 0.5 else 0
    return finish(bm, name, mat, atlas, 80, loc=at, rot=rot)


def drop(o, *dirs):
    """Take away the faces that look one of these ways: never seen, they'd only take room in the light map."""
    if isinstance(o, str):
        o = bpy.data.objects[o]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    ds = [Vector(d) for d in dirs]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if any(f.normal.dot(d) > 0.99 for d in ds)], context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    return o


def quad(name, pts, mat, atlas=None):
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in pts])
    return finish(bm, name, mat, atlas or 'none')


def strip(name, a, b, w, normal, mat):
    """A lit strip from a to b, w wide, facing `normal`."""
    a, b, n = Vector(a), Vector(b), Vector(normal).normalized()
    s = (b - a).normalized().cross(n) * (w / 2)
    o = quad(name, [a - s, b - s, b + s, a + s], mat)
    if o.data.polygons[0].normal.dot(n) < 0:
        o.data.flip_normals()
    return o


# ---- the building -----------------------------------------------------------


def floor():
    bm = bmesh.new()
    x, y0, y1 = HX, YB, YF
    outer = [bm.verts.new(p) for p in ((-x, y0, 0), (x, y0, 0), (x, y1, 0), (-x, y1, 0))]
    n = 128
    inner = [bm.verts.new((WELL_R * math.cos(TAU * k / n), CY + WELL_R * math.sin(TAU * k / n), 0)) for k in range(n)]
    edges = [bm.edges.new((outer[i], outer[(i + 1) % 4])) for i in range(4)] + [bm.edges.new((inner[i], inner[(i + 1) % n])) for i in range(n)]
    bmesh.ops.triangle_fill(bm, edges=edges, use_beauty=True)
    for f in [f for f in bm.faces if (Vector((0, CY, 0)) - f.calc_center_median()).length < WELL_R * 0.98]:
        bm.faces.remove(f)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    finish(bm, 'floor', 'terrazzo')
    # Brass set into the terrazzo: bays with the mullions, a ring round the well.
    items = []
    for i in range(-3, 4):
        px = i * BAY
        if abs(px) < WELL_R + 0.18:
            d = math.sqrt((WELL_R + 0.18) ** 2 - px * px)
            items += [((0.004, CY - d - y0, 0.002), (px, (y0 + CY - d) / 2, 0.0004)), ((0.004, y1 - CY - d, 0.002), (px, (CY + d + y1) / 2, 0.0004))]
        else:
            items.append(((0.004, y1 - y0, 0.002), (px, (y0 + y1) / 2, 0.0004)))
    for py in (-1.7,):
        items.append(((2 * x, 0.004, 0.002), (0, py, 0.0004)))
    boxes('inlay', items, 'brass', 'none', 0)
    lathe('inlay-ring', [(WELL_R + 0.176, 0.0012), (WELL_R + 0.182, 0.0012)], 'brass', (0, CY, 0), 160, 'none')


def well():
    prof, mat = [], []
    lip = 0.045
    for i, (r, z) in enumerate(STEPS):
        below = STEPS[i + 1][1] if i + 1 < len(STEPS) else WELL_Z
        inner = STEPS[i + 1][0] if i + 1 < len(STEPS) else 0.0
        # Nosing, a shadow gap under it with the light in it, the riser, the next tread.
        prof += [(r, z), (r - 0.004, z - 0.004), (r - 0.004, z - lip), (r + 0.05, z - lip - 0.002), (r + 0.05, below)]
        lathe(f'glow-step-{i}', [(r + 0.012, z - lip - 0.004), (r + 0.030, z - lip - 0.004)], 'led', (0, CY, 0), 128, 'none')
        if i + 1 == len(STEPS):
            prof.append((0.0, below))
    n = len(prof)
    lathe('well', prof[:-1], ['basalt'], (0, CY, 0), 128, 'shell', 30, up=True)
    lathe('well-floor', [prof[-2], prof[-1]], ['carpet_dark'], (0, CY, 0.0), 128, 'shell', 30)


def table():
    z = WELL_Z
    lathe('table-foot', [(1.02, z), (1.02, z + 0.035), (0.98, z + 0.05), (0.90, z + 0.06), (0.88, z + 0.12), (0.98, z + 0.26), (1.30, z + 0.315), (1.44, z + 0.32), (1.475, z + 0.335), (1.48, z + 0.35), (1.48, z + 0.392), (1.470, z + 0.402), (1.415, z + 0.404), (1.410, z + 0.398)], 'bronze_dark', (0, CY, 0), 160, 'detail', 25)
    items = []
    bm = bmesh.new()
    for k in range(96):
        a = TAU * k / 96
        b2 = bmesh.new()
        bmesh.ops.create_cube(b2, size=1.0)
        bmesh.ops.scale(b2, vec=(0.055, 0.008, 0.20), verts=b2.verts)
        M = Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.965, 0, z + 0.165)) @ Matrix.Rotation(math.radians(24), 4, 'Y')
        vs = {v: bm.verts.new(M @ v.co) for v in b2.verts}
        for f in b2.faces:
            bm.faces.new([vs[v] for v in f.verts])
        b2.free()
    finish(bm, 'table-fins', 'bronze_dark', 'detail', loc=(0, CY, 0))
    lathe('table-glass', [(1.410, z + 0.399), (0.0, z + 0.399)], 'glass_black', (0, CY, 0), 160, 'none')
    lathe('table-ring', [(1.378, z + 0.4005), (1.390, z + 0.4005)], 'holo_line', (0, CY, 0), 160, 'none')
    lathe('table-ring-2', [(1.10, z + 0.4005), (1.103, z + 0.4005)], 'holo_line', (0, CY, 0), 160, 'none')
    lathe('table-under', [(1.36, z + 0.3165), (1.42, z + 0.3185)], 'holo_line', (0, CY, 0), 160, 'none')


def walls():
    t = 0.32
    # Left: walnut slats on a dark board, a shadow gap at the floor and a cove of light at the top.
    drop(box('wall-left', (t, YS - YB, H), (-HX - t / 2, (YS + YB) / 2, H / 2), 'plaster_dark', bevel=0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, -1, 0))
    items = []
    y = YB + 0.10
    while y < YS - 0.02:
        items.append(((0.050, 0.046, H - 0.42), (-HX + 0.025, y, 0.12 + (H - 0.42) / 2)))
        y += 0.074
    drop(boxes('slats', items, 'walnut', 'shell', 0.004), (-1, 0, 0))
    # A trough along the top, its light down over the slats and up on the boards.
    box('slat-cap', (0.02, YS - YB, 0.16), (-HX + 0.22, (YS + YB) / 2, H - 0.50), 'walnut', bevel=0.003, grain='y')
    strip('glow-left', (-HX + 0.17, YB + 0.05, H - 0.44), (-HX + 0.17, YS - 0.05, H - 0.44), 0.03, (-0.35, 0, -1), 'led_wash')
    strip('glow-left-up', (-HX + 0.17, YB + 0.05, H - 0.435), (-HX + 0.17, YS - 0.05, H - 0.435), 0.03, (0, 0, 1), 'led')
    box('skirt-left', (0.012, YS - YB, 0.10), (-HX + 0.006, (YS + YB) / 2, 0.05), 'bronze_dark', bevel=0.002)
    # Right: travertine, hung in courses with open joints; the fire set in it over a long hearth.
    fy0, fy1, fz0, fz1 = -0.55, 1.75, 0.62, 1.14
    for k, (a, b, z0, z1) in enumerate(((YB, fy0, 0, H), (fy1, YS, 0, H), (fy0, fy1, 0, fz0), (fy0, fy1, fz1, H))):
        drop(box(f'wall-right-{k}', (t, b - a, z1 - z0), (HX + t / 2 + 0.03, (a + b) / 2, (z0 + z1) / 2), 'plaster_dark', bevel=0), (1, 0, 0), (0, 0, 1), (0, 0, -1), (0, -1, 0), (-1, 0, 0))
        quad(f'wall-right-back-{k}', [(HX + 0.031, a, z0), (HX + 0.031, b, z0), (HX + 0.031, b, z1), (HX + 0.031, a, z1)], 'soot', 'none')
    box('stone-pelmet', (0.02, YS - YB, 0.16), (HX - 0.22, (YS + YB) / 2, H - 0.50), 'bronze_dark', 'detail', 0.002)
    strip('glow-right', (HX - 0.17, YB + 0.05, H - 0.44), (HX - 0.17, YS - 0.05, H - 0.44), 0.03, (0.35, 0, -1), 'led_wash')
    items = []
    zs = [0.0, 0.62, 1.14, 2.36, 3.58, H]
    for r, (z0, z1) in enumerate(zip(zs, zs[1:])):
        ys = [YB] + sorted({YB + (0.9 if r % 2 else 1.65) + 1.5 * k for k in range(8)})
        ys = [q for q in ys if q < YS - 0.3] + [YS]
        for a, b in zip(ys, ys[1:]):
            spans = [(a, b)]
            if r == 1:
                spans = [(a, min(b, fy0)), (max(a, fy1), b)]
            for a1, b1 in spans:
                if b1 - a1 > 0.02:
                    items.append(((0.03, b1 - a1 - 0.004, z1 - z0 - 0.004), (HX + 0.015, (a1 + b1) / 2, (z0 + z1) / 2)))
    drop(boxes('stone', items, 'travertine', 'shell', 0.002, grain='z'), (1, 0, 0))
    # (the fire's box: soot-black steel, its back, sides, top and floor)
    d = 0.42
    for nm, s, at in (
        ('fire-back', (0.02, fy1 - fy0, fz1 - fz0), (HX + d, (fy0 + fy1) / 2, (fz0 + fz1) / 2)),
        ('fire-top', (d, fy1 - fy0, 0.02), (HX + d / 2, (fy0 + fy1) / 2, fz1 + 0.01)),
        ('fire-floor', (d, fy1 - fy0, 0.02), (HX + d / 2, (fy0 + fy1) / 2, fz0 - 0.01)),
        ('fire-l', (d, 0.02, fz1 - fz0), (HX + d / 2, fy0 - 0.01, (fz0 + fz1) / 2)),
        ('fire-r', (d, 0.02, fz1 - fz0), (HX + d / 2, fy1 + 0.01, (fz0 + fz1) / 2)),
    ):
        box(nm, s, at, 'soot', bevel=0)
    boxes('fire-frame', [((0.05, fy1 - fy0 + 0.02, 0.012), (HX - 0.008, (fy0 + fy1) / 2, z)) for z in (fz0, fz1)] + [((0.05, 0.012, fz1 - fz0), (HX - 0.008, yy, (fz0 + fz1) / 2)) for yy in (fy0, fy1)], 'bronze_dark', 'detail', 0.001)
    stones = []
    for k in range(120):
        r = rnd.uniform(0.018, 0.040)
        stones.append((r, (HX + rnd.uniform(0.08, 0.36), rnd.uniform(fy0 + 0.05, fy1 - 0.05), fz0 + r * 0.6)))
    bm = bmesh.new()
    for r, at in stones:
        b2 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
        s = Vector((rnd.uniform(0.8, 1.3), rnd.uniform(0.8, 1.4), rnd.uniform(0.5, 0.8)))
        for v in b2['verts']:
            v.co = Vector((v.co.x * s.x, v.co.y * s.y, v.co.z * s.z)) + Vector(at)
    finish(bm, 'fire-stones', 'soot', 'detail', 80)
    quad('fire-bed', [(HX + 0.19, fy0 + 0.08, fz0 + 0.045), (HX + 0.27, fy0 + 0.08, fz0 + 0.045), (HX + 0.27, fy1 - 0.08, fz0 + 0.045), (HX + 0.19, fy1 - 0.08, fz0 + 0.045)], 'fire')
    # The flames light the bake as a low curtain; the app draws them.
    quad('fire-light', [(HX + 0.22, fy0 + 0.1, fz0 + 0.05), (HX + 0.22, fy1 - 0.1, fz0 + 0.05), (HX + 0.22, fy1 - 0.1, fz0 + 0.26), (HX + 0.22, fy0 + 0.1, fz0 + 0.26)], 'fire')
    box('hearth', (0.52, 6.4, 0.10), (HX - 0.26, 0.6, 0.36), 'basalt', bevel=0.004, grain='y')
    drop(box('hearth-foot', (0.30, 6.0, 0.31), (HX - 0.15, 0.6, 0.155), 'plaster_dark', bevel=0), (1, 0, 0), (0, 0, 1), (0, 0, -1))
    strip('glow-hearth', (HX - 0.40, -2.4, 0.306), (HX - 0.40, 3.6, 0.306), 0.018, (0, 0, -1), 'led')
    # Back: plaster, a walnut library in the middle, a door to its right.
    drop(box('wall-back', (2 * HX + 2 * t, t, H), (0, YB - t / 2, H / 2), 'plaster', bevel=0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0))


def library():
    x0, x1, z0, z1, d = -4.2, 2.4, 0.0, 3.36, 0.36
    y = YB
    nb = 6
    w = (x1 - x0) / nb
    ups = [((0.034, d, z1), (x0 + i * w, y + d / 2, z1 / 2)) for i in range(nb + 1)]
    drop(boxes('library-uprights', ups, 'walnut', 'shell', 0.002, 'z'), (0, -1, 0), (0, 0, -1))
    rows = [0.05, 0.52, 0.94, 1.36, 1.80, 2.28, 2.80, z1 - 0.017]
    sh = [((w - 0.034, d - 0.01, 0.030), (x0 + (i + 0.5) * w, y + d / 2, z)) for i in range(nb) for z in rows]
    drop(boxes('library-shelves', sh, 'walnut', 'shell', 0.002, 'x'), (0, -1, 0), (1, 0, 0), (-1, 0, 0))
    drop(boxes('library-lips', [((w - 0.036, 0.012, 0.016), (x0 + (i + 0.5) * w, y + d - 0.018, z - 0.022)) for i in range(nb) for z in rows[2:]], 'walnut', 'detail', 0.001, 'x'), (1, 0, 0), (-1, 0, 0), (0, 0, 1))
    drop(boxes('library-back', [((x1 - x0, 0.012, z1), ((x0 + x1) / 2, y + 0.006, z1 / 2))], 'walnut_dark', 'shell', 0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0))
    # Doors on the bottom row, light under the other shelves.
    boxes('library-doors', [((w - 0.040, 0.02, 0.44), (x0 + (i + 0.5) * w, y + d - 0.012, 0.285)) for i in range(nb)], 'walnut', 'shell', 0.002, 'z')
    boxes('library-pulls', [((0.10, 0.012, 0.010), (x0 + (i + 0.5) * w, y + d + 0.004, 0.47)) for i in range(nb)], 'brass', 'detail', 0.002)
    for i in range(nb):
        for z in rows[2:]:
            strip('glow-shelf', (x0 + i * w + 0.03, y + d - 0.05, z - 0.0165), (x0 + (i + 1) * w - 0.03, y + d - 0.05, z - 0.0165), 0.008, (0, 0, -1), 'led_shelf')
    # Books: upright runs, a few leaning or laid flat, gaps with things in them.
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')

    def book(cx, z, th, h, dep, lean=0.0, flat=False):
        c = rnd.randrange(64)
        u0, v0 = (c % 8) / 8, 1 - (c // 8 + 1) / 8
        e = 0.0025
        X, Y, Z = th / 2, dep / 2, h / 2
        M = Matrix.Translation((cx, y + 0.03 + Y + rnd.uniform(0, 0.02), z + (th / 2 if flat else Z))) @ Matrix.Rotation(lean, 4, 'Y')
        if flat:
            M = M @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        co = [Vector((sx * X, sy * Y, sz * Z)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        vs = [bm.verts.new(M @ p) for p in co]
        for ids, kind in (((2, 3, 7, 6), 's'), ((0, 1, 3, 2), 'c'), ((4, 6, 7, 5), 'c'), ((1, 5, 7, 3), 'p'), ((0, 2, 6, 4), 'p')):
            f = bm.faces.new([vs[k] for k in ids])
            f.material_index = 0 if kind != 'p' else 1
            uv = {'s': ((1, 0), (1, 1), (0, 1), (0, 0)), 'c': ((0.02, 0.05), (0.02, 0.1), (0.05, 0.1), (0.05, 0.05)), 'p': ((0, 0), (1, 0), (1, 1), (0, 1))}[kind]
            for l, (a, b) in zip(f.loops, uv):
                l[lay].uv = (u0 + (0.04 + 0.92 * a) / 8, v0 + (0.02 + 0.96 * b) / 8) if kind != 'p' else (a * 0.2, b * 0.2)

    gaps = []
    for i in range(nb):
        for r in range(1, len(rows) - 1):
            z = rows[r] + 0.0155
            top = rows[r + 1] - rows[r] - 0.05
            a, b = x0 + i * w + 0.03, x0 + (i + 1) * w - 0.03
            kind = rnd.random()
            if kind < 0.17:
                gaps.append(((a + b) / 2, z, top))
                continue
            stop = b if kind < 0.62 else a + (b - a) * rnd.uniform(0.45, 0.8)
            x = a
            base = rnd.uniform(0.62, 0.86) * top
            while True:
                th = rnd.uniform(0.014, 0.046)
                if x + th > stop:
                    break
                hh = min(top, base * rnd.uniform(0.82, 1.14))
                book(x + th / 2, z, th - 0.0006, hh, min(0.27, hh * 0.76))
                x += th
            if stop < b - 0.18:
                if rnd.random() < 0.5:
                    zz = z
                    for _ in range(rnd.randint(2, 4)):
                        th = rnd.uniform(0.02, 0.04)
                        book(b - 0.14, zz, th, rnd.uniform(0.20, 0.26), 0.18, flat=True)
                        zz += th
                else:
                    gaps.append((b - 0.12, z, top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(bm, 'books', ['books', 'paper'], 'detail', uv=False)
    for k, (cx, z, top) in enumerate(gaps):
        vase((cx, y + 0.17, z), min(0.30, top * rnd.uniform(0.55, 0.85)), k, 'detail')
    # The door.
    dx = 4.6
    box('door', (1.05, 0.045, 2.55), (dx, YB + 0.02, 1.275), 'walnut', bevel=0.003)
    boxes('door-frame', [((0.05, 0.09, 2.62), (dx - 0.555, YB + 0.03, 1.31)), ((0.05, 0.09, 2.62), (dx + 0.555, YB + 0.03, 1.31)), ((1.16, 0.09, 0.05), (dx, YB + 0.03, 2.60))], 'bronze_dark', 'detail', 0.002)
    tube('door-pull', [(dx - 0.42, YB + 0.075, 0.75), (dx - 0.42, YB + 0.095, 0.77), (dx - 0.42, YB + 0.095, 1.53), (dx - 0.42, YB + 0.075, 1.55)], 0.010, 'brass')


VASES = [
    [(0.0, 0), (0.42, 0), (0.62, 0.12), (0.78, 0.34), (0.74, 0.58), (0.48, 0.78), (0.24, 0.88), (0.22, 0.95), (0.29, 1.0), (0.24, 1.0), (0.17, 0.94)],
    [(0.0, 0), (0.50, 0), (0.56, 0.02), (0.56, 0.90), (0.50, 0.98), (0.44, 1.0), (0.40, 0.98), (0.40, 0.4)],
    [(0.0, 0), (0.30, 0), (0.34, 0.03), (0.70, 0.30), (0.98, 0.52), (1.06, 0.62), (1.02, 0.63), (0.92, 0.52), (0.55, 0.24), (0.0, 0.12)],
    [(0.0, 0), (0.36, 0), (0.52, 0.10), (0.56, 0.30), (0.40, 0.55), (0.17, 0.72), (0.13, 0.94), (0.18, 1.0), (0.14, 0.99), (0.09, 0.9)],
]


def vase(at, h, k, atlas='detail'):
    p = [(r * h * 0.5, z * h) for r, z in VASES[k % len(VASES)]]
    lathe(f'vase-{k}', p, ['ceramic', 'ceramic_dark', 'ceramic', 'brass'][k % 4] if k % 4 != 3 else 'ceramic_blue', at, 40, atlas, 60)


def ceiling():
    # Oak boards across, glulam beams along, both running out over the terrace.
    items = []
    y = YB
    while y < YF + 1.7:
        items.append(((2 * HX + 0.6, 0.196, 0.02), (0, y + 0.1, H + 0.01)))
        y += 0.2
    drop(boxes('boards', items, 'oak', 'shell', 0.005, 'x'), (0, 0, 1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0))
    items = [((0.16, YF + 1.75 - YB, 0.40), (i * BAY, (YB + YF + 1.75) / 2, H - 0.20)) for i in range(-3, 4)]
    items += [((0.10, YF + 1.75 - YB, 0.40), (s * (HX - 0.05), (YB + YF + 1.75) / 2, H - 0.20)) for s in (-1, 1)]
    drop(boxes('beams', items, 'oak_dark', 'shell', 0.006, 'y'), (0, 0, 1), (0, -1, 0))
    box('roof', (2 * HX + 1.4, YF + 1.9 - YB, 0.2), (0, (YB + YF + 1.9) / 2 - 0.1, H + 0.13), 'plaster_dark', 'none', 0)
    # The ring of light over the well.
    z, r = 3.55, 2.05
    lathe('ring', [(r, z), (r, z + 0.085), (r + 0.045, z + 0.085), (r + 0.045, z), (r + 0.041, z), (r + 0.041, z + 0.008), (r + 0.004, z + 0.008), (r + 0.004, z)], 'bronze_dark', (0, CY, 0), 192, 'detail', 25, close=True)
    lathe('glow-ring', [(r + 0.005, z + 0.007), (r + 0.040, z + 0.007)], 'ring_light', (0, CY, 0), 192, 'none')
    lathe('glow-ring-up', [(r + 0.040, z + 0.0855), (r + 0.005, z + 0.0855)], 'ring_up', (0, CY, 0), 192, 'none')
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        tube(f'ring-wire-{k}', [((r + 0.022) * math.cos(a), CY + (r + 0.022) * math.sin(a), z + 0.08), ((r + 0.022) * math.cos(a), CY + (r + 0.022) * math.sin(a), H)], 0.0016, 'bronze_dark', 'none', 6, False)


def glazing():
    m = 'bronze_dark'
    items = []
    n = round(2 * HX / BAY)
    for i in range(n + 1):
        items.append(((0.055, 0.13, H), (-HX + i * BAY, YF, H / 2)))
    items += [((2 * HX + 0.06, 0.13, 0.07), (0, YF, 0.035)), ((2 * HX + 0.06, 0.13, 0.10), (0, YF, H - 0.05))]
    for s in (-1, 1):
        for y in (YS + 0.03, YS + (YF - YS) / 2):
            items.append(((0.13, 0.055, H), (s * HX, y, H / 2)))
        items += [((0.13, YF - YS, 0.07), (s * HX, (YS + YF) / 2, 0.035)), ((0.13, YF - YS, 0.10), (s * HX, (YS + YF) / 2, H - 0.05))]
    boxes('mullions', items, m, 'detail', 0.003)
    bm = bmesh.new()
    g = 0.03
    for i in range(n):
        a, b = -HX + i * BAY + g, -HX + (i + 1) * BAY - g
        bm.faces.new([bm.verts.new(p) for p in ((a, YF, 0.07), (b, YF, 0.07), (b, YF, H - 0.10), (a, YF, H - 0.10))])
    for s in (-1, 1):
        for a, b in ((YS + 0.06, (YS + YF) / 2 - g), ((YS + YF) / 2 + g, YF - g)):
            bm.faces.new([bm.verts.new(p) for p in ((s * HX, a, 0.07), (s * HX, b, 0.07), (s * HX, b, H - 0.10), (s * HX, a, H - 0.10))])
    finish(bm, 'glass', 'glass', 'none')
    # The heating grille along the glass.
    boxes('grille-pit', [((2 * HX - 0.3, 0.20, 0.002), (0, YF - 0.24, 0.0012))], 'soot', 'detail', 0)
    boxes('grille', [((0.005, 0.19, 0.004), (-HX + 0.2 + k * 0.025, YF - 0.24, 0.003)) for k in range(int((2 * HX - 0.4) / 0.025))], 'bronze_dark', 'none', 0)


def terrace():
    # Stone paving round the glass, a long still pool beyond it, its far edge the end of the terrace.
    y1, y2, w = YF + 1.9, YF + 9.0, HX + 3.2
    items = []
    for i in range(-6, 6):
        items.append(((w / 6 - 0.006, y1 - YF - 0.07, 0.04), ((i + 0.5) * w / 6, (YF + 0.065 + y1) / 2, -0.035)))
    for s in (-1, 1):
        for k in range(4):
            items.append(((w - HX - 0.076, (YF + 0.06 - YS) / 4 - 0.006, 0.04), (s * (HX + 0.07 + w) / 2, YS + (k + 0.5) * (YF + 0.06 - YS) / 4, -0.035)))
    drop(boxes('paving', items, 'basalt', 'detail', 0.003, 'x'), (0, 0, -1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0))
    quad('water', [(-w, y1, -0.075), (w, y1, -0.075), (w, y2, -0.075), (-w, y2, -0.075)], 'water')
    box('pool-edge', (2 * w, 0.05, 0.10), (0, y1 - 0.0, -0.07), 'bronze_dark', 'detail', 0.004)
    strip('glow-pool', (-w, y1 + 0.027, -0.05), (w, y1 + 0.027, -0.05), 0.014, (0, 1, 0), 'led_out')
    box('pool-wall', (2 * w, 0.2, 0.6), (0, y2 + 0.1, -0.385), 'basalt', 'none', 0)


# ---- what is in it ------------------------------------------------------------


def tub_chair(at, turn):
    """A bouclé tub chair: a padded arc for the back, a round seat, a dark plinth."""
    bm = bmesh.new()
    n, m = 44, 20
    a0, a1 = math.radians(-28), math.radians(208)
    R, T, z0, z1 = 0.375, 0.085, 0.10, 0.70
    rings = []
    for i in range(n + 1):
        f = i / n
        a = a0 + (a1 - a0) * f
        # The arms are lower than the back, and round off at their ends.
        side = abs(f - 0.5) * 2
        top = z1 - 0.13 * (side ** 2.2)
        end = min(1.0, min(f, 1 - f) / 0.05)
        k = math.sqrt(max(0.0, 1 - (1 - end) ** 2))
        ring = []
        for j in range(m):
            b = TAU * j / m
            c, s = math.cos(b), math.sin(b)
            p = 2 / 3.6
            x = T * math.copysign(abs(c) ** p, c) * (0.25 + 0.75 * k)
            zc, zh = (z0 + top) / 2, (top - z0) / 2
            z = zc + zh * math.copysign(abs(s) ** p, s) * (0.80 + 0.20 * k)
            r = R + x + 0.03 * ((z - z0) / (z1 - z0))
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for p, q in zip(rings, rings[1:]):
        for j in range(m):
            bm.faces.new((p[j], q[j], q[(j + 1) % m], p[(j + 1) % m]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(bm, 'chair-back', 'boucle', 'detail', 75, loc=at, rot=(0, 0, turn))
    seat = [(0.0, 0.445), (0.14, 0.443), (0.24, 0.434), (0.305, 0.415), (0.335, 0.385), (0.342, 0.34), (0.335, 0.295), (0.31, 0.27), (0.31, 0.262), (0.345, 0.255), (0.355, 0.23), (0.355, 0.12), (0.34, 0.10), (0.0, 0.10)]
    c = Matrix.Rotation(turn, 4, 'Z') @ Vector((0, -0.045, 0))
    lathe('chair-seat', seat, 'boucle', (at[0] + c.x, at[1] + c.y, at[2]), 56, 'detail', 75)
    lathe('chair-foot', [(0.29, 0.10), (0.29, 0.012), (0.28, 0.0)], 'walnut_dark', at, 48, 'detail', 40)


def furniture():
    # By the fire: two chairs, a stone-topped table, a rug.
    lathe('rug', [(1.55, 0.0), (1.55, 0.010), (1.535, 0.016), (0.0, 0.016)], 'carpet', (5.05, 0.75, 0.001), 96, 'detail', 40)
    tub_chair((5.35, 1.72, 0.016), math.radians(158))
    tub_chair((5.20, -0.30, 0.016), math.radians(28))
    lathe('side-table', [(0.0, 0.0), (0.17, 0.0), (0.175, 0.012), (0.03, 0.022), (0.024, 0.06), (0.024, 0.44), (0.05, 0.462), (0.255, 0.462), (0.265, 0.468), (0.268, 0.480), (0.262, 0.490), (0.0, 0.490)], ['bronze_dark', 'travertine'], (5.62, 0.72, 0.016), 72, 'detail', 30, matof=lambda i: 1 if i >= 6 else 0)
    mug((5.70, 0.80, 0.506))
    pile((5.55, 0.63, 0.506), 0.35)
    # Left: a leather bench, a walnut sideboard under the framed print, a lamp on it.
    box('bench-frame', (0.52, 1.90, 0.045), (-5.05, 1.35, 0.30), 'walnut', 'detail', 0.006, grain='y')
    for sy in (-0.78, 0.78):
        for sx in (-0.20, 0.20):
            tube('bench-leg', [(-5.05 + sx, 1.35 + sy, 0.28), (-5.05 + sx * 1.12, 1.35 + sy * 1.04, 0.0)], 0.012, 'bronze_dark', seg=10)
    for k in range(3):
        soft('bench-pad', (0.53, 0.625, 0.105), (-5.05, 1.35 + (k - 1) * 0.632, 0.374), 'leather', 0.18)
    soft('bench-bolster', (0.40, 0.20, 0.15), (-5.03, 0.62, 0.495), 'linen_dark', 0.2)
    sy0, sy1 = -2.6, 0.2
    sx = -HX + 0.06 + 0.225
    box('sideboard', (0.45, sy1 - sy0, 0.50), (sx, (sy0 + sy1) / 2, 0.45), 'walnut', 'detail', 0.004, grain='y')
    boxes('sideboard-doors', [((0.018, (sy1 - sy0) / 4 - 0.006, 0.455), (sx + 0.232, sy0 + (k + 0.5) * (sy1 - sy0) / 4, 0.45)) for k in range(4)], 'walnut', 'detail', 0.002, 'y')
    boxes('sideboard-legs', [((0.03, 0.03, 0.20), (sx + a, b, 0.10)) for a in (-0.19, 0.19) for b in (sy0 + 0.08, sy1 - 0.08)], 'bronze_dark', 'detail', 0.002)
    px = -HX + 0.055
    box('print-frame', (0.028, 1.50, 1.50), (px + 0.014, -1.2, 1.78), 'walnut_dark', 'detail', 0.003, grain='y')
    o = quad('print', [(px + 0.0290, -1.2 + 0.72, 1.06), (px + 0.0290, -1.2 - 0.72, 1.06), (px + 0.0290, -1.2 - 0.72, 2.50), (px + 0.0290, -1.2 + 0.72, 2.50)], 'print', 'detail')
    lay = o.data.uv_layers['UVMap'].data
    for l, uv in zip(lay, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l.uv = uv
    if o.data.polygons[0].normal.x < 0:
        o.data.flip_normals()
    globe_lamp((sx, sy1 - 0.42, 0.70), 0.115)
    vase((sx + 0.02, sy0 + 0.36, 0.70), 0.42, 1)
    vase((sx - 0.02, sy0 + 0.62, 0.70), 0.26, 0)
    pile((sx, -0.95, 0.70), 0.1)
    floor_lamp((6.55, 2.75, 0))
    # By the glass: a telescope, two olive trees.
    telescope((-3.45, 7.35, 0), math.radians(24))
    tree((6.45, 7.35, 0), 2.35, 3)
    tree((-6.45, 7.45, 0), 2.75, 9)


def mug(at):
    lathe('mug', [(0.0, 0.0), (0.036, 0.0), (0.040, 0.004), (0.041, 0.088), (0.039, 0.091), (0.037, 0.088), (0.036, 0.012), (0.0, 0.012)], 'ceramic_dark', at, 32, 'detail', 50)
    pts = [(at[0] + 0.040 + 0.026 * math.sin(math.pi * k / 10), at[1], at[2] + 0.018 + 0.052 * k / 10) for k in range(11)]
    tube('mug-ear', pts, 0.0048, 'ceramic_dark', seg=8)


def pile(at, turn):
    z = 0.0
    for k in range(3):
        th = rnd.uniform(0.018, 0.034)
        a = turn + rnd.uniform(-0.2, 0.2)
        s = (rnd.uniform(0.16, 0.19), rnd.uniform(0.22, 0.27), th)
        box('pile-page', (s[0] - 0.008, s[1] - 0.008, th - 0.005), (at[0], at[1], at[2] + z + th / 2), 'paper', 'detail', 0, rot=(0, 0, a))
        for zz in (0.00125, th - 0.00125):
            box('pile-cover', (s[0], s[1], 0.0024), (at[0], at[1], at[2] + z + zz), ['cover_a', 'cover_b', 'cover_c'][k], 'detail', 0.0005, rot=(0, 0, a))
        z += th


def globe_lamp(at, r):
    x, y, z = at
    lathe('lamp-foot', [(0.0, 0.0), (0.075, 0.0), (0.077, 0.004), (0.077, 0.014), (0.012, 0.020), (0.010, 0.10), (0.030, 0.112), (0.032, 0.125)], 'brass', at, 40, 'detail', 40)
    p = [(r * math.sin(math.pi * k / 24), z * 0 + 0.125 + r - 0.012 - r * math.cos(math.pi * k / 24)) for k in range(2, 25)]
    lathe('lamp-globe', p, 'shade', at, 40, 'none', 60)


def floor_lamp(at):
    lathe('floor-lamp', [(0.0, 0.0), (0.145, 0.0), (0.148, 0.005), (0.148, 0.016), (0.012, 0.024), (0.009, 0.05), (0.009, 1.52)], 'bronze_dark', at, 48, 'detail', 40)
    lathe('floor-shade', [(0.175, 1.36), (0.150, 1.66)], 'shade_linen', at, 64, 'none', 60)


def telescope(at, turn):
    x, y, _ = at
    c = Vector((x, y, 1.32))
    for k in range(3):
        a = turn + TAU * k / 3 + 0.5
        foot = Vector((x + 0.44 * math.cos(a), y + 0.44 * math.sin(a), 0.0))
        top = Vector((x + 0.045 * math.cos(a), y + 0.045 * math.sin(a), 1.20))
        tube('scope-leg', [foot, foot.lerp(top, 0.55)], [0.009, 0.013], 'walnut', seg=10)
        tube('scope-leg-2', [foot.lerp(top, 0.5), top], [0.016, 0.017], 'walnut', seg=10)
        tube('scope-clamp', [foot.lerp(top, 0.51), foot.lerp(top, 0.555)], 0.021, 'brass', seg=16)
        tube('scope-tip', [foot, foot.lerp(top, 0.03)], 0.011, 'brass', seg=10)
    lathe('scope-head', [(0.0, 1.16), (0.050, 1.16), (0.055, 1.17), (0.055, 1.20), (0.030, 1.215), (0.022, 1.24), (0.022, 1.29), (0.0, 1.30)], 'brass', at, 32, 'detail', 40)
    d = Vector((math.sin(turn) * -1, math.cos(turn), 0.16)).normalized()
    p = lambda t: c + d * t
    tube('scope-tube', [p(-0.42), p(0.50)], 0.036, 'brass', seg=40)
    tube('scope-hood', [p(0.50), p(0.505), p(0.66), p(0.662)], [0.036, 0.044, 0.044, 0.040], 'brass', seg=40)
    tube('scope-eye', [p(-0.62), p(-0.60), p(-0.585), p(-0.58), p(-0.43)], [0.017, 0.022, 0.022, 0.015, 0.015], 'ceramic_dark', seg=24)
    tube('scope-band', [p(-0.05), p(0.05)], 0.0385, 'ceramic_dark', seg=40)
    tube('scope-finder', [p(-0.30) + Vector((0, 0, 0.062)), p(-0.02) + Vector((0, 0, 0.062))], 0.011, 'brass', seg=16)


def tree(at, h, seed):
    """An olive in a stone pot: a bent stem, forking twigs, narrow leaves (lit by the app, not baked)."""
    r = random.Random(seed)
    x, y, z = at
    lathe('pot', [(0.0, 0.0), (0.185, 0.0), (0.20, 0.012), (0.255, 0.44), (0.262, 0.47), (0.255, 0.48), (0.232, 0.48), (0.225, 0.42)], 'ceramic', at, 56, 'detail', 45)
    lathe('pot-soil', [(0.229, 0.43), (0.0, 0.445)], 'soil', at, 32, 'detail', 60)
    twigs = []

    def grow(p, d, length, rad, depth):
        pts, n = [p.copy()], 6
        for k in range(n):
            d = (d + Vector((r.gauss(0, 0.13), r.gauss(0, 0.13), 0.05 + r.gauss(0, 0.05)))).normalized()
            p = p + d * length / n
            pts.append(p.copy())
        tube('branch', pts, [rad * (1 - 0.45 * k / n) for k in range(n + 1)], 'bark', 'detail' if depth < 2 else 'none', 8 if depth < 2 else 5, depth == 0)
        if depth >= 2:
            twigs.append(pts)
        if depth < 3:
            for _ in range(3 if depth < 2 else 3):
                k = r.randint(3, n)
                a = r.uniform(0, TAU)
                side = Vector((math.cos(a), math.sin(a), r.uniform(0.1, 0.7))).normalized()
                grow(pts[k], (d * 0.55 + side * 0.8).normalized(), length * r.uniform(0.55, 0.75), rad * 0.52, depth + 1)

    grow(Vector((x, y, z + 0.43)), Vector((0.10, -0.05, 1)).normalized(), h * 0.42, 0.024, 0)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    for pts in twigs:
        for a, b in zip(pts, pts[1:]):
            for _ in range(4):
                p = a.lerp(b, r.random())
                t = (b - a).normalized()
                q = r.uniform(0, TAU)
                u = t.cross(Vector((0.3, 0.2, 1))).normalized()
                v = t.cross(u)
                d = (t * 0.7 + u * math.cos(q) + v * math.sin(q)).normalized()
                s = d.cross(Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1)))).normalized()
                L, W = r.uniform(0.040, 0.066), r.uniform(0.0055, 0.0085)
                nrm = d.cross(s)
                c = [p, p + d * L * 0.45 + s * W + nrm * 0.002, p + d * L, p + d * L * 0.45 - s * W + nrm * 0.002]
                f = bm.faces.new([bm.verts.new(k) for k in c])
                shade = r.random()
                for l, uv in zip(f.loops, ((0.5, 0), (1, 0.5), (0.5, 1), (0, 0.5))):
                    l[lay].uv = (uv[0] * 0.1 + shade * 0.9, uv[1])
    finish(bm, 'leaves', 'leaf', 'none', uv=False)


def build():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    objs.clear()
    floor()
    well()
    table()
    walls()
    library()
    ceiling()
    glazing()
    terrace()
    furniture()
    return objs
