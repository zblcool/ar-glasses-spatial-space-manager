import { DataTexture, FloatType, type IUniform, MathUtils, Matrix4, NearestFilter, type PerspectiveCamera, Plane, type Ray, RedFormat, RepeatWrapping, Vector2, Vector3, type WebGLRenderer } from 'three';
import type { MineScene } from '../mine/MineScene';
import { LASER, PZ } from '../mine/terrain';
import type { FleetUnit } from '../mine/traffic';
import type { ViewRig } from '../mine/view';
import { TABLE } from './HoloRoom';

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
  /** Which way the tilt leans: towards the viewer. */
  private lean = 0;
  private wave = 0;
  private mine: MineScene | null = null;
  private target = 0;
  private t = 0;
  private idle = 0;
  private low = -75;
  private lowAt = -1;
  private readonly edge = new Float32Array(EDGE_N);
  private readonly edgeTex: DataTexture;
  private readonly planes: Plane[] = Array.from({ length: SIDES }, () => new Plane());
  private readonly mineFromDisc = new Matrix4();
  private readonly mineFromHead = new Matrix4();
  private readonly headToRoom = new Matrix4();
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
      uFocus: { value: new Vector3(0, 0, 0) },
    };
  }

  /** Take the mine up onto the table, or let it go (null). */
  attach(mine: MineScene | null): void {
    if (this.mine && this.mine !== mine) this.mine.view.external = null;
    this.mine = mine;
    if (mine) mine.view.external = (rig) => this.place(rig);
    else this.release();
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

  turn(yaw: number, tilt: number): void {
    this.idle = 0;
    this.want.yaw += yaw;
    this.want.tilt = clamp(this.want.tilt + tilt, TILTS[0], TILTS[1]);
  }

  raiseBy(m: number): void {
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
  private bound(): void {
    const w = this.want;
    const room = Math.max(0, 400 - DISC_R * w.scale);
    const d = Math.hypot(w.x / 1.35, w.z - PZ);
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
      } else this.whole();
    }
    n.x += (w.x - n.x) * k;
    n.z += (w.z - n.z) * k;
    n.yaw += (w.yaw - n.yaw) * k;
    n.scale *= Math.pow(w.scale / n.scale, k);
    n.tilt += (w.tilt - n.tilt) * k;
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
    // It rises out of the disc.
    const rise = this.rise();
    const M = this.mineFromDisc;
    M.makeTranslation(n.x, n.y, n.z);
    M.multiply(this.m.makeRotationY(n.yaw));
    M.multiply(this.m.makeScale(n.scale, n.scale / rise, n.scale));
    this.mineFromHead.copy(M).multiply(this.discFromRoom).multiply(roomFromHead);

    const u = this.uniforms;
    u.uScale.value = n.scale / rise;
    u.uDatum.value = n.y;
    u.uShow.value = this.show;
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

  /** How far heights are stretched (1: as they are): the relief, and the rising at the start. */
  private rise(): number {
    const far = ease(clamp(Math.log(this.now.scale / 60) / Math.log(WHOLE / 60), 0, 1));
    return (1 + (RELIEF - 1) * far) * (0.015 + 0.985 * ease(clamp((this.show - 0.18) / 0.72, 0, 1)));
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
      let low = Infinity;
      for (let i = 0; i < 90; i++) {
        const r = DISC_R * Math.sqrt((i + 0.5) / 90);
        const a = i * 2.399963;
        low = Math.min(low, at(r * Math.cos(a), r * Math.sin(a)));
      }
      this.low = low;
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
    rig.shadowHalf = Math.max(14, DISC_R * this.now.scale);
    rig.shadowCentre.set(this.now.x, this.now.y, this.now.z);
  }

  /** Draw the mine for one eye into the current picture. */
  draw(r: WebGLRenderer, eye: PerspectiveCamera): void {
    const rig = this.mine?.view;
    if (!rig) return;
    // (From the projection: the eyes of a stereo pair don't keep these numbers themselves.)
    const e = eye.projectionMatrix.elements;
    rig.near = e[14] / (e[10] - 1);
    rig.far = e[14] / (e[10] + 1);
    LASER.uGroundMark.value = 0.5;
    const auto = r.autoClear;
    r.autoClear = false;
    this.mine!.render(r, eye);
    r.autoClear = auto;
    LASER.uGroundMark.value = 1;
  }

  /** Where a point of the mine floats in the room. */
  toRoom(x: number, y: number, z: number, out: Vector3): Vector3 {
    return out.set(x, y, z).applyMatrix4(this.m.copy(this.mineFromDisc).invert()).applyMatrix4(this.roomFromDisc);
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
    let last: Vector3 | null = null;
    const top = 0.8;
    const t0 = d.y < 0 ? Math.max(0, (top - o.y) / d.y) : 0;
    for (let i = 0; i < 80; i++) {
      const t = t0 + i * 0.035;
      const x = o.x + d.x * t;
      const y = o.y + d.y * t;
      const z = o.z + d.z * t;
      if (y < -0.05) break;
      if (Math.hypot(x, z) > DISC_R) continue;
      last = new Vector3(x, y, z);
      if (this.mine && y < this.heightAt(x, z)) return last;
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

/** Puts the mine's picture into the room's: its rounded edge, the cut ground's side, the laser look, the disc's rings. */
export const HOLO_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tRoom; uniform sampler2D tRoomDepth; uniform sampler2D tMine; uniform sampler2D tMineDepth; uniform sampler2D tEdge;
uniform mat4 uDiscFromClip; uniform vec2 uPx;
uniform float uR; uniform float uScale; uniform float uDatum; uniform float uShow; uniform float uTime; uniform vec2 uLook;
const float TAU = 6.2831853;
vec3 at(vec2 uv, float d) { vec4 p = uDiscFromClip * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float edgeAt(float a) { float f = fract(a / TAU) * ${EDGE_N.toFixed(1)}; float i = floor(f);
  return mix(texelFetch(tEdge, ivec2(int(i) % ${EDGE_N}, 0), 0).r, texelFetch(tEdge, ivec2(int(i + 1.0) % ${EDGE_N}, 0), 0).r, f - i); }
float h1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
/** The laser look at a distance from the middle (m): 0 as it is, 1 all laser. */
float laserAt(float r) { float k = 1.0 - smoothstep(uLook.y - 0.05, uLook.y + 0.01, r); return uLook.x > 0.0 ? k : 1.0 - k; }
float ln(float v, float px) { float w = max(fwidth(v), 1e-6); return 1.0 - smoothstep(px - 0.5, px + 0.7, abs(v) / w); }
void main() {
  vec3 c = texture2D(tRoom, vUv).rgb;
  float dRoom = texture2D(tRoomDepth, vUv).r;
  vec3 o = at(vUv, 0.0);
  vec3 rd = normalize(at(vUv, 1.0) - o);
  float tRoom_ = distance(at(vUv, dRoom), o);
  float up = smoothstep(0.0, 0.25, uShow);
  float fadeIn = smoothstep(0.12, 0.55, uShow);

  // The disc's plane, its rings and its marks (computed for every pixel: their edges need it).
  float tPlane = (0.004 - o.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
  vec3 pp = o + rd * tPlane;
  float r = length(pp.xz);
  float ang = atan(pp.z, pp.x);
  float grow = mix(0.2, 1.0, smoothstep(0.0, 0.3, uShow));
  float RR = uR * grow;
  float ring = ln(r - RR * 1.012, 1.1) + 0.55 * ln(r - RR * 1.085, 0.5);
  float dg = ang / TAU * 72.0;
  float tick = (1.0 - smoothstep(0.3, 1.2, abs(fract(dg - 0.5) - 0.5) / max(fwidth(dg), 1e-5))) * step(RR * 1.03, r) * step(r, RR * (abs(fract(dg / 6.0 + 0.5) - 0.5) < 0.05 ? 1.075 : 1.05));
  float halo = exp(-abs(r - RR * 1.012) * 26.0) * 0.16;
  vec3 ringCol = vec3(0.32, 1.15, 1.35);
  bool planeSeen = tPlane > 0.0 && tPlane < tRoom_ && r < RR * 1.25;

  // The mine's picture: where it is, if it is inside the disc.
  vec4 m = texture2D(tMine, vUv);
  float dm = texture2D(tMineDepth, vUv).r;
  vec3 pm = at(vUv, dm);
  float tm = distance(pm, o);
  float rm = length(pm.xz);
  bool ground = m.a > 0.05 && dm < 1.0 && rm < uR && tm < tRoom_;

  // The near side of the cut: where the ray goes in through the disc's edge, below the ground there.
  float A = dot(rd.xz, rd.xz), B = dot(o.xz, rd.xz), C = dot(o.xz, o.xz) - uR * uR;
  float D = B * B - A * C;
  float tw = D > 0.0 ? (-B - sqrt(D)) / A : -1.0;
  vec3 pw = o + rd * max(tw, 0.0);
  float aw = atan(pw.z, pw.x);
  float top = edgeAt(aw);
  bool wall = tw > 0.0 && tw < tRoom_ && pw.y < top && pw.y > 0.0;

  if (planeSeen && !(ground && tm < tPlane)) c += ringCol * (ring * 1.5 + tick * 0.8 + halo) * up;

  if (ground) {
    vec3 real = m.rgb * 0.82;
    float laser = laserAt(rm);
    float thing = smoothstep(0.62, 0.92, m.a);
    float lum = dot(m.rgb, vec3(0.3, 0.59, 0.11));
    float top3 = max(m.r, max(m.g, m.b)), low3 = min(m.r, min(m.g, m.b));
    float sat = top3 > 1e-4 ? (top3 - low3) / top3 : 0.0;
    // Machines in amber, plainer things in ice blue.
    vec3 lit = mix(vec3(0.42, 0.85, 1.0), vec3(1.9, 0.86, 0.20), smoothstep(0.35, 0.62, sat)) * (0.16 + 1.5 * sqrt(max(lum, 0.0)));
    vec3 holo = mix(m.rgb, lit, thing);
    // Outlines: where the picture's depth steps back, or a machine ends.
    float e = 0.0, eo = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 q = vUv + uPx * (i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1));
      float dq = texture2D(tMineDepth, q).r;
      e = max(e, distance(at(q, min(dq, 0.99999)), o) - tm);
      eo = max(eo, m.a - texture2D(tMine, q).a);
    }
    float line = smoothstep(0.03, 0.10, e / tm) ;
    holo += vec3(0.35, 1.2, 1.35) * line * (1.0 - thing) * 0.9;
    holo += vec3(1.6, 0.9, 0.35) * smoothstep(0.12, 0.35, eo) * thing * 0.5;
    // A beam sweeping round, and its trail.
    float sweep = fract((atan(pm.z, pm.x) + uTime * 0.42) / TAU);
    holo += vec3(0.10, 0.42, 0.48) * (pow(sweep, 18.0) * 0.34 + smoothstep(0.996, 1.0, sweep) * 0.35) * smoothstep(0.02, 0.2, rm);
    vec3 col = mix(real, holo, laser);
    // The wave between the two looks.
    col += vec3(0.5, 1.6, 1.7) * exp(-abs(rm - uLook.y) * 46.0) * step(rm, uR);
    float rim = 1.0 - smoothstep(uR - 0.004, uR, rm);
    float body = mix(1.0, mix(0.90, 1.0, thing), laser);
    c = mix(c, col, rim * body * fadeIn);
  }

  if (wall) {
    float laser = laserAt(uR);
    float y = pw.y * uScale + uDatum;
    float below = (top - pw.y);
    float k = clamp(pw.y / max(top, 0.02), 0.0, 1.0);
    // As it is: beds of rock in the cut.
    float bed = y / 7.0 + 0.35 * sin(aw * 3.0) + 0.12 * sin(aw * 17.0 + y * 0.1);
    float b0 = h1(floor(bed)), b1 = h1(floor(bed) + 1.0);
    vec3 rock = mix(vec3(0.20, 0.125, 0.075), vec3(0.36, 0.26, 0.17), mix(b0, b1, smoothstep(0.8, 1.0, fract(bed)))) * (0.55 + 0.35 * k);
    // The laser's: a curtain of light under a bright edge, benches ruled across it.
    float rule = 1.0 - smoothstep(0.2, 1.3, abs(fract(y / 15.0 - 0.48) - 0.5) / max(fwidth(y / 15.0), 1e-5));
    vec3 curtain = vec3(0.012, 0.085, 0.125) * (0.35 + 0.9 * k) + vec3(0.10, 0.55, 0.70) * rule * 0.22 * k;
    vec3 col = mix(rock, curtain, laser);
    float edge = 1.0 - smoothstep(0.6, 1.9, below / clamp(fwidth(pw.y), 1e-5, 0.006));
    col += mix(vec3(0.10, 0.30, 0.34), vec3(0.50, 1.60, 1.75), laser) * edge;
    c = mix(c, col, mix(0.985, mix(0.22, 0.84, k * k), laser) * fadeIn);
  }
  // The rings pass in front of the near side.
  if (planeSeen && (wall || ground) && r > uR && tPlane < (wall ? tw : tm)) c += ringCol * (ring * 0.6 + tick * 0.4) * up;
  gl_FragColor = vec4(c, 1.0);
}
`;
