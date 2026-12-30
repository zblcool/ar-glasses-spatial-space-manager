"""The view out of the holo room's glazing, from the panorama photo (app/assets/panorama.jpg): two
gradings of it, dusk and day, and the sky they light the room with.

  python tools/holoroom/exterior.py            (needs numpy, pillow, scipy)

Writes app/assets/public/room/view-{dusk,day}.webp (the picture, SPAN_DEG wide, its middle ahead) and
tools/holoroom/build/world-{dusk,day}.npy (a linear equirectangular world for the bake, build.py).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'app/assets/public/room'
BUILD = Path(__file__).resolve().parent / 'build'
# How far round the photo goes (degrees), and where its horizon is (share of its height from the top).
SPAN_DEG = 136.0
HORIZON = 0.52
# --fast: a quarter-size look (writes the preview and the dusk world only).
FAST = '--fast' in sys.argv
W = 2048 if FAST else 8192
H = 640 if FAST else 2560
rng = np.random.default_rng(7)


def lin(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, None)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hexlin(h):
    return lin(np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255)


def lum(c):
    return c @ np.array([0.2126, 0.7152, 0.0722], np.float32)


# The snow peaks behind the front ridge are as light as the clouds: roughly where their skyline is
# (share of the width, share of the height), so the ridge finder follows them and not the front ridge.
PEAKS = [(262, 158), (283, 146), (300, 158), (335, 144), (352, 162), (390, 170), (430, 160), (470, 160), (500, 152), (520, 155), (542, 143), (560, 152),
         (607, 146), (630, 158), (645, 168), (662, 160), (683, 148), (700, 168), (735, 180), (778, 172), (800, 185), (830, 180), (865, 172), (905, 182), (940, 198)]


def sky_mask(img):
    """1 in the sky, 0 on the land, with a soft edge along the ridge: the ridge is the cheapest path across the picture."""
    w, h = 2048, 640
    L = np.asarray(Image.fromarray((srgb(img) * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS), np.float32).mean(2) / 255
    cs = np.cumsum(np.vstack([np.zeros((1, w), np.float32), L]), 0)
    cost = np.full((h, w), 1e3, np.float32)
    for y in range(50, 340):
        above = (cs[y] - cs[y - 10]) / 10
        below = (cs[y + 5] - cs[y]) / 5
        cost[y] = 1 - (above - below) * 2.2 + (y - 60) / 280 * 0.25
    px, py = zip(*PEAKS)
    xs = np.arange(px[0], px[-1])
    guide = np.interp(xs, px, py)
    off = np.abs(np.arange(h)[:, None] - guide[None])
    cost[:, xs] += np.clip(off - 5, 0, None) * 0.12
    D = cost.copy()
    P = np.zeros((h, w), np.int32)
    for x in range(1, w):
        best = np.full(h, 1e9, np.float32)
        for d in range(-9, 10):
            s = np.full(h, 1e9, np.float32)
            if d >= 0:
                s[d:] = D[: h - d, x - 1] + d * 0.012
            else:
                s[:d] = D[-d:, x - 1] - d * 0.012
            m = s < best
            best[m] = s[m]
            P[m, x] = d
        D[:, x] = cost[:, x] + best
    y = int(D[:, -1].argmin())
    top = np.zeros(w, np.float32)
    for x in range(w - 1, -1, -1):
        top[x] = y
        y -= P[y, x]
    top = np.interp((np.arange(W) + 0.5) / W * w - 0.5, np.arange(w), top) * H / h
    m = 1 - np.clip(np.arange(H, dtype=np.float32)[:, None] - top[None] + 0.5, 0, 1)
    # Along the ridge, by brightness too: tree tops and rock edges finer than the path.
    Lf = lum(img)
    near = np.exp(-((np.arange(H)[:, None] - top[None]) / (H * 0.006)) ** 2)
    ref = ndi.uniform_filter(Lf, (int(H * 0.03), int(W * 0.01)))
    m = m * (1 - near) + near * smooth(0.85, 1.05, Lf / ref) * (0.35 + 0.65 * m) + 0
    return ndi.gaussian_filter(np.clip(m, 0, 1), 1.0 * W / 8192), top


def lights(land_rgb, top):
    """Where the valley's houses are (white walls, red roofs among the green): lamps to stamp there."""
    y0, y1 = int(H * 0.52), int(H * 0.72)
    a = land_rgb[y0:y1]
    L = lum(a)
    warm = a[..., 0] - a[..., 1]
    local = ndi.uniform_filter(L, 41)
    score = np.clip((L - local * 1.7 - 0.05) * 3, 0, 1) + np.clip(warm * 6, 0, 1)
    score[:, : int(W * 0.04)] *= 0.2
    # The big farmhouse in the middle: a few lit windows, not a roof of lamps.
    fx, fy = (np.arange(W) / W)[None], (np.arange(y0, y1) / H)[:, None]
    farm = (fx > 0.515) & (fx < 0.610) & (fy > 0.57)
    score *= np.where(farm, 0.0, 1.0)
    # The village lies this side of the hills; above it only a scatter of farms.
    score *= np.where(fy < 0.545, 0.25, 1.0)
    p = score.ravel() ** 1.5
    p /= p.sum()
    n = 1100
    idx = rng.choice(p.size, n, replace=False, p=p)
    ys, xs = np.unravel_index(idx, score.shape)
    # The farmhouse's own windows and yard lamp.
    fx = np.array([0.5315, 0.5335, 0.5372, 0.5395, 0.5545, 0.5590, 0.5012])
    fy = np.array([0.674, 0.674, 0.674, 0.675, 0.662, 0.660, 0.655])
    return np.append(xs, (fx * W).astype(int)), np.append(ys + y0, (fy * H).astype(int))


def grade_dusk(img, sky, top):
    yy = np.arange(H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :] / W
    L = lum(img)
    # A scrap of dark cloud by the right-hand peak looks like smoke in the evening light: smoothed away.
    dx, dy = (xx - 0.8175) / 0.017, (yy / H - 0.248) / 0.078
    wisp = np.clip(1.6 - 1.6 * np.hypot(dx, dy), 0, 1) * sky
    x0, x1, y0, y1 = int(W * 0.77), int(W * 0.865), int(H * 0.14), int(H * 0.36)
    part = L[y0:y1, x0:x1]
    keep = 1 - np.clip(1.4 - 1.0 * np.hypot(dx, dy), 0, 1)[y0:y1, x0:x1]
    keep = keep * (sky[y0:y1, x0:x1] > 0.95) + 1e-4
    s_ = (H * 0.05, W * 0.012)
    L = L.copy()
    L[y0:y1, x0:x1] = part + (ndi.gaussian_filter(part * keep, s_) / ndi.gaussian_filter(keep, s_) - part) * wisp[y0:y1, x0:x1]
    # Height over the horizon, 0 at the horizon to 1 at the picture's top.
    up = np.clip((HORIZON * H - yy) / (HORIZON * H), 0, 1)
    # The afterglow is to the right of the middle, behind the big peak.
    glow = np.exp(-((xx - 0.66) / 0.30) ** 2)
    low = hexlin('#ffb27a') * 1.15
    mid = hexlin('#d98a8c') * 0.62
    high = hexlin('#41619a') * 0.42
    zen = hexlin('#1c3364') * 0.30
    u = up[..., None]
    g = np.where(u < 0.35, low + (mid - low) * smooth(0.12, 0.42, u), 0)
    g = low * (1 - smooth(0.10, 0.36, u)) + mid * smooth(0.10, 0.36, u) * (1 - smooth(0.34, 0.66, u)) + high * smooth(0.34, 0.66, u) * (1 - smooth(0.66, 1.0, u)) + zen * smooth(0.66, 1.0, u)
    cool = hexlin('#5b78ab') * 0.42 * (1 - 0.45 * smooth(0.2, 1.0, u))
    w = (0.30 + 0.70 * glow)[..., None]
    base = cool * (1 - w) + g * w
    # Clouds: their light and dark kept, lit from under near the glow, slate against the blue.
    Ls = ndi.gaussian_filter(L, 2)
    c = np.clip((Ls - 0.30) / 0.60, 0, 1)
    tex = 0.42 + 0.95 * c
    under = hexlin('#ff9a6b') * 0.55
    lit = (smooth(0.35, 0.95, c) * (1 - smooth(0.35, 0.95, up)) * (0.25 + 0.75 * glow))[..., None]
    detail = np.clip(L / np.maximum(Ls, 1e-3), 0.7, 1.4)
    s = (base * tex[..., None] + under * lit * 0.55) * detail[..., None]

    # Land: night-blue, the farther the hazier; the last light on the high rock.
    skyline = ndi.gaussian_filter1d(top, W * 0.035)
    depth = np.clip((yy - skyline[None, :]) / (H * 0.30), 0, 1)
    grey = L[..., None] * np.array([1.0, 1.0, 1.0], np.float32)
    col = img * 0.45 + grey * 0.55
    land = col * hexlin('#8aa4d6') * 0.34
    haze = hexlin('#7d86ae') * 0.17 + hexlin('#e39a7c') * 0.10 * glow[..., None]
    hz = np.where(yy < HORIZON * H, 0.62 - 0.35 * depth, np.clip(0.34 - (yy - HORIZON * H) / (H * 0.16) * 0.34, 0, 1))
    land = land * (1 - hz[..., None] * 0.85) + haze * hz[..., None]
    rock = smooth(0.06, 0.30, L) * smooth(0.40, 0.12, yy / H) * (yy < HORIZON * H)
    land += (hexlin('#ff9c86') * 0.26)[None, None] * (rock * (0.35 + 0.65 * glow))[..., None]
    # The meadow in front goes dark.
    fore = smooth(0.60, 1.0, yy / H)
    land *= (1 - 0.45 * fore)[..., None]
    out = s * sky[..., None] + land * (1 - sky[..., None])

    # The valley's lamps.
    lx, ly = lights(img, top)
    lamp = np.zeros((H, W, 3), np.float32)
    tint = np.array([[1.0, 0.62, 0.28], [1.0, 0.72, 0.42], [1.0, 0.82, 0.62], [0.9, 0.95, 1.0]], np.float32)
    k = rng.choice(4, len(lx), p=[0.45, 0.33, 0.17, 0.05])
    near = smooth(0.52, 0.70, ly / H)
    e = np.exp(rng.normal(0, 0.7, len(lx))) * (0.8 + 2.2 * near)
    e[-7:] = 5
    k[-7:] = 1
    np.add.at(lamp, (ly, lx), tint[k] * e[:, None])
    r = W / 8192
    lamp *= r * r
    core = np.stack([ndi.gaussian_filter(lamp[..., i], 1.15 * max(r, 0.5)) for i in range(3)], -1) * 9
    halo = np.stack([ndi.gaussian_filter(lamp[..., i], 6 * r) for i in range(3)], -1) * 14
    wide = np.stack([ndi.gaussian_filter(lamp[..., i], 36 * r) for i in range(3)], -1) * 22
    return out + (core + halo + wide) * (1 - sky[..., None])


def world(view, zenith, ground, name):
    """The graded picture set into a full sphere (2048 x 1024, linear): sky above it, dark ground below."""
    w, h = 2048, 1024
    lonw = int(w * SPAN_DEG / 360)
    vis = SPAN_DEG * H / W
    latpx = int(h * vis / 180)
    img = np.stack([ndi.zoom(view[..., i], (latpx / H, lonw / W), order=1) for i in range(3)], -1)
    out = np.zeros((h, w, 3), np.float32)
    y0 = int(h / 2 - latpx * HORIZON)
    top = ndi.uniform_filter1d(img[:6].mean(0), 81, axis=0)
    # Beyond the photo's sides: it, mirrored.
    x0 = (w - lonw) // 2
    idx = np.abs(((np.arange(w) - x0) + lonw) % (2 * lonw) - lonw)
    idx = np.clip(lonw - 1 - idx, 0, lonw - 1)[::1]
    src = np.where((np.arange(w) >= x0) & (np.arange(w) < x0 + lonw), np.arange(w) - x0, idx)
    out[y0:y0 + latpx] = img[:, src]
    t = (np.arange(y0) / y0)[:, None, None]
    out[:y0] = zenith * (1 - smooth(0.2, 1, t)) + top[src][None] * smooth(0.2, 1, t)
    b = np.arange(h - y0 - latpx)[:, None, None] / 40
    out[y0 + latpx:] = img[-4:].mean((0, 1)) * np.exp(-b) + ground * (1 - np.exp(-b))
    BUILD.mkdir(exist_ok=True)
    np.save(BUILD / f'world-{name}.npy', out.astype(np.float32))


def save(a, name, q=86):
    # Dithered to 8 bits, so the dark sky doesn't band.
    d = (rng.random(a.shape, np.float32) - rng.random(a.shape, np.float32)) * 0.5
    im = Image.fromarray(np.clip(srgb(a) * 255 + d + 0.5, 0, 255).astype(np.uint8))
    im.save(OUT / f'{name}.webp', quality=q, method=6)
    return im


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    src = Image.open(ROOT / 'app/assets/panorama.jpg').convert('RGB').resize((W, H), Image.LANCZOS)
    img = lin(np.asarray(src, np.float32) / 255).astype(np.float32)
    sky, top = sky_mask(img)
    dusk = grade_dusk(img, sky, top)
    BUILD.mkdir(exist_ok=True)
    Image.fromarray(np.clip(srgb(dusk) * 255, 0, 255).astype(np.uint8)).resize((2048, 640), Image.LANCZOS).save(BUILD / 'dusk-preview.jpg', quality=92)
    if FAST:
        world(dusk, hexlin('#172a55') * 0.24, hexlin('#1a2130') * 0.3, 'dusk')
        return
    save(dusk, 'view-dusk')
    world(dusk, hexlin('#172a55') * 0.24, hexlin('#1a2130') * 0.3, 'dusk')
    save(img, 'view-day', 82)
    world(np.where(img > 0.8, img * 1.6, img), hexlin('#7fa6d8') * 1.0, hexlin('#4b5a34') * 0.6, 'day')


main()
