import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { Blade } from './ground';
import { Simplex } from './noise';
import { LAYER_OVERLAY, type SurroundInfo } from './surround';

/**
 * The training yard: soil laid out on the dozer's bench for practice, each
 * drill with a design to build (shown as string lines), a cut / fill map on
 * the ground (red: too high, blue: too low, green: on grade), a score, and
 * the blade's ends against the design on the cab's display, like a
 * grade-control system.
 *
 *  1. Stockpile: an irregular, lumpy heap to shape into a neat trapezoid
 *     (flat top, straight 1:2 sides).
 *  2. Pad: dumped loads and hollows to spread and level flat.
 *  3. Trench: a trench to backfill from its spoil heap, level with the ground.
 *
 * The two yards sit on the working bench either side of the start, between
 * the crest berm and the bench road, turned to follow the bench.
 */

/** What the yard needs from the mine. */
export interface YardGround {
  height(x: number, z: number): number;
  sculpt(x0: number, z0: number, x1: number, z1: number, shape: (x: number, z: number, base: number) => { firm: number; loose: number } | null): void;
  /** Copy the change into the distant pit mesh and clear track marks over a box. */
  settle(x0: number, z0: number, x1: number, z1: number): void;
}

/** A yard: centre and the axis along the bench (unit), half sizes along it (a) and across (b). */
interface Yard {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  ha: number;
  hb: number;
  /** Floor height (set when laid out). */
  floor: number;
}

const BENCH_TURN = Math.atan2(-0.172, 0.985);
const YARDS: Yard[] = [
  { cx: 61, cz: -8.75, ux: Math.cos(BENCH_TURN), uz: Math.sin(BENCH_TURN), ha: 21, hb: 10, floor: NaN },
  { cx: -61, cz: -8.75, ux: -Math.cos(BENCH_TURN), uz: Math.sin(BENCH_TURN), ha: 21, hb: 10, floor: NaN },
];
/** The yard's floor blends into the bench over this far (m). */
const BLEND = 3;

interface Drill {
  name: string;
  how: string;
  yard: number;
  /** Scoring rectangle in the yard frame (a along the bench, b across). */
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  tol: number;
  /** Design height over the floor at (a, b); the floor itself outside the work. */
  design(a: number, b: number): number;
  /** Soil laid out at the start: firm ground over the floor (dug: negative) and loose soil on it. */
  seed(a: number, b: number, n: Simplex): { firm: number; loose: number };
  /** Where the dozer starts (yard frame) and which way it faces (along +a: 1, -a: -1). */
  start: { a: number; b: number; face: 1 | -1 };
  /** Design lines (yard frame, height over the floor) and stakes. */
  lines: Array<[[number, number, number], [number, number, number]]>;
  stakes: Array<[number, number]>;
  /** Height over the floor marked on the stakes. */
  mark: number;
}

// ---- 1: stockpile ----------------------------------------------------------------
const SP = { a: 0, b: 0.5, ta: 4.5, tb: 2, h: 1.2, run: 2 };
function stockpileDesign(a: number, b: number): number {
  const d = Math.max(Math.abs(a - SP.a) - SP.ta, Math.abs(b - SP.b) - SP.tb, 0);
  return Math.max(0, SP.h - d / SP.run);
}
function stockpileSeed(a: number, b: number, n: Simplex): { firm: number; loose: number } {
  // The same heap, badly made: skewed and turned, one end long and low, the top lumpy,
  // a load dumped on one end, a hollow, a tongue spilling down one side.
  const tw = 0.14;
  const la = a - SP.a - 0.4;
  const lb = b - SP.b - 0.55;
  const ra = la * Math.cos(tw) - lb * Math.sin(tw);
  const rb = la * Math.sin(tw) + lb * Math.cos(tw);
  const ta = SP.ta + (ra > 0 ? 1.4 : -0.6);
  const tb = SP.tb - 0.2 + 0.5 * n.noise(ra * 0.25, 3.1);
  const run = 1.6 + 0.7 * (0.5 + 0.5 * n.noise(ra * 0.2 + 7, rb * 0.2));
  const d = Math.max(Math.abs(ra) - ta, Math.abs(rb) - tb, 0);
  const top = SP.h * (ra > 0 ? 0.82 : 1.05) + 0.22 * n.noise(ra * 0.45, rb * 0.45) + 0.1 * n.noise(ra * 1.3 + 4, rb * 1.3);
  let h = Math.max(0, top - d / run);
  const bump = (ca: number, cb: number, r: number, hh: number) => {
    const q = ((a - ca) ** 2 + (b - cb) ** 2) / (r * r);
    return q < 1 ? hh * (1 - q) * (1 - q) : 0;
  };
  h += bump(-3.2, 0.9, 2.3, 0.85) + bump(-1, -1.2, 1.3, 0.35);
  h -= Math.min(h, bump(2.6, 0.2, 1.8, 0.4));
  // The tongue: a lobe spilling off the low side.
  h += bump(1.2, -4.6, 2.2, 0.55);
  return { firm: 0, loose: h };
}

// ---- 2: pad ----------------------------------------------------------------------
const PAD = { a0: 5, a1: 19, b0: -5, b1: 5 };
function padSeed(a: number, b: number, n: Simplex): { firm: number; loose: number } {
  // Loads as dumped (round heaps no steeper than loose soil stands), hollows with soft edges.
  const heap = (ca: number, cb: number, r: number, hh: number) => {
    const q = ((a - ca) ** 2 + (b - cb) ** 2) / (r * r);
    return q < 1 ? hh * (1 - q) : 0;
  };
  const hollow = (ca: number, cb: number, r: number, hh: number) => {
    const q = ((a - ca) ** 2 + (b - cb) ** 2) / (r * r);
    return q < 1 ? hh * (1 - q) * (1 - q) : 0;
  };
  // Dumped loads (loose), and hollows dug into the firm ground.
  const lumpy = 1 + 0.15 * n.noise(a * 0.9, b * 0.9);
  const loose = (heap(8, 2, 2.2, 0.7) + heap(12.5, -2.6, 2.4, 0.78) + heap(16.5, 1.8, 2.0, 0.62)) * lumpy;
  const dig = hollow(10.5, 1.5, 2.3, 0.3) + hollow(15.8, -2.2, 2.0, 0.28) + hollow(6.5, -3, 1.4, 0.2);
  // The ground itself left rough by traffic.
  const rough = 0.05 * n.noise(a * 0.35 + 9, b * 0.35);
  const inPad = a > PAD.a0 - 1 && a < PAD.a1 + 1 && b > PAD.b0 - 1 && b < PAD.b1 + 1;
  return { firm: inPad ? rough - dig : 0, loose };
}

// ---- 3: trench -------------------------------------------------------------------
/** The trench (centre line along b), and its spoil heap alongside, toward the yard's middle. */
const TR = { a: -13, w: 0.8, b0: -6, b1: 6, depth: 1.0, wall: 0.3, spoil: -9 };
function trenchSeed(a: number, b: number, n: Simplex): { firm: number; loose: number } {
  // The trench: firm ground dug out, walls slightly battered, ends ramped.
  const da = Math.abs(a - TR.a);
  const inLen = Math.max(TR.b0 - b, b - TR.b1, 0);
  const dw = Math.max(0, da - TR.w) / TR.wall;
  const dl = inLen / 0.5;
  const firm = -Math.max(0, TR.depth - Math.max(dw, dl));
  // Spoil heaped alongside, on the outer side: a ridge, a little lumpy.
  const sa = a - TR.spoil;
  const along = b < TR.b0 - 0.5 ? (TR.b0 - 0.5 - b) / 1.6 : b > TR.b1 + 0.5 ? (b - TR.b1 - 0.5) / 1.6 : 0;
  const ridge = Math.max(0, 1.25 * (1 - Math.abs(sa) / 1.9) - along) * (1 + 0.12 * n.noise(b * 0.6, 2));
  return { firm, loose: ridge };
}

const DRILLS: Drill[] = [
  {
    name: 'Stockpile',
    how: 'shape the heap into a neat trapezoid: flat top 1.2 m up, straight 1:2 sides, clean floor round it',
    yard: 0,
    a0: -SP.ta - SP.h * SP.run - 1.5,
    a1: SP.ta + SP.h * SP.run + 1.5,
    b0: SP.b - SP.tb - SP.h * SP.run - 1.5,
    b1: SP.b + SP.tb + SP.h * SP.run + 1.5,
    tol: 0.15,
    design: stockpileDesign,
    seed: stockpileSeed,
    start: { a: -17, b: SP.b, face: 1 },
    lines: (() => {
      const L: Drill['lines'] = [];
      const t = [SP.ta, SP.tb];
      const o = [SP.ta + SP.h * SP.run, SP.tb + SP.h * SP.run];
      const corners = (h: [number, number], y: number) =>
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([sa, sb]) => [SP.a + sa * h[0], y, SP.b + sb * h[1]] as [number, number, number]);
      const top = corners(t as [number, number], SP.h);
      const toe = corners(o as [number, number], 0.02);
      for (let k = 0; k < 4; k++) {
        L.push([top[k], top[(k + 1) % 4]], [toe[k], toe[(k + 1) % 4]], [top[k], toe[k]]);
      }
      return L;
    })(),
    stakes: [
      [-SP.ta - SP.h * SP.run - 1, SP.b - SP.tb - SP.h * SP.run - 1],
      [SP.ta + SP.h * SP.run + 1, SP.b - SP.tb - SP.h * SP.run - 1],
      [SP.ta + SP.h * SP.run + 1, SP.b + SP.tb + SP.h * SP.run + 1],
      [-SP.ta - SP.h * SP.run - 1, SP.b + SP.tb + SP.h * SP.run + 1],
    ],
    mark: SP.h,
  },
  {
    name: 'Pad',
    how: 'spread the dumped loads, fill the hollows, level the pad flat (±8 cm); push the spare soil off its end',
    yard: 1,
    a0: PAD.a0,
    a1: PAD.a1,
    b0: PAD.b0,
    b1: PAD.b1,
    tol: 0.08,
    design: () => 0,
    seed: padSeed,
    start: { a: -2, b: 0, face: 1 },
    lines: (() => {
      const y = 0.03;
      const c: Array<[number, number, number]> = [
        [PAD.a0, y, PAD.b0],
        [PAD.a1, y, PAD.b0],
        [PAD.a1, y, PAD.b1],
        [PAD.a0, y, PAD.b1],
      ];
      return c.map((p, k) => [p, c[(k + 1) % 4]] as [[number, number, number], [number, number, number]]);
    })(),
    stakes: [
      [PAD.a0 - 0.8, PAD.b0 - 0.8],
      [PAD.a1 + 0.8, PAD.b0 - 0.8],
      [PAD.a1 + 0.8, PAD.b1 + 0.8],
      [PAD.a0 - 0.8, PAD.b1 + 0.8],
    ],
    mark: 0,
  },
  {
    name: 'Trench',
    how: 'push the spoil heap into the trench and leave it level with the ground (±10 cm)',
    yard: 1,
    a0: TR.a - TR.w - TR.wall - 1,
    a1: TR.spoil + 2.5,
    b0: TR.b0 - 1.5,
    b1: TR.b1 + 1.5,
    tol: 0.1,
    design: () => 0,
    seed: trenchSeed,
    start: { a: 0, b: 0, face: -1 },
    lines: (() => {
      const y = 0.03;
      const e = TR.w + TR.wall;
      const c: Array<[number, number, number]> = [
        [TR.a - e, y, TR.b0],
        [TR.a + e, y, TR.b0],
        [TR.a + e, y, TR.b1],
        [TR.a - e, y, TR.b1],
      ];
      return c.map((p, k) => [p, c[(k + 1) % 4]] as [[number, number, number], [number, number, number]]);
    })(),
    stakes: [
      [TR.a - 2.2, TR.b0 - 1.5],
      [TR.a - 2.2, TR.b1 + 1.5],
    ],
    mark: 0,
  },
];
export const DRILL_COUNT = DRILLS.length;

/** Cut / fill map resolution (m) and how far it floats over the soil. */
const MAP_CELL = 0.25;
const MAP_LIFT = 0.04;
/** Score: once this share is on grade, the drill counts as done. */
const DONE = 0.9;

export class Training {
  readonly group = new Group();
  /** The drill on, or -1. */
  current = -1;
  private readonly map: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly lines = new Group();
  private readonly lineMat = new MeshBasicMaterial({ color: '#ffa31a', toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false });
  private readonly stakeMat = new MeshBasicMaterial({ color: '#ff3d8b', toneMapped: false });
  private mapA = 0;
  private mapB = 0;
  private nextMap = 0;
  private startT = 0;
  /** The mine's clock, as of the last update. */
  private now = 0;
  private best = 0;
  private done = false;
  score = 0;
  private cutVol = 0;
  private fillVol = 0;
  /** Messages for the user. */
  onToast: (msg: string) => void = () => {};

  constructor(private readonly ground: YardGround) {
    this.group.name = 'training';
    this.map = new Mesh(
      new BufferGeometry(),
      // Both sides: the left yard's frame is mirrored, which turns its triangles over.
      new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
    );
    this.map.frustumCulled = false;
    this.map.renderOrder = 3;
    this.group.add(this.map, this.lines);
    this.group.visible = false;
  }

  get name(): string {
    return this.current >= 0 ? DRILLS[this.current].name : '';
  }

  /** Mine coordinates of a yard point (a along the bench, b across). */
  private world(y: Yard, a: number, b: number): [number, number] {
    // b runs toward the bench's back: the bench axis turned a quarter left.
    const vx = -y.uz * Math.sign(y.ux);
    const vz = Math.abs(y.ux);
    return [y.cx + y.ux * a + vx * b, y.cz + y.uz * a + vz * b];
  }

  /** Yard frame of a mine point. */
  private local(y: Yard, x: number, z: number): [number, number] {
    const dx = x - y.cx;
    const dz = z - y.cz;
    const vx = -y.uz * Math.sign(y.ux);
    const vz = Math.abs(y.ux);
    return [dx * y.ux + dz * y.uz, dx * vx + dz * vz];
  }

  /**
   * Start a drill (or start it over): lay its soil out, put up its design,
   * and say where the dozer goes. Returns the dozer's start (mine frame, yaw).
   */
  start(i: number): { x: number; z: number; yaw: number } {
    const d = DRILLS[i];
    const y = YARDS[d.yard];
    this.layOut(y, d, i);
    this.current = i;
    this.startT = this.now;
    this.best = 0;
    this.done = false;
    this.buildMarks(d, y);
    this.group.visible = true;
    this.nextMap = 0;
    const [x, z] = this.world(y, d.start.a, d.start.b);
    const fx = y.ux * d.start.face;
    const fz = y.uz * d.start.face;
    // The dozer faces -Z at yaw 0: forward is (-sin yaw, -cos yaw).
    return { x, z, yaw: Math.atan2(-fx, -fz) };
  }

  stop(): void {
    this.current = -1;
    this.group.visible = false;
  }

  /** The yard floor flattened (blended into the bench round it) and the drill's soil laid on it. */
  private layOut(y: Yard, d: Drill, seed: number): void {
    const corners = [
      [-y.ha - BLEND, -y.hb - BLEND],
      [y.ha + BLEND, -y.hb - BLEND],
      [y.ha + BLEND, y.hb + BLEND],
      [-y.ha - BLEND, y.hb + BLEND],
    ].map(([a, b]) => this.world(y, a, b));
    const x0 = Math.min(...corners.map((c) => c[0]));
    const x1 = Math.max(...corners.map((c) => c[0]));
    const z0 = Math.min(...corners.map((c) => c[1]));
    const z1 = Math.max(...corners.map((c) => c[1]));
    if (y.floor !== y.floor) {
      // The floor: the bench's mean height over the yard, as generated.
      let sum = 0;
      let n = 0;
      this.ground.sculpt(x0, z0, x1, z1, (x, z, base) => {
        const [a, b] = this.local(y, x, z);
        if (Math.abs(a) <= y.ha && Math.abs(b) <= y.hb) {
          sum += base;
          n++;
        }
        return null;
      });
      y.floor = n ? sum / n : 0;
    }
    const noise = new Simplex(101 + seed * 7);
    // Drills sharing a yard each keep to their own half; the rest of the yard is left as it is.
    const own = DRILLS.filter((o) => o.yard === d.yard);
    this.ground.sculpt(x0, z0, x1, z1, (x, z, base) => {
      const [a, b] = this.local(y, x, z);
      const out = Math.max(Math.abs(a) - y.ha, Math.abs(b) - y.hb, 0);
      if (out >= BLEND) return null;
      if (own.length > 1 && !inside(d, a, b, 3.5)) {
        // Another drill's ground: untouched (unless this is the first lay-out of the yard).
        if (own.some((o) => o !== d && inside(o, a, b, 3.5))) return null;
      }
      const k = smooth(out / BLEND);
      const s = inside(d, a, b, 4) ? d.seed(a, b, noise) : { firm: 0, loose: 0 };
      return { firm: y.floor + s.firm * (1 - k) + (base - y.floor) * k, loose: s.loose * (1 - k) };
    });
    this.ground.settle(x0, z0, x1, z1);
  }

  /** String lines and stakes for the design, in the mine frame. */
  private buildMarks(d: Drill, y: Yard): void {
    for (const c of this.lines.children) (c as Mesh).geometry.dispose();
    this.lines.clear();
    const p = (q: [number, number, number]) => {
      const [x, z] = this.world(y, q[0], q[2]);
      return new Vector3(x, y.floor + q[1], z);
    };
    const up = new Vector3(0, 1, 0);
    for (const [a, b] of d.lines) {
      const A = p(a);
      const B = p(b);
      const len = A.distanceTo(B);
      const m = new Mesh(new CylinderGeometry(0.03, 0.03, len, 6, 1, true), this.lineMat);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.copy(new Quaternion().setFromUnitVectors(up, B.clone().sub(A).normalize()));
      this.lines.add(m);
    }
    for (const [a, b] of d.stakes) {
      const [x, z] = this.world(y, a, b);
      const g = this.ground.height(x, z);
      const top = y.floor + Math.max(1.4, d.mark + 0.5);
      const m = new Mesh(new CylinderGeometry(0.035, 0.035, top - g + 0.3, 6), this.stakeMat);
      m.position.set(x, (top + g - 0.3) / 2, z);
      this.lines.add(m);
      // The design height marked on each stake, as a band.
      const band = new Mesh(new CylinderGeometry(0.06, 0.06, 0.08, 8), this.lineMat);
      band.position.set(x, y.floor + d.mark + 0.02, z);
      this.lines.add(band);
    }
    for (const o of this.lines.children) o.layers.set(LAYER_OVERLAY);
    this.map.layers.set(LAYER_OVERLAY);
    this.buildMap(d);
  }

  private buildMap(d: Drill): void {
    const na = Math.round((d.a1 - d.a0) / MAP_CELL);
    const nb = Math.round((d.b1 - d.b0) / MAP_CELL);
    this.mapA = na;
    this.mapB = nb;
    const nv = (na + 1) * (nb + 1);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(nv * 3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(nv * 4), 4));
    const idx = new Uint32Array(na * nb * 6);
    let n = 0;
    for (let j = 0; j < nb; j++) {
      for (let i = 0; i < na; i++) {
        const a = j * (na + 1) + i;
        idx.set([a, a + na + 1, a + 1, a + 1, a + na + 1, a + na + 2], n);
        n += 6;
      }
    }
    g.setIndex(new BufferAttribute(idx, 1));
    this.map.geometry.dispose();
    this.map.geometry = g;
  }

  /** Once per frame: the cut / fill map and the score, a few times a second. */
  update(t: number): void {
    this.now = t;
    if (this.current < 0 || t < this.nextMap) return;
    this.nextMap = t + 0.25;
    const d = DRILLS[this.current];
    const y = YARDS[d.yard];
    const g = this.map.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    const P = pos.array as Float32Array;
    const C = col.array as Float32Array;
    const na = this.mapA;
    const nb = this.mapB;
    let ok = 0;
    let all = 0;
    let cut = 0;
    let fill = 0;
    const cell = MAP_CELL * MAP_CELL;
    for (let j = 0; j <= nb; j++) {
      for (let i = 0; i <= na; i++) {
        const a = d.a0 + i * MAP_CELL;
        const b = d.b0 + j * MAP_CELL;
        const [x, z] = this.world(y, a, b);
        const h = this.ground.height(x, z);
        const e = h - (y.floor + d.design(a, b));
        const k = j * (na + 1) + i;
        P[k * 3] = x;
        P[k * 3 + 1] = h + MAP_LIFT;
        P[k * 3 + 2] = z;
        all++;
        if (Math.abs(e) <= d.tol) {
          ok++;
          C.set([0.25, 1, 0.45, 0.22], k * 4);
        } else {
          const m = Math.min(1, (Math.abs(e) - d.tol) / 0.6);
          if (e > 0) {
            cut += (e - d.tol) * cell;
            C.set([1, 0.35 - 0.25 * m, 0.2 - 0.15 * m, 0.25 + 0.35 * m], k * 4);
          } else {
            fill += (-e - d.tol) * cell;
            C.set([0.2 - 0.15 * m, 0.55 - 0.2 * m, 1, 0.25 + 0.35 * m], k * 4);
          }
        }
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.score = all ? ok / all : 0;
    this.cutVol = cut;
    this.fillVol = fill;
    this.best = Math.max(this.best, this.score);
    if (!this.done && this.score >= DONE) {
      this.done = true;
      this.onToast(`${d.name} drill done in ${clock(t - this.startT)} · ${Math.round(this.score * 100)} % on grade`);
    }
  }

  /** The display's numbers: score, what is left to cut and fill, the blade's ends against the design. */
  info(blade: Blade, now: number): SurroundInfo | null {
    if (this.current < 0) return null;
    const d = DRILLS[this.current];
    const y = YARDS[d.yard];
    const end = (s: -1 | 1): number | null => {
      const x = blade.cx + blade.ux * blade.halfW * s * 0.96;
      const z = blade.cz + blade.uz * blade.halfW * s * 0.96;
      const [a, b] = this.local(y, x, z);
      if (a < d.a0 || a > d.a1 || b < d.b0 || b > d.b1) return null;
      return (s < 0 ? blade.yL : blade.yR) - (y.floor + d.design(a, b));
    };
    const pct = Math.round(this.score * 100);
    return {
      title: `DRILL ${this.current + 1}/${DRILLS.length} · ${d.name.toUpperCase()}`,
      lines: [
        { text: `ON GRADE ${pct}%  best ${Math.round(this.best * 100)}%`, colour: this.score >= DONE ? '#5dffa0' : '#cfefff' },
        { text: `CUT ${this.cutVol.toFixed(1)} m³  FILL ${this.fillVol.toFixed(1)} m³` },
        { text: `±${Math.round(d.tol * 100)} cm · ${clock(now - this.startT)}` },
        { text: 'T next · ⇧T start over', colour: '#9fb8c4' },
      ],
      bladeL: end(-1),
      bladeR: end(1),
      tolerance: d.tol,
    };
  }

  /** The drill's instructions. */
  how(i: number): string {
    return `Drill ${i + 1}/${DRILLS.length} · ${DRILLS[i].name}: ${DRILLS[i].how}`;
  }

  /** Dev: a drill's scoring box in the mine frame, and its design at its centre. */
  box(i: number): { x: number; z: number; floor: number } {
    const d = DRILLS[i];
    const y = YARDS[d.yard];
    const [x, z] = this.world(y, (d.a0 + d.a1) / 2, (d.b0 + d.b1) / 2);
    return { x, z, floor: y.floor };
  }
}

function inside(d: Drill, a: number, b: number, margin: number): boolean {
  return a > d.a0 - margin && a < d.a1 + margin && b > d.b0 - margin && b < d.b1 + margin;
}

function smooth(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function clock(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Is (x, z) in a training yard (so props keep clear of it)? */
export function inYard(x: number, z: number, margin = 2): boolean {
  for (const y of YARDS) {
    const dx = x - y.cx;
    const dz = z - y.cz;
    const a = dx * y.ux + dz * y.uz;
    const vx = -y.uz * Math.sign(y.ux);
    const vz = Math.abs(y.ux);
    const b = dx * vx + dz * vz;
    if (Math.abs(a) < y.ha + margin && Math.abs(b) < y.hb + margin) return true;
  }
  return false;
}
