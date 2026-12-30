"""The holo room's geometry (Blender, through the bpy module): a hall on an alpine terrace, a stepped
well in its floor with the projector table at the bottom, glass to the valley.

Metres, Z up, Y ahead (towards the glass), the viewer's feet at the origin.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import plants
from kit import TAU, box, boxes, drape, drop, finish, lathe, objs, page, pillow, quad, rnd, sheet, soft, strip, tube, turned

# The hall: half its width, its back and front walls, the ceiling; where the glass turns the corner.
HX, YB, YF, H, YS = 7.5, -4.6, 8.6, 4.8, 4.6
# The well: its centre ahead, its radius, its rings (radius, level), the table's radius and top.
CY, WELL_R = 3.5, 3.0
STEPS = [(3.0, 0.0), (2.45, -0.30), (1.95, -0.60)]
WELL_Z = -0.90
TABLE_R, TABLE_Z = 1.45, -0.50
BAY = 1.875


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
        lathe(f'glow-step-{i}', [(r + 0.014, z - lip - 0.0012), (r + 0.034, z - lip - 0.0012)], 'led', (0, CY, 0), 128, 'none')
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
        z0 = z0 or -0.02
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
    # (The floor carried on under the stone's bottom joint.)
    quad('stone-foot', [(HX - 0.02, YB - 0.05, -0.003), (HX + 0.05, YB - 0.05, -0.003), (HX + 0.05, YS, -0.003), (HX - 0.02, YS, -0.003)], 'soot')
    quad('back-foot', [(-HX - 0.05, YB - 0.05, -0.003), (HX + 0.05, YB - 0.05, -0.003), (HX + 0.05, YB + 0.02, -0.003), (-HX - 0.05, YB + 0.02, -0.003)], 'soot')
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
    drop(box('wall-back', (2 * HX + 2 * t, t, H + 0.03), (0, YB - t / 2, (H + 0.03) / 2), 'plaster', bevel=0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0))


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
        u0, v0 = (c % 16) / 16, 1 - (c // 16 + 1) / 4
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
                l[lay].uv = (u0 + (0.04 + 0.92 * a) / 16, v0 + (0.02 + 0.96 * b) / 4) if kind != 'p' else (a * 0.2, b * 0.2)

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
        if k in (4, 9):
            plants.trailing(f'shelf-{k}', (cx, y + 0.23, z), 20 + k)
        else:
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
    p = [p[0], *turned(p[1:], 3 if h > 0.32 else 2)]
    lathe(f'vase-{k}', p, ['ceramic', 'ceramic_dark', 'ceramic', 'brass'][k % 4] if k % 4 != 3 else 'ceramic_blue', at, 56 if h > 0.32 else 36, atlas, 60)


def ceiling():
    # Oak boards across, glulam beams along, both running out over the terrace.
    items = []
    y = YB - 0.1
    while y < YF + 1.7:
        items.append(((2 * HX + 0.6, 0.2, 0.02), (0, y + 0.1, H + 0.01)))
        y += 0.2
    drop(boxes('boards', items, 'oak', 'shell', 0.007, 'x'), (0, 0, 1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0))
    items = [((0.16, YF + 1.75 - YB, 0.40), (i * BAY, (YB + YF + 1.75) / 2, H - 0.20)) for i in range(-3, 4)]
    items += [((0.10, YF + 1.75 - YB, 0.40), (s * (HX - 0.05), (YB + YF + 1.75) / 2, H - 0.20)) for s in (-1, 1)]
    drop(boxes('beams', items, 'oak_dark', 'shell', 0.006, 'y'), (0, 0, 1), (0, -1, 0))
    box('roof', (2 * HX + 1.4, YF + 1.9 - YB, 0.2), (0, (YB + YF + 1.9) / 2 - 0.1, H + 0.13), 'plaster_dark', 'none', 0)
    # The ring of light over the well.
    z, r = 3.55, 2.05
    lathe('ring', [(r, z), (r, z + 0.085), (r + 0.045, z + 0.085), (r + 0.045, z), (r + 0.041, z), (r + 0.041, z + 0.008), (r + 0.004, z + 0.008), (r + 0.004, z)], 'bronze_dark', (0, CY, 0), 192, 'detail', 25, close=True)
    # (Its diffuser stands a little proud, so from across the hall it is one unbroken line.)
    lathe('glow-ring', [(r + 0.0045, z + 0.004), (r + 0.0045, z - 0.007), (r + 0.010, z - 0.013), (r + 0.035, z - 0.013), (r + 0.0405, z - 0.007), (r + 0.0405, z + 0.004)], 'ring_light', (0, CY, 0), 192, 'none')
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
    # (Each pane goes a little way into its frame.)
    g = 0.02
    for i in range(n):
        a, b = -HX + i * BAY + g, -HX + (i + 1) * BAY - g
        bm.faces.new([bm.verts.new(p) for p in ((a, YF, 0.07), (b, YF, 0.07), (b, YF, H - 0.10), (a, YF, H - 0.10))])
    for s in (-1, 1):
        for a, b in ((YS + 0.05, (YS + YF) / 2 - g), ((YS + YF) / 2 + g, YF - g)):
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
        # Back along the walls, to where one can't see from inside.
        for k in range(5):
            items.append(((w - HX - 0.336, 1.494, 0.04), (s * (HX + 0.33 + w) / 2, YS - 1.5 * (k + 0.5), -0.035)))
    drop(boxes('paving', items, 'paving', 'detail', 0.003, 'x'), (0, 0, -1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0))
    # What one sees in its joints.
    # (Not under the hall: the well goes down there.)
    for n, x0, x1, b0 in (('front', -w - 0.05, w + 0.05, YF - 0.1), ('left', -w - 0.05, -HX - 0.04, YS - 7.5), ('right', HX + 0.04, w + 0.05, YS - 7.5)):
        quad('under-' + n, [(x0, b0, -0.056), (x1, b0, -0.056), (x1, y1, -0.056), (x0, y1, -0.056)], 'soot')
    # A raised bed at either end, grasses and birches in it: the terrace ends in green, not in the air.
    for s in (-1, 1):
        x0, x1, b0, b1 = w, w + 1.75, YS - 7.5, y1 + 0.6
        drop(boxes('bed-edge', [((0.10, b1 - b0, 0.42), (s * (x0 + 0.05), (b0 + b1) / 2, 0.155)), ((x1 - x0, 0.10, 0.42), (s * (x0 + x1) / 2, b1 - 0.05, 0.155)), ((0.10, b1 - b0, 0.42), (s * (x1 - 0.05), (b0 + b1) / 2, 0.155))], 'paving', 'detail', 0.004, 'y'), (0, 0, -1), (s, 0, 0), (0, -1, 0))
        quad('bed-soil', [(s * (x0 + 0.1), b0, 0.30), (s * (x1 - 0.1), b0, 0.30), (s * (x1 - 0.1), b1 - 0.1, 0.30), (s * (x0 + 0.1), b1 - 0.1, 0.30)][::s], 'soil', 'detail')
        strip('glow-bed', (s * (x0 - 0.004), b0, -0.006), (s * (x0 - 0.004), y1, -0.006), 0.010, (-s, 0, 0.25), 'led_out')
        plants.border('bedR' if s > 0 else 'bedL', s, x0 + 0.1, x1 - 0.1, b0, b1 - 0.1, 0.30, 4 if s > 0 else 11)
    quad('water', [(-w, y1, -0.075), (w, y1, -0.075), (w, y2, -0.075), (-w, y2, -0.075)], 'water')
    box('pool-edge', (2 * w, 0.05, 0.10), (0, y1 - 0.0, -0.07), 'bronze_dark', 'detail', 0.004)
    strip('glow-pool', (-w, y1 + 0.027, -0.05), (w, y1 + 0.027, -0.05), 0.014, (0, 1, 0), 'led_out')
    box('pool-wall', (2 * w, 0.2, 0.6), (0, y2 + 0.1, -0.385), 'basalt', 'none', 0)


# ---- what is in it ------------------------------------------------------------


def tub_chair(at, turn):
    """A bouclé tub chair: a padded arc for the back, a round seat, a dark plinth."""
    bm = bmesh.new()
    m = 20
    # (Closer together where the arms round off at their ends.)
    turn_ = [0.05 * (1 - math.cos(math.pi / 2 * k / 7)) for k in range(7)]
    along = [*turn_, *[0.05 + 0.9 * k / 36 for k in range(37)], *[1 - f for f in turn_[::-1]]]
    n = len(along) - 1
    a0, a1 = math.radians(-28), math.radians(208)
    R, T, z0, z1 = 0.375, 0.085, 0.10, 0.70
    rings = []
    for i in range(n + 1):
        f = along[i]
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
            x = T * math.copysign(abs(c) ** p, c) * (0.10 + 0.90 * k)
            zc, zh = (z0 + top) / 2, (top - z0) / 2
            z = zc + zh * math.copysign(abs(s) ** p, s) * (0.76 + 0.24 * k)
            r = R + x + 0.03 * ((z - z0) / (z1 - z0))
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    # Its light map chart: the padding slit along the bottom and laid flat.
    chart = bm.loops.layers.uv.new('Light')
    low = m * 3 // 4
    for i, (p, q) in enumerate(zip(rings, rings[1:])):
        for j in range(m):
            f = bm.faces.new((p[j], q[j], q[(j + 1) % m], p[(j + 1) % m]))
            v = (j - low) % m
            for l, (a, b) in zip(f.loops, ((i, v), (i + 1, v), (i + 1, v + 1), (i, v + 1))):
                l[chart].uv = (along[a] * R * (a1 - a0), b * 1.32 / m)
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(bm, 'chair-back', 'boucle', 'detail', 75, loc=at, rot=(0, 0, turn))
    seat = [(0.0, 0.445), (0.14, 0.443), (0.24, 0.434), (0.305, 0.415), (0.335, 0.385), (0.342, 0.34), (0.335, 0.295), (0.31, 0.27), (0.31, 0.262), (0.345, 0.255), (0.355, 0.23), (0.355, 0.12), (0.34, 0.10), (0.0, 0.10)]
    c = Matrix.Rotation(turn, 4, 'Z') @ Vector((0, -0.045, 0))
    lathe('chair-seat', seat, 'boucle', (at[0] + c.x, at[1] + c.y, at[2]), 56, 'detail', 75)
    lathe('chair-foot', [(0.29, 0.10), (0.29, 0.012), (0.28, 0.0)], 'walnut_dark', at, 48, 'detail', 40)


def furniture():
    # By the fire: two chairs, a stone-topped table, a rug with a bound edge and a darker border.
    lathe('rug', [(1.40, 0.017), (0.0, 0.017)], 'carpet', (5.05, 0.75, 0.001), 128, 'detail', 40)
    lathe('rug-border', [(1.545, 0.0), (1.552, 0.006), (1.550, 0.012), (1.540, 0.0165), (1.52, 0.0172), (1.398, 0.0172)], 'carpet_edge', (5.05, 0.75, 0.001), 128, 'detail', 60, unroll='plan')
    # The chairs look to the fire, a little to each other; the table between them.
    tub_chair((4.74, 1.70, 0.016), math.radians(62))
    tub_chair((4.74, -0.22, 0.016), math.radians(117))
    c, d = math.radians(117), 0.135
    pillow('cushion', (0.42, 0.40, 0.15), (4.74 - d * math.sin(c), -0.22 + d * math.cos(c), 0.645), 'wool_blue', (math.radians(-17), math.radians(5), c))
    lathe('side-table', [(0.0, 0.0), (0.17, 0.0), (0.175, 0.012), (0.03, 0.022), (0.024, 0.06), (0.024, 0.44), (0.05, 0.462), (0.255, 0.462), (0.265, 0.468), (0.268, 0.480), (0.262, 0.490), (0.0, 0.490)], ['bronze_dark', 'travertine'], (5.00, 0.74, 0.016), 72, 'detail', 30, matof=lambda i: 1 if i >= 6 else 0)
    mug((5.08, 0.87, 0.506))
    pile((4.92, 0.66, 0.506), 0.35)
    lathe('dish', turned([(0.0, 0.006), (0.030, 0.006), (0.046, 0.016), (0.052, 0.022), (0.055, 0.022), (0.050, 0.010), (0.032, 0.0)], 3), 'brass', (5.145, 0.67, 0.506), 40, 'detail', 60)
    # On the hearth: two jars at one end, books and a bowl at the other.
    vase((HX - 0.24, 3.28, 0.41), 0.40, 0)
    vase((HX - 0.30, 2.94, 0.41), 0.24, 3)
    vase((HX - 0.27, -1.92, 0.41), 0.20, 2)
    pile((HX - 0.27, -1.50, 0.41), 1.4)
    # Left: a leather bench with a throw over its end, a walnut sideboard under the framed print, a lamp on it.
    under = [box('bench-frame', (0.52, 1.90, 0.045), (-5.05, 1.35, 0.30), 'walnut', 'detail', 0.006, grain='y')]
    for sy in (-0.78, 0.78):
        for sx in (-0.20, 0.20):
            tube('bench-leg', [(-5.05 + sx, 1.35 + sy, 0.28), (-5.05 + sx * 1.12, 1.35 + sy * 1.04, 0.0)], 0.012, 'bronze_dark', seg=10)
    for k in range(3):
        under.append(soft('bench-pad', (0.53, 0.625, 0.105), (-5.05, 1.35 + (k - 1) * 0.632, 0.374), 'leather', 0.18))
    soft('bench-bolster', (0.40, 0.20, 0.15), (-5.03, 0.62, 0.495), 'linen_dark', 0.2)
    drape('throw', (1.12, 0.50), (-5.02, 1.98, 0.50), 'wool', math.radians(7), over=under)
    page('sketchbook', (-5.07, 1.27, 0.437), math.radians(68), 0.15, 0.21)
    tube('pencil', [(-4.96, 1.40, 0.4395), (-4.93, 1.56, 0.4395)], 0.0036, 'cover_c', seg=8)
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
    plants.spray('spray', (sx + 0.02, sy0 + 0.36, 0.86), 9, 0.62, 31)
    vase((sx - 0.02, sy0 + 0.68, 0.70), 0.26, 0)
    pile((sx, -0.95, 0.70), 0.1)
    # A brass tray with a jug and two cups.
    ty = -1.42
    lathe('tray', turned([(0.0, 0.004), (0.150, 0.004), (0.160, 0.010), (0.163, 0.018), (0.166, 0.018), (0.163, 0.006), (0.152, 0.0)], 3), 'brass', (sx + 0.02, ty, 0.70), 64, 'detail', 50)
    lathe('jug', turned([(0.0, 0.0), (0.040, 0.0), (0.050, 0.010), (0.053, 0.05), (0.040, 0.12), (0.026, 0.165), (0.027, 0.195), (0.034, 0.205), (0.031, 0.205), (0.022, 0.19), (0.020, 0.16)], 4), 'ceramic', (sx - 0.02, ty + 0.05, 0.7045), 44, 'detail', 60)
    for cx, cy in ((0.05, -0.05), (0.075, 0.045)):
        lathe('cup', turned([(0.0, 0.0), (0.022, 0.0), (0.030, 0.012), (0.034, 0.055), (0.035, 0.068), (0.032, 0.068), (0.030, 0.050), (0.026, 0.014), (0.0, 0.010)], 3), 'ceramic', (sx + cx, ty + cy, 0.7045), 32, 'detail', 60)
    floor_lamp((6.55, 2.75, 0))
    plants.fig('fig', (-6.72, -3.72, 0), 1.75, 8)
    # By the glass: a telescope, two olive trees; curtains drawn back at either end.
    telescope((-3.45, 7.35, 0), math.radians(24))
    plants.olive('oliveR', (6.62, 7.55, 0), 2.45, 3)
    plants.olive('oliveL', (-6.62, 7.58, 0), 2.75, 9)
    curtain(-1, 21)
    curtain(1, 22)


def curtain(side, seed):
    """Heavy linen, drawn back: deep pleats, even at the track, looser towards the floor."""
    r = np.random.default_rng(seed)
    pleats, per, rows = 9, 10, 16
    n = pleats * per + 1
    depth = r.uniform(0.65, 1.3, pleats + 1)
    shift = r.normal(0, 0.016, pleats + 1)
    x, y0, long, top = side * (HX - 0.235), YS + 0.10, 0.98, H - 0.03
    grid = []
    for i in range(rows):
        t = i / (rows - 1)
        z = top + (0.022 - top) * t
        row = []
        for j in range(n):
            f = j / per
            k = min(pleats, int(f))
            q = f - k
            a = 0.062 * ((1 - t) + t * np.interp(f, range(pleats + 1), depth)) * (0.86 + 0.14 * math.cos(t * 5 + k))
            s = math.sin(f * TAU)
            wave = s * (0.80 + 0.20 * s * s) * a
            y = y0 + long * (f / pleats) + (0.35 + 0.65 * t) * np.interp(f, range(pleats + 1), shift) - 0.013 * math.sin(f * TAU * 2) * (0.5 + 0.5 * t)
            row.append((x + side * wave + 0.010 * t * math.sin(t * 3 + f * 0.9), y, z))
        grid.append(row)
    sheet('curtain', grid, 'voile', thick=0.004, smooth=85)
    box('curtain-track', (0.030, long + 0.35, 0.022), (x, y0 + long / 2 + 0.12, H - 0.014), 'bronze_dark', 'detail', 0.002)


def mug(at):
    lathe('mug', [(0.0, 0.0), (0.036, 0.0), (0.040, 0.004), (0.041, 0.088), (0.039, 0.091), (0.037, 0.088), (0.036, 0.012), (0.0, 0.012)], 'ceramic_dark', at, 40, 'detail', 50)
    lathe('coffee', [(0.0365, 0.070), (0.0, 0.070)], 'coffee', at, 32, 'detail')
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
