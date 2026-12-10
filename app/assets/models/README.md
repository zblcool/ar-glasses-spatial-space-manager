# 3D model library

Every folder (or loose model file) here shows up in the app as a 3D model. Turn on **3D Model** in the control center and they all come out side by side, each with its own turntable ring, toolbar and exploded view.

Everything here except this README is git-ignored: the models are third-party downloads with their own licenses, and they are big.

## Adding a Sketchfab model

1. On the model's page, check the license (bottom right), then **Download 3D Model → glTF**. You need a free Sketchfab account.
2. Unzip it into a folder here, one folder per model:

   ```
   app/assets/models/
   ├── wheel-loader/
   │   ├── scene.gltf
   │   ├── scene.bin
   │   ├── textures/
   │   └── license.txt
   └── bulldozer/
       ├── scene.gltf
       └── …
   ```

3. Restart the app (or reload it with ⌘R) and turn on **3D Model**.

The app reads the `license.txt` that comes in every Sketchfab download and shows the title, author and license under the model ("by Anton Sereda · CC-BY-NC-4.0"). Creative Commons licenses require that credit, so keep `license.txt` in the folder. With a `.glb` download (no `license.txt`), add one yourself, for example:

```
* title: Wheel Loader
* author: Anton Sereda
* license type: CC-BY-NC-4.0
```

In each folder the app looks for a `.glb` first, then `scene.gltf`, then any other supported file (OBJ, USDZ, FBX, STL, PLY, 3MF, DAE), up to one folder deep. Models are listed in folder-name order, so name the folders to set the order (left to right is the order they are placed: first in front of you, then to the right, then to the left).

## The models this was set up for

| Folder | Model | Author | License |
|---|---|---|---|
| `wheel-loader/` | [Wheel Loader](https://sketchfab.com/3d-models/wheel-loader-0c5474dab70f4003b908280b103c590d) (modelled on a Volvo L220G) | Anton Sereda | CC BY-NC (non-commercial only) |
| `bulldozer/` | [Bulldozer](https://sketchfab.com/3d-models/bulldozer-b06a715d23a7450babac383b8bb7fb0a) | semyon.kan | CC BY |

Check each license on the page when you download: authors can change them.
