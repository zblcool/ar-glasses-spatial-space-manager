"""Makes the app's pictures from what bake.py and textures.py wrote: light maps denoised, their seams
filled, cube-root coded to 8 bits (light = range * v^3); the materials' maps; the table (room.json) of the
materials, the maps' ranges and the light round each plant.

  python tools/holoroom/pack.py [light] [tex]      → app/assets/public/room/

Needs Intel's Open Image Denoise, which comes inside the bpy module (or in the oidn package).
"""
import ctypes
import glob
import importlib.util
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

sys.path.insert(0, str(Path(__file__).resolve().parent))
from materials import MATERIALS

HERE = Path(__file__).resolve().parent
BUILD = HERE / 'build'
OUT = HERE.parents[1] / 'app/assets/public/room'
TOP = 12.0
ONE = re.compile('-(holo|fire)$')
rng = np.random.default_rng(3)


class Denoiser:
    def __init__(self):
        for mod, tbb, lib in (('oidn', 'lib.linux.x64/libtbb.so.12*', 'lib.linux.x64/libOpenImageDenoise.so.*'), ('bpy', 'lib/libtbb.so.12', 'lib/libOpenImageDenoise.so.*')):
            spec = importlib.util.find_spec(mod)
            if not spec:
                continue
            root = Path(spec.origin).parent
            t, l = glob.glob(str(root / tbb)), glob.glob(str(root / lib))
            if t and l:
                ctypes.CDLL(t[0], mode=ctypes.RTLD_GLOBAL)
                self.lib = ctypes.CDLL(l[0])
                break
        L = self.lib
        for f, res in (('oidnNewDevice', ctypes.c_void_p), ('oidnNewFilter', ctypes.c_void_p)):
            getattr(L, f).restype = res
        self.dev = ctypes.c_void_p(L.oidnNewDevice(0))
        L.oidnCommitDevice(self.dev)

    def error(self):
        m = ctypes.c_char_p()
        self.lib.oidnGetDeviceError(self.dev, ctypes.byref(m))
        return m.value

    def run(self, a, kind=b'RTLightmap'):
        L = self.lib
        a = np.ascontiguousarray(a, np.float32)
        out = np.empty_like(a)
        h, w = a.shape[:2]
        f = ctypes.c_void_p(L.oidnNewFilter(self.dev, kind))
        for name, arr in ((b'color', a), (b'output', out)):
            L.oidnSetSharedFilterImage(f, name, arr.ctypes.data_as(ctypes.c_void_p), 3, ctypes.c_size_t(w), ctypes.c_size_t(h), ctypes.c_size_t(0), ctypes.c_size_t(0), ctypes.c_size_t(0))
        if kind == b'RT':
            (getattr(L, 'oidnSetFilterBool', None) or L.oidnSetFilter1b)(f, b'hdr', True)
        L.oidnCommitFilter(f)
        L.oidnExecuteFilter(f)
        L.oidnReleaseFilter(f)
        e = self.error()
        if e:
            raise RuntimeError(e.decode())
        return out


def fill(a, mask, reach=None):
    """Texels nothing was baked into take their nearest neighbour's light."""
    d, (iy, ix) = ndi.distance_transform_edt(~mask, return_indices=True)
    out = a[iy, ix]
    if reach:
        out[d > reach] = 0
    return out


def lights():
    dn = Denoiser()
    info = {}
    for f in sorted(BUILD.glob('light-*.npy')):
        name = f.stem[6:]
        a = np.load(f)
        mask = a[..., 3] > 0.5
        rgb = np.maximum(np.nan_to_num(a[..., :3]), 0)
        if ONE.search(name):
            # One colour of light: how much of it (the app mixes the two in one texture).
            rgb = np.repeat((rgb @ np.array([0.25, 0.55, 0.20], np.float32))[..., None], 3, -1)
        # Fireflies: no texel far brighter than the middle of its neighbours.
        med = np.stack([ndi.median_filter(rgb[..., i], 3) for i in range(3)], -1)
        rgb = np.minimum(rgb, med * 4 + 0.02)
        den = dn.run(fill(rgb, mask))
        den = fill(np.maximum(den, 0), mask, 12)
        # (over TOP it is a lamp shade's inside or the like: white anyway)
        top = min(max(float(np.percentile(den[mask].max(-1), 99.8)), 0.01), TOP)
        v = np.cbrt(np.clip(den / top, 0, 1)) * 255
        v += (rng.random(v.shape[:2], np.float32)[..., None] if ONE.search(name) else rng.random(v.shape, np.float32)) - 0.5
        Image.fromarray(np.clip(v + 0.5, 0, 255).astype(np.uint8)).save(OUT / f'light-{name}.webp', quality=92, method=5)
        info[name] = round(top, 4)
        print(name, 'range', round(top, 3), 'mean', round(float(den[mask].mean()), 4), (OUT / f'light-{name}.webp').stat().st_size // 1024, 'kB', flush=True)
    return info


def textures():
    used = {d['tex'] for d in MATERIALS.values() if 'tex' in d}
    for t in sorted(used):
        big = t in ('oak', 'walnut', 'terrazzo', 'travertine')
        for kind, q in (('albedo', 84), ('normal', 88), ('orm', 80)):
            im = Image.open(BUILD / f'tex/{t}_{kind}.png').convert('RGB')
            if kind == 'orm' and big:
                im = im.resize((1024, 1024), Image.LANCZOS)
            im.save(OUT / f'{t}_{kind}.webp', quality=q, method=5)
    print('textures', sum(p.stat().st_size for p in OUT.glob('*_*.webp')) // 1024, 'kB')


def main():
    what = [a for a in sys.argv[1:] if not a.startswith('-')] or ['light', 'tex']
    table = OUT / 'room.json'
    old = json.loads(table.read_text()) if table.exists() else {}
    light = lights() if 'light' in what else old.get('light', {})
    if 'tex' in what:
        textures()
    mats = {k: {n: v for n, v in d.items() if n not in ('group',)} | ({'group': d['group']} if 'group' in d else {}) for k, d in MATERIALS.items()}
    plants = {g.stem[7:]: json.loads(g.read_text()) for g in sorted(BUILD.glob('plants-*.json'))}
    table.write_text(json.dumps({'light': light, 'plants': {k: {g: v[k] for g, v in plants.items()} for k in next(iter(plants.values()), {})}, 'materials': mats}, indent=1) + '\n')


main()
