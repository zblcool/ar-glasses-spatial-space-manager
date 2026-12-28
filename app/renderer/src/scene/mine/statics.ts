import { Matrix4, Vector3 } from 'three';
import { bucketArm, EX30, type Excavator30 } from './excavator30';

/**
 * The 30 t excavator's arm and machine statics (block E2): what each cylinder has to push or pull to hold
 * the boom, the stick and the bucket where they are against their own weight, the load and the teeth's
 * digging resistance, the pressures that takes on each side of each cylinder, what the machine's sensors
 * read (the links' angle sensors, the upper's inclinometer, the swing encoder), and how close the machine
 * is to tipping over (the load chart).
 *
 * The figures are the class's (30 t hydraulic excavators' spec sheets and lift charts, commonly): about
 * 30 t in all with a 5.6 t counterweight; boom cylinders 2 × 140 mm bore, the stick's 170 mm, the bucket's
 * 140 mm (rods about 0.7 of the bore); the main relief 343 bar. With these the arm's digging forces come
 * out within the class's (ISO 6015, see `isoForces`), and so does the lift chart (`tippingLoad`).
 *
 * Worked in the world from the model's posed pins (the arm's own frames move with it), so slopes, pitch,
 * roll and swing all count: gravity is world down. The joints' senses are the Digger's: boom up +, stick out
 * +, bucket curled +.
 */

/** Masses (t) and where their centres are, each in its own part's frame (the model's). */
export const EX30_MASS = {
  under: { t: 11.2, at: [0, 0.55, 0] as const },
  upper: { t: 9.4, at: [0, 0.75, 0.3] as const },
  counterweight: { t: 5.6, at: [0, 0.65, 2.25] as const },
  boom: { t: 2.3, at: [0, 1.45, -3.0] as const },
  stick: { t: 1.25, at: [0, -1.05, -0.12] as const },
  bucket: { t: 1.15, at: [0, -0.55, -0.45] as const },
};
export const EX30_MASS_T = Object.values(EX30_MASS).reduce((s, m) => s + m.t, 0);

/** The cylinders: bore and rod diameters (m), how many. */
export const EX30_CYL = {
  boom: { bore: 0.14, rod: 0.1, n: 2 },
  stick: { bore: 0.17, rod: 0.12, n: 1 },
  bucket: { bore: 0.14, rod: 0.1, n: 1 },
};
export type ArmJoint = keyof typeof EX30_CYL;
export const ARM_JOINTS: ArmJoint[] = ['boom', 'stick', 'bucket'];

/** Each cylinder's head (bore) and rod side areas (m^2), all its cylinders together. */
export function cylAreas(j: ArmJoint): { head: number; rod: number } {
  const c = EX30_CYL[j];
  const head = (Math.PI / 4) * c.bore * c.bore * c.n;
  return { head, rod: head - (Math.PI / 4) * c.rod * c.rod * c.n };
}

/** The back pressure (bar) on a cylinder whose load runs ahead of it (lowered by its weight): the valve meters it out. */
export const BACK_PRESSURE = 40;
const G = 9.81;

export interface CylState {
  /** The cylinders' force (kN, + pushing their pins apart) to hold the joint. */
  force: number;
  /** The pins' moment arm about the joint (m): how fast the cylinder grows per radian of the joint (+). */
  arm: number;
  /** The pressure (bar) on the head side (pushing) and the rod side (pulling) to hold it. */
  head: number;
  rod: number;
}

export interface Stability {
  /** The machine's centre of gravity, dropped along gravity onto the tracks' plane, in the undercarriage's frame (x right, z back). */
  x: number;
  z: number;
  /** How far inside the tracks' footprint it is (m) to the nearest edge, and which edge. */
  margin: number;
  edge: 'front' | 'rear' | 'left' | 'right';
  /** The radius of the bucket's pin from the swing axis (m), and its height over the tracks (m). */
  radius: number;
  height: number;
  /**
   * What more at the bucket's pin would tip it now (t; Infinity over the tracks' footprint); what more the
   * boom and stick cylinders could hold there at the relief pressure; the rated load where the bucket is
   * now (ISO 10567, what the load chart gives at this radius and height for the load itself): the less of
   * 75 % of the tipping load and 87 % of the hydraulic one, and which of the two limits it.
   */
  tipping: number;
  hydraulic: number;
  rated: number;
  limit: 'tipping' | 'hydraulic';
  /** In the bucket now (t). */
  load: number;
}

/** The whole tracks' footprint (m, the undercarriage's frame): out to the shoes' outer edges, end to end of the belts. */
export const EX30_FOOT = { x: EX30.gauge / 2 + EX30.shoe / 2, z: EX30.idlerZ + EX30.beltR * 0.5 };

const v = () => new Vector3();

export class ArmStatics {
  readonly cyl: Record<ArmJoint, CylState> = {
    boom: { force: 0, arm: 0, head: 0, rod: 0 },
    stick: { force: 0, arm: 0, head: 0, rod: 0 },
    bucket: { force: 0, arm: 0, head: 0, rod: 0 },
  };
  readonly stab: Stability = { x: 0, z: 0, margin: 1, edge: 'front', radius: 0, height: 0, tipping: Infinity, hydraulic: Infinity, rated: Infinity, limit: 'tipping', load: 0 };
  /** The force on the teeth used (kN, world): the digging resistance, or the ground pushing back on a held arm. */
  readonly tooth = v();
  /** The relief pressure (bar) for the hydraulic capacity and held arms. */
  relief = 343;
  private readonly pins = { boom: v(), stick: v(), bucket: v() };
  private readonly axes = { boom: v(), stick: v(), bucket: v() };
  private readonly com = { boom: v(), stick: v(), bucket: v(), load: v(), under: v(), upper: v(), counterweight: v() };
  private readonly tip = v();
  private readonly a = v();
  private readonly b = v();
  private readonly u = v();
  private readonly t1 = v();
  private readonly t2 = v();
  private readonly moments: Record<ArmJoint, number> = { boom: 0, stick: 0, bucket: 0 };
  /**
   * About the boom's foot pin (for the payload scale, block E3): the moment of everything it holds (kN m,
   * the weights' sense: - holds it down), the moment of 1 t more in the bucket (kN m per t), and the arm's
   * moment of inertia, the load's in it (t m^2: kN m per rad/s^2 of the boom's angular acceleration), and
   * the load's lever squared (m^2: its inertia per tonne).
   */
  boomMoment = 0;
  perTonne = 0;
  boomInertia = 0;
  loadR2 = 0;
  /**
   * The upper's moment of inertia about the swing axis (t m^2, the load's in it; block E5): what the swing
   * motor's torque turns. Each part's mass at its distance from the axis, and its own spread about its centre
   * (the upper's 1.5 m, the counterweight's, the boom's and the stick's along their length as it reaches out).
   */
  swingInertia = 200;
  private readonly sw = { o: v(), ax: v(), d: v() };

  /**
   * Work it out for the model as it is posed: `load` t in the bucket (its centre with the bucket's), `tooth` the
   * force on the teeth from the ground (kN, world), e.g. the digging resistance or the ground pushing up.
   */
  update(m: Excavator30, load: number, tooth: Vector3 = ZERO): void {
    this.tooth.copy(tooth);
    const P = this.pins;
    const A = this.axes;
    P.boom.setFromMatrixPosition(m.boom.matrixWorld);
    P.stick.setFromMatrixPosition(m.stick.matrixWorld);
    P.bucket.setFromMatrixPosition(m.bucket.matrixWorld);
    // Each joint turns about its own x; the bucket's angle is the other way round (its rotation is -bucket).
    A.boom.set(1, 0, 0).transformDirection(m.boom.matrixWorld);
    A.stick.set(1, 0, 0).transformDirection(m.stick.matrixWorld);
    A.bucket.set(-1, 0, 0).transformDirection(m.bucket.matrixWorld);
    const C = this.com;
    C.boom.set(...EX30_MASS.boom.at).applyMatrix4(m.boom.matrixWorld);
    C.stick.set(...EX30_MASS.stick.at).applyMatrix4(m.stick.matrixWorld);
    C.bucket.set(...EX30_MASS.bucket.at).applyMatrix4(m.bucket.matrixWorld);
    C.load.copy(C.bucket);
    C.upper.set(...EX30_MASS.upper.at).applyMatrix4(m.upper.matrixWorld);
    C.counterweight.set(...EX30_MASS.counterweight.at).applyMatrix4(m.upper.matrixWorld);
    C.under.set(...EX30_MASS.under.at).applyMatrix4(m.group.matrixWorld);
    m.toothTip(this.tip);
    {
      const { o, ax, d } = this.sw;
      o.setFromMatrixPosition(m.upper.matrixWorld);
      ax.set(0, 1, 0).transformDirection(m.upper.matrixWorld);
      const r2 = (c: Vector3) => {
        d.subVectors(c, o);
        const a = d.dot(ax);
        return Math.max(0, d.lengthSq() - a * a);
      };
      const reach = (a: Vector3, b: Vector3) => {
        d.subVectors(b, a);
        const h = d.dot(ax);
        return Math.max(0, d.lengthSq() - h * h);
      };
      const M = EX30_MASS;
      this.swingInertia =
        M.upper.t * (r2(C.upper) + 1.5 * 1.5) +
        M.counterweight.t * (r2(C.counterweight) + 0.9) +
        M.boom.t * (r2(C.boom) + reach(P.boom, P.stick) / 12) +
        M.stick.t * (r2(C.stick) + reach(P.stick, P.bucket) / 12) +
        M.bucket.t * (r2(C.bucket) + 0.25) +
        load * r2(C.load);
    }

    // Each joint: the moment about it (kN m) of everything beyond it, weights and the teeth's force.
    const W = (t: number) => this.t2.set(0, -t * G, 0);
    const moment = (pin: Vector3, axis: Vector3, at: Vector3, f: Vector3) => this.t1.subVectors(at, pin).cross(f).dot(axis);
    const beyond: Record<ArmJoint, Array<[Vector3, number]>> = {
      boom: [
        [C.boom, EX30_MASS.boom.t],
        [C.stick, EX30_MASS.stick.t],
        [C.bucket, EX30_MASS.bucket.t],
        [C.load, load],
      ],
      stick: [
        [C.stick, EX30_MASS.stick.t],
        [C.bucket, EX30_MASS.bucket.t],
        [C.load, load],
      ],
      bucket: [
        [C.bucket, EX30_MASS.bucket.t],
        [C.load, load],
      ],
    };
    const strut: Record<ArmJoint, number[]> = { boom: [0, 1], stick: [2], bucket: [3] };
    for (const j of ARM_JOINTS) {
      let M = 0;
      for (const [at, t] of beyond[j]) M += moment(P[j], A[j], at, W(t));
      M += moment(P[j], A[j], this.tip, tooth);
      // The cylinder: from its pin on the part before the joint to its pin on the part after; the boom's two
      // together, along the line between their middles.
      this.a.set(0, 0, 0);
      this.b.set(0, 0, 0);
      for (const i of strut[j]) {
        this.a.add(this.t1.setFromMatrixPosition(m.struts[i].pa.matrixWorld));
        this.b.add(this.t1.setFromMatrixPosition(m.struts[i].pb.matrixWorld));
      }
      this.a.divideScalar(strut[j].length);
      this.b.divideScalar(strut[j].length);
      this.u.subVectors(this.b, this.a).normalize();
      // (The bucket's cylinder works through its linkage: its arm is how fast it grows as the bucket turns.)
      const arm = j === 'bucket' ? bucketArm(m.pose[3]) : this.t1.subVectors(this.b, P[j]).cross(this.u).dot(A[j]);
      const c = this.cyl[j];
      c.arm = arm;
      c.force = Math.abs(arm) > 1e-4 ? -M / arm : 0;
      const ar = cylAreas(j);
      // kN / m^2 = kPa; bar = 100 kPa.
      c.head = Math.max(0, c.force) / ar.head / 100;
      c.rod = Math.max(0, -c.force) / ar.rod / 100;
      this.moments[j] = M;
    }
    this.boomMoment = this.moments.boom;
    this.perTonne = moment(P.boom, A.boom, C.load, W(1));
    let I = 0;
    for (const [at, t] of beyond.boom) I += t * this.t1.subVectors(at, P.boom).cross(A.boom).lengthSq();
    this.boomInertia = I;
    this.loadR2 = this.t1.subVectors(C.load, P.boom).cross(A.boom).lengthSq();
    this.stability(m, load, tooth);
    // The hydraulic capacity at the bucket's pin: what more the boom's and the stick's cylinders hold at the
    // relief, each against the moment it holds now (a load at the pin adds its weight × the pin's reach out from the joint).
    let hyd = Infinity;
    for (const j of ['boom', 'stick'] as const) {
      const c = this.cyl[j];
      const ar = cylAreas(j);
      // The side that holds the load up (the moment of more weight at the pin has M's sign; the cylinder's force opposes it).
      const dM = this.t1.subVectors(P.bucket, P[j]).cross(this.t2.set(0, -G, 0)).dot(A[j]);
      if (Math.abs(dM) < 1e-3 || Math.abs(c.arm) < 1e-3) continue;
      const fPer = -dM / c.arm; // kN of cylinder force per t at the pin
      const cap = fPer > 0 ? this.relief * 100 * ar.head : -this.relief * 100 * ar.rod;
      const t = (cap - c.force) / fPer;
      if (t >= 0) hyd = Math.min(hyd, t);
      else hyd = 0;
    }
    const S = this.stab;
    S.hydraulic = hyd;
    S.rated = Math.min(0.75 * (S.tipping + load), 0.87 * (hyd + load));
    S.limit = 0.75 * (S.tipping + load) <= 0.87 * (hyd + load) ? 'tipping' : 'hydraulic';
  }

  /**
   * The pressure (bar) the pump has to give to move this joint the way `dir` (+1 / -1) says: the holding
   * side's pressure when the cylinder drives the load, the valve's back pressure when the load runs ahead.
   */
  pressure(j: ArmJoint, dir: number): number {
    const c = this.cyl[j];
    if (dir === 0) return BACK_PRESSURE;
    // The cylinder grows by arm × dθ; it does work when its force and its growth have the same sign.
    const work = c.force * c.arm * dir;
    if (work <= 0) return BACK_PRESSURE;
    return Math.max(BACK_PRESSURE, c.force > 0 ? c.head : c.rod);
  }

  /**
   * The ground's push on the teeth when a function is held against it at the relief (the lever still
   * pushing `dir` and nothing moving): opposite the way the teeth would go, as big as the cylinder at
   * `pressure` (the relief, or less if its pump's oil goes elsewhere) makes it beyond the weights it holds.
   * Uses the moments of the last `update` (without a tooth force). Into `out` (kN, world); 0 if the weights
   * alone hold it there.
   */
  held(j: ArmJoint, dir: number, out: Vector3, pressure = this.relief): Vector3 {
    const P = this.pins[j];
    const axis = this.axes[j];
    const c = this.cyl[j];
    const ar = cylAreas(j);
    // The teeth's way for +θ, and their lever about the joint.
    const r = this.t1.subVectors(this.tip, P);
    const t = this.t2.crossVectors(axis, r);
    const lever = t.length();
    if (lever < 1e-3) return out.set(0, 0, 0);
    t.divideScalar(lever);
    const area = c.arm * dir > 0 ? ar.head : ar.rod;
    const f = (this.moments[j] * dir + pressure * 100 * area * Math.abs(c.arm)) / lever;
    return f > 0 ? out.copy(t).multiplyScalar(-f * dir) : out.set(0, 0, 0);
  }

  /**
   * The digging forces as ISO 6015 rates them, at this pose: the bucket's (its cylinder at the relief
   * pressure, the force at the teeth square to the line to the bucket's pin) and the stick's (the stick
   * cylinder at relief, square to the line to the stick's pivot), kN. Curling and crowding (stick in) are
   * each cylinder pushing or pulling as the geometry has it.
   */
  isoForces(m: Excavator30, relief: number): { bucket: number; stick: number } {
    m.toothTip(this.tip);
    const P = this.pins;
    P.stick.setFromMatrixPosition(m.stick.matrixWorld);
    P.bucket.setFromMatrixPosition(m.bucket.matrixWorld);
    const f = (j: 'bucket' | 'stick', pin: Vector3, dir: number) => {
      const s = m.struts[j === 'bucket' ? 3 : 2];
      this.a.setFromMatrixPosition(s.pa.matrixWorld);
      this.b.setFromMatrixPosition(s.pb.matrixWorld);
      this.u.subVectors(this.b, this.a).normalize();
      const axis = this.t2.set(1, 0, 0).transformDirection(m.stick.matrixWorld);
      const arm = j === 'bucket' ? bucketArm(m.pose[3]) : this.t1.subVectors(this.b, pin).cross(this.u).dot(axis);
      // The cylinder grows (pushes, head side) if the dig direction lengthens it; else it pulls (rod side).
      const ar = cylAreas(j);
      const area = arm * dir > 0 ? ar.head : ar.rod;
      return (relief * 100 * area * Math.abs(arm)) / this.tip.distanceTo(pin);
    };
    return { bucket: f('bucket', P.bucket, 1), stick: f('stick', P.stick, -1) };
  }

  /** The machine's balance: its centre of gravity over the tracks' footprint (with the teeth's force), the load chart. */
  private stability(m: Excavator30, load: number, tooth: Vector3): void {
    const C = this.com;
    const toLocal = MAT.copy(m.group.matrixWorld).invert();
    // Gravity in the undercarriage's frame (it may stand on a slope), to drop the centre along it.
    const g = GV.set(0, -1, 0).transformDirection(toLocal);
    const parts: Array<[Vector3, number]> = [
      [C.under, EX30_MASS.under.t],
      [C.upper, EX30_MASS.upper.t],
      [C.counterweight, EX30_MASS.counterweight.t],
      [C.boom, EX30_MASS.boom.t],
      [C.stick, EX30_MASS.stick.t],
      [C.bucket, EX30_MASS.bucket.t],
      [C.load, load],
    ];
    const S = this.stab;
    let M = 0;
    const c = CV.set(0, 0, 0);
    for (const [at, t] of parts) {
      c.addScaledVector(LV.copy(at).applyMatrix4(toLocal), t);
      M += t;
    }
    c.divideScalar(M);
    const drop = (p: Vector3, out: { x: number; z: number }) => {
      const k = p.y / (g.y || -1);
      out.x = p.x - g.x * k;
      out.z = p.z - g.z * k;
      return out;
    };
    const cg = drop(c, { x: 0, z: 0 });
    // The teeth pushed up by the ground (pressing down with the boom) lift weight off the machine: as a
    // negative mass at the teeth for the balance (a pull down the other way adds to it).
    const tl = LV.copy(this.tip).applyMatrix4(toLocal);
    const tf = TV.copy(tooth).transformDirection(toLocal).multiplyScalar(tooth.length());
    const fy = tf.dot(g) / G; // t of force along gravity (down +)
    const tp = drop(tl, { x: 0, z: 0 });
    const W2 = M + fy;
    const cx = (cg.x * M + tp.x * fy) / (W2 || 1);
    const cz = (cg.z * M + tp.z * fy) / (W2 || 1);
    S.x = cx;
    S.z = cz;
    const F = EX30_FOOT;
    const edges: Array<[Stability['edge'], number]> = [
      ['front', cz + F.z],
      ['rear', F.z - cz],
      ['left', cx + F.x],
      ['right', F.x - cx],
    ];
    edges.sort((p, q) => p[1] - q[1]);
    S.margin = W2 > 0 ? edges[0][1] : -1;
    S.edge = edges[0][0];
    // The load chart: what more at the bucket's pin would bring the centre to an edge.
    const bp = LV.copy(this.pins.bucket).applyMatrix4(toLocal);
    S.height = bp.y;
    // (The swing axis is the undercarriage's y axis.)
    S.radius = Math.hypot(bp.x, bp.z);
    const bpd = drop(bp, { x: 0, z: 0 });
    let tipping = Infinity;
    for (const [e] of edges) {
      const d = (p: { x: number; z: number }) => (e === 'front' ? p.z + F.z : e === 'rear' ? F.z - p.z : e === 'left' ? p.x + F.x : F.x - p.x);
      const dc = d({ x: cx, z: cz });
      const db = d(bpd);
      if (db < 0 && dc > 0) tipping = Math.min(tipping, (W2 * dc) / -db);
    }
    S.tipping = tipping;
    S.load = load;
  }
}

const ZERO = new Vector3();
const MAT = new Matrix4();
const GV = new Vector3();
const CV = new Vector3();
const LV = new Vector3();
const TV = new Vector3();

/**
 * The machine's sensors, as a machine-control or load-weighing kit fits them: an inclinometer on each of the
 * boom, the stick and the bucket's linkage (each link's angle to the horizon, deg, + up), the swing angle
 * from the swing's encoder (deg, the upper to the tracks, + left, -180..180), and a two-axis one on the
 * upper (its pitch along the arm, + nose up, and its roll, + right side down). Each reading carries the
 * sensor's noise (about 0.05°, low-passed), seeded so a run repeats.
 */
export class ExSensors {
  boom = 0;
  stick = 0;
  bucket = 0;
  swing = 0;
  pitch = 0;
  roll = 0;
  /** The teeth's height over the ground the tracks stand on (m). */
  toothHeight = 0;
  private seed = 0x2f6b1d;
  private readonly n = [0, 0, 0, 0, 0, 0];
  private readonly a = v();
  private readonly b = v();
  private readonly m4 = new Matrix4();

  private rand(): number {
    // mulberry32
    let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  }

  read(m: Excavator30, dt: number): this {
    const k = 1 - Math.exp(-dt * 12);
    for (let i = 0; i < this.n.length; i++) this.n[i] += (this.rand() * 0.35 - this.n[i]) * k;
    const deg = 180 / Math.PI;
    const ang = (p: Vector3, q: Vector3) => Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z)) * deg;
    const A = this.a;
    const B = this.b;
    A.setFromMatrixPosition(m.boom.matrixWorld);
    B.setFromMatrixPosition(m.stick.matrixWorld);
    this.boom = ang(A, B) + this.n[0];
    A.copy(B);
    B.setFromMatrixPosition(m.bucket.matrixWorld);
    // (The stick's points towards the bucket's pin: down and out is negative.)
    this.stick = ang(A, B) + this.n[1];
    A.copy(B);
    m.toothTip(B);
    this.bucket = ang(A, B) + this.n[2];
    let sw = (m.upper.rotation.y * deg) % 360;
    if (sw > 180) sw -= 360;
    if (sw < -180) sw += 360;
    this.swing = sw + this.n[3] * 0.2;
    const fwd = A.set(0, 0, -1).transformDirection(m.upper.matrixWorld);
    const right = B.set(1, 0, 0).transformDirection(m.upper.matrixWorld);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y))) * deg + this.n[4];
    this.roll = -Math.asin(Math.max(-1, Math.min(1, right.y))) * deg + this.n[5];
    const tip = m.toothTip(A);
    tip.applyMatrix4(this.m4.copy(m.group.matrixWorld).invert());
    this.toothHeight = tip.y;
    return this;
  }
}
