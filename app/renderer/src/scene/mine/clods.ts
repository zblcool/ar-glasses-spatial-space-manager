import { BufferAttribute, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import type { Blade } from './ground';
import { sunMapped } from './materials';
import { boulder } from './props';
import type { SoilType } from './soil';
import type { World } from './vehicle';

/** Clods drawn at once (when full, the oldest lying on the ground are taken first). */
const POOL = 160;
const G = 9.81;
/** Rolling on the ground: how quickly a clod stops (m/s^2), and at what speed it is still. */
const ROLL_DECEL = 6;
const ROLL_STOP = 0.15;
/** Lying on the ground this long (s), then this long sinking into it. */
const REST_T = 25;
const SINK_T = 4;

/** Where a clod is: not out, in the air, rolling along the ground, lying still. */
const S = { Off: 0, Air: 1, Roll: 2, Rest: 3 } as const;
type S = (typeof S)[keyof typeof S];
/** What let it go: the ends of the dozer's blade, or the truck's tail as it tips. */
export type ClodSource = 'blade' | 'tail';

interface Clod {
  s: S;
  src: ClodSource;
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

/**
 * How the soil comes off the blade's ends: how many clods for each metre pushed at a full blade,
 * and how big (radius range, m). Sand runs off freely in small lumps, wet clay hangs on and
 * drops in big ones, shot rock rolls off in chunks.
 */
const SHED: Record<string, { rate: number; r0: number; r1: number }> = {
  SAND: { rate: 3.2, r0: 0.04, r1: 0.09 },
  CLAY: { rate: 1.2, r0: 0.09, r1: 0.2 },
  'SHOT ROCK': { rate: 2.2, r0: 0.07, r1: 0.17 },
};
const SHED_DEFAULT = { rate: 2, r0: 0.05, r1: 0.14 };

/** One lumpy clod, its vertex colours a grey shade (the instance colour gives the soil's). */
function clodGeometry() {
  const g = boulder(3);
  const c = g.getAttribute('color') as BufferAttribute;
  const base = new Color('#94714f');
  for (let i = 0; i < c.count; i++) {
    const k = Math.min(1.1, c.getX(i) / base.r);
    c.setXYZ(i, k, k, k);
  }
  return g;
}

/**
 * Lumps of soil that fall off while the machines work: off the ends of a loaded blade as the
 * dozer pushes (the windrows either side of a push), and off the truck's tail with the rocks as
 * it tips. They fall, bounce if they hit hard, roll a little, lie there, and sink into the ground.
 */
export class Clods {
  readonly mesh: InstancedMesh;
  /** Clods let go so far, by what let them go (for the tests). */
  readonly emitted: Record<ClodSource, number> = { blade: 0, tail: 0 };
  private readonly clods: Clod[] = [];
  private readonly owed = [0, 0];
  private n = 0;
  private t = 0;
  private readonly m = new Matrix4();
  private readonly tq = new Quaternion();
  private readonly tv = new Vector3();
  private readonly tc = new Color();

  constructor() {
    const mat = sunMapped(new MeshStandardMaterial({ vertexColors: true, roughness: 0.97 }));
    this.mesh = new InstancedMesh(clodGeometry(), mat, POOL);
    this.mesh.name = 'clods';
    // Small: they take the sun's shadow but cast none worth a shadow pass.
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (let i = 0; i < POOL; i++) {
      this.mesh.setColorAt(i, this.tc.setRGB(1, 1, 1));
      this.clods.push({ s: S.Off, src: 'blade', p: new Vector3(), v: new Vector3(), r: 0.1, scale: new Vector3(1, 1, 1), q: new Quaternion(), axis: new Vector3(1, 0, 0), spin: 0, age: 0, born: 0 });
    }
  }

  /**
   * The dozer pushing this frame: soil spills round both ends of a loaded blade, more the fuller
   * the blade and the faster it goes; `load` (m^3) against a `capacity`, `speed` along the heading
   * (m/s), the soil it is (its colour and how it sheds).
   */
  bladeShed(dt: number, b: Blade, load: number, capacity: number, speed: number, soil: SoilType): void {
    if (load < 0.5 || speed < 0.2) {
      this.owed[0] = this.owed[1] = 0;
      return;
    }
    const f = SHED[soil.short] ?? SHED_DEFAULT;
    const full = Math.min(1, load / capacity);
    // Per end: clods for each metre pushed, a heaped blade shedding the most.
    const rate = f.rate * full * full * speed;
    const ahead = 0.25 + Math.min(1.6, load * 0.1);
    const pile = Math.min(b.top, 0.35 + load * 0.08);
    for (let end = 0; end < 2; end++) {
      this.owed[end] += rate * dt;
      while (this.owed[end] >= 1) {
        this.owed[end] -= 1;
        const side = end ? 1 : -1;
        const h = this.hash(1);
        const j = this.hash(2);
        const edge = end ? b.yR : b.yL;
        const u = side * (b.halfW + 0.05 + 0.25 * h);
        const a = ahead * (0.2 + 0.8 * j);
        this.tv.set(b.cx + b.ux * u + b.vx * a, edge + pile * (0.5 + 0.5 * h), b.cz + b.uz * u + b.vz * a);
        const out = 0.5 + 0.7 * j;
        const fwd = speed * (0.8 + 0.3 * h);
        const k = this.spawn('blade', this.tv, f.r0 + (f.r1 - f.r0) * j * j, soil.loose, 0.72 + 0.18 * h);
        if (!k) continue;
        k.v.set(b.vx * fwd + b.ux * side * out, 0.3 + 0.5 * h, b.vz * fwd + b.uz * side * out);
      }
    }
  }

  /** A rock off the truck's tail at p (mine frame) moving at v: a few clods of the load go with it. */
  tailBurst(p: Vector3, v: Vector3, rock: number, soil: SoilType): void {
    const n = 2 + Math.floor(this.hash(3) * 3);
    for (let i = 0; i < n; i++) {
      const h = this.hash(4);
      const j = this.hash(5);
      this.tv.set(p.x + (h - 0.5) * rock * 1.6, p.y + (j - 0.3) * rock, p.z + (j - 0.5) * rock * 1.6);
      const k = this.spawn('tail', this.tv, 0.05 + 0.1 * h * h, soil.loose, 0.7 + 0.25 * j);
      if (!k) continue;
      k.v.copy(v).multiplyScalar(0.75 + 0.4 * j);
      k.v.x += (h - 0.5) * 1.2;
      k.v.z += (j - 0.5) * 1.2;
      k.v.y += 0.3 * h;
    }
  }

  /** One frame: they fall, roll and settle. A clod lying in the blade's path is taken back into the load. */
  update(dt: number, w: World, blade: Blade | null): void {
    this.t += dt;
    let n = 0;
    for (let i = 0; i < POOL; i++) {
      const k = this.clods[i];
      if (k.s === S.Off) continue;
      if (k.s === S.Air) this.fly(k, dt, w);
      else if (k.s === S.Roll) this.roll(k, dt, w);
      else this.lie(k, dt, w);
      if (blade && (k.s as S) !== S.Off && (k.s as S) !== S.Air && this.inFront(k, blade)) k.s = S.Off;
      if ((k.s as S) === S.Off) continue;
      this.mesh.setMatrixAt(n, this.m.compose(k.p, k.q, k.scale));
      this.mesh.setColorAt(n, this.colourOf(i));
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Each clod out: where it came from, its state, where it is, its size and the ground under it. */
  list(w: World): Array<{ src: ClodSource; state: string; x: number; y: number; z: number; r: number; ground: number }> {
    const names = ['off', 'air', 'roll', 'rest'];
    return this.clods.filter((k) => k.s !== S.Off).map((k) => ({ src: k.src, state: names[k.s], x: k.p.x, y: k.p.y, z: k.p.z, r: k.r, ground: w.support(k.p.x, k.p.z) }));
  }

  clear(): void {
    for (const k of this.clods) k.s = S.Off;
    this.owed[0] = this.owed[1] = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Colours, kept per pool slot (set when a clod is let go). */
  private readonly colours: Color[] = Array.from({ length: POOL }, () => new Color(1, 1, 1));
  private colourOf(i: number): Color {
    return this.colours[i];
  }

  /** A low-discrepancy sequence: the same clods every run. */
  private hash(k: number): number {
    return (this.n * [0, 0.754877666, 0.569840291, 0.381966, 0.6180339, 0.2718281][k] + k * 0.137) % 1;
  }

  private spawn(src: ClodSource, p: Vector3, r: number, colour: Color, shade: number): Clod | null {
    let i = this.clods.findIndex((x) => x.s === S.Off);
    if (i < 0) {
      let best = -1;
      for (let j = 0; j < POOL; j++) if (this.clods[j].s === S.Rest && (best < 0 || this.clods[j].born < this.clods[best].born)) best = j;
      if (best < 0) return null;
      i = best;
    }
    const k = this.clods[i];
    const h = this.hash(1);
    const j = this.hash(2);
    k.src = src;
    k.p.copy(p);
    k.v.set(0, 0, 0);
    k.r = r;
    k.scale.set(r * (0.85 + 0.3 * h), r * (0.65 + 0.25 * j), r * (0.9 + 0.2 * ((h + j) % 1)));
    k.q.setFromAxisAngle(this.tv.set(h - 0.5, 1, j - 0.5).normalize(), h * 6.28);
    k.axis.set(1, (j - 0.5) * 0.8, (h - 0.5) * 0.8).normalize();
    k.spin = 4 + 6 * j;
    k.age = 0;
    k.born = this.t;
    k.s = S.Air;
    this.colours[i].copy(colour).multiplyScalar(shade);
    this.emitted[src]++;
    this.n++;
    return k;
  }

  /** Falling and tumbling; it bounces if it lands hard, else it rolls on. */
  private fly(k: Clod, dt: number, w: World): void {
    k.v.y -= G * dt;
    k.p.addScaledVector(k.v, dt);
    k.q.premultiply(this.tq.setFromAxisAngle(k.axis, k.spin * dt));
    const g = w.support(k.p.x, k.p.z) + k.r * 0.5;
    if (k.p.y > g) return;
    k.p.y = g;
    if (k.v.y < -1.8) {
      // Loose soil: a dull bounce, and it breaks a little speed off.
      k.v.y *= -0.22;
      k.v.x *= 0.55;
      k.v.z *= 0.55;
      k.spin *= 0.5;
      return;
    }
    k.v.y = 0;
    k.s = S.Roll;
  }

  /** Rolling on: friction takes its speed, it follows the ground, and it falls off an edge. */
  private roll(k: Clod, dt: number, w: World): void {
    const sp = Math.hypot(k.v.x, k.v.z);
    if (sp < ROLL_STOP) {
      k.s = S.Rest;
      k.age = 0;
      return;
    }
    const f = Math.max(0, sp - ROLL_DECEL * dt) / sp;
    k.v.x *= f;
    k.v.z *= f;
    k.p.x += k.v.x * dt;
    k.p.z += k.v.z * dt;
    k.q.premultiply(this.tq.setFromAxisAngle(this.tv.set(k.v.z, 0, -k.v.x).normalize(), (sp / k.r) * dt));
    const g = w.support(k.p.x, k.p.z) + k.r * 0.5;
    if (g < k.p.y - 0.15) {
      // Over a drop: it falls again.
      k.s = S.Air;
      return;
    }
    k.p.y = g;
  }

  /** Lying still: it rides up if soil is pushed under it, then sinks into the ground and is gone. */
  private lie(k: Clod, dt: number, w: World): void {
    k.age += dt;
    const g = w.support(k.p.x, k.p.z) + k.r * 0.5;
    if (k.age < REST_T) {
      k.p.y = Math.max(g, k.p.y - dt);
      return;
    }
    k.p.y -= (k.r * 1.2 * dt) / SINK_T;
    if (k.age > REST_T + SINK_T) k.s = S.Off;
  }

  /** On the ground just ahead of the blade, inside its width: the blade picks it up. */
  private inFront(k: Clod, b: Blade): boolean {
    const dx = k.p.x - b.cx;
    const dz = k.p.z - b.cz;
    const along = dx * b.ux + dz * b.uz;
    const fwd = dx * b.vx + dz * b.vz;
    const edge = Math.min(b.yL, b.yR);
    return Math.abs(along) < b.halfW && fwd > -0.2 && fwd < 0.6 && edge < k.p.y + k.r && k.p.y - k.r < edge + b.top;
  }
}
