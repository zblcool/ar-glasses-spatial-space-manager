# Holo Room model and light

Models the app's Holo Room in Blender's Python module and bakes its light. Everything is procedural; the
valley outside is the app's own panorama (`app/assets/panorama.jpg`), graded for dusk and day.

```bash
python3.13 -m venv tools/holoroom/build/venv
```

```bash
tools/holoroom/build/venv/bin/pip install bpy numpy pillow scipy oidn
```

Then, from the repository's root, with that Python:

| Step | Writes |
|---|---|
| `exterior.py` | the valley by dusk and by day, for the bake (`build/`) and the window (`room/view-*.webp`) |
| `textures.py` | the surfaces' colour, grain and roughness (`build/tex/`) |
| `bake.py --geometry --shell=3072 --detail=2048` | `room/room.glb`, and `build/room.blend` with the same light-map layout |
| `bake.py --reuse --samples=64 --shell=3072 --detail=2048` | the light of the sky (dusk, day), the lamps, the fire and the projection (`build/light-*.npy`), and the light round each plant (`build/plants-*.json`); over an hour on 4 cores |
| `pack.py` | `room/light-*.webp`, the textures as webp, and `room/room.json` |

The light map's layout differs a little between builds, so after any change to `model.py` run `--geometry`,
then bake with `--reuse`, then `pack.py light`. For a change that touches nothing light-mapped, `bake.py --reuse --export`
writes the GLB again from `build/room.blend` in a second. For a quick look use `--samples=12 --shell=1536 --detail=1024`
(about 4 minutes). `render.py` makes a Cycles picture of the hall, to compare the app with.

The hall is `model.py`, its shapes come from `kit.py` (turned, draped, sewn, unrolled for the light map) and its plants from
`plants.py`. The leaves are too many and too thin for a light map: each plant is an object `plant-<name>`, and the bake sets a
white ball in its place and keeps what light it gets from each side. The fire and the projection have one colour each, so
their maps are grey, and the app puts the two into one texture. `room.glb` keeps its numbers in 16 and 8 bits
(`squeeze` in `bake.py`), which moves no point by more than 0.4 mm.

The app draws front faces only, and sees the sky wherever two parts don't meet. After a change to the model run
`npm run test:e2e -- room` in `app/`: it looks for such gaps from every corner.

Frame: metres, floor at 0, the viewer's start at the origin looking along Blender's +Y (the app's -Z).
