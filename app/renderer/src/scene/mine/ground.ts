import { BufferAttribute, BufferGeometry, Color, Mesh } from 'three';
import { clamp01, Simplex } from './noise';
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
/** Largest height step between neighbouring corners that loose soil holds: the angle of repose, ~34 degrees. */
const REPOSE = Math.tan((34 * Math.PI) / 180) * CELL;
/** Fresh, loose soil (pushed, not yet sun-bleached). */
export const SOIL = new Color('#a27b53');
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
  readonly col = new Float32Array(TS * TS * 3);
  readonly vis = new Float32Array(TS * TS);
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
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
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
  addMound(x: number, z: number, rx: number, rz: number, ry: number, yaw: number, seed: number, sink = 0.08): void {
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
      }
    }
    this.touch(i0, i1, j0, j1);
  }

  /**
   * Lay out ground over a box: for each corner, shape(x, z, generated height)
   * gives the firm ground's height and the loose soil on it, or null to leave
   * it be. Whatever was pushed there before is replaced (a training drill
   * starting over).
   */
  sculpt(x0: number, z0: number, x1: number, z1: number, shape: (x: number, z: number, base: number) => { firm: number; loose: number } | null): void {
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
    const { H, D, L, U, V } = this;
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
        const x = i * CELL - b.cx;
        const z = j * CELL - b.cz;
        U[k] = x * b.ux + z * b.uz;
        V[k] = x * b.vx + z * b.vz;
      }
    }
    const move = (from: number, to: number, m: number) => {
      H[from] -= m;
      D[from] -= m;
      L[from] = Math.max(0, L[from] - m);
      H[to] += m;
      D[to] += m;
      L[to] += m;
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
      move(k, k2, ex);
      cut += ex;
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
      if (dh <= REPOSE || L[hi] <= 1e-4 || blocked(a, c)) return;
      move(hi, lo, Math.min(L[hi], (dh - REPOSE) * 0.24));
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

    // Load: loose soil in contact with the blade's face, a few metres deep.
    let load = 0;
    for (let k = 0; k < ni * nj; k++) {
      if (Math.abs(U[k]) > W + 0.25 || V[k] < -0.35 || V[k] > 3.5 || L[k] <= 0) continue;
      load += Math.min(L[k], Math.max(0, H[k] - this.edgeAt(b, U[k])));
    }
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
          t.delta[kk] = D[k];
          t.loose[kk] = L[k];
        }
      }
    }
    if (changed) this.touch(i0, i1, j0, j1);
    return { load, cut: cut * CELL * CELL, area: changed ? [i0 * CELL, j0 * CELL, i1 * CELL, j1 * CELL] : null };
  }

  /** Total soil moved from where it was generated, over a box (for tests: pushing conserves it). */
  volume(x0: number, z0: number, x1: number, z1: number): number {
    let v = 0;
    for (let j = Math.floor(z0 / CELL); j <= Math.ceil(z1 / CELL); j++) {
      for (let i = Math.floor(x0 / CELL); i <= Math.ceil(x1 / CELL); i++) {
        const t = this.peek(i >> TSHIFT, j >> TSHIFT);
        if (t) v += t.delta[((j & TMASK) << TSHIFT) | (i & TMASK)];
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

  private built = false;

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
      (x, z) => clamp01(this.looseAt(x, z) / 0.25) * 0.85,
      SOIL,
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
        // Colour: loose soil fresh and brown; freshly cut ground a shade darker.
        const t2 = t;
        const loose = clamp01(t2.loose[k] / 0.25) * 0.85;
        const cutK = t2.delta[k] < 0 ? clamp01(-t2.delta[k] / 0.3) * (1 - loose) : 0;
        const dk = 1 - 0.12 * cutK;
        col[v * 3] = t2.col[k * 3] * dk * (1 - loose) + SOIL.r * loose;
        col[v * 3 + 1] = t2.col[k * 3 + 1] * dk * (1 - loose) + SOIL.g * loose;
        col[v * 3 + 2] = t2.col[k * 3 + 2] * dk * (1 - loose) + SOIL.b * loose;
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
    const attrs = ['position', 'normal', 'color', 'sunVis'] as const;
    for (const name of attrs) {
      const a = this.geo.getAttribute(name) as BufferAttribute;
      a.clearUpdateRanges();
      if (partial) a.addUpdateRange(r0 * (N + 1) * a.itemSize, (r1 - r0 + 1) * (N + 1) * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Generate the nearest missing tile round (x, z), so the patch rarely waits for one. */
  private prewarm(x: number, z: number): void {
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
    if (best) this.tile(best[0], best[1]);
  }
}
