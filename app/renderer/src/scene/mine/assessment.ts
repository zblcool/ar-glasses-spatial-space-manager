/**
 * An assessed run: the pre-start checks, the safety rules watched while
 * operating, a score, a record of everything (to save, and to replay).
 *
 * Pre-start (before the dozer first moves):
 *   1. Walk-around: look at the machine from all four sides (chase view, U, and orbit, J / L), or do
 *      the walk-around on foot from the training menu (sop.ts) to the end.
 *   2. Gauges checked: look at the cab display for a moment once the engine runs (Enter).
 *   3. Seat belt fastened (C, with the controls taken).
 *   4. Look round: head turned well left and well right in the last 10 s before moving.
 *   5. Horn sounded in the last 10 s before moving (Space).
 *   6. Lights on, if it is dark or foggy (F).
 *
 * Rules while operating, each a deduction when broken (an instructor can switch each group off: RULES):
 *   seat belt off while moving · moving off without the horn, or the wrong signal (HORN: one blast
 *   before starting the engine, two before moving forward, three before reversing) · over the speed
 *   limit of the zone (zones.ts) · reversing without a look behind ·
 *   too fast or too close near a crest · driving to the brink · side slope (rollover risk) ·
 *   collisions · people too close while moving · striking a person (fails the run) ·
 *   reversing with the ripper in the ground · travelling with the blade carried high ·
 *   no lights in the dark · not making safe after a fault (stop, blade down, park).
 * In the articulated truck, also: driving with the body up · raising the body on a side
 *   slope · the accelerator and the service brake together · coasting in neutral · the selector
 *   to F or R while moving · loaded down a ramp without the retarder, or riding the brakes down it.
 */
import { RAMP_GRADE } from './zones';

export type Severity = 'minor' | 'moderate' | 'major' | 'critical';
export const POINTS: Record<Severity, number> = { minor: 2, moderate: 5, major: 10, critical: 40 };
/** Pass mark, and no critical event. */
export const PASS = 75;

/** Horn signals (blasts), the common mine-site convention; a site's own traffic rules may differ. */
export const HORN = { start: 1, forward: 2, reverse: 3 } as const;
/** Blasts further apart than this (s) are separate signals; a signal counts for this long (s). */
const BLAST_GAP = 1.5;
const SIGNAL_FRESH = 10;

/**
 * The rules in groups an instructor can switch off for a run (the console's Rules card). Striking
 * a person and rolling the machine over always count.
 */
export const RULES: ReadonlyArray<{ id: string; label: string; rules: readonly string[] }> = [
  { id: 'pre', label: 'Pre-start checks', rules: ['pre-walkaround', 'pre-gauges', 'pre-belt', 'pre-look', 'pre-horn', 'pre-lights'] },
  { id: 'belt', label: 'Seat belt while moving', rules: ['belt'] },
  { id: 'horn', label: 'Horn before moving off', rules: ['horn'] },
  { id: 'horn-signal', label: 'Horn signals: 1 start · 2 forward · 3 reverse', rules: ['horn-signal', 'horn-start'] },
  { id: 'speed', label: 'Speed zones', rules: ['speed'] },
  { id: 'gas-brake', label: 'Accelerator and brake together', rules: ['gas-brake'] },
  { id: 'selector', label: 'Selector: coasting in N, F/R while moving', rules: ['neutral-coast', 'shuttle'] },
  { id: 'retarder', label: 'Retarder loaded down a ramp', rules: ['retarder', 'brake-downhill'] },
  { id: 'reverse-look', label: 'Look behind before reversing', rules: ['reverse-look'] },
  { id: 'edge', label: 'Crest: speed, distance, the brink', rules: ['edge-speed', 'edge-close', 'brink'] },
  { id: 'slope', label: 'Side slope and steep ground', rules: ['rollover', 'side-slope', 'steep'] },
  { id: 'hit', label: 'Collisions', rules: ['hit'] },
  { id: 'people', label: 'People close while moving', rules: ['person-near', 'person-danger'] },
  { id: 'lights', label: 'Lights in the dark or fog', rules: ['lights'] },
  { id: 'fault', label: 'Making safe after a fault', rules: ['fault-stop', 'fault-blade', 'fault-park'] },
  { id: 'dozer', label: 'Dozer: blade high, ripper in reversing', rules: ['blade-high', 'ripper-reverse'] },
  { id: 'body', label: 'Truck body: raised driving, tipping on a slope', rules: ['body-up', 'tip-slope'] },
  { id: 'drill', label: "The haul drill's own rules", rules: ['moved-loading', 'left-early', 'payload-check', 'overload', 'underload', 'dump-outside', 'part-dump'] },
  { id: 'dump', label: 'Haul: the queue, the berm, reversing to the dump', rules: ['queue-jump', 'berm-touch', 'berm-climb', 'reverse-fast'] },
];
const GROUP = new Map<string, string>(RULES.flatMap((g) => g.rules.map((r) => [r, g.id] as [string, string])));

export interface RunEvent {
  /** Seconds since the run started. */
  t: number;
  rule: string;
  severity: Severity | 'info';
  text: string;
  x: number;
  z: number;
}

export interface CheckItem {
  id: 'walkaround' | 'belt' | 'gauges' | 'look' | 'horn' | 'lights';
  label: string;
  done: boolean;
  /** Only needed in the dark or fog. */
  optional?: boolean;
}

/** What the run watches each frame (from the scene). */
export interface Observed {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Frame time (s). */
  dt: number;
  /** Ground speed (m/s, + forward) and commanded belt speed. */
  speed: number;
  v: number;
  gear: number;
  lift: number;
  tilt: number;
  ripper: number;
  load: number;
  rpm: number;
  engine: 'off' | 'cranking' | 'running';
  /** The driver has the controls. */
  driving: boolean;
  blocked: string;
  /** Head yaw and pitch relative to the cab (rad; + left, + up), and the view mode. */
  headYaw: number;
  headPitch: number;
  view: string;
  /** Chase camera bearing round the machine (rad, 0 = from behind), or null when not in chase view. */
  orbit: number | null;
  /** When the walk-around on foot (the training menu's) was last finished, on this clock (null: never). */
  walked: number | null;
  /** The cab display (or the floating 360 panel) is in front of the eyes. */
  displayWatched: boolean;
  /** The 360 view (cab display or the floating panel) looked at squarely: a check behind. */
  cameraWatched: boolean;
  belt: boolean;
  horn: boolean;
  lights: boolean;
  dark: boolean;
  /** Distance from the dozer's centre to the nearest crest (m). */
  edge: number;
  /** Nearest person: gap to the footprint (m), Infinity if none. */
  person: number;
  bladeGap: number;
  faults: { hydraulic: boolean; overheat: boolean };
  /** Name of what the dozer just hit, if anything. */
  hit: string | null;
  /** On-grade share of the drill on, or null. */
  drill: { name: string; score: number } | null;
  /** Which machine is driven; the truck's body angle (rad, 0 down); the speed limit where it is (km/h, Infinity: none) and its zone. */
  machine: 'dozer' | 'truck' | 'excavator';
  body: number;
  limit: number;
  zone: string;
  /** The truck's pedals (0..1): accelerator, service brake. */
  gas: number;
  brakePedal: number;
  /** The truck's selector: F (1), N (0), R (-1); the retarder switched on; loaded (over half the rated payload). */
  dir: -1 | 0 | 1;
  retarder: boolean;
  loaded: boolean;
}

/**
 * One sample of the track (10 Hz): enough to put the machine and the operator's head back. The machine: 0 the
 * dozer, 1 the truck, 2 the excavator; the excavator's (its shift's, block E12) puts its boom, stick and bucket
 * in lift, tilt and ripper, the tracks' mean speed in speed, the head relative to its cab (it swings with the
 * upper), and adds the swing, what is in the bucket (m^3 loose) and the soil it is.
 */
export type Sample = [t: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, lift: number, tilt: number, ripper: number, speed: number, rpm: number, headYaw: number, headPitch: number, machine?: number, swing?: number, fill?: number, soil?: number];

/** The excavator's machine flag in a sample. */
export const EXCAVATOR_SAMPLE = 2;

/** An instructor's note on a run, at a moment of it (s from the start) and where the machine was. */
export interface Note {
  t: number;
  text: string;
  x: number;
  z: number;
}

export interface RunRecord {
  version: 1;
  app: 'Viture Open Walker · Dozer Cab';
  /** An assessed run (the dozer's or the truck's; left out in older records) or the excavator's shift or drill (block E12: its stages' starts and points off are its events). */
  kind?: 'run' | 'shift';
  operator: string;
  started: string;
  duration: number;
  score: number;
  passed: boolean;
  checklist: Array<{ item: string; done: boolean }>;
  events: RunEvent[];
  summary: Record<string, number | string>;
  conditions: string[];
  track: Sample[];
  /** The instructor's notes (added live or in the after-action review), in time order. */
  notes?: Note[];
}

const HZ = 10;
const LOOK = (50 * Math.PI) / 180;
const BACK = (60 * Math.PI) / 180;

export class Assessment {
  active = false;
  /** Pre-start until the dozer first moves; then operating; done when ended. */
  phase: 'prestart' | 'operating' | 'done' = 'prestart';
  score = 100;
  readonly events: RunEvent[] = [];
  readonly checks: CheckItem[] = [];
  readonly track: Sample[] = [];
  operator = 'Trainee';
  private started = new Date();
  private t0 = 0;
  private now = 0;
  private sides = new Set<number>();
  private gaugesT = 0;
  private lastLeft = -1e9;
  private lastRight = -1e9;
  private lastBack = -1e9;
  private lastHorn = -1e9;
  private lastPanel = -1e9;
  private stoppedSince = 0;
  private moving = false;
  private reversing = false;
  private nextSample = 0;
  /** Rule → time it may next be charged again (so one long episode costs once). */
  private readonly cool = new Map<string, number>();
  private highT = 0;
  private faultT: number | null = null;
  private faultDone = { stop: false, blade: false, park: false };
  private conditions = new Set<string>();
  private distance = 0;
  private lastX = 0;
  private lastZ = 0;
  private critical = false;
  private bestDrill: { name: string; score: number } | null = null;
  private struckAny = false;
  /** On its side: the slope rules wait until it is back on its tracks. */
  private rolledOver = false;
  /** The machines driven in this run, and the last (a climb across moves the position: no distance for it). */
  private readonly used = new Set<string>();
  private lastMachine = '';
  /** What the scene adds to the record's summary (the haul drill's loads, say). */
  readonly extra: Record<string, number | string> = {};
  /** The instructor's notes on this run (the console's note box while it runs). */
  readonly notes: Note[] = [];
  /** Rule groups (RULES ids) the instructor switched off: nothing in them is charged. */
  readonly off = new Set<string>();
  /** When the horn was pressed (s), the latest last. */
  private readonly blasts: number[] = [];
  /** How long each condition has held (s): over the limit, both pedals, coasting in N, loaded downhill without the retarder, braking down it. */
  private overT = 0;
  private bothT = 0;
  private coastT = 0;
  private noRetT = 0;
  private brakeDownT = 0;
  /** Messages for the operator. */
  onEvent: (e: RunEvent) => void = () => {};

  start(t: number, o: Observed, dark: boolean): void {
    this.active = true;
    this.phase = 'prestart';
    this.score = 100;
    this.events.length = 0;
    this.track.length = 0;
    this.cool.clear();
    this.sides.clear();
    this.started = new Date();
    this.t0 = t;
    this.now = 0;
    this.gaugesT = 0;
    this.lastLeft = this.lastRight = this.lastBack = this.lastHorn = this.lastPanel = -1e9;
    this.blasts.length = 0;
    this.notes.length = 0;
    this.overT = this.bothT = this.coastT = this.noRetT = this.brakeDownT = 0;
    this.stoppedSince = 0;
    this.moving = false;
    this.reversing = false;
    this.nextSample = 0;
    this.highT = 0;
    this.faultT = null;
    this.critical = false;
    this.distance = 0;
    this.used.clear();
    this.lastMachine = '';
    for (const k of Object.keys(this.extra)) delete this.extra[k];
    this.lastX = o.x;
    this.lastZ = o.z;
    this.bestDrill = null;
    this.struckAny = false;
    this.rolledOver = false;
    this.conditions.clear();
    this.checks.length = 0;
    this.checks.push(
      { id: 'walkaround', label: 'Walk round the machine (U, then J / L; or the walk-around, T)', done: false },
      { id: 'gauges', label: 'Engine on (Enter), look at the gauges', done: false },
      { id: 'belt', label: 'Fasten the seat belt (C)', done: o.belt },
      { id: 'look', label: 'Look left and right', done: false },
      { id: 'horn', label: `Horn before moving: ${HORN.forward} blasts forward, ${HORN.reverse} back (Space)`, done: false },
      { id: 'lights', label: 'Lights on in the dark or fog (F)', done: !dark || o.lights, optional: !dark },
    );
    this.log('start', 'info', 'Assessed run started: pre-start checks first', o);
  }

  /** End the run: the final score and a record. */
  end(o: Observed): RunRecord {
    if (this.phase !== 'done') {
      if (o.drill) this.bestDrill = o.drill;
      this.log('end', 'info', `Run ended · score ${Math.round(this.score)}`, o);
    }
    this.phase = 'done';
    this.active = false;
    return this.record();
  }

  get passed(): boolean {
    return !this.critical && this.score >= PASS;
  }

  /** Seconds since the run started. */
  get elapsed(): number {
    return this.now;
  }

  /** Something an instructor set (a fault, fog, a person); noted in the record. */
  /** A drill's own rule broken (the haul drill: an overload, moving while loaded); only while operating. */
  penalty(rule: string, sev: Severity, text: string, o: Observed, cooldown = 0): void {
    if (!this.active || this.phase !== 'operating') return;
    this.charge(rule, sev, text, o, cooldown);
  }

  /** An instructor's note at this moment of the run (kept in the record, shown in the review). */
  annotate(o: Observed, text: string): void {
    if (!this.active) return;
    addNote(this.notes, { t: r2(this.now), text, x: r2(o.x), z: r2(o.z) });
  }

  note(o: Observed, what: string): void {
    this.conditions.add(what);
    this.log('instructor', 'info', what, o);
  }

  /** A fault came on: the clock for making safe starts. */
  fault(o: Observed): void {
    this.faultT = this.now;
    this.faultDone = { stop: false, blade: false, park: false };
    void o;
  }

  /** The horn was sounded (one blast). */
  horn(): void {
    this.lastHorn = this.now;
    this.blasts.push(this.now);
    if (this.blasts.length > 12) this.blasts.shift();
  }

  /** Blasts in the latest signal (0 if it is older than SIGNAL_FRESH s). */
  signal(): number {
    const b = this.blasts;
    if (!b.length || this.now - b[b.length - 1] > SIGNAL_FRESH) return 0;
    let n = 1;
    for (let i = b.length - 1; i > 0 && b[i] - b[i - 1] < BLAST_GAP; i--) n++;
    return n;
  }

  /** The engine is being started: one blast first. */
  engineStart(o: Observed): void {
    if (!this.active) return;
    const n = this.signal();
    if (n === 0) this.charge('horn-start', 'minor', 'Started the engine without a blast of the horn', o, 0);
    else if (n !== HORN.start) this.charge('horn-start', 'minor', `Horn signal: ${HORN.start} blast before starting the engine (heard ${n})`, o, 0);
  }

  /** The selector was moved to F or R while the truck was moving (refused): stop first. */
  shuttle(o: Observed): void {
    if (!this.active) return;
    this.charge('shuttle', 'moderate', 'Selector to F or R while moving: stop first', o, 8);
  }

  /** Moving off (or reversing): the right horn signal first. `need`: no signal at all costs too. */
  private moveOff(o: Observed, need: boolean): void {
    const rev = o.speed < 0;
    const want = rev ? HORN.reverse : HORN.forward;
    const n = this.signal();
    if (n === 0) {
      if (need) this.charge('horn', 'moderate', `${rev ? 'Reversed' : 'Moved off'} without sounding the horn (${want} blasts)`, o, 15);
    } else if (n !== want) this.charge('horn-signal', 'minor', `Horn signal: ${want} blasts before ${rev ? 'reversing' : 'moving forward'} (heard ${n})`, o, 6);
  }

  /** The machine went over on a side slope: the run fails. */
  rolled(o: Observed): void {
    this.rolledOver = true;
    this.charge('rolled', 'critical', `Rolled the machine over (side slope ${Math.round((Math.abs(o.roll) * 180) / Math.PI)}°)${o.belt ? '' : ' without the seat belt'}`, o, 0);
  }

  /** A person was struck: the run fails. */
  struck(o: Observed, who: string): void {
    this.struckAny = true;
    this.charge('struck', 'critical', `Struck ${who}`, o, 0);
  }

  /** A person came close while the machine moved. */
  near(o: Observed, gap: number, side: string): void {
    if (!this.moving) return;
    if (gap < 5) this.charge('person-danger', 'major', `Person within ${gap.toFixed(1)} m (${side}) while moving`, o, 8);
    else this.charge('person-near', 'moderate', `Person within ${gap.toFixed(1)} m (${side}) while moving`, o, 8);
  }

  update(o: Observed): void {
    if (!this.active) return;
    this.now = o.t - this.t0;
    const now = this.now;
    if (o.dark) this.conditions.add('dark or fog');

    // Distance and the track.
    this.used.add(o.machine);
    if (o.machine !== this.lastMachine) {
      this.lastMachine = o.machine;
      this.lastX = o.x;
      this.lastZ = o.z;
    }
    this.distance += Math.hypot(o.x - this.lastX, o.z - this.lastZ);
    this.lastX = o.x;
    this.lastZ = o.z;
    if (now >= this.nextSample) {
      this.nextSample = now + 1 / HZ;
      const sample: Sample = [r2(now), r2(o.x), r2(o.y), r2(o.z), r4(o.yaw), r4(o.pitch), r4(o.roll), r2(o.lift), r4(o.tilt), r2(o.ripper), r2(o.speed), Math.round(o.rpm), r4(o.headYaw), r4(o.headPitch)];
      // The truck's samples: lift is the body angle, tilt the hitch angle.
      if (o.machine === 'truck') sample.push(1);
      this.track.push(sample);
    }

    // Where the head has been: looking left, right, behind; the display.
    if (o.view === 'cab') {
      if (o.headYaw > LOOK) this.lastLeft = now;
      if (o.headYaw < -LOOK) this.lastRight = now;
      if (Math.abs(o.headYaw) > BACK) this.lastBack = now;
    }
    if (o.cameraWatched) this.lastPanel = now;
    if (o.drill && (!this.bestDrill || o.drill.score >= this.bestDrill.score || o.drill.name !== this.bestDrill.name)) this.bestDrill = o.drill;

    const moving = Math.abs(o.speed) > 0.08;
    if (this.phase === 'prestart') this.prestart(o, moving);

    // Moving off: the horn signal first, after a stop of 20 s or more; the truck, every time it reverses.
    if (moving && !this.moving && this.phase === 'operating') {
      const stopped = now - this.stoppedSince;
      if (stopped > 20 || (o.machine === 'truck' && o.speed < 0 && stopped > 3)) this.moveOff(o, true);
    }
    if (!moving && this.moving) this.stoppedSince = now;
    this.moving = moving;

    // Reversing: a look behind (over a shoulder, the mirrors, the rear camera) in the 3 s before.
    const rev = o.speed < -0.08;
    if (rev && !this.reversing && now - Math.max(this.lastBack, this.lastPanel) > 3) {
      this.charge('reverse-look', 'moderate', 'Reversed without checking behind', o, 6);
    }
    this.reversing = rev;
    if (rev && o.ripper > 0.25) this.charge('ripper-reverse', 'major', 'Reversed with the ripper in the ground', o, 10);

    if (moving && !o.belt) this.charge('belt', 'moderate', 'Moving without the seat belt', o, 30);
    if (moving && o.dark && !o.lights) this.charge('lights', 'moderate', 'Moving in the dark or fog without lights', o, 30);

    // The crest: slow, and keep back.
    if (o.edge < 9 && Math.abs(o.speed) > 1.2) this.charge('edge-speed', 'moderate', `Too fast near the crest (${(Math.abs(o.speed) * 3.6).toFixed(1)} km/h)`, o, 8);
    if (o.blocked === 'edge' && o.edge < 8) this.charge('brink', 'major', 'Drove to the brink of the crest', o, 10);
    else if (o.edge < 6.2 && moving) this.charge('edge-close', 'moderate', `Within ${o.edge.toFixed(1)} m of the crest`, o, 10);

    // Slopes: the side slope is the rollover risk.
    const roll = Math.abs(o.roll) * 57.3;
    const pitch = Math.abs(o.pitch) * 57.3;
    // Once it has rolled over (already charged), not again until it is back on its tracks.
    if (this.rolledOver && roll < 15) this.rolledOver = false;
    if (!this.rolledOver) {
      if (roll > 22) this.charge('rollover', 'major', `Side slope ${roll.toFixed(0)}°: rollover risk`, o, 10);
      else if (roll > 15 && moving) this.charge('side-slope', 'minor', `Working across a ${roll.toFixed(0)}° side slope`, o, 15);
    }
    if (pitch > 26) this.charge('steep', 'moderate', `Slope ${pitch.toFixed(0)}°`, o, 15);

    if (o.hit) this.charge('hit', 'major', `Collision: ${o.hit}`, o, 3);

    // The truck: the body down before driving, level ground to tip on, the speed limit.
    if (o.machine === 'truck') {
      if (o.body > 0.09 && Math.abs(o.speed) > 0.6) this.charge('body-up', 'major', `Drove with the body raised (${Math.round((o.body * 180) / Math.PI)}°)`, o, 15);
      if (o.body > 0.35 && roll > 6) this.charge('tip-slope', 'major', `Raised the body on a ${roll.toFixed(0)}° side slope: tip on level ground`, o, 15);
      // Both pedals at once: riding the brake (it overheats, and the engine fights it).
      this.bothT = o.gas > 0.3 && o.brakePedal > 0.3 ? this.bothT + o.dt : 0;
      if (this.bothT > 0.5) this.charge('gas-brake', 'moderate', 'Accelerator and service brake together (riding the brake)', o, 15);
      // Coasting in neutral: nothing holds it back but the brakes.
      this.coastT = o.dir === 0 && o.driving && Math.abs(o.speed) > 1.5 ? this.coastT + o.dt : 0;
      if (this.coastT > 1) this.charge('neutral-coast', 'moderate', 'Coasting in neutral (keep it in gear: the engine and the retarder hold it back)', o, 20);
      // Loaded down a ramp: the retarder on, and not the service brakes the whole way.
      const down = o.loaded && Math.abs(o.speed) > 2 && Math.sin(o.pitch) * Math.sign(o.speed) < -RAMP_GRADE;
      this.noRetT = down && !o.retarder ? this.noRetT + o.dt : 0;
      if (this.noRetT > 2) this.charge('retarder', 'moderate', 'Loaded down a ramp without the retarder (R)', o, 30);
      this.brakeDownT = down ? this.brakeDownT + (o.brakePedal > 0.3 ? o.dt : 0) : Math.max(0, this.brakeDownT - o.dt);
      if (this.brakeDownT > 5) this.charge('brake-downhill', 'minor', 'Rode the service brakes down the ramp: let the retarder hold the speed (brakes fade)', o, 30);
    }
    // The speed limit of the zone (zones.ts), held for a second.
    const kmh = Math.abs(o.speed) * 3.6;
    this.overT = Number.isFinite(o.limit) && kmh > o.limit + 2 ? this.overT + o.dt : 0;
    if (this.overT > 1) this.charge('speed', 'moderate', `Over the ${o.limit} km/h limit${o.zone ? ` (${o.zone})` : ''}: ${kmh.toFixed(0)} km/h`, o, 12);
    // The blade carried high while travelling (it blocks the view and raises the centre of gravity).
    if (o.machine === 'dozer' && o.lift > 0.9 && Math.abs(o.speed) > 1) this.highT += o.dt;
    else this.highT = 0;
    if (this.highT > 2) this.charge('blade-high', 'minor', 'Travelled with the blade carried high', o, 20);

    // A fault: stop within 10 s, the blade to the ground, park within 30 s.
    if (this.faultT !== null) {
      const ft = now - this.faultT;
      const f = this.faultDone;
      if (!f.stop && !moving) {
        f.stop = true;
        this.log('fault-stop', 'info', `Stopped ${ft.toFixed(1)} s after the fault`, o);
      }
      if (!f.blade && (o.machine === 'truck' ? o.body < 0.05 : o.bladeGap < 0.08)) f.blade = true;
      if (!f.park && !o.driving && !moving) {
        f.park = true;
        this.log('fault-park', 'info', `Parked ${ft.toFixed(1)} s after the fault`, o);
      }
      if (ft > 10 && !f.stop) {
        f.stop = true;
        this.charge('fault-stop', 'major', 'Kept working after a fault warning (stop within 10 s)', o, 0);
      }
      if (ft > 30) {
        if (o.faults.hydraulic && !f.blade) this.charge('fault-blade', 'moderate', o.machine === 'truck' ? 'Body not lowered after the hydraulic fault' : 'Blade not lowered to the ground after the hydraulic fault', o, 0);
        if (!f.park) this.charge('fault-park', 'moderate', 'Machine not parked within 30 s of the fault', o, 0);
        this.faultT = null;
      }
      if (f.stop && f.park && (f.blade || !o.faults.hydraulic)) {
        this.log('fault-safe', 'info', `Made safe in ${ft.toFixed(1)} s`, o);
        this.faultT = null;
      }
    }
  }

  private prestart(o: Observed, moving: boolean): void {
    const c = (id: CheckItem['id']) => this.checks.find((x) => x.id === id)!;
    if (o.orbit !== null) {
      // Four sides: behind, left, front, right (quadrants round the machine).
      const q = Math.round((((o.orbit % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 2)) % 4;
      this.sides.add(q);
      if (this.sides.size >= 4) this.tick(c('walkaround'), o);
    }
    if (o.walked !== null && o.walked >= this.t0) this.tick(c('walkaround'), o);
    if (o.belt) this.tick(c('belt'), o);
    if (o.engine === 'running' && o.displayWatched) {
      this.gaugesT += o.dt;
      if (this.gaugesT > 1) this.tick(c('gauges'), o);
    }
    const now = this.now;
    if (now - this.lastLeft < 10 && now - this.lastRight < 10) this.tick(c('look'), o);
    if (now - this.lastHorn < 10) this.tick(c('horn'), o);
    const lights = c('lights');
    lights.optional = !o.dark;
    if (o.lights || !o.dark) this.tick(lights, o);
    if (moving) {
      // The checks are over once it moves: anything not done costs.
      this.phase = 'operating';
      this.stoppedSince = now;
      for (const k of this.checks) {
        if (k.done || (k.optional && !o.dark)) continue;
        // Look-round and horn only count fresh, just before moving.
        this.charge(`pre-${k.id}`, k.id === 'walkaround' || k.id === 'belt' ? 'moderate' : 'minor', `Pre-start not done: ${k.label.replace(/ \(.*\)$/, '')}`, o, 0);
      }
      // The signal itself (a missing horn is the pre-start item's, unless it was sounded long before).
      this.moveOff(o, c('horn').done);
      this.log('moving', 'info', 'Moved off: operating', o);
    }
  }

  private tick(k: CheckItem, o: Observed): void {
    if (k.done) return;
    k.done = true;
    this.log(`check-${k.id}`, 'info', `✓ ${k.label.replace(/ \(.*\)$/, '')}`, o);
  }

  private charge(rule: string, sev: Severity, text: string, o: Observed, cooldown: number): void {
    const group = GROUP.get(rule);
    if (group && this.off.has(group)) return;
    const until = this.cool.get(rule);
    if (until !== undefined && (cooldown === 0 || this.now < until)) return;
    this.cool.set(rule, cooldown === 0 ? Infinity : this.now + cooldown);
    this.score = Math.max(0, this.score - POINTS[sev]);
    if (sev === 'critical') this.critical = true;
    this.log(rule, sev, text, o);
  }

  private log(rule: string, severity: RunEvent['severity'], text: string, o: Observed): void {
    const e: RunEvent = { t: r2(this.now), rule, severity, text, x: r2(o.x), z: r2(o.z) };
    this.events.push(e);
    this.onEvent(e);
  }

  /** The record of the run (so far). */
  record(): RunRecord {
    const charged = this.events.filter((e) => e.severity !== 'info');
    const bySev = (s: Severity) => charged.filter((e) => e.severity === s).length;
    return {
      version: 1,
      app: 'Viture Open Walker · Dozer Cab',
      operator: this.operator,
      started: this.started.toISOString(),
      duration: r2(this.now),
      score: Math.round(this.score),
      passed: this.passed,
      checklist: this.checks.map((k) => ({ item: k.label.replace(/ \(.*\)$/, ''), done: k.done || (!!k.optional && !this.conditions.has('dark or fog')) })),
      events: this.events.slice(),
      summary: {
        distance_m: Math.round(this.distance),
        minor: bySev('minor'),
        moderate: bySev('moderate'),
        major: bySev('major'),
        critical: bySev('critical'),
        person_struck: this.struckAny ? 'yes' : 'no',
        drill: this.bestDrill ? `${this.bestDrill.name} ${Math.round(this.bestDrill.score * 100)} % on grade` : 'none',
        machines: [...this.used].join(' + ') || 'dozer',
        rules_off: RULES.filter((g) => this.off.has(g.id)).map((g) => g.label).join('; ') || 'none',
        ...this.extra,
      },
      conditions: [...this.conditions],
      track: this.track.slice(),
      notes: this.notes.slice(),
    };
  }

  /** The record's events as CSV (for a spreadsheet). */
  static csv(r: RunRecord): string {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = ['time_s,severity,rule,text,x,z'];
    // The events and the instructor's notes, in time order.
    const all: Array<[number, string, string, string, number, number]> = r.events.map((e) => [e.t, e.severity, e.rule, e.text, e.x, e.z]);
    for (const n of r.notes ?? []) all.push([n.t, 'note', 'instructor', n.text, n.x, n.z]);
    all.sort((a, b) => a[0] - b[0]);
    for (const [t, sev, rule, text, x, z] of all) rows.push([t, sev, rule, q(text), x, z].join(','));
    rows.push('');
    rows.push(`score,${r.score}`);
    rows.push(`passed,${r.passed ? 'yes' : 'no'}`);
    rows.push(`duration_s,${r.duration}`);
    for (const [k, v] of Object.entries(r.summary)) rows.push(`${k},${q(String(v))}`);
    return rows.join('\n');
  }
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/**
 * Plays a recorded track back: the machine where it was, the operator's head
 * direction, the events as they happened. Time runs at `rate`.
 */
export class Replay {
  t = 0;
  rate = 2;
  playing = false;
  private i = 0;
  private ev = 0;
  private nt = 0;
  constructor(readonly record: RunRecord) {
    record.notes ??= [];
  }

  /** The notes, in time order (the record's own list: a note added here is saved with it). */
  get notes(): Note[] {
    return this.record.notes!;
  }

  /** The deductions, the notes and (a shift's) the stages' starts, in time order: what the timeline marks and ↑ ↓ jump between. */
  marks(): Mark[] {
    const out: Mark[] = [];
    for (const e of this.record.events) {
      if (e.severity !== 'info') out.push({ t: e.t, kind: e.severity, text: e.text });
      else if (e.rule === 'stage') out.push({ t: e.t, kind: 'stage', text: e.text });
    }
    for (const n of this.notes) out.push({ t: n.t, kind: 'note', text: n.text });
    return out.sort((a, b) => a.t - b.t);
  }

  /** To the next (+1) or previous (-1) mark, LEAD s before it so it can be seen happen; false if there is none. */
  jump(dir: 1 | -1): Mark | null {
    const at = this.t + LEAD;
    const ms = this.marks();
    const m = dir > 0 ? ms.find((x) => x.t > at + 0.05) : [...ms].reverse().find((x) => x.t < at - 0.05);
    if (!m) return null;
    this.seek(m.t - LEAD);
    return m;
  }

  /** Next playback speed. */
  nextRate(): number {
    this.rate = RATES[(RATES.indexOf(this.rate) + 1) % RATES.length];
    return this.rate;
  }

  /** Add a note at this moment of the replay (where the machine is in it). */
  annotate(text: string): Note {
    const tr = this.record.track;
    let k = 0;
    while (k < tr.length - 1 && tr[k + 1][0] <= this.t) k++;
    const s = tr[k];
    const n: Note = { t: r2(this.t), text, x: s ? s[1] : 0, z: s ? s[3] : 0 };
    addNote(this.notes, n);
    // Passed already: it shows from the next time it is passed.
    this.nt = this.notes.filter((x) => x.t <= this.t).length;
    return n;
  }

  get duration(): number {
    const tr = this.record.track;
    return tr.length ? tr[tr.length - 1][0] : 0;
  }

  /** Advance (while playing); returns the pose now (interpolated) and the events and notes passed. */
  step(dt: number, events: RunEvent[]): Sample | null {
    const tr = this.record.track;
    if (!tr.length) return null;
    if (this.playing) this.t = Math.min(this.duration, this.t + dt * this.rate);
    while (this.i < tr.length - 2 && tr[this.i + 1][0] <= this.t) this.i++;
    const ev = this.record.events;
    while (this.ev < ev.length && ev[this.ev].t <= this.t) events.push(ev[this.ev++]);
    const notes = this.notes;
    while (this.nt < notes.length && notes[this.nt].t <= this.t) {
      const n = notes[this.nt++];
      events.push({ t: n.t, rule: 'note', severity: 'info', text: `✎ ${n.text}`, x: n.x, z: n.z });
    }
    if (this.t >= this.duration) this.playing = false;
    const a = tr[this.i];
    const b = tr[Math.min(tr.length - 1, this.i + 1)];
    const span = b[0] - a[0];
    const k = span > 0 ? Math.max(0, Math.min(1, (this.t - a[0]) / span)) : 0;
    const out = a.slice() as Sample;
    // Between two samples (the machine flag, the 15th, and the excavator's soil, the 18th, are taken as they are).
    for (let j = 1; j < a.length; j++) {
      if (j === 14 || j === 17) continue;
      const aj = a[j] as number;
      let d = ((b[j] as number | undefined) ?? aj) - aj;
      // Angles: the short way round (the excavator's swing too).
      if (j === 4 || j === 12 || j === 15) d = Math.atan2(Math.sin(d), Math.cos(d));
      out[j] = aj + d * k;
    }
    out[0] = this.t;
    return out;
  }

  seek(t: number): void {
    this.t = Math.max(0, Math.min(this.duration, t));
    this.i = 0;
    this.ev = 0;
    const tr = this.record.track;
    while (this.i < tr.length - 2 && tr[this.i + 1][0] <= this.t) this.i++;
    const ev = this.record.events;
    while (this.ev < ev.length && ev[this.ev].t <= this.t) this.ev++;
    this.nt = this.notes.filter((n) => n.t <= this.t).length;
  }
}

/** A point on the replay's timeline: a deduction (its severity), an instructor's note, or a stage of a shift starting. */
export interface Mark {
  t: number;
  kind: Severity | 'note' | 'stage';
  text: string;
}

/** Playback speeds (R in the replay), and how far before a mark a jump lands (s). */
const RATES = [0.5, 1, 2, 4];
const LEAD = 3;

/** Insert a note in time order. */
function addNote(list: Note[], n: Note): void {
  let i = list.length;
  while (i > 0 && list[i - 1].t > n.t) i--;
  list.splice(i, 0, n);
}
