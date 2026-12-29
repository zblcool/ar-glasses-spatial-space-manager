/**
 * The excavator's safety rules (block E13): read on every frame of its shift or a drill (shift.ts), whatever
 * the stage, as the assessed run reads the dozer's and the truck's (assessment.ts). Each time one is broken
 * it is a deduction of its severity from the stage it happens in (said, and on the replay's timeline); a
 * critical one fails the shift whatever its score.
 *
 * - The bucket over a person: the teeth within 2 m of them across the ground, at any height (critical).
 * - A person within the swing's reach (the arm's radius to the teeth, or the counterweight's tail, and a
 *   metre) while the upper swings (major).
 * - The bucket over a truck's cab (major; in the loading stage its own rule scores it).
 * - Travelling with the bucket up: the teeth over 1 m off the ground (0.6 m with soil in it) for 5 m of
 *   tracking, a step of a few metres to reposition not counting (moderate; the travel stage scores its own carry).
 * - Over the load chart where the bucket is, for 2 s (moderate); near tipping, the balance close to a
 *   track's edge, for 1 s (major).
 * - Out of the seat with the safety lock lever down, the engine running (major).
 * - Moving (tracking or swinging) with the seat belt off (moderate; the start-up stage scores its own).
 *
 * A rule broken goes on being one: said again, and taken again, every REARM seconds it lasts (each rule at
 * most CAP times a stage). Pure (no three.js): the scene fills in what it reads.
 */
import type { Severity } from './assessment';

/** What the rules read each frame, besides the shift's frame. */
export interface ExSafety {
  /** The nearest person: from the bucket's teeth across the ground, and from the machine's centre (m; Infinity: none about). */
  personTeeth: number;
  personMachine: number;
  /** The arm's reach to the teeth across the ground, from the centre of the swing (m). */
  reach: number;
  /** The upper swinging (rad/s, either way). */
  swingRate: number;
  /** Over the load chart where the bucket is; near tipping. */
  over: boolean;
  tip: boolean;
  /** The load and its rating where the bucket is (t), its radius (m): for the words. */
  load: number;
  rated: number;
  radius: number;
}

/** The frame's own fields the rules read (a subset of the shift's frame). */
export interface ExRuleFrame {
  t: number;
  x: number;
  z: number;
  engine: string;
  locked: boolean;
  belt: boolean;
  onFoot: boolean;
  track: number;
  teethUp: number;
  load?: { overCab: string };
  tape?: { fill: number };
  safety?: ExSafety;
}

export interface ExRuleEvent {
  rule: string;
  severity: Severity;
  text: string;
  t: number;
  x: number;
  z: number;
}

export const EX_RULES = {
  /** The teeth this close to a person across the ground: over them (m). */
  overPerson: 2,
  /** Beyond the reach (or the tail), this much more: within the swing (m). */
  swingMargin: 1,
  /** The counterweight's tail swing radius (m; the 30 t class's, from the spec sheet's figure). */
  tail: 2.9,
  /** Swinging, faster than this (rad/s). */
  swinging: 0.05,
  /** Travelling, faster than this (m/s, the tracks' mean). */
  travel: 0.2,
  /** The teeth higher than this travelling (m), with soil in the bucket (m^3) than the second. */
  carry: 1,
  carryLoaded: 0.6,
  loaded: 0.1,
  /** How far it must go on before it counts (m of tracking): the carry. */
  carryM: 5,
  /** How long it must last before it counts (s): the load chart, the balance. */
  holdChart: 2,
  holdTip: 1,
  /** Said and taken again every REARM s it goes on; at most CAP times a stage. */
  rearm: 15,
  cap: 2,
};

/** A deduction's points by severity (as the assessed run's). */
export const EX_POINTS: Record<Severity, number> = { minor: 2, moderate: 5, major: 10, critical: 40 };

interface Rule {
  id: string;
  severity: Severity;
  /** Not in these stages (they score it themselves). */
  not?: string[];
  hold: number;
  /** Or how far the tracks must go while it is (m). */
  metres?: number;
  /** Broken now? The words for it if so. */
  test(f: ExRuleFrame, s: ExSafety): string | null;
}

const NO_SAFETY: ExSafety = { personTeeth: Infinity, personMachine: Infinity, reach: 0, swingRate: 0, over: false, tip: false, load: 0, rated: 0, radius: 0 };
const R = EX_RULES;

const RULES: Rule[] = [
  {
    id: 'ex-over-person',
    severity: 'critical',
    hold: 0,
    test: (_f, s) => (s.personTeeth < R.overPerson ? `The bucket over a person (${s.personTeeth.toFixed(1)} m from them)` : null),
  },
  {
    id: 'ex-swing-person',
    severity: 'major',
    hold: 0,
    test: (f, s) =>
      f.engine === 'running' && Math.abs(s.swingRate) > R.swinging && s.personMachine < Math.max(s.reach, R.tail) + R.swingMargin
        ? `Swung with a person within its reach (${s.personMachine.toFixed(1)} m from the machine)`
        : null,
  },
  {
    id: 'ex-over-cab',
    severity: 'major',
    not: ['load'],
    hold: 0,
    test: (f) => (f.load?.overCab ? "The bucket over a truck's cab: its driver is in it" : null),
  },
  {
    id: 'ex-carry-high',
    severity: 'moderate',
    not: ['travel'],
    hold: 0,
    metres: R.carryM,
    test: (f) => {
      const loaded = (f.tape?.fill ?? 0) > R.loaded;
      return f.track > R.travel && f.teethUp > (loaded ? R.carryLoaded : R.carry) ? `Travelled with the bucket ${f.teethUp.toFixed(1)} m up${loaded ? ', soil in it' : ''}: carry it low` : null;
    },
  },
  {
    id: 'ex-chart',
    severity: 'moderate',
    hold: R.holdChart,
    test: (_f, s) => (s.over ? `Over the load chart: ${s.load.toFixed(1)} t at ${s.radius.toFixed(1)} m, rated ${s.rated.toFixed(1)} t there` : null),
  },
  {
    id: 'ex-tip',
    severity: 'major',
    hold: R.holdTip,
    test: (_f, s) => (s.tip ? 'Near tipping: the load out too far over the side' : null),
  },
  {
    id: 'ex-seat-lever',
    severity: 'major',
    hold: 0,
    test: (f) => (f.onFoot && !f.locked && f.engine === 'running' ? 'Out of the seat with the safety lock lever down' : null),
  },
  {
    id: 'ex-belt',
    severity: 'moderate',
    not: ['start'],
    hold: 0,
    test: (f, s) => (!f.belt && !f.onFoot && f.engine === 'running' && (f.track > R.travel || Math.abs(s.swingRate) > R.swinging) ? 'Moved without the seat belt' : null),
  },
];

/** The rules over a shift: what was broken this frame, for the stage on now. */
export class ExRules {
  /** Per rule: since when it has been broken (-1: not), when it was last taken, how often this stage. */
  private readonly since = new Map<string, number>();
  private readonly last = new Map<string, number>();
  private readonly times = new Map<string, number>();
  /** Per rule held by distance: how far the tracks have gone while it is broken (m). */
  private readonly went = new Map<string, number>();
  private lastT = -1;
  /** Every one taken in the shift, in order. */
  readonly events: ExRuleEvent[] = [];

  /** A new stage: each rule may be taken CAP times again, one still broken at once. */
  stage(): void {
    this.times.clear();
    this.last.clear();
  }

  reset(): void {
    this.since.clear();
    this.last.clear();
    this.times.clear();
    this.went.clear();
    this.lastT = -1;
    this.events.length = 0;
  }

  /** Read a frame in a stage: what is taken now (said by the shift, deducted from the stage). */
  update(f: ExRuleFrame, stage: string): ExRuleEvent[] {
    const s = f.safety ?? NO_SAFETY;
    const out: ExRuleEvent[] = [];
    const dt = this.lastT < 0 ? 0 : Math.max(0, f.t - this.lastT);
    this.lastT = f.t;
    for (const r of RULES) {
      const why = r.not?.includes(stage) ? null : r.test(f, s);
      if (!why) {
        this.since.delete(r.id);
        this.last.delete(r.id);
        this.went.delete(r.id);
        continue;
      }
      const from = this.since.get(r.id) ?? f.t;
      this.since.set(r.id, from);
      if (f.t - from < r.hold - 1e-6) continue;
      if (r.metres !== undefined) {
        // (Once taken, it counts afresh: REARM seconds later it is taken again only if it has gone as far again.)
        const m = (this.went.get(r.id) ?? 0) + f.track * dt;
        this.went.set(r.id, m);
        if (m < r.metres - 1e-6) continue;
      }
      const was = this.last.get(r.id);
      if (was !== undefined && f.t - was < R.rearm) continue;
      this.last.set(r.id, f.t);
      if (r.metres !== undefined) this.went.set(r.id, 0);
      const n = this.times.get(r.id) ?? 0;
      if (n >= R.cap) continue;
      this.times.set(r.id, n + 1);
      const e: ExRuleEvent = { rule: r.id, severity: r.severity, text: why, t: f.t, x: f.x, z: f.z };
      out.push(e);
      this.events.push(e);
    }
    return out;
  }

  /** A critical one broken in the shift. */
  get critical(): boolean {
    return this.events.some((e) => e.severity === 'critical');
  }
}
