import { CylinderGeometry, Euler, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, Vector3, type Material } from 'three';
import { Builder, prismX, xf, type V3 } from './build';
import { tyreParts } from './adt';
import { DUST_COLOUR, type Dust } from './dust';
import type { Kit } from './materials';
import type { MachineSound } from './traffic';
import { Turbo } from './exhaust';
import { Strut } from './vehicles';
import type { Obstacle } from './vehicle';

/**
 * A wheel loader (generic 30 t class, about 5.5 m3 rock bucket) that loads the
 * articulated truck in the haul drill. It is not driven: it runs the loading
 * cycle a loader operator would, the V pattern. It digs at the muck pile,
 * backs out turning, drives forward to the truck's side raising the arms,
 * tips the bucket over the body, backs away. Then it goes again, until the
 * drill says the truck has its load.
 *
 * Frames as the truck's (hauler.ts): each unit's origin is its axle's middle
 * on the ground, forward -Z; yaw 0 faces -Z. Poses here are the hinge's.
 */

export const LOADER = {
  /** Hinge to the front axle, and to the rear axle (m). */
  lf: 1.8,
  lr: 1.8,
  track: 1.15,
  tyreR: 0.92,
  tyreW: 0.62,
  /**
   * Lift arm pivot (front unit frame) and length to the bucket pin: the class's high-lift arm, the hinge
   * pin 4.8 m up at full lift and the teeth 3.4 m up tipped 45° (reference.ts, LOADER_REF), so they stay
   * over the truck's 3.18 m sides as it tips.
   */
  pivotY: 2.4,
  pivotZ: 0.95,
  arm: 3.2,
  bucketW: 3.3,
};

/** Height to the top of the cab's roof (rear unit frame: from the ground), as the spec sheets give it. */
export const LOADER_CAB_TOP = 3.52;

/** Arm angles (rad, + up) and bucket angles (to the ground, + rolled back). */
export const ARM_LOW = -0.754;
const ARM_CARRY = -0.542;
export const ARM_DUMP = 0.848;
const ARM_SKIM = 0.534;
const BUCKET_DIG = -0.05;
export const BUCKET_CARRY = 0.72;
export const BUCKET_DUMP = -0.68;
/**
 * Coming in to the truck, it stops 3 m short (braking for it) until the arms are this high (rad): the
 * hinge pin 3.8 m up, the bucket's underside (rolled back) clear of the body's 3.18 m sides before the
 * teeth reach them (with the arms low they reach about 5.6 m ahead of the hitch).
 */
const ARM_CLEAR = 0.45;
const ARM_CLEAR_LEFT = 3;
/** Tipped no further forward than this as it backs away from the truck (teeth up, clear of the side). */
const BUCKET_CLEAR = -0.1;
/**
 * Arm speeds (rad/s): raising (loaded) slower than lowering (empty, floating down); the bucket's
 * roll. Set so the hydraulic cycle matches the class's published times (reference.ts, LOADER_WORK_REF).
 */
const ARM_UP = 0.215;
const ARM_DOWN = 0.45;
const BUCKET_RATE = 0.95;
/** The hydraulic cycle (s): raise from the ground to the top, dump the bucket there, lower it empty. */
export const LOADER_CYCLE = {
  raiseTime: (ARM_DUMP - ARM_LOW) / ARM_UP,
  dumpTime: (BUCKET_CARRY - BUCKET_DUMP) / BUCKET_RATE,
  lowerTime: (ARM_DUMP - ARM_LOW) / ARM_DOWN,
};

/**
 * The Z-bar, in the arms' frame (y up, z along them): the bell crank turns on the cross tube, its
 * lower pin `low` from there; a rigid link from that pin pulls the bucket round by a lever on the
 * bucket's back (its pin `lever` in the bucket's frame, about the arm pins). The link's length is set
 * so it reaches over the bucket's whole travel against the arms (from rolled right back low down to
 * tipped right out at the top: about 165 degrees), and the crank's angle follows from it (a four-bar).
 */
const ZBAR = {
  crank: [0.32, -1.95] as const,
  low: 0.6,
  lowDir: Math.atan2(-0.1, -0.48),
  lever: [0.45, 0.1] as const,
  /** The bucket's angle against the arms it is drawn for (rad): rolled back most low down, tipped most at the top. */
  range: [-1.56, 1.5] as const,
};
const rotYZ = (t: number, y: number, z: number): [number, number] => [y * Math.cos(t) - z * Math.sin(t), y * Math.sin(t) + z * Math.cos(t)];
/** The lever's pin (arm frame) for a bucket angle against the arms. */
function leverPin(rel: number): [number, number] {
  const [y, z] = rotYZ(rel, ZBAR.lever[0], ZBAR.lever[1]);
  return [y, z - LOADER.arm];
}
/** The link's length: halfway between the lever pin's nearest and furthest from the crank's pivot. */
export const ZBAR_LINK = (() => {
  let lo = Infinity;
  let hi = 0;
  for (let i = 0; i <= 100; i++) {
    const [y, z] = leverPin(ZBAR.range[0] + ((ZBAR.range[1] - ZBAR.range[0]) * i) / 100);
    const d = Math.hypot(y - ZBAR.crank[0], z - ZBAR.crank[1]);
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  return (lo + hi) / 2;
})();
/** The bell crank's turn (rad) that puts its lower pin a link's length from the lever's pin. */
export function crankAngle(rel: number): number {
  const [py, pz] = leverPin(clamp(rel, ZBAR.range[0], ZBAR.range[1]));
  const [cy, cz] = ZBAR.crank;
  const dy = py - cy;
  const dz = pz - cz;
  const d = Math.hypot(dy, dz);
  const r = ZBAR.low;
  const a = (r * r - ZBAR_LINK * ZBAR_LINK + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r * r - a * a));
  // The pin on the side the crank hangs (below the arms).
  const ay = cy + (a * dy) / d + (h * dz) / d;
  const az = cz + (a * dz) / d - (h * dy) / d;
  return Math.atan2(az - cz, ay - cy) - ZBAR.lowDir;
}
const V_FWD = 3.4;
const V_REV = 2.8;
/** How long the bucket takes to empty, and to fill at the pile (s). */
const POUR_T = 1.3;
const DIG_T = 2.6;

export interface Pose2 {
  x: number;
  z: number;
  yaw: number;
}

type State = 'park' | 'toPile' | 'dig' | 'back' | 'ready' | 'approach' | 'dump' | 'retreat' | 'skimIn' | 'skim' | 'skimOut';

/** A path for the hinge: a cubic Bezier between two poses, by arc length. */
class Segment {
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly cum: Float32Array;
  readonly length: number;
  /** Driving forward along it (+1: the front leads) or backing along it (-1). */
  readonly dir: 1 | -1;
  constructor(a: Pose2, b: Pose2, dir: 1 | -1) {
    this.dir = dir;
    const N = 48;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.max(0.5, d * 0.42);
    // Travel direction at each end: the facing, or against it when reversing.
    const ax = -Math.sin(a.yaw) * dir;
    const az = -Math.cos(a.yaw) * dir;
    const bx = -Math.sin(b.yaw) * dir;
    const bz = -Math.cos(b.yaw) * dir;
    const p = [a.x, a.z, a.x + ax * k, a.z + az * k, b.x - bx * k, b.z - bz * k, b.x, b.z];
    this.xs = new Float32Array(N + 1);
    this.zs = new Float32Array(N + 1);
    this.cum = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const u = 1 - t;
      const w0 = u * u * u;
      const w1 = 3 * u * u * t;
      const w2 = 3 * u * t * t;
      const w3 = t * t * t;
      this.xs[i] = w0 * p[0] + w1 * p[2] + w2 * p[4] + w3 * p[6];
      this.zs[i] = w0 * p[1] + w1 * p[3] + w2 * p[5] + w3 * p[7];
      if (i > 0) this.cum[i] = this.cum[i - 1] + Math.hypot(this.xs[i] - this.xs[i - 1], this.zs[i] - this.zs[i - 1]);
    }
    this.length = this.cum[N];
  }

  /** The point s metres along (extended straight past either end). */
  at(s: number, out: { x: number; z: number }): void {
    const n = this.xs.length - 1;
    if (s <= 0 || s >= this.length) {
      const i = s <= 0 ? 0 : n - 1;
      const dx = this.xs[i + 1] - this.xs[i];
      const dz = this.zs[i + 1] - this.zs[i];
      const l = Math.hypot(dx, dz) || 1;
      const base = s <= 0 ? 0 : n;
      const over = s <= 0 ? s : s - this.length;
      out.x = this.xs[base] + (dx / l) * over;
      out.z = this.zs[base] + (dz / l) * over;
      return;
    }
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.cum[m] <= s) lo = m;
      else hi = m;
    }
    const f = (s - this.cum[lo]) / Math.max(1e-6, this.cum[hi] - this.cum[lo]);
    out.x = this.xs[lo] + (this.xs[hi] - this.xs[lo]) * f;
    out.z = this.zs[lo] + (this.zs[hi] - this.zs[lo]) * f;
  }
}

export class Loader {
  readonly group = new Group();
  private readonly front = new Group();
  /** The front unit's frame (front axle, hitch at +lf): for views fixed to the machine. */
  get frontFrame(): Object3D {
    return this.front;
  }
  private readonly rear = new Group();
  private readonly armPivot = new Object3D();
  private readonly crank = new Object3D();
  private readonly bucket = new Object3D();
  private readonly heap: Mesh;
  private readonly wheelsF: Object3D[] = [];
  private readonly wheelsR: Object3D[] = [];
  /** The hydraulic cylinders (arm lift, steering, the bucket's tilt). */
  readonly struts: Strut[] = [];
  private readonly link: Mesh;
  /** Turbo lag: a black puff from the stack as it digs in or lifts (exhaust.ts). */
  readonly turbo = new Turbo();
  private readonly linkA = new Object3D();
  private readonly linkB = new Object3D();
  private readonly lipAt = new Object3D();
  private readonly stackAt = new Object3D();

  state: State = 'park';
  /** Hinge pose, and each unit's heading. */
  x = 0;
  z = 0;
  yawF = 0;
  yawR = 0;
  yF = 0;
  yR = 0;
  pitch = 0;
  v = 0;
  rpm = 750;
  /** Arm and bucket angles; how full the bucket is (0..1). */
  arm = ARM_LOW;
  tilt = BUCKET_DIG;
  fill = 0;
  /** What is in the bucket (t), and what it poured into the truck this frame. */
  mass = 0;
  poured = 0;
  /** Taken back off the truck this frame (t). */
  taken = 0;

  /** The drill's orders: where it digs and waits, where it tips into the truck, what to bring. */
  dig: Pose2 = { x: 0, z: 0, yaw: 0 };
  ready: Pose2 = { x: 0, z: 0, yaw: 0 };
  dumpAt: Pose2 | null = null;
  /** The next bucket to bring (t), or 0; a skim to take back off (t), or 0. */
  order = 0;
  skimOrder = 0;
  /** Hold still (the truck is moving or not where it should be). */
  hold = false;
  /** Keep a full bucket waiting at the ready pose (else wait there empty). */
  keepFull = true;
  /** Finished a pass this frame (back clear of the truck). */
  passDone = false;

  private seg: Segment | null = null;
  private s = 0;
  private stateT = 0;
  private spin = 0;
  private readonly tmp = { x: 0, z: 0 };
  private readonly tmp2 = { x: 0, z: 0 };
  private passMass = 0;
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly p = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly v3 = new Vector3();
  private readonly v4 = new Vector3();
  private dustAcc = 0;

  constructor(
    kit: Kit,
    private readonly height: (x: number, z: number) => number,
    private readonly dust: Dust,
  ) {
    this.group.name = 'wheel-loader';
    this.front.matrixAutoUpdate = false;
    this.rear.matrixAutoUpdate = false;
    this.group.add(this.front, this.rear);

    const fb = new Builder(1);
    frontUnit(fb, kit);
    this.front.add(fb.build('loader-front'));
    const rb = new Builder(1);
    const glass = new Builder(1);
    rearUnit(rb, glass, kit);
    this.rear.add(rb.build('loader-rear'), glass.build('loader-glass', false, false));

    // Lift arms on their pivot, the bell crank on the cross tube, the bucket at the arm ends.
    this.armPivot.position.set(0, LOADER.pivotY, LOADER.pivotZ);
    this.front.add(this.armPivot);
    const ab = new Builder(1);
    arms(ab, kit);
    this.armPivot.add(ab.build('loader-arms'));
    this.crank.position.set(0, ZBAR.crank[0], ZBAR.crank[1]);
    this.armPivot.add(this.crank);
    const cb = new Builder(1);
    const low: V3 = [0, ZBAR.low * Math.cos(ZBAR.lowDir), ZBAR.low * Math.sin(ZBAR.lowDir)];
    for (const s of [-1, 1]) cb.beam(kit.yellow, [s * 0.14, 0.6, 0.18], [s * 0.14, low[1] - 0.02, low[2] - 0.02], 0.07, 0.3, 0.02);
    cb.cyl(kit.darkSteel, 0.09, 0.09, 0.42, [0, 0, 0], [0, 0, Math.PI / 2], 12);
    this.crank.add(cb.build('loader-crank'));
    this.bucket.position.set(0, 0, -LOADER.arm);
    this.armPivot.add(this.bucket);
    const bb = new Builder(1);
    bucket(bb, kit);
    this.bucket.add(bb.build('loader-bucket'));
    this.heap = new Mesh(new SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), new MeshStandardMaterial({ color: '#8d7a66', roughness: 0.96 }));
    this.heap.position.set(0, -0.07, -0.67);
    this.heap.scale.set(1.5, 0.5, 0.72);
    this.heap.castShadow = this.heap.receiveShadow = true;
    this.heap.name = 'loader-load';
    this.heap.visible = false;
    this.bucket.add(this.heap);
    this.lipAt.position.set(0, -0.1, -1.45);
    this.bucket.add(this.lipAt);

    // Wheels.
    const parts = tyreParts(kit, LOADER.tyreR, LOADER.tyreW, '26.5R25');
    const wheel = (parent: Object3D, x: number): Object3D => {
      const pivot = new Object3D();
      pivot.position.set(x, LOADER.tyreR, 0);
      const w = new Group();
      for (const p of parts) {
        const mesh = new Mesh(p.geo, p.mat as Material);
        mesh.castShadow = mesh.receiveShadow = true;
        w.add(mesh);
      }
      if (x > 0) w.rotation.y = Math.PI;
      pivot.add(w);
      parent.add(pivot);
      return pivot;
    };
    for (const s of [-1, 1]) {
      this.wheelsF.push(wheel(this.front, s * LOADER.track));
      this.wheelsR.push(wheel(this.rear, s * LOADER.track));
    }

    // Hydraulics: lift cylinders (frame to arms), the tilt cylinder (frame to crank), steering cylinders.
    const anchor = (parent: Object3D, p: V3): Object3D => {
      const o = new Object3D();
      o.position.set(...p);
      parent.add(o);
      return o;
    };
    for (const s of [-1, 1]) {
      this.struts.push(new Strut(kit, this.group, anchor(this.front, [s * 0.56, 0.85, -0.2]), anchor(this.armPivot, [s * 0.6, 0.02, -0.7]), 0.12, 1.2, 1.14, `arm lift ${s < 0 ? 'L' : 'R'}`));
      this.struts.push(new Strut(kit, this.group, anchor(this.front, [s * 0.65, 1.0, 0.9]), anchor(this.rear, [s * 0.7, 1.0, -0.8]), 0.07, 1.28, 1.11, `steering ${s < 0 ? 'L' : 'R'}`));
    }
    this.struts.push(new Strut(kit, this.group, anchor(this.front, [0, 1.7, 0.4]), anchor(this.crank, [0, 0.58, 0.16]), 0.12, 1.38, 1.36, 'bucket tilt'));
    // The Z-bar's link, crank bottom to the bucket's top.
    this.crank.add(this.linkA);
    this.linkA.position.set(0, ZBAR.low * Math.cos(ZBAR.lowDir), ZBAR.low * Math.sin(ZBAR.lowDir));
    this.bucket.add(this.linkB);
    this.linkB.position.set(0, ZBAR.lever[0], ZBAR.lever[1]);
    this.link = new Mesh(new CylinderGeometry(0.09, 0.09, 1, 10).translate(0, 0.5, 0), kit.yellow);
    this.link.castShadow = true;
    this.group.add(this.link);
    this.stackAt.position.set(0.42, 3.22, 1.05);
    this.rear.add(this.stackAt);
  }

  /** Put it parked at a pose (hinge), bucket down and empty. */
  place(p: Pose2): void {
    this.x = p.x;
    this.z = p.z;
    this.yawF = this.yawR = p.yaw;
    this.v = 0;
    this.state = 'park';
    this.seg = null;
    this.arm = ARM_LOW + 0.06;
    this.tilt = 0;
    this.fill = 0;
    this.mass = 0;
    this.order = this.skimOrder = 0;
    this.dumpAt = null;
    this.settleOnGround(1);
    this.pose(0);
  }

  /** Start working: dig a bucket and wait at the ready pose. */
  begin(): void {
    if (this.state !== 'park') return;
    this.go('toPile', new Segment(this.here(), this.dig, 1));
  }

  /** Stop working: back to the ready pose and park there (bucket down). */
  park(): void {
    this.order = this.skimOrder = 0;
    this.dumpAt = null;
    if (this.state === 'park') return;
    const far = Math.hypot(this.x - this.ready.x, this.z - this.ready.z) > 0.5;
    this.go('park', far ? new Segment(this.here(), this.ready, -1) : null);
  }

  /** Parked and still: nothing to animate. */
  get idle(): boolean {
    return this.state === 'park' && !this.seg;
  }

  get busy(): boolean {
    return this.state !== 'park' && this.state !== 'ready';
  }

  /** At the truck (raising, tipping, or skimming): the truck must not move. */
  get atTruck(): boolean {
    return this.state === 'approach' || this.state === 'dump' || this.state === 'skimIn' || this.state === 'skim' || (this.state === 'retreat' && this.s < 2.5);
  }

  private here(): Pose2 {
    return { x: this.x, z: this.z, yaw: this.yawF };
  }

  private go(state: State, seg: Segment | null): void {
    this.state = state;
    this.seg = seg;
    this.s = 0;
    this.stateT = 0;
  }

  update(_t: number, dt: number): void {
    this.poured = 0;
    this.taken = 0;
    this.passDone = false;
    this.stateT += dt;
    let armT = this.arm;
    let tiltT = this.tilt;
    let work = 0;
    const seg = this.seg;
    const progress = seg ? Math.min(1, this.s / Math.max(0.1, seg.length)) : 1;
    switch (this.state) {
      case 'park':
        armT = ARM_LOW + 0.06;
        tiltT = 0;
        if (this.seg && this.drive(dt, V_REV)) this.seg = null;
        break;
      case 'toPile':
        armT = ARM_LOW;
        tiltT = BUCKET_DIG;
        if (this.drive(dt, V_FWD)) this.go('dig', null);
        break;
      case 'dig': {
        // Crowd into the pile, then roll the bucket back and lift it out.
        const k = Math.min(1, this.stateT / DIG_T);
        armT = ARM_LOW + 0.2 * smooth(0.35, 1, k);
        tiltT = BUCKET_DIG + (BUCKET_CARRY - BUCKET_DIG) * smooth(0.25, 0.9, k);
        this.fill = Math.max(this.fill, smooth(0.2, 0.85, k));
        work = 1;
        if (this.stateT > 0.3 && this.stateT < 1.6) this.digDust(dt);
        if (k >= 1) {
          this.fill = 1;
          this.go('back', new Segment(this.here(), this.ready, -1));
        }
        break;
      }
      case 'back':
        armT = ARM_CARRY;
        tiltT = BUCKET_CARRY;
        work = 0.5;
        if (this.drive(dt, V_REV)) this.go('ready', null);
        break;
      case 'ready': {
        armT = this.fill > 0.5 ? ARM_CARRY : ARM_LOW + 0.06;
        tiltT = this.fill > 0.5 ? BUCKET_CARRY : 0;
        const go = !this.hold && this.dumpAt;
        if (this.fill > 0.5) {
          if (go && this.order > 0) {
            this.mass = this.passMass = this.order;
            this.order = 0;
            this.go('approach', new Segment(this.here(), this.dumpAt!, 1));
          }
        } else if (go && this.skimOrder > 0) {
          this.go('skimIn', new Segment(this.here(), this.dumpAt!, 1));
        } else if (this.keepFull && this.skimOrder <= 0 && this.stateT > 0.6) {
          this.go('toPile', new Segment(this.here(), this.dig, 1));
        }
        break;
      }
      case 'approach':
        // Up as it drives in: the bucket over the side as it arrives.
        // (The arm lifts at its own pace: the last stretch, over the side, waits for it to be nearly up.)
        armT = ARM_CARRY + (ARM_DUMP - ARM_CARRY) * smooth(0, 0.45, progress);
        tiltT = BUCKET_CARRY - 0.25 * smooth(0.6, 1, progress);
        work = 0.8;
        if (this.drive(dt, progress > 0.6 && this.arm < ARM_DUMP - 0.08 ? 0.35 : V_FWD * 0.75) && this.arm > ARM_DUMP - 0.05) this.go('dump', null);
        break;
      case 'dump': {
        armT = ARM_DUMP;
        tiltT = BUCKET_DUMP;
        work = 0.6;
        // Pours once the bucket is past level; a shake at the end to clear it.
        if (this.tilt < 0.05 && this.mass > 0) {
          const out = Math.min(this.mass, (dt * this.passMass) / POUR_T);
          this.mass -= out;
          this.poured = out;
          this.fill = Math.max(0, this.mass / Math.max(0.1, this.passMass));
          this.pourDust(dt, out);
        }
        if (this.mass <= 1e-3 && this.tilt <= BUCKET_DUMP + 0.03) {
          this.fill = 0;
          tiltT = BUCKET_DUMP + 0.12 * Math.max(0, Math.sin((this.stateT - 2.2) * 14));
          if (this.stateT > 2.6) this.go('retreat', new Segment(this.here(), this.ready, -1));
        }
        break;
      }
      case 'retreat':
        // Like an operator: curl the bucket back first (teeth up out of the body), then back
        // away with the arm still up, and only lower it once clear of the truck's side.
        armT = this.s > 2.5 ? ARM_LOW + 0.1 : ARM_DUMP;
        tiltT = this.s > 1.5 ? 0 : 0.1;
        work = 0.4;
        if (this.s < 0.05 && this.tilt < BUCKET_CLEAR) break;
        if (this.drive(dt, V_REV)) {
          this.passDone = true;
          this.go('ready', null);
        }
        break;
      case 'skimIn':
        armT = ARM_SKIM;
        tiltT = -0.12;
        work = 0.6;
        if (this.drive(dt, V_FWD * 0.6) && Math.abs(this.arm - ARM_SKIM) < 0.04) this.go('skim', null);
        break;
      case 'skim': {
        // Roll the bucket back through the top of the heap: what was too much comes away.
        armT = ARM_SKIM + 0.08 * smooth(0.4, 1, this.stateT / 1.6);
        tiltT = -0.12 + (BUCKET_CARRY + 0.12) * smooth(0, 1, this.stateT / 1.6);
        work = 0.8;
        if (this.skimOrder > 0) {
          const out = Math.min(this.skimOrder, (dt * Math.max(1.5, this.skimOrder)) / 1.2);
          this.skimOrder -= out;
          this.taken = out;
          this.mass += out;
          this.fill = Math.min(1, this.mass / 6);
        }
        if (this.stateT > 1.8) this.go('skimOut', new Segment(this.here(), this.ready, -1));
        break;
      }
      case 'skimOut':
        // Out with the arm still up; down to carry once clear of the side.
        armT = this.s > 2.5 ? ARM_CARRY : ARM_SKIM + 0.08;
        tiltT = BUCKET_CARRY;
        work = 0.5;
        if (this.drive(dt, V_REV)) {
          this.passDone = true;
          this.go('ready', null);
        }
        break;
    }
    this.arm += clamp(armT - this.arm, -ARM_DOWN * dt, ARM_UP * dt);
    this.tilt += clamp(tiltT - this.tilt, -BUCKET_RATE * dt, BUCKET_RATE * dt);
    const hyd = Math.abs(armT - this.arm) > 0.01 || Math.abs(tiltT - this.tilt) > 0.01 ? 1 : 0;
    const rpmT = 760 + 900 * Math.min(1, Math.abs(this.v) / 3 + work * 0.7 + hyd * 0.5);
    this.rpm += (rpmT - this.rpm) * Math.min(1, dt * 2.5);
    this.settleOnGround(dt);
    this.pose(dt);
    this.tyreDust(dt);
    const power = Math.min(1, (this.rpm - 760) / 1000);
    this.dust.emitExhaust(this.v3.setFromMatrixPosition(this.stackAt.matrixWorld), dt, power, this.turbo.update(dt, power, this.rpm));
  }

  /** Along the current segment: true at its end. Waits while held (only at the truck). */
  private drive(dt: number, vmax: number): boolean {
    const seg = this.seg;
    if (!seg) return true;
    const toTruck = this.state === 'approach' || this.state === 'skimIn';
    const left = seg.length - this.s;
    let want = Math.min(vmax, 0.6 + Math.sqrt(2 * 1.2 * Math.max(0, left)), 0.8 + this.s * 1.4);
    if (this.hold && toTruck) want = 0;
    // The last stretch to the truck waits for the arms: the bucket comes in over the side, never at it.
    if (toTruck && this.arm < ARM_CLEAR) want = Math.min(want, Math.sqrt(2 * 2 * Math.max(0, left - ARM_CLEAR_LEFT)));
    const v = Math.abs(this.v);
    const nv = v + clamp(want - v, -2.2 * dt, 1.4 * dt);
    this.v = nv * seg.dir;
    this.s = Math.min(seg.length, this.s + nv * dt);
    // Hinge on the path; each axle on it too, ahead and behind.
    seg.at(this.s, this.tmp);
    this.x = this.tmp.x;
    this.z = this.tmp.z;
    const fwd = seg.dir;
    seg.at(this.s + fwd * LOADER.lf, this.tmp2);
    this.yawF = Math.atan2(-(this.tmp2.x - this.x), -(this.tmp2.z - this.z));
    seg.at(this.s - fwd * LOADER.lr, this.tmp2);
    this.yawR = Math.atan2(-(this.x - this.tmp2.x), -(this.z - this.tmp2.z));
    this.spin -= (nv * seg.dir * dt) / LOADER.tyreR;
    if (this.s >= seg.length - 1e-3) {
      this.v = 0;
      return true;
    }
    return false;
  }

  private settleOnGround(dt: number): void {
    const fx = this.x - Math.sin(this.yawF) * LOADER.lf;
    const fz = this.z - Math.cos(this.yawF) * LOADER.lf;
    const rx = this.x + Math.sin(this.yawR) * LOADER.lr;
    const rz = this.z + Math.cos(this.yawR) * LOADER.lr;
    const k = Math.min(1, dt * 10);
    this.yF += (this.height(fx, fz) - this.yF) * k;
    this.yR += (this.height(rx, rz) - this.yR) * k;
    this.pitch = Math.asin(clamp((this.yF - this.yR) / (LOADER.lf + LOADER.lr), -0.5, 0.5));
  }

  /**
   * Dev: the arms and bucket at an arm angle and a bucket angle (rad, as `arm` and `tilt`) and the
   * frames turned against each other (rad); the cylinders after them, and the Z-bar link's length (m).
   * Put back with the loader's own values after.
   */
  pins(arm: number, tilt: number, phi = 0): number {
    const saved = [this.arm, this.tilt, this.yawF, this.yawR];
    this.arm = arm;
    this.tilt = tilt;
    this.yawR = this.yawF - phi;
    this.pose(0);
    [this.arm, this.tilt, this.yawF, this.yawR] = saved;
    return this.link.scale.y;
  }

  private pose(dt: number): void {
    const fx = this.x - Math.sin(this.yawF) * LOADER.lf;
    const fz = this.z - Math.cos(this.yawF) * LOADER.lf;
    const rx = this.x + Math.sin(this.yawR) * LOADER.lr;
    const rz = this.z + Math.cos(this.yawR) * LOADER.lr;
    this.q.setFromEuler(this.e.set(this.pitch, this.yawF, 0, 'YXZ'));
    this.front.matrix.compose(this.p.set(fx, this.yF, fz), this.q, this.one);
    this.q.setFromEuler(this.e.set(this.pitch, this.yawR, 0, 'YXZ'));
    this.rear.matrix.compose(this.p.set(rx, this.yR, rz), this.q, this.one);
    this.armPivot.rotation.x = this.arm;
    this.bucket.rotation.x = this.tilt - this.arm;
    this.crank.rotation.x = crankAngle(this.tilt - this.arm);
    for (const w of this.wheelsF) w.rotation.x = this.spin;
    for (const w of this.wheelsR) w.rotation.x = this.spin;
    this.heap.visible = this.fill > 0.04;
    if (this.heap.visible) this.heap.scale.set(1.5, 0.12 + 0.48 * this.fill, 0.45 + 0.3 * this.fill);
    this.group.updateMatrixWorld(true);
    for (const s of this.struts) s.update();
    // The Z-bar link between its two pins.
    const a = this.v3.setFromMatrixPosition(this.linkA.matrixWorld);
    const b = this.v4.setFromMatrixPosition(this.linkB.matrixWorld);
    this.link.position.copy(a);
    const d = b.sub(a);
    const len = d.length();
    this.link.quaternion.setFromUnitVectors(UP, d.normalize());
    this.link.scale.set(1, len, 1);
    void dt;
  }

  /** Where the bucket's lip is now (mine frame). */
  lip(out: Vector3): Vector3 {
    return out.setFromMatrixPosition(this.lipAt.matrixWorld);
  }

  private digDust(dt: number): void {
    this.dustAcc += dt * 6;
    const p = this.lip(this.v3);
    while (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      this.v4.set((Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8);
      this.dust.emit(this.v3.set(p.x + (Math.random() - 0.5) * 2.6, p.y + 0.3, p.z), this.v4, 4 + Math.random() * 3, 0.6, 3 + Math.random() * 2, 0.1, DUST_COLOUR, 0.12);
    }
  }

  private pourDust(dt: number, out: number): void {
    this.dustAcc += dt * 10 + out * 4;
    const p = this.lip(this.v3);
    const px = p.x;
    const py = p.y;
    const pz = p.z;
    while (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      const u = (Math.random() - 0.5) * 2.8;
      const c = Math.cos(this.yawF);
      const s = -Math.sin(this.yawF);
      this.v4.set((Math.random() - 0.5) * 1.2, -0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2);
      this.dust.emit(this.v3.set(px + c * u, py - 0.6 - Math.random() * 1.5, pz + s * u), this.v4, 4 + Math.random() * 4, 0.7, 3.5 + Math.random() * 2.5, 0.14, DUST_COLOUR, 0.15);
    }
  }

  private tyreDust(dt: number): void {
    const v = Math.abs(this.v);
    if (v < 1.2) return;
    this.dustAcc += dt * v * 1.5;
    while (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const rear = this.v > 0;
      const yaw = rear ? this.yawR : this.yawF;
      const ox = this.x + (rear ? Math.sin(yaw) * (LOADER.lr + 0.9) : -Math.sin(yaw) * (LOADER.lf + 0.9));
      const oz = this.z + (rear ? Math.cos(yaw) * (LOADER.lr + 0.9) : -Math.cos(yaw) * (LOADER.lf + 0.9));
      this.v3.set(ox + Math.cos(yaw) * side * LOADER.track, this.height(ox, oz) + 0.3, oz - Math.sin(yaw) * side * LOADER.track);
      this.v4.set((Math.random() - 0.5) * 0.6, 0.4 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6);
      this.dust.emit(this.v3, this.v4, 4 + Math.random() * 2, 0.5, 2.4 + Math.random() * 1.2, 0.07, DUST_COLOUR, 0.1);
    }
  }

  /** Both units as obstacles (the bucket too while it is low: raised, it clears the truck's sides). */
  boxes(out: Obstacle[]): void {
    const low = this.arm < 0.25;
    const fz = low ? -1.2 : -0.1;
    const fh = low ? 2.45 : 1.6;
    const fx = this.x - Math.sin(this.yawF) * (LOADER.lf - fz);
    const fzz = this.z - Math.cos(this.yawF) * (LOADER.lf - fz);
    out.push({ x: fx, z: fzz, hx: low ? 1.7 : 1.45, hz: fh, yaw: this.yawF, y0: this.yF - 1, y1: this.yF + 3.6, name: 'wheel loader' });
    const rx = this.x + Math.sin(this.yawR) * 2.25;
    const rz = this.z + Math.cos(this.yawR) * 2.25;
    out.push({ x: rx, z: rz, hx: 1.45, hz: 2.2, yaw: this.yawR, y0: this.yR - 1, y1: this.yR + 3.6, name: 'wheel loader' });
  }

  /** What is heard of it: the engine at the back, working harder with the bucket. */
  sound(out: MachineSound): void {
    out.on = true;
    out.x = this.x + Math.sin(this.yawR) * (LOADER.lr + 0.8);
    out.y = this.yR + 1.8;
    out.z = this.z + Math.cos(this.yawR) * (LOADER.lr + 0.8);
    out.rpm = this.rpm;
    out.load = Math.min(1, (this.rpm - 760) / 900);
    out.speed = Math.abs(this.v);
  }
}

const UP = new Vector3(0, 1, 0);

function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// ---- the model ----------------------------------------------------------------

function frontUnit(b: Builder, k: Kit): void {
  const R = LOADER.tyreR;
  // Frame: side plates from the front to the hinge; the arm towers.
  for (const s of [-1, 1]) {
    b.add(k.yellow, prismX([[-0.75, 0.7], [-0.75, 1.3], [0.5, 1.5], [0.7, 2.6], [1.2, 2.6], [1.25, 1.4], [1.85, 1.3], [1.85, 0.8], [0.3, 0.65]], s * 0.78 - 0.07, s * 0.78 + 0.07, 0.02));
    b.add(k.yellow, prismX([[-0.75, 0.75], [-0.75, 1.25], [1.85, 1.25], [1.85, 0.8]], s * 0.45 - 0.09, s * 0.45 + 0.09, 0.02));
    b.cyl(k.darkSteel, 0.16, 0.16, 0.24, [s * 0.78, LOADER.pivotY, LOADER.pivotZ], [0, 0, Math.PI / 2], 14);
  }
  b.box(k.yellow, [1.7, 0.45, 0.22], [0, 1.0, -0.72], [0, 0, 0], 0.04);
  b.box(k.darkSteel, [1.4, 0.3, 1.9], [0, 0.82, 0.6]);
  // Steering cylinders' eyes: a pair of lugs between each side's inner and outer plates, 0.9 m ahead of
  // the hitch, so the cylinders clear its pin at full lock either way.
  for (const s of [-1, 1]) for (const dy of [-0.1, 0.1]) b.box(k.darkSteel, [0.18, 0.04, 0.26], [s * 0.64, 1.0 + dy, 0.9]);
  // Hitch: the front frame's upper and lower plates over the rear frame's eyes, the pins' caps bolted on.
  b.cyl(k.darkSteel, 0.2, 0.2, 0.7, [0, 1.0, 1.8], [0, 0, 0], 14);
  for (const [y, sy] of [[1.4, 1], [0.62, -1]] as const) {
    b.box(k.yellow, [0.9, 0.08, 0.6], [0, y, 1.65]);
    b.cyl(k.darkSteel, 0.13, 0.13, 0.04, [0, y + sy * 0.06, 1.8], [0, 0, 0], 16);
    b.boltRing(k.darkSteel, [0, y + sy * 0.08, 1.8], 'y', sy, 0.09, 6, 0.026);
  }
  // Hoses: to each lift cylinder's base, and down to the tilt cylinder, from the frame's valve block.
  b.box(k.darkSteel, [0.4, 0.22, 0.3], [0, 1.45, 0.9]);
  for (const s of [-1, 1]) {
    for (const dx of [0, 0.05]) b.hose(k.hose, k.darkSteel, [[s * (0.15 + dx), 1.5, 0.78], [s * (0.4 + dx), 1.35, 0.35], [s * (0.55 + dx), 1.08, 0.0], [s * (0.56 + dx), 1.0, -0.12]], 0.02);
  }
  for (const dx of [-0.04, 0.04]) b.hose(k.hose, k.darkSteel, [[dx, 1.58, 0.82], [dx, 1.85, 0.65], [dx + 0.08, 1.85, 0.42]], 0.02);
  // Axle and differential.
  b.cyl(k.darkSteel, 0.17, 0.17, 2.0, [0, R, 0], [0, 0, Math.PI / 2], 14);
  b.add(k.darkSteel, new SphereGeometry(0.36, 16, 10), xf([0, R, 0.05], [0, 0, 0], [1, 0.85, 1.05]));
  // Fenders over the front tyres, with a lamp on each.
  for (const s of [-1, 1]) {
    b.add(k.yellow, prismX([[-0.95, 1.55], [-0.7, 1.95], [0.55, 2.0], [0.75, 1.7], [0.6, 1.62], [-0.6, 1.88], [-0.85, 1.52]], s * LOADER.track - 0.36, s * LOADER.track + 0.36, 0.02));
    b.box(k.darkSteel, [0.24, 0.16, 0.12], [s * 1.0, 2.08, -0.55], [0, 0, 0], 0.02);
    b.box(k.lens, [0.2, 0.12, 0.02], [s * 1.0, 2.08, -0.62]);
  }
}

function arms(b: Builder, k: Kit): void {
  const L = LOADER.arm;
  for (const s of [-1, 1]) {
    const x = s * 0.6;
    // A slight dog-leg, deep in the middle.
    b.beam(k.yellow, [x, 0, 0], [x, -0.3, -1.6], 0.14, 0.48, 0.03);
    b.beam(k.yellow, [x, -0.3, -1.6], [x, 0, -L], 0.14, 0.42, 0.03);
    b.cyl(k.darkSteel, 0.13, 0.13, 0.22, [x, 0, -L], [0, 0, Math.PI / 2], 12);
  }
  // Cross tube between the arms (the bell crank sits on it).
  b.cyl(k.yellow, 0.16, 0.16, 1.24, [0, 0.2, -1.95], [0, 0, Math.PI / 2], 14);
  b.box(k.yellow, [1.1, 0.12, 0.5], [0, 0.04, -1.95]);
}

function bucket(b: Builder, k: Kit): void {
  const W = LOADER.bucketW;
  // Side profile (z, y) about the pin: lip, floor, curved back, top, spill guard.
  // The pins sit low on the back, just above the floor, as on a Z-bar loader's bucket (so the teeth
  // drop little below them as it tips, and reach out ahead).
  const shell: Array<[number, number]> = [
    [-1.45, -0.1],
    [-0.2, -0.18],
    [0.1, 0.02],
    [0.2, 0.45],
    [0.14, 0.9],
    [-0.12, 1.21],
    [-0.58, 1.31],
  ];
  for (let i = 0; i + 1 < shell.length; i++) {
    const [z0, y0] = shell[i];
    const [z1, y1] = shell[i + 1];
    b.beam(i === 0 ? k.wornSteel : k.darkSteel, [0, y0, z0], [0, y1, z1], W, 0.05);
  }
  // The outside of the back, in paint, and the side plates.
  for (let i = 2; i + 1 < shell.length; i++) {
    const [z0, y0] = shell[i];
    const [z1, y1] = shell[i + 1];
    b.beam(k.yellow, [0, y0, z0 + 0.04], [0, y1, z1 + 0.04], W - 0.04, 0.03);
  }
  const side: Array<[number, number]> = [...shell, shell[0]];
  for (const s of [-1, 1]) b.add(k.yellow, prismX(side.slice(0, -1), s * (W / 2) - 0.04, s * (W / 2) + 0.04));
  // Cutting edge, bolted on; teeth on welded adapters, each tip pinned; segments between the teeth.
  b.box(k.bladeSteel, [W, 0.06, 0.22], [0, -0.12, -1.38]);
  for (let i = 0; i < 9; i++) {
    const x = -W / 2 + 0.2 + (i * (W - 0.4)) / 8;
    b.box(k.darkSteel, [0.12, 0.1, 0.3], [x, -0.11, -1.42], [0, 0, 0], 0.02);
    b.add(k.bladeSteel, new CylinderGeometry(0.03, 0.08, 0.26, 6).rotateX(-Math.PI / 2), xf([x, -0.11, -1.68]));
    b.cyl(k.darkSteel, 0.018, 0.018, 0.13, [x, -0.11, -1.52], [0, 0, Math.PI / 2], 6);
    if (i < 8) b.box(k.wornSteel, [(W - 0.4) / 8 - 0.14, 0.04, 0.1], [x + (W - 0.4) / 16, -0.12, -1.52]);
  }
  for (let x = -W / 2 + 0.3; x < W / 2 - 0.2; x += 0.3) b.bolt(k.darkSteel, [x, -0.09, -1.32], [0, 1, 0], 0.035);
  // Wear strips under the floor, and side cutters on the bottom corners.
  for (const x of [-0.9, -0.3, 0.3, 0.9]) b.beam(k.wornSteel, [x, -0.21, -1.3], [x, -0.21, -0.25], 0.1, 0.03);
  for (const s of [-1, 1]) b.beam(k.wornSteel, [s * (W / 2 + 0.05), -0.05, -1.4], [s * (W / 2 + 0.05), -0.13, -0.3], 0.03, 0.2);
  // Pin bosses (arms) and the link boss on the back.
  for (const s of [-1, 1]) b.box(k.darkSteel, [0.18, 0.4, 0.34], [s * 0.6, 0, 0.1], [0, 0, 0], 0.03);
  b.box(k.darkSteel, [0.24, 0.3, 0.3], [0, 0.45, 0.14], [0, 0, 0], 0.03);
  // Its lever: two plates up the back to the link's pin.
  for (const s of [-1, 1]) b.box(k.yellow, [0.05, 0.5, 0.26], [s * 0.15, 0.3, 0.12], [0, 0, 0], 0.01);
}

function rearUnit(b: Builder, glass: Builder, k: Kit): void {
  const R = LOADER.tyreR;
  // Frame from the hinge to the counterweight; the rear axle.
  for (const s of [-1, 1]) b.box(k.yellow, [0.18, 0.55, 3.6], [s * 0.5, 1.0, 0.1], [0, 0, 0], 0.02);
  // The steering cylinders' rod-end lugs on the outside of the frame.
  for (const s of [-1, 1]) for (const dy of [-0.1, 0.1]) b.box(k.darkSteel, [0.2, 0.04, 0.24], [s * 0.68, 1.0 + dy, -0.8]);
  b.cyl(k.darkSteel, 0.18, 0.18, 0.5, [0, 1.0, -1.8], [0, 0, 0], 14);
  b.cyl(k.darkSteel, 0.17, 0.17, 2.0, [0, R, 0], [0, 0, Math.PI / 2], 14);
  b.add(k.darkSteel, new SphereGeometry(0.36, 16, 10), xf([0, R, 0.05], [0, 0, 0], [1, 0.85, 1.05]));
  // Engine hood, sloping down to the back; grille and vents.
  b.add(k.yellow, prismX([[-0.15, 1.3], [-0.15, 2.5], [1.45, 2.42], [1.9, 2.15], [1.95, 1.3]], -0.7, 0.7, 0.05));
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.box(k.grille, [0.02, 0.5, 0.18], [s * 0.71, 1.9, 0.2 + i * 0.35]);
  b.box(k.grille, [1.1, 0.62, 0.03], [0, 1.82, 1.97]);
  // Counterweight wrapping the back.
  b.add(k.yellow, prismX([[1.8, 0.6], [1.8, 1.62], [2.27, 1.56], [2.47, 1.2], [2.43, 0.6]], -1.18, 1.18, 0.06));
  for (const s of [-1, 1]) {
    b.box(k.red, [0.16, 0.1, 0.02], [s * 0.95, 1.35, 2.47]);
    b.box(k.amber, [0.1, 0.1, 0.02], [s * 0.75, 1.35, 2.46]);
  }
  // Reflective tape across the counterweight.
  b.box(k.reflector, [1.9, 0.07, 0.006], [0, 0.95, 2.457]);
  // Rear fenders and the steps up to the cab on the left.
  for (const s of [-1, 1]) {
    b.add(k.yellow, prismX([[-0.9, 1.6], [-0.65, 1.95], [0.7, 1.95], [0.95, 1.6], [0.85, 1.55], [-0.8, 1.55]], s * LOADER.track - 0.36, s * LOADER.track + 0.36, 0.02));
  }
  for (let i = 0; i < 4; i++) b.box(k.darkSteel, [0.36, 0.04, 0.2], [-1.15, 0.5 + i * 0.36, -1.05]);
  b.rod(k.darkSteel, [-1.33, 0.4, -1.15], [-1.33, 1.75, -1.15], 0.02);
  b.rod(k.darkSteel, [-0.97, 0.4, -1.15], [-0.97, 1.75, -1.15], 0.02);
  // Grab handles up the ladder, the platform's handrail round the cab's back corner and along the hood.
  b.rod(k.yellow, [-1.38, 1.6, -1.22], [-1.38, 2.75, -1.22], 0.02, 8);
  for (const s of [-1, 1]) {
    for (const z of [0.1, 1.0, 1.8]) b.rod(k.yellow, [s * 0.92, 1.55, z], [s * 0.92, 2.55, z], 0.02, 8);
    b.rod(k.yellow, [s * 0.92, 2.55, 0.1], [s * 0.92, 2.55, 1.8], 0.02, 8);
    b.rod(k.yellow, [s * 0.92, 2.05, 0.1], [s * 0.92, 2.05, 1.8], 0.016, 8);
    // Work lights on the counterweight's corners.
    b.box(k.darkSteel, [0.16, 0.12, 0.1], [s * 0.9, 1.66, 2.3]);
    b.box(k.lens, [0.13, 0.09, 0.01], [s * 0.9, 1.66, 2.355]);
  }
  // Fuel filler on the left, its cap; the grille's frame.
  b.cyl(k.darkSteel, 0.06, 0.06, 0.12, [-0.75, 1.6, 1.5], [0, 0, 0], 12);
  b.cyl(k.black, 0.075, 0.075, 0.04, [-0.75, 1.68, 1.5], [0, 0, 0], 14);
  for (const y of [1.5, 2.14]) b.box(k.yellow, [1.16, 0.05, 0.05], [0, y, 1.98]);
  // Exhaust stack and the precleaner on the hood.
  b.cyl(k.darkSteel, 0.075, 0.075, 0.75, [0.42, 2.85, 1.05], [0, 0, 0], 12);
  b.cyl(k.darkSteel, 0.12, 0.12, 0.36, [-0.42, 2.66, 0.35], [0, 0, 0], 14);
  b.cyl(k.plastic, 0.16, 0.12, 0.16, [-0.42, 2.92, 0.35], [0, 0, 0], 14);

  // Cab over the hinge: posts, roof, glass all round.
  const F = 1.85;
  const T = LOADER_CAB_TOP - 0.1;
  const z0 = -1.72;
  const z1 = -0.12;
  const X = 0.8;
  b.box(k.yellow, [2 * X + 0.06, 0.12, z1 - z0], [0, F - 0.06, (z0 + z1) / 2]);
  for (const sx of [-1, 1]) {
    for (const z of [z0, z1]) b.box(k.yellow, [0.08, T - F, 0.08], [sx * X, (F + T) / 2, z]);
  }
  b.box(k.yellow, [2 * X + 0.2, 0.1, z1 - z0 + 0.3], [0, T + 0.05, (z0 + z1) / 2 - 0.05], [0, 0, 0], 0.03);
  for (const sx of [-1, 1]) {
    glass.box(k.glass, [0.02, T - F - 0.3, z1 - z0 - 0.1], [sx * X, (F + T) / 2 + 0.1, (z0 + z1) / 2]);
    b.box(k.darkSteel, [0.16, 0.1, 0.1], [sx * (X + 0.08), T - 0.35, z0 - 0.02]);
    b.box(k.mirror, [0.02, 0.24, 0.16], [sx * (X + 0.16), T - 0.35, z0 - 0.02]);
  }
  glass.box(k.glass, [2 * X - 0.1, T - F - 0.2, 0.02], [0, (F + T) / 2 + 0.05, z0]);
  glass.box(k.glass, [2 * X - 0.1, T - F - 0.4, 0.02], [0, (F + T) / 2 + 0.15, z1]);
  // A seat and a figure-less console inside (seen through the glass).
  b.box(k.fabric, [0.55, 0.12, 0.5], [0, F + 0.45, -0.75]);
  b.box(k.fabric, [0.55, 0.65, 0.12], [0, F + 0.82, -0.5], [-0.15, 0, 0]);
  b.box(k.plastic, [0.28, 0.6, 0.35], [0.42, F + 0.32, -0.8]);
  b.cyl(k.black, 0.17, 0.17, 0.04, [0, F + 0.85, -1.3], [0.9, 0, 0], 18);
  // Beacon and work lights on the roof.
  b.cyl(k.amber, 0.08, 0.09, 0.14, [-0.5, T + 0.17, -0.3], [0, 0, 0], 12);
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.2, 0.14, 0.12], [s * 0.6, T + 0.16, z0 + 0.05]);
    b.box(k.lens, [0.16, 0.1, 0.02], [s * 0.6, T + 0.16, z0 - 0.02]);
  }
}
