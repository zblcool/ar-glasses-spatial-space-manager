import { BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Sprite, SpriteMaterial } from 'three';
import type { Dust } from './dust';
import type { Ground } from './ground';
import type { CardLine } from './guidance';
import { ADT, BODY_UP, type Hauler } from './hauler';
import { Loader, type Pose2 } from './loader';
import type { Kit } from './materials';
import { GRAVEL } from './soil';
import type { MachineSound } from './traffic';
import type { Obstacle, World } from './vehicle';
import type { Severity } from './assessment';
import { canvasTex } from './dozer';
import { ROAD_LIMIT, speedLimit } from './zones';

/**
 * The haul drill, on the pit floor: drive the articulated truck to the wheel
 * loader and spot it (front wheels on the green bar), stand in neutral while
 * it is loaded (four passes, the payload rising on the display), check the
 * payload is in its band (an overload: sound the horn, the loader takes some
 * back), haul to the dump bay, tip on level ground, lower the body before
 * moving. Three loads; each scored on the spot, the payload, the check, where
 * the load landed and how level the truck stood.
 *
 * Layout (mine frame, the floor is flat at about -75 m): the loader works the
 * muck pile against the west wall; the truck spots heading west beside it and
 * loads over its left side; the dump bays are 80 m east, side by side.
 */

const W = Math.PI / 2; // heading west
const E = -Math.PI / 2; // heading east
/** Front axle's stop bar at the loader, and where the truck starts (front axle). */
const SPOT = { x: -46.4, z: -172 };
const START = { x: 14, z: -172 };
/** The muck pile (an ellipsoid of shot rock) and the loader's digging pose (hinge, facing the pile). */
const PILE = { x: -62, z: -160, rx: 9, rz: 10, ry: 5 };
const DIG: Pose2 = { x: -48.6, z: -163, yaw: W };
/** The dump bays: the front axle's stop bar (heading east) and where the load should land. */
const DUMP_X = 46;
const SLOTS = [-178, -186, -194];
const DROP = { dx: -11.5, hx: 3.5, hz: 3 };
/** Payload band (t) and how many loads. */
export const BAND: [number, number] = [35, 41];
const CYCLES = 3;
/** How close the spot must be (m along, m across, rad off line). */
const SPOT_TOL = { along: 2.5, across: 1.5, yaw: (12 * Math.PI) / 180 };
const DUMP_TOL = { along: 3, across: 2, yaw: (15 * Math.PI) / 180 };
/** Loader to the truck: from the body's centreline to the loader's hinge, and back to where it waits. */
const LOADER_OUT = 4.94;
const LOADER_BACK = 7;

type Phase = 'toLoader' | 'loading' | 'loaded' | 'toDump' | 'dumping' | 'done';

interface CycleResult {
  spot: number;
  payload: number;
  checked: boolean;
  dumpErr: number;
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
  private readonly marks = new Group();
  /** The floating AR labels: they fade out close up, so they never fill the windscreen. */
  private readonly labels: Sprite[] = [];
  private readonly spotMark: Group;
  private readonly slotMarks: Group[] = [];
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
  /** The loader is tooting (two short blasts) until then. */
  private tootAt = -10;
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
  private readonly results: CycleResult[] = [];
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
    this.group.add(this.loader.group, this.marks);
    this.loader.ready = this.readyFor(SPOT.x + 6.4 + 0.1, SPOT.z, W);
    this.loader.dig = DIG;
    this.loader.place(this.loader.ready);
    this.spotMark = this.spotMarking();
    this.marks.add(this.spotMark);
    SLOTS.forEach((z, i) => {
      const g = this.slotMarking(z, i);
      this.slotMarks.push(g);
      this.marks.add(g);
    });
    this.marks.visible = false;
    this.group.add(signPost(kit, h, -22, -177.5, 'LOADING ZONE', '10 km/h · spot on the bar'));
    this.group.add(signPost(kit, h, 30, -201, 'DUMP BAYS', '10 km/h · tip on level ground'));
  }

  /** The muck pile in the ground (again after the ground is reset). */
  heap(): void {
    this.ground.addMound(PILE.x, PILE.z, PILE.rx, PILE.rz, PILE.ry, 0.2, 31, 0.6, GRAVEL);
  }

  get name(): string {
    return 'Haul cycle';
  }

  /** Average score of the loads so far (0..1). */
  get score(): number {
    if (!this.results.length) return 0;
    return this.results.reduce((a, r) => a + r.score, 0) / this.results.length;
  }

  /** Lay the drill out and put the truck at its start, empty, body down. */
  start(truck: Hauler, w: World): void {
    this.clearBays();
    this.active = true;
    this.cycle = 0;
    this.results.length = 0;
    this.overloadCycle = 1;
    truck.place(START.x, START.z, W, w);
    truck.payload = 0;
    truck.tip = 0;
    truck.dir = 0;
    this.loader.place(this.loader.ready);
    this.loader.keepFull = true;
    this.loader.begin();
    this.beginCycle(this.now);
    this.onToast('Haul drill: drive to the loader (chevrons), stop with the front wheels on the green bar, N while it loads · E: forward · W gas · S brake');
  }

  /**
   * A fresh start: the loads tipped in the bays last time are taken away (on site a dozer
   * would push them over the edge), so the truck stands level and each load lands on bare floor.
   */
  private clearBays(): void {
    const x0 = DUMP_X + DROP.dx - DROP.hx - 6;
    const x1 = DUMP_X + 3;
    const z0 = Math.min(...SLOTS) - DROP.hz - 4;
    const z1 = Math.max(...SLOTS) + DROP.hz + 4;
    if (this.ground.volume(x0, z0, x1, z1, true) < 0.5) return; // untouched: nothing to redo
    this.ground.sculpt(x0, z0, x1, z1, (_x, _z, base) => ({ firm: base, loose: 0 }));
    this.ground.flush();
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
    this.loader.place(this.loader.ready);
    this.loader.keepFull = true;
    this.loader.begin();
    this.beginCycle(this.now, true);
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.route = null;
    this.marks.visible = false;
    this.loader.park();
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
    this.current = {};
    this.cycleStart = t;
    this.route = this.cycle === 0 || fromStart ? [[START.x, START.z], [SPOT.x, SPOT.z]] : this.returnRoute(SLOTS[this.cycle - 1]);
    this.routeColour = '#41f0ff';
    this.showSlot(-1);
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

  /** The truck sounded its horn: overloaded, the loader comes back to take some off. */
  horn(truck: Hauler): void {
    if (!this.active || this.phase !== 'loaded' || this.skimming) return;
    if (truck.payload <= BAND[1] + 0.05) return;
    this.skimming = true;
    this.loader.skimOrder = truck.payload - (BAND[0] + BAND[1]) / 2 - 0.4;
    this.onToast('Horn heard: the loader is coming back to skim the load');
  }

  /** The loader's two short blasts. */
  tooting(t: number): boolean {
    const d = t - this.tootAt;
    return (d >= 0 && d < 0.28) || (d >= 0.45 && d < 0.75);
  }

  obstacles(out: Obstacle[]): void {
    this.loader.boxes(out);
  }

  /** The loader heard (if it is closer than whatever else fills its voice). */
  sound(out: MachineSound): void {
    this.loader.sound(out);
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

    switch (this.phase) {
      case 'toLoader': {
        const e = this.errors(fx, fz, k.yawR, SPOT.x, SPOT.z, W);
        const d = Math.hypot(fx - SPOT.x, fz - SPOT.z);
        this.status = d > 30 ? 'TO THE LOADER' : 'SPOT AT THE LOADER';
        this.hintColour = '#41f0ff';
        if (d > 14) this.hint = `Drive to the loader · ${d.toFixed(0)} m · ${this.limit} km/h`;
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
          } else {
            // Spotted: the loader comes in to this truck.
            this.spotErr = { along: e.along, across: e.across };
            this.spotAt = { x: fx, z: fz };
            this.current.spot = Math.hypot(e.along, e.across);
            const bx = k.rx + Math.sin(k.yawR) * 0.1;
            const bz = k.rz + Math.cos(k.yawR) * 0.1;
            ld.dumpAt = this.dumpPose(bx, bz, k.yawR);
            ld.ready = this.readyFor(bx, bz, k.yawR);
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
              this.tootAt = t;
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
            this.tootAt = t;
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
                ? `${k.payload.toFixed(1)} t in band · E (forward), then haul to dump bay ${this.cycle + 1}`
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
          ld.dumpAt = null;
          ld.hold = false;
          this.route = this.dumpRoute(this.slotZ(), fx, fz);
          this.routeColour = '#ffb21a';
          this.showSlot(this.cycle);
          this.onNote(`Haul ${this.cycle + 1}: left the loader with ${k.payload.toFixed(1)} t${this.checked ? '' : ' (not checked)'}`);
        }
        break;
      }
      case 'toDump': {
        const z = this.slotZ();
        const e = this.errors(fx, fz, k.yawR, DUMP_X, z, E);
        const d = Math.hypot(fx - DUMP_X, fz - z);
        this.status = `TO DUMP BAY ${this.cycle + 1}`;
        this.hintColour = '#ffb21a';
        this.hint = d > 14 ? `Haul to dump bay ${this.cycle + 1} · ${d.toFixed(0)} m · ${this.limit} km/h` : this.stillT > 0.5 && Math.abs(e.along) <= DUMP_TOL.along ? 'At the bay: brake on, raise the body (↑ hold)' : `Front wheels on the green bar · ${(-e.along).toFixed(1)} m`;
        if (k.tip > BODY_UP) {
          const ok = Math.abs(e.along) <= DUMP_TOL.along && Math.abs(e.across) <= DUMP_TOL.across && Math.abs(e.yaw) < DUMP_TOL.yaw;
          this.dumpedOutside = !ok;
          if (!ok) this.onCharge('dump-outside', 'moderate', 'Tipped outside the dump bay', 0);
          this.phase = 'dumping';
          this.route = null;
        }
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
        else if (k.payload > 0.3 && k.tip < BODY_UP * 0.6 && Math.hypot(fx - DUMP_X, fz - this.slotZ()) > 8) {
          this.onCharge('part-dump', 'moderate', `Drove off with ${k.payload.toFixed(1)} t still in the body`, 0);
          this.finishDump(t, k);
        }
        break;
      }
      case 'done':
        this.status = 'DRILL DONE';
        break;
    }
    ld.update(t, dt);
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
    const cz = this.slotZ();
    const cx = DUMP_X + DROP.dx;
    const lx = this.landM > 0 ? this.landX / this.landM : cx;
    const lz = this.landM > 0 ? this.landZ / this.landM : cz;
    const err = this.dumpedOutside ? Math.max(4, Math.hypot(lx - cx, lz - cz)) : Math.hypot(lx - cx, lz - cz);
    const c = this.current;
    c.dumpErr = err;
    c.level = (this.maxRoll * 180) / Math.PI;
    c.time = t - this.cycleStart;
    const spot = 1 - Math.min(1, Math.abs(this.spotErr.along) / SPOT_TOL.along) * 0.7 - Math.min(1, Math.abs(this.spotErr.across) / SPOT_TOL.across) * 0.3;
    const p = (c.payload ??= k.payload + this.landM);
    c.spot ??= 0;
    c.checked ??= false;
    const band = p >= BAND[0] - 0.05 && p <= BAND[1] + 0.05 ? 1 : Math.abs(p - (p < BAND[0] ? BAND[0] : BAND[1])) < 2 ? 0.5 : 0;
    const dump = 1 - Math.min(1, err / 4);
    const level = c.level < 4 ? 1 : c.level < 8 ? 0.5 : 0;
    c.score = Math.max(0, 0.25 * spot + 0.25 * band + 0.1 * (c.checked ? 1 : 0) + 0.25 * dump + 0.15 * level);
    this.results.push(c as CycleResult);
    this.onNote(`Haul ${this.cycle + 1}: dumped ${err.toFixed(1)} m from the bay's mark, ${c.level.toFixed(0)}° roll, ${clock(c.time)} · ${Math.round(c.score * 100)}%`);
    this.onToast(`Load ${this.cycle + 1} done · ${Math.round(c.score * 100)}% · ${err < 2 ? 'in the bay' : `${err.toFixed(1)} m from the mark`} · ${clock(c.time)}`);
    this.cycle++;
    if (this.cycle >= CYCLES) {
      this.phase = 'done';
      this.route = null;
      this.showSlot(-1);
      this.loader.park();
      this.onToast(`Haul drill complete: ${this.results.length} loads, ${this.tonnes.toFixed(0)} t · ${Math.round(this.score * 100)}% · ⇧T: again · T: training menu`);
      this.onDone(this.score, this.results.reduce((a, r) => a + r.time, 0));
    } else this.beginCycle(t);
  }

  private dropChunk(x: number, z: number, yaw: number): void {
    const m = this.dumpChunk;
    this.dumpChunk = 0;
    const vol = m / 1.85;
    const r = 2.6;
    const ry = (3 * vol) / (2 * Math.PI * r * r);
    const j = () => (Math.random() - 0.5) * 1.2;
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
    const titles: Record<Phase, string> = { toLoader: 'TO THE LOADER', loading: 'LOADING', loaded: 'LOADED', toDump: `TO DUMP BAY ${this.cycle + 1}`, dumping: 'DUMPING', done: 'COMPLETE' };
    const title = this.phase === 'done' ? `HAUL DRILL · COMPLETE · ${Math.round(this.score * 100)}%` : `HAUL ${this.cycle + 1}/${CYCLES} · ${titles[this.phase]}`;
    if (this.phase === 'done') {
      lines.push({ text: `${this.results.length} loads · ${this.tonnes.toFixed(0)} t hauled · ⇧T: again`, colour: '#41f08a' });
    } else lines.push({ text: this.hint, colour: this.hintColour });
    const p = truck.payload;
    const over = p > BAND[1] + 0.05;
    lines.push({ text: `Payload ${p.toFixed(1)} t · band ${BAND[0]}–${BAND[1]} t · ${this.passes} passes`, colour: over ? '#ff6a5a' : p >= BAND[0] - 0.05 ? '#41f08a' : '#9fb8c4' });
    const steps: Array<[string, boolean]> = [
      ['Spot at the loader, N', this.phase !== 'toLoader'],
      ['Check the payload', this.checked || this.phase === 'toDump' || this.phase === 'dumping'],
      [`Dump in bay ${Math.min(CYCLES, this.cycle + 1)}, body down`, false],
    ];
    if (this.phase !== 'done') for (const [text, done] of steps) lines.push({ text, done });
    const r = this.results[this.results.length - 1];
    if (r) lines.push({ text: `Last: spot ${r.spot.toFixed(1)} m · ${r.payload.toFixed(1)} t · dump ${r.dumpErr.toFixed(1)} m · ${clock(r.time)} · ${Math.round(r.score * 100)}%`, colour: '#9fb8c4' });
    const alert = over && this.phase === 'loaded' ? `OVERLOADED ${p.toFixed(1)} t · HORN FOR THE LOADER` : undefined;
    return { title, lines, alert };
  }

  private slotZ(): number {
    return SLOTS[Math.min(SLOTS.length - 1, this.cycle)];
  }

  private showSlot(i: number): void {
    this.slotMarks.forEach((g, k) => (g.visible = k === i));
    this.spotMark.visible = i < 0;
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

  /** From the loader to a dump bay: a U-turn to the north, east along the floor, into the bay. */
  private dumpRoute(z: number, fx: number, fz: number): Array<[number, number]> {
    const pts: Array<[number, number]> = [[fx, fz]];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI / 2 + (i / 8) * Math.PI;
      pts.push([SPOT.x + 11 * Math.cos(a) - 2, SPOT.z - 11 + 11 * Math.sin(a)]);
    }
    pts.push([0, SPOT.z - 22], [22, z], [DUMP_X, z]);
    return pts;
  }

  /** From a dump bay back to the loader: a U-turn to the north (clear of the loads), west, round onto the spot's line. */
  private returnRoute(z: number): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI / 2 - (i / 8) * Math.PI;
      pts.push([DUMP_X + 10 * Math.cos(a), z - 10 + 10 * Math.sin(a)]);
    }
    pts.push([0, z - 20], [-14, SPOT.z - 8], [-26, SPOT.z], [SPOT.x, SPOT.z]);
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

  private label(text: string, x: number, y: number, z: number, colour: string): Sprite {
    const s = label(text, x, y, z, colour);
    this.labels.push(s);
    return s;
  }

  /** A dump bay: where the load should land, and the bar for the front wheels. */
  private slotMarking(z: number, i: number): Group {
    const g = new Group();
    const h = (x: number, zz: number) => this.ground.height(x, zz);
    const cx = DUMP_X + DROP.dx;
    const x0 = cx - DROP.hx;
    const x1 = cx + DROP.hx;
    g.add(ribbon(h, [[x0, z - DROP.hz], [x1, z - DROP.hz], [x1, z + DROP.hz], [x0, z + DROP.hz], [x0, z - DROP.hz]], 0.2, '#ffb21a', 0.8));
    g.add(ribbon(h, [[x0 + 0.6, z - DROP.hz + 0.6], [x1 - 0.6, z + DROP.hz - 0.6]], 0.12, '#ffb21a', 0.45));
    g.add(ribbon(h, [[x0 + 0.6, z + DROP.hz - 0.6], [x1 - 0.6, z - DROP.hz + 0.6]], 0.12, '#ffb21a', 0.45));
    g.add(ribbon(h, [[DUMP_X, z - 2.4], [DUMP_X, z + 2.4]], 0.4, '#41f08a', 0.95));
    g.add(this.label(`DUMP BAY ${i + 1} · LOAD LANDS HERE`, cx, h(cx, z) + 3.2, z, '#ffb21a'));
    g.visible = false;
    return g;
  }
}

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
