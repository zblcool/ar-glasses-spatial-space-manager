import { Vector2 } from 'three';
import { OneEuro } from './OneEuro';

/** A 3D point: MediaPipe's world landmarks (metres, about the hand's centre). */
export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** MediaPipe hand landmarks used here. */
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const INDEX_PIP = 6;
const INDEX_TIP = 8;

/** What pressed: the index finger dipping (tap), the hand jabbing forward (poke), thumb on index (pinch). */
export type PressKind = 'tap' | 'poke' | 'pinch';

/**
 * Tap: the index finger counts as straight (pointing, ready to tap) below
 * this bend (degrees, knuckle + middle joint). A tap must start within
 * ARM_KEEP of the finger being straight, and bend it by TAP_RISE more
 * within TAP_WINDOW: a quick dip, like tapping a key. A slow curl (a hand
 * relaxing) is too slow to count.
 */
const ARM_CURL = 50;
const ARM_KEEP = 0.6;
const TAP_RISE = 30;
const TAP_WINDOW = 0.2;
/** Released once the bend is back below base + this share of (peak - base). */
const TAP_RELEASE = 0.45;
/**
 * Poke: the whole hand jabs toward what it points at and comes back, finger
 * straight, like pressing a lift button. reach is the log of the hand's
 * apparent size, so POKE_DEPTH 0.08 is the hand ~8 % nearer the camera (a firm jab of
 * 4-6 cm). It clicks only once the hand comes back (POKE_RETURN of the way,
 * and at least that share of POKE_DEPTH) within POKE_BACK of its peak, so
 * reaching forward to a new spot doesn't click.
 */
const POKE_DEPTH = 0.08;
const POKE_WINDOW = 0.3;
const POKE_BACK = 0.5;
const POKE_RETURN = 0.5;
/**
 * A poke goes toward what the finger points at, so the hand hardly moves
 * across the view (view NDC); a hand sweeping sideways changes its apparent
 * size too (perspective), and isn't a poke.
 */
const POKE_DRIFT = 0.12;
/** After a poke's click, no new poke for this long (s): the arm settling back isn't another. */
const POKE_REST = 0.4;
/** Pinch = thumb tip to index tip, relative to hand size; two thresholds so it doesn't flicker. */
export const PINCH_ON = 0.25;
export const PINCH_OFF = 0.4;
/** The pinch meter (pinchLevel) starts filling at this ratio: a loosely open thumb and index. */
const PINCH_METER_FROM = 0.9;
/**
 * While pressed, the dot follows the hand (the index knuckle, which a tap
 * hardly moves) less this much (view NDC): the wobble of a tap or a poke
 * doesn't drag what it pressed, a deliberate drag still does.
 */
const HOLD_DEADZONE = 0.05;
/** After a release the dot glides back onto the fingertip over this long (s). */
const SETTLE = 0.15;
/** How much past it is kept (s). */
const HISTORY = 0.6;

interface Sample {
  t: number;
  curl: number;
  pinch: number;
  /** Lightly filtered `near`. */
  reach: number;
  /** Filtered fingertip and knuckle, view NDC. */
  tx: number;
  ty: number;
  kx: number;
  ky: number;
}

/** One frame's reading of the hand. */
export interface HandReading {
  /** Seconds. */
  t: number;
  /** Fingertip and index knuckle in view NDC (unfiltered, unclamped). */
  tip: Vector2;
  knuckle: Vector2;
  /** Index finger bend (degrees): 0 = straight. */
  curl: number;
  /** Thumb tip to index tip over hand size. */
  pinch: number;
  /**
   * How near the hand is (handNearness, unfiltered), signed so it grows as
   * the hand goes away from you: a poke shows in it.
   */
  near: number;
}

/**
 * Hand gestures for the pointer: the dot sits on the index fingertip (point
 * at something, it is under your fingertip), and a press is
 *  - a tap: a quick dip of the index finger, like tapping a touchscreen or a key
 *    (hold it bent to drag, straighten to let go),
 *  - a poke: a short jab forward and back with the finger straight (a click), or
 *  - a pinch, thumb to index (hold to drag), as before.
 * While pressed the dot is held where the finger was just before the press
 * and then follows the hand, so the tap's own motion doesn't move it.
 *
 * Pure: fed one reading per camera frame (HandTracker), tested on its own.
 */
export class HandGesture {
  /** Pointer in view NDC: the fingertip, held steady while pressed. */
  readonly ndc = new Vector2();
  pressed = false;
  by: PressKind | null = null;
  /** The finger is straight: a tap would count now. */
  armed = false;
  /** 0..1: how near thumb and index are to a pinch (1 = at PINCH_ON, it clicks). For the pointer's meter. */
  pinchLevel = 0;
  /** The point (raw NDC) to draw at the dot, so the hand outline sits on it. */
  readonly anchor = new Vector2();

  private readonly fx = new OneEuro(1.2, 1.5);
  private readonly fy = new OneEuro(1.2, 1.5);
  private readonly kx = new OneEuro(1.2, 1.5);
  private readonly ky = new OneEuro(1.2, 1.5);
  /**
   * The bend is noisy frame to frame (a few mm on 4 cm finger bones is
   * several degrees): a median of three drops single-frame spikes, then a
   * One-Euro filter that opens up for a quick tap.
   */
  private readonly fcurl = new OneEuro(3, 0.02);
  private readonly curl3: number[] = [];
  private readonly pinch3: number[] = [];
  /** `near` for pokes: steady enough at rest, quick enough for a jab. */
  private readonly near3: number[] = [];
  private readonly fnear = new OneEuro(1.2, 2);
  /** A tap seen for one frame: pressed if the next frame agrees (noise rarely lasts two). */
  private tapSeen: Sample | null = null;
  private hist: Sample[] = [];
  private straightFrames = 0;
  private armedUntil = -Infinity;
  /** Press: where it started (filtered fingertip and knuckle then), base and peak of its signal. */
  private readonly onTip = new Vector2();
  private readonly onKnuckle = new Vector2();
  private base = 0;
  private peak = 0;
  /** A poke on its way out: base reach, peak, when it peaked, where it started. */
  private poke: { base: number; peak: number; tPeak: number; at: Sample } | null = null;
  /** A poke's click: pressed for one frame, released the next at the same spot. */
  private pokeClick = false;
  private pokeAfter = -Infinity;
  private readonly settleFrom = new Vector2();
  private settleUntil = -Infinity;

  /** Forget everything (the hand went out of view). */
  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.kx.reset();
    this.ky.reset();
    this.fcurl.reset();
    this.curl3.length = 0;
    this.pinch3.length = 0;
    this.near3.length = 0;
    this.fnear.reset();
    this.tapSeen = null;
    this.hist = [];
    this.pressed = false;
    this.by = null;
    this.armed = false;
    this.straightFrames = 0;
    this.armedUntil = -Infinity;
    this.poke = null;
    this.pokeClick = false;
    this.pokeAfter = -Infinity;
    this.settleUntil = -Infinity;
  }

  update(reading: HandReading): void {
    const t = reading.t;
    const r = {
      ...reading,
      curl: this.fcurl.filter(median3(this.curl3, reading.curl), t),
      pinch: median3(this.pinch3, reading.pinch),
      reach: this.fnear.filter(median3(this.near3, reading.near), t),
    };
    this.pinchLevel = Math.max(0, Math.min(1, (PINCH_METER_FROM - r.pinch) / (PINCH_METER_FROM - PINCH_ON)));
    const s: Sample = {
      t,
      curl: r.curl,
      pinch: r.pinch,
      reach: r.reach,
      tx: this.fx.filter(r.tip.x, t),
      ty: this.fy.filter(r.tip.y, t),
      kx: this.kx.filter(r.knuckle.x, t),
      ky: this.ky.filter(r.knuckle.y, t),
    };
    const hist = this.hist;
    hist.push(s);
    while (hist.length > 2 && hist[0].t < t - HISTORY) hist.shift();

    // Armed: the finger has been straight for a couple of frames, recently.
    this.straightFrames = r.curl < ARM_CURL ? this.straightFrames + 1 : 0;
    if (this.straightFrames >= 2) this.armedUntil = t + ARM_KEEP;
    this.armed = this.straightFrames >= 2 && !this.pressed;

    if (this.pressed) {
      let up = this.pokeClick;
      if (this.by === 'pinch') up = r.pinch > PINCH_OFF;
      else if (this.by === 'tap') {
        this.peak = Math.max(this.peak, r.curl);
        up = r.curl < this.base + TAP_RELEASE * (this.peak - this.base);
      }
      // Released where it was held; the dot glides back onto the fingertip after.
      this.hold(s, r);
      if (up) this.release(s);
      return;
    }

    if (r.pinch < PINCH_ON) {
      this.press('pinch', this.restOf(t - TAP_WINDOW, (q) => q.pinch));
    } else if (t <= this.armedUntil || this.tapSeen) {
      const rest = this.tapSeen ?? this.restOf(t - TAP_WINDOW, (q) => -q.curl);
      const dipped = r.curl - rest.curl > TAP_RISE && r.curl > ARM_CURL - 10;
      if (dipped && this.tapSeen) {
        this.press('tap', rest);
        this.base = rest.curl;
        this.peak = r.curl;
      }
      this.tapSeen = dipped && !this.pressed ? rest : null;
    }
    if (!this.pressed) this.watchPoke(s);
    if (this.pressed) this.hold(s, r);
    else this.follow(s, r);
  }

  /** The sample since `from` where a gesture's signal was most at rest (highest score): just before the motion began. */
  private restOf(from: number, score: (q: Sample) => number): Sample {
    const hist = this.hist;
    let best = hist[hist.length - 1];
    let bs = -Infinity;
    for (const q of hist) {
      if (q.t < from) continue;
      const v = score(q);
      if (v > bs) {
        bs = v;
        best = q;
      }
    }
    return best;
  }

  /** Poke: forward and back, finger straight, then one click where it started. */
  private watchPoke(s: Sample): void {
    const t = s.t;
    const p = this.poke;
    if (p) {
      if (s.curl > ARM_CURL + 15 || Math.hypot(s.kx - p.at.kx, s.ky - p.at.ky) > POKE_DRIFT) {
        this.poke = null;
        return;
      }
      if (s.reach > p.peak) {
        p.peak = s.reach;
        p.tPeak = t;
      }
      if (s.reach < p.base + POKE_RETURN * (p.peak - p.base) && s.reach < p.peak - POKE_RETURN * POKE_DEPTH) {
        // Came back: click where the poke started.
        this.poke = null;
        this.press('poke', p.at);
        this.pokeClick = true;
        this.pokeAfter = t + POKE_REST;
        return;
      }
      // Stayed forward: a reach, not a poke.
      if (t - p.tPeak > POKE_BACK || t - p.at.t > POKE_WINDOW + POKE_BACK) this.poke = null;
      return;
    }
    if (t > this.armedUntil || s.curl > ARM_CURL || t < this.pokeAfter) return;
    const rest = this.restOf(t - POKE_WINDOW, (q) => -q.reach);
    if (s.reach - rest.reach > POKE_DEPTH && rest.curl < ARM_CURL && Math.hypot(s.kx - rest.kx, s.ky - rest.ky) < POKE_DRIFT) {
      this.poke = { base: rest.reach, peak: s.reach, tPeak: t, at: rest };
    }
  }

  private press(kind: PressKind, at: Sample): void {
    this.pressed = true;
    this.tapSeen = null;
    this.by = kind;
    this.poke = null;
    this.onTip.set(at.tx, at.ty);
    this.onKnuckle.set(at.kx, at.ky);
  }

  /** Pressed: the dot stays where the press began and follows the hand past a small dead zone. */
  private hold(s: Sample, r: HandReading): void {
    const dx = s.kx - this.onKnuckle.x;
    const dy = s.ky - this.onKnuckle.y;
    const d = Math.hypot(dx, dy);
    const k = d > HOLD_DEADZONE ? (d - HOLD_DEADZONE) / d : 0;
    this.ndc.set(this.onTip.x + dx * k, this.onTip.y + dy * k);
    // The outline moves with the dot, its knuckle where it was at the press: the finger's dip shows.
    this.anchor.set(r.knuckle.x - this.onKnuckle.x + this.onTip.x, r.knuckle.y - this.onKnuckle.y + this.onTip.y);
  }

  private release(s: Sample): void {
    this.pressed = false;
    this.by = null;
    this.pokeClick = false;
    this.settleFrom.set(this.ndc.x - s.tx, this.ndc.y - s.ty);
    this.settleUntil = s.t + SETTLE;
    // The finger has to straighten again before the next tap.
    this.armedUntil = -Infinity;
    this.straightFrames = 0;
  }

  /** Not pressed: the dot on the (filtered) fingertip, gliding there after a release. */
  private follow(s: Sample, r: HandReading): void {
    const k = Math.max(0, (this.settleUntil - s.t) / SETTLE);
    this.ndc.set(s.tx + this.settleFrom.x * k, s.ty + this.settleFrom.y * k);
    this.anchor.copy(r.tip);
  }
}

/** Median of the last three values (keeps a short history in `buf`). */
function median3(buf: number[], v: number): number {
  buf.push(v);
  if (buf.length > 3) buf.shift();
  if (buf.length < 3) return v;
  const [a, b, c] = buf;
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

/** Palm bones for the hand's distance: wrist to the index and little-finger knuckles, and across. */
const PALM: Array<[number, number]> = [
  [0, 5],
  [0, 17],
  [5, 17],
  [0, 9],
];

/**
 * log of how big the hand looks for its real size: grows as it comes nearer
 * the camera. The world landmarks are turned like the image (x right, y
 * down), so comparing the palm's length across the image with its real
 * length across the same plane cancels out the hand turning; only its
 * distance is left. Without world landmarks, the image size alone.
 */
export function handNearness(img: P3[], world: P3[] | null, aspect: number): number {
  let a = 0;
  let b = 0;
  for (const [i, j] of PALM) {
    a += Math.hypot((img[i].x - img[j].x) * aspect, img[i].y - img[j].y);
    if (world) b += Math.hypot(world[i].x - world[j].x, world[i].y - world[j].y);
  }
  if (!world) return a > 0 ? Math.log(a) : 0;
  return a > 0 && b > 1e-4 ? Math.log(a / b) : 0;
}

/** Index finger bend (degrees) from 3D landmarks: at the knuckle (from the hand's line) plus at the middle joint. */
export function indexCurl(w: P3[]): number {
  return angle(w[WRIST], w[INDEX_MCP], w[INDEX_PIP]) + angle(w[INDEX_MCP], w[INDEX_PIP], w[INDEX_TIP]);
}

/** Thumb tip to index tip over the hand's size (wrist to index knuckle), in 3D. */
export function pinchRatio(w: P3[]): number {
  const size = dist3(w[WRIST], w[INDEX_MCP]);
  return size > 1e-6 ? dist3(w[THUMB_TIP], w[INDEX_TIP]) / size : Infinity;
}

/** Turn (degrees) at b on the way a → b → c: 0 when straight. */
function angle(a: P3, b: P3, c: P3): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = c.z - b.z;
  const l = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz);
  if (l < 1e-12) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / l))) * 180) / Math.PI;
}

function dist3(a: P3, b: P3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
