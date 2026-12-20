/**
 * A procedure engine (block 12): steps with checkpoints on a machine, checked by being there and looking.
 * Each step is a point on the machine (its own frame, so the procedure goes wherever the machine does),
 * the way its surface faces, and what to look at there. A step is checked when the operator stands on its
 * side, near enough, and holds their gaze on it for a moment (the AR marker fills as they do). The steps
 * can be done in any order; the card names the next in the usual round.
 *
 * Some checkpoints can carry a planted fault (a leaking hose, a low level, a gauge in the red, loose
 * bolts): a run plants a few at random, the scene shows them on the machine, and once a checkpoint has
 * been looked at the operator reports it, OK or fault. The score is on what they found: a fault passed
 * as OK costs most, a false alarm less.
 *
 * Pure logic: the scene gives it the eye and the gaze each frame, in the machine's frame, or in the
 * world with `locate` placing each step there (a step on a part that moves: the truck's rear unit,
 * the excavator's upper or bucket).
 */
import { Vector3 } from 'three';

export interface SopStep {
  id: string;
  /** What to check, as the card says it. */
  label: string;
  /**
   * The checkpoint, in the machine's frame (m), and the way its surface faces (out of the machine;
   * zero: seen from any side). `frame`: the part of the machine they are in (an object's name in its
   * model), else the machine's own.
   */
  at: [number, number, number];
  normal: [number, number, number];
  frame?: string;
  /** How near the eye must be (m), and how long the gaze must hold (s). */
  reach?: number;
  dwell?: number;
  /** The fault that can be planted here: what is wrong, as the debrief says it. */
  fault?: string;
}

export type SopReport = 'ok' | 'fault';

/** The run's result: faults planted and found, missed (reported OK), false alarms, and the score (0..100). */
export interface SopScore {
  faults: number;
  found: number;
  missed: number;
  falseAlarms: number;
  score: number;
}

/** A fault passed as OK costs this much of the score, a false alarm this much. */
export const SOP_MISS = 35;
export const SOP_FALSE = 10;

export interface SopProcedure {
  id: string;
  title: string;
  steps: SopStep[];
}

/** The gaze must fall within this angle of the checkpoint (rad), and the eye on its side: facing at least this much. */
export const SOP_CONE = (8 * Math.PI) / 180;
export const SOP_FACING = 0.3;
const REACH = 4;
const DWELL = 0.8;

export class SopRun {
  readonly done: boolean[];
  /** How long the gaze has held on each (s); it drains when it leaves. */
  readonly hold: number[];
  /** When it started and finished (s, the scene's clock; finished -1 while running). */
  startT = 0;
  endT = -1;
  active = false;
  /** The step being looked at now (-1 none). */
  looking = -1;
  /** Faults planted this run (by step), the operator's reports (null: not yet), the step awaiting one (-1 none). */
  readonly faulty: boolean[];
  readonly reports: (SopReport | null)[];
  pending = -1;
  /** Where step i is this frame, and the way it faces, in the frame the eye is given in (null: the step's own). */
  locate: ((i: number, at: Vector3, normal: Vector3) => void) | null = null;
  private readonly to = new Vector3();
  private readonly n = new Vector3();
  private readonly p = new Vector3();

  constructor(readonly proc: SopProcedure) {
    this.done = proc.steps.map(() => false);
    this.hold = proc.steps.map(() => 0);
    this.faulty = proc.steps.map(() => false);
    this.reports = proc.steps.map(() => null);
  }

  /** The steps that can carry a fault. */
  get faultable(): number[] {
    return this.proc.steps.flatMap((s, i) => (s.fault ? [i] : []));
  }

  /**
   * Start a run. `faults`: the steps to plant a fault at (ids), or a count to plant at random among
   * those that can carry one (`rand` 0..1, Math.random by default).
   */
  start(t: number, faults: string[] | number = 0, rand: () => number = Math.random): void {
    this.done.fill(false);
    this.hold.fill(0);
    this.faulty.fill(false);
    this.reports.fill(null);
    this.pending = -1;
    if (typeof faults === 'number') {
      const pool = this.faultable;
      for (let k = 0; k < faults && pool.length; k++) this.faulty[pool.splice(Math.floor(rand() * pool.length) % pool.length, 1)[0]] = true;
    } else {
      for (const id of faults) {
        const i = this.proc.steps.findIndex((s) => s.id === id);
        if (i >= 0 && this.proc.steps[i].fault) this.faulty[i] = true;
      }
    }
    this.startT = t;
    this.endT = -1;
    this.active = true;
    this.looking = -1;
  }

  stop(): void {
    this.active = false;
  }

  get count(): number {
    return this.done.filter(Boolean).length;
  }

  /** The next step in the usual round not yet checked (-1: all done). */
  get next(): number {
    return this.done.indexOf(false);
  }

  get finished(): boolean {
    return this.endT >= 0;
  }

  /** Step i's checkpoint and the way it faces, where the eye is (into `at`, `n`). */
  private place(i: number, at: Vector3, n: Vector3): void {
    const s = this.proc.steps[i];
    at.set(...s.at);
    n.set(...s.normal);
    this.locate?.(i, at, n);
  }

  /** May step i be checked from `eye`: near enough and on its side (any side when it faces every way)? */
  canSee(i: number, eye: Vector3): boolean {
    const s = this.proc.steps[i];
    this.place(i, this.p, this.n);
    const to = this.to.subVectors(eye, this.p);
    const d = to.length();
    if (d > (s.reach ?? REACH) || d < 1e-6) return false;
    if (this.n.lengthSq() < 1e-9) return true;
    return this.n.normalize().dot(to.divideScalar(d)) >= SOP_FACING;
  }

  /**
   * A frame: the eye and the gaze (unit) in the machine's frame. Returns the step looked at long
   * enough this frame (-1 none): it then awaits its report (pending), and nothing more is checked until
   * it is made.
   */
  update(_t: number, dt: number, eye: Vector3, gaze: Vector3): number {
    if (!this.active) return -1;
    // The step looked at: the nearest to the gaze's line within the cone, that can be checked from here.
    let best = -1;
    let bestCos = Math.cos(SOP_CONE);
    for (let i = 0; i < this.proc.steps.length; i++) {
      if (this.done[i] || !this.canSee(i, eye)) continue;
      const to = this.to.subVectors(this.p, eye).normalize();
      const c = to.dot(gaze);
      if (c > bestCos) {
        bestCos = c;
        best = i;
      }
    }
    this.looking = best;
    if (this.pending >= 0) return -1;
    let checked = -1;
    for (let i = 0; i < this.hold.length; i++) {
      if (this.done[i]) continue;
      if (i === best) {
        this.hold[i] += dt;
        if (this.hold[i] >= (this.proc.steps[i].dwell ?? DWELL)) {
          this.hold[i] = this.proc.steps[i].dwell ?? DWELL;
          this.pending = i;
          checked = i;
        }
      } else this.hold[i] = Math.max(0, this.hold[i] - dt * 2);
    }
    return checked;
  }

  /**
   * The operator's report on the step awaiting one. Returns that step (-1 if none awaited). When the
   * last is reported the run is finished (endT set) and stops.
   */
  report(t: number, r: SopReport): number {
    const i = this.pending;
    if (!this.active || i < 0) return -1;
    this.reports[i] = r;
    this.done[i] = true;
    this.pending = -1;
    if (this.done.every(Boolean)) {
      this.endT = t;
      this.active = false;
    }
    return i;
  }

  /** How the reports went (so far: unreported steps don't count). */
  score(): SopScore {
    let faults = 0;
    let found = 0;
    let missed = 0;
    let falseAlarms = 0;
    this.faulty.forEach((f, i) => {
      const r = this.reports[i];
      if (f) faults++;
      if (f && r === 'fault') found++;
      else if (f && r === 'ok') missed++;
      else if (!f && r === 'fault') falseAlarms++;
    });
    return { faults, found, missed, falseAlarms, score: Math.max(0, 100 - SOP_MISS * missed - SOP_FALSE * falseAlarms) };
  }

  /** How far the gaze has filled step i's marker (0..1; 1 when checked). */
  fillOf(i: number): number {
    return this.done[i] || this.pending === i ? 1 : Math.min(1, this.hold[i] / (this.proc.steps[i].dwell ?? DWELL));
  }
}

/**
 * The dozer's pre-start walk-around (dozer frame: x right, y up, -z ahead): round the machine from the
 * blade, down the left side, across the back, up the right side, as a walk-around is done (the
 * extinguisher is the one on the left walkway, by the steps up: the cab's own is checked from the seat).
 */
export const DOZER_WALKAROUND: SopProcedure = {
  id: 'dozer-walkaround',
  title: 'Pre-start walk-around · dozer',
  steps: [
    { id: 'blade', label: 'Blade: cutting edge and end bits, no cracks or loose bolts', at: [0, 0.35, -4.62], normal: [0, 0, -1] },
    { id: 'light-l', label: 'Work lights: lenses clean, not broken', at: [-1.55, 2.1, -2.1], normal: [-0.4, 0, -1] },
    { id: 'hoses-l', label: 'Lift cylinder hoses, left: no leaks, rubbing or bulges', at: [-1.0, 2.5, -2.2], normal: [-1, 0.3, 0], fault: 'Oil leaking from a lift cylinder hose, left: drips and a puddle under it' },
    { id: 'track-l', label: 'Left track: shoes, rollers, idler; no loose or missing bolts, tension', at: [-1.6, 0.55, -0.4], normal: [-1, 0, 0], fault: 'Left track: shoe bolts backed out' },
    { id: 'extinguisher', label: 'Fire extinguisher on the left walkway: in place, pinned, gauge in the green', at: [-1.5, 2.02, 1.3], normal: [-1, 0, 0], fault: "Fire extinguisher's gauge in the red: discharged or leaking" },
    { id: 'fuel', label: 'Fuel tank: level in the sight gauge, no leaks, cap on', at: [0.2, 1.72, 1.98], normal: [0, 0, 1], fault: 'Fuel low in the sight gauge' },
    { id: 'ripper', label: 'Ripper: shank, tip and pins', at: [0, 1.0, 2.7], normal: [0, 0.2, 1] },
    { id: 'track-r', label: 'Right track: shoes, rollers, idler; no loose or missing bolts, tension', at: [1.6, 0.55, -0.4], normal: [1, 0, 0] },
    { id: 'engine-r', label: 'Engine, right side: oil level in the sight gauge, no leaks under the hood', at: [0.8, 1.52, -2.62], normal: [1, 0, 0], fault: 'Engine oil low in the sight gauge' },
    { id: 'hoses-r', label: 'Tilt cylinder hoses on the right push arm: no leaks or rubbing', at: [1.78, 0.95, -2.2], normal: [1, 0.2, 0] },
  ],
};

/**
 * The articulated truck's walk-around (front unit's frame: its front axle's middle on the ground; the
 * rear unit's: the bogie's middle): from the front, down the left side, round the back, up the right.
 */
export const TRUCK_WALKAROUND: SopProcedure = {
  id: 'truck-walkaround',
  title: 'Pre-start walk-around · truck',
  steps: [
    { id: 'lights', label: 'Headlights and bumper: lenses clean, not broken', at: [-0.66, 2.0, -3.17], normal: [0, 0, -1], frame: 'adt-front', fault: 'Left headlight broken' },
    { id: 'tyre-fl', label: 'Front left tyre: no cuts or bulges, pressure, wheel nuts', at: [-1.72, 0.93, 0], normal: [-1, 0, 0], frame: 'adt-front', fault: 'Front left tyre: a cut in the sidewall to the cords' },
    { id: 'hitch-l', label: 'Hitch and steering cylinders, left: pins, no leaks', at: [-0.62, 1.15, 1.75], normal: [-1, 0, 0], frame: 'adt-front' },
    { id: 'hoist-l', label: 'Hoist cylinder, left: no leaks; body down on its pads', at: [-0.8, 1.1, -2.35], normal: [-1, 0, 0], frame: 'adt-rear', fault: 'Hoist cylinder, left: oil leaking at the gland, a pool under it' },
    { id: 'tyres-rl', label: 'Bogie tyres, left: no cuts or bulges, rocks between the duals', at: [-1.72, 0.93, 0], normal: [-1, 0, 0], frame: 'adt-rear' },
    { id: 'tail', label: 'Tail of the body and the rear lights: nothing hanging off', at: [0, 1.4, 2.45], normal: [0, 0, 1], frame: 'adt-rear' },
    { id: 'tyres-rr', label: 'Bogie tyres, right: no cuts or bulges, rocks between the duals', at: [1.72, 0.93, 0], normal: [1, 0, 0], frame: 'adt-rear' },
    { id: 'extinguisher', label: 'Fire extinguisher behind the cab: in place, pinned, gauge in the green', at: [0.86, 2.36, 0.94], normal: [1, 0, 0], frame: 'adt-front', fault: "Fire extinguisher's gauge in the red: discharged or leaking" },
    { id: 'tyre-fr', label: 'Front right tyre: no cuts or bulges, pressure, wheel nuts', at: [1.72, 0.93, 0], normal: [1, 0, 0], frame: 'adt-front' },
  ],
};

/**
 * The 30 t excavator's walk-around (its undercarriage's frame, or the upper's, which swings; the
 * bucket's, which moves with the arm): from the bucket, down the left side, round the counterweight,
 * up the right side to the boom.
 */
export const EXCAVATOR_WALKAROUND: SopProcedure = {
  id: 'excavator-walkaround',
  title: 'Pre-start walk-around · excavator',
  steps: [
    { id: 'bucket', label: 'Bucket: teeth, side cutters, pins and their keepers', at: [0, -0.9, -1.3], normal: [0, 0, 0], frame: 'excavator30-bucket', reach: 7 },
    { id: 'track-l', label: 'Left track: shoes, rollers, idler; no loose bolts, tension', at: [-1.6, 0.4, -0.3], normal: [-1, 0, 0], frame: 'excavator30-under', fault: 'Left track: shoe bolts backed out' },
    { id: 'cab', label: 'Cab: glass, mirrors, the step and handrail', at: [-1.5, 1.2, -0.7], normal: [-1, 0, 0], frame: 'excavator30-upper' },
    { id: 'counterweight', label: 'Counterweight and rear camera: no damage, lens clean', at: [0, 0.6, 2.6], normal: [0, 0, 1], frame: 'excavator30-upper' },
    { id: 'engine-r', label: 'Engine, right side: oil level in the sight gauge, no leaks', at: [1.5, 0.6, 0.5], normal: [1, 0, 0], frame: 'excavator30-upper', fault: 'Engine oil low in the sight gauge' },
    { id: 'extinguisher', label: 'Fire extinguisher by the deck steps: in place, pinned, gauge in the green', at: [1.64, 0.98, -0.6], normal: [1, 0, 0], frame: 'excavator30-upper', fault: "Fire extinguisher's gauge in the red: discharged or leaking" },
    { id: 'track-r', label: 'Right track: shoes, rollers, idler; no loose bolts, tension', at: [1.6, 0.4, -0.3], normal: [1, 0, 0], frame: 'excavator30-under' },
    { id: 'boom-hoses', label: 'Boom cylinder hoses: no leaks, rubbing or bulges', at: [0.7, 0.9, -1.58], normal: [0.3, 0.2, -1], frame: 'excavator30-upper', fault: 'Oil leaking from a boom cylinder hose: sprayed on the tank, a pool under it' },
  ],
};
