import {
  Box3,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  Object3D,
  SphereGeometry,
  Vector3,
  type Material,
} from 'three';
import { Builder, prismX, xf, type V3 } from './build';
import type { Kit } from './materials';
import { Simplex } from './noise';

/**
 * The other machines in the pit, all generic: a rigid haul truck, a
 * hydraulic excavator, a pickup with a whip flag, a light tower and a
 * blasthole drill. Each is built in its own frame: ground at y = 0, facing -Z.
 */

export const TRUCK = {
  /** Axle positions (z) and tyre radius (a 40.00R57 tyre, as the class runs: reference.ts, HAUL_REF). */
  frontAxle: -3.0,
  rearAxle: 3.1,
  tyreR: 1.78,
  /** Wheel centres: [x, z]. Front tread 5.6 m; the rear duals 1.17 m apart about 4.96 m centres. */
  wheels: [
    [-2.8, -3.0],
    [2.8, -3.0],
    [-3.065, 3.1],
    [-1.895, 3.1],
    [1.895, 3.1],
    [3.065, 3.1],
  ] as Array<[number, number]>,
  /** Deck (the cab's floor) and the top of the cab's ROPS. */
  deck: 3.83,
  cabTop: 5.78,
  /** The body's side tops at its front (z -3.7) and near its tail (z 5.8): the loading height between. */
  sideFront: 6.25,
  sideRear: 5.95,
};

/** The body's side top at z (the loading height there: what a shovel's bucket must clear). */
export function truckSideAt(z: number): number {
  return TRUCK.sideFront + ((TRUCK.sideRear - TRUCK.sideFront) * (z + 3.7)) / 9.5;
}

/** Haul truck body without wheels (those are instanced and spin) or load. */
export function truckBody(b: Builder, k: Kit): void {
  // Chassis.
  for (const s of [-1, 1]) b.box(k.darkSteel, [0.5, 0.9, 11], [s * 0.95, 1.75, -0.2]);
  b.box(k.darkSteel, [4.8, 0.9, 1.1], [0, TRUCK.tyreR, TRUCK.rearAxle]);
  b.box(k.darkSteel, [5.0, 0.5, 0.9], [0, TRUCK.tyreR + 0.2, TRUCK.frontAxle]);
  for (const s of [-1, 1]) b.cyl(k.chrome, 0.22, 0.22, 1.3, [s * 2.2, 2.7, TRUCK.frontAxle - 0.2]);
  b.box(k.darkSteel, [6.9, 0.7, 0.5], [0, 1.4, -6.15], [0, 0, 0], 0.05);
  // Engine bay and grille under the deck.
  b.box(k.truckYellow, [3.0, 2.3, 3.0], [0, 2.55, -4.7], [0, 0, 0], 0.05);
  b.box(k.grille, [2.7, 2.0, 0.08], [0, 2.4, -6.22]);
  b.box(k.truckYellow, [3.0, 0.15, 0.15], [0, 3.48, -6.22]);
  // Deck with rails, cab on the left, air filters on the right.
  const D = TRUCK.deck;
  const C = TRUCK.cabTop - D;
  b.box(k.tread, [7.3, 0.16, 2.9], [0, D - 0.08, -5.0]);
  b.box(k.truckYellow, [7.3, 0.3, 0.12], [0, D - 0.23, -6.42]);
  b.rod(k.truckYellow, [-3.6, D + 0.92, -6.38], [3.6, D + 0.92, -6.38], 0.04, 6);
  for (const x of [-3.6, -1.2, 1.2, 3.6]) b.rod(k.truckYellow, [x, D - 0.03, -6.38], [x, D + 0.92, -6.38], 0.04, 6);
  b.rod(k.truckYellow, [3.6, D + 0.92, -6.38], [3.6, D + 0.92, -3.7], 0.04, 6);
  b.box(k.truckYellow, [1.95, C, 2.35], [-2.4, D + C / 2, -5.05], [0, 0, 0], 0.08);
  b.box(k.darkGlass, [1.65, 0.95, 0.04], [-2.4, D + C - 0.6, -6.23]);
  for (const s of [-1, 1]) b.box(k.darkGlass, [0.04, 0.95, 1.7], [-2.4 + s * 0.98, D + C - 0.6, -5.0]);
  b.cyl(k.amber, 0.1, 0.1, 0.18, [-2.9, TRUCK.cabTop + 0.09, -4.4]);
  for (const x of [1.4, 2.6]) b.cyl(k.black, 0.35, 0.35, 1.2, [x, D + 0.6, -5.2]);
  for (const x of [-3.2, -1.6, 1.6, 3.2]) b.box(k.lens, [0.35, 0.22, 0.04], [x, D - 0.4, -6.46]);
  // Stair across the front, bottom right to the deck.
  b.beam(k.truckYellow, [3.3, 0.7, -6.62], [-0.2, D - 0.05, -6.62], 0.1, 0.12);
  b.beam(k.truckYellow, [3.3, 1.7, -6.75], [-0.2, D + 0.95, -6.75], 0.06, 0.06);
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    b.box(k.tread, [0.42, 0.04, 0.5], [3.3 - 3.5 * t, 0.7 + (D - 0.75) * t, -6.4]);
  }
  // Mirrors, inside the body's width.
  for (const s of [-1, 1]) {
    b.rod(k.black, [s * 3.45, D + 0.15, -6.2], [s * 3.62, D + 1.2, -6.6], 0.04, 6);
    b.box(k.black, [0.3, 0.6, 0.06], [s * 3.62, D + 1.5, -6.6]);
  }
  // Dump body: floor sloping up to the tail, sides, headboard, canopy over the cab.
  b.box(k.truckYellow, [7.0, 0.35, 10.4], [0, 3.55, 1.5], [-0.065, 0, 0]);
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -3.7 : 3.48;
    b.add(
      k.truckYellow,
      prismX(
        [
          [-3.7, 3.25],
          [6.7, 3.95],
          [6.7, 4.5],
          [5.8, TRUCK.sideRear],
          [-3.7, TRUCK.sideFront],
        ],
        x0,
        x0 + 0.22,
      ),
    );
    for (const z of [-2.2, -0.2, 1.8, 3.8]) b.box(k.truckYellow, [0.14, truckSideAt(z) - 3.7, 0.32], [s * 3.76, (truckSideAt(z) + 3.6) / 2, z]);
    // The top rail, flush with the side's top edge.
    b.box(k.truckYellow, [0.3, 0.26, 9.6], [s * 3.6, truckSideAt(1.05) - 0.13, 1.05], [Math.atan2(TRUCK.sideFront - TRUCK.sideRear, 9.5), 0, 0]);
    b.rod(k.chrome, [s * 1.1, 2.0, -1.6], [s * 1.1, 3.25, -0.6], 0.16, 10);
  }
  b.box(k.truckYellow, [7.4, 3.1, 0.28], [0, 4.8, -3.75]);
  b.box(k.truckYellow, [7.4, 0.32, 3.4], [0, 6.45, -5.3], [0.04, 0, 0], 0.05);
  for (const x of [-2.4, 0, 2.4]) b.box(k.truckYellow, [0.2, 0.3, 3.2], [x, 6.2, -5.2]);
  b.box(k.darkSteel, [1.6, 0.4, 0.5], [0, 2.6, 6.0]);

  // Near detail (drawn with the materials above, so the instanced fleet costs no more draw calls).
  const R = TRUCK.rearAxle;
  // Rear axle housing and its differential; the rock ejector bars hanging between each dual pair.
  b.cyl(k.darkSteel, 0.42, 0.42, 3.0, [0, TRUCK.tyreR, R], [0, 0, Math.PI / 2], 16);
  b.add(k.darkSteel, new SphereGeometry(0.75, 16, 10), xf([0, TRUCK.tyreR, R + 0.1], [0, 0, 0], [1, 0.9, 0.8]));
  for (const s of [-1, 1]) {
    b.rod(k.darkSteel, [s * 2.48, 3.3, R - 0.3], [s * 2.48, 1.2, R - 1.55], 0.05, 6);
    b.box(k.darkSteel, [0.12, 0.12, 0.25], [s * 2.48, 1.18, R - 1.6]);
  }
  // Body pivot pins at the tail of the chassis, the hoist cylinders' trunnions on the frame.
  for (const s of [-1, 1]) {
    b.cyl(k.darkSteel, 0.22, 0.22, 0.35, [s * 0.95, 2.95, 5.2], [0, 0, Math.PI / 2], 12);
    b.box(k.darkSteel, [0.3, 0.6, 0.5], [s * 1.1, 2.0, -1.6]);
  }
  // Fuel tank on the left of the frame, hydraulic tank on the right, between the axles.
  b.box(k.darkSteel, [0.9, 1.1, 2.2], [-1.75, 1.9, 0.2], [0, 0, 0], 0.12);
  b.cyl(k.black, 0.14, 0.14, 0.1, [-1.75, 2.48, -0.5]);
  b.box(k.truckYellow, [0.8, 1.2, 1.6], [1.7, 2.0, -0.2], [0, 0, 0], 0.1);
  b.box(k.darkGlass, [0.02, 0.4, 0.06], [2.11, 2.0, -0.5]);
  // Ladder up the left of the front bumper to the deck, beside the stair.
  for (const x of [-3.15, -2.75]) b.rod(k.truckYellow, [x, 0.6, -6.55], [x, D, -6.55], 0.03, 6);
  for (let y = 0.9; y < D; y += 0.38) b.rod(k.truckYellow, [-3.15, y, -6.55], [-2.75, y, -6.55], 0.02, 6);
  // Wipers on the windscreen; the canopy's lip along its front edge.
  for (const dx of [-0.4, 0.35]) b.rod(k.black, [-2.4 + dx, D + C - 1.05, -6.26], [-2.4 + dx + 0.25, D + C - 0.35, -6.26], 0.015, 4);
  b.box(k.truckYellow, [7.4, 0.42, 0.12], [0, 6.4, -6.98], [0, 0, 0], 0.03);
  // Tail and stop lights under the body's tail; a reverse alarm.
  for (const s of [-1, 1]) {
    b.box(k.lens, [0.28, 0.2, 0.04], [s * 1.6, 2.35, 6.27]);
    b.box(k.amber, [0.16, 0.16, 0.04], [s * 1.25, 2.35, 6.27]);
  }
  b.box(k.black, [0.3, 0.2, 0.15], [0, 2.25, 6.3]);
}

/** One wheel (tread, sidewalls, rim, hub), axis along x, centred on the origin; one geometry per material. */
export function wheelParts(k: Kit): Array<{ geo: BufferGeometry; mat: Material }> {
  const r = TRUCK.tyreR;
  const w = 1.05;
  const tread = new CylinderGeometry(r, r, w, 44, 1, true).rotateZ(Math.PI / 2);
  const b = new Builder(1);
  b.add(k.tyre, tread, undefined, true);
  for (const s of [-1, 1]) {
    b.add(k.rubber, new CircleGeometry(r, 44), xf([s * w * 0.5, 0, 0], [0, (s * Math.PI) / 2, 0]));
    b.add(k.truckYellow, new CircleGeometry(r * 0.56, 24), xf([s * (w * 0.5 + 0.03), 0, 0], [0, (s * Math.PI) / 2, 0]));
    b.cyl(k.darkSteel, 0.42, 0.42, 0.2, [s * (w * 0.5 + 0.08), 0, 0], [0, 0, Math.PI / 2], 16);
    for (let i = 0; i < 12; i++) {
      const t = (i / 12) * Math.PI * 2;
      b.cyl(k.darkSteel, 0.035, 0.035, 0.08, [s * (w * 0.5 + 0.06), Math.cos(t) * 0.58, Math.sin(t) * 0.58], [0, 0, Math.PI / 2], 6);
    }
  }
  const g = b.build('wheel');
  return g.children.map((c) => ({ geo: (c as Mesh).geometry, mat: (c as Mesh).material as Material }));
}

/** A heaped load of blasted rock that sits in the dump body (scaled by fill). */
export function loadGeometry(): BufferGeometry {
  const g = new SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const n = new Simplex(5);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + 0.18 * n.noise(x * 2.3, z * 2.3) + 0.08 * n.noise(x * 7, z * 7 + 3);
    p.setXYZ(i, x * 3.35, y * 2.4 * k, z * 4.9);
  }
  g.computeVertexNormals();
  g.translate(0, 4.0, 1.4);
  return g;
}

/**
 * The excavator: a generic 250 t class hydraulic backhoe (reference.ts, EXC_REF), the class that
 * loads the pit's 180–230 t trucks. Its crawlers 5.0 m apart on 1.0 m shoes, the cab on a pedestal,
 * the counterweight swinging 6.3 m out, an 8.6 m boom and a 4.0 m stick; its loading cycle
 * (traffic.ts) keeps within its joints' travel.
 */
export const EXC = {
  /** Track centres apart (m), the shoes' width, the idler and sprocket centres (z) and the belt's radius round them. */
  gauge: 5.0,
  shoe: 1.0,
  idlerZ: 3.22,
  beltR: 0.72,
  /** The superstructure's swing bearing height above the ground (m). */
  upperY: 1.95,
  /** Boom (up +), stick (out +) and bucket (curled +, tipped out -) travel: with them its working range is the class's (EXC_REF). */
  boom: [-0.7, 0.85] as [number, number],
  stick: [-0.6, 0.58] as [number, number],
  bucket: [-1.0, 1.55] as [number, number],
  /** The bucket's side profile, [z, y] about its pivot (m), and its width between the side plates. */
  bucketSide: [
    [0.3, 0.2],
    [0.35, -1.6],
    [-0.6, -2.2],
    [-2.3, -1.9],
    [-1.6, -0.6],
    [-0.4, 0.4],
  ] as Array<[number, number]>,
  bucketWidth: 3.5,
};

/** The bucket's capacity (m3): its side profile across its width, the heap the profile closes over the strike line. */
export const EXC_BUCKET_M3 = (() => {
  const p = EXC.bucketSide;
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [z0, y0] = p[i];
    const [z1, y1] = p[(i + 1) % p.length];
    a += z0 * y1 - z1 * y0;
  }
  return (Math.abs(a) / 2) * EXC.bucketWidth;
})();

/** A haul truck's payload (t): the 180–230 t class the pit's trucks are (reference.ts, HAUL_REF), at its middle. */
export const TRUCK_PAYLOAD_T = 200;
/** Passes to fill one: the bucket at the 1.8 t/m3 its capacity is rated at, a little under 28 t a pass. */
export const EXC_PASSES = Math.round(TRUCK_PAYLOAD_T / (EXC_BUCKET_M3 * 1.8));

/** Hydraulic excavator: undercarriage, upper (swings), boom, stick, bucket, with cylinders that follow. */
export class Excavator {
  readonly group = new Group();
  readonly under: Group;
  readonly upper = new Object3D();
  readonly boom = new Object3D();
  readonly stick = new Object3D();
  readonly bucket = new Object3D();
  readonly struts: Strut[] = [];

  constructor(k: Kit) {
    this.group.name = 'excavator';
    const under = new Builder(1.5);
    const IZ = EXC.idlerZ;
    const R = EXC.beltR;
    const W = EXC.shoe;
    for (const s of [-1, 1]) {
      const x = (s * EXC.gauge) / 2;
      // Track frame, the belt's runs under and over it, and round the idler (front) and sprocket (rear).
      under.box(k.darkSteel, [0.75, 0.8, 6.0], [x, 0.78, 0], [0, 0, 0], 0.1);
      under.box(k.wornSteel, [W, 0.16, 2 * IZ], [x, 0.08, 0]);
      under.box(k.wornSteel, [W, 0.16, 2 * IZ], [x, 2 * R - 0.08, 0]);
      for (const z of [-IZ, IZ]) {
        under.cyl(k.wornSteel, R, R, W, [x, R, z], [0, 0, Math.PI / 2], 22);
        under.cyl(k.darkSteel, 0.5, 0.5, W + 0.06, [x, R, z], [0, 0, Math.PI / 2], 16);
      }
      // The shoes' joints across both runs, and their edges down the sides.
      for (let z = -IZ + 0.25; z < IZ - 0.1; z += 0.5) {
        under.box(k.darkSteel, [W + 0.02, 0.05, 0.09], [x, 2 * R + 0.02, z]);
        under.box(k.darkSteel, [W + 0.04, 0.12, 0.06], [x, 0.09, z]);
      }
      // Seven lower rollers, two carriers, the final drive at the sprocket.
      for (let i = 0; i < 7; i++) under.cyl(k.darkSteel, 0.24, 0.24, 0.62, [x, 0.4, -2.55 + i * 0.85], [0, 0, Math.PI / 2], 12);
      for (const z of [-1.4, 1.4]) under.cyl(k.darkSteel, 0.13, 0.13, 0.5, [x, 1.23, z], [0, 0, Math.PI / 2], 10);
      under.cyl(k.steel, 0.42, 0.46, 0.35, [x - s * (W / 2 + 0.17), R, IZ], [0, 0, Math.PI / 2], 16);
    }
    under.box(k.darkSteel, [EXC.gauge - 0.75, 0.9, 2.8], [0, 1.15, 0], [0, 0, 0], 0.08);
    under.cyl(k.black, 1.6, 1.6, 0.4, [0, 1.75, 0], [0, 0, 0], 28);
    this.under = under.build('excavator-under', false);
    this.group.add(this.under);

    this.upper.position.y = EXC.upperY;
    const up = new Builder(1.5);
    // Deck (engine and pump house), counterweight, the cab on its pedestal.
    up.box(k.yellow, [5.6, 2.4, 6.2], [0, 1.25, 1.0], [0, 0, 0], 0.08);
    up.box(k.black, [5.9, 2.1, 1.5], [0, 1.25, 4.85], [0, 0, 0], 0.14);
    up.box(k.grille, [3.0, 0.04, 2.6], [0.9, 2.47, 1.9]);
    up.box(k.yellow, [2.2, 0.9, 2.4], [-1.65, 2.9, -1.3], [0, 0, 0], 0.05);
    up.box(k.yellow, [2.1, 2.3, 2.3], [-1.65, 4.5, -1.3], [0, 0, 0], 0.08);
    up.box(k.darkGlass, [1.8, 1.4, 0.04], [-1.65, 4.75, -2.47]);
    up.box(k.darkGlass, [0.04, 1.4, 1.9], [-2.71, 4.75, -1.3]);
    up.box(k.darkGlass, [0.04, 1.4, 1.9], [-0.59, 4.75, -1.3]);
    up.rod(k.black, [-1.65, 4.12, -2.5], [-1.2, 5.3, -2.5], 0.015, 4);
    // Roof guard bars, beacon and the work lights over the cab.
    for (const x of [-2.5, -0.8]) up.rod(k.darkSteel, [x, 5.75, -2.4], [x, 5.75, -0.2], 0.05, 6);
    up.cyl(k.amber, 0.1, 0.1, 0.18, [-2.2, 5.74, -0.6]);
    for (const x of [-2.3, -1.0]) {
      up.box(k.black, [0.4, 0.3, 0.2], [x, 5.82, -2.35]);
      up.box(k.lens, [0.34, 0.24, 0.02], [x, 5.82, -2.46]);
    }
    // Steps from the deck to the cab, exhausts, air cleaners, a mirror on the right.
    for (let i = 0; i < 3; i++) up.box(k.darkSteel, [0.7, 0.05, 0.3], [-0.25, 2.62 + i * 0.25, -0.6 - i * 0.28]);
    for (const x of [1.0, 1.8]) up.cyl(k.rust, 0.12, 0.12, 1.4, [x, 3.1, 2.9]);
    for (const x of [1.2, 2.2]) up.cyl(k.darkSteel, 0.3, 0.3, 0.8, [x, 2.85, 0.4], [0, 0, 0], 14);
    up.rod(k.darkSteel, [2.8, 2.45, -1.9], [3.1, 3.6, -2.0], 0.03, 5);
    up.box(k.mirror, [0.05, 0.6, 0.45], [3.12, 3.75, -2.0]);
    // Handrails round the deck: posts and two rails, both sides and the rear.
    const rail = (a: V3, b: V3) => {
      up.rod(k.yellow, [a[0], 3.45, a[2]], [b[0], 3.45, b[2]], 0.035, 6);
      up.rod(k.yellow, [a[0], 2.95, a[2]], [b[0], 2.95, b[2]], 0.03, 6);
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.3));
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const x = a[0] + (b[0] - a[0]) * f;
        const z = a[2] + (b[2] - a[2]) * f;
        up.rod(k.yellow, [x, 2.45, z], [x, 3.45, z], 0.03, 6);
      }
    };
    rail([2.72, 0, -1.9], [2.72, 0, 3.95]);
    rail([-2.72, 0, 0.0], [-2.72, 0, 3.95]);
    rail([-2.72, 0, 3.95], [2.72, 0, 3.95]);
    this.upper.add(up.build('excavator-upper', false));
    this.group.add(this.upper);

    // Boom: foot on the front of the upper; a cranked "banana" to the tip.
    this.boom.position.set(0.5, 2.0, -2.3);
    const bm = new Builder(1.5);
    bm.beam(k.yellow, [0, 0, 0], [0, 2.4, -4.3], 1.1, 1.35, 0.1);
    bm.beam(k.yellow, [0, 2.4, -4.3], [0, 1.0, -8.55], 0.95, 1.1, 0.1);
    bm.cyl(k.darkSteel, 0.4, 0.4, 1.3, [0, 0, 0], [0, 0, Math.PI / 2]);
    for (const x of [-0.25, 0.25]) {
      bm.rod(k.hose, [x, 1.0, -1.3], [x, 3.12, -4.4], 0.07, 6);
      bm.rod(k.hose, [x, 3.12, -4.4], [x, 1.62, -8.3], 0.07, 6);
    }
    for (const z of [-1.9, -3.6]) bm.box(k.darkSteel, [0.7, 0.06, 0.12], [0, 0.64 + (2.4 * -z) / 4.3, z], [Math.atan2(2.4, 4.3), 0, 0]);
    bm.box(k.black, [0.35, 0.3, 0.25], [0.45, 2.85, -4.2]);
    bm.box(k.lens, [0.3, 0.24, 0.02], [0.45, 2.85, -4.33]);
    this.boom.add(bm.build('excavator-boom', false));
    this.upper.add(this.boom);

    this.stick.position.set(0, 1.0, -8.55);
    const st = new Builder(1.5);
    st.beam(k.yellow, [0, 0.9, 0.55], [0, -4.0, -0.15], 0.8, 0.95, 0.08);
    st.cyl(k.darkSteel, 0.32, 0.32, 1.0, [0, 0, 0], [0, 0, Math.PI / 2]);
    for (const x of [-0.18, 0.18]) st.rod(k.hose, [x, 0.6, 0.62], [x, -0.6, 0.58], 0.06, 6);
    st.box(k.wornSteel, [0.85, 1.4, 0.06], [0, -3.1, -0.38], [-0.05, 0, 0]);
    this.stick.add(st.build('excavator-stick', false));
    this.boom.add(this.stick);

    // Bucket: opening faces -Z at angle 0.
    this.bucket.position.set(0, -4.0, -0.15);
    const bk = new Builder(1.5);
    const half = EXC.bucketWidth / 2;
    bk.add(
      k.yellow,
      prismX(
        [
          [0.3, 0.2],
          [0.35, -1.6],
          [-0.6, -2.2],
          [-2.2, -2.0],
          [-2.3, -1.75],
          [-0.7, -1.85],
          [-0.05, -1.35],
          [-0.05, 0.05],
        ],
        -half,
        half,
        0.05,
      ),
    );
    for (const s of [-1, 1]) bk.add(k.yellow, prismX(EXC.bucketSide, s < 0 ? -half - 0.1 : half, s < 0 ? -half : half + 0.1));
    // Teeth on the lip, wear strips under the floor, a lip shroud, the side cutters.
    for (let i = 0; i < 6; i++) bk.box(k.wornSteel, [0.22, 0.18, 0.55], [-1.55 + i * 0.62, -1.9, -2.45], [0.15, 0, 0]);
    for (const x of [-1.0, 0, 1.0]) bk.box(k.wornSteel, [0.18, 0.06, 1.4], [x, -2.12, -1.2], [-0.12, 0, 0]);
    bk.box(k.wornSteel, [EXC.bucketWidth, 0.1, 0.25], [0, -1.98, -2.18]);
    for (const s of [-1, 1]) bk.box(k.wornSteel, [0.14, 0.5, 0.6], [s * (half + 0.05), -1.75, -2.0], [0.4, 0, 0]);
    bk.cyl(k.darkSteel, 0.3, 0.3, 1.0, [0, 0, 0], [0, 0, Math.PI / 2]);
    this.bucket.add(bk.build('excavator-bucket', false));
    this.stick.add(this.bucket);

    // Hydraulic cylinders: barrel on one link, rod on the other, each sized for its pins' travel
    // over the joints' ranges (MineScene.cylinderSweep checks them).
    const anchor = (parent: Object3D, p: V3) => {
      const o = new Object3D();
      o.position.set(...p);
      parent.add(o);
      return o;
    };
    for (const x of [-0.75, 0.75]) this.struts.push(new Strut(k, this.group, anchor(this.upper, [x, 0.9, -3.4]), anchor(this.boom, [x, 1.6, -3.3]), 0.24, 2.46, 2.34, x < 0 ? 'boom-left' : 'boom-right'));
    this.struts.push(new Strut(k, this.group, anchor(this.boom, [0, 3.0, -3.9]), anchor(this.stick, [0, 1.1, 0.75]), 0.2, 3.68, 1.16, 'stick'));
    this.struts.push(new Strut(k, this.group, anchor(this.stick, [0, -0.6, 0.55]), anchor(this.bucket, [0, 0.35, 0.45]), 0.17, 2.85, 1.15, 'bucket'));
    this.setPose(0, 0, 0, 0);
  }

  setPose(swing: number, boom: number, stick: number, bucket: number): void {
    this.upper.rotation.y = swing;
    this.boom.rotation.x = boom;
    this.stick.rotation.x = stick;
    this.bucket.rotation.x = bucket;
    this.group.updateMatrixWorld(true);
    for (const s of this.struts) s.update();
  }

  /** A middle tooth's tip in the group's parent frame. */
  toothTip(out = new Vector3()): Vector3 {
    return out.set(0, -1.86, -2.72).applyMatrix4(this.bucket.matrixWorld);
  }

  /**
   * Its working range over its joints' travel, as a spec sheet draws it (m, from the swing axis and
   * the ground it stands on): the tooth tip's furthest reach, highest and lowest, and the highest the
   * bucket's lowest point gets tipped right out (its dump height). The pose is put back after.
   */
  workRange(): { reach: number; height: number; depth: number; dump: number } {
    const keep: [number, number, number, number] = [this.upper.rotation.y, this.boom.rotation.x, this.stick.rotation.x, this.bucket.rotation.x];
    const g = (a: [number, number], n: number) => Array.from({ length: n + 1 }, (_, i) => a[0] + ((a[1] - a[0]) * i) / n);
    const inv = this.group.matrixWorld.clone().invert();
    const tip = new Vector3();
    const v = new Vector3();
    let reach = 0;
    let height = -Infinity;
    let depth = Infinity;
    let dump = -Infinity;
    const shell = this.bucket.children[0];
    for (const boom of g(EXC.boom, 24))
      for (const stick of g(EXC.stick, 24)) {
        for (const bucket of g(EXC.bucket, 12)) {
          this.setPose(0, boom, stick, bucket);
          this.toothTip(tip).applyMatrix4(inv);
          reach = Math.max(reach, Math.hypot(tip.x, tip.z));
          height = Math.max(height, tip.y);
          depth = Math.min(depth, tip.y);
        }
        this.setPose(0, boom, stick, EXC.bucket[0]);
        let low = Infinity;
        for (const o of shell.children) {
          const pos = (o as Mesh).geometry.getAttribute('position');
          const m = inv.clone().multiply((o as Mesh).matrixWorld);
          for (let i = 0; i < pos.count; i += 2) low = Math.min(low, v.fromBufferAttribute(pos, i).applyMatrix4(m).y);
        }
        dump = Math.max(dump, low);
      }
    this.setPose(...keep);
    return { reach, height, depth: -depth, dump };
  }

  /**
   * Its sizes as a spec sheet gives them (m; reference.ts, EXC_REF): the crawlers' length and width
   * and gauge, the counterweight's swing radius, the cab's top, its working range, its bucket (m3).
   */
  sizes(): { trackLength: number; width: number; gauge: number; tailSwing: number; cabTop: number; reach: number; digHeight: number; digDepth: number; dumpHeight: number; bucket: number } {
    const box = new Box3();
    for (const o of this.under.children) {
      const g = (o as Mesh).geometry;
      g.computeBoundingBox();
      box.union(g.boundingBox as Box3);
    }
    const shell = this.upper.children[0];
    const v = new Vector3();
    let tail = 0;
    let top = 0;
    for (const o of shell.children) {
      const pos = (o as Mesh).geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (v.z > 0) tail = Math.max(tail, Math.hypot(v.x, v.z));
        top = Math.max(top, v.y);
      }
    }
    const w = this.workRange();
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return {
      trackLength: r(box.max.z - box.min.z),
      width: r(box.max.x - box.min.x),
      gauge: EXC.gauge,
      tailSwing: r(tail),
      cabTop: r(EXC.upperY + top),
      reach: r(w.reach),
      digHeight: r(w.height),
      digDepth: r(w.depth),
      dumpHeight: r(w.dump),
      bucket: r(EXC_BUCKET_M3),
    };
  }

  /** The bucket's mouth in the group's parent frame. */
  bucketPoint(out = new Vector3()): Vector3 {
    return out.set(0, -1.5, -1.2).applyMatrix4(this.bucket.matrixWorld);
  }
}

/**
 * A hydraulic cylinder between two pins: a barrel of fixed length from the first pin and a chrome rod
 * of fixed length from the second, sliding in it, so it gets longer by its rod coming out, as a real
 * one does. Each is sized for its own pins' travel (barrel a little shorter than the pins are apart
 * at their closest, rod long enough to stay in the barrel at their furthest); `dist` and `stroke`
 * say where it is, for checking that over a machine's whole range.
 */
export class Strut {
  /** Pin to pin now (m). */
  dist = 0;
  private readonly barrel: Mesh;
  private readonly rod: Mesh;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly inv = new Vector3();
  private readonly toLocal = new Matrix4();

  constructor(
    k: Kit,
    private readonly root: Object3D,
    readonly pa: Object3D,
    readonly pb: Object3D,
    radius: number,
    /** The barrel's length (m), from the first pin. */
    readonly len: number,
    /** The rod's length (m), from the second pin. */
    readonly rodLen = len,
    readonly name = '',
  ) {
    this.barrel = new Mesh(new CylinderGeometry(radius, radius, 1, 12).translate(0, 0.5, 0), k.yellow);
    this.rod = new Mesh(new CylinderGeometry(radius * 0.55, radius * 0.55, 1, 10).translate(0, 0.5, 0), k.chrome);
    for (const m of [this.barrel, this.rod]) m.castShadow = m.receiveShadow = true;
    this.barrel.scale.set(1, len, 1);
    this.rod.scale.set(1, rodLen, 1);
    root.add(this.barrel, this.rod);
  }

  /**
   * Where the rod is: 0 the barrel's end at the far pin (fully in), 1 only a hand of rod left in the
   * barrel (fully out); outside 0..1 the pins are closer or further apart than it can reach.
   */
  get stroke(): number {
    return (this.dist - this.len) / Math.max(1e-6, this.rodLen - STRUT_OVERLAP);
  }

  update(): void {
    this.toLocal.copy(this.root.matrixWorld).invert();
    this.a.setFromMatrixPosition(this.pa.matrixWorld).applyMatrix4(this.toLocal);
    this.b.setFromMatrixPosition(this.pb.matrixWorld).applyMatrix4(this.toLocal);
    const d = this.inv.subVectors(this.b, this.a);
    this.dist = d.length();
    d.normalize();
    this.barrel.position.copy(this.a);
    this.barrel.quaternion.setFromUnitVectors(UP, d);
    this.rod.position.copy(this.b);
    this.rod.quaternion.setFromUnitVectors(UP, d.negate());
  }
}
/** The least rod that stays in a cylinder's barrel at full stroke (m). */
const STRUT_OVERLAP = 0.12;
const UP = new Vector3(0, 1, 0);

/** Pickup (light vehicle) with a light bar and a tall whip flag. */
export function pickup(b: Builder, k: Kit): void {
  b.box(k.white, [1.95, 0.75, 5.3], [0, 0.85, 0], [0, 0, 0], 0.12);
  b.box(k.white, [1.85, 0.78, 2.5], [0, 1.6, -0.35], [0, 0, 0], 0.1);
  b.box(k.darkGlass, [1.6, 0.55, 0.04], [0, 1.65, -1.61], [0.35, 0, 0]);
  for (const s of [-1, 1]) b.box(k.darkGlass, [0.04, 0.5, 2.1], [s * 0.93, 1.68, -0.35]);
  b.box(k.steel, [1.95, 0.12, 2.0], [0, 1.27, 1.6]);
  b.box(k.black, [1.6, 0.5, 0.5], [0, 1.55, 1.6]);
  b.box(k.black, [2.0, 0.45, 0.2], [0, 0.75, -2.75]);
  b.box(k.amber, [1.2, 0.08, 0.2], [0, 2.03, -0.6]);
  for (const [x, z] of [
    [-0.85, -1.75],
    [0.85, -1.75],
    [-0.85, 1.7],
    [0.85, 1.7],
  ]) {
    b.cyl(k.rubber, 0.42, 0.42, 0.3, [x, 0.42, z], [0, 0, Math.PI / 2], 18);
    b.cyl(k.steel, 0.24, 0.24, 0.32, [x, 0.42, z], [0, 0, Math.PI / 2], 12);
  }
  b.rod(k.black, [0.85, 1.3, 2.4], [0.85, 5.2, 2.45], 0.012, 5);
  b.add(k.orange, new CircleGeometry(0.4, 3), xf([0.85, 4.95, 2.75], [0, Math.PI / 2, 0], [1, 0.55, 1]));
}

/** Diesel light tower: trailer, mast, four lamps, outriggers. */
export function lightTower(b: Builder, k: Kit): void {
  b.box(k.yellow, [1.5, 1.3, 3.0], [0, 1.05, 0], [0, 0, 0], 0.06);
  for (const s of [-1, 1]) b.cyl(k.rubber, 0.35, 0.35, 0.25, [s * 0.85, 0.35, 0.4], [0, 0, Math.PI / 2], 14);
  b.beam(k.darkSteel, [0, 0.5, -1.5], [0, 0.4, -2.6], 0.08, 0.08);
  for (const [x, z] of [
    [-1, -1.3],
    [1, -1.3],
    [-1, 1.3],
    [1, 1.3],
  ]) {
    b.beam(k.yellow, [x * 0.7, 0.9, z], [x * 1.3, 0.05, z], 0.08, 0.08);
  }
  b.cyl(k.steel, 0.1, 0.14, 8.0, [0, 5.6, 0.9], [0, 0, 0], 8);
  b.box(k.darkSteel, [2.0, 0.1, 0.12], [0, 9.6, 0.9]);
  for (const x of [-0.75, -0.25, 0.25, 0.75]) {
    b.box(k.black, [0.42, 0.42, 0.16], [x, 9.6, 0.78], [0.3, 0, 0]);
    b.box(k.lens, [0.36, 0.36, 0.01], [x, 9.57, 0.69], [0.3, 0, 0]);
  }
}

/** Blasthole drill: tracked base, house, and a tall lattice mast. */
export function drillRig(b: Builder, k: Kit): void {
  for (const s of [-1, 1]) b.box(k.darkSteel, [0.9, 1.1, 6.0], [s * 1.6, 0.6, 0], [0, 0, 0], 0.12);
  b.box(k.yellow, [4.0, 2.7, 6.0], [0, 2.5, 0.6], [0, 0, 0], 0.08);
  b.box(k.yellow, [1.8, 2.0, 1.9], [-1.2, 4.8, -1.6], [0, 0, 0], 0.06);
  b.box(k.darkGlass, [1.6, 1.2, 0.04], [-1.2, 5.0, -2.56]);
  // Mast: four chords with zigzag bracing, 17 m.
  const H = 17;
  const z0 = -2.8;
  const cs: Array<[number, number]> = [
    [-0.55, -0.45],
    [0.55, -0.45],
    [-0.55, 0.45],
    [0.55, 0.45],
  ];
  for (const [x, z] of cs) b.rod(k.yellow, [x, 1.2, z0 + z], [x, 1.2 + H, z0 + z], 0.07, 6);
  for (let i = 0; i < 14; i++) {
    const y0 = 1.2 + (i * H) / 14;
    const y1 = 1.2 + ((i + 1) * H) / 14;
    b.rod(k.yellow, [-0.55, y0, z0 - 0.45], [0.55, y1, z0 - 0.45], 0.035, 5);
    b.rod(k.yellow, [-0.55, y0, z0 + 0.45], [0.55, y1, z0 + 0.45], 0.035, 5);
    b.rod(k.yellow, [-0.55, y1, z0 - 0.45], [-0.55, y0, z0 + 0.45], 0.035, 5);
    b.rod(k.yellow, [0.55, y1, z0 - 0.45], [0.55, y0, z0 + 0.45], 0.035, 5);
  }
  b.box(k.darkSteel, [1.4, 0.6, 1.3], [0, 1.2 + H, z0]);
  b.cyl(k.steel, 0.16, 0.16, H - 1, [0, 1.2 + H / 2, z0]);
}
