import { CLAY, COMPACTED, GRAVEL, RIPPED, ROCK, SAND, SOIL } from './soil';

/**
 * What a hoe bucket holds, and what it keeps (block E5).
 *
 * Capacities as ISO 7451 rates a hoe bucket: the *struck* volume is what it holds levelled off at the strike
 * plane (through the cutting edge and the opening's back edge); the *heaped* (rated) volume adds the heap that
 * stands on that plane at a 1:1 slope on all four sides (a hip roof over the L x W opening:
 * L^2 W / 4 - L^3 / 12). (The 1:2 heap is the loaders' convention, and the European one for some excavator
 * sheets: half of it.)
 *
 * How full a bucket really comes up is the material's *fill factor* against the rated heaped volume, as the
 * performance handbooks give them: moist loam and sandy clay 100–110 %, sand and gravel 95–110 %, hard or
 * sticky clay 80–100 %, well-blasted rock 80–90 %, poorly broken rock 60–75 %. The load's weight is its loose
 * volume times its loose density (soil.ts).
 *
 * What stays in it: a heap stands as steep as the material holds, cut and packed by the bucket (moist earth
 * and clay well past their loose angle of repose, dry sand hardly at all, rock lumps roll). Tilt the bucket's
 * opening off level, swing hard, stop short or yank it, and the apparent gravity in the bucket leans with it:
 * past what the heap holds, it runs off over the edge that went low (the lip, the back or a side), and past
 * that, what was struck level too. Wet clay sticks: tipped out, a share of it stays in until shaken loose.
 */

/** The rated heap's volume on an L x W opening at slope `s` (1 = 1:1): a hip roof. */
export function heapVolume(L: number, W: number, s = 1): number {
  const a = Math.min(L, W);
  const b = Math.max(L, W);
  return s * ((a * a * b) / 4 - (a * a * a) / 12);
}

/** Each material in a bucket: fill factor, how much steeper than its full heap it holds (deg), the share wet clay leaves stuck, its lumps' sizes (m). */
export interface BucketMaterial {
  fill: number;
  hold: number;
  stick: number;
  lumps: { d50: number; max: number } | null;
}

export const BUCKET_MATERIAL: Record<number, BucketMaterial> = {
  [SOIL]: { fill: 1.05, hold: 35, stick: 0, lumps: null },
  [SAND]: { fill: 0.95, hold: 8, stick: 0, lumps: null },
  [CLAY]: { fill: 1.0, hold: 42, stick: 0.18, lumps: null },
  [GRAVEL]: { fill: 0.85, hold: 14, stick: 0, lumps: { d50: 0.3, max: 0.65 } },
  [COMPACTED]: { fill: 0.9, hold: 20, stick: 0, lumps: null },
  [ROCK]: { fill: 0.7, hold: 14, stick: 0, lumps: { d50: 0.42, max: 0.8 } },
  [RIPPED]: { fill: 0.75, hold: 14, stick: 0, lumps: { d50: 0.42, max: 0.8 } },
};

export const bucketMaterial = (soil: number): BucketMaterial => BUCKET_MATERIAL[soil] ?? BUCKET_MATERIAL[SOIL];

/** A polygon ([z, y]) clipped to the side of the line through `p` where (q - p) . n <= 0 (Sutherland–Hodgman, one edge). */
export function clipBelow(poly: Array<[number, number]>, p: [number, number], n: [number, number]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const side = (q: [number, number]) => (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const sa = side(a);
    const sb = side(b);
    if (sa <= 0) out.push(a);
    if ((sa < 0 && sb > 0) || (sa > 0 && sb < 0)) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function polyArea(p: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [z0, y0] = p[i];
    const [z1, y1] = p[(i + 1) % p.length];
    a += z0 * y1 - z1 * y0;
  }
  return Math.abs(a) / 2;
}

/**
 * The bucket's shape for the load, in its own frame ([z, y] across its width): the space below the strike
 * plane (`struck`, a polygon), the opening's two ends (the lip and the back edge), the opening's outward
 * normal, its length and the width inside the side plates.
 */
export interface BucketShape {
  struck: Array<[number, number]>;
  lip: [number, number];
  back: [number, number];
  normal: [number, number];
  length: number;
  width: number;
}

/** The ISO figures for this shape: struck, the 1:1 heap on it, rated heaped (m^3). */
export function bucketRating(b: BucketShape, rated?: number): { struck: number; heap: number; heaped: number; heapedHalf: number } {
  const heap = heapVolume(b.length, b.width, 1);
  // A rated (sheet) heaped volume, where given, fixes the struck volume (the side plates' outline is drawn,
  // not the inside of the plates); otherwise the outline's own.
  const struck = rated !== undefined ? rated - heap : polyArea(b.struck) * b.width;
  return { struck, heap, heaped: struck + heap, heapedHalf: struck + heap / 2 };
}

/** The struck space filled to `share` (0..1) of its area: the part deepest under the strike plane (the heel first). */
export function fillTo(b: BucketShape, share: number): Array<[number, number]> {
  if (share >= 1) return b.struck;
  if (share <= 0) return [];
  const A = polyArea(b.struck);
  // How deep under the strike plane the deepest corner is.
  let deep = 0;
  for (const q of b.struck) deep = Math.max(deep, -((q[0] - b.lip[0]) * b.normal[0] + (q[1] - b.lip[1]) * b.normal[1]));
  let lo = 0;
  let hi = deep;
  for (let i = 0; i < 22; i++) {
    const d = (lo + hi) / 2;
    const p: [number, number] = [b.lip[0] - b.normal[0] * d, b.lip[1] - b.normal[1] * d];
    if (polyArea(clipBelow(b.struck, p, b.normal)) > share * A) lo = d;
    else hi = d;
  }
  const d = (lo + hi) / 2;
  return clipBelow(b.struck, [b.lip[0] - b.normal[0] * d, b.lip[1] - b.normal[1] * d], b.normal);
}

/**
 * How steep (deg, off the strike plane) a material stands in the bucket: the slope its full load heaps to
 * (its fill factor's worth over the struck volume, on the opening) and its hold on top.
 */
export function holdAngle(rating: { struck: number; heap: number }, full: number, holdDeg: number): number {
  return (Math.atan(Math.max(0, full - rating.struck) / rating.heap) * 180) / Math.PI + holdDeg;
}

/**
 * What the bucket keeps (m^3, loose) with the apparent "up" (gravity less the bucket's acceleration, a unit
 * vector) at `up` in the bucket's frame ([x, y, z]): for a material that stands `holdDeg` steep against
 * the apparent level (holdAngle). Also says which edge it runs off over ('lip', 'back' or 'side', or '' where it keeps all
 * it could hold).
 */
export function bucketKeeps(
  b: BucketShape,
  rating: { struck: number; heap: number },
  up: [number, number, number],
  holdDeg: number,
): { keep: number; over: '' | 'lip' | 'back' | 'side'; tilt: number } {
  const [ux, uy, uz] = up;
  const [nz, ny] = b.normal;
  // The opening's direction from its back edge to the lip.
  const dz = (b.lip[0] - b.back[0]) / b.length;
  const dy = (b.lip[1] - b.back[1]) / b.length;
  const un = uz * nz + uy * ny;
  if (un <= 0.05) return { keep: 0, over: 'lip', tilt: Math.PI / 2 };
  const ud = uz * dz + uy * dy;
  // Tipped towards the lip (the apparent up leaning away from it), the lip is low; the other way the back
  // edge is (the top plate behind it holds some: it counts 0.6); sideways, a side plate's top.
  const fwd = Math.atan2(Math.max(0, -ud), un);
  const back = Math.atan2(Math.max(0, ud), un);
  const side = Math.atan2(Math.abs(ux), un);
  const tilt = Math.hypot(fwd, 0.6 * back, side);
  const hold = (holdDeg * Math.PI) / 180;
  const over: '' | 'lip' | 'back' | 'side' = side >= Math.max(fwd, 0.6 * back) ? 'side' : fwd >= 0.6 * back ? 'lip' : 'back';
  if (tilt <= hold) return { keep: rating.struck + rating.heap * Math.tan(Math.min(1.5, hold - tilt)), over, tilt };
  // Past what the heap holds, the struck load too: in the profile, its surface through the low edge leans
  // what the apparent up leans past the hold off the strike plane; across, over a side plate's top.
  const vz = uz - un * nz;
  const vy = uy - un * ny;
  const vl = Math.hypot(vz, vy);
  const lean = Math.max(0, Math.atan2(vl, un) - hold);
  let share = 1;
  if (lean > 0 && vl > 1e-6) {
    const n: [number, number] = [nz * Math.cos(lean) + (vz / vl) * Math.sin(lean), ny * Math.cos(lean) + (vy / vl) * Math.sin(lean)];
    const low = (b.lip[0] - b.back[0]) * n[0] + (b.lip[1] - b.back[1]) * n[1] <= 0 ? b.lip : b.back;
    share = polyArea(clipBelow(b.struck, low, n)) / Math.max(1e-6, polyArea(b.struck));
  }
  const depth = rating.struck / (b.length * b.width);
  const sideLean = Math.max(0, side - hold);
  const sideShare = Math.max(0, 1 - (b.width * Math.tan(Math.min(1.4, sideLean))) / (4 * Math.max(0.1, depth)));
  return { keep: rating.struck * share * sideShare, over, tilt };
}
