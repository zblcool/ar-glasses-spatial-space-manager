import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  LOD,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Builder, prismX, quad, xf, type V3 } from './build';
import { canvasTex, Cluster, DETAIL_FAR, FUEL_DIAL, numberTexture, stickerTexture, TEMP_DIAL } from './dozer';
import { ADT } from './hauler';
import { sunMapped, type Kit } from './materials';
import { Simplex } from './noise';
import { shadeCab, type CabBox } from './cabshade';
import { Strut } from './vehicles';
import { aimMirror, mirrorBasis, Mirrors, type MirrorSpec } from './mirrors';
import type { TruckDims, TruckRanges } from './reference';

/**
 * The articulated dump truck's model (generic 40 t class, no make): the front
 * unit with the engine under a sloping hood, the cab over the front axle's
 * back, the hitch; the rear unit with the dump body on a tandem bogie and
 * two hoist cylinders. The cab is fitted out for the view from its seat: the
 * steering wheel, dash, F/N/R selector and hoist lever, and the payload
 * display on the right pillar. Frames as in hauler.ts.
 */

/**
 * The cab, hood and frame are drawn in the cab's own coordinates (as the front unit was
 * drawn before the axle moved): the front axle sits at AXLE in them, under the seated eye,
 * as in the class ("the operator centrally above the front axle"). Front unit frame = cab
 * coordinates less AXLE along z.
 */
const AXLE = 2.14;
/** The hitch, in cab coordinates. */
const HITCH = AXLE + ADT.lf;
/** The front of the machine (the bumper's face) and the hood's nose, cab coordinates: 3.42 m ahead of the axle. */
const MACHINE_FRONT = AXLE - 3.418;
const NOSE = MACHINE_FRONT + 0.25;
/** Cab floor and roof: the roof's top at the class's transport height (3.76 m). */
export const ADT_FLOOR = 1.9;
const F = ADT_FLOOR;
const ROOF = F + 1.74;
/** Cab front (at the floor, leaning back to the roof), rear, half-width at the glass. */
const CZF = 1.02;
const CZF_TOP = 1.18;
const CZR = 2.86;
const CX = 0.92;
const zf = (y: number) => CZF + ((y - F) / (ROOF - F)) * (CZF_TOP - CZF);
/** The cab as a box with its glass bands, for the sky's light inside (cabshade.ts); the sills as cabShell's panes. */
export const ADT_CAB: CabBox = { floor: F, roof: ROOF, x: CX, zFront: zf, zRear: CZR, sill: { front: F + 0.56, side: F + 0.37, rear: F + 0.44 } };
/** The seated eye and the payload display (cab coordinates). */
const EYE_CAB = new Vector3(0, F + 1.2, 2.14);
const DISPLAY_CAB = new Vector3(0.56, F + 0.8, 1.42);
const toFront = (v: Vector3) => v.clone().setZ(v.z - AXLE);
/** The seated eye (front unit frame): over the front axle. */
export const ADT_EYE = toFront(EYE_CAB);
/** Where the payload display and the dash cluster are (front unit frame): what the pre-start look checks. */
export const ADT_DISPLAY = toFront(DISPLAY_CAB);
/**
 * Body, relative to its hinge: front wall (a hand ahead of the hitch, so its canopy clears the
 * cab at full lock), tail (the class's 1.46 m behind the rear axle), floor and side tops (the
 * class's load-over height, 3.18 m).
 */
export const BODY = { front: -ADT.lr - 0.1 - ADT.hingeZ, tail: 0.9, floor: 0.5, tailFloor: 0.95, side: 3.178 - ADT.hingeY, tailSide: 3.178 - ADT.hingeY - 0.25, half: 1.67, inner: 1.57 };
/** Middle of the heap in the body (relative to the hinge): where the loader tips. */
export const HEAP_Z = ADT.loadZ - ADT.hingeZ;
/** The front differential, under the axle: the lowest point (radius, squashed). */
const DIFF_R = 0.34;
const DIFF_SQUASH = 0.97;
/** Exhaust stack top (cab coordinates). */
const STACK: V3 = [0.62, ROOF + 0.35, CZR + 0.14];

/**
 * Rear-view mirrors, two a side on arms off the front posts, out past the body's
 * sides (or they show only the body's flank): a flat one aimed down the side at
 * the bogie's tyres, a convex one under it for the ground beside the truck.
 */
export const ADT_MIRRORS: MirrorSpec[] = [-1, 1].flatMap((s) => {
  const side = s < 0 ? 'left' : 'right';
  const flat = new Vector3(s * 1.86, F + 1.22, 0.55 - AXLE);
  const convex = new Vector3(s * 1.86, F + 0.84, 0.58 - AXLE);
  return [
    { name: `${side}-flat`, at: flat, normal: aimMirror(flat, ADT_EYE, new Vector3(s * 2.45, 1.0, 10)), w: 0.26, h: 0.42, widen: 1 },
    { name: `${side}-convex`, at: convex, normal: aimMirror(convex, ADT_EYE, new Vector3(s * 2.3, 0.7, 4.5)), w: 0.26, h: 0.26, widen: 2.2 },
  ];
});

/** The model's sizes, for the comparison with the class's (reference.ts). */
export const TRUCK_DIMS: TruckDims = {
  transportHeight: ROOF + 0.12,
  overallLength: AXLE - MACHINE_FRONT + ADT.lf + ADT.lr + ADT.hingeZ + BODY.tail,
  frontOverhang: AXLE - MACHINE_FRONT,
  axleToMid: ADT.lf + ADT.lr - ADT.bogie,
  bogieSpacing: 2 * ADT.bogie,
  groundClearance: ADT.tyreR - DIFF_R * DIFF_SQUASH,
  track: 2 * ADT.track,
  width: 2 * BODY.half,
  loadOverHeight: ADT.hingeY + BODY.side,
  eyeToFront: EYE_CAB.z - MACHINE_FRONT,
  turningRadius: (ADT.lf * Math.cos(ADT.phiMax) + ADT.lr) / Math.sin(ADT.phiMax) + ADT.track + ADT.tyreW / 2,
};

/** The model's figures the class spans (reference.ts). */
export const TRUCK_RANGES: TruckRanges = {
  dumpAngle: (ADT.tipMax * 180) / Math.PI,
};

/** Plan outline (front unit frame, the truck straight): rectangles [x0, x1, z0, z1], for drawings. */
export const ADT_PLAN: Array<[number, number, number, number]> = [
  [-1.25, 1.25, MACHINE_FRONT - AXLE, NOSE - AXLE],
  [-0.92, 0.92, NOSE - AXLE, CZR - AXLE],
  [-ADT.track - ADT.tyreW / 2, -ADT.track + ADT.tyreW / 2, -ADT.tyreR, ADT.tyreR],
  [ADT.track - ADT.tyreW / 2, ADT.track + ADT.tyreW / 2, -ADT.tyreR, ADT.tyreR],
  [-BODY.half, BODY.half, ADT.lf + ADT.lr + ADT.hingeZ + BODY.front, ADT.lf + ADT.lr + ADT.hingeZ + BODY.tail],
];

/** What the model shows this frame. */
export interface TruckState {
  /** Hitch angle (rad), wheel turns, body angle (rad), payload (t). */
  phi: number;
  spinF: number;
  spinR: number;
  tip: number;
  payload: number;
  /** Driver's controls: steering, hoist lever, the selector. */
  steer: number;
  lift: number;
  dir: -1 | 0 | 1;
  rpm: number;
  gear: string;
  /** km/h; the speed limit where it is (km/h). */
  speed: number;
  limit: number;
  brake: number;
  /** The retarder switched on, and holding the truck back now. */
  retarder: boolean;
  retarding: boolean;
  /**
   * Each wheel up (+) or down in its frame to stand on the ground (m: front left, right; the bogie's
   * leading axle left, right, trailing left, right), and each frame's lean out of a turn (rad, +
   * right side up), which the wheels are kept upright against.
   */
  wheels: ArrayLike<number>;
  leanF: number;
  leanR: number;
  /** Rear unit's pitch and roll (rad), heading (deg). */
  pitch: number;
  roll: number;
  heading: number;
  engine: string;
  mode: string;
  /** Payload: how many bucket passes, the last pass (t), the band to load to (t). */
  passes: number;
  lastPass: number;
  band: [number, number];
  /** One line under the payload (the job), and faults showing. */
  status: string;
  faults: string[];
}

export interface AdtModel {
  /** Both units and the hydraulics (the group itself stays at the origin). */
  group: Group;
  front: Group;
  rear: Group;
  /** Stack tip, front unit frame. */
  exhaust: Vector3;
  /** The working rear-view mirrors (the truck driven only; an AI truck's are plain glass). */
  mirrors: Mirrors | null;
  update(t: number, dt: number, st: TruckState, front: Matrix4, rear: Matrix4): void;
  /** The hydraulic cylinders (hoist, steering). */
  struts: Strut[];
  /** Dev: the body at a tip (rad) and the hitch at an angle (rad, front unit left +), at the origin; the cylinders after them. */
  pins(tip: number, phi: number): void;
}

/** A builder's small parts as a level that is dropped from DETAIL_FAR away. */
function detailLevel(d: Builder, name: string): LOD {
  const lod = new LOD();
  lod.name = name;
  lod.addLevel(d.build(`${name}-near`, false, true), 0);
  lod.addLevel(new Object3D(), DETAIL_FAR);
  return lod;
}

/** `inside`: the cab's interior and screens too (only the truck driven needs them; an AI truck is seen from outside). */
export function buildAdt(kit: Kit, fleet = '12', inside = true): AdtModel {
  const group = new Group();
  group.name = 'adt';
  const front = new Group();
  front.name = 'adt-front';
  front.matrixAutoUpdate = false;
  const rear = new Group();
  rear.name = 'adt-rear';
  rear.matrixAutoUpdate = false;
  group.add(front, rear);

  // Front unit: frame, hood, fenders, cab.
  const fb = new Builder(1.2);
  const glass = new Builder(1);
  // Small parts (bolts, caps, pins), each unit's own: drawn near, dropped from DETAIL_FAR away, no shadows of their own.
  const fd = new Builder(1);
  const rd = new Builder(1);
  frontFrame(fb, fd, kit);
  // The truck you drive lights its lamps with its work lights; truck 21 and the fleet by the night.
  const lamp = inside ? kit.truckLamp : kit.lens;
  hood(fb, kit, lamp);
  cabShell(fb, glass, kit, !inside, lamp);
  if (inside) cabInterior(fb, kit);
  // The cab, hood and frame, drawn round the axle (cab coordinates).
  const cab = new Object3D();
  cab.position.z = -AXLE;
  front.add(cab);
  const shell = fb.build('adt-front');
  // In the driven truck the sky's light inside comes in only through the glass (cabshade.ts).
  if (inside) shadeCab(shell, ADT_CAB);
  cab.add(shell, detailLevel(fd, 'adt-detail-front'));
  const mirrors = inside ? new Mirrors(ADT_MIRRORS) : null;
  if (mirrors) front.add(mirrors.group);
  const panes = glass.build('adt-glass', false, false);
  panes.renderOrder = 2;
  cab.add(panes);

  // Rear unit: frame, bogie; the body on its hinge.
  const rb = new Builder(1.2);
  rearFrame(rb, rd, kit);
  rear.add(rb.build('adt-rear'), detailLevel(rd, 'adt-detail-rear'));
  const hinge = new Object3D();
  hinge.name = 'adt-tipper';
  hinge.position.set(0, ADT.hingeY, ADT.hingeZ);
  rear.add(hinge);
  const bb = new Builder(1.2);
  body(bb, kit);
  hinge.add(bb.build('adt-body'));
  for (const s of [-1, 1]) {
    const num = new Mesh(new PlaneGeometry(0.75, 0.43), new MeshStandardMaterial({ map: numberTexture(fleet), transparent: true, roughness: 0.6, depthWrite: false }));
    num.position.set(s * (BODY.half + 0.012), 1.0, HEAP_Z);
    num.rotation.y = (s * Math.PI) / 2;
    num.receiveShadow = true;
    hinge.add(num);
  }
  // The load: a heap on the floor, grown and shrunk with the payload.
  const loadMat = new MeshStandardMaterial({ color: '#8d7a66', roughness: 0.96 });
  const load = new Mesh(heapGeometry(), loadMat);
  load.castShadow = load.receiveShadow = true;
  load.name = 'adt-load';
  load.visible = false;
  load.position.set(0, BODY.floor - 0.05, HEAP_Z);
  hinge.add(load);
  // Carry-back: what sticks in the body after a dump (packed against the headboard and along the
  // floor's corners), left there from the first dump on. It is not weighed (the scale reads zero).
  // Damp fines: darker than the fresh load, and dull.
  const carry = new Mesh(carryGeometry(), new MeshStandardMaterial({ color: '#6b5a4a', vertexColors: true, roughness: 1, envMapIntensity: 0.5 }));
  carry.name = 'adt-carryback';
  carry.castShadow = carry.receiveShadow = true;
  carry.visible = false;
  hinge.add(carry);
  let held = 0;

  // Wheels: two on the front axle, four on the bogie.
  const parts = tyreParts(kit);
  const wheel = (parent: Object3D, x: number, z: number): Object3D => {
    const pivot = new Object3D();
    pivot.name = parent === rear ? 'adt-wheel-rear' : 'adt-wheel-front';
    pivot.position.set(x, ADT.tyreR, z);
    // Turned on its axle first, then tilted with its axle (ZYX: the spin about x comes first).
    pivot.rotation.order = 'ZYX';
    const w = new Group();
    for (const p of parts) {
      const m = new Mesh(p.geo, p.mat);
      m.castShadow = m.receiveShadow = true;
      w.add(m);
    }
    if (x > 0) w.rotation.y = Math.PI;
    pivot.add(w);
    parent.add(pivot);
    return pivot;
  };
  const frontWheels = [wheel(front, -ADT.track, 0), wheel(front, ADT.track, 0)];
  const rearWheels: Object3D[] = [];
  for (const z of [-ADT.bogie, ADT.bogie]) for (const s of [-1, 1]) rearWheels.push(wheel(rear, s * ADT.track, z));

  // Hydraulics: two hoist cylinders (frame to body), two steering cylinders (front frame to rear frame).
  const struts: Strut[] = [];
  const anchor = (parent: Object3D, p: V3): Object3D => {
    const o = new Object3D();
    o.position.set(...p);
    parent.add(o);
    return o;
  };
  for (const s of [-1, 1]) {
    // Hoist: from trunnions low on the front of the rear frame's rails to a lug under the body, just
    // ahead of the front bogie tyres. Nearly flat with the body down, so a single stage of about 1.9 m
    // tips it to 70 degrees with the lever arm never under 0.55 m. Barrel and rod are sized from that
    // sweep (MineScene.cylinderSweep), so the rod never leaves the barrel nor bottoms in it.
    const low = anchor(rear, [s * 0.78, 1.0, -2.75]);
    const high = anchor(hinge, [s * 0.78, 0, -1.9]);
    struts.push(new Strut(kit, group, low, high, 0.11, 2.45, 2.11, `hoist ${s < 0 ? 'L' : 'R'}`));
    const fa = anchor(front, [s * 0.62, 1.12, ADT.lf - 0.85]);
    const ra = anchor(rear, [s * 0.62, 1.12, -ADT.lr + 1.15]);
    struts.push(new Strut(kit, group, fa, ra, 0.07, 1.33, 1.14, `steering ${s < 0 ? 'L' : 'R'}`));
  }

  // Steering wheel, hoist lever, the selector.
  const wheelAt = new Vector3(0, F + 0.9, 1.74);
  const steering = new Object3D();
  steering.position.copy(wheelAt);
  steering.rotation.x = 0.62;
  const sb = new Builder(1);
  sb.add(kit.black, new TorusGeometry(0.19, 0.017, 8, 36), xf([0, 0, 0], [Math.PI / 2, 0, 0]));
  for (const a of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) sb.rod(kit.plastic, [0, 0, 0], [Math.sin(a) * 0.18, 0, Math.cos(a) * 0.18], 0.012, 6);
  sb.cyl(kit.plastic, 0.05, 0.05, 0.05, [0, 0, 0]);
  sb.add(kit.black, new SphereGeometry(0.024, 10, 6), xf([0.17, 0.03, -0.04]));
  const turn = new Object3D();
  turn.add(sb.build('steering-wheel'));
  steering.add(turn);
  cab.add(steering);
  const lever = (p: V3, knob: Material): Object3D => {
    const pivot = new Object3D();
    pivot.position.set(...p);
    const lb = new Builder(1);
    lb.rod(kit.darkSteel, [0, 0, 0], [0, 0.17, 0], 0.009, 6);
    lb.add(knob, new SphereGeometry(0.026, 12, 8), xf([0, 0.185, 0], [0, 0, 0], [1, 1.25, 1]));
    pivot.add(lb.build('lever'));
    cab.add(pivot);
    return pivot;
  };
  const hoistLever = lever([0.43, F + 0.66, 2.02], kit.orange);
  const selector = lever([0.34, F + 0.66, 1.98], kit.black);

  // Payload display on the right front pillar; the dash cluster behind the wheel.
  const display = inside ? new HaulDisplay() : null;
  const dials = inside ? new Cluster([TEMP_DIAL('COOLANT °C'), TEMP_DIAL('TRANS OIL °C', 140, 125), TEMP_DIAL('BRAKE OIL °C', 140, 125), FUEL_DIAL]) : null;
  if (display) {
    const look = (at: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(EYE_CAB, at, new Vector3(0, 1, 0)));
    const dq = look(DISPLAY_CAB);
    const bezel = new Mesh(new BoxGeometry(0.31, 0.22, 0.045), kit.plastic);
    bezel.position.copy(DISPLAY_CAB).add(new Vector3(0, 0, -0.025).applyQuaternion(dq));
    bezel.quaternion.copy(dq);
    const screen = new Mesh(new PlaneGeometry(0.27, 0.178), display.material);
    screen.position.copy(DISPLAY_CAB);
    screen.quaternion.copy(dq);
    screen.userData.overlay = true;
    const arm = new Builder(1);
    arm.rod(kit.darkSteel, [DISPLAY_CAB.x, DISPLAY_CAB.y - 0.09, DISPLAY_CAB.z - 0.04], [0.8, F + 0.78, zf(F + 0.78) + 0.06], 0.018);
    cab.add(bezel, screen, arm.build('display-arm'));
    const clusterAt = new Vector3(0, F + 0.69, 1.42);
    const cluster = new Mesh(new PlaneGeometry(0.4, 0.14), dials!.material);
    cluster.position.copy(clusterAt);
    cluster.quaternion.copy(look(clusterAt));
    cluster.userData.overlay = true;
    cab.add(cluster);
    const sticker = new Mesh(new PlaneGeometry(0.09, 0.14), new MeshStandardMaterial({ map: stickerTexture(), roughness: 0.5 }));
    sticker.position.set(-0.84, F + 1.05, zf(F + 1.05) + 0.14);
    sticker.rotation.y = Math.PI / 2 - 0.35;
    cab.add(sticker);
  }

  // Payload lamps on the cab roof, both sides: green (loading), amber (nearly there), red (full: stop loading).
  const lamps = ['#2cff6a', '#ffb21a', '#ff3a2a'].map((c) => new MeshStandardMaterial({ color: '#111111', emissive: c, emissiveIntensity: 0, roughness: 0.3 }));
  for (const s of [-1, 1]) {
    const lb = new Builder(1);
    lb.box(kit.black, [0.08, 0.1, 0.32], [s * 0.95, ROOF + 0.17, CZR - 0.25], [0, 0, 0], 0.01);
    const lampsGroup = lb.build('payload-lamp-housing');
    cab.add(lampsGroup);
    lamps.forEach((m, i) => {
      const lamp = new Mesh(new SphereGeometry(0.035, 10, 6), m);
      lamp.position.set(s * 0.995, ROOF + 0.17, CZR - 0.36 + i * 0.11);
      cab.add(lamp);
    });
  }
  // Exhaust rain cap.
  const capPivot = new Object3D();
  capPivot.position.set(STACK[0], STACK[1], STACK[2] + 0.075);
  const cap = new Mesh(new CylinderGeometry(0.085, 0.085, 0.012, 18), kit.darkSteel);
  cap.position.set(0, 0, -0.075);
  capPivot.add(cap);
  cab.add(capPivot);

  group.traverse((o) => {
    if ((o as Mesh).isMesh && !(o.parent?.name === 'adt-glass') && !o.parent?.name.startsWith('adt-detail')) {
      const m = o as Mesh;
      if (!m.material || !(m.material as Material & { transparent?: boolean }).transparent) m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  let nextDraw = 0;
  let open = 0;
  let shown = -1;
  return {
    group,
    front,
    rear,
    exhaust: new Vector3(STACK[0], STACK[1] + 0.05, STACK[2] - AXLE),
    mirrors,
    struts,
    pins(tip, phi) {
      hinge.rotation.x = tip;
      front.matrix.identity();
      // The rear unit hangs off the hitch, turned the other way.
      const yawR = -phi;
      rear.matrix.makeRotationY(yawR).setPosition(Math.sin(yawR) * ADT.lr, 0, ADT.lf + Math.cos(yawR) * ADT.lr);
      group.updateMatrixWorld(true);
      for (const s of struts) s.update();
    },
    update(t, dt, st, fm, rm) {
      front.matrix.copy(fm);
      rear.matrix.copy(rm);
      // The frames carry the load's settle and the lean out of a turn; each wheel stands where the
      // ground has it (the bogie's beams rock over the bumps), upright against the lean.
      frontWheels.forEach((w, i) => {
        w.rotation.x = st.spinF;
        w.rotation.z = -st.leanF;
        w.position.y = ADT.tyreR + st.wheels[i];
      });
      rearWheels.forEach((w, i) => {
        w.rotation.x = st.spinR;
        w.rotation.z = -st.leanR;
        w.position.y = ADT.tyreR + st.wheels[2 + i];
      });
      hinge.rotation.x = st.tip;
      turn.rotation.y = -st.steer * 2.4;
      hoistLever.rotation.x = st.lift * 0.35;
      selector.rotation.x = -st.dir * 0.3;
      const power = Math.max(0, Math.min(1, (st.rpm - 760) / 1100));
      open += (power - open) * Math.min(1, dt * 4);
      capPivot.rotation.x = -(0.2 + 0.5 * open + (0.07 + 0.1 * open) * Math.sin(t * (29 + 30 * open)) * Math.sin(t * 6.1));
      // The heap: rises with the payload; slides toward the tail as the body empties out.
      const f = st.payload / ADT.rated;
      load.visible = st.payload > 0.2;
      if (load.visible && Math.abs(f - shown) > 0.002) {
        shown = f;
        const k = Math.min(1.15, f);
        load.scale.set(0.72 + 0.28 * Math.min(1, k * 1.4), Math.max(0.08, Math.pow(k, 0.75)), 0.65 + 0.35 * Math.min(1, k * 1.4));
      }
      load.position.z = HEAP_Z + (st.tip > 0.4 ? Math.min(1.2, (st.tip - 0.4) * 1.6) * (1 - Math.min(1, f)) : 0);
      // A load tipped out leaves its carry-back.
      held = Math.max(held, st.payload);
      if (held > 3 && st.payload < 0.3 && st.tip > 0.5) {
        carry.visible = true;
        held = 0;
      }
      // Payload lamps: the loader's cue.
      const band = st.band;
      const on = st.engine !== 'off' && st.payload > 0.5;
      const level = st.payload >= band[0] ? 2 : st.payload >= band[0] * 0.75 ? 1 : 0;
      lamps.forEach((m, i) => {
        m.emissiveIntensity = on && i === level ? (i === 2 && st.payload > band[1] ? 2.2 + 1.5 * Math.sin(t * 12) : 2.2) : 0;
      });
      group.updateMatrixWorld(true);
      for (const s of struts) s.update();
      if (t >= nextDraw) {
        nextDraw = t + 0.1;
        display?.draw(t, st);
        const on = st.engine === 'running';
        const hot = st.faults.includes('OVERHEAT');
        dials?.draw(
          on ? [hot ? 109 : 86, 82, 70, 0.74] : [40, 40, 40, 0],
          on ? [st.gear === 'P' ? 'PARK' : '', hot ? 'TEMP' : '', st.faults.includes('HYD FAULT') ? 'HYD' : ''].filter(Boolean) : [],
        );
      }
    },
  };
}

// ---- front unit ------------------------------------------------------------

function frontFrame(b: Builder, d: Builder, k: Kit): void {
  // Main rails, from the bumper to the hitch.
  const r0 = MACHINE_FRONT + 0.25;
  const r1 = HITCH - 0.3;
  for (const s of [-1, 1]) b.box(k.darkSteel, [0.22, 0.42, r1 - r0], [s * 0.5, 1.12, (r0 + r1) / 2]);
  // The bumper: the front of the machine.
  b.box(k.darkSteel, [2.5, 0.36, 0.3], [0, 0.95, MACHINE_FRONT + 0.15], [0, 0, 0], 0.04);
  b.box(k.yellow, [2.5, 0.08, 0.3], [0, 1.17, MACHINE_FRONT + 0.15]);
  b.cyl(k.darkSteel, 0.09, 0.09, 0.12, [0, 0.95, MACHINE_FRONT + 0.06], [Math.PI / 2, 0, 0], 12);
  // Front axle housing and the differential, under the cab.
  b.cyl(k.darkSteel, 0.17, 0.17, 1.9, [0, ADT.tyreR, AXLE], [0, 0, Math.PI / 2], 14);
  b.add(k.darkSteel, new SphereGeometry(DIFF_R, 16, 10), xf([0, ADT.tyreR, AXLE + 0.05], [0, 0, 0], [1, DIFF_SQUASH, 1.05]));
  // Suspension struts down to the axle.
  for (const s of [-1, 1]) b.rod(k.chrome, [s * 0.62, ADT.tyreR + 0.1, AXLE - 0.15], [s * 0.62, 1.4, AXLE - 0.2], 0.07, 10);
  // The front axle's oscillating A-frame (its ball joint on the frame ahead of the axle) and the lateral tie rod behind it.
  for (const s of [-1, 1]) b.beam(k.darkSteel, [s * 0.55, ADT.tyreR + 0.02, AXLE], [s * 0.08, 0.98, AXLE - 1.15], 0.12, 0.14, 0.02);
  b.add(k.darkSteel, new SphereGeometry(0.13, 12, 8), xf([0, 0.98, AXLE - 1.2]));
  b.rod(k.darkSteel, [-0.6, 0.82, AXLE + 0.32], [0.5, 0.84, AXLE + 0.32], 0.045, 10);
  b.box(k.darkSteel, [0.14, 0.12, 0.16], [0.5, 0.86, AXLE + 0.32]);
  for (const x of [-0.6, 0.5]) d.cyl(k.darkSteel, 0.07, 0.07, 0.12, [x, x < 0 ? 0.82 : 0.84, AXLE + 0.32], [Math.PI / 2, 0, 0], 10);
  // Strut tops on their towers, with bolted caps.
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.3, 0.16, 0.3], [s * 0.62, 1.45, AXLE - 0.2]);
    d.boltRing(k.steel, [s * 0.62, 1.53, AXLE - 0.2], 'y', 1, 0.1, 4, 0.03, Math.PI / 4);
  }
  // Hitch yoke behind the cab, with its vertical pin: upper and lower bearings, their caps bolted down.
  b.box(k.darkSteel, [1.15, 0.72, 0.75], [0, 1.22, HITCH - 0.4], [0, 0, 0], 0.04);
  for (const y of [0.92, 1.52]) b.box(k.darkSteel, [0.78, 0.12, 0.6], [0, y, HITCH - 0.05]);
  b.cyl(k.chrome, 0.1, 0.1, 0.78, [0, 1.22, HITCH]);
  for (const [y, sy] of [[1.6, 1], [0.84, -1]] as const) {
    b.cyl(k.darkSteel, 0.16, 0.16, 0.05, [0, y, HITCH], [0, 0, 0], 18);
    d.boltRing(k.steel, [0, y + sy * 0.025, HITCH], 'y', sy, 0.115, 6, 0.03);
    d.cyl(k.steel, 0.012, 0.012, 0.05, [0.05, y + sy * 0.045, HITCH + 0.05], [0, 0, 0], 6);
  }
  // Steering cylinders' anchors on the yoke (clevis plates either side of each eye), their hoses out of the frame.
  for (const s of [-1, 1]) {
    for (const dy of [-0.09, 0.09]) b.box(k.darkSteel, [0.22, 0.03, 0.24], [s * 0.6, 1.12 + dy, HITCH - 0.85]);
    d.cyl(k.steel, 0.035, 0.035, 0.24, [s * 0.6, 1.12, HITCH - 0.85], [0, 0, 0], 8);
    for (const dz of [0, 0.06]) b.hose(k.hose, k.chrome, [[s * 0.42, 1.36, HITCH - 1.3 + dz], [s * 0.52, 1.32, HITCH - 1.05 + dz], [s * 0.6, 1.22, HITCH - 0.8 + dz]], 0.018);
  }
  // Hydraulic tank and tool box on the platform behind the cab.
  b.box(k.yellow, [0.6, 0.62, 0.42], [0.6, F - 0.32, 3.05], [0, 0, 0], 0.04);
  b.box(k.darkSteel, [0.55, 0.4, 0.4], [-0.62, F - 0.42, 3.05], [0, 0, 0], 0.03);
  b.box(k.tread, [1.9, 0.05, 0.55], [0, F - 0.02, 3.08]);
}

function hood(b: Builder, k: Kit, lamp: MeshStandardMaterial): void {
  // Engine cover sloping down to the grille, so the ground shows close ahead.
  b.add(
    k.yellow,
    prismX(
      [
        [NOSE + 0.04, 1.22],
        [NOSE, 1.92],
        [NOSE + 0.16, 2.1],
        [0.6, 2.36],
        [CZF + 0.02, 2.4],
        [CZF + 0.02, 1.3],
      ],
      -0.9,
      0.9,
      0.05,
    ),
  );
  b.box(k.grille, [1.42, 0.55, 0.06], [0, 1.62, NOSE + 0.03], [0.04, 0, 0]);
  b.box(k.black, [1.5, 0.08, 0.08], [0, 1.93, NOSE + 0.05]);
  // Vents along the top, louvres on the sides.
  const slope = (2.36 - 2.1) / (0.6 - NOSE - 0.16);
  for (let i = 0; i < 5; i++) {
    const z = NOSE + 0.45 + i * 0.22;
    b.box(k.grille, [0.9, 0.012, 0.09], [0, 2.1 + (z - NOSE - 0.16) * slope + 0.012, z], [-Math.atan(slope), 0, 0]);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) b.box(k.black, [0.012, 0.04, 0.36], [s * 0.905, 1.55 + i * 0.09, NOSE + 0.9]);
    // Headlights at the front corners, and the turn lamps.
    b.box(k.black, [0.32, 0.18, 0.1], [s * 0.66, 2.0, NOSE + 0.07], [0, 0, 0], 0.02);
    b.box(lamp, [0.26, 0.12, 0.012], [s * 0.66, 2.0, NOSE + 0.01]);
    b.box(k.amber, [0.1, 0.07, 0.04], [s * 0.86, 1.86, NOSE + 0.02]);
  }
  // Front fenders over the wheels (beside the cab), with mud flaps behind.
  const fr = ADT.tyreR + 0.15;
  for (const s of [-1, 1]) {
    const shell = new CylinderGeometry(fr, fr, 0.88, 28, 1, true, 0.22 * Math.PI, 0.7 * Math.PI).rotateZ(Math.PI / 2);
    b.add(k.yellow, shell, xf([s * ADT.track, ADT.tyreR, AXLE]));
    b.add(k.yellow, shell.clone().scale(1, 0.995, 0.995), xf([s * ADT.track, ADT.tyreR, AXLE], [0, Math.PI, 0]));
    b.box(k.rubber, [0.8, 0.55, 0.03], [s * ADT.track, 0.55, AXLE + fr - 0.02]);
    b.box(k.yellow, [0.06, 0.32, 2.0], [s * (ADT.track - 0.46), 1.6, AXLE], [0, 0, 0], 0.02);
  }
  // Air precleaner low on the hood's left, under the line of sight.
  const hoodAt = (z: number) => 2.1 + (z - NOSE - 0.16) * slope;
  b.cyl(k.black, 0.1, 0.1, 0.14, [-0.55, hoodAt(0.2) + 0.06, 0.2], [0, 0, 0], 16);
  b.cyl(k.darkGlass, 0.11, 0.09, 0.1, [-0.55, hoodAt(0.2) + 0.18, 0.2], [0, 0, 0], 16);
  // Exhaust stack behind the cab on the right, clear of the windscreen.
  b.cyl(k.darkSteel, 0.075, 0.075, STACK[1] - F, [STACK[0], F + (STACK[1] - F) / 2, STACK[2]], [0, 0, 0], 14);
  b.cyl(k.steel, 0.1, 0.1, 0.55, [STACK[0], F + 0.6, STACK[2]], [0, 0, 0], 14);
  b.box(k.darkSteel, [0.06, 0.06, 0.2], [STACK[0], ROOF - 0.3, STACK[2] - 0.1]);
  // Steps up the left side behind the front wheel, a handrail, the walkway over the fender to the door.
  const sz = AXLE + fr + 0.2;
  for (let i = 0; i < 4; i++) b.box(k.tread, [0.36, 0.04, 0.3], [-1.2, 0.55 + i * 0.38, sz + i * 0.05]);
  b.beam(k.yellow, [-1.38, 0.5, sz + 0.05], [-1.38, F, sz + 0.15], 0.05, 0.08);
  b.beam(k.yellow, [-1.02, 0.5, sz + 0.05], [-1.02, F, sz + 0.15], 0.05, 0.08);
  b.rod(k.yellow, [-1.42, 0.9, sz + 0.35], [-1.42, F + 1.0, sz + 0.45], 0.02, 8);
  const walk0 = 2.1;
  const walk1 = sz + 0.35;
  b.box(k.tread, [0.42, 0.05, walk1 - walk0], [-1.18, ADT.tyreR + fr + 0.04, (walk0 + walk1) / 2]);
}

/** The cab: posts, roof, panels, glass all round, mirrors, lights. */
function cabShell(b: Builder, glass: Builder, k: Kit, plainMirrors: boolean, lamp: MeshStandardMaterial): void {
  b.box(k.darkSteel, [1.9, 0.1, CZR - CZF + 0.05], [0, F - 0.05, (CZF + CZR) / 2]);
  for (const s of [-1, 1]) {
    b.beam(k.yellow, [s * 0.88, F - 0.02, zf(F) + 0.04], [s * 0.88, ROOF, zf(ROOF) + 0.04], 0.09, 0.11, 0.015);
    b.beam(k.yellow, [s * 0.88, F - 0.02, CZR - 0.04], [s * 0.88, ROOF, CZR - 0.04], 0.12, 0.12, 0.015);
    b.beam(k.yellow, [s * 0.9, F, 2.32], [s * 0.9, ROOF, 2.32], 0.06, 0.07, 0.01);
    b.box(k.yellow, [0.05, 0.36, CZR - CZF], [s * 0.91, F + 0.18, (CZF + CZR) / 2]);
    b.beam(k.yellow, [s * 0.9, ROOF - 0.04, zf(ROOF) + 0.04], [s * 0.9, ROOF - 0.04, CZR], 0.07, 0.08);
  }
  b.box(k.yellow, [1.76, 0.56, 0.05], [0, F + 0.28, zf(F + 0.28) + 0.02], [0.09, 0, 0]);
  b.beam(k.yellow, [-0.88, ROOF - 0.04, zf(ROOF) + 0.04], [0.88, ROOF - 0.04, zf(ROOF) + 0.04], 0.08, 0.09);
  b.beam(k.yellow, [-0.88, F + 0.56, zf(F + 0.56) + 0.02], [0.88, F + 0.56, zf(F + 0.56) + 0.02], 0.06, 0.06);
  b.box(k.yellow, [1.76, 0.42, 0.05], [0, F + 0.21, CZR - 0.01]);
  b.beam(k.yellow, [-0.88, ROOF - 0.04, CZR - 0.03], [0.88, ROOF - 0.04, CZR - 0.03], 0.08, 0.08);
  // Roof with a visor, work lights, the beacon, an antenna.
  b.box(k.yellow, [2.0, 0.12, CZR - CZF + 0.22], [0, ROOF + 0.06, (CZF + CZR) / 2], [0, 0, 0], 0.04);
  b.box(k.yellow, [2.0, 0.04, 0.22], [0, ROOF + 0.04, zf(ROOF) - 0.1], [-0.12, 0, 0]);
  for (const x of [-0.7, -0.3, 0.3, 0.7]) {
    b.box(k.black, [0.16, 0.11, 0.09], [x, ROOF + 0.18, zf(ROOF) - 0.04], [0, 0, 0], 0.01);
    b.box(lamp, [0.13, 0.08, 0.01], [x, ROOF + 0.18, zf(ROOF) - 0.09]);
  }
  for (const x of [-0.6, 0.6]) {
    b.box(k.black, [0.16, 0.11, 0.09], [x, ROOF + 0.18, CZR + 0.08], [0, 0, 0], 0.01);
    b.box(lamp, [0.13, 0.08, 0.01], [x, ROOF + 0.18, CZR + 0.13]);
  }
  b.cyl(k.amber, 0.07, 0.07, 0.14, [0, ROOF + 0.19, CZR - 0.35]);
  b.cyl(k.black, 0.08, 0.08, 0.04, [0, ROOF + 0.13, CZR - 0.35]);
  b.rod(k.black, [-0.75, ROOF + 0.12, 2.6], [-0.75, ROOF + 1.0, 2.63], 0.006, 6);

  // Glass: windscreen, doors, quarter lights, the big rear window (to watch the body and the loader).
  const yb = F + 0.56;
  const yt = ROOF - 0.07;
  glass.add(k.windscreen, quad([-0.83, yb, zf(yb) + 0.03], [0.83, yb, zf(yb) + 0.03], [0.83, yt, zf(yt) + 0.03], [-0.83, yt, zf(yt) + 0.03]), undefined, true);
  const ys = F + 0.37;
  for (const s of [-1, 1]) {
    const x = s * CX;
    glass.add(k.glass, quad([x, ys, 2.29], [x, ys, zf(ys) + 0.1], [x, yt, zf(yt) + 0.1], [x, yt, 2.29]), undefined, true);
    glass.add(k.glass, quad([x, ys, CZR - 0.1], [x, ys, 2.35], [x, yt, 2.35], [x, yt, CZR - 0.1]), undefined, true);
  }
  glass.add(k.glass, quad([0.83, F + 0.44, CZR], [-0.83, F + 0.44, CZR], [-0.83, yt, CZR], [0.83, yt, CZR]), undefined, true);
  const seal = (a: V3, c: V3) => b.rod(k.rubber, a, c, 0.014, 6);
  seal([-0.83, yb, zf(yb) + 0.03], [0.83, yb, zf(yb) + 0.03]);
  seal([-0.83, yt, zf(yt) + 0.03], [0.83, yt, zf(yt) + 0.03]);
  // Wipers parked along the bottom of the windscreen.
  for (const x of [-0.42, 0.32]) b.rod(k.rubber, [x - 0.3, yb + 0.06, zf(yb + 0.06) - 0.02], [x + 0.3, yb + 0.08, zf(yb + 0.08) - 0.02], 0.009, 6);

  // Mirrors: housings on arms off the front posts, out past the body's sides (the glass: mirrors.ts).
  const basis = new Matrix4();
  const back = new Vector3();
  // (The mirrors are given in the front unit's frame: here in the cab's.)
  const mirrorsHere = ADT_MIRRORS.map((m) => ({ ...m, at: m.at.clone().setZ(m.at.z + AXLE) }));
  for (const m of mirrorsHere) {
    mirrorBasis(m, basis);
    const rot = new Euler().setFromRotationMatrix(basis);
    back.copy(m.normal).multiplyScalar(-0.026).add(m.at);
    b.box(k.black, [m.w + 0.04, m.h + 0.04, 0.05], [back.x, back.y, back.z], [rot.x, rot.y, rot.z], 0.012);
    if (plainMirrors) b.add(k.mirror, new PlaneGeometry(m.w, m.h), basis.clone().multiply(new Matrix4().makeTranslation(0, 0, 0.004)), true);
    // Arms meet the housing's top (the flat glass, from the roof corner) or its bottom (the convex,
    // from low on the post): from the seat they stay clear of the glass.
    const s = Math.sign(m.at.x);
    const up = new Vector3().setFromMatrixColumn(basis, 1);
    const flat = m.widen === 1;
    const post = flat ? new Vector3(s * 0.9, ROOF - 0.12, zf(ROOF - 0.12) + 0.05) : new Vector3(s * 0.92, F + 0.55, zf(F + 0.55) + 0.06);
    back.copy(m.normal).multiplyScalar(-0.03).add(m.at).addScaledVector(up, (flat ? 1 : -1) * (m.h / 2 + 0.01));
    b.rod(k.black, [post.x, post.y, post.z], [back.x, back.y, back.z], 0.018, 6);
  }
  // The two housings joined behind their glass.
  for (const s of [-1, 1]) {
    const [hi, lo] = mirrorsHere.filter((m) => Math.sign(m.at.x) === s).sort((a, c) => c.at.y - a.at.y);
    const p = hi.at.clone().addScaledVector(hi.normal, -0.05);
    const q = lo.at.clone().addScaledVector(lo.normal, -0.05);
    b.rod(k.black, [p.x, p.y, p.z], [q.x, q.y, q.z], 0.014, 6);
  }
  b.rod(k.yellow, [-0.97, F + 0.1, 2.6], [-0.97, F + 1.3, 2.6], 0.02, 8);
}

/** Inside: the seat, steering column, dash, the right console (selector, hoist lever), pedals, trainer seat. */
function cabInterior(b: Builder, k: Kit): void {
  const sz = 2.42;
  b.box(k.mat, [1.72, 0.02, CZR - CZF - 0.1], [0, F + 0.01, (CZF + CZR) / 2]);
  // Seat on its suspension.
  b.box(k.darkSteel, [0.42, 0.24, 0.42], [0, F + 0.12, sz], [0, 0, 0], 0.02);
  b.box(k.rubber, [0.38, 0.1, 0.38], [0, F + 0.29, sz], [0, 0, 0], 0.03);
  b.box(k.fabric, [0.53, 0.12, 0.5], [0, F + 0.41, sz - 0.04], [0, 0, 0], 0.045);
  for (const s of [-1, 1]) b.box(k.fabric, [0.08, 0.07, 0.44], [s * 0.245, F + 0.49, sz - 0.04], [0, 0, s * 0.25], 0.03);
  b.box(k.fabric, [0.5, 0.56, 0.12], [0, F + 0.76, sz + 0.24], [0.17, 0, 0], 0.045);
  b.box(k.plastic, [0.52, 0.56, 0.05], [0, F + 0.755, sz + 0.31], [0.17, 0, 0], 0.02);
  b.box(k.orange, [0.045, 0.004, 0.3], [0.29, F + 0.44, sz - 0.02], [0.2, 0, Math.PI / 2 - 0.2]);
  b.box(k.black, [0.04, 0.09, 0.03], [-0.29, F + 0.46, sz + 0.06], [0, 0, -0.3]);
  // Armrests; the right one carries the selector and the hoist lever.
  for (const s of [-1, 1]) b.box(k.plastic, [0.13, 0.24, 0.46], [s * 0.37, F + 0.52, sz - 0.12], [0, 0, 0], 0.025);
  b.box(k.plastic, [0.24, 0.1, 0.3], [0.39, F + 0.62, 2.0], [0, 0, 0], 0.02);
  b.box(k.black, [0.03, 0.006, 0.14], [0.34, F + 0.672, 1.98]);
  b.box(k.plastic, [0.22, 0.012, 0.14], [0.39, F + 0.67, 2.13], [-0.1, 0, 0]);
  for (let i = 0; i < 4; i++) b.box(i === 1 ? k.amber : k.black, [0.026, 0.012, 0.026], [0.32 + i * 0.045, F + 0.68, 2.13]);
  // Steering column up from the floor to the wheel.
  b.rod(k.plastic, [0, F + 0.3, 1.32], [0, F + 0.86, 1.72], 0.045, 10);
  b.box(k.plastic, [0.16, 0.12, 0.2], [0, F + 0.5, 1.46], [-0.62, 0, 0], 0.03);
  // Pedals: brake left, accelerator right.
  for (const [x, w] of [
    [-0.14, 0.14],
    [0.16, 0.1],
  ] as const) {
    b.box(k.tread, [w, 0.22, 0.025], [x, F + 0.16, 1.5], [-0.85, 0, 0], 0.008);
    b.rod(k.darkSteel, [x, F + 0.1, 1.45], [x, F + 0.32, 1.28], 0.012, 6);
  }
  // Dash under the windscreen, the cluster's hood, vents.
  b.box(k.plastic, [1.66, 0.5, 0.3], [0, F + 0.3, zf(F + 0.3) + 0.18], [0.09, 0, 0], 0.03);
  b.box(k.plastic, [0.5, 0.18, 0.14], [0, F + 0.64, 1.36], [-0.55, 0, 0], 0.02);
  for (const s of [-1, 1]) b.box(k.grille, [0.16, 0.06, 0.012], [s * 0.56, F + 0.5, zf(F + 0.5) + 0.34], [-0.3, 0, 0]);
  b.box(k.red, [0.17, 0.025, 0.24], [-0.5, F + 0.565, 1.2], [0, 0.4, 0]);
  // Trainer seat folded against the left wall, a cooler behind.
  b.box(k.fabric, [0.08, 0.36, 0.36], [-0.82, F + 0.55, 2.62], [0, 0, 0], 0.03);
  b.box(k.fabric, [0.08, 0.3, 0.32], [-0.82, F + 0.85, 2.65], [0, 0, 0], 0.03);
  b.box(k.red, [0.3, 0.2, 0.22], [-0.6, F + 0.11, 2.7], [0, 0.2, 0], 0.02);
  // Headliner, dome light, interior mirror.
  b.box(k.plasticLight, [1.76, 0.05, CZR - CZF - 0.05], [0, ROOF - 0.045, (CZF + CZR) / 2]);
  b.box(k.plasticLight, [0.18, 0.02, 0.09], [0, ROOF - 0.075, 2.3]);
  b.box(k.black, [0.24, 0.075, 0.025], [0, ROOF - 0.165, zf(ROOF) + 0.15], [0.2, 0, 0], 0.01);
  b.add(k.mirror, new PlaneGeometry(0.22, 0.06), xf([0, ROOF - 0.165, zf(ROOF) + 0.165], [0.2, 0, 0]), true);
  // Fire extinguisher by the door.
  b.cyl(k.red, 0.065, 0.065, 0.4, [0.7, F + 0.22, 2.7]);
}

// ---- rear unit ---------------------------------------------------------------

function rearFrame(b: Builder, d: Builder, k: Kit): void {
  // Rails from the hitch ring back past the bogie.
  for (const s of [-1, 1]) b.box(k.darkSteel, [0.24, 0.46, 5.0], [s * 0.52, 1.2, -0.42]);
  b.box(k.darkSteel, [1.3, 0.4, 0.4], [0, 1.2, -2.35]);
  b.box(k.darkSteel, [1.3, 0.35, 0.3], [0, 1.25, 2.05]);
  // The hitch ring (on the yoke's vertical pin) and its neck, the oscillation tube, which turns in a
  // bearing housing bolted to the front of the rear frame: the two units roll against each other
  // about it, so all six wheels keep to rough ground.
  b.cyl(k.darkSteel, 0.34, 0.34, 0.42, [0, 1.22, -ADT.lr]);
  b.cyl(k.darkSteel, 0.24, 0.24, 0.5, [0, 1.22, -ADT.lr + 0.42], [Math.PI / 2, 0, 0], 16);
  b.cyl(k.darkSteel, 0.47, 0.47, 0.05, [0, 1.22, -ADT.lr + 0.69], [Math.PI / 2, 0, 0], 28);
  b.cyl(k.darkSteel, 0.4, 0.4, 0.34, [0, 1.22, -ADT.lr + 0.88], [Math.PI / 2, 0, 0], 28);
  d.boltRing(k.steel, [0, 1.22, -ADT.lr + 0.665], 'z', -1, 0.42, 16, 0.035);
  d.cyl(k.darkSteel, 0.08, 0.08, 0.04, [0, 1.22, -ADT.lr + 0.64], [Math.PI / 2, 0, 0], 12);
  // Hoist cylinders' trunnion brackets on the rails, and their hoses down from the frame.
  for (const s of [-1, 1]) {
    for (const dz of [-0.17, 0.17]) b.box(k.darkSteel, [0.3, 0.3, 0.05], [s * 0.72, 1.0, -2.75 + dz]);
    b.cyl(k.chrome, 0.06, 0.06, 0.42, [s * 0.72, 1.0, -2.75], [0, 0, Math.PI / 2], 10);
    for (const dx of [0, 0.06]) b.hose(k.hose, k.chrome, [[s * (0.5 + dx), 1.45, -2.2], [s * (0.6 + dx), 1.38, -2.45], [s * (0.72 + dx), 1.2, -2.62]], 0.022);
    // Steering cylinders' eyes on the rear frame.
    for (const dy of [-0.09, 0.09]) b.box(k.darkSteel, [0.2, 0.03, 0.24], [s * 0.62, 1.12 + dy, -ADT.lr + 1.15]);
  }
  // Body rests on pads at the front of the frame.
  for (const s of [-1, 1]) b.box(k.rubber, [0.26, 0.1, 0.3], [s * 0.52, ADT.hingeY + BODY.floor - 0.43, ADT.hingeZ + BODY.front + 0.9]);
  for (const s of [-1, 1]) b.box(k.darkSteel, [0.24, 0.32, 0.3], [s * 0.52, 1.58, ADT.hingeZ + BODY.front + 0.9]);
  // Bogie: walking beams inside the wheels on their pivots (bolted caps), axle housings across, each with its tie rod.
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.18, 0.36, 2.5], [s * 0.82, ADT.tyreR, 0], [0, 0, 0], 0.04);
    b.cyl(k.darkSteel, 0.22, 0.22, 0.3, [s * 0.66, ADT.tyreR + 0.05, 0], [0, 0, Math.PI / 2], 16);
    b.cyl(k.darkSteel, 0.15, 0.15, 0.04, [s * 0.93, ADT.tyreR + 0.05, 0], [0, 0, Math.PI / 2], 16);
    d.boltRing(k.steel, [s * 0.95, ADT.tyreR + 0.05, 0], 'x', s, 0.1, 6, 0.03);
  }
  for (const z of [-ADT.bogie, ADT.bogie]) {
    const tz = z + 0.3 * Math.sign(z);
    b.rod(k.darkSteel, [-0.6, 0.83, tz], [0.52, 0.88, tz], 0.04, 8);
    b.box(k.darkSteel, [0.14, 0.14, 0.14], [0.52, 0.92, tz]);
  }
  for (const z of [-ADT.bogie, ADT.bogie]) {
    b.cyl(k.darkSteel, 0.16, 0.16, 1.9, [0, ADT.tyreR, z], [0, 0, Math.PI / 2], 14);
    b.add(k.darkSteel, new SphereGeometry(0.28, 14, 8), xf([0, ADT.tyreR, z], [0, 0, 0], [1, 0.85, 1]));
  }
  // Mud guards along the bogie, mud flaps behind.
  for (const s of [-1, 1]) {
    const top = 2 * ADT.tyreR + 0.08;
    b.box(k.yellow, [0.86, 0.04, 3.3], [s * ADT.track, top, 0]);
    b.box(k.yellow, [0.04, 0.24, 3.3], [s * (ADT.track + 0.43), top - 0.11, 0]);
    b.box(k.rubber, [0.8, 0.6, 0.03], [s * ADT.track, 1.1, ADT.bogie + ADT.tyreR + 0.06]);
    for (const z of [-0.95, 0.95]) b.beam(k.darkSteel, [s * 0.65, 1.3, z * 0.8], [s * 1.0, top - 0.02, z * 1.2], 0.06, 0.06);
  }
  // Tail lamps and reflectors on the back of the frame.
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.5, 0.2, 0.08], [s * 0.85, 1.28, 2.22]);
    b.box(k.red, [0.16, 0.1, 0.02], [s * 0.95, 1.3, 2.27]);
    b.box(k.amber, [0.1, 0.1, 0.02], [s * 0.72, 1.3, 2.27]);
    b.box(k.reflector, [0.46, 0.045, 0.006], [s * 0.85, 1.21, 2.263]);
  }
  // Hinge brackets at the back for the body's pins.
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.1, 0.55, 0.32], [s * 0.66, ADT.hingeY - 0.2, ADT.hingeZ]);
    b.cyl(k.chrome, 0.07, 0.07, 0.3, [s * 0.66, ADT.hingeY, ADT.hingeZ], [0, 0, Math.PI / 2], 10);
  }
}

/** The dump body, built about its hinge (y, z relative to the pins). */
function body(b: Builder, k: Kit): void {
  const B = BODY;
  // Floor: flat, then swept up to the tail lip so the load stays in on a climb.
  b.add(
    k.yellow,
    prismX(
      [
        [B.front, B.floor - 0.1],
        [B.front, B.floor],
        [-0.9, B.floor],
        [B.tail, B.tailFloor],
        [B.tail, B.tailFloor - 0.12],
        [-0.9, B.floor - 0.1],
      ],
      -B.inner,
      B.inner,
    ),
  );
  // Sides, with the top edge falling a little toward the tail.
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -B.half : B.inner;
    b.add(
      k.yellow,
      prismX(
        [
          [B.front, B.floor - 0.12],
          [B.front, B.side],
          [B.tail, B.tailSide],
          [B.tail, B.tailFloor - 0.12],
          [-0.9, B.floor - 0.12],
        ],
        x0,
        x0 + (B.half - B.inner),
      ),
    );
    // Top rail and the ribs outside the side.
    b.beam(k.yellow, [s * (B.half - 0.02), B.side + 0.02, B.front + 0.05], [s * (B.half - 0.02), B.tailSide + 0.02, B.tail - 0.02], 0.16, 0.18, 0.02);
    for (const z of [-4.3, -3.3, -2.3, -1.3, -0.4]) {
      const top = B.side + ((z - B.front) / (B.tail - B.front)) * (B.tailSide - B.side);
      const bot = z < -0.9 ? B.floor - 0.1 : B.floor + ((z + 0.9) / (B.tail + 0.9)) * (B.tailFloor - B.floor) - 0.1;
      b.box(k.yellow, [0.1, top - bot, 0.18], [s * (B.half + 0.05), (top + bot) / 2, z]);
    }
    // Rock guard along the top of the side, over the tail.
    b.beam(k.wornSteel, [s * (B.half - 0.1), B.tailSide - 0.05, B.tail - 0.3], [s * (B.half - 0.1), B.tailFloor + 0.05, B.tail - 0.02], 0.08, 0.08);
    // A rib along the bottom of the side, and the body's prop (the safety strut, stowed) on the left.
    b.beam(k.yellow, [s * (B.half + 0.04), B.floor - 0.02, B.front + 0.1], [s * (B.half + 0.04), B.floor - 0.02, -0.9], 0.08, 0.14, 0.01);
    b.beam(k.yellow, [s * (B.half + 0.04), B.floor - 0.02, -0.9], [s * (B.half + 0.04), B.tailFloor - 0.04, B.tail - 0.05], 0.08, 0.14, 0.01);
    // Spill plates: the side's top edge turned out a little over the tail, where the load slides off.
    b.box(k.yellow, [0.12, 0.02, 0.9], [s * (B.half + 0.04), B.tailSide + 0.11, B.tail - 0.5], [0, 0, s * -0.5]);
  }
  b.box(k.darkSteel, [0.08, 0.08, 0.9], [-0.35, B.floor - 0.34, -2.3]);
  // Headboard with a short canopy over the hitch (short enough to clear the cab at full lock), stiffened outside.
  const head = B.side + 0.25;
  b.box(k.yellow, [2 * B.half, head - (B.floor - 0.12), 0.12], [0, (head + B.floor - 0.12) / 2, B.front - 0.06]);
  b.box(k.yellow, [2 * B.half + 0.1, 0.1, 0.24], [0, head + 0.02, B.front - 0.09], [0.12, 0, 0], 0.02);
  for (const x of [-1.1, 0, 1.1]) b.box(k.yellow, [0.14, head - B.floor, 0.12], [x, (head + B.floor) / 2 - 0.05, B.front - 0.18]);
  for (const y of [B.floor + 0.9, B.floor + 1.8]) b.box(k.yellow, [2 * B.half - 0.1, 0.1, 0.1], [0, y, B.front - 0.17]);
  // Underframe: two rails that sit on the frame's pads, a cross member for the hoist pins, the hinge lugs.
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.22, 0.28, -B.front - 0.5], [s * 0.52, B.floor - 0.24, (B.front + 0.4) / 2 + 0.05]);
    b.box(k.darkSteel, [0.12, 0.42, 0.4], [s * 0.66, 0.1, 0]);
    // The hoist lug: hangs below the rail to the cylinder's eye.
    b.box(k.darkSteel, [0.26, 0.44, 0.34], [s * 0.78, 0.1, -1.9]);
    b.cyl(k.chrome, 0.06, 0.06, 0.32, [s * 0.78, 0, -1.9], [0, 0, Math.PI / 2], 10);
  }
  b.box(k.darkSteel, [1.9, 0.24, 0.24], [0, B.floor - 0.22, -1.9]);
  b.box(k.darkSteel, [2 * B.inner, 0.2, 0.2], [0, B.floor - 0.2, -0.95]);
  // Wear plates on the floor, the lower sides and the headboard: scraped bare, dull with fines.
  b.box(k.liner, [2 * B.inner - 0.02, 0.012, B.tail - B.front - 1.0], [0, B.floor + 0.007, (B.front - 0.9) / 2 + 0.45]);
  b.box(k.liner, [2 * B.inner - 0.04, B.side - B.floor - 0.1, 0.012], [0, (B.side + B.floor - 0.1) / 2, B.front + 0.007]);
  for (const s of [-1, 1]) b.box(k.liner, [0.012, B.side - B.floor - 0.2, -B.front - 1.4], [s * (B.inner - 0.007), (B.side + B.floor - 0.2) / 2, (B.front - 0.9) / 2 + 0.25]);
}

/**
 * Carry-back: fines packed into the corner of the floor and the headboard (a ridge across the body)
 * and smeared along the floor's two side corners, a few centimetres to twenty deep.
 */
function carryGeometry(): BufferGeometry {
  const n = new Simplex(29);
  const lump = (sx: number, sy: number, sz: number, x: number, z: number, seed: number): BufferGeometry => {
    const g = new SphereGeometry(1, 48, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const wx = x + vx * sx;
      const wz = z + vz * sz;
      // Clods and stones in it: big swells, then sharp small lumps.
      const k = 1 + 0.4 * n.noise(wx * 1.6 + seed, wz * 1.6) + 0.3 * n.noise(wx * 6, wz * 6 + seed) + 0.25 * Math.abs(n.noise(wx * 15 + seed, wz * 15));
      p.setXYZ(i, wx, BODY.floor - 0.02 + vy * sy * Math.max(0.15, k), wz);
      // Patches drier (lighter) and wetter (darker).
      const c = 0.78 + 0.3 * n.noise(wx * 3.1 + 7, wz * 3.1 - seed) + 0.12 * n.noise(wx * 11, wz * 11);
      col[i * 3] = c;
      col[i * 3 + 1] = c * 0.97;
      col[i * 3 + 2] = c * 0.93;
    }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const g = mergeGeometries([
    lump(BODY.inner - 0.12, 0.2, 0.4, 0, BODY.front + 0.3, 1),
    lump(0.24, 0.1, 1.7, -(BODY.inner - 0.16), BODY.front + 1.9, 2),
    lump(0.24, 0.09, 1.4, BODY.inner - 0.16, BODY.front + 1.7, 3),
  ]);
  g.computeVertexNormals();
  return g;
}

/** A lumpy heap of loose rock and earth, base on the body floor, about the body's middle. */
function heapGeometry(): BufferGeometry {
  const g = new SphereGeometry(1, 30, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const n = new Simplex(17);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + 0.2 * n.noise(x * 2.6, z * 2.6) + 0.1 * n.noise(x * 7 + 2, z * 7);
    // A flatter, box-like base so it fills the body's corners.
    const sq = 1 + 0.35 * (1 - y) * Math.min(1, Math.abs(x) * Math.abs(z) * 2.2);
    p.setXYZ(i, x * 1.52 * sq, y * 1.5 * k, z * 2.3 * sq);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * The sidewall: dark rubber with the size and the generic markings moulded in
 * (no maker's name), the size over the top and the construction under the
 * bottom, as on an earthmover tyre. One texture per size, shared by every
 * wheel; it maps onto the sidewall disc (UVs 0..1 across its radius).
 */
const SIDEWALLS = new Map<string, MeshStandardMaterial>();
function sidewallMaterial(size: string, r: number): MeshStandardMaterial {
  const known = SIDEWALLS.get(size);
  if (known) return known;
  const N = 1024;
  const tex = canvasTex(N, N, (g) => {
    g.fillStyle = '#1b1b1b';
    g.fillRect(0, 0, N, N);
    const c = N / 2;
    const px = (m: number) => (m / r) * c;
    // Moulded rings: the bead seat and the line where the tread's shoulder starts.
    g.strokeStyle = '#262626';
    for (const [rr, lw] of [
      [0.64 * r, 10],
      [0.94 * r, 6],
    ] as const) {
      g.lineWidth = lw;
      g.beginPath();
      g.arc(c, c, px(rr), 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#4a4a48';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    /** Letters round an arc: over the top (reading clockwise) or under the bottom (reading left to right, upright). */
    const arc = (text: string, rad: number, size: number, top: boolean) => {
      g.font = `700 ${size}px system-ui, sans-serif`;
      const widths = [...text].map((ch) => g.measureText(ch).width + size * 0.06);
      const total = widths.reduce((a, b) => a + b, 0);
      let at = -total / 2;
      for (let i = 0; i < widths.length; i++) {
        const mid = at + widths[i] / 2;
        at += widths[i];
        const a = top ? mid / rad : Math.PI - mid / rad;
        g.save();
        g.translate(c + Math.sin(a) * rad, c - Math.cos(a) * rad);
        g.rotate(top ? a : a - Math.PI);
        g.fillText([...text][i], 0, top ? 0 : size * 0.75);
        g.restore();
      }
    };
    arc(size, px(0.79 * r), 74, true);
    arc('RADIAL · TUBELESS · L-3 · ★★', px(0.79 * r), 40, false);
    arc('MINE USE ONLY', px(0.705 * r), 26, true);
  });
  const mat = sunMapped(new MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.5, roughness: 0.9 }));
  mat.name = 'tyre-sidewall';
  SIDEWALLS.set(size, mat);
  return mat;
}

/** One tyre (lugged tread, sidewalls with their markings, rim, hub), axle along x, centred on the origin; a geometry per material. */
export function tyreParts(k: Kit, r = ADT.tyreR, w = ADT.tyreW, size = '29.5R25'): Array<{ geo: BufferGeometry; mat: Material }> {
  const b = new Builder(1);
  b.add(k.tyre, new CylinderGeometry(r - 0.04, r - 0.04, w, 48, 1, true).rotateZ(Math.PI / 2), undefined, true);
  // Chunky lugs in a chevron, staggered left and right, running over the shoulders.
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (const s of [-1, 1]) {
      const m = new Matrix4().makeRotationX(a + (s > 0 ? Math.PI / n : 0));
      m.multiply(xf([s * w * 0.24, r - 0.035, 0], [0, s * 0.42, 0]));
      b.add(k.tyre, new BoxGeometry(w * 0.48, 0.085, 0.15), m);
      // The lug's shoulder block, wrapping down onto the sidewall.
      const sh = new Matrix4().makeRotationX(a + (s > 0 ? Math.PI / n : 0));
      sh.multiply(xf([s * (w / 2 - 0.02), r - 0.1, 0.02]));
      b.add(k.tyre, new BoxGeometry(0.06, 0.12, 0.13), sh);
    }
  }
  // Sidewalls with their markings; the bead's bulge in the same material (a plain patch of the texture).
  const wall = sidewallMaterial(size, r - 0.03);
  for (const s of [-1, 1]) {
    b.add(wall, new CircleGeometry(r - 0.03, 40), xf([(s * w) / 2, 0, 0], [0, (s * Math.PI) / 2, 0]), true);
    const bead = new TorusGeometry(r - 0.1, 0.07, 6, 40);
    const uv = bead.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.02);
    b.add(wall, bead, xf([(s * w) / 2 - s * 0.02, 0, 0], [0, Math.PI / 2, 0]), true);
  }
  // Rim and hub on the outer face (-x): the rim's lock ring and valve stem, the hub, wheel nuts round it.
  b.add(k.yellow, new CircleGeometry(r * 0.6, 28), xf([-w / 2 - 0.03, 0, 0], [0, -Math.PI / 2, 0]));
  b.add(k.yellow, new CylinderGeometry(r * 0.6, r * 0.6, 0.1, 28, 1, true).rotateZ(Math.PI / 2), xf([-w / 2 + 0.02, 0, 0]));
  b.add(k.yellow, new TorusGeometry(r * 0.6 - 0.02, 0.022, 6, 36), xf([-w / 2 - 0.035, 0, 0], [0, Math.PI / 2, 0]));
  b.cyl(k.darkSteel, 0.012, 0.012, 0.09, [-w / 2 - 0.06, r * 0.5, 0.06], [0, 0, Math.PI / 2 - 0.4], 6);
  b.cyl(k.darkSteel, 0.24, 0.24, 0.16, [-w / 2 - 0.08, 0, 0], [0, 0, Math.PI / 2], 16);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.cyl(k.chrome, 0.025, 0.025, 0.05, [-w / 2 - 0.05, Math.sin(a) * 0.33, Math.cos(a) * 0.33], [0, 0, Math.PI / 2], 6);
  }
  const g = b.build('tyre');
  return g.children.map((c) => ({ geo: (c as Mesh).geometry, mat: (c as Mesh).material as Material }));
}

// ---- the payload display ------------------------------------------------------

/**
 * On-board weighing and the truck's state, on the right pillar: the payload
 * in big figures against the band to load to, the passes, the last bucket;
 * then the gear, speed, body angle, and how level the truck stands.
 */
class HaulDisplay {
  readonly material: MeshStandardMaterial;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;

  constructor() {
    this.canvas.width = 600;
    this.canvas.height = 396;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.material = new MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: this.tex, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0, side: DoubleSide });
    // Backlit: dimmed at night, as a real one does (MineScene).
    this.material.userData.backlit = 'screen';
  }

  draw(t: number, st: TruckState): void {
    const g = this.g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const font = (px: number, w = 600) => `${w} ${px}px system-ui, sans-serif`;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d1a24');
    bg.addColorStop(1, '#05090d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.textBaseline = 'middle';
    if (st.engine === 'off') {
      g.fillStyle = '#2a3a46';
      g.font = font(30);
      g.textAlign = 'center';
      g.fillText('ADT-12 · ignition off', W / 2, H / 2);
      g.textAlign = 'left';
      this.tex.needsUpdate = true;
      return;
    }
    // Header.
    g.fillStyle = '#16303f';
    g.fillRect(0, 0, W, 44);
    g.fillStyle = '#fff';
    g.font = font(24);
    g.fillText('ADT-12 · PAYLOAD', 14, 23);
    g.textAlign = 'right';
    g.fillStyle = st.mode === 'PARK' ? '#ffb21a' : '#7fd4ff';
    g.fillText(st.mode, W - 14, 23);
    // The retarder lamp: dim off, green on, bright while it holds the truck back.
    g.fillStyle = st.retarding ? '#7dffb0' : st.retarder ? '#2fbf6a' : '#3b4f5c';
    g.fillText(st.retarding ? 'RET ▼' : 'RET', W - 110, 23);
    g.textAlign = 'left';

    // Payload: big figures, coloured by the band.
    const [lo, hi] = st.band;
    const p = st.payload;
    const col = p > hi ? '#ff5a4a' : p >= lo ? '#41f08a' : p > 0.5 ? '#ffb21a' : '#9fb8c4';
    g.fillStyle = col;
    g.font = font(92, 800);
    g.fillText(p.toFixed(1), 18, 112);
    const w1 = g.measureText(p.toFixed(1)).width;
    g.font = font(36, 700);
    g.fillText('t', 26 + w1, 128);
    g.fillStyle = '#cfe3ee';
    g.font = font(26);
    g.textAlign = 'right';
    g.fillText(`${Math.round((p / ADT.rated) * 100)}% of ${ADT.rated} t`, W - 16, 84);
    g.fillStyle = '#9fb8c4';
    g.font = font(22);
    g.fillText(`passes ${st.passes}${st.passes ? ` · last ${st.lastPass.toFixed(1)} t` : ''}`, W - 16, 122);
    g.textAlign = 'left';
    // Bar with the band marked.
    const bx = 18;
    const by = 160;
    const bw = W - 36;
    const scale = (v: number) => bx + (Math.min(v, ADT.rated * 1.25) / (ADT.rated * 1.25)) * bw;
    g.fillStyle = '#1d2b34';
    g.fillRect(bx, by, bw, 26);
    g.fillStyle = 'rgba(65,240,138,0.22)';
    g.fillRect(scale(lo), by, scale(hi) - scale(lo), 26);
    g.fillStyle = col;
    g.fillRect(bx, by + 5, Math.max(0, scale(p) - bx), 16);
    g.strokeStyle = '#41f08a';
    g.lineWidth = 2;
    for (const v of [lo, hi]) {
      g.beginPath();
      g.moveTo(scale(v), by - 4);
      g.lineTo(scale(v), by + 30);
      g.stroke();
    }
    g.fillStyle = '#9fb8c4';
    g.font = font(18);
    g.fillText(`${lo}`, scale(lo) - 12, by + 44);
    g.fillText(`${hi} t`, scale(hi) - 12, by + 44);

    // Status line.
    g.fillStyle = st.faults.length ? '#ff6a5a' : '#ffffff';
    g.font = font(24);
    g.fillText(st.faults.length ? st.faults.join(' · ') : st.status, 18, 232);

    // Bottom row: gear, speed, body, level.
    const row = 300;
    const cell = (x: number, label: string, value: string, c = '#ffffff') => {
      g.fillStyle = '#6f8796';
      g.font = font(18);
      g.fillText(label, x, row - 26);
      g.fillStyle = c;
      g.font = font(38, 700);
      g.fillText(value, x, row + 10);
    };
    cell(18, 'GEAR', st.gear, st.gear === 'N' || st.gear === 'P' ? '#ffb21a' : '#7fd4ff');
    const over = Number.isFinite(st.limit) && st.speed > st.limit + 2;
    cell(118, 'km/h', `${Math.round(st.speed)}`, over ? '#ff5a4a' : '#ffffff');
    // The limit where it is (zones.ts), under the speed.
    if (Number.isFinite(st.limit)) {
      g.fillStyle = over ? '#ff5a4a' : '#9fb8c4';
      g.font = font(18, 700);
      g.fillText(`max ${st.limit}`, 118, row + 46);
    }
    const tipDeg = Math.round((st.tip * 180) / Math.PI);
    cell(228, 'BODY', tipDeg > 2 ? `${tipDeg}°` : 'DOWN', tipDeg > 2 ? '#ffb21a' : '#41f08a');
    // Level: a bubble for the rear unit's roll and pitch (dump on level ground).
    const cx = 500;
    const cy = 316;
    const r = 58;
    const rollD = (st.roll * 180) / Math.PI;
    const pitchD = (st.pitch * 180) / Math.PI;
    const bad = Math.abs(rollD) > 5;
    g.strokeStyle = '#3a5060';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    g.stroke();
    const bxp = cx + Math.max(-1, Math.min(1, rollD / 12)) * r;
    const byp = cy - Math.max(-1, Math.min(1, pitchD / 12)) * r;
    g.fillStyle = bad ? '#ff5a4a' : '#41f08a';
    g.beginPath();
    g.arc(bxp, byp, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#9fb8c4';
    g.font = font(17);
    g.textAlign = 'center';
    g.fillText(`roll ${Math.abs(rollD).toFixed(0)}°`, cx, cy + r + 2 > H - 8 ? H - 10 : cy + r + 2);
    g.textAlign = 'left';
    g.fillStyle = '#6f8796';
    g.font = font(18);
    g.fillText('LEVEL', cx - r - 70, row - 26);
    // A flash while the brake holds it (parked or held for loading).
    if (st.brake > 0.5 && st.speed < 1) {
      g.fillStyle = Math.sin(t * 4) > 0 ? '#ffb21a' : '#7a5a10';
      g.font = font(20, 700);
      g.fillText('BRAKE', 360, 232);
    }
    this.tex.needsUpdate = true;
  }
}
