# truck: sizes against the reference, and the view from the seat

Written by `app/tests/realism/visibility.mjs`; the reference figures and their sources are in `app/renderer/src/scene/mine/reference.ts`.

| Figure | Model (m) | Reference (m) | Off | Matched |
|---|---|---|---|---|
| height to the top of the cab (transport position) | 3.760 | 3.762 | -0.1 % | yes |
| overall length | 10.900 | 11.432 | -4.7 % | **no** |
| front axle centre to the front of the machine | 1.650 | 3.418 | -51.7 % | **no** |
| front axle to the bogie's front (mid) axle | 5.450 | 4.590 | +18.7 % | **no** |
| bogie: mid axle to rear axle | 1.900 | 1.966 | -3.4 % | yes |
| ground clearance | 0.599 | 0.590 | +1.6 % | yes |
| track (tyre centres, 29.5R25) | 2.660 | 2.687 | -1.0 % | yes |
| width over the body | 3.340 | 3.450 | -3.2 % | yes |
| load-over height (top of the body sides) | 3.570 | 3.178 | +12.3 % | **no** |
| seated eye to the front of the machine | 3.790 | 3.418 | +10.9 % | **no** |

## What the machine hides on the 12 m circle (m of the circle)

| Sector | Ground: masked | Ground: widest masking | Head (1.5 m): masked | Head: widest |
|---|---|---|---|---|
| front | 1.7 | 0.4 | 2.5 | 1.3 |
| left | 0.8 | 0.8 | 1.7 | 1.3 |
| rear | 18.0 | 18.0 | 18.0 | 18.0 |
| right | 0.8 | 0.8 | 1.7 | 0.8 |

Nearest ground seen (from the eye's foot; 12 m means none nearer than the circle): dead ahead 12.0 m ; to the left 3.5 m; to the right 3.4 m; behind 12.0 m.

![The view from the seat](visibility.svg)

## What each rear-view mirror shows from the seat (share of its glass)

| Mirror | Flat / convex | Body | Rear wheels | Rear frame | Own cab and front wheels | Ground and sky |
|---|---|---|---|---|---|---|
| left-flat | flat | 15 % | 12 % | 9 % | 0 % | 64 % |
| left-convex | convex (2.2× the field) | 0 % | 28 % | 0 % | 10 % | 62 % |
| right-flat | flat | 46 % | 6 % | 7 % | 0 % | 41 % |
| right-convex | convex (2.2× the field) | 4 % | 31 % | 1 % | 4 % | 60 % |
