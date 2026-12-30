import { GRADE, gradeBottom, gradePoint, type GradeTarget } from './grade';

/**
 * The trench to grade (block E10): a stretch of the work face's design trench (face.ts) dug on the grade
 * guidance and then backfilled over a pipe, measured as a grade checker would measure it:
 *
 *  - the bottom, read at stations every half metre along the stretch, three readings across each: on grade
 *    (within ±5 cm of the design: the usual tolerance for a trench bottom before the bedding goes in), still
 *    high (soil left to dig, or loose soil left in it) or over-dug (the ground in place cut below the design,
 *    which has to be made up with bedding);
 *  - the walls: where each meets half the trench's depth, along the stretch: in a straight line, the trench
 *    no narrower than the bucket and no wider than its design (more to backfill, the walls weaker);
 *  - the spoil: none of it within a metre of the trench's edge (the common rule is at least 0.6 m; sites say
 *    1 m or the trench's depth: a heap by the edge loads the wall, and it falls in) and none tipped outside
 *    the area marked for it;
 *  - the backfill: the first of it placed over the pipe with the bucket low, not dropped from height, until
 *    it is covered; filled back to the ground as it was, not heaped; tracked over to settle it.
 *
 * Pure: the mine gives it the ground to read (TrenchGround).
 */

export const TRENCH = {
  /** The stretch dug: along the design from its hub (m). */
  from: 0,
  to: 5,
  /** Dug from one set-up: on its line, the slew centre this far back from the hub, facing out along it (the bucket reaches 2.5 to 10 m at its depth). */
  back: 4,
  /** Set up on the line within (m). */
  spot: 0.8,
  /** Stations along it (m apart); the bottom's readings across it (m from the centre line). */
  step: 0.5,
  across: [-0.35, 0, 0.35] as readonly number[],
  /** On grade: within this of the design (m). */
  tol: 0.05,
  /** Dug out: this share of the bottom's readings no more than `tol` high. */
  dugOut: 0.9,
  /** The walls, at half the depth: in line within (m) of their own line; no narrower than the bucket less this, no wider than the design plus this (m). */
  line: 0.3,
  narrow: 0.15,
  wide: 0.5,
  /** Spoil kept this far back from the edge (m); counted where it lies this deep (m). */
  edge: 1,
  spoil: 0.08,
  /** The pipe laid in it once it is dug: its outside diameter (m). Fill over it placed, not dropped: the bucket letting go no higher than this over the pipe (m) until it is covered this deep (m). */
  pipe: 0.5,
  drop: 1.5,
  cover: 0.3,
  /** Backfilled: the surface back to within this of the ground as it was (m) at this share of the stations; heaped no more than this (m). */
  fillTol: 0.1,
  filled: 0.9,
  mound: 0.5,
  /** Tracked over: this share of the fill pressed down (one track along the trench, once: the tracks straddling it miss it). */
  tracked: 0.15,
  /** Par times (s): digging the stretch (from the stage's start, the move to the trench included), backfilling it. */
  par: 720,
  parFill: 420,
};

/** The ground as the survey reads it. */
export interface TrenchGround {
  /** The top of whatever lies there. */
  surface(x: number, z: number): number;
  /** The top of the soil in place (or pressed down), under any loose soil. */
  firm(x: number, z: number): number;
  /** The ground as it was made (before any work). */
  made(x: number, z: number): number;
  /** Loose and pressed-down (compacted) soil in a box (m^3, as they lie). */
  account(x0: number, z0: number, x1: number, z1: number): { loose: number; compacted: number };
}

export interface TrenchSurvey {
  /** The bottom's readings: how many, on grade, still high, over-dug; the worst each way (m); the mean error (m, + high). */
  n: number;
  on: number;
  high: number;
  low: number;
  worstHigh: number;
  worstLow: number;
  mean: number;
  /** Share of the bottom's readings dug down to grade (no more than `tol` high). */
  dug: number;
  /** Soil dug out of the stretch (m^3 in place) against its design. */
  cut: number;
  design: number;
  /** Stations dug at least half way down (the walls are measured there): out of line, narrower than the bucket, wider than the design; the walls' worst departure from their line (m); the mean width at half depth (m). */
  walled: number;
  crooked: number;
  narrowAt: number;
  wideAt: number;
  line: number;
  width: number;
  /** Loose soil within `edge` of the trench's edge, outside it (m^3); the nearest spoil to the edge (m; Infinity: none within 4 m). */
  nearSpoil: number;
  nearest: number;
  /** The backfill: share of the stations filled back to the ground as it was, the most heaped (m), the pipe's least cover (m), the fill in the trench (loose and pressed down, m^3). */
  filled: number;
  mound: number;
  cover: number;
  fillLoose: number;
  fillPressed: number;
}

/** The design's half width at the top, where its sides meet the ground as made (m). */
export function trenchTopHalf(t: GradeTarget): number {
  return GRADE.trenchWidth / 2 + GRADE.trenchBatter * t.depth;
}

/** Where the excavator sets up to dig the stretch (on its line, behind the hub, facing out along it). */
export function trenchStand(t: GradeTarget): { x: number; z: number; yaw: number } {
  const [x, z] = gradePoint(t, TRENCH.from - TRENCH.back, 0);
  // Yaw 0 faces -z; forward is (-sin yaw, -cos yaw).
  return { x, z, yaw: Math.atan2(-t.dir[0], -t.dir[1]) };
}

/** The stretch's stations (m along). */
export function trenchStations(): number[] {
  const out: number[] = [];
  for (let a = TRENCH.from + TRENCH.step / 2; a < TRENCH.to; a += TRENCH.step) out.push(a);
  return out;
}

/** The stretch's footprint as a world box, out to `pad` past its top edges (x0, z0, x1, z1). */
export function trenchBox(t: GradeTarget, pad = 0): [number, number, number, number] {
  const h = trenchTopHalf(t) + pad;
  const pts = [gradePoint(t, TRENCH.from, -h), gradePoint(t, TRENCH.from, h), gradePoint(t, TRENCH.to, -h), gradePoint(t, TRENCH.to, h)];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

/** The stretch as it lies now. */
export function surveyTrench(t: GradeTarget, g: TrenchGround): TrenchSurvey {
  const S: TrenchSurvey = {
    n: 0, on: 0, high: 0, low: 0, worstHigh: 0, worstLow: 0, mean: 0, dug: 0, cut: 0, design: 0,
    walled: 0, crooked: 0, narrowAt: 0, wideAt: 0, line: 0, width: 0,
    nearSpoil: 0, nearest: Infinity, filled: 0, mound: -Infinity, cover: Infinity, fillLoose: 0, fillPressed: 0,
  };
  const stations = trenchStations();
  const top = trenchTopHalf(t);
  const dc = 0.05;
  let errSum = 0;
  let notHigh = 0;
  const edges: Array<[number, number]> = [];
  let widthSum = 0;
  for (const a of stations) {
    const [cx, cz] = gradePoint(t, a, 0);
    const bottom = gradeBottom(t, cx, cz);
    const made = g.made(cx, cz);
    // The bottom.
    for (const c of TRENCH.across) {
      const [x, z] = gradePoint(t, a, c);
      const d = gradeBottom(t, x, z);
      const err = g.surface(x, z) - d;
      const under = d - g.firm(x, z);
      S.n++;
      errSum += err;
      if (err <= TRENCH.tol) notHigh++;
      if (under > TRENCH.tol) S.low++;
      else if (err > TRENCH.tol) S.high++;
      else S.on++;
      S.worstHigh = Math.max(S.worstHigh, err);
      S.worstLow = Math.max(S.worstLow, under);
    }
    // Dug out of the stretch (in place), across the design's top and a little past it.
    for (let c = -top - 0.5; c <= top + 0.5 + 1e-6; c += 0.25) {
      const [x, z] = gradePoint(t, a, c);
      S.cut += Math.max(0, g.made(x, z) - g.firm(x, z)) * 0.25 * TRENCH.step;
    }
    S.design += (GRADE.trenchWidth + t.depth * GRADE.trenchBatter) * Math.max(0, made - bottom) * TRENCH.step;
    // The walls, where the trench is dug half way down: each side's edge at half the depth.
    const mid = bottom + (made - bottom) / 2;
    if (g.surface(cx, cz) < mid) {
      const side = (sgn: number): number => {
        for (let c = 0; c <= top + 2; c += dc) {
          const [x, z] = gradePoint(t, a, sgn * c);
          if (g.surface(x, z) >= mid) return c;
        }
        return top + 2;
      };
      const l = side(-1);
      const r = side(1);
      edges.push([l, r]);
      S.walled++;
      const w = l + r;
      widthSum += w;
      if (w < GRADE.trenchWidth - TRENCH.narrow) S.narrowAt++;
      if (w > GRADE.trenchWidth + t.depth * GRADE.trenchBatter + TRENCH.wide) S.wideAt++;
    }
    // The trench's top edges here: out from the middle until the ground in place is as it was.
    const edge = (sgn: number): number => {
      let e = 0;
      for (let c = 0; c <= top + 2; c += 0.25) {
        const [x, z] = gradePoint(t, a, sgn * c);
        if (g.made(x, z) - g.firm(x, z) > 0.1) e = c;
      }
      return Math.max(e, GRADE.trenchWidth / 2);
    };
    for (const sgn of [-1, 1]) {
      const e = edge(sgn);
      for (let c = e + 0.25; c <= e + 4 + 1e-6; c += 0.25) {
        const [x, z] = gradePoint(t, a, sgn * c);
        const loose = g.surface(x, z) - g.firm(x, z);
        if (loose < TRENCH.spoil) continue;
        if (c - e <= TRENCH.edge) S.nearSpoil += loose * 0.25 * TRENCH.step;
        S.nearest = Math.min(S.nearest, c - e);
      }
    }
    // The backfill.
    const s = g.surface(cx, cz);
    if (s >= made - TRENCH.fillTol) S.filled++;
    S.mound = Math.max(S.mound, s - made);
    S.cover = Math.min(S.cover, s - (bottom + TRENCH.pipe));
  }
  S.mean = S.n ? errSum / S.n : 0;
  S.dug = S.n ? notHigh / S.n : 0;
  S.filled = stations.length ? S.filled / stations.length : 0;
  S.width = S.walled ? widthSum / S.walled : 0;
  // Each wall against its own line (its median edge): the worst, and the stations either is out at.
  if (edges.length) {
    const med = (v: number[]) => {
      const s = [...v].sort((p, q) => p - q);
      return s[s.length >> 1];
    };
    const ml = med(edges.map((e) => e[0]));
    const mr = med(edges.map((e) => e[1]));
    for (const [l, r] of edges) {
      const dev = Math.max(Math.abs(l - ml), Math.abs(r - mr));
      S.line = Math.max(S.line, dev);
      if (dev > TRENCH.line) S.crooked++;
    }
  }
  const [x0, z0, x1, z1] = trenchBox(t);
  const acc = g.account(x0, z0, x1, z1);
  S.fillLoose = acc.loose;
  S.fillPressed = acc.compacted;
  return S;
}
