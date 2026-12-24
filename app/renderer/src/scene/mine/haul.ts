import { BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Sprite, SpriteMaterial } from 'three';
import type { Dust } from './dust';
import type { Ground } from './ground';
import type { CardLine } from './guidance';
import { AiHauler, rearAxle } from './aitruck';
import { ADT, BODY_UP, type Hauler } from './hauler';
import { Loader, type Pose2 } from './loader';
import type { Kit } from './materials';
import { GRAVEL } from './soil';
import type { MachineSound } from './traffic';
import type { Obstacle, World } from './vehicle';
import type { Severity } from './assessment';
import { canvasTex } from './dozer';
import { clamp01, smoothstep } from './noise';
import { ROAD_LIMIT, speedLimit } from './zones';

/**
 * The haul drill, on the pit floor: drive the articulated truck to the wheel
 * loader, queue at the red bar while another truck (21) is being loaded and go
 * in at the loader's one blast, spot (front wheels on the green bar), stand in
 * neutral while it is loaded (four passes, the payload rising on the display),
 * check the payload is in its band (an overload: sound the horn, the loader
 * takes some back), haul it, tip it, lower the body before moving. Three loads,
 * each to a different dump: the bay (drive in, tip on level ground), a paddock
 * square (drive past, reverse the tail over the square beside the last heap),
 * and the edge (reverse square to the safety berm at a crest, stop short of it,
 * tip over the edge). Each scored on the spot, the payload, the check, where
 * the load landed (or how the truck stood at the berm) and how level it stood.
 *
 * Layout (mine frame, the floor is flat at about -75 m): the loader works the
 * muck pile against the west wall; the truck spots heading west beside it and
 * loads over its left side; the dumps are 80 to 110 m east: the bay, the
 * paddock south of it, the edge (a 6 m tip cut into the floor) north. Truck 21
 * tips on a stockpile north of the loader.
 */

const W = Math.PI / 2; // heading west
const E = -Math.PI / 2; // heading east
const S = Math.PI; // heading south (+z)
/** Front axle's stop bar at the loader, and where the truck starts (front axle). */
const SPOT = { x: -46.4, z: -172 };
const START = { x: 14, z: -172 };
/** The queue bar on the way in (front axle): wait here while the loader works another truck. */
export const QUEUE = { x: -16.4, z: -172 };
/** The muck pile (an ellipsoid of shot rock) and the loader's digging pose (hinge, facing the pile). */
const PILE = { x: -62, z: -160, rx: 9, rz: 10, ry: 5 };
const DIG: Pose2 = { x: -48.6, z: -163, yaw: W };
/** The dump bay: the front axle's stop bar (heading east) and where the load should land. */
const DUMP_X = 46;
const BAY_Z = -178;
const DROP = { dx: -11.5, hx: 3.5, hz: 3 };
/** Where the load lands behind the rear axle, tipped (m): the tail over the square puts the rear axle this far from its middle. */
const AXLE_TO_LOAD = 4.2;
/**
 * The paddock: squares in a row running north-south; a heap from the truck
 * before (north), the load goes in the next square south. The truck backs in
 * heading east (nose east, tail over the square).
 */
const PADDOCK = { x: 54, z: -164, half: 3, heaps: [-171] };
/**
 * The edge: a crest running east-west (z), the tip cut 6 m deep to the north,
 * the safety berm (windrow) along it on the floor side: 1 m high, more than
 * half the truck's wheel. The truck backs in heading south (tail to the berm).
 */
const EDGE = { z: -210, x0: 18, x1: 40, slot: 29, depth: 6 };
const BERM = { c: 1.7, hw: 1.7, h: 1.0 };
/** The berm's toe (the floor side), and the rear axle's stop: this far short of it. */
const TOE_Z = EDGE.z + BERM.c + BERM.hw;
const BERM_GAP = 1.0;

export type DumpKind = 'bay' | 'paddock' | 'edge';
/** Each load's dump, in order. */
export const DUMPS: readonly DumpKind[] = ['bay', 'paddock', 'edge'];
const DUMP_NAME: Record<DumpKind, string> = { bay: 'THE BAY', paddock: 'THE PADDOCK', edge: 'THE EDGE' };

/** A reverse dump: the heading, where the rear axle stops, where the front axle stops first (set up), and the way back. */
interface Backing {
  yaw: number;
  stop: { x: number; z: number };
  setup: { x: number; z: number };
  back: Array<[number, number]>;
}
const LEN = ADT.lf + ADT.lr + ADT.bogie; // front axle to the rear axle, straight (m)
const PAD_STOP = { x: PADDOCK.x + AXLE_TO_LOAD, z: PADDOCK.z };
const EDGE_STOP = { x: EDGE.slot, z: TOE_Z + BERM_GAP };
const EDGE_SETUP = { x: EDGE.slot + 10 + LEN, z: -190 };
const BACKING: Record<'paddock' | 'edge', Backing> = {
  paddock: {
    yaw: E,
    stop: PAD_STOP,
    setup: { x: PAD_STOP.x + LEN + 6.6, z: PADDOCK.z },
    back: [
      [PAD_STOP.x + 6.6, PADDOCK.z],
      [PAD_STOP.x, PADDOCK.z],
    ],
  },
  edge: {
    yaw: S,
    stop: EDGE_STOP,
    setup: EDGE_SETUP,
    // The rear axle swings north round a 10 m arc off the lane, then straight back to the stop.
    back: [
      ...Array.from({ length: 9 }, (_, i): [number, number] => {
        const a = (i / 8) * (Math.PI / 2);
        return [EDGE_SETUP.x - LEN - 10 * Math.sin(a), EDGE_SETUP.z - 10 + 10 * Math.cos(a)];
      }),
      [EDGE_STOP.x, EDGE_STOP.z],
    ],
  },
};
/** Truck 21: where it tips (rear axle; heading south, its stockpile behind it), and the stockpile. */
const AI_TIP = { x: -29.35, z: -210 };
const AI_STOCK = { x: -29.35, z: -216.5, rx: 5.5, rz: 4.5, ry: 3.2 };
/** Where it waits on its way back in, if the truck driven got to the loader first (front axle, heading south). */
const AI_HOLD = { x: AI_TIP.x, z: -180.5 };
/** Payload band (t) and how many loads. */
export const BAND: [number, number] = [35, 41];
const CYCLES = DUMPS.length;
/** How close the spot must be (m along, m across, rad off line). */
const SPOT_TOL = { along: 2.5, across: 1.5, yaw: (12 * Math.PI) / 180 };
const DUMP_TOL = { along: 3, across: 2, yaw: (15 * Math.PI) / 180 };
/** Backing in: across (m) and off square (rad); the paddock's along (m). */
const BACK_TOL = { along: 1.5, across: 1.6, yaw: (12 * Math.PI) / 180 };
/** Reversing faster than this (m/s) in the last 15 m to the stop costs. */
const REVERSE_SLOW = 6 / 3.6;
/** Loader to the truck: from the body's centreline to the loader's hinge, and back to where it waits. */
const LOADER_OUT = 4.82;
const LOADER_BACK = 7;

type Phase = 'toLoader' | 'loading' | 'loaded' | 'toDump' | 'backing' | 'dumping' | 'done';

interface CycleResult {
  kind: DumpKind;
  spot: number;
  payload: number;
  checked: boolean;
  /** The bay and the paddock: the load's middle from the mark (m); the edge: the rear axle short of the berm's toe (m). */
  dumpErr: number;
  /** Backing in: off square (deg); the berm touched, or climbed. */
  square: number;
  touched: boolean;
  climbed: boolean;
  level: number;
  time: number;
  score: number;
}

/** What the drill needs from the scene each frame. */
export interface HaulFrame {
  t: number;
  dt: number;
  truck: Hauler;
  world: World;
  /** The operator in the truck's seat, head on the payload display. */
  looking: boolean;
  /** The AR guidance is on (markings shown). */
  guidance: boolean;
}

export class HaulDrill {
  readonly group = new Group();
  readonly loader: Loader;
  /** Truck 21: queued for, given way to, loaded before or after the truck driven. */
  readonly ai: AiHauler;
  private readonly marks = new Group();
  /** The floating AR labels: they fade out close up, so they never fill the windscreen. */
  private readonly labels: Sprite[] = [];
  private readonly spotMark: Group;
  private readonly dumpMarks: Record<DumpKind, Group>;
  private readonly queueShut: Group;
  private readonly queueOpen: Group;
  active = false;
  phase: Phase = 'toLoader';
  cycle = 0;
  /** Chevrons to follow (mine frame x, z), and their colour. */
  route: Array<[number, number]> | null = null;
  routeColour = '#41f0ff';
  /** Speed limit where the truck is (km/h). */
  limit = ROAD_LIMIT;
  /** For the truck's payload display. */
  passes = 0;
  lastPass = 0;
  status = '';
  /** The loader is tooting (n short blasts) from then. */
  private tootAt = -10;
  private tootN = 2;
  /** Poured into the truck this frame (t): the scene makes it heard. */
  pour = 0;
  private pouring = false;
  private plan: number[] = [];
  private overloadCycle = 1;
  private skimming = false;
  private checked = false;
  private lookT = 0;
  private stillT = 0;
  private spotErr = { along: 0, across: 0 };
  private spotAt = { x: 0, z: 0 };
  private hint = '';
  private hintColour = '#ffb21a';
  private cycleStart = 0;
  /** The scene clock at the last update (a cycle's time runs from when it began, not from t = 0). */
  private now = 0;
  private maxRoll = 0;
  private dumpChunk = 0;
  private landX = 0;
  private landZ = 0;
  private landM = 0;
  private dumpedOutside = false;
  /** Backing in: the rear axle's stop at the tip (along: + past it), off square; the berm touched or climbed. */
  private backAlong = 0;
  private backSquare = 0;
  private touched = false;
  private climbed = false;
  /** Who the loader is loading: the truck driven, truck 21, or nobody. */
  private serving: 'me' | 'ai' | null = null;
  private aiPlan: number[] = [];
  private aiGoAt = 0;
  private aiDispatch = false;
  /** The queue was shut last frame; the truck driven pulled past the bar while it was. */
  private wasShut = false;
  private jumped = false;
  /** This cycle's route to the spot (the route shown stops at the queue bar while it is shut). */
  private inRoute: Array<[number, number]> = [];
  private aiWorld: World | null = null;
  private aiWorldOf: World | null = null;
  private readonly aiObs: Obstacle[] = [];
  readonly results: CycleResult[] = [];
  private current: Partial<CycleResult> = {};
  private seed = 1;
  /** Messages for the operator; charges and notes for an assessed run. */
  onToast: (msg: string) => void = () => {};
  onCharge: (rule: string, severity: Severity, text: string, cool: number) => void = () => {};
  onNote: (text: string) => void = () => {};
  /** The drill complete (the average score 0..1, the loads' time in s): the trainee's log. */
  onDone: (score: number, secs: number) => void = () => {};

  constructor(
    kit: Kit,
    private readonly ground: Ground,
    dust: Dust,
  ) {
    this.group.name = 'haul-drill';
    const h = (x: number, z: number) => ground.height(x, z);
    this.loader = new Loader(kit, h, dust);
    this.ai = new AiHauler(kit, '21');
    this.group.add(this.loader.group, this.ai.model.group, this.marks);
    this.loader.ready = this.nominalReady();
    this.loader.dig = DIG;
    this.loader.place(this.loader.ready);
    this.spotMark = this.spotMarking();
    this.dumpMarks = { bay: this.bayMarking(), paddock: this.paddockMarking(), edge: this.edgeMarking() };
    [this.queueShut, this.queueOpen] = this.queueMarking();
    this.marks.add(this.spotMark, this.queueShut, this.queueOpen, ...Object.values(this.dumpMarks));
    this.marks.visible = false;
    this.group.add(signPost(kit, h, -22, -177.5, 'LOADING ZONE', '10 km/h · queue at the bar till called'));
    this.group.add(signPost(kit, h, 30, -171, 'DUMP BAY', '10 km/h · tip on level ground'));
    this.group.add(signPost(kit, h, 40, -169.5, 'PADDOCK', 'back in · tail over the square'));
    this.group.add(signPost(kit, h, 12, -197, 'EDGE DUMP', 'back square to the berm · stop short'));
  }

  /** The muck pile in the ground, and the dumps laid out (again after the ground is reset). */
  heap(): void {
    this.ground.addMound(PILE.x, PILE.z, PILE.rx, PILE.rz, PILE.ry, 0.2, 31, 0.6, GRAVEL);
    this.layout();
  }

  get name(): string {
    return 'Haul cycle';
  }

  /** This load's dump. */
  get kind(): DumpKind {
    return DUMPS[Math.min(DUMPS.length - 1, this.cycle)];
  }

  /** The loader is working truck 21 (or it is on its way in): the truck driven waits at the queue bar. */
  get queueShutNow(): boolean {
    const s = this.ai.state;
    if (s === 'spotting' || s === 'loading') return true;
    if (s === 'leaving') return Math.hypot(this.ai.k.x - SPOT.x, this.ai.k.z - SPOT.z) < 16;
    return false;
  }

  /** Average score of the loads so far (0..1). */
  get score(): number {
    if (!this.results.length) return 0;
    return this.results.reduce((a, r) => a + r.score, 0) / this.results.length;
  }

  /** Lay the drill out and put the truck at its start, empty, body down; truck 21 at the loader, half loaded. */
  start(truck: Hauler, w: World): void {
    this.layout();
    this.active = true;
    this.cycle = 0;
    this.results.length = 0;
    this.overloadCycle = 1;
    truck.place(START.x, START.z, W, w);
    truck.payload = 0;
    truck.tip = 0;
    truck.dir = 0;
    const ld = this.loader;
    ld.ready = this.nominalReady();
    ld.place(ld.ready);
    ld.keepFull = true;
    // Truck 21 on the spot with its last pass to come.
    const ai = this.ai;
    ai.place(SPOT.x + 0.2, SPOT.z, W, w);
    ai.k.payload = 28 + Math.random();
    ai.set('loading');
    this.serveAi([9.3 + Math.random() * 0.6]);
    this.aiDispatch = false;
    ld.begin();
    this.beginCycle(this.now);
    this.wasShut = true;
    this.onToast('Haul drill: drive to the loader (chevrons) and queue at the red bar while it loads truck 21 · one blast: come in, stop with the front wheels on the green bar, N while it loads · E: forward · W gas · S brake');
  }

  /**
   * The dumps as laid out: the bay bare; the paddock bare but for the two heaps
   * tipped there before; the edge's cut and its berm; truck 21's stockpile.
   * A fresh start puts them back like this (on site a dozer would have pushed
   * the loads over the edge and trimmed the paddock), so each load lands on
   * ground as the drill expects.
   */
  private layout(): void {
    const g = this.ground;
    const flat = (_x: number, _z: number, base: number) => ({ firm: base, loose: 0 });
    g.sculpt(DUMP_X + DROP.dx - DROP.hx - 6, BAY_Z - DROP.hz - 4, DUMP_X + 3, BAY_Z + DROP.hz + 4, flat);
    g.sculpt(PADDOCK.x - 7, Math.min(...PADDOCK.heaps) - 5, PADDOCK.x + 11, PADDOCK.z + 5, flat);
    PADDOCK.heaps.forEach((z, i) => g.addMound(PADDOCK.x + (i ? 0.3 : -0.2), z, 2.9, 2.6, 1.5, 0.1 + i * 0.3, 70 + i, 0, GRAVEL));
    g.sculpt(EDGE.x0 - 4, EDGE.z - 16, EDGE.x1 + 4, TOE_Z + 1, (x, z, base) => ({ firm: base - edgeCut(x, z) + bermAt(x, z), loose: 0 }));
    g.sculpt(AI_STOCK.x - 8, AI_STOCK.z - 7, AI_STOCK.x + 8, AI_STOCK.z + 7, flat);
    g.addMound(AI_STOCK.x, AI_STOCK.z, AI_STOCK.rx, AI_STOCK.rz, AI_STOCK.ry, 0, 77, 0.3, GRAVEL);
    g.flush();
  }

  /**
   * ⌫: this load again, from the drill's start, empty (the loads already dumped stay as scored;
   * ⇧T lays the whole drill out again). After the last load it only takes the truck back.
   */
  retry(truck: Hauler, w: World): void {
    truck.place(START.x, START.z, W, w);
    truck.payload = 0;
    truck.tip = 0;
    truck.dir = 0;
    if (!this.active || this.phase === 'done') return;
    const ld = this.loader;
    if (this.serving === 'me') {
      this.serving = null;
      ld.order = ld.skimOrder = 0;
      ld.dumpAt = null;
    }
    if (this.serving !== 'ai') {
      ld.ready = this.nominalReady();
      ld.place(ld.ready);
    }
    ld.keepFull = true;
    ld.begin();
    this.beginCycle(this.now, true);
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.route = null;
    this.marks.visible = false;
    this.loader.park();
    this.ai.hide();
    this.serving = null;
    this.status = '';
  }

  private beginCycle(t: number, fromStart = false): void {
    this.phase = 'toLoader';
    this.passes = 0;
    this.lastPass = 0;
    this.checked = false;
    this.skimming = false;
    this.lookT = 0;
    this.stillT = 0;
    this.maxRoll = 0;
    this.dumpChunk = 0;
    this.landX = this.landZ = this.landM = 0;
    this.dumpedOutside = false;
    this.backAlong = this.backSquare = 0;
    this.touched = this.climbed = false;
    this.jumped = false;
    this.current = {};
    this.cycleStart = t;
    this.inRoute = this.cycle === 0 || fromStart ? [[START.x, START.z], [SPOT.x, SPOT.z]] : this.returnRoute(DUMPS[this.cycle - 1]);
    this.route = this.queueShutNow ? this.toQueue() : this.inRoute;
    this.routeColour = '#41f0ff';
    this.showDump(null);
  }

  /** The way in, stopping at the queue bar. */
  private toQueue(): Array<[number, number]> {
    const r = this.inRoute.slice(0, -1);
    while (r.length > 1 && r[r.length - 1][0] < QUEUE.x + 2) r.pop();
    r.push([QUEUE.x, QUEUE.z]);
    return r;
  }

  /** The loader's waiting pose beside the spot, for a truck standing on it as marked. */
  private nominalReady(): Pose2 {
    return this.readyFor(SPOT.x + ADT.lf + ADT.lr + ADT.loadZ, SPOT.z, W);
  }

  /** The loader's hinge when tipping into a body at (bx, bz) heading yaw (from the truck's left), and where it waits. */
  private dumpPose(bx: number, bz: number, yaw: number): Pose2 {
    const nx = -Math.cos(yaw);
    const nz = Math.sin(yaw);
    return { x: bx + nx * LOADER_OUT, z: bz + nz * LOADER_OUT, yaw: Math.atan2(nx, nz) };
  }

  private readyFor(bx: number, bz: number, yaw: number): Pose2 {
    const u = this.dumpPose(bx, bz, yaw);
    return { x: u.x - Math.sin(u.yaw) * -LOADER_BACK, z: u.z - Math.cos(u.yaw) * -LOADER_BACK, yaw: u.yaw };
  }

  /** Point the loader at a truck standing on the spot. */
  private aimAt(k: Hauler): void {
    const bx = k.rx + Math.sin(k.yawR) * ADT.loadZ;
    const bz = k.rz + Math.cos(k.yawR) * ADT.loadZ;
    this.loader.dumpAt = this.dumpPose(bx, bz, k.yawR);
    this.loader.ready = this.readyFor(bx, bz, k.yawR);
  }

  /** Load truck 21 (passes in t). */
  private serveAi(passes: number[]): void {
    this.serving = 'ai';
    this.aiPlan = passes;
    this.aimAt(this.ai.k);
    this.loader.order = this.aiPlan.shift() ?? 0;
    this.loader.keepFull = true;
    this.loader.hold = false;
  }

  /** The truck sounded its horn: overloaded, the loader comes back to take some off. */
  horn(truck: Hauler): void {
    if (!this.active || this.phase !== 'loaded' || this.skimming) return;
    if (truck.payload <= BAND[1] + 0.05) return;
    this.skimming = true;
    this.loader.skimOrder = truck.payload - (BAND[0] + BAND[1]) / 2 - 0.4;
    this.onToast('Horn heard: the loader is coming back to skim the load');
  }

  /** The loader's horn: two short blasts (done, go), or one (come in). */
  tooting(t: number): boolean {
    const d = t - this.tootAt;
    return (d >= 0 && d < 0.28) || (this.tootN > 1 && d >= 0.45 && d < 0.75);
  }

  private toot(t: number, n: number): void {
    this.tootAt = t;
    this.tootN = n;
  }

  obstacles(out: Obstacle[]): void {
    this.loader.boxes(out);
    this.ai.boxes(out);
  }

  /** The loader's two halves (its name aside, as in obstacles()). */
  loaderBoxes(out: Obstacle[]): void {
    this.loader.boxes(out);
  }

  /** The loader heard (if it is closer than whatever else fills its voice). */
  sound(out: MachineSound): void {
    this.loader.sound(out);
  }

  /** Truck 21's engine, as heard; false when it is not out. */
  aiSound(out: MachineSound): boolean {
    if (!this.active || !this.ai.active) return false;
    this.ai.sound(out);
    return true;
  }

  update(f: HaulFrame): void {
    const { t, dt, truck: k } = f;
    this.now = t;
    this.pour = 0;
    if (!this.active) {
      // Parked, it is still while nothing moves it.
      if (!this.loader.idle || f.t < 1) this.loader.update(t, dt);
      return;
    }
    this.marks.visible = f.guidance;
    for (const l of this.labels) {
      const d = Math.hypot(l.position.x - k.x, l.position.z - k.z);
      (l.material as SpriteMaterial).opacity = Math.min(1, Math.max(0, (d - 10) / 8));
    }
    const ld = this.loader;
    const sp = Math.abs(k.v);
    this.stillT = sp < 0.05 ? this.stillT + dt : 0;
    const fx = k.x;
    const fz = k.z;
    // The speed zones (zones.ts): 10 km/h round the loader and the dump, the road limit between.
    this.limit = speedLimit('truck', fx, fz).limit;
    const neutral = k.dir === 0 || !k.engaged;
    const shut = this.queueShutNow;
    this.queueShut.visible = shut && this.phase === 'toLoader';
    this.queueOpen.visible = !shut && this.phase === 'toLoader';

    // Truck 21 being loaded: what the bucket pours goes into it; done, two blasts and it goes.
    if (this.serving === 'ai') {
      const a = this.ai.k;
      if (ld.poured > 0) {
        a.payload += ld.poured;
        a.shake = Math.min(1.2, a.shake + ld.poured * 0.06);
      }
      if (ld.passDone) {
        if (this.aiPlan.length) ld.order = this.aiPlan.shift()!;
        else {
          this.serving = null;
          ld.dumpAt = null;
          ld.ready = this.nominalReady();
          this.toot(t, 2);
          this.aiGoAt = t + 1.4;
        }
      }
    }

    switch (this.phase) {
      case 'toLoader': {
        const e = this.errors(fx, fz, k.yawR, SPOT.x, SPOT.z, W);
        const d = Math.hypot(fx - SPOT.x, fz - SPOT.z);
        // The queue: shut while truck 21 is in; one blast when the loader is ready for this one.
        if (shut && !this.wasShut) {
          this.route = this.toQueue();
          this.onToast('Truck 21 is going in to the loader first: wait at the red queue bar');
        } else if (!shut && this.wasShut) {
          this.route = this.inRoute;
          this.toot(t, 1);
          this.onToast('Loader: one blast · come in and spot');
          this.onNote(`Haul ${this.cycle + 1}: called in by the loader`);
        }
        const past = fx < QUEUE.x - 1.5 && fx > SPOT.x - 6 && Math.abs(fz - SPOT.z) < 12;
        if (shut && past && !this.jumped) {
          this.jumped = true;
          this.onCharge('queue-jump', 'moderate', 'Pulled in to the loader before it called you in (truck 21 still there)', 0);
        }
        this.status = shut ? 'QUEUE · WAIT' : d > 30 ? 'TO THE LOADER' : 'SPOT AT THE LOADER';
        this.hintColour = '#41f0ff';
        if (shut) {
          const q = fx - QUEUE.x;
          this.hintColour = past ? '#ff6a5a' : '#ffb21a';
          this.hint = past ? 'Past the queue bar: stop, the loader has not called you in' : q > 14 ? `Truck 21 at the loader: queue at the red bar · ${q.toFixed(0)} m` : `Queue: stop at the red bar · wait for one blast from the loader`;
        } else if (d > 14) this.hint = `Drive to the loader · ${d.toFixed(0)} m · ${this.limit} km/h`;
        else if (this.stillT < 0.8) this.hint = e.along < -0.3 ? `Stop with the front wheels on the green bar · ${(-e.along).toFixed(1)} m` : `Past the bar ${e.along.toFixed(1)} m`;
        else {
          const ok = Math.abs(e.along) <= SPOT_TOL.along && Math.abs(e.across) <= SPOT_TOL.across && Math.abs(e.yaw) < SPOT_TOL.yaw && Math.abs(k.phi) < 0.18;
          if (!ok) {
            this.hintColour = '#ffb21a';
            this.hint =
              Math.abs(e.yaw) >= SPOT_TOL.yaw || Math.abs(k.phi) >= 0.18
                ? 'Not straight beside the loader: pull forward straight and stop again'
                : e.along > SPOT_TOL.along
                  ? `${e.along.toFixed(1)} m past the bar: reverse a little (Q to R)`
                  : e.along < -SPOT_TOL.along
                    ? `${(-e.along).toFixed(1)} m short of the bar: creep forward`
                    : `${Math.abs(e.across).toFixed(1)} m off the line: pull round and spot again`;
          } else if (!neutral) {
            this.hint = 'Spotted · select N (N, or Q from F) and keep the brake: the loader will not come in otherwise';
            this.hintColour = '#ffb21a';
          } else if (this.serving === null) {
            // Spotted: the loader comes in to this truck.
            this.spotErr = { along: e.along, across: e.across };
            this.spotAt = { x: fx, z: fz };
            this.current.spot = Math.hypot(e.along, e.across);
            this.aimAt(k);
            this.serving = 'me';
            this.planPasses();
            ld.order = this.plan.shift() ?? 0;
            ld.keepFull = true;
            this.phase = 'loading';
            this.route = null;
            this.onToast(`Spotted (${this.current.spot.toFixed(1)} m off the mark) · stay in N, brake on, still: the loader is coming`);
            this.onNote(`Haul ${this.cycle + 1}: spotted ${this.current.spot.toFixed(1)} m off the mark`);
          }
        }
        break;
      }
      case 'loading':
      case 'loaded': {
        const moved = Math.hypot(fx - this.spotAt.x, fz - this.spotAt.z);
        ld.hold = sp > 0.15 || !neutral;
        if (sp > 0.3 && ld.atTruck) this.onCharge('moved-loading', 'major', 'Moved the truck while the loader was at it', 8);
        // The loader's bucket into the body, and back out of it.
        if (ld.poured > 0) {
          if (!this.pouring) {
            this.pouring = true;
            this.passes++;
            this.lastPass = 0;
          }
          k.payload += ld.poured;
          this.lastPass += ld.poured;
          this.pour = ld.poured;
          k.shake = Math.min(1.2, k.shake + ld.poured * 0.06);
        } else this.pouring = false;
        if (ld.taken > 0) {
          k.payload = Math.max(0, k.payload - ld.taken);
          k.shake = Math.min(1.2, k.shake + ld.taken * 0.04);
        }
        if (this.phase === 'loading') {
          this.status = `LOADING · PASS ${Math.min(4, this.passes + (ld.busy ? 1 : 0))}`;
          this.hint = ld.hold && ld.atTruck ? 'Keep still: the loader is at the truck' : 'Being loaded: N, brake on, keep still · watch the payload rise';
          this.hintColour = ld.hold && ld.atTruck ? '#ff6a5a' : '#41f0ff';
          if (ld.passDone) {
            if (this.plan.length) ld.order = this.plan.shift()!;
            else {
              this.phase = 'loaded';
              this.toot(t, 2);
              const over = k.payload > BAND[1] + 0.05;
              ld.keepFull = !over;
              this.onToast(over ? `Loader: done (toot toot) · the display says ${k.payload.toFixed(1)} t: check it` : `Loader: done (toot toot) · ${k.payload.toFixed(1)} t · check the payload display, then E and go`);
            }
          }
        } else {
          const over = k.payload > BAND[1] + 0.05;
          this.status = over ? 'OVERLOAD · SIGNAL' : 'LOADED · GO';
          if (this.skimming && ld.passDone) {
            this.skimming = false;
            ld.keepFull = true;
            this.toot(t, 2);
            this.onToast(`Skimmed: ${k.payload.toFixed(1)} t · in band now`);
          }
          if (f.looking) this.lookT += dt;
          if (!this.checked && this.lookT > 0.8) {
            this.checked = true;
            this.onToast(`Payload checked: ${k.payload.toFixed(1)} t (band ${BAND[0]}–${BAND[1]} t)${over ? ' · OVERLOADED: sound the horn (Space)' : ''}`);
          }
          this.hintColour = over ? '#ff6a5a' : '#41f08a';
          this.hint = this.skimming
            ? 'The loader is taking some back off: keep still'
            : over
              ? `OVERLOADED ${k.payload.toFixed(1)} t (max ${BAND[1]}) · horn (Space) for the loader to skim it`
              : this.checked
                ? `${k.payload.toFixed(1)} t in band · E (forward), then haul to ${DUMP_NAME[this.kind].toLowerCase()}`
                : 'Loaded · look at the payload display on the right pillar';
        }
        // Gone from the loader: the haul starts, ready or not.
        if (moved > 4) {
          if (this.phase === 'loading') this.onCharge('left-early', 'moderate', 'Drove off before the loader signalled it was done', 0);
          ld.order = 0;
          ld.skimOrder = 0;
          this.plan.length = 0;
          if (!this.checked) this.onCharge('payload-check', 'minor', 'Left the loader without checking the payload display', 0);
          if (k.payload > BAND[1] + 0.05) this.onCharge('overload', 'major', `Hauled an overload (${k.payload.toFixed(1)} t, max ${BAND[1]} t)`, 0);
          else if (k.payload < BAND[0] - 0.05) this.onCharge('underload', 'minor', `Hauled short (${k.payload.toFixed(1)} t, band from ${BAND[0]} t)`, 0);
          this.current.payload = k.payload;
          this.current.checked = this.checked;
          this.phase = 'toDump';
          this.serving = null;
          ld.dumpAt = null;
          ld.hold = false;
          ld.ready = this.nominalReady();
          this.route = this.dumpRoute(this.kind, fx, fz);
          this.routeColour = '#ffb21a';
          this.showDump(this.kind);
          this.onNote(`Haul ${this.cycle + 1}: left the loader with ${k.payload.toFixed(1)} t${this.checked ? '' : ' (not checked)'}`);
        }
        break;
      }
      case 'toDump': {
        const kind = this.kind;
        this.status = `TO ${DUMP_NAME[kind]}`;
        this.hintColour = '#ffb21a';
        if (kind === 'bay') {
          const e = this.errors(fx, fz, k.yawR, DUMP_X, BAY_Z, E);
          const d = Math.hypot(fx - DUMP_X, fz - BAY_Z);
          this.hint = d > 14 ? `Haul to the dump bay · ${d.toFixed(0)} m · ${this.limit} km/h` : this.stillT > 0.5 && Math.abs(e.along) <= DUMP_TOL.along ? 'At the bay: brake on, raise the body (↑ hold)' : `Front wheels on the green bar · ${(-e.along).toFixed(1)} m`;
          if (k.tip > BODY_UP) {
            const ok = Math.abs(e.along) <= DUMP_TOL.along && Math.abs(e.across) <= DUMP_TOL.across && Math.abs(e.yaw) < DUMP_TOL.yaw;
            this.dumpedOutside = !ok;
            if (!ok) this.onCharge('dump-outside', 'moderate', 'Tipped outside the dump bay', 0);
            this.phase = 'dumping';
            this.route = null;
          }
          break;
        }
        const b = BACKING[kind];
        const d = Math.hypot(fx - b.setup.x, fz - b.setup.z);
        const what = kind === 'paddock' ? 'past the square' : 'past the slot';
        this.hint = d > 14 ? `Haul to ${DUMP_NAME[kind].toLowerCase()} · ${d.toFixed(0)} m · ${this.limit} km/h` : this.stillT > 0.4 ? 'Stopped · Q to R (three blasts), look behind, then back in' : `Drive on ${what} to the cyan bar · ${d.toFixed(1)} m`;
        if (k.dir < 0 && d < 25) {
          this.phase = 'backing';
          this.route = b.back;
          this.onToast(kind === 'paddock' ? 'Reversing: tail over the orange square, rear wheels stop on the green bar' : 'Reversing to the edge: square to the berm, rear wheels stop on the green bar, short of the berm');
        }
        if (k.tip > BODY_UP) this.tipAt(k);
        break;
      }
      case 'backing': {
        const kind = this.kind as 'paddock' | 'edge';
        const g = this.backErrors(k, kind);
        const togo = -g.along;
        this.status = `REVERSING · ${Math.max(0, togo).toFixed(1)} m`;
        if (kind === 'edge') {
          const ra = rearAxle(k);
          const rise = Math.max(bermAt(ra.x, ra.z), bermAt(ra.x, ra.z - 0.45));
          if (rise > 0.12 && !this.touched) {
            this.touched = true;
            this.onCharge('berm-touch', 'minor', 'Backed into the safety berm (it is not a wheel stop)', 0);
          }
          if ((rise > 0.45 || k.blocked === 'edge') && !this.climbed) {
            this.climbed = true;
            this.onCharge('berm-climb', 'critical', 'Reversed up onto the safety berm at the edge', 0);
          }
        }
        if (k.v < -REVERSE_SLOW && togo < 15) this.onCharge('reverse-fast', 'minor', `Reversed too fast toward the dump (${(-k.v * 3.6).toFixed(0)} km/h, walking pace there)`, 10);
        const sq = (Math.abs(g.yaw) * 180) / Math.PI;
        const berm = kind === 'edge' ? BERM_GAP - g.along : 0;
        if (this.climbed) {
          this.hintColour = '#ff6a5a';
          this.hint = 'ON THE BERM · stop, pull forward off it';
        } else if (this.stillT > 0.5 && togo < BACK_TOL.along && togo > (kind === 'edge' ? -BERM_GAP : -BACK_TOL.along)) {
          this.hintColour = '#41f08a';
          this.hint = `Stopped${kind === 'edge' ? ` ${Math.max(0, berm).toFixed(1)} m from the berm` : ''} · ${sq.toFixed(0)}° off square · brake on, raise the body (↑ hold)`;
        } else {
          this.hintColour = '#ffb21a';
          this.hint = togo > 0 ? `Back in · rear wheels ${togo.toFixed(1)} m to the green bar · ${sq.toFixed(0)}° off square · walking pace` : `${(-togo).toFixed(1)} m past the bar${kind === 'edge' ? ' · on the berm' : ''}: pull forward a little`;
        }
        if (k.tip > BODY_UP) this.tipAt(k);
        break;
      }
      case 'dumping': {
        this.status = k.payload > 0.3 ? 'DUMPING' : 'BODY DOWN';
        if (k.tip > 0.35) this.maxRoll = Math.max(this.maxRoll, Math.abs(k.rollR));
        // Where the load lands: heaps building up behind the tail.
        if (k.spilled > 0) {
          this.dumpChunk += k.spilled;
          const bx = k.landing.x + Math.sin(k.yawR) * 1.2;
          const bz = k.landing.z + Math.cos(k.yawR) * 1.2;
          this.landX += bx * k.spilled;
          this.landZ += bz * k.spilled;
          this.landM += k.spilled;
          if (this.dumpChunk >= 1.6) this.dropChunk(bx, bz, k.yawR);
        }
        this.hintColour = k.payload > 0.3 ? '#41f0ff' : '#ffb21a';
        this.hint = k.payload > 0.3 ? (k.tip < 0.5 ? 'Raise the body (↑ hold): the load slides out past 30°' : `Tipping · ${k.payload.toFixed(1)} t left · keep it level`) : 'Empty · lower the body fully (↓) before you move';
        if (k.payload <= 0.3 && k.tip < BODY_UP * 0.6) this.finishDump(t, k);
        else if (k.payload > 0.3 && k.tip < BODY_UP * 0.6 && this.fromDump(k) > 8) {
          this.onCharge('part-dump', 'moderate', `Drove off with ${k.payload.toFixed(1)} t still in the body`, 0);
          this.finishDump(t, k);
        }
        break;
      }
      case 'done':
        this.status = 'DRILL DONE';
        break;
    }
    this.wasShut = shut;
    this.updateAi(f);
    ld.update(t, dt);
  }

  /** Backing in: the rear axle against its stop (along: + further back than it), off square (rad). */
  private backErrors(k: Hauler, kind: 'paddock' | 'edge'): { along: number; across: number; yaw: number } {
    const b = BACKING[kind];
    const ra = rearAxle(k);
    const bx = Math.sin(b.yaw);
    const bz = Math.cos(b.yaw);
    const dx = ra.x - b.stop.x;
    const dz = ra.z - b.stop.z;
    let dy = k.yawR - b.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    return { along: dx * bx + dz * bz, across: dx * -bz + dz * bx, yaw: dy };
  }

  /** The body going up at a reverse dump: was the truck where it should be? */
  private tipAt(k: Hauler): void {
    const kind = this.kind as 'paddock' | 'edge';
    const g = this.backErrors(k, kind);
    this.backAlong = g.along;
    this.backSquare = (Math.abs(g.yaw) * 180) / Math.PI;
    const square = Math.abs(g.across) <= BACK_TOL.across && Math.abs(g.yaw) < BACK_TOL.yaw;
    if (kind === 'paddock') {
      const ok = square && Math.abs(g.along) <= BACK_TOL.along;
      this.dumpedOutside = !ok;
      if (!ok) this.onCharge('dump-outside', 'moderate', 'Tipped outside the paddock square', 0);
    } else {
      const short = BERM_GAP - g.along;
      const ok = square && short >= -0.3 && short <= 3.5;
      this.dumpedOutside = !ok;
      if (!ok) this.onCharge('dump-outside', 'moderate', short > 3.5 ? `Tipped ${short.toFixed(1)} m short of the berm: the load stays on the tip head` : 'Tipped off the edge dump slot', 0);
    }
    this.phase = 'dumping';
    this.route = null;
  }

  /** How far the truck is from where it tips this load (m). */
  private fromDump(k: Hauler): number {
    if (this.kind === 'bay') return Math.hypot(k.x - DUMP_X, k.z - BAY_Z);
    const b = BACKING[this.kind as 'paddock' | 'edge'];
    const ra = rearAxle(k);
    return Math.hypot(ra.x - b.stop.x, ra.z - b.stop.z);
  }

  /** Truck 21's day: loaded, away to its stockpile (backing up to it), tip, park; sent back in for the last load. */
  private updateAi(f: HaulFrame): void {
    const ai = this.ai;
    if (!ai.active) return;
    const k = f.truck;
    const a = ai.k;
    let lift = 0;
    switch (ai.state) {
      case 'loading':
        if (this.serving !== 'ai' && f.t >= this.aiGoAt) {
          ai.set('leaving');
          ai.go(this.aiExit(), false, 3.2);
        }
        break;
      case 'leaving':
        if (ai.arrived) {
          ai.set('backing');
          ai.go(AI_BACK, true, 1.5);
        }
        break;
      case 'backing':
        if (ai.arrived) ai.set('tipping');
        break;
      case 'tipping': {
        const empty = a.payload < 0.2;
        lift = empty ? -1 : a.tip < 1.0 ? 1 : 0;
        if (empty && a.tip < 0.001) {
          ai.set('parked');
          a.dir = 1;
        }
        break;
      }
      case 'parked':
        if (this.aiDispatch) {
          this.aiDispatch = false;
          ai.set('coming');
          ai.go(AI_COME, false, 3.2);
        }
        break;
      case 'coming':
      case 'waiting':
        // At its hold point: in to the loader, unless the truck driven is there first (then it waits its turn).
        if (ai.arrived) {
          if (this.aheadOfAi(k)) {
            if (ai.state === 'coming') this.onNote('Truck 21 gave way at the loader: you were there first');
            ai.set('waiting');
          } else {
            ai.set('spotting');
            ai.go(AI_IN, false, 2.6);
          }
        }
        break;
      case 'spotting':
        if (ai.arrived) {
          ai.set('loading');
          a.dir = 0;
          this.serveAi([9.2, 9.6, 9.4].map((m) => m + Math.random() * 0.4));
        }
        break;
    }
    ai.update(f.t, f.dt, this.worldForAi(f.world, k), !ai.arrived && this.inAiWay(k), lift);
    // Its last load done before the truck driven starts tipping the second: off it goes for another.
    if (this.cycle === 1 && this.phase === 'dumping' && ai.state === 'parked' && !this.aiDispatch && !this.aiSent) {
      this.aiSent = true;
      this.aiDispatch = true;
    }
  }

  private aiSent = false;

  /** The truck driven at the loader, or queued close to it: truck 21 gives way. */
  private aheadOfAi(k: Hauler): boolean {
    if (this.phase === 'loading' || this.phase === 'loaded') return true;
    if (this.phase === 'toDump') return Math.hypot(k.x - SPOT.x, k.z - SPOT.z) < 26;
    return this.phase === 'toLoader' && Math.hypot(k.x - SPOT.x, k.z - SPOT.z) < 34;
  }

  /** The truck driven a few metres ahead of where truck 21 is going: it stops. */
  private inAiWay(k: Hauler): boolean {
    const a = this.ai.k;
    const rev = a.dir < 0;
    const lead = rev ? rearAxle(a) : { x: a.x, z: a.z };
    const yaw = rev ? a.yawR + Math.PI : a.yawF;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    for (const d of [2, 5, 8, 11]) if (k.gap(lead.x + fx * d, lead.z + fz * d) < 2.4) return true;
    return false;
  }

  /** The world as truck 21 sees it: the ground, and the truck driven to keep out of. */
  private worldForAi(w: World, k: Hauler): World {
    if (this.aiWorldOf !== w) {
      this.aiWorld = Object.create(w) as World;
      this.aiWorld.obstacles = this.aiObs;
      this.aiWorldOf = w;
    }
    this.aiObs.length = 0;
    k.boxes(this.aiObs);
    return this.aiWorld!;
  }

  /** Truck 21 from the spot to where it backs up to its stockpile: a U-turn to the north, then east. */
  private aiExit(): Array<[number, number]> {
    const a = this.ai.k;
    const pts: Array<[number, number]> = [[a.x, a.z]];
    for (let i = 0; i <= 8; i++) {
      const ang = (i / 8) * Math.PI;
      pts.push([SPOT.x - 2 - 11 * Math.sin(ang), SPOT.z - 11 + 11 * Math.cos(ang)]);
    }
    pts.push([-30, -193], [AI_BACK[0][0] + LEN, AI_BACK[0][1]]);
    return pts;
  }

  /**
   * The loads for this truck: four passes to a total in the band, a little
   * different each time; on the second load the loader overfills it (the last
   * pass too big), to be caught on the display.
   */
  private planPasses(): void {
    const over = this.cycle === this.overloadCycle;
    const total = over ? 43 + Math.random() * 1.4 : 36.6 + Math.random() * 3.2;
    const n = 4;
    const p: number[] = [];
    let sum = 0;
    for (let i = 0; i < n - 1; i++) {
      const m = total / n + (Math.random() - 0.5) * 1.2 - (over ? 0.4 : 0);
      p.push(m);
      sum += m;
    }
    p.push(total - sum);
    this.plan = p;
  }

  private finishDump(t: number, k: Hauler): void {
    if (this.dumpChunk > 0.2) this.dropChunk(this.landX / Math.max(1e-3, this.landM), this.landZ / Math.max(1e-3, this.landM), k.yawR);
    this.ground.flush();
    const kind = this.kind;
    const c = this.current;
    c.kind = kind;
    c.level = (this.maxRoll * 180) / Math.PI;
    c.time = t - this.cycleStart;
    c.square = kind === 'bay' ? 0 : this.backSquare;
    c.touched = this.touched;
    c.climbed = this.climbed;
    let dump: number;
    if (kind === 'edge') {
      // How the truck stood at the berm: close to it (not on it), square to it.
      const short = BERM_GAP - this.backAlong;
      c.dumpErr = short;
      const stop = this.climbed ? 0 : this.touched ? 0.5 : short <= 1.6 ? 1 : Math.max(0, 1 - (short - 1.6) / 3);
      dump = this.dumpedOutside ? Math.min(0.3, stop) : stop * (1 - 0.5 * Math.min(1, c.square / 15));
    } else {
      const cx = kind === 'bay' ? DUMP_X + DROP.dx : PADDOCK.x;
      const cz = kind === 'bay' ? BAY_Z : PADDOCK.z;
      const lx = this.landM > 0 ? this.landX / this.landM : cx;
      const lz = this.landM > 0 ? this.landZ / this.landM : cz;
      const err = this.dumpedOutside ? Math.max(4, Math.hypot(lx - cx, lz - cz)) : Math.hypot(lx - cx, lz - cz);
      c.dumpErr = err;
      dump = 1 - Math.min(1, err / 4);
    }
    const spot = 1 - Math.min(1, Math.abs(this.spotErr.along) / SPOT_TOL.along) * 0.7 - Math.min(1, Math.abs(this.spotErr.across) / SPOT_TOL.across) * 0.3;
    const p = (c.payload ??= k.payload + this.landM);
    c.spot ??= 0;
    c.checked ??= false;
    const band = p >= BAND[0] - 0.05 && p <= BAND[1] + 0.05 ? 1 : Math.abs(p - (p < BAND[0] ? BAND[0] : BAND[1])) < 2 ? 0.5 : 0;
    const level = c.level < 4 ? 1 : c.level < 8 ? 0.5 : 0;
    c.score = Math.max(0, 0.25 * spot + 0.25 * band + 0.1 * (c.checked ? 1 : 0) + 0.25 * dump + 0.15 * level);
    this.results.push(c as CycleResult);
    const where =
      kind === 'edge'
        ? `${this.climbed ? 'on the berm' : this.touched ? 'against the berm' : `${c.dumpErr.toFixed(1)} m short of the berm`}, ${c.square.toFixed(0)}° off square`
        : `${c.dumpErr.toFixed(1)} m from the ${kind === 'bay' ? "bay's" : "square's"} mark`;
    this.onNote(`Haul ${this.cycle + 1} (${kind}): dumped ${where}, ${c.level.toFixed(0)}° roll, ${clock(c.time)} · ${Math.round(c.score * 100)}%`);
    this.onToast(`Load ${this.cycle + 1} done · ${Math.round(c.score * 100)}% · ${where} · ${clock(c.time)}`);
    this.cycle++;
    if (this.cycle >= CYCLES) {
      this.phase = 'done';
      this.route = null;
      this.showDump(null);
      this.loader.park();
      this.onToast(`Haul drill complete: ${this.results.length} loads, ${this.tonnes.toFixed(0)} t · ${Math.round(this.score * 100)}% · ⇧T: again · T: training menu`);
      this.onDone(this.score, this.results.reduce((a, r) => a + r.time, 0));
    } else this.beginCycle(t);
  }

  /** Some of the load on the ground; at the edge, what lands on or past the berm goes over, down the face. */
  private dropChunk(x: number, z: number, yaw: number): void {
    const m = this.dumpChunk;
    this.dumpChunk = 0;
    const vol = m / 1.85;
    const r = 2.6;
    const ry = (3 * vol) / (2 * Math.PI * r * r);
    const j = () => (Math.random() - 0.5) * 1.2;
    if (this.kind === 'edge' && z < TOE_Z + 0.6 && x > EDGE.x0 && x < EDGE.x1) {
      this.ground.addMound(x + j(), EDGE.z - 4.4 + j(), r * 1.2, r, ry * 0.8, 0, this.seed++, 0, GRAVEL);
      return;
    }
    this.ground.addMound(x + j(), z + j(), r * 1.1, r * 0.9, ry, yaw, this.seed++, 0, GRAVEL);
  }

  get tonnes(): number {
    return this.results.reduce((a, r) => a + r.payload, 0);
  }

  /** For the assessed run's summary. */
  summary(): Record<string, number | string> {
    if (!this.results.length) return {};
    return {
      haul_loads: this.results.length,
      haul_tonnes: Math.round(this.tonnes * 10) / 10,
      haul_score: `${Math.round(this.score * 100)} %`,
      haul_cycle: clock(this.results.reduce((a, r) => a + r.time, 0) / this.results.length),
    };
  }

  /** The task card's lines: what to do now, the payload, the last load. */
  card(truck: Hauler): { title: string; lines: CardLine[]; alert?: string } {
    const lines: CardLine[] = [];
    const kind = this.kind;
    const titles: Record<Phase, string> = { toLoader: this.queueShutNow ? 'QUEUE' : 'TO THE LOADER', loading: 'LOADING', loaded: 'LOADED', toDump: `TO ${DUMP_NAME[kind]}`, backing: 'REVERSING', dumping: 'DUMPING', done: 'COMPLETE' };
    const title = this.phase === 'done' ? `HAUL DRILL · COMPLETE · ${Math.round(this.score * 100)}%` : `HAUL ${this.cycle + 1}/${CYCLES} · ${titles[this.phase]}`;
    if (this.phase === 'done') {
      lines.push({ text: `${this.results.length} loads · ${this.tonnes.toFixed(0)} t hauled · ⇧T: again`, colour: '#41f08a' });
    } else lines.push({ text: this.hint, colour: this.hintColour });
    const p = truck.payload;
    const over = p > BAND[1] + 0.05;
    lines.push({ text: `Payload ${p.toFixed(1)} t · band ${BAND[0]}–${BAND[1]} t · ${this.passes} passes`, colour: over ? '#ff6a5a' : p >= BAND[0] - 0.05 ? '#41f08a' : '#9fb8c4' });
    const dumpStep: Record<DumpKind, string> = { bay: 'Dump in the bay, body down', paddock: 'Back the tail over the square, tip', edge: 'Back square to the berm, stop short, tip' };
    const away = this.phase === 'toDump' || this.phase === 'backing' || this.phase === 'dumping';
    const steps: Array<[string, boolean]> = [
      ['Queue till called, spot at the loader, N', this.phase !== 'toLoader'],
      ['Check the payload', this.checked || away],
      [dumpStep[kind], false],
    ];
    if (this.phase !== 'done') for (const [text, done] of steps) lines.push({ text, done });
    const r = this.results[this.results.length - 1];
    if (r) lines.push({ text: `Last: spot ${r.spot.toFixed(1)} m · ${r.payload.toFixed(1)} t · ${r.kind === 'edge' ? `berm ${r.dumpErr.toFixed(1)} m` : `dump ${r.dumpErr.toFixed(1)} m`} · ${clock(r.time)} · ${Math.round(r.score * 100)}%`, colour: '#9fb8c4' });
    let alert = over && this.phase === 'loaded' ? `OVERLOADED ${p.toFixed(1)} t · HORN FOR THE LOADER` : undefined;
    if (this.phase === 'backing' && kind === 'edge') {
      const g = this.backErrors(truck, 'edge');
      const short = BERM_GAP - g.along;
      alert = this.climbed ? 'ON THE BERM · STOP' : short < 3 ? `BERM ${Math.max(0, short).toFixed(1)} m · ${short < 0.6 ? 'STOP' : 'EASY'}` : undefined;
    }
    return { title, lines, alert };
  }

  /** At the edge dump, backing up to the berm: the drill's own warning stands in for the crest's. */
  get atEdgeDump(): boolean {
    return this.active && this.kind === 'edge' && (this.phase === 'backing' || this.phase === 'dumping');
  }

  private showDump(kind: DumpKind | null): void {
    for (const [kk, g] of Object.entries(this.dumpMarks)) g.visible = kk === kind;
    this.spotMark.visible = kind === null;
  }

  /** The truck's front axle against a mark: along the heading (+ past it), across it, and off its line. */
  private errors(x: number, z: number, yawR: number, mx: number, mz: number, yaw: number): { along: number; across: number; yaw: number } {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const dx = x - mx;
    const dz = z - mz;
    let dy = yawR - yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    return { along: dx * fx + dz * fz, across: dx * -fz + dz * fx, yaw: dy };
  }

  /** The U-turn to the north out of the loader, then east along the floor. */
  private outOfLoader(fx: number, fz: number): Array<[number, number]> {
    const pts: Array<[number, number]> = [[fx, fz]];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI / 2 + (i / 8) * Math.PI;
      const x = SPOT.x + 11 * Math.cos(a) - 2;
      // The truck has rolled a few metres west off the spot already: none of the turn behind it.
      if (i > 2 || x < fx - 1) pts.push([x, SPOT.z - 11 + 11 * Math.sin(a)]);
    }
    pts.push([0, SPOT.z - 22]);
    return pts;
  }

  /** From the loader to this load's dump: into the bay, or past the square or slot to where the truck stops to back in. */
  private dumpRoute(kind: DumpKind, fx: number, fz: number): Array<[number, number]> {
    const pts = this.outOfLoader(fx, fz);
    if (kind === 'bay') pts.push([22, BAY_Z], [DUMP_X, BAY_Z]);
    else if (kind === 'paddock') pts.push([10, -186], [20, -172], [32, -165], [44, PADDOCK.z], [BACKING.paddock.setup.x, PADDOCK.z]);
    else pts.push([14, EDGE_SETUP.z], [EDGE_SETUP.x, EDGE_SETUP.z]);
    return pts;
  }

  /** From the last dump back to the loader: round, west, onto the spot's line through the queue bar. */
  private returnRoute(from: DumpKind): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    if (from === 'bay') {
      // A U-turn to the north out of the bay, west along the floor, round onto the spot's line.
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI / 2 - (i / 8) * Math.PI;
        pts.push([DUMP_X + 10 * Math.cos(a), BAY_Z - 10 + 10 * Math.sin(a)]);
      }
      pts.push([10, -192], [6, -183], [0, -174.5]);
    } else {
      // Nose to the wall (the ramp comes down north of it): a tight U-turn to the south, then north-west past the sump.
      const x0 = BACKING.paddock.stop.x + LEN;
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * Math.PI;
        pts.push([x0 + 8 * Math.sin(a), PADDOCK.z + 8 - 8 * Math.cos(a)]);
      }
      pts.push([46, -150], [40, -160], [34, -168], [12, -172.5]);
    }
    pts.push([-8, SPOT.z], [SPOT.x, SPOT.z]);
    return pts;
  }

  // ---- markings ---------------------------------------------------------------

  /** At the loader: where the truck stands (outline) and the bar for its front wheels. */
  private spotMarking(): Group {
    const g = new Group();
    const h = (x: number, z: number) => this.ground.height(x, z);
    // Heading west: the truck runs from 1.7 m ahead of the front axle to 9.4 m behind it.
    const x0 = SPOT.x - 1.7;
    const x1 = SPOT.x + 9.4;
    const z0 = SPOT.z - 1.85;
    const z1 = SPOT.z + 1.85;
    g.add(ribbon(h, [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]], 0.14, '#41f0ff', 0.6));
    g.add(ribbon(h, [[SPOT.x, SPOT.z - 2.4], [SPOT.x, SPOT.z + 2.4]], 0.4, '#41f08a', 0.95));
    for (const s of [-1, 1]) g.add(ribbon(h, [[SPOT.x - 0.4, SPOT.z + s * ADT.track], [SPOT.x + 0.4, SPOT.z + s * ADT.track]], 0.74, '#41f08a', 0.5));
    g.add(this.label('SPOT · FRONT WHEELS ON THE BAR', SPOT.x - 7, h(SPOT.x - 7, SPOT.z) + 3.4, SPOT.z, '#41f08a'));
    return g;
  }

  /** The queue bar across the way in: red while the loader works another truck, green once it calls this one in. */
  private queueMarking(): [Group, Group] {
    const h = (x: number, z: number) => this.ground.height(x, z);
    const make = (colour: string, text: string): Group => {
      const g = new Group();
      g.add(ribbon(h, [[QUEUE.x, QUEUE.z - 2.6], [QUEUE.x, QUEUE.z + 2.6]], 0.5, colour, 0.95));
      g.add(this.label(text, QUEUE.x - 1, h(QUEUE.x, QUEUE.z) + 3.4, QUEUE.z, colour));
      g.visible = false;
      return g;
    };
    return [make('#ff4a3a', 'QUEUE · WAIT FOR ONE BLAST'), make('#41f08a', 'CALLED IN · ON TO THE SPOT')];
  }

  private label(text: string, x: number, y: number, z: number, colour: string): Sprite {
    const s = label(text, x, y, z, colour);
    this.labels.push(s);
    return s;
  }

  /** The dump bay: where the load should land, and the bar for the front wheels. */
  private bayMarking(): Group {
    const g = new Group();
    const h = (x: number, zz: number) => this.ground.height(x, zz);
    const z = BAY_Z;
    const cx = DUMP_X + DROP.dx;
    const x0 = cx - DROP.hx;
    const x1 = cx + DROP.hx;
    g.add(ribbon(h, [[x0, z - DROP.hz], [x1, z - DROP.hz], [x1, z + DROP.hz], [x0, z + DROP.hz], [x0, z - DROP.hz]], 0.2, '#ffb21a', 0.8));
    g.add(ribbon(h, [[x0 + 0.6, z - DROP.hz + 0.6], [x1 - 0.6, z + DROP.hz - 0.6]], 0.12, '#ffb21a', 0.45));
    g.add(ribbon(h, [[x0 + 0.6, z + DROP.hz - 0.6], [x1 - 0.6, z - DROP.hz + 0.6]], 0.12, '#ffb21a', 0.45));
    g.add(ribbon(h, [[DUMP_X, z - 2.4], [DUMP_X, z + 2.4]], 0.4, '#41f08a', 0.95));
    g.add(this.label('DUMP BAY · LOAD LANDS HERE', cx, h(cx, z) + 3.2, z, '#ffb21a'));
    g.visible = false;
    return g;
  }

  /** A bar across the way (x, z) for a heading, with tyre ticks: where wheels stop. */
  private bar(g: Group, x: number, z: number, yaw: number, colour: string): void {
    const h = (xx: number, zz: number) => this.ground.height(xx, zz);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    g.add(ribbon(h, [[x - rx * 2.4, z - rz * 2.4], [x + rx * 2.4, z + rz * 2.4]], 0.4, colour, 0.95));
    const fx = -Math.sin(yaw) * 0.4;
    const fz = -Math.cos(yaw) * 0.4;
    for (const s of [-1, 1]) g.add(ribbon(h, [[x + rx * s * ADT.track - fx, z + rz * s * ADT.track - fz], [x + rx * s * ADT.track + fx, z + rz * s * ADT.track + fz]], 0.74, colour, 0.5));
  }

  /** The paddock: the square (and the full ones beside it), the rear wheels' bar, the lane back, the bar to stop at first. */
  private paddockMarking(): Group {
    const g = new Group();
    const h = (x: number, z: number) => this.ground.height(x, z);
    const sq = (z: number, colour: string, opacity: number, w: number) => {
      const a = PADDOCK.half;
      const x = PADDOCK.x;
      g.add(ribbon(h, [[x - a, z - a], [x + a, z - a], [x + a, z + a], [x - a, z + a], [x - a, z - a]], w, colour, opacity));
    };
    sq(PADDOCK.z, '#ffb21a', 0.85, 0.2);
    g.add(ribbon(h, [[PADDOCK.x - 2.4, PADDOCK.z - 2.4], [PADDOCK.x + 2.4, PADDOCK.z + 2.4]], 0.12, '#ffb21a', 0.45));
    g.add(ribbon(h, [[PADDOCK.x - 2.4, PADDOCK.z + 2.4], [PADDOCK.x + 2.4, PADDOCK.z - 2.4]], 0.12, '#ffb21a', 0.45));
    for (const z of PADDOCK.heaps) sq(z, '#e8eef2', 0.3, 0.12);
    const b = BACKING.paddock;
    this.bar(g, b.stop.x, b.stop.z, b.yaw, '#41f08a');
    for (const s of [-1, 1]) g.add(ribbon(h, [[b.stop.x, PADDOCK.z + s * 2.3], [b.setup.x - LEN + 1, PADDOCK.z + s * 2.3]], 0.12, '#41f0ff', 0.5));
    this.bar(g, b.setup.x, b.setup.z, b.yaw, '#41f0ff');
    g.add(this.label('PADDOCK · TAIL OVER THE SQUARE', PADDOCK.x, h(PADDOCK.x, PADDOCK.z) + 3.2, PADDOCK.z, '#ffb21a'));
    g.add(this.label('STOP HERE · R · BACK IN', b.setup.x, h(b.setup.x, b.setup.z) + 3.4, b.setup.z, '#41f0ff'));
    g.visible = false;
    return g;
  }

  /** The edge: the berm's toe, the rear wheels' bar short of it, the slot's sides, the bar to stop at first. */
  private edgeMarking(): Group {
    const g = new Group();
    const h = (x: number, z: number) => this.ground.height(x, z);
    const b = BACKING.edge;
    const x = EDGE.slot;
    g.add(ribbon(h, [[x - 2.6, TOE_Z - 0.1], [x + 2.6, TOE_Z - 0.1]], 0.22, '#ff4a3a', 0.9));
    this.bar(g, b.stop.x, b.stop.z, b.yaw, '#41f08a');
    for (const s of [-1, 1]) g.add(ribbon(h, [[x + s * 2.3, TOE_Z], [x + s * 2.3, TOE_Z + 11]], 0.12, '#41f0ff', 0.5));
    this.bar(g, b.setup.x, b.setup.z, E, '#41f0ff');
    g.add(this.label('EDGE DUMP · STOP SHORT OF THE BERM', x, h(x, TOE_Z) + 3.6, TOE_Z + 1.5, '#ffb21a'));
    g.add(this.label('STOP HERE · R · BACK TO THE BERM', b.setup.x, h(b.setup.x, b.setup.z) + 3.4, b.setup.z, '#41f0ff'));
    g.visible = false;
    return g;
  }
}

/** How deep the edge's tip cut is at (x, z): a 6 m face down from the crest, the floor of the cut, a bank back up at the far side. */
function edgeCut(x: number, z: number): number {
  const u = EDGE.z - z;
  if (u <= 0) return 0;
  const ends = clamp01(Math.min(x - EDGE.x0, EDGE.x1 - x) / 3.2);
  const face = Math.min(1, u / 3.2);
  const far = 1 - smoothstep(9, 14, u);
  return EDGE.depth * Math.min(face, far, ends);
}

/** The safety berm along the edge's crest (height above the floor at x, z). */
export function bermAt(x: number, z: number): number {
  const d = Math.abs(z - (EDGE.z + BERM.c));
  if (d >= BERM.hw) return 0;
  const ends = 1 - smoothstep(0, 1.5, Math.max(EDGE.x0 - x, x - EDGE.x1, 0));
  return BERM.h * (1 - smoothstep(0, BERM.hw, d)) * ends;
}

/** Truck 21 backing up to its stockpile (rear axle): a 10 m arc off the way out, then straight back. */
const AI_BACK: Array<[number, number]> = [
  ...Array.from({ length: 9 }, (_, i): [number, number] => {
    const a = (i / 8) * (Math.PI / 2);
    return [AI_TIP.x + 10 - 10 * Math.sin(a), -192 - 10 + 10 * Math.cos(a)];
  }),
  [AI_TIP.x, AI_TIP.z],
];
/** Truck 21 from its stockpile to its hold point (front axle, south), and from there round onto the spot. */
const AI_COME: Array<[number, number]> = [
  [AI_TIP.x, AI_TIP.z + LEN],
  [AI_HOLD.x, AI_HOLD.z],
];
const AI_IN: Array<[number, number]> = [
  [AI_HOLD.x, AI_HOLD.z - 2],
  ...Array.from({ length: 9 }, (_, i): [number, number] => {
    const a = (i / 8) * (Math.PI / 2);
    return [AI_HOLD.x - 8.5 + 8.5 * Math.cos(a), AI_HOLD.z + 8.5 * Math.sin(a)];
  }),
  [SPOT.x + 0.2, SPOT.z],
];

/** A flat band on the ground along a polyline (AR paint), a little above it. */
function ribbon(h: (x: number, z: number) => number, pts: Array<[number, number]>, w: number, colour: string, opacity: number): Mesh {
  const pos: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-3) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const nx = -uz * (w / 2);
    const nz = ux * (w / 2);
    // Run on past the corners by half the width, so outlines close.
    const e = w / 2;
    const n = Math.max(1, Math.ceil(len / 1.5));
    for (let k = 0; k < n; k++) {
      const s0 = (k / n) * (len + 2 * e) - e;
      const s1 = ((k + 1) / n) * (len + 2 * e) - e;
      const p0x = ax + ux * s0;
      const p0z = az + uz * s0;
      const p1x = ax + ux * s1;
      const p1z = az + uz * s1;
      const y0 = h(p0x, p0z) + 0.07;
      const y1 = h(p1x, p1z) + 0.07;
      pos.push(p0x - nx, y0, p0z - nz, p0x + nx, y0, p0z + nz, p1x + nx, y1, p1z + nz);
      pos.push(p0x - nx, y0, p0z - nz, p1x + nx, y1, p1z + nz, p1x - nx, y1, p1z - nz);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const m = new Mesh(g, new MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, toneMapped: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.renderOrder = 5;
  m.frustumCulled = false;
  return m;
}

/** A floating AR label. */
function label(text: string, x: number, y: number, z: number, colour: string): Sprite {
  const W2 = 1024;
  const H2 = 128;
  const tex = canvasTex(W2, H2, (g) => {
    g.font = '700 64px system-ui, sans-serif';
    // Long text: a smaller font, so it all fits on the label.
    const fits = g.measureText(text).width;
    if (fits > W2 - 100) g.font = `700 ${Math.floor((64 * (W2 - 100)) / fits)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = g.measureText(text).width + 60;
    g.fillStyle = 'rgba(8,14,20,0.66)';
    g.beginPath();
    g.roundRect((W2 - w) / 2, 14, w, H2 - 28, 30);
    g.fill();
    g.strokeStyle = colour;
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = colour;
    g.fillText(text, W2 / 2, H2 / 2 + 2);
  });
  const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  s.scale.set(6.4, 0.8, 1);
  s.position.set(x, y, z);
  s.renderOrder = 6;
  return s;
}

/** A site sign on two posts (real, not AR). */
function signPost(kit: Kit, h: (x: number, z: number) => number, x: number, z: number, title: string, sub: string): Group {
  const g = new Group();
  const tex = canvasTex(512, 256, (c) => {
    c.fillStyle = '#f4f1e8';
    c.fillRect(0, 0, 512, 256);
    c.fillStyle = '#c8241c';
    c.fillRect(0, 0, 512, 92);
    c.fillStyle = '#fff';
    c.font = '800 58px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(title, 256, 48);
    c.fillStyle = '#1a1a1a';
    c.font = '700 40px system-ui, sans-serif';
    const [a, b] = sub.split(' · ');
    c.fillText(a, 256, 148);
    if (b) {
      c.font = '600 30px system-ui, sans-serif';
      c.fillText(b, 256, 208);
    }
  });
  const board = new Mesh(new PlaneGeometry(2.4, 1.2), new MeshBasicMaterial({ map: tex }));
  board.position.set(0, 2.3, 0);
  board.castShadow = true;
  const back = new Mesh(new BoxGeometry(2.46, 1.26, 0.04), kit.darkSteel);
  back.position.set(0, 2.3, -0.03);
  back.castShadow = true;
  g.add(board, back);
  for (const s of [-1, 1]) {
    const post = new Mesh(new BoxGeometry(0.08, 2.9, 0.08), kit.darkSteel);
    post.position.set(s * 1.0, 1.45, -0.06);
    post.castShadow = true;
    g.add(post);
  }
  g.position.set(x, h(x, z) - 0.1, z);
  // Turned to face the way the trucks come (from the east, toward the loader; from the west, to the bays).
  g.rotation.y = x < 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
  return g;
}

function clock(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
