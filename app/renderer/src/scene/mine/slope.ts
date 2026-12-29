import { gradeDesign, gradePoint, type GradeTarget } from './grade';
import type { TrenchGround } from './trench';

/**
 * Trimming a batter to grade (block E12): the bank of fill east of the work face, pushed up by a dozer and
 * left proud ("left fat") for the excavator to trim to its design slope, measured as a grade checker measures
 * a trimmed batter:
 *
 *  - its face read on a grid (every half metre up the slope and across it), each reading on grade (within
 *    ±10 cm of the design: the usual tolerance for a trimmed batter), still high (soil left to trim, or the
 *    trimmings left lying on it) or over-cut (the fill in place cut below the design: a batter is not made up
 *    again by tipping loose soil back on it, which slips off; it has to be benched and filled);
 *  - the toe: the trimmings that fall to the foot of the batter taken away, not left lying against it (a
 *    drain runs there; a heap at the toe also hides an over-cut).
 *
 * The design is the grade guidance's SLOPE: a plane rising away from the machine from the benchmark at the
 * batter's toe (0 m below it), at the batter's slope (50 %: one up for two across, a common batter for fill).
 *
 * Pure: the mine gives it the ground to read.
 */

export const SLOPE = {
  /** The batter's face, read from its toe up the slope (m along) and across it (m from its middle). */
  from: 0.25,
  to: 4.75,
  step: 0.5,
  half: 2.75,
  /** Where the bank is: its design's toe across this either side of the middle (m); proud of the design by this (m). */
  width: 3.5,
  proud: 0.4,
  /** The batter's top (m along: its height over the toe is this times the slope); the crest's width (m). */
  top: 5,
  crest: 2,
  /** On grade within this (m). */
  tol: 0.1,
  /** Trimmed: this share of the face's readings no more than `tol` high. */
  trimmed: 0.9,
  /** The toe: this deep in front of it (m along, back from 0), and across it this far past the face (m). */
  toe: 2,
  toePad: 1,
  /** Loose soil (m^3) left at the toe at most. */
  toeLeft: 0.3,
  /** Set up: the slew centre this far back from the toe (m), on its middle line within (m), facing up it. */
  back: 4,
  spot: 0.8,
  /** Par time (s): from the stage's start, the move to the bank included. */
  par: 600,
};

export interface SlopeSurvey {
  /** The face's readings: how many, on grade, still high, over-cut; the worst each way (m); the mean error (m, + high). */
  n: number;
  on: number;
  high: number;
  low: number;
  worstHigh: number;
  worstLow: number;
  mean: number;
  /** Share of the readings trimmed down (no more than `tol` high). */
  trimmed: number;
  /** Still to trim: soil over the design + `tol` on the face (m^3). */
  left: number;
  /** Loose soil at the toe (m^3). */
  toe: number;
}

/** Where the excavator sets up to trim it: on its middle line, back from its toe, facing up the slope. */
export function slopeStand(t: GradeTarget): { x: number; z: number; yaw: number } {
  const [x, z] = gradePoint(t, -SLOPE.back, 0);
  // Yaw 0 faces -z; forward is (-sin yaw, -cos yaw).
  return { x, z, yaw: Math.atan2(-t.dir[0], -t.dir[1]) };
}

/** A world box round points given along and across the design (x0, z0, x1, z1). */
function box(t: GradeTarget, a0: number, a1: number, c0: number, c1: number): [number, number, number, number] {
  const pts = [gradePoint(t, a0, c0), gradePoint(t, a0, c1), gradePoint(t, a1, c0), gradePoint(t, a1, c1)];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

/** The toe's box (world: x0, z0, x1, z1). */
export function slopeToeBox(t: GradeTarget): [number, number, number, number] {
  return box(t, -SLOPE.toe, 0, -SLOPE.width - SLOPE.toePad, SLOPE.width + SLOPE.toePad);
}

/**
 * The bank as the dozer left it (the height of its fill over (x, z), or -Infinity in front of its toe): the
 * design proud by `proud` (from a metre up: the toe is at the design's, where the hub is), a crest, its back and
 * its ends at 1:1.
 */
export function slopeBank(t: GradeTarget, x: number, z: number, rough = 0): number {
  const a = (x - t.bm[0]) * t.dir[0] + (z - t.bm[2]) * t.dir[1];
  const c = -(x - t.bm[0]) * t.dir[1] + (z - t.bm[2]) * t.dir[0];
  if (a < 0) return -Infinity;
  const s = t.slope / 100;
  const y0 = t.bm[1] - t.depth;
  const up = Math.min(1, a);
  const crest = y0 + s * SLOPE.top + SLOPE.proud;
  // The face (proud of the design), the crest, the back falling away at 1:1.
  let y = Math.min(y0 + s * a + (SLOPE.proud + rough) * up, crest + rough, crest - Math.max(0, a - SLOPE.top - SLOPE.crest));
  // The ends, at 1:1 past the face's width.
  y -= Math.max(0, Math.abs(c) - SLOPE.width);
  return y;
}

/** The batter as it lies now. */
export function surveySlope(t: GradeTarget, g: TrenchGround): SlopeSurvey {
  const S: SlopeSurvey = { n: 0, on: 0, high: 0, low: 0, worstHigh: 0, worstLow: 0, mean: 0, trimmed: 0, left: 0, toe: 0 };
  let sum = 0;
  let down = 0;
  const cell = SLOPE.step * SLOPE.step;
  for (let a = SLOPE.from; a <= SLOPE.to + 1e-6; a += SLOPE.step) {
    for (let c = -SLOPE.half; c <= SLOPE.half + 1e-6; c += SLOPE.step) {
      const [x, z] = gradePoint(t, a, c);
      const d = gradeDesign(t, x, z);
      const err = g.surface(x, z) - d;
      const under = d - g.firm(x, z);
      S.n++;
      sum += err;
      if (err <= SLOPE.tol) down++;
      if (under > SLOPE.tol) S.low++;
      else if (err > SLOPE.tol) S.high++;
      else S.on++;
      S.worstHigh = Math.max(S.worstHigh, err);
      S.worstLow = Math.max(S.worstLow, under);
      S.left += Math.max(0, err - SLOPE.tol) * cell;
    }
  }
  S.mean = S.n ? sum / S.n : 0;
  S.trimmed = S.n ? down / S.n : 0;
  const [x0, z0, x1, z1] = slopeToeBox(t);
  S.toe = g.account(x0, z0, x1, z1).loose;
  return S;
}
