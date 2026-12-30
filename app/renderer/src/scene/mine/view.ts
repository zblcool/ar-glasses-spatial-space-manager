import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Plane,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { EYE } from './dozer';
import type { LookControls } from './input';
import { Simplex } from './noise';
import { mineHost } from './host';

/**
 * Where the mine is seen from:
 *  - cab: the operator's seat (seat and field of view adjustable);
 *  - chase: life size, from behind and above the dozer; turn your head to look
 *    round, and in 6DoF walk round it (head movement is magnified);
 *  - table: the mine cut out as a sand table in front of you, to walk round;
 *  - free: in a replay only (the after-action review), a camera flown anywhere, life size.
 * The chase view also has a walking form (a walk-around, walkRound()): standing on the ground beside the
 * machine at eye height, life size, going round it at a chosen distance.
 */
export type ViewMode = 'cab' | 'chase' | 'table' | 'free';
const MODES: ViewMode[] = ['cab', 'chase', 'table'];
/** The free camera's speed (m/s): to start with, and its range (Z / ⇧Z). */
const FREE_SPEED = 10;
const FREE_SPEEDS = [2, 60] as const;

export interface ViewPrefs {
  mode: ViewMode;
  /** Cab: how much more of the scene than the display's own field of view is drawn (1 = life size). */
  fov: number;
  /** Cab: seat along its rail, 0 = the eye point the cab was built round, 1 = back and up. */
  seat: number;
  /** Chase: distance from the dozer (m) and height above it (degrees). */
  chaseDist: number;
  chaseEl: number;
  /** Table: how many metres of mine to a metre of table, and the table top's height (m, from eye level). */
  tableScale: number;
  tableY: number;
}

const DEFAULTS: ViewPrefs = { mode: 'cab', fov: 1.3, seat: 0.6, chaseDist: 17, chaseEl: 15, tableScale: 110, tableY: -0.55 };
const LIMITS = {
  fov: [1, 2.4],
  seat: [-0.5, 1.2],
  chaseDist: [7, 70],
  chaseEl: [2, 75],
  tableScale: [12, 420],
  tableY: [-1.1, 0.3],
} as const;
const STORE = 'vow.mine.view';
/** One step of the seat rail: back and a little up (dozer frame, m). */
const SEAT_STEP = new Vector3(0, 0.08, 0.32);
/** Chase: aim at this height over the dozer's origin (m), and magnify head movement this much. */
const CHASE_AIM = 2.2;
const CHASE_AMP = 6;
/** Table: half its width and depth, its distance ahead of the start point, and the base board (m, room). */
const TABLE_HX = 0.62;
const TABLE_HZ = 0.42;
const TABLE_Z = 1.3;
const BOARD = 0.035;
const BOARD_LIP = 0.03;
/** The dozer is kept within this share of the table's half extents (the map scrolls past that). */
const KEEP = 0.4;
/** Skirt samples per metre of table edge (room). */
const SKIRT_PER_M = 60;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Walking round: the eye's height over the ground, and the distance kept from the machine (m), as allowed. */
export const WALK_EYE = 1.7;
const WALK_EYE_RANGE = [0.8, 1.9] as const;
const WALK_GAP = 1.5;
const WALK_GAP_RANGE = [0.6, 4] as const;
/** Walking pace round the machine (m/s, J / L). */
const WALK_PACE = 1.4;

/** The machine's footprint, for walking round it (its own frame: half width, front and back z, m). */
export interface WalkFootprint {
  hx: number;
  z0: number;
  z1: number;
}

/** What the view needs of the scene each frame. */
export interface ViewSubject {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Dozer pose (dozer frame to mine frame). */
  matrix: Matrix4;
  /** Ground height as drawn. */
  height(x: number, z: number): number;
}

export class ViewRig {
  readonly prefs: ViewPrefs;
  /** Dozer frame (or rig) to mine frame, this frame. Whatever the mode, the mine camera is this times the eye. */
  readonly cab = new Matrix4();
  /** Mine scene clip planes while on the table (mine frame), else empty. */
  readonly planes: Plane[] = [];
  /** The table's sides and board, drawn without the clip planes. */
  readonly tableScene = new Scene();
  /** Mine metres per metre of the view (the sand table's scale, else 1). */
  scale = 1;
  /** Near and far clip planes for this mode (in the eye's units). */
  near = 0.1;
  far = 12000;
  /** Half size of the area round which the sun's shadows should be sharp (m), and its centre. */
  shadowHalf = 14;
  readonly shadowCentre = new Vector3();
  /** The sun's shadow map: at most so many texels a side, and drawn anew this frame. */
  shadowSize = Infinity;
  shadowDue = true;
  /** Tell the user (throttled while a control is held). */
  onToast: (msg: string) => void = () => {};
  /** The free camera may be chosen (a replay plays), and what flies it this frame (each -1..1). */
  freeOk = false;
  readonly fly = { fwd: 0, side: 0, rise: 0, turn: 0 };
  /** The free camera: where it is, which way it faces (0 = -Z), how fast it flies (m/s). */
  readonly freePos = new Vector3();
  freeYaw = 0;
  private freeSpeed = FREE_SPEED;
  private freeFresh = true;

  /** Chase: smoothed heading, orbit offset from straight behind, aim point, camera lift for the ground. */
  private chaseYaw = 0;
  private chaseAz = 0;
  private readonly aim = new Vector3();
  private lift = 0;
  private chaseFresh = true;
  /** Walking round the machine (a walk-around; the chase view's other form), else null. */
  walking: WalkFootprint | null = null;
  walkGap = WALK_GAP;
  walkEye = WALK_EYE;
  /** Table: the mine point at its centre, how it's turned. */
  private readonly centre = new Vector3();
  private tableYaw = 0;
  private tableFresh = true;

  private readonly sides = [new Plane(), new Plane(), new Plane(), new Plane()];
  private readonly skirt: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly board: Mesh<BoxGeometry, MeshStandardMaterial>;
  private readonly sun: DirectionalLight;
  private readonly skirtPts: number;
  private dirty = false;
  private toastAt = 0;
  private toastMsg = '';

  private readonly m = new Matrix4();
  private readonly m2 = new Matrix4();
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(sunDir: Vector3) {
    this.prefs = load();

    // The table: earth sides in strata down to a wooden board, lit by the same sun.
    const per = Math.round(2 * (TABLE_HX + TABLE_HZ) * SKIRT_PER_M);
    this.skirtPts = per;
    const pos = new Float32Array((per + 1) * 2 * 3);
    const uv = new Float32Array((per + 1) * 2 * 2);
    const nor = new Float32Array((per + 1) * 2 * 3);
    const idx: number[] = [];
    for (let k = 0; k < per; k++) {
      const a = 2 * k;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('normal', new BufferAttribute(nor, 3));
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.skirt = new Mesh(geo, new MeshStandardMaterial({ map: strata(), roughness: 0.95, metalness: 0 }));
    this.skirt.frustumCulled = false;
    this.skirt.matrixAutoUpdate = false;
    this.board = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: new Color('#3a2a1e'), roughness: 0.55, metalness: 0.05 }));
    this.board.matrixAutoUpdate = false;
    this.board.frustumCulled = false;
    this.sun = new DirectionalLight('#ffe4c2', 3.2);
    this.sun.position.copy(sunDir);
    this.tableScene.add(this.skirt, this.board, this.sun, new HemisphereLight('#c9d6e6', '#5a4a3a', 1.7));
  }

  /** The sand table's sun with the mine's (dusk moves it). */
  sunAt(dir: Vector3): void {
    this.sun.position.copy(dir);
  }

  /**
   * Set from outside (the holo room's table, scene/room/HoloTable.ts): it places the rig each frame
   * instead of the modes here, which count as the sand table while it does; the choices kept stay as they are.
   */
  external: ((rig: ViewRig, head: Vector3, dt: number) => void) | null = null;

  get mode(): ViewMode {
    return this.external ? 'table' : this.prefs.mode;
  }

  /** Field of view widening to draw the mine with. */
  get zoom(): number {
    return this.mode === 'cab' ? this.prefs.fov : 1;
  }

  /** Where the seated eye is (dozer frame): the built eye point moved along the seat rail. */
  seatEye(out: Vector3, base: Vector3 = EYE): Vector3 {
    return out.copy(base).addScaledVector(SEAT_STEP, this.prefs.seat);
  }

  next(): void {
    const p = this.prefs;
    if (this.walking) {
      // Done walking round: U climbs into the cab.
      this.walking = null;
      p.mode = 'cab';
      this.chaseFresh = this.tableFresh = this.freeFresh = true;
      save(p);
      this.onToast('Cab view · Z / ⇧Z field of view · I / K seat forward / back · U: next view');
      return;
    }
    const modes: ViewMode[] = this.freeOk ? [...MODES, 'free'] : MODES;
    p.mode = modes[(modes.indexOf(p.mode) + 1) % modes.length];
    this.chaseFresh = this.tableFresh = this.freeFresh = true;
    // The free camera is the replay's: the views kept for next time are the others.
    if (p.mode !== 'free') save(p);
    this.onToast(
      p.mode === 'cab'
        ? 'Cab view · Z / ⇧Z field of view · I / K seat forward / back · U: next view'
        : p.mode === 'chase'
          ? 'Chase view · Z / ⇧Z distance · I / K height · J / L round · U: next view'
          : p.mode === 'table'
            ? 'Sand table · Z / ⇧Z scale · I / K table height · J / L turn · U: next view'
            : 'Free camera · W A S D fly · Q / E down / up · J / L turn · Z / ⇧Z speed · U: next view',
    );
  }

  /** Leave the free camera (the replay is over): back to the chase view. */
  endFree(): void {
    this.freeOk = false;
    if (this.prefs.mode === 'free') this.set({ mode: 'chase' });
  }

  /**
   * Out of the cab onto the ground beside the machine (its footprint given): standing at eye height,
   * `gap` off it, `az` round from straight behind (rad, + towards its right side, as in the chase view).
   */
  walkRound(fp: WalkFootprint, az = Math.PI, gap = WALK_GAP): void {
    this.prefs.mode = 'chase';
    this.walking = fp;
    this.chaseAz = wrap(az);
    this.walkGap = clamp(gap, WALK_GAP_RANGE[0], WALK_GAP_RANGE[1]);
    this.walkEye = WALK_EYE;
    this.chaseFresh = this.tableFresh = this.freeFresh = true;
    this.onToast('On foot · J / L walk round · Z / ⇧Z further / nearer · I / K stand / crouch · U: into the cab');
  }

  set(p: Partial<ViewPrefs>): void {
    if (p.mode) this.walking = null;
    Object.assign(this.prefs, p);
    this.chaseFresh = this.tableFresh = this.freeFresh = true;
    clampPrefs(this.prefs, this.freeOk);
  }

  /** Held camera controls, once per frame. */
  adjust(c: LookControls, dt: number, now: number): void {
    const p = this.prefs;
    if (c.zoom === 0 && c.up === 0 && c.side === 0) {
      if (this.dirty) {
        this.dirty = false;
        save(p);
        this.say(this.readout(), now, true);
      }
      return;
    }
    this.dirty = true;
    if (p.mode === 'cab') {
      p.fov *= Math.exp(c.zoom * 0.7 * dt);
      p.seat -= c.up * 0.8 * dt;
    } else if (p.mode === 'free') {
      this.freeSpeed = clamp(this.freeSpeed * Math.exp(c.zoom * 0.9 * dt), FREE_SPEEDS[0], FREE_SPEEDS[1]);
      this.freePos.y += c.up * 6 * dt;
      this.freeYaw = wrap(this.freeYaw - c.side * 1.3 * dt);
    } else if (p.mode === 'chase' && this.walking) {
      const f = this.walking;
      this.walkGap = clamp(this.walkGap * Math.exp(c.zoom * 0.9 * dt), WALK_GAP_RANGE[0], WALK_GAP_RANGE[1]);
      this.walkEye = clamp(this.walkEye + c.up * 0.8 * dt, WALK_EYE_RANGE[0], WALK_EYE_RANGE[1]);
      // At a walking pace round its outline (radians per second for about that many metres).
      const r = (f.hx + (f.z1 - f.z0) / 2) / 2 + this.walkGap;
      this.chaseAz = wrap(this.chaseAz + (c.side * WALK_PACE * dt) / r);
    } else if (p.mode === 'chase') {
      p.chaseDist *= Math.exp(c.zoom * 0.9 * dt);
      p.chaseEl += c.up * 30 * dt;
      this.chaseAz = wrap(this.chaseAz + c.side * 1.3 * dt);
    } else {
      p.tableScale *= Math.exp(c.zoom * 1.1 * dt);
      p.tableY += c.up * 0.35 * dt;
      this.tableYaw = wrap(this.tableYaw - c.side * 1.3 * dt);
    }
    clampPrefs(p);
    this.say(this.readout(), now, false);
  }

  private readout(): string {
    const p = this.prefs;
    if (p.mode === 'cab') {
      const cm = Math.round(p.seat * SEAT_STEP.z * 100);
      return `Cab: field of view ×${p.fov.toFixed(2)} · seat ${cm === 0 ? 'as built' : cm > 0 ? `${cm} cm back` : `${-cm} cm forward`}`;
    }
    if (p.mode === 'chase' && this.walking) return `On foot: ${this.walkGap.toFixed(1)} m off the machine · eye ${this.walkEye.toFixed(1)} m · ${Math.round((this.chaseAz * 180) / Math.PI)}° round`;
    if (p.mode === 'chase') return `Chase: ${p.chaseDist.toFixed(0)} m · ${p.chaseEl.toFixed(0)}° up · ${Math.round((this.chaseAz * 180) / Math.PI)}° round`;
    if (p.mode === 'free') return `Free camera: ${this.freeSpeed.toFixed(0)} m/s`;
    return `Sand table: 1:${p.tableScale.toFixed(0)} · ${Math.round(2 * TABLE_HX * p.tableScale)} m across`;
  }

  private say(msg: string, now: number, force: boolean): void {
    if (msg === this.toastMsg && !force) return;
    if (!force && now - this.toastAt < 0.2) return;
    this.toastAt = now;
    this.toastMsg = msg;
    this.onToast(msg);
  }

  /**
   * Place the rig for this frame. `shaken` is the seated eye with the cab's shaking
   * (dozer frame); `head` the viewer's head position (VOW frame).
   */
  update(s: ViewSubject, shaken: Vector3, head: Vector3, dt: number): void {
    const p = this.prefs;
    this.planes.length = 0;
    if (this.external) return this.external(this, head, dt);
    this.scale = p.mode === 'table' ? p.tableScale : 1;
    if (p.mode === 'cab') {
      this.cab.copy(s.matrix).multiply(this.m.makeTranslation(shaken.x, shaken.y, shaken.z));
      this.near = 0.1;
      this.far = 12000;
      this.shadowHalf = 14;
      this.shadowCentre.set(s.x - Math.sin(s.yaw) * 1.5, s.y + 2, s.z - Math.cos(s.yaw) * 1.5);
    } else if (p.mode === 'chase' && this.walking) {
      this.walk(s, this.walking);
    } else if (p.mode === 'chase') {
      this.chase(s, head, dt);
    } else if (p.mode === 'free') {
      this.free(s, dt);
    } else {
      this.table(s, dt);
    }
  }

  private chase(s: ViewSubject, head: Vector3, dt: number): void {
    const p = this.prefs;
    const aim = this.aim;
    if (this.chaseFresh) {
      this.chaseFresh = false;
      this.chaseYaw = s.yaw;
      aim.set(s.x, s.y + CHASE_AIM, s.z);
      this.lift = 0;
    }
    this.chaseYaw += wrap(s.yaw - this.chaseYaw) * (1 - Math.exp(-dt * 2.2));
    const k = 1 - Math.exp(-dt * 10);
    aim.x += (s.x - aim.x) * k;
    aim.z += (s.z - aim.z) * k;
    aim.y += (s.y + CHASE_AIM - aim.y) * (1 - Math.exp(-dt * 4));
    const yaw = this.chaseYaw + this.chaseAz;
    const el = (p.chaseEl * Math.PI) / 180;
    const d = p.chaseDist;
    const bx = Math.sin(yaw) * Math.cos(el) * d;
    const bz = Math.cos(yaw) * Math.cos(el) * d;
    let y = aim.y + Math.sin(el) * d;
    // Keep the line of sight over the ground (benches behind the dozer, the pit wall).
    let need = -Infinity;
    for (const f of [0.35, 0.55, 0.75, 1]) {
      const g = s.height(aim.x + bx * f, aim.z + bz * f) + (f === 1 ? 1.8 : 1.2);
      need = Math.max(need, aim.y + (g - aim.y) / f);
    }
    const want = Math.max(0, need - y);
    this.lift += (want - this.lift) * (1 - Math.exp(-dt * (want > this.lift ? 6 : 1.2)));
    y += this.lift;
    const eye = this.v.set(aim.x + bx, y, aim.z + bz);
    // (lookAt sets the rotation only: clear what the matrix last held, or its translation goes along.)
    this.m.identity().lookAt(eye, aim, this.up);
    this.cab.makeTranslation(eye.x, eye.y, eye.z).multiply(this.m);
    // Walk round it: head movement magnified (the eyes keep their own spacing).
    this.cab.multiply(this.m2.makeTranslation(head.x * (CHASE_AMP - 1), head.y * (CHASE_AMP - 1), head.z * (CHASE_AMP - 1)));
    this.near = 0.1;
    this.far = 12000;
    // Sharp shadows over what's in view round the dozer (in steps, so the box isn't resized every frame).
    this.shadowHalf = Math.max(16, Math.ceil((p.chaseDist * 0.9) / 8) * 8);
    this.shadowCentre.set(s.x, s.y + 2, s.z);
  }

  /**
   * On foot beside the machine: the eye at its height over the ground, `walkGap` outside the footprint
   * (round a squircle about it, so the corners are kept clear too), `chaseAz` round from straight
   * behind; facing in, at the machine's middle. Life size: the head's own movement, not magnified.
   */
  private walk(s: ViewSubject, f: WalkFootprint): void {
    const a = this.chaseAz;
    const cz = (f.z0 + f.z1) / 2;
    const A = f.hx + this.walkGap;
    const B = (f.z1 - f.z0) / 2 + this.walkGap;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    const x = A * Math.sign(sa) * Math.sqrt(Math.abs(sa));
    const z = cz + B * Math.sign(ca) * Math.sqrt(Math.abs(ca));
    const eye = this.v.set(x, 0, z).applyMatrix4(s.matrix);
    eye.y = s.height(eye.x, eye.z) + this.walkEye;
    // Facing the nearest point of the machine's middle (a box inside it), a little below the eye.
    const tx = clamp(x, -f.hx * 0.3, f.hx * 0.3);
    const tz = clamp(z, cz - (f.z1 - f.z0) * 0.3, cz + (f.z1 - f.z0) * 0.3);
    const aim = this.v2.set(tx, 0, tz).applyMatrix4(s.matrix);
    aim.y = eye.y - 0.35 * Math.hypot(aim.x - eye.x, aim.z - eye.z) / 3;
    this.m.identity().lookAt(eye, aim, this.up);
    this.cab.makeTranslation(eye.x, eye.y, eye.z).multiply(this.m);
    this.near = 0.05;
    this.far = 12000;
    this.shadowHalf = 16;
    this.shadowCentre.set(s.x, s.y + 2, s.z);
  }

  /** The free camera: from where the view was, flown with the keys or sticks, kept above the ground. */
  private free(s: ViewSubject, dt: number): void {
    const pos = this.freePos;
    if (this.freeFresh) {
      this.freeFresh = false;
      pos.setFromMatrixPosition(this.cab);
      const back = this.v.setFromMatrixColumn(this.cab, 2);
      this.freeYaw = Math.atan2(back.x, back.z);
    }
    const f = this.fly;
    this.freeYaw = wrap(this.freeYaw - f.turn * 1.4 * dt);
    const sy = Math.sin(this.freeYaw);
    const cy = Math.cos(this.freeYaw);
    const sp = this.freeSpeed * dt;
    // Forward is (-sin, -cos), right (cos, -sin).
    pos.x += (-sy * f.fwd + cy * f.side) * sp;
    pos.z += (-cy * f.fwd - sy * f.side) * sp;
    pos.y += f.rise * 0.6 * sp;
    pos.y = Math.max(pos.y, s.height(pos.x, pos.z) + 1.2);
    this.cab.makeTranslation(pos.x, pos.y, pos.z).multiply(this.m.makeRotationY(this.freeYaw));
    this.near = 0.1;
    this.far = 12000;
    this.shadowHalf = 40;
    this.shadowCentre.set(pos.x - sy * 25, s.height(pos.x - sy * 25, pos.z - cy * 25) + 2, pos.z - cy * 25);
  }

  /**
   * Set the table out: turned so the ground falls away toward you (the benches rise
   * beyond the dozer like seats in a theatre), the dozer toward the far side. On
   * the flat, you see it from behind.
   */
  private orient(s: ViewSubject, sc: number): void {
    const r = TABLE_HZ * sc;
    let best = Infinity;
    let bx = 0;
    let bz = 0;
    let sum = 0;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const h = 0.5 * (s.height(s.x + dx * r * 0.4, s.z + dz * r * 0.4) + s.height(s.x + dx * r * 0.8, s.z + dz * r * 0.8));
      sum += h;
      if (h < best) {
        best = h;
        bx = dx;
        bz = dz;
      }
    }
    const c = this.centre;
    if (sum / 12 - best > 3) {
      this.tableYaw = Math.atan2(bx, bz);
      const off = 0.8 * KEEP * TABLE_HZ * sc;
      c.set(s.x + bx * off, s.y, s.z + bz * off);
    } else {
      this.tableYaw = s.yaw;
      c.set(s.x, s.y, s.z);
    }
  }

  private table(s: ViewSubject, dt: number): void {
    const p = this.prefs;
    const sc = p.tableScale;
    const c = this.centre;
    if (this.tableFresh) {
      this.tableFresh = false;
      this.orient(s, sc);
    }
    // Keep the dozer within the middle of the table: the map scrolls when it gets near the edge.
    const cos = Math.cos(this.tableYaw);
    const sin = Math.sin(this.tableYaw);
    const dx = s.x - c.x;
    const dz = s.z - c.z;
    // Mine offset to table frame (undo the table's turn), in table metres.
    let tx = (cos * dx - sin * dz) / sc;
    let tz = (sin * dx + cos * dz) / sc;
    tx = clamp(tx, -KEEP * TABLE_HX, KEEP * TABLE_HX);
    tz = clamp(tz, -KEEP * TABLE_HZ, KEEP * TABLE_HZ);
    c.x = s.x - (cos * tx + sin * tz) * sc;
    c.z = s.z - (-sin * tx + cos * tz) * sc;
    c.y += (s.y - c.y) * (1 - Math.exp(-dt * 1.5));

    // Room (VOW frame) to mine: centre · turn · scale · (room - table top).
    const ty = p.tableY;
    const cab = this.cab;
    cab.makeTranslation(c.x, c.y, c.z);
    cab.multiply(this.m.makeRotationY(this.tableYaw));
    cab.multiply(this.m.makeScale(sc, sc, sc));
    cab.multiply(this.m.makeTranslation(0, -ty, TABLE_Z));

    // Clip planes: the four sides of the table, made in the room and carried into the mine.
    const normals: [number, number, number, number][] = [
      [1, 0, TABLE_HX, 0],
      [-1, 0, TABLE_HX, 0],
      [0, 1, 0, TABLE_HZ],
      [0, -1, 0, TABLE_HZ],
    ];
    normals.forEach(([nx, nz, ox, oz], i) => {
      // Inside is where n·(p - side) >= 0: the side is at -n·half from the table centre.
      const pl = this.sides[i];
      this.v.set(nx, 0, nz);
      this.v2.set(-nx * ox, ty, -TABLE_Z - nz * oz);
      pl.setFromNormalAndCoplanarPoint(this.v, this.v2).applyMatrix4(cab);
      this.planes.push(pl);
    });

    // The table's earth sides: from the ground as drawn down to the board.
    const pos = this.skirt.geometry.attributes.position as BufferAttribute;
    const nor = this.skirt.geometry.attributes.normal as BufferAttribute;
    const uv = this.skirt.geometry.attributes.uv as BufferAttribute;
    const n = this.skirtPts;
    const perim = 4 * (TABLE_HX + TABLE_HZ);
    let low = Infinity;
    // A hair above the ground, so the earth side always covers the cut edge.
    const over = 0.002 * sc;
    const corner = (k: number, out: Vector3): Vector3 => {
      // Round the table edge, outside on the left (counter-clockwise from above).
      let a = (k / n) * perim;
      const w = 2 * TABLE_HX;
      const h = 2 * TABLE_HZ;
      if (a < w) return out.set(-TABLE_HX + a, 0, TABLE_HZ);
      a -= w;
      if (a < h) return out.set(TABLE_HX, 0, TABLE_HZ - a);
      a -= h;
      if (a < w) return out.set(TABLE_HX - a, 0, -TABLE_HZ);
      a -= w;
      return out.set(-TABLE_HX, 0, -TABLE_HZ + a);
    };
    const pts: Vector3[] = [];
    for (let k = 0; k <= n; k++) {
      const q = corner(k % n, new Vector3());
      // Table frame (centre origin) to mine.
      const mx = c.x + (cos * q.x + sin * q.z) * sc;
      const mz = c.z + (-sin * q.x + cos * q.z) * sc;
      const h = s.height(mx, mz);
      pts.push(q.set(mx, h + over, mz));
      low = Math.min(low, h);
    }
    const base = Math.min(low, c.y) - 0.06 * sc;
    for (let k = 0; k <= n; k++) {
      const q = pts[k];
      pos.setXYZ(2 * k, q.x, q.y, q.z);
      pos.setXYZ(2 * k + 1, q.x, base, q.z);
      const along = (k / n) * perim * sc;
      uv.setXY(2 * k, along / 30, q.y / 36);
      uv.setXY(2 * k + 1, along / 30, base / 36);
    }
    // Normals: outward from each side (flat).
    for (let k = 0; k <= n; k++) {
      const q = pts[Math.min(k, n - 1)];
      const r = pts[Math.min(k + 1, n)];
      let ex = r.x - q.x;
      let ez = r.z - q.z;
      const l = Math.hypot(ex, ez) || 1;
      ex /= l;
      ez /= l;
      nor.setXYZ(2 * k, -ez, 0, ex);
      nor.setXYZ(2 * k + 1, -ez, 0, ex);
    }
    pos.needsUpdate = nor.needsUpdate = uv.needsUpdate = true;
    // The board under it, a little wider than the earth, in the room then carried into the mine.
    const baseRoom = ty + (base - c.y) / sc;
    this.m.makeTranslation(0, baseRoom - BOARD / 2, -TABLE_Z).multiply(this.m2.makeScale(2 * (TABLE_HX + BOARD_LIP), BOARD, 2 * (TABLE_HZ + BOARD_LIP)));
    this.board.matrix.multiplyMatrices(cab, this.m);
    this.board.matrixWorld.copy(this.board.matrix);

    this.near = 0.02;
    this.far = 60;
    this.shadowHalf = Math.max(14, Math.hypot(TABLE_HX, TABLE_HZ) * sc);
    this.shadowCentre.copy(c);
  }
}

function clampPrefs(p: ViewPrefs, free = false): void {
  if (!MODES.includes(p.mode) && !(free && p.mode === 'free')) p.mode = 'cab';
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const v = p[k];
    p[k] = typeof v === 'number' && Number.isFinite(v) ? clamp(v, LIMITS[k][0], LIMITS[k][1]) : DEFAULTS[k];
  }
}

function load(): ViewPrefs {
  const p = { ...DEFAULTS };
  try {
    const s = mineHost.store.get(STORE);
    if (s) Object.assign(p, JSON.parse(s));
  } catch {
    // Keep the defaults.
  }
  clampPrefs(p);
  return p;
}

function save(p: ViewPrefs): void {
  mineHost.store.set(STORE, JSON.stringify(p));
}

/** Earth strata seen in the sand table's sides: bands of ochre, brown and grey rock. */
function strata(): CanvasTexture {
  const H = 256;
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const sx = new Simplex(31);
  const noise2 = (x: number, y: number) => sx.noise(x, y);
  const bands = ['#8a6a4c', '#a2805a', '#6f5a48', '#9b8670', '#7d5c42', '#b09070', '#6a625a', '#8f6d50'];
  let y = 0;
  let i = 0;
  while (y < H) {
    const h = 10 + Math.abs(noise2(i * 1.7, 0.3)) * 40;
    g.fillStyle = bands[i % bands.length];
    g.fillRect(0, y, 64, h);
    y += h;
    i++;
  }
  // Grain: specks and slightly wavy lines.
  const img = g.getImageData(0, 0, 64, H);
  for (let p = 0; p < 64 * H; p++) {
    const x = p % 64;
    const yy = (p / 64) | 0;
    const n = noise2(x / 5, yy / 2) * 18 + (Math.random() - 0.5) * 16;
    for (let ch = 0; ch < 3; ch++) img.data[p * 4 + ch] = clamp(img.data[p * 4 + ch] + n, 0, 255);
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
