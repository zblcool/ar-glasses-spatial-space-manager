# The curved display: what is Apple's, what is an estimate

The scene (`app/renderer/src/scene/spatial/`) is built after visionOS's Mac Virtual Display, the curved
one of visionOS 2.2 and later, seen in an environment. Apple publishes some of its figures. The rest were
worked out or estimated. Nothing of Apple's is copied: the lake is computed (`tools/environment/bake.cpp`),
the stand-in desktop, its icons and the controls are drawn in code, and the names on them are made up, bar
"Mac Virtual Display", "Standard", "Wide" and "Ultrawide", which say what they do.

## Published by Apple

| What | Apple's figure | Here |
|---|---|---|
| Shapes | Standard 16:9, Wide 21:9, Ultrawide 32:9 | the same three |
| Desktop behind them | Wide up to 3360 × 1440 points, Ultrawide up to 5120 × 1440 (6720 × 2880 and 10240 × 2880 pixels) | the virtual display is made 2560, 3360 or 5120 × 1440 points (`CURVED_SIZE`) |
| Curved | all three, and they "can wrap around your workspace as you increase their size" | one cylinder for all three: resizing wraps it further round, up to 200° |
| Choosing a shape | "tap Mac Virtual Display above the window, then choose Standard, Wide or Ultrawide" | the same, in the same place |
| Controls | window bar under the window, the dot beside it that becomes a close button, a curved handle at a lower corner when you look at it | the same (a pointer or a tracked hand looks for you) |
| Points | 1360 to a metre at 1 m; a window keeps its size to the eye as it moves away ("dynamic scale") | `POINTS_PER_METRE`, `SpatialScene.readBack` |
| Room between controls | centres at least 60 points apart | the shape menu's are 171 apart. The bar and its dot are closer, as visionOS's own are |
| Immersion | the Digital Crown, from about 120° in front of you to all round | the wheel over the scenery, 120° to 360° |
| Glass | lets the background's light and colour through, keeps white lettering readable on any of it | the scenery behind, blurred, its brightness pulled in (`ui/glass.ts`) |

Sources: Apple's *Use your Mac with Apple Vision Pro* ([support.apple.com/118521](https://support.apple.com/en-us/118521)),
the Apple Vision Pro user guide ([Mac Virtual Display](https://support.apple.com/guide/apple-vision-pro/tan357ede966/visionos),
[windows](https://support.apple.com/guide/apple-vision-pro/dev009366408/visionos)) and the Human Interface Guidelines
([immersive experiences](https://developer.apple.com/design/human-interface-guidelines/immersive-experiences),
[materials](https://developer.apple.com/design/human-interface-guidelines/materials),
[windows](https://developer.apple.com/design/human-interface-guidelines/windows)).

## Not published: estimates

| What | Here | Why |
|---|---|---|
| Radius of the curve | the display's distance (`CURVE_RADIUS` = 1) | The axis through the viewer is the one radius at which every part is equally sharp and equally large, whatever the shape |
| Distance and size at first | 1.75 m, 0.6 of that high (33°) | An ultrawide then goes 122° round you |
| Corners, bar, dot, handle, name | `CHROME` in `ui/SpatialChrome.ts`, in points | By eye, from what visionOS looks like |
| How long it takes to unroll to another shape | 0.65 s, easing out | By eye |
| The lake | a snowy volcano over a forested lake, stones at your feet | In the manner of a mountain-lake environment; not a model of a real place |

Change `CURVE_RADIUS`, `DEFAULT_SPATIAL` (`SpatialScene.ts`) or `CHROME` if you can measure them on a headset.

## Making the pictures again

`node tools/environment/bake.mjs` renders the lake by day and at dusk (8192 × 4096) and the mask of its water into
`app/assets/public/env/`: terrain worn by simulated rain, about a million conifers, a sky with one scattering of
sunlight and two decks of cloud, a stone beach and a reflecting lake. It takes g++, ffmpeg and some minutes.
