import { cylAreas, type ArmStatics } from './statics';

/**
 * The excavator's payload scale (block E3), as the on-board weighing kits do it: pressure transducers on the
 * boom cylinders' head and rod sides and the arm's angle sensors; each bucket is weighed on the move, while
 * the boom lifts it out of the dig (dynamic weighing): the cylinders' force, less what the empty arm takes at
 * that pose (the scale's own model of it), over the load's lever about the boom's foot pin.
 *
 * What makes it read wrong, as on the real kits:
 *  - the boom speeding up or slowing down during the lift: the cylinders then also push the arm's and the
 *    load's inertia. The kit's calibration takes out the empty arm's (it knows its angular acceleration from
 *    the angle sensors), not the load's: so it weighs only once the lift is steady, and a lift that is jerked
 *    or changes speed while it weighs is thrown out and the card says so; a smooth one reads within about 2 %;
 *  - the transducers' noise (about 2 bar), averaged over the weighing;
 *  - its zero: it was calibrated with a lighter general-purpose bucket than the rock bucket fitted, so until it
 *    is zeroed (tared) with the bucket empty it reads `CAL_BUCKET_ERR` t heavy.
 * (The swing's own effect is left out: the kits this follows compensate it.)
 *
 * Each weighed bucket is added to the truck's total when it is tipped into the truck (not when dumped
 * anywhere else); the total, the target, what is still to go and the passes; for the last pass, how much it
 * should carry; zeroing (tare) and clearing the total for the next truck.
 */

/** The bucket the scale was calibrated with weighs this much less than the one on the machine (t). */
export const CAL_BUCKET_ERR = 0.15;
/** The boom raising at least this fast (rad/s), steadily, out of the ground: a lift to weigh. */
const LIFT_RATE = 0.12;
/** It weighs over this much of the boom's travel (rad), once the lift is steady. */
export const WEIGH_ARC = 0.12;
/** Steady: the boom's angular acceleration under this (rad/s^2) for `SETTLE` s before the weighing. */
const STEADY_ACC = 0.25;
const SETTLE = 0.25;
/** Thrown out: the boom's angular acceleration over this (rad/s^2) while it weighs, or its speed changing by more than `SPEED_CHANGE` of itself. */
export const JERK = 0.8;
const SPEED_CHANGE = 0.25;
/** The transducers' noise (bar, about one sigma). */
const NOISE = 2;
/** Under this (t) a weighed bucket is empty. */
export const EMPTY_T = 0.3;

export type ScaleStatus = 'idle' | 'weighing' | 'weighed' | 'void';

export interface ScaleInput {
  dt: number;
  statics: ArmStatics;
  /** In the bucket now (t): only to put the scale's own model of the empty arm together (see `reading`). */
  load: number;
  /** The boom's speed (rad/s, up +) and angular acceleration (rad/s^2). */
  boomRate: number;
  boomAcc: number;
  /** The bucket in the ground or cutting: no weighing. */
  inGround: boolean;
}

export class PayloadScale {
  status: ScaleStatus = 'idle';
  /** The last bucket weighed (t), and whether it is still in the bucket waiting to go into a truck. */
  bucket = 0;
  pending = false;
  /** This truck: its total (t), the passes added, the passes tipped in unweighed, the target (t). */
  total = 0;
  passes = 0;
  unweighed = 0;
  target = 20;
  /** The zero (t) taken off every reading: what the empty bucket read when it was last tared. */
  tare = 0;
  /** The empty bucket's last reading (t, before the tare), for taring. */
  emptyRead = NaN;
  /** Why the last weighing was thrown out, if it was. */
  why: '' | 'jerk' | 'short' = '';
  /** How many weighings have been thrown out since the last clear. */
  voids = 0;
  /** The live reading during a weighing (t), for the display. */
  live = 0;
  private steady = 0;
  private v0 = 0;
  private arc = 0;
  private sum = 0;
  private n = 0;
  private seed = 0x51ce17;

  private rand(): number {
    let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  }
  /** About normal, one sigma (the sum of three uniforms). */
  private gauss(): number {
    return (this.rand() + this.rand() + this.rand()) * 2;
  }

  /**
   * What the scale reads now (t, before the tare): the boom cylinders' measured force as a moment about the
   * boom's foot (the weights, plus the arm's inertia times the boom's acceleration, plus the transducers'
   * noise), less its model of the empty arm (calibrated with the lighter bucket), over the load's lever.
   */
  reading(i: ScaleInput): number {
    const S = i.statics;
    const per = S.perTonne;
    if (Math.abs(per) < 1e-3) return 0;
    const c = S.cyl.boom;
    // The noise on both sides' pressures, as a moment (bar → kN on the areas → kN m on the arm).
    const A = cylAreas('boom');
    const dF = (this.gauss() * NOISE * A.head - this.gauss() * NOISE * A.rod) * 100;
    // Measured: what holds the weights, and what speeds the arm and its load up (it takes more to raise them faster).
    const measured = S.boomMoment - S.boomInertia * i.boomAcc - dF * c.arm;
    // The scale's model of the empty arm (its weights and inertia), with the bucket it was calibrated with
    // (CAL_BUCKET_ERR t lighter): what is left is the load, its inertia (not modelled) and the noise.
    const empty = S.boomMoment - (i.load + CAL_BUCKET_ERR) * per - (S.boomInertia - i.load * S.loadR2) * i.boomAcc;
    return (measured - empty) / per;
  }

  /** One step: weigh a steady lift out of the ground. Returns what happened, for the cab to say. */
  step(i: ScaleInput): '' | 'weighed' | 'void' | 'empty' {
    // Back into the dig with a weighed bucket (topping it up): it is weighed again on the next lift.
    if (i.inGround && this.pending) {
      this.pending = false;
      this.status = 'idle';
    }
    const lifting = i.boomRate > LIFT_RATE && !i.inGround;
    if (this.status === 'weighing') {
      // The boom stopped (or the bucket went back in) before the arc was done; or it jerked.
      if (!lifting) return this.finish(false, 'short');
      if (Math.abs(i.boomAcc) > JERK) return this.finish(false, 'jerk');
      const r = this.reading(i);
      this.sum += r;
      this.n++;
      this.live = this.sum / this.n - this.tare;
      this.arc += i.boomRate * i.dt;
      if (this.arc >= WEIGH_ARC) {
        // Sped up or slowed down over the weighing: the load's inertia is in it.
        const ok = Math.abs(i.boomRate - this.v0) < SPEED_CHANGE * this.v0;
        return this.finish(ok, ok ? '' : 'jerk');
      }
      return '';
    }
    // Waiting for a steady lift: the boom rising, its speed settled for a moment, out of the ground.
    if (lifting && Math.abs(i.boomAcc) < STEADY_ACC) this.steady += i.dt;
    else this.steady = 0;
    if (this.steady >= SETTLE && !this.pending) {
      this.status = 'weighing';
      this.arc = this.sum = this.n = 0;
      this.v0 = i.boomRate;
    }
    return '';
  }

  private finish(ok: boolean, why: 'jerk' | 'short' | ''): '' | 'weighed' | 'void' | 'empty' {
    this.steady = 0;
    const raw = this.n ? this.sum / this.n : 0;
    if (!ok) {
      this.status = 'idle';
      // Thrown out only if there was something to weigh (an empty bucket's lift going wrong doesn't matter).
      if (this.n > 0 && raw - this.tare > EMPTY_T) {
        this.status = 'void';
        this.why = why;
        this.voids++;
        return 'void';
      }
      return '';
    }
    const w = raw - this.tare;
    if (w < EMPTY_T) {
      this.emptyRead = raw;
      this.status = 'idle';
      return 'empty';
    }
    this.bucket = w;
    this.pending = true;
    this.status = 'weighed';
    this.why = '';
    return 'weighed';
  }

  /**
   * The bucket has emptied: into the truck (`intoTruck`) its weighed load goes on the total; anywhere else, it
   * is let go. Returns what happened.
   */
  emptied(intoTruck: boolean): '' | 'added' | 'unweighed' | 'dropped' {
    const had = this.pending;
    this.pending = false;
    if (this.status === 'weighed' || this.status === 'void' || this.status === 'weighing') this.status = 'idle';
    if (!intoTruck) return had ? 'dropped' : '';
    if (had) {
      this.total += this.bucket;
      this.passes++;
      return 'added';
    }
    this.unweighed++;
    return 'unweighed';
  }

  /** Zero the scale on the empty bucket's last reading (lift it empty first). False if there is none. */
  zero(): boolean {
    if (!Number.isFinite(this.emptyRead)) return false;
    this.tare = this.emptyRead;
    this.emptyRead = NaN;
    return true;
  }

  /** The next truck: the total, passes and thrown-out count back to nothing. */
  clear(target = this.target): void {
    this.total = 0;
    this.passes = 0;
    this.unweighed = 0;
    this.voids = 0;
    this.target = target;
    if (this.status === 'void') this.status = 'idle';
  }

  /** Still to go to the target (t; negative over it). */
  get remaining(): number {
    return this.target - this.total;
  }
  /** The mean bucket into this truck (t), or the last weighed one. */
  get mean(): number {
    return this.passes ? this.total / this.passes : this.bucket;
  }
  /** The last pass: what it should carry (t) when less than a mean bucket is still to go; null otherwise. */
  get lastPass(): number | null {
    const m = this.mean;
    const r = this.remaining;
    return m > EMPTY_T && r > 0.05 && r < m * 1.1 ? r : null;
  }
}
