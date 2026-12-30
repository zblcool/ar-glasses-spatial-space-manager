import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { EX30, EX30_BUCKET_M3, EX30_BUCKET_RATING, EX30_BUCKET_SHAPE, isoControls, type Excavator30 } from './excavator30';
import { bucketKeeps, bucketMaterial, holdAngle } from './bucketload';
import { HYD, HYD_FNS, Hydraulics, leverCurve, type HydFn, type HydLoads } from './hydraulics';
import { looseOf, SOILS } from './soil';
import { PayloadScale } from './payload';
import { ARM_JOINTS, ArmStatics, ExSensors } from './statics';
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

/**
 * Joint speeds at full stick with the pumps giving all the oil each asks for (rad/s): swing about 10 rpm; boom,
 * stick, bucket over their travel in 3.2, 3.6 and 2.6 s. The hydraulics (hydraulics.ts) give each its share.
 */
const TF = new Vector3();

export const DIG_RATE = {
  swing: EX30.swingRate,
  boom: (EX30.boom[1] - EX30.boom[0]) / 3.2,
  stick: (EX30.stick[1] - EX30.stick[0]) / 3.6,
  bucket: (EX30.bucket[1] - EX30.bucket[0]) / 2.6,
};
/** Travel: the class's high range is about 5.5 km/h (m/s), its low 3.2; it reaches it in about a second. */
export const TRAVEL_TOP = HYD.travel.hi / 3.6;
export const TRAVEL_LO = HYD.travel.lo / 3.6;
/** A track motor in high range needs this much more pressure for the same pull; over `HI_SHIFT` bar it shifts itself to low. */
const HI_PRESS = 1.6;
const HI_SHIFT = 300;
/** The engine's speed drop at full hydraulic load (rpm). */
const DROOP = 170;
const TRAVEL_ACCEL = 1.6;
/** How quickly a joint follows its stick (1/s): hydraulics take a moment to come up and to stop. */
const JOINT_LAG = 7;
/**
 * The cylinders' end cushions: over the last part of the stroke (rad of the joint, about 40 mm of rod) the oil
 * leaving the cylinder is let out through a small orifice, so the joint slows to a fifth of its speed before it
 * reaches the stop (it doesn't slam). What is left of the speed at the stop is a soft knock.
 */
export const CUSHION = { zone: 0.06, floor: 0.2 };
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
/** How fast the arm can cut ordinary earth into the bucket (m^3 loose a second, at full pressure), and the share of that pushed teeth first. */
const CUT_RATE = 0.85;
/**
 * The engine's own gauges (block E4), the class's: a 490 L tank; fuel burnt at about 0.22 kg per kWh (diesel
 * 0.84 kg/L), the engine's own 9 kW at idle plus what the pumps take; the coolant held at about 84 °C by its
 * thermostat (a little more working hard), climbing past 102 °C (the warning) with a cooling fault; it warms
 * in a few minutes and cools slowly once stopped. Under 10 % of the tank: the low fuel lamp.
 */
export const EX30_ENGINE = {
  tank: 490,
  sfc: 0.22,
  density: 0.84,
  idleKw: 9,
  coolant: { ambient: 25, work: 84, perLoad: 8, fault: 112, warm: 180, cool: 600, hot: 102 },
  lowFuel: 0.1,
} as const;
const SLAB = 0.2;
/** As much as pressing down alone gets into the bucket (m^3). */
const PRESS_FILL = 0.3;
/** Ground standing above the bucket that won't go in (it is full, or it is rock) before the bucket stops (m^3). */
const REFUSE = 0.01;
/** Half the bucket's width (m), for what it cuts. */
const HALF_W = EX30.bucketWidth / 2;
/** The bucket holds its load while its mouth faces up this much (the y of its normal); below, it pours. */
const HOLD_UP = 0.2;
/** How fast a load pours with the bucket tipped right over (m^3/s): a full bucket in about a second. */
const POUR_RATE = 1.8;
/**
 * The swing motor's torque (kN m), as the class's sheets give it (about 95–100 kN m): against the upper's
 * moment of inertia with its arm and load (statics.ts), how fast the swing starts and stops (block E5). Empty
 * at a middling reach about 0.5 rad/s^2, a full bucket out at arm's length half that.
 */
export const EX30_SWING_TORQUE = 98;
/** How fast what is past the heap's hold runs off it (s). */
const SPILL_T = 0.35;
/** The load's acceleration is smoothed over this (s): the heap answers to a push, not a jolt of a frame. */
const LOAD_ACC_T = 0.2;
/** The most a step's jolt counts for (m/s^2). */
const LOAD_ACC_MAX = 15;
const GRAV = 9.81;
/** The teeth's digging resistance (kN) cutting as fast as the pumps let it in ordinary ground (bite 1). */
const DIG_F = 140;

/** Where the excavator cuts and lets go of soil (the mine's ground and the truck). */
export interface DigSoil {
  /** Cut what stands above floor(x, z) over the box into the bucket, at most room m^3 (loose); see Ground.carve. */
  carve(x0: number, z0: number, x1: number, z1: number, floor: (x: number, z: number) => number | null, room: number): { loose: number; mass: number; soil: number; refused: number };
  /** The top of anything hard at (x, z) the bucket can't cut (a boulder); -Infinity where there is none. */
  hard(x: number, z: number): number;
  /** `vol` m^3 (loose) weighing `mass` t of `soil` let go at p: into the truck under it, or onto the ground; `spill`: lost off the heap, not tipped. */
  pour(p: Vector3, vol: number, mass: number, soil: number, spill?: boolean): void;
  /**
   * How far (m) the deepest of these points (world) is into something solid the bucket can't go through
   * (the truck's sides, headboard and floor); 0 where none is.
   */
  solid?(pts: Vector3[]): number;
  /** The tracks went `dist` m over the ground at (x, z), facing yaw: they press down loose soil under them (block E6). */
  tracked?(x: number, z: number, yaw: number, dist: number): void;
}

export interface DigControls {
  swing: number;
  boom: number;
  stick: number;
  bucket: number;
  /** Each track: forward (+) / back (-). */
  left: number;
  right: number;
}

export type DigBlocked = null | 'edge' | 'steep' | 'machine' | 'ground' | 'truck';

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
  /** A cylinder reaching the end of its stroke: how hard (0..1, a share of its full speed, after the cushion). The
   * hardest since whoever reads it last set it back to 0 (the scene, once a frame). */
  endHit = 0;
  /** The swing's acceleration as a share of what the motor can give (0..1: starting or braking hard). */
  swingPush = 0;
  wet = 0;
  hydraulicFault = false;
  /** The engine's gauges (block E4): fuel (share of the tank), what it burns now (L/h), the coolant (°C), the hour meter (h). */
  fuel = 0.62;
  fuelRate = 0;
  coolant: number = EX30_ENGINE.coolant.ambient;
  hours = 4812.3;
  /** The tank ran dry and the engine stopped (it won't start until refuelled). */
  outOfFuel = false;
  overheat = false;
  readonly brakeFade = false;
  /** In the bucket: loose m^3, its weight (t), what it mostly is; how fast it is cutting (m^3/s, smoothed). */
  fill = 0;
  fillMass = 0;
  fillSoil = 0;
  cutRate = 0;
  /** Soil cut and poured since it was placed (m^3, loose): for the tests and the card. */
  dug = 0;
  poured = 0;
  /**
   * Block E5: what it has spilled while carrying (m^3, loose; since placed), how fast it is spilling now
   * (m^3/s, smoothed) and over which edge; wet clay left stuck in it after tipping (m^3: knocking the bucket
   * open on its stop, or shaking it, frees it); how far the apparent gravity leans off the bucket's opening
   * (deg); the swing's acceleration the motor manages now (rad/s^2); which bucketful (its rock lumps drawn the
   * same while it lasts).
   */
  spilled = 0;
  spillRate = 0;
  spillOver: '' | 'lip' | 'back' | 'side' = '';
  stuck = 0;
  tilt = 0;
  swingAlpha = 0.5;
  loadSeed = 1;
  /** The load's acceleration (m/s^2, world, smoothed). */
  readonly loadAcc = new Vector3();
  private dumping = false;
  private spillPend = 0;
  private spillPendMass = 0;
  private spillQuiet = 0;
  private readonly spillAt = new Vector3();
  private readonly lp = new Vector3();
  private readonly lpWas = new Vector3();
  private readonly lvel = new Vector3();
  private readonly lvelWas = new Vector3();
  private lpOk = false;
  private lvOk = false;
  /** The joints and place as the last step left them: changed from outside (a reset, a test), the load isn't tracked across it. */
  private readonly endJ = [NaN, NaN, NaN, NaN, NaN, NaN, NaN];
  private readonly bx = new Vector3();
  private readonly by = new Vector3();
  private readonly bz = new Vector3();
  private readonly upv = new Vector3();
  private shakeSign = 0;
  private shakeT = 9;
  private pending = 0;
  private pendingMass = 0;
  private readonly outlinePts: Vector3[] = [];
  private readonly mouthAt = new Vector3();
  /** The levers this step (for the levers in the cab and the sound): where they are, whether the oil moves anything or not. */
  readonly controls: DigControls = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 };
  /** The hydraulics: the pumps, the work mode, auto-idle, the safety lock lever, the oil (block E1). */
  readonly hyd = new Hydraulics();
  /**
   * The levers are a pad's sticks (analog): the pilot valves' progressive response applies. Keys are on or
   * off and the mine already eases them in as a lever pushed over a moment, so they pass straight through.
   */
  analog = false;
  /** A lever moved with the safety lock lever up, this step (nothing moved: the mine says why). */
  lockedTry = false;
  /** The tracks working in high range this step (selected high, and not shifted down by the load). */
  travelHi = false;
  /** What each function works against (bar), and the functions held against something (at relief): from the last step. */
  readonly loads: HydLoads = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
  private readonly stalled = new Set<HydFn>();
  /** The arm's statics (block E2): each cylinder's force and pressures, the balance and the load chart. */
  readonly statics = new ArmStatics();
  /** The sensors: the links' inclinometers, the swing angle, the upper's pitch and roll. */
  readonly sensors = new ExSensors();
  /** The payload scale (block E3): each bucket weighed on the lift, the truck's total. */
  readonly scale = new PayloadScale();
  /** What the scale did, since the mine last looked (weighed, thrown out, an empty bucket). */
  readonly scaleEvents: Array<'weighed' | 'void' | 'empty'> = [];
  /** The boom's actual speed (rad/s) and angular acceleration (rad/s^2), smoothed. */
  boomVel = 0;
  boomAcc = 0;
  private boomWas = NaN;
  private velWas = 0;
  /** The ground's push on the teeth this step (kN, world): digging, or holding the arm against it. */
  readonly toothForce = new Vector3();
  /** Pressing the arm on the ground has lifted the machine onto an edge of its tracks (the push is all it can take). */
  lifting = false;
  private bite = 1;
  private readonly digDir = new Vector3();
  private readonly lever: DigControls = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 };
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

  /** What it holds of this material (m^3, loose): the rated heaped volume times its fill factor (bucketload.ts). */
  capFor(soil: number): number {
    return EX30_BUCKET_M3 * bucketMaterial(soil).fill;
  }

  /** What it holds of what is in it (earth, empty). */
  get capacity(): number {
    return this.capFor(this.fill > 0.05 ? this.fillSoil : 0);
  }

  private resetLoad(): void {
    this.spillPend = this.spillPendMass = this.stuck = this.spillRate = this.tilt = 0;
    this.spillOver = '';
    this.dumping = false;
    this.lpOk = this.lvOk = false;
    this.loadAcc.set(0, 0, 0);
  }

  place(x: number, z: number, yaw: number, w: World): void {
    this.resetLoad();
    this.spilled = 0;
    this.boomWas = NaN;
    this.boomVel = this.boomAcc = this.velWas = 0;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vL = this.vR = 0;
    for (const k of ['swing', 'boom', 'stick', 'bucket'] as const) this.rate[k] = 0;
    this.fill = this.fillMass = this.pending = this.pendingMass = this.cutRate = this.refusedWas = 0;
    this.settle(w, 1);
    this.updateMatrix();
  }

  /** Put it where a replay has it (block E12: where, its tilt, its joints, the engine speed): nothing else is touched. */
  setPose(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, swing: number, boom: number, stick: number, bucket: number, rpm: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.pitch = pitch;
    this.roll = roll;
    this.swing = swing;
    this.boom = boom;
    this.stick = stick;
    this.bucket = bucket;
    this.rpm = rpm;
    this.updateMatrix();
  }

  /** False if it is running or cranking already, or the safety lock lever is down (the start interlock: see `startRefused`). */
  startEngine(): boolean {
    this.startRefused = false;
    if (this.engine !== 'off') return false;
    if (this.fuel <= 0) {
      this.outOfFuel = true;
      this.startRefused = true;
      return false;
    }
    if (!this.hyd.locked) {
      // As on the class's machines: the starter turns only with the lock lever up, so nothing moves as it fires.
      this.startRefused = true;
      return false;
    }
    this.engine = 'cranking';
    this.engineT = 0;
    return true;
  }

  /** The last start was refused: the safety lock lever was down. */
  startRefused = false;

  stopEngine(): void {
    this.engine = 'off';
    this.vL = this.vR = 0;
  }

  /** Dev and tests (the mine's drive()): running, with the lock lever down, at once. */
  runEngine(): void {
    this.hyd.locked = false;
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
  step(dt: number, cmd: DigControls, w: World, model: Excavator30, soil?: DigSoil): void {
    // Moved from outside since the last step (a reset, a test setting it): the load isn't tracked across that.
    const J = this.endJ;
    if (!(J[0] === this.swing && J[1] === this.boom && J[2] === this.stick && J[3] === this.bucket && J[4] === this.x && J[5] === this.z && J[6] === this.yaw)) this.lpOk = this.lvOk = false;
    this.engineT += dt;
    if (this.engine === 'cranking' && this.engineT >= CRANK_T) {
      this.engine = 'running';
      this.engineT = 0;
      this.puff = 1;
    }
    this.puff *= Math.exp(-dt * 1.6);
    this.groundAt = w.support;
    const running = this.engine === 'running';
    // The levers: where the hands put them (pilot valves: a dead band, then progressive). They move with
    // the lock lever up too; only the oil doesn't.
    const L = this.lever;
    if (this.engaged) Object.assign(L, cmd);
    else L.swing = L.boom = L.stick = L.bucket = L.left = L.right = 0;
    const lv = this.controls;
    for (const f of HYD_FNS) lv[f] = this.analog ? leverCurve(L[f]) : Math.max(-1, Math.min(1, L[f]));
    const H = this.hyd;
    this.lockedTry = H.locked && running && HYD_FNS.some((f) => Math.abs(lv[f]) > 0.3);
    // The pumps share their oil among what the levers ask for, against what each works against.
    this.workLoads();
    H.step(dt, lv, this.loads, this.stalled, running, this.rpm);
    const c = this.oil;
    for (const f of HYD_FNS) c[f] = Math.sign(lv[f]) * H.speed[f];
    this.stalled.clear();
    this.blocked = null;

    // The joints: each follows the oil it gets, then stops at its travel's end.
    const k = 1 - Math.exp(-dt * JOINT_LAG);
    const fault = this.hydraulicFault ? 0.35 : 1;
    const r = this.rate;
    // The swing: the oil sets the speed it goes to; the motor's torque against the upper's inertia (its arm and
    // load out where they are) how fast it gets there, and how fast it stops (the brake valve, the same torque).
    this.swingAlpha = EX30_SWING_TORQUE / Math.max(60, this.statics.swingInertia);
    const sa = this.swingAlpha * dt;
    const dSwing = Math.max(-sa, Math.min(sa, (c.swing * DIG_RATE.swing - r.swing) * k));
    r.swing += dSwing;
    this.swingPush = dt > 0 ? Math.min(1, Math.abs(dSwing) / sa) : 0;
    r.boom += (c.boom * DIG_RATE.boom * fault - r.boom) * k;
    r.stick += (c.stick * DIG_RATE.stick * fault - r.stick) * k;
    r.bucket += (c.bucket * DIG_RATE.bucket * fault - r.bucket) * k;
    // The end cushions: near the stop it is heading for, a joint is held to a share of its speed. (The bucket
    // brought up hard against its stop still jolts what is stuck in it loose: that goes by the lever, before.)
    const bucketIn = r.bucket;
    const cushion = (f: 'boom' | 'stick' | 'bucket', v: number, a: [number, number]) => {
      const gap = r[f] > 0 ? a[1] - v : a[0] - v;
      const room = Math.abs(gap);
      if (room >= CUSHION.zone || Math.abs(r[f]) < 1e-6) return;
      const top = DIG_RATE[f] * (CUSHION.floor + (1 - CUSHION.floor) * (room / CUSHION.zone));
      if (Math.abs(r[f]) > top) r[f] = Math.sign(r[f]) * top;
    };
    cushion('boom', this.boom, EX30.boom);
    cushion('stick', this.stick, EX30.stick);
    cushion('bucket', this.bucket, EX30.bucket);
    const keep = [this.swing, this.boom, this.stick, this.bucket] as const;
    const clamp = (v: number, a: [number, number]) => Math.min(a[1], Math.max(a[0], v));
    this.swing += r.swing * dt;
    this.boom = clamp(this.boom + r.boom * dt, EX30.boom);
    this.stick = clamp(this.stick + r.stick * dt, EX30.stick);
    this.bucket = clamp(this.bucket + r.bucket * dt, EX30.bucket);
    // At the end of its travel the cylinder bottoms out: the lever still pushing, the oil goes over the relief.
    const atEnd = (f: 'boom' | 'stick' | 'bucket', v: number, a: [number, number], was: number) => {
      if (v !== a[0] && v !== a[1]) return;
      // Arriving (not resting there): what speed the cushion left is a knock.
      if (was !== v && Math.abs(r[f]) > 1e-3) this.endHit = Math.max(this.endHit, Math.min(1, Math.abs(r[f]) / DIG_RATE[f]));
      r[f] = 0;
      if ((v === a[1] && lv[f] > 0) || (v === a[0] && lv[f] < 0)) this.stalled.add(f);
    };
    // Wet clay stuck in it: knocked out when the bucket comes up against its stop tipping, or shaken (the
    // lever flicked one way and back inside half a second).
    const knocked = this.bucket === EX30.bucket[0] && bucketIn < -0.4;
    let shaken = false;
    if (Math.abs(lv.bucket) > 0.5) {
      const sg = Math.sign(lv.bucket);
      if (sg !== this.shakeSign) {
        shaken = this.shakeT < 0.5 && this.shakeSign !== 0;
        this.shakeSign = sg;
        this.shakeT = 0;
      }
    }
    this.shakeT += dt;
    if ((knocked || shaken) && this.stuck > 0.005) this.stuck *= knocked ? 0.4 : 0.6;
    atEnd('boom', this.boom, EX30.boom, keep[1]);
    atEnd('stick', this.stick, EX30.stick, keep[2]);
    atEnd('bucket', this.bucket, EX30.bucket, keep[3]);
    if (this.endHit > 0) this.shake = Math.max(this.shake, 0.3 * this.endHit);

    // The bucket in the ground: what stands above its underside goes into it (as much as it holds); what
    // won't go (it's full, or it's rock) stops the move, as does anything else under the teeth.
    this.grounded = false;
    const before = this.toothDepth(model, w);
    const solidWas = soil?.solid ? soil.solid(this.hull(model)) : 0;
    const was = this.tipWas.copy(this.tip);
    this.pose(model);
    let cut = 0;
    let stop = false;
    // Only a bucket on the move cuts (one standing in a heap, or set down on it, takes nothing).
    const moved = Math.abs(this.boom - keep[1]) + Math.abs(this.stick - keep[2]) + Math.abs(this.bucket - keep[3]) + Math.abs(this.swing - keep[0]) * 4 > 1e-5;
    if (soil && moved) {
      // Dragged with its teeth and mouth leading, it fills (the slice it sweeps goes in) as fast as the
      // pumps can cut it; pushed teeth first, or mouth first broadside, it only bites a little; led by its
      // back, the ground just stops it. More in the way than it can cut this step: the step is cut short.
      model.toothTip(this.tipNow);
      const dp = this.tipNow.sub(was);
      const len = dp.length();
      const mouthLead = len > 1e-6 ? dp.dot(model.mouthNormal(this.nv)) / len : 0;
      const teethLead = len > 1e-6 ? dp.dot(model.teethDir(this.nv)) / len : 0;
      let way = mouthLead > 0.15 && teethLead > 0 ? 1 : mouthLead > 0.15 || (teethLead > 0.3 && mouthLead > -0.2) ? SLAB : 0;
      // Straight down it is the boom pressing with the machine's weight behind it, not the crowd: it only
      // bites in (a few tenths of a cubic metre), then the stick and the curl have to do the work.
      const press = dp.y < -0.8 * len;
      if (press) way = Math.min(way, SLAB);
      // (In loose material over the ground in place, a muckpile of shot rock on a rock floor, it is the loose
      // material that bites: block E8.)
      const bank = was.y > w.firm(was.x, was.z) - 0.05 ? w.surface(was.x, was.z) : w.bank(was.x, was.z);
      const bite = Math.min(1.3, Math.max(0.05, bank.bite));
      this.bite = bite;
      if (len > 1e-6) this.digDir.copy(dp).divideScalar(len);
      // As full as this material comes up (its fill factor on the rated heaped volume).
      const free = Math.max(0, (press ? PRESS_FILL : this.capFor(this.fill > 0.1 ? this.fillSoil : looseOf(bank.id))) - this.fill);
      const room = Math.min(free, CUT_RATE * bite * way * dt);
      const ahead = this.carve(model, soil, 0).refused;
      // Curling up out of it (the teeth rising, the bucket turning in): the breakout, the bucket cylinder's
      // strongest push. A full bucket still curls in the ground (what won't go in is pushed aside), so it
      // comes out level instead of being dragged out open (block E5).
      const breakout = this.bucket > keep[3] + 1e-5 && dp.y > 0.2 * len && Math.abs(this.bucket - keep[3]) > Math.abs(this.stick - keep[2]);
      if (!breakout && ahead > this.refusedWas + room + REFUSE) {
        const f = Math.max(0, Math.min(1, (room + REFUSE * 0.5) / (ahead - this.refusedWas)));
        this.swing = keep[0] + (this.swing - keep[0]) * f;
        this.boom = keep[1] + (this.boom - keep[1]) * f;
        this.stick = keep[2] + (this.stick - keep[2]) * f;
        this.bucket = keep[3] + (this.bucket - keep[3]) * f;
        this.pose(model);
        // The pumps at their relief: the levers ask for more than the arm gives.
        if (f < 0.5) {
          this.blocked = 'ground';
          this.stallArm(lv);
        }
      }
      const res = this.carve(model, soil, room);
      cut = res.loose;
      // What it can't take stops it only going further in: backing out of it (or less into it) is free.
      if (res.refused > this.refusedWas + REFUSE && !breakout) stop = true;
      else this.refusedWas = res.refused;
      if (cut > 0) {
        if (this.fill < 0.02) this.loadSeed++;
        this.fill += cut;
        this.fillMass += res.mass;
        this.dug += cut;
        if (cut > 0.3 * this.fill || this.fill < 0.05) this.fillSoil = res.soil;
        this.grounded = true;
      }
    }
    const depth = this.toothDepth(model, w);
    // Without soil to cut (a test), the teeth stop at the ground; with it, only at what's hard (a boulder).
    if (soil) {
      const rock = soil.hard(this.tip.x, this.tip.z) - this.tip.y;
      if (!stop && rock > 0.05 && rock > soil.hard(was.x, was.z) - was.y + 1e-4) stop = true;
    } else if (!stop && depth > 0.05 && depth > before + 1e-4) stop = true;
    if (stop) {
      [this.swing, this.boom, this.stick, this.bucket] = keep;
      this.stallArm(lv);
      r.boom = Math.max(0, r.boom);
      r.stick = r.stick * 0.2;
      r.bucket = r.bucket * 0.2;
      this.grounded = true;
      this.blocked = 'ground';
      this.shake = Math.max(this.shake, 0.08 * Math.min(1, Math.abs(c.boom) + Math.abs(c.stick) + Math.abs(c.bucket)));
      this.pose(model);
    } else if (depth > -0.02) this.grounded = true;
    // The truck's sides: the bucket stops against them (it doesn't go through the steel), and lifts clear.
    if (!stop && soil?.solid && moved) {
      const into = soil.solid(this.hull(model));
      if (into > 0.02 && into > solidWas + 1e-4) {
        [this.swing, this.boom, this.stick, this.bucket] = keep;
        r.swing = 0;
        r.boom = Math.max(0, r.boom);
        r.stick *= 0.2;
        r.bucket *= 0.2;
        this.blocked = 'truck';
        this.stallArm(lv);
        if (lv.swing !== 0) this.stalled.add('swing');
        // A knock: counted once when the bucket comes up against the steel, not each step it is pushed on
        // against it or slides along it (half a second off it, the next one counts).
        if (this.offTruck > 0.5) this.bumps++;
        this.offTruck = 0;
        this.shake = Math.max(this.shake, 0.12 * Math.min(1, Math.abs(c.swing) + Math.abs(c.boom) + Math.abs(c.stick) + Math.abs(c.bucket)));
        this.pose(model);
      }
    }
    this.offTruck += dt;
    // How fast it is cutting (smoothed): for the engine and the sound.
    this.cutRate += (cut / Math.max(dt, 1e-4) - this.cutRate) * Math.min(1, dt * 8);

    // The load: held while the mouth faces up (or the ground holds it in); tipped, it pours out (into the truck, or onto the ground).
    // Wet clay leaves a share of itself stuck (block E5): the pour stops there until it is knocked or shaken out.
    if (this.fill > 0 && cut === 0 && depth < -0.05) {
      const up = model.mouthUp();
      if (up < HOLD_UP) {
        if (!this.dumping) {
          this.dumping = true;
          const st = bucketMaterial(this.fillSoil).stick;
          this.stuck = Math.min(0.35 * EX30_BUCKET_RATING.struck, this.fill, this.stuck + Math.max(0, this.fill - this.stuck) * st);
        }
        const floor = Math.min(this.fill, this.stuck);
        const out = Math.min(this.fill - floor, POUR_RATE * dt * Math.min(1, (HOLD_UP - up) / 0.6 + 0.15));
        if (out > 0) {
          const m = (this.fillMass * out) / this.fill;
          this.fill -= out;
          this.fillMass -= m;
          this.pending += out;
          this.pendingMass += m;
        }
        if (this.fill - floor < 1e-3) {
          const m = floor > 0 ? (this.fillMass * (this.fill - floor)) / this.fill : this.fillMass;
          this.pending += this.fill - floor;
          this.pendingMass += m;
          this.fillMass -= m;
          this.fill = floor;
          if (floor <= 0) this.fillMass = 0;
        }
      } else if (up > HOLD_UP + 0.15) this.dumping = false;
    }
    if (this.fill < 0.004) this.stuck = 0;
    if (this.pending > 0 && (this.pending >= 0.12 || this.fill <= this.stuck + 1e-6)) {
      model.mouth(this.mouthAt);
      soil?.pour(this.mouthAt, this.pending, this.pendingMass, this.fillSoil);
      this.poured += this.pending;
      this.pending = this.pendingMass = 0;
    }
    this.carry(dt, model, soil, cut, depth);
    model.setLoad(this.fill, SOILS[this.fillSoil].loose, bucketMaterial(this.fillSoil).lumps, this.loadSeed);

    // The tracks: each to its lever and the oil it gets, then the move checked. High range only while the
    // motors aren't working hard (a climb, a turn on the spot shifts them down by themselves).
    this.travelHi = H.range === 'hi' && Math.max(this.trackPress(), 0) * HI_PRESS < HI_SHIFT;
    const top = (this.travelHi ? TRAVEL_TOP : TRAVEL_LO) * (this.wet > 0.5 ? 0.85 : 1);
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
        // Against a machine or up a slope too steep the motors stall at their relief; the edge is a refusal.
        if (why === 'machine' || why === 'steep') {
          if (c.left !== 0) this.stalled.add('left');
          if (c.right !== 0) this.stalled.add('right');
        }
        if (Math.abs(this.v) > 0.3) this.shake = Math.max(this.shake, 0.4);
        this.vL = this.vR = 0;
      } else {
        this.x = x;
        this.z = z;
        this.yaw = yaw;
        soil?.tracked?.(x, z, yaw, Math.max(Math.abs(this.vL), Math.abs(this.vR)) * dt);
      }
      this.beltL += this.vL * dt;
      this.beltR += this.vR * dt;
    }
    this.settle(w, dt);
    this.shake *= Math.exp(-dt * 5);

    // The engine: the governor holds the work mode's speed (or auto-idle's); the pumps' load pulls it down a little.
    let rpmT = H.rpmTarget - DROOP * H.load;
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
    // Fuel, coolant, hours.
    const E = EX30_ENGINE;
    const C = E.coolant;
    if (running) {
      const kw = E.idleKw * Math.min(1, this.rpm / IDLE) + Math.max(0, H.load - 0.06) * HYD.power;
      this.fuelRate = (kw * E.sfc) / E.density;
      this.fuel = Math.max(0, this.fuel - (this.fuelRate * dt) / 3600 / E.tank);
      this.hours += dt / 3600;
      if (this.fuel <= 0) {
        // Dry: it dies.
        this.outOfFuel = true;
        this.stopEngine();
      }
    } else this.fuelRate = 0;
    const hot = running ? (this.overheat ? C.fault : C.work + C.perLoad * H.load) : C.ambient;
    this.coolant += (hot - this.coolant) * (1 - Math.exp(-dt / (running && hot > this.coolant ? C.warm : C.cool)));
    this.updateMatrix();
    this.pose(model);
    this.weigh(model, lv, dt);
    J[0] = this.swing;
    J[1] = this.boom;
    J[2] = this.stick;
    J[3] = this.bucket;
    J[4] = this.x;
    J[5] = this.z;
    J[6] = this.yaw;
  }

  /**
   * The arm's statics where it now is (block E2): the weights, the load, and the ground's push on the
   * teeth: the digging resistance against the way they move while cutting; the arm held still against the
   * ground (its levers pushing, nothing moving), as hard as the weakest held cylinder pushes at the
   * pressure it gets (the relief, or its pump's working pressure while the oil goes to something else
   * that moves). Then the sensors.
   */
  private weigh(model: Excavator30, lv: DigControls, dt: number): void {
    const S = this.statics;
    const H = this.hyd;
    S.relief = HYD.relief;
    const F = this.toothForce.set(0, 0, 0);
    const r = this.rate;
    const still = Math.abs(r.boom) + Math.abs(r.stick) + Math.abs(r.bucket) < 0.03;
    if (this.blocked === 'ground' && still) {
      S.update(model, this.fillMass);
      let best = Infinity;
      for (const j of ARM_JOINTS) {
        if (!this.stalled.has(j) || lv[j] === 0) continue;
        const p = H.relieving.has(j) ? HYD.relief : Math.max(HYD.standby, j === 'stick' ? H.pump.pb : H.pump.pa);
        const f = S.held(j, Math.sign(lv[j]), TF, p);
        const n = f.length();
        if (n > 0 && n < best) {
          best = n;
          F.copy(f);
        }
      }
    } else if (this.cutRate > 0.02) {
      F.copy(this.digDir).multiplyScalar(-DIG_F * Math.min(1, this.cutRate / CUT_RATE) * Math.max(0.4, Math.min(1.3, this.bite)));
    }
    S.update(model, this.fillMass, F);
    // The ground can push no harder than lifts the machine onto an edge of its tracks: past that it tips up
    // instead (the push the most that keeps the balance on the edge).
    this.lifting = false;
    if (S.stab.margin < 0 && F.lengthSq() > 0) {
      let lo = 0;
      let hi = 1;
      TF.copy(F);
      for (let i = 0; i < 8; i++) {
        const k = (lo + hi) / 2;
        S.update(model, this.fillMass, F.copy(TF).multiplyScalar(k));
        if (S.stab.margin < 0) hi = k;
        else lo = k;
      }
      S.update(model, this.fillMass, F.copy(TF).multiplyScalar(lo));
      this.lifting = lo < 0.999;
    }
    this.sensors.read(model, dt);
    // The boom's own motion (as the angle sensors see it), for the scale.
    const k = 1 - Math.exp(-dt * 30);
    const vel = Number.isFinite(this.boomWas) && dt > 0 ? (this.boom - this.boomWas) / dt : 0;
    const acc = dt > 0 && Number.isFinite(this.boomWas) ? (vel - this.velWas) / dt : 0;
    this.boomWas = this.boom;
    this.velWas = vel;
    this.boomVel += (vel - this.boomVel) * k;
    this.boomAcc += (acc - this.boomAcc) * k;
    if (this.engine === 'running') {
      const ev = this.scale.step({ dt, statics: S, load: this.fillMass, boomRate: this.boomVel, boomAcc: this.boomAcc, inGround: this.grounded || this.cutRate > 0.05 });
      if (ev && this.scaleEvents.length < 8) this.scaleEvents.push(ev);
    }
  }

  /** The oil each function gets this step, signed (-1..1 of its full speed). */
  private readonly oil: DigControls = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 };

  /**
   * The arm's functions the levers push are held against something: their oil goes over the relief. The
   * boom raising lifts the bucket out of what holds it, so that one is free.
   */
  private stallArm(lv: DigControls): void {
    if (lv.boom < 0) this.stalled.add('boom');
    if (lv.stick !== 0) this.stalled.add('stick');
    if (lv.bucket !== 0) this.stalled.add('bucket');
  }

  /** The track motors' working pressure (bar) in low range: the pull to move it, the slope it climbs, the turn. */
  private trackPress(): number {
    const climb = Math.max(0, Math.sin(this.pitch * Math.sign(this.v || 1))) / Math.sin(CLIMB_MAX);
    const turn = Math.min(1, Math.abs(this.w) / 0.35);
    return 80 + 170 * climb + 140 * turn;
  }

  /**
   * What each function works against (bar), for the pumps: each arm cylinder's pressure from the arm's
   * statics (its weight, the load, the teeth's digging resistance) on the side that drives it the way its
   * lever says, or the valve's back pressure where the load runs ahead of it; the swing's start; the
   * tracks' pull.
   */
  private workLoads(): void {
    const ld = this.loads;
    const t = this.fillMass;
    const S = this.statics;
    const lv = this.controls;
    ld.boom = S.pressure('boom', Math.sign(lv.boom) || 1);
    ld.stick = S.pressure('stick', Math.sign(lv.stick) || 1);
    ld.bucket = S.pressure('bucket', Math.sign(lv.bucket) || 1);
    ld.swing = 120 + 15 * t;
    const tr = this.trackPress() * (this.hyd.range === 'hi' && this.travelHi ? HI_PRESS : 1);
    ld.left = ld.right = tr;
  }

  /** Pose the model where the machine is (its group's matrix and joints). */
  pose(model: Excavator30): void {
    this.updateMatrix();
    model.group.matrix.copy(this.matrix);
    model.group.matrixWorldNeedsUpdate = true;
    model.setPose(this.swing, this.boom, this.stick, this.bucket);
  }

  /**
   * Cut with the bucket where it is: its side profile, swept across its width, is the floor; the ground
   * above that floor goes into it. Works in the arm's vertical plane (the upper's heading through the pin).
   */
  private carve(model: Excavator30, soil: DigSoil, room: number): { loose: number; mass: number; soil: number; refused: number } {
    const P = model.outline(this.outlinePts);
    const m = model.upper.matrixWorld.elements;
    // The arm's heading (the upper's -z, level) and its side.
    let ax = -m[8];
    let az = -m[10];
    const al = Math.hypot(ax, az) || 1;
    ax /= al;
    az /= al;
    const sx = -az;
    const sz = ax;
    const o = P[0];
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let lowest = Infinity;
    const S = this.sBuf;
    for (let i = 0; i < P.length; i++) {
      S[i] = (P[i].x - o.x) * ax + (P[i].z - o.z) * az;
      lowest = Math.min(lowest, P[i].y);
      for (const k of [-HALF_W, HALF_W]) {
        x0 = Math.min(x0, P[i].x + sx * k);
        x1 = Math.max(x1, P[i].x + sx * k);
        z0 = Math.min(z0, P[i].z + sz * k);
        z1 = Math.max(z1, P[i].z + sz * k);
      }
    }
    // Nothing to do while the bucket is clear above everything under it (the common case: quick).
    let top = -Infinity;
    for (const [x, z] of [
      [x0, z0],
      [x1, z0],
      [x0, z1],
      [x1, z1],
      [(x0 + x1) / 2, (z0 + z1) / 2],
    ])
      top = Math.max(top, this.groundAt(x, z));
    if (top < lowest - 1.5) return { loose: 0, mass: 0, soil: 0, refused: 0 };
    const n = P.length;
    const floor = (x: number, z: number): number | null => {
      const dx = x - o.x;
      const dz = z - o.z;
      if (Math.abs(dx * sx + dz * sz) > HALF_W) return null;
      const q = dx * ax + dz * az;
      let y = Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = S[i];
        const b = S[j];
        if ((q < a && q < b) || (q > a && q > b) || a === b) continue;
        const t = (q - a) / (b - a);
        y = Math.min(y, P[i].y + (P[j].y - P[i].y) * t);
      }
      return y === Infinity ? null : y;
    };
    return soil.carve(x0, z0, x1, z1, floor, room);
  }

  private readonly sBuf = new Float32Array(16);
  /** Times the bucket has met the truck's sides (and stopped). */
  bumps = 0;
  /** Time since the bucket was last stopped by the truck (s). */
  private offTruck = Infinity;
  private readonly hullPts = Array.from({ length: 21 }, () => new Vector3());
  /** The bucket's outline (side profile and teeth) at its middle and both side plates, world. */
  private hull(model: Excavator30): Vector3[] {
    const P = model.outline(this.outlinePts);
    const m = model.upper.matrixWorld.elements;
    const sl = Math.hypot(m[0], m[1], m[2]) || 1;
    const h = this.hullPts;
    for (let i = 0; i < P.length; i++)
      for (let k = 0; k < 3; k++) {
        const o = ((k - 1) * HALF_W) / sl;
        h[i * 3 + k].set(P[i].x + m[0] * o, P[i].y + m[1] * o, P[i].z + m[2] * o);
      }
    return h;
  }
  private readonly tipWas = new Vector3();
  /** What stood above the bucket that would not go in, at the last pose it was allowed (m^3). */
  private refusedWas = 0;
  private readonly tipNow = new Vector3();
  private readonly nv = new Vector3();
  /** The ground's height for the quick check (set by step from the world). */
  private groundAt: (x: number, z: number) => number = () => -Infinity;

  /** Empty the bucket at once (a reset). */
  empty(model?: Excavator30): void {
    this.fill = this.fillMass = this.pending = this.pendingMass = this.cutRate = this.refusedWas = 0;
    this.resetLoad();
    if (model) model.setLoad(0, SOILS[0].loose);
  }

  /**
   * The load against the bucket's motion (block E5): the apparent gravity in the bucket is gravity less the
   * load's own acceleration (the swing's pull round and its starting and stopping, the boom's lift and its
   * stops), and what is past what the heap holds against it runs off (bucketload.ts), onto whatever is under
   * that edge. Not while it is in the ground or being tipped out.
   */
  private carry(dt: number, model: Excavator30, soil: DigSoil | undefined, cut: number, depth: number): void {
    // The load's acceleration: from where the mouth was, the step before and the one before that, unless the
    // machine was moved from outside since (a reset; a test setting it).
    model.loadCentre(this.lp);
    if (this.lpOk && dt > 0) {
      this.lvel.subVectors(this.lp, this.lpWas).divideScalar(dt);
      if (this.lvOk && cut === 0 && !this.grounded) {
        // (Clamped: the cylinders' cushions and the oil's give take the edge off a jolt; in the ground, the
        // ground holds the load.)
        this.upv.subVectors(this.lvel, this.lvelWas).divideScalar(dt);
        const j = this.upv.length();
        if (j > LOAD_ACC_MAX) this.upv.multiplyScalar(LOAD_ACC_MAX / j);
        this.loadAcc.lerp(this.upv, 1 - Math.exp(-dt / LOAD_ACC_T));
      } else this.loadAcc.multiplyScalar(Math.exp(-dt / LOAD_ACC_T));
      this.lvelWas.copy(this.lvel);
      this.lvOk = true;
    } else this.loadAcc.multiplyScalar(Math.exp(-dt / LOAD_ACC_T));
    this.lpWas.copy(this.lp);
    this.lpOk = true;

    this.spillRate *= Math.exp(-dt * 4);
    this.spillQuiet += dt;
    const deliberate = this.controls.bucket < -0.2;
    if (this.fill > this.stuck + 0.003 && cut === 0 && !this.grounded && depth < -0.05 && !this.dumping) {
      const keep = this.keeps(model);
      if (this.fill > keep + 0.002) {
        const out = (this.fill - keep) * (1 - Math.exp(-dt / SPILL_T));
        const m = (this.fillMass * out) / this.fill;
        this.fill -= out;
        this.fillMass -= m;
        if (deliberate) {
          // Tipping it on purpose: it pours (into the truck, or where it is aimed).
          this.pending += out;
          this.pendingMass += m;
        } else {
          this.spillPend += out;
          this.spillPendMass += m;
          this.spilled += out;
          this.spillRate += (out / dt) * (1 - Math.exp(-dt * 4));
          this.spillQuiet = 0;
          this.edge(model, this.spillOver, this.spillAt);
        }
      }
    } else this.tilt = 0;
    if (this.spillPend > 0 && (this.spillPend >= 0.04 || this.spillQuiet > 0.15)) {
      soil?.pour(this.spillAt, this.spillPend, this.spillPendMass, this.fillSoil, true);
      this.spillPend = this.spillPendMass = 0;
    }
  }

  /** What the bucket keeps now of what is in it (m^3), against the apparent gravity; sets the tilt and the edge it would run over. */
  private keeps(model: Excavator30): number {
    const a = this.loadAcc;
    const u = this.upv.set(a.x, GRAV + a.y, a.z);
    const len = u.length();
    if (len < 1e-3 || u.y < 0) {
      this.tilt = 180;
      this.spillOver = 'lip';
      return this.stuck;
    }
    u.divideScalar(len);
    const M = model.bucket.matrixWorld;
    this.bx.set(1, 0, 0).transformDirection(M);
    this.by.set(0, 1, 0).transformDirection(M);
    this.bz.set(0, 0, 1).transformDirection(M);
    const mat = bucketMaterial(this.fillSoil);
    const hold = holdAngle(EX30_BUCKET_RATING, this.capFor(this.fillSoil), mat.hold);
    const k = bucketKeeps(EX30_BUCKET_SHAPE, EX30_BUCKET_RATING, [u.dot(this.bx), u.dot(this.by), u.dot(this.bz)], hold);
    this.tilt = (k.tilt * 180) / Math.PI;
    this.spillOver = k.over;
    this.sideSign = -Math.sign(u.dot(this.bx)) || 1;
    return Math.max(k.keep, this.stuck);
  }
  private sideSign = 1;

  /** The point of the edge it runs off over, in the world. */
  private edge(model: Excavator30, over: '' | 'lip' | 'back' | 'side', out: Vector3): Vector3 {
    const B = EX30_BUCKET_SHAPE;
    if (over === 'back') out.set(0, B.back[1], B.back[0]);
    else if (over === 'side') out.set((this.sideSign * B.width) / 2, (B.lip[1] + B.back[1]) / 2, (B.lip[0] + B.back[0]) / 2);
    else out.set(0, B.lip[1], B.lip[0]);
    return out.applyMatrix4(model.bucket.matrixWorld);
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
