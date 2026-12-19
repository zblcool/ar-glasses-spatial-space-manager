# truck: sizes against the reference, and the view from the seat

Written by `app/tests/realism/visibility.mjs`; the reference figures and their sources are in `app/renderer/src/scene/mine/reference.ts`.

| Figure | Model (m) | Reference (m) | Off | Matched |
|---|---|---|---|---|
| height to the top of the cab (transport position) | 3.760 | 3.762 | -0.1 % | yes |
| overall length | 11.431 | 11.432 | -0.0 % | yes |
| front axle centre to the front of the machine | 3.418 | 3.418 | +0.0 % | yes |
| front axle to the bogie's front (mid) axle | 4.590 | 4.590 | +0.0 % | yes |
| bogie: mid axle to rear axle | 1.966 | 1.966 | +0.0 % | yes |
| ground clearance | 0.600 | 0.590 | +1.7 % | yes |
| track (tyre centres, 29.5R25) | 2.660 | 2.687 | -1.0 % | yes |
| width over the body | 3.340 | 3.450 | -3.2 % | yes |
| load-over height (top of the body sides) | 3.178 | 3.178 | +0.0 % | yes |
| seated eye to the front of the machine | 3.418 | 3.418 | +0.0 % | yes |
| turning radius (outside of the front tyre, full lock) | 8.637 | 8.636 | +0.0 % | yes |

## What the machine hides on the 12 m circle (m of the circle)

| Sector | Ground: masked | Ground: widest masking | Head (1.5 m): masked | Head: widest |
|---|---|---|---|---|
| front | 0.8 | 0.4 | 2.5 | 1.3 |
| left | 0.8 | 0.8 | 1.7 | 1.3 |
| rear | 17.6 | 17.6 | 17.6 | 17.6 |
| right | 0.8 | 0.8 | 1.7 | 0.8 |

Nearest ground seen (from the eye's foot; 12 m means none nearer than the circle): dead ahead 10.6 m ; to the left 4.9 m; to the right 4.9 m; behind 12.0 m.

![The view from the seat](visibility.svg)

## What each rear-view mirror shows from the seat (share of its glass)

| Mirror | Flat / convex | Body | Rear wheels | Rear frame | Own cab and front wheels | Ground and sky |
|---|---|---|---|---|---|---|
| left-flat | flat | 22 % | 20 % | 2 % | 0 % | 56 % |
| left-convex | convex (2.2× the field) | 0 % | 16 % | 0 % | 26 % | 58 % |
| right-flat | flat | 41 % | 15 % | 0 % | 0 % | 44 % |
| right-convex | convex (2.2× the field) | 5 % | 21 % | 0 % | 16 % | 58 % |
