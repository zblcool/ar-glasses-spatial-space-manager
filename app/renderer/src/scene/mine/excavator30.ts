import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three';
import { bucketRating, fillTo, type BucketShape } from './bucketload';
import { Builder, prismX, type V3 } from './build';
import { shadeCab, type CabBox } from './cabshade';
import { CabCams, type CabCamMonitor, type CabCamSpec } from './cabcam';
import { CAM_REGION, ExMonitor, MONITOR_PX, type MonitorPage } from './exmonitor';
import { GRADE_LAMPS, GRADE_LAMPS_OFF } from './grade';
import type { Kit } from './materials';
import { Strut } from './vehicles';

/**
 * The excavator you drive (block 10): a generic 30 t class hydraulic excavator, the size that digs
 * trenches, loads the articulated trucks and trims slopes. Not the 250 t loading shovel in the pit
 * (vehicles.ts): crawlers 2.59 m apart on 600 mm shoes, a 6.05 m boom and a 3.1 m stick, a 1.57 m^3
 * bucket, the cab on the front left of the upper with two joysticks either side of the seat.
 * Its sizes and working range are checked against the class's (reference.ts, EXC30_REF).
 *
 * Built in its own frame: ground at y = 0, facing -Z, x to the right, the swing axis at x = z = 0.
 * Joints: swing (rad, + to the left), boom (up +), stick (out +), bucket (curled +, tipped out -).
 */
/**
 * The bucket's own frame: its shape was drawn [z, y] about its pin facing -Z, as a shovel's would be; a
 * backhoe's opens towards the machine, so each point is mirrored front to back and turned (curl, as a
 * backhoe's, tips its teeth towards the cab: rotation -). Lengths unchanged, so its capacity too.
 */
const BK_TURN = 0.67;
const bk = (z: number, y: number): [number, number] => [y * Math.sin(BK_TURN) - z * Math.cos(BK_TURN), y * Math.cos(BK_TURN) + z * Math.sin(BK_TURN)];
const bk3 = (x: number, y: number, z: number): V3 => {
  const [zz, yy] = bk(z, y);
  return [x, yy, zz];
};

export const EX30 = {
  /** Track centres apart (m), the shoes' width, the idler and sprocket centres (z), the belt's radius round them. */
  gauge: 2.59,
  shoe: 0.6,
  idlerZ: 2.09,
  beltR: 0.38,
  /** The upper's underside over the ground (m): the counterweight's clearance. */
  upperY: 1.05,
  /** The boom's foot pin in the upper (x, y, z), its knee and its tip (pin to the stick) in its own frame. */
  foot: [0.15, 0.95, -0.55] as V3,
  knee: [0, 2.15, -3.0] as V3,
  tip: [0, 1.1, -5.95] as V3,
  /** The bucket's pin on the stick. */
  bucketPin: [0, -3.05, -0.55] as V3,
  /** Joint travel (rad): with them its working range is the class's (EXC30_REF). */
  boom: [-1.05, 0.8] as [number, number],
  stick: [-0.4, 1.0] as [number, number],
  /**
   * (The bucket turns through about 190°: curled right in, its opening comes level with the boom raised and
   * the stick in, to carry a heaped load (block E5).)
   */
  bucket: [-1.6, 1.7] as [number, number],
  /** Swing speed (rad/s): about 10 rpm, as the class's sheets give. */
  swingRate: (10 * 2 * Math.PI) / 60,
  /** The bucket's side profile, [z, y] about its pin, the middle tooth's tip, and its width. */
  bucketSide: (
    [
      [0.15, 0.1],
      [0.18, -0.8],
      [-0.3, -1.1],
      [-1.15, -0.95],
      [-0.8, -0.3],
      [-0.2, 0.2],
    ] as Array<[number, number]>
  ).map(([z, y]) => bk(z, y)),
  tooth: bk3(0, -0.9, -1.3),
  bucketWidth: 1.4,
  /** The cab, in the upper: x from, x to, z front, z back, floor and roof heights over the upper's underside. */
  cab: { x0: -1.49, x1: -0.49, z0: -1.6, z1: 0.2, floor: 0.42, roof: 1.98 },
};

/** The bucket's capacity (m^3): its side profile across its width (the heap its mouth closes over). */
export const EX30_BUCKET_M3 = (() => {
  const p = EX30.bucketSide;
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [z0, y0] = p[i];
    const [z1, y1] = p[(i + 1) % p.length];
    a += z0 * y1 - z1 * y0;
  }
  return (Math.abs(a) / 2) * EX30.bucketWidth;
})();

/** The mouth's outward normal in the bucket (x, y, z). */
const EX30_MOUTH_N: V3 = bk3(0, 0.64, -0.77);

/**
 * The bucket's shape for its load (bucketload.ts, block E5): the opening runs from the lip to the top of the
 * back (the strike plane, ISO 7451's), 1.49 m long and 1.4 m wide inside the side plates; below it, the
 * struck space (the side plates' outline under the plane). Rated heaped 1.57 m^3, the class's general-purpose
 * bucket: that less the 1:1 heap on its opening (0.50 m^3) is struck.
 */
export const EX30_BUCKET_SHAPE: BucketShape = (() => {
  const lip = bk(-1.15, -0.95);
  const back = bk(-0.2, 0.2);
  const length = Math.hypot(back[0] - lip[0], back[1] - lip[1]);
  const d: [number, number] = [(back[0] - lip[0]) / length, (back[1] - lip[1]) / length];
  // Outward: the side the mouth's normal points to.
  let normal: [number, number] = [-d[1], d[0]];
  if (normal[0] * EX30_MOUTH_N[2] + normal[1] * EX30_MOUTH_N[1] < 0) normal = [d[1], -d[0]];
  const struck = [[-0.2, 0.2], [0.15, 0.1], [0.18, -0.8], [-0.3, -1.1], [-1.15, -0.95]].map(([z, y]) => bk(z, y));
  return { struck, lip, back, normal, length, width: EX30.bucketWidth };
})();
export const EX30_BUCKET_RATING = bucketRating(EX30_BUCKET_SHAPE, EX30_BUCKET_M3);
/** The middle of the struck load (its area's centroid, [z, y] in the bucket). */
const EX30_LOAD_C: [number, number] = (() => {
  const p = EX30_BUCKET_SHAPE.struck;
  let a = 0;
  let cz = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [z0, y0] = p[i];
    const [z1, y1] = p[(i + 1) % p.length];
    const c = z0 * y1 - z1 * y0;
    a += c;
    cz += (z0 + z1) * c;
    cy += (y0 + y1) * c;
  }
  return [cz / (3 * a), cy / (3 * a)];
})();
const EX30_MOUTH: V3 = bk3(0, -0.375, -0.675);

/**
 * The roof window, in the cab's frame (x from its middle, z as the upper's): over the operator's head and
 * forward of it, to look up at the bucket at full height (loading a high truck, trimming a face).
 */
const C30 = EX30.cab;
export const EX30_ROOF_GLASS = { x0: -0.38, x1: 0.38, z0: C30.z0 + 0.12, z1: -0.15 };

/**
 * The bucket's linkage, in the stick's frame ([x, y, z]; y up the stick at 0): the bucket cylinder doesn't
 * reach the bucket itself but the pin joining two links, the side links (pivoting on the stick just above
 * the bucket's pin) and the connecting link (to a pin on the bucket's back, `pin` in the bucket's frame).
 * A four-bar, as a backhoe's: it turns the bucket through its 190° on a cylinder that grows only 1.65
 * times, never passing over centre, and curling is the cylinder pushing (its head side).
 */
export const EX30_LINK = {
  side: [0, -2.804, -0.506] as V3,
  sideLen: 0.8,
  linkLen: 0.6,
  pin: [0, -0.208, -0.455] as V3,
  /** The bucket cylinder's other pin, on the stick. */
  cyl: [0, 0.35, -0.25] as V3,
};

/**
 * The linkage at a bucket angle (rad, curled +): the bucket's link pin and the links' joint (where the
 * cylinder's rod pins), in the stick's frame [y, z]; and the cylinder's pin-to-pin length.
 */
export function bucketLinkage(bucket: number): { pin: [number, number]; joint: [number, number]; length: number } {
  const L = EX30_LINK;
  const B = EX30.bucketPin;
  // The bucket turns -bucket about x at its pin.
  const c = Math.cos(-bucket);
  const s = Math.sin(-bucket);
  const ey = B[1] + L.pin[1] * c - L.pin[2] * s;
  const ez = B[2] + L.pin[1] * s + L.pin[2] * c;
  const dy = ey - L.side[1];
  const dz = ez - L.side[2];
  const d = Math.max(1e-6, Math.hypot(dy, dz));
  const a = (L.sideLen * L.sideLen - L.linkLen * L.linkLen + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L.sideLen * L.sideLen - a * a));
  const uy = dy / d;
  const uz = dz / d;
  // The branch on the stick's outer side.
  const jy = L.side[1] + a * uy - h * uz;
  const jz = L.side[2] + a * uz + h * uy;
  return { pin: [ey, ez], joint: [jy, jz], length: Math.hypot(jy - L.cyl[1], jz - L.cyl[2]) };
}

/** How fast the bucket cylinder grows as the bucket curls (m/rad): its moment arm through the linkage. */
export function bucketArm(bucket: number): number {
  const e = 1e-3;
  return (bucketLinkage(bucket + e).length - bucketLinkage(bucket - e).length) / (2 * e);
}

/** The stick cylinder's pin on the stick's tail (its own frame): up and a little forward of the stick's pivot. */
const STICK_LUG: V3 = [0, 0.77, -0.36];

/** The cab as cabshade.ts sees it: glass all round down to the sills, the roof window above. */
/**
 * The cab monitor (right front corner, turned to the seat) and the cameras it shows, in the upper's frame:
 * one on the counterweight looking down behind it, one on the right deck's rail looking down the right
 * side; the two places the seat can't see (docs/realism/excavator30/visibility.svg).
 */
const MON_YAW = -0.5;
const MON_N: [number, number] = [Math.sin(MON_YAW), Math.cos(MON_YAW)];
const MON_AT: V3 = [C30.x1 - 0.12, C30.floor + 0.95, C30.z0 + 0.14];
export const EX30_MONITOR: CabCamMonitor = { at: [MON_AT[0] + MON_N[0] * 0.0245, MON_AT[1], MON_AT[2] + MON_N[1] * 0.0245], yaw: MON_YAW, w: 0.19, h: 0.12 };
export const EX30_CAMS: CabCamSpec[] = [
  { name: 'rear', at: [0, 1.15, 2.57], look: [0, -EX30.upperY, 7], fov: 95 },
  { name: 'right', at: [1.52, 1.5, 0.2], look: [5, -EX30.upperY, 0.6], fov: 95 },
];

export const EX30_CAB: CabBox = {
  floor: C30.floor,
  roof: C30.roof,
  x: (C30.x1 - C30.x0) / 2 - 0.02,
  cx: (C30.x0 + C30.x1) / 2,
  zFront: () => C30.z0 + 0.02,
  zRear: C30.z1 - 0.02,
  // The front glass goes down to the floor; the door side nearly so, the right side above its console.
  sill: { front: C30.floor + 0.06, side: C30.floor + 0.3, rear: C30.floor + 0.62 },
  roofGlass: EX30_ROOF_GLASS,
};

/** Where the seated eye is in the upper (m): over the seat, 1.22 m above the cab floor. */
export const EX30_EYE: V3 = [(EX30.cab.x0 + EX30.cab.x1) / 2, EX30.cab.floor + 1.22, -0.4];

/**
 * ISO control pattern (ISO 10968, the common one): the left stick swings (left / right) and works
 * the stick (forward: out, back: in); the right stick works the boom (forward: down, back: up) and
 * the bucket (left: curl in, right: dump out). Stick axes -1..1, x to the right, y forward.
 * Returns each joint's rate as a share of its full speed (-1..1), in the joints' own senses.
 */
export function isoControls(left: { x: number; y: number }, right: { x: number; y: number }): { swing: number; stick: number; boom: number; bucket: number } {
  return { swing: -left.x, stick: left.y, boom: -right.y, bucket: -right.x };
}

/** The 30 t excavator: undercarriage, upper (swings), boom, stick, bucket, cab with its controls. */
export class Excavator30 {
  readonly group = new Group();
  readonly under: Group;
  readonly upper = new Object3D();
  readonly boom = new Object3D();
  readonly stick = new Object3D();
  readonly bucket = new Object3D();
  readonly struts: Strut[] = [];
  /** The two joysticks (pivots at their bases) and the two travel levers, for the hands to move. */
  readonly sticks: [Object3D, Object3D] = [new Object3D(), new Object3D()];
  readonly travel: [Object3D, Object3D] = [new Object3D(), new Object3D()];
  /** The bucket's linkage: the side links (pivot on the stick), the connecting link, their joint (the cylinder's rod pin). */
  readonly sideLink = new Object3D();
  readonly hLink = new Object3D();
  readonly linkJoint = new Object3D();
  /** The soil in the bucket: struck (filled from the heel up to the strike plane), heaped over it, rock lumps on it. */
  readonly load: Mesh;
  readonly heap: Mesh;
  readonly lumps: InstancedMesh;
  /** What the load is drawn as now: m^3, the heap's height over the strike plane (m), the lumps shown and their sizes (m). */
  readonly loadShown = { fill: -1, top: 0, heapVol: 0, lumps: 0, sizes: [] as number[], key: '' };
  /** The rear and right cameras and their pictures on the cab monitor (cabcam.ts). */
  readonly cams: CabCams;
  /** The cab monitor's screen and its pages (exmonitor.ts); the cameras' pictures go over it where a page shows them. */
  readonly monitor: ExMonitor;
  /** The grade guidance's light bar on the cab's front right post (block E7): its lamps, top to bottom. */
  readonly gradeBar: MeshBasicMaterial[] = [];
  private gradeLit = -2;
  private readonly v = new Vector3();

  constructor(k: Kit) {
    this.group.name = 'excavator30';
    const E = EX30;

    // ---- undercarriage ----
    const un = new Builder(1.5);
    const IZ = E.idlerZ;
    const R = E.beltR;
    const W = E.shoe;
    for (const s of [-1, 1]) {
      const x = (s * E.gauge) / 2;
      un.box(k.darkSteel, [0.42, 0.42, 2 * IZ - 0.2], [x, R + 0.02, 0], [0, 0, 0], 0.05);
      un.box(k.wornSteel, [W, 0.1, 2 * IZ], [x, 0.05, 0]);
      un.box(k.wornSteel, [W, 0.1, 2 * IZ], [x, 2 * R - 0.05, 0]);
      for (const z of [-IZ, IZ]) {
        un.cyl(k.wornSteel, R, R, W, [x, R, z], [0, 0, Math.PI / 2], 20);
        un.cyl(k.darkSteel, R * 0.68, R * 0.68, W + 0.04, [x, R, z], [0, 0, Math.PI / 2], 14);
      }
      // The shoes' joints (190 mm pitch is the class's; drawn every second one), their grousers.
      for (let z = -IZ + 0.1; z < IZ - 0.05; z += 0.38) {
        un.box(k.darkSteel, [W + 0.02, 0.04, 0.06], [x, 2 * R + 0.01, z]);
        un.box(k.darkSteel, [W + 0.02, 0.07, 0.05], [x, 0.05, z]);
      }
      // Seven track rollers, two carriers, the final drive at the sprocket (rear), the track guard.
      for (let i = 0; i < 7; i++) un.cyl(k.darkSteel, 0.11, 0.11, 0.36, [x, 0.2, -1.5 + i * 0.5], [0, 0, Math.PI / 2], 10);
      for (const z of [-0.8, 0.8]) un.cyl(k.darkSteel, 0.07, 0.07, 0.3, [x, 2 * R - 0.12, z], [0, 0, Math.PI / 2], 8);
      un.cyl(k.steel, 0.3, 0.33, 0.25, [x - s * (W / 2 + 0.12), R, IZ], [0, 0, Math.PI / 2], 14);
      un.box(k.darkSteel, [0.12, 0.2, 2.6], [x - s * 0.24, 0.17, 0]);
    }
    // The car body between the tracks, the swing bearing on it.
    un.box(k.darkSteel, [E.gauge - 0.42, 0.55, 1.6], [0, 0.62, 0], [0, 0, 0], 0.05);
    un.cyl(k.black, 0.95, 0.95, 0.15, [0, 0.97, 0], [0, 0, 0], 24);
    this.under = un.build('excavator30-under', false);
    this.group.add(this.under);

    // ---- upper ----
    this.upper.position.y = E.upperY;
    const up = new Builder(1.5);
    const C = E.cab;
    // The deck frame, the engine house behind the cab, the counterweight, the tanks right of the boom.
    up.box(k.darkSteel, [2.6, 0.32, 3.6], [0, 0.2, 0.55], [0, 0, 0], 0.04);
    up.box(k.yellow, [2.98, 0.95, 2.25], [0, 0.85, 1.05], [0, 0, 0], 0.06);
    up.box(k.black, [2.98, 1.05, 0.72], [0, 0.56, 2.22], [0, 0, 0], 0.1);
    up.box(k.yellow, [0.95, 0.95, 1.45], [1.0, 0.85, -0.85], [0, 0, 0], 0.05);
    up.box(k.yellow, [0.6, 0.5, 1.2], [0.15, 0.6, -0.9], [0, 0, 0], 0.04);
    up.box(k.grille, [1.4, 0.03, 1.2], [0.55, 1.335, 1.25]);
    up.box(k.grille, [0.03, 0.6, 0.9], [1.5, 0.85, 1.2]);
    up.cyl(k.rust, 0.06, 0.06, 0.55, [0.95, 1.6, 0.75]);
    up.box(k.darkSteel, [0.05, 0.04, 2.0], [1.47, 1.35, -0.1]);
    // Handrails on the right deck, the step up to it, a mirror on the right and one on the cab.
    for (const z of [-1.4, -0.3, 0.8, 1.9]) up.rod(k.yellow, [1.42, 1.33, z], [1.42, 1.95, z], 0.02, 6);
    up.rod(k.yellow, [1.42, 1.95, -1.4], [1.42, 1.95, 1.9], 0.022, 6);
    up.box(k.darkSteel, [0.45, 0.04, 0.3], [1.25, 0.05, -1.35]);
    up.rod(k.darkSteel, [1.45, 1.4, -1.5], [1.6, 1.78, -1.55], 0.02, 5);
    up.box(k.mirror, [0.04, 0.34, 0.26], [1.62, 1.88, -1.55]);
    up.rod(k.darkSteel, [C.x0 + 0.05, C.roof - 0.2, C.z0 + 0.25], [C.x0 - 0.2, C.roof - 0.05, C.z0 + 0.2], 0.015, 5);
    up.box(k.mirror, [0.03, 0.3, 0.22], [C.x0 - 0.22, C.roof - 0.1, C.z0 + 0.2]);
    up.cyl(k.amber, 0.06, 0.06, 0.12, [C.x0 + 0.2, C.roof + 0.07, C.z1 - 0.15]);
    // The cab: floor, roof, the four corner posts and the door frame, glass all round, a sun visor.
    const cx = (C.x0 + C.x1) / 2;
    const cz = (C.z0 + C.z1) / 2;
    const w = C.x1 - C.x0;
    const l = C.z1 - C.z0;
    const h = C.roof - C.floor;
    up.box(k.darkSteel, [w, 0.06, l], [cx, C.floor - 0.03, cz]);
    // The roof: a frame round a tinted window over the operator, three guard bars over it.
    const RG = EX30_ROOF_GLASS;
    const rz0 = RG.z0;
    const rz1 = RG.z1;
    up.box(k.yellow, [w + 0.04, 0.08, rz0 - C.z0 + 0.02], [cx, C.roof + 0.04, (C.z0 - 0.02 + rz0) / 2], [0, 0, 0], 0.02);
    up.box(k.yellow, [w + 0.04, 0.08, C.z1 + 0.02 - rz1], [cx, C.roof + 0.04, (rz1 + C.z1 + 0.02) / 2], [0, 0, 0], 0.02);
    for (const [a, b] of [
      [C.x0 - 0.02, cx + RG.x0],
      [cx + RG.x1, C.x1 + 0.02],
    ])
      up.box(k.yellow, [b - a, 0.08, rz1 - rz0], [(a + b) / 2, C.roof + 0.04, (rz0 + rz1) / 2]);
    up.box(k.glass, [RG.x1 - RG.x0, 0.015, rz1 - rz0], [cx, C.roof + 0.05, (rz0 + rz1) / 2]);
    for (const x of [-0.22, 0, 0.22]) up.box(k.darkSteel, [0.03, 0.03, rz1 - rz0 + 0.1], [cx + x, C.roof + 0.11, (rz0 + rz1) / 2]);
    up.box(k.yellow, [w, 0.42, l], [cx, C.floor - 0.27, cz]);
    for (const x of [C.x0 + 0.03, C.x1 - 0.03]) for (const z of [C.z0 + 0.03, C.z1 - 0.03]) up.box(k.black, [0.06, h, 0.06], [x, (C.floor + C.roof) / 2, z]);
    up.box(k.black, [0.05, h, 0.05], [C.x0 + 0.025, (C.floor + C.roof) / 2, C.z0 + 0.9]);
    up.box(k.black, [w, 0.05, 0.05], [cx, C.floor + 0.55, C.z0 + 0.02]);
    up.box(k.windscreen, [w - 0.1, h - 0.65, 0.02], [cx, C.floor + 0.55 + (h - 0.6) / 2, C.z0 + 0.01]);
    up.box(k.glass, [w - 0.1, 0.48, 0.02], [cx, C.floor + 0.29, C.z0 + 0.01]);
    up.box(k.glass, [0.02, h - 0.12, l - 0.12], [C.x0 + 0.01, (C.floor + C.roof) / 2, cz]);
    up.box(k.glass, [0.02, h - 0.55, l - 0.12], [C.x1 - 0.01, C.floor + 0.5 + (h - 0.55) / 2, cz]);
    up.box(k.glass, [w - 0.1, h - 0.7, 0.02], [cx, C.floor + 0.62 + (h - 0.7) / 2, C.z1 - 0.01]);
    // The sun blind rolled up at the top of the windscreen (pulled down it would hide the bucket held high).
    up.box(k.plastic, [w - 0.12, 0.07, 0.07], [cx, C.roof - 0.08, C.z0 + 0.06]);
    // Inside: the seat, its consoles with the joysticks, the travel levers and pedals, the monitor.
    const F = C.floor;
    up.box(k.fabric, [0.5, 0.12, 0.5], [cx, F + 0.45, -0.1], [0, 0, 0], 0.04);
    up.box(k.fabric, [0.5, 0.65, 0.12], [cx, F + 0.82, 0.18], [-0.15, 0, 0], 0.04);
    up.box(k.black, [0.3, 0.3, 0.3], [cx, F + 0.24, -0.1]);
    for (const s of [-1, 1]) {
      up.box(k.plastic, [0.16, 0.5, 0.7], [cx + s * 0.36, F + 0.35, -0.2], [0, 0, 0], 0.02);
      up.box(k.plasticLight, [0.18, 0.06, 0.45], [cx + s * 0.36, F + 0.62, -0.3], [0, 0, 0], 0.02);
    }
    for (const s of [-1, 1]) up.box(k.black, [0.12, 0.03, 0.3], [cx + s * 0.12, F + 0.04, C.z0 + 0.35], [0.3, 0, 0]);
    up.box(k.black, [0.22, 0.15, 0.04], [C.x1 - 0.12, F + 0.95, C.z0 + 0.14], [0, -0.5, 0]);
    // Its screen (the cameras' pictures go over it) on the side that faces the seat.
    up.box(k.lens, [0.19, 0.12, 0.005], [MON_AT[0] + MON_N[0] * 0.0205, MON_AT[1], MON_AT[2] + MON_N[1] * 0.0205], [0, MON_YAW, 0]);
    const shell = up.build('excavator30-upper', false);
    // The sky's light inside comes in only through the glass, the roof window included (cabshade.ts).
    shadeCab(shell, EX30_CAB);
    this.upper.add(shell);
    this.cams = new CabCams(EX30_CAMS, EX30_MONITOR);
    this.upper.add(this.cams.group);
    this.monitor = new ExMonitor(EX30_MONITOR.w, EX30_MONITOR.h);
    this.monitor.mesh.position.set(MON_AT[0] + MON_N[0] * 0.0238, MON_AT[1], MON_AT[2] + MON_N[1] * 0.0238);
    this.monitor.mesh.rotation.y = MON_YAW;
    this.upper.add(this.monitor.mesh);
    this.showPage('home');
    // The grade guidance's light bar (block E7): on the front right post, where the eye passes on its way to the bucket.
    {
      const bar = new Group();
      bar.name = 'excavator30-lightbar';
      const x = C30.x1 - 0.075;
      const z = C30.z0 + 0.085;
      bar.position.set(x, C30.floor + 1.3, z);
      bar.rotation.y = Math.atan2(EX30_EYE[0] - x, EX30_EYE[2] - z);
      bar.add(new Mesh(new BoxGeometry(0.045, 0.31, 0.025), k.black));
      for (let i = 0; i < GRADE_LAMPS.length; i++) {
        const mat = new MeshBasicMaterial({ color: GRADE_LAMPS_OFF[i], toneMapped: false });
        const led = new Mesh(new BoxGeometry(0.03, 0.032, 0.006), mat);
        led.position.set(0, 0.12 - i * 0.04, 0.0135);
        bar.add(led);
        this.gradeBar.push(mat);
      }
      this.upper.add(bar);
    }
    // The joysticks: a grip on a short rod, each on a pivot on its console; the travel levers in front.
    const ctl = (o: Object3D, p: V3, grip: number) => {
      o.position.set(...p);
      const b = new Builder(1.5);
      b.rod(k.black, [0, 0, 0], [0, 0.12, 0], 0.012, 6);
      b.box(k.black, [0.05, grip, 0.06], [0, 0.12 + grip / 2, 0], [0, 0, 0], 0.02);
      o.add(b.build('', false));
      this.upper.add(o);
    };
    ctl(this.sticks[0], [cx - 0.36, F + 0.65, -0.42], 0.13);
    ctl(this.sticks[1], [cx + 0.36, F + 0.65, -0.42], 0.13);
    ctl(this.travel[0], [cx - 0.12, F + 0.18, C.z0 + 0.3], 0.5);
    ctl(this.travel[1], [cx + 0.12, F + 0.18, C.z0 + 0.3], 0.5);
    this.group.add(this.upper);

    // ---- boom: a cranked box section, foot to knee to tip ----
    this.boom.position.set(...E.foot);
    const bm = new Builder(1.5);
    bm.beam(k.yellow, [0, 0, 0], E.knee, 0.5, 0.75, 0.06);
    bm.beam(k.yellow, E.knee, E.tip, 0.45, 0.62, 0.06);
    bm.cyl(k.darkSteel, 0.2, 0.2, 0.62, [0, 0, 0], [0, 0, Math.PI / 2]);
    bm.cyl(k.darkSteel, 0.17, 0.17, 0.55, E.tip, [0, 0, Math.PI / 2]);
    for (const x of [-0.12, 0.12]) {
      bm.rod(k.hose, [x, 0.6, -0.8], [x, E.knee[1] + 0.42, E.knee[2]], 0.035, 6);
      bm.rod(k.hose, [x, E.knee[1] + 0.42, E.knee[2]], [x, E.tip[1] + 0.35, E.tip[2] + 0.3], 0.035, 6);
    }
    bm.box(k.black, [0.18, 0.15, 0.13], [0.33, E.knee[1] + 0.2, E.knee[2] + 0.2]);
    bm.box(k.lens, [0.15, 0.12, 0.01], [0.33, E.knee[1] + 0.2, E.knee[2] + 0.13]);
    this.boom.add(bm.build('excavator30-boom', false));
    this.upper.add(this.boom);

    // ---- stick ----
    this.stick.position.set(...E.tip);
    const st = new Builder(1.5);
    st.beam(k.yellow, [0, 0.55, 0.35], E.bucketPin, 0.36, 0.48, 0.05);
    // The tail's lug over the pin, leaning forward: the stick cylinder's rod end. Its pin stays well off the
    // cylinder's line over the stick's whole travel (the arm never passes over centre; statics.ts).
    st.beam(k.yellow, [0, 0.42, 0.22], STICK_LUG, 0.3, 0.34, 0.05);
    st.cyl(k.darkSteel, 0.1, 0.1, 0.36, STICK_LUG, [0, 0, Math.PI / 2]);
    st.cyl(k.darkSteel, 0.15, 0.15, 0.48, [0, 0, 0], [0, 0, Math.PI / 2]);
    st.cyl(k.darkSteel, 0.13, 0.13, 0.5, E.bucketPin, [0, 0, Math.PI / 2]);
    for (const x of [-0.09, 0.09]) st.rod(k.hose, [x, 0.4, 0.42], [x, -0.4, 0.38], 0.03, 6);
    this.stick.add(st.build('excavator30-stick', false));
    this.boom.add(this.stick);

    // ---- bucket: the opening faces -Z at 0 ----
    this.bucket.position.set(...E.bucketPin);
    const bb = new Builder(1.5);
    const half = E.bucketWidth / 2;
    bb.add(
      k.yellow,
      prismX(
        [
          [0.15, 0.1],
          [0.18, -0.8],
          [-0.3, -1.1],
          [-1.1, -1.0],
          [-1.15, -0.92],
          [-0.35, -0.95],
          [-0.03, -0.7],
          [-0.03, 0.05],
        ].map(([z, y]) => bk(z, y)),
        -half,
        half,
        0.03,
      ),
    );
    for (const s of [-1, 1]) bb.add(k.yellow, prismX(E.bucketSide, s < 0 ? -half - 0.05 : half, s < 0 ? -half : half + 0.05));
    for (let i = 0; i < 5; i++) bb.box(k.wornSteel, [0.1, 0.09, 0.28], bk3(-0.56 + i * 0.28, -0.96, -1.22), [BK_TURN - 0.12, 0, 0]);
    bb.box(k.wornSteel, [E.bucketWidth, 0.05, 0.12], bk3(0, -0.97, -1.08), [BK_TURN, 0, 0]);
    for (const s of [-1, 1]) bb.box(k.wornSteel, [0.07, 0.26, 0.3], bk3(s * (half + 0.03), -0.85, -0.95), [BK_TURN - 0.4, 0, 0]);
    bb.cyl(k.darkSteel, 0.13, 0.13, 0.5, [0, 0, 0], [0, 0, Math.PI / 2]);
    this.bucket.add(bb.build('excavator30-bucket', false));
    // The load (setLoad): its struck part, its heap and any rock lumps, drawn as it is.
    const loadMat = new MeshStandardMaterial({ color: 0x8f6e4e, roughness: 0.97, metalness: 0, side: DoubleSide });
    this.load = new Mesh(new BufferGeometry(), loadMat);
    this.load.name = 'excavator30-load';
    this.heap = new Mesh(new BufferGeometry(), loadMat);
    this.heap.name = 'excavator30-heap';
    this.lumps = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshStandardMaterial({ color: 0x8a8178, roughness: 0.9, metalness: 0, flatShading: true }), LUMPS_MAX);
    this.lumps.name = 'excavator30-lumps';
    for (const o of [this.load, this.heap, this.lumps]) {
      o.castShadow = true;
      o.visible = false;
      this.bucket.add(o);
    }
    this.stick.add(this.bucket);

    // ---- the bucket's linkage: two side links outside the stick's plates, the connecting link between them ----
    const LK = EX30_LINK;
    const sl = new Builder(1.5);
    for (const x of [-0.25, 0.25]) sl.box(k.yellow, [0.05, LK.sideLen + 0.16, 0.16], [x, LK.sideLen / 2, 0], [0, 0, 0], 0.03);
    sl.cyl(k.darkSteel, 0.08, 0.08, 0.6, [0, 0, 0], [0, 0, Math.PI / 2]);
    this.sideLink.add(sl.build('excavator30-sidelink', false));
    this.sideLink.position.set(...LK.side);
    const hl = new Builder(1.5);
    for (const x of [-0.15, 0.15]) hl.box(k.yellow, [0.06, LK.linkLen + 0.16, 0.18], [x, LK.linkLen / 2, 0], [0, 0, 0], 0.03);
    hl.cyl(k.darkSteel, 0.08, 0.08, 0.6, [0, 0, 0], [0, 0, Math.PI / 2]);
    hl.cyl(k.darkSteel, 0.08, 0.08, 0.4, [0, LK.linkLen, 0], [0, 0, Math.PI / 2]);
    this.hLink.add(hl.build('excavator30-hlink', false));
    this.stick.add(this.sideLink, this.hLink, this.linkJoint);
    // The bucket's ears for the link's pin, on its back.
    const ear = new Builder(1.5);
    for (const x of [-0.15, 0.15]) ear.box(k.yellow, [0.05, 0.26, 0.62], [x * 1.4, LK.pin[1] / 2, LK.pin[2] / 2], [Math.atan2(-LK.pin[1], LK.pin[2]), 0, 0], 0.03);
    this.bucket.add(ear.build('excavator30-ears', false));

    // ---- cylinders: two lifting the boom, one on the stick, one on the bucket; each sized for its pins' travel ----
    const pin = (parent: Object3D, p: V3) => {
      const o = new Object3D();
      o.position.set(...p);
      parent.add(o);
      return o;
    };
    const fit = (a: Object3D, b: Object3D, joint: 'boom' | 'stick' | 'bucket') => {
      // The pins' distance over the joint's travel: the barrel a little under the closest, the rod to the furthest.
      let lo = Infinity;
      let hi = 0;
      const pa = new Vector3();
      const pb = new Vector3();
      for (let i = 0; i <= 24; i++) {
        const t = E[joint][0] + ((E[joint][1] - E[joint][0]) * i) / 24;
        this.setJoints(0, joint === 'boom' ? t : 0, joint === 'stick' ? t : 0, joint === 'bucket' ? t : 0, false);
        const d = pa.setFromMatrixPosition(a.matrixWorld).distanceTo(pb.setFromMatrixPosition(b.matrixWorld));
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      const barrel = lo - 0.08;
      return [barrel, hi - barrel + 0.15] as const;
    };
    const strut = (a: Object3D, b: Object3D, joint: 'boom' | 'stick' | 'bucket', r: number, name: string) => {
      const [barrel, rod] = fit(a, b, joint);
      this.struts.push(new Strut(k, this.group, a, b, r, barrel, rod, name));
    };
    // (The boom cylinders' foot pins low on the upper's front: their arm about the boom's foot stays 0.5–0.8 m from boom down to up.)
    for (const x of [-0.32, 0.32]) strut(pin(this.upper, [0.15 + x, 0.25, -1.0]), pin(this.boom, [x, 1.6, -2.8]), 'boom', 0.1, x < 0 ? 'boom-left' : 'boom-right');
    strut(pin(this.boom, [0, 2.75, -2.7]), pin(this.stick, STICK_LUG), 'stick', 0.1, 'stick');
    strut(pin(this.stick, EX30_LINK.cyl), this.linkJoint, 'bucket', 0.085, 'bucket');
    this.setPose(0, 0, 0, 0);
  }

  /** Set the joints without moving the cylinders (used while sizing them). */
  private setJoints(swing: number, boom: number, stick: number, bucket: number, struts = true): void {
    this.upper.rotation.y = swing;
    this.boom.rotation.x = boom;
    this.stick.rotation.x = stick;
    this.bucket.rotation.x = -bucket;
    // The linkage follows the bucket: each link turned from its pin towards the next.
    const lk = bucketLinkage(bucket);
    const S = EX30_LINK.side;
    this.linkJoint.position.set(0, lk.joint[0], lk.joint[1]);
    this.sideLink.rotation.x = Math.atan2(lk.joint[1] - S[2], lk.joint[0] - S[1]);
    this.hLink.position.set(0, lk.joint[0], lk.joint[1]);
    this.hLink.rotation.x = Math.atan2(lk.pin[1] - lk.joint[1], lk.pin[0] - lk.joint[0]);
    this.group.updateMatrixWorld(true);
    if (struts) for (const s of this.struts) s.update();
  }

  /** Each joint, clamped to its travel (swing unlimited). */
  /** Turn the monitor to `page`: the cameras' pictures over the part of its screen that page gives them, or hidden. */
  showPage(page: MonitorPage): void {
    this.monitor.page = page;
    const r = CAM_REGION[page];
    this.cams.group.visible = !!r;
    if (!r) return;
    const m = EX30_MONITOR;
    this.cams.fit(r.w / MONITOR_PX.w, ((r.cx - MONITOR_PX.w / 2) / MONITOR_PX.w) * m.w, (-(r.cy - MONITOR_PX.h / 2) / MONITOR_PX.h) * m.h, 0.0012);
  }

  setPose(swing: number, boom: number, stick: number, bucket: number): void {
    const c = (v: number, r: [number, number]) => Math.min(r[1], Math.max(r[0], v));
    this.setJoints(swing, c(boom, EX30.boom), c(stick, EX30.stick), c(bucket, EX30.bucket));
  }

  get pose(): [number, number, number, number] {
    return [this.upper.rotation.y, this.boom.rotation.x, this.stick.rotation.x, -this.bucket.rotation.x];
  }

  /** The grade guidance's light bar: lamp `i` lit (0 the top, far above the target .. 3 on grade .. 6 the bottom; -1 dark). */
  showGradeLamp(i: number): void {
    if (i === this.gradeLit) return;
    this.gradeLit = i;
    this.gradeBar.forEach((m, k) => m.color.set(k === i ? GRADE_LAMPS[k] : GRADE_LAMPS_OFF[k]));
  }

  /** The middle tooth's tip in the group's parent frame. */
  toothTip(out = new Vector3()): Vector3 {
    return out.set(...EX30.tooth).applyMatrix4(this.bucket.matrixWorld);
  }

  /**
   * Show the load: `fill` m^3 (loose) in the soil's colour. Up to the struck volume it fills the bucket from the
   * heel up, level under the strike plane; past it, the rest heaps on the opening as a hip roof (slope the
   * heap's volume over the 1:1 heap's). Rock (`lumps`: its sizes, m) shows its lumps on top, drawn the same
   * for one bucketful (`seed`). Redrawn only when it changes.
   */
  setLoad(fill: number, colour: Color, lumps: { d50: number; max: number } | null = null, seed = 0): void {
    const show = fill > 0.004;
    const L = this.loadShown;
    (this.load.material as MeshStandardMaterial).color.copy(colour);
    const key = `${lumps ? `${lumps.d50}/${lumps.max}` : ''}|${seed}`;
    if (!show) {
      this.load.visible = this.heap.visible = this.lumps.visible = false;
      L.fill = 0;
      L.top = L.heapVol = L.lumps = 0;
      L.sizes.length = 0;
      return;
    }
    if (Math.abs(fill - L.fill) < 0.006 && key === L.key) return;
    L.fill = fill;
    L.key = key;
    const B = EX30_BUCKET_SHAPE;
    const R = EX30_BUCKET_RATING;
    const w = B.width / 2 - 0.03;
    const struck = Math.min(1, fill / R.struck);
    const poly = fillTo(B, struck);
    this.load.geometry.dispose();
    this.load.geometry = poly.length >= 3 ? prismX(poly, -w, w) : new BufferGeometry();
    this.load.visible = poly.length >= 3;
    const slope = Math.max(0, (fill - R.struck) / R.heap);
    L.top = (slope * Math.min(B.length, 2 * w)) / 2;
    this.heap.geometry.dispose();
    this.heap.visible = slope > 0.01;
    if (this.heap.visible) {
      const g = heapGeometry(B, w, slope, seed);
      this.heap.geometry = g.geo;
      L.heapVol = g.volume;
    } else {
      this.heap.geometry = new BufferGeometry();
      L.heapVol = 0;
    }
    // Rock lumps on what shows of it (only once it is most of the way up): sizes as blasted rock breaks
    // (Rosin–Rammler about its d50, none past its top size), as many as cover about a third of the opening.
    L.sizes.length = 0;
    let n = 0;
    if (lumps && struck > 0.6) {
      let rng = (seed * 9301 + 49297) % 233280 || 1;
      const rand = () => {
        rng = (rng * 9301 + 49297) % 233280;
        return rng / 233280;
      };
      const room = B.length * 2 * w * 0.35 * Math.min(1, (fill / R.struck - 0.6) / 0.4);
      let covered = 0;
      const q = new Quaternion();
      const m = new Matrix4();
      const sc = new Vector3();
      const at = new Vector3();
      while (n < LUMPS_MAX && covered < room) {
        const d = Math.min(lumps.max, lumps.d50 * Math.pow(-Math.log(1 - rand() * 0.98) / Math.LN2, 1 / 1.5));
        const r = Math.max(0.04, d / 2);
        const s = r + rand() * Math.max(0, B.length - 2 * r);
        const x = (rand() * 2 - 1) * Math.max(0, w - r);
        const h = slope * Math.max(0, Math.min(s, B.length - s, w - Math.abs(x)));
        const under = fill >= R.struck ? 0 : struckDepth(B, struck);
        at.set(x, B.lip[1] + (B.back[1] - B.lip[1]) * (s / B.length) + B.normal[1] * (h - under + r * 0.35), B.lip[0] + (B.back[0] - B.lip[0]) * (s / B.length) + B.normal[0] * (h - under + r * 0.35));
        q.setFromAxisAngle(sc.set(rand(), rand(), rand()).normalize(), rand() * 6.28);
        m.compose(at, q, sc.set(r, r * (0.7 + 0.3 * rand()), r * (0.8 + 0.3 * rand())));
        this.lumps.setMatrixAt(n++, m);
        L.sizes.push(Math.round(d * 100) / 100);
        covered += Math.PI * r * r;
      }
      this.lumps.instanceMatrix.needsUpdate = true;
    }
    this.lumps.count = n;
    this.lumps.visible = n > 0;
    L.lumps = n;
  }

  /** How far the bucket's mouth faces up (the y of its outward normal in the world, -1..1): a load stays in while it is up. */
  mouthUp(): number {
    return this.v.set(0, EX30_MOUTH_N[1], EX30_MOUTH_N[2]).transformDirection(this.bucket.matrixWorld).y;
  }

  /** The mouth's outward normal and the teeth's pointing (from the pin), in the world (unit vectors). */
  mouthNormal(out = new Vector3()): Vector3 {
    return out.set(...EX30_MOUTH_N).transformDirection(this.bucket.matrixWorld);
  }
  teethDir(out = new Vector3()): Vector3 {
    return out.set(...EX30.tooth).transformDirection(this.bucket.matrixWorld);
  }

  /** The middle of the load in the bucket, in the world: what its acceleration is taken at. */
  loadCentre(out = new Vector3()): Vector3 {
    return out.set(0, EX30_LOAD_C[1], EX30_LOAD_C[0]).applyMatrix4(this.bucket.matrixWorld);
  }

  /** The middle of the bucket's mouth in the world: where a load pours from. */
  mouth(out = new Vector3()): Vector3 {
    return out.set(...EX30_MOUTH).applyMatrix4(this.bucket.matrixWorld);
  }

  /** The bucket's side profile in the world, at its middle (x = 0 in the bucket): its underside cuts the ground. */
  outline(out: Vector3[]): Vector3[] {
    // In order round it, the teeth (they go in first) between the bottom and the lip.
    const p = EX30.bucketSide;
    const pts: Array<[number, number]> = [p[0], p[1], p[2], [EX30.tooth[2], EX30.tooth[1]], p[3], p[4], p[5]];
    while (out.length < pts.length) out.push(new Vector3());
    out.length = pts.length;
    for (let i = 0; i < pts.length; i++) out[i].set(0, pts[i][1], pts[i][0]).applyMatrix4(this.bucket.matrixWorld);
    return out;
  }

  /** Its working range over its joints' travel, as a spec sheet draws it (see vehicles.ts Excavator.workRange). */
  workRange(): { reach: number; height: number; depth: number; dump: number } {
    const keep = this.pose;
    const g = (a: [number, number], n: number) => Array.from({ length: n + 1 }, (_, i) => a[0] + ((a[1] - a[0]) * i) / n);
    const inv = this.group.matrixWorld.clone().invert();
    const tip = new Vector3();
    const v = new Vector3();
    let reach = 0;
    let height = -Infinity;
    let depth = Infinity;
    let dump = -Infinity;
    const shell = this.bucket.children[0];
    for (const boom of g(EX30.boom, 24))
      for (const stick of g(EX30.stick, 24)) {
        for (const bucket of g(EX30.bucket, 12)) {
          this.setJoints(0, boom, stick, bucket, false);
          this.toothTip(tip).applyMatrix4(inv);
          reach = Math.max(reach, Math.hypot(tip.x, tip.z));
          height = Math.max(height, tip.y);
          depth = Math.min(depth, tip.y);
        }
        this.setJoints(0, boom, stick, EX30.bucket[0], false);
        // Only where, tipped right out, its mouth faces down: it lets the whole load go there (see digger.ts).
        if (this.mouthUp() >= 0) continue;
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

  /** Its sizes as the class's spec sheets give them (m; reference.ts, EXC30_REF). */
  sizes(): Record<'trackLength' | 'width' | 'gauge' | 'tailSwing' | 'cabTop' | 'clearance' | 'boom' | 'stick' | 'reach' | 'digHeight' | 'digDepth' | 'dumpHeight' | 'bucket' | 'eye', number> {
    const box = new Box3();
    for (const o of this.under.children) {
      // (its meshes: not what is hung on it, such as the walk-around's checked parts)
      const g = (o as Mesh).geometry;
      if (!(o as Mesh).isMesh || !g) continue;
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
      gauge: EX30.gauge,
      tailSwing: r(tail),
      cabTop: r(EX30.upperY + top),
      clearance: EX30.upperY + 0.03,
      boom: r(Math.hypot(EX30.tip[1], EX30.tip[2])),
      stick: r(Math.hypot(EX30.bucketPin[1], EX30.bucketPin[2])),
      reach: r(w.reach),
      digHeight: r(w.height),
      digDepth: r(w.depth),
      dumpHeight: r(w.dump),
      bucket: r(EX30_BUCKET_M3),
      eye: r(EX30.upperY + EX30_EYE[1]),
    };
  }
}

/** The most rock lumps drawn in the bucket. */
const LUMPS_MAX = 28;

/** How far under the strike plane the load's level is, filled to `share` of the struck space (m). */
function struckDepth(B: BucketShape, share: number): number {
  const p = fillTo(B, share);
  let top = -Infinity;
  for (const q of p) top = Math.max(top, (q[0] - B.lip[0]) * B.normal[0] + (q[1] - B.lip[1]) * B.normal[1]);
  return p.length ? -top : 0;
}

/**
 * The heap on the bucket's opening (its own frame): a hip roof of this slope over the opening (half-width w),
 * a little uneven, and its volume as drawn (m^3).
 */
function heapGeometry(B: BucketShape, w: number, slope: number, seed: number): { geo: BufferGeometry; volume: number } {
  const ni = 11;
  const nj = 9;
  const pos = new Float32Array(ni * nj * 3);
  const hs = new Float32Array(ni * nj);
  const half = Math.min(B.length, 2 * w) / 2;
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const s = (B.length * i) / (ni - 1);
      const x = -w + (2 * w * j) / (nj - 1);
      const m = Math.max(0, Math.min(s, B.length - s, w - Math.abs(x)));
      // Lumpy, more so at the top, nothing at its edges.
      const bump = Math.sin(i * 2.3 + seed * 1.7) * Math.cos(j * 1.9 + seed * 0.9) * 0.035 * (m / half);
      const h = Math.max(0, slope * m + bump);
      const k = i * nj + j;
      hs[k] = h;
      pos[k * 3] = x;
      pos[k * 3 + 1] = B.lip[1] + (B.back[1] - B.lip[1]) * (s / B.length) + B.normal[1] * h;
      pos[k * 3 + 2] = B.lip[0] + (B.back[0] - B.lip[0]) * (s / B.length) + B.normal[0] * h;
    }
  }
  const idx: number[] = [];
  let volume = 0;
  const cell = (B.length / (ni - 1)) * ((2 * w) / (nj - 1));
  for (let i = 0; i < ni - 1; i++) {
    for (let j = 0; j < nj - 1; j++) {
      const a = i * nj + j;
      const b = a + 1;
      const c = a + nj;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
      volume += (cell * (hs[a] + hs[b] + hs[c] + hs[d])) / 4;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, volume };
}
