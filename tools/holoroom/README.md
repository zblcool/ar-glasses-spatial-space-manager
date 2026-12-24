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
| `bake.py --reuse --samples=64 --shell=3072 --detail=2048` | the light of the sky (dusk, day), the lamps and the projection (`build/light-*.npy`); about an hour on 4 cores |
| `pack.py` | `room/light-*.webp`, the textures as webp, and `room/room.json` |

The light map's layout differs a little between builds, so after any change to `model.py` run `--geometry`,
then bake with `--reuse`, then `pack.py light`. For a change that touches nothing light-mapped, `bake.py --reuse --export`
writes the GLB again from `build/room.blend` in a second. For a quick look use `--samples=12 --shell=1536 --detail=1024`
(about 4 minutes). `render.py` makes a Cycles picture of the hall, to compare the app with.

Frame: metres, floor at 0, the viewer's start at the origin looking along Blender's +Y (the app's -Z).
