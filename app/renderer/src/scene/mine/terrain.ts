import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  DataTexture,
  LinearFilter,
  RedFormat,
  UnsignedByteType,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  ShaderChunk,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from 'three';
import { finish } from '../../perf/slices';
import { clamp01, lerp, Simplex, smoothstep } from './noise';
import { CLAY, COMPACTED, ROCK, SAND, SOIL, SOILS } from './soil';
import type { SiteSurface } from './site/surface';
import { inYard } from './training';
import { SUN_MAP } from './materials';

/**
 * The open pit. Everything is in the dozer's frame: the dozer stands at the
 * origin facing -Z, on a wide working bench, looking into the pit.
 *
 * The pit is a stepped cone (benches and faces) on an ellipse stretched along
 * X, described in pit-polar coordinates (rho, theta) around its centre:
 *   x = KX * rho * cos(theta),  z = PZ + rho * sin(theta)
 * The dozer sits at theta = PI/2, rho = RHO_D. Two haul ramps are cut into the
 * walls: one from the dozer's bench up to the rim (right), one spiralling down
 * to the floor (left, then round the far side).
 */
export const KX = 1.35;
/** Pit sectors this far round from the dozer (radians) are drawn at half, then a quarter, of their columns. */
const LOD_NEAR = (50 * Math.PI) / 180;
const LOD_FAR = (110 * Math.PI) / 180;
export const BENCH_H = 15;
const FACE_RUN = 5;
const FLOOR_RHO = 60;
const FLOOR_H = -75;
/** The sump on the pit floor (mine frame, half-axes in m), off to the side, clear of the haul drill's roads. */
const SUMP = { x: 22, z: -146, rx: 15, rz: 10 };
/** Its water level: the ground at the bowl's rim. */
const SUMP_LEVEL = FLOOR_H - 0.9;
/**
 * Bench widths from the floor up. The fourth (-15 m) is wide: the excavator
 * loads there. The fifth is the dozer's working bench.
 */
const BENCH_W = [14, 14, 14, 30, 45, 14, 14];
export const RIM_H = 45;
/** Road half-width and the blend from road to natural ground. */
const ROAD_W = 11;
const ROAD_BLEND = 6;
/** Floor haul loop radius (rho). */
export const FLOOR_LOOP_RHO = 36;

interface Face {
  toe: number;
  crest: number;
  low: number;
  high: number;
}

const FACES: Face[] = (() => {
  const out: Face[] = [];
  let rho = FLOOR_RHO;
  let h = FLOOR_H;
  for (let k = 0; k < 8; k++) {
    out.push({ toe: rho, crest: rho + FACE_RUN, low: h, high: h + BENCH_H });
    rho += FACE_RUN + (BENCH_W[k] ?? 0);
    h += BENCH_H;
  }
  return out;
})();
/** Crest of the dozer's bench (the edge it faces). */
export const DOZER_CREST = FACES[4].crest;
/** The dozer stands 15 m back from that edge. */
export const RHO_D = DOZER_CREST + 15;
export const PZ = -RHO_D;
/** Bench road on the dozer's bench, behind it (rho), between the ramps. */
export const BENCH_ROAD_RHO = FACES[5].toe - 8;
/** The loading pad on the -15 m bench, front left, cut back into the wall. */
export const PAD = { theta: 3.12, rho: 155, h: -15, halfWidth: 0.2, back: FACES[4].toe + 14 };

interface Ramp {
  /** theta at index 0, direction of increasing index (+1 / -1), step. */
  th0: number;
  dir: 1 | -1;
  step: number;
  rho: Float32Array;
  h: Float32Array;
  n: number;
}

export interface GroundSample {
  h: number;
  /** 0..1: on a haul road. */
  road: number;
  /** 0..1: on a bench face (steep rock). */
  face: number;
  /** Ambient occlusion from the profile (inside corners), 0..1. */
  ao: number;
}

const TAU = Math.PI * 2;

export class Terrain {
  readonly faces: Face[] = [];
  readonly up: Ramp;
  readonly down: Ramp;
  private readonly noise = new Simplex(7);
  private readonly noise2 = new Simplex(8);
  /** Where sand and clay show through on the benches. */
  private readonly noise3 = new Simplex(23);
  /** Dump (waste rock) centre and the processing plant pad, in the dozer frame. */
  readonly dump = { x: -430, z: -660 };
  readonly plant = { x: 70, z: -470 };
  private readonly tmp: GroundSample = { h: 0, road: 0, face: 0, ao: 1 };
  /** Baked sun visibility (set by build). */
  sun!: SunBaker;
  /** The pit's polar grid as built, kept so pushed soil can be copied into it. */
  private coarse!: Coarse;
  private outerChunks: Chunk[] = [];
  /** Where the fine ground patch is drawn instead of this mesh: (x0, z0, x1, z1). */
  private readonly hole = { value: new Vector4(1, 1, -1, -1) };
  /** Material for the fine patch: the same shading, without the hole. */
  patchMaterial!: MeshStandardMaterial;
  /** An imported site in place of the pit (null: the pit). */
  site: SiteSurface | null = null;
  private group!: Group;
  private mat!: MeshStandardMaterial;
  private sunDir = new Vector3();

  constructor() {
    this.faces.push(...FACES);
    const toe6 = FACES[5].toe;
    const rim = FACES[7].crest;
    // Up ramp: from the dozer's bench (right of the dozer) round to the rim, climbing as theta falls.
    this.up = this.makeRamp(Math.PI / 2 - 0.42, -1, 0, RIM_H, 0.13, (hh) => toe6 + ((rim - toe6) * hh) / RIM_H - 8 * (1 - smoothstep(0, 8, hh)));
    // Down ramp: from the dozer's bench (left) spiralling down to the floor as theta rises.
    this.down = this.makeRamp(Math.PI / 2 + 0.55, 1, 0, FLOOR_H, 0.15, (hh) => DOZER_CREST + ((DOZER_CREST - FLOOR_RHO) * hh) / -FLOOR_H + 30 * smoothstep(-10, 0, hh));
  }

  get rimRho(): number {
    return this.faces[7].crest;
  }

  /** Walk a ramp along the wall at a constant grade, recording rho and height per theta step. */
  private makeRamp(th0: number, dir: 1 | -1, h0: number, h1: number, grade: number, rhoOf: (h: number) => number): Ramp {
    const step = 0.002;
    const rho: number[] = [];
    const hs: number[] = [];
    let h = h0;
    let th = th0;
    let prev = this.polarToXZ(rhoOf(h), th);
    const sign = Math.sign(h1 - h0);
    for (let i = 0; i < 20000; i++) {
      const r = rhoOf(h);
      rho.push(r);
      hs.push(h);
      if ((h1 - h) * sign <= 0) break;
      th += dir * step;
      const p = this.polarToXZ(rhoOf(h), th);
      const ds = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
      h = h0 + sign * Math.min(Math.abs(h1 - h0), Math.abs(h - h0) + grade * ds);
    }
    return { th0, dir, step, rho: Float32Array.from(rho), h: Float32Array.from(hs), n: rho.length };
  }

  polarToXZ(rho: number, theta: number): [number, number] {
    return [KX * rho * Math.cos(theta), PZ + rho * Math.sin(theta)];
  }

  /** Pit-polar coordinates of a point in the dozer frame. */
  toPolar(x: number, z: number): [number, number] {
    const dx = x / KX;
    const dz = z - PZ;
    return [Math.hypot(dx, dz), Math.atan2(dz, dx)];
  }

  /** Ground height at (x, z). */
  height(x: number, z: number): number {
    const [rho, th] = this.toPolar(x, z);
    return this.sample(rho, th, x, z).h;
  }

  /** Point on the ground at pit-polar (rho, theta). */
  polarPoint(rho: number, theta: number, lift = 0): Vector3 {
    const [x, z] = this.polarToXZ(rho, theta);
    return new Vector3(x, this.height(x, z) + lift, z);
  }

  /** Ramp centreline at theta (index into its table), or null outside it. */
  rampAt(r: Ramp, theta: number): { rho: number; h: number; i: number } | null {
    let d = (theta - r.th0) * r.dir;
    d = ((d % TAU) + TAU) % TAU;
    const f = d / r.step;
    if (f > r.n - 1) return null;
    const i = Math.floor(f);
    const t = f - i;
    const j = Math.min(r.n - 1, i + 1);
    return { rho: lerp(r.rho[i], r.rho[j], t), h: lerp(r.h[i], r.h[j], t), i: f };
  }

  /** Face wobble: bench edges are not perfect ellipses. Periodic in theta. */
  private wobble(k: number, th: number): number {
    const c = Math.cos(th);
    const s = Math.sin(th);
    return 2.4 * this.noise.noise(c * 1.7 + k * 3.1, s * 1.7 - k * 1.7) + 0.8 * this.noise2.noise(c * 8 + k, s * 8 - k * 2);
  }

  /** The stepped pit profile at (rho, theta) before roads. */
  private profile(rho: number, th: number, x: number, z: number, out: GroundSample): void {
    const f0 = this.faces[0];
    out.face = 0;
    out.ao = 1;
    out.road = 0;
    if (rho < f0.toe + this.wobble(0, th) - 1) {
      // Pit floor: a shallow dish draining to the sump, a bowl that holds water.
      const ds = Math.hypot((x - SUMP.x) / KX, z - SUMP.z);
      const e = Math.hypot((x - SUMP.x) / SUMP.rx, (z - SUMP.z) / SUMP.rz);
      out.h = FLOOR_H - 0.5 * (1 - smoothstep(0, FLOOR_RHO, ds)) - 1.1 * (1 - smoothstep(0.55, 1.35, e)) + 0.15 * this.noise.noise(x / 9, z / 9);
      const toe = f0.toe + this.wobble(0, th);
      out.ao = 1 - 0.3 * Math.exp(-Math.max(0, toe - rho) / 4);
      out.h += 2 * Math.pow(clamp01(1 - (toe - rho) / 4), 2); // scree at the toe
      return;
    }
    for (let k = 0; k < this.faces.length; k++) {
      const f = this.faces[k];
      const w = this.wobble(k, th);
      const toe = f.toe + w;
      const crest = f.crest + w;
      if (rho < toe) {
        // On the bench below this face.
        const below = this.faces[k - 1];
        let h = below ? below.high : FLOOR_H;
        const toeDist = toe - rho;
        h += 2.2 * Math.pow(clamp01(1 - toeDist / 4.5), 2); // scree apron at the foot of the face
        out.ao = 1 - 0.35 * Math.exp(-toeDist / 5);
        // Safety berm (windrow) just behind the crest of the face below.
        if (below) {
          const bc = below.crest + this.wobble(k - 1, th);
          const bd = rho - bc;
          if (bd > 0.3 && bd < 4) h += 1.35 * Math.max(0, 1 - Math.abs(bd - 2) / 1.6);
        }
        // Benches are graded and rolled: long gentle swells, little fine roughness.
        out.h = h + 0.12 * this.noise.noise(x / 6, z / 6) + 0.018 * this.noise2.noise(x / 1.7, z / 1.7);
        return;
      }
      if (rho <= crest) {
        const t = (rho - toe) / (crest - toe);
        const shape = lerp(t, t * t * (3 - 2 * t), 0.6);
        const rough = this.noise.noise(x / 4.5 + k * 11, z / 4.5) * 0.9 + this.noise2.noise(x / 1.6, z / 1.6 + k) * 0.35;
        out.h = f.low + (f.high - f.low) * shape + rough * Math.sin(t * Math.PI);
        out.face = Math.sin(t * Math.PI) * 0.6 + 0.4;
        out.ao = 0.82 + 0.18 * t;
        // The scree apron at its foot lies against the face (no notch where they meet).
        const scree = f.low + (k === 0 ? 2 : 2.2) + 0.7 * (rho - toe);
        if (scree > out.h) {
          out.h = scree;
          out.face = 0.3;
        }
        return;
      }
    }
    // Beyond the rim: rolling ground, the waste dump, and mountains far off.
    const rim = this.faces[7];
    const beyond = rho - (rim.crest + this.wobble(7, th));
    let h = RIM_H + 0.12 * this.noise.noise(x / 6, z / 6);
    const hills = smoothstep(10, 160, beyond);
    const pd = Math.hypot(x - this.plant.x, z - this.plant.z);
    const flat = smoothstep(140, 260, pd); // the plant pad is levelled
    h += hills * flat * (9 * this.noise.fbm(x / 420, z / 420, 3) + 3 * this.noise2.noise(x / 90, z / 90));
    h += this.dumpHeight(x, z);
    const R = Math.hypot(x, z);
    const m = smoothstep(1700, 4600, R);
    if (m > 0) {
      // Rounded ranges a few kilometres across, worn ridges on top: no needle peaks.
      const mass = smoothstep(-0.35, 0.75, this.noise.fbm(x / 3400 + 4.1, z / 3400 - 2.7, 4));
      const ridge = this.noise.ridged(x / 1900 - 1.3, z / 1900 + 0.6, 3);
      h += m * (120 + 520 * mass + 170 * ridge * (0.4 + mass));
    }
    out.h = h;
  }

  /** A terraced waste dump: four 25 m lifts with catch berms, flat top. */
  private dumpHeight(x: number, z: number): number {
    const dx = (x - this.dump.x) / 1.4;
    const dz = z - this.dump.z;
    const r = Math.hypot(dx, dz) + 6 * this.noise.noise(x / 60, z / 60);
    const lifts = 4;
    const top = 150;
    const run = 33;
    const berm = 14;
    let h = 0;
    for (let i = 0; i < lifts; i++) {
      const inner = top + i * (run + berm);
      const outer = inner + run;
      const lift = 25 * clamp01((outer - r) / run);
      h += lift;
    }
    return h;
  }

  /** Height and surface info at pit-polar (rho, theta); x, z must match. */
  sample(rho: number, th: number, x: number, z: number, out: GroundSample = this.tmp): GroundSample {
    if (this.site) return this.siteSample(x, z, out);
    this.profile(rho, th, x, z, out);
    // Haul ramps: a level road cut into (or built onto) the wall, with a berm on the drop side.
    for (const r of [this.up, this.down]) {
      const c = this.rampAt(r, th);
      if (!c) continue;
      const d = rho - c.rho;
      const ad = Math.abs(d);
      if (ad > ROAD_W + ROAD_BLEND) continue;
      let h: number;
      if (ad < ROAD_W) {
        h = c.h + 0.04 * this.noise2.noise(x / 3, z / 3);
        out.road = 1;
        out.face = 0;
        out.ao = 1;
        // Windrow on the inner (drop) edge.
        const bd = d + ROAD_W - 1.4;
        if (bd > -1.3 && bd < 1.3) h += 1.3 * (1 - Math.abs(bd) / 1.3);
      } else {
        const t = smoothstep(ROAD_W, ROAD_W + ROAD_BLEND, ad);
        h = lerp(c.h, out.h, t);
        out.face = Math.max(out.face, Math.min(1, Math.abs(out.h - c.h) / 4) * (1 - t));
        out.ao = Math.min(out.ao, 0.85 + 0.15 * t);
      }
      out.h = h;
    }
    // The loading pad: the -15 m bench cut back into the wall, a notch in the dozer's bench edge.
    const thN = ((th % TAU) + TAU) % TAU;
    const dth = Math.abs(thN - PAD.theta);
    if (dth < PAD.halfWidth + 0.06 && rho < PAD.back + 8 && rho > FACES[3].crest + 4) {
      const w = 1 - smoothstep(PAD.halfWidth - 0.03, PAD.halfWidth + 0.05, dth);
      const target = PAD.h + (0 - PAD.h) * smoothstep(PAD.back, PAD.back + 6, rho) + 0.04 * this.noise2.noise(x / 3, z / 3);
      if (target < out.h && w > 0) {
        out.face = Math.max(out.face * (1 - w), rho > PAD.back ? w : 0);
        out.h = lerp(out.h, target, w);
        if (rho < PAD.back) out.road = Math.max(out.road, w);
      }
    }
    // The dozer's own patch of ground: levelled so its tracks bed in.
    const fx = 1 - smoothstep(2.2, 5.5, Math.abs(x));
    const fz = 1 - smoothstep(4.8, 8.5, Math.abs(z + 0.3));
    if (fx * fz > 0) out.h = lerp(out.h, -0.03, fx * fz);
    // Roads on flat ground: the bench road behind the dozer and the floor loop.
    if (thN > Math.PI / 2 - 0.45 && thN < Math.PI / 2 + 0.6) out.road = Math.max(out.road, 1 - smoothstep(ROAD_W - 2, ROAD_W + 2, Math.abs(rho - BENCH_ROAD_RHO)));
    if (rho < FLOOR_RHO) out.road = Math.max(out.road, 1 - smoothstep(6, 10, Math.abs(rho - FLOOR_LOOP_RHO)));
    return out;
  }

  /**
   * An imported site: its heights inside the survey; outside it, an apron that
   * levels out to the mean height round its edge. Faces where it is steeper than
   * about 37 degrees.
   */
  private siteSample(x: number, z: number, out: GroundSample): GroundSample {
    const s = this.site!;
    const d = s.outside(x, z);
    let h = s.height(x, z);
    let face = 0;
    if (d > 0) {
      const t = smoothstep(0, 70, d);
      h = lerp(h, s.edge, t) + t * (2.2 * this.noise.noise(x / 90, z / 90) + 0.5 * this.noise2.noise(x / 23, z / 23));
    } else face = smoothstep(0.62, 0.95, s.slope(x, z));
    out.h = h;
    out.road = 0;
    out.face = face;
    out.ao = 1 - 0.12 * face;
    return out;
  }

  /** Where the dozer may go: inside the pit's rim, or on an imported site and a little round it. */
  inBounds(x: number, z: number, beyondRim: number): boolean {
    return this.site ? this.site.inside(x, z, 40) : this.toPolar(x, z)[0] < this.rimRho + beyondRim;
  }

  /**
   * Move the sun (dusk and back): bake its shadows over the ground again and
   * into every mesh's vertices. Ground.resun does the tiles near the machine.
   */
  resun(dir: Vector3): void {
    if (dir.equals(this.sunDir)) return;
    this.sunDir.copy(dir);
    const sun = new SunBaker(this, dir);
    finish(sun.survey(this));
    this.sun = sun;
    finish(sun.toMap());
    for (const ch of [...(this.coarse?.chunks ?? []), ...this.outerChunks]) {
      const pos = ch.geo.getAttribute('position');
      const vis = ch.geo.getAttribute('sunVis') as BufferAttribute;
      for (let i = 0; i < pos.count; i++) vis.setX(i, sun.visibility(pos.getX(i), pos.getY(i), pos.getZ(i)));
      vis.needsUpdate = true;
    }
    if (this.coarse) {
      const g = this.coarse.grid;
      for (let v = 0; v < g.vis.length; v++) g.vis[v] = sun.visibility(g.pos[v * 3], g.pos[v * 3 + 1], g.pos[v * 3 + 2]);
    }
  }

  /** Put an imported site in place of the pit (or the pit back, with null) and rebuild the meshes. */
  setSite(site: SiteSurface | null): void {
    this.site = site;
    finish(this.populate());
  }

  /** Hide the pit mesh over (x0, z0)-(x1, z1), where the fine ground patch is drawn. */
  setHole(x0: number, z0: number, x1: number, z1: number): void {
    this.hole.value.set(x0, z0, x1, z1);
  }

  /** Height of the pit mesh as drawn (its triangles, pushed soil included) at (x, z). */
  coarseHeight(x: number, z: number): number {
    const c = this.coarse;
    const [rho, th0] = this.toPolar(x, z);
    const rings = c.rings;
    if (rho >= rings[rings.length - 1]) return this.height(x, z);
    let lo = 0;
    let hi = rings.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rings[mid] <= rho) lo = mid;
      else hi = mid;
    }
    const th = ((th0 % TAU) + TAU) % TAU;
    const j = Math.min(c.cols - 1, Math.floor((th / TAU) * c.cols));
    const nc = c.cols + 1;
    const a = lo * nc + j;
    const b = a + 1;
    const cc = a + nc;
    const d = cc + 1;
    const P = c.grid.pos;
    const tri = (p0: number, p1: number, p2: number, out: number[]): number => {
      const x0 = P[p0 * 3];
      const z0 = P[p0 * 3 + 2];
      const ax = P[p1 * 3] - x0;
      const az = P[p1 * 3 + 2] - z0;
      const bx = P[p2 * 3] - x0;
      const bz = P[p2 * 3 + 2] - z0;
      const px = x - x0;
      const pz = z - z0;
      const den = ax * bz - bx * az || 1e-9;
      const u = (px * bz - bx * pz) / den;
      const v = (ax * pz - px * az) / den;
      out[0] = P[p0 * 3 + 1] * (1 - u - v) + P[p1 * 3 + 1] * u + P[p2 * 3 + 1] * v;
      return Math.min(u, v, 1 - u - v);
    };
    const r1 = [0];
    const r2 = [0];
    const m1 = tri(a, b, cc, r1);
    if (m1 >= -1e-4) return r1[0];
    const m2 = tri(b, d, cc, r2);
    return m2 >= m1 ? r2[0] : r1[0];
  }

  /**
   * Copy pushed soil into the pit mesh over a box (x0, z0)-(x1, z1): height
   * offsets and loose-soil tint from the fine ground, normals recomputed.
   */
  syncCoarse(x0: number, z0: number, x1: number, z1: number, deltaAt: (x: number, z: number) => number, tintAt: (x: number, z: number, out: Color) => number): void {
    const c = this.coarse;
    const g = c.grid;
    const { nr, nc, pos, nor, col } = g;
    const tc = this.tintCol;
    let i0 = nr;
    let i1 = -1;
    let j0 = nc;
    let j1 = -1;
    for (let i = 0; i < nr; i++) {
      for (let j = 0; j < nc; j++) {
        const v = i * nc + j;
        const x = pos[v * 3];
        const z = pos[v * 3 + 2];
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        pos[v * 3 + 1] = c.y0[v] + deltaAt(x, z);
        const t = tintAt(x, z, tc);
        col[v * 3] = c.col0[v * 3] + (tc.r - c.col0[v * 3]) * t;
        col[v * 3 + 1] = c.col0[v * 3 + 1] + (tc.g - c.col0[v * 3 + 1]) * t;
        col[v * 3 + 2] = c.col0[v * 3 + 2] + (tc.b - c.col0[v * 3 + 2]) * t;
        i0 = Math.min(i0, i);
        i1 = Math.max(i1, i);
        j0 = Math.min(j0, j);
        j1 = Math.max(j1, j);
      }
    }
    if (i1 < 0) return;
    // Normals round the changed vertices, from grid neighbours (as in grid()).
    const cols = nc - 1;
    const p = (i: number, j: number, k: number) => pos[(i * nc + (((j % cols) + cols) % cols)) * 3 + k];
    i0 = Math.max(0, i0 - 1);
    i1 = Math.min(nr - 1, i1 + 1);
    j0 = Math.max(0, j0 - 1);
    j1 = Math.min(nc - 1, j1 + 1);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const ip = Math.min(nr - 1, i + 1);
        const im = Math.max(0, i - 1);
        const ax = p(ip, j, 0) - p(im, j, 0);
        const ay = p(ip, j, 1) - p(im, j, 1);
        const az = p(ip, j, 2) - p(im, j, 2);
        const bx = p(i, j + 1, 0) - p(i, j - 1, 0);
        const by = p(i, j + 1, 1) - p(i, j - 1, 1);
        const bz = p(i, j + 1, 2) - p(i, j - 1, 2);
        let nx = by * az - bz * ay;
        let ny = bz * ax - bx * az;
        let nz = bx * ay - by * ax;
        const l = Math.hypot(nx, ny, nz);
        if (l < 1e-9 || c.rings[i] < 1e-3) {
          nx = 0;
          ny = 1;
          nz = 0;
        } else {
          const s = ny < 0 ? -1 / l : 1 / l;
          nx *= s;
          ny *= s;
          nz *= s;
        }
        const v = i * nc + j;
        nor[v * 3] = nx;
        nor[v * 3 + 1] = ny;
        nor[v * 3 + 2] = nz;
      }
    }
    // Copy into the chunk meshes that hold any of it.
    for (const ch of c.chunks) {
      const a0 = Math.max(i0, ch.r0);
      const a1 = Math.min(i1, ch.r0 + ch.h - 1);
      const b0 = Math.max(j0, ch.c0);
      const b1 = Math.min(j1, ch.c0 + ch.w - 1);
      if (a0 > a1 || b0 > b1) continue;
      const P = ch.geo.getAttribute('position') as BufferAttribute;
      const N = ch.geo.getAttribute('normal') as BufferAttribute;
      const C = ch.geo.getAttribute('color') as BufferAttribute;
      for (let i = a0; i <= a1; i++) {
        for (let j = b0; j <= b1; j++) {
          const src = i * nc + j;
          const dst = (i - ch.r0) * ch.w + (j - ch.c0);
          P.setY(dst, pos[src * 3 + 1]);
          N.setXYZ(dst, nor[src * 3], nor[src * 3 + 1], nor[src * 3 + 2]);
          C.setXYZ(dst, col[src * 3], col[src * 3 + 1], col[src * 3 + 2]);
        }
      }
      P.needsUpdate = N.needsUpdate = C.needsUpdate = true;
      ch.geo.computeBoundingSphere();
    }
  }

  /**
   * Level of detail for the pit mesh, from where the dozer is: sectors of the
   * pit round to the far side are drawn with half or a quarter of the columns
   * (they're 120 m or more away), so about half the pit's triangles go.
   */
  updateLod(x: number, z: number): void {
    const c = this.coarse;
    if (!c) return;
    const [, th] = this.toPolar(x, z);
    const set = (chunks: Chunk[], cols: number) => {
      for (const ch of chunks) {
        if (!ch.mesh) continue;
        const mid = ((ch.c0 + (ch.w - 1) / 2) / cols) * TAU;
        let d = Math.abs(mid - th) % TAU;
        if (d > Math.PI) d = TAU - d;
        const level = Math.min(ch.lods.length - 1, d < LOD_NEAR ? 0 : d < LOD_FAR ? 1 : 2);
        ch.mesh.geometry = ch.lods[level];
      }
    };
    set(c.chunks, c.cols);
    set(this.outerChunks, 768);
  }

  /**
   * Everything at its coarsest, for the 360 cameras: within 48 m of the dozer
   * the fine ground covers the pit mesh anyway, and beyond that they see little.
   * updateLod puts it back.
   */
  coarsest(): void {
    for (const ch of [...(this.coarse?.chunks ?? []), ...this.outerChunks]) if (ch.mesh) ch.mesh.geometry = ch.lods[ch.lods.length - 1];
  }

  /**
   * For the holo table, seen at so many pixels a metre: the same detail all round (updateLod puts it
   * back), its columns doubled as long as they stay under `widest` pixels, and nothing beyond the pit.
   * Returns the level taken (0: all of it).
   */
  forTable(perMetre: number, widest: number): number {
    const c = this.coarse;
    if (!c) return 0;
    // A column's width where the table's disc ends.
    const column = (TAU * 260 * KX) / c.cols;
    const level = column * 4 * perMetre < widest ? 2 : column * 2 * perMetre < widest ? 1 : 0;
    for (const ch of c.chunks) if (ch.mesh) ch.mesh.geometry = ch.lods[Math.min(level, ch.lods.length - 1)];
    this.showBeyond(false);
    return level;
  }

  private holeWas: Vector4 | null = null;
  /** The pit mesh drawn right through where the fine patch lies, or open there again. */
  closeHole(closed: boolean): void {
    const v = this.hole.value;
    if (closed && !this.holeWas) {
      this.holeWas = v.clone();
      v.set(1, 1, -1, -1);
    } else if (!closed && this.holeWas) {
      v.copy(this.holeWas);
      this.holeWas = null;
    }
  }

  /** The ground beyond the pit's rim, drawn or not. */
  showBeyond(on: boolean): void {
    for (const ch of this.outerChunks) if (ch.mesh) ch.mesh.visible = on;
  }

  /** Builds the visible ground: pit mesh (chunked for culling), outer ground, sump pond. In steps: it is a third of the mine's making. */
  *build(sunDir: Vector3, gravel: Texture, rock: Texture): Generator<void, Group> {
    const group = new Group();
    group.name = 'terrain';
    this.group = group;
    this.mat = terrainMaterial(gravel, rock, this.hole);
    this.patchMaterial = terrainMaterial(gravel, rock, null);
    this.patchMaterial.polygonOffset = true;
    this.patchMaterial.polygonOffsetFactor = -1;
    this.patchMaterial.polygonOffsetUnits = -2;
    this.sunDir.copy(sunDir);
    yield* this.populate();
    return group;
  }

  /** (Re)make the meshes and the baked sun from the ground as it is now: the pit, or an imported site. */
  private *populate(): Generator<void, void> {
    const group = this.group;
    const mat = this.mat;
    const site = this.site;
    for (const ch of [...(this.coarse?.chunks ?? []), ...this.outerChunks]) for (const g of ch.lods) g.dispose();
    for (const o of [...group.children]) {
      group.remove(o);
      if (o instanceof Mesh && o.userData.pond) o.geometry.dispose();
    }
    this.outerChunks = [];
    const sunVis = new SunBaker(this, this.sunDir);
    yield* sunVis.survey(this);
    this.sun = sunVis;
    yield* sunVis.toMap();

    // Pit mesh rings: dense on benches near the dozer and at every toe, crest and berm.
    const rings = new Set<number>();
    if (site) {
      // A site: even rings (1.5 m where it is, coarser beyond).
      const reach = Math.max(...[site.box.x0, site.box.x1].map((x) => Math.abs(x) / KX), Math.abs(site.box.z0 - PZ), Math.abs(site.box.z1 - PZ));
      for (let r = 0; r <= Math.min(430, reach + 20); r += 1.5) rings.add(r);
      for (let r = Math.min(430, reach + 20) + 4; r < 440; r += 4) rings.add(r);
    } else {
      for (let r = 0; r <= FLOOR_RHO; r += 4) rings.add(r);
      for (let r = FLOOR_RHO; r <= this.rimRho + 4; r += 2) rings.add(r);
      for (let r = DOZER_CREST - 16; r <= FACES[5].toe + 2; r += 1) rings.add(r);
      for (const f of this.faces) for (const o of [-2, -0.8, 0, 1.25, 2.5, 3.75, 5, 5.6, 6.6, 7.4, 8.5]) rings.add(f.toe + o);
      for (let r = this.rimRho + 6; r < 440; r += 6) rings.add(r);
    }
    rings.add(440); // the outer mesh starts on this exact ring
    const pitRings = dedupe([...rings].sort((a, b) => a - b), 0.35);
    const outerRings: number[] = [440];
    for (let r = 440; r < 9000; ) {
      r *= r < 1500 ? 1.03 : 1.07;
      outerRings.push(Math.min(9000, r));
    }

    const pit = yield* this.grid(pitRings, 1024, sunVis);
    yield;
    const chunks = chunk(pit, 32, site ? [] : [pitRings.findIndex((r) => r >= DOZER_CREST)]);
    for (const c of chunks) {
      c.mesh = mesh(c.geo, mat);
      group.add(c.mesh);
    }
    const ys = new Float32Array(pit.nr * pit.nc);
    for (let v = 0; v < ys.length; v++) ys[v] = pit.pos[v * 3 + 1];
    this.coarse = { rings: pitRings, cols: 1024, grid: pit, y0: ys, col0: pit.col.slice(), chunks };
    yield;
    const outer = yield* this.grid(outerRings, 768, null);
    yield;
    this.outerChunks = chunk(outer, 16, []);
    for (const c of this.outerChunks) {
      c.mesh = mesh(c.geo, mat);
      group.add(c.mesh);
    }

    if (site) return;
    // Sump pond on the pit floor: still, reflective water.
    const pond = new Mesh(
      new CircleGeometry(1, 48),
      new MeshStandardMaterial({ color: '#33403a', roughness: 0.04, metalness: 0, envMapIntensity: 1.1 }),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(SUMP.x, SUMP_LEVEL, SUMP.z);
    pond.scale.set(SUMP.rx * 1.3, SUMP.rz * 1.3, 1);
    pond.receiveShadow = true;
    pond.userData.pond = true;
    group.add(pond);
  }

  /** A polar grid (rings x cols) with positions, normals, colours and baked sun visibility. */
  private *grid(rings: number[], cols: number, sun: SunBaker | null): Generator<void, GridData> {
    const nr = rings.length;
    const nc = cols + 1;
    const pos = new Float32Array(nr * nc * 3);
    const info = new Float32Array(nr * nc * 3); // road, face, ao
    const s: GroundSample = { h: 0, road: 0, face: 0, ao: 1 };
    for (let i = 0; i < nr; i++) {
      if (i % 4 === 0) yield;
      for (let j = 0; j < nc; j++) {
        const th = ((j % cols) / cols) * TAU;
        const [x, z] = this.polarToXZ(rings[i], th);
        this.sample(rings[i], th, x, z, s);
        const k = (i * nc + j) * 3;
        pos[k] = x;
        pos[k + 1] = s.h;
        pos[k + 2] = z;
        info[k] = s.road;
        info[k + 1] = s.face;
        info[k + 2] = s.ao;
      }
    }
    // Normals from grid neighbours (seamless across chunks and the theta seam).
    const nor = new Float32Array(nr * nc * 3);
    const a = new Vector3();
    const b = new Vector3();
    const n = new Vector3();
    const P = (i: number, j: number, v: Vector3) => {
      const jj = ((j % cols) + cols) % cols;
      const k = (i * nc + jj) * 3;
      return v.set(pos[k], pos[k + 1], pos[k + 2]);
    };
    const p1 = new Vector3();
    const p2 = new Vector3();
    for (let i = 0; i < nr; i++) {
      if (i % 16 === 0) yield;
      for (let j = 0; j < nc; j++) {
        a.subVectors(P(Math.min(nr - 1, i + 1), j, p1), P(Math.max(0, i - 1), j, p2));
        b.subVectors(P(i, j + 1, p1), P(i, j - 1, p2));
        n.crossVectors(b, a).normalize();
        if (rings[i] < 1e-3 || n.lengthSq() < 0.5) n.set(0, 1, 0);
        if (n.y < 0) n.negate();
        const k = (i * nc + j) * 3;
        nor[k] = n.x;
        nor[k + 1] = n.y;
        nor[k + 2] = n.z;
      }
    }
    // Colours: rock strata on faces, compacted dirt on benches, lighter haul roads.
    const col = new Float32Array(nr * nc * 3);
    const vis = new Float32Array(nr * nc);
    const c = new Color();
    for (let v = 0; v < nr * nc; v++) {
      if (v % 4096 === 0) yield;
      const k = v * 3;
      const x = pos[k];
      const y = pos[k + 1];
      const z = pos[k + 2];
      this.colourAt(x, y, z, nor[k + 1], info[k], info[k + 1], c);
      const ao = info[k + 2];
      col[k] = c.r * ao;
      col[k + 1] = c.g * ao;
      col[k + 2] = c.b * ao;
      vis[v] = sun ? sun.visibility(x, y, z) : 1;
    }
    return { pos, nor, col, vis, nr, nc };
  }

  private readonly strata = ['#b07b4e', '#8a5a3b', '#c29b6c', '#7a6656', '#a35f38', '#c9a77b', '#6e5b4a', '#a9784d', '#b98c5f', '#86654a'].map((s) => new Color(s));
  private readonly benchCol = new Color('#a6835d');
  private readonly roadCol = new Color('#b59874');
  private readonly floorCol = new Color('#7c624b');
  private readonly soilCol = new Color('#a8865c');
  private readonly scrubCol = new Color('#7b7446');
  private readonly farCol = new Color('#857a70');

  colourAt(x: number, y: number, z: number, ny: number, road: number, face: number, out: Color): void {
    // Strata: layers by height, gently undulating, a few metres thick.
    const yy = y + 2.5 * this.noise.noise(x / 140, z / 140) + 0.8 * this.noise2.noise(x / 25, z / 25);
    const band = Math.floor((yy + 200) / 3.7);
    const sa = this.strata[(band * 7 + 3) % this.strata.length];
    const sb = this.strata[((band + 1) * 7 + 3) % this.strata.length];
    const frac = (yy + 200) / 3.7 - band;
    out.copy(sa).lerp(sb, smoothstep(0.75, 1, frac));
    const steep = clamp01(Math.max(face, smoothstep(0.85, 0.55, ny)));
    const R = Math.hypot(x, z);
    if (this.site) {
      // An imported site: its own colours where the survey had them, else bare ground, rock on the faces.
      const s = this.site;
      const flat = this.tintCol.copy(this.soilCol).lerp(this.benchCol, 0.5);
      const scrub = smoothstep(0.2, 0.6, this.noise2.noise(x / 70, z / 70));
      const d = s.outside(x, z);
      if (d > 0) flat.lerp(this.scrubCol, scrub * 0.5 * smoothstep(0, 40, d));
      out.lerp(flat, 1 - steep * 0.75);
      if (s.colour(x, z, this.siteCol)) out.lerp(this.siteCol, 0.85 * (1 - steep * 0.4));
      out.lerp(this.farCol, smoothstep(1500, 5000, R));
      out.multiplyScalar(1 + 0.07 * this.noise2.noise(x / 11, z / 11));
      return;
    }
    if (y > RIM_H - 1 && this.toPolar(x, z)[0] > this.rimRho + 2) {
      // Natural ground beyond the rim, scrubby, fading to hazy far land.
      const scrub = smoothstep(0.2, 0.6, this.noise2.noise(x / 70, z / 70));
      const flat = new Color().copy(this.soilCol).lerp(this.scrubCol, scrub * 0.6);
      out.lerp(flat, 1 - steep * 0.6);
      out.lerp(this.farCol, smoothstep(1500, 5000, R));
      return;
    }
    const benchTone = y < FLOOR_H + 3 ? this.floorCol : this.benchCol;
    const flat = new Color().copy(benchTone).lerp(out, 0.22);
    out.lerp(flat, 1 - steep);
    if (road > 0) {
      // Wheel paths: slightly darker stripes along the lanes.
      out.lerp(this.roadCol, road * (1 - steep) * 0.8);
    }
    // Sand and clay showing through on the benches.
    const p = this.patch(x, z);
    const w = Math.max(smoothstep(PATCH - 0.08, PATCH + 0.04, p), smoothstep(PATCH - 0.08, PATCH + 0.04, -p));
    if (w > 0 && road < 0.5 && y >= FLOOR_H + 3) {
      const s = SOILS[p > 0 ? SAND : CLAY];
      out.lerp(s.bank, w * s.tint * (1 - steep));
    }
    const mottle = 1 + 0.08 * this.noise2.noise(x / 11, z / 11);
    out.multiplyScalar(mottle);
  }

  private readonly tintCol = new Color();
  private readonly siteCol = new Color();

  /** Patches of sand (high) and clay (low) on the benches; 0 round the dozer's start and in the training yards. */
  private patch(x: number, z: number): number {
    const fade = smoothstep(28, 45, Math.hypot(x, z));
    if (fade <= 0 || (!this.site && inYard(x, z, 6))) return 0;
    return fade * (this.noise3.noise(x / 38, z / 38) + 0.25 * this.noise2.noise(x / 9 + 3, z / 9));
  }

  /**
   * What the ground is made of in place at (x, y, z) (see soil.ts): rock in the faces,
   * road base on the roads, wet clay on the pit floor, earth on the benches with
   * patches of sand and clay.
   */
  soilAt(x: number, y: number, z: number, road: number, face: number): number {
    if (face > 0.5) return ROCK;
    if (road > 0.5) return COMPACTED;
    if (this.site) {
      // A site: earth, with sand and clay in patches (what a survey can't tell).
      const p = this.patch(x, z) * 0.8;
      return p > PATCH ? SAND : p < -PATCH ? CLAY : SOIL;
    }
    if (y < FLOOR_H + 3) return CLAY;
    if (y > RIM_H - 1 && this.toPolar(x, z)[0] > this.rimRho + 2) return SOIL;
    const p = this.patch(x, z);
    return p > PATCH ? SAND : p < -PATCH ? CLAY : SOIL;
  }
}

/** Patch noise past this shows sand (or, below minus this, clay). */
const PATCH = 0.42;

interface Chunk {
  geo: BufferGeometry;
  /** The same vertices drawn with every 2nd and every 4th column (far away), and the mesh showing one. */
  lods: BufferGeometry[];
  mesh: Mesh | null;
  /** First ring and column of the grid it was cut from, and its size in vertices. */
  r0: number;
  c0: number;
  w: number;
  h: number;
}

interface Coarse {
  rings: number[];
  cols: number;
  grid: GridData;
  /** Heights and colours as generated, before any soil was pushed. */
  y0: Float32Array;
  col0: Float32Array;
  chunks: Chunk[];
}

interface GridData {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  vis: Float32Array;
  nr: number;
  nc: number;
}

function dedupe(sorted: number[], eps: number): number[] {
  const out: number[] = [];
  for (const r of sorted) if (r >= 0 && (out.length === 0 || r - out[out.length - 1] > eps)) out.push(r);
  return out;
}

/** Split a grid into sectors (columns) and bands (at ring indices) for frustum culling. */
function chunk(g: GridData, sectors: number, splits: number[]): Chunk[] {
  const out: Chunk[] = [];
  const cols = g.nc - 1;
  const per = cols / sectors;
  const bands = [0, ...splits.filter((s) => s > 0), g.nr - 1];
  for (let b = 0; b < bands.length - 1; b++) {
    const r0 = bands[b];
    const r1 = bands[b + 1];
    for (let s = 0; s < sectors; s++) {
      const c0 = s * per;
      const c1 = c0 + per;
      const w = c1 - c0 + 1;
      const h = r1 - r0 + 1;
      const pos = new Float32Array(w * h * 3);
      const nor = new Float32Array(w * h * 3);
      const col = new Float32Array(w * h * 3);
      const vis = new Float32Array(w * h);
      for (let i = 0; i < h; i++) {
        for (let j = 0; j < w; j++) {
          const src = (r0 + i) * g.nc + c0 + j;
          const dst = i * w + j;
          pos.set(g.pos.subarray(src * 3, src * 3 + 3), dst * 3);
          nor.set(g.nor.subarray(src * 3, src * 3 + 3), dst * 3);
          col.set(g.col.subarray(src * 3, src * 3 + 3), dst * 3);
          vis[dst] = g.vis[src];
        }
      }
      const idx = new Uint32Array((w - 1) * (h - 1) * 6);
      let n = 0;
      for (let i = 0; i < h - 1; i++) {
        for (let j = 0; j < w - 1; j++) {
          const a = i * w + j;
          const b2 = a + 1;
          const c = a + w;
          const d = c + 1;
          // Wound so the faces point up: (theta step) x (outward step) = +y.
          idx[n++] = a;
          idx[n++] = b2;
          idx[n++] = c;
          idx[n++] = b2;
          idx[n++] = d;
          idx[n++] = c;
        }
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      geo.setAttribute('normal', new BufferAttribute(nor, 3));
      geo.setAttribute('color', new BufferAttribute(col, 3));
      geo.setAttribute('sunVis', new BufferAttribute(vis, 1));
      geo.setIndex(new BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      // Coarser versions sharing the vertices: every ring kept (so the band seams match), fewer columns.
      // The sector edges are on every level, so neighbours at different levels meet without cracks.
      const lods = [geo];
      for (const step of [2, 4]) {
        if ((w - 1) % step) break;
        const li = new Uint32Array(((w - 1) / step) * (h - 1) * 6);
        let m = 0;
        for (let i = 0; i < h - 1; i++) {
          for (let j = 0; j < w - 1; j += step) {
            const a = i * w + j;
            const b2 = a + step;
            const c = a + w;
            const d = c + step;
            li[m++] = a;
            li[m++] = b2;
            li[m++] = c;
            li[m++] = b2;
            li[m++] = d;
            li[m++] = c;
          }
        }
        const lg = new BufferGeometry();
        for (const name of ['position', 'normal', 'color', 'sunVis']) lg.setAttribute(name, geo.getAttribute(name));
        lg.setIndex(new BufferAttribute(li, 1));
        lg.boundingSphere = geo.boundingSphere; // the same sphere: kept up to date with the soil
        lods.push(lg);
      }
      out.push({ geo, r0, c0, w, h, lods, mesh: null });
    }
  }
  return out;
}

function mesh(g: BufferGeometry, mat: MeshStandardMaterial): Mesh {
  const m = new Mesh(g, mat);
  m.receiveShadow = true;
  m.castShadow = false;
  return m;
}

/**
 * Baked sun shadows for the pit (bench faces shading the benches below):
 * marches toward the sun over a height grid. Soft edges from the closest miss.
 */
export class SunBaker {
  private readonly cell = 2;
  private readonly x0: number;
  private readonly z0: number;
  private readonly w: number;
  private readonly h: number;
  private readonly hgt: Float32Array;
  private readonly dir: [number, number];
  private readonly rise: number;

  /** Rays stop above this height (nothing higher to hit). */
  private readonly top: number;

  constructor(t: Terrain, sun: Vector3) {
    const s = t.site;
    if (s) {
      const b = s.box;
      this.x0 = b.x0 - 80;
      this.z0 = b.z0 - 80;
      this.w = Math.ceil((b.x1 - b.x0 + 160) / this.cell) + 1;
      this.h = Math.ceil((b.z1 - b.z0 + 160) / this.cell) + 1;
      this.top = Math.max(s.hi, s.edge + 3);
    } else {
      const ext = KX * (t.rimRho + 40);
      this.x0 = -ext;
      this.z0 = PZ - (t.rimRho + 40);
      this.w = Math.ceil((2 * ext) / this.cell) + 1;
      this.h = Math.ceil((2 * (t.rimRho + 40)) / this.cell) + 1;
      this.top = RIM_H;
    }
    this.hgt = new Float32Array(this.w * this.h);
    const horiz = Math.hypot(sun.x, sun.z);
    this.dir = [sun.x / horiz, sun.z / horiz];
    this.rise = sun.y / horiz;
  }

  /** The heights it casts over: once, before anything is asked of it. */
  *survey(t: Terrain): Generator<void, void> {
    for (let j = 0; j < this.h; j++) {
      if (j % 8 === 0) yield;
      for (let i = 0; i < this.w; i++) this.hgt[j * this.w + i] = t.height(this.x0 + i * this.cell, this.z0 + j * this.cell);
    }
  }

  private at(x: number, z: number): number {
    const fx = (x - this.x0) / this.cell;
    const fz = (z - this.z0) / this.cell;
    if (fx < 0 || fz < 0 || fx >= this.w - 1 || fz >= this.h - 1) return -1e9;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const k = j * this.w + i;
    const a = this.hgt[k] + (this.hgt[k + 1] - this.hgt[k]) * tx;
    const b = this.hgt[k + this.w] + (this.hgt[k + this.w + 1] - this.hgt[k + this.w]) * tx;
    return a + (b - a) * tz;
  }

  /**
   * The sun 1.6 m over the ground, every 4 m, into SUN_MAP for the machines
   * and props (they are lit by the same baked shadows as the ground).
   */
  *toMap(): Generator<void, void> {
    const step = 2;
    const w = Math.ceil(this.w / step);
    const h = Math.ceil(this.h / step);
    const data = new Uint8Array(w * h);
    const cell = this.cell * step;
    for (let j = 0; j < h; j++) {
      if (j % 8 === 0) yield;
      for (let i = 0; i < w; i++) {
        const x = this.x0 + i * cell;
        const z = this.z0 + j * cell;
        data[j * w + i] = Math.round(255 * this.visibility(x, this.at(x, z) + 1.6, z));
      }
    }
    const tex = new DataTexture(data, w, h, RedFormat, UnsignedByteType);
    tex.unpackAlignment = 1; // one byte a texel: rows aren't padded to 4
    tex.magFilter = tex.minFilter = LinearFilter;
    tex.needsUpdate = true;
    const old = SUN_MAP.tex.value;
    SUN_MAP.tex.value = tex;
    if (old instanceof DataTexture && old.image.width > 1) old.dispose();
    // Texel centres on the samples: the box starts half a cell before the first.
    SUN_MAP.box.value.set(this.x0 - cell / 2, this.z0 - cell / 2, 1 / (w * cell), 1 / (h * cell));
  }

  visibility(x: number, y: number, z: number): number {
    if (y > this.top + 2) return 1;
    let vis = 1;
    let t = 1.2;
    const maxT = (this.top + 20 - y) / this.rise;
    while (t < maxT) {
      const ray = y + 0.35 + t * this.rise;
      const g = this.at(x + this.dir[0] * t, z + this.dir[1] * t);
      if (g < -1e8) break;
      vis = Math.min(vis, clamp01(((ray - g) / t) * 9));
      if (vis <= 0) return 0;
      t += Math.max(1, t * 0.06);
    }
    return vis;
  }
}

/** Mine metres per unit of the view (1, or the sand table's scale): the bump is sized in the mine's metres. */
export const VIEW_SCALE = { value: 1 };

/**
 * The ground as the holo table's laser draws it (scene/room/HoloTable.ts), all in mine metres:
 *  - uLaser: the strength of the laser look, and the radius of its wave (inside it: laser; outside: as it is; negative: the other way round);
 *  - uLaserAt: the wave's centre (x, z), a contour's step in height, the grid's step;
 *  - uGroundMark: what the ground writes as its alpha (1 on screen; less in the table's picture, to tell it from machines).
 */
export const LASER = {
  uLaser: { value: new Vector2(0, 0) },
  uLaserAt: { value: new Vector4(0, 0, 5, 50) },
  uGroundMark: { value: 1 },
};

const LASER_PARS = `
uniform vec2 uLaser;
uniform vec4 uLaserAt;
uniform float uGroundMark;
float laserLine(float v, float px) { float w = max(fwidth(v), 1e-5); return (1.0 - smoothstep(px - 0.5, px + 0.7, abs(fract(v - 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.22, 0.55, w)); }
`;
const LASER_FRAGMENT = `
#include <opaque_fragment>
if (uLaser.x > 0.0) {
  float away = distance(vTPos.xz, uLaserAt.xy);
  float edge = abs(uLaser.y);
  float outside = smoothstep(edge * 0.97 - 1.0, edge + 1.0, away);
  float on = uLaser.x * (uLaser.y < 0.0 ? outside : 1.0 - outside);
  if (on > 0.001) {
    vec3 gn = normalize(vTNorm);
    float steep = 1.0 - abs(gn.y);
    float high = clamp((vTPos.y + 80.0) / 130.0, 0.0, 1.0);
    // Contours: a heavy one at each bench (15 m), light ones between where there is room for them.
    float major = laserLine(vTPos.y / 15.0 + 0.02, 0.8);
    float minor = laserLine(vTPos.y / uLaserAt.z + 0.02, 0.35);
    float keep = smoothstep(0.0, 0.10, steep);
    float grid = max(laserLine(vTPos.x / uLaserAt.w, 0.2), laserLine(vTPos.z / uLaserAt.w, 0.2));
    float shade = clamp(dot(gn, normalize(vec3(-0.5, 0.75, 0.45))), 0.0, 1.0);
    // The body stays dark, so that the lines are the light: only slopes turned to the light and the rim come up.
    vec3 low = vec3(0.004, 0.022, 0.060);
    vec3 top = vec3(0.010, 0.070, 0.105);
    vec3 body = mix(low, top, high) * (0.25 + 1.9 * pow(shade, 3.0));
    body += dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) * vec3(0.012, 0.05, 0.06);
    vec3 line = mix(vec3(0.06, 0.42, 0.95), vec3(0.42, 1.30, 1.25), high);
    vec3 laser = body + line * (major * keep * 1.05 + minor * keep * 0.30 + grid * 0.07) + line * smoothstep(0.12, 0.7, steep) * (0.10 + 0.22 * shade);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, laser, on);
  }
}
gl_FragColor.a *= uGroundMark;
`;

/**
 * Terrain shading: vertex colour (strata, roads, AO) x triplanar detail (gravel
 * from above, bedded rock on the faces), bump from the detail height, and the
 * baked sun visibility applied to sunlight only.
 */
function terrainMaterial(gravel: Texture, rock: Texture, hole: { value: Vector4 } | null): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.75 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tGravel = { value: gravel };
    sh.uniforms.tRock = { value: rock };
    sh.uniforms.uViewScale = VIEW_SCALE;
    Object.assign(sh.uniforms, LASER);
    if (hole) sh.uniforms.uHole = hole;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sunVis;\nvarying float vSunVis;\nvarying vec3 vTPos;\nvarying vec3 vTNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSunVis = sunVis;\nvTPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTNorm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform sampler2D tGravel;\nuniform sampler2D tRock;\nuniform float uViewScale;\nvarying float vSunVis;\nvarying vec3 vTPos;\nvarying vec3 vTNorm;\nfloat detH = 0.5;${LASER_PARS}${hole ? '\nuniform vec4 uHole;' : ''}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        // Where the fine patch is drawn, this mesh steps aside.
        hole ? '#include <clipping_planes_fragment>\nif (vTPos.x > uHole.x && vTPos.x < uHole.z && vTPos.z > uHole.y && vTPos.z < uHole.w) discard;' : '#include <clipping_planes_fragment>',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 wn = normalize(vTNorm);
          vec3 bw = pow(abs(wn), vec3(6.0));
          bw /= (bw.x + bw.y + bw.z);
          vec4 tTop = texture2D(tGravel, vTPos.xz / 3.2);
          vec4 tTopFar = texture2D(tGravel, vTPos.xz / 41.0 + 0.37);
          vec4 tX = texture2D(tRock, vec2(vTPos.z / 9.0, vTPos.y / 5.0));
          vec4 tZ = texture2D(tRock, vec2(vTPos.x / 9.0, vTPos.y / 5.0));
          vec4 det = tTop * bw.y + tX * bw.x + tZ * bw.z;
          float macro = mix(0.82, 1.18, tTopFar.g);
          diffuseColor.rgb *= det.rgb * 1.32 * mix(1.0, macro, bw.y);
          detH = det.a;
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 vSigmaX = dFdx(-vViewPosition);
          vec3 vSigmaY = dFdy(-vViewPosition);
          vec3 R1 = cross(vSigmaY, normal);
          vec3 R2 = cross(normal, vSigmaX);
          float fDet = dot(vSigmaX, R1);
          float fade = 1.0 - smoothstep(30.0, 120.0, length(vViewPosition) * uViewScale);
          vec2 dH = vec2(dFdx(detH), dFdy(detH)) * 0.03 * fade / uViewScale;
          vec3 vGrad = sign(fDet) * (dH.x * R1 + dH.y * R2);
          normal = normalize(abs(fDet) * normal - vGrad);
        }`,
      )
      .replace('#include <opaque_fragment>', LASER_FRAGMENT)
      // Expand the lights chunk here so the baked visibility dims sunlight only (not sky light).
      .replace(
        '#include <lights_fragment_begin>',
        ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= vSunVis;'),
      );
  };
  mat.customProgramCacheKey = () => (hole ? 'mine-terrain' : 'mine-terrain-patch');
  return mat;
}
