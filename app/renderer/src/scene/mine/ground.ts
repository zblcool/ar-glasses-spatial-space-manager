import { BufferAttribute, BufferGeometry, Color, Mesh } from 'three';
import { clamp01, Simplex } from './noise';
import { looseOf, reposeSteps, RIPPED as RIPPED_ID, ripped, SOIL as EARTH, SOILS, standSteps, type SoilType } from './soil';
import type { GroundSample, Terrain } from './terrain';

/** Ground cell size (m). */
export const CELL = 0.5;
/** Tiles of TS x TS corners. */
const TS = 32;
const TSHIFT = 5;
const TMASK = 31;
/** Fine patch: N x N cells round the dozer. */
const N = 192;
export const PATCH_HALF = (N * CELL) / 2;
/** Move the patch when the dozer is this far from its centre (either axis). */
const RECENTRE = 20;
/** The patch's rim hangs down this far, so no crack shows where it meets the pit mesh. */
const SKIRT = 0.8;
/** How far inside the patch's rim the pit mesh is hidden (m). */
const HOLE_INSET = 0.3;
/** Largest height step between neighbouring corners that loose material of each kind holds (its angle of repose). */
const REPOSE = reposeSteps(CELL);
/** Largest height step a face cut into each kind in place holds for a while (block E6). */
const STAND = standSteps(CELL);
/** A cut face steeper than it stands falls in over about this (s); one between that and the loose angle of repose ravels over this. */
const FALL_T = 0.3;
const RAVEL_T = 4;
/** A cohesive soil's cut under its critical height (block E10) only ravels over this (s): it stands through the work. */
const HOLD_T = 7200;
/** How far round a face its cut's full depth is looked for, and spoil heaped by its edge (corners). */
const DEEP_R = 3;
const EDGE_R = 2;
/** Firm ground counts as dug (a cut face, not the pit's own benches) once this much lower than it was made (m). */
const DUG = 0.03;
/** Time a frame may spend making tiles ahead for the places the patch may jump to (ms). */
const WARM_MS = 2;
/** Largest soil-step window (corners per side). */
const WIN = 56;

/** The blade's cutting edge, as the soil sees it. All in the mine frame, x/z vectors are unit length. */
export interface Blade {
  /** Middle of the cutting edge. */
  cx: number;
  cz: number;
  /** Along the edge, left to right. */
  ux: number;
  uz: number;
  /** Forward (the way the blade pushes). */
  vx: number;
  vz: number;
  halfW: number;
  /** Edge height at its left and right ends. */
  yL: number;
  yR: number;
  /** Height of the moldboard above its edge. */
  top: number;
}

export interface PushResult {
  /** Loose soil held against the blade (m^3). */
  load: number;
  /** Its weight per cubic metre (t), and what most of it is (soil.ts). */
  density: number;
  loadSoil: number;
  /** Soil cut this step (m^3). */
  cut: number;
  /** Area changed this step (x0, z0, x1, z1), if any. */
  area: [number, number, number, number] | null;
}

class Tile {
  readonly base = new Float32Array(TS * TS);
  /** Change from the generated ground: dug (negative) or heaped (positive). */
  readonly delta = new Float32Array(TS * TS);
  /** Thickness of loose soil on top, free to slide to its angle of repose. */
  readonly loose = new Float32Array(TS * TS);
  /** Thickness of compacted soil at the top of the firm ground below that (tracked over; block E6). */
  readonly comp = new Float32Array(TS * TS);
  /** What that compacted soil is (soil.ts). */
  readonly cmat = new Uint8Array(TS * TS);
  /** Cut by the work (the bucket, or a face that gave way): its faces may fall in (block E6). */
  readonly cut = new Uint8Array(TS * TS);
  readonly col = new Float32Array(TS * TS * 3);
  readonly vis = new Float32Array(TS * TS);
  /** What the ground is made of in place, and what lies loose on it (soil.ts). */
  readonly mat = new Uint8Array(TS * TS);
  readonly lmat = new Uint8Array(TS * TS);
  /** How much of its material's colour a corner laid out by hand shows (the terrain's colours have the natural ones already). */
  readonly tint = new Float32Array(TS * TS);
}

/**
 * The ground the dozer works: a height field on a 0.5 m grid, generated from
 * the terrain on demand in 16 m tiles, plus everything pushed about since.
 *
 * Round the dozer it is drawn as a fine mesh (the patch), which moves along
 * with it; the coarse pit mesh steps aside there (a hole in its shader) and
 * gets the pushed soil copied in when the patch moves on.
 *
 * Soil: the blade cuts whatever stands above its edge and carries it forward;
 * loose soil then slides until no slope is steeper than its angle of repose,
 * except through the blade, so it heaps in front and spills off the ends.
 */
/** What sculpt() lays at a corner: the firm ground's height, the loose soil on it, what they are made of. */
export interface Sculpted {
  firm: number;
  loose: number;
  soil?: number;
  lsoil?: number;
  tint?: number;
}

export class Ground {
  readonly mesh: Mesh;
  private readonly tiles = new Map<number, Tile>();
  private lastKey = NaN;
  private lastTile: Tile | null = null;
  private readonly s: GroundSample = { h: 0, road: 0, face: 0, ao: 1 };
  private readonly c = new Color();

  // Patch: min corner (global indices), vertex arrays.
  private pi0 = 0;
  private pj0 = 0;
  private readonly geo: BufferGeometry;
  private readonly pos: Float32Array;
  private readonly nor: Float32Array;
  private readonly col: Float32Array;
  private readonly vis: Float32Array;
  private readonly skirtOf: Int32Array;
  private readonly NV = (N + 1) * (N + 1);
  /** Changed corners (global indices) not yet drawn. */
  private readonly dirty = { i0: Infinity, i1: -Infinity, j0: Infinity, j1: -Infinity };
  /** Changed area (m) not yet copied into the pit mesh. */
  private readonly stale = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };

  // Soil-step window.
  private readonly H = new Float32Array(WIN * WIN);
  private readonly D = new Float32Array(WIN * WIN);
  private readonly L = new Float32Array(WIN * WIN);
  private readonly U = new Float32Array(WIN * WIN);
  private readonly V = new Float32Array(WIN * WIN);
  /** settle(): each corner's deepest cut round it (m below the ground as made), the most spoil round it (m), a pass's scratch. */
  private readonly DP = new Float32Array(WIN * WIN);
  private readonly SU = new Float32Array(WIN * WIN);
  private readonly MX = new Float32Array(WIN * WIN);
  private readonly M = new Uint8Array(WIN * WIN);
  private readonly LM = new Uint8Array(WIN * WIN);
  private readonly CM = new Uint8Array(WIN * WIN);

  constructor(private readonly terrain: Terrain) {
    const NV = this.NV;
    const NS = 4 * N;
    this.pos = new Float32Array((NV + NS) * 3);
    this.nor = new Float32Array((NV + NS) * 3);
    this.col = new Float32Array((NV + NS) * 3);
    this.vis = new Float32Array(NV + NS);
    const idx = new Uint32Array(N * N * 6 + NS * 6);
    let n = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const a = r * (N + 1) + c;
        const b = a + 1;
        const cc = a + N + 1;
        const d = cc + 1;
        idx[n++] = a;
        idx[n++] = cc;
        idx[n++] = b;
        idx[n++] = b;
        idx[n++] = cc;
        idx[n++] = d;
      }
    }
    // Skirt: round the rim with the outside on the right of the way round, hanging down.
    const loop: number[] = [];
    for (let c = 0; c < N; c++) loop.push(c);
    for (let r = 0; r < N; r++) loop.push(r * (N + 1) + N);
    for (let c = N; c > 0; c--) loop.push(N * (N + 1) + c);
    for (let r = N; r > 0; r--) loop.push(r * (N + 1));
    this.skirtOf = new Int32Array(NV).fill(-1);
    loop.forEach((g, k) => (this.skirtOf[g] = NV + k));
    for (let k = 0; k < NS; k++) {
      const g0 = loop[k];
      const g1 = loop[(k + 1) % NS];
      const s0 = NV + k;
      const s1 = NV + ((k + 1) % NS);
      idx[n++] = g0;
      idx[n++] = g1;
      idx[n++] = s0;
      idx[n++] = g1;
      idx[n++] = s1;
      idx[n++] = s0;
    }
    const geo = new BufferGeometry();
    const position = new BufferAttribute(this.pos, 3);
    // Uploaded with the others in the same draw.
    position.onUpload(() => (this.wholePending = false));
    geo.setAttribute('position', position);
    geo.setAttribute('normal', new BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new BufferAttribute(this.col, 3));
    geo.setAttribute('sunVis', new BufferAttribute(this.vis, 1));
    geo.setIndex(new BufferAttribute(idx, 1));
    this.geo = geo;
    this.mesh = new Mesh(geo, terrain.patchMaterial);
    this.mesh.name = 'ground-patch';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  // ---- height field --------------------------------------------------------

  private tile(ti: number, tj: number): Tile {
    const key = (ti + 32768) * 65536 + (tj + 32768);
    if (key === this.lastKey) return this.lastTile!;
    let t = this.tiles.get(key);
    if (!t) {
      t = this.make(ti, tj);
      this.tiles.set(key, t);
    }
    this.lastKey = key;
    this.lastTile = t;
    return t;
  }

  private peek(ti: number, tj: number): Tile | undefined {
    return this.tiles.get((ti + 32768) * 65536 + (tj + 32768));
  }

  /** Generate a tile from the terrain: heights, colours (with AO) and sun visibility. */
  private make(ti: number, tj: number): Tile {
    const t = new Tile();
    const S = TS + 2;
    const hb = new Float32Array(S * S);
    const info = new Float32Array(TS * TS * 3);
    const s = this.s;
    const ter = this.terrain;
    for (let b = 0; b < S; b++) {
      for (let a = 0; a < S; a++) {
        const x = (ti * TS + a - 1) * CELL;
        const z = (tj * TS + b - 1) * CELL;
        const [rho, th] = ter.toPolar(x, z);
        ter.sample(rho, th, x, z, s);
        hb[b * S + a] = s.h;
        if (a >= 1 && a <= TS && b >= 1 && b <= TS) {
          const k = ((b - 1) * TS + (a - 1)) * 3;
          info[k] = s.road;
          info[k + 1] = s.face;
          info[k + 2] = s.ao;
        }
      }
    }
    for (let b = 0; b < TS; b++) {
      for (let a = 0; a < TS; a++) {
        const k = b * TS + a;
        const q = (b + 1) * S + a + 1;
        const y = hb[q];
        t.base[k] = y;
        const dx = (hb[q + 1] - hb[q - 1]) / (2 * CELL);
        const dz = (hb[q + S] - hb[q - S]) / (2 * CELL);
        const ny = 1 / Math.sqrt(1 + dx * dx + dz * dz);
        const x = (ti * TS + a) * CELL;
        const z = (tj * TS + b) * CELL;
        ter.colourAt(x, y, z, ny, info[k * 3], info[k * 3 + 1], this.c);
        t.mat[k] = ter.soilAt(x, y, z, info[k * 3], info[k * 3 + 1]);
        const ao = info[k * 3 + 2];
        t.col[k * 3] = this.c.r * ao;
        t.col[k * 3 + 1] = this.c.g * ao;
        t.col[k * 3 + 2] = this.c.b * ao;
        t.vis[k] = ter.sun.visibility(x, y, z);
      }
    }
    return t;
  }

  /** Height at corner (i, j). */
  h(i: number, j: number): number {
    const t = this.tile(i >> TSHIFT, j >> TSHIFT);
    const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
    return t.base[k] + t.delta[k];
  }

  /** Ground height at (x, z), pushed soil included. */
  height(x: number, z: number): number {
    const fx = x / CELL;
    const fz = z / CELL;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const a = this.h(i, j) + (this.h(i + 1, j) - this.h(i, j)) * tx;
    const b = this.h(i, j + 1) + (this.h(i + 1, j + 1) - this.h(i, j + 1)) * tx;
    return a + (b - a) * tz;
  }

  /** Height of the ground as drawn at (x, z): the patch round the dozer, the pit mesh elsewhere. */
  drawnHeight(x: number, z: number): number {
    const x0 = this.pi0 * CELL;
    const z0 = this.pj0 * CELL;
    const e = N * CELL;
    if (this.built && x > x0 + 0.5 && x < x0 + e - 0.5 && z > z0 + 0.5 && z < z0 + e - 0.5) return this.height(x, z);
    return this.terrain.coarseHeight(x, z);
  }

  /** Bilinear read of a per-corner field over tiles that exist (0 elsewhere). */
  private field(x: number, z: number, pick: (t: Tile) => Float32Array): number {
    const fx = x / CELL;
    const fz = z / CELL;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const at = (ii: number, jj: number) => {
      const t = this.peek(ii >> TSHIFT, jj >> TSHIFT);
      return t ? pick(t)[((jj & TMASK) << TSHIFT) | (ii & TMASK)] : 0;
    };
    const tx = fx - i;
    const tz = fz - j;
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * tx;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * tx;
    return a + (b - a) * tz;
  }

  /** How much the ground has been dug (negative) or heaped (positive) at (x, z). */
  deltaAt(x: number, z: number): number {
    return this.field(x, z, (t) => t.delta);
  }

  looseAt(x: number, z: number): number {
    return this.field(x, z, (t) => t.loose);
  }

  private touch(i0: number, i1: number, j0: number, j1: number): void {
    const d = this.dirty;
    d.i0 = Math.min(d.i0, i0);
    d.i1 = Math.max(d.i1, i1);
    d.j0 = Math.min(d.j0, j0);
    d.j1 = Math.max(d.j1, j1);
    const s = this.stale;
    s.x0 = Math.min(s.x0, i0 * CELL);
    s.x1 = Math.max(s.x1, i1 * CELL);
    s.z0 = Math.min(s.z0, j0 * CELL);
    s.z1 = Math.max(s.z1, j1 * CELL);
  }

  /** Heap loose soil: a lumpy half-ellipsoid (radii rx, rz, height ry), turned by yaw, sunk a little. */
  addMound(x: number, z: number, rx: number, rz: number, ry: number, yaw: number, seed: number, sink = 0.08, soil = EARTH): void {
    const n = new Simplex(seed);
    const R = Math.max(rx, rz) * 1.2;
    const i0 = Math.floor((x - R) / CELL);
    const i1 = Math.ceil((x + R) / CELL);
    const j0 = Math.floor((z - R) / CELL);
    const j1 = Math.ceil((z + R) / CELL);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = i * CELL - x;
        const dz = j * CELL - z;
        const lx = (dx * c - dz * s) / rx;
        const lz = (dx * s + dz * c) / rz;
        const r2 = lx * lx + lz * lz;
        if (r2 >= 1) continue;
        const k = 1 + 0.16 * n.noise(lx * 2.1, lz * 2.1) + 0.09 * n.noise(lx * 6 + 4, lz * 6);
        const add = ry * Math.sqrt(1 - r2) * k - sink;
        if (add <= 0) continue;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
        t.delta[kk] += add;
        t.loose[kk] += add;
        t.lmat[kk] = soil;
      }
    }
    this.touch(i0, i1, j0, j1);
  }

  /**
   * Lay out ground over a box: for each corner, shape(x, z, generated height)
   * gives the firm ground's height and the loose soil on it, or null to leave
   * it be. Whatever was pushed there before is replaced (a training drill
   * starting over). `soil` (soil.ts), if given, is what both are made of;
   * `lsoil`, if given, is what the loose soil is made of (a muckpile of shot
   * rock on a rock floor).
   */
  sculpt(x0: number, z0: number, x1: number, z1: number, shape: (x: number, z: number, base: number) => Sculpted | null): void {
    const i0 = Math.floor(x0 / CELL);
    const i1 = Math.ceil(x1 / CELL);
    const j0 = Math.floor(z0 / CELL);
    const j1 = Math.ceil(z1 / CELL);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const s = shape(i * CELL, j * CELL, t.base[k]);
        if (!s) continue;
        const loose = Math.max(0, s.loose);
        t.delta[k] = s.firm - t.base[k] + loose;
        t.loose[k] = loose;
        t.comp[k] = 0;
        t.cut[k] = 0;
        if (s.soil !== undefined) {
          t.mat[k] = s.soil;
          t.lmat[k] = looseOf(s.soil);
          t.tint[k] = s.tint ?? 1;
        }
        if (s.lsoil !== undefined) t.lmat[k] = s.lsoil;
      }
    }
    this.touch(i0, i1, j0, j1);
  }

  // ---- soil ----------------------------------------------------------------

  private edgeAt(b: Blade, u: number): number {
    return b.yL + (b.yR - b.yL) * clamp01((u + b.halfW) / (2 * b.halfW));
  }

  /** Corner index range covering a blade-frame rectangle u in [ua, ub], v in [va, vb]. */
  private span(b: Blade, ua: number, ub: number, va: number, vb: number): [number, number, number, number] {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const u of [ua, ub]) {
      for (const v of [va, vb]) {
        const x = b.cx + u * b.ux + v * b.vx;
        const z = b.cz + u * b.uz + v * b.vz;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
    }
    return [Math.floor(x0 / CELL), Math.ceil(x1 / CELL), Math.floor(z0 / CELL), Math.ceil(z1 / CELL)];
  }

  /** Height of solid ground at corner (i, j): loose soil left out. */
  private solid(i: number, j: number): number {
    const t = this.tile(i >> TSHIFT, j >> TSHIFT);
    const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
    return t.base[k] + t.delta[k] - t.loose[k];
  }

  /**
   * How much of the blade's edge would run into solid ground higher than the
   * moldboard (a bench face): 0..1. Loose soil spills over the top instead.
   */
  wall(b: Blade): number {
    const [i0, i1, j0, j1] = this.span(b, -b.halfW, b.halfW, -0.35, 0.3);
    let n = 0;
    let hit = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = i * CELL - b.cx;
        const z = j * CELL - b.cz;
        const u = x * b.ux + z * b.uz;
        const v = x * b.vx + z * b.vz;
        if (Math.abs(u) > b.halfW || v < -0.35 || v >= 0.3) continue;
        n++;
        if (this.solid(i, j) - this.edgeAt(b, u) > b.top + 0.15) hit++;
      }
    }
    return n ? hit / n : 0;
  }

  /** One soil step with the blade where it is: cut, carry, let it slide. */
  push(b: Blade): PushResult {
    const W = b.halfW;
    let [i0, i1, j0, j1] = this.span(b, -W - 3, W + 3, -1, 6);
    // Keep the window within the scratch arrays (centred on the blade).
    if (i1 - i0 + 1 > WIN) {
      const m = (i0 + i1) >> 1;
      i0 = m - (WIN >> 1);
      i1 = i0 + WIN - 1;
    }
    if (j1 - j0 + 1 > WIN) {
      const m = (j0 + j1) >> 1;
      j0 = m - (WIN >> 1);
      j1 = j0 + WIN - 1;
    }
    const ni = i1 - i0 + 1;
    const nj = j1 - j0 + 1;
    const { H, D, L, U, V, M, LM } = this;
    for (let jj = 0; jj < nj; jj++) {
      for (let ii = 0; ii < ni; ii++) {
        const i = i0 + ii;
        const j = j0 + jj;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const k = jj * ni + ii;
        D[k] = t.delta[kk];
        L[k] = t.loose[kk];
        H[k] = t.base[kk] + D[k];
        M[k] = t.mat[kk];
        LM[k] = t.lmat[kk];
        const x = i * CELL - b.cx;
        const z = j * CELL - b.cz;
        U[k] = x * b.ux + z * b.uz;
        V[k] = x * b.vx + z * b.vz;
      }
    }
    // Loose material moving: the bigger share decides what the pile at `to` is made of.
    const move = (from: number, to: number, m: number) => {
      if (m > L[to]) LM[to] = LM[from];
      H[from] -= m;
      D[from] -= m;
      L[from] = Math.max(0, L[from] - m);
      H[to] += m;
      D[to] += m;
      L[to] += m;
    };
    // Cutting: the loose material on top goes as it is; what is cut from the ground in place swells as it
    // breaks up. Hard ground gives way only a share at a time (the edge skates on road base), and solid
    // rock not at all: the blade rides up over it until it is ripped.
    const cutTo = (from: number, to: number, m: number) => {
      const lp = Math.min(L[from], m);
      const give = SOILS[M[from]].bite;
      const bank = (m - lp) * (give >= 1 ? 1 : give < 0.08 ? 0 : give);
      m = lp + bank;
      if (m <= 0) return 0;
      const mat = M[from];
      const grown = bank * SOILS[mat].swell;
      if (grown > lp && grown > L[to]) LM[to] = looseOf(mat);
      else if (lp > L[to]) LM[to] = LM[from];
      H[from] -= m;
      D[from] -= m;
      L[from] -= lp;
      H[to] += lp + grown;
      D[to] += lp + grown;
      L[to] += lp + grown;
      return bank;
    };

    // Cut: what stands above the edge along it goes just in front of it.
    let cut = 0;
    for (let k = 0; k < ni * nj; k++) {
      if (Math.abs(U[k]) > W || V[k] < -0.35 || V[k] >= 0.25) continue;
      const ex = H[k] - this.edgeAt(b, U[k]);
      if (ex <= 0.002) continue;
      const tx = b.cx + U[k] * b.ux + 0.55 * b.vx;
      const tz = b.cz + U[k] * b.uz + 0.55 * b.vz;
      const ti = Math.round(tx / CELL) - i0;
      const tj = Math.round(tz / CELL) - j0;
      if (ti < 0 || tj < 0 || ti >= ni || tj >= nj) continue;
      const k2 = tj * ni + ti;
      if (k2 === k) continue;
      cut += cutTo(k, k2, ex);
    }

    // Spill: loose soil piled up the moldboard past its top falls back over it, behind the blade.
    for (let k = 0; k < ni * nj; k++) {
      if (Math.abs(U[k]) > W || V[k] < -0.35 || V[k] >= 0.3 || L[k] <= 0) continue;
      const over = H[k] - (this.edgeAt(b, U[k]) + b.top + 0.25);
      if (over <= 0) continue;
      const tx = b.cx + U[k] * b.ux - 1.1 * b.vx;
      const tz = b.cz + U[k] * b.uz - 1.1 * b.vz;
      const ti = Math.round(tx / CELL) - i0;
      const tj = Math.round(tz / CELL) - j0;
      if (ti < 0 || tj < 0 || ti >= ni || tj >= nj) continue;
      move(k, tj * ni + ti, Math.min(over, L[k]));
    }

    // Slide: loose soil steeper than its angle of repose runs downhill, never through the blade.
    const blocked = (a: number, c: number) => V[a] >= 0 !== V[c] >= 0 && Math.min(Math.abs(U[a]), Math.abs(U[c])) < W + 0.1;
    const flow = (a: number, c: number) => {
      let hi = a;
      let lo = c;
      let dh = H[a] - H[c];
      if (dh < 0) {
        hi = c;
        lo = a;
        dh = -dh;
      }
      const rep = REPOSE[LM[hi]];
      if (dh <= rep || L[hi] <= 1e-4 || blocked(a, c)) return;
      move(hi, lo, Math.min(L[hi], (dh - rep) * 0.24));
    };
    for (let pass = 0; pass < 4; pass++) {
      for (let jj = 0; jj < nj; jj++) {
        for (let ii = 0; ii < ni; ii++) {
          const k = jj * ni + ii;
          if (ii + 1 < ni) flow(k, k + 1);
          if (jj + 1 < nj) flow(k, k + ni);
        }
      }
    }

    // Load: loose soil in contact with the blade's face, a few metres deep; its weight, and what most of it is.
    let load = 0;
    let mass = 0;
    const by = this.byMat.fill(0);
    for (let k = 0; k < ni * nj; k++) {
      if (Math.abs(U[k]) > W + 0.25 || V[k] < -0.35 || V[k] > 3.5 || L[k] <= 0) continue;
      const q = Math.min(L[k], Math.max(0, H[k] - this.edgeAt(b, U[k])));
      load += q;
      mass += q * SOILS[LM[k]].density;
      by[LM[k]] += q;
    }
    let loadSoil = EARTH;
    for (let m = 1; m < by.length; m++) if (by[m] > by[loadSoil]) loadSoil = m;
    const density = load > 1e-6 ? mass / load : SOILS[loadSoil].density;
    load *= CELL * CELL;

    let changed = cut > 0;
    for (let jj = 0; jj < nj; jj++) {
      for (let ii = 0; ii < ni; ii++) {
        const i = i0 + ii;
        const j = j0 + jj;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const k = jj * ni + ii;
        if (t.delta[kk] !== D[k] || t.loose[kk] !== L[k]) {
          changed = true;
          // (Firm ground cut away takes any compacted soil at its top first.)
          const cutFirm = t.delta[kk] - t.loose[kk] - (D[k] - L[k]);
          if (cutFirm > 0 && t.comp[kk] > 0) t.comp[kk] = Math.max(0, t.comp[kk] - cutFirm);
          t.delta[kk] = D[k];
          t.loose[kk] = L[k];
          t.lmat[kk] = LM[k];
        }
      }
    }
    if (changed) this.touch(i0, i1, j0, j1);
    return { load, density, loadSoil, cut: cut * CELL * CELL, area: changed ? [i0 * CELL, j0 * CELL, i1 * CELL, j1 * CELL] : null };
  }

  private readonly byMat = new Float32Array(SOILS.length);

  /**
   * An excavator's bucket in the ground (block 10): over the box x0..x1, z0..z1, `floor(x, z)` gives
   * the bucket's underside where it is over that corner (null: not over it). Whatever stands above it
   * is cut into the bucket, loose soil first, then the ground in place, which swells as it breaks up;
   * hard ground gives way a share at a time and solid rock not at all, as under the dozer's blade.
   * At most `room` m^3 (loose) goes in. Returns what went in (m^3, loose; its weight, t), what it
   * mostly is, and how much stood above the bucket that would not go (full, or rock) (m^3).
   */
  carve(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    floor: (x: number, z: number) => number | null,
    room: number,
  ): { loose: number; mass: number; soil: number; refused: number } {
    const i0 = Math.floor(x0 / CELL);
    const i1 = Math.ceil(x1 / CELL);
    const j0 = Math.floor(z0 / CELL);
    const j1 = Math.ceil(z1 / CELL);
    const A = CELL * CELL;
    const by = this.byMat.fill(0);
    let got = 0;
    let mass = 0;
    let refused = 0;
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const f = floor(i * CELL, j * CELL);
        if (f === null) continue;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const h = t.base[k] + t.delta[k];
        const ex = h - f;
        if (ex <= 0.004) continue;
        const left = room - got;
        if (left <= 1e-4) {
          refused += ex * A;
          continue;
        }
        // Loose soil on top goes as it is; then the ground in place, swelling (a share of it, if it is hard).
        const lp = Math.min(t.loose[k], ex, left / A);
        let bank = ex - lp;
        const m = t.mat[k];
        const give = SOILS[m].bite;
        const share = give >= 1 ? 1 : give < 0.08 ? 0 : give;
        refused += bank * (1 - share) * A;
        bank *= share;
        // Compacted soil at the top swells more, from its compacted volume (block E6).
        const swell = SOILS[m].swell;
        const cp = Math.min(t.comp[k], bank);
        const cs = SOILS[t.cmat[k]];
        const grow = cp > 0 ? (cp * (cs.swell / cs.shrink) + (bank - cp) * swell) / bank : swell;
        const can = Math.max(0, Math.min(bank, (left / A - lp) / grow));
        // What the bucket had no room left for stays, in its way.
        refused += (bank - can) * A;
        bank = can;
        if (lp + bank <= 1e-5) continue;
        t.delta[k] -= lp + bank;
        t.loose[k] -= lp;
        if (bank > 0) t.cut[k] = 1;
        if (cp > 0) t.comp[k] = Math.max(0, t.comp[k] - bank);
        got += (lp + bank * grow) * A;
        // (A material's density is its loose weight: what is cut weighs that once it has swollen.)
        mass += (lp * SOILS[t.lmat[k]].density + bank * grow * SOILS[m].density) * A;
        by[t.lmat[k]] += lp;
        by[looseOf(m)] += bank * grow;
        changed = true;
      }
    }
    if (changed) this.touch(i0, i1, j0, j1);
    let soil = EARTH;
    for (let m = 1; m < by.length; m++) if (by[m] > by[soil]) soil = m;
    return { loose: got, mass, soil, refused };
  }

  /**
   * Loose soil let go at (x, z): `vol` m^3 of `soil` (a loose kind) lands in a heap round it and
   * slides until no slope is steeper than its angle of repose (as off the blade, over a few metres).
   */
  drop(x: number, z: number, vol: number, soil: number): void {
    if (vol <= 0) return;
    // A narrow pile under the mouth, as it comes out; it runs down to its angle of repose: a cone (block E6).
    const R = 0.6 + Math.min(0.9, Math.sqrt(vol) * 0.35);
    const ci = Math.round(x / CELL);
    const cj = Math.round(z / CELL);
    const n = Math.ceil(R / CELL);
    let wsum = 0;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) wsum += Math.max(0, 1 - Math.hypot(i, j) * CELL / R);
    const per = vol / (wsum * CELL * CELL);
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const w = Math.max(0, 1 - (Math.hypot(i, j) * CELL) / R);
        if (w <= 0) continue;
        const t = this.tile((ci + i) >> TSHIFT, (cj + j) >> TSHIFT);
        const k = (((cj + j) & TMASK) << TSHIFT) | ((ci + i) & TMASK);
        const add = per * w;
        if (add > t.loose[k]) t.lmat[k] = soil;
        t.delta[k] += add;
        t.loose[k] += add;
      }
    }
    this.slump(x, z, R + 5, 60);
  }

  /** Loose soil within r of (x, z) slides down to its angle of repose (up to `passes` passes, until it is still). */
  slump(x: number, z: number, r: number, passes = 12): void {
    const n = Math.min((WIN - 1) >> 1, Math.ceil(r / CELL));
    const i0 = Math.round(x / CELL) - n;
    const j0 = Math.round(z / CELL) - n;
    const ni = 2 * n + 1;
    const { H, D, L, LM } = this;
    for (let jj = 0; jj < ni; jj++) {
      for (let ii = 0; ii < ni; ii++) {
        const i = i0 + ii;
        const j = j0 + jj;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const k = jj * ni + ii;
        D[k] = t.delta[kk];
        L[k] = t.loose[kk];
        H[k] = t.base[kk] + D[k];
        LM[k] = t.lmat[kk];
      }
    }
    this.slide(ni, passes);
    for (let jj = 0; jj < ni; jj++) {
      for (let ii = 0; ii < ni; ii++) {
        const i = i0 + ii;
        const j = j0 + jj;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const k = jj * ni + ii;
        t.delta[kk] = D[k];
        t.loose[kk] = L[k];
        t.lmat[kk] = LM[k];
      }
    }
    this.touch(i0, i0 + ni - 1, j0, j0 + ni - 1);
  }

  /**
   * Loose soil in the window (ni x ni corners in H, D, L, LM) runs down wherever it is steeper than its
   * angle of repose, across the grid and along its diagonals (so a heap comes out round, a cone, not a
   * square pyramid); up to `passes` passes, stopping once it is still. Returns what moved (m of height).
   */
  private slide(ni: number, passes: number): number {
    const { H, D, L, LM } = this;
    let moved = 0;
    let step = 0;
    const flow = (a: number, c: number, s: number) => {
      let hi = a;
      let lo = c;
      let dh = H[a] - H[c];
      if (dh < 0) {
        hi = c;
        lo = a;
        dh = -dh;
      }
      const rep = REPOSE[LM[hi]] * s;
      if (dh <= rep || L[hi] <= 1e-4) return;
      // (A diagonal shares the corner with two neighbours on the grid: it takes less.)
      const m = Math.min(L[hi], (dh - rep) * (s > 1 ? 0.12 : 0.2));
      if (m > L[lo]) LM[lo] = LM[hi];
      H[hi] -= m;
      D[hi] -= m;
      L[hi] -= m;
      H[lo] += m;
      D[lo] += m;
      L[lo] += m;
      step += m;
    };
    for (let pass = 0; pass < passes; pass++) {
      step = 0;
      for (let jj = 0; jj < ni; jj++) {
        for (let ii = 0; ii < ni; ii++) {
          const k = jj * ni + ii;
          if (ii + 1 < ni) flow(k, k + 1, 1);
          if (jj + 1 < ni) {
            flow(k, k + ni, 1);
            if (ii + 1 < ni) flow(k, k + ni + 1, Math.SQRT2);
            if (ii > 0) flow(k, k + ni - 1, Math.SQRT2);
          }
        }
      }
      moved += step;
      if (step < 1e-4) break;
    }
    return moved;
  }

  /**
   * The ground round a dig settles (block E6), over a window of radius r about (x, z), for dt seconds:
   * a face cut into the ground in place that is steeper than its material's loose angle of repose gives
   * way, the soil off it breaking up loose (swelling) and running down to the angle of repose. Steeper
   * than the material stands for a while (a cut straight down, or undercut at its foot), it falls in
   * within seconds; between that and the angle of repose, it ravels down over half a minute or so. Only
   * faces cut by the work give way (one side of them dug, or already given way), not the pit's own
   * benches; rock not at all. Returns
   * what fell (m^3, loose).
   */
  settle(x: number, z: number, r: number, dt: number): { fell: number; moved: number } {
    const n = Math.min((WIN - 1) >> 1, Math.ceil(r / CELL));
    const i0 = Math.round(x / CELL) - n;
    const j0 = Math.round(z / CELL) - n;
    const ni = 2 * n + 1;
    const { H, D, L, M, LM, CM, U: C, V: X } = this;
    for (let jj = 0; jj < ni; jj++) {
      for (let ii = 0; ii < ni; ii++) {
        const i = i0 + ii;
        const j = j0 + jj;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const k = jj * ni + ii;
        D[k] = t.delta[kk];
        L[k] = t.loose[kk];
        H[k] = t.base[kk] + D[k];
        M[k] = t.mat[kk];
        LM[k] = t.lmat[kk];
        C[k] = t.comp[kk];
        CM[k] = t.cmat[kk];
        X[k] = t.cut[kk];
      }
    }
    const fast = 1 - Math.exp(-dt / FALL_T);
    const slow = 1 - Math.exp(-dt / RAVEL_T);
    const hold = 1 - Math.exp(-dt / HOLD_T);
    // The cut's full depth round each corner (a face is as tall as the cut it is the side of) and the spoil
    // heaped by it: a cohesive soil's face stands under its critical height, unless spoil loads its edge.
    const { DP, SU } = this;
    for (let k = 0; k < ni * ni; k++) {
      DP[k] = Math.max(0, L[k] - D[k]);
      // (Spoil on the ground by the edge: not what has fallen to the bottom.)
      SU[k] = L[k] > 0.12 && D[k] - L[k] > -DUG ? L[k] : 0;
    }
    this.spread(DP, ni, DEEP_R);
    this.spread(SU, ni, EDGE_R);
    let fell = 0;
    const face = (a: number, c: number, s: number) => {
      // The higher corner's firm top against the lower one's surface.
      const fa = H[a] - L[a];
      const fc = H[c] - L[c];
      const hi = fa - H[c] > fc - H[a] ? a : c;
      const lo = hi === a ? c : a;
      const ds = H[hi] - L[hi] - H[lo];
      const mat = M[hi];
      const rep = REPOSE[looseOf(mat)] * s;
      if (ds <= rep || SOILS[mat].bite < 0.08) return;
      if (!X[hi] && !X[lo] && D[hi] - L[hi] > -DUG && D[lo] - L[lo] > -DUG) return;
      // (Where the ground was made that steep, it is the pit's own face: it stands as it always has.)
      if (H[hi] - D[hi] - (H[lo] - D[lo]) > rep * 0.9) return;
      const crit = SOILS[mat].crit;
      const rate = crit > 0 && Math.max(DP[hi], DP[lo]) + SU[hi] <= crit ? hold : ds > STAND[mat] * s ? fast : slow;
      const m = (ds - rep) * (s > 1 ? 0.12 : 0.2) * rate;
      if (m < 1e-6) return;
      const cp = Math.min(C[hi], m);
      C[hi] -= cp;
      const cs = SOILS[CM[hi]];
      const grown = cp * (cs.swell / cs.shrink) + (m - cp) * SOILS[mat].swell;
      if (grown > L[hi]) LM[hi] = looseOf(mat);
      D[hi] += grown - m;
      H[hi] += grown - m;
      L[hi] += grown;
      X[hi] = 1;
      fell += grown;
    };
    for (let jj = 0; jj < ni; jj++) {
      for (let ii = 0; ii < ni; ii++) {
        const k = jj * ni + ii;
        if (ii + 1 < ni) face(k, k + 1, 1);
        if (jj + 1 < ni) {
          face(k, k + ni, 1);
          if (ii + 1 < ni) face(k, k + ni + 1, Math.SQRT2);
          if (ii > 0) face(k, k + ni - 1, Math.SQRT2);
        }
      }
    }
    const moved = this.slide(ni, 6);
    if (fell > 0 || moved > 0) {
      for (let jj = 0; jj < ni; jj++) {
        for (let ii = 0; ii < ni; ii++) {
          const i = i0 + ii;
          const j = j0 + jj;
          const t = this.tile(i >> TSHIFT, j >> TSHIFT);
          const kk = ((j & TMASK) << TSHIFT) | (i & TMASK);
          const k = jj * ni + ii;
          t.delta[kk] = D[k];
          t.loose[kk] = L[k];
          t.lmat[kk] = LM[k];
          t.comp[kk] = C[k];
          t.cut[kk] = X[k];
        }
      }
      this.touch(i0, i0 + ni - 1, j0, j0 + ni - 1);
    }
    return { fell: fell * CELL * CELL, moved: moved * CELL * CELL };
  }

  /** Each corner of the ni x ni window takes the most of `a` within r corners of it (a square, row then column). */
  private spread(a: Float32Array, ni: number, r: number): void {
    const m = this.MX;
    for (let j = 0; j < ni; j++) {
      for (let i = 0; i < ni; i++) {
        let v = 0;
        for (let d = Math.max(0, i - r); d <= Math.min(ni - 1, i + r); d++) v = Math.max(v, a[j * ni + d]);
        m[j * ni + i] = v;
      }
    }
    for (let i = 0; i < ni; i++) {
      for (let j = 0; j < ni; j++) {
        let v = 0;
        for (let d = Math.max(0, j - r); d <= Math.min(ni - 1, j + r); d++) v = Math.max(v, m[d * ni + i]);
        a[j * ni + i] = v;
      }
    }
  }

  /**
   * Tracks over loose soil (block E6): within the footprint (inside(x, z) over the box), `share` of the
   * loose layer is pressed down into compacted soil: from its loose volume to its compacted one (its
   * shrink over its swell: ordinary earth from 1.2 to 0.9 of what it was in place). Returns the volume
   * the ground lost (m^3).
   */
  compact(x0: number, z0: number, x1: number, z1: number, inside: (x: number, z: number) => boolean, share: number): number {
    const i0 = Math.floor(x0 / CELL);
    const i1 = Math.ceil(x1 / CELL);
    const j0 = Math.floor(z0 / CELL);
    const j1 = Math.ceil(z1 / CELL);
    let lost = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const t = this.peek(i >> TSHIFT, j >> TSHIFT);
        if (!t) continue;
        const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
        if (t.loose[k] <= 1e-4 || !inside(i * CELL, j * CELL)) continue;
        const lm = t.lmat[k];
        const q = t.loose[k] * share;
        const to = (q * SOILS[lm].shrink) / SOILS[lm].swell;
        t.loose[k] -= q;
        t.delta[k] -= q - to;
        // Pressed into the firm ground: compacted soil of what it was (rock stays broken rock). (A
        // corner holds one kind of it: the bigger share.)
        if (to > t.comp[k]) t.cmat[k] = lm;
        t.comp[k] += to;
        lost += q - to;
      }
    }
    if (lost > 0) this.touch(i0, i1, j0, j1);
    return lost * CELL * CELL;
  }

  /**
   * The soil over a box in its three states (block E6), against the ground as it was made (m^3): `firm`,
   * the change in the ground in place (dug: negative), compacted soil left out; `loose` and `compacted`
   * what lies there of each; and `bank`, all of it as it was in place (loose over its swell, compacted
   * over its shrink): what digging, carrying, tipping and tracking over it leave unchanged.
   */
  account(x0: number, z0: number, x1: number, z1: number): { firm: number; loose: number; compacted: number; bank: number } {
    let firm = 0;
    let loose = 0;
    let comp = 0;
    let bank = 0;
    for (let j = Math.floor(z0 / CELL); j <= Math.ceil(z1 / CELL); j++) {
      for (let i = Math.floor(x0 / CELL); i <= Math.ceil(x1 / CELL); i++) {
        const t = this.peek(i >> TSHIFT, j >> TSHIFT);
        if (!t) continue;
        const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const f = t.delta[k] - t.loose[k] - t.comp[k];
        firm += f;
        loose += t.loose[k];
        comp += t.comp[k];
        bank += f + t.loose[k] / SOILS[t.lmat[k]].swell + t.comp[k] / SOILS[t.cmat[k]].shrink;
      }
    }
    const A = CELL * CELL;
    return { firm: firm * A, loose: loose * A, compacted: comp * A, bank: bank * A };
  }

  /** Corner nearest (x, z) and its tile. */
  private corner(x: number, z: number): [Tile, number] {
    const i = Math.round(x / CELL);
    const j = Math.round(z / CELL);
    return [this.tile(i >> TSHIFT, j >> TSHIFT), ((j & TMASK) << TSHIFT) | (i & TMASK)];
  }

  /** What the ground is made of in place at (x, z): what the blade has to cut. */
  bankAt(x: number, z: number): SoilType {
    const [t, k] = this.corner(x, z);
    return SOILS[t.mat[k]];
  }

  /** What the tracks run on at (x, z): loose material if there is a good layer of it, else the ground in place. */
  surfaceAt(x: number, z: number): SoilType {
    const [t, k] = this.corner(x, z);
    return SOILS[t.loose[k] > 0.12 ? t.lmat[k] : t.mat[k]];
  }

  /**
   * The ripper's shank tip at (x, z), `depth` (m) below the surface: rock and road
   * base within its reach (a stripe about 1.5 m wide) break up. Returns how hard
   * the going is for the shank (0..1): whole rock, or rock already broken, drags
   * on the dozer; earth hardly does.
   */
  rip(x: number, z: number, depth: number): number {
    if (depth <= 0.05) return 0;
    let whole = 0;
    let n = 0;
    let changed = false;
    const r = 0.75;
    const i0 = Math.floor((x - r) / CELL);
    const i1 = Math.ceil((x + r) / CELL);
    const j0 = Math.floor((z - r) / CELL);
    const j1 = Math.ceil((z + r) / CELL);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if ((i * CELL - x) ** 2 + (j * CELL - z) ** 2 > r * r) continue;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
        n++;
        const m = t.mat[k];
        const to = ripped(m);
        if (to !== m) {
          whole++;
          t.mat[k] = to;
          t.tint[k] = 1;
          changed = true;
        } else if (m === RIPPED_ID) whole += 0.7;
      }
    }
    if (changed) this.touch(i0, i1, j0, j1);
    return n ? whole / n : 0;
  }

  /** The colour soil laid over the generated ground shows at (x, z), and how much of it (for the pit mesh). */
  private tintAt(x: number, z: number, out: Color): number {
    const fx = x / CELL;
    const fz = z / CELL;
    const i = Math.round(fx);
    const j = Math.round(fz);
    const t = this.peek(i >> TSHIFT, j >> TSHIFT);
    if (!t) return 0;
    const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
    const bank = SOILS[t.mat[k]];
    const wb = t.tint[k] * bank.tint;
    const wl = clamp01(this.looseAt(x, z) / 0.25) * 0.85;
    const w = 1 - (1 - wb) * (1 - wl);
    if (w <= 1e-4) return 0;
    const lc = SOILS[t.lmat[k]].loose;
    const a = (wb * (1 - wl)) / w;
    const c = wl / w;
    out.setRGB(bank.bank.r * a + lc.r * c, bank.bank.g * a + lc.g * c, bank.bank.b * a + lc.b * c);
    return w;
  }

  /** Net soil moved from where it was generated, over a box (for tests: pushing conserves it); with moved, cut and fill both count. */
  volume(x0: number, z0: number, x1: number, z1: number, moved = false): number {
    let v = 0;
    for (let j = Math.floor(z0 / CELL); j <= Math.ceil(z1 / CELL); j++) {
      for (let i = Math.floor(x0 / CELL); i <= Math.ceil(x1 / CELL); i++) {
        const t = this.peek(i >> TSHIFT, j >> TSHIFT);
        if (!t) continue;
        const d = t.delta[((j & TMASK) << TSHIFT) | (i & TMASK)];
        v += moved ? Math.abs(d) : d;
      }
    }
    return v * CELL * CELL;
  }

  // ---- drawing -------------------------------------------------------------

  /** Once per frame: keep the patch round the dozer, draw what changed, generate a tile ahead of need. */
  update(x: number, z: number): void {
    const cx = (this.pi0 + N / 2) * CELL;
    const cz = (this.pj0 + N / 2) * CELL;
    if (!this.built || Math.abs(x - cx) > RECENTRE || Math.abs(z - cz) > RECENTRE) {
      this.flush();
      this.rebuild(x, z);
    } else if (this.dirty.i1 >= this.dirty.i0) {
      const d = this.dirty;
      this.fill(d.i0 - this.pi0 - 1, d.i1 - this.pi0 + 1, d.j0 - this.pj0 - 1, d.j1 - this.pj0 + 1, true);
    }
    this.dirty.i0 = this.dirty.j0 = Infinity;
    this.dirty.i1 = this.dirty.j1 = -Infinity;
    this.prewarm(x, z);
  }

  /**
   * Places the patch may jump to (the other machines, each drill's start): their tiles are made
   * ahead, in what is left of WARM_MS a frame, so switching machine or starting a drill doesn't
   * stall the frame making 20–50 tiles at once.
   */
  warmPlaces: ReadonlyArray<{ x: number; z: number }> = [];
  /** Tiles made ahead for warmPlaces so far, and whether some are still to make (for the tests). */
  warmed = 0;
  warming = true;

  private built = false;

  /** The sun moved (dusk and back): its baked shadows again in every tile, and the patch remade from them. */
  resun(): void {
    const sun = this.terrain.sun;
    for (const [key, t] of this.tiles) {
      const ti = Math.floor(key / 65536) - 32768;
      const tj = (key % 65536) - 32768;
      for (let b = 0; b < TS; b++) {
        for (let a = 0; a < TS; a++) {
          const k = b * TS + a;
          t.vis[k] = sun.visibility((ti * TS + a) * CELL, t.base[k], (tj * TS + b) * CELL);
        }
      }
    }
    this.built = false;
  }

  /** Forget every tile (the terrain under them changed): they are made again from it as needed. */
  reset(): void {
    this.tiles.clear();
    this.lastKey = NaN;
    this.lastTile = null;
    this.built = false;
    this.stale.x0 = this.stale.z0 = Infinity;
    this.stale.x1 = this.stale.z1 = -Infinity;
    this.dirty.i0 = this.dirty.j0 = Infinity;
    this.dirty.i1 = this.dirty.j1 = -Infinity;
  }

  /** Copy pushed soil into the coarse pit mesh (for where the patch no longer is). */
  flush(): void {
    const s = this.stale;
    if (s.x1 < s.x0) return;
    this.terrain.syncCoarse(
      s.x0 - 2,
      s.z0 - 2,
      s.x1 + 2,
      s.z1 + 2,
      (x, z) => this.deltaAt(x, z),
      (x, z, out) => this.tintAt(x, z, out),
    );
    s.x0 = s.z0 = Infinity;
    s.x1 = s.z1 = -Infinity;
  }

  private rebuild(x: number, z: number): void {
    this.pi0 = Math.round(x / CELL) - N / 2;
    this.pj0 = Math.round(z / CELL) - N / 2;
    this.fill(0, N, 0, N, false);
    // The pit mesh is cut a little inside the patch, so the two overlap and no hairline of sky
    // shows where they meet; the patch is drawn a touch nearer, so it wins in the overlap.
    const m = HOLE_INSET;
    this.terrain.setHole(this.pi0 * CELL + m, this.pj0 * CELL + m, (this.pi0 + N) * CELL - m, (this.pj0 + N) * CELL - m);
    this.built = true;
  }

  /**
   * Recompute patch vertices over local columns c0..c1, rows r0..r1. The rim
   * is pinned to the coarse mesh's height so the two meet without a step.
   */
  private fill(c0: number, c1: number, r0: number, r1: number, partial: boolean): void {
    const lo = partial ? 1 : 0;
    const hi = partial ? N - 1 : N;
    c0 = Math.max(lo, c0);
    r0 = Math.max(lo, r0);
    c1 = Math.min(hi, c1);
    r1 = Math.min(hi, r1);
    if (c1 < c0 || r1 < r0) return;
    const { pos, nor, col, vis } = this;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = this.pi0 + c;
        const j = this.pj0 + r;
        const v = r * (N + 1) + c;
        const x = i * CELL;
        const z = j * CELL;
        const rim = r === 0 || c === 0 || r === N || c === N;
        const t = this.tile(i >> TSHIFT, j >> TSHIFT);
        const k = ((j & TMASK) << TSHIFT) | (i & TMASK);
        const y = rim ? this.terrain.coarseHeight(x, z) : t.base[k] + t.delta[k];
        pos[v * 3] = x;
        pos[v * 3 + 1] = y;
        pos[v * 3 + 2] = z;
        // Normal from the neighbours' heights.
        const dx = (this.h(i + 1, j) - this.h(i - 1, j)) / (2 * CELL);
        const dz = (this.h(i, j + 1) - this.h(i, j - 1)) / (2 * CELL);
        const l = Math.sqrt(1 + dx * dx + dz * dz);
        nor[v * 3] = -dx / l;
        nor[v * 3 + 1] = 1 / l;
        nor[v * 3 + 2] = -dz / l;
        // Colour: loose soil fresh, the colour of what it is; freshly cut ground a shade darker;
        // ground laid out by hand (or ripped) the colour of its material.
        const t2 = t;
        const loose = clamp01(t2.loose[k] / 0.25) * 0.85;
        const cutK = t2.delta[k] < 0 ? clamp01(-t2.delta[k] / 0.3) * (1 - loose) : 0;
        const dk = (1 - 0.12 * cutK) * (1 - loose);
        const lc = SOILS[t2.lmat[k]].loose;
        let r0 = t2.col[k * 3];
        let g0 = t2.col[k * 3 + 1];
        let b0 = t2.col[k * 3 + 2];
        const tw = t2.tint[k];
        if (tw > 0) {
          const bank = SOILS[t2.mat[k]];
          const w = tw * bank.tint;
          r0 += (bank.bank.r - r0) * w;
          g0 += (bank.bank.g - g0) * w;
          b0 += (bank.bank.b - b0) * w;
        }
        col[v * 3] = r0 * dk + lc.r * loose;
        col[v * 3 + 1] = g0 * dk + lc.g * loose;
        col[v * 3 + 2] = b0 * dk + lc.b * loose;
        vis[v] = t2.vis[k];
        const s = this.skirtOf[v];
        if (s >= 0) {
          pos[s * 3] = x;
          pos[s * 3 + 1] = y - SKIRT;
          pos[s * 3 + 2] = z;
          for (let q = 0; q < 3; q++) {
            nor[s * 3 + q] = nor[v * 3 + q];
            col[s * 3 + q] = col[v * 3 + q] * 0.8;
          }
          vis[s] = vis[v];
        }
      }
    }
    // Upload only the rows changed, adding to any not yet uploaded; a whole refill not yet uploaded
    // (several updates between two frames) goes up whole.
    const attrs = ['position', 'normal', 'color', 'sunVis'] as const;
    if (!partial) this.wholePending = true;
    for (const name of attrs) {
      const a = this.geo.getAttribute(name) as BufferAttribute;
      if (!partial) a.clearUpdateRanges();
      else if (!this.wholePending) a.addUpdateRange(r0 * (N + 1) * a.itemSize, (r1 - r0 + 1) * (N + 1) * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** A whole refill of the patch is waiting to be uploaded (cleared once it has been). */
  private wholePending = false;

  /**
   * Generate the nearest missing tile round (x, z), so the patch rarely waits for one; then, while
   * this frame's WARM_MS lasts, the tiles round warmPlaces (nearest first round each).
   */
  private prewarm(x: number, z: number): void {
    const t0 = performance.now();
    this.warming = true;
    if (this.missing(x, z)) return;
    for (const p of this.warmPlaces) {
      while (performance.now() - t0 < WARM_MS) {
        if (!this.missing(p.x, p.z)) break;
        this.warmed++;
      }
      if (performance.now() - t0 >= WARM_MS) return;
    }
    this.warming = false;
  }

  /** All the tiles the patch needs round (x, z), one a step. */
  *lay(x: number, z: number): Generator<void, void> {
    while (this.missing(x, z)) yield;
  }

  /** Make the nearest tile round (x, z) that the patch would need there and isn't made yet: false if none is missing. */
  private missing(x: number, z: number): boolean {
    const ti = Math.floor(x / CELL) >> TSHIFT;
    const tj = Math.floor(z / CELL) >> TSHIFT;
    const R = Math.ceil((PATCH_HALF + RECENTRE + 8) / (TS * CELL));
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let b = -R; b <= R; b++) {
      for (let a = -R; a <= R; a++) {
        if (this.peek(ti + a, tj + b)) continue;
        const d = a * a + b * b;
        if (d < bd) {
          bd = d;
          best = [ti + a, tj + b];
        }
      }
    }
    if (!best) return false;
    this.tile(best[0], best[1]);
    return true;
  }
}
