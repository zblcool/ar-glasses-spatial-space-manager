import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BLADE_HALF_W, BLADE_TOP, bladeMatrix, EDGE_Y, EDGE_Z, LIFT_MAX, LIFT_MIN, TILT_MAX } from './dozer';
import type { Blade } from './ground';
import { clamp01 } from './noise';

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
}

/** What the dozer drives over and into. */
export interface World {
  /** Height of whatever the tracks stand on at (x, z): ground, soil, rocks. */
  support(x: number, z: number): number;
  /** Fraction of the blade's edge up against ground higher than the blade (0..1). */
  wall(b: Blade): number;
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
const PITCH_MAX = (32 * Math.PI) / 180;
const ROLL_MAX = (30 * Math.PI) / 180;
/** Loose soil the blade carries before it slows the dozer to a crawl (m^3). */
export const CAPACITY = 12;
/** Footprint, blade to ripper: centre z and half sizes. */
const BOX = { cz: -1.05, hx: 2.5, hz: 4.35 };
/** Track contact samples (dozer frame): along each track, and across its width. */
const TRACK_Z = [-1.85, -1.2, -0.55, 0.1, 0.75, 1.4];
const TRACK_DX = [-0.25, 0.25];
/** Blade hydraulics: lift (m/s) and tilt (rad/s) at full stick. */
const LIFT_RATE = 0.45;
const TILT_RATE = 0.22;

interface Pose {
  y: number;
  pitch: number;
  roll: number;
  /** How far the ground falls away just past the front and rear ends of the tracks (a drop-off). */
  dropF: number;
  dropR: number;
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
  rpm = 750;
  beltL = 0;
  beltR = 0;
  /** Knock felt in the cab (decays). */
  shake = 0;
  /** What stopped the last move ('' if nothing). */
  blocked: Blocked = 'none';
  /** The driver is on the controls (engine above idle). */
  engaged = false;
  /** Last commands, for the joysticks. */
  readonly controls: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0 };
  readonly matrix = new Matrix4();
  readonly blade: Blade = { cx: 0, cz: 0, ux: 1, uz: 0, vx: 0, vz: -1, halfW: BLADE_HALF_W, yL: 0, yR: 0, top: BLADE_TOP };
  private accelPitch = 0;
  private lastV = 0;
  private readonly fitOut: Pose = { y: 0, pitch: 0, roll: 0, dropF: 0, dropR: 0 };
  private readonly target: Pose = { y: 0, pitch: 0, roll: 0, dropF: 0, dropR: 0 };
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
  get gearLabel(): string {
    if (!this.engaged) return 'P';
    const t = this.controls.throttle;
    return `${this.gear}${t > 0.05 ? 'F' : t < -0.05 ? 'R' : 'N'}`;
  }

  step(dt: number, c: Controls, w: World): void {
    Object.assign(this.controls, c);
    this.lift = Math.max(LIFT_MIN, Math.min(LIFT_MAX, this.lift + c.lift * LIFT_RATE * dt));
    this.tilt = Math.max(-TILT_MAX, Math.min(TILT_MAX, this.tilt + c.tilt * TILT_RATE * dt));

    // Travel: belts follow the stick, slower with a full blade or uphill.
    const loadK = clamp01(this.load / CAPACITY);
    let vmax = (c.throttle >= 0 ? FWD : REV)[this.gear - 1];
    if (c.throttle > 0) vmax *= 1 - 0.45 * loadK;
    const climb = Math.max(0, Math.sin(this.pitch) * (c.throttle >= 0 ? 1 : -1));
    vmax *= 1 - Math.min(0.55, climb * 1.6);
    const vt = c.throttle * vmax;
    const speeding = Math.abs(vt) > Math.abs(this.v) && vt * this.v >= 0;
    const acc = speeding ? ACCEL : DECEL;
    this.v += Math.max(-acc * dt, Math.min(acc * dt, vt - this.v));
    const sgn = this.v < -0.1 ? -1 : 1;
    const wt = -c.steer * TURN * sgn * (1 - 0.3 * loadK);
    this.w += Math.max(-1.2 * dt, Math.min(1.2 * dt, wt - this.w));

    // Ground motion: a blade heaped past capacity stalls it (the belts keep running).
    const overload = clamp01((this.load - CAPACITY * 1.25) / (CAPACITY * 0.5));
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

    // Body: springs toward where the tracks rest; it rocks on bumps, dips when it stops.
    this.fit(this.x, this.z, this.yaw, w, this.target);
    const spring = (x: number, v: number, t: number, om: number) => v + (om * om * (t - x) - 2 * om * v) * dt;
    this.vy = spring(this.y, this.vy, this.target.y, 16);
    this.vp = spring(this.pitch, this.vp, this.target.pitch, 12);
    this.vr = spring(this.roll, this.vr, this.target.roll, 12);
    this.y += this.vy * dt;
    this.pitch += this.vp * dt;
    this.roll += this.vr * dt;
    const accel = (this.speed - this.lastV) / Math.max(dt, 1e-3);
    this.lastV = this.speed;
    this.accelPitch += (Math.max(-0.03, Math.min(0.03, accel * 0.012)) - this.accelPitch) * Math.min(1, dt * 5);
    this.shake *= Math.exp(-dt * 5);

    // Engine: up with the sticks, lugging down under load.
    const demand = this.engaged ? Math.max(Math.abs(c.throttle), Math.abs(c.steer) * 0.7, Math.abs(c.lift) * 0.6, Math.abs(c.tilt) * 0.5) : 0;
    const rpmT = 750 + 1150 * demand - 280 * loadK * Math.max(0, c.throttle) - 220 * this.slip;
    this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-dt * 2.5));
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

  /** Where the tracks would rest at (x, z, yaw): the highest points under each half of each track. */
  private fit(x: number, z: number, yaw: number, w: World, out: Pose): Pose {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    let fL = -Infinity;
    let rL = -Infinity;
    let fR = -Infinity;
    let rR = -Infinity;
    const last = TRACK_Z.length - 1;
    const ends = this.ends;
    ends.fill(-Infinity);
    const past = this.past;
    const far = this.far;
    past.fill(-Infinity);
    far.fill(-Infinity);
    for (const side of [-1, 1]) {
      for (let k = 0; k < TRACK_Z.length; k++) {
        const lz = TRACK_Z[k];
        for (const dx of TRACK_DX) {
          const lx = side * 1.275 + dx;
          const h = w.support(x + lx * c + lz * s, z - lx * s + lz * c);
          if (k === 0 || k === last) {
            const e = (k === 0 ? 0 : 2) + (side < 0 ? 0 : 1);
            const pz = lz + (k === 0 ? -DROP_LOOK : DROP_LOOK);
            const fz = lz + (k === 0 ? -2 * DROP_LOOK : 2 * DROP_LOOK);
            ends[e] = Math.max(ends[e], h);
            past[e] = Math.max(past[e], w.support(x + lx * c + pz * s, z - lx * s + pz * c));
            far[e] = Math.max(far[e], w.support(x + lx * c + fz * s, z - lx * s + fz * c));
          }
          if (side < 0) {
            if (k < 3) fL = Math.max(fL, h);
            else rL = Math.max(rL, h);
          } else if (k < 3) fR = Math.max(fR, h);
          else rR = Math.max(rR, h);
        }
      }
    }
    const hF = (fL + fR) / 2;
    const hR = (rL + rR) / 2;
    out.pitch = Math.atan2(hF - hR, 1.95);
    out.roll = Math.atan2((fR + rR - fL - rL) / 2, GAUGE);
    out.y = (hF + hR) / 2 - 0.225 * Math.sin(out.pitch);
    const drop = (e: number) => Math.min(ends[e] - past[e], (ends[e] - far[e]) / 2);
    out.dropF = Math.max(drop(0), drop(1));
    out.dropR = Math.max(drop(2), drop(3));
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
