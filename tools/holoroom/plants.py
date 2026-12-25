"""The holo room's plants: trees grown by space colonisation (twigs reach for points strewn in the
crown), a fiddle-leaf fig, sprays in vases, and the planting on the terrace.

They are not light mapped. Every plant is an object of its own, named plant-<name>, with the light where
it stands measured by bake.py (on a ball in its middle: its 'ball') and mixed by the app. A leaf's
texture coordinates say what sort of leaf it is: small ones (tint 0..1, how open to the light 0..1);
large ones (tint step + across, openness step + along), 8 steps each.
"""
import math
import random

import bmesh
import numpy as np
from mathutils import Vector
from scipy.spatial import cKDTree

import kit
from kit import TAU, lathe, turned


def grow(r, trunk, crown, step=0.05, reach=0.55, near=0.09, lift=0.04, limit=260, wander=0.28):
    """Nodes (point, parent) of a tree: from the trunk's points towards the crown's, each taken off as a twig gets near."""
    pts = [Vector(p) for p in trunk]
    parent = [-1] + list(range(len(trunk) - 1))
    A = np.array(crown)
    kids = {}
    for _ in range(limit):
        if len(A) < 4:
            break
        T = cKDTree(np.array(pts))
        d, i = T.query(A)
        A, d, i = A[d > near], d[d > near], i[d > near]
        ok = d < reach
        if not ok.any():
            # Out of reach of them all: the nearest node sets out for them.
            ok = d <= d.min() + 0.05 if len(d) else ok
        pull = {}
        for a, k in zip(A[ok], i[ok]):
            v = Vector(a) - pts[k]
            pull[k] = pull.get(k, Vector()) + v.normalized()
        new = 0
        for k, v in pull.items():
            w = v.normalized() + Vector((r.gauss(0, wander), r.gauss(0, wander), r.gauss(0, wander) + lift))
            if parent[k] >= 0:
                w += (pts[k] - pts[parent[k]]).normalized() * 0.35
            p = pts[k] + w.normalized() * step
            if any((pts[c] - p).length < step * 0.45 for c in kids.get(k, ())):
                continue
            kids.setdefault(k, []).append(len(pts))
            pts.append(p)
            parent.append(k)
            new += 1
        if not new:
            break
    return pts, parent


def girth(parent, tip, power):
    """Each node's radius: what the twigs above it add up to."""
    n = len(parent)
    a = np.zeros(n)
    kid = np.zeros(n, int)
    for k in parent:
        if k >= 0:
            kid[k] += 1
    for k in range(n - 1, -1, -1):
        if kid[k] == 0:
            a[k] = tip ** power
        if parent[k] >= 0:
            a[parent[k]] += a[k]
    return a ** (1 / power)


def limbs(pts, parent, rad):
    """The tree as runs of nodes, each from its fork out along the thickest child."""
    kids = {}
    for k, p in enumerate(parent):
        if p >= 0:
            kids.setdefault(p, []).append(k)
    out, todo = [], [(-1, 0)]
    while todo:
        frm, k = todo.pop()
        run = [k] if frm < 0 else [frm, k]
        while kids.get(k):
            c = sorted(kids[k], key=lambda q: -rad[q])
            todo += [(k, q) for q in c[1:]]
            k = c[0]
            run.append(k)
        out.append(run)
    return out


def bar(bm, lay, pts, radii, seg):
    """A round bar into bm; its texture coordinates as a small leaf's (an even tint, open to the light)."""
    rings = []
    u = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        u = (u - t * u.dot(t)).normalized() if u and (u - t * u.dot(t)).length > 1e-3 else t.orthogonal().normalized()
        v = t.cross(u)
        rings.append([bm.verts.new(p + (u * math.cos(TAU * k / seg) + v * math.sin(TAU * k / seg)) * radii[i]) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            f = bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
            f.material_index = 1
            f.smooth = True
            for l in f.loops:
                l[lay].uv = (0.5, 0.8)


def leaf(bm, lay, p, d, up, L, W, shade, open_, droop=0.25):
    """A small leaf, four triangles, bending over along its length."""
    s = d.cross(up)
    s = s.normalized() if s.length > 1e-3 else d.orthogonal().normalized()
    n = s.cross(d)
    at = lambda t, w: bm.verts.new(p + d * (L * t) + s * (W * w) - n * (droop * L * t * t))
    a, b, c, e, f, g = at(0, 0), at(0.33, -0.92), at(0.33, 0.92), at(0.70, -0.78), at(0.70, 0.78), at(1, 0)
    for ids in ((a, c, b), (b, c, f, e), (e, f, g)):
        q = bm.faces.new(ids)
        q.smooth = True
        for l in q.loops:
            l[lay].uv = (shade, open_)


def plant(name, bm, mats, ball):
    """Finish a plant: its object, and where to measure its light (x, y, z, radius)."""
    o = kit.finish(bm, f'plant-{name}', mats, 'none', uv=False)
    o['ball'] = ball
    return o


def inside(r, balls, n):
    """n points in a crown made of balls (centre, radii), more of them towards its skin."""
    out = []
    while len(out) < n:
        c, s = r.choice(balls)
        v = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized() * r.random() ** 0.42
        out.append((c[0] + v.x * s[0], c[1] + v.y * s[1], c[2] + v.z * s[2]))
    return out


def openness(p, balls):
    """0 in the heart of the crown, 1 at its skin."""
    m = 1.0
    for c, s in balls:
        m = min(m, math.sqrt(sum(((p[i] - c[i]) / s[i]) ** 2 for i in range(3))))
    return m


def olive(name, at, h, seed, spread=0.68):
    """An olive in a stone pot: a leaning trunk that forks low, a loose, full crown of narrow leaves."""
    r = random.Random(seed)
    x, y, z = at
    pot = [(0.0, 0.0), (0.175, 0.0), (0.205, 0.02), (0.262, 0.42), (0.272, 0.47), (0.268, 0.486), (0.252, 0.49), (0.238, 0.482), (0.232, 0.43)]
    lathe('pot', [pot[0], *turned(pot[1:], 3)], 'ceramic', at, 64, 'detail', 45)
    lathe('pot-soil', [(0.236, 0.435), (0.12, 0.452), (0.0, 0.456)], 'soil', at, 40, 'detail', 60)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    base = Vector((x, y, z + 0.44))
    top = h - 0.02
    balls = [((x + 0.02, y - 0.02, z + top - 0.62), (spread, spread, 0.50)), ((x - 0.18, y + 0.06, z + top - 0.36), (spread * 0.66, spread * 0.62, 0.36)), ((x + 0.24, y - 0.10, z + top - 0.86), (spread * 0.72, spread * 0.66, 0.36)), ((x - 0.26, y - 0.08, z + top - 0.92), (spread * 0.60, spread * 0.60, 0.30))]
    trunk, p, d = [base], base.copy(), Vector((0.16, -0.08, 1)).normalized()
    while p.z < z + top - 1.22:
        d = (d + Vector((r.gauss(0, 0.11), r.gauss(0, 0.11), 0.07))).normalized()
        p = p + d * 0.05
        trunk.append(p.copy())
    pts, parent = grow(r, trunk, inside(r, balls, 820), reach=0.7, near=0.085)
    rad = girth(parent, 0.0017, 2.25)
    for run in limbs(pts, parent, rad):
        q = rad[run[1] if len(run) > 1 else run[0]]
        rr = [min(rad[k], q) * (1 + (0.16 * math.sin(k * 1.7) if rad[k] > 0.012 else 0)) for k in run]
        bar(bm, lay, [pts[k] for k in run], rr, 10 if q > 0.014 else 5 if q > 0.005 else 3)
    # Pairs of leaves along every thin twig.
    for k in range(1, len(pts)):
        if rad[k] > 0.0052 or parent[k] < 0:
            continue
        a, b = pts[parent[k]], pts[k]
        t = (b - a).normalized()
        turn = r.uniform(0, TAU)
        for i in range(3):
            c = a.lerp(b, (i + r.random() * 0.5) / 3)
            turn += TAU / 4 + r.gauss(0, 0.3)
            side = t.orthogonal().normalized()
            u = side * math.cos(turn) + t.cross(side) * math.sin(turn)
            tint = r.random()
            for s in (1, -1):
                e = (t * r.uniform(0.5, 1.0) + u * s + Vector((0, 0, r.uniform(-0.15, 0.35)))).normalized()
                o = openness(c + e * 0.04, balls)
                leaf(bm, lay, c, e, Vector((r.gauss(0, 0.5), r.gauss(0, 0.5), 1)), r.uniform(0.050, 0.080), r.uniform(0.0065, 0.0095), min(0.999, max(0, tint + r.gauss(0, 0.12))), min(1.0, 0.25 + 0.75 * o * o), r.uniform(0, 0.35))
    return plant(name, bm, ['leaf', 'bark'], (x, y, z + top - 0.62, 0.35))


def spray(name, at, n, h, seed, spread=0.55):
    """A few cut olive twigs in a vase."""
    r = random.Random(seed)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    at = Vector(at)
    for k in range(n):
        a = TAU * k / n + r.uniform(-0.4, 0.4)
        d = Vector((math.cos(a) * spread * r.uniform(0.3, 1), math.sin(a) * spread * r.uniform(0.3, 1), 1)).normalized()
        p, run = at.copy(), [at.copy()]
        for i in range(11):
            d = (d + Vector((math.cos(a) * 0.05 + r.gauss(0, 0.05), math.sin(a) * 0.05 + r.gauss(0, 0.05), -0.03))).normalized()
            p = p + d * h * r.uniform(0.8, 1.1) / 11
            run.append(p.copy())
        bar(bm, lay, run, [0.0026 * (1 - 0.6 * i / 11) for i in range(12)], 5)
        for i in range(3, 11):
            for j in range(3):
                c = run[i].lerp(run[i + 1], j / 3)
                t = (run[i + 1] - run[i]).normalized()
                q = i * 1.6 + j * TAU / 4 + r.gauss(0, 0.2)
                side = t.orthogonal().normalized()
                u = side * math.cos(q) + t.cross(side) * math.sin(q)
                for s in (1, -1):
                    leaf(bm, lay, c, (t * 0.8 + u * s).normalized(), Vector((r.gauss(0, 0.4), r.gauss(0, 0.4), 1)), r.uniform(0.045, 0.075), r.uniform(0.007, 0.011), r.random(), 0.9)
    return plant(name, bm, ['leaf', 'bark'], (at.x, at.y, at.z + h * 0.6, 0.12))


def blade(bm, lay, p, d, up, L, W, tint, open_, r, shape='fiddle', droop=0.5):
    """A large leaf: a sheet with a midrib, waved at its edge, hanging over."""
    s = d.cross(up).normalized()
    n = s.cross(d)
    rows, cols = (9, 5) if shape == 'fiddle' else (5, 3)
    wave, ph = r.uniform(0.03, 0.06), r.uniform(0, TAU)
    step = lambda v: math.floor(min(0.999, max(0, v)) * 8)
    grid = []
    q, e = p.copy(), d.copy()
    for i in range(rows):
        t = i / (rows - 1)
        if shape == 'fiddle':
            w = (0.16 + 0.84 * math.sin(min(1, t * 1.02) ** 1.35 * math.pi * 0.86 + 0.10)) * (1 - max(0, t - 0.86) * 5.2) * (1 - 0.20 * math.exp(-((t - 0.34) / 0.13) ** 2))
        else:
            w = math.sin(math.pi * min(1, t ** 0.62)) ** 0.8
        w = max(w, 0.02)
        nn = s.cross(e).normalized()
        row = []
        for j in range(cols):
            a = j / (cols - 1) * 2 - 1
            up_ = 0.16 * abs(a) ** 1.4 * W * w + wave * L * a * a * math.sin(t * 9 + ph + (2 if a > 0 else 0)) * w
            row.append((bm.verts.new(q + s * (a * W * w) + nn * up_), a, t))
        grid.append(row)
        e = (e - Vector((0, 0, 1)) * droop / rows * (0.4 + t)).normalized()
        q = q + e * L / (rows - 1)
    ku, kv = step(tint), step(open_)
    for a, b in zip(grid, grid[1:]):
        for j in range(cols - 1):
            c = (a[j], a[j + 1], b[j + 1], b[j])
            f = bm.faces.new([v[0] for v in c])
            f.smooth = True
            for l, (_, ac, al) in zip(f.loops, c):
                l[lay].uv = (ku + 0.05 + 0.45 * (ac + 1), kv + 0.05 + 0.9 * al)


def fig(name, at, h, seed):
    """A fiddle-leaf fig, three stems, in a basket of a pot."""
    r = random.Random(seed)
    x, y, z = at
    pot = [(0.0, 0.0), (0.17, 0.0), (0.20, 0.015), (0.235, 0.16), (0.228, 0.34), (0.205, 0.385), (0.197, 0.38), (0.195, 0.34)]
    lathe('pot', [pot[0], *turned(pot[1:], 3)], 'ceramic_dark', at, 64, 'detail', 45)
    lathe('pot-soil', [(0.20, 0.335), (0.10, 0.35), (0.0, 0.352)], 'soil', at, 40, 'detail', 60)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    for k, (dx, dy, hh) in enumerate(((0.03, 0.02, 1.0), (-0.07, 0.03, 0.78), (0.05, -0.07, 0.58))):
        p, d = Vector((x + dx, y + dy, z + 0.34)), Vector((dx * 2.2, dy * 2.2, 1)).normalized()
        n = int(h * hh / 0.05)
        run = [p.copy()]
        for _ in range(n):
            d = (d + Vector((r.gauss(0, 0.05), r.gauss(0, 0.05), 0.05))).normalized()
            p = p + d * 0.05
            run.append(p.copy())
        bar(bm, lay, run, [0.013 * (1 - 0.6 * i / n) for i in range(n + 1)], 8)
        first = int(n * (0.30 if k == 0 else 0.22))
        turn = r.uniform(0, TAU)
        for i in range(first, n + 1):
            f = (i - first) / max(1, n - first)
            turn += 2.4 + r.gauss(0, 0.2)
            out = Vector((math.cos(turn), math.sin(turn), 0))
            e = (out * (1.0 - 0.55 * f) + Vector((0, 0, 0.35 + 0.75 * f + r.gauss(0, 0.12)))).normalized()
            L = (0.31 - 0.12 * f) * r.uniform(0.85, 1.12)
            stalk = run[i] + e * 0.05
            bar(bm, lay, [run[i], stalk], [0.003, 0.0025], 4)
            blade(bm, lay, stalk, e, Vector((0, 0, 1)) + out * -0.2, L, L * 0.33, r.random(), 0.45 + 0.5 * r.random() * (0.6 + 0.4 * f), r, droop=0.75 - 0.35 * f)
    return plant(name, bm, ['leaf_big', 'bark'], (x, y, z + h * 0.72, 0.30))


def trailing(name, at, seed, n=9, fall=0.32):
    """A little trailing plant on a shelf: heart-shaped leaves on strings over its edge."""
    r = random.Random(seed)
    x, y, z = at
    lathe('pot-small', turned([(0.045, 0.0), (0.055, 0.01), (0.066, 0.085), (0.066, 0.10), (0.058, 0.10), (0.055, 0.08)], 3), 'ceramic', at, 36, 'detail', 50)
    lathe('pot-soil', [(0.058, 0.086), (0.0, 0.09)], 'soil', at, 24, 'detail', 60)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    for k in range(n):
        a = math.pi / 2 + r.uniform(-1.5, 1.5)
        p, d = Vector((x, y, z + 0.09)), Vector((math.cos(a) * 0.8, math.sin(a) * 0.8, 0.9)).normalized()
        run = [p.copy()]
        m = r.randint(6, 16)
        for _ in range(m):
            d = (d + Vector((math.cos(a) * 0.12, math.sin(a) * (0.16 if p.y < y + 0.13 else -0.05), -0.36)) + Vector((r.gauss(0, 0.12), r.gauss(0, 0.06), 0))).normalized()
            p = p + d * 0.026
            run.append(p.copy())
        bar(bm, lay, run, [0.0012] * len(run), 3)
        for i in range(1, len(run)):
            q = r.uniform(-1, 1) + (1 if i % 2 else -1) * 0.9
            e = Vector((math.cos(a + q), max(0.1, math.sin(a + q)), 0.15)).normalized()
            blade(bm, lay, run[i], e, Vector((0, 0.5, 1)), r.uniform(0.036, 0.055), r.uniform(0.017, 0.024), r.random(), 0.9, r, 'heart', 0.9)
    return plant(name, bm, ['leaf_big', 'bark'], (x, y + 0.12, z + 0.06, 0.06))


def birch(bm, lay, at, h, seed):
    """A slim birch, for the terrace: pale stem, small leaves in a light, high crown."""
    r = random.Random(seed)
    x, y, z = at
    balls = [((x, y, z + h * 0.62), (h * 0.17, h * 0.17, h * 0.30)), ((x + 0.1, y, z + h * 0.82), (h * 0.12, h * 0.12, h * 0.20)), ((x - 0.05, y + 0.1, z + h * 0.42), (h * 0.16, h * 0.16, h * 0.14))]
    trunk, p, d = [Vector(at)], Vector(at), Vector((r.gauss(0, 0.08), r.gauss(0, 0.08), 1)).normalized()
    while p.z < z + h * 0.88:
        d = (d + Vector((r.gauss(0, 0.035), r.gauss(0, 0.035), 0.05))).normalized()
        p = p + d * 0.12
        trunk.append(p.copy())
    pts, parent = grow(r, trunk, inside(r, balls, 620), step=0.11, reach=1.1, near=0.16, lift=0.10)
    rad = girth(parent, 0.0030, 2.2)
    for run in limbs(pts, parent, rad):
        q = rad[run[1] if len(run) > 1 else run[0]]
        bar(bm, lay, [pts[k] for k in run], [min(rad[k], q) for k in run], 9 if q > 0.02 else 4 if q > 0.008 else 3)
    for k in range(len(trunk), len(pts)):
        if rad[k] > 0.010:
            continue
        a, b = pts[parent[k]], pts[k]
        for i in range(4):
            c = a.lerp(b, r.random())
            e = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(-0.5, 0.7))).normalized()
            leaf(bm, lay, c + e * 0.02, e, Vector((r.gauss(0, 0.7), r.gauss(0, 0.7), 1)), r.uniform(0.065, 0.100), r.uniform(0.024, 0.036), r.random(), min(1.0, 0.3 + 0.7 * openness(c, balls) ** 2), 0.3)


def tuft(bm, lay, at, h, n, r):
    """A clump of ornamental grass: arching blades."""
    at = Vector(at)
    for _ in range(n):
        a = r.uniform(0, TAU)
        out = Vector((math.cos(a), math.sin(a), 0))
        L, W = h * r.uniform(0.6, 1.1), r.uniform(0.0045, 0.0085)
        lean = r.uniform(0.06, 0.62)
        s = Vector((-out.y, out.x, 0)) * W + out * r.gauss(0, 0.002)
        p = at + out * r.uniform(0, 0.09)
        d = (Vector((0, 0, 1)) + out * lean * 0.5).normalized()
        tint = r.random()
        was = None
        for i in range(5):
            t = i / 4
            w = s * (1 - t) ** 0.7 if i < 4 else s * 0
            row = (bm.verts.new(p - w), bm.verts.new(p + w)) if i < 4 else (bm.verts.new(p),)
            if was:
                f = bm.faces.new((*was, *row[::-1]))
                f.smooth = True
                for l in f.loops:
                    l[lay].uv = (tint, min(1.0, 0.15 + 0.85 * (t if l.vert in row else t - 0.25)))
            was = row
            d = (d + out * lean * 0.55 - Vector((0, 0, 0.12 + 0.35 * lean * t))).normalized()
            p = p + d * L / 4


def border(name, side, x0, x1, y0, y1, z, seed):
    """The planting at one end of the terrace: grasses, taller at the back, two birches among them."""
    r = random.Random(seed)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    n = 84
    for k in range(n):
        f = (k + r.random()) / n
        u = r.random()
        x, y = side * (x0 + 0.12 + (x1 - x0 - 0.24) * u), y0 + (y1 - y0) * f
        tuft(bm, lay, (x, y, z), (0.70 + 0.65 * u) * r.uniform(0.7, 1.15), r.randint(34, 50), r)
    plant(f'{name}-grass', bm, ['grass'], (side * (x0 + x1) / 2, (y0 + y1) / 2 + 1.5, z + 0.45, 0.2))
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new('UVMap')
    m = side * (x0 * 0.35 + x1 * 0.65)
    for k, (f, h) in enumerate(((0.80, 4.9), (0.47, 5.6), (0.60, 3.9))):
        birch(bm, lay, (m + r.uniform(-0.25, 0.25), y0 + (y1 - y0) * f, z - 0.03), h, seed * 7 + k)
    plant(f'{name}-birch', bm, ['leaf_out', 'birch'], (m, y0 + (y1 - y0) * 0.62, z + 2.8, 0.4))
