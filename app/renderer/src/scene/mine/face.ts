import { CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, BoxGeometry, type Object3D } from 'three';
import { canvasTexture, makeCanvas } from '../../ui/canvasKit';
import { AiHauler, rearAxle, type Path } from './aitruck';
import { GradeMarks, type GradeTarget } from './grade';
import { slopeBank, SLOPE } from './slope';
import { ADT, type Hauler } from './hauler';
import type { Kit } from './materials';
import type { Sculpted } from './ground';
import { EX30 } from './excavator30';
import { Simplex } from './noise';
import { boulder } from './props';
import { GRAVEL, ROCK, SOIL } from './soil';
import type { MachineSound } from './traffic';
import type { Obstacle, World } from './vehicle';

/**
 * The work face (block E8): a working bench for the 30 t excavator, on the -15 m bench below the dozer's, where
 * nothing else runs.
 *
 *  - A blasted muckpile against the toe of the face (shot rock, loose, at a little under its angle of repose,
 *    on the bench's rock floor) with a few big rocks in it: too big for the bucket, the teeth ride on them.
 *  - The excavator stands square to the face; a truck bay each side of it (double-sided loading: one truck is
 *    loaded while the next backs in on the other side), the body's middle a quarter swing away.
 *  - Articulated trucks come along the bench from the west and wait at the hold point. One blast of the horn: the
 *    next truck pulls past and backs into the free bay (the one the bucket is on the side of, if both are free).
 *    Two blasts: the truck under the bucket is loaded and pulls out, east, round to the haul road; it comes back
 *    empty some time later. (The usual face signals: a site has its own, and they are agreed before work starts.)
 *  - The bench's own safety berm (terrain.ts: the windrow behind every crest) keeps the trucks' way out off the edge.
 *  - A stretch of trench to dig (block E10), staked out from a benchmark hub: rest the teeth by the hub and X takes
 *    the design (grade.ts). A spoil area marked out on the other side of it from the stakes.
 *  - A bank of fill east of the bays (block E12), against the foot of the face: pushed up by a dozer and left
 *    proud of its batter for the excavator to trim (slope.ts), its benchmark hub at the batter's toe.
 */
export const FACE = {
  /** The excavator's slew centre and heading (facing +Z, the face). */
  stand: { x: 0, z: -31.5, yaw: Math.PI },
  /** The bench floor's height (m). */
  floor: -15,
  /** The muckpile: its toe this far in front of the excavator's tracks (m), its slopes, how far it runs either side (m). */
  muck: { gap: 1.5, slope: Math.tan((33 * Math.PI) / 180), half: 11, rough: 0.22 },
  /** The big rocks on it (x, z, radius). */
  rocks: [
    [-3, -24.8, 1.1],
    [2.6, -23.9, 1.35],
    [6.6, -25.6, 0.9],
  ] as const,
  /** The bays: the body's middle this far either side of the slew centre (m); the truck facing away from the face. */
  reach: 6.3,
  /** The trucks' way along the bench (z), where they come in from and go out to (x), the hold point (x), the gap between two waiting (m). */
  lane: -43,
  arrive: -92,
  leave: 92,
  hold: -24,
  queue: 14,
  /** Turning radii (m, front axle): backing in, pulling out. */
  backR: 7.5,
  outR: 7.5,
  /** How far a truck backing in looks behind it (m, and more with speed): close, to be straight as it stops (it straightens its hitch standing). */
  lookBack: 2,
  /** The trench to dig: its benchmark hub (on its centre line, at its start), the way it runs, its depth below the hub's top. */
  trench: { x: -24, z: -30.5, dir: [-1, 0] as [number, number], depth: 1.5, slope: 0 },
  /** The spoil area (x0, x1, z0, z1). */
  spoil: { x0: -34, x1: -22, z0: -38.5, z1: -33.5 },
  /** The bank to trim: its benchmark hub (the batter's toe, on its middle line), the way the batter rises, its slope (%). */
  slope: { x: 28, z: -29, dir: [0, 1] as [number, number], depth: 0, slope: 50 },
  /** The payload each truck is loaded to (t: the middle of the class's band). */
  target: 38,
  /** A truck's round trip, from pulling out loaded to being back at the hold point empty (s). */
  away: 70,
  /** Two blasts within this (s) are one signal. */
  double: 1.2,
  fleets: ['31', '32', '33'],
} as const;

/** Front axle to the body's middle and to the rear axle, the truck straight (m). */
const BODY_FROM_FRONT = 5.15;
const LEN = ADT.lf + ADT.lr + ADT.bogie;

export type FaceState = 'away' | 'coming' | 'waiting' | 'spotting' | 'backing' | 'loading' | 'leaving';
export type Bay = -1 | 1;
const BAY_NAME: Record<Bay, string> = { [-1]: 'west', [1]: 'east' };

export interface FaceTruck {
  ai: AiHauler;
  fleet: string;
  state: FaceState;
  /** The bay it is going to or in (0: none). */
  bay: Bay | 0;
  /** Seconds left away. */
  timer: number;
  /** The x it is told to stop at on the lane (coming, waiting). */
  stopX: number;
  /** Its body (what the bucket tips into). */
  body: Object3D | null;
}

/** The ground as the face lays itself out on it. */
export interface FaceGround {
  sculpt(x0: number, z0: number, x1: number, z1: number, shape: (x: number, z: number, base: number) => Sculpted | null): void;
  height(x: number, z: number): number;
}


/** How far a point is outside an obstacle (circle or box); 0 inside. */
function gapTo(o: Obstacle, px: number, pz: number): number {
  if (o.r !== undefined) return Math.max(0, Math.hypot(px - o.x, pz - o.z) - o.r);
  const s = Math.sin(o.yaw ?? 0);
  const c = Math.cos(o.yaw ?? 0);
  const dx = px - o.x;
  const dz = pz - o.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.hypot(Math.max(0, Math.abs(lx) - (o.hx ?? 0)), Math.max(0, Math.abs(lz) - (o.hz ?? 0)));
}

export class FaceSite {
  readonly group = new Group();
  readonly trucks: FaceTruck[];
  active = false;
  /** The design trench's stakes (until X takes it into the guidance), and the target itself. */
  readonly marks = new GradeMarks();
  design: GradeTarget | null = null;
  /** The bank's batter (block E12): its stakes and its design. */
  readonly slopeMarks = new GradeMarks();
  slope: GradeTarget | null = null;
  /** Counts: calls answered, trucks sent off, and the last one's payload (t). */
  calls = 0;
  sent = 0;
  lastSent = 0;
  lastFleet = '';
  /** The last thing said (for the card). */
  said = '';
  private readonly rocks: Array<{ mesh: Mesh; x: number; z: number; r: number }> = [];
  private readonly props = new Group();
  private hornAt = -100;
  private hornPending = false;
  private settleAt = 0;
  private readonly aiObs: Obstacle[] = [];
  private aiWorld: World | null = null;
  private aiWorldOf: World | null = null;
  /** The front axle where a truck stands in a bay (z): its body's middle level with the slew centre. */
  private readonly bayZ = FACE.stand.z - BODY_FROM_FRONT;
  private readonly cone = new CylinderGeometry(0.03, 0.17, 0.7, 12);
  private readonly orange = new MeshStandardMaterial({ color: '#ff6a00', roughness: 0.6 });

  constructor(kit: Kit) {
    this.group.name = 'work-face';
    this.group.visible = false;
    this.trucks = FACE.fleets.map((f) => {
      const ai = new AiHauler(kit, f);
      ai.model.group.name = `face-truck-${f}`;
      this.group.add(ai.model.group);
      return { ai, fleet: f, state: 'away' as FaceState, bay: 0 as const, timer: 0, stopX: FACE.hold, body: ai.model.group.getObjectByName('adt-body') ?? null };
    });
    this.props.name = 'work-face-props';
    this.group.add(this.props, this.marks.group, this.slopeMarks.group);
    // The big rocks.
    const rockMat = new MeshStandardMaterial({ color: '#9a8e80', roughness: 0.95, vertexColors: true });
    FACE.rocks.forEach(([x, z, r], i) => {
      const m = new Mesh(boulder(40 + i), rockMat);
      m.name = 'face-rock';
      m.scale.set(r, r * 0.8, r * 1.1);
      m.rotation.y = i * 1.7;
      m.castShadow = true;
      this.props.add(m);
      this.rocks.push({ mesh: m, x, z, r });
    });
  }

  /** The bay's body middle (x). */
  static bayX(b: Bay): number {
    return FACE.stand.x + b * FACE.reach;
  }

  /**
   * Lay the face out on the ground (again: whatever was dug there is put back) and start: the first truck at the
   * hold point, the second coming up behind, the third away.
   */
  start(ground: FaceGround, w: World): void {
    const h = (x: number, z: number) => ground.height(x, z);
    this.lay(ground);
    this.stakeOut(h);
    this.buildProps(h);
    this.active = true;
    this.group.visible = true;
    this.calls = this.sent = 0;
    this.lastSent = 0;
    this.lastFleet = '';
    this.said = '';
    this.hornPending = false;
    const [a, b, c] = this.trucks;
    this.arrive(a, FACE.hold, w);
    this.arrive(b, FACE.hold - FACE.queue - 30, w);
    b.state = 'coming';
    b.stopX = NaN;
    c.ai.hide();
    c.state = 'away';
    c.bay = 0;
    c.timer = FACE.away * 0.6;
    this.settleRocks(h);
  }

  stop(): void {
    this.active = false;
    this.group.visible = false;
    for (const t of this.trucks) {
      t.ai.hide();
      t.state = 'away';
      t.bay = 0;
    }
  }

  /** A truck put on the lane at x, empty, waiting there (or told to come on). */
  private arrive(t: FaceTruck, x: number, w: World): void {
    t.ai.place(x, FACE.lane, -Math.PI / 2, w);
    t.ai.k.payload = 0;
    t.ai.k.tip = 0;
    t.ai.set('waiting');
    t.state = 'waiting';
    t.bay = 0;
    t.stopX = x;
  }

  // ---- the ground -------------------------------------------------------------------------------

  private lay(ground: FaceGround): void {
    const F = FACE.floor;
    const M = FACE.muck;
    const toeZ = FACE.stand.z + 2.47 + M.gap;
    const n = new Simplex(23);
    // The muckpile: a hip roof at the slope on the front and the ends, up to where it meets the face; rough.
    ground.sculpt(-M.half - 1, toeZ - 0.5, M.half + 1, toeZ + 14, (x, z, base) => {
      if (base > F + 9) return null;
      const top = F + Math.min(M.slope * (z - toeZ), M.slope * (M.half - Math.abs(x))) + M.rough * n.noise(x * 0.45, z * 0.45);
      const loose = top - base;
      if (loose < 0.03) return { firm: base, loose: 0 };
      return { firm: base, loose, soil: ROCK, lsoil: GRAVEL };
    });
    // The trench's ground and the spoil area: earth in place, as the bench was (dug there before: put back).
    const T = FACE.trench;
    const S = FACE.spoil;
    ground.sculpt(Math.min(T.x - 12, S.x0) - 1, S.z0 - 1, Math.max(T.x + 3, S.x1) + 1, T.z + 4, (_x, _z, base) => (base > F + 0.6 ? null : { firm: base, loose: 0, soil: SOIL }));
    // The bank of fill against the face's foot, its batter left proud and a little rough by the dozer that pushed it up; earth in front of it.
    const B = FACE.slope;
    const D: GradeTarget = { kind: 'slope', bm: [B.x, F, B.z], dir: [B.dir[0], B.dir[1]], depth: B.depth, slope: B.slope };
    const w = SLOPE.width + 4;
    const far = SLOPE.top + SLOPE.crest + 4;
    const n2 = new Simplex(31);
    ground.sculpt(B.x - w, B.z - 3, B.x + w, B.z + far, (x, z, base) => {
      const y = slopeBank(D, x, z, 0.08 * n2.noise(x * 0.7, z * 0.7));
      if (y <= base + 0.02 && base > F + 0.3) return null;
      return { firm: Math.max(base, y), loose: 0, soil: SOIL };
    });
  }

  /** The design trench staked out (its hub flush with the ground: rest the teeth beside it). */
  private stakeOut(h: (x: number, z: number) => number): void {
    const T = FACE.trench;
    this.design = { kind: 'trench', bm: [T.x, h(T.x, T.z), T.z], dir: [T.dir[0], T.dir[1]], depth: T.depth, slope: T.slope };
    this.marks.build(this.design, h, [FACE.stand.x, FACE.stand.z]);
    this.marks.drape(h);
    this.marks.group.visible = true;
    const B = FACE.slope;
    this.slope = { kind: 'slope', bm: [B.x, h(B.x, B.z), B.z], dir: [B.dir[0], B.dir[1]], depth: B.depth, slope: B.slope };
    this.slopeMarks.build(this.slope, h, [B.x, B.z - SLOPE.back]);
    this.slopeMarks.drape(h);
    this.slopeMarks.group.visible = true;
  }

  /** The spoil area's corner cones and its board; the hold point's board. */
  private buildProps(h: (x: number, z: number) => number): void {
    for (const o of [...this.props.children]) if (o.name !== 'face-rock') {
      this.props.remove(o);
      o.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.userData.own) {
          m.geometry.dispose();
          const mat = m.material as MeshStandardMaterial;
          mat.map?.dispose();
          mat.dispose();
        }
      });
    }
    const S = FACE.spoil;
    const cone = this.cone;
    const orange = this.orange;
    for (const [x, z] of [[S.x0, S.z0], [S.x1, S.z0], [S.x0, S.z1], [S.x1, S.z1]] as const) {
      const c = new Mesh(cone, orange);
      c.name = 'spoil-cone';
      c.position.set(x, h(x, z) + 0.35, z);
      this.props.add(c);
    }
    this.props.add(board(['SPOIL', 'trench spoil only'], S.x0 - 1.2, S.z0 + (S.z1 - S.z0) / 2, h, FACE.stand));
    this.props.add(board(['HOLD', 'wait for the horn'], FACE.hold + 4, FACE.lane - 3.2, h, { x: FACE.hold, z: FACE.lane }));
  }

  /** The big rocks sit in the muck as it is now (dug from under, they drop). */
  private settleRocks(h: (x: number, z: number) => number): void {
    for (const r of this.rocks) r.mesh.position.set(r.x, h(r.x, r.z) - r.r * 0.3, r.z);
  }

  /** Where the teeth ride on a big rock (its top there), or -Infinity. */
  hard(x: number, z: number): number {
    if (!this.active) return -Infinity;
    let top = -Infinity;
    for (const r of this.rocks) {
      const d = Math.hypot(x - r.x, z - r.z) / r.r;
      if (d < 1) top = Math.max(top, r.mesh.position.y + r.r * 0.8 * Math.sqrt(1 - d * d));
    }
    return top;
  }

  // ---- the trucks ---------------------------------------------------------------------------------

  /** The truck in a bay (backing in or loading), if any. */
  inBay(b: Bay): FaceTruck | null {
    return this.trucks.find((t) => t.bay === b && (t.state === 'spotting' || t.state === 'backing' || t.state === 'loading')) ?? null;
  }

  /** The truck at the hold point, ready to be called. */
  get waiting(): FaceTruck | null {
    return this.trucks.find((t) => t.state === 'waiting' && t.ai.arrived && Math.abs(t.ai.k.x - FACE.hold) < 1.5) ?? null;
  }

  /** Something on the move in the loading area (only one truck at a time manoeuvres there). */
  private get busy(): boolean {
    return this.trucks.some((t) => t.state === 'spotting' || t.state === 'backing' || (t.state === 'leaving' && t.ai.k.x < FACE.stand.x + FACE.reach + FACE.outR + 4));
  }

  /** The horn pressed (in the excavator): one blast, or the second of two. */
  horn(t: number): void {
    if (!this.active) return;
    if (this.hornPending && t - this.hornAt < FACE.double) {
      this.hornPending = false;
      if (!this.sendOff()) this.call(this.lastSide);
      return;
    }
    this.hornPending = true;
    this.hornAt = t;
  }

  /** Which side the bucket is on (set by the scene each frame: +1 east, -1 west). */
  lastSide: Bay = 1;

  /** One blast: the truck at the hold point pulls past and backs into the free bay. */
  call(side: Bay): string {
    const w = this.waiting;
    const free = !this.inBay(side) ? side : !this.inBay((-side) as Bay) ? ((-side) as Bay) : 0;
    let msg: string;
    if (!free) msg = 'Both bays have a truck: two blasts send the loaded one off first';
    else if (!w) msg = this.trucks.some((t) => t.state === 'coming' || t.state === 'waiting') ? 'No truck at the hold point yet: the next is on its way' : 'No truck waiting: the next one is still out on its haul';
    else if (this.busy) msg = 'A truck is moving in the loading area: call the next when it is clear';
    else {
      w.bay = free;
      w.state = 'spotting';
      w.ai.set('spotting');
      const bx = FaceSite.bayX(free);
      w.ai.go([[w.ai.k.x, FACE.lane], [bx + FACE.backR + LEN + 1, FACE.lane]], false, 4);
      this.calls++;
      msg = `Truck ${w.fleet} called: it pulls past and backs into the ${BAY_NAME[free]} bay`;
    }
    this.say(msg);
    return msg;
  }

  /** Two blasts: the truck in a bay with the most in it is loaded and pulls out. */
  sendOff(): boolean {
    const there = this.trucks.filter((t) => t.state === 'loading');
    if (!there.length) return false;
    const t = there.reduce((a, b) => (b.ai.k.payload > a.ai.k.payload ? b : a));
    const bx = FaceSite.bayX(t.bay as Bay);
    const k = t.ai.k;
    const R = FACE.outR;
    // (From behind the front axle along the bay: joined wherever the truck stands in it.)
    const z0 = this.bayZ - 0.3;
    const path: Path = [[bx, this.bayZ + 3], [bx, z0]];
    for (let i = 1; i <= 8; i++) {
      const a = Math.PI + (i / 8) * (Math.PI / 2);
      path.push([bx + R + R * Math.cos(a), z0 + R * Math.sin(a)]);
    }
    path.push([FACE.leave, z0 - R]);
    t.ai.go(path, false, 5);
    t.state = 'leaving';
    t.ai.set('leaving');
    this.sent++;
    this.lastSent = k.payload;
    this.lastFleet = t.fleet;
    this.onSent?.(t);
    this.say(`Truck ${t.fleet} sent off with ${k.payload.toFixed(1)} t · the next one: one blast`);
    return true;
  }

  /** Each frame. `dig`: the excavator's footprint and slew centre; `other`: the truck driven, if out. */
  update(t: number, dt: number, w: World, h: (x: number, z: number) => number, dig: Obstacle, other: Hauler | null): void {
    if (!this.active) return;
    if (this.hornPending && t - this.hornAt >= FACE.double) {
      this.hornPending = false;
      this.call(this.lastSide);
    }
    if (t - this.settleAt > 0.5) {
      this.settleAt = t;
      this.settleRocks(h);
    }
    // The queue at the hold point: the first there waits at it, the next 14 m behind.
    const queued = this.trucks.filter((q) => q.state === 'coming' || q.state === 'waiting').sort((a, b) => b.ai.k.x - a.ai.k.x);
    queued.forEach((q, i) => {
      const x = FACE.hold - i * FACE.queue;
      if (!(Math.abs(q.stopX - x) <= 0.5)) {
        q.stopX = x;
        q.ai.go([[q.ai.k.x, FACE.lane], [x, FACE.lane]], false, 4);
        q.state = 'coming';
        q.ai.set('coming');
      }
    });
    for (const q of this.trucks) {
      const ai = q.ai;
      if (q.state === 'away') {
        q.timer -= dt;
        if (q.timer <= 0) {
          this.arrive(q, FACE.arrive, w);
          q.state = 'coming';
          q.stopX = NaN;
        }
        continue;
      }
      const world = this.worldFor(w, q, dig, other);
      const hold = !ai.arrived && this.blocked(q, dig, other);
      ai.update(t, dt, world, hold);
      if (q.state === 'coming' && ai.arrived) {
        q.state = 'waiting';
        ai.set('waiting');
      } else if (q.state === 'spotting' && ai.arrived) {
        // Past the bay: back round into it (rear axle: an arc off the lane, then straight back).
        const bx = FaceSite.bayX(q.bay as Bay);
        const R = FACE.backR;
        const path: Path = [[bx + R + 1, FACE.lane], [bx + R, FACE.lane]];
        for (let i = 1; i <= 8; i++) {
          const a = (i / 8) * (Math.PI / 2);
          path.push([bx + R - R * Math.sin(a), FACE.lane + R - R * Math.cos(a)]);
        }
        path.push([bx, this.bayZ + LEN]);
        // (Slowly, and looking close behind: straight by the time it stops.)
        ai.go(path, true, 1.6, FACE.lookBack);
        q.state = 'backing';
        ai.set('backing');
      } else if (q.state === 'backing' && ai.arrived) {
        q.state = 'loading';
        ai.set('loading');
        this.say(`Truck ${q.fleet} in the ${BAY_NAME[q.bay as Bay]} bay: load it to ${FACE.target} t · two blasts when it is loaded`);
        this.onSpot?.(q);
      } else if (q.state === 'leaving' && (ai.arrived || ai.k.x > FACE.leave - 1)) {
        ai.hide();
        q.state = 'away';
        q.bay = 0;
        q.timer = FACE.away;
      }
    }
  }

  /** Called as a truck stops in its bay (the scene starts the scale on it). */
  onSpot: ((t: FaceTruck) => void) | null = null;
  /** Called as a truck is sent off loaded. */
  onSent: ((t: FaceTruck) => void) | null = null;
  /** Called with what the face says (a toast). */
  onSay: ((msg: string) => void) | null = null;

  private say(msg: string): void {
    this.said = msg;
    this.onSay?.(msg);
  }

  /** Anything close ahead of the truck's leading axle: the excavator (and its swing), another truck, the truck driven. */
  private blocked(q: FaceTruck, dig: Obstacle, other: Hauler | null): boolean {
    const a = q.ai.k;
    const rev = a.dir < 0;
    const lead = rev ? rearAxle(a) : { x: a.x, z: a.z };
    const yaw = rev ? a.yawR + Math.PI : a.yawF;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // (The excavator at its stand: its upper's swing, the tail's 2.9 m and a little; looked for close ahead only,
    // as a truck turning in reverse sweeps its far look-ahead over it.)
    const swing: Obstacle = { x: FACE.stand.x, z: FACE.stand.z, r: 3.2, y0: 0, y1: 0 };
    const atStand = Math.hypot(dig.x - FACE.stand.x, dig.z - FACE.stand.z) < 1.5;
    for (const d of [2, 4.5, 7]) {
      const px = lead.x + fx * d;
      const pz = lead.z + fz * d;
      if (atStand ? d < 5 && gapTo(swing, px, pz) < 0.4 : gapTo(dig, px, pz) < 1.2) return true;
      if (other && other.gap(px, pz) < 2) return true;
      for (const o of this.trucks) if (o !== q && o.state !== 'away' && o.ai.k.gap(px, pz) < 2) return true;
    }
    return false;
  }

  /** The world as a truck sees it: the ground, and the excavator and the other trucks to keep out of. */
  private worldFor(w: World, q: FaceTruck, dig: Obstacle, other: Hauler | null): World {
    if (this.aiWorldOf !== w) {
      this.aiWorld = Object.create(w) as World;
      this.aiWorld.obstacles = this.aiObs;
      this.aiWorldOf = w;
    }
    this.aiObs.length = 0;
    this.aiObs.push(dig);
    if (other) other.boxes(this.aiObs);
    for (const o of this.trucks) if (o !== q && o.state !== 'away') o.ai.k.boxes(this.aiObs);
    return this.aiWorld!;
  }

  /** The trucks out, for the machine driven to keep out of. */
  obstacles(out: Obstacle[]): void {
    if (!this.active) return;
    for (const q of this.trucks) if (q.state !== 'away') q.ai.k.boxes(out);
  }

  /** The bodies the bucket can tip into (the trucks in their bays), with their trucks. */
  bodies(out: Array<{ body: Object3D; k: Hauler; fleet: string }>): void {
    if (!this.active) return;
    for (const q of this.trucks) {
      if (q.state !== 'loading' && q.state !== 'backing') continue;
      if (q.body) out.push({ body: q.body, k: q.ai.k, fleet: q.fleet });
    }
  }

  /** The nearest truck's engine, as heard; false when none is out. */
  sound(out: MachineSound, x: number, z: number): boolean {
    let best: FaceTruck | null = null;
    let bd = Infinity;
    for (const q of this.trucks) {
      if (q.state === 'away') continue;
      const d = Math.hypot(q.ai.k.x - x, q.ai.k.z - z);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    if (!best) return false;
    best.ai.sound(out);
    return true;
  }

  /** In a word each (for the state): fleet:state[:bay:payload]. */
  summary(): string {
    return this.trucks.map((q) => `${q.fleet}:${q.state}${q.bay ? `:${q.bay > 0 ? 'E' : 'W'}` : ''}:${q.ai.k.payload.toFixed(1)}`).join(',');
  }

  /** The card's line. */
  line(): string {
    const loading = this.trucks.filter((q) => q.state === 'loading');
    const parts = loading.map((q) => `truck ${q.fleet} ${BAY_NAME[q.bay as Bay]} bay ${q.ai.k.payload.toFixed(1)} of ${FACE.target} t${q.ai.k.payload >= FACE.target - 0.5 ? ' (loaded: two blasts)' : ''}`);
    const w = this.waiting;
    if (w) parts.push(`truck ${w.fleet} waiting`);
    const moving = this.trucks.find((q) => q.state === 'spotting' || q.state === 'backing');
    if (moving) parts.push(`truck ${moving.fleet} backing in`);
    return `Work face: ${parts.length ? parts.join(' · ') : 'no truck here yet'} · horn: once call, twice send off`;
  }
}

/** A small board on two posts, its face to `look`. */
function board(lines: [string, string], x: number, z: number, h: (x: number, z: number) => number, look: { x: number; z: number }): Group {
  const g = new Group();
  g.name = `board-${lines[0].toLowerCase()}`;
  g.position.set(x, h(x, z), z);
  g.rotation.y = Math.atan2(look.x - x, look.z - z);
  const post = new BoxGeometry(0.08, 1.7, 0.08);
  const wood = new MeshStandardMaterial({ color: '#c9a77c', roughness: 0.9 });
  for (const s of [-0.5, 0.5]) {
    const p = new Mesh(post, wood);
    p.position.set(s, 0.85, 0);
    p.userData.own = true;
    g.add(p);
  }
  const [c, gc] = makeCanvas(256, 128);
  gc.fillStyle = '#f2d21b';
  gc.fillRect(0, 0, 256, 128);
  gc.fillStyle = '#141414';
  gc.fillRect(6, 6, 244, 4);
  gc.fillRect(6, 118, 244, 4);
  gc.textAlign = 'center';
  gc.textBaseline = 'middle';
  gc.font = '900 58px system-ui, sans-serif';
  gc.fillText(lines[0], 128, 50);
  gc.font = '700 24px system-ui, sans-serif';
  gc.fillText(lines[1], 128, 98);
  const panel = new Mesh(new PlaneGeometry(1.2, 0.6), new MeshStandardMaterial({ map: canvasTexture(c), roughness: 0.8, side: DoubleSide }));
  panel.position.set(0, 1.4, 0.05);
  panel.userData.own = true;
  g.add(panel);
  return g;
}

/**
 * The excavator's stand at the face, marked on the ground in AR (the shift's set-up, block E9): the two
 * tracks' outlines where they go, square to the face, and an arrow from the slew centre to the face (the
 * idlers' end). In its own frame (yaw 0 faces -Z); the mine places it at FACE.stand. Its material's colour
 * turns green when the machine is on it.
 */
export function standMarker(): Group {
  const g = new Group();
  g.name = 'shift-stand';
  const mat = new MeshBasicMaterial({ color: '#41f0ff', transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
  const strip = (w: number, l: number, x: number, z: number, rot = 0) => {
    const m = new Mesh(new PlaneGeometry(w, l), mat);
    m.rotation.set(-Math.PI / 2, 0, rot);
    m.position.set(x, 0.06, z);
    m.renderOrder = 5;
    g.add(m);
  };
  const L = 2 * (EX30.idlerZ + EX30.beltR);
  const W = EX30.shoe;
  const T = 0.09;
  for (const s of [-1, 1]) {
    const x = (s * EX30.gauge) / 2;
    strip(T, L, x - W / 2, 0);
    strip(T, L, x + W / 2, 0);
    strip(W + T, T, x, -L / 2);
    strip(W + T, T, x, L / 2);
  }
  // The arrow to the face, and the slew centre's cross.
  strip(T, 2.2, 0, -0.6);
  strip(T, 0.9, -0.3, -1.55, -Math.PI / 4);
  strip(T, 0.9, 0.3, -1.55, Math.PI / 4);
  strip(0.6, T, 0, 0.5);
  g.visible = false;
  return g;
}

/**
 * The pipe the crew lays in the trench once it is dug (block E10): a plastic pipe of `dia` (m) along the
 * trench's centre line, `len` long, its sections' joints. In its own frame: along local -Z from the origin
 * (the mine places it at the stretch's start, on the bottom, turned to the trench's way).
 */
export function trenchPipe(len: number, dia: number): Group {
  const g = new Group();
  g.name = 'trench-pipe';
  const mat = new MeshStandardMaterial({ color: '#3c4148', roughness: 0.55, metalness: 0 });
  const band = new MeshStandardMaterial({ color: '#2c3036', roughness: 0.6, metalness: 0 });
  const r = dia / 2;
  const body = new Mesh(new CylinderGeometry(r, r, len, 20, 1, false), mat);
  body.rotation.x = Math.PI / 2;
  body.position.set(0, r, -len / 2);
  g.add(body);
  // A socket every 2.5 m (the sections' joints).
  for (let a = 0; a <= len + 1e-6; a += 2.5) {
    const s = new Mesh(new CylinderGeometry(r * 1.12, r * 1.12, 0.22, 20), band);
    s.rotation.x = Math.PI / 2;
    s.position.set(0, r, -Math.min(a, len - 0.11));
    g.add(s);
  }
  g.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  g.visible = false;
  return g;
}
