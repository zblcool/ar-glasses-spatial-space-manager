/**
 * The excavator's loading drill (block 11): load the articulated truck parked on the cab's side to a
 * target payload, as a dispatcher would ask, and be scored on how it was done:
 *
 *  - full passes: each pass's share of the bucket that went into the body (a full bucket is 100 %);
 *  - time: the average cycle, from one pass into the body to the next (dig, lift, swing, tip, back);
 *  - clean: the bucket against the truck's sides, and soil dropped beside the truck instead of in it;
 *  - even: where the load landed in the body, against its middle (a load to one side or one end rides
 *    badly, loads one axle and spills on the road).
 *
 * Pure logic: the scene tells it what the bucket did (pour), what time it is and the bucket's fill
 * (update); it keeps the passes and works out the score when the payload reaches the target.
 */

/** The payload the drill loads to (t): a part load (the truck's rated 39 t is twice the passes). */
export const LOAD_TARGET = 20;
/** Cycle time (s) for full marks and for none. */
export const LOAD_CYCLE = { good: 25, poor: 60 };
/** How far the load's middle can sit from the body's middle (m) for full marks and for none: along it, across it. */
export const LOAD_EVEN = { along: [0.4, 1.6], across: [0.3, 1.0] } as const;
/** Each part's weight in the score (sums to 100). */
export const LOAD_WEIGHTS = { full: 30, time: 25, clean: 25, even: 20 } as const;

export interface LoadPass {
  /** When it went in (s, the drill's clock), the bucket's share that went in (0..1), its weight (t). */
  t: number;
  share: number;
  mass: number;
}

export interface LoadResult {
  passes: number;
  payload: number;
  /** Mean share of a full bucket per pass (0..1). */
  fill: number;
  /** Mean cycle (s) and the time from the first pass to the last. */
  cycle: number;
  time: number;
  bumps: number;
  /** Soil dropped beside the truck (m^3, loose). */
  spilled: number;
  /** Where the load's middle is from the body's (m): along it (+ to the tail), across it. */
  along: number;
  across: number;
  parts: { full: number; time: number; clean: number; even: number };
  score: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 1 at or under `good`, 0 at or over `poor`, straight between. */
const band = (v: number, good: number, poor: number) => clamp01((poor - v) / (poor - good));

export class LoadDrill {
  active = false;
  /** The drill's clock at its start (s, the scene's). */
  private t0 = 0;
  readonly passes: LoadPass[] = [];
  /** The pass going in now: what has gone into the body since the bucket last came back empty. */
  private open = { vol: 0, mass: 0, t: 0 };
  private bumps0 = 0;
  private lastFill = 0;
  bumps = 0;
  spilled = 0;
  /** Mass-weighted sums of where the load landed (body frame, from its middle). */
  private m = 0;
  private mx = 0;
  private mz = 0;
  payload = 0;
  result: LoadResult | null = null;
  /** The best score this session (for the menu). */
  best = -1;

  constructor(
    /** The bucket's capacity (m^3, loose). */
    readonly bucket: number,
    readonly target = LOAD_TARGET,
  ) {}

  start(t: number, bumps: number): void {
    this.active = true;
    this.t0 = t;
    this.passes.length = 0;
    this.open = { vol: 0, mass: 0, t: 0 };
    this.bumps0 = bumps;
    this.bumps = 0;
    this.lastFill = 0;
    this.spilled = 0;
    this.m = this.mx = this.mz = 0;
    this.payload = 0;
    this.result = null;
  }

  stop(): void {
    this.active = false;
  }

  /**
   * Soil let go: into the body (`at`: where, body frame from its middle: x across, z along), or onto the
   * ground (`at` null; `near` if it was beside the truck: spilled).
   */
  pour(t: number, vol: number, mass: number, at: { x: number; z: number } | null, near: boolean): void {
    if (!this.active) return;
    if (!at) {
      if (near) this.spilled += vol;
      return;
    }
    if (this.open.vol === 0) this.open.t = t - this.t0;
    this.open.vol += vol;
    this.open.mass += mass;
    this.m += mass;
    this.mx += mass * at.x;
    this.mz += mass * at.z;
  }

  /**
   * Each frame: the bucket's fill (m^3), the times it has met the truck's sides, the truck's payload (t).
   * A pass closes when the bucket is empty again; the drill ends when the payload reaches the target.
   * Returns the result the frame it ends.
   */
  update(t: number, fill: number, bumps: number, payload: number): LoadResult | null {
    if (!this.active) return null;
    this.bumps = bumps - this.bumps0;
    this.payload = payload;
    // The pass ends when the bucket is empty, or digging again (a little left in it, carried back).
    if (this.open.vol > 0 && (fill === 0 || fill > this.lastFill + 1e-4)) this.closePass();
    this.lastFill = fill;
    if (payload >= this.target - 0.05 && this.open.vol === 0) {
      this.active = false;
      this.result = this.score();
      this.best = Math.max(this.best, this.result.score);
      return this.result;
    }
    void t;
    return null;
  }

  private closePass(): void {
    this.passes.push({ t: this.open.t, share: Math.min(1, this.open.vol / this.bucket), mass: this.open.mass });
    this.open = { vol: 0, mass: 0, t: 0 };
  }

  /** The score so far (or at the end). */
  score(): LoadResult {
    const n = this.passes.length;
    const fill = n ? this.passes.reduce((a, p) => a + p.share, 0) / n : 0;
    const time = n > 1 ? this.passes[n - 1].t - this.passes[0].t : 0;
    const cycle = n > 1 ? time / (n - 1) : 0;
    const along = this.m > 0 ? this.mz / this.m : 0;
    const across = this.m > 0 ? this.mx / this.m : 0;
    const W = LOAD_WEIGHTS;
    const parts = {
      full: W.full * clamp01((fill - 0.5) / 0.4),
      time: n > 1 ? W.time * band(cycle, LOAD_CYCLE.good, LOAD_CYCLE.poor) : 0,
      clean: Math.max(0, W.clean - 8 * this.bumps - 10 * this.spilled),
      even: W.even * Math.min(band(Math.abs(along), LOAD_EVEN.along[0], LOAD_EVEN.along[1]), band(Math.abs(across), LOAD_EVEN.across[0], LOAD_EVEN.across[1])),
    };
    const r = (v: number) => Math.round(v * 10) / 10;
    return {
      passes: n,
      payload: r(this.payload),
      fill: Math.round(fill * 100) / 100,
      cycle: r(cycle),
      time: r(time),
      bumps: this.bumps,
      spilled: Math.round(this.spilled * 100) / 100,
      along: Math.round(along * 100) / 100,
      across: Math.round(across * 100) / 100,
      parts: { full: r(parts.full), time: r(parts.time), clean: r(parts.clean), even: r(parts.even) },
      score: Math.round(parts.full + parts.time + parts.clean + parts.even),
    };
  }
}
