# dozer: sizes against the reference, and the view from the seat

Written by `app/tests/realism/visibility.mjs`; the reference figures and their sources are in `app/renderer/src/scene/mine/reference.ts`.

| Figure | Model (m) | Reference (m) | Off | Matched |
|---|---|---|---|---|
| height to the top of the cab (ROPS) | 4.350 | 4.406 | -1.3 % | yes |
| height to the top of the exhaust stack | 4.351 | 4.356 | -0.1 % | yes |
| track gauge | 2.550 | 2.550 | +0.0 % | yes |
| track shoe width | 0.710 | 0.610 | +16.4 % | yes |
| length of track on ground | 3.880 | 3.880 | +0.0 % | yes |
| ground clearance | 0.720 | 0.725 | -0.7 % | yes |
| blade width over the end bits (SU) | 4.900 | 4.940 | -0.8 % | yes |
| blade height (SU) | 2.120 | 2.120 | +0.0 % | yes |
| overall length with the SU blade, no ripper | 7.255 | 7.416 | -2.2 % | yes |
| cutting edge ahead of the front of the tracks | 2.200 | 2.092 | +5.2 % | yes |
| track pitch (shoe to shoe) | 0.261 | 0.260 | +0.5 % | yes |
| grouser height | 0.093 | 0.093 | +0.0 % | yes |

## What the machine hides on the 12 m circle (m of the circle)

| Sector | Ground: masked | Ground: widest masking | Head (1.5 m): masked | Head: widest |
|---|---|---|---|---|
| front | 16.3 | 16.3 | 2.9 | 0.8 |
| left | 1.7 | 1.3 | 1.7 | 1.3 |
| rear | 0.0 | 0.0 | 0.0 | 0.0 |
| right | 1.7 | 1.3 | 1.7 | 1.3 |

Nearest ground seen (from the eye's foot; 12 m means none nearer than the circle): dead ahead 12.0 m ; to the left 3.5 m; to the right 3.5 m; behind 7.6 m.

![The view from the seat](visibility.svg)
