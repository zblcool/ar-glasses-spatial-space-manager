import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { EX30, isoControls, type Excavator30 } from './excavator30';
import { boxesOverlap, IDLE, type Controls, type EngineState, type Obstacle, type World } from './vehicle';

/**
 * The 30 t excavator you drive (block 10): its engine, its four joints worked by the two sticks
 * the ISO way, and its tracks. Not the model (excavator30.ts): this is where it stands, how its
 * joints move and what stops them, and the model is posed from it each frame.
 *
 * Two modes, as the cab's two sets of controls: digging (the default) the joysticks work the arm,
 * the left one swinging the upper and moving the stick, the right one the boom and the bucket;
 * travelling (R toggles, as the travel pedals take the feet) W / S and A / D, or the left stick,
 * drive the tracks, while the right stick still works the boom and the bucket. The tracks drive
 * along the undercarriage, not the cab: with the upper swung round past 90 degrees, forward on
 * the levers takes the machine towards the operator's back, as on the real machine.
 */

/** Joint speeds at full stick (rad/s): swing about 10 rpm; boom, stick, bucket over their travel in 3.2, 3.6 and 2.6 s. */
export const DIG_RATE = {
  swing: EX30.swingRate,
  boom: (EX30.boom[1] - EX30.boom[0]) / 3.2,
  stick: (EX30.stick[1] - EX30.stick[0]) / 3.6,
  bucket: (EX30.bucket[1] - EX30.bucket[0]) / 2.6,
};
/** Travel: the class's high range is about 5.5 km/h (m/s); it reaches it in about a second. */
export const TRAVEL_TOP = 5.5 / 3.6;
const TRAVEL_ACCEL = 1.6;
/** How quickly a joint follows its stick (1/s): hydraulics take a moment to come up and to stop. */
const JOINT_LAG = 7;
/** Steepest it climbs (rad, along the tracks) and the side slope it refuses (rad). */
const CLIMB_MAX = (30 * Math.PI) / 180;
const SIDE_MAX = (22 * Math.PI) / 180;
const CRANK_T = 1.4;
const CATCH_T = 1.2;
/** Its footprint: the tracks' outside (half sizes, m), and their contact corners (x, z) in its frame. */
export const DIG_BOX = { hx: EX30.gauge / 2 + EX30.shoe / 2, hz: EX30.idlerZ + EX30.beltR };
const CORNERS: Array<[number, number]> = [
  [-EX30.gauge / 2, -EX30.idlerZ],
  [EX30.gauge / 2, -EX30.idlerZ],
  [-EX30.gauge / 2, EX30.idlerZ],
  [EX30.gauge / 2, EX30.idlerZ],
];
/** The bucket's teeth may go this far under the surface before they stop (m): they bite, they don't cut (yet). */
const BITE = 0.05;

export interface DigControls {
  swing: number;
  boom: number;
  stick: number;
  bucket: number;
  /** Each track: forward (+) / back (-). */
  left: number;
  right: number;
}

export type DigBlocked = null | 'edge' | 'steep' | 'machine' | 'ground';

export class Digger {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** The undercarriage's pose in the world. */
  readonly matrix = new Matrix4();
  /** The joints (rad): swing (+ left), boom (up +), stick (out +), bucket (curled +). */
  swing = 0;
  boom = 0.1;
  stick = 0.1;
  bucket = 0.6;
  /** The joints' speeds now (rad/s), following the sticks with a little lag. */
  readonly rate = { swing: 0, boom: 0, stick: 0, bucket: 0 };
  /** The tracks' speeds (m/s) and how far round each belt has gone (m). */
  vL = 0;
  vR = 0;
  beltL = 0;
  beltR = 0;
  engine: EngineState = 'off';
  rpm = 0;
  puff = 0;
  private engineT = 0;
  /** The controls are taken (the mine says so). */
  engaged = false;
  /** Travelling (R): the left stick and W / S / A / D drive the tracks. */
  travel = false;
  /** What stopped it, this step. */
  blocked: DigBlocked = null;
  /** The teeth against the ground (this step). */
  grounded = false;
  shake = 0;
  wet = 0;
  hydraulicFault = false;
  overheat = false;
  readonly brakeFade = false;
  /** The commands this step (for the levers in the cab and the sound). */
  readonly controls: DigControls = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 };
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly one = new Vector3(1, 1, 1);
  private readonly pos = new Vector3();
  private readonly tip = new Vector3();

  /** Forward speed (m/s, + forward along the tracks) and turn rate (rad/s, + left). */
  get v(): number {
    return (this.vL + this.vR) / 2;
  }
  get w(): number {
    return (this.vR - this.vL) / EX30.gauge;
  }
  get speed(): number {
    return Math.abs(this.v);
  }
  /** The upper swung round past the side: the travel levers work backwards to the operator. */
  get reversedTravel(): boolean {
    return Math.cos(this.swing) < 0;
  }

  /** The sticks' commands, from the mine's controls (the same keys and pad axes as the dozer's). */
  static map(c: Controls, travel: boolean, out: DigControls): DigControls {
    // Keys: W / S the left stick's forward / back, A / D its sides; ↑ ↓ the right stick back / forward
    // (↑ raises, as the dozer's blade), ← → its sides. A pad's sticks are the joysticks themselves.
    const iso = isoControls({ x: c.steer, y: c.throttle }, { x: c.tilt, y: -c.lift });
    out.boom = iso.boom;
    out.bucket = iso.bucket;
    if (travel) {
      out.swing = out.stick = 0;
      out.left = Math.max(-1, Math.min(1, c.throttle + c.steer));
      out.right = Math.max(-1, Math.min(1, c.throttle - c.steer));
    } else {
      out.swing = iso.swing;
      out.stick = iso.stick;
      out.left = out.right = 0;
    }
    return out;
  }

  place(x: number, z: number, yaw: number, w: World): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vL = this.vR = 0;
    for (const k of ['swing', 'boom', 'stick', 'bucket'] as const) this.rate[k] = 0;
    this.settle(w, 1);
    this.updateMatrix();
  }

  startEngine(): boolean {
    if (this.engine !== 'off') return false;
    this.engine = 'cranking';
    this.engineT = 0;
    return true;
  }

  stopEngine(): void {
    this.engine = 'off';
    this.vL = this.vR = 0;
  }

  runEngine(): void {
    if (this.engine === 'running') return;
    this.engine = 'running';
    this.engineT = CATCH_T;
    this.rpm = IDLE;
  }

  /**
   * One step: the engine, the joints (stopped by their travel and by the ground under the teeth),
   * the tracks (stopped by obstacles, the edge and slopes too steep), and the ground under it.
   * `model` is posed to check the teeth (and left posed).
   */
  step(dt: number, cmd: DigControls, w: World, model: Excavator30): void {
    this.engineT += dt;
    if (this.engine === 'cranking' && this.engineT >= CRANK_T) {
      this.engine = 'running';
      this.engineT = 0;
      this.puff = 1;
    }
    this.puff *= Math.exp(-dt * 1.6);
    const running = this.engine === 'running';
    const c = this.controls;
    if (running && this.engaged) Object.assign(c, cmd);
    else c.swing = c.boom = c.stick = c.bucket = c.left = c.right = 0;
    this.blocked = null;

    // The joints: each follows its stick, then stops at its travel's end.
    const k = 1 - Math.exp(-dt * JOINT_LAG);
    const fault = this.hydraulicFault ? 0.35 : 1;
    const r = this.rate;
    r.swing += (c.swing * DIG_RATE.swing - r.swing) * k;
    r.boom += (c.boom * DIG_RATE.boom * fault - r.boom) * k;
    r.stick += (c.stick * DIG_RATE.stick * fault - r.stick) * k;
    r.bucket += (c.bucket * DIG_RATE.bucket * fault - r.bucket) * k;
    const keep = [this.swing, this.boom, this.stick, this.bucket] as const;
    const clamp = (v: number, a: [number, number]) => Math.min(a[1], Math.max(a[0], v));
    this.swing += r.swing * dt;
    this.boom = clamp(this.boom + r.boom * dt, EX30.boom);
    this.stick = clamp(this.stick + r.stick * dt, EX30.stick);
    this.bucket = clamp(this.bucket + r.bucket * dt, EX30.bucket);
    if (this.boom === EX30.boom[0] || this.boom === EX30.boom[1]) r.boom = 0;
    if (this.stick === EX30.stick[0] || this.stick === EX30.stick[1]) r.stick = 0;
    if (this.bucket === EX30.bucket[0] || this.bucket === EX30.bucket[1]) r.bucket = 0;

    // The teeth against the ground: a move that takes them deeper stops there (digging comes next).
    this.grounded = false;
    const before = this.toothDepth(model, w);
    this.pose(model);
    const depth = this.toothDepth(model, w);
    if (depth > BITE && depth > before + 1e-4) {
      [this.swing, this.boom, this.stick, this.bucket] = keep;
      r.boom = Math.max(0, r.boom);
      r.stick = r.stick * 0.2;
      r.bucket = r.bucket * 0.2;
      this.grounded = true;
      this.blocked = 'ground';
      this.shake = Math.max(this.shake, 0.08 * Math.min(1, Math.abs(c.boom) + Math.abs(c.stick) + Math.abs(c.bucket)));
      this.pose(model);
    } else if (depth > -0.02) this.grounded = true;

    // The tracks: each to its lever, then the move checked.
    const top = TRAVEL_TOP * (this.wet > 0.5 ? 0.85 : 1);
    const toward = (v: number, to: number) => v + Math.max(-TRAVEL_ACCEL * dt, Math.min(TRAVEL_ACCEL * dt, to - v));
    this.vL = toward(this.vL, c.left * top);
    this.vR = toward(this.vR, c.right * top);
    if (this.vL !== 0 || this.vR !== 0) {
      const yaw = this.yaw + this.w * dt;
      const s = Math.sin(yaw);
      const cs = Math.cos(yaw);
      const x = this.x - s * this.v * dt;
      const z = this.z - cs * this.v * dt;
      const why = this.check(x, z, yaw, w);
      if (why) {
        this.blocked = why;
        if (Math.abs(this.v) > 0.3) this.shake = Math.max(this.shake, 0.4);
        this.vL = this.vR = 0;
      } else {
        this.x = x;
        this.z = z;
        this.yaw = yaw;
      }
      this.beltL += this.vL * dt;
      this.beltR += this.vR * dt;
    }
    this.settle(w, dt);
    this.shake *= Math.exp(-dt * 5);

    // The engine: up with the levers (the hydraulics' demand), down at idle.
    const demand = running && this.engaged ? Math.max(Math.abs(c.swing) * 0.8, Math.abs(c.boom), Math.abs(c.stick) * 0.8, Math.abs(c.bucket) * 0.6, Math.abs(c.left), Math.abs(c.right)) : 0;
    let rpmT = IDLE + 1150 * demand;
    if (this.overheat) rpmT = Math.min(rpmT, 1300);
    let rate = 2.5;
    if (this.engine === 'off') {
      rpmT = 0;
      rate = 1.8;
    } else if (this.engine === 'cranking') {
      rpmT = 175 + 30 * Math.sin(this.engineT * 2 * Math.PI * 1.3);
      rate = 6;
    } else if (this.engineT < CATCH_T) {
      rpmT = this.engineT < 0.35 ? 1180 : rpmT;
      rate = this.engineT < 0.35 ? 9 : 3;
    }
    this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-dt * rate));
    this.updateMatrix();
    this.pose(model);
  }

  /** Pose the model where the machine is (its group's matrix and joints). */
  pose(model: Excavator30): void {
    this.updateMatrix();
    model.group.matrix.copy(this.matrix);
    model.group.matrixWorldNeedsUpdate = true;
    model.setPose(this.swing, this.boom, this.stick, this.bucket);
  }

  /** How far the middle tooth is under whatever is there (m; - above it). */
  private toothDepth(model: Excavator30, w: World): number {
    model.toothTip(this.tip);
    return w.support(this.tip.x, this.tip.z) - this.tip.y;
  }

  /** Can it stand at (x, z, yaw)? */
  private check(x: number, z: number, yaw: number, w: World): DigBlocked {
    for (const [cx, cz] of CORNERS) {
      const px = x + cx * Math.cos(yaw) + cz * Math.sin(yaw);
      const pz = z - cx * Math.sin(yaw) + cz * Math.cos(yaw);
      if (!w.inBounds(px, pz)) return 'edge';
    }
    // Too steep: the ground's fall along and across the tracks where it would stand.
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const L = EX30.idlerZ;
    const G = EX30.gauge / 2;
    const ahead = w.support(x - s * L, z - c * L);
    const behind = w.support(x + s * L, z + c * L);
    const left = w.support(x - c * G, z + s * G);
    const right = w.support(x + c * G, z - s * G);
    const moving = this.v;
    const climb = Math.atan2(ahead - behind, 2 * L) * Math.sign(moving || 1);
    if (climb > CLIMB_MAX || Math.abs(Math.atan2(left - right, 2 * G)) > SIDE_MAX) return 'steep';
    // (Something it already stands on, after a teleport or another machine parked against it, doesn't hold it.)
    for (const o of w.obstacles) if (this.hits(x, z, yaw, o) && !this.hits(this.x, this.z, this.yaw, o)) return 'machine';
    return null;
  }

  /** Its tracks' footprint against an obstacle (circle or box). */
  hits(x: number, z: number, yaw: number, o: Obstacle): boolean {
    if (o.y1 < this.y - 0.5 || o.y0 > this.y + 3.2) return false;
    const dx = o.x - x;
    const dz = o.z - z;
    const reach = Math.hypot(DIG_BOX.hx, DIG_BOX.hz) + (o.r ?? Math.hypot(o.hx ?? 0, o.hz ?? 0));
    if (dx * dx + dz * dz > reach * reach) return false;
    if (o.r !== undefined) {
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const qx = lx - Math.max(-DIG_BOX.hx, Math.min(DIG_BOX.hx, lx));
      const qz = lz - Math.max(-DIG_BOX.hz, Math.min(DIG_BOX.hz, lz));
      return qx * qx + qz * qz < o.r * o.r;
    }
    return boxesOverlap(dx, dz, yaw, DIG_BOX.hx, DIG_BOX.hz, o.yaw ?? 0, o.hx ?? 0, o.hz ?? 0);
  }

  /** Its footprint as an obstacle for the others (tracks and the upper's tail over them). */
  footprint(margin = 0): Obstacle {
    return { x: this.x, z: this.z, hx: DIG_BOX.hx + margin, hz: DIG_BOX.hz + margin, yaw: this.yaw, y0: this.y - 1, y1: this.y + 3.2, name: 'excavator EX-30' };
  }

  /** Sit on the ground under the tracks: height from their four corners, pitch and roll from the planes between. */
  private settle(w: World, dt: number): void {
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const h = CORNERS.map(([cx, cz]) => w.support(this.x + cx * c + cz * s, this.z - cx * s + cz * c));
    const front = (h[0] + h[1]) / 2;
    const back = (h[2] + h[3]) / 2;
    const left = (h[0] + h[2]) / 2;
    const right = (h[1] + h[3]) / 2;
    const k = 1 - Math.exp(-dt * 12);
    // The tracks rest on the highest of the four, the other end coming down to the ground.
    const y = Math.max((front + back) / 2, (left + right) / 2);
    this.y += (y - this.y) * k;
    this.pitch += (Math.atan2(front - back, 2 * EX30.idlerZ) - this.pitch) * k;
    this.roll += (Math.atan2(left - right, EX30.gauge) - this.roll) * k;
  }

  private updateMatrix(): void {
    this.e.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.q.setFromEuler(this.e);
    this.matrix.compose(this.pos.set(this.x, this.y, this.z), this.q, this.one);
  }
}
