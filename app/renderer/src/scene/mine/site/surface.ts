/**
 * An imported site: a height grid read from a survey (GeoTIFF DEM, point
 * cloud, LandXML TIN), fitted to the mine's frame so the dozer can work on it.
 *
 * Survey frame: easting E, northing N, elevation Z (metres). Mine frame: the
 * dozer's start at the origin, x = east, z = south (three.js: -z is north),
 * y = height above the start.
 */

/** A survey as read, before fitting: rows run north to south, columns west to east. */
export interface SiteGrid {
  format: string;
  nx: number;
  nz: number;
  /** Cell size, metres. */
  cell: number;
  /** Easting and northing of cell (0, 0)'s centre (the north-west corner). */
  e0: number;
  n0: number;
  /** Heights, row-major; NaN where there is no data. */
  heights: Float32Array;
  /** Colour per cell (0..1), if the survey had it (a coloured point cloud). */
  rgb?: Float32Array;
  /** A design surface on the same grid (NaN where there is none), from LandXML. */
  design?: Float32Array;
  /** Coordinate system, as the file names it. */
  crs?: string;
  /** What the reader had to assume or skip, for the toast. */
  notes: string[];
}

/** Largest site kept, metres either side of its centre (bigger surveys are cropped). */
const MAX_HALF = 200;
/** Cells at most (bigger grids are coarsened). */
const MAX_CELLS = 900 * 900;
/** No finer than the dozer's own ground (0.5 m). */
const MIN_CELL = 0.5;

export class SiteSurface {
  readonly name: string;
  readonly format: string;
  readonly nx: number;
  readonly nz: number;
  readonly cell: number;
  /** Mine-frame x, z of cell (0, 0)'s centre. */
  readonly x0: number;
  readonly z0: number;
  /** Heights above the start, filled (no gaps). */
  readonly h: Float32Array;
  /** 1 where the survey had data, 0 where the gap was filled. */
  readonly valid: Uint8Array;
  readonly rgb: Float32Array | null;
  readonly design: Float32Array | null;
  /** Lowest and highest ground, and the mean round the edge (where the apron levels out). */
  readonly lo: number;
  readonly hi: number;
  readonly edge: number;
  /** Survey coordinates of the mine's origin (the start). */
  readonly origin: { e: number; n: number; z: number };
  readonly crs: string;
  readonly notes: string[];
  /** Share of the grid with real data. */
  readonly coverage: number;
  /** Which way the dozer starts (0: facing north, PI/2: west): along the flattest line. */
  readonly startYaw: number;

  constructor(name: string, g: SiteGrid) {
    this.name = name;
    this.format = g.format;
    this.crs = g.crs ?? 'local';
    this.notes = [...g.notes];
    let grid = crop(g, this.notes);
    grid = coarsen(grid, this.notes);
    const { nx, nz, cell } = grid;
    this.nx = nx;
    this.nz = nz;
    this.cell = cell;
    const valid = new Uint8Array(nx * nz);
    let nValid = 0;
    for (let k = 0; k < valid.length; k++) if (Number.isFinite(grid.heights[k])) (valid[k] = 1), nValid++;
    if (nValid < 16) throw new Error('the survey has (almost) no heights in it');
    this.valid = valid;
    this.coverage = nValid / valid.length;
    const h = fillGaps(grid.heights, nx, nz);
    this.rgb = grid.rgb ? fillColour(grid.rgb, valid, nx, nz) : null;
    // Start: the flattest spot near the middle big enough for the dozer.
    const [si, sj, yaw] = findStart(h, valid, nx, nz, cell, grid.design ? centroid(grid.design, nx, nz) : null);
    const z0 = sample(h, nx, nz, si, sj);
    this.origin = { e: grid.e0 + si * cell, n: grid.n0 - sj * cell, z: z0 };
    this.startYaw = yaw;
    for (let k = 0; k < h.length; k++) h[k] -= z0;
    this.h = h;
    if (grid.design) {
      const d = grid.design.slice();
      for (let k = 0; k < d.length; k++) d[k] -= z0;
      this.design = d;
    } else this.design = null;
    this.x0 = -si * cell;
    this.z0 = -sj * cell;
    let lo = Infinity;
    let hi = -Infinity;
    for (const y of h) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    this.lo = lo;
    this.hi = hi;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < nx; i++) {
      sum += h[i] + h[(nz - 1) * nx + i];
      n += 2;
    }
    for (let j = 0; j < nz; j++) {
      sum += h[j * nx] + h[j * nx + nx - 1];
      n += 2;
    }
    this.edge = sum / n;
  }

  /** The data's box in the mine frame. */
  get box(): { x0: number; z0: number; x1: number; z1: number } {
    return { x0: this.x0, z0: this.z0, x1: this.x0 + (this.nx - 1) * this.cell, z1: this.z0 + (this.nz - 1) * this.cell };
  }

  get hasDesign(): boolean {
    return !!this.design;
  }

  /** How far (x, z) is outside the data's box (0 inside). */
  outside(x: number, z: number): number {
    const b = this.box;
    const dx = Math.max(b.x0 - x, 0, x - b.x1);
    const dz = Math.max(b.z0 - z, 0, z - b.z1);
    return Math.hypot(dx, dz);
  }

  inside(x: number, z: number, margin = 0): boolean {
    return this.outside(x, z) <= margin;
  }

  /** Height at (x, z), clamped to the box's edge outside it. */
  height(x: number, z: number): number {
    return this.bilinear(this.h, x, z) ?? 0;
  }

  /** The design surface at (x, z), or null where there is none. */
  designAt(x: number, z: number): number | null {
    if (!this.design || !this.inside(x, z)) return null;
    const v = this.bilinear(this.design, x, z);
    return v === null || !Number.isFinite(v) ? null : v;
  }

  /** Steepest rise (rise over run) at (x, z), from the grid. */
  slope(x: number, z: number): number {
    const c = this.cell;
    const gx = (this.height(x + c, z) - this.height(x - c, z)) / (2 * c);
    const gz = (this.height(x, z + c) - this.height(x, z - c)) / (2 * c);
    return Math.hypot(gx, gz);
  }

  /** The survey's own colour at (x, z) into out (r, g, b 0..1); false if it has none there. */
  colour(x: number, z: number, out: { r: number; g: number; b: number }): boolean {
    const rgb = this.rgb;
    if (!rgb || !this.inside(x, z)) return false;
    const i = Math.max(0, Math.min(this.nx - 1, Math.round((x - this.x0) / this.cell)));
    const j = Math.max(0, Math.min(this.nz - 1, Math.round((z - this.z0) / this.cell)));
    const k = (j * this.nx + i) * 3;
    out.r = rgb[k];
    out.g = rgb[k + 1];
    out.b = rgb[k + 2];
    return true;
  }

  private bilinear(a: Float32Array, x: number, z: number): number | null {
    const fx = Math.max(0, Math.min(this.nx - 1.0001, (x - this.x0) / this.cell));
    const fz = Math.max(0, Math.min(this.nz - 1.0001, (z - this.z0) / this.cell));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const k = j * this.nx + i;
    const p = a[k];
    const q = a[k + 1];
    const r = a[k + this.nx];
    const s = a[k + this.nx + 1];
    if (!Number.isFinite(p + q + r + s)) {
      // At the edge of a design: the nearest corner with a value.
      const best = [p, q, r, s][(tx > 0.5 ? 1 : 0) + (tz > 0.5 ? 2 : 0)];
      return Number.isFinite(best) ? best : null;
    }
    const a0 = p + (q - p) * tx;
    const a1 = r + (s - r) * tx;
    return a0 + (a1 - a0) * tz;
  }

  /** A line for the toast. */
  summary(): string {
    const w = Math.round((this.nx - 1) * this.cell);
    const d = Math.round((this.nz - 1) * this.cell);
    const relief = (this.hi - this.lo).toFixed(1);
    return `${this.name} (${this.format}): ${w} × ${d} m at ${this.cell.toFixed(2)} m, relief ${relief} m${this.design ? ', design surface' : ''}${this.coverage < 0.98 ? `, ${Math.round((1 - this.coverage) * 100)}% gaps filled` : ''}`;
  }
}

function sample(h: Float32Array, nx: number, nz: number, i: number, j: number): number {
  return h[Math.max(0, Math.min(nz - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))];
}

/** Keep at most MAX_HALF either side of the data's middle. */
function crop(g: SiteGrid, notes: string[]): SiteGrid {
  const max = Math.floor((2 * MAX_HALF) / g.cell) + 1;
  if (g.nx <= max && g.nz <= max) return g;
  // Centre on the middle of the cells that have data.
  let si = 0;
  let sj = 0;
  let n = 0;
  for (let j = 0; j < g.nz; j += 4) {
    for (let i = 0; i < g.nx; i += 4) {
      if (!Number.isFinite(g.heights[j * g.nx + i])) continue;
      si += i;
      sj += j;
      n++;
    }
  }
  const ci = n ? Math.round(si / n) : g.nx >> 1;
  const cj = n ? Math.round(sj / n) : g.nz >> 1;
  const w = Math.min(g.nx, max);
  const d = Math.min(g.nz, max);
  const i0 = Math.max(0, Math.min(g.nx - w, ci - (w >> 1)));
  const j0 = Math.max(0, Math.min(g.nz - d, cj - (d >> 1)));
  const pick = (a: Float32Array, per: number) => {
    const out = new Float32Array(w * d * per);
    for (let j = 0; j < d; j++) out.set(a.subarray(((j0 + j) * g.nx + i0) * per, ((j0 + j) * g.nx + i0 + w) * per), j * w * per);
    return out;
  };
  notes.push(`cropped to the middle ${Math.round(w * g.cell)} × ${Math.round(d * g.cell)} m`);
  return {
    ...g,
    nx: w,
    nz: d,
    e0: g.e0 + i0 * g.cell,
    n0: g.n0 - j0 * g.cell,
    heights: pick(g.heights, 1),
    rgb: g.rgb ? pick(g.rgb, 3) : undefined,
    design: g.design ? pick(g.design, 1) : undefined,
  };
}

/** Average cells together until the grid is small enough and no finer than MIN_CELL. */
function coarsen(g: SiteGrid, notes: string[]): SiteGrid {
  let f = 1;
  while (g.cell * f < MIN_CELL - 1e-6 || Math.ceil(g.nx / f) * Math.ceil(g.nz / f) > MAX_CELLS) f++;
  if (f === 1) return g;
  const nx = Math.ceil(g.nx / f);
  const nz = Math.ceil(g.nz / f);
  const avg = (a: Float32Array, per: number) => {
    const out = new Float32Array(nx * nz * per);
    const cnt = new Uint16Array(nx * nz);
    for (let j = 0; j < g.nz; j++) {
      for (let i = 0; i < g.nx; i++) {
        const src = j * g.nx + i;
        if (!Number.isFinite(a[src * per])) continue;
        const dst = Math.floor(j / f) * nx + Math.floor(i / f);
        for (let c = 0; c < per; c++) out[dst * per + c] += a[src * per + c];
        cnt[dst]++;
      }
    }
    for (let k = 0; k < nx * nz; k++) for (let c = 0; c < per; c++) out[k * per + c] = cnt[k] ? out[k * per + c] / cnt[k] : NaN;
    return out;
  };
  notes.push(`resampled to ${(g.cell * f).toFixed(2)} m cells`);
  // Cell (0, 0) of the coarse grid is the middle of the first f x f block.
  const shift = ((f - 1) / 2) * g.cell;
  return { ...g, nx, nz, cell: g.cell * f, e0: g.e0 + shift, n0: g.n0 - shift, heights: avg(g.heights, 1), rgb: g.rgb ? avg(g.rgb, 3) : undefined, design: g.design ? avg(g.design, 1) : undefined };
}

/** Fill gaps from their neighbours, growing in from the edges of the data; what is left gets the mean. */
function fillGaps(src: Float32Array, nx: number, nz: number): Float32Array {
  let a = src.slice();
  let b = a.slice();
  let sum = 0;
  let n = 0;
  for (const v of a) if (Number.isFinite(v)) (sum += v), n++;
  const mean = n ? sum / n : 0;
  for (let pass = 0; pass < 96; pass++) {
    let missing = 0;
    let filled = 0;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        b[k] = a[k];
        if (Number.isFinite(a[k])) continue;
        missing++;
        let s = 0;
        let c = 0;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = j + dj;
          if (jj < 0 || jj >= nz) continue;
          for (let di = -1; di <= 1; di++) {
            const ii = i + di;
            if (ii < 0 || ii >= nx) continue;
            const v = a[jj * nx + ii];
            if (Number.isFinite(v)) (s += v), c++;
          }
        }
        if (c >= 2 || (c === 1 && pass > 4)) {
          b[k] = s / c;
          filled++;
        }
      }
    }
    [a, b] = [b, a];
    if (!missing || !filled) break;
  }
  for (let k = 0; k < a.length; k++) if (!Number.isFinite(a[k])) a[k] = mean;
  return a;
}

function fillColour(rgb: Float32Array, valid: Uint8Array, nx: number, nz: number): Float32Array {
  const out = rgb.slice();
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(nx * nz);
    for (let k = 0; k < ch.length; k++) ch[k] = valid[k] && Number.isFinite(rgb[k * 3 + c]) ? rgb[k * 3 + c] : NaN;
    const f = fillGaps(ch, nx, nz);
    for (let k = 0; k < ch.length; k++) out[k * 3 + c] = f[k];
  }
  return out;
}

/** Middle of the cells a design covers. */
function centroid(a: Float32Array, nx: number, nz: number): [number, number] | null {
  let si = 0;
  let sj = 0;
  let n = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (!Number.isFinite(a[j * nx + i])) continue;
      si += i;
      sj += j;
      n++;
    }
  }
  return n ? [Math.round(si / n), Math.round(sj / n)] : null;
}

/** The flattest real-data spot for the dozer (9 x 6 m) nearest the middle. */
function findStart(h: Float32Array, valid: Uint8Array, nx: number, nz: number, cell: number, near: [number, number] | null): [number, number, number] {
  const long = Math.ceil(4.5 / cell);
  const short = Math.ceil(3 / cell);
  const [ci, cj] = near ?? [nx >> 1, nz >> 1];
  const ri = long;
  const rj = long;
  const step = Math.max(1, Math.round(1 / cell));
  const lattice = Math.max(1, Math.round(2 / cell));
  // Candidates every 2 m, nearest the middle first.
  const cand: Array<[number, number, number]> = [];
  for (let j = cj % lattice; j < nz; j += lattice) {
    for (let i = ci % lattice; i < nx; i += lattice) {
      if (i - ri < 0 || j - rj < 0 || i + ri >= nx || j + rj >= nz) continue;
      cand.push([i, j, Math.hypot(i - ci, j - cj) * cell]);
    }
  }
  cand.sort((a, b) => a[2] - b[2]);
  let best: [number, number, number] = [ci, cj, 0];
  let bestScore = Infinity;
  for (const [i, j, d] of cand) {
    // Level ground wins; a little further out is fine for much flatter ground.
    if (d / 60 > bestScore) break;
    // Facing north (long along z) or west (long along x).
    for (const [ra, rb, yaw] of [
      [short, long, 0],
      [long, short, Math.PI / 2],
    ]) {
      let lo = Infinity;
      let hi = -Infinity;
      let ok = true;
      // The tilt across the machine (what tips it over) counts double.
      let sideA = 0;
      let sideB = 0;
      for (let b = -rb; b <= rb && ok; b += step) {
        for (let a = -ra; a <= ra; a += step) {
          const k = (j + b) * nx + i + a;
          if (!valid[k]) {
            ok = false;
            break;
          }
          lo = Math.min(lo, h[k]);
          hi = Math.max(hi, h[k]);
          const side = yaw === 0 ? Math.sign(a) : Math.sign(b);
          if (side > 0) sideA += h[k];
          else if (side < 0) sideB += h[k];
        }
      }
      if (!ok) continue;
      const per = yaw === 0 ? Math.floor(rb / step) * 2 + 1 : Math.floor(ra / step) * 2 + 1;
      const across = Math.abs(sideA - sideB) / (per * Math.ceil(Math.min(ra, rb) / step));
      const score = hi - lo + 2 * across + d / 60;
      if (score < bestScore) {
        bestScore = score;
        best = [i, j, yaw];
      }
    }
  }
  return best;
}
