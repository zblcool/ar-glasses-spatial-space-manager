import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BLADE_HALF_W, BLADE_TOP, bladeMatrix, EDGE_Y, EDGE_Z, LIFT_MAX, LIFT_MIN, TILT_MAX } from './dozer';
import type { Blade } from './ground';
import { clamp01 } from './noise';
import { pushFactor, SOIL, SOILS, type SoilType } from './soil';

/** Something the dozer cannot drive through: a circle, or a box turned by yaw (half sizes hx, hz). */
export interface Obstacle {
  x: number;
  z: number;
  r?: number;
  hx?: number;
  hz?: number;
  yaw?: number;
  /** Its height range, so a truck on the bench below is no obstacle. */
  y0: number;
  y1: number;
  name?: string;
}

/** Driver's commands, each -1..1. */
export interface Controls {
  /** Forward (+) / reverse (-). */
  throttle: number;
  /** Right (+) / left (-). */
  steer: number;
  /** Raise (+) / lower (-) the blade. */
  lift: number;
  /** Tilt the blade: right end down (+). */
  tilt: number;
  /**
   * The truck's service brake pedal (0..1), on top of the throttle: S held with W (the
   * accelerator) is both pedals at once. Alone, S is a negative throttle. The dozer has none.
   */
  brake?: number;
}

/** What the dozer drives over and into. */
export interface World {
  /** Height of whatever the tracks stand on at (x, z): ground, soil, rocks. */
  support(x: number, z: number): number;
  /** Height of the firm ground at (x, z), under any loose soil: what the blade has to cut. */
  firm(x: number, z: number): number;
  /** Fraction of the blade's edge up against ground higher than the blade (0..1). */
  wall(b: Blade): number;
  /** What the tracks run on, and what the ground is made of in place (what the blade cuts), at (x, z). */
  surface(x: number, z: number): SoilType;
  bank(x: number, z: number): SoilType;
  obstacles: Obstacle[];
  inBounds(x: number, z: number): boolean;
}

/** Top speed per gear (m/s): forward, reverse. */
const FWD = [1.0, 1.8, 3.2];
const REV = [1.3, 2.3, 3.9];
const GAUGE = 2.55;
const TURN = 0.42;
const ACCEL = 1.1;
const DECEL = 2.6;
export const PITCH_MAX = (32 * Math.PI) / 180;
export const ROLL_MAX = (30 * Math.PI) / 180;
/** Loose soil the blade carries before it slows the dozer to a crawl (m^3). */
export const CAPACITY = 12;
/**
 * Where a heaped blade starts to slow the dozer, per gear (m^3; it stops PUSH_SPAN later):
 * a lower gear gives more drawbar pull, so 1st pushes the biggest pile and 3rd the smallest.
 */
const PUSH_START = [CAPACITY * 1.5, CAPACITY * 1.25, CAPACITY];
const PUSH_SPAN = CAPACITY * 0.5;
/** Footprint, blade to ripper: centre z and half sizes. */
const BOX = { cz: -1.05, hx: 2.5, hz: 4.35 };
/** Track contact samples (dozer frame): every 0.325 m along each track, and across its width. */
const TRACK_Z = Array.from({ length: 11 }, (_, k) => -1.85 + k * 0.325);
const TRACK_DX = [-0.25, 0.25];
const TRACK_ZC = TRACK_Z.reduce((a, b) => a + b, 0) / TRACK_Z.length;
const TRACK_ZZ = TRACK_Z.reduce((a, z) => a + (z - TRACK_ZC) ** 2, 0);
/** How far a track may sink into a lump before it rides up on it (soft ground) (m). */
const SINK = 0.03;
/** Most the dozer can lift its own nose by pushing the blade into the ground (rad). */
const NOSE_LIFT_MAX = (12 * Math.PI) / 180;
/** Where the tracks' rear ends touch (the pivot when the blade lifts the nose), dozer frame z. */
const PIVOT_Z = 1.4;
/** Blade height when travelling, raised to as you take the controls (m). */
export type EngineState = 'off' | 'cranking' | 'running';
/** Idle speed (rpm); how long the starter cranks; how long it takes to settle once it catches (s). */
export const IDLE = 750;
const CRANK_T = 1.5;
const CATCH_T = 1.2;
const STILL: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0 };
export const CARRY_LIFT = 0.3;
/** Blade hydraulics: lift (m/s) and tilt (rad/s) at full stick. */
const LIFT_RATE = 0.45;
const TILT_RATE = 0.22;
/** The ripper: how fast it goes down or up (full travel per second), and how deep its tip goes fully down (m). */
const RIPPER_RATE = 0.5;
export const RIPPER_DEPTH = 0.6;
/** Where the shank's tip is in the dozer frame (z), behind the tracks. */
export const RIPPER_Z = 3.15;
/** With a hydraulic failure the blade sinks back on its own this fast (m/s). */
const LIFT_DRIFT = 0.04;

interface Pose {
  y: number;
  pitch: number;
  roll: number;
  /** How far the ground falls away just past the front and rear ends of the tracks (a drop-off). */
  dropF: number;
  dropR: number;
  /** Blade edge against firm ground (see Vehicle.bladeGap), and nose lift from the blade (rad). */
  gap: number;
  lift: number;
}
/** Look this far, and twice as far, past the ends of the tracks for a drop-off (m)… */
const DROP_LOOK = 1.2;
/**
 * …and stop at the brink of ground that keeps falling more than this per look (about 47°): a
 * bench face, not a trench the blade has dug, which the dozer can nose into.
 */
const DROP_MAX = 1.3;

type Blocked = 'none' | 'hit' | 'slope' | 'edge' | 'wall';

/**
 * The dozer as a vehicle: skid steering on two tracks, sitting on the ground
 * under them (pitch and roll from where the tracks touch), stopped by slopes
 * it cannot climb, by machines and boulders, and by ground higher than its
 * blade; slowed and finally stalled by the soil it pushes.
 */
export class Vehicle {
  x = 0;
  z = 0;
  yaw = 0;
  /** Smoothed body pose. */
  y = 0;
  pitch = 0;
  roll = 0;
  private vy = 0;
  private vp = 0;
  private vr = 0;
  /** Commanded belt speed (average) and turn rate. */
  v = 0;
  w = 0;
  /** Ground speed along the heading (m/s). */
  speed = 0;
  gear = 2;
  lift = 0;
  tilt = 0;
  /** Loose soil against the blade (m^3), set from the soil step. */
  load = 0;
  /** 0..1: belts running without moving the dozer (stalled against soil or a face). */
  slip = 0;
  rpm = 0;
  beltL = 0;
  beltR = 0;
  /** Knock felt in the cab (decays). */
  shake = 0;
  /** What stopped the last move ('' if nothing). */
  blocked: Blocked = 'none';
  /** The driver is on the controls (engine above idle). */
  engaged = false;
  /** The engine: off until the driver first takes the controls, then the starter turns it over and it catches. */
  engine: EngineState = 'off';
  /** Seconds in the current engine state. */
  engineT = 0;
  /** Black smoke as it catches (1, fading). */
  puff = 0;
  /**
   * The cutting edge against the firm ground under it (m): positive = clear of the ground,
   * about zero = touching, negative = cutting that deep.
   */
  bladeGap = 1;
  /** The blade is pressed into firm ground hard enough to carry the nose (rad of lift). */
  noseLift = 0;
  /** Raise (or lower) the blade to this height on its own, until the driver touches the blade stick. */
  carryTo: number | null = null;
  /** What the tracks run on, and what the blade is cutting (soil.ts). */
  under: SoilType = SOILS[SOIL];
  cutting: SoilType = SOILS[SOIL];
  /** Weight of a cubic metre of what is on the blade (t). */
  loadDensity = SOILS[SOIL].density;
  /** The ripper: 0 raised .. 1 fully down, and where it is going. */
  ripper = 0;
  ripperDown = false;
  /** 0..1: how much whole rock (or road base) the shank is tearing through (it drags). */
  ripLoad = 0;
  /** Faults an instructor can set: the blade's hydraulics gone (it sinks and will not rise), the engine running hot (power cut). */
  hydraulicFault = false;
  overheat = false;
  /** The brakes fading (a fault): the machine takes much longer to stop. */
  brakeFade = false;
  /** How wet the ground is (0..1, rain): less grip to push with, slower up a grade, longer to stop. */
  wet = 0;
  /** How far the edge may go below the firm ground this step: a blade bites in only when driven forward. */
  private bite = 0.02;
  /** Last commands, for the joysticks. */
  readonly controls: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0 };
  readonly matrix = new Matrix4();
  readonly blade: Blade = { cx: 0, cz: 0, ux: 1, uz: 0, vx: 0, vz: -1, halfW: BLADE_HALF_W, yL: 0, yR: 0, top: BLADE_TOP };
  private accelPitch = 0;
  private lastV = 0;
  private readonly fitOut: Pose = { y: 0, pitch: 0, roll: 0, dropF: 0, dropR: 0, gap: 1, lift: 0 };
  private readonly target: Pose = { y: 0, pitch: 0, roll: 0, dropF: 0, dropR: 0, gap: 1, lift: 0 };
  private readonly hs = new Float64Array(TRACK_Z.length);
  private readonly m = new Matrix4();
  private readonly bm = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly tmpBlade: Blade = { ...this.blade };
  private readonly ends = [0, 0, 0, 0];
  private readonly past = [0, 0, 0, 0];
  private readonly far = [0, 0, 0, 0];

  /** Put the dozer at (x, z) facing yaw, settled on the ground. */
  place(x: number, z: number, yaw: number, w: World): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.fit(x, z, yaw, w, this.target);
    this.y = this.target.y;
    this.pitch = this.target.pitch;
    this.roll = this.target.roll;
    this.vy = this.vp = this.vr = 0;
    this.v = this.w = this.speed = 0;
    this.updateMatrix();
  }

  shiftGear(d: number): void {
    this.gear = Math.max(1, Math.min(3, this.gear + d));
  }

  /** Gear and direction as the monitor shows it. */
  /** Load at which the blade starts to slow the dozer, and at which it stalls, in this gear (m^3). */
  /** Where the push slows (m^3): the gear's pull, times the grip on this ground over the weight of the load. */
  get pushStart(): number {
    return PUSH_START[this.gear - 1] * this.pushK;
  }

  get pushStall(): number {
    return (PUSH_START[this.gear - 1] + PUSH_SPAN) * this.pushK;
  }

  private get pushK(): number {
    return pushFactor(this.under, this.loadDensity) * (this.overheat ? 0.6 : 1) * (1 - 0.3 * this.wet);
  }

  /** 0..1: how far the heap on the blade has slowed the push (1 = stalled, belts slipping). */
  get overload(): number {
    return clamp01((this.load - this.pushStart) / (PUSH_SPAN * this.pushK));
  }

  get gearLabel(): string {
    if (!this.engaged) return 'P';
    const t = this.controls.throttle;
    return `${this.gear}${t > 0.05 ? 'F' : t < -0.05 ? 'R' : 'N'}`;
  }

  /** Turn the key: the starter cranks it, then it catches. False if it's already going. */
  startEngine(): boolean {
    if (this.engine !== 'off') return false;
    this.engine = 'cranking';
    this.engineT = 0;
    return true;
  }

  /** Dev: running at once (tests that drive straight away). */
  runEngine(): void {
    if (this.engine === 'running') return;
    this.engine = 'running';
    this.engineT = CATCH_T;
    this.rpm = IDLE;
  }

  step(dt: number, c: Controls, w: World): void {
    // The engine: nothing moves (no drive, no hydraulics) until it runs.
    this.engineT += dt;
    if (this.engine === 'cranking' && this.engineT >= CRANK_T) {
      this.engine = 'running';
      this.engineT = 0;
      this.puff = 1;
    }
    this.puff *= Math.exp(-dt * 1.6);
    const running = this.engine === 'running';
    if (!running) c = STILL;
    if (Math.abs(c.lift) > 0.05) this.carryTo = null;
    Object.assign(this.controls, c);
    let lift = c.lift;
    if (this.carryTo !== null && running) {
      const d = this.carryTo - this.lift;
      lift = Math.max(-1, Math.min(1, d / (LIFT_RATE * 0.25)));
      if (Math.abs(d) < 0.005) this.carryTo = null;
    }
    if (this.hydraulicFault) {
      // No pressure: the blade only goes down (lowering it is the right thing to do), and sinks on its own.
      this.carryTo = null;
      lift = Math.min(0, lift) - LIFT_DRIFT / LIFT_RATE;
      if (this.bladeGap < 0.01) lift = Math.max(lift, 0);
    }
    this.lift = Math.max(LIFT_MIN, Math.min(LIFT_MAX, this.lift + lift * LIFT_RATE * dt));
    // The ripper follows its lever (not without hydraulics, but it does fall).
    const rt = this.ripperDown && (running || this.hydraulicFault) ? 1 : this.hydraulicFault ? this.ripper : 0;
    this.ripper += Math.max(-RIPPER_RATE * dt, Math.min(RIPPER_RATE * dt, rt - this.ripper));
    // The engine and the joystick answer the automatic raise too.
    c = lift === c.lift ? c : { ...c, lift };
    this.tilt = Math.max(-TILT_MAX, Math.min(TILT_MAX, this.tilt + c.tilt * TILT_RATE * dt));

    // Travel: belts follow the stick, slower with a full blade or uphill, in soft ground, or ripping.
    this.under = w.surface(this.x, this.z);
    const loadK = clamp01(this.load / CAPACITY);
    let vmax = (c.throttle >= 0 ? FWD : REV)[this.gear - 1];
    if (c.throttle > 0) vmax *= 1 - 0.45 * loadK;
    vmax *= 1 - this.under.drag;
    if (this.overheat) vmax *= 0.6;
    vmax *= 1 - 0.12 * this.wet;
    // The shank in the ground: forward it tears through (slowly in rock); backwards it would snap, so it holds.
    const inGround = this.ripper > 0.25;
    if (inGround) vmax *= c.throttle >= 0 ? 1 - 0.65 * this.ripLoad - 0.15 * this.ripper : 0.08;
    const climb = Math.max(0, Math.sin(this.pitch) * (c.throttle >= 0 ? 1 : -1));
    vmax *= 1 - Math.min(0.55, climb * 1.6 * (1 + 0.6 * this.wet));
    const vt = c.throttle * vmax;
    const speeding = Math.abs(vt) > Math.abs(this.v) && vt * this.v >= 0;
    const acc = speeding ? ACCEL : DECEL * (this.brakeFade ? 0.4 : 1) * (1 - 0.25 * this.wet);
    this.v += Math.max(-acc * dt, Math.min(acc * dt, vt - this.v));
    const sgn = this.v < -0.1 ? -1 : 1;
    const wt = -c.steer * TURN * sgn * (1 - 0.3 * loadK);
    this.w += Math.max(-1.2 * dt, Math.min(1.2 * dt, wt - this.w));

    // The blade bites into firm ground only while it is driven forward; standing (or reversing,
    // back-dragging) it rests on the ground, and pushing it down lifts the dozer's nose instead.
    const bx = this.blade.cx;
    const bz = this.blade.cz;
    this.cutting = w.bank(bx, bz);
    this.bite = (0.02 + 0.06 * Math.max(0, this.v)) * this.cutting.bite;

    // Ground motion: a blade heaped past capacity stalls it (the belts keep running).
    const overload = this.overload;
    let vg = this.v > 0 ? this.v * (1 - overload) : this.v;
    let wg = this.w;
    let blocked: Blocked = 'none';
    if (Math.abs(vg) > 1e-5 || Math.abs(wg) > 1e-5) {
      const ny = this.yaw + wg * dt;
      const my = this.yaw + wg * dt * 0.5;
      const nx = this.x - Math.sin(my) * vg * dt;
      const nz = this.z - Math.cos(my) * vg * dt;
      blocked = this.check(nx, nz, ny, w);
      if (blocked === 'none') {
        this.x = nx;
        this.z = nz;
        this.yaw = ny;
      } else {
        if (blocked === 'hit') {
          // A knock: felt in the cab, the nose dips, the drive stops.
          const k = Math.min(1, Math.abs(this.v) / 2);
          this.shake = Math.min(1.5, this.shake + 0.4 + k);
          this.vp -= Math.sign(this.v || 1) * k * 0.6;
          this.v = 0;
          this.w = 0;
        } else if (blocked !== 'wall') {
          // Too steep, or the edge of the work area: stop.
          this.v = 0;
          this.w *= 0.5;
        }
        vg = 0;
        wg = 0;
      }
    }
    this.blocked = blocked;
    this.speed = vg;
    const slipT = blocked === 'wall' ? 1 : this.v > 0 ? overload : 0;
    this.slip += (slipT - this.slip) * Math.min(1, dt * 6);
    this.beltL += (this.v - (this.w * GAUGE) / 2) * dt;
    this.beltR += (this.v + (this.w * GAUGE) / 2) * dt;

    // Body: springs toward where the tracks (and the blade, if it bears) rest; 60 t settles heavily.
    this.fit(this.x, this.z, this.yaw, w, this.target);
    this.bladeGap = this.target.gap;
    this.noseLift = this.target.lift;
    const spring = (x: number, v: number, t: number, om: number) => v + (om * om * (t - x) - 2 * om * v) * dt;
    this.vy = spring(this.y, this.vy, this.target.y, 11);
    this.vp = spring(this.pitch, this.vp, this.target.pitch, 8);
    this.vr = spring(this.roll, this.vr, this.target.roll, 8);
    this.y += this.vy * dt;
    this.pitch += this.vp * dt;
    this.roll += this.vr * dt;
    const accel = (this.speed - this.lastV) / Math.max(dt, 1e-3);
    this.lastV = this.speed;
    this.accelPitch += (Math.max(-0.012, Math.min(0.012, accel * 0.006)) - this.accelPitch) * Math.min(1, dt * 4);
    this.shake *= Math.exp(-dt * 5);

    // Engine: up with the sticks, lugging down under load.
    const demand = this.engaged ? Math.max(Math.abs(c.throttle), Math.abs(c.steer) * 0.7, Math.abs(c.lift) * 0.6, Math.abs(c.tilt) * 0.5) : 0;
    let rpmT = IDLE + 1150 * demand - 280 * loadK * Math.max(0, c.throttle) - 220 * this.slip - 260 * this.ripLoad * Math.max(0, c.throttle);
    if (this.overheat) rpmT = Math.min(rpmT, 1300);
    let rate = 2.5;
    if (this.engine === 'off') {
      rpmT = 0;
      rate = 1.8;
    } else if (this.engine === 'cranking') {
      // The starter drags it round, unevenly, against each compression.
      rpmT = 175 + 30 * Math.sin(this.engineT * 2 * Math.PI * 1.3);
      rate = 6;
    } else if (this.engineT < CATCH_T) {
      // It catches: flares up, then the governor brings it down to idle.
      rpmT = this.engineT < 0.35 ? 1180 : rpmT;
      rate = this.engineT < 0.35 ? 9 : 3;
    }
    this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-dt * rate));
    this.updateMatrix();
  }

  /** Can the dozer be at (x, z, yaw)? */
  private check(x: number, z: number, yaw: number, w: World): Blocked {
    if (!w.inBounds(x, z)) return 'edge';
    const p = this.fit(x, z, yaw, w, this.fitOut);
    const cur = this.target;
    if (Math.abs(p.pitch) > PITCH_MAX && Math.abs(p.pitch) > Math.abs(cur.pitch) + 1e-3) return 'slope';
    if (Math.abs(p.roll) > ROLL_MAX && Math.abs(p.roll) > Math.abs(cur.roll) + 1e-3) return 'slope';
    // The edge of a bench (or any drop): stop with the idler at the brink, as a driver would,
    // and then only let the dozer back away from it.
    const fwd = (this.x - x) * Math.sin(this.yaw) + (this.z - z) * Math.cos(this.yaw);
    if (p.dropF > DROP_MAX && (fwd > 1e-6 || p.dropF > cur.dropF + 1e-3)) return 'edge';
    if (p.dropR > DROP_MAX && (fwd < -1e-6 || p.dropR > cur.dropR + 1e-3)) return 'edge';
    for (const o of w.obstacles) {
      if (overlaps(x, z, yaw, p.y, o) && !overlaps(this.x, this.z, this.yaw, cur.y, o)) return 'hit';
    }
    // The blade against ground higher than itself (a face, a heap over the top).
    const nb = this.bladeAt(x, z, yaw, p, this.tmpBlade);
    const wall = w.wall(nb);
    if (wall > 0.3 && wall > w.wall(this.blade) + 0.02) return 'wall';
    return 'none';
  }

  /**
   * Where the dozer would rest at (x, z, yaw). Each track is a rigid beam: its slope is the
   * least-squares line through the ground under it (so it doesn't hop from lump to lump), raised
   * until it sinks no more than SINK into the highest of them. Then, if the blade is pushed into
   * firm ground deeper than it can bite, the body pivots on the rear of the tracks to lift it.
   */
  private fit(x: number, z: number, yaw: number, w: World, out: Pose): Pose {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const last = TRACK_Z.length - 1;
    const ends = this.ends;
    const past = this.past;
    const far = this.far;
    const hs = this.hs;
    let hL = 0;
    let hR = 0;
    let bL = 0;
    let bR = 0;
    for (const side of [-1, 1]) {
      let mean = 0;
      for (let k = 0; k <= last; k++) {
        const lz = TRACK_Z[k];
        let h = -Infinity;
        for (const dx of TRACK_DX) {
          const lx = side * 1.275 + dx;
          h = Math.max(h, w.support(x + lx * c + lz * s, z - lx * s + lz * c));
        }
        hs[k] = h;
        mean += h;
        if (k === 0 || k === last) {
          const e = (k === 0 ? 0 : 2) + (side < 0 ? 0 : 1);
          const lx = side * 1.275;
          const pz = lz + (k === 0 ? -DROP_LOOK : DROP_LOOK);
          const fz = lz + (k === 0 ? -2 * DROP_LOOK : 2 * DROP_LOOK);
          ends[e] = h;
          past[e] = w.support(x + lx * c + pz * s, z - lx * s + pz * c);
          far[e] = w.support(x + lx * c + fz * s, z - lx * s + fz * c);
        }
      }
      mean /= TRACK_Z.length;
      let sxy = 0;
      for (let k = 0; k <= last; k++) sxy += (TRACK_Z[k] - TRACK_ZC) * (hs[k] - mean);
      const b = sxy / TRACK_ZZ;
      let rise = -Infinity;
      for (let k = 0; k <= last; k++) rise = Math.max(rise, hs[k] - (mean + b * (TRACK_Z[k] - TRACK_ZC)));
      // Height of this track's line under the dozer's origin (z = 0).
      const h0 = mean + Math.max(0, rise - SINK) - b * TRACK_ZC;
      if (side < 0) {
        hL = h0;
        bL = b;
      } else {
        hR = h0;
        bR = b;
      }
    }
    out.pitch = -Math.atan((bL + bR) / 2);
    out.roll = Math.atan2(hR - hL, GAUGE);
    // The tracks settle into soft ground (sand, wet clay).
    out.y = (hL + hR) / 2 - w.surface(x, z).sink;
    const drop = (e: number) => Math.min(ends[e] - past[e], (ends[e] - far[e]) / 2);
    out.dropF = Math.max(drop(0), drop(1));
    out.dropR = Math.max(drop(2), drop(3));

    // The blade against firm ground: how far each end of the edge is pushed below what it can bite.
    // Only the ground under the edge bears (just behind its line, a little inside its corners):
    // a bank in front of the blade is pushed, not climbed.
    const nb = this.bladeAt(x, z, yaw, out, this.tmpBlade);
    const u = nb.halfW * 0.85;
    const bx = nb.cx - nb.vx * 0.2;
    const bz = nb.cz - nb.vz * 0.2;
    const gL = w.firm(bx - nb.ux * u, bz - nb.uz * u);
    const gC = w.firm(bx, bz);
    const gR = w.firm(bx + nb.ux * u, bz + nb.uz * u);
    const yC = (nb.yL + nb.yR) / 2;
    const yL = yC + (nb.yL - yC) * 0.85;
    const yR = yC + (nb.yR - yC) * 0.85;
    out.gap = Math.min(yL - gL, yC - gC, yR - gR);
    const dL = gL - this.bite - yL;
    const dC = gC - this.bite - yC;
    const dR = gR - this.bite - yR;
    const d = Math.max(dL, dC, dR);
    out.lift = 0;
    if (d > 0) {
      // Pivot on the rear of the tracks until the edge is back where it can cut.
      const lzEdge = (nb.cx - x) * s + (nb.cz - z) * c;
      const lever = Math.max(3, PIVOT_Z - lzEdge);
      const lift = Math.min(NOSE_LIFT_MAX, Math.atan(d / lever));
      out.lift = lift;
      out.pitch += lift;
      out.y += PIVOT_Z * Math.tan(lift);
      out.roll += Math.max(-0.08, Math.min(0.08, ((Math.max(0, dR) - Math.max(0, dL)) / (2 * u)) * 0.6));
      out.gap = Math.max(out.gap, -this.bite);
    }
    return out;
  }

  /** The cutting edge for a pose. */
  private bladeAt(x: number, z: number, yaw: number, p: Pose, out: Blade): Blade {
    this.q.setFromEuler(this.e.set(p.pitch, yaw, p.roll, 'YXZ'));
    this.m.compose(this.a.set(x, p.y, z), this.q, this.one);
    return this.edge(this.m, out);
  }

  private edge(pose: Matrix4, out: Blade): Blade {
    this.bm.multiplyMatrices(pose, bladeMatrix(this.lift, this.tilt, this.bm));
    const L = this.a.set(-BLADE_HALF_W, EDGE_Y, EDGE_Z).applyMatrix4(this.bm);
    const R = this.b.set(BLADE_HALF_W, EDGE_Y, EDGE_Z).applyMatrix4(this.bm);
    const dx = R.x - L.x;
    const dz = R.z - L.z;
    const len = Math.hypot(dx, dz) || 1;
    out.cx = (L.x + R.x) / 2;
    out.cz = (L.z + R.z) / 2;
    out.ux = dx / len;
    out.uz = dz / len;
    out.vx = out.uz;
    out.vz = -out.ux;
    out.halfW = len / 2;
    out.yL = L.y;
    out.yR = R.y;
    out.top = BLADE_TOP;
    return out;
  }

  /** Put the machine where a recording had it (replay): no physics. */
  setPose(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, lift: number, tilt: number, ripper: number, speed: number, rpm: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.pitch = pitch;
    this.roll = roll;
    this.lift = lift;
    this.tilt = tilt;
    this.ripper = ripper;
    this.v = speed;
    this.rpm = rpm;
    this.accelPitch = 0;
    this.updateMatrix();
  }

  private updateMatrix(): void {
    this.q.setFromEuler(this.e.set(this.pitch + this.accelPitch, this.yaw, this.roll, 'YXZ'));
    this.matrix.compose(this.a.set(this.x, this.y, this.z), this.q, this.one);
    // The blade follows the body without the rocking from acceleration.
    this.q.setFromEuler(this.e.set(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.m.compose(this.a.set(this.x, this.y, this.z), this.q, this.one);
    this.edge(this.m, this.blade);
  }

  /** The dozer's footprint as an obstacle for others (trucks), with a margin. */
  footprint(margin = 0): Obstacle {
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    return { x: this.x + BOX.cz * s, z: this.z + BOX.cz * c, hx: BOX.hx + margin, hz: BOX.hz + margin, yaw: this.yaw, y0: this.y - 1, y1: this.y + 4.5 };
  }
}

/** Does the dozer's footprint at (x, z, yaw), standing at y, overlap o? */
export function overlaps(x: number, z: number, yaw: number, y: number, o: Obstacle): boolean {
  if (o.y1 < y - 0.5 || o.y0 > y + 4.5) return false;
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const bx = x + BOX.cz * s;
  const bz = z + BOX.cz * c;
  const dx = o.x - bx;
  const dz = o.z - bz;
  const reach = Math.hypot(BOX.hx, BOX.hz) + (o.r ?? Math.hypot(o.hx ?? 0, o.hz ?? 0));
  if (dx * dx + dz * dz > reach * reach) return false;
  if (o.r !== undefined) {
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const qx = lx - Math.max(-BOX.hx, Math.min(BOX.hx, lx));
    const qz = lz - Math.max(-BOX.hz, Math.min(BOX.hz, lz));
    return qx * qx + qz * qz < o.r * o.r;
  }
  return boxesOverlap(dx, dz, yaw, BOX.hx, BOX.hz, o.yaw ?? 0, o.hx ?? 0, o.hz ?? 0);
}

/** Separating-axis test for two boxes in x/z, the second's centre at (dx, dz) from the first's. */
export function boxesOverlap(dx: number, dz: number, yawA: number, ax: number, az: number, yawB: number, bx: number, bz: number): boolean {
  const sa = Math.sin(yawA);
  const ca = Math.cos(yawA);
  const sb = Math.sin(yawB);
  const cb = Math.cos(yawB);
  // Box axes in world x/z: local x = (cos, -sin), local z = (sin, cos).
  const axes: Array<[number, number]> = [
    [ca, -sa],
    [sa, ca],
    [cb, -sb],
    [sb, cb],
  ];
  for (const [nx, nz] of axes) {
    const d = Math.abs(dx * nx + dz * nz);
    const ra = ax * Math.abs(ca * nx - sa * nz) + az * Math.abs(sa * nx + ca * nz);
    const rb = bx * Math.abs(cb * nx - sb * nz) + bz * Math.abs(sb * nx + cb * nz);
    if (d > ra + rb) return false;
  }
  return true;
}

/** How far a point is outside the dozer's footprint (blade to ripper) at (x, z, yaw) (m; 0 inside). */
export function footprintDistance(x: number, z: number, yaw: number, px: number, pz: number): number {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const dx = px - (x + BOX.cz * s);
  const dz = pz - (z + BOX.cz * c);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.max(0, Math.abs(lx) - BOX.hx);
  const qz = Math.max(0, Math.abs(lz) - BOX.hz);
  return Math.hypot(qx, qz);
}

/** Where a point is round the dozer: which side, as the operator would say it. */
export function sideOf(x: number, z: number, yaw: number, px: number, pz: number): 'front' | 'rear' | 'left' | 'right' {
  const dx = px - x;
  const dz = pz - z;
  // Forward is (-sin yaw, -cos yaw); right is (cos yaw, -sin yaw).
  const f = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const r = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  if (Math.abs(f) * 0.8 > Math.abs(r)) return f > 0 ? 'front' : 'rear';
  return r > 0 ? 'right' : 'left';
}
