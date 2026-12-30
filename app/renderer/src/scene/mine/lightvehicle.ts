import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, DoubleSide } from 'three';
import type { Hazard } from './guidance';
import { footprintDistance, sideOf, type Obstacle } from './vehicle';
import { sunMapped } from './materials';
import type { DozerPose, ScriptPath } from './workers';

/**
 * Light vehicles: the site's pickups (a supervisor, a fitter, the surveyor) that share the
 * ground with the machines. The instructor (or a scenario) sends one in on a script round
 * the machine where it is now: across the path ahead, head-on along it, or into the blind
 * spot behind. They drive at a site pace, give way to the machine (they stop rather than
 * drive into it), wait a while where the script says, and go. The machine can still run
 * into one: they are obstacles, so the knock is a collision on the assessed run.
 *
 * Each carries a buggy whip (the tall flag that shows over a haul truck's bonnet) and an
 * amber beacon, as mine light vehicles do.
 */
export type VehicleScript = 'cross' | 'oncoming' | 'behind';

export const VEHICLE_SCRIPTS: Record<VehicleScript, string> = {
  cross: 'Across the path ahead',
  oncoming: 'Head-on along the path',
  behind: 'Into the blind spot behind',
};

/** Half sizes of the pickup (m): width, length; its height. */
const HX = 1.0;
const HZ = 2.7;
const H = 1.9;
const CRUISE = 6;
/** It stops when the machine is this close ahead of its bonnet (m). */
const GIVE_WAY = 5;

const paint = sunMapped(new MeshStandardMaterial({ color: '#eef0f0', roughness: 0.45, metalness: 0.2 }));
const glass = new MeshStandardMaterial({ color: '#1c2430', roughness: 0.15, metalness: 0.6 });
const tyre = sunMapped(new MeshStandardMaterial({ color: '#191919', roughness: 0.9 }));
const bar = new MeshStandardMaterial({ color: '#3a3d40', roughness: 0.6, metalness: 0.5 });
const amber = new MeshStandardMaterial({ color: '#ffae22', emissive: '#ff9500', emissiveIntensity: 1.4, roughness: 0.3 });
const flagMat = new MeshStandardMaterial({ color: '#ff5a00', emissive: '#ff4000', emissiveIntensity: 0.5, roughness: 0.7, side: DoubleSide });
const stripe = new MeshStandardMaterial({ color: '#ffd400', emissive: '#c8a000', emissiveIntensity: 0.3, roughness: 0.4 });

/** The way a script takes round the machine where it is now. */
export function vehiclePath(script: VehicleScript, d: DozerPose, height: (x: number, z: number) => number): ScriptPath {
  const fx = -Math.sin(d.yaw);
  const fz = -Math.cos(d.yaw);
  const rx = Math.cos(d.yaw);
  const rz = -Math.sin(d.yaw);
  const k = d.length ?? 1;
  const at = (f: number, r: number, pause = 0): [number, number, number] => [d.x + fx * f * k + rx * r, d.z + fz * f * k + rz * r, pause];
  // Across the path 22 m ahead, left to right, without stopping.
  let path = [at(22, -60), at(22, -12), at(22, 12), at(22, 60)];
  // Head-on along the machine's path; stops 20 m off for the operator to see it, then pulls round to the right.
  if (script === 'oncoming') path = [at(80, 1.5), at(20, 1.5, 8), at(14, 10), at(-10, 12), at(-60, 12)];
  // Up from behind on the left into the blind spot, parks there a while, then leaves the way it came.
  else if (script === 'behind') path = [at(-60, -6), at(-14, -2.5), at(-10, 0, 25), at(-16, -12), at(-60, -14)];
  // Keep to the machine's level: each point is walked out from the machine and stops short
  // of where the ground leaves the machine's level (a crest, a bench face up or down).
  const y0 = height(d.x, d.z);
  return path.map(([x, z, pause]) => {
    const len = Math.hypot(x - d.x, z - d.z);
    let f = 0;
    for (let r = 1; r <= len; r += 1) {
      const g = r / len;
      if (Math.abs(height(d.x + (x - d.x) * g, d.z + (z - d.z) * g) - y0) > 2) break;
      f = g;
    }
    if (len >= 1 && f > (len - 1) / len) f = 1;
    // Short of the edge by a pickup's length, never inside the machine.
    const r = Math.max(Math.min(len, 9), f * len - 4);
    const g = len > 0 ? Math.min(1, r / len) : 0;
    return [d.x + (x - d.x) * g, d.z + (z - d.z) * g, pause];
  });
}

export class LightVehicle {
  readonly group = new Group();
  x = 0;
  z = 0;
  y = 0;
  yaw = 0;
  speed = 0;
  state: 'drive' | 'wait' | 'yield' | 'gone' = 'drive';
  readonly name: string;
  private path: ScriptPath = [];
  private i = 0;
  private wait = 0;
  private readonly beacon: Mesh;
  private readonly flag: Mesh;
  private readonly wheels: Object3D[] = [];
  private t = 0;
  /** How long it has been held up by the machine (s). */
  private held = 0;

  constructor(
    readonly script: VehicleScript,
    readonly id: number,
  ) {
    this.name = `Light vehicle ${id}`;
    const g = new Group();
    const box = (w: number, h: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number) => {
      const b = new Mesh(new BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      g.add(b);
      return b;
    };
    // Front is −Z, like the machines. Chassis and bonnet, the cab, the tray behind.
    box(2.0, 0.55, 5.3, paint, 0, 0.75, 0);
    box(1.96, 0.35, 1.5, paint, 0, 1.15, -1.85);
    box(1.94, 0.8, 1.9, paint, 0, 1.4, -0.35);
    box(1.8, 0.55, 0.05, glass, 0, 1.5, -1.31).rotation.x = -0.35;
    box(1.95, 0.5, 1.7, glass, 0, 1.5, -0.35).scale.set(1.01, 1, 0.9);
    box(1.98, 0.08, 5.32, stripe, 0, 0.92, 0);
    box(2.0, 0.42, 0.06, paint, 0, 1.24, 0.62);
    box(0.06, 0.42, 2.0, paint, -0.97, 1.24, 1.62);
    box(0.06, 0.42, 2.0, paint, 0.97, 1.24, 1.62);
    box(2.0, 0.42, 0.06, paint, 0, 1.24, 2.62);
    box(2.1, 0.16, 0.2, bar, 0, 0.62, -2.72);
    // The beacon on a bar over the cab, and the buggy whip at the tray's corner.
    box(1.4, 0.06, 0.12, bar, 0, 1.84, -0.4);
    this.beacon = new Mesh(new CylinderGeometry(0.1, 0.12, 0.16, 12), amber);
    this.beacon.position.set(0, 1.95, -0.4);
    g.add(this.beacon);
    const pole = new Mesh(new CylinderGeometry(0.02, 0.025, 3.4, 6), bar);
    pole.position.set(0.88, 2.9, 2.5);
    g.add(pole);
    this.flag = new Mesh(new PlaneGeometry(0.55, 0.38), flagMat);
    this.flag.position.set(0.88 + 0.28, 4.4, 2.5);
    this.flag.rotation.y = Math.PI / 2;
    g.add(this.flag);
    for (const [sx, sz] of [[-1, -1.7], [1, -1.7], [-1, 1.65], [1, 1.65]] as const) {
      const w = new Mesh(new CylinderGeometry(0.4, 0.4, 0.3, 16), tyre);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx * 0.92, 0.4, sz);
      g.add(w);
      this.wheels.push(w);
    }
    g.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    this.group.add(g);
    this.group.name = this.name;
  }

  /** Lay out the script round the machine where it is now. */
  plan(d: DozerPose, height: (x: number, z: number) => number): void {
    this.path = vehiclePath(this.script, d, height);
    const p = this.path[0];
    const q = this.path[1];
    this.x = p[0];
    this.z = p[1];
    this.yaw = Math.atan2(-(q[0] - p[0]), -(q[1] - p[1]));
    this.i = 1;
    this.y = height(this.x, this.z);
    this.state = 'drive';
    this.speed = 0;
    this.wait = 0;
    this.place();
  }

  update(dt: number, d: DozerPose, height: (x: number, z: number) => number): void {
    this.t += dt;
    if (this.state === 'gone') return;
    this.beacon.visible = Math.sin(this.t * 9) > -0.2;
    this.flag.rotation.x = Math.sin(this.t * 5.3) * 0.15;
    if (this.wait > 0) {
      this.wait -= dt;
      this.speed = 0;
      this.state = 'wait';
      this.place();
      return;
    }
    if (this.i >= this.path.length) {
      this.state = 'gone';
      this.place();
      return;
    }
    const [tx, tz, pause] = this.path[this.i];
    const dx = tx - this.x;
    const dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    // Give way: the machine just ahead of the bonnet (or across the way it is turning).
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const nose = (k: number) => (d.gap ? d.gap(this.x + fx * k, this.z + fz * k) : footprintDistance(d.x, d.z, d.yaw, this.x + fx * k, this.z + fz * k));
    const blocked = nose(HZ + 1) < GIVE_WAY || nose(HZ + 5) < GIVE_WAY;
    // Held up a while: wait here if this is where it meant to stop, else give that point up.
    this.held = blocked && this.speed < 0.2 ? this.held + dt : 0;
    if (this.held > (pause > 0 ? 2 : 8)) {
      this.held = 0;
      this.wait = pause;
      this.i++;
      this.place();
      return;
    }
    const slow = pause > 0 || this.i === this.path.length - 1 ? Math.min(1, dist / 12) : 1;
    const want = blocked ? 0 : Math.max(1.2, CRUISE * slow);
    this.speed += Math.max(-4 * dt, Math.min(2 * dt, want - this.speed));
    this.state = blocked && this.speed < 0.2 ? 'yield' : 'drive';
    const v = this.speed * dt;
    if (dist <= Math.max(v, 0.3)) {
      this.x = tx;
      this.z = tz;
      this.wait = pause;
      this.i++;
    } else if (v > 0) {
      const wantYaw = Math.atan2(-dx, -dz);
      let dy = wantYaw - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += Math.max(-0.6 * dt * Math.max(1, this.speed), Math.min(0.6 * dt * Math.max(1, this.speed), dy));
      this.x += -Math.sin(this.yaw) * v;
      this.z += -Math.cos(this.yaw) * v;
      for (const w of this.wheels) w.rotation.x -= v / 0.4;
    }
    this.y = height(this.x, this.z);
    this.place();
  }

  /** The pickup as an obstacle (an oriented box). */
  obstacle(): Obstacle {
    return { x: this.x, z: this.z, hx: HX, hz: HZ, yaw: this.yaw, y0: this.y, y1: this.y + H, name: this.name };
  }

  private place(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.yaw;
    this.group.visible = this.state !== 'gone';
  }
}

/** The light vehicles on the ground round the machine. */
export class LightVehicles {
  readonly group = new Group();
  readonly list: LightVehicle[] = [];
  private nextId = 1;
  private readonly hz: Hazard[] = [];

  constructor() {
    this.group.name = 'light vehicles';
  }

  spawn(script: VehicleScript, d: DozerPose, height: (x: number, z: number) => number): LightVehicle {
    const v = new LightVehicle(script, this.nextId++);
    v.plan(d, height);
    this.list.push(v);
    this.group.add(v.group);
    return v;
  }

  clear(): void {
    for (const v of this.list) this.group.remove(v.group);
    this.list.length = 0;
  }

  update(dt: number, d: DozerPose, height: (x: number, z: number) => number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const v = this.list[k];
      v.update(dt, d, height);
      if (v.state === 'gone') {
        this.group.remove(v.group);
        this.list.splice(k, 1);
      }
    }
  }

  obstacles(into: Obstacle[]): void {
    for (const v of this.list) into.push(v.obstacle());
  }

  /** How near the nearest one is to the machine's footprint (m). */
  nearest(d: DozerPose): number {
    let best = Infinity;
    for (const v of this.list) best = Math.min(best, this.gap(d, v));
    return best;
  }

  /** Rings and labels for the AR guidance (with the proximity system on). */
  hazards(d: DozerPose): Hazard[] {
    const out = this.hz;
    out.length = 0;
    for (const v of this.list) {
      const gap = this.gap(d, v);
      if (gap > 40) continue;
      out.push({ x: v.x, y: v.y, z: v.z, r: 3, level: gap < 8 ? 2 : gap < 15 ? 1 : 0, label: `VEHICLE ${gap.toFixed(0)} m · ${sideOf(d.x, d.z, d.yaw, v.x, v.z).toUpperCase()}` });
    }
    return out;
  }

  /** Gap between the machine's footprint and the pickup's nearest corner or middle. */
  private gap(d: DozerPose, v: LightVehicle): number {
    const f = (px: number, pz: number) => (d.gap ? d.gap(px, pz) : footprintDistance(d.x, d.z, d.yaw, px, pz));
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const rx = Math.cos(v.yaw);
    const rz = -Math.sin(v.yaw);
    let best = f(v.x, v.z);
    for (const [a, b] of [[HZ, HX], [HZ, -HX], [-HZ, HX], [-HZ, -HX]]) best = Math.min(best, f(v.x + fx * a + rx * b, v.z + fz * a + rz * b));
    return Math.max(0, best);
  }
}
