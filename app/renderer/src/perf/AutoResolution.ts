/**
 * Keeps the frame rate up by drawing less when frames come too slowly, and more again when they keep
 * up. Pure logic: fed the time between frames, it says what fraction of the display's pixel ratio to
 * draw at, and before that, for a scene that has steps of detail to give up (`details`; the Holo
 * Room's, scene/room/detail.ts), how many of those.
 *
 * - The display's refresh is taken from the quickest frames seen (the 10th percentile of a second
 *   of frames, the lowest so far, and never slower than 60 Hz, so a scene slow from the start still
 *   counts as slow). The aim is that refresh, but no faster than 72 fps: 60, 90 or 120 Hz alike.
 * - Each second, the median frame: slower than 1.25 aimed intervals (under 48 fps at 60 Hz) two
 *   seconds running steps the resolution down a tenth (to 60 % at the least).
 * - A step down that doesn't make frames at least 7 % quicker (the processor, not the pixels, is
 *   what holds it back) is taken back, and no step down is tried for NO_GAIN_WAIT seconds.
 * - On time (within 8 %) for UP_AFTER seconds running steps it back up a tenth. A step up that is
 *   followed by a step down within FAILED_UP seconds was too soon: the wait before the next doubles
 *   (to 2 minutes at most), so it doesn't see-saw.
 * - Steps of detail are hard to see, so they are also given up to reach a quicker display's own pace (to
 *   120 Hz); all of them given up and still not there, they are all taken back, and that isn't tried
 *   for REACH_WAIT seconds. One that brings little isn't taken back by itself: the next may.
 * - Gaps over 250 ms (a stall, a hidden window, a build) are left out: they aren't the frame rate.
 */
export const RES_SCALES = [1, 0.9, 0.8, 0.7, 0.6] as const;
const SLOW = 1.25;
const ON_TIME = 1.08;
const SLOW_WINDOWS = 2;
const UP_AFTER = 10;
const UP_MAX = 120;
const FAILED_UP = 15;
const GAP = 250;
const NO_GAIN = 0.93;
const NO_GAIN_WAIT = 60;
/** The fastest frame rate worth lowering the resolution for (ms a frame). */
const AIM_MAX = 1000 / 72;
/** ... and worth giving up detail for. */
const REACH_MAX = 1000 / 120;
const REACH_WAIT = 300;

export class AutoResolution {
  /** Off: always full resolution. */
  private on = true;
  /** Steps down from the finest: first those of detail, then along RES_SCALES. */
  level = 0;
  /** How many steps of detail the scene has to give up. */
  private steps = 0;
  /** The display's frame interval (ms) as measured. */
  refresh = 1000 / 60;
  /** Seconds since it started. */
  private t = 0;
  private win: number[] = [];
  private winMs = 0;
  private slow = 0;
  private good = 0;
  private upAfter = UP_AFTER;
  private raisedAt = -Infinity;
  /** The median frame before the last step down, and windows since (-1: none to check). */
  private before = 0;
  private since = -1;
  private noGainUntil = -Infinity;
  private noReachUntil = -Infinity;
  /** The last second's median frame (ms), for the debug line. */
  median = 0;

  get scale(): number {
    return this.on ? RES_SCALES[Math.max(0, this.level - this.steps)] : 1;
  }

  /** Steps of detail given up. */
  get detail(): number {
    return this.on ? Math.min(this.level, this.steps) : 0;
  }

  get details(): number {
    return this.steps;
  }

  /** (Another number of them is another scene: from the top again.) */
  set details(n: number) {
    if (n === this.steps) return;
    this.steps = n;
    this.reset();
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(v: boolean) {
    this.on = v;
    if (!v) this.reset();
  }

  /** Back to full resolution, waiting as at the start (a new scene, the window moved). */
  reset(): void {
    this.level = 0;
    this.win.length = 0;
    this.winMs = 0;
    this.slow = this.good = 0;
    this.upAfter = UP_AFTER;
    this.raisedAt = -Infinity;
    this.since = -1;
    this.noGainUntil = this.noReachUntil = -Infinity;
  }

  /** One frame, `ms` after the last. Returns the scale when a step is taken, else null. */
  frame(ms: number): number | null {
    if (!this.on || !(ms > 0) || ms > GAP) return null;
    this.t += ms / 1000;
    this.win.push(ms);
    this.winMs += ms;
    if (this.winMs < 1000) return null;
    const w = this.win.sort((a, b) => a - b);
    this.median = w[w.length >> 1];
    this.refresh = Math.min(this.refresh, Math.max(1000 / 165, w[Math.floor(w.length * 0.1)]));
    this.win = [];
    this.winMs = 0;
    const was = this.level;
    const last = this.steps + RES_SCALES.length - 1;
    const least = Math.max(this.refresh, AIM_MAX);
    const reach = Math.max(this.refresh, REACH_MAX);
    // With detail to give up, or some given up, the display's own pace is the aim; else the least that will do.
    const reaching = this.steps > 0 && this.level <= this.steps && this.t >= this.noReachUntil;
    const aim = reaching ? reach : least;
    // The window after a step down settles; the next says whether it helped.
    if (this.since >= 0 && ++this.since >= 2) {
      this.since = -1;
      if (this.level > this.steps && this.median > this.before * NO_GAIN) {
        this.level--;
        this.slow = this.good = 0;
        this.noGainUntil = this.t + NO_GAIN_WAIT;
        return this.scale;
      }
    }
    if (this.median > aim * SLOW) {
      this.good = 0;
      if (++this.slow < SLOW_WINDOWS || this.t < this.noGainUntil) {
        // Not yet.
      } else if (reaching && this.level === this.steps && this.median <= least * SLOW) {
        // As quick as it need be, and the display's own pace is out of reach: what was given up for it back again.
        this.level = 0;
        this.slow = 0;
        this.noReachUntil = this.t + REACH_WAIT;
      } else if (this.level < last) {
        this.level++;
        this.slow = 0;
        this.before = this.median;
        this.since = 0;
        if (this.t - this.raisedAt < FAILED_UP) this.upAfter = Math.min(UP_MAX, this.upAfter * 2);
      }
    } else if (this.median <= aim * ON_TIME) {
      this.slow = 0;
      if (++this.good >= this.upAfter && this.level > 0) {
        this.level--;
        this.good = 0;
        this.raisedAt = this.t;
      }
    } else {
      this.slow = 0;
      this.good = 0;
    }
    return this.level === was ? null : this.scale;
  }
}
