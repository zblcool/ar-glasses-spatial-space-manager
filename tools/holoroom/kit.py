"""What the holo room's model is made with: boxes, turned shapes, tubes, cushions, lit strips.

Every material's name is a key of materials.py; every object says which light map it is baked into
(its 'atlas': shell, detail, or none). Round things bring their own light map charts, so they have one
seam and not one every few faces (bake.py unwraps what brings none).
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from scipy.interpolate import PchipInterpolator

from materials import MATERIALS

TAU = math.tau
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
    if atlas == 'none' and (l := me.uv_layers.get('Light')):
        me.uv_layers.remove(l)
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


def lathe(name, profile, mats, at=(0, 0, 0), seg=128, atlas='shell', smooth=35, close=False, a0=0.0, a1=TAU, matof=None, rot=None, up=False, unroll=False):
    """A profile of (r, z) turned round Z. matof(i): the material index of the ring from point i to i+1. unroll: a light map chart of its own, large as it is ('plan': laid flat as a ring, with no seam; the profile from the outside in)."""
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
    discs = []
    # Its own light map charts: unrolled in one piece, the seam at its back (away from the middle of the hall); a broad flat part as it is.
    wide = max(r for r, _ in profile)
    chart = bm.loops.layers.uv.new('Light') if atlas == 'detail' and (wide < 0.75 or unroll) else None
    if chart and full:
        a0 = math.atan2(at[1] - 2.0, at[0])
        a1 = a0 + TAU
        for ring in rings:
            for k, v in enumerate(ring[:1] if ring[0] is ring[-1] else ring):
                r = math.hypot(v.co.x, v.co.y)
                v.co.x, v.co.y = r * math.cos(a0 + TAU * k / seg), r * math.sin(a0 + TAU * k / seg)
    total = sum(math.dist(p, q) for p, q in zip(profile, profile[1:]))
    for i in range(m if close else m - 1):
        j = (i + 1) % m
        (r0, z0), (r1, z1) = profile[i], profile[j]
        length = math.hypot(r1 - r0, z1 - z0)
        mi = matof(i) if matof else 0
        tw, th = MATERIALS[mats[mi]].get('tile', (1, 1))
        flat = abs(z1 - z0) < abs(r1 - r0)
        disc = min(r0, r1) < 0.3 * wide and max(r0, r1) > 0.12 or discs and discs[-1] == i - 1 and abs(z1 - z0) < 0.35 * abs(r1 - r0)
        if disc:
            discs.append(i)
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
                if chart and unroll == 'plan':
                    a = a0 + TAU * uu / seg
                    l[chart].uv = ((profile[-1][0] + total - vv) * math.cos(a), (profile[-1][0] + total - vv) * math.sin(a))
                elif chart:
                    l[chart].uv = (l.vert.co.x - 9 * (1 + (i > m / 2)), l.vert.co.y) if disc else (uu / seg * TAU * wide, vv)
        run += length
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # An open shell has no outside of its own: a flat ring looks up, as does one asked to (the well). The app draws front faces only.
    zs = [z for _, z in profile]
    if (up or max(zs) - min(zs) < 0.003) and sum(f.normal.z * f.calc_area() for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return finish(bm, name, mats, atlas, smooth, uv=False, loc=at, rot=rot)


def turned(points, k=5):
    """A profile through these points, rounded: each pair of them parted into k."""
    p = np.array(points, float)
    t = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    q = np.linspace(0, 1, k + 1)[:-1]
    at = np.append((t[:-1, None] + np.diff(t)[:, None] * q[None]).ravel(), t[-1])
    r, z = PchipInterpolator(t, p[:, 0])(at), PchipInterpolator(t, p[:, 1])(at)
    return [(max(0.0, float(a)), float(b)) for a, b in zip(r, z)]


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


def sheet(name, grid, mat, atlas='detail', smooth=80, thick=0.0, flip=False):
    """A surface through a grid of points (rows of rows), textured and light mapped by its own length and
    breadth; `thick`: a second one that far behind it, looking the other way (the app draws front faces only)."""
    P = np.array(grid, float)
    n, m = P.shape[:2]
    across = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[n // 2], axis=0), axis=1))])
    down = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, m // 2], axis=0), axis=1))])
    bm = bmesh.new()
    lay, chart = bm.loops.layers.uv.new('UVMap'), bm.loops.layers.uv.new('Light')
    tw, th = MATERIALS[mat].get('tile', (1, 1))
    du, dv = np.gradient(P, axis=1), np.gradient(P, axis=0)
    N = np.cross(du, dv)
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    if flip:
        N = -N
    sides = [(P, False)] if not thick else [(P + N * thick / 2, False), (P - N * thick / 2, True)]
    keep = []
    for k, (Q, back) in enumerate(sides):
        vs = [[bm.verts.new(p) for p in row] for row in Q]
        keep.append(vs)
        for i in range(n - 1):
            for j in range(m - 1):
                ids = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
                if back != flip:
                    ids = ids[::-1]
                f = bm.faces.new([vs[a][b] for a, b in ids])
                for l, (a, b) in zip(f.loops, ids):
                    l[lay].uv = (across[b] / tw, down[a] / th)
                    l[chart].uv = (across[b] + 40 * k, down[a])
    if thick:
        # The hem all round.
        a, b = keep
        rim = [(i, 0) for i in range(n)] + [(n - 1, j) for j in range(1, m)] + [(i, m - 1) for i in range(n - 2, -1, -1)] + [(0, j) for j in range(m - 2, 0, -1)]
        for (i, j), (p, q) in zip(rim, rim[1:] + rim[:1]):
            ids = (a[i][j], a[p][q], b[p][q], b[i][j])
            f = bm.faces.new(ids[::-1] if flip else ids)
            for l in f.loops:
                l[lay].uv = (l.vert.co.y / tw, l.vert.co.z / th)
                # (Too thin for texels of its own: it takes the light at the sheet's edge.)
                e = (i, j) if l.vert in (a[i][j], b[i][j]) else (p, q)
                l[chart].uv = (across[e[1]], down[e[0]])
    return finish(bm, name, mat, atlas, smooth, uv=False)


def pillow(name, size, at, mat, rot, puff=0.5):
    """A scatter cushion: two square panels sewn at the rim, full in the middle, its corners drawn out."""
    w, h, d = size
    n = 17
    t = [math.sin((k / (n - 1) - 0.5) * math.pi) for k in range(n)]
    M = Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X')
    for side in (1, -1):
        rows = []
        for v in t:
            row = []
            for u in t:
                k = ((1 - u * u) * (1 - v * v)) ** puff
                pull = 1 - 0.07 * (1 - max(abs(u), abs(v)) ** 8 * min(abs(u), abs(v)) ** 2) * max(abs(u), abs(v)) ** 2
                crease = 0.006 * math.sin(u * 9 + v * 4) * k * (1 - k)
                row.append(M @ Vector((u * w / 2 * pull, side * (d / 2 * k + crease), v * h / 2 * pull)))
            rows.append(row)
        sheet(name, rows, mat, flip=side > 0)


def drape(name, size, at, mat, turn=0.0, cuts=(56, 34), over=(), frames=46, seed=1, thick=0.005):
    """A cloth let fall over the objects named in `over` (Blender's cloth solver), as it lies then."""
    w, h = size
    sc = bpy.context.scene
    r = random.Random(seed)
    n, m = cuts
    M = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    vs = [M @ Vector((w * (i / (n - 1) - 0.5), h * (j / (m - 1) - 0.5), 0.004 * r.random() + 0.012 * math.sin(i * 0.35) * math.sin(j * 0.5))) for i in range(n) for j in range(m)]
    fs = [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(n - 1) for j in range(m - 1)]
    me = bpy.data.meshes.new('cloth')
    me.from_pydata([tuple(v) for v in vs], [], fs)
    o = bpy.data.objects.new('cloth', me)
    sc.collection.objects.link(o)
    hit = []
    for q in over:
        c = q.copy()
        c.data = q.data.copy()
        sc.collection.objects.link(c)
        c.modifiers.new('hit', 'COLLISION')
        c.collision.thickness_outer = 0.006
        c.collision.cloth_friction = 18
        hit.append(c)
    k = o.modifiers.new('cloth', 'CLOTH')
    k.settings.quality = 8
    k.settings.mass = 0.35
    k.settings.tension_stiffness = k.settings.compression_stiffness = 25
    k.settings.shear_stiffness = 12
    k.settings.bending_stiffness = 0.35
    k.settings.air_damping = 2
    k.collision_settings.collision_quality = 4
    k.collision_settings.distance_min = 0.004
    k.collision_settings.use_self_collision = True
    k.collision_settings.self_distance_min = 0.004
    k.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    done = e.to_mesh()
    co = np.empty(len(done.vertices) * 3)
    done.vertices.foreach_get('co', co)
    e.to_mesh_clear()
    for q in [o, *hit]:
        bpy.data.objects.remove(q)
    sc.frame_set(1)
    return sheet(name, co.reshape(n, m, 3), mat, thick=thick)


def page(name, at, turn, w=0.17, h=0.24, thick=0.012):
    """An open book lying flat, its pages arching from the spine."""
    M = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    for s in (-1, 1):
        rows = []
        for j in range(5):
            row = []
            for i in range(13):
                t = i / 12
                z = thick * (1 - t * 0.55) * min(1.0, 0.25 + 3.2 * t) + 0.004 * math.sin(t * math.pi)
                row.append(M @ Vector((s * (0.002 + t * w), (j / 4 - 0.5) * h, z + 0.003)))
            rows.append(row)
        sheet(name, rows, 'paper', flip=s < 0)
        box(name + '-block', (w, h, thick * 0.55), M @ Vector((s * w / 2, 0, thick * 0.275 + 0.002)), 'paper', 'detail', 0, rot=(0, 0, turn))
    box(name + '-cover', (2 * w + 0.012, h + 0.008, 0.0024), M @ Vector((0, 0, 0.0012)), 'cover_a', 'detail', 0.0005, rot=(0, 0, turn))
