import { gradeBottom, gradeFrame, type GradeTarget } from './grade';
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
 *   5. dig the trench to grade (block E10, trench.ts): over to the trench west of the face, set up on its
 *      line behind its hub, its design taken from the hub into the grade guidance (X), a stretch of it dug
 *      to grade; scored on the bottom (on grade, left high, over-dug), the walls (in line, as wide as the
 *      bucket and no wider than the design), the spoil (in its area, a metre back from the edge), a wall
 *      fallen in, the time;
 *   6. backfill over the pipe the crew lays in it: the first of the fill placed low over the pipe, not
 *      dropped on it, filled back to the ground and not heaped, tracked over to settle it.
 * Later blocks add the stages that follow (loading the trucks, trimming a slope, shutting down).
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
  /** The grade guidance: its target taken from the work face's trench hub; tracked or turned since its benchmark. */
  grade: { hub: boolean; moved: boolean };
  /** Soil let go onto the ground this frame: where (the bucket's mouth) and how much (m^3 loose). */
  pours: Array<{ x: number; y: number; z: number; vol: number }>;
  /** Cut faces fallen in so far (m^3, a running total). */
  fell: number;
  /** The work face's design trench and the ground, for the trench's stages (null away from the face). */
  design: GradeTarget | null;
  ground: TrenchGround | null;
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

/** Points off, by kind (each capped). */
interface Mark {
  text: string;
  pts: number;
  cap: number;
}

const DEG = 180 / Math.PI;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export abstract class ShiftStage {
  abstract readonly id: string;
  abstract readonly title: string;
  /** What to do, said as the stage starts. */
  abstract readonly brief: string;
  readonly checks: ShiftCheck[] = [];
  startT = 0;
  endT = -1;
  /** 0..100 once done (-1 before). */
  score = -1;
  private readonly marks = new Map<string, Mark>();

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
    } else this.marks.set(key, { text, pts: Math.min(cap, pts), cap });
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

  finish(f: ShiftFrame): number {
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

/** 5. The trench (block E10): a stretch of the design trench dug to grade on the guidance, its spoil in its area. */
class TrenchStage extends ShiftStage {
  readonly id = 'trench';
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

/** The stages a shift can have, in order (`ExShift.start` takes a run of them). */
export const SHIFT_STAGES = ['walk', 'start', 'travel', 'setup', 'trench', 'backfill'] as const;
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

  constructor(
    private readonly stand: { x: number; z: number; yaw: number },
    private readonly area: ShiftArea | null = null,
  ) {}

  /** A shift: all its stages, or only those named (the trench drill: the trench and the backfill). */
  start(t: number, only: readonly ShiftStageId[] = SHIFT_STAGES): void {
    const make: Record<ShiftStageId, () => ShiftStage> = {
      walk: () => new WalkStage(),
      start: () => new StartStage(),
      travel: () => new TravelStage(this.stand),
      setup: () => new SetupStage(this.stand),
      trench: () => new TrenchStage(this.area),
      backfill: () => new BackfillStage(),
    };
    this.stages = SHIFT_STAGES.filter((id) => only.includes(id)).map((id) => make[id]());
    this.name = this.stages.length === SHIFT_STAGES.length || this.stages[0]?.id === 'walk' ? 'Shift' : 'Drill';
    this.i = 0;
    this.active = true;
    this.startT = t;
    this.endT = -1;
    this.fresh = true;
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

  /** The trucks answer the horn (no stage so far needs them: the horn is a warning until the loading). */
  get trucks(): boolean {
    return !this.active;
  }

  /** The stages done so far, their mean (null before the first). */
  get score(): number | null {
    const d = this.stages.filter((s) => s.done);
    return d.length ? Math.round(d.reduce((a, s) => a + s.score, 0) / d.length) : null;
  }

  update(f: ShiftFrame): void {
    if (!this.active) return;
    const N = this.stages.length;
    if (this.fresh) {
      this.fresh = false;
      this.stages[this.i].begin(f);
      this.onSay(`${this.name} · stage ${this.i + 1} of ${N}, ${this.stages[this.i].title.toLowerCase()}: ${this.stages[this.i].brief}`);
    }
    const s = this.stages[this.i];
    if (!s.update(f)) {
      this.lastHint = s.hint(f);
      return;
    }
    const sc = s.finish(f);
    const why = s.deductions.slice(0, 2).map((m) => `−${m.pts} ${m.text.charAt(0).toLowerCase()}${m.text.slice(1)}`);
    const done = `✓ ${s.title}: ${sc}/100${why.length ? ` (${why.join('; ')})` : ''}`;
    if (this.i + 1 < N) {
      this.i++;
      const n = this.stages[this.i];
      n.begin(f);
      this.lastHint = n.hint(f);
      this.onSay(`${done} · stage ${this.i + 1} of ${N}, ${n.title.toLowerCase()}: ${n.brief}`);
    } else {
      this.endT = f.t;
      this.active = false;
      this.onSay(`${done} · ${this.name} done: ${this.stages.map((x) => `${x.title.toLowerCase()} ${x.score}`).join(' · ')} · overall ${this.score}/100 · the face is yours: horn once for a truck`);
    }
  }

  /** The cab's card: the stage's goals, ticked, and what to do now (or, done, the stages' scores). */
  card(): { title: string; lines: Array<{ text: string; done?: boolean; colour?: string }> } {
    const N = this.stages.length;
    if (!this.active) {
      const lines = this.stages.map((s) => ({ text: `${s.title}: ${s.score}/100${s.deductions[0] ? ` · −${s.deductions[0].pts} ${s.deductions[0].text.toLowerCase()}` : ''}`, colour: s.score >= 70 ? '#41f08a' : '#ffb21a' }));
      return { title: `${this.name.toUpperCase()} DONE · ${this.score}/100`, lines };
    }
    const s = this.stages[this.i];
    const lines: Array<{ text: string; done?: boolean; colour?: string }> = s.checks.map((c) => ({
      text: `${c.label}${c.note ? ` · ${c.note}` : ''}${c.failed ? ' · missed' : ''}`,
      done: c.done,
      colour: c.failed ? '#ff6a5a' : undefined,
    }));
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
    };
  }
}
