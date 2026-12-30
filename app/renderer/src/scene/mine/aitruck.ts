import { buildAdt, type AdtModel, type TruckState } from './adt';
import { ADT, Hauler } from './hauler';
import type { Kit } from './materials';
import type { MachineSound } from './traffic';
import type { Controls, World } from './vehicle';

/** A way to drive (mine frame x, z). */
export type Path = Array<[number, number]>;

/** Following a path: where along it (segment; -1: from the one nearest the truck), and which way (in reverse the bogie's rear axle leads). */
export interface Pursuit {
  path: Path;
  i: number;
  reverse: boolean;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The bogie's rear axle: the point that leads in reverse, and the one stopped against a berm. */
export function rearAxle(k: Hauler, out = { x: 0, z: 0 }): { x: number; z: number } {
  out.x = k.rx + Math.sin(k.yawR) * ADT.bogie;
  out.z = k.rz + Math.cos(k.yawR) * ADT.bogie;
  return out;
}

/**
 * Pure pursuit for the articulated truck. Forward, the front axle follows the
 * path; in reverse the rear axle does (a centre-articulated machine steers the
 * same either way: the hitch angle bends both units, so backing is the front's
 * mirror image). Returns the wheel (-1..1, + right) and the metres left to the
 * path's end (negative past it). The AI truck drives with it, and so does the
 * test autopilot.
 */
export function pursue(k: Hauler, p: Pursuit, look = 5): { steer: number; remain: number } {
  const lead = p.reverse ? rearAxle(k) : { x: k.x, z: k.z };
  const pts = p.path;
  // Joining the path part way along: from the segment nearest the lead.
  if (p.i < 0) {
    let best = Infinity;
    p.i = 0;
    for (let j = 0; j < pts.length - 1; j++) {
      const [ax, az] = pts[j];
      const sx = pts[j + 1][0] - ax;
      const sz = pts[j + 1][1] - az;
      const u = clamp(((lead.x - ax) * sx + (lead.z - az) * sz) / Math.max(1e-6, sx * sx + sz * sz), 0, 1);
      const d = Math.hypot(lead.x - ax - sx * u, lead.z - az - sz * u);
      if (d <= best) {
        best = d;
        p.i = j;
      }
    }
  }
  // On to the next segment once past the end of this one.
  while (p.i < pts.length - 2) {
    const [ax, az] = pts[p.i];
    const [bx, bz] = pts[p.i + 1];
    const sx = bx - ax;
    const sz = bz - az;
    if ((lead.x - ax) * sx + (lead.z - az) * sz < sx * sx + sz * sz) break;
    p.i++;
  }
  const [ax, az] = pts[p.i];
  const [bx, bz] = pts[p.i + 1];
  const L = Math.hypot(bx - ax, bz - az) || 1e-6;
  const ux = (bx - ax) / L;
  const uz = (bz - az) / L;
  const u = (lead.x - ax) * ux + (lead.z - az) * uz;
  let remain = L - u;
  for (let j = p.i + 1; j < pts.length - 1; j++) remain += Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]);
  // The point `look` metres on from the lead's projection (past the end: on along the last segment).
  let need = look;
  let j = p.i;
  let s = Math.max(0, u);
  let tx = ax + ux * s;
  let tz = az + uz * s;
  for (;;) {
    const [cx, cz] = pts[j];
    const [dx, dz] = pts[j + 1];
    const len = Math.hypot(dx - cx, dz - cz) || 1e-6;
    const left = len - s;
    if (need <= left || j >= pts.length - 2) {
      tx = cx + ((dx - cx) / len) * (s + need);
      tz = cz + ((dz - cz) / len) * (s + need);
      break;
    }
    need -= Math.max(0, left);
    j++;
    s = 0;
  }
  // Steer for the arc through the target: its curvature, then the hitch angle that turns that tight.
  const moving = p.reverse ? k.yawR + Math.PI : k.yawF;
  const want = Math.atan2(-(tx - lead.x), -(tz - lead.z));
  const alpha = wrap(want - moving);
  const d = Math.max(1, Math.hypot(tx - lead.x, tz - lead.z));
  const kappa = (2 * Math.sin(alpha)) / d;
  let phi = Math.atan(kappa * (ADT.lf + ADT.lr));
  if (p.reverse) phi = -phi;
  return { steer: clamp(-phi / ADT.phiMax, -1, 1), remain };
}

export type AiState = 'off' | 'loading' | 'leaving' | 'backing' | 'tipping' | 'parked' | 'coming' | 'waiting' | 'spotting';

/**
 * Another articulated truck working the same loader (fleet number 21): it
 * follows paths the haul drill gives it, stops for whatever is in its way, tips
 * its load, parks. Seen from outside only (no cab interior, no screens).
 */
export class AiHauler {
  readonly k = new Hauler();
  readonly model: AdtModel;
  state: AiState = 'off';
  /** At the end of the path given, stopped. */
  arrived = true;
  /** Seconds in this state. */
  stateT = 0;
  private pur: Pursuit | null = null;
  private vmax = 3.5;
  private look = 4;
  private readonly c: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0, brake: 1 };
  private readonly st: TruckState = {
    phi: 0,
    spinF: 0,
    spinR: 0,
    tip: 0,
    payload: 0,
    steer: 0,
    lift: 0,
    dir: 1,
    rpm: 800,
    gear: 'F1',
    speed: 0,
    limit: 10,
    brake: 0,
    retarder: true,
    retarding: false,
    wheels: [0, 0, 0, 0, 0, 0],
    leanF: 0,
    leanR: 0,
    pitch: 0,
    roll: 0,
    heading: 0,
    engine: 'running',
    mode: 'AUTO',
    passes: 0,
    lastPass: 0,
    band: [35, 41],
    status: '',
    faults: [],
  };

  constructor(kit: Kit, readonly fleet = '21') {
    this.model = buildAdt(kit, fleet, false);
    this.model.group.name = `ai-truck-${fleet}`;
    this.model.group.visible = false;
    this.k.runEngine();
    this.k.engaged = true;
    this.k.dir = 1;
    this.k.retarder = true;
  }

  get active(): boolean {
    return this.state !== 'off';
  }

  set(state: AiState): void {
    this.state = state;
    this.stateT = 0;
  }

  place(x: number, z: number, yaw: number, w: World): void {
    this.k.place(x, z, yaw, w);
    this.k.tip = 0;
    this.pur = null;
    this.arrived = true;
    this.model.group.visible = true;
  }

  /** Drive along a path (forward: the front axle to its end; reverse: the rear axle), at up to vmax (m/s), looking `look` m on (and more with speed). */
  go(path: Path, reverse: boolean, vmax = 3.5, look = 4): void {
    this.pur = { path, i: -1, reverse };
    this.vmax = vmax;
    this.look = look;
    this.arrived = false;
    this.k.dir = reverse ? -1 : 1;
  }

  hide(): void {
    this.state = 'off';
    this.pur = null;
    this.arrived = true;
    this.model.group.visible = false;
  }

  /** One frame: `hold` stops it where it is; `lift` works the body (+ up, - down). */
  update(t: number, dt: number, w: World, hold: boolean, lift = 0): void {
    if (!this.active) return;
    this.stateT += dt;
    const k = this.k;
    const c = this.c;
    c.throttle = 0;
    c.steer = 0;
    c.brake = 1;
    c.lift = lift;
    if (this.pur && !this.arrived) {
      const r = pursue(k, this.pur, this.look + Math.abs(k.v) * 0.8);
      c.steer = r.steer;
      // Ease down to the end of the path; stop for anything in the way.
      let vT = Math.min(this.vmax, Math.sqrt(2 * 0.7 * Math.max(0, r.remain - 0.15)));
      if (hold) vT = 0;
      const v = Math.abs(k.v);
      c.brake = 0;
      if (v < vT - 0.1) c.throttle = Math.min(1, 0.3 + (vT - v) * 0.6);
      else if (v > vT + 0.15) c.brake = Math.min(1, 0.25 + (v - vT) * 0.9);
      if (r.remain < 0.2) {
        c.throttle = 0;
        c.brake = 1;
        if (v < 0.05) this.arrived = true;
      }
    }
    const n = Math.max(1, Math.ceil(dt * 30 - 1e-6));
    for (let i = 0; i < n; i++) k.step(dt / n, c, w);
    const s = this.st;
    s.phi = k.phi;
    s.spinF = k.spinF;
    s.spinR = k.spinR;
    s.tip = k.tip;
    s.payload = k.payload;
    s.steer = c.steer;
    s.lift = c.lift;
    s.dir = k.dir;
    s.rpm = k.rpm;
    s.speed = Math.abs(k.v) * 3.6;
    s.brake = k.brake;
    s.wheels = k.wheels;
    s.leanF = k.leanF;
    s.leanR = k.leanR;
    s.pitch = k.pitch;
    s.roll = k.rollR;
    this.model.update(t, dt, s, k.front, k.rear);
  }

  /** Where the boxes are: for the machine driven to keep out of. */
  boxes(out: import('./vehicle').Obstacle[]): void {
    if (this.active) this.k.boxes(out);
  }

  /** Its engine, as heard. */
  sound(out: MachineSound): void {
    const k = this.k;
    out.on = this.active;
    out.x = k.x + Math.sin(k.yawF) * 1.2;
    out.y = k.y + 1.8;
    out.z = k.z + Math.cos(k.yawF) * 1.2;
    out.rpm = k.rpm;
    out.load = Math.min(1, Math.max(0, this.c.throttle) + (this.c.lift > 0 ? 0.5 : 0));
    out.speed = Math.abs(k.v);
  }
}
