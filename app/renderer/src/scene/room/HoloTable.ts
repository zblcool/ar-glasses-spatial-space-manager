import { CanvasTexture, Color, DataTexture, FloatType, type IUniform, LinearMipmapLinearFilter, MathUtils, Matrix4, NearestFilter, type PerspectiveCamera, Plane, type Ray, RedFormat, RepeatWrapping, Vector2, Vector3, Vector4, type WebGLRenderer } from 'three';
import type { Slices } from '../../perf/slices';
import { makeCanvas, UI_FONT } from '../../ui/canvasKit';
import type { MineScene } from '../mine/MineScene';
import { LASER, PZ } from '../mine/terrain';
import type { FleetUnit, PitOps, Trip } from '../mine/traffic';
import type { ViewRig } from '../mine/view';
import type { Detail } from './detail';
import { TABLE } from './HoloRoom';
import { TableLod } from './TableLod';

/**
 * The live mine as a hologram over the room's table: the same simulation the Dozer Cab drives in,
 * drawn small, cut to a disc, in a laser's lines or as it is. This class holds where it floats
 * (turn, tilt, height, scale, the point of the mine at its middle) and places the mine's camera
 * for it (ViewRig.external); RoomPass draws the picture and puts it in the room (HOLO_FRAGMENT).
 *
 * Disc frame: metres of the room, Y out of the disc, its centre the origin; the mine's lowest
 * ground just over 0.
 */

/** The disc's radius (m) and the straight sides it is first cut with. */
export const DISC_R = 1.3;
const SIDES = 16;
/** Samples of the cut ground's height round the edge. */
const EDGE_N = 256;
/** Mine metres to a metre of the room: the whole pit, and the limits. */
const WHOLE = 262;
const SCALES = [14, 340] as const;
const TILTS = [0, 62] as const;
const LIFTS = [0.02, 1.35] as const;
/** Heights are drawn larger the smaller the scale, as on any relief model: this much for the whole pit, true to life close by. */
const RELIEF = 1.45;
/** The ground drawn below the lowest point in view (m of the room). */
const FOOT = 0.05;

/** Machines the picture is told about, to show each in its kind's colour. */
const MAX_UNITS = 20;
/** The boxes of their bodies. */
const MAX_BOXES = 28;
/** How far past a body's box still counts as the machine (m). */
const BODY_MARGIN = 0.7;
/** Each kind's colour (its tag's too), and how far round its middle it reaches (m): an excavator's boom, and the ring round it on the ground. */
export const KINDS: Record<FleetUnit['kind'], { colour: string; reach: number }> = {
  truck: { colour: '#ffae3b', reach: 8 },
  excavator: { colour: '#ff6638', reach: 13 },
  loader: { colour: '#f3ee5e', reach: 9 },
  dozer: { colour: '#7fe0ff', reach: 7 },
  person: { colour: '#c6ff4a', reach: 2.4 },
  pickup: { colour: '#f4f8fa', reach: 5 },
};

export type HoloStyle = 'laser' | 'real';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class HoloTable {
  /** Drawn (the projection is on or going out). */
  on = false;
  /** 0: out; 1: up. It rises from the disc and sinks back. */
  show = 0;
  style: HoloStyle = 'laser';
  readonly roomFromDisc = new Matrix4();
  readonly discFromRoom = new Matrix4();
  readonly uniforms: Record<string, IUniform>;
  readonly units: FleetUnit[] = [];
  unitCount = 0;
  /** The machine kept at the middle, by its id. */
  followed: string | null = null;

  /** Where it is, and where it is going (it eases there). */
  private readonly now = { x: 0, z: PZ, yaw: 0.55, scale: WHOLE * 1.6, tilt: 20, lift: 0.4, y: -80 };
  private readonly want = { x: 0, z: PZ, yaw: 0.55, scale: WHOLE, tilt: 20, lift: 0.72 };
  /** Has someone set its tilt, its height themselves? And since when it was last turned (s). */
  private readonly own = { tilt: false, lift: false };
  private sinceTurned = 9;
  /** Which way the tilt leans: towards the viewer. */
  private lean = 0;
  private wave = 0;
  private mine: MineScene | null = null;
  /** What of the mine is worth drawing at this size. */
  readonly lod = new TableLod();
  /** The sun's shadow map (texels a side), and how many frames each lasts. */
  shadowMap = 2048;
  shadowEvery = 1;
  private frame_ = 0;
  /** The table has moved on since the last picture: choose what to draw anew. */
  private fresh = true;
  private target = 0;
  private t = 0;
  private idle = 0;
  private low = -75;
  private high = 45;
  private lowAt = -1;
  private readonly edge = new Float32Array(EDGE_N);
  private readonly edgeTex: DataTexture;
  private readonly planes: Plane[] = Array.from({ length: SIDES }, () => new Plane());
  private readonly mineFromDisc = new Matrix4();
  readonly discFromMine = new Matrix4();
  private readonly mineFromHead = new Matrix4();
  private readonly headToRoom = new Matrix4();
  /** Cuts off what the scan hasn't come to yet (always there: another number of planes is another set of shaders). */
  private readonly lid = new Plane();
  private scan = 0;
  private readonly colour = new Color();
  private readonly m = new Matrix4();
  private readonly v = new Vector3();
  private readonly w = new Vector3();

  constructor() {
    this.edgeTex = new DataTexture(this.edge, EDGE_N, 1, RedFormat, FloatType);
    this.edgeTex.minFilter = this.edgeTex.magFilter = NearestFilter;
    this.edgeTex.wrapS = RepeatWrapping;
    this.uniforms = {
      tEdge: { value: this.edgeTex },
      uR: { value: DISC_R },
      /** Mine metres of height to a metre over the disc, and the height of the disc itself. */
      uScale: { value: WHOLE },
      uDatum: { value: 0 },
      uShow: { value: 0 },
      uTime: { value: 0 },
      /** The laser look: its strength, its wave's radius (m of the room). */
      uLook: { value: new Vector2(1, 10) },
      /** How high the scan has got (m over the disc): nothing is drawn over it. */
      uScan: { value: 0 },
      uScanning: { value: 0 },
      uRoomFromDisc: { value: this.roomFromDisc },
      /** The middle of the table's top (room). */
      uTable: { value: new Vector3(TABLE.x, TABLE.y, TABLE.z) },
      tBearing: { value: bearingRing() },
      uYaw: { value: 0 },
      /** The machines: where on the disc (x, z), how far they reach, how strongly they are marked on the ground; their colours, and how high the boom begins that reaches out of an excavator's box (over the disc; the others have none). */
      uUnit: { value: Array.from({ length: MAX_UNITS }, () => new Vector4()) },
      uUnitCol: { value: Array.from({ length: MAX_UNITS }, () => new Vector4()) },
      uUnits: { value: 0 },
      /** Their bodies' boxes: middle (x, z) and half sizes; the way they face, the machine's number, the top. */
      uBoxAt: { value: Array.from({ length: MAX_BOXES }, () => new Vector4()) },
      uBoxOf: { value: Array.from({ length: MAX_BOXES }, () => new Vector4()) },
      uBoxes: { value: 0 },
    };
  }

  /** Take the mine up onto the table, or let it go (null). */
  attach(mine: MineScene | null): void {
    if (this.mine && this.mine !== mine) {
      const v = this.mine.view;
      v.external = null;
      v.shadowSize = Infinity;
      v.shadowDue = true;
    }
    this.mine = mine;
    if (mine) mine.view.external = (rig) => this.place(rig);
    else this.release();
  }

  /** Make a mine ready to be shown here, a little a frame, before it is taken up. */
  warm(mine: MineScene, samples: number, slices: Slices): Promise<void> {
    return mine.warmForTable((rig) => this.place(rig), samples, slices);
  }

  setDetail(d: Detail): void {
    this.shadowMap = d.shadowMap;
    this.shadowEvery = d.shadowEvery;
    this.lod.least = d.least;
    this.lod.leastCast = d.least * 2.5;
    this.lod.column = d.column;
  }

  private release(): void {
    LASER.uLaser.value.set(0, 0);
    LASER.uGroundMark.value = 1;
  }

  /** Raise the projection, or let it sink. */
  raise(up: boolean): void {
    this.target = up ? 1 : 0;
    if (up) this.on = true;
  }

  get raised(): boolean {
    return this.target > 0;
  }

  /** How it is meant to stand: for what is kept between sessions, and the tests. */
  get pose(): Readonly<typeof this.want> {
    return this.want;
  }

  setStyle(s: HoloStyle): void {
    if (s === this.style) return;
    this.style = s;
    this.wave = 0;
  }

  /** The whole pit again, as it came up. */
  whole(): void {
    this.followed = null;
    Object.assign(this.want, { x: 0, z: PZ, scale: WHOLE });
  }

  /** A part of the mine to the middle, at that scale (mine metres to one of the room). */
  frame(x: number, z: number, scale: number): void {
    this.idle = 0;
    this.followed = null;
    Object.assign(this.want, { x, z, scale: clamp(scale, SCALES[0], SCALES[1]) });
    this.bound();
  }

  /** Is that part shown, as frame() leaves it? */
  shows(x: number, z: number, scale: number): boolean {
    const w = this.want;
    return !this.followed && Math.hypot(w.x - x, w.z - z) < 0.02 * scale && Math.abs(w.scale / scale - 1) < 0.01;
  }

  /** Is the whole pit shown, as whole() leaves it? */
  get isWhole(): boolean {
    return !this.followed && this.want.scale === WHOLE && this.want.x === 0 && this.want.z === PZ;
  }

  /** The tilt (degrees) and height (m over the table) it stands at by itself. Where someone has set their own, that is kept, unless `again`. */
  setHome(tilt: number, lift: number, again = false): void {
    if (again) this.own.tilt = this.own.lift = false;
    if (!this.own.tilt) this.want.tilt = tilt;
    if (!this.own.lift) this.want.lift = lift;
  }

  /** Bring a machine to the middle, close, and stay with it. */
  follow(id: string): FleetUnit | null {
    const u = this.unit(id);
    if (!u) return null;
    this.followed = id;
    this.want.scale = Math.min(this.want.scale, 38);
    return u;
  }

  unit(id: string): FleetUnit | null {
    for (let i = 0; i < this.unitCount; i++) if (this.units[i].id === id) return this.units[i];
    return null;
  }

  /** The pit's work, for the board; where a machine is going, and the road before it. */
  ops(): PitOps | null {
    return this.mine?.ops() ?? null;
  }
  trip(id: string): Trip | null {
    return this.mine?.trip(id) ?? null;
  }
  way(id: string, out: Float32Array): number {
    return this.mine?.way(id, out) ?? 0;
  }

  /** Not to turn by itself for a while. */
  still(): void {
    this.idle = 0;
  }

  /** By so many radians (its near side goes to the left) and degrees (its near side goes down). */
  turn(yaw: number, tilt: number): void {
    this.idle = 0;
    this.sinceTurned = 0;
    if (tilt) this.own.tilt = true;
    this.want.yaw += yaw;
    this.want.tilt = clamp(this.want.tilt + tilt, TILTS[0], TILTS[1]);
  }

  raiseBy(m: number): void {
    this.own.lift = true;
    this.want.lift = clamp(this.want.lift + m, LIFTS[0], LIFTS[1]);
  }

  /** Closer or further, keeping the point of the disc at (x, z) where it is. */
  zoom(k: number, at?: { x: number; z: number } | null): void {
    this.idle = 0;
    const w = this.want;
    const next = clamp(w.scale * k, SCALES[0], SCALES[1]);
    if (at && !this.followed) {
      const c = Math.cos(w.yaw);
      const s = Math.sin(w.yaw);
      const d = w.scale - next;
      w.x += (c * at.x + s * at.z) * d;
      w.z += (-s * at.x + c * at.z) * d;
      this.bound();
    }
    w.scale = next;
  }

  /** Slide the ground under the disc by (dx, dz) metres of the room (disc frame). */
  pan(dx: number, dz: number): void {
    this.idle = 0;
    this.followed = null;
    const w = this.want;
    const c = Math.cos(w.yaw);
    const s = Math.sin(w.yaw);
    w.x -= (c * dx + s * dz) * w.scale;
    w.z -= (-s * dx + c * dz) * w.scale;
    this.bound();
  }

  /** The disc never leaves the pit's own ground (the fine mesh ends 440 m out). */
  private bound(least = Infinity): void {
    const w = this.want;
    const d = Math.hypot(w.x / 1.35, w.z - PZ);
    // (`least`: but by no more than this, m.)
    const room = Math.max(0, 400 - DISC_R * w.scale, d - least / 1.35);
    if (d > room) {
      const k = room / d;
      w.x *= k;
      w.z = PZ + (w.z - PZ) * k;
    }
  }

  /** Once a frame, before the mine's own update. `head`: the viewer, `roomFromHead`: where they stand. */
  update(dt: number, head: Vector3, roomFromHead: Matrix4): void {
    this.t += dt;
    this.headToRoom.copy(roomFromHead);
    const k = 1 - Math.exp(-dt * 3.2);
    this.show += Math.sign(this.target - this.show) * Math.min(Math.abs(this.target - this.show), dt / (this.target ? 2.6 : 1.1));
    if (this.show <= 0 && !this.target) this.on = false;
    if (!this.on) return;
    const n = this.now;
    const w = this.want;
    // Left alone at the whole pit, it turns slowly by itself.
    this.idle += dt;
    if (this.idle > 12 && !this.followed && w.scale > WHOLE * 0.8) w.yaw += dt * 0.035;
    if (this.followed) {
      const u = this.unit(this.followed);
      if (u) {
        w.x = u.x;
        w.z = u.z;
        // (Seen from further out, the machine moves off the middle rather than the pit's ground running out.)
        this.bound(0.7 * DISC_R * w.scale);
      } else this.whole();
    }
    n.x += (w.x - n.x) * k;
    n.z += (w.z - n.z) * k;
    // (In the hand it follows at once; let go, it comes to rest gently.)
    this.sinceTurned += dt;
    const kt = this.sinceTurned < 0.25 ? 1 - Math.exp(-dt * 16) : k;
    n.yaw += (w.yaw - n.yaw) * kt;
    n.scale *= Math.pow(w.scale / n.scale, k);
    n.tilt += (w.tilt - n.tilt) * kt;
    n.lift += (w.lift - n.lift) * k;
    const mine = this.mine;
    if (mine) this.unitCount = mine.fleet(this.units);

    // The disc in the room: over the table, leaning to the viewer.
    const eye = this.v.copy(head).applyMatrix4(roomFromHead);
    this.lean += wrap(Math.atan2(eye.x - TABLE.x, eye.z - TABLE.z) - this.lean) * (1 - Math.exp(-dt * 1.5));
    const R = this.roomFromDisc;
    R.makeTranslation(TABLE.x, TABLE.y + n.lift, TABLE.z);
    R.multiply(this.m.makeRotationY(this.lean));
    R.multiply(this.m.makeRotationX(MathUtils.degToRad(n.tilt)));
    R.multiply(this.m.makeRotationY(-this.lean));
    this.discFromRoom.copy(R).invert();

    if (mine) this.ground(dt);
    const rise = this.rise();
    const M = this.mineFromDisc;
    M.makeTranslation(n.x, n.y, n.z);
    M.multiply(this.m.makeRotationY(n.yaw));
    M.multiply(this.m.makeScale(n.scale, n.scale / rise, n.scale));
    this.discFromMine.copy(M).invert();
    this.mineFromHead.copy(M).multiply(this.discFromRoom).multiply(roomFromHead);

    const u = this.uniforms;
    u.uScale.value = n.scale / rise;
    u.uDatum.value = n.y;
    u.uShow.value = this.show;
    u.uYaw.value = n.yaw;
    // It is drawn from the disc up, as a scan goes through it.
    const top = ((this.high - n.y) / n.scale) * rise + 0.1;
    this.scan = this.show >= 1 ? 1e3 : top * ease(clamp((this.show - 0.2) / 0.78, 0, 1));
    u.uScan.value = this.scan;
    u.uScanning.value = clamp((this.show - 0.2) / 0.04, 0, 1) * clamp((1 - this.show) / 0.05, 0, 1);
    this.mark(rise);
    u.uTime.value = this.t;
    // The style changes in a wave from the middle.
    this.wave = Math.min(1, this.wave + dt / 1.6);
    const laser = this.style === 'laser';
    const reach = ease(this.wave) * DISC_R * 1.25;
    // (To the laser: it spreads over the real one. Back: the real one spreads over it, the same wave turned round.)
    u.uLook.value.set(laser ? 1 : -1, reach);
    LASER.uLaser.value.set(laser || this.wave < 1 ? 1 : 0, laser ? reach * n.scale : 0);
    LASER.uLaserAt.value.set(n.x, n.z, n.scale > 120 ? 5 : n.scale > 45 ? 2.5 : 1, n.scale > 120 ? 100 : n.scale > 45 ? 25 : 10);
    if (!laser) LASER.uLaser.value.y = this.wave < 1 ? -reach * n.scale : 0;
  }

  /** The machines, for the picture: in their colours, ringed on the ground where they are too small to know by their shape. */
  private mark(rise: number): void {
    const n = this.now;
    const u = this.uniforms;
    const [c, s] = [Math.cos(n.yaw), Math.sin(n.yaw)];
    const ringed = ease(clamp((n.scale - 60) / 80, 0, 1));
    let [k, b] = [0, 0];
    for (let i = 0; i < this.unitCount && k < MAX_UNITS; i++) {
      const f = this.units[i];
      if (!this.covers(f.x, f.z)) continue;
      const [dx, dz] = [(f.x - n.x) / n.scale, (f.z - n.z) / n.scale];
      const kind = KINDS[f.kind];
      // (People always: they are the smallest thing on the table, and the one not to miss.)
      (u.uUnit.value as Vector4[])[k].set(c * dx - s * dz, s * dx + c * dz, kind.reach / n.scale, f.kind === 'person' ? 1 : f.id === this.followed ? Math.max(ringed, 0.6) : ringed);
      const col = this.colour.set(f.alert ? '#ff4a3a' : kind.colour);
      (u.uUnitCol.value as Vector4[])[k].set(col.r, col.g, col.b, f.kind === 'excavator' ? ((f.y + 2.4 - n.y) / n.scale) * rise : 1e3);
      for (const o of f.boxes) {
        if (b >= MAX_BOXES) break;
        const [bx, bz] = [(o.x - n.x) / n.scale, (o.z - n.z) / n.scale];
        const [fx, fz] = [Math.sin(o.yaw ?? 0), Math.cos(o.yaw ?? 0)];
        // (A little wider than it is for running into: mirrors, handrails, a blade.)
        (u.uBoxAt.value as Vector4[])[b].set(c * bx - s * bz, s * bx + c * bz, ((o.hx ?? 3) + BODY_MARGIN) / n.scale, ((o.hz ?? 3) + BODY_MARGIN) / n.scale);
        (u.uBoxOf.value as Vector4[])[b].set(c * fx - s * fz, s * fx + c * fz, k, ((o.y1 + 0.5 - n.y) / n.scale) * rise);
        b++;
      }
      k++;
    }
    u.uUnits.value = k;
    u.uBoxes.value = b;
  }

  /** How far heights are stretched (1: as they are). */
  private rise(): number {
    const far = ease(clamp(Math.log(this.now.scale / 60) / Math.log(WHOLE / 60), 0, 1));
    return 1 + (RELIEF - 1) * far;
  }

  /** The lowest ground in view, and the height of the ground cut by the disc's edge. */
  private ground(dt: number): void {
    const n = this.now;
    const mine = this.mine!;
    const c = Math.cos(n.yaw);
    const s = Math.sin(n.yaw);
    const at = (dx: number, dz: number) => mine.groundAt(n.x + (c * dx + s * dz) * n.scale, n.z + (-s * dx + c * dz) * n.scale);
    if (this.t - this.lowAt > 0.25) {
      this.lowAt = this.t;
      let [low, high] = [Infinity, -Infinity];
      for (let i = 0; i < 90; i++) {
        const r = DISC_R * Math.sqrt((i + 0.5) / 90);
        const a = i * 2.399963;
        const y = at(r * Math.cos(a), r * Math.sin(a));
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
      this.low = low;
      this.high = high;
    }
    const want = this.low - FOOT * n.scale;
    if (this.show < 0.05) n.y = want;
    n.y += (want - n.y) * (1 - Math.exp(-dt * 2.5));
    const rise = this.rise();
    for (let i = 0; i < EDGE_N; i++) {
      const a = (i / EDGE_N) * Math.PI * 2;
      this.edge[i] = ((at(DISC_R * Math.cos(a), DISC_R * Math.sin(a)) - n.y) / n.scale) * rise;
    }
    this.edgeTex.needsUpdate = true;
  }

  /** The mine's camera rig for this frame (ViewRig.external). */
  private place(rig: ViewRig): void {
    this.fresh = true;
    rig.shadowSize = this.shadowMap;
    // (While it is moved about, or comes up, its shadows keep up.)
    rig.shadowDue = this.frame_++ % this.shadowEvery === 0 || this.sinceTurned < 0.3 || this.show < 1;
    rig.scale = this.now.scale;
    rig.cab.copy(this.mineFromHead);
    rig.planes.length = 0;
    // Cut to the disc: straight sides just outside it (HOLO_FRAGMENT rounds them off).
    const mineFromDisc = this.mineFromDisc;
    for (const [i, pl] of this.planes.entries()) {
      const a = ((i + 0.5) / SIDES) * Math.PI * 2;
      this.v.set(-Math.cos(a), 0, -Math.sin(a));
      this.w.set(Math.cos(a) * DISC_R * 1.002, 0, Math.sin(a) * DISC_R * 1.002);
      pl.setFromNormalAndCoplanarPoint(this.v, this.w).applyMatrix4(mineFromDisc);
      rig.planes.push(pl);
    }
    this.lid.setFromNormalAndCoplanarPoint(this.v.set(0, -1, 0), this.w.set(0, this.scan, 0)).applyMatrix4(mineFromDisc);
    rig.planes.push(this.lid);
    rig.shadowHalf = Math.max(14, DISC_R * this.now.scale);
    rig.shadowCentre.set(this.now.x, this.now.y, this.now.z);
  }

  /** Draw the mine for one eye into the current picture, `height` pixels high. */
  draw(r: WebGLRenderer, eye: PerspectiveCamera, height: number): void {
    const rig = this.mine?.view;
    if (!rig) return;
    // (From the projection: the eyes of a stereo pair don't keep these numbers themselves.)
    const e = eye.projectionMatrix.elements;
    rig.near = e[14] / (e[10] - 1);
    rig.far = e[14] / (e[10] + 1);
    LASER.uGroundMark.value = 0.5;
    const auto = r.autoClear;
    r.autoClear = false;
    const [mine, lod, n] = [this.mine!, this.lod, this.now];
    if (this.fresh) {
      // Once a frame: from the first eye, for both.
      this.fresh = false;
      eye.updateMatrixWorld();
      this.v.setFromMatrixPosition(eye.matrixWorld).applyMatrix4(rig.cab);
      lod.prepare(mine, this.v, (e[5] * height) / 2, n.x, n.y, n.z, DISC_R * n.scale);
    }
    lod.begin(mine);
    mine.render(r, eye);
    lod.end(mine);
    r.autoClear = auto;
    LASER.uGroundMark.value = 1;
  }

  /** The point of the mine under one of the disc. */
  toMine(p: Vector3): Vector3 {
    return p.applyMatrix4(this.mineFromDisc);
  }

  /** Where a point of the mine floats in the room. */
  toRoom(x: number, y: number, z: number, out: Vector3): Vector3 {
    return out.set(x, y, z).applyMatrix4(this.discFromMine).applyMatrix4(this.roomFromDisc);
  }

  /** Is that point on the disc (not cut away)? */
  covers(x: number, z: number): boolean {
    return Math.hypot(x - this.now.x, z - this.now.z) < DISC_R * this.now.scale * 0.97;
  }

  /** Where a ray (room frame) meets the hologram: a point on the ground's middle height (disc frame), or null. */
  hit(ray: Ray): Vector3 | null {
    if (!this.on || this.show < 0.5) return null;
    const o = this.v.copy(ray.origin).applyMatrix4(this.discFromRoom);
    const d = this.w.copy(ray.direction).transformDirection(this.discFromRoom);
    // Down through the ground: the first height at which the ray is under it.
    const top = 0.8;
    const t0 = d.y < 0 ? Math.max(0, (top - o.y) / d.y) : 0;
    for (let i = 0; i < 80; i++) {
      const t = t0 + i * 0.035;
      const x = o.x + d.x * t;
      const y = o.y + d.y * t;
      const z = o.z + d.z * t;
      if (y < -0.05) break;
      if (Math.hypot(x, z) > DISC_R) continue;
      if (!this.mine || y >= this.heightAt(x, z)) continue;
      // Between this step and the one before: closer, by halves.
      let [a, b] = [Math.max(0, t - 0.035), t];
      for (let k = 0; k < 7; k++) {
        const m = (a + b) / 2;
        if (o.y + d.y * m < this.heightAt(o.x + d.x * m, o.z + d.z * m)) b = m;
        else a = m;
      }
      return new Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
    }
    return null;
  }

  /** The ground's height over the disc at a point of it (m of the room). */
  heightAt(x: number, z: number): number {
    const n = this.now;
    const c = Math.cos(n.yaw);
    const s = Math.sin(n.yaw);
    return ((this.mine!.groundAt(n.x + (c * x + s * z) * n.scale, n.z + (-s * x + c * z) * n.scale) - n.y) / n.scale) * this.rise();
  }

  get scale(): number {
    return this.now.scale;
  }
}

const ease = (k: number) => k * k * (3 - 2 * k);

/** The ring round the disc: a tick each degree, longer at five and ten, a bearing each thirty (north is the pit's -Z). */
function bearingRing(): CanvasTexture {
  const [W, H] = [8192, 128];
  const [canvas, g] = makeCanvas(W, H);
  const at = (deg: number) => (deg / 360) * W;
  // (A picture pixel is wider than it is high on the ring: all that is drawn is squeezed to match.)
  const squeeze = (W / (Math.PI * 2 * DISC_R * 1.05)) / (H / RING_W);
  g.fillStyle = '#fff';
  for (let d = 0; d < 360; d++) {
    const [long, wide] = d % 10 === 0 ? [44, 3.4] : d % 5 === 0 ? [30, 2.4] : [18, 1.7];
    g.globalAlpha = d % 10 === 0 ? 1 : d % 5 === 0 ? 0.8 : 0.5;
    g.fillRect(at(d) - wide / 2, 0, wide, long);
    if (d === 0) g.fillRect(W - wide / 2, 0, wide, long);
  }
  g.globalAlpha = 1;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let d = 0; d <= 360; d += 30) {
    const name = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d % 360];
    g.font = `600 ${name ? 72 : 52}px ${UI_FONT}`;
    g.save();
    // (Bearings run to the left for who stands at the ring, so what is written is turned over.)
    g.translate(at(d), 86);
    g.scale(-squeeze, 1);
    g.fillText(name ?? String(d).padStart(3, '0'), 0, 2);
    g.restore();
  }
  const t = new CanvasTexture(canvas);
  t.wrapS = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 16;
  return t;
}
/** The ring's inner edge (of the disc's radius) and its width (m). */
const RING_IN = 1.022;
const RING_W = 0.088;

/** Puts the mine's picture into the room's: its rounded edge, the cut ground's side, the laser look, the disc's ring, its light under it and its reflections. */
export const HOLO_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tRoom; uniform sampler2D tRoomDepth; uniform sampler2D tMine; uniform sampler2D tMineDepth; uniform sampler2D tEdge; uniform sampler2D tBearing;
uniform mat4 uDiscFromClip; uniform mat4 uRoomFromDisc; uniform vec3 uTable; uniform vec2 uPx;
uniform float uR; uniform float uScale; uniform float uDatum; uniform float uShow; uniform float uTime; uniform float uScan; uniform float uScanning; uniform float uYaw; uniform vec2 uLook;
uniform vec4 uUnit[${MAX_UNITS}]; uniform vec4 uUnitCol[${MAX_UNITS}]; uniform int uUnits; uniform vec4 uBoxAt[${MAX_BOXES}]; uniform vec4 uBoxOf[${MAX_BOXES}]; uniform int uBoxes;
const float TAU = 6.2831853;
const vec3 RING = vec3(0.32, 1.15, 1.35);
const vec3 CURTAIN = vec3(0.012, 0.085, 0.125);
vec3 at(vec2 uv, float d) { vec4 p = uDiscFromClip * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float edgeAt(float a) { float f = fract(a / TAU) * ${EDGE_N.toFixed(1)}; float i = floor(f);
  return min(uScan, mix(texelFetch(tEdge, ivec2(int(i) % ${EDGE_N}, 0), 0).r, texelFetch(tEdge, ivec2(int(i + 1.0) % ${EDGE_N}, 0), 0).r, f - i)); }
float h1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
/** The laser look at a distance from the middle (m): 0 as it is, 1 all laser. */
float laserAt(float r) { float k = 1.0 - smoothstep(uLook.y - 0.05, uLook.y + 0.01, r); return uLook.x > 0.0 ? k : 1.0 - k; }
float ln(float v, float px) { float w = max(fwidth(v), 1e-6); return 1.0 - smoothstep(px - 0.5, px + 0.7, abs(v) / w); }

/** What a mirror sees of the hologram: its ring and underside, its side. soft: how the mirror blurs with distance. */
vec3 seen(vec3 o, vec3 d, float soft, float laser) {
  vec3 s = vec3(0.0);
  if (d.y > 1e-3 && o.y < 0.0) {
    float t = -o.y / d.y;
    float r = length((o + d * t).xz);
    float b = 0.007 + soft * t;
    float q = (r - uR * 1.012) / b;
    s += RING * exp(-q * q) * min(1.0, 0.016 / b) * 2.4;
    s += mix(vec3(0.05, 0.045, 0.04), vec3(0.03, 0.17, 0.21), laser) * (1.0 - smoothstep(uR - b, uR + b, r));
  }
  float A = dot(d.xz, d.xz) + 1e-6, B = dot(o.xz, d.xz), C = dot(o.xz, o.xz) - uR * uR;
  float D = B * B - A * C;
  if (C > 0.0 && B < 0.0 && D > 0.0) {
    float t = (-B - sqrt(D)) / A;
    vec3 p = o + d * t;
    float top = edgeAt(atan(p.z, p.x));
    float b = 0.007 + soft * t;
    float k = clamp(p.y / max(top, 0.02), 0.0, 1.0);
    float in_ = smoothstep(-b, b, p.y) * (1.0 - smoothstep(top - b, top + b, p.y));
    vec3 col = mix(vec3(0.27, 0.185, 0.115) * (0.55 + 0.35 * k), CURTAIN * (0.5 + 1.3 * k), laser);
    s = mix(s, col, in_ * mix(1.0, mix(0.3, 0.86, k), laser));
    float q = (p.y - top) / b;
    s += mix(vec3(0.05, 0.15, 0.17), vec3(0.50, 1.60, 1.75), laser) * exp(-q * q) * min(1.0, 0.012 / b);
  }
  return s;
}

void main() {
  vec4 room = texture2D(tRoom, vUv);
  vec3 c = room.rgb;
  // How much of the room is still seen (RoomPass: its alpha says what is shown as it is).
  float through = 1.0;
  float dRoom = texture2D(tRoomDepth, vUv).r;
  vec3 o = at(vUv, 0.0);
  vec3 rd = normalize(at(vUv, 1.0) - o);
  // How wide a pixel is (radians).
  float pa = max(length(dFdx(rd)), length(dFdy(rd)));
  vec3 pr = at(vUv, dRoom);
  float tRoom_ = distance(pr, o);
  float up = smoothstep(0.0, 0.25, uShow);
  float laserSide = laserAt(uR);

  // The same ray over the table's middle, upright.
  mat3 turn = mat3(uRoomFromDisc);
  vec3 oT = (uRoomFromDisc * vec4(o, 1.0)).xyz - uTable;
  vec3 dT = turn * rd;
  vec3 pT = oT + dT * tRoom_;
  float rT = length(pT.xz);
  // Mirrored: sharply in the table's black glass, softly in the polished floor and the steps of the well.
  bool glass = abs(pT.y) < 0.004 && rT < 1.405;
  float level = pT.y + 0.5;
  bool polished = !glass && rT < 7.0 && dRoom < 1.0 && min(min(abs(level), abs(level + 0.3)), min(abs(level + 0.6), abs(level + 0.9))) < 0.004;
  if ((glass || polished) && dT.y < 0.0) {
    float f = 0.04 + 0.96 * pow(1.0 + dT.y, 5.0);
    vec3 dM = transpose(turn) * vec3(dT.x, -dT.y, dT.z);
    c += seen(pr, dM, glass ? 0.004 : 0.16, laserSide) * (glass ? min(1.0, f * 2.2 + 0.03) : min(0.4, f * 1.2)) * up;
  }

  // The light on its way up: a sheet from the table's ring, thin air between it and the disc.
  {
    float A = dot(dT.xz, dT.xz), B = dot(oT.xz, dT.xz), C = dot(oT.xz, oT.xz) - 1.384 * 1.384;
    float D = B * B - A * C;
    if (D > 0.0) {
      float q = sqrt(D);
      float t0 = (-B - q) / A, t1 = (-B + q) / A;
      float sheet = 0.0;
      for (int i = 0; i < 2; i++) {
        float t = i == 0 ? t0 : t1;
        vec3 p = oT + dT * t;
        if (t > 0.0 && t < tRoom_ + 0.01 && p.y > 0.0) {
          float a = atan(p.z, p.x) / TAU;
          float rays = 0.35 + 0.65 * n1(a * 260.0 + uTime * 0.15) * n1(a * 71.0 - uTime * 0.22);
          float under = 1.0 - smoothstep(-0.05, 0.0, (o + rd * t).y);
          sheet += exp(-p.y * 5.5) * rays * under / (0.22 + abs(dot(p.xz, dT.xz)) / 1.384);
        }
      }
      // (Through the air inside: as far as it goes between the table and the disc.)
      float tA = oT.y > 0.0 && dT.y < 0.0 ? -oT.y / dT.y : 1e3;
      float tB = o.y > 0.0 && rd.y < 0.0 ? -o.y / rd.y : 0.0;
      float a0 = max(max(t0, tB), 0.0), a1 = min(min(t1, tA), tRoom_);
      float core = a1 > a0 ? (a1 - a0) * exp(-max((oT + dT * 0.5 * (a0 + a1)).y, 0.0) * 2.0) : 0.0;
      c += mix(vec3(0.55, 0.62, 0.62), RING, laserSide) * (sheet * 0.075 + core * 0.030) * up;
    }
  }

  // The disc's plane, its ring and its bearings (computed for every pixel: their edges need it).
  float tPlane = (0.004 - o.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
  vec3 pp = o + rd * tPlane;
  float r = length(pp.xz);
  float ang = atan(pp.z, pp.x);
  float grow = mix(0.2, 1.0, smoothstep(0.0, 0.3, uShow));
  float RR = uR * grow;
  float ring = ln(r - RR * 1.012, 1.1) + 0.55 * ln(r - RR * ${(RING_IN + RING_W / DISC_R + 0.006).toFixed(4)}, 0.5);
  float v = (r - RR * ${RING_IN.toFixed(3)}) / (${RING_W.toFixed(3)} * grow);
  // (The angle jumps once round: the picture's size on the screen is taken from the plane instead.)
  vec2 gx = dFdx(pp.xz), gy = dFdy(pp.xz);
  vec2 er = pp.xz / max(r, 1e-4), ea = vec2(-er.y, er.x) / (TAU * max(r, 1e-4));
  float bearing = v > 0.0 && v < 1.0 ? textureGrad(tBearing, vec2((ang - uYaw) / TAU + 0.25, 1.0 - v), vec2(dot(gx, ea), -dot(gx, er) / ${RING_W.toFixed(3)}), vec2(dot(gy, ea), -dot(gy, er) / ${RING_W.toFixed(3)})).a : 0.0;
  bearing *= smoothstep(0.26, 0.42, uShow);
  float halo = exp(-abs(r - RR * 1.012) * 26.0) * 0.16;
  bool planeSeen = tPlane > 0.0 && tPlane < tRoom_ && r < RR * 1.25;

  // The mine's picture: where it is, if it is inside the disc.
  vec4 m = texture2D(tMine, vUv);
  float dm = texture2D(tMineDepth, vUv).r;
  vec3 pm = at(vUv, dm);
  float tm = distance(pm, o);
  float rm = length(pm.xz);
  bool ground = m.a > 0.05 && dm < 1.0 && rm < uR && tm < tRoom_ && uShow > 0.2;

  // The near side of the cut: where the ray goes in through the disc's edge, below the ground there.
  float A = dot(rd.xz, rd.xz), B = dot(o.xz, rd.xz), C = dot(o.xz, o.xz) - uR * uR;
  float D = B * B - A * C;
  float tw = D > 0.0 ? (-B - sqrt(D)) / A : -1.0;
  vec3 pw = o + rd * max(tw, 0.0);
  float aw = atan(pw.z, pw.x);
  float top = edgeAt(aw);
  bool wall = tw > 0.0 && tw < tRoom_ && pw.y < top && pw.y > 0.0 && uShow > 0.2;

  if (planeSeen && !(ground && tm < tPlane)) c += RING * (ring * 1.5 + bearing * 0.85 + halo) * up;

  if (ground) {
    vec3 real = m.rgb * 0.82;
    float laser = laserAt(rm);
    float thing = smoothstep(0.62, 0.92, m.a);
    float lum = min(dot(m.rgb, vec3(0.3, 0.59, 0.11)), 1.3);
    // Which machine is it, or which is it near?
    vec3 kind = vec3(0.0);
    float machine = 0.0, nearest = 1.0;
    if (thing > 0.0) for (int i = 0; i < ${MAX_BOXES}; i++) {
      if (i >= uBoxes) break;
      vec4 b = uBoxAt[i], f = uBoxOf[i];
      vec2 q = pm.xz - b.xy;
      float in_ = max(abs(q.x * f.y - q.y * f.x) / b.z, abs(dot(q, f.xy)) / b.w);
      if (in_ < nearest && pm.y < f.w) { nearest = in_; kind = uUnitCol[int(f.z + 0.5)].rgb; machine = 1.0; }
    }
    vec3 blip = vec3(0.0);
    for (int i = 0; i < ${MAX_UNITS}; i++) {
      if (i >= uUnits) break;
      vec4 u = uUnit[i];
      float d = distance(pm.xz, u.xy);
      if (nearest >= 1.0 && d < u.z && pm.y > uUnitCol[i].w) { kind = uUnitCol[i].rgb; machine = 1.0; }
      // Its mark on the ground: a ring, wider now and then.
      if (u.w > 0.0) {
        float w = max(pa * tm * 1.1, 0.0012);
        float r0 = max(u.z * 1.15, 0.030);
        float beat = fract(uTime * 0.45 + float(i) * 0.37);
        blip += uUnitCol[i].rgb * u.w * ((1.0 - smoothstep(w, w * 2.0, abs(d - r0))) * 1.1 + (1.0 - smoothstep(0.0, r0, d)) * 0.22 + (1.0 - smoothstep(w, w * 2.2, abs(d - r0 * (1.0 + beat * 1.3)))) * 0.5 * (1.0 - beat));
      }
    }
    // Outlines and creases: where the picture's depth steps back, a thing ends, or a surface turns.
    vec2 e4[4] = vec2[4](vec2(1, 0), vec2(-1, 0), vec2(0, 1), vec2(0, -1));
    float back = 0.0, ends = 0.0;
    float t4[4];
    for (int i = 0; i < 4; i++) {
      vec2 q = vUv + uPx * e4[i];
      t4[i] = distance(at(q, min(texture2D(tMineDepth, q).r, 0.99999)), o);
      back = max(back, t4[i] - tm);
      ends = max(ends, m.a - texture2D(tMine, q).a);
    }
    float px = pa * tm;
    float crease = smoothstep(0.35, 1.6, (abs(t4[0] + t4[1] - 2.0 * tm) + abs(t4[2] + t4[3] - 2.0 * tm)) / px);
    float line = smoothstep(0.03, 0.10, back / tm);
    vec3 plain = vec3(0.17, 0.46, 0.56);
    vec3 paint = mix(plain, kind * 1.25, machine);
    vec3 lit = paint * (0.07 + 0.72 * pow(max(lum, 0.0), 0.75)) + paint * (max(crease * 0.65, smoothstep(0.12, 0.35, ends)) * mix(0.55, 1.15, machine));
    vec3 holo = mix(m.rgb + blip, lit, thing);
    holo += vec3(0.35, 1.2, 1.35) * line * (1.0 - thing) * 0.9;
    // A beam sweeping round, and its trail.
    float sweep = fract((atan(pm.z, pm.x) + uTime * 0.42) / TAU);
    holo += vec3(0.10, 0.42, 0.48) * (pow(sweep, 18.0) * 0.34 + smoothstep(0.996, 1.0, sweep) * 0.35) * smoothstep(0.02, 0.2, rm);
    vec3 col = mix(real, holo, laser);
    // The wave between the two looks.
    col += vec3(0.5, 1.6, 1.7) * exp(-abs(rm - uLook.y) * 46.0) * step(rm, uR);
    // Where the scan has just been.
    col += vec3(0.45, 1.5, 1.65) * (exp(-max(uScan - pm.y, 0.0) * 120.0) * 0.55 + exp(-max(uScan - pm.y, 0.0) * 14.0) * 0.18) * uScanning;
    float rim = 1.0 - smoothstep(uR - 0.004, uR, rm);
    float body = mix(1.0, mix(0.90, 1.0, thing), laser);
    c = mix(c, col, rim * body);
    through *= 1.0 - rim * body;
  }

  if (wall) {
    float y = pw.y * uScale + uDatum;
    float below = (top - pw.y);
    float k = clamp(pw.y / max(top, 0.02), 0.0, 1.0);
    // As it is: beds of rock in the cut.
    float bed = y / 7.0 + 0.35 * sin(aw * 3.0) + 0.12 * sin(aw * 17.0 + y * 0.1);
    float b0 = h1(floor(bed)), b1 = h1(floor(bed) + 1.0);
    vec3 rock = mix(vec3(0.20, 0.125, 0.075), vec3(0.36, 0.26, 0.17), mix(b0, b1, smoothstep(0.8, 1.0, fract(bed)))) * (0.55 + 0.35 * k);
    // The laser's: a curtain of light under a bright edge, benches ruled across it.
    float rule = 1.0 - smoothstep(0.2, 1.3, abs(fract(y / 15.0 - 0.48) - 0.5) / max(fwidth(y / 15.0), 1e-5));
    vec3 curtain = CURTAIN * (0.35 + 0.9 * k) + vec3(0.10, 0.55, 0.70) * rule * 0.22 * k;
    vec3 col = mix(rock, curtain, laserSide);
    float edge = 1.0 - smoothstep(0.6, 1.9, below / clamp(fwidth(pw.y), 1e-5, 0.006));
    col += mix(vec3(0.10, 0.30, 0.34), vec3(0.50, 1.60, 1.75), max(laserSide, uScanning)) * edge;
    float solid = mix(0.985, mix(0.22, 0.84, k * k), laserSide);
    c = mix(c, col, solid);
    through *= 1.0 - solid;
  }
  // The scan itself: a sheet of light at its height.
  if (uScanning > 0.0) {
    float tS = (uScan - o.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
    vec3 ps = o + rd * tS;
    float rs = length(ps.xz);
    if (tS > 0.0 && tS < tRoom_ && rs < uR * 1.02) {
      vec2 g = abs(fract(ps.xz * 10.0) - 0.5);
      float grid = 1.0 - smoothstep(0.0, pa * tS * 14.0, 0.5 - max(g.x, g.y));
      float rimS = 1.0 - smoothstep(0.0, max(pa * tS * 1.6, 0.003), abs(rs - uR));
      c += RING * (0.035 + grid * 0.10 * step(rs, uR) + rimS * 1.3) * uScanning;
    }
  }
  // The ring passes in front of the near side.
  if (planeSeen && (wall || ground) && r > uR && tPlane < (wall ? tw : tm)) c += RING * (ring * 0.6 + bearing * 0.5) * up;
  gl_FragColor = vec4(c, 1.0 - (1.0 - room.a) * through);
}
`;
