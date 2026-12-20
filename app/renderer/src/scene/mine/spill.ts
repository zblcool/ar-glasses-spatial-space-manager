import { Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type Texture } from 'three';
import { BODY, HEAP_Z } from './adt';
import { ADT } from './hauler';
import { sunMapped } from './materials';
import { boulder } from './props';
import type { World } from './vehicle';

/** Rocks drawn at once (the oldest on the ground are taken first), and the load each stands for (t). */
const POOL = 40;
const TONNES_PER_ROCK = ADT.rated / 32;
const G = 9.81;
/** Rock on the body's steel: the friction it slides against. */
const MU = 0.42;
/** On the ground: this long before it settles into the pile (s), then this long sinking. */
const REST_T = 40;
const SINK_T = 6;

/** Where a rock is: not out, on the body floor, in the air, on the ground. */
const S = { Off: 0, Floor: 1, Air: 2, Ground: 3 } as const;
type S = (typeof S)[keyof typeof S];

interface Rock {
  s: S;
  /** Body frame (relative to the hinge) while on the floor: across, along, and the speed along it. */
  bx: number;
  bz: number;
  u: number;
  /** Mine frame once off the tail. */
  p: Vector3;
  v: Vector3;
  r: number;
  scale: Vector3;
  q: Quaternion;
  axis: Vector3;
  spin: number;
  age: number;
  born: number;
}

/** The body floor's height (relative to the hinge) and its slope up toward the tail (rad), at z. */
function floorAt(z: number): [number, number] {
  if (z < -0.9) return [BODY.floor, 0];
  const k = (BODY.tailFloor - BODY.floor) / (BODY.tail + 0.9);
  return [BODY.floor + (Math.min(z, BODY.tail) + 0.9) * k, Math.atan(k)];
}

/**
 * The load leaving the body as it tips: rocks slide down the floor, off the tail lip, fall, bounce
 * once or twice and lie on the pile, settling into it after a while. One rock for every tonne or so
 * that slides out (Hauler.spilled), in the body's frame until the lip, then in the mine's.
 */
export class SpillRocks {
  readonly mesh: InstancedMesh;
  /** Rocks let go so far, and the longest any fell (m), for the tests. */
  emitted = 0;
  /** Told of each rock as it leaves the tail lip (mine frame position, velocity, its size). */
  onLip: ((p: Vector3, v: Vector3, r: number) => void) | null = null;
  private owed = 0;
  private t = 0;
  private readonly rocks: Rock[] = [];
  private readonly body = new Matrix4();
  private readonly m = new Matrix4();
  private readonly tq = new Quaternion();
  private readonly tv = new Vector3();
  private readonly tv2 = new Vector3();

  constructor(rockTex: Texture) {
    const mat = sunMapped(new MeshStandardMaterial({ vertexColors: true, map: rockTex, roughness: 0.94 }));
    this.mesh = new InstancedMesh(boulder(5), mat, POOL);
    this.mesh.name = 'spill-rocks';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // The instances move every frame: no bounds to keep up to date.
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    const c = new Color();
    for (let i = 0; i < POOL; i++) {
      // Each its own shade: fresh faces lighter, weathered ones darker.
      const k = 0.78 + ((i * 0.618) % 1) * 0.34;
      this.mesh.setColorAt(i, c.setRGB(k, k * 0.98, k * 0.95));
      this.rocks.push({ s: S.Off, bx: 0, bz: 0, u: 0, p: new Vector3(), v: new Vector3(), r: 0.3, scale: new Vector3(1, 1, 1), q: new Quaternion(), axis: new Vector3(1, 0, 0), spin: 0, age: 0, born: 0 });
    }
  }

  /**
   * One frame: `tonnes` slid out of the body since the last (Hauler.spilled summed over the frame),
   * the rear unit's pose and the body's angle.
   */
  update(dt: number, tonnes: number, rear: Matrix4, tip: number, w: World): void {
    this.t += dt;
    this.body.copy(rear).multiply(this.m.makeTranslation(0, ADT.hingeY, ADT.hingeZ)).multiply(this.m.makeRotationX(tip));
    if (tonnes > 0) {
      this.owed += tonnes / TONNES_PER_ROCK;
      while (this.owed >= 1) {
        this.owed -= 1;
        this.spawn();
      }
    } else if (tip < 0.3) this.owed = 0;
    let n = 0;
    for (const k of this.rocks) {
      if (k.s === S.Off) continue;
      if (k.s === S.Floor) this.slide(k, dt, tip);
      else if (k.s === S.Air) this.fly(k, dt, w);
      else this.lie(k, dt, w);
      if ((k.s as S) === S.Off) continue;
      if (k.s === S.Floor) {
        const [fy] = floorAt(k.bz);
        this.tv.set(k.bx, fy + k.r * 0.75, k.bz).applyMatrix4(this.body);
      } else this.tv.copy(k.p);
      this.mesh.setMatrixAt(n++, this.m.compose(this.tv, k.q, k.scale));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Each rock out: state, where it is (mine frame), its size and the ground under it. */
  list(w: World): Array<{ state: string; x: number; y: number; z: number; r: number; ground: number }> {
    const names = ['off', 'floor', 'air', 'ground'];
    const out: Array<{ state: string; x: number; y: number; z: number; r: number; ground: number }> = [];
    for (const k of this.rocks) {
      if (k.s === S.Off) continue;
      const p = k.s === S.Floor ? this.tv2.set(k.bx, floorAt(k.bz)[0] + k.r * 0.75, k.bz).applyMatrix4(this.body) : k.p;
      out.push({ state: names[k.s], x: p.x, y: p.y, z: p.z, r: k.r, ground: w.support(p.x, p.z) });
    }
    return out;
  }

  /** Clear them all (a new start, a teleport of the scene). */
  clear(): void {
    for (const k of this.rocks) k.s = S.Off;
    this.owed = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** A rock let go somewhere in the heap's back half, already moving with the load. */
  private spawn(): void {
    let k = this.rocks.find((x) => x.s === S.Off);
    if (!k) {
      // The one longest on the ground goes; if none is, the pool is all in the air: skip this one.
      let old: Rock | null = null;
      for (const x of this.rocks) if (x.s === S.Ground && (!old || x.born < old.born)) old = x;
      if (!old) return;
      k = old;
    }
    const h = (this.emitted * 0.754877666) % 1;
    const j = (this.emitted * 0.569840291) % 1;
    const size = 0.17 + 0.33 * j * j;
    k.r = size;
    k.scale.set(size * (0.85 + 0.3 * h), size * (0.6 + 0.25 * j), size * (0.9 + 0.25 * ((h + j) % 1)));
    k.bx = (h * 2 - 1) * (BODY.inner - size - 0.08);
    k.bz = HEAP_Z - 0.5 + ((h * 7.3 + j * 3.1) % 1) * 1.9;
    k.u = 0.5 + j * 0.9;
    k.q.setFromAxisAngle(this.tv.set(h - 0.5, 1, j - 0.5).normalize(), h * 6.28);
    k.axis.set(1, (j - 0.5) * 0.6, (h - 0.5) * 0.6).normalize();
    k.spin = 0;
    k.age = 0;
    k.born = this.t;
    k.s = S.Floor;
    this.emitted++;
  }

  /** Down the floor: gravity along it against the steel's friction, pushed on by the load behind. */
  private slide(k: Rock, dt: number, tip: number): void {
    const [, slope] = floorAt(k.bz);
    const a = tip - slope;
    k.u = Math.max(0.4, k.u + G * (Math.sin(a) - MU * Math.cos(a)) * dt);
    k.bz += k.u * dt;
    k.spin = k.u / k.r;
    k.q.premultiply(this.tq.setFromAxisAngle(k.axis, k.spin * dt * 0.3));
    if (tip < 0.25 && k.bz < BODY.tail) {
      // The body let down with rock still on it: it stays (the next load covers it).
      k.s = S.Off;
      return;
    }
    if (k.bz < BODY.tail) return;
    // Off the lip: on into the air along the floor's last stretch.
    const [fy, s] = floorAt(BODY.tail);
    k.p.set(k.bx, fy + k.r * 0.75, BODY.tail).applyMatrix4(this.body);
    this.tq.setFromRotationMatrix(this.body);
    k.v.set(0, Math.sin(s), Math.cos(s)).applyQuaternion(this.tq).multiplyScalar(k.u);
    k.v.x += (k.bx / BODY.inner) * 0.35;
    k.spin = 3 + 4 * (k.u / (k.u + 2));
    k.s = S.Air;
    this.onLip?.(k.p, k.v, k.r);
  }

  /** Falling, tumbling; a bounce off the ground if it hits hard, else it stops there. */
  private fly(k: Rock, dt: number, w: World): void {
    k.v.y -= G * dt;
    k.p.addScaledVector(k.v, dt);
    k.q.premultiply(this.tq.setFromAxisAngle(k.axis, k.spin * dt));
    const g = w.support(k.p.x, k.p.z) + k.r * 0.45;
    if (k.p.y > g) return;
    k.p.y = g;
    if (k.v.y < -1.4) {
      k.v.y *= -0.28;
      k.v.x *= 0.5;
      k.v.z *= 0.5;
      k.spin *= 0.5;
      return;
    }
    k.s = S.Ground;
    k.age = 0;
  }

  /** On the pile: it rides up as the pile grows under it, then sinks into it and is gone. */
  private lie(k: Rock, dt: number, w: World): void {
    k.age += dt;
    const g = w.support(k.p.x, k.p.z) + k.r * 0.45;
    if (k.age < REST_T) {
      if (g > k.p.y) k.p.y = g;
      return;
    }
    k.p.y -= (k.r * 1.6 * dt) / SINK_T;
    if (k.age > REST_T + SINK_T) k.s = S.Off;
  }
}
