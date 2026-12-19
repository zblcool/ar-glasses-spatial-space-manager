import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { boxesOverlap, IDLE, type Controls, type EngineState, type Obstacle, type World } from './vehicle';

/**
 * An articulated dump truck (ADT, a generic 40 t class): a front unit (engine,
 * cab, front axle) and a rear unit (dump body on a tandem bogie) joined by a
 * hitch that turns for steering and lets the two units roll apart, but not
 * pitch. Steering swings the front unit round the hitch (articulation), so
 * both axles roll without sliding sideways.
 *
 * Frames: each unit has its own, ground at y = 0, facing -Z, x to the right.
 * The front unit's origin is under the front axle; the rear unit's under the
 * middle of the bogie. Positive yaw turns left (as the dozer's).
 */
export const ADT = {
  /**
   * Front axle to the hitch, and the hitch to the bogie's middle (m): together the class's
   * front-to-mid axle 4.59 m plus half the bogie. Where the hitch sits between them (not
   * published) is set by the class's turning radius: 8.64 m to the outside of the front tyre
   * at full lock (reference.ts).
   */
  lf: 2.28,
  lr: 3.293,
  /** The two bogie axles either side of its middle (mid to rear axle 1.966 m). */
  bogie: 0.983,
  /** Wheel centres either side of the middle; tyre radius and width (29.5R25: about 1.86 m across). */
  track: 1.33,
  tyreR: 0.93,
  tyreW: 0.74,
  /** Most the hitch turns either way. */
  phiMax: (45 * Math.PI) / 180,
  /** Body hinge (rear unit frame: y, z) and how far the body tips. */
  hingeY: 1.72,
  hingeZ: 1.54,
  tipMax: (70 * Math.PI) / 180,
  /** Where the load's middle sits (rear unit frame z): where the loader tips its bucket. */
  loadZ: -0.45,
  /** Rated payload and the truck empty (t). */
  rated: 39,
  empty: 31,
  /** Footprints for collisions: each unit's box (centre z, half sizes). */
  frontBox: { cz: -0.57, hx: 1.72, hz: 2.85 },
  rearBox: { cz: -0.47, hx: 1.72, hz: 2.92 },
};

/** Body angle above which a load starts to slide out, and the body angle that counts as "up". */
export const SLIDE_TIP = (30 * Math.PI) / 180;
export const BODY_UP = (5 * Math.PI) / 180;
/** Top speeds (m/s): forward (6th), reverse, and with the body up. */
const V_FWD = 15;
const V_REV = 3.6;
const V_BODY_UP = 1.5;
/** Gear change speeds going up (m/s), 1st to 6th. */
const SHIFT = [0, 2.0, 3.8, 6.0, 8.6, 11.6, 15];
/** Engine: net power at the wheels (W), most pull (N), service brake (m/s^2). */
const POWER = 300e3;
const PULL = 85e3;
const BRAKE = 4;
/** Holding back when the accelerator is off (m/s^2): the engine alone, and the retarder on top (more going downhill). */
const ENGINE_BRAKE = 0.25;
const RETARD = 0.9;
const RETARD_DOWNHILL = 1.6;
const G = 9.81;
const STEER_RATE = 0.42;
const HOIST_UP = 0.105;
const HOIST_DOWN = 0.16;
/** The body's raise (loaded) and lower times (s), against the class (reference.ts, TRUCK_WORK_REF). */
export const HOIST_TIMES = { raiseTime: ADT.tipMax / HOIST_UP, lowerTime: ADT.tipMax / HOIST_DOWN };
/** Pitch and roll past which it won't go (rad); a drop this far below a wheel, this far ahead, stops it at the brink. */
const PITCH_MAX = (24 * Math.PI) / 180;
const ROLL_MAX = (24 * Math.PI) / 180;
const DROP_LOOK = 1.3;
const DROP_MAX = 1.2;
const CRANK_T = 1.6;
const CATCH_T = 1.2;
/**
 * How far each unit settles at the rated payload (m): the tyres flatten a little (the unit goes
 * down on them) and the suspension gives (the frame comes down over the wheels). Most of the load
 * is on the bogie. An estimate from the tyres' load and deflection, not a spec-sheet figure.
 */
export const SAG = { frontTyre: 0.012, front: 0.012, rearTyre: 0.035, rear: 0.03 };
/**
 * How far each unit leans out of a turn (rad per m/s^2 across), and the most it leans: the rear
 * unit more when loaded (its weight high in the body). About 5 degrees a g for the front.
 */
export const LEAN = { front: 0.009, rear: 0.006, rearLoaded: 0.005, max: 0.05 };
/**
 * Most a wheel moves in its frame either way (m): the front axle's stroke with its tyre's own give
 * (enough to take a berm's edge before the frame rolls onto it), a bogie beam's rock.
 */
const WHEEL_TRAVEL = { front: 0.2, bogie: 0.3 };
const STILL: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0, brake: 0 };

export type HaulBlocked = 'none' | 'hit' | 'edge' | 'slope';
/** Travel direction selected: reverse, neutral, forward. */
export type Direction = -1 | 0 | 1;

interface Pose {
  yF: number;
  yR: number;
  pitch: number;
  rollF: number;
  rollR: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class Hauler {
  /** Front axle (middle, on the ground) and heading of each unit. */
  x = 0;
  z = 0;
  yawF = 0;
  yawR = 0;
  /** Bogie middle. */
  rx = 0;
  rz = 0;
  /** Drawn heights (front axle, bogie), pitch (shared), each unit's roll. */
  y = 0;
  yR = 0;
  pitch = 0;
  rollF = 0;
  rollR = 0;
  /** Speed at the front axle (m/s, + forward). */
  v = 0;
  /** F / N / R. */
  dir: Direction = 0;
  /** The automatic gearbox's gear (1..6), the engine. */
  gear = 1;
  rpm = 0;
  engine: EngineState = 'off';
  engineT = 0;
  puff = 0;
  /** The driver has the controls (else parked: parking brake on). */
  engaged = false;
  /** Brake applied (0..1, for the display and the lamps). */
  brake = 0;
  /**
   * The retarder (R in the truck): with it on, lifting off the accelerator holds the truck back
   * (more going downhill), so a loaded truck comes down a ramp without riding the service brakes.
   * Off, only the engine holds it back. `retarding`: it is acting now.
   */
  retarder = false;
  retarding = false;
  /** Body angle (rad) and what is in it (t). */
  tip = 0;
  payload = 0;
  /** Tonnes that slid out of the body in the last step, and where they land (mine frame). */
  spilled = 0;
  readonly landing = new Vector3();
  shake = 0;
  blocked: HaulBlocked = 'none';
  /** Wheel turns (rad): front axle, bogie. */
  spinF = 0;
  spinR = 0;
  /** Acceleration along the road (m/s^2), for the cab's sway. */
  accel = 0;
  /** Acceleration across it (m/s^2, + toward the left: turning left going forward). */
  lateral = 0;
  /**
   * Each unit's settle under the load (m, eased: it squats as a pass lands and bobs back), and its
   * lean out of a turn (rad, + right side up). The frames carry both; the wheels stay on the ground.
   */
  sagF = 0;
  sagR = 0;
  leanF = 0;
  leanR = 0;
  /**
   * How far each wheel moves up (+) or down in its frame to stand on the ground under it (m): the
   * front axle's give, each side's bogie beam rocking over the bumps, the frames' settle and lean.
   * Front left, right; then the bogie's leading axle left, right and its trailing one left, right.
   */
  readonly wheels = [0, 0, 0, 0, 0, 0];
  /** Ground under each tyre where it stands (same order): the highest across its footprint. */
  readonly under = [0, 0, 0, 0, 0, 0];
  overheat = false;
  /** Hydraulic failure: the body cannot be raised (it can still be let down). */
  hydraulicFault = false;
  /** The service brakes fading (a fault): a third of their bite. */
  brakeFade = false;
  /** How wet the road is (0..1, rain): less grip to pull and to brake with. */
  wet = 0;
  readonly controls: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0, brake: 0 };
  /** Each unit's pose (its frame to the mine). */
  readonly front = new Matrix4();
  readonly rear = new Matrix4();

  private target: Pose = { yF: 0, yR: 0, pitch: 0, rollF: 0, rollR: 0 };
  private readonly fitOut: Pose = { yF: 0, yR: 0, pitch: 0, rollF: 0, rollR: 0 };
  private vyF = 0;
  private vyR = 0;
  private vrF = 0;
  private vrR = 0;
  private vsF = 0;
  private vsR = 0;
  private vlF = 0;
  private vlR = 0;
  private sway = 0;
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly p = new Vector3();
  private readonly one = new Vector3(1, 1, 1);

  /** Hitch angle: front unit turned left of the rear (+). */
  get phi(): number {
    return wrap(this.yawF - this.yawR);
  }

  /** Road speed (m/s, unsigned). */
  get speed(): number {
    return Math.abs(this.v);
  }

  get mass(): number {
    return (ADT.empty + this.payload) * 1000;
  }

  /** As the dash shows it: P parked, N, F1..F6, R1..R2. */
  get gearLabel(): string {
    if (!this.engaged) return 'P';
    if (this.dir === 0) return 'N';
    return `${this.dir > 0 ? 'F' : 'R'}${this.gear}`;
  }

  /** Put the truck down with its front axle at (x, z), facing yaw (the rear unit at yawR: straight by default). */
  place(x: number, z: number, yaw: number, w: World, yawR = yaw): void {
    this.x = x;
    this.z = z;
    this.yawF = yaw;
    this.yawR = yawR;
    this.bogieAt();
    const p = this.fit(x, z, yaw, yawR, w, this.target);
    this.y = p.yF;
    this.yR = p.yR;
    this.pitch = p.pitch;
    this.rollF = p.rollF;
    this.rollR = p.rollR;
    this.vyF = this.vyR = this.vrF = this.vrR = 0;
    this.v = 0;
    this.accel = this.sway = 0;
    this.lateral = this.leanF = this.leanR = this.vlF = this.vlR = this.vsF = this.vsR = 0;
    const f = this.loadShare();
    this.sagF = (SAG.frontTyre + SAG.front) * f;
    this.sagR = (SAG.rearTyre + SAG.rear) * f;
    this.blocked = 'none';
    this.updateMatrix();
  }

  startEngine(): boolean {
    if (this.engine !== 'off') return false;
    this.engine = 'cranking';
    this.engineT = 0;
    return true;
  }

  runEngine(): void {
    if (this.engine === 'running') return;
    this.engine = 'running';
    this.engineT = CATCH_T;
    this.rpm = IDLE;
  }

  stopEngine(): void {
    this.engine = 'off';
    this.engineT = 0;
  }

  /** Replay: put the truck where a record had it (front axle on the ground at y; lift = body, tilt = hitch). */
  setPose(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, tip: number, phi: number, speed: number, rpm: number): void {
    this.x = x;
    this.z = z;
    this.yawF = yaw;
    this.yawR = wrap(yaw - phi);
    this.bogieAt();
    this.y = y;
    this.yR = y - Math.sin(pitch) * (ADT.lf + ADT.lr);
    this.pitch = pitch;
    this.rollF = this.rollR = roll;
    this.tip = tip;
    this.v = speed;
    this.rpm = rpm;
    this.engine = rpm > 300 ? 'running' : 'off';
    this.spinF -= (speed / ADT.tyreR) / 30;
    this.spinR = this.spinF;
    this.sway = 0;
    this.updateMatrix();
  }

  /** Q / E: the direction selector one step toward reverse (-1) or forward (+1). Only when (nearly) stopped. */
  select(d: -1 | 1): boolean {
    const next = clamp(this.dir + d, -1, 1) as Direction;
    if (next === this.dir) return false;
    if (this.speed > 0.6 && next !== 0) return false;
    this.dir = next;
    return true;
  }

  /** The two units' boxes, for whatever else must keep clear of the truck. */
  boxes(out: Obstacle[], margin = 0): void {
    const f = ADT.frontBox;
    const r = ADT.rearBox;
    out.push({ x: this.x + Math.sin(this.yawF) * f.cz, z: this.z + Math.cos(this.yawF) * f.cz, hx: f.hx + margin, hz: f.hz + margin, yaw: this.yawF, y0: this.y - 1, y1: this.y + 4.2, name: 'articulated truck' });
    out.push({ x: this.rx + Math.sin(this.yawR) * r.cz, z: this.rz + Math.cos(this.yawR) * r.cz, hx: r.hx + margin, hz: r.hz + margin, yaw: this.yawR, y0: this.yR - 1, y1: this.yR + 4.2 + 3 * Math.sin(this.tip), name: 'articulated truck' });
  }

  /** How far a point is outside the truck (either unit's box); 0 inside. */
  gap(px: number, pz: number): number {
    const f = ADT.frontBox;
    const r = ADT.rearBox;
    return Math.min(
      boxGap(this.x + Math.sin(this.yawF) * f.cz, this.z + Math.cos(this.yawF) * f.cz, this.yawF, f.hx, f.hz, px, pz),
      boxGap(this.rx + Math.sin(this.yawR) * r.cz, this.rz + Math.cos(this.yawR) * r.cz, this.yawR, r.hx, r.hz, px, pz),
    );
  }

  step(dt: number, c: Controls, w: World): void {
    // The engine: nothing moves (no drive, no steering, no hoist) until it runs.
    this.engineT += dt;
    if (this.engine === 'cranking' && this.engineT >= CRANK_T) {
      this.engine = 'running';
      this.engineT = 0;
      this.puff = 1;
    }
    this.puff *= Math.exp(-dt * 1.6);
    const running = this.engine === 'running';
    if (!running || !this.engaged) c = STILL;
    Object.assign(this.controls, c);
    this.controls.brake = c.brake ?? 0;
    this.shake *= Math.exp(-dt * 5);

    // Body hoist: up slowly, down a little quicker; it stops at its ends.
    const was = this.tip;
    if (running && !this.hydraulicFault) this.tip = clamp(this.tip + (c.lift > 0 ? c.lift * HOIST_UP : c.lift * HOIST_DOWN) * dt, 0, ADT.tipMax);
    // No pressure: the lever only lets it down, slowly, under its own weight.
    else if (this.hydraulicFault && c.lift < 0) this.tip = Math.max(0, this.tip + c.lift * HOIST_DOWN * 0.5 * dt);
    const hoisting = Math.abs(this.tip - was) > 1e-6;

    // Drive: the accelerator (W) pulls in the selected direction; S is the service brake.
    const m = this.mass;
    const under = w.surface(this.x, this.z);
    const roll = 0.022 + 0.12 * under.drag + 0.4 * under.sink;
    const gas = Math.max(0, c.throttle);
    const pedal = Math.max(0, -c.throttle, c.brake ?? 0);
    const vmax = this.tip > BODY_UP ? V_BODY_UP : this.dir < 0 ? V_REV : V_FWD;
    let force = 0;
    if (running && this.dir !== 0 && gas > 0.02) {
      force = Math.min(PULL * gas, (POWER * gas) / Math.max(this.speed, 1));
      force = Math.min(force, 0.62 * under.traction * (1 - 0.4 * this.wet) * m * G) * (this.overheat ? 0.55 : 1);
      if (this.v * this.dir >= vmax) force = 0;
      force *= this.dir;
    }
    let a = force / m - G * Math.sin(this.pitch);
    // Resistance, brakes and the retarder all act against the way it is going.
    const coasting = running && this.dir !== 0 && gas < 0.02;
    const downhill = Math.sin(this.pitch) * Math.sign(this.v) < -0.02;
    this.retarding = coasting && this.retarder && this.speed > 0.5;
    const brakeK = (this.brakeFade ? 0.35 : 1) * (1 - 0.3 * this.wet);
    let resist = roll * G + pedal * BRAKE * brakeK + (coasting ? ENGINE_BRAKE : 0) + (this.retarding ? (downhill ? RETARD_DOWNHILL : RETARD) : 0);
    // Body up: the gearbox holds it to a crawl.
    if (this.speed > vmax + 0.2) resist += 2;
    const parked = !this.engaged || !running;
    if (parked) resist += 6;
    this.brake = parked ? 1 : pedal;
    const v0 = this.v;
    let v = this.v + a * dt;
    const dec = resist * dt;
    if (v > 0) v = Math.max(0, v - dec);
    else if (v < 0) v = Math.min(0, v + dec);
    // Brakes hold it still once stopped (hill hold), unless the accelerator is pressed.
    if (gas < 0.02 && Math.abs(v) < 0.2 && (Math.abs(G * Math.sin(this.pitch)) < 2.5 || pedal > 0.2 || parked)) v = 0;
    a = (v - v0) / dt;
    this.accel += (a - this.accel) * Math.min(1, dt * 6);

    // Steering: the hitch swings toward where the wheel is turned (hydraulics need the engine).
    const phi0 = this.phi;
    const phiT = -c.steer * ADT.phiMax;
    const rate = running ? STEER_RATE * (0.65 + 0.35 * Math.min(1, this.rpm / 1500)) : 0;
    const dphi = clamp(phiT - phi0, -rate * dt, rate * dt);

    // Both axles roll without sliding: the front unit's turn follows from the speed and the hitch.
    const ds = v * dt;
    const phiM = phi0 + dphi / 2;
    const dyawF = (ds * Math.sin(phiM) + ADT.lr * dphi) / (ADT.lf * Math.cos(phiM) + ADT.lr);
    const yawM = this.yawF + dyawF / 2;
    const nx = this.x - Math.sin(yawM) * ds;
    const nz = this.z - Math.cos(yawM) * ds;
    const nyawF = this.yawF + dyawF;
    const nyawR = nyawF - (phi0 + dphi);

    this.blocked = 'none';
    if (Math.abs(ds) > 1e-7 || Math.abs(dphi) > 1e-7) {
      const why = this.check(nx, nz, nyawF, nyawR, v, w);
      if (why === 'none') {
        const ox = this.rx;
        const oz = this.rz;
        this.x = nx;
        this.z = nz;
        this.yawF = wrap(nyawF);
        this.yawR = wrap(nyawR);
        this.bogieAt();
        const dr = Math.hypot(this.rx - ox, this.rz - oz) * Math.sign(v);
        this.spinF -= ds / ADT.tyreR;
        this.spinR -= dr / ADT.tyreR;
        this.target = this.fit(this.x, this.z, this.yawF, this.yawR, w, this.target);
        // Across the road: the speed times how fast the front unit turns.
        const lat = dt > 0 ? (v * dyawF) / dt : 0;
        this.lateral += (clamp(lat, -8, 8) - this.lateral) * Math.min(1, dt * 8);
      } else {
        this.blocked = why;
        if (why === 'hit' && Math.abs(v) > 0.6) this.shake = Math.min(1.5, this.shake + Math.abs(v) * 0.35);
        v = 0;
        this.accel = 0;
        this.lateral = 0;
      }
    } else this.lateral += (0 - this.lateral) * Math.min(1, dt * 8);
    this.v = v;

    // Gear (automatic) and engine speed.
    const sp = this.speed;
    let g = 1;
    while (g < 6 && sp > SHIFT[g]) g++;
    if (this.dir < 0) g = Math.min(g, 2);
    this.gear = g;
    const frac = clamp((sp - SHIFT[g - 1]) / (SHIFT[g] - SHIFT[g - 1]), 0, 1);
    let rpmT = IDLE;
    if (running && this.engaged && this.dir !== 0 && (gas > 0.02 || sp > 0.3)) rpmT = 1050 + 820 * frac + 260 * gas;
    if (running && hoisting && c.lift > 0) rpmT = Math.max(rpmT, 1550);
    if (this.overheat) rpmT = Math.min(rpmT, 1300);
    let rate2 = 2.8;
    if (this.engine === 'off') {
      rpmT = 0;
      rate2 = 1.8;
    } else if (this.engine === 'cranking') {
      rpmT = 180 + 30 * Math.sin(this.engineT * 2 * Math.PI * 1.4);
      rate2 = 6;
    } else if (this.engineT < CATCH_T) {
      rpmT = this.engineT < 0.35 ? 1150 : rpmT;
      rate2 = this.engineT < 0.35 ? 9 : 3;
    }
    this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-dt * rate2));

    // The load slides out once the body is steep enough, faster the steeper.
    this.spilled = 0;
    if (this.payload > 0 && this.tip > SLIDE_TIP) {
      const k = clamp((this.tip - SLIDE_TIP) / (0.42), 0, 1);
      let out = Math.min(this.payload, dt * 10 * k * (0.3 + 0.7 * Math.min(1, this.payload / 8)));
      this.payload -= out;
      if (this.payload < 0.05) {
        out += this.payload;
        this.payload = 0;
      }
      this.spilled = out;
      // It lands behind the tail, further back the steeper the body.
      const back = ADT.hingeZ + 1.2 + 1.4 * Math.cos(this.tip);
      this.landing.set(this.rx + Math.sin(this.yawR) * back, 0, this.rz + Math.cos(this.yawR) * back);
      this.landing.y = w.support(this.landing.x, this.landing.z);
    }

    this.settle(dt);
    this.updateMatrix();
  }

  /** Middle of the bogie from the front axle and the two headings. */
  private bogieAt(): void {
    const hx = this.x + Math.sin(this.yawF) * ADT.lf;
    const hz = this.z + Math.cos(this.yawF) * ADT.lf;
    this.rx = hx + Math.sin(this.yawR) * ADT.lr;
    this.rz = hz + Math.cos(this.yawR) * ADT.lr;
  }

  /** Ground under a tyre: the highest of a short stretch under it (a big tyre bridges small dips). */
  private tyre(w: World, x: number, z: number, yaw: number): number {
    const s = Math.sin(yaw) * 0.32;
    const c = Math.cos(yaw) * 0.32;
    return Math.max(w.support(x - s, z - c), w.support(x + s, z + c), w.support(x, z) + 0.02);
  }

  /** Where the truck sits over the ground with the front axle at (x, z). */
  private fit(x: number, z: number, yawF: number, yawR: number, w: World, out: Pose): Pose {
    const T = ADT.track;
    const rFx = Math.cos(yawF);
    const rFz = -Math.sin(yawF);
    const hFL = this.tyre(w, x - rFx * T, z - rFz * T, yawF);
    const hFR = this.tyre(w, x + rFx * T, z + rFz * T, yawF);
    const hx = x + Math.sin(yawF) * ADT.lf;
    const hz = z + Math.cos(yawF) * ADT.lf;
    const bx = hx + Math.sin(yawR) * ADT.lr;
    const bz = hz + Math.cos(yawR) * ADT.lr;
    const rRx = Math.cos(yawR);
    const rRz = -Math.sin(yawR);
    const ax = Math.sin(yawR) * ADT.bogie;
    const az = Math.cos(yawR) * ADT.bogie;
    let l = 0;
    let r = 0;
    const keep = out === this.target;
    if (keep) {
      this.under[0] = hFL;
      this.under[1] = hFR;
    }
    for (const k of [-1, 1]) {
      const hl = this.tyre(w, bx + ax * k - rRx * T, bz + az * k - rRz * T, yawR);
      const hr = this.tyre(w, bx + ax * k + rRx * T, bz + az * k + rRz * T, yawR);
      l += hl;
      r += hr;
      if (keep) {
        this.under[k < 0 ? 2 : 4] = hl;
        this.under[k < 0 ? 3 : 5] = hr;
      }
    }
    out.yF = (hFL + hFR) / 2;
    out.yR = (l + r) / 4;
    out.pitch = Math.asin(clamp((out.yF - out.yR) / (ADT.lf + ADT.lr), -0.8, 0.8));
    out.rollF = Math.atan2(hFR - hFL, 2 * T);
    out.rollR = Math.atan2((r - l) / 2, 2 * T);
    return out;
  }

  /** Can the truck be here? Obstacles, too steep, a drop ahead of the leading wheels, out of the pit. */
  private check(x: number, z: number, yawF: number, yawR: number, v: number, w: World): HaulBlocked {
    if (!w.inBounds(x, z)) return 'edge';
    const p = this.fit(x, z, yawF, yawR, w, this.fitOut);
    const cur = this.target;
    if (Math.abs(p.pitch) > PITCH_MAX && Math.abs(p.pitch) > Math.abs(cur.pitch) + 1e-4) return 'slope';
    if (Math.abs(p.rollF) > ROLL_MAX && Math.abs(p.rollF) > Math.abs(cur.rollF) + 1e-4) return 'slope';
    if (Math.abs(p.rollR) > ROLL_MAX && Math.abs(p.rollR) > Math.abs(cur.rollR) + 1e-4) return 'slope';
    // A drop just ahead of the leading tyres (the front ones going forward, the bogie's rear ones in reverse).
    if (Math.abs(v) > 1e-4) {
      const fwd = v > 0;
      const yaw = fwd ? yawF : yawR;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      let cx: number;
      let cz: number;
      if (fwd) {
        cx = x;
        cz = z;
      } else {
        const hx = x + Math.sin(yawF) * ADT.lf;
        const hz = z + Math.cos(yawF) * ADT.lf;
        cx = hx + Math.sin(yawR) * (ADT.lr + ADT.bogie);
        cz = hz + Math.cos(yawR) * (ADT.lr + ADT.bogie);
      }
      const dir = fwd ? 1 : -1;
      for (const s of [-1, 1]) {
        const wx = cx + rx * s * ADT.track;
        const wz = cz + rz * s * ADT.track;
        const here = w.support(wx, wz);
        const ahead = w.support(wx + fx * dir * DROP_LOOK, wz + fz * dir * DROP_LOOK);
        if (here - ahead > DROP_MAX) return 'edge';
      }
    }
    // Obstacles: either unit's box against each.
    const f = ADT.frontBox;
    const r = ADT.rearBox;
    const fcx = x + Math.sin(yawF) * f.cz;
    const fcz = z + Math.cos(yawF) * f.cz;
    const hx = x + Math.sin(yawF) * ADT.lf;
    const hz = z + Math.cos(yawF) * ADT.lf;
    const bx = hx + Math.sin(yawR) * ADT.lr;
    const bz = hz + Math.cos(yawR) * ADT.lr;
    const rcx = bx + Math.sin(yawR) * r.cz;
    const rcz = bz + Math.cos(yawR) * r.cz;
    for (const o of w.obstacles) {
      if (o.y1 < p.yF - 0.5 && o.y1 < p.yR - 0.5) continue;
      if (o.y0 > Math.max(p.yF, p.yR) + 4.2) continue;
      if (hitsBox(fcx, fcz, yawF, f.hx, f.hz, o) || hitsBox(rcx, rcz, yawR, r.hx, r.hz, o)) {
        // Already touching it (set down there): let it drive away, not further in.
        const ox = o.x - (x + bx) / 2;
        const oz = o.z - (z + bz) / 2;
        const curX = (this.x + this.rx) / 2;
        const curZ = (this.z + this.rz) / 2;
        const before = Math.hypot(o.x - curX, o.z - curZ);
        if (Math.hypot(ox, oz) < before - 1e-4) return 'hit';
      }
    }
    return 'none';
  }

  /** The drawn pose eases to the ground's (springy tyres, a stiff bogie). */
  private settle(dt: number): void {
    const t = this.target;
    const spring = (cur: number, to: number, vel: number, w: number): [number, number] => {
      const k = w * w;
      const d = 2 * w;
      const a = k * (to - cur) - d * vel;
      vel += a * dt;
      return [cur + vel * dt, vel];
    };
    [this.y, this.vyF] = spring(this.y, t.yF, this.vyF, 13);
    [this.yR, this.vyR] = spring(this.yR, t.yR, this.vyR, 15);
    [this.rollF, this.vrF] = spring(this.rollF, t.rollF, this.vrF, 10);
    [this.rollR, this.vrR] = spring(this.rollR, t.rollR, this.vrR, 12);
    // Under the load: a soft, lightly damped bob (each bucket pass lands with a squat).
    const f = this.loadShare();
    const bob = (cur: number, to: number, vel: number, w: number, z: number): [number, number] => {
      vel += (w * w * (to - cur) - 2 * z * w * vel) * dt;
      return [cur + vel * dt, vel];
    };
    [this.sagF, this.vsF] = bob(this.sagF, (SAG.frontTyre + SAG.front) * f, this.vsF, 9, 0.3);
    [this.sagR, this.vsR] = bob(this.sagR, (SAG.rearTyre + SAG.rear) * f, this.vsR, 8, 0.3);
    // Out of a turn: the right side goes down turning left.
    const leanF = clamp(-this.lateral * LEAN.front, -LEAN.max, LEAN.max);
    const leanR = clamp(-this.lateral * (LEAN.rear + LEAN.rearLoaded * f), -LEAN.max, LEAN.max);
    [this.leanF, this.vlF] = bob(this.leanF, leanF, this.vlF, 6, 0.55);
    [this.leanR, this.vlR] = bob(this.leanR, leanR, this.vlR, 5, 0.55);
    this.pitch = Math.asin(clamp((this.y - this.sagF - this.yR + this.sagR) / (ADT.lf + ADT.lr), -0.8, 0.8));
    // The cab nods on its suspension: down braking, up pulling away.
    const want = clamp(this.accel * 0.006, -0.03, 0.03);
    this.sway += (want - this.sway) * Math.min(1, dt * 5);
  }

  private updateMatrix(): void {
    this.q.setFromEuler(this.e.set(this.pitch + this.sway, this.yawF, this.rollF + this.leanF, 'YXZ'));
    this.front.compose(this.p.set(this.x, this.y - this.sagF, this.z), this.q, this.one);
    this.q.setFromEuler(this.e.set(this.pitch, this.yawR, this.rollR + this.leanR, 'YXZ'));
    this.rear.compose(this.p.set(this.rx, this.yR - this.sagR, this.rz), this.q, this.one);
    // Each wheel onto the ground under it, less its tyre's flattening under the load.
    const T = ADT.track;
    const flatF = this.sagF - this.suspF;
    const flatR = this.sagR - this.suspR;
    const at = (m: Matrix4, x: number, z: number, i: number, flat: number, max: number): void => {
      const e = m.elements;
      const y = e[1] * x + e[5] * ADT.tyreR + e[9] * z + e[13];
      this.wheels[i] = clamp(this.under[i] - flat - y + ADT.tyreR, -max, max);
    };
    at(this.front, -T, 0, 0, flatF, WHEEL_TRAVEL.front);
    at(this.front, T, 0, 1, flatF, WHEEL_TRAVEL.front);
    at(this.rear, -T, -ADT.bogie, 2, flatR, WHEEL_TRAVEL.bogie);
    at(this.rear, T, -ADT.bogie, 3, flatR, WHEEL_TRAVEL.bogie);
    at(this.rear, -T, ADT.bogie, 4, flatR, WHEEL_TRAVEL.bogie);
    at(this.rear, T, ADT.bogie, 5, flatR, WHEEL_TRAVEL.bogie);
  }

  /** The payload as a share of the rated (0 empty, 1 rated, a little over when overloaded). */
  private loadShare(): number {
    return clamp(this.payload / ADT.rated, 0, 1.3);
  }

  /**
   * How far a frame comes down over its wheels (m): the suspension's share of the settle. The tyres'
   * share takes the wheels down with it (their contact patch flattens into the ground).
   */
  get suspF(): number {
    return (this.sagF * SAG.front) / (SAG.frontTyre + SAG.front);
  }

  get suspR(): number {
    return (this.sagR * SAG.rear) / (SAG.rearTyre + SAG.rear);
  }
}

/** Distance from a point to a box (centre, yaw, half sizes); 0 inside. */
function boxGap(cx: number, cz: number, yaw: number, hx: number, hz: number, px: number, pz: number): number {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const dx = px - cx;
  const dz = pz - cz;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.hypot(Math.max(0, Math.abs(lx) - hx), Math.max(0, Math.abs(lz) - hz));
}

/** Does a box (centre, yaw, half sizes) overlap an obstacle (circle or box)? */
export function hitsBox(cx: number, cz: number, yaw: number, hx: number, hz: number, o: Obstacle): boolean {
  const dx = o.x - cx;
  const dz = o.z - cz;
  const reach = Math.hypot(hx, hz) + (o.r ?? Math.hypot(o.hx ?? 0, o.hz ?? 0));
  if (dx * dx + dz * dz > reach * reach) return false;
  if (o.r !== undefined) {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const qx = lx - clamp(lx, -hx, hx);
    const qz = lz - clamp(lz, -hz, hz);
    return qx * qx + qz * qz < o.r * o.r;
  }
  return boxesOverlap(dx, dz, yaw, hx, hz, o.yaw ?? 0, o.hx ?? 0, o.hz ?? 0);
}
