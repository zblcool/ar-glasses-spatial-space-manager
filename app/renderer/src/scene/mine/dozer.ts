import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  LOD,
  type Material,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Shape,
  ExtrudeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  BoxGeometry,
} from 'three';
import { Builder, prismX, quad, xf, type V3 } from './build';
import { AttitudeDisplay, type Attitude } from './hud';
import type { Kit } from './materials';
import type { DozerDims, DozerParts } from './reference';
import { shadeCab, type CabBox } from './cabshade';
import { Strut } from './vehicles';

/**
 * A large crawler dozer (generic, no make), built for the view from its seat:
 * a ROPS cab with glass all round, the operator's seat, joysticks, pedals and
 * monitor inside; outside, the engine hood with exhaust stack and precleaner,
 * the blade with lift cylinders, the tracks, the ripper behind.
 *
 * Frame: ground at y = 0, facing -Z, x to the right.
 *
 * Sized to a 70 t-class dozer with a semi-U blade: the heights of the cab and
 * the stack, the track gauge and the blade's width follow published
 * dimensions of machines in that class (see `reference.ts` and `DOZER_DIMS`).
 */
export const CAB_FLOOR = 2.4;
/** Seated operator's eye point. */
export const EYE = new Vector3(0, CAB_FLOOR + 1.22, 0.12);

const F = CAB_FLOOR;
const ROOF = F + 1.83;
const CZF = -0.98; // cab front, at the floor
const CZF_TOP = -0.84; // cab front, at the roof (the front leans back)
const CZR = 0.92; // cab rear
const CX = 0.84; // cab half-width (glass line)
/** z of the front pillar line at height y. */
const zf = (y: number) => CZF + ((y - F) / (ROOF - F)) * (CZF_TOP - CZF);
/** The cab as a box with its glass bands, for the sky's light inside (cabshade.ts); the sills as cabShell's panes. */
export const DOZER_CAB: CabBox = { floor: F, roof: ROOF, x: CX, zFront: zf, zRear: CZR, sill: { front: F + 0.6, side: F + 0.32, rear: F + 0.52 } };
/** The hood's front edge on top (z): the radiator guard stands just ahead, over the front idlers. */
const HOOD_FRONT = -3.3;
/** Engine hood top height along z (it slopes down toward the radiator). */
const hoodTop = (z: number) => 2.95 + ((z + 0.96) / (HOOD_FRONT + 0.96)) * (2.73 - 2.95);
/** Exhaust stack (right of centre) and precleaner (left), well forward on the hood. */
const STACK_X = 0.44;
const STACK_Z = -2.55;
const STACK_LEN = 1.55;
const STACK_TOP = hoodTop(STACK_Z) + STACK_LEN;
const PRE_X = -0.46;
const PRE_Z = -2.95;

/** The blade's push arms pivot on trunnions here (x axis through it). */
export const BLADE_PIVOT = new Vector3(0, 0.6, -0.55);
/**
 * The blade's profile below is drawn in design coordinates; the blade is built
 * there, moved back BLADE_BACK and stretched up BLADE_STRETCH, so that it
 * stands as far ahead of the tracks, and as tall, as on dozers of this class.
 */
const BLADE_BACK = 0.33;
const BLADE_STRETCH = 2.12 / 1.95;
/** Cutting edge front in design coordinates (the profile's first point). */
const EDGE_Z_D = -5.335;
/** The blade tilts (side to side) about a fore-aft axis through here. */
export const BLADE_CENTRE = new Vector3(0, 0.9, -4.9 + BLADE_BACK);
export const BLADE_HALF_W = 2.45;
/** Cutting edge at rest: its bottom (y) and front (z). */
export const EDGE_Y = 0.02;
export const EDGE_Z = EDGE_Z_D + BLADE_BACK;
/** Moldboard height above the cutting edge. */
export const BLADE_TOP = 1.95 * BLADE_STRETCH;
/** Blade lift range: cutting edge height over the ground under the tracks (m). */
export const LIFT_MIN = -0.45;
export const LIFT_MAX = 1.3;
export const TILT_MAX = 0.15;

const LIFT_R = Math.hypot(EDGE_Y - BLADE_PIVOT.y, EDGE_Z - BLADE_PIVOT.z);

/** Blade frame (moldboard parts) in the dozer frame, for a lift and a tilt. */
export function bladeMatrix(lift: number, tilt: number, out = new Matrix4()): Matrix4 {
  const a = armAngle(lift);
  const m = new Matrix4();
  out.makeTranslation(BLADE_PIVOT.x, BLADE_PIVOT.y, BLADE_PIVOT.z);
  out.multiply(m.makeRotationX(a));
  out.multiply(m.makeTranslation(BLADE_CENTRE.x - BLADE_PIVOT.x, BLADE_CENTRE.y - BLADE_PIVOT.y, BLADE_CENTRE.z - BLADE_PIVOT.z));
  out.multiply(m.makeRotationZ(tilt));
  out.multiply(m.makeTranslation(-BLADE_CENTRE.x, -BLADE_CENTRE.y, -BLADE_CENTRE.z));
  return out;
}

/** Rotation of the push arms about the trunnions for a cutting-edge lift (m). */
export function armAngle(lift: number): number {
  // Edge relative to the pivot: (y, z) = (EDGE_Y - py, EDGE_Z - pz); after a turn a about x its height is R sin(a - b0).
  const y0 = EDGE_Y - BLADE_PIVOT.y;
  const z0 = EDGE_Z - BLADE_PIVOT.z;
  const b0 = Math.atan2(-y0, -z0);
  const target = y0 + lift;
  return Math.asin(Math.max(-1, Math.min(1, target / LIFT_R))) + b0;
}

/** From this far (m, camera to the machine's origin) the dozer's small parts are not drawn. */
export const DETAIL_FAR = 45;

/** What the dozer's moving parts show this frame. */
export interface DozerState {
  /** Cutting edge lift (m) and blade tilt (rad). */
  lift: number;
  tilt: number;
  /** Joysticks: left = travel (x steer, y forward), right = blade (x tilt, y forward = lower). -1..1. */
  stickL: [number, number];
  stickR: [number, number];
  /** Distance each track belt has run (m). */
  beltL: number;
  beltR: number;
  /** For the cab monitor. */
  rpm: number;
  gear: string;
  speed: number;
  load: number;
  /** Load where the push slows, and where it stalls, in this gear (m^3). */
  loadSlow: number;
  loadStall: number;
  mode: string;
  /** The ripper: 0 raised .. 1 down. */
  ripper: number;
  /** What the tracks are on and what the blade is cutting (short names), and the faults showing. */
  ground: string;
  cutting: string;
  faults: string[];
  /** For the attitude display on the left pillar. */
  attitude: Attitude;
}

export interface Dozer {
  group: Group;
  /** Stack tip in the dozer frame, for exhaust puffs. */
  exhaust: Vector3;
  update(t: number, dt: number, s: DozerState): void;
  /** The hydraulic cylinders (blade lift, tilt and brace, ripper). */
  struts: Strut[];
  /** Dev: the blade and ripper put at a lift (m), tilt (rad) and ripper (0..1), the cylinders after them. */
  pins(lift: number, tilt: number, ripper: number): void;
}

export function buildDozer(kit: Kit): Dozer {
  const group = new Group();
  group.name = 'dozer';
  // Placed each frame by the driving (ground, pitch, roll, heading).
  group.matrixAutoUpdate = false;
  const b = new Builder(1.2);
  const glass = new Builder(1);
  // Small parts (bolts, latches, clamps, gauges): drawn near, dropped from DETAIL_FAR away; no shadows of their own.
  const d = new Builder(1);

  cabShell(b, glass, kit);
  cabInterior(b, kit);
  body(b, d, kit);
  hood(b, d, kit);
  ripperMount(b, kit);
  const shell = b.build('dozer');
  // The sky's light inside comes in only through the glass (cabshade.ts).
  shadeCab(shell, DOZER_CAB);
  group.add(shell);
  const panes = glass.build('glass', false, false);
  panes.renderOrder = 2;
  group.add(panes);
  const running = tracks(kit, d);
  group.add(...running.objects);
  const detail = new LOD();
  detail.name = 'dozer-detail';
  detail.addLevel(d.build('dozer-detail-near', false, true), 0);
  detail.addLevel(new Object3D(), DETAIL_FAR);
  group.add(detail);

  // Blade: the push arms swing on their trunnions (lift); the moldboard tilts on them.
  const lift = new Object3D();
  lift.position.copy(BLADE_PIVOT);
  const ab = new Builder(1.2);
  bladeArms(ab, kit);
  const arms = ab.build('blade-arms');
  arms.position.copy(BLADE_PIVOT).negate();
  lift.add(arms);
  const tilt = new Object3D();
  tilt.position.copy(BLADE_CENTRE).sub(BLADE_PIVOT);
  lift.add(tilt);
  const bb = new Builder(1.2);
  blade(bb, kit);
  const moldboard = bb.build('blade');
  moldboard.position.copy(BLADE_CENTRE).negate().add(new Vector3(0, 0, BLADE_BACK));
  moldboard.scale.y = BLADE_STRETCH;
  tilt.add(moldboard);
  group.add(lift);
  // Fleet number on the back of the blade's top beam, where the operator sees it.
  for (const x of [-1.47, 1.47]) {
    const num = new Mesh(new PlaneGeometry(0.42, 0.245), new MeshStandardMaterial({ map: numberTexture('07'), transparent: true, roughness: 0.6, depthWrite: false }));
    num.position.set(x, 1.76, -BEAM_F + 0.004);
    num.receiveShadow = true;
    moldboard.add(num);
  }
  // Lift cylinders: barrel hung off the hood, rod pinned to the back of the blade.
  const struts: Strut[] = [];
  const setRipper = ripperLinkage(kit, group, struts);
  for (const s of [-1, 1]) {
    const top = new Object3D();
    // Pinned high on the radiator guard's side and well back, so the cylinder is long enough for its
    // stroke (about a metre for the blade's 1.75 m of travel), as a real lift cylinder is.
    top.position.set(s * 0.9, 2.65, -2.15);
    group.add(top);
    const pin = new Object3D();
    pin.position.set(s * 0.95, 1.56, -4.3);
    moldboard.add(pin);
    struts.push(new Strut(kit, group, top, pin, 0.105, 1.28, 1.26, `blade lift ${s < 0 ? 'L' : 'R'}`));
    // Tilt cylinder (right) and tilt brace (left): from the push arm up to the blade's top corner.
    const low = new Object3D();
    low.position.set(s * 1.86, 0.92, -2.9).sub(BLADE_PIVOT);
    lift.add(low);
    const high = new Object3D();
    high.position.set(s * 1.62, 1.78, -4.3);
    moldboard.add(high);
    struts.push(new Strut(kit, group, low, high, s > 0 ? 0.095 : 0.075, 1.27, 0.56, s > 0 ? 'blade tilt' : 'tilt brace'));
  }

  // Joysticks: left drives and steers, right works the blade.
  const sticks: Object3D[] = [];
  for (const s of [-1, 1]) {
    const p = new Vector3(s * 0.37, F + 0.665, 0.03);
    const jb = new Builder(1);
    joystick(jb, kit, s, p);
    const pivot = new Object3D();
    pivot.position.copy(p);
    const stick = jb.build(s < 0 ? 'joystick-left' : 'joystick-right');
    stick.position.copy(p).negate();
    pivot.add(stick);
    group.add(pivot);
    sticks.push(pivot);
  }

  // Monitor on the right front pillar, turned to the operator.
  const display = new CabDisplay();
  const screenAt = new Vector3(0.56, F + 0.93, -0.56);
  const look = new Matrix4().lookAt(EYE, screenAt, new Vector3(0, 1, 0));
  const q = new Quaternion().setFromRotationMatrix(look);
  const bezel = new Mesh(new BoxGeometry(0.29, 0.21, 0.045), kit.plastic);
  bezel.position.copy(screenAt).add(new Vector3(0, 0, -0.025).applyQuaternion(q));
  bezel.quaternion.copy(q);
  bezel.castShadow = bezel.receiveShadow = true;
  const screen = new Mesh(new PlaneGeometry(0.25, 0.165), display.material);
  screen.position.copy(screenAt);
  screen.quaternion.copy(q);
  screen.receiveShadow = true;
  // Screens stay solid when the machine turns to glass (see-through).
  screen.userData.overlay = true;
  const arm = new Builder(1);
  arm.rod(kit.darkSteel, [0.56, F + 0.84, -0.6], [0.74, F + 0.78, -0.8], 0.018);
  group.add(bezel, screen, arm.build('monitor-arm'));

  // Its twin on the left pillar: the attitude display.
  const hud = new AttitudeDisplay();
  const hudAt = new Vector3(-0.56, F + 0.93, -0.56);
  const hq = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(EYE, hudAt, new Vector3(0, 1, 0)));
  const hudBezel = new Mesh(new BoxGeometry(0.29, 0.21, 0.045), kit.plastic);
  hudBezel.position.copy(hudAt).add(new Vector3(0, 0, -0.025).applyQuaternion(hq));
  hudBezel.quaternion.copy(hq);
  hudBezel.castShadow = hudBezel.receiveShadow = true;
  const hudScreen = new Mesh(new PlaneGeometry(0.25, 0.165), hud.material);
  hudScreen.position.copy(hudAt);
  hudScreen.quaternion.copy(hq);
  hudScreen.receiveShadow = true;
  hudScreen.userData.overlay = true;
  const hudArm = new Builder(1);
  hudArm.rod(kit.darkSteel, [-0.56, F + 0.84, -0.6], [-0.74, F + 0.78, -0.8], 0.018);
  group.add(hudBezel, hudScreen, hudArm.build('hud-arm'));

  // Instrument cluster on the dash and a safety sticker on the left pillar.
  const dials = new Cluster([TEMP_DIAL('COOLANT °C'), TEMP_DIAL('HYD OIL °C'), TEMP_DIAL('P/T OIL °C', 140, 125), FUEL_DIAL]);
  const cluster = new Mesh(new PlaneGeometry(0.44, 0.15), dials.material);
  const clusterAt = new Vector3(0, F + 0.61, -0.71);
  cluster.position.copy(clusterAt);
  cluster.quaternion.setFromRotationMatrix(new Matrix4().lookAt(EYE, clusterAt, new Vector3(0, 1, 0)));
  cluster.receiveShadow = true;
  cluster.userData.overlay = true;
  group.add(cluster);
  const sticker = new Mesh(new PlaneGeometry(0.09, 0.14), new MeshStandardMaterial({ map: stickerTexture(), roughness: 0.5 }));
  sticker.position.set(-0.745, F + 1.05, zf(F + 1.05) + 0.12);
  sticker.rotation.y = Math.PI / 2 - 0.35;
  sticker.receiveShadow = true;
  group.add(sticker);

  // Exhaust rain cap: a flap on a hinge that chatters at idle and lifts under power.
  const stack = new Vector3(STACK_X, STACK_TOP, STACK_Z);
  const capPivot = new Object3D();
  capPivot.position.set(stack.x, stack.y, stack.z + 0.09);
  const cap = new Mesh(new CylinderGeometry(0.1, 0.1, 0.012, 20), kit.darkSteel);
  cap.position.set(0, 0, -0.09);
  cap.castShadow = true;
  capPivot.add(cap);
  group.add(capPivot);

  let nextDraw = 0;
  let nextHud = 0;
  let open = 0;
  return {
    group,
    exhaust: stack.clone().add(new Vector3(0, 0.05, 0)),
    struts,
    pins(l: number, tl: number, r: number) {
      lift.rotation.x = armAngle(l);
      tilt.rotation.z = tl;
      setRipper(r);
      group.updateMatrixWorld(true);
      for (const s of struts) s.update();
    },
    update(t: number, dt: number, st: DozerState) {
      const power = Math.max(0, Math.min(1, (st.rpm - 760) / 1100));
      open += (power - open) * Math.min(1, dt * 4);
      capPivot.rotation.x = -(0.22 + 0.5 * open + (0.08 + 0.1 * open) * Math.sin(t * (31 + 30 * open)) * Math.sin(t * 7.3) + 0.04 * Math.sin(t * 53));
      lift.rotation.x = armAngle(st.lift);
      tilt.rotation.z = st.tilt;
      setRipper(st.ripper);
      sticks[0].rotation.set(-st.stickL[1] * 0.3, 0, -st.stickL[0] * 0.3);
      sticks[1].rotation.set(-st.stickR[1] * 0.3, 0, -st.stickR[0] * 0.3);
      running.update(st.beltL, st.beltR);
      group.updateMatrixWorld(true);
      for (const s of struts) s.update();
      if (t >= nextDraw) {
        nextDraw = t + 0.1;
        display.draw(t, st);
        const on = st.rpm > 300;
        const hot = st.faults.includes('OVERHEAT');
        dials.draw(
          on ? [hot ? 109 : 88, 62, 84, 0.68] : [40, 40, 40, 0],
          on ? [st.gear === 'P' ? 'PARK' : '', hot ? 'TEMP' : '', st.faults.includes('HYD FAULT') ? 'HYD' : ''].filter(Boolean) : [],
        );
      }
      if (t >= nextHud) {
        nextHud = t + 1 / 15;
        hud.draw(t, st.attitude);
      }
    },
  };
}

/** A sun blind's open-weave screen: dark, and mostly see-through. */
const BLIND = new MeshStandardMaterial({ color: '#15181a', transparent: true, opacity: 0.45, roughness: 0.95, side: DoubleSide, depthWrite: false });

/**
 * The black band round a bonded pane (corners in order round it): a strip
 * `w` wide along each edge, just inside the glass, seen from both sides. Most
 * of a real band lies over the frame; only a narrow edge shows past it.
 */
function paneBorder(b: Builder, k: Kit, c: [V3, V3, V3, V3], w = 0.015): void {
  const v = c.map((p) => new Vector3(...p));
  const mid = v.reduce((a, p) => a.add(p), new Vector3()).multiplyScalar(1 / 4);
  const n = new Vector3().subVectors(v[1], v[0]).cross(new Vector3().subVectors(v[3], v[0])).normalize();
  // Toward the inside of the cab.
  if (n.dot(new Vector3(0, CAB_FLOOR + 1, -0.03).sub(mid)) < 0) n.negate();
  const off = n.clone().multiplyScalar(0.006);
  const t = (p: Vector3): V3 => [p.x, p.y, p.z];
  for (let i = 0; i < 4; i++) {
    const p = v[i].clone().add(off);
    const q = v[(i + 1) % 4].clone().add(off);
    const e = new Vector3().subVectors(q, p).normalize();
    const toMid = new Vector3().subVectors(mid, p);
    const inward = toMid.sub(e.clone().multiplyScalar(toMid.dot(e))).normalize().multiplyScalar(w);
    const p2 = p.clone().add(inward);
    const q2 = q.clone().add(inward);
    b.add(k.rubber, quad(t(p), t(q), t(q2), t(p2)));
    b.add(k.rubber, quad(t(p2), t(q2), t(q), t(p)));
  }
}

/** The cab: corner posts, roof, panels, glass, mirrors, lights. */
function cabShell(b: Builder, glass: Builder, k: Kit): void {
  // Floor plate and the platform under it.
  b.box(k.darkSteel, [1.78, 0.08, 1.98], [0, F - 0.04, -0.03]);
  // Corner posts (ROPS): front pair leans back with the windscreen.
  for (const s of [-1, 1]) {
    b.beam(k.yellow, [s * 0.8, F - 0.02, zf(F) + 0.04], [s * 0.8, ROOF, zf(ROOF) + 0.04], 0.1, 0.12, 0.015);
    b.beam(k.yellow, [s * 0.8, F - 0.02, CZR - 0.03], [s * 0.8, ROOF, CZR - 0.03], 0.12, 0.12, 0.015);
    b.beam(k.yellow, [s * 0.82, F, 0.36], [s * 0.82, ROOF, 0.36], 0.06, 0.07, 0.01); // door post
    // Lower side panel and header rail.
    b.box(k.yellow, [0.05, 0.31, 1.86], [s * 0.83, F + 0.155, -0.03]);
    b.beam(k.yellow, [s * 0.83, F + 0.31, zf(F + 0.31) + 0.04], [s * 0.83, F + 0.31, CZR], 0.06, 0.05);
    b.beam(k.yellow, [s * 0.82, ROOF - 0.04, zf(ROOF) + 0.04], [s * 0.82, ROOF - 0.04, CZR], 0.07, 0.08);
  }
  // Inside, the posts are cased in dark trim.
  for (const s of [-1, 1]) {
    // (A skin on each post's inner face: it adds nothing to how much the post hides.)
    b.beam(k.plastic, [s * 0.748, F + 0.6, zf(F + 0.6) + 0.04], [s * 0.748, ROOF - 0.09, zf(ROOF - 0.09) + 0.04], 0.006, 0.11);
    b.beam(k.plastic, [s * 0.748, F + 0.5, CZR - 0.03], [s * 0.748, ROOF - 0.09, CZR - 0.03], 0.006, 0.11);
    b.beam(k.plastic, [s * 0.788, F + 0.32, 0.36], [s * 0.788, ROOF - 0.09, 0.36], 0.006, 0.06);
  }
  // Front: lower panel under the windscreen, header.
  b.box(k.yellow, [1.62, 0.6, 0.05], [0, F + 0.3, zf(F + 0.3) + 0.02], [0.075, 0, 0]);
  b.beam(k.yellow, [-0.8, ROOF - 0.04, zf(ROOF) + 0.04], [0.8, ROOF - 0.04, zf(ROOF) + 0.04], 0.08, 0.09);
  b.beam(k.yellow, [-0.8, F + 0.6, zf(F + 0.6) + 0.02], [0.8, F + 0.6, zf(F + 0.6) + 0.02], 0.06, 0.06);
  // Rear: lower panel, header.
  b.box(k.yellow, [1.62, 0.5, 0.05], [0, F + 0.25, CZR - 0.01]);
  b.beam(k.yellow, [-0.8, F + 0.5, CZR - 0.02], [0.8, F + 0.5, CZR - 0.02], 0.06, 0.05);
  b.beam(k.yellow, [-0.8, ROOF - 0.04, CZR - 0.03], [0.8, ROOF - 0.04, CZR - 0.03], 0.08, 0.08);
  // Roof with a visor lip, a roof A/C unit, work lights, beacon, antenna.
  b.box(k.yellow, [1.86, 0.12, 2.02], [0, ROOF + 0.06, -0.03], [0, 0, 0], 0.04);
  b.box(k.yellow, [1.86, 0.04, 0.2], [0, ROOF + 0.04, zf(ROOF) - 0.1], [-0.12, 0, 0]);
  b.box(k.yellow, [0.95, 0.2, 0.62], [0, ROOF + 0.22, 0.42], [0, 0, 0], 0.03);
  b.box(k.grille, [0.8, 0.012, 0.48], [0, ROOF + 0.326, 0.42]);
  for (const x of [-0.72, -0.32, 0.32, 0.72]) {
    b.box(k.black, [0.16, 0.11, 0.09], [x, ROOF + 0.18, zf(ROOF) - 0.05], [0, 0, 0], 0.01);
    b.box(k.dozerLamp, [0.13, 0.08, 0.01], [x, ROOF + 0.18, zf(ROOF) - 0.1]);
    b.rod(k.black, [x, ROOF + 0.12, zf(ROOF) - 0.04], [x, ROOF + 0.06, zf(ROOF) - 0.02], 0.015);
  }
  for (const x of [-0.6, 0.6]) {
    b.box(k.black, [0.16, 0.11, 0.09], [x, ROOF + 0.18, CZR + 0.06], [0, 0, 0], 0.01);
    b.box(k.dozerLamp, [0.13, 0.08, 0.01], [x, ROOF + 0.18, CZR + 0.11]);
  }
  b.cyl(k.amber, 0.07, 0.07, 0.14, [-0.65, ROOF + 0.19, 0.75]);
  b.cyl(k.black, 0.08, 0.08, 0.04, [-0.65, ROOF + 0.13, 0.75]);
  b.rod(k.black, [0.7, ROOF + 0.12, 0.8], [0.7, ROOF + 1.1, 0.83], 0.006, 6);

  // Glass: windscreen with a wiped arc, doors and quarter lights, rear.
  const yb = F + 0.6;
  const yt = ROOF - 0.07;
  // Each pane with the black ceramic band round its edge, as bonded cab glass has.
  const pane = (mat: Material, c: [V3, V3, V3, V3]) => {
    glass.add(mat, quad(...c), undefined, true);
    paneBorder(b, k, c);
  };
  pane(k.windscreen, [[-0.75, yb, zf(yb) + 0.03], [0.75, yb, zf(yb) + 0.03], [0.75, yt, zf(yt) + 0.03], [-0.75, yt, zf(yt) + 0.03]]);
  const ys = F + 0.32;
  for (const s of [-1, 1]) {
    const x = s * CX;
    pane(k.glass, [[x, ys, 0.33], [x, ys, zf(ys) + 0.1], [x, yt, zf(yt) + 0.1], [x, yt, 0.33]]);
    pane(k.glass, [[x, ys, CZR - 0.1], [x, ys, 0.39], [x, yt, 0.39], [x, yt, CZR - 0.1]]);
  }
  pane(k.glass, [[0.75, F + 0.52, CZR], [-0.75, F + 0.52, CZR], [-0.75, yt, CZR], [0.75, yt, CZR]]);
  // Sun blind on its roller at the top of the windscreen, pulled down a hand's width: a dark mesh you see through.
  const blindTop = ROOF - 0.12;
  const blindLow = blindTop - 0.2;
  glass.add(BLIND, quad([-0.64, blindLow, zf(blindLow) + 0.075], [0.64, blindLow, zf(blindLow) + 0.075], [0.64, blindTop, zf(blindTop) + 0.075], [-0.64, blindTop, zf(blindTop) + 0.075]));
  b.box(k.black, [1.3, 0.02, 0.012], [0, blindLow, zf(blindLow) + 0.075]);
  // Rubber seals round the windscreen.
  const seal = (a: V3, c: V3) => b.rod(k.rubber, a, c, 0.014, 6);
  seal([-0.75, yb, zf(yb) + 0.03], [0.75, yb, zf(yb) + 0.03]);
  seal([-0.75, yt, zf(yt) + 0.03], [0.75, yt, zf(yt) + 0.03]);
  // Wiper parked along the bottom of the windscreen, outside: arm and blade side by side.
  const pivot: V3 = [0.0, yb + 0.04, zf(yb) - 0.01];
  b.rod(k.black, pivot, [-0.56, yb + 0.075, zf(yb + 0.075) - 0.012], 0.007, 6);
  b.rod(k.rubber, [-0.74, yb + 0.06, zf(yb + 0.06) - 0.022], [-0.14, yb + 0.095, zf(yb + 0.095) - 0.022], 0.009, 6);
  b.cyl(k.black, 0.025, 0.025, 0.05, pivot, [Math.PI / 2 - 0.075, 0, 0]);

  // Mirrors on arms off the front posts.
  for (const s of [-1, 1]) {
    const mount: V3 = [s * 0.86, F + 1.2, zf(F + 1.2) + 0.05];
    const head: V3 = [s * 1.12, F + 1.28, zf(F + 1.2) - 0.06];
    b.rod(k.black, mount, head, 0.014, 6);
    b.box(k.black, [0.2, 0.3, 0.04], head, [0, s * 0.35, 0], 0.012);
    const face = new Vector3(0, 0, 0.022).applyAxisAngle(new Vector3(0, 1, 0), s * 0.35);
    b.add(k.mirror, new PlaneGeometry(0.17, 0.27), xf([head[0] + face.x, head[1], head[2] + face.z], [0, s * 0.35, 0]), true);
  }
  // Grab handles beside the door (outside), steps below it.
  b.rod(k.yellow, [-0.9, F + 0.1, 0.62], [-0.9, F + 1.3, 0.62], 0.02, 8);
  b.rod(k.yellow, [-0.9, F + 0.1, 0.62], [-0.85, F + 0.1, 0.62], 0.02, 8);
}

/** Inside the cab: seat, consoles, joysticks, pedals, dash, headliner and the clutter of a working cab. */
function cabInterior(b: Builder, k: Kit): void {
  // Floor mat and footrest.
  b.box(k.mat, [1.58, 0.02, 1.8], [0, F + 0.01, -0.03]);
  b.box(k.tread, [0.95, 0.025, 0.24], [0, F + 0.07, -0.74], [-0.35, 0, 0]);
  // Seat on its suspension.
  b.box(k.darkSteel, [0.42, 0.24, 0.42], [0, F + 0.12, 0.44], [0, 0, 0], 0.02);
  b.box(k.rubber, [0.38, 0.1, 0.38], [0, F + 0.29, 0.44], [0, 0, 0], 0.03);
  b.box(k.fabric, [0.53, 0.12, 0.5], [0, F + 0.41, 0.4], [0, 0, 0], 0.045);
  for (const s of [-1, 1]) b.box(k.fabric, [0.08, 0.07, 0.44], [s * 0.245, F + 0.49, 0.4], [0, 0, s * 0.25], 0.03);
  b.box(k.fabric, [0.5, 0.56, 0.12], [0, F + 0.76, 0.68], [0.17, 0, 0], 0.045);
  b.box(k.plastic, [0.52, 0.56, 0.05], [0, F + 0.755, 0.75], [0.17, 0, 0], 0.02);
  for (const s of [-1, 1]) b.box(k.fabric, [0.07, 0.4, 0.1], [s * 0.24, F + 0.74, 0.665], [0.17, 0, -s * 0.3], 0.03);
  // Seat belt, unbuckled, hanging off the right side; buckle on the left.
  b.box(k.orange, [0.045, 0.004, 0.3], [0.29, F + 0.44, 0.42], [0.2, 0, Math.PI / 2 - 0.2]);
  b.box(k.orange, [0.045, 0.3, 0.004], [0.3, F + 0.32, 0.58], [0, 0, 0.1]);
  b.box(k.chrome, [0.05, 0.07, 0.02], [0.3, F + 0.16, 0.58]);
  b.box(k.black, [0.04, 0.09, 0.03], [-0.29, F + 0.46, 0.5], [0, 0, -0.3]);

  // Armrest consoles, carried on the seat frame.
  for (const s of [-1, 1]) {
    const x = s * 0.37;
    b.box(k.plastic, [0.17, 0.3, 0.6], [x, F + 0.48, 0.27], [0, 0, 0], 0.025);
    b.box(k.darkSteel, [0.05, 0.3, 0.05], [s * 0.3, F + 0.25, 0.42]);
    b.box(k.fabric, [0.13, 0.06, 0.32], [x, F + 0.66, 0.38], [0, 0, 0], 0.025);
    // Joystick boot (the stick itself moves: see joystick()).
    b.cyl(k.rubber, 0.03, 0.055, 0.07, [x, F + 0.665, 0.03]);
  }
  // Right console: switch panel (a few lit), throttle dial.
  b.box(k.plastic, [0.15, 0.012, 0.17], [0.37, F + 0.636, 0.17], [-0.12, 0, 0]);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const lit = (r * 3 + c) % 4 === 1;
      b.box(lit ? k.amber : k.black, [0.026, 0.012, 0.026], [0.33 + c * 0.04, F + 0.648 + r * 0.005, 0.12 + r * 0.045], [-0.12, 0, 0]);
    }
  }
  b.cyl(k.black, 0.028, 0.028, 0.025, [0.42, F + 0.66, 0.29]);
  b.cyl(k.chrome, 0.031, 0.031, 0.006, [0.42, F + 0.648, 0.29]);
  // Ripper lever outboard of the right console.
  b.rod(k.darkSteel, [0.56, F + 0.3, 0.32], [0.56, F + 0.64, 0.24], 0.012, 8);
  b.add(k.black, new SphereGeometry(0.032, 12, 8), xf([0.56, F + 0.66, 0.235]));
  b.box(k.plastic, [0.12, 0.3, 0.16], [0.58, F + 0.15, 0.32], [0, 0, 0], 0.02);

  // Pedals: brake (left), decelerator (right), on arms from the front.
  for (const [x, w] of [
    [-0.15, 0.14],
    [0.17, 0.12],
  ]) {
    b.box(k.tread, [w, 0.2, 0.025], [x, F + 0.17, -0.55], [-0.85, 0, 0], 0.008);
    b.rod(k.darkSteel, [x, F + 0.1, -0.6], [x, F + 0.32, -0.78], 0.012, 6);
  }

  // Dash under the windscreen with vents and the instrument cluster hood.
  b.box(k.plastic, [1.46, 0.5, 0.24], [0, F + 0.31, zf(F + 0.31) + 0.16], [0.075, 0, 0], 0.03);
  b.box(k.plastic, [0.52, 0.2, 0.12], [0, F + 0.56, -0.76], [-0.6, 0, 0], 0.02);
  for (const s of [-1, 1]) {
    b.box(k.grille, [0.16, 0.06, 0.012], [s * 0.52, F + 0.5, zf(F + 0.5) + 0.29], [-0.3, 0, 0]);
  }
  // A logbook on the dash; the hard hat is on the cooler behind the seat (see below), out of the line of sight.
  b.add(k.white, new SphereGeometry(0.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), xf([-0.56, F + 0.27, 0.62], [0, 0.9, 0], [1, 0.85, 1.12]));
  b.cyl(k.white, 0.19, 0.19, 0.012, [-0.56, F + 0.27, 0.62], [0, 0, 0], 20);
  b.box(k.red, [0.17, 0.025, 0.24], [0.42, F + 0.575, -0.86], [0, 0.4, 0]);

  // Headliner, overhead console, dome light, speakers, vents, mirror, sunshade.
  b.box(k.plasticLight, [1.6, 0.05, 1.76], [0, ROOF - 0.045, -0.02]);
  b.box(k.plastic, [0.9, 0.09, 0.24], [0, ROOF - 0.11, zf(ROOF) + 0.26]);
  b.box(k.darkGlass, [0.22, 0.04, 0.005], [-0.2, ROOF - 0.11, zf(ROOF) + 0.38]);
  for (let i = 0; i < 4; i++) b.box(k.black, [0.03, 0.02, 0.01], [0.08 + i * 0.06, ROOF - 0.11, zf(ROOF) + 0.38]);
  b.box(k.plasticLight, [0.18, 0.02, 0.09], [0, ROOF - 0.075, 0.25]);
  for (const s of [-1, 1]) {
    b.cyl(k.grille, 0.07, 0.07, 0.02, [s * 0.56, ROOF - 0.075, 0.66]);
    b.box(k.grille, [0.13, 0.016, 0.05], [s * 0.36, ROOF - 0.075, -0.28]);
  }
  b.rod(k.black, [0, ROOF - 0.07, zf(ROOF) + 0.12], [0, ROOF - 0.13, zf(ROOF) + 0.14], 0.008, 6);
  b.box(k.black, [0.24, 0.075, 0.025], [0, ROOF - 0.165, zf(ROOF) + 0.15], [0.2, 0, 0], 0.01);
  b.add(k.mirror, new PlaneGeometry(0.22, 0.06), xf([0, ROOF - 0.165, zf(ROOF) + 0.165], [0.2, 0, 0]), true);
  b.cyl(k.plasticLight, 0.025, 0.025, 1.3, [0, ROOF - 0.1, zf(ROOF - 0.1) + 0.09], [0, 0, Math.PI / 2]);

  // Door side (left): panel, handle, grab bar. Right: breaker panel. Rear: trim.
  b.box(k.plastic, [0.03, 0.3, 1.08], [-0.8, F + 0.16, -0.32]);
  b.box(k.black, [0.03, 0.05, 0.2], [-0.79, F + 0.84, 0.24], [0, 0, 0], 0.012);
  b.box(k.darkSteel, [0.02, 0.022, 0.1], [-0.772, F + 0.84, 0.2], [0, 0, 0], 0.006);
  b.rod(k.black, [-0.74, F + 0.72, zf(F + 0.72) + 0.13], [-0.74, F + 1.36, zf(F + 1.36) + 0.13], 0.016, 8);
  b.box(k.plastic, [0.03, 0.26, 0.42], [0.8, F + 0.46, 0.5]);
  for (let i = 0; i < 6; i++) b.box(k.black, [0.012, 0.03, 0.04], [0.785, F + 0.5, 0.35 + i * 0.06]);
  b.box(k.plastic, [1.58, 0.5, 0.03], [0, F + 0.25, CZR - 0.04]);
  // Fire extinguisher (rear right), lunch cooler and flask (rear left).
  b.cyl(k.red, 0.07, 0.07, 0.42, [0.64, F + 0.23, 0.78]);
  b.add(k.red, new SphereGeometry(0.07, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), xf([0.64, F + 0.44, 0.78]));
  b.cyl(k.chrome, 0.025, 0.025, 0.08, [0.64, F + 0.52, 0.78]);
  b.box(k.black, [0.12, 0.015, 0.03], [0.67, F + 0.56, 0.78], [0, 0, -0.2]);
  b.rod(k.hose, [0.6, F + 0.53, 0.78], [0.58, F + 0.3, 0.72], 0.01, 6);
  b.box(k.darkSteel, [0.18, 0.03, 0.04], [0.64, F + 0.3, 0.85]);
  b.box(k.red, [0.34, 0.21, 0.23], [-0.56, F + 0.115, 0.62], [0, 0.3, 0], 0.02);
  b.box(k.white, [0.35, 0.045, 0.24], [-0.56, F + 0.24, 0.62], [0, 0.3, 0], 0.015);
  b.cyl(k.steel, 0.045, 0.045, 0.3, [-0.68, F + 0.17, 0.32]);
  b.cyl(k.black, 0.048, 0.048, 0.06, [-0.68, F + 0.35, 0.32]);
}

/** A joystick above its boot at p: shaft and contoured grip with buttons (s: -1 left, 1 right). */
function joystick(b: Builder, k: Kit, s: number, p: Vector3): void {
  const { x: jx, z: jz } = p;
  b.cyl(k.chrome, 0.011, 0.011, 0.06, [jx, F + 0.72, jz]);
  b.add(k.plastic, new CapsuleGeometry(0.03, 0.075, 4, 12), xf([jx + s * 0.005, F + 0.79, jz - 0.005], [-0.12, 0, -s * 0.12]));
  b.cyl(s < 0 ? k.amber : k.red, 0.009, 0.009, 0.012, [jx - s * 0.012, F + 0.84, jz - 0.015], [-0.4, 0, 0]);
  b.cyl(k.black, 0.007, 0.007, 0.01, [jx + s * 0.012, F + 0.842, jz - 0.012], [-0.4, 0, 0]);
  b.box(k.black, [0.012, 0.03, 0.03], [jx + s * 0.028, F + 0.8, jz - 0.012]);
}

/** Main frame, fenders, platform, fuel tank, rails, ladder and steps; small parts (bolts, latches, gauges) into d. */
function body(b: Builder, d: Builder, k: Kit): void {
  const FY = FENDER_Y;
  // Main frame, its belly GROUND_CLEARANCE over the ground; the cab's base up to the cab floor.
  b.box(k.darkSteel, [1.84, 1.3 - GROUND_CLEARANCE, 4.3], [0, (1.3 + GROUND_CLEARANCE) / 2, -0.4]);
  b.box(k.yellow, [1.8, F - 1.29, 2.02], [0, (F + 1.29) / 2, -0.02]);
  // Fuel tank across the back: filler neck and cap on top, a sight gauge and the drain on the back, its straps bolted down.
  b.box(k.yellow, [1.84, 0.84, 0.98], [0, 1.72, 1.46], [0, 0, 0], 0.06);
  b.cyl(k.darkSteel, 0.065, 0.065, 0.1, [-0.55, 2.19, 1.55], [0, 0, 0], 14);
  b.cyl(k.black, 0.085, 0.085, 0.05, [-0.55, 2.26, 1.55], [0, 0, 0], 16);
  // (the sight gauge clear of the right rear light's reflector plate, x 0.35..0.85)
  b.box(k.black, [0.06, 0.4, 0.02], [0.2, 1.72, 1.96]);
  d.box(k.darkGlass, [0.03, 0.34, 0.01], [0.2, 1.72, 1.972]);
  d.cyl(k.darkSteel, 0.03, 0.03, 0.05, [-0.3, 1.32, 1.93], [Math.PI / 2, 0, 0], 8);
  for (const x of [-0.9, 0.9]) for (const z of [1.08, 1.84]) d.bolt(k.darkSteel, [x, 1.31, z], [0, 1, 0], 0.035);
  for (const x of [-0.6, 0.6]) {
    b.box(k.darkSteel, [0.08, 0.012, 1.0], [x, 2.145, 1.46]);
  }
  b.box(k.darkSteel, [1.3, 0.8, 0.4], [0, 0.95, 2.05]);
  for (const s of [-1, 1]) {
    // Fender / walkway over the track, its nose bent down in front, its outer lip.
    b.box(k.tread, [0.78, 0.05, 4.2], [s * 1.31, FY, -0.16]);
    b.box(k.yellow, [0.78, 0.05, 0.62], [s * 1.31, FY - 0.17, -2.52], [-0.5, 0, 0]);
    b.box(k.yellow, [0.05, 0.14, 4.2], [s * 1.7, FY - 0.04, -0.16]);
    for (let z = -2.0; z <= 1.8; z += 0.475) d.bolt(k.darkSteel, [s * 1.725, FY - 0.07, z], [s, 0, 0], 0.028);
    // Handrail along the rear half: posts on foot plates, top and knee rails.
    for (const z of [-0.2, 0.85, 1.85]) {
      b.rod(k.yellow, [s * 1.62, FY + 0.02, z], [s * 1.62, 2.35, z], 0.022, 8);
      d.box(k.yellow, [0.1, 0.012, 0.1], [s * 1.62, FY + 0.03, z]);
      for (const dz of [-0.035, 0.035]) d.bolt(k.darkSteel, [s * 1.62 - 0.035, FY + 0.035, z + dz], [0, 1, 0], 0.02);
    }
    b.rod(k.yellow, [s * 1.62, 2.35, -0.2], [s * 1.62, 2.35, 1.85], 0.022, 8);
    b.rod(k.yellow, [s * 1.62, 1.9, -0.2], [s * 1.62, 1.9, 1.85], 0.018, 8);
    // Rear lights in their guards.
    b.box(k.black, [0.16, 0.12, 0.08], [s * 0.6, 1.9, 1.98]);
    b.box(k.dozerLamp, [0.13, 0.09, 0.01], [s * 0.6, 1.9, 2.025]);
    d.box(k.darkSteel, [0.2, 0.02, 0.1], [s * 0.6, 1.98, 2.0]);
    // Under each, a plate with red-and-white reflective tape.
    b.box(k.darkSteel, [0.5, 0.12, 0.03], [s * 0.6, 1.78, 1.995]);
    b.box(k.reflector, [0.46, 0.07, 0.006], [s * 0.6, 1.78, 2.013]);
    // Work light on the front of each fender, aimed ahead along the track.
    b.box(k.darkSteel, [0.05, 0.22, 0.05], [s * 1.55, FY + 0.12, -2.0]);
    b.box(k.black, [0.2, 0.15, 0.12], [s * 1.55, FY + 0.28, -2.02], [0, 0, 0], 0.015);
    b.box(k.dozerLamp, [0.17, 0.12, 0.01], [s * 1.55, FY + 0.28, -2.085]);
  }
  // Toolbox on the left fender, ahead of the cab: lid seam, hinges, a latch.
  b.box(k.yellow, [0.42, 0.3, 0.55], [-1.3, FY + 0.175, -1.65], [0, 0, 0], 0.02);
  d.box(k.black, [0.43, 0.008, 0.56], [-1.3, FY + 0.27, -1.65]);
  d.box(k.darkSteel, [0.06, 0.05, 0.03], [-1.3, FY + 0.24, -1.94]);
  for (const z of [-1.8, -1.5]) d.cyl(k.darkSteel, 0.012, 0.012, 0.07, [-1.085, FY + 0.27, z], [Math.PI / 2, 0, 0], 8);
  // Ladder up the left side behind the track: two stringers, three treads, and a grab handle on the fender's corner.
  const LX = -1.84;
  for (const dx of [-0.17, 0.17]) b.beam(k.darkSteel, [LX + dx, 0.32, 1.95], [LX + dx, FY - 0.02, 1.84], 0.02, 0.08);
  for (const y of [0.42, 0.78, 1.12]) {
    b.box(k.tread, [0.32, 0.03, 0.2], [LX, y, 1.9]);
    b.box(k.darkSteel, [0.32, 0.06, 0.012], [LX, y - 0.035, 2.0]);
  }
  b.rod(k.yellow, [-1.66, FY + 0.03, 2.12], [-1.66, 2.15, 2.12], 0.02, 8);
  b.rod(k.yellow, [-1.66, 2.15, 2.12], [-1.66, 2.15, 1.86], 0.02, 8);
  // From the walkway up to the cab door: a step on the cab's base, a grab rail beside it.
  b.box(k.tread, [0.3, 0.03, 0.34], [-1.06, (FY + F) / 2, 0.62]);
  b.box(k.darkSteel, [0.03, 0.12, 0.34], [-0.92, (FY + F) / 2 - 0.05, 0.62]);
  b.rod(k.yellow, [-1.22, FY + 0.03, 0.95], [-1.22, F + 0.2, 0.95], 0.02, 8);
}

/** Engine hood with louvres, radiator guard, stack, precleaner and lift cylinders; small parts into d. */
function hood(b: Builder, d: Builder, k: Kit): void {
  const top = hoodTop;
  b.add(
    k.yellow,
    prismX(
      [
        [-0.95, 1.3],
        [-0.95, 2.95],
        [HOOD_FRONT, 2.73],
        [HOOD_FRONT - 0.17, 2.55],
        [HOOD_FRONT - 0.17, 1.3],
      ],
      -0.78,
      0.78,
      0.035,
    ),
  );
  for (const s of [-1, 1]) {
    b.box(k.grille, [0.012, 0.75, 1.6], [s * 0.787, 2.12, -2.3]);
    b.box(k.yellow, [0.03, 0.06, 1.7], [s * 0.79, 2.53, -2.3]);
    b.box(k.yellow, [0.03, 0.06, 1.7], [s * 0.79, 1.64, -2.3]);
    // The side doors: split in two, each on two hinges with a latch.
    b.box(k.yellow, [0.03, 0.89, 0.04], [s * 0.79, 2.085, -2.3]);
    for (const z of [-1.62, -2.98]) for (const y of [1.8, 2.4]) d.cyl(k.darkSteel, 0.018, 0.018, 0.09, [s * 0.805, y, z], [0, 0, 0], 8);
    for (const z of [-2.2, -2.4]) d.box(k.black, [0.025, 0.1, 0.04], [s * 0.81, 2.1, z]);
  }
  // Hood seams and lifting eyes.
  b.box(k.black, [1.5, 0.006, 0.012], [0, top(-2.0) + 0.006, -2.0], [Math.atan2(0.22, -0.96 - HOOD_FRONT), 0, 0]);
  for (const z of [-1.5, -3.0]) b.add(k.darkSteel, new CylinderGeometry(0.05, 0.05, 0.02, 12, 1, true), xf([0.55, top(z) + 0.04, z], [0, 0, Math.PI / 2]));
  // Radiator guard and front frame.
  const gz = HOOD_FRONT - 0.2;
  b.box(k.grille, [1.42, 1.12, 0.05], [0, 1.95, gz]);
  b.box(k.yellow, [1.56, 0.08, 0.08], [0, 2.55, gz]);
  b.box(k.darkSteel, [1.6, 0.55, 0.45], [0, 0.98, gz - 0.05]);
  // The guard's frame and louvres (angled down, so rocks thrown up at it glance off), hinged at the top.
  for (const x of [-0.74, 0, 0.74]) b.box(k.yellow, [0.06, 1.16, 0.08], [x, 1.95, gz - 0.02]);
  b.box(k.yellow, [1.56, 0.07, 0.08], [0, 1.39, gz - 0.02]);
  for (let y = 1.5; y <= 2.45; y += 0.105) b.box(k.yellow, [1.42, 0.012, 0.07], [0, y, gz - 0.03], [0.6, 0, 0]);
  for (const x of [-0.5, 0.5]) d.cyl(k.darkSteel, 0.025, 0.025, 0.16, [x, 2.55, gz - 0.06], [0, 0, Math.PI / 2], 10);
  for (const x of [-0.74, 0.74]) for (const y of [1.55, 1.95, 2.35]) d.bolt(k.darkSteel, [x, y, gz - 0.06], [0, 0, -1], 0.03);
  // Front pull hook under the guard.
  b.box(k.darkSteel, [0.12, 0.2, 0.18], [0, 0.82, gz - 0.33], [0, 0, 0], 0.03);
  for (const s of [-1, 1]) {
    b.box(k.black, [0.16, 0.12, 0.1], [s * 0.6, 2.66, gz + 0.1], [0, 0, 0], 0.01);
    b.box(k.dozerLamp, [0.13, 0.09, 0.01], [s * 0.6, 2.66, gz + 0.04]);
  }
  // Exhaust: muffler on the hood, stack (the rain cap is animated separately).
  b.box(k.darkSteel, [0.3, 0.12, 0.55], [STACK_X, top(STACK_Z) + 0.06, STACK_Z], [0, 0, 0], 0.03);
  b.cyl(k.black, 0.085, 0.085, STACK_LEN, [STACK_X, top(STACK_Z) + STACK_LEN / 2, STACK_Z], [0, 0, 0], 16, true);
  b.cyl(k.rust, 0.088, 0.088, 0.22, [STACK_X, STACK_TOP - 0.11, STACK_Z], [0, 0, 0], 16, true);
  b.cyl(k.darkSteel, 0.1, 0.1, 0.06, [STACK_X, STACK_TOP - 0.3, STACK_Z], [0, 0, 0], 16, true);
  // A perforated heat shield round the stack's lower part, held by two clamps; the muffler's straps.
  b.cyl(k.grille, 0.12, 0.12, 0.6, [STACK_X, top(STACK_Z) + 0.45, STACK_Z], [0, 0, 0], 18, true);
  for (const y of [0.17, 0.73]) d.cyl(k.steel, 0.125, 0.125, 0.03, [STACK_X, top(STACK_Z) + y, STACK_Z], [0, 0, 0], 18, true);
  for (const z of [-0.18, 0.18]) d.box(k.steel, [0.32, 0.02, 0.04], [STACK_X, top(STACK_Z) + 0.125, STACK_Z + z]);
  // Precleaner: pipe, bowl, cap.
  b.cyl(k.black, 0.075, 0.075, 0.5, [PRE_X, top(PRE_Z) + 0.25, PRE_Z]);
  b.cyl(k.black, 0.165, 0.14, 0.22, [PRE_X, top(PRE_Z) + 0.6, PRE_Z], [0, 0, 0], 20);
  b.cyl(k.black, 0.18, 0.18, 0.04, [PRE_X, top(PRE_Z) + 0.73, PRE_Z], [0, 0, 0], 20);
  b.add(k.black, new SphereGeometry(0.165, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), xf([PRE_X, top(PRE_Z) + 0.75, PRE_Z], [0, 0, 0], [1, 0.4, 1]));
  // Lift cylinder mounts on the hood sides (the cylinders move with the blade) and their hoses.
  for (const s of [-1, 1]) {
    // A trunnion bracket high on the hood side, over the side doors: the cylinder swings on it.
    b.box(k.darkSteel, [0.1, 0.3, 0.34], [s * 0.83, 2.65, -2.15], [0, 0, 0], 0.02);
    b.cyl(k.chrome, 0.05, 0.05, 0.2, [s * 0.9, 2.65, -2.15], [0, 0, Math.PI / 2], 10);
    // Two hoses each: out of the hood side through a bulkhead, looping forward to the cylinder's head end.
    for (const [dy, dz] of [[0, 0], [-0.07, 0.06]]) {
      b.hose(k.hose, k.steel, [[s * 0.8, 2.44 + dy, -1.95 + dz], [s * 0.9, 2.5 + dy, -2.05 + dz], [s * 0.99, 2.55 + dy, -2.25 + dz], [s * 1.0, 2.52 + dy, -2.4]], 0.02);
    }
    d.box(k.darkSteel, [0.03, 0.12, 0.12], [s * 0.79, 2.42, -1.95]);
  }
}

/*
 * The blade: a mining semi-U blade. In side view the moldboard is a deep C (an
 * arc of 1.4 m radius, the top lip curling forward over the load); in plan it
 * is straight across the middle with a wing at each end angled 25° forward,
 * so the load rolls in toward the middle instead of spilling off the ends.
 * Along the bottom, a bolted cutting edge in three pieces and an end bit on
 * each wing; behind, a back plate stiffened by box beams and ribs; at each end,
 * an end plate square to the direction of travel. The face is scoured to bare
 * steel where the soil slides up it, painted above.
 *
 * Profile points are (f, y): f is how far forward (f = -z), y up. The middle
 * runs at z = -f; a wing runs from its mitred joint with the middle toward the
 * end plate at x = ±BLADE_HALF_W, along t = (±cos 25°, -sin 25°).
 */
const WING_X = 1.72;
const WING_A = (25 * Math.PI) / 180;
/** Reference line of the joint: profile points at this f sit exactly at x = ±WING_X. */
const WING_F0 = 5.0;
/** Arc of the moldboard face. */
const ARC = { f: 6.25, y: 1.135, r: 1.401 };
/** Back plate (f) and the depth of the box beams behind it. */
const BACK_F = 4.62;
const BEAM_F = 4.4;

type P2 = [f: number, y: number];

/** The face, cutting edge to top lip. */
function faceProfile(): P2[] {
  const pts: P2[] = [[-EDGE_Z_D, EDGE_Y]];
  const a0 = Math.atan2(0.3 - ARC.y, 5.125 - ARC.f);
  const a1 = Math.atan2(1.97 - ARC.y, 5.125 - ARC.f);
  // a0 is just past -180° (below), a1 just short of 180° (above): go the short way round through 180°.
  const from = a0 < 0 ? a0 + 2 * Math.PI : a0;
  for (let i = 0; i <= 16; i++) {
    const a = from + ((a1 - from) * i) / 16;
    pts.push([ARC.f + ARC.r * Math.cos(a), ARC.y + ARC.r * Math.sin(a)]);
  }
  pts.push([5.165, 2.0]);
  return pts;
}

/** Where a profile point (f) sits in plan (x, z) on a column: the middle at x, or the joint (side ±1), or the end plate. */
type Column = (f: number) => [number, number];
const middleCol = (x: number): Column => (f) => [x, -f];
const jointCol = (side: number): Column => (f) => [side * (WING_X - Math.tan(WING_A / 2) * (f - WING_F0)), -f];
/** Along the wing from the joint to x = ±xEnd. */
const wingCol = (side: number, xEnd: number): Column => (f) => {
  const [jx, jz] = jointCol(side)(f);
  const lam = (xEnd - side * jx) / Math.cos(WING_A);
  return [side * xEnd, jz - lam * Math.sin(WING_A)];
};
/** Plan normal (forward) of the middle and of a wing. */
const middleN: [number, number] = [0, -1];
const wingN = (side: number): [number, number] => [-side * Math.sin(WING_A), -Math.cos(WING_A)];

/**
 * A surface swept between two columns from a profile listed anticlockwise in
 * (f, y) (so its outside is to the right of the direction of travel along
 * it). Smooth: normals averaged along the profile (the curved face); else flat
 * facets. `closed` joins the last point back to the first.
 */
function sweepCols(pts: P2[], a: Column, b: Column, n: [number, number], smooth: boolean, closed = false): BufferGeometry {
  const segs = closed ? pts.length : pts.length - 1;
  const seg2 = (i: number): [number, number] => {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const df = q[0] - p[0];
    const dy = q[1] - p[1];
    const l = Math.hypot(df, dy) || 1;
    return [dy / l, -df / l];
  };
  const to3 = (n2: [number, number]): Vector3 => new Vector3(n2[0] * n[0], n2[1], n2[0] * n[1]).normalize();
  const vNormal = (i: number, seg: number): Vector3 => {
    if (!smooth) return to3(seg2(seg));
    const prev = i > 0 || closed ? seg2((i - 1 + segs) % segs) : null;
    const next = i < pts.length - 1 || closed ? seg2(i % segs) : null;
    const m: [number, number] = [(prev?.[0] ?? 0) + (next?.[0] ?? 0), (prev?.[1] ?? 0) + (next?.[1] ?? 0)];
    return to3(m);
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const P = (col: Column, i: number): Vector3 => {
    const [x, z] = col(pts[i % pts.length][0]);
    return new Vector3(x, pts[i % pts.length][1], z);
  };
  for (let i = 0; i < segs; i++) {
    const j = i + 1;
    const a0 = P(a, i);
    const a1 = P(a, j);
    const b0 = P(b, i);
    const b1 = P(b, j);
    const n0 = vNormal(i, i);
    const n1 = vNormal(j % pts.length, i);
    // Wind each triangle to face its normal.
    const tri = (p: Vector3, q: Vector3, r: Vector3, np: Vector3, nq: Vector3, nr: Vector3) => {
      const face = new Vector3().subVectors(q, p).cross(new Vector3().subVectors(r, p));
      const avg = new Vector3().add(np).add(nq).add(nr);
      const list: Array<[Vector3, Vector3]> = face.dot(avg) >= 0 ? [[p, np], [q, nq], [r, nr]] : [[p, np], [r, nr], [q, nq]];
      for (const [v, nn] of list) {
        pos.push(v.x, v.y, v.z);
        nor.push(nn.x, nn.y, nn.z);
      }
    };
    tri(a0, b0, b1, n0, n0, n1);
    tri(a0, b1, a1, n0, n1, n1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  return g;
}

/** Sweep a profile across the whole blade: left wing, middle, right wing. */
function sweepBlade(b: Builder, mat: Material, pts: P2[], smooth: boolean, closed = false, xEnd = BLADE_HALF_W): void {
  b.add(mat, sweepCols(pts, wingCol(-1, xEnd), jointCol(-1), wingN(-1), smooth, closed));
  b.add(mat, sweepCols(pts, jointCol(-1), jointCol(1), middleN, smooth, closed));
  b.add(mat, sweepCols(pts, jointCol(1), wingCol(1, xEnd), wingN(1), smooth, closed));
}

function blade(b: Builder, k: Kit): void {
  const face = faceProfile();
  // Cutting edge (bottom of the face), the scoured lower face, the painted upper face and the lip.
  const split = face.findIndex(([, y]) => y > 1.2);
  const edgeTop = 1;
  // Cutting edge: three bolted pieces across the middle, an end bit on each wing.
  const edge = face.slice(0, edgeTop + 1);
  for (const [x0, x1] of [
    [-1, -0.575],
    [-0.575, 0.575],
    [0.575, 1],
  ] as const) {
    const a: Column = x0 === -1 ? jointCol(-1) : middleCol(x0);
    const c: Column = x1 === 1 ? jointCol(1) : middleCol(x1);
    b.add(k.wornSteel, sweepCols(edge, a, c, middleN, false));
  }
  for (const s of [-1, 1]) {
    b.add(k.darkSteel, s < 0 ? sweepCols(edge, wingCol(-1, BLADE_HALF_W), jointCol(-1), wingN(-1), false) : sweepCols(edge, jointCol(1), wingCol(1, BLADE_HALF_W), wingN(1), false));
  }
  sweepBladeFace(b, k.bladeSteel, face.slice(edgeTop, split + 1));
  sweepBladeFace(b, k.yellow, face.slice(split));
  // Top, back plate and bottom: the box section closed behind the face.
  const top = face[face.length - 1];
  sweepBlade(b, k.yellow, [top, [4.7, 1.975], [BACK_F, 1.9]], false);
  sweepBlade(b, k.yellow, [[BACK_F, 1.9], [BACK_F, 0.38]], false);
  sweepBlade(b, k.darkSteel, [[BACK_F, 0.38], [5.29, EDGE_Y]], false);
  // Box beams across the back, top and bottom.
  for (const [y0, y1] of [
    [1.62, 1.9],
    [0.38, 0.64],
  ]) {
    sweepBlade(b, k.yellow, [[BEAM_F, y0], [BACK_F, y0], [BACK_F, y1], [BEAM_F, y1]], false, true, BLADE_HALF_W - 0.02);
  }
  // Ribs between the beams: across the middle, and one on each wing.
  for (const x of [-1.15, -0.55, 0, 0.55, 1.15]) b.box(k.yellow, [0.05, 0.98, BACK_F - BEAM_F], [x, 1.13, -(BACK_F + BEAM_F) / 2]);
  for (const s of [-1, 1]) {
    const [x, z] = wingCol(s, WING_X + 0.4)((BACK_F + BEAM_F) / 2);
    b.box(k.yellow, [0.05, 0.98, BACK_F - BEAM_F], [x, 1.13, z], [0, s * WING_A, 0]);
  }
  // End plates, square to the travel, a little deeper than the blade.
  const tipProfile = (s: number): Array<[number, number]> => {
    const col = wingCol(s, BLADE_HALF_W);
    const pts: Array<[number, number]> = [];
    for (const [f, y] of face) pts.push([col(f)[1], y]);
    pts.push([col(4.66)[1], 2.02]);
    pts.push([col(4.5)[1] + 0.05, 1.9]);
    pts.push([col(4.5)[1] + 0.05, 0.45]);
    pts.push([col(5.0)[1], EDGE_Y + 0.02]);
    // prismX wants (z, y) anticlockwise seen from +x: reverse for the left plate's outward face.
    return pts;
  };
  for (const s of [-1, 1]) {
    const pts = tipProfile(s);
    const x0 = s < 0 ? -BLADE_HALF_W - 0.06 : BLADE_HALF_W;
    b.add(k.yellow, prismX(pts, x0, x0 + 0.06, 0.012));
  }
  // Plow bolts along the cutting edge pieces.
  const bf = -EDGE_Z_D - (0.17 - EDGE_Y) * 0.75;
  for (let x = -1.5; x <= 1.51; x += 0.375) {
    b.box(k.darkSteel, [0.055, 0.055, 0.03], [x, 0.17, -bf - 0.01], [Math.asin(0.6), 0, 0]);
  }
  // Brackets: push arms (low, at the ends), lift cylinders and the tilt cylinder / brace (high).
  for (const s of [-1, 1]) {
    b.box(k.darkSteel, [0.34, 0.36, 0.34], [s * 1.86, 0.5, -4.3], [0, 0, 0], 0.03);
    // The push arm's ball socket cap, bolted on top.
    b.cyl(k.darkSteel, 0.13, 0.13, 0.04, [s * 1.86, 0.7, -4.25], [0, 0, 0], 18);
    b.boltRing(k.steel, [s * 1.86, 0.72, -4.25], 'y', 1, 0.095, 6, 0.026);
    for (const dx of [-0.12, 0.12]) b.box(k.yellow, [0.05, 0.36, 0.3], [s * 0.95 + dx, 1.66, -4.28]);
    for (const dx of [-0.1, 0.1]) b.box(k.yellow, [0.05, 0.3, 0.28], [s * 1.62 + dx, 1.78, -4.28]);
  }
}

/** The face pieces: swept smooth (a curved face). */
function sweepBladeFace(b: Builder, mat: Material, pts: P2[]): void {
  sweepBlade(b, mat, pts, true);
}

/** Push arms: heavy box sections from the blade's lower corners back to their trunnions outside the tracks. */
function bladeArms(b: Builder, k: Kit): void {
  for (const s of [-1, 1]) {
    b.beam(k.yellow, [s * 1.86, 0.52, -4.2 + BLADE_BACK], [s * 1.86, 0.6, -0.72], 0.3, 0.46, 0.03);
    // Trunnion boss on the arm and the ball it sits on.
    b.cyl(k.darkSteel, 0.24, 0.24, 0.34, [s * 1.86, 0.6, -0.55], [0, 0, Math.PI / 2], 20);
    b.cyl(k.steel, 0.12, 0.12, 0.4, [s * 1.86, 0.6, -0.55], [0, 0, Math.PI / 2], 14);
    // Bracket for the tilt cylinder (right) / tilt brace (left) on top of the arm.
    for (const dx of [-0.1, 0.1]) b.box(k.yellow, [0.05, 0.26, 0.34], [s * 1.86 + dx, 0.9, -2.9]);
    // Trunnion cap, bolted.
    b.cyl(k.darkSteel, 0.17, 0.17, 0.04, [s * 2.05, 0.6, -0.55], [0, 0, Math.PI / 2], 20);
    b.boltRing(k.steel, [s * 2.07, 0.6, -0.55], 'x', s, 0.12, 8, 0.028);
    // Pin keepers on the tilt brackets.
    for (const dx of [-0.13, 0.13]) b.bolt(k.steel, [s * 1.86 + dx, 0.95, -2.9], [Math.sign(dx), 0, 0], 0.03);
    // The tilt cylinder's two hoses along the right arm, in clamps, curling up to its barrel.
    if (s > 0) {
      for (const dx of [0, 0.06]) b.hose(k.hose, k.steel, [[1.69 + dx, 0.84, -0.95], [1.7 + dx, 0.86, -1.6], [1.71 + dx, 0.87, -2.3], [1.74 + dx, 0.95, -2.62], [1.8 + dx, 1.06, -2.78]], 0.022);
      for (const z of [-1.3, -1.9, -2.4]) b.box(k.darkSteel, [0.14, 0.05, 0.05], [1.72, 0.885, z]);
    }
  }
}

/** The single-shank ripper's mount on the back of the body. */
function ripperMount(b: Builder, k: Kit): void {
  b.box(k.darkSteel, [1.4, 0.65, 0.3], [0, 1.1, 2.3]);
  // Hoses to the two ripper cylinders, out from under the fuel tank.
  for (const s of [-1, 1]) {
    for (const dx of [-0.04, 0.04]) b.hose(k.hose, k.steel, [[s * 0.2 + dx, 1.32, 2.0], [s * 0.24 + dx, 1.5, 2.2], [s * 0.3 + dx, 1.62, 2.3]], 0.018);
  }
}

/** Beam length of the ripper's parallelogram (m), and how far the beams swing down (rad). */
const RIP_BEAM = 0.65;
const RIP_SWING = 0.87;

/**
 * The ripper's moving parts: a parallelogram (two pairs of beams on pins in the
 * mount) carrying the frame and shank, worked by two cylinders. Lowered, the
 * frame drops half a metre and the shank slides down in its pocket, putting
 * the tip about 0.6 m into the ground.
 */
function ripperLinkage(k: Kit, group: Group, struts: Strut[]): (r: number) => void {
  const pins: Object3D[] = [];
  for (const [y, rise] of [
    [0.78, -0.06],
    [1.32, 0.06],
  ]) {
    const pin = new Object3D();
    pin.position.set(0, y, 2.35);
    const bb = new Builder(1.2);
    for (const s of [-1, 1]) bb.beam(k.yellow, [s * 0.5, 0, 0], [s * 0.5, rise, RIP_BEAM], 0.1, 0.18);
    pin.add(bb.build('ripper-beams'));
    group.add(pin);
    pins.push(pin);
  }
  const frame = new Object3D();
  const fb = new Builder(1.2);
  fb.box(k.yellow, [1.3, 0.8, 0.32], [0, 1.05, 3.1], [0, 0, 0], 0.03);
  frame.add(fb.build('ripper-frame'));
  const shank = new Object3D();
  const sb = new Builder(1.2);
  sb.box(k.yellow, [0.14, 1.4, 0.34], [0, 1.0, 3.2], [-0.15, 0, 0], 0.02);
  sb.box(k.wornSteel, [0.12, 0.3, 0.16], [0, 0.3, 3.1], [-0.55, 0, 0], 0.01);
  shank.add(sb.build('ripper-shank'));
  frame.add(shank);
  group.add(frame);
  for (const s of [-1, 1]) {
    const top = new Object3D();
    top.position.set(s * 0.36, 1.55, 2.3);
    group.add(top);
    const pin = new Object3D();
    pin.position.set(s * 0.36, 1.18, 2.98);
    frame.add(pin);
    struts.push(new Strut(k, group, top, pin, 0.07, 0.72, 0.4, `ripper ${s < 0 ? 'L' : 'R'}`));
  }
  return (r: number) => {
    const a = RIP_SWING * r;
    for (const p of pins) p.rotation.x = a;
    frame.position.set(0, -RIP_BEAM * Math.sin(a), -RIP_BEAM * (1 - Math.cos(a)));
    shank.position.y = -0.4 * r;
  };
}

/** Tracks: idler, sprocket, rollers, and a loop of shoes (instanced) that runs round as the belt moves. */
/** Front idler and drive sprocket (dozer frame, m): the track runs on the ground between them. */
const IDLER = { z: -2.26, y: 0.58, r: 0.545 };
const SPROCKET = { z: 1.62, y: 0.62, r: 0.585 };
const TRACK_X = 1.275;
const SHOE_W = 0.71;
/** Shoe plate thickness and the single grouser's height under it (the class's sheet: grouser 93 mm). */
const SHOE_T = 0.06;
const GROUSER_H = 0.093;
/** Link rails: each this wide, this deep (inward from the plate), their middles this far either side of the track's centre line. */
const RAIL_W = 0.09;
const RAIL_H = 0.15;
const RAIL_X = 0.17;
/** Track rollers (z) under the frame, eight a side as on the class's sheet, and the one carrier roller over it. */
const ROLLERS_Z = Array.from({ length: 8 }, (_, i) => -1.6 + (i * 2.55) / 7);
const CARRIERS_Z = [-0.35];
/** The main frame's belly over the ground (m). */
const GROUND_CLEARANCE = 0.72;
/** The back of the machine without the ripper: the rear frame and the sprockets (z, m). */
const REAR_Z = 2.25;
/** The fender / walkway over each track (its middle, y): clear of the grousers on the top run. */
const FENDER_Y = 1.43;

/**
 * The track's loop through the shoes' middles: the bottom run (front to back),
 * round the sprocket, the top run, round the idler; its length, and the shoes
 * on it (as many whole shoes as fit at about the class's 260 mm pitch).
 */
const TRACK = (() => {
  const loop: Array<[number, number]> = [];
  const ri = IDLER.r + SHOE_T / 2;
  const rs = SPROCKET.r + SHOE_T / 2;
  for (let i = 0; i <= 40; i++) loop.push([IDLER.z + ((SPROCKET.z - IDLER.z) * i) / 40, IDLER.y - ri + ((SPROCKET.y - rs - (IDLER.y - ri)) * i) / 40]);
  for (let i = 1; i < 40; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / 40;
    loop.push([SPROCKET.z + Math.cos(a) * rs, SPROCKET.y + Math.sin(a) * rs]);
  }
  for (let i = 0; i <= 40; i++) loop.push([SPROCKET.z + ((IDLER.z - SPROCKET.z) * i) / 40, SPROCKET.y + rs + ((IDLER.y + ri - (SPROCKET.y + rs)) * i) / 40]);
  for (let i = 1; i < 40; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / 40;
    loop.push([IDLER.z + Math.cos(a) * ri, IDLER.y + Math.sin(a) * ri]);
  }
  const seg: number[] = [0];
  for (let i = 1; i <= loop.length; i++) {
    const p = loop[i % loop.length];
    const q = loop[i - 1];
    seg.push(seg[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  const total = seg[seg.length - 1];
  const count = Math.round(total / 0.26);
  return { loop, seg, total, count, pitch: total / count, ri, rs };
})();
/** Height of the top run's shoe middles at z (a straight run from the sprocket's top to the idler's). */
const topRunY = (z: number) => IDLER.y + TRACK.ri + ((z - IDLER.z) / (SPROCKET.z - IDLER.z)) * (SPROCKET.y + TRACK.rs - (IDLER.y + TRACK.ri));

/** The model's sizes, to check against the reference (`reference.ts`). */
export const DOZER_DIMS: DozerDims = {
  cabTop: ROOF + 0.12,
  stackTop: STACK_TOP,
  gauge: 2 * TRACK_X,
  shoe: SHOE_W,
  trackOnGround: SPROCKET.z - IDLER.z,
  groundClearance: GROUND_CLEARANCE,
  bladeWidth: 2 * BLADE_HALF_W,
  bladeHeight: BLADE_TOP,
  lengthWithBlade: REAR_Z - EDGE_Z,
  bladeAhead: -EDGE_Z + IDLER.z - IDLER.r,
  shoePitch: TRACK.pitch,
  grouserHeight: GROUSER_H,
};

/** The model's counted parts, to check against the reference (`reference.ts`). */
export const DOZER_PARTS: DozerParts = {
  shoesPerSide: TRACK.count,
  trackRollersPerSide: ROLLERS_Z.length,
  carrierRollersPerSide: CARRIERS_Z.length,
};

/** A wheel turned from a profile of (radius, x) points, its axis along x. */
function latheX(profile: Array<[number, number]>, seg = 24): LatheGeometry {
  const g = new LatheGeometry(
    profile.map(([r, x]) => new Vector2(r, x)),
    seg,
  );
  g.rotateZ(-Math.PI / 2);
  return g;
}

/** Track roller: a tread under each link rail, a flange outside each, the hub out to the frame's bearings. */
const ROLLER_R = 0.13;
const rollerProfile = (): Array<[number, number]> => [
  [0.08, -0.31],
  [0.1, -0.31],
  [0.1, -0.255],
  [0.17, -0.25],
  [0.17, -0.222],
  [ROLLER_R, -0.215],
  [ROLLER_R, -0.125],
  [0.118, -0.12],
  [0.118, 0.12],
  [ROLLER_R, 0.125],
  [ROLLER_R, 0.215],
  [0.17, 0.222],
  [0.17, 0.25],
  [0.1, 0.255],
  [0.1, 0.31],
  [0.08, 0.31],
];
/** Front idler: the rails ride on its two treads, its middle flange runs between them. */
const IDLER_TREAD = IDLER.r + SHOE_T / 2 - SHOE_T / 2 - RAIL_H;
const idlerProfile = (): Array<[number, number]> => [
  [0.16, -0.3],
  [0.22, -0.3],
  [0.22, -0.24],
  [IDLER_TREAD - 0.03, -0.235],
  [IDLER_TREAD, -0.225],
  [IDLER_TREAD, -0.11],
  [IDLER_TREAD + 0.06, -0.09],
  [IDLER_TREAD + 0.06, 0.09],
  [IDLER_TREAD, 0.11],
  [IDLER_TREAD, 0.225],
  [IDLER_TREAD - 0.03, 0.235],
  [0.22, 0.24],
  [0.22, 0.3],
  [0.16, 0.3],
];

function tracks(k: Kit, d: Builder): { objects: Object3D[]; update(beltL: number, beltR: number): void } {
  const out: Object3D[] = [];
  const idler = IDLER;
  const sprocket = SPROCKET;
  const { loop, seg, total, count, pitch, rs } = TRACK;
  /** Point and travel angle at arc length s (any s: it wraps). */
  const at = (s: number, o: { z: number; y: number; a: number }) => {
    s = ((s % total) + total) % total;
    let lo = 0;
    let hi = seg.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (seg[mid] <= s) lo = mid;
      else hi = mid;
    }
    const t = (s - seg[lo]) / (seg[lo + 1] - seg[lo]);
    const p = loop[lo];
    const q = loop[(lo + 1) % loop.length];
    o.z = p[0] + (q[0] - p[0]) * t;
    o.y = p[1] + (q[1] - p[1]) * t;
    o.a = Math.atan2(q[1] - p[1], q[0] - p[0]);
  };
  // Shoe (shoe space: z along the track, -y outward): the plate, its ends turned so neighbours
  // overlap, the single grouser near the leading edge, and four bolt heads beside each rail.
  const shoe = new Builder(1);
  shoe.box(k.wornSteel, [SHOE_W, SHOE_T, pitch - 0.016], [0, 0, 0]);
  shoe.box(k.wornSteel, [SHOE_W, 0.024, 0.05], [0, 0.012, -(pitch / 2) + 0.012], [0.5, 0, 0]);
  shoe.box(k.wornSteel, [SHOE_W - 0.02, GROUSER_H, 0.045], [0, -SHOE_T / 2 - GROUSER_H / 2 + 0.004, 0.045]);
  for (const x of [-RAIL_X - 0.06, -RAIL_X + 0.06, RAIL_X - 0.06, RAIL_X + 0.06]) shoe.bolt(k.wornSteel, [x, -SHOE_T / 2, -0.06], [0, -1, 0], 0.034);
  const shoeGeo = (shoe.build('shoe').children[0] as Mesh).geometry;
  // Link (inward of the plate): a rail over each pair of bolts, the bushing between them at the
  // joint (the sprocket's teeth drive on it), the pins' ends showing outside the rails.
  const link = new Builder(1);
  for (const x of [-RAIL_X, RAIL_X]) link.box(k.darkSteel, [RAIL_W, RAIL_H, pitch - 0.018], [x, 0, 0]);
  link.cyl(k.darkSteel, 0.055, 0.055, 2 * RAIL_X - RAIL_W + 0.01, [0, 0, pitch / 2], [0, 0, Math.PI / 2], 10, true);
  for (const x of [-1, 1]) link.cyl(k.steel, 0.036, 0.036, 0.03, [x * (RAIL_X + RAIL_W / 2 + 0.012), 0, pitch / 2], [0, 0, Math.PI / 2], 6);
  const linkGeo = (link.build('link').children[0] as Mesh).geometry;
  const linkIn = SHOE_T / 2 + RAIL_H / 2;
  const shoes = new InstancedMesh(shoeGeo, k.wornSteel, count * 2);
  const links = new InstancedMesh(linkGeo, k.darkSteel, count * 2);
  shoes.name = 'track-shoes';
  links.name = 'track-links';
  for (const im of [shoes, links]) {
    im.castShadow = im.receiveShadow = true;
    out.push(im);
  }
  // Running gear inside the loop.
  const g = new Builder(1);
  const sprockets: Mesh[] = [];
  const teeth = Math.round((2 * Math.PI * rs) / pitch);
  /** The sprocket of side s (its local x from 0 to 0.22): the bolted rim and the hub's bolt circle on the outside face. */
  const sprocketOf = (s: number) => {
    const sb = new Builder(1);
    sb.add(k.darkSteel, sprocketGeo(sprocket.r - 0.02, 0.22, teeth));
    const face = s > 0 ? 0.22 : 0;
    sb.boltRing(k.darkSteel, [face, 0, 0], 'x', s, 0.39, teeth, 0.035);
    sb.cyl(k.darkSteel, 0.27, 0.27, 0.06, [face + s * 0.02, 0, 0], [0, 0, Math.PI / 2], 24);
    sb.boltRing(k.darkSteel, [face + s * 0.05, 0, 0], 'x', s, 0.2, 12, 0.03);
    return (sb.build('sprocket').children[0] as Mesh).geometry;
  };
  const rollerGeo = latheX(rollerProfile(), 14);
  const idlerGeo = latheX(idlerProfile(), 28);
  for (const s of [-1, 1]) {
    const x = s * TRACK_X;
    // Track frame: the box beam the rollers hang under, its top plate, and a guard along each side of the rollers.
    g.box(k.darkSteel, [0.4, 0.5, 3.5], [x, 0.52, -0.35]);
    g.box(k.yellow, [0.44, 0.06, 3.2], [x, 0.77, -0.35]);
    for (const gx of [-1, 1]) {
      g.box(k.darkSteel, [0.028, 0.2, 2.95], [x + gx * 0.285, 0.34, -0.33]);
      for (let z = -1.7; z <= 1.05; z += 0.55) d.bolt(k.darkSteel, [x + gx * 0.3, 0.39, z], [gx, 0, 0], 0.03);
    }
    // Idler: turned wheel on its yoke, in guides on the frame; the recoil spring's cover and grease-valve hatch behind it.
    g.add(k.darkSteel, idlerGeo, xf([x, idler.y, idler.z]));
    g.cyl(k.steel, 0.12, 0.12, 0.66, [x, idler.y, idler.z], [0, 0, Math.PI / 2], 14);
    for (const gx of [-1, 1]) {
      g.box(k.darkSteel, [0.06, 0.34, 0.62], [x + gx * 0.33, idler.y, idler.z + 0.2]);
      g.box(k.darkSteel, [0.08, 0.05, 0.9], [x + gx * 0.33, idler.y + 0.2, idler.z + 0.55]);
      g.box(k.darkSteel, [0.08, 0.05, 0.9], [x + gx * 0.33, idler.y - 0.2, idler.z + 0.55]);
    }
    g.box(k.darkSteel, [0.03, 0.26, 0.36], [x + s * 0.215, 0.56, -1.35], [0, 0, 0], 0.01);
    for (const [dy, dz] of [[-0.1, -0.15], [0.1, -0.15], [-0.1, 0.15], [0.1, 0.15]]) d.bolt(k.steel, [x + s * 0.23, 0.56 + dy, -1.35 + dz], [s, 0, 0], 0.03);
    // The sprocket on its final drive: the drive's housing inboard, bolted; the sprocket turns with the belt.
    const spr = new Mesh(sprocketOf(s), k.darkSteel);
    spr.name = 'sprocket';
    spr.position.set(x - 0.11, sprocket.y, sprocket.z);
    spr.castShadow = spr.receiveShadow = true;
    sprockets.push(spr);
    out.push(spr);
    const fdx = x - s * 0.29;
    g.cyl(k.darkSteel, 0.46, 0.46, 0.3, [fdx, sprocket.y, sprocket.z], [0, 0, Math.PI / 2], 28);
    g.cyl(k.darkSteel, 0.36, 0.4, 0.08, [x - s * 0.1, sprocket.y, sprocket.z], [0, 0, Math.PI / 2], 24);
    d.boltRing(k.steel, [fdx - s * 0.15, sprocket.y, sprocket.z], 'x', -s, 0.41, 18, 0.032);
    // Rollers: eight track rollers under the frame, on the rails; one carrier roller on a post over it.
    for (const z of ROLLERS_Z) {
      g.add(k.darkSteel, rollerGeo, xf([x, SHOE_T / 2 + RAIL_H + ROLLER_R, z]));
      for (const gx of [-1, 1]) g.box(k.darkSteel, [0.05, 0.12, 0.2], [x + gx * 0.33, SHOE_T / 2 + RAIL_H + ROLLER_R + 0.04, z]);
    }
    for (const z of CARRIERS_Z) {
      const cy = topRunY(z) - SHOE_T / 2 - RAIL_H - 0.1;
      g.cyl(k.darkSteel, 0.1, 0.1, 0.24, [x, cy, z], [0, 0, Math.PI / 2], 16);
      for (const gx of [-1, 1]) g.cyl(k.darkSteel, 0.12, 0.12, 0.025, [x + gx * 0.13, cy, z], [0, 0, Math.PI / 2], 16);
      g.cyl(k.steel, 0.05, 0.05, 0.4, [x - s * 0.05, cy, z], [0, 0, Math.PI / 2], 10);
      g.box(k.darkSteel, [0.12, cy - 0.8, 0.2], [x - s * 0.26, (cy + 0.8) / 2, z]);
    }
  }
  // Equalizer bar: across the front, under the radiator, pinned to the main frame in the middle and to each track frame.
  g.box(k.darkSteel, [2 * TRACK_X - 0.2, 0.26, 0.3], [0, 0.82, -1.62], [0, 0, 0], 0.03);
  g.cyl(k.darkSteel, 0.2, 0.2, 0.36, [0, 0.82, -1.62], [Math.PI / 2, 0, 0], 18);
  d.boltRing(k.steel, [0, 0.82, -1.81], 'z', -1, 0.14, 6, 0.03);
  for (const s of [-1, 1]) g.cyl(k.steel, 0.09, 0.09, 0.36, [s * (TRACK_X - 0.12), 0.82, -1.62], [Math.PI / 2, 0, 0], 12);
  out.push(g.build('running-gear'));

  const m = new Matrix4();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const X = new Vector3(1, 0, 0);
  const p = { z: 0, y: 0, a: 0 };
  const v = new Vector3();
  const update = (beltL: number, beltR: number) => {
    let n = 0;
    for (const [side, belt] of [
      [-1, beltL],
      [1, beltR],
    ]) {
      for (let i = 0; i < count; i++) {
        at(i * pitch + belt, p);
        // Shoe space: z along the track, -y outward; in the (z, y) plane the travel angle is p.a.
        q.setFromAxisAngle(X, -p.a);
        m.compose(v.set(side * TRACK_X, p.y, p.z), q, one);
        shoes.setMatrixAt(n, m);
        const iy = linkIn * Math.cos(p.a);
        const iz = -linkIn * Math.sin(p.a);
        m.compose(v.set(side * TRACK_X, p.y + iy, p.z + iz), q, one);
        links.setMatrixAt(n, m);
        n++;
      }
    }
    shoes.instanceMatrix.needsUpdate = true;
    links.instanceMatrix.needsUpdate = true;
    // The sprocket drives the belt: its rim turns with it.
    sprockets[0].rotation.x = -beltL / rs;
    sprockets[1].rotation.x = -beltR / rs;
  };
  update(0, 0);
  // The shoes only ever move round the same loop: one bounding sphere round it all lets them be culled with the machine.
  shoes.computeBoundingSphere();
  links.computeBoundingSphere();
  return { objects: out, update };
}

/** A toothed sprocket wheel, axis along x. */
function sprocketGeo(r: number, width: number, teeth = 13): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i <= teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const rr = i % 4 === 1 || i % 4 === 2 ? r : r - 0.09;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const g = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // Shape is in the (z, y) plane; extrude along +x.
  g.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 0, -1), new Vector3(0, 1, 0), new Vector3(1, 0, 0)));
  return g;
}

/** The operator monitor: live gauges drawn into a canvas, glowing. */
class CabDisplay {
  readonly material: MeshStandardMaterial;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private rpm = 760;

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

  draw(t: number, st: DozerState): void {
    const g = this.g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    // A live needle wavers a little while the engine runs; stopped, it reads 0.
    const waver = st.rpm > 300 ? Math.sin(t * 0.7) * 6 + (Math.random() - 0.5) * 14 : 0;
    this.rpm = Math.max(0, this.rpm + (st.rpm + waver - this.rpm) * 0.4);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d1a24');
    bg.addColorStop(1, '#05090d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const font = (px: number, w = 600) => `${w} ${px}px system-ui, sans-serif`;
    // Header.
    g.fillStyle = '#16303f';
    g.fillRect(0, 0, W, 44);
    g.fillStyle = '#ffffff';
    g.font = font(24);
    g.textBaseline = 'middle';
    g.fillText('DZ-07', 14, 23);
    g.fillStyle = st.mode === 'PARK' ? '#ffb21a' : '#7fd4ff';
    g.fillText(st.mode, 120, 23);
    g.fillStyle = '#ffffff';
    g.fillText(`${(st.speed * 3.6).toFixed(1)} km/h`, 250, 23);
    const now = new Date();
    g.fillStyle = '#ffffff';
    g.textAlign = 'right';
    g.fillText(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }), W - 14, 23);
    g.textAlign = 'left';
    // RPM arc.
    const cx = 150;
    const cy = 215;
    const R = 110;
    const a0 = Math.PI * 0.75;
    const a1 = Math.PI * 2.25;
    g.lineWidth = 16;
    g.strokeStyle = '#1e3644';
    g.beginPath();
    g.arc(cx, cy, R, a0, a1);
    g.stroke();
    g.strokeStyle = '#ff5040';
    g.beginPath();
    g.arc(cx, cy, R, a0 + (a1 - a0) * 0.86, a1);
    g.stroke();
    const frac = this.rpm / 2400;
    g.strokeStyle = '#ffb21a';
    g.beginPath();
    g.arc(cx, cy, R, a0, a0 + (a1 - a0) * frac);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = font(52, 700);
    g.textAlign = 'center';
    g.fillText(String(Math.round(this.rpm / 5) * 5), cx, cy - 6);
    g.font = font(20);
    g.fillStyle = '#9fb7c4';
    g.fillText('rpm', cx, cy + 34);
    // Gear.
    g.fillStyle = '#ffffff';
    g.font = font(64, 800);
    g.fillText(st.gear, cx, cy + 112);
    g.textAlign = 'left';
    // Bars: fuel, coolant, hydraulic oil, DEF.
    const hot = st.faults.includes('OVERHEAT');
    const hyd = st.faults.includes('HYD FAULT');
    const bars: Array<[string, number, string, string]> = [
      ['FUEL', 0.68, '#3ddc84', '68%'],
      ['COOLANT', hot ? 0.97 : 0.52, hot ? '#ff5040' : '#7fd4ff', hot ? '109°C' : '88°C'],
      ['HYD PRESS', hyd ? 0.03 : 0.74, hyd ? '#ff5040' : '#7fd4ff', hyd ? '4 bar' : '210 bar'],
      ['BLADE LOAD', Math.min(1, st.load / st.loadStall), st.load > st.loadSlow ? '#ff5040' : '#ffb21a', `${st.load.toFixed(1)} / ${st.loadStall.toFixed(0)} m³`],
    ];
    bars.forEach(([label, v, col, val], i) => {
      const y = 70 + i * 56;
      g.fillStyle = '#9fb7c4';
      g.font = font(18);
      g.fillText(label, 310, y);
      g.textAlign = 'right';
      g.fillStyle = '#ffffff';
      g.fillText(val, W - 18, y);
      g.textAlign = 'left';
      g.fillStyle = '#1e3644';
      g.fillRect(310, y + 14, W - 328, 14);
      g.fillStyle = col;
      g.fillRect(310, y + 14, (W - 328) * v, 14);
    });
    // Ground: what the tracks are on, what the blade is cutting; the ripper.
    g.font = font(18);
    g.fillStyle = '#9fb7c4';
    g.fillText('ON', 310, 300);
    g.fillText('CUT', 310, 326);
    g.fillStyle = '#ffffff';
    g.fillText(st.ground, 350, 300);
    g.fillText(st.cutting, 350, 326);
    g.textAlign = 'right';
    g.fillStyle = st.ripper > 0.25 ? '#ffb21a' : '#9fb7c4';
    g.fillText(st.ripper > 0.25 ? `RIPPER ▼ ${Math.round(st.ripper * 60)} cm` : st.ripper > 0.02 ? 'RIPPER …' : 'RIPPER ▲', W - 18, 313);
    g.textAlign = 'left';
    // Blade pitch / tilt readout.
    g.fillStyle = '#16303f';
    g.fillRect(0, H - 48, W, 48);
    g.fillStyle = '#ffffff';
    g.font = font(20);
    const deg = (st.tilt * 180) / Math.PI;
    g.fillText(`BLADE  ${st.lift >= 0 ? '+' : '−'}${Math.abs(st.lift).toFixed(2)} m   tilt ${deg >= 0 ? '' : '−'}${Math.abs(deg).toFixed(1)}°`, 14, H - 24);
    g.textAlign = 'right';
    const fault = st.faults.length > 0;
    g.fillStyle = fault ? (Math.floor(t * 2) % 2 ? '#ff5040' : '#ffd0c8') : '#3ddc84';
    g.fillText(fault ? `▲ ${st.faults.join(' · ')}` : '● ENG OK', W - 14, H - 24);
    g.textAlign = 'left';
    this.tex.needsUpdate = true;
  }
}

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** A dial on the dash cluster: its label, its scale (numbered every `step`) and where the red starts. */
export interface Dial {
  label: string;
  min: number;
  max: number;
  step: number;
  minor: number;
  /** Red from here to the top (temperatures), or below it (fuel). */
  red: number;
  /** Marks instead of numbers (the fuel: E, 1/2, F). */
  marks?: string[];
}

export const TEMP_DIAL = (label: string, max = 120, red = 105): Dial => ({ label, min: 40, max, step: 40, minor: 10, red });
export const FUEL_DIAL: Dial = { label: 'FUEL', min: 0, max: 1, step: 0.5, minor: 0.125, red: 0.1, marks: ['E', '½', 'F'] };
const LAMPS: Array<[string, string]> = [
  ['PARK', '#ff3a2a'],
  ['CHG', '#ff3a2a'],
  ['OIL P', '#ff3a2a'],
  ['TEMP', '#ff3a2a'],
  ['HYD', '#ffb21a'],
  ['FILTER', '#ffb21a'],
];

/**
 * The dash cluster: four dials (scales, numbers, a red zone, a needle) and a row of warning
 * lamps, printed white on black under a glass cover. Backlit: MineScene sets how bright
 * (`userData.backlit`), dim by day, brighter at night, dark with the engine off; the lamps that
 * are on glow. Redrawn only when a needle moves or a lamp changes.
 */
export class Cluster {
  readonly material: MeshPhysicalMaterial;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private key = '';

  constructor(private readonly dials: Dial[]) {
    this.canvas.width = 512;
    this.canvas.height = 176;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.material = new MeshPhysicalMaterial({
      map: this.tex,
      emissive: '#ffffff',
      emissiveMap: this.tex,
      emissiveIntensity: 0.35,
      roughness: 0.8,
      metalness: 0,
      // The cover glass, shaded by the cluster's hood: a faint sheen, not the whole sky.
      clearcoat: 0.2,
      clearcoatRoughness: 0.05,
      envMapIntensity: 0.12,
    });
    this.material.name = 'cluster';
    this.material.userData.backlit = 'dial';
    this.draw(dials.map((d) => d.min), []);
  }

  /** Needles (in each dial's units; the minimum with the engine off) and which lamps are on (by name). */
  draw(values: number[], lit: string[]): void {
    const key = values.map((v, i) => Math.round(((v - this.dials[i].min) / (this.dials[i].max - this.dials[i].min)) * 200)).join(',') + '|' + lit.join(',');
    if (key === this.key) return;
    this.key = key;
    const g = this.g;
    g.fillStyle = '#0a0c0e';
    g.fillRect(0, 0, 512, 176);
    const font = (px: number, w = 700) => `${w} ${px}px system-ui, sans-serif`;
    const a0 = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;
    this.dials.forEach((d, i) => {
      const cx = 64 + i * 128;
      const cy = 66;
      const R = 54;
      const at = (v: number) => a0 + sweep * Math.min(1, Math.max(0, (v - d.min) / (d.max - d.min)));
      // Bezel ring.
      g.strokeStyle = '#2a3036';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, R + 4, 0, Math.PI * 2);
      g.stroke();
      // Red zone.
      g.strokeStyle = '#e0301e';
      g.lineWidth = 6;
      g.beginPath();
      if (d.marks) g.arc(cx, cy, R - 3, at(d.min), at(d.red));
      else g.arc(cx, cy, R - 3, at(d.red), at(d.max));
      g.stroke();
      // Ticks: minor and major.
      g.strokeStyle = '#e8edf0';
      for (let v = d.min, n = 0; v <= d.max + 1e-6; v += d.minor, n++) {
        const major = Math.abs(((v - d.min) / d.step) - Math.round((v - d.min) / d.step)) < 1e-6;
        const a = at(v);
        const r0 = R - (major ? 15 : 9);
        g.lineWidth = major ? 3.5 : 2;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1));
        g.stroke();
      }
      // Numbers (or E, 1/2, F) inside the majors.
      g.fillStyle = '#d6dde2';
      g.font = font(15, 700);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let m = 0;
      for (let v = d.min; v <= d.max + 1e-6; v += d.step, m++) {
        const a = at(v);
        const text = d.marks ? d.marks[m] ?? '' : String(Math.round(v));
        g.fillText(text, cx + Math.cos(a) * (R - 27), cy + Math.sin(a) * (R - 27));
      }
      // Label in the open bottom of the dial.
      g.fillStyle = '#93a6b2';
      g.font = font(12, 700);
      g.fillText(d.label, cx, cy + 47);
      // Needle and hub.
      const a = at(values[i]);
      g.strokeStyle = '#ff7a1a';
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - Math.cos(a) * 8, cy - Math.sin(a) * 8);
      g.lineTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6));
      g.stroke();
      g.lineCap = 'butt';
      g.fillStyle = '#30363b';
      g.beginPath();
      g.arc(cx, cy, 7, 0, Math.PI * 2);
      g.fill();
    });
    // Warning lamps: dark until on.
    LAMPS.forEach(([name, col], i) => {
      const x = 10 + i * 83.5;
      const on = lit.includes(name);
      g.fillStyle = on ? col : '#15191c';
      g.fillRect(x, 140, 76, 28);
      g.fillStyle = on ? '#1a0a04' : '#2c3338';
      g.font = font(14, 800);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(name, x + 38, 155);
    });
    this.tex.needsUpdate = true;
  }
}

export function stickerTexture(): CanvasTexture {
  return canvasTex(128, 200, (g) => {
    g.fillStyle = '#f2c200';
    g.fillRect(0, 0, 128, 200);
    g.fillStyle = '#111';
    g.fillRect(6, 6, 116, 50);
    g.fillStyle = '#f2c200';
    g.font = '800 26px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('WARNING', 64, 40);
    g.fillStyle = '#111';
    g.font = '700 19px system-ui, sans-serif';
    ['FASTEN', 'SEAT', 'BELT', 'BEFORE', 'OPERATING'].forEach((w, i) => g.fillText(w, 64, 84 + i * 24));
  });
}

export function numberTexture(text: string): CanvasTexture {
  return canvasTex(256, 148, (g) => {
    g.fillStyle = '#111111';
    g.font = '900 130px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 80);
  });
}
