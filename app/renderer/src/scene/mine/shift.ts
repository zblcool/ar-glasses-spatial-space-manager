import { EXCAVATOR_SAMPLE, type RunEvent, type RunRecord, type Sample, type Severity } from './assessment';
import { EX_POINTS, EX_RULES, ExRules, type ExRuleEvent, type ExSafety } from './exrules';
import { gradeBottom, gradeFrame, type GradeTarget } from './grade';
import { SLOPE, slopeStand, surveySlope, type SlopeSurvey } from './slope';
import { surveyTrench, TRENCH, trenchStand, trenchStations, trenchTopHalf, type TrenchGround, type TrenchSurvey } from './trench';

/**
 * The excavator's shift (block E9): the job a shift at the face is, in stages, each with its goals on the
 * cab's card (ticked off as they are met), scored when it is done, the whole followed on the instructor's
 * console. The stages so far:
 *   1. the pre-start walk-around (sop.ts: engine off, round the machine on foot, each checkpoint reported);
 *   2. start and warm up: into the seat, the belt, the engine started with the safety lock lever up and
 *      idled a while, the hydraulic oil warmed (the bucket held against its stop: the oil over the relief
 *      heats fastest), then each motion tried slowly both ways. Working hard on cold oil costs points;
 *   3. travel to the work face: a blast of the horn first, the drive sprockets behind (the cab over the
 *      idlers, the way the tracks are meant to lead, the levers working the way they look), low range on the
 *      pit floor, the bucket carried low (about 0.3 to 1 m off the ground: it can be set down at once, and
 *      the view and the balance are best); nothing hit;
 *   4. set up at the face: on the mark, the tracks square to the face with the sprockets at the back (away
 *      from the rock and the digging), standing level, stopped;
 *   5. load three trucks from the muckpile (block E11): each called in with the horn, loaded on the payload
 *      scale to its target (within 5 %), every bucket weighed on a steady lift, the bucket never over a
 *      truck's cab, no knocks on the trucks' steel, little spilled; sent off with two blasts; the spill
 *      cleaned off the bays' floor after (a truck's tyres are cut on rock left in its bay). Scored on the
 *      payloads, the passes (weighed, full), the cycle, the cab, the knocks, the spill;
 *   6. dig the trench to grade (block E10, trench.ts): over to the trench west of the face, set up on its
 *      line behind its hub, its design taken from the hub into the grade guidance (X), a stretch of it dug
 *      to grade; scored on the bottom (on grade, left high, over-dug), the walls (in line, as wide as the
 *      bucket and no wider than the design), the spoil (in its area, a metre back from the edge), a wall
 *      fallen in, the time;
 *   7. backfill over the pipe the crew lays in it: the first of the fill placed low over the pipe, not
 *      dropped on it, filled back to the ground and not heaped, tracked over to settle it;
 *   8. trim the batter (block E12, slope.ts): over to the bank of fill east of the bays, set up facing it, its
 *      design taken from the hub at its toe (X), its face trimmed to grade and not under it, the trimmings
 *      taken away from its toe; scored on the face (on grade, left high, over-cut) and the time;
 *   9. park and shut down: a blast of the horn, travel to the parking mark (level ground, clear of the face
 *      and the trucks' way), the bucket down on the ground, the safety lock lever up, idled to cool (the
 *      turbocharger: the manuals ask for a few minutes at low idle after work; shortened here), then the
 *      engine off. Scored on what was done before the key was turned.
 * At the end, the shift's report (`ExShift.report`): each stage's score, its time and every point off.
 *
 * The figures are the class's operating manuals' and site rules', commonly: warm the hydraulic oil to about
 * 20 °C before full work (a few minutes at low idle first; here shortened), travel with the sprockets at the
 * rear and the bucket 30 to 50 cm up, dig with the sprockets away from the face and the tracks square to it.
 *
 * No mine here: the mine fills a ShiftFrame each frame from the machine (and the ground, for the trench); the
 * stages read it.
 */

export const SHIFT = {
  /** Where the excavator stands overnight: on the bench floor east of the face, facing west along it. */
  park: { x: 40, z: -35, yaw: Math.PI / 2 },
  /** The morning: the air and the oil in the tank (°C), and what the oil is warmed to before the work. */
  air: 17,
  warmTo: 20,
  /** The engine idled this long (s) before the levers are put to work (the manuals: a few minutes). */
  idle: 30,
  /** A motion tried: its joint moved this far that way (rad). */
  tryMove: 0.12,
  /** Hard on cold oil: more lever than this on the boom, the stick or the swing. */
  hardLever: 0.7,
  /** The bucket carried low: the teeth this high over the ground (m; the advice is 0.3 to 1). */
  carry: [0.15, 1.3] as [number, number],
  /** Bad travel forgiven (m): a short reverse or a shuffle to line up. */
  forgive: 3,
  /** The travel stage ends this close to the mark (m). */
  arrive: 6,
  /** Set up: on the mark within (m), square to the face within (rad), level within (rad), stopped this long (s). */
  spot: 1.5,
  square: (5 * Math.PI) / 180,
  level: (3 * Math.PI) / 180,
  hold: 3,
};

/** Shutting down (block E12): parked on the mark within (m); the bucket down, its teeth under this over the ground (m); idled this long (s); the engine off this long (s) before the stage ends. */
export const SHUT = { park: 2, bucket: 0.25, cool: 30, off: 2 };

/**
 * Loading the trucks (block E11). The band is the usual dispatch rule for a payload scale (within 5 % of the
 * target: under, the haul is wasted; over, the tyres, frames and the road pay, and it spills on the way); the
 * cycle is a fair one for a 30 t excavator loading a truck beside it (the class's handbooks: about 20 s for an
 * expert, a quarter turn, easy digging; 30 here for a trainee in the glasses); the floor is the bays' (rock
 * spilled there cuts a loaded truck's tyres).
 */
export const LOAD = {
  /** Trucks to load. */
  trucks: 3,
  /** Within this share of the target either way (5 %). */
  band: 0.05,
  /** The mean cycle (s) for full marks; a pass longer than `wait` after the last is a wait for a truck, not a cycle. */
  par: 30,
  wait: 90,
  /** Buckets this full of a full one on average (part buckets: more passes than needed). */
  fill: 0.8,
  /** Spilled beside the trucks or off the bucket, forgiven (m^3, loose). */
  spill: 0.3,
  /** Left on the bays' floor at most (m^3), once the trucks are gone. */
  clean: 0.3,
  /** The bucket out of a cab this long (s) before it counts again. */
  rearm: 2,
};

/** The work face's spoil area (x0, x1, z0, z1). */
export interface ShiftArea {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** What the stages read each frame: the machine, the operator, the walk-around. */
export interface ShiftFrame {
  t: number;
  dt: number;
  /** The walk-around: running, done, how far, its score once done. */
  walk: { active: boolean; finished: boolean; count: number; of: number; score: number; found: number; faults: number; falseAlarms: number };
  /** Out of the cab on foot (the walk-around's view). */
  onFoot: boolean;
  belt: boolean;
  engine: string;
  /** The safety lock lever up (nothing moves). */
  locked: boolean;
  oilT: number;
  /** The levers (-1..1, after their response) and the joints (rad). */
  lever: { boom: number; stick: number; bucket: number; swing: number; left: number; right: number };
  joints: { swing: number; boom: number; stick: number; bucket: number };
  /** The undercarriage: where, which way, its tilt; forward speed along the tracks (m/s, + idlers leading) and the tracks' mean speed. */
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  v: number;
  track: number;
  /** The high travel range selected. */
  hi: boolean;
  /** The cab faces the idler end (the upper swung less than a quarter turn). */
  cabForward: boolean;
  /** The bucket's teeth over the ground (m). */
  teethUp: number;
  /** The tracks ran into something this frame; the horn was blown this frame. */
  hit: boolean;
  horn: boolean;
  /** A gamepad in use (the keys the hints name). */
  pad: boolean;
  /** The teeth (world, m). */
  teeth: [number, number, number];
  /** The grade guidance: its target taken from the work face's trench hub, or from the bank's (its batter); tracked or turned since its benchmark. */
  grade: { hub: boolean; slope: boolean; moved: boolean };
  /** Soil let go onto the ground this frame: where (the bucket's mouth) and how much (m^3 loose). */
  pours: Array<{ x: number; y: number; z: number; vol: number }>;
  /** Cut faces fallen in so far (m^3, a running total). */
  fell: number;
  /** The work face's design trench and the ground, for the trench's stages (null away from the face); the bank's batter (block E12). */
  design: GradeTarget | null;
  ground: TrenchGround | null;
  slope: GradeTarget | null;
  /** The work face's loading (block E11). */
  load: ShiftLoad;
  /** For the shift's tape (its replay, block E12): the height, the engine speed, the operator's head relative to the cab (rad: yaw + left, pitch + up), what is in the bucket (m^3 loose) and its soil. */
  tape: { y: number; rpm: number; headYaw: number; headPitch: number; fill: number; soil: number };
  /** For the safety rules (exrules.ts, block E13): people about, the swing, the load chart. */
  safety?: ExSafety;
}

/** The work face's trucks and the bucket among them, as the loading stage reads them. */
export interface ShiftLoad {
  /** Buckets tipped into a face truck this frame: which truck, how much went in (t), weighed on the lift, its share of a full bucket. */
  passes: Array<{ fleet: string; mass: number; weighed: boolean; share: number }>;
  /** Trucks sent off this frame, with what they carry (t, their own scales'). */
  sent: Array<{ fleet: string; payload: number }>;
  /** Knocks on the trucks' steel and soil spilled (beside a truck, or off the bucket on the way; m^3 loose): running totals. */
  knocks: number;
  spilled: number;
  /** The truck whose cab the bucket is over now ('' none). */
  overCab: string;
  /** Soil on the bays' floor (m^3: loose and pressed). */
  floor: number;
  /** Trucks in the bays (backing in or loading); one waiting at the hold point. */
  bays: number;
  waiting: boolean;
  /** The scale: this truck's total, its target (t), the passes added, a bucket weighed and not yet tipped. */
  total: number;
  target: number;
  scalePasses: number;
  pending: boolean;
  /** The scale zeroed on the empty bucket (it reads a little heavy until it is). */
  tared: boolean;
}

export interface ShiftCheck {
  id: string;
  label: string;
  done: boolean;
  /** Missed for good (it no longer can be met: the points are off). */
  failed?: boolean;
  /** Its live figure, after the label. */
  note?: string;
}

/** Points off, by kind (each capped); when (on the scene's clock) and where they were first taken. */
interface Mark {
  text: string;
  pts: number;
  cap: number;
  t: number;
  x: number;
  z: number;
}

const DEG = 180 / Math.PI;
/** The tape's step (s), and its extras for a frame that has none (a test's). */
const TAPE_STEP = 0.1 - 1e-6;
const NO_TAPE: ShiftFrame['tape'] = { y: 0, rpm: 0, headYaw: 0, headPitch: 0, fill: 0, soil: 0 };
/** A stage passed at this (the done card's green). */
export const SHIFT_PASS = 70;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
/** A shift's point off on the replay's timeline: its size as a deduction's kind. */
function shiftSeverity(pts: number): Severity {
  return pts >= 15 ? 'major' : pts >= 5 ? 'moderate' : 'minor';
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export abstract class ShiftStage {
  abstract readonly id: string;
  abstract readonly title: string;
  /** A word for it (the report's summary line). */
  abstract readonly short: string;
  /** What to do, said as the stage starts. */
  abstract readonly brief: string;
  readonly checks: ShiftCheck[] = [];
  startT = 0;
  endT = -1;
  /** 0..100 once done (-1 before). */
  score = -1;
  private readonly marks = new Map<string, Mark>();
  /** The frame being read (set by the shift before each update and the finish): when and where points go. */
  now = { t: 0, x: 0, z: 0 };

  begin(f: ShiftFrame): void {
    this.startT = f.t;
  }

  /** A frame: true when the stage is done. */
  abstract update(f: ShiftFrame): boolean;

  /** What to do next, for the card's last line. */
  abstract hint(f: ShiftFrame): string;

  /** The points the stage's own figures take off as it ends (shares, errors), before it is scored. */
  protected settle(_f: ShiftFrame): void {}

  /** Points off (`pts` more of kind `key`, to at most `cap` in all). */
  protected take(key: string, text: string, pts: number, cap = pts): void {
    const m = this.marks.get(key);
    if (m) {
      m.pts = Math.min(m.cap, m.pts + pts);
      m.text = text;
    } else this.marks.set(key, { text, pts: Math.min(cap, pts), cap, t: this.now.t, x: this.now.x, z: this.now.z });
  }

  protected check(id: string): ShiftCheck {
    return this.checks.find((c) => c.id === id)!;
  }

  /** Points off so far, the biggest first, rounded (those under half a point left out). */
  get deductions(): Array<{ text: string; pts: number }> {
    return [...this.marks.values()]
      .map((m) => ({ text: m.text, pts: Math.round(m.pts) }))
      .filter((m) => m.pts > 0)
      .sort((a, b) => b.pts - a.pts);
  }

  /** A safety rule broken in this stage (exrules.ts): its points off, counted (the rule's own events go on the replay's timeline). */
  penalise(e: ExRuleEvent): void {
    const n = (this.broken.get(e.rule) ?? 0) + 1;
    this.broken.set(e.rule, n);
    const pts = EX_POINTS[e.severity];
    this.take(`rule:${e.rule}`, `${e.text.replace(/: .*$/, '')}${n > 1 ? ` (${n}×)` : ''}`, pts, pts * EX_RULES.cap);
  }
  private readonly broken = new Map<string, number>();

  /** The same, in the order they were first taken, with when and where (the replay's marks): the stage's own figures, taken as it ends, at its end. The safety rules' are the shift's own events. */
  get timeline(): Array<{ text: string; pts: number; t: number; x: number; z: number }> {
    return [...this.marks.entries()]
      .filter(([k]) => !k.startsWith('rule:'))
      .map(([, m]) => m)
      .map((m) => ({ text: m.text, pts: Math.round(m.pts), t: m.t, x: m.x, z: m.z }))
      .filter((m) => m.pts > 0)
      .sort((a, b) => a.t - b.t);
  }

  finish(f: ShiftFrame): number {
    this.now = { t: f.t, x: f.x, z: f.z };
    this.settle(f);
    this.endT = f.t;
    this.score = this.base(f) - this.deductions.reduce((s, m) => s + m.pts, 0);
    this.score = Math.max(0, Math.min(100, Math.round(this.score)));
    return this.score;
  }

  /** What the stage starts from (100; the walk-around's own score). */
  protected base(_f: ShiftFrame): number {
    return 100;
  }

  get done(): boolean {
    return this.endT >= 0;
  }
}

/** 1. The walk-around, scored as the walk-around scores itself. */
class WalkStage extends ShiftStage {
  readonly id = 'walk';
  readonly short = 'Walk-around';
  readonly title = 'Pre-start walk-around';
  readonly brief = 'engine off, round the machine on foot: look at each ring until it fills, then 1 OK or 2 fault · J / L go round';
  private skipped = false;
  private walkScore = 0;

  constructor() {
    super();
    this.checks.push({ id: 'walk', label: 'Each checkpoint looked at and reported (1 OK · 2 fault)', done: false });
  }

  update(f: ShiftFrame): boolean {
    const c = this.check('walk');
    c.note = `${f.walk.count} of ${f.walk.of}`;
    if (f.walk.finished) {
      c.done = true;
      this.walkScore = f.walk.score;
      c.note = `faults found ${f.walk.found} of ${f.walk.faults}${f.walk.falseAlarms ? ` · ${f.walk.falseAlarms} false alarm${f.walk.falseAlarms > 1 ? 's' : ''}` : ''}`;
      return true;
    }
    // Started up without it (or it was left): the stage is over, with nothing for it.
    if (f.engine !== 'off' || !f.walk.active) {
      this.skipped = true;
      c.failed = true;
      this.take('skip', f.engine !== 'off' ? 'Engine started before the walk-around was done' : 'Walk-around left unfinished', 100);
      return true;
    }
    return false;
  }

  protected base(): number {
    return this.skipped ? 100 : this.walkScore;
  }

  hint(f: ShiftFrame): string {
    return `Walk-around: ${f.walk.count} of ${f.walk.of} checked · J / L walk round · look at a ring until it fills`;
  }
}

/** The eight motions tried (each joint both ways). */
const MOTIONS: Array<{ j: 'boom' | 'stick' | 'bucket' | 'swing'; sign: 1 | -1; name: string }> = [
  { j: 'boom', sign: 1, name: 'boom up' },
  { j: 'boom', sign: -1, name: 'boom down' },
  { j: 'stick', sign: -1, name: 'stick in' },
  { j: 'stick', sign: 1, name: 'stick out' },
  { j: 'bucket', sign: 1, name: 'bucket curl' },
  { j: 'bucket', sign: -1, name: 'bucket dump' },
  { j: 'swing', sign: 1, name: 'swing left' },
  { j: 'swing', sign: -1, name: 'swing right' },
];

/** 2. Into the seat, start it, idle it, warm the oil, try each motion. */
class StartStage extends ShiftStage {
  readonly id = 'start';
  readonly short = 'Start';
  readonly title = 'Start and warm up';
  readonly brief = `into the seat, belt on, start it with the safety lock lever up and idle it ${SHIFT.idle} s; warm the oil to ${SHIFT.warmTo} °C (hold the bucket curled against its stop, a few seconds at a time); then try each motion slowly, both ways`;
  /** How far each motion has gone (rad), the joints last frame, how long the engine has run (s). */
  readonly moved = MOTIONS.map(() => 0);
  private last: ShiftFrame['joints'] | null = null;
  private ran = 0;
  private rushed = false;

  constructor() {
    super();
    this.checks.push(
      { id: 'seat', label: 'In the seat (U from the walk-around)', done: false },
      { id: 'belt', label: 'Seat belt fastened (C)', done: false },
      { id: 'start', label: `Started with the lock lever up, idled ${SHIFT.idle} s`, done: false },
      { id: 'warm', label: `Hydraulic oil warmed to ${SHIFT.warmTo} °C`, done: false },
      { id: 'motions', label: 'Each motion tried slowly, both ways', done: false },
    );
  }

  get tried(): number {
    return this.moved.filter((m) => m >= SHIFT.tryMove).length;
  }

  update(f: ShiftFrame): boolean {
    const running = f.engine === 'running';
    if (!f.onFoot) this.check('seat').done = true;
    this.check('belt').done = f.belt;
    if (running) this.ran += f.dt;
    const st = this.check('start');
    st.note = running ? (this.ran < SHIFT.idle ? `idling ${Math.floor(this.ran)} s` : undefined) : undefined;
    if (running && !f.locked && this.ran < SHIFT.idle && !this.rushed) {
      this.rushed = true;
      this.take('rush', `Lock lever lowered after ${Math.round(this.ran)} s: let it idle ${SHIFT.idle} s first`, 10);
    }
    if (running && this.ran >= SHIFT.idle) st.done = true;
    const warm = this.check('warm');
    if (f.oilT >= SHIFT.warmTo) warm.done = true;
    warm.note = warm.done ? undefined : `${f.oilT.toFixed(1)} °C`;
    // The joints' moves while the oil drives them (the lever down, the engine running).
    const working = running && !f.locked;
    if (this.last && working) {
      MOTIONS.forEach((m, i) => {
        const d = (f.joints[m.j] - this.last![m.j]) * m.sign;
        if (d > 0) this.moved[i] += d;
      });
    }
    this.last = { ...f.joints };
    const mo = this.check('motions');
    mo.done = this.tried === MOTIONS.length;
    mo.note = mo.done ? undefined : `${this.tried} of ${MOTIONS.length}`;
    if (working) {
      // Full lever on the big functions with the oil still cold: the pumps, the seals and the relief valves pay.
      const L = f.lever;
      if (f.oilT < SHIFT.warmTo && Math.max(Math.abs(L.boom), Math.abs(L.stick), Math.abs(L.swing)) > SHIFT.hardLever) this.take('cold', `Worked hard on cold oil (under ${SHIFT.warmTo} °C)`, 2 * f.dt, 20);
      if (!f.belt && (Math.abs(L.boom) + Math.abs(L.stick) + Math.abs(L.bucket) + Math.abs(L.swing) > 0.2)) this.take('belt', 'Worked without the seat belt', 5);
    }
    return this.checks.every((c) => c.done);
  }

  hint(f: ShiftFrame): string {
    const lock = f.pad ? 'LB' : 'Q';
    if (!this.check('seat').done) return 'U: into the cab';
    if (!f.belt) return 'C: fasten the seat belt';
    if (f.engine !== 'running') return `${f.pad ? 'Start' : 'Enter'}: start the engine (the lock lever stays up)`;
    if (!this.check('start').done) return `Idling: ${Math.max(0, Math.ceil(SHIFT.idle - this.ran))} s more with the lever up · the monitor's lamps going out`;
    if (f.locked) return `${lock}: lower the safety lock lever`;
    if (!this.check('warm').done) return `Oil ${f.oilT.toFixed(1)} °C: curl the bucket (${f.pad ? 'right stick ←' : '←'}) to its stop and hold it there a few seconds, again and again`;
    const left = MOTIONS.filter((_, i) => this.moved[i] < SHIFT.tryMove).map((m) => m.name);
    return `Try slowly: ${left.join(', ')}`;
  }
}

/** 3. To the face: horn, sprockets behind, low range, bucket low, nothing hit. */
class TravelStage extends ShiftStage {
  readonly id = 'travel';
  readonly short = 'Travel';
  readonly title = 'Travel to the work face';
  readonly brief = 'a blast of the horn, then travel (R) to the mark at the face: the drive sprockets behind you, low range, the bucket carried low (0.3 to 1 m), nothing hit';
  /** Distance travelled (m): in all, with the sprockets leading or the cab the wrong way, in high range, the bucket too high or dragging. */
  dist = 0;
  wrongWay = 0;
  high = 0;
  badBucket = 0;
  hits = 0;
  private hitting = false;
  private horned = false;

  constructor(private readonly stand: { x: number; z: number }) {
    super();
    this.checks.push(
      { id: 'horn', label: 'Horn before moving off (Space)', done: false },
      { id: 'way', label: 'Sprockets behind, the cab facing the way you go', done: true },
      { id: 'low', label: 'Low range on the pit floor', done: true },
      { id: 'bucket', label: 'Bucket carried low (0.3 to 1 m)', done: true },
      { id: 'arrive', label: 'At the mark in front of the muckpile', done: false },
    );
  }

  begin(f: ShiftFrame): void {
    super.begin(f);
    // Blown while it was still parked, at the end of the start-up, counts.
    this.horned = f.horn;
  }

  private share(m: number): number {
    return this.dist > 0.5 ? m / this.dist : 0;
  }

  update(f: ShiftFrame): boolean {
    if (f.horn) this.horned = true;
    const horn = this.check('horn');
    const ds = f.track * f.dt;
    if (ds > 0 && f.track > 0.05) {
      if (this.dist < 1 && this.dist + ds >= 1 && !this.horned) {
        horn.failed = true;
        this.take('horn', 'Moved off without a blast of the horn', 10);
      }
      this.dist += ds;
      if (!(f.v > 0.03 && f.cabForward) && Math.abs(f.v) > 0.03) this.wrongWay += ds;
      if (f.hi) this.high += ds;
      if (f.teethUp < SHIFT.carry[0] || f.teethUp > SHIFT.carry[1]) this.badBucket += ds;
    }
    horn.done = this.horned && !horn.failed;
    if (f.hit && !this.hitting) {
      this.hits++;
      this.take('hit', `Ran into something ${this.hits}×`, 10, 20);
    }
    this.hitting = f.hit;
    const pct = (m: number) => `${Math.round(100 * this.share(m))}%`;
    const way = this.check('way');
    way.done = this.wrongWay <= SHIFT.forgive;
    way.note = this.wrongWay > 0.5 ? `${pct(this.wrongWay)} wrong way` : undefined;
    const low = this.check('low');
    low.done = this.high <= SHIFT.forgive;
    low.note = this.high > 0.5 ? `${pct(this.high)} in high` : undefined;
    const b = this.check('bucket');
    b.done = this.badBucket <= SHIFT.forgive;
    b.note = `${f.teethUp.toFixed(1)} m${this.badBucket > 0.5 ? ` · ${pct(this.badBucket)} too high or low` : ''}`;
    const d = Math.hypot(f.x - this.stand.x, f.z - this.stand.z);
    const ar = this.check('arrive');
    ar.note = `${d.toFixed(0)} m`;
    ar.done = d <= SHIFT.arrive;
    return ar.done;
  }

  protected settle(): void {
    // Shares of the way, the first few metres of each forgiven.
    const over = (m: number) => (this.dist > 0.5 ? Math.max(0, m - SHIFT.forgive) / this.dist : 0);
    if (over(this.wrongWay) > 0) this.take('way', `Sprockets leading or the cab backwards for ${Math.round(this.wrongWay)} m`, 25 * over(this.wrongWay), 25);
    if (over(this.high) > 0) this.take('high', `High range for ${Math.round(this.high)} m on the pit floor`, 15 * over(this.high), 15);
    if (over(this.badBucket) > 0) this.take('bucket', `Bucket carried too high or dragged for ${Math.round(this.badBucket)} m`, 25 * over(this.badBucket), 25);
  }

  hint(f: ShiftFrame): string {
    if (!this.horned && this.dist < 1) return 'Space: a blast of the horn, then R: travel';
    if (f.teethUp > SHIFT.carry[1]) return `Bucket ${f.teethUp.toFixed(1)} m up: lower the boom (↓) to carry it 0.3 to 1 m off the ground`;
    if (f.teethUp < SHIFT.carry[0] && f.track > 0.05) return 'Bucket on the ground: lift it a little (↑) as you go';
    if (f.v < -0.03 || !f.cabForward) return 'The sprockets are leading: travel with them behind you, the cab over the idlers';
    if (f.hi) return `${f.pad ? 'RB' : 'E'}: low range on the pit floor`;
    const d = Math.hypot(f.x - this.stand.x, f.z - this.stand.z);
    return `To the mark at the face: ${d.toFixed(0)} m · W / S both tracks, A / D turn`;
  }
}

/** 4. On the mark, square to the face, sprockets at the back, level, stopped. */
class SetupStage extends ShiftStage {
  readonly id = 'setup';
  readonly short = 'Set-up';
  readonly title = 'Set up at the face';
  readonly brief = 'on the mark, the tracks square to the face with the drive sprockets at the back, standing level, then stop';
  private held = 0;
  /** The figures as it stopped: off the mark (m), out of square (rad), the most tilt (rad). */
  off = 0;
  skew = 0;
  tilt = 0;
  private hits = 0;
  private hitting = false;

  constructor(private readonly stand: { x: number; z: number; yaw: number }) {
    super();
    this.checks.push(
      { id: 'spot', label: `On the mark (within ${SHIFT.spot} m)`, done: false },
      { id: 'square', label: `Tracks square to the face (within ${Math.round(SHIFT.square * DEG)}°)`, done: false },
      { id: 'sprockets', label: 'Drive sprockets away from the face', done: false },
      { id: 'level', label: `Standing level (under ${Math.round(SHIFT.level * DEG)}°)`, done: false },
      { id: 'still', label: `Stopped, held ${SHIFT.hold} s`, done: false },
    );
  }

  update(f: ShiftFrame): boolean {
    if (f.hit && !this.hitting) this.hits++;
    this.hitting = f.hit;
    const S = this.stand;
    this.off = Math.hypot(f.x - S.x, f.z - S.z);
    // Square: the tracks along the face's normal, either way round; the sprockets: which way round.
    const e = wrap(f.yaw - S.yaw);
    this.skew = Math.abs(wrap(2 * e) / 2);
    this.tilt = Math.max(Math.abs(f.pitch), Math.abs(f.roll));
    const spot = this.check('spot');
    spot.done = this.off <= SHIFT.spot;
    spot.note = `${this.off.toFixed(1)} m`;
    const sq = this.check('square');
    sq.done = this.skew <= SHIFT.square;
    sq.note = `${(this.skew * DEG).toFixed(1)}°`;
    this.check('sprockets').done = Math.cos(e) > 0;
    const lv = this.check('level');
    lv.done = this.tilt <= SHIFT.level;
    lv.note = `${(this.tilt * DEG).toFixed(1)}°`;
    const ok = spot.done && sq.done && this.check('sprockets').done && lv.done;
    const still = f.track < 0.02 && f.engine === 'running';
    this.held = ok && still ? this.held + f.dt : 0;
    const st = this.check('still');
    st.done = this.held >= SHIFT.hold;
    st.note = ok && still && !st.done ? `${this.held.toFixed(1)} s` : undefined;
    return st.done;
  }

  protected settle(): void {
    // Graded on where it stopped: a little off is fine, more costs.
    if (this.off > 0.4) this.take('off', `${this.off.toFixed(1)} m off the mark`, 15 * (this.off - 0.4), 20);
    if (this.skew * DEG > 1.5) this.take('skew', `${(this.skew * DEG).toFixed(1)}° out of square with the face`, 3 * (this.skew * DEG - 1.5), 15);
    if (this.tilt * DEG > 1.5) this.take('tilt', `Standing ${(this.tilt * DEG).toFixed(1)}° off level`, 3 * (this.tilt * DEG - 1.5), 10);
    if (this.hits) this.take('hit', 'Ran into something setting up', 10);
  }

  hint(f: ShiftFrame): string {
    if (!this.check('sprockets').done) return 'The sprockets face the rock: turn it round, the idlers to the face';
    if (!this.check('spot').done) return `To the mark: ${this.off.toFixed(1)} m · the track outlines on the ground`;
    if (!this.check('square').done) return `${(this.skew * DEG).toFixed(1)}° out of square: turn a little (A / D)`;
    if (!this.check('level').done) return 'Not level: find flatter ground on the mark';
    return f.track > 0.02 ? 'Stop the tracks' : `Hold it: ${Math.max(0, SHIFT.hold - this.held).toFixed(1)} s`;
  }
}

/** In the trench's footprint (along a little past the stretch, across to its top edges and a little more). */
function inTrench(t: GradeTarget, x: number, z: number): boolean {
  const [a, c] = gradeFrame(t, x, z);
  return a >= TRENCH.from - 0.5 && a <= TRENCH.to + 0.5 && Math.abs(c) <= trenchTopHalf(t) + 0.3;
}

/** 5. Three trucks loaded to their target on the scale, weighed, clear of the cabs, clean; the bays cleaned after. */
class LoadStage extends ShiftStage {
  readonly id = 'load';
  readonly short = 'Loading';
  readonly title = 'Load three trucks';
  readonly brief: string;
  /** The trucks sent off (fleet, payload); the buckets in (when, which truck, share of a full one); those unweighed. */
  readonly sent: Array<{ fleet: string; payload: number }> = [];
  readonly passes: Array<{ t: number; fleet: string; share: number }> = [];
  private unweighed = 0;
  private knocks0 = 0;
  private spill0 = 0;
  private floor0 = 0;
  /** Over a cab: which truck now, when the bucket was last over one, how many times. */
  private cab = '';
  private cabAt = -100;
  private cabs = 0;
  private readonly lo: number;
  private readonly hi: number;

  constructor(private readonly target: number) {
    super();
    this.lo = target * (1 - LOAD.band);
    this.hi = target * (1 + LOAD.band);
    const lo = this.lo.toFixed(1);
    const hi = this.hi.toFixed(1);
    this.brief = `zero the scale on the empty bucket (,), horn once for a truck; load it from the muckpile to ${target} t on the scale (${lo} to ${hi} t), each bucket weighed on a steady lift; never over a truck's cab, no knocks, little spilled; two blasts send it off. After the third, clean the spill off the bays' floor`;
    this.checks.push(
      { id: 'trucks', label: `${LOAD.trucks} trucks loaded to ${lo}–${hi} t`, done: false },
      { id: 'weighed', label: 'Every bucket weighed on a steady lift', done: false },
      { id: 'cab', label: "The bucket never over a truck's cab", done: false },
      { id: 'clean', label: 'No knocks on the trucks, little spilled', done: false },
      { id: 'floor', label: "The bays' floor cleaned up after", done: false },
    );
  }

  begin(f: ShiftFrame): void {
    super.begin(f);
    this.knocks0 = f.load.knocks;
    this.spill0 = f.load.spilled;
    this.floor0 = f.load.floor;
  }

  /** Since the stage began: knocks, soil spilled (m^3), soil on the bays' floor (m^3). */
  private knocks(f: ShiftFrame): number {
    return Math.max(0, f.load.knocks - this.knocks0);
  }

  private spilled(f: ShiftFrame): number {
    return Math.max(0, f.load.spilled - this.spill0);
  }

  private floor(f: ShiftFrame): number {
    return Math.max(0, f.load.floor - this.floor0);
  }

  update(f: ShiftFrame): boolean {
    const L = f.load;
    for (const p of L.passes) {
      this.passes.push({ t: f.t, fleet: p.fleet, share: p.share });
      if (!p.weighed) this.unweighed++;
    }
    for (const q of L.sent) {
      if (this.sent.length >= LOAD.trucks) break;
      this.sent.push(q);
      const pct = Math.round((100 * (q.payload - this.target)) / this.target);
      if (q.payload > this.hi) this.take('over', `Truck ${q.fleet} overloaded: ${q.payload.toFixed(1)} t (+${pct} %)`, 10 + Math.max(0, pct - 5), 30);
      else if (q.payload < this.lo) this.take('under', `Truck ${q.fleet} sent off short: ${q.payload.toFixed(1)} t (${pct} %)`, 8 + 0.5 * Math.max(0, -pct - 5), 24);
    }
    // The bucket over a truck's cab: counted as it goes over (once, until it has been clear of the cabs a while).
    if (L.overCab) {
      if (L.overCab !== this.cab && f.t - this.cabAt > LOAD.rearm) {
        this.cabs++;
        this.take('cab', `Bucket over a truck's cab (${this.cabs}×)`, 10, 20);
      }
      this.cab = L.overCab;
      this.cabAt = f.t;
    } else if (f.t - this.cabAt > LOAD.rearm) this.cab = '';
    const n = this.sent.length;
    const all = n >= LOAD.trucks;
    const tr = this.check('trucks');
    tr.note = n ? `${n} of ${LOAD.trucks} · ${this.sent.map((q) => q.payload.toFixed(1)).join(', ')} t` : `0 of ${LOAD.trucks}`;
    tr.failed = this.sent.some((q) => q.payload < this.lo || q.payload > this.hi);
    tr.done = all && !tr.failed;
    const we = this.check('weighed');
    we.note = `${this.passes.length} bucket${this.passes.length === 1 ? '' : 's'}${this.unweighed ? ` · ${this.unweighed} unweighed` : ''}`;
    we.failed = this.unweighed > 0;
    we.done = all && !we.failed;
    const cb = this.check('cab');
    cb.failed = this.cabs > 0;
    cb.done = all && !cb.failed;
    const knocks = this.knocks(f);
    const spilled = this.spilled(f);
    const cl = this.check('clean');
    cl.note = `${knocks} knock${knocks === 1 ? '' : 's'} · ${spilled.toFixed(1)} m³ spilled`;
    cl.failed = knocks > 0 || spilled > LOAD.spill;
    cl.done = all && !cl.failed;
    const fl = this.check('floor');
    const left = this.floor(f);
    fl.note = left >= 0.05 ? `${left.toFixed(1)} m³ on it` : undefined;
    fl.done = all && left <= LOAD.clean;
    return fl.done;
  }

  /** The cycles: from one bucket into a truck to the next into the same one (s), the waits for a truck left out. */
  get cycles(): number[] {
    const out: number[] = [];
    for (let i = 1; i < this.passes.length; i++) {
      const a = this.passes[i - 1];
      const b = this.passes[i];
      if (a.fleet === b.fleet && b.t - a.t < LOAD.wait) out.push(b.t - a.t);
    }
    return out;
  }

  /** The mean bucket's share of a full one (0..1). */
  get fill(): number {
    return this.passes.length ? this.passes.reduce((a, p) => a + Math.min(1, p.share), 0) / this.passes.length : 0;
  }

  /** The mean cycle (s; 0 before two buckets into one truck). */
  get cycle(): number {
    const c = this.cycles;
    return c.length ? c.reduce((a, v) => a + v, 0) / c.length : 0;
  }

  protected settle(f: ShiftFrame): void {
    if (this.unweighed) this.take('unweighed', `${this.unweighed} bucket${this.unweighed > 1 ? 's' : ''} tipped in unweighed`, 2 * this.unweighed, 10);
    const knocks = this.knocks(f);
    if (knocks) this.take('knock', `Knocked a truck's body ${knocks}×`, 3 * knocks, 15);
    const spilled = this.spilled(f);
    if (spilled > LOAD.spill) this.take('spill', `${spilled.toFixed(1)} m³ spilled`, 5 * (spilled - LOAD.spill), 15);
    const fill = this.fill;
    if (this.passes.length && fill < LOAD.fill) this.take('fill', `Part buckets: ${Math.round(fill * 100)} % full on average`, 40 * (LOAD.fill - fill), 10);
    const cyc = this.cycle;
    if (cyc > LOAD.par) this.take('cycle', `Cycle ${Math.round(cyc)} s (par ${LOAD.par} s)`, cyc - LOAD.par, 15);
  }

  hint(f: ShiftFrame): string {
    const L = f.load;
    const horn = f.pad ? 'L3' : 'Space';
    const n = this.sent.length;
    if (n >= LOAD.trucks) return `Clean up: ${this.floor(f).toFixed(1)} m³ spilled on the bays' floor · bucket it back onto the pile`;
    if (L.overCab) return "Over the truck's cab: swing back over its body · never over the cab, its driver is in it";
    if (!L.tared && !this.passes.length) return `Zero the scale: lift the empty bucket steadily, then ,${!L.bays && L.waiting ? ` · ${horn} once: call a truck in` : ''}`;
    if (!L.bays) return L.waiting ? `${horn} once: call the truck at the hold point into a bay` : 'The next truck is on its way to the hold point';
    if (L.total >= this.lo) return `Loaded: ${L.total.toFixed(1)} t · ${horn} twice: send it off`;
    if (L.pending) return `Weighed: tip it into the truck · ${L.total.toFixed(1)} of ${L.target} t so far`;
    const rem = L.target - L.total;
    const mean = L.scalePasses ? L.total / L.scalePasses : 0;
    if (mean > 0.3 && rem < mean * 1.1) return `Last pass: ${rem.toFixed(1)} t, about ${Math.round((100 * rem) / mean)} % of a bucket`;
    return `Truck ${n + 1} of ${LOAD.trucks}: ${L.total.toFixed(1)} of ${L.target} t · full buckets, each lifted steadily to weigh it`;
  }
}

/** 5. The trench (block E10): a stretch of the design trench dug to grade on the guidance, its spoil in its area. */
class TrenchStage extends ShiftStage {
  readonly id = 'trench';
  readonly short = 'Trench';
  readonly title = 'Dig the trench to grade';
  readonly brief = `over to the trench west of the face: set up on its line behind the hub (the outline on the ground), the teeth on the hub and X takes its design; dig the first ${TRENCH.to - TRENCH.from} m of it to grade on the guidance, the spoil in the coned area, ${TRENCH.edge} m back from the edge at least`;
  survey: TrenchSurvey | null = null;
  /** Tipped outside the spoil area and the trench (m^3). */
  outside = 0;
  private surveyed = -1;
  private fell0 = 0;
  private lined = false;
  private benched = false;
  private off = 0;
  private skew = 0;
  private wrongEnd = false;
  private up = 0;

  constructor(private readonly area: ShiftArea | null) {
    super();
    this.checks.push(
      { id: 'line', label: 'Set up on its line, behind the hub', done: false },
      { id: 'bm', label: 'Its design from the hub (X)', done: false },
      { id: 'grade', label: `Bottom to grade end to end (±${TRENCH.tol * 100} cm)`, done: false },
      { id: 'walls', label: 'Walls in line, a bucket wide', done: false },
      { id: 'spoil', label: `Spoil in its area, ${TRENCH.edge} m back from the edge`, done: false },
    );
  }

  begin(f: ShiftFrame): void {
    super.begin(f);
    this.fell0 = f.fell;
  }

  update(f: ShiftFrame): boolean {
    const D = f.design;
    const G = f.ground;
    if (!D || !G) return false;
    const st = trenchStand(D);
    this.off = Math.hypot(f.x - st.x, f.z - st.z);
    const e = wrap(f.yaw - st.yaw);
    this.skew = Math.abs(wrap(2 * e) / 2);
    this.wrongEnd = Math.cos(e) < 0;
    if (!this.lined) this.lined = this.off <= TRENCH.spot && this.skew <= SHIFT.square && !this.wrongEnd && f.track < 0.02;
    const line = this.check('line');
    line.done = this.lined;
    line.note = this.lined ? undefined : `${this.off.toFixed(1)} m`;
    const bm = this.check('bm');
    bm.done = f.grade.hub && !f.grade.moved;
    bm.note = f.grade.hub && f.grade.moved ? 'moved: touch the hub again' : undefined;
    if (bm.done) this.benched = true;
    for (const p of f.pours) {
      const A = this.area;
      const inArea = !!A && p.x >= A.x0 && p.x <= A.x1 && p.z >= A.z0 && p.z <= A.z1;
      if (!inArea && !inTrench(D, p.x, p.z)) this.outside += p.vol;
    }
    if (!this.survey || f.t - this.surveyed >= 0.5) {
      this.survey = surveyTrench(D, G);
      this.surveyed = f.t;
    }
    const S = this.survey;
    const gr = this.check('grade');
    gr.done = S.dug >= TRENCH.dugOut;
    gr.note = `${Math.round(S.dug * 100)}% down${S.low ? ` · ${S.low} over` : ''}`;
    const w = this.check('walls');
    w.done = S.walled > 0 && !S.crooked && !S.narrowAt && !S.wideAt;
    w.note = S.walled ? `±${Math.round(S.line * 100)} cm, ${S.width.toFixed(1)} m wide` : undefined;
    const sp = this.check('spoil');
    sp.done = S.nearSpoil < 0.3 && this.outside < 0.3;
    sp.note = this.outside >= 0.3 ? `${this.outside.toFixed(1)} m³ outside` : Number.isFinite(S.nearest) ? `nearest ${S.nearest.toFixed(1)} m` : undefined;
    // Done once it is dug out and the bucket is lifted out of it a moment.
    const clear = f.teeth[1] > G.made(f.teeth[0], f.teeth[2]) + 0.3;
    this.up = gr.done && clear ? this.up + f.dt : 0;
    return this.up >= 2;
  }

  protected settle(f: ShiftFrame): void {
    if (!f.design || !f.ground) return;
    const S = (this.survey = surveyTrench(f.design, f.ground));
    if (!this.benched) this.take('bm', "Dug without the trench's design from its hub (X)", 15);
    if (S.low) this.take('over', `Over-dug: ${S.low} of ${S.n} bottom readings more than ${TRENCH.tol * 100} cm low (worst ${Math.round(S.worstLow * 100)} cm)`, (40 * S.low) / S.n + (S.worstLow > 0.15 ? 5 : 0), 25);
    if (S.high) this.take('high', `Left high: ${S.high} of ${S.n} bottom readings (worst ${Math.round(S.worstHigh * 100)} cm)`, (30 * S.high) / S.n, 15);
    if (S.crooked) this.take('line', `Walls out of line at ${S.crooked} of ${S.walled} stations (±${Math.round(S.line * 100)} cm)`, (20 * S.crooked) / S.walled, 15);
    if (S.wideAt) this.take('wide', `Wider than the design at ${S.wideAt} of ${S.walled} stations: more to backfill`, (15 * S.wideAt) / S.walled, 10);
    if (S.narrowAt) this.take('narrow', `Narrower than the bucket at ${S.narrowAt} of ${S.walled} stations`, (15 * S.narrowAt) / S.walled, 10);
    if (S.nearSpoil >= 0.3) this.take('edge', `${S.nearSpoil.toFixed(1)} m³ of spoil within ${TRENCH.edge} m of the edge`, 5 * S.nearSpoil, 20);
    if (this.outside >= 0.3) this.take('outside', `${this.outside.toFixed(1)} m³ tipped outside the spoil area`, 4 * this.outside, 15);
    const fell = f.fell - this.fell0;
    if (fell >= 0.5) this.take('fell', `A wall fell in: ${fell.toFixed(1)} m³`, 5 * fell, 15);
    const el = f.t - this.startT;
    if (el > TRENCH.par) this.take('time', `Took ${mmss(el)} (par ${mmss(TRENCH.par)})`, (2 * (el - TRENCH.par)) / 60, 15);
  }

  hint(f: ShiftFrame): string {
    if (!f.design) return 'The trench is staked out at the work face';
    if (!this.lined) {
      if (this.off <= TRENCH.spot && this.wrongEnd) return 'Facing the wrong way: the idlers towards the trench, the sprockets behind';
      if (this.off <= TRENCH.spot && this.skew > SHIFT.square) return `${(this.skew * DEG).toFixed(1)}° off its line: turn a little (A / D)`;
      if (this.off <= TRENCH.spot) return 'Stop the tracks on the mark';
      return `To the trench: ${this.off.toFixed(1)} m to its set-up mark, on its line behind the hub, facing out along it`;
    }
    if (!this.check('bm').done) return f.grade.hub ? 'Moved since the benchmark: the teeth on the hub again, X' : "The teeth on the trench's hub (the blue top at its near end), then X";
    const S = this.survey;
    if (S && this.outside >= 0.3) return 'Spoil outside its area: tip it in the coned area across the trench from the stakes';
    if (S && S.nearSpoil >= 0.3) return `Spoil too near the edge: tip it ${TRENCH.edge} m back at least, or the wall falls in`;
    if (S && !this.check('grade').done) return `Dig to grade: ${Math.round((1 - S.dug) * 100)}% of the bottom still high${S.low ? ' · over-dug in places: no deeper there' : ''} · the light bar and the tone; the stakes and the line keep it straight`;
    return 'Dug: lift the bucket out of the trench';
  }
}

/** 6. The backfill (block E10): over the pipe laid in the trench, placed and not dropped, filled back, tracked over. */
class BackfillStage extends ShiftStage {
  readonly id = 'backfill';
  readonly short = 'Backfill';
  readonly title = 'Backfill over the pipe';
  readonly brief = `the crew has laid the pipe: the spoil back over it, the first of it placed low over the pipe (the bucket under ${TRENCH.drop} m above it), not dropped; the trench filled back to the ground, not heaped; then tracked over to settle it`;
  survey: TrenchSurvey | null = null;
  /** Fill let go from too high over the uncovered pipe: how many times, the highest (m over the pipe). */
  drops = 0;
  dropHigh = 0;
  private dropAt = -100;
  private surveyed = -1;
  private held = 0;
  /** Filled back (it stays so: tracked over, the fill settles), and how fully, when it was. */
  private full = false;
  private fullShare = 0;

  constructor() {
    super();
    this.checks.push(
      { id: 'cover', label: `The pipe covered ${TRENCH.cover} m, the fill placed`, done: false },
      { id: 'fill', label: 'Filled back to the ground, not heaped', done: false },
      { id: 'tracked', label: 'Tracked over the fill to settle it', done: false },
      { id: 'still', label: 'Stopped, held 2 s', done: false },
    );
  }

  update(f: ShiftFrame): boolean {
    const D = f.design;
    const G = f.ground;
    if (!D || !G) return false;
    if (!this.survey || f.t - this.surveyed >= 0.5) {
      this.survey = surveyTrench(D, G);
      this.surveyed = f.t;
    }
    const S = this.survey;
    // Fill let go over the trench while the pipe is still bare: from how high over the pipe.
    if (S.cover < TRENCH.cover) {
      for (const p of f.pours) {
        if (!inTrench(D, p.x, p.z)) continue;
        const over = p.y - (gradeBottom(D, p.x, p.z) + TRENCH.pipe);
        if (over <= TRENCH.drop) continue;
        if (f.t - this.dropAt > 1.5) this.drops++;
        this.dropAt = f.t;
        this.dropHigh = Math.max(this.dropHigh, over);
      }
    }
    const cv = this.check('cover');
    cv.done = S.cover >= TRENCH.cover;
    cv.note = `${cv.done ? '' : `${Math.max(0, Math.round(S.cover * 100))} cm`}${this.drops ? `${cv.done ? '' : ' · '}dropped ${this.drops}×` : ''}` || undefined;
    const fl = this.check('fill');
    if (!this.full && S.filled >= TRENCH.filled && S.mound <= TRENCH.mound) {
      this.full = true;
      this.fullShare = S.filled;
    }
    fl.done = this.full;
    fl.note = this.full ? undefined : S.mound > TRENCH.mound ? `heaped ${S.mound.toFixed(1)} m` : `${Math.round(S.filled * 100)}%`;
    const share = S.fillPressed / Math.max(1e-6, S.fillLoose + S.fillPressed);
    const tr = this.check('tracked');
    tr.done = share >= TRENCH.tracked;
    tr.note = `${Math.round(share * 100)}% settled`;
    const ok = cv.done && fl.done && tr.done;
    this.held = ok && f.track < 0.02 ? this.held + f.dt : 0;
    const st = this.check('still');
    st.done = this.held >= 2;
    st.note = ok && !st.done && this.held > 0 ? `${this.held.toFixed(1)} s` : undefined;
    return st.done;
  }

  protected settle(f: ShiftFrame): void {
    if (!f.design || !f.ground) return;
    const S = (this.survey = surveyTrench(f.design, f.ground));
    if (this.drops) this.take('drop', `Fill dropped on the pipe from ${this.dropHigh.toFixed(1)} m (${this.drops}×)`, 5 * this.drops, 20);
    const low = this.full ? this.fullShare : S.filled;
    if (low < 1) this.take('low', `Left low at ${Math.round((1 - low) * trenchStations().length)} of ${trenchStations().length} stations`, 20 * (1 - low), 10);
    const el = f.t - this.startT;
    if (el > TRENCH.parFill) this.take('time', `Took ${mmss(el)} (par ${mmss(TRENCH.parFill)})`, (2 * (el - TRENCH.parFill)) / 60, 15);
  }

  hint(_f: ShiftFrame): string {
    const S = this.survey;
    if (!S) return 'Backfill the trench';
    if (!this.check('cover').done) return `Over the pipe: let the fill go low (the bucket under ${TRENCH.drop} m above it), not dropped from height · ${Math.max(0, Math.round(S.cover * 100))} of ${TRENCH.cover * 100} cm over it`;
    if (!this.full && S.mound > TRENCH.mound) return 'Heaped too high: spread the top back towards the ground';
    if (!this.full) return `Fill it back to the ground: ${Math.round(S.filled * 100)}% so far · heap it a little: it settles when it is tracked over`;
    if (!this.check('tracked').done) return 'Track over the fill: one track along the trench, its length (R: travel)';
    return 'Stop the tracks: done';
  }
}
/** 8. The batter (block E12): the bank's face trimmed to its design slope on the guidance, the trimmings off its toe. */
class SlopeStage extends ShiftStage {
  readonly id = 'slope';
  readonly short = 'Batter';
  readonly title = 'Trim the batter';
  readonly brief = `over to the bank east of the bays: set up facing it on its middle line, the teeth on the hub at its toe and X takes its design (a batter of 1 up for 2 across); trim its face to grade (±${SLOPE.tol * 100} cm) and not under it, the trimmings taken away from its toe`;
  survey: SlopeSurvey | null = null;
  private surveyed = -1;
  private lined = false;
  private benched = false;
  private off = 0;
  private skew = 0;
  private wrongEnd = false;
  private up = 0;

  constructor() {
    super();
    this.checks.push(
      { id: 'line', label: 'Set up facing it, on its middle line', done: false },
      { id: 'bm', label: 'Its design from the hub at its toe (X)', done: false },
      { id: 'grade', label: `The face trimmed to grade (±${SLOPE.tol * 100} cm)`, done: false },
      { id: 'toe', label: 'The trimmings cleared from its toe', done: false },
    );
  }

  update(f: ShiftFrame): boolean {
    const D = f.slope;
    const G = f.ground;
    if (!D || !G) return false;
    const st = slopeStand(D);
    this.off = Math.hypot(f.x - st.x, f.z - st.z);
    const e = wrap(f.yaw - st.yaw);
    this.skew = Math.abs(wrap(2 * e) / 2);
    this.wrongEnd = Math.cos(e) < 0;
    if (!this.lined) this.lined = this.off <= SLOPE.spot && this.skew <= SHIFT.square && !this.wrongEnd && f.track < 0.02;
    const line = this.check('line');
    line.done = this.lined;
    line.note = this.lined ? undefined : `${this.off.toFixed(1)} m`;
    const bm = this.check('bm');
    bm.done = f.grade.slope && !f.grade.moved;
    bm.note = f.grade.slope && f.grade.moved ? 'moved: touch the hub again' : undefined;
    if (bm.done) this.benched = true;
    if (!this.survey || f.t - this.surveyed >= 0.5) {
      this.survey = surveySlope(D, G);
      this.surveyed = f.t;
    }
    const S = this.survey;
    const gr = this.check('grade');
    gr.done = S.trimmed >= SLOPE.trimmed;
    gr.note = `${Math.round(S.trimmed * 100)}% trimmed${gr.done ? '' : ` · ${S.left.toFixed(1)} m³ to go`}${S.low ? ` · ${S.low} under` : ''}`;
    const toe = this.check('toe');
    toe.done = gr.done && S.toe <= SLOPE.toeLeft;
    toe.note = S.toe > 0.05 ? `${S.toe.toFixed(1)} m³ at it` : undefined;
    // Done once it is trimmed, its toe clear, and the bucket lifted clear of it a moment.
    const clear = f.teeth[1] > G.surface(f.teeth[0], f.teeth[2]) + 0.3;
    this.up = toe.done && clear ? this.up + f.dt : 0;
    return this.up >= 2;
  }

  protected settle(f: ShiftFrame): void {
    if (!f.slope || !f.ground) return;
    const S = (this.survey = surveySlope(f.slope, f.ground));
    if (!this.benched) this.take('bm', "Trimmed without the batter's design from its hub (X)", 15);
    if (S.low) this.take('under', `Cut under the batter: ${S.low} of ${S.n} readings more than ${SLOPE.tol * 100} cm under (worst ${Math.round(S.worstLow * 100)} cm)`, (40 * S.low) / S.n + (S.worstLow > 0.25 ? 5 : 0), 25);
    if (S.high) this.take('high', `Left high: ${S.high} of ${S.n} readings (worst ${Math.round(S.worstHigh * 100)} cm)`, (30 * S.high) / S.n, 15);
    const el = f.t - this.startT;
    if (el > SLOPE.par) this.take('time', `Took ${mmss(el)} (par ${mmss(SLOPE.par)})`, (2 * (el - SLOPE.par)) / 60, 15);
  }

  hint(f: ShiftFrame): string {
    if (!f.slope) return 'The bank is east of the bays, against the foot of the face';
    if (!this.lined) {
      if (this.off <= SLOPE.spot && this.wrongEnd) return 'Facing the wrong way: the idlers towards the bank, the sprockets behind';
      if (this.off <= SLOPE.spot && this.skew > SHIFT.square) return `${(this.skew * DEG).toFixed(1)}° off square to it: turn a little (A / D)`;
      if (this.off <= SLOPE.spot) return 'Stop the tracks on the mark';
      return `To the bank: ${this.off.toFixed(1)} m to its set-up mark, on its middle line, facing it`;
    }
    if (!this.check('bm').done) return f.grade.slope ? 'Moved since the benchmark: the teeth on the hub again, X' : "The teeth on the batter's hub (the blue top at its toe), then X";
    const S = this.survey;
    if (S && !this.check('grade').done) {
      const under = S.low ? ' · under the design in places: no deeper there (loose soil tipped back slips off)' : '';
      return `Trim it: ${Math.round((1 - S.trimmed) * 100)}% still high, ${S.left.toFixed(1)} m³ · draw the bucket up the face on the light bar${under}`;
    }
    if (S && S.toe > SLOPE.toeLeft) return `The trimmings at its toe: ${S.toe.toFixed(1)} m³ · bucket them away, clear of it`;
    return 'Trimmed: lift the bucket clear';
  }
}

/** 9. Park and shut down (block E12): on the parking mark, the bucket down, the lever up, idled to cool, the engine off. */
class ShutdownStage extends ShiftStage {
  readonly id = 'shutdown';
  readonly short = 'Shutdown';
  readonly title = 'Park and shut down';
  readonly brief = `a blast of the horn, then travel to the parking mark east of the face (level, clear of the face and the trucks' way); the bucket down on the ground, the safety lock lever up, idle it ${SHUT.cool} s with the levers still to cool it, then the engine off (⇧Enter; on a pad, hold Start)`;
  private horned = false;
  private movedOff = false;
  /** Idled with the levers still (s, since they last moved). */
  cool = 0;
  private offAt = -1;
  /** As it was when the engine was turned off. */
  private at: { dist: number; up: number; locked: boolean; cool: number } | null = null;
  private dist = 0;

  constructor() {
    super();
    this.checks.push(
      { id: 'park', label: 'On the parking mark, stopped', done: false },
      { id: 'bucket', label: 'The bucket down on the ground', done: false },
      { id: 'lock', label: 'The safety lock lever up', done: false },
      { id: 'cool', label: `Idled ${SHUT.cool} s to cool it, the levers still`, done: false },
      { id: 'off', label: 'The engine off', done: false },
    );
  }

  update(f: ShiftFrame): boolean {
    const P = SHIFT.park;
    this.dist = Math.hypot(f.x - P.x, f.z - P.z);
    if (f.horn) this.horned = true;
    if (!this.horned && !this.movedOff && f.track > 0.05) {
      this.movedOff = true;
      this.take('horn', 'Moved off without a blast of the horn', 5);
    }
    const running = f.engine !== 'off';
    const L = f.lever;
    const still = Math.max(Math.abs(L.boom), Math.abs(L.stick), Math.abs(L.bucket), Math.abs(L.swing), Math.abs(L.left), Math.abs(L.right)) < 0.05 && f.track < 0.02;
    if (running) this.cool = still ? this.cool + f.dt : 0;
    const park = this.check('park');
    park.done = this.dist <= SHUT.park && f.track < 0.02;
    park.note = park.done ? undefined : `${this.dist.toFixed(1)} m`;
    const b = this.check('bucket');
    b.done = f.teethUp < SHUT.bucket;
    b.note = b.done ? undefined : `${f.teethUp.toFixed(1)} m up`;
    this.check('lock').done = f.locked;
    const c = this.check('cool');
    c.done = this.cool >= SHUT.cool;
    c.note = c.done || !running ? undefined : `${Math.floor(this.cool)} s`;
    const off = this.check('off');
    if (!running && this.offAt < 0) {
      this.offAt = f.t;
      this.at = { dist: this.dist, up: f.teethUp, locked: f.locked, cool: this.cool };
    } else if (running) {
      // Started again: judged at the next turn of the key.
      this.offAt = -1;
      this.at = null;
    }
    off.done = !running;
    return !running && f.t - this.offAt >= SHUT.off;
  }

  protected settle(_f: ShiftFrame): void {
    const A = this.at;
    if (!A) return;
    if (A.dist > SHUT.park) this.take('park', `Shut down ${A.dist.toFixed(1)} m from the parking mark`, 10);
    if (A.up >= SHUT.bucket) this.take('bucket', `Shut down with the bucket ${A.up.toFixed(1)} m up: lower it to the ground first`, 10);
    if (!A.locked) this.take('lock', 'Shut down with the safety lock lever down', 10);
    if (A.cool < SHUT.cool) this.take('cool', `Stopped after ${Math.floor(A.cool)} s at idle (${SHUT.cool} s to cool it)`, 15 * (1 - A.cool / SHUT.cool), 15);
  }

  hint(f: ShiftFrame): string {
    const pad = f.pad;
    if (f.engine === 'off') return 'Engine off: the shift is done';
    if (!this.check('park').done) {
      const go = `travel (R) to the parking mark: ${this.dist.toFixed(0)} m`;
      if (this.dist > SHUT.park + 1) return this.horned ? `T${go.slice(1)}` : `A blast of the horn (${pad ? 'L3' : 'Space'}), then ${go}`;
      return 'Stop the tracks on the mark';
    }
    if (!this.check('bucket').done) return 'Lower the bucket to the ground (the boom down)';
    if (!this.check('lock').done) return `The safety lock lever up (${pad ? 'LB' : 'Q'})`;
    if (!this.check('cool').done) return `Hands off the levers: idling to cool it · ${Math.floor(this.cool)} of ${SHUT.cool} s`;
    return `The engine off: ${pad ? 'hold Start' : '⇧Enter'}`;
  }
}

/** The stages a shift can have, in order (`ExShift.start` takes a run of them). */
export const SHIFT_STAGES = ['walk', 'start', 'travel', 'setup', 'load', 'trench', 'backfill', 'slope', 'shutdown'] as const;
export type ShiftStageId = (typeof SHIFT_STAGES)[number];

export interface ShiftStageView {
  id: string;
  title: string;
  state: 'done' | 'now' | 'next';
  score: number | null;
}

/** The shift as the console shows it. */
export interface ShiftSnapshot {
  /** A whole shift, or a drill (some of its stages). */
  name: 'Shift' | 'Drill';
  active: boolean;
  finished: boolean;
  stage: number;
  of: number;
  elapsed: number;
  score: number | null;
  stages: ShiftStageView[];
  checks: ShiftCheck[];
  hint: string;
  marks: string[];
  /** Once it is done: its report; its replay to be had (the scene's record of it). */
  report: ShiftReport | null;
  replay?: boolean;
}

/** The shift's report (block E12): each stage's score, how long it took and every point off; the whole. */
export interface ShiftReport {
  name: 'Shift' | 'Drill';
  /** When it ended (ISO), how long it took (s), its score (the stages' mean). */
  at: string;
  secs: number;
  score: number;
  /** Every stage at SHIFT_PASS or more, no critical rule broken (block E13); the first critical one, if any. */
  passed: boolean;
  critical: string | null;
  stages: Array<{ id: string; title: string; score: number; secs: number; marks: Array<{ text: string; pts: number }> }>;
}

/** The report as a page to keep or print (HTML): who, when, the score, a row a stage with its time and points off. */
export function shiftReportHtml(r: ShiftReport, who: string): string {
  const e = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rows = r.stages
    .map((s, i) => `<tr><td>${i + 1}. ${e(s.title)}</td><td class="n">${s.score}</td><td class="n">${mmss(s.secs)}</td><td>${s.marks.map((m) => `−${m.pts} ${e(m.text)}`).join('<br>') || '—'}</td></tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Excavator ${r.name.toLowerCase()} · ${e(who)}</title><style>body{font:14px system-ui,sans-serif;margin:24px;color:#111}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:4px 8px;vertical-align:top;text-align:left}.n{text-align:right;white-space:nowrap}h1{font-size:20px}</style></head><body><h1>Excavator ${r.name.toLowerCase()}: ${r.score}/100 · ${r.passed ? 'passed' : 'not passed'}</h1>${r.critical ? `<p><b>Failed: ${e(r.critical)}</b> (a critical safety rule)</p>` : ''}<p>${e(who)} · ended ${e(r.at.replace('T', ' ').slice(0, 16))} UTC · ${mmss(r.secs)} in all</p><table><tr><th>Stage</th><th>Score</th><th>Time</th><th>Points off</th></tr>${rows}</table></body></html>\n`;
}

/** The report as a spreadsheet's rows (CSV): a row a stage, a row a point off under it. */
export function shiftReportCsv(r: ShiftReport): string {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = ['stage,score,time (s),points off,what'];
  for (const s of r.stages) {
    rows.push(`${q(s.title)},${s.score},${Math.round(s.secs)},,`);
    for (const m of s.marks) rows.push(`${q(s.title)},,,${m.pts},${q(m.text)}`);
  }
  rows.push(`${q(`${r.name} (${r.at})`)},${r.score},${Math.round(r.secs)},,${q(r.passed ? 'passed' : r.critical ? `not passed: ${r.critical}` : 'not passed')}`);
  return rows.join('\n') + '\n';
}

export class ExShift {
  stages: ShiftStage[] = [];
  i = -1;
  active = false;
  startT = 0;
  endT = -1;
  /** The stage to begin at the next frame (it needs one to start from). */
  private fresh = false;
  private lastHint = '';
  /** Said to the operator. */
  onSay: (text: string) => void = () => {};
  /** A shift (from the walk-around) or a drill (some of its stages on their own). */
  name: 'Shift' | 'Drill' = 'Shift';
  /** Its tape (block E12): the machine 10 times a second, from its start (the replay's track); the stages' starts and ends on it. */
  readonly tape: Sample[] = [];
  private readonly stageEvents: RunEvent[] = [];
  private tapeAt = -1;
  /** The safety rules over every stage (block E13). */
  readonly rules = new ExRules();
  /** The last frame's clock. */
  private tNow = 0;
  /** When it started (ISO). */
  private began = '';

  constructor(
    private readonly stand: { x: number; z: number; yaw: number },
    private readonly area: ShiftArea | null = null,
    /** The payload each truck is loaded to (t). */
    private readonly target = 38,
  ) {}

  /** A shift: all its stages, or only those named (the drills: the loading; the trench and the backfill; the batter and the shutdown). */
  start(t: number, only: readonly ShiftStageId[] = SHIFT_STAGES): void {
    const make: Record<ShiftStageId, () => ShiftStage> = {
      walk: () => new WalkStage(),
      start: () => new StartStage(),
      travel: () => new TravelStage(this.stand),
      setup: () => new SetupStage(this.stand),
      load: () => new LoadStage(this.target),
      trench: () => new TrenchStage(this.area),
      backfill: () => new BackfillStage(),
      slope: () => new SlopeStage(),
      shutdown: () => new ShutdownStage(),
    };
    this.stages = SHIFT_STAGES.filter((id) => only.includes(id)).map((id) => make[id]());
    this.name = this.stages.length === SHIFT_STAGES.length || this.stages[0]?.id === 'walk' ? 'Shift' : 'Drill';
    this.i = 0;
    this.active = true;
    this.startT = t;
    this.endT = -1;
    this.fresh = true;
    this.tape.length = 0;
    this.stageEvents.length = 0;
    this.tapeAt = -1;
    this.rules.reset();
    this.began = new Date().toISOString();
  }

  /** A sample on the tape: 10 a second (and the last frame, `force`). */
  private sample(f: ShiftFrame, force = false): void {
    if (this.tapeAt >= 0 && (force ? f.t <= this.tapeAt : f.t - this.tapeAt < TAPE_STEP)) return;
    this.tapeAt = f.t;
    const p = f.tape ?? NO_TAPE;
    const j = f.joints;
    this.tape.push([
      r2(f.t - this.startT), r4(f.x), r4(p.y), r4(f.z), r4(f.yaw), r4(f.pitch), r4(f.roll), r4(j.boom), r4(j.stick), r4(j.bucket), r2(f.track),
      Math.round(p.rpm), r4(p.headYaw), r4(p.headPitch), EXCAVATOR_SAMPLE, r4(j.swing), r4(p.fill), p.soil,
    ]);
  }

  /** A stage starting or done, on the tape's clock (where the machine is). */
  private mark(f: ShiftFrame, rule: string, text: string): void {
    this.stageEvents.push({ t: r2(f.t - this.startT), rule, severity: 'info', text, x: r2(f.x), z: r2(f.z) });
  }

  stop(): void {
    this.active = false;
  }

  get stage(): ShiftStage | null {
    return this.active && this.i >= 0 ? this.stages[this.i] : null;
  }

  get finished(): boolean {
    return this.endT >= 0;
  }

  /** The trucks answer the horn: outside the shift and in its loading stage (in the others the horn is only a warning). */
  get trucks(): boolean {
    return !this.active || this.stage?.id === 'load';
  }

  /** The stages done so far, their mean (null before the first). */
  get score(): number | null {
    const d = this.stages.filter((s) => s.done);
    return d.length ? Math.round(d.reduce((a, s) => a + s.score, 0) / d.length) : null;
  }

  update(f: ShiftFrame): void {
    if (!this.active) return;
    this.tNow = f.t;
    const N = this.stages.length;
    this.sample(f);
    if (this.fresh) {
      this.fresh = false;
      this.stages[this.i].begin(f);
      this.rules.stage();
      this.mark(f, 'stage', `Stage ${this.i + 1}/${N}: ${this.stages[this.i].title}`);
      this.onSay(`${this.name} · stage ${this.i + 1} of ${N}, ${this.stages[this.i].title.toLowerCase()}: ${this.stages[this.i].brief}`);
    }
    const s = this.stages[this.i];
    s.now = { t: f.t, x: f.x, z: f.z };
    // The safety rules, whatever the stage: points off it, said at once.
    for (const e of this.rules.update(f, s.id)) {
      s.penalise(e);
      this.onSay(`⚠ ${e.text} · −${EX_POINTS[e.severity]} (${s.short.toLowerCase()})${e.severity === 'critical' ? ` · the ${this.name.toLowerCase()} is failed` : ''}`);
    }
    if (!s.update(f)) {
      this.lastHint = s.hint(f);
      return;
    }
    const sc = s.finish(f);
    this.mark(f, 'stage-done', `✓ ${s.title}: ${sc}/100`);
    const why = s.deductions.slice(0, 2).map((m) => `−${m.pts} ${m.text.charAt(0).toLowerCase()}${m.text.slice(1)}`);
    const done = `✓ ${s.title}: ${sc}/100${why.length ? ` (${why.join('; ')})` : ''}`;
    if (this.i + 1 < N) {
      this.i++;
      const n = this.stages[this.i];
      n.begin(f);
      this.rules.stage();
      this.mark(f, 'stage', `Stage ${this.i + 1}/${N}: ${n.title}`);
      this.lastHint = n.hint(f);
      this.onSay(`${done} · stage ${this.i + 1} of ${N}, ${n.title.toLowerCase()}: ${n.brief}`);
    } else {
      this.endT = f.t;
      this.active = false;
      this.at = new Date().toISOString();
      this.sample(f, true);
      const after = this.stages[N - 1].id === 'shutdown' ? 'the report on the instructor\'s console' : 'the face is yours: horn once for a truck';
      const crit = this.rules.events.find((e) => e.severity === 'critical');
      this.onSay(`${done} · ${this.name} done: ${this.stages.map((x) => `${x.title.toLowerCase()} ${x.score}`).join(' · ')} · overall ${this.score}/100${crit ? ` · FAILED: ${crit.text.charAt(0).toLowerCase()}${crit.text.slice(1)}` : ''} · ${after}`);
      this.onDone(this.report()!);
    }
  }

  /** When it ended (ISO). */
  private at = '';
  /** The shift is done: its report. */
  onDone: (r: ShiftReport) => void = () => {};

  /** The report, once it is done (null before). */
  report(): ShiftReport | null {
    if (!this.finished) return null;
    return {
      name: this.name,
      at: this.at,
      secs: this.endT - this.startT,
      score: this.score ?? 0,
      passed: this.stages.every((s) => s.score >= SHIFT_PASS) && !this.rules.critical,
      critical: this.rules.events.find((e) => e.severity === 'critical')?.text ?? null,
      stages: this.stages.map((s) => ({ id: s.id, title: s.title, score: s.score, secs: s.endT - s.startT, marks: s.deductions })),
    };
  }

  /**
   * Once it is done, the shift as a record the replay plays (and the console loads): the tape for its track, the
   * stages' starts (marks on the timeline) and ends, and each point off where and when it was first taken
   * (the stage's own figures at its end), as a deduction of its size; each safety rule broken, of its own
   * severity. Passed: every stage at SHIFT_PASS or more and no critical rule broken.
   */
  record(operator: string, conditions: string[] = []): RunRecord | null {
    const r = this.report();
    if (!r) return null;
    const events: RunEvent[] = [...this.stageEvents];
    // The safety rules broken, each time, as it was taken (its severity, the stage's short name).
    for (const e of this.rules.events) {
      const s = this.stages.find((x) => x.startT <= e.t && (x.endT < 0 || e.t <= x.endT));
      events.push({ t: r2(Math.max(0, e.t - this.startT)), rule: e.rule, severity: e.severity, text: `−${EX_POINTS[e.severity]} ${s?.short ?? 'Shift'}: ${e.text.charAt(0).toLowerCase()}${e.text.slice(1)}`, x: r2(e.x), z: r2(e.z) });
    }
    for (const s of this.stages)
      for (const m of s.timeline)
        events.push({ t: r2(Math.max(0, m.t - this.startT)), rule: `shift-${s.id}`, severity: shiftSeverity(m.pts), text: `−${m.pts} ${s.short}: ${m.text.charAt(0).toLowerCase()}${m.text.slice(1)}`, x: r2(m.x), z: r2(m.z) });
    // In time order (a stage's start before its first point off at the same moment).
    events.sort((a, b) => a.t - b.t);
    const summary: Record<string, number | string> = { machine: 'excavator', drill: `Excavator ${r.name.toLowerCase()}`, stages: r.stages.length };
    for (const s of r.stages) summary[s.id] = s.score;
    return {
      version: 1,
      app: 'Viture Open Walker · Dozer Cab',
      kind: 'shift',
      operator,
      started: this.began,
      duration: r2(r.secs),
      score: r.score,
      passed: r.passed,
      checklist: r.stages.map((s) => ({ item: `${s.title}: ${s.score}/100`, done: s.score >= SHIFT_PASS })),
      events,
      summary,
      conditions,
      track: this.tape.slice(),
      notes: [],
    };
  }

  /** The cab's card: the stage's goals, ticked, and what to do now (or, done, the stages' scores). */
  card(): { title: string; lines: Array<{ text: string; done?: boolean; colour?: string }> } {
    const N = this.stages.length;
    if (!this.active) {
      const title = `${this.name.toUpperCase()} DONE · ${this.score}/100${this.rules.critical ? ' · FAILED' : ''}`;
      if (this.stages.length <= 5) {
        const lines = this.stages.map((s) => ({ text: `${s.title}: ${s.score}/100${s.deductions[0] ? ` · −${s.deductions[0].pts} ${s.deductions[0].text.toLowerCase()}` : ''}`, colour: s.score >= 70 ? '#41f08a' : '#ffb21a' }));
        return { title, lines };
      }
      // A long one: its stages' scores three to a line, the biggest points off over it, where the report is.
      const lines: Array<{ text: string; colour?: string }> = [];
      for (let k = 0; k < this.stages.length; k += 3) {
        const row = this.stages.slice(k, k + 3);
        lines.push({ text: row.map((s) => `${s.short} ${s.score}`).join(' · '), colour: row.every((s) => s.score >= SHIFT_PASS) ? '#41f08a' : '#ffb21a' });
      }
      const worst = this.stages.flatMap((s) => s.deductions.map((m) => ({ ...m, s: s.short }))).sort((a, b) => b.pts - a.pts).slice(0, Math.max(0, 5 - lines.length));
      for (const m of worst) lines.push({ text: `−${m.pts} ${m.s}: ${m.text.charAt(0).toLowerCase()}${m.text.slice(1)}`, colour: '#ffb21a' });
      lines.push({ text: `${mmss(this.endT - this.startT)} in all · the full report on the instructor's console (P)`, colour: '#41f0ff' });
      return { title, lines };
    }
    const s = this.stages[this.i];
    const lines: Array<{ text: string; done?: boolean; colour?: string }> = s.checks.map((c) => ({
      text: `${c.label}${c.note ? ` · ${c.note}` : ''}${c.failed ? ' · missed' : ''}`,
      done: c.done,
      colour: c.failed ? '#ff6a5a' : undefined,
    }));
    // A safety rule broken in the last few seconds: in red over the hint.
    const e = this.rules.events[this.rules.events.length - 1];
    if (e && this.tNow - e.t < 10) lines.push({ text: `⚠ −${EX_POINTS[e.severity]} ${e.text}`, colour: '#ff6a5a' });
    lines.push({ text: this.lastHint, colour: '#41f0ff' });
    return { title: `${this.name.toUpperCase()} ${this.i + 1}/${N} · ${s.title.toUpperCase()}`, lines };
  }

  snapshot(t: number): ShiftSnapshot {
    const s = this.active ? this.stages[this.i] : null;
    return {
      name: this.name,
      active: this.active,
      finished: this.finished,
      stage: this.i,
      of: this.stages.length,
      elapsed: (this.finished ? this.endT : t) - this.startT,
      score: this.score,
      stages: this.stages.map((x, k) => ({ id: x.id, title: x.title, state: x.done ? 'done' : k === this.i && this.active ? 'now' : 'next', score: x.done ? x.score : null })),
      checks: s ? s.checks.map((c) => ({ ...c })) : [],
      hint: s ? this.lastHint : '',
      marks: this.stages.flatMap((x) => x.deductions.map((m) => `${x.title}: −${m.pts} ${m.text}`)),
      report: this.report(),
    };
  }
}
