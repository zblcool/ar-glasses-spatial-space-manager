/**
 * A procedure engine (block 12): steps with checkpoints on a machine, checked by being there and looking.
 * Each step is a point on the machine (its own frame, so the procedure goes wherever the machine does),
 * the way its surface faces, and what to look at there. A step is checked when the operator stands on its
 * side, near enough, and holds their gaze on it for a moment (the AR marker fills as they do). The steps
 * can be done in any order; the card names the next in the usual round.
 *
 * Pure logic: the scene gives it the eye and the gaze in the machine's frame each frame.
 */
import { Vector3 } from 'three';

export interface SopStep {
  id: string;
  /** What to check, as the card says it. */
  label: string;
  /** The checkpoint, in the machine's frame (m), and the way its surface faces (out of the machine). */
  at: [number, number, number];
  normal: [number, number, number];
  /** How near the eye must be (m), and how long the gaze must hold (s). */
  reach?: number;
  dwell?: number;
}

export interface SopProcedure {
  id: string;
  title: string;
  steps: SopStep[];
}

/** The gaze must fall within this angle of the checkpoint (rad), and the eye on its side: facing at least this much. */
export const SOP_CONE = (8 * Math.PI) / 180;
export const SOP_FACING = 0.3;
const REACH = 11;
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
  private readonly to = new Vector3();
  private readonly n = new Vector3();

  constructor(readonly proc: SopProcedure) {
    this.done = proc.steps.map(() => false);
    this.hold = proc.steps.map(() => 0);
  }

  start(t: number): void {
    this.done.fill(false);
    this.hold.fill(0);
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

  /** May step i be checked from `eye` (machine frame): near enough and on its side? */
  canSee(i: number, eye: Vector3): boolean {
    const s = this.proc.steps[i];
    const to = this.to.set(eye.x - s.at[0], eye.y - s.at[1], eye.z - s.at[2]);
    const d = to.length();
    if (d > (s.reach ?? REACH) || d < 1e-6) return false;
    return this.n.set(...s.normal).normalize().dot(to.divideScalar(d)) >= SOP_FACING;
  }

  /**
   * A frame: the eye and the gaze (unit) in the machine's frame. Returns the step checked this frame
   * (-1 none). When the last is checked the run is finished (endT set) and stops.
   */
  update(t: number, dt: number, eye: Vector3, gaze: Vector3): number {
    if (!this.active) return -1;
    // The step looked at: the nearest to the gaze's line within the cone, that can be checked from here.
    let best = -1;
    let bestCos = Math.cos(SOP_CONE);
    for (let i = 0; i < this.proc.steps.length; i++) {
      if (this.done[i] || !this.canSee(i, eye)) continue;
      const s = this.proc.steps[i];
      const to = this.to.set(s.at[0] - eye.x, s.at[1] - eye.y, s.at[2] - eye.z).normalize();
      const c = to.dot(gaze);
      if (c > bestCos) {
        bestCos = c;
        best = i;
      }
    }
    this.looking = best;
    let checked = -1;
    for (let i = 0; i < this.hold.length; i++) {
      if (this.done[i]) continue;
      if (i === best) {
        this.hold[i] += dt;
        if (this.hold[i] >= (this.proc.steps[i].dwell ?? DWELL)) {
          this.done[i] = true;
          checked = i;
        }
      } else this.hold[i] = Math.max(0, this.hold[i] - dt * 2);
    }
    if (checked >= 0 && this.done.every(Boolean)) {
      this.endT = t;
      this.active = false;
    }
    return checked;
  }

  /** How far the gaze has filled step i's marker (0..1; 1 when checked). */
  fillOf(i: number): number {
    return this.done[i] ? 1 : Math.min(1, this.hold[i] / (this.proc.steps[i].dwell ?? DWELL));
  }
}

/**
 * The dozer's pre-start walk-around (dozer frame: x right, y up, -z ahead): round the machine from the
 * blade, down the left side, across the back, up the right side, as a walk-around is done.
 */
export const DOZER_WALKAROUND: SopProcedure = {
  id: 'dozer-walkaround',
  title: 'Pre-start walk-around · dozer',
  steps: [
    { id: 'blade', label: 'Blade: cutting edge and end bits, no cracks or loose bolts', at: [0, 0.35, -4.62], normal: [0, 0, -1] },
    { id: 'light-l', label: 'Work lights: lenses clean, not broken', at: [-1.55, 2.1, -2.1], normal: [-0.4, 0, -1] },
    { id: 'hoses-l', label: 'Lift cylinder hoses, left: no leaks, rubbing or bulges', at: [-1.0, 2.5, -2.2], normal: [-1, 0.3, 0] },
    { id: 'track-l', label: 'Left track: shoes, rollers, idler; no loose or missing bolts, tension', at: [-1.6, 0.55, -0.4], normal: [-1, 0, 0] },
    { id: 'fuel', label: 'Fuel tank: level in the sight gauge, no leaks, cap on', at: [0.55, 1.72, 1.98], normal: [0, 0, 1] },
    { id: 'ripper', label: 'Ripper: shank, tip and pins', at: [0, 1.0, 2.7], normal: [0, 0.2, 1] },
    { id: 'track-r', label: 'Right track: shoes, rollers, idler; no loose or missing bolts, tension', at: [1.6, 0.55, -0.4], normal: [1, 0, 0] },
    { id: 'extinguisher', label: 'Fire extinguisher behind the seat: in place, gauge in the green', at: [0.64, 2.75, 0.78], normal: [1, 0, 0.2] },
    { id: 'engine-r', label: 'Engine, right side: oil and coolant levels, no leaks under the hood', at: [1.0, 2.3, -2.4], normal: [1, 0, 0] },
    { id: 'hoses-r', label: 'Tilt cylinder hoses on the right push arm: no leaks or rubbing', at: [1.78, 0.95, -2.2], normal: [1, 0.2, 0] },
  ],
};
