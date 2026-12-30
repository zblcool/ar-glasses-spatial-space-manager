# The curved display: what is Apple's, what is measured, what is an estimate

The scene (`app/renderer/src/scene/spatial/`) is built after visionOS's Mac Virtual Display, the curved
one of visionOS 2.2 and later, seen in an environment. Apple publishes some of its figures; most of the rest
was measured from Apple's own film of it; a few are estimates. Nothing of Apple's is copied: the lake is computed
(`tools/environment/bake.cpp`), the stand-in desktop, its icons and the controls are drawn in code, and the names
on them are made up, bar "Mac Virtual Display", "Standard", "Wide" and "Ultrawide", which say what they do.

## Published by Apple

| What | Apple's figure | Here |
|---|---|---|
| Shapes | Standard 16:9, Wide 21:9, Ultrawide 32:9 | the same three |
| Desktop behind them | Wide up to 3360 × 1440 points, Ultrawide up to 5120 × 1440 (6720 × 2880 and 10240 × 2880 pixels) | the virtual display is made 2560, 3360 or 5120 × 1440 points (`CURVED_SIZE`) |
| Curved | all three, and they "can wrap around your workspace as you increase their size" | one curve for all three (measured, below): resizing wraps it further round, an ultrawide up to 156° |
| Choosing a shape | "tap Mac Virtual Display above the window, then choose Standard, Wide or Ultrawide" | the same, in the same place, in the same drop-down menu |
| Controls | window bar under the window, the dot beside it that becomes a close button, a curved handle at a lower corner when you look at it | the same (a pointer or a tracked hand looks for you) |
| Points | 1360 to a metre at 1 m; a window keeps its size to the eye as it moves away ("dynamic scale") | `POINTS_PER_METRE`, `SpatialScene.readBack` |
| Room between controls | centres at least 60 points apart | the menu's rows are 59 apart, as measured in Apple's own. The bar's dot is 102 from its middle |
| Immersion | the Digital Crown, from about 120° in front of you to all round | the wheel over the scenery, 120° to 360° |
| Glass | lets the background's light and colour through, keeps white lettering readable on any of it | the scenery behind, and for the menu the display's own picture, blurred, its brightness pulled in (`ui/glass.ts`) |

Sources: Apple's *Use your Mac with Apple Vision Pro* ([support.apple.com/118521](https://support.apple.com/en-us/118521)),
the Apple Vision Pro user guide ([Mac Virtual Display](https://support.apple.com/guide/apple-vision-pro/tan357ede966/visionos),
[windows](https://support.apple.com/guide/apple-vision-pro/dev009366408/visionos)) and the Human Interface Guidelines
([immersive experiences](https://developer.apple.com/design/human-interface-guidelines/immersive-experiences),
[materials](https://developer.apple.com/design/human-interface-guidelines/materials),
[windows](https://developer.apple.com/design/human-interface-guidelines/windows)).

## Measured from Apple's film

[apple.com/apple-vision-pro](https://www.apple.com/apple-vision-pro/) shows a Mac being connected, the menu opened and
Wide changed for Ultrawide, filmed from behind the wearer (30 frames a second, 1800 × 1100). The camera and the display
were recovered together from two of its frames: 75 points along the display's top and bottom edges and four of its corners,
fitted by least squares to a cylinder seen in perspective, with one radius for both shapes. The fit leaves **0.42 pixel**
(root mean square) at a radius of **2.77 ± 0.02** heights, and ten different starting points all end there. At 2.6 or 2.9
it is 0.6 to 0.7 pixel, at 2.4 or 3.2 over 1.2. Let each shape have its own and it is hardly better (0.41): 2.75 for
Ultrawide, 2.84 ± 0.04 for Wide, of which less of the arc is to be seen. So one radius is the simplest reading, not a proven one.
The ± is of the fit alone; it takes the film to be free of lens distortion and cropping.

Rendered from the recovered cameras, this scene's display edges lie on Apple's at those 75 points to about **0.5 pixel**
(root mean square; the worst is 1.6) in a picture 1800 pixels wide.

| What | Measured | Here |
|---|---|---|
| Radius of the curve | 2.77 heights of the display, Wide and Ultrawide together | `CURVE_RADIUS` = 2.76, for all three (Standard isn't in the film) |
| Arc | Wide 48.5°, Ultrawide 73.9° of the circle | the same |
| Corners | about 1.2 % of the height | `CHROME.corner` = 10 points at the usual size |
| The name | 250 × 44 points, blue badge, `›`; pressed, a white plate and `⌄` | `CHROME.name` |
| The menu | 324 × 185 points, three rows 59 apart, its top level with the display's; a tick, the name, a sign of the shape | `CHROME.menu` |
| The bar | 135 to 140 points long, 9 to 10 high | 140 × 10 |
| The menu opening | grows from its top edge in 0.2 s while the name turns white; goes in under 0.1 s | `MENU_S` |
| Changing shape | controls gone at once; blurred over 0.36 s; the width follows a critically damped spring (12 rad/s) from 0.33 s; the new picture comes through at 0.80 s and is sharp at 1.25 s; the name is back at 1.42 s | `CHANGE`, `SPRING`, `BLUR` |
| Appearing | from a quarter of its size, faint, to all of it in 0.42 s; the name after 0.5 s | `APPEAR` |

Checked against three stills of people's own recordings through the headset (visionOS 2.2, ultrawide, two of them in an
environment). They fit less tightly (3 pixels): radius 2.2 to 3.0 heights, the viewer 1.5 to 2.0 heights away, so nearer
than the curve's centre. The name stands a little higher there (42 to 50 points from the display to its middle, against
29 to 36 in the film); here it is 40. The bar's middle is 31 points under the display (film 28, recordings 34 to 38).

## Estimates

| What | Here | Why |
|---|---|---|
| Distance and size at first | 1.75 m, 0.6 of that high (33°) | 1.67 heights away, inside the recordings' 1.5 to 2.0. An ultrawide then goes 112° round you |
| Standard's curve | the same radius | Apple says it is curved; the other two share one |
| The dot and the handle | 14 points, 25 from the bar; an arc round the corner | from the recordings (the dot), and by eye (the handle: in none of them) |
| Waiting for the computer | "Connecting…" where the display will be; a change of shape stays blurred until the new picture is there (at most 6 s) | The film cuts this short; macOS takes a second or two to make a display |
| The lake | a snowy volcano over a forested lake, stones at your feet | In the manner of a mountain-lake environment; not a model of a real place |

A radius in heights means the display keeps its form at any size: larger, it reaches further round you. Whether visionOS
also re-bends it as it is moved or resized can't be told from the film.

## Making the pictures again

`node tools/environment/bake.mjs` renders the lake by day and at dusk (8192 × 4096) and the mask of its water into
`app/assets/public/env/`: terrain worn by simulated rain, about a million conifers, a sky with one scattering of
sunlight and two decks of cloud, a stone beach and a reflecting lake. It takes g++, ffmpeg and some minutes.
