import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, SphereGeometry } from 'three';
import type { Hazard } from './guidance';
import { footprintDistance, sideOf, type Obstacle } from './vehicle';

/**
 * People on foot: the workers a dozer operator must never lose track of. Each
 * walks a short script relative to where the dozer was when it started (into
 * a blind spot behind or beside it, across its path), stops a while, and goes.
 *
 * They hear the horn: anyone within earshot looks up and walks clear of the
 * machine. If the dozer touches one, that is the incident the whole training
 * is about: they fall, and the run records it.
 *
 * They are ordinary scene objects (layer 0), so the 360 cameras see them.
 */

export type WorkerScript = 'rear' | 'left' | 'right' | 'front' | 'path';

/** The dozer, as the workers see it. */
export interface DozerPose {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  /** How far a point is outside the machine (the dozer's footprint if not given). */
  gap?: (px: number, pz: number) => number;
  /** How much longer the machine is than the dozer (the scripts stretch fore and aft). */
  length?: number;
}

/** Something that happened to a worker this frame. */
export interface WorkerEvent {
  kind: 'struck' | 'near' | 'cleared';
  worker: Worker;
  /** Distance from the dozer's footprint (m). */
  gap: number;
}

const WALK = 1.25;
const FLEE = 2.1;
const HEARING = 45;
/** Proximity bands round the dozer's footprint (m): noticed, near, danger. */
export const PROX = { notice: 15, near: 10, danger: 5 };

const vest = new MeshStandardMaterial({ color: '#ff6a00', emissive: '#ff4a00', emissiveIntensity: 0.25, roughness: 0.6 });
const stripe = new MeshStandardMaterial({ color: '#e8e8e8', emissive: '#bfbfbf', emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.4 });
const trousers = new MeshStandardMaterial({ color: '#2d3a4a', roughness: 0.85 });
const skin = new MeshStandardMaterial({ color: '#c99474', roughness: 0.7 });
const hat = new MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.35 });
const boot = new MeshStandardMaterial({ color: '#2a2018', roughness: 0.8 });

/** Points a script goes through (mine frame), and how long it pauses at each (s). */
export type ScriptPath = Array<[number, number, number]>;

/** The way a script takes round the machine where it is now. */
export function workerPath(script: WorkerScript, d: DozerPose): ScriptPath {
  const fx = -Math.sin(d.yaw);
  const fz = -Math.cos(d.yaw);
  const rx = Math.cos(d.yaw);
  const rz = -Math.sin(d.yaw);
  // A point at `f` metres forward and `r` metres right of the dozer's centre.
  const k = d.length ?? 1;
  const at = (f: number, r: number, pause = 0): [number, number, number] => [d.x + fx * f * k + rx * r, d.z + fz * f * k + rz * r, pause];
  switch (script) {
    case 'rear':
      // Comes up from behind on the left, crosses close behind the ripper, stops there, then goes off right.
      return [at(-16, -9), at(-7.5, -2.5), at(-6.8, 0.5, 9), at(-7.5, 6), at(-16, 14)];
    case 'left':
      // Beside the left track, by the cab ladder, on the radio; then off ahead across the blade.
      return [at(-4, -12), at(0.5, -3.6, 12), at(7, -3.2), at(9.5, 4), at(16, 12)];
    case 'right':
      return [at(-4, 12), at(0.5, 3.6, 12), at(7, 3.2), at(9.5, -4), at(16, -12)];
    case 'front':
      // Across the dozer's path, ten metres ahead, stopping to look at the ground on the way.
      return [at(11, -16), at(10.5, -1.5, 5), at(11, 16)];
    case 'path':
      // Walking straight toward the machine along its path.
      return [at(28, 1), at(9, 0.4, 6), at(10, -16)];
  }
}

export class Worker {
  readonly group = new Group();
  x = 0;
  z = 0;
  y = 0;
  yaw = 0;
  state: 'walk' | 'stand' | 'flee' | 'down' | 'gone' = 'walk';
  /** Waypoints (mine frame) and pauses (s) at each. */
  private path: ScriptPath = [];
  private i = 0;
  private wait = 0;
  private phase = 0;
  private heardAt = -1;
  /** Seconds since the worker came on. */
  age = 0;
  readonly name: string;
  /** The level the proximity system last gave (for events on rising). */
  level = -1;
  private readonly legs: Object3D[] = [];
  private readonly arms: Object3D[] = [];
  private readonly body = new Object3D();

  constructor(
    readonly script: WorkerScript,
    readonly id: number,
  ) {
    this.name = `Worker ${id}`;
    const b = this.body;
    // Legs (pivot at the hips), torso with a hi-vis vest, arms, head, hard hat.
    for (const s of [-1, 1]) {
      const hip = new Object3D();
      hip.position.set(s * 0.11, 0.92, 0);
      const leg = new Mesh(new CapsuleGeometry(0.075, 0.72, 4, 8), trousers);
      leg.position.y = -0.44;
      const foot = new Mesh(new BoxGeometry(0.12, 0.09, 0.26), boot);
      foot.position.set(0, -0.86, -0.05);
      hip.add(leg, foot);
      b.add(hip);
      this.legs.push(hip);
      const sh = new Object3D();
      sh.position.set(s * 0.25, 1.42, 0);
      const arm = new Mesh(new CapsuleGeometry(0.06, 0.55, 4, 8), vest);
      arm.position.y = -0.3;
      const hand = new Mesh(new SphereGeometry(0.055, 8, 6), skin);
      hand.position.y = -0.62;
      sh.add(arm, hand);
      b.add(sh);
      this.arms.push(sh);
    }
    const torso = new Mesh(new CapsuleGeometry(0.2, 0.42, 4, 10), vest);
    torso.position.y = 1.22;
    torso.scale.set(1, 1, 0.7);
    const band = new Mesh(new CylinderGeometry(0.205, 0.205, 0.05, 14, 1, true), stripe);
    band.position.y = 1.12;
    band.scale.set(1, 1, 0.72);
    const band2 = band.clone();
    band2.position.y = 1.3;
    const head = new Mesh(new SphereGeometry(0.12, 12, 10), skin);
    head.position.y = 1.66;
    const helmet = new Mesh(new SphereGeometry(0.145, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), hat);
    helmet.position.y = 1.69;
    const brim = new Mesh(new CylinderGeometry(0.17, 0.17, 0.02, 16), hat);
    brim.position.set(0, 1.69, -0.03);
    b.add(torso, band, band2, head, helmet, brim);
    b.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    this.group.add(b);
    this.group.name = this.name;
  }

  /** Lay out the script round the dozer where it is now. */
  plan(d: DozerPose, height: (x: number, z: number) => number): void {
    this.path = workerPath(this.script, d);
    const p = this.path[0];
    this.x = p[0];
    this.z = p[1];
    this.i = 1;
    this.y = height(this.x, this.z);
    this.state = 'walk';
    this.wait = 0;
    this.age = 0;
    this.heardAt = -1;
    this.level = -1;
    this.place();
  }

  /** The horn: those within earshot look up and, a moment later, walk clear. */
  hear(t: number, d: DozerPose): void {
    if (this.state === 'down' || this.state === 'gone') return;
    if (Math.hypot(this.x - d.x, this.z - d.z) > HEARING) return;
    if (this.heardAt < 0) this.heardAt = t;
  }

  update(t: number, dt: number, d: DozerPose, height: (x: number, z: number) => number): void {
    this.age += dt;
    if (this.state === 'down' || this.state === 'gone') return;
    // Walk clear once the horn has been heard: to a point well off to the side of the machine.
    if (this.heardAt >= 0 && t - this.heardAt > 0.7 && this.state !== 'flee') {
      this.state = 'flee';
      const r = sideOf(d.x, d.z, d.yaw, this.x, this.z);
      const rx = Math.cos(d.yaw);
      const rz = -Math.sin(d.yaw);
      const away = r === 'left' ? -1 : r === 'right' ? 1 : Math.sign((this.x - d.x) * rx + (this.z - d.z) * rz) || 1;
      const fx = -Math.sin(d.yaw);
      const fz = -Math.cos(d.yaw);
      const f = (this.x - d.x) * fx + (this.z - d.z) * fz;
      this.path = [[d.x + fx * f + rx * away * 18, d.z + fz * f + rz * away * 18, 1e9]];
      this.i = 0;
      this.wait = 0;
    }
    let moving = false;
    if (this.wait > 0) {
      this.wait -= dt;
    } else if (this.i < this.path.length) {
      const [tx, tz, pause] = this.path[this.i];
      const dx = tx - this.x;
      const dz = tz - this.z;
      const dist = Math.hypot(dx, dz);
      const v = (this.state === 'flee' ? FLEE : WALK) * dt;
      if (dist <= v) {
        this.x = tx;
        this.z = tz;
        this.wait = pause;
        this.i++;
        if (pause > 0 && this.state !== 'flee') {
          // Stand facing the dozer while waiting (they are watching their own work, not it).
          this.state = 'stand';
        }
      } else {
        this.x += (dx / dist) * v;
        this.z += (dz / dist) * v;
        const want = Math.atan2(-dx, -dz);
        let dy = want - this.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += dy * Math.min(1, dt * 6);
        moving = true;
        if (this.state === 'stand') this.state = 'walk';
      }
    } else if (this.state !== 'flee') this.state = 'gone';
    if (this.state === 'flee' && !moving && this.wait > 0) {
      // Clear: turn to watch the machine.
      const want = Math.atan2(-(d.x - this.x), -(d.z - this.z));
      let dy = want - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * Math.min(1, dt * 3);
    }
    this.y = height(this.x, this.z);
    // Legs and arms swing with the stride.
    const speed = moving ? (this.state === 'flee' ? FLEE : WALK) : 0;
    this.phase += dt * speed * 3.2;
    const sw = moving ? Math.sin(this.phase) * (this.state === 'flee' ? 0.65 : 0.45) : 0;
    this.legs[0].rotation.x = sw;
    this.legs[1].rotation.x = -sw;
    this.arms[0].rotation.x = -sw * 0.8;
    this.arms[1].rotation.x = sw * 0.8;
    this.body.position.y = moving ? Math.abs(Math.sin(this.phase)) * 0.04 : 0;
    this.place();
  }

  /** Struck by the machine: lying on the ground. */
  fall(d: DozerPose): void {
    this.state = 'down';
    const away = Math.atan2(this.x - d.x, this.z - d.z);
    this.yaw = away;
    this.body.rotation.x = -Math.PI / 2;
    this.body.position.y = 0.2;
    for (const l of this.legs) l.rotation.x = 0;
    this.place();
  }

  private place(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.yaw;
    this.group.visible = this.state !== 'gone';
  }
}

/** The workers on foot round the dozer. */
export class Workers {
  readonly group = new Group();
  readonly list: Worker[] = [];
  private nextId = 1;
  /** The proximity warning system (tags and radar): rings, labels and the cab beeper. */
  detection = true;
  /** The highest proximity level now (-1 none, 0 noticed, 1 near, 2 danger), for the beeper. */
  level = -1;
  private readonly hz: Hazard[] = [];

  constructor() {
    this.group.name = 'workers';
  }

  /** Send a worker in on a script round the dozer where it is now. */
  spawn(script: WorkerScript, d: DozerPose, height: (x: number, z: number) => number): Worker {
    const w = new Worker(script, this.nextId++);
    w.plan(d, height);
    this.list.push(w);
    this.group.add(w.group);
    return w;
  }

  clear(): void {
    for (const w of this.list) this.group.remove(w.group);
    this.list.length = 0;
  }

  /** The horn sounded. */
  horn(t: number, d: DozerPose): void {
    for (const w of this.list) w.hear(t, d);
  }

  /** Move everyone; report who was struck or came close. */
  update(t: number, dt: number, d: DozerPose, height: (x: number, z: number) => number, out: WorkerEvent[]): void {
    let top = -1;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const w = this.list[k];
      w.update(t, dt, d, height);
      if (w.state === 'gone') {
        this.group.remove(w.group);
        this.list.splice(k, 1);
        continue;
      }
      if (w.state === 'down') continue;
      const gap = d.gap ? d.gap(w.x, w.z) : footprintDistance(d.x, d.z, d.yaw, w.x, w.z);
      // Struck: inside the footprint (with a body's width) while the machine moves.
      if (gap < 0.3 && Math.abs(d.speed) > 0.03) {
        w.fall(d);
        out.push({ kind: 'struck', worker: w, gap });
        continue;
      }
      const lvl = gap < PROX.danger ? 2 : gap < PROX.near ? 1 : gap < PROX.notice ? 0 : -1;
      if (lvl >= 1 && lvl > w.level) out.push({ kind: 'near', worker: w, gap });
      if (lvl < 0 && w.level >= 1) out.push({ kind: 'cleared', worker: w, gap });
      w.level = lvl;
      top = Math.max(top, lvl);
    }
    this.level = top;
  }

  /** Rings and labels for the AR guidance (if the detection system is on). */
  hazards(d: DozerPose): Hazard[] {
    const out = this.hz;
    out.length = 0;
    if (!this.detection) return out;
    for (const w of this.list) {
      if (w.state === 'gone') continue;
      const gap = d.gap ? d.gap(w.x, w.z) : footprintDistance(d.x, d.z, d.yaw, w.x, w.z);
      if (gap > 30 && w.state !== 'down') continue;
      const lvl = w.state === 'down' ? 2 : gap < PROX.danger ? 2 : gap < PROX.near ? 1 : 0;
      out.push({ x: w.x, y: w.y, z: w.z, r: 1.1, level: lvl, label: w.state === 'down' ? 'PERSON DOWN' : `PERSON ${gap.toFixed(0)} m · ${sideOf(d.x, d.z, d.yaw, w.x, w.z).toUpperCase()}` });
    }
    return out;
  }

  /** Someone struck is an obstacle from then on (the machine does not drive over them); the rest are tested in update. */
  obstacles(into: Obstacle[]): void {
    for (const w of this.list) if (w.state === 'down') into.push({ x: w.x, z: w.z, r: 0.6, y0: w.y, y1: w.y + 1.8, name: w.name });
  }
}
