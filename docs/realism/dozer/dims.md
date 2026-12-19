# dozer: sizes against the reference, and the view from the seat

Written by `app/tests/realism/visibility.mjs`; the reference figures and their sources are in `app/renderer/src/scene/mine/reference.ts`.

| Figure | Model (m) | Reference (m) | Off | Matched |
|---|---|---|---|---|
| height to the top of the cab (ROPS) | 4.350 | 4.406 | -1.3 % | yes |
| height to the top of the exhaust stack | 4.346 | 4.356 | -0.2 % | yes |
| track gauge | 2.550 | 2.550 | +0.0 % | yes |
| track shoe width | 0.710 | 0.610 | +16.4 % | yes |
| length of track on ground | 3.670 | 3.880 | -5.4 % | **no** |
| ground clearance | 0.680 | 0.725 | -6.2 % | **no** |
| blade width over the end bits (SU) | 4.900 | 4.940 | -0.8 % | yes |
| blade height (SU) | 1.950 | 2.120 | -8.0 % | **no** |
| overall length with the SU blade, no ripper | 7.585 | 7.416 | +2.3 % | yes |
| cutting edge ahead of the front of the tracks | 2.740 | 2.092 | +31.0 % | **no** |

## What the machine hides on the 12 m circle (m of the circle)

| Sector | Ground: masked | Ground: widest masking | Head (1.5 m): masked | Head: widest |
|---|---|---|---|---|
| front | 16.3 | 16.3 | 1.3 | 0.4 |
| left | 1.3 | 1.3 | 1.3 | 1.3 |
| rear | 0.0 | 0.0 | 0.0 | 0.0 |
| right | 1.3 | 1.3 | 1.3 | 1.3 |

Nearest ground seen (from the eye's foot; 12 m means none nearer than the circle): dead ahead 12.0 m ; to the left 3.4 m; to the right 3.4 m; behind 7.6 m.

![The view from the seat](visibility.svg)
