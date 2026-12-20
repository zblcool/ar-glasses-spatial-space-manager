/**
 * What the walk-around (sop.ts) checks on each machine, as parts of it: sight gauges and fire
 * extinguishers (always there, at their right readings), and the faults a run can plant, shown where
 * they would be seen:
 *  - dozer: oil leaking from a left lift cylinder hose (down the hood door, pools on the fender and the
 *    ground), shoe bolts backed out on the left track, fuel or engine oil low in its sight gauge, the
 *    walkway extinguisher's needle in the red;
 *  - articulated truck: a broken headlight, a cut in the front left tyre's sidewall, the left hoist
 *    cylinder leaking at its gland, the extinguisher behind the cab in the red;
 *  - excavator: shoe bolts backed out on the left track, engine oil low, the extinguisher by the deck's
 *    step in the red, a boom cylinder hose leaking.
 * Each part goes on the part of the machine it belongs to (the truck's front or rear unit, the
 * excavator's upper), in that part's frame.
 */
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { Kit } from './materials';

export interface SopChecks {
  /** The parts, one group on each part of the machine they are on (added to it). */
  groups: Group[];
  /** Show these faults (step ids; the rest as they should be). */
  show(faults: string[]): void;
  /** The faults shown now. */
  readonly shown: string[];
}

type V3 = [number, number, number];

/** Shared materials (made once). */
let MATS: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  return {
    // Oil: dark brown-black and wet (glossy).
    oil: new MeshStandardMaterial({ color: '#33261a', roughness: 0.1, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    wet: new MeshStandardMaterial({ color: '#141210', roughness: 0.12, metalness: 0.4 }),
    fuel: new MeshStandardMaterial({ color: '#e3a92c', roughness: 0.2, metalness: 0, emissive: '#3a2c08', transparent: true, opacity: 0.92 }),
    engOil: new MeshStandardMaterial({ color: '#a8671a', roughness: 0.2, metalness: 0, emissive: '#2a1604', transparent: true, opacity: 0.94 }),
    face: new MeshStandardMaterial({ color: '#f1efe8', roughness: 0.5, metalness: 0 }),
    green: new MeshStandardMaterial({ color: '#1f9a3a', roughness: 0.5, side: DoubleSide }),
    red: new MeshStandardMaterial({ color: '#c42318', roughness: 0.5, side: DoubleSide }),
    bright: new MeshStandardMaterial({ color: '#c9c4bb', roughness: 0.25, metalness: 0.95 }),
    cord: new MeshStandardMaterial({ color: '#a59684', roughness: 0.85, metalness: 0.1 }),
    cut: new MeshStandardMaterial({ color: '#0b0a09', roughness: 0.95 }),
    crack: new MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.3 }),
    darkLens: new MeshStandardMaterial({ color: '#232628', roughness: 0.25, metalness: 0.2 }),
  };
}

/** Places parts on the machine's parts; keeps each check's two versions (as it should be, and faulty). */
class Checks implements SopChecks {
  readonly groups: Group[] = [];
  readonly shown: string[] = [];
  readonly m = MATS ?? (MATS = makeMats());
  private readonly variants = new Map<string, { ok: Group[]; bad: Group[] }>();
  private readonly on = new Map<Object3D, Group>();

  constructor(readonly kit: Kit) {}

  /** The group of parts on this part of the machine. */
  at(part: Object3D): Group {
    let g = this.on.get(part);
    if (!g) {
      g = new Group();
      g.name = `walkaround-checks-${part.name || 'part'}`;
      part.add(g);
      this.on.set(part, g);
      this.groups.push(g);
    }
    return g;
  }

  /** Check `id`'s two versions on a part (more than one part may carry them). */
  variant(id: string, part: Object3D): { ok: Group; bad: Group } {
    const ok = new Group();
    const bad = new Group();
    ok.name = `check-${id}-ok`;
    bad.name = `check-${id}-fault`;
    bad.visible = false;
    this.at(part).add(ok, bad);
    const v = this.variants.get(id) ?? { ok: [], bad: [] };
    v.ok.push(ok);
    v.bad.push(bad);
    this.variants.set(id, v);
    return { ok, bad };
  }

  mesh(g: Object3D, geo: BufferGeometry, mat: Material, p: V3, r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): Mesh {
    const m = new Mesh(geo, mat);
    m.position.set(...p);
    m.rotation.set(...r);
    m.scale.set(...s);
    m.castShadow = false;
    m.receiveShadow = true;
    g.add(m);
    return m;
  }

  show(faults: string[]): void {
    this.shown.length = 0;
    for (const [id, v] of this.variants) {
      const bad = faults.includes(id);
      for (const g of v.ok) g.visible = !bad;
      for (const g of v.bad) g.visible = bad;
      if (bad) this.shown.push(id);
    }
  }

  /**
   * A fire extinguisher standing at (x, y, z) in a bracket, its gauge facing out along x (`side` -1 or
   * 1): green band at the top, red either side; the needle in the green, or in the red when faulty.
   */
  extinguisher(id: string, part: Object3D, x: number, y: number, z: number, side: 1 | -1): void {
    const k = this.kit;
    const m = this.m;
    const g = this.at(part);
    const { ok, bad } = this.variant(id, part);
    const r = 0.085;
    const h = 0.5;
    this.mesh(g, new CylinderGeometry(r, r, h, 18), k.red, [x, y + h / 2, z]);
    this.mesh(g, new SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), k.red, [x, y + h, z]);
    this.mesh(g, new BoxGeometry(0.2, 0.03, 0.2), k.darkSteel, [x, y + 0.015, z]);
    for (const f of [0.2, 0.75]) this.mesh(g, new CylinderGeometry(r + 0.006, r + 0.006, 0.03, 18, 1, true), k.darkSteel, [x, y + h * f, z]);
    this.mesh(g, new BoxGeometry(0.03, h * 0.75, 0.05), k.darkSteel, [x - side * (r + 0.01), y + h * 0.48, z]);
    const vy = y + h + r * 0.75;
    this.mesh(g, new CylinderGeometry(0.026, 0.03, 0.08, 12), k.chrome, [x, vy, z]);
    this.mesh(g, new BoxGeometry(0.16, 0.016, 0.035), k.black, [x + side * 0.03, vy + 0.05, z], [0, 0, -side * 0.15]);
    this.mesh(g, new BoxGeometry(0.16, 0.016, 0.035), k.black, [x + side * 0.03, vy + 0.025, z], [0, 0, side * 0.05]);
    this.mesh(g, new CylinderGeometry(0.004, 0.004, 0.06, 6), k.yellow, [x, vy + 0.035, z + 0.03], [Math.PI / 2, 0, 0]);
    this.mesh(g, new CylinderGeometry(0.012, 0.012, h * 0.7, 8), k.hose, [x - side * 0.02, y + h * 0.6, z - r - 0.012]);
    const R = 0.032;
    const gx = x + side * 0.045;
    const gy = vy - 0.005;
    const dial = new Group();
    dial.position.set(gx, gy, z);
    dial.rotation.y = (side * Math.PI) / 2;
    g.add(dial);
    this.mesh(dial, new CylinderGeometry(R + 0.006, R + 0.006, 0.014, 20), k.chrome, [0, 0, -0.008], [Math.PI / 2, 0, 0]);
    this.mesh(dial, new CircleGeometry(R, 24), m.face, [0, 0, 0.0005]);
    this.mesh(dial, new RingGeometry(R * 0.55, R * 0.92, 16, 1, Math.PI / 2 - 0.5, 1.0), m.green, [0, 0, 0.001]);
    this.mesh(dial, new RingGeometry(R * 0.55, R * 0.92, 16, 1, Math.PI / 2 + 0.5, 1.4), m.red, [0, 0, 0.001]);
    this.mesh(dial, new RingGeometry(R * 0.55, R * 0.92, 16, 1, Math.PI / 2 - 1.5, 1.0), m.red, [0, 0, 0.001]);
    const needle = (into: Group, ang: number) => {
      const n = new Group();
      n.position.set(gx, gy, z);
      n.rotation.set(0, (side * Math.PI) / 2, 0);
      into.add(n);
      const piv = new Group();
      piv.rotation.z = ang;
      n.add(piv);
      this.mesh(piv, new BoxGeometry(0.004, R * 0.85, 0.002), k.black, [0, (R * 0.85) / 2, 0.002]);
      this.mesh(piv, new CircleGeometry(0.004, 10), k.black, [0, 0, 0.0025]);
    };
    needle(ok, 0);
    needle(bad, 1.25);
  }

  /**
   * A sight gauge with its middle at p, h tall, on a side facing out along x (`side` -1 or 1) or +z
   * (`side` 0): a dark glass on a plate, the level in it (`full` share, or `low` when faulty), red and
   * green marks.
   */
  sightGauge(id: string, part: Object3D, p: V3, h: number, side: 1 | -1 | 0, fluid: Material, full: number, low: number): void {
    const k = this.kit;
    const g = this.at(part);
    const { ok, bad } = this.variant(id, part);
    const face = (into: Group) => {
      const o = new Group();
      o.position.set(...p);
      o.rotation.y = side === 0 ? 0 : (side * Math.PI) / 2;
      into.add(o);
      return o;
    };
    const holder = face(g);
    this.mesh(holder, new BoxGeometry(0.07, h + 0.04, 0.012), k.black, [0, 0, -0.008]);
    this.mesh(holder, new BoxGeometry(0.034, h, 0.006), k.darkGlass, [0, 0, 0]);
    const col = (o: Group, share: number) => this.mesh(o, new BoxGeometry(0.026, h * share, 0.006), fluid, [0, -h / 2 + (h * share) / 2, 0.002]);
    col(face(ok), full);
    col(face(bad), low);
    this.mesh(holder, new BoxGeometry(0.06, 0.007, 0.004), this.m.red, [0, -h / 2 + h * 0.2, 0.006]);
    this.mesh(holder, new BoxGeometry(0.06, 0.007, 0.004), this.m.green, [0, -h / 2 + h * 0.9, 0.006]);
  }

  /** A pool of oil on a level surface at height y: a few overlapping blobs, so the edge is ragged. */
  pool(into: Group, x: number, y: number, z: number, r: number, blobs: Array<[number, number, number]>): void {
    for (const [dx, dz, f] of blobs) this.mesh(into, new CircleGeometry(r * f, 18), this.m.oil, [x + dx * r, y, z + dz * r], [-Math.PI / 2, 0, 0], [1.25, 1, 1]);
  }

  /** Shoe bolts backed out of a track's top run (at height `top`): heads standing proud, bright thread, a rust run. */
  bolts(into: Group, top: number, at: Array<[number, number, number, number]>): void {
    for (const [x, z, up, tilt] of at) {
      const b = new Group();
      b.position.set(x, top, z);
      b.rotation.set(tilt, 0, tilt * 0.6);
      into.add(b);
      this.mesh(b, new CylinderGeometry(0.011, 0.011, up, 8), this.m.bright, [0, up / 2, 0]);
      this.mesh(b, new CylinderGeometry(0.026, 0.026, 0.02, 6), this.kit.wornSteel, [0, up + 0.01, 0]);
      this.mesh(into, new BoxGeometry(0.03, 0.004, 0.09), this.kit.rust, [x - 0.02, top + 0.002, z + 0.05]);
    }
  }
}

/** The dozer's (its own frame; `root` its group). */
export function buildDozerChecks(kit: Kit, root: Object3D): SopChecks {
  const c = new Checks(kit);
  const m = c.m;
  // Fuel: the tank's sight gauge on its back (facing +z), clear of the right rear light's reflector plate.
  c.sightGauge('fuel', root, [0.2, 1.72, 1.978], 0.32, 0, m.fuel, 0.72, 0.07);
  // Engine oil: on the right side of the engine, on the panel under the doors (facing +x).
  c.sightGauge('engine-r', root, [0.804, 1.52, -2.62], 0.15, 1, m.engOil, 0.8, 0.08);
  // The walkway extinguisher: left fender, by the steps up at the back, its gauge facing out.
  c.extinguisher('extinguisher', root, -1.43, 1.455, 1.3, -1);

  // A lift cylinder hose leaking, left: wet at the fitting; a run down the hood door under it (dark on the
  // grille, plain on the paint below), widening to the fender; pools there and on the ground beside the track.
  {
    const { bad } = c.variant('hoses-l', root);
    c.mesh(bad, new SphereGeometry(0.035, 10, 8), m.wet, [-1.0, 2.49, -2.38], [0, 0, 0], [1, 1.4, 1]);
    const Z = -2.62;
    c.mesh(bad, new BoxGeometry(0.004, 0.62, 0.045), m.oil, [-0.799, 2.12, Z]);
    c.mesh(bad, new BoxGeometry(0.004, 0.2, 0.08), m.oil, [-0.799, 1.7, Z]);
    c.mesh(bad, new BoxGeometry(0.004, 0.16, 0.14), m.oil, [-0.799, 1.535, Z - 0.01]);
    c.mesh(bad, new BoxGeometry(0.03, 0.004, 0.18), m.oil, [-0.815, 1.4575, Z - 0.01]);
    for (const [y, r] of [[2.3, 0.02], [1.98, 0.018], [1.62, 0.022]] as const) c.mesh(bad, new SphereGeometry(r, 8, 6), m.oil, [-0.81, y, Z + 0.02], [0, 0, 0], [0.6, 1.7, 1]);
    c.pool(bad, -1.0, 1.4565, -2.4, 0.13, [[0, 0, 1], [0.8, 0.5, 0.6], [-0.6, -0.7, 0.55], [1.6, -0.2, 0.35]]);
    c.mesh(bad, new BoxGeometry(0.004, 0.13, 0.04), m.oil, [-1.728, 1.38, -2.36]);
    c.pool(bad, -1.95, 0.012, -2.34, 0.2, [[0, 0, 1], [0.9, 0.4, 0.6], [-0.7, 0.8, 0.5], [0.3, -0.9, 0.45]]);
  }

  // The left track: shoe bolts backed out on the top run (seen from the ground under the fender's edge).
  {
    const { bad } = c.variant('track-l', root);
    c.bolts(bad, 1.225, [
      [-1.505, -0.62, 0.075, 0.25],
      [-1.385, -0.6, 0.05, -0.15],
      [-1.505, -0.1, 0.085, 0.35],
    ]);
  }
  return c;
}

/** The articulated truck's: `front` and `rear` its units (their frames: the front axle's middle, the bogie's, on the ground). */
export function buildTruckChecks(kit: Kit, front: Object3D, rear: Object3D): SopChecks {
  const c = new Checks(kit);
  const m = c.m;
  // The extinguisher on the platform behind the cab, right side, its gauge facing out.
  c.extinguisher('extinguisher', front, 0.78, 1.88, 0.94, 1);

  // Left headlight broken: the lens dark, cracks across it, a corner gone.
  {
    const { bad } = c.variant('lights', front);
    c.mesh(bad, new BoxGeometry(0.27, 0.13, 0.006), m.darkLens, [-0.66, 2.0, -3.172]);
    for (const [a, l, dx, dy] of [[0.5, 0.16, 0, 0], [-0.7, 0.11, 0.03, 0.01], [1.3, 0.08, -0.05, -0.02]] as const) c.mesh(bad, new BoxGeometry(l, 0.005, 0.003), m.crack, [-0.66 + dx, 2.0 + dy, -3.177], [0, 0, a]);
    c.mesh(bad, new BoxGeometry(0.06, 0.05, 0.004), kit.black, [-0.56, 2.045, -3.178], [0, 0, 0.3]);
  }

  // A cut in the front left tyre's outer sidewall, upper front (where it is seen from standing): a dark
  // gash along it, cords showing. On the front unit, at the wheel (the wheel itself turns as it rolls;
  // the faults are put right once the engine runs, so it never rides round).
  {
    const { bad } = c.variant('tyre-fl', front);
    const W: V3 = [-1.33, 0.93, 0];
    // r out from the wheel's middle, th round from the top toward the front, x out from it (its face 0.41 m out there).
    const at = (r: number, th: number, x: number): V3 => [W[0] + x, W[1] + r * Math.cos(th), W[2] - r * Math.sin(th)];
    const th = 0.6;
    // (the gash open: the plies inside lighter than the black rubber, steel cords across it, dark lips)
    c.mesh(bad, new BoxGeometry(0.04, 0.075, 0.36), m.cut, at(0.72, th, -0.405), [-th, 0, 0]);
    c.mesh(bad, new BoxGeometry(0.04, 0.045, 0.32), m.cord, at(0.72, th, -0.41), [-th, 0, 0]);
    for (const d of [-0.11, -0.04, 0.03, 0.1]) c.mesh(bad, new BoxGeometry(0.01, 0.07, 0.008), m.bright, at(0.72, th + d / 0.72, -0.432), [-th - d / 0.72, 0, 0]);
  }

  // The left hoist cylinder leaking at its gland: wet on it, drips, a pool on the ground under it.
  {
    const { bad } = c.variant('hoist-l', rear);
    c.mesh(bad, new TorusGeometry(0.115, 0.025, 8, 18), m.wet, [-0.78, 1.0, -2.3], [0, Math.PI / 2, 0]);
    for (const [y, r] of [[0.85, 0.02], [0.6, 0.016], [0.35, 0.018]] as const) c.mesh(bad, new SphereGeometry(r, 8, 6), m.oil, [-0.8, y, -2.3], [0, 0, 0], [0.7, 1.7, 0.7]);
    c.pool(bad, -0.85, 0.012, -2.3, 0.28, [[0, 0, 1], [0.9, 0.3, 0.6], [-0.6, 0.8, 0.55], [0.2, -0.9, 0.5]]);
  }
  return c;
}

/** The 30 t excavator's: `under` its undercarriage, `upper` the upper (it swings; its frame 1.05 m up). */
export function buildExcavatorChecks(kit: Kit, under: Object3D, upper: Object3D): SopChecks {
  const c = new Checks(kit);
  const m = c.m;
  // Engine oil: a sight gauge low on the engine house's right side (facing +x).
  c.sightGauge('engine-r', upper, [1.497, 0.6, 0.5], 0.15, 1, m.engOil, 0.8, 0.08);
  // The extinguisher on the side of the tanks right of the boom, by the step up to the deck, its gauge facing out.
  c.extinguisher('extinguisher', upper, 1.59, 0.42, -0.6, 1);

  // The left track: shoe bolts backed out on the top run.
  {
    const { bad } = c.variant('track-l', under);
    c.bolts(bad, 0.78, [
      [-1.4, -0.5, 0.07, 0.25],
      [-1.2, -0.45, 0.05, -0.15],
      [-1.4, 0.3, 0.08, 0.35],
    ]);
  }

  // A boom cylinder hose leaking where the right cylinder comes out by the tanks: wet at the fitting, oil
  // sprayed on the tank's front and running down it, drips, a pool on the ground under the front.
  {
    const { bad } = c.variant('boom-hoses', upper);
    const Z = -1.578;
    c.mesh(bad, new SphereGeometry(0.04, 10, 8), m.wet, [0.5, 1.0, -1.6], [0, 0, 0], [1, 1.3, 1]);
    c.mesh(bad, new BoxGeometry(0.07, 0.5, 0.004), m.oil, [0.7, 1.02, Z]);
    c.mesh(bad, new BoxGeometry(0.12, 0.26, 0.004), m.oil, [0.72, 0.64, Z]);
    c.mesh(bad, new BoxGeometry(0.2, 0.13, 0.004), m.oil, [0.74, 0.445, Z]);
    c.mesh(bad, new BoxGeometry(0.1, 0.12, 0.004), m.oil, [0.62, 1.2, Z], [0, 0, 0.5]);
    for (const [y, r] of [[1.15, 0.02], [0.85, 0.018], [0.55, 0.022]] as const) c.mesh(bad, new SphereGeometry(r, 8, 6), m.oil, [0.7, y, Z - 0.015], [0, 0, 0], [0.6, 1.7, 1]);
    c.pool(bad, 0.75, 0.012 - 1.05, -1.85, 0.28, [[0, 0, 1], [0.8, 0.5, 0.6], [-0.7, 0.6, 0.5], [0.3, -0.8, 0.5]]);
  }
  return c;
}
