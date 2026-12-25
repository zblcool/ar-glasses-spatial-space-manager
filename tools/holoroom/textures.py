"""The holo room's materials, made here (no third-party textures): tileable albedo, normal and
occlusion-roughness-metal maps for wood, terrazzo, travertine, cloth, carpet, leather, metal, plaster.

  python tools/holoroom/textures.py [name ...]      → tools/holoroom/build/tex/<name>_{albedo,normal,orm}.png

All noise is filtered white noise on a torus (made in the frequency domain), so every map tiles.
"""
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

OUT = Path(__file__).resolve().parent / 'build/tex'
TAU = 2 * np.pi


def field(n, seed, sx, sy, power=2.0):
    """Tileable noise, mean 0, deviation 1. sx, sy: its feature size across and down, as shares of the tile."""
    r = np.random.default_rng(seed)
    f = np.fft.rfft2(r.standard_normal((n, n), np.float32))
    fy = np.fft.fftfreq(n)[:, None] * n
    fx = np.fft.rfftfreq(n)[None] * n
    k2 = (fx * sx) ** 2 + (fy * sy) ** 2
    f *= np.exp(-k2 * power) if power > 0 else 1 / (1 + k2 * 4) ** (-power)
    f[0, 0] = 0
    a = np.fft.irfft2(f, s=(n, n)).astype(np.float32)
    return a / a.std()


def fractal(n, seed, sx, sy, slope=1.0):
    """Tileable fractal noise: detail at every size below (sx, sy)."""
    return field(n, seed, sx, sy, -slope)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def sample(a, x, y):
    """a at fractional pixel positions, wrapped, bilinear."""
    n = a.shape[0]
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    fx = (x - x0).astype(np.float32)
    fy = (y - y0).astype(np.float32)
    x0 %= n
    y0 %= n
    x1 = (x0 + 1) % n
    y1 = (y0 + 1) % n
    return (a[y0, x0] * (1 - fx) + a[y0, x1] * fx) * (1 - fy) + (a[y1, x0] * (1 - fx) + a[y1, x1] * fx) * fy


def normal(h, px_per_unit):
    """Normal map (OpenGL, +Y up) of a height field; px_per_unit: slope per pixel step times this."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * px_per_unit
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * px_per_unit
    v = np.stack([-dx, dy, np.ones_like(h)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def ramp(t, stops):
    xs = [s[0] for s in stops]
    cs = np.array([[int(s[1][i:i + 2], 16) / 255 for i in (1, 3, 5)] for s in stops], np.float32)
    return np.stack([np.interp(t, xs, cs[:, i]) for i in range(3)], -1).astype(np.float32)


def write(name, albedo, nrm, rough, ao=None, metal=0.0, seed=1):
    OUT.mkdir(parents=True, exist_ok=True)
    r = np.random.default_rng(seed)
    d = (r.random(albedo.shape, np.float32) - 0.5)
    Image.fromarray(np.clip(albedo * 255 + d + 0.5, 0, 255).astype(np.uint8)).save(OUT / f'{name}_albedo.png')
    Image.fromarray(np.clip((nrm * 0.5 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)).save(OUT / f'{name}_normal.png')
    ao = np.ones_like(rough) if ao is None else ao
    orm = np.stack([ao, rough, np.full_like(rough, metal)], -1)
    Image.fromarray(np.clip(orm * 255 + 0.5, 0, 255).astype(np.uint8)).save(OUT / f'{name}_orm.png')


def wood(name, seed, stops, n=2048, rings=20.0, rough=(0.42, 0.62), pores=1.0):
    """Flat-sawn veneer, grain down the tile (1.2 m across, 2.4 m down)."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    wob = field(n, seed, 0.20, 0.55) * 0.013 + field(n, seed + 1, 0.06, 0.40) * 0.0045 + field(n, seed + 2, 0.015, 0.22) * 0.0016
    # Cathedrals: the cut's distance to the pith, swelling and pinching along the board.
    pith = np.abs(np.sin(np.pi * (x + wob * 1.2 - 0.23)))
    lift = 0.30 + 0.05 * field(n, seed + 3, 0.6, 0.60)
    ph = rings * (np.sqrt(pith ** 2 + np.clip(lift, 0.05, 1) ** 2) + wob * 0.8)
    ph += 0.18 * field(n, seed + 4, 0.25, 0.7)
    fr = ph - np.floor(ph)
    late = smooth(0.35, 0.93, fr) * (1 - smooth(0.955, 1.0, fr))
    band = np.floor(ph)
    r = np.random.default_rng(seed)
    tone = r.random(4096)[(band.astype(np.int32)) % 4096].astype(np.float32)
    fine = field(n, seed + 5, 0.0006, 0.030)
    fibre = field(n, seed + 6, 0.0016, 0.10)
    broad = field(n, seed + 7, 0.05, 0.5)
    figure = field(n, seed + 8, 0.05, 0.012) * field(n, seed + 9, 0.2, 0.2)
    pore = smooth(1.15, 2.1, field(n, seed + 10, 0.00055, 0.0075) + 0.35 * (1 - late)) * pores
    t = 0.36 + 0.17 * late + 0.09 * (tone - 0.5) + 0.050 * fine + 0.070 * fibre + 0.080 * broad + 0.030 * figure
    t = np.clip(t + 0.34 * pore, 0, 1)
    alb = ramp(t, stops)
    h = 0.35 * late + 0.16 * fine - 1.5 * pore + 0.10 * fibre
    ro = np.clip(rough[0] + (rough[1] - rough[0]) * (0.45 + 0.30 * late + 0.13 * fibre) + 0.16 * pore, 0.05, 1)
    write(name, alb, normal(h, 0.34), ro, 1 - 0.45 * pore)


def cells(n, seed, count):
    """Distances to the nearest and second-nearest of `count` random points on the torus, and which is nearest."""
    r = np.random.default_rng(seed)
    p = r.random((count, 2))
    tree = cKDTree(p, boxsize=1.0)
    y, x = np.mgrid[0:n, 0:n]
    q = np.stack([(x.ravel() + 0.5) / n, (y.ravel() + 0.5) / n], -1)
    d, i = tree.query(q, k=2, workers=1)
    return d[:, 0].reshape(n, n).astype(np.float32), d[:, 1].reshape(n, n).astype(np.float32), i[:, 0].reshape(n, n)


def spread(n, seed, count, rounds=4):
    """cells(), its points moved apart first till they lie evenly: loops and tufts leave no holes between them."""
    r = np.random.default_rng(seed)
    p = r.random((count, 2))
    q = r.random((count * 40, 2))
    for _ in range(rounds):
        i = cKDTree(p, boxsize=1.0).query(q, workers=1)[1]
        off = q - p[i]
        off -= np.round(off)
        k = np.maximum(np.bincount(i, minlength=count), 1)
        p = (p + np.stack([np.bincount(i, off[:, a], count) / k for a in (0, 1)], -1)) % 1.0
    y, x = np.mgrid[0:n, 0:n]
    d, i = cKDTree(p, boxsize=1.0).query(np.stack([(x.ravel() + 0.5) / n, (y.ravel() + 0.5) / n], -1), workers=1)
    i = i.reshape(n, n)
    dx, dy = ((x + 0.5) / n - p[i, 0] + 0.5) % 1 - 0.5, ((y + 0.5) / n - p[i, 1] + 0.5) % 1 - 0.5
    return d.reshape(n, n).astype(np.float32), i, dx.astype(np.float32), dy.astype(np.float32)


def terrazzo(name='terrazzo', seed=40, n=2048):
    """Honed terrazzo, 1.5 m across: stone chips of three sizes in a warm grey binder."""
    base = np.array([0.470, 0.450, 0.425], np.float32)
    cloud = fractal(n, seed, 0.30, 0.30, 1.1)
    grain = field(n, seed + 1, 0.0009, 0.0009)
    alb = np.ones((n, n, 3), np.float32) * base
    alb *= (1 + 0.030 * cloud + 0.028 * grain)[..., None]
    chips = np.array([[0.72, 0.69, 0.64], [0.60, 0.56, 0.50], [0.80, 0.78, 0.74], [0.36, 0.33, 0.31], [0.50, 0.42, 0.35], [0.24, 0.23, 0.23], [0.63, 0.53, 0.44]], np.float32)
    prob = [0.24, 0.24, 0.14, 0.13, 0.12, 0.05, 0.08]
    edge = field(n, seed + 2, 0.0022, 0.0022) * 0.00045
    taken = np.zeros((n, n), np.float32)
    ro = 0.30 + 0.03 * cloud
    for k, (count, keep, gap) in enumerate([(9000, 0.30, 0.0016), (42000, 0.36, 0.0008), (190000, 0.38, 0.00045)]):
        d1, d2, i = cells(n, seed + 10 + k, count)
        r = np.random.default_rng(seed + 20 + k)
        on = r.random(count) < keep
        col = chips[r.choice(len(chips), count, p=prob)] * (0.88 + 0.24 * r.random((count, 1)))
        size = 0.5 + 0.8 * r.random(count)
        m = smooth(0, 0.0006, (d2 - d1) * 0.5 - gap + edge) * smooth(0, 0.0006, (0.55 / np.sqrt(count)) * size[i] - d1 + edge * 2) * on[i] * (1 - taken)
        vein = 1 + 0.05 * field(n, seed + 30 + k, 0.006, 0.0022)
        alb = alb * (1 - m[..., None]) + (col[i] * vein[..., None]).astype(np.float32) * m[..., None]
        ro = ro * (1 - m) + (0.22 + 0.05 * r.random(count)[i]) * m
        taken = np.maximum(taken, m)
    h = 0.5 * taken + 0.05 * grain
    write(name, np.clip(alb, 0, 1), normal(h, 0.10), np.clip(ro + 0.02 * grain, 0.1, 1).astype(np.float32))


def travertine(name='travertine', seed=70, n=2048):
    """Vein-cut travertine, 2.4 m across: level bands, fine dark lines, open pits along them."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    warp = field(n, seed, 0.45, 0.30) * 0.0075 + field(n, seed + 1, 0.09, 0.05) * 0.0026 + field(n, seed + 2, 0.02, 0.012) * 0.0010
    yy = y + warp * n
    r = np.random.default_rng(seed)

    def bands(s, seedk):
        f = np.fft.rfft(np.random.default_rng(seedk).standard_normal(n))
        k = np.arange(len(f))
        f *= np.exp(-(k * s) ** 2 * 2) * (k > 0)
        b = np.fft.irfft(f, n).astype(np.float32)
        b /= b.std()
        i = np.floor(yy).astype(np.int32)
        fr = yy - i
        return b[i % n] * (1 - fr) + b[(i + 1) % n] * fr

    t = 0.56 + 0.055 * bands(0.040, seed + 3) + 0.050 * bands(0.010, seed + 4) + 0.050 * bands(0.0030, seed + 5) + 0.035 * bands(0.0010, seed + 6)
    t += 0.055 * fractal(n, seed + 7, 0.20, 0.03, 1.0) + 0.022 * field(n, seed + 8, 0.0011, 0.0008)
    line = smooth(1.55, 2.6, bands(0.0016, seed + 9) + 0.7 * field(n, seed + 10, 0.10, 0.004)) * 0.35
    alb = ramp(np.clip(t, 0, 1), [(0, '#8a6b4f'), (0.25, '#b2957a'), (0.5, '#cdb79c'), (0.75, '#dccab2'), (1, '#e9dcc9')])
    alb *= (1 - 0.38 * line)[..., None]
    where = smooth(0.4, 1.6, bands(0.012, seed + 11) + 0.6 * field(n, seed + 12, 0.12, 0.05))
    pit = smooth(1.5, 2.05, field(n, seed + 13, 0.0042, 0.0015) + 0.55 * field(n, seed + 14, 0.0013, 0.0009) + 0.9 * where - 0.5)
    alb *= (1 - 0.62 * pit)[..., None] * np.array([1, 0.97, 0.93], np.float32) ** pit[..., None]
    h = -2.6 * pit - 0.4 * line + 0.10 * field(n, seed + 15, 0.0016, 0.0008)
    write(name, alb, normal(h, 0.42), np.clip(0.50 + 0.08 * bands(0.004, seed + 16) * 0.5 + 0.35 * pit, 0.2, 1).astype(np.float32), 1 - 0.7 * pit)


def cloth(name='boucle', seed=90, n=1024):
    """Wool bouclé, 0.30 m across: small curls of yarn, close together."""
    m = 7000
    d1, i, dx, dy = spread(n, seed, m)
    r = np.random.default_rng(seed)
    ang = (r.random(m) * TAU)[i].astype(np.float32)
    R = 0.0062 * (0.85 + 0.35 * r.random(m))[i].astype(np.float32)
    # Each curl: a ring of yarn, open on one side, its strands twisted round it.
    a = np.arctan2(dy, dx) - ang
    ring = np.sqrt(np.clip(1 - ((d1 - R * 0.62) / (R * 0.60)) ** 2, 0, 1)) * (0.72 + 0.28 * np.cos(a))
    twist = np.sin(a * 5 + d1 / R * 7)
    fluff = field(n, seed + 1, 0.0013, 0.0013)
    h = 1.25 * ring + 0.13 * twist * ring + 0.22 * fluff
    tone = 0.80 + 0.060 * ring + 0.030 * (r.random(m)[i] - 0.5) + 0.016 * fluff + 0.010 * field(n, seed + 2, 0.12, 0.12)
    alb = np.clip(tone[..., None] * np.array([0.86, 0.82, 0.75], np.float32), 0, 1)
    write(name, alb.astype(np.float32), normal(h.astype(np.float32), 1.35), np.full((n, n), 0.95, np.float32), (0.70 + 0.30 * np.clip(ring + 0.15, 0, 1)).astype(np.float32))


def weave(name='linen', seed=100, n=1024):
    """Plain weave, 0.16 m across: 80 threads each way, uneven."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    wx = field(n, seed, 0.004, 0.05) * 0.0011
    wy = field(n, seed + 1, 0.05, 0.004) * 0.0011
    k = 80
    u, v = (x + wx) * k, (y + wy) * k
    warp = np.abs(np.sin(np.pi * u))
    weft = np.abs(np.sin(np.pi * v))
    over = 0.5 + 0.5 * np.sin(np.pi * u) * np.sin(np.pi * v)
    hu = warp * (0.55 + 0.45 * over)
    hv = weft * (0.55 + 0.45 * (1 - over))
    h = np.maximum(hu, hv)
    top = smooth(-0.08, 0.08, hu - hv)
    ru = np.random.default_rng(seed + 2).random(k)[np.floor(u).astype(int) % k]
    rv = np.random.default_rng(seed + 3).random(k)[np.floor(v).astype(int) % k]
    slub = field(n, seed + 4, 0.002, 0.03) * top + field(n, seed + 5, 0.03, 0.002) * (1 - top)
    tone = 0.60 + 0.22 * h + 0.10 * (ru * top + rv * (1 - top) - 0.5) + 0.045 * slub
    alb = np.clip(tone, 0, 1)[..., None] * np.array([0.80, 0.80, 0.80], np.float32)
    write(name, alb.astype(np.float32), normal(h.astype(np.float32), 1.6), np.full((n, n), 0.90, np.float32), (0.6 + 0.4 * h).astype(np.float32))


def carpet(name='carpet', seed=110, n=1024):
    """Cut-pile wool, 0.40 m across: tufts in close rows, leaning a little one way and the other."""
    m = 26000
    d1, i, dx, dy = spread(n, seed, m, 3)
    r = np.random.default_rng(seed)
    tuft = np.clip(1 - (d1 / 0.0048) ** 2, 0, 1)
    lean = field(n, seed + 1, 0.16, 0.16)
    fibre = field(n, seed + 2, 0.0012, 0.0012)
    lx, ly = (r.standard_normal(m) * 0.5)[i], (r.standard_normal(m) * 0.5)[i]
    tone = 0.62 + 0.13 * tuft + 0.085 * (r.random(m)[i] - 0.5) + 0.011 * lean + 0.030 * fibre
    alb = np.clip(tone, 0, 1)[..., None] * np.array([0.80, 0.79, 0.78], np.float32)
    h = 0.95 * tuft + 0.30 * fibre + 55 * (dx * lx + dy * ly) * tuft
    write(name, alb.astype(np.float32), normal(h.astype(np.float32), 1.1), np.full((n, n), 0.97, np.float32), (0.60 + 0.40 * tuft).astype(np.float32))


def leather(name='leather', seed=120, n=1024):
    """Full-grain leather, 0.30 m across."""
    d1, d2, _ = cells(n, seed, 26000)
    e1 = smooth(0, 0.0016, d2 - d1)
    d1, d2, _ = cells(n, seed + 1, 5200)
    e2 = smooth(0, 0.0030, d2 - d1)
    soft = fractal(n, seed + 2, 0.25, 0.25, 1.0)
    h = 0.75 * e1 + 0.55 * e2 + 0.15 * soft
    t = np.clip(0.50 + 0.045 * soft + 0.10 * (e1 - 0.6) + 0.08 * (e2 - 0.6), 0, 1)
    alb = ramp(t, [(0, '#3d2618'), (0.5, '#74492f'), (1, '#96664a')])
    write(name, alb, normal(h, 0.75), np.clip(0.46 + 0.05 * soft + 0.10 * (1 - e1), 0.2, 1).astype(np.float32), 0.75 + 0.25 * e1)


def metal(name='bronze', seed=130, n=1024):
    """Brushed metal, 0.50 m across (coloured by the material's base colour)."""
    b = field(n, seed, 0.12, 0.0007) * 0.5 + field(n, seed + 1, 0.04, 0.0016) * 0.35
    smudge = fractal(n, seed + 2, 0.3, 0.3, 1.1)
    alb = np.clip(0.80 + 0.035 * b, 0, 1)[..., None] * np.ones(3, np.float32)
    write(name, alb.astype(np.float32), normal(b, 0.10), np.clip(0.36 + 0.035 * b + 0.035 * smudge, 0.1, 1).astype(np.float32), metal=1.0)


def plaster(name='plaster', seed=140, n=1024):
    """Lime plaster, trowelled, 1.6 m across."""
    c = fractal(n, seed, 0.35, 0.30, 1.0)
    st = field(n, seed + 1, 0.05, 0.012) * 0.6 + field(n, seed + 2, 0.012, 0.045) * 0.5
    fine = field(n, seed + 3, 0.0016, 0.0016)
    alb = np.clip(0.80 + 0.018 * c + 0.010 * st + 0.006 * fine, 0, 1)[..., None] * np.array([0.98, 0.95, 0.905], np.float32)
    write(name, alb.astype(np.float32), normal(0.8 * st + 0.10 * fine + 0.8 * c, 0.16), np.full((n, n), 0.90, np.float32))


# Made-up books, for the library.
TITLES = """Rock and River|The Long Cut|Open Pit Geology|A Field Guide to Stone|Haul Roads|Mountains by Hand|Copper|Slope Stability|The Quiet Engine|Alpine Houses|Maps and Their Makers|Blasting Practice|Water in the Rock
Weather Notes|The Surveyor|Light Rooms|Iron Country|Steel, Glass, Air|Soil Mechanics|Night Shift|Terraces|A History of Tools|Ore|The Bench Height|Concrete|On Walking|Deep Time|Orchards|Cartography II|The Winter Valley
Machines at Work|Joinery|Lime and Plaster|Cloud Atlas of the Alps|Drift|Strata|The Dig|Small Buildings|Salt|Contours|Load and Haul|A Year of Snow|Foundations|Granite|Notes on Colour|Olive Groves|The Pass
矿山工程|岩石力学|山谷|露天开采设计|地质图集|道路与坡度|光的房间|石头记事|机械原理|测量学|冬天的湖|木作|远山|土力学|色彩笔记|水文地质""".replace('\n', '|').split('|')
NAMES = 'Harrow|Lindqvist|M. Okafor|Vey|T. Aubert|Sorensen|Ines Rahm|K. Marsh|Ostrova|P. Hale|Brandt|J. Whitlow'.split('|')


def books(name='books', seed=150, n=2048):
    """64 book spines, sixteen across and four down (each a cell of the picture, the spine upright): cloth and paper, a title down the spine, a name, bands."""
    from PIL import ImageDraw, ImageFont
    r = np.random.default_rng(seed)
    cols = ['#23303d', '#6b2f26', '#c9b48c', '#3d4a3a', '#1e1f22', '#8a6b3d', '#d8d0c0', '#54616b', '#7c4a35', '#2d3b52', '#a34a32', '#e3ddcf', '#46403a', '#5b6b52', '#b9b2a4', '#39424a']
    root = Path('/usr/share/fonts')
    faces = [str(p) for w in ('DejaVuSerif.ttf', 'Caladea-Bold.ttf', 'Carlito-Bold.ttf', 'DejaVuSans-Bold.ttf', 'FreeSerifBold.ttf', 'Carlito-Regular.ttf', 'Caladea-Regular.ttf') for p in root.rglob(w)]
    # (One that has the simplified characters.)
    cjk = [str(p) for w in ('NotoSerifCJK-Regular.ttc', 'NotoSansCJK-Bold.ttc', 'wqy-zenhei.ttc') for p in root.rglob(w)]
    im = Image.new('RGB', (n, n))
    cw, ch = n // 16, n // 4
    # Drawn lying down at its own proportions (260 mm by about 30), then stood up into its cell.
    L, K = 1040, 128
    for k in range(64):
        t = TITLES[k % len(TITLES)]
        han = any(ord(c) > 0x2e80 for c in t)
        if han and not cjk:
            t, han = TITLES[(k * 7) % 40], False
        hx = cols[r.integers(len(cols))]
        base = np.array([int(hx[i:i + 2], 16) for i in (1, 3, 5)]) * (0.8 + 0.35 * r.random())
        dark = base.mean() < 110
        ink = (206, 176, 118) if dark and r.random() < 0.5 else ((232, 226, 214) if dark else (46, 40, 36))
        fill = lambda s: tuple(int(min(255, v * s)) for v in base)
        b = Image.new('RGB', (L, K), fill(1))
        d = ImageDraw.Draw(b)
        style = r.integers(4)
        if style == 0:
            for x in (60, 74, L - 74, L - 60):
                d.rectangle([x, 0, x + 4, K], fill=ink)
        elif style == 1:
            d.rectangle([110, 0, 660, K], fill=fill(0.62))
        elif style == 2:
            d.rectangle([0, 0, 90, K], fill=ink)
        face = cjk[0] if han else faces[r.integers(len(faces))]
        size = int(K * r.uniform(0.40, 0.62))
        f = ImageFont.truetype(face, size)
        text = t.upper() if not han and r.random() < 0.4 else t
        while f.getlength(text) > 540:
            size -= 3
            f = ImageFont.truetype(face, size)
        d.text((130, K / 2), text, font=f, fill=ink, anchor='lm')
        g = ImageFont.truetype(faces[r.integers(len(faces))], int(K * 0.27))
        who = NAMES[r.integers(len(NAMES))]
        if r.random() < 0.8:
            d.text((700, K / 2), who, font=g, fill=ink, anchor='lm')
        x = L - 120
        d.ellipse([x, K * 0.38, x + K * 0.24, K * 0.62], outline=ink, width=4)
        b = b.transpose(Image.ROTATE_270).resize((cw, ch), Image.LANCZOS)
        im.paste(b, ((k % 16) * cw, (k // 16) * ch))
    a = np.asarray(im, np.float32) / 255
    # Worn at its ends, rounded across.
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = (x % cw) / cw * 2 - 1, (y % ch) / ch * 2 - 1
    a = a * (1 - 0.30 * np.abs(u) ** 3)[..., None] + 0.05 * (smooth(0.955, 1.0, np.abs(v)) * (0.5 + 0.5 * field(n, seed + 3, 0.004, 0.004)))[..., None]
    a = a * (1 + 0.045 * field(n, seed + 1, 0.0006, 0.0006) + 0.03 * field(n, seed + 4, 0.01, 0.03))[..., None]
    write(name, np.clip(a, 0, 1).astype(np.float32), normal(field(n, seed + 2, 0.0007, 0.0007), 0.12), np.full((n, n), 0.72, np.float32))


def print_(name='print', seed=160, n=1024):
    """The framed print: a contour map of an open pit, ink on cream paper."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n - 0.5
    rho = np.hypot(x * 1.0 + 0.03, y * 1.25 - 0.02) + 0.018 * fractal(n, seed, 0.4, 0.4, 1.1)
    land = 0.10 * fractal(n, seed + 1, 0.5, 0.5, 1.35)
    pit = -0.9 * (1 - smooth(0.08, 0.34, rho))
    h = (pit + land) * 26
    # Benches: the pit's contours bunch up.
    f = h - np.floor(h)
    g = np.hypot(np.gradient(h, axis=0), np.gradient(h, axis=1)) + 1e-4
    line = 1 - smooth(0.5, 1.6, np.minimum(f, 1 - f) / g)
    k = np.floor(h + 0.5)
    major = (np.mod(k, 5) == 0)
    ink = line * np.where(major, 0.95, 0.42)
    paper = np.array([0.90, 0.865, 0.79], np.float32) * (1 + 0.012 * field(n, seed + 2, 0.002, 0.002))[..., None]
    wash = np.clip(-pit, 0, 1)[..., None] * np.array([0.10, 0.17, 0.22], np.float32)
    a = (paper - wash) * (1 - ink[..., None]) + np.array([0.16, 0.13, 0.11], np.float32) * ink[..., None]
    edge = np.maximum(np.abs(x), np.abs(y))
    a = np.where((edge > 0.43)[..., None], paper, a)
    a = np.where(((edge > 0.43) & (edge < 0.4315))[..., None], np.array([0.2, 0.17, 0.15], np.float32), a)
    write(name, np.clip(a, 0, 1).astype(np.float32), normal(field(n, seed + 3, 0.002, 0.002), 0.05), np.full((n, n), 0.85, np.float32))


ALL = {
    'oak': lambda: wood('oak', 11, [(0, '#c9a271'), (0.35, '#b98f5e'), (0.62, '#9c7347'), (0.85, '#7a5531'), (1, '#4d331d')]),
    'walnut': lambda: wood('walnut', 23, [(0, '#8d6444'), (0.35, '#744e33'), (0.62, '#573825'), (0.85, '#3d2618'), (1, '#22140c')], rings=16.0, rough=(0.36, 0.56)),
    'terrazzo': terrazzo,
    'travertine': travertine,
    'boucle': cloth,
    'linen': weave,
    'carpet': carpet,
    'leather': leather,
    'bronze': metal,
    'plaster': plaster,
    'books': books,
    'print': print_,
}


def run(k):
    ALL[k]()
    return k


if __name__ == '__main__':
    want = [a for a in sys.argv[1:] if a in ALL] or list(ALL)
    with Pool(4) as p:
        for k in p.imap_unordered(run, want):
            print(k)
