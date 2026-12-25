import type { Vector3 } from 'three';
import { MARK_COLOURS } from '../../ui/ReplayPanel';
import { POINTS, type Replay, type RunRecord, type Severity } from '../mine/assessment';
import { mineHost } from '../mine/host';
import type { Machine, MineScene } from '../mine/MineScene';
import { clock, describe, library, SAMPLES, type Scenario, type ScenarioAction, type ScenarioRun } from '../mine/scenario';
import { footprintDistance } from '../mine/vehicle';
import { PROX, type ScriptPath } from '../mine/workers';
import type { Board, Entry, Page, RunPage, ScenarioPage } from './Board';
import { type GroundLayer, type GroundLine, GroundLines } from './GroundLines';
import { DISC_R, type HoloTable, KINDS } from './HoloTable';
import { type Pin, Pins } from './Pins';
import { Strip, type StripView } from './Strip';

/**
 * What an instructor goes through at the table: an assessed run played back on the hologram (its whole
 * way over the ground, a number where each point was lost), and the instructor's scenarios, laid out
 * round the machine they are for (the ways people and pickups take, a number at each) and run there
 * with nobody driving. The board has the words, the strip the time.
 *
 * All of it is the mine's own: the run is the record of the Dozer Cab's assessment, the ways are those
 * the people walk when the scenario runs.
 */

export interface ReviewHooks {
  toast(msg: string): void;
  /** Pick a saved run (null: none picked). */
  openRun(): Promise<unknown>;
}

/** A jump to a moment lands so long before it (s), as in the cab. */
const LEAD = 3;
/** What happened stays "now" for so long after it (s). */
const NOW = 3.5;
/** Points of a run nearer to each other than this (m) are one. */
const STEP = 0.4;
const RUN_MAX = 7000;
/** The machines' colours on the ground. */
const RUN_COLOUR = { dozer: KINDS.dozer.colour, truck: KINDS.truck.colour };
const WEATHER = '#8fb4ff';
const MESSAGE = '#41f0ff';

export class Review {
  readonly strip = new Strip();
  readonly pins = new Pins();
  /** Where the run went, and the ways a scenario's people and pickups take. */
  readonly way: GroundLines;
  readonly ways: GroundLines;
  private replay: Replay | null = null;
  private notes = -1;
  private entries: Array<Entry & { sev: Severity | 'note' | null }> = [];
  private list: Scenario[] = [];
  private at = 0;
  private laid = '';
  /** What the table is to show of the run or the scenario. */
  private frame: { x: number; z: number; scale: number } | null = null;
  private brief: Scenario | null = null;
  private ran: ScenarioRun | null = null;
  private second = -1;

  constructor(
    layer: GroundLayer,
    private readonly board: Board,
    private readonly table: HoloTable,
    private readonly hooks: ReviewHooks,
  ) {
    this.ways = new GroundLines(layer, 2400);
    this.way = new GroundLines(layer, RUN_MAX);
    board.run = () => this.runPage();
    board.scenario = () => this.scenarioPage();
  }

  private mine: MineScene | null = null;

  get page(): Page {
    return this.board.page;
  }

  /** Is there a run or a scenario on the table (rather than the pit)? */
  get on(): boolean {
    return !!this.replay || this.page === 'scenario';
  }

  /** The scenario on the table: the one running, else the one picked. */
  get scenario(): Scenario | null {
    return this.mine?.scenario?.scenario ?? this.list[this.at] ?? null;
  }

  /** Whose name tags are wanted: with a run, the machines it was; with a scenario, the machine and who comes. */
  readonly tags = (u: { id: string; kind: string }): boolean => {
    if (this.page === 'scenario') return u.kind === 'person' || u.kind === 'pickup' || u.id === UNIT[this.machine()];
    return !this.replay || u.id === UNIT[this.mine?.machine ?? 'dozer'];
  };

  /** Once a frame. `eye`: the viewer (room frame). */
  update(dt: number, mine: MineScene | null, eye: Vector3): void {
    this.mine = mine;
    const r = mine?.played ?? null;
    if (r !== this.replay) {
      this.replay = r;
      this.notes = -1;
      if (r) {
        mine!.hold = false;
        this.show('run');
        this.layRun(r.record);
        this.goTo();
      } else if (this.page === 'run') this.show('pit');
    }
    if (r && r.notes.length !== this.notes) this.readRun(r);
    // One is run, from the console too: its page.
    const ran = mine?.scenario ?? null;
    if (ran !== this.ran) {
      this.ran = ran;
      if (ran) {
        mine!.hold = false;
        this.show('scenario');
        this.stir();
      }
    }
    // The console has something to show, or has changed it.
    if (mine && mine.brief !== this.brief) {
      this.brief = mine.brief;
      if (this.brief) {
        this.read();
        this.at = 0;
        this.stir();
        if (this.page !== 'scenario') this.show('scenario');
      } else if (this.page === 'scenario' && !mine.scenario) this.show('pit');
    }
    if (mine && this.page === 'scenario') this.layScenario();

    if (r) {
      this.way.now.value = r.t;
      const s = Math.floor(r.t);
      if (s !== this.second) {
        this.second = s;
        this.board.stamp++;
      }
    }
    const up = this.table.show > 0.95;
    this.way.fade(dt, up && !!r && this.page !== 'scenario');
    this.ways.fade(dt, up && this.page === 'scenario');
    this.pins.list = !up ? [] : this.page === 'scenario' ? this.scenarioPins() : r ? this.runPins(r) : [];
    this.strip.view = this.page === 'scenario' && this.scenario ? () => this.scenarioStrip() : r ? () => this.runStrip(r) : null;
    this.strip.update(dt, this.table, eye);
    this.pins.update(this.table, eye);
  }

  // ---- the pages ----------------------------------------------------------------

  /** Turn the board to a page, and the table to what is on it. */
  show(p: Page): void {
    const { board, mine } = this;
    if (p === board.page) return;
    const was = board.page;
    board.page = p;
    if (p !== 'pit') board.on = true;
    if (p === 'scenario') {
      if (mine?.played) mine.toggleReplay();
      if (!this.list.length) this.read();
      this.laid = '';
    } else if (was === 'scenario') {
      // The pit is as it was before it.
      if (mine?.rehearsing) mine.rehearse(null);
      this.frame = null;
      this.table.whole();
    } else if (!this.replay) {
      this.frame = null;
      if (was === 'run') this.table.whole();
    }
  }

  /** The next page round. */
  turn(): void {
    const all: Page[] = ['pit', 'run', 'scenario'];
    this.show(all[(all.indexOf(this.page) + 1) % all.length]);
  }

  /** The hologram to what it is all about; already there: false. */
  goTo(): boolean {
    const f = this.frame;
    if (!f || !this.on || this.table.shows(f.x, f.z, f.scale)) return false;
    this.table.frame(f.x, f.z, f.scale);
    return true;
  }

  /** The room is left: the mine as the Dozer Cab knows it. */
  leave(mine: MineScene | null): void {
    if (mine?.played) mine.toggleReplay();
    if (mine?.rehearsing) mine.rehearse(null);
    if (mine) {
      mine.hold = false;
      mine.brief = null;
    }
    this.brief = null;
    this.list = [];
    this.replay = null;
    this.ran = null;
    this.frame = null;
    this.board.page = 'pit';
    this.way.set([]);
    this.pins.list = [];
    this.strip.view = null;
    this.table.whole();
  }

  /** Play the last run, or one picked from those saved; or stop. */
  async run(): Promise<void> {
    const mine = this.mine;
    if (!mine) return;
    if (mine.played || mine.lastRecord) {
      if (this.page === 'scenario') this.show('pit');
      mine.toggleReplay();
      return;
    }
    this.hooks.toast('No assessed run since the app was opened: pick a saved one');
    const r = (await this.hooks.openRun()) as RunRecord | null;
    if (!r) return;
    if (!Array.isArray(r.track) || !r.track.length || !Array.isArray(r.events)) return this.hooks.toast('That file is not an assessed run');
    if (this.page === 'scenario') this.show('pit');
    mine.command({ type: 'replayRecord', record: r });
  }

  /** Pick the scenario so many further on. */
  pick(step: number): void {
    if (this.mine?.scenario || !this.list.length) return;
    this.at = (this.at + step + this.list.length) % this.list.length;
    this.laid = '';
    this.board.stamp++;
    this.strip.stamp++;
  }

  /** Run the scenario on the table, or end it. */
  rehearse(): void {
    const mine = this.mine;
    if (!mine) return;
    mine.hold = false;
    if (mine.scenario) mine.rehearse(null);
    else if (this.scenario) mine.rehearse(this.scenario);
    this.board.stamp++;
    this.strip.stamp++;
  }

  private read(): void {
    this.list = [...(this.brief ? [this.brief] : []), ...SAMPLES, ...library(mineHost.store)];
    this.at = Math.min(this.at, this.list.length - 1);
  }

  // ---- what is pressed ------------------------------------------------------------

  /** A key while something is on the table. True if it was for this. */
  key(k: string, shift: boolean): boolean {
    const mine = this.mine;
    if (!mine) return false;
    const r = mine.played;
    if (r) {
      if (k === ' ') mine.replayCtl({ play: !r.playing });
      else if (k === 'arrowleft') mine.replayCtl({ step: -5 });
      else if (k === 'arrowright') mine.replayCtl({ step: 5 });
      else if (k === 'arrowup') mine.replayCtl({ jump: -1 });
      else if (k === 'arrowdown') mine.replayCtl({ jump: 1 });
      else if (k === 'r' && !shift) mine.replayCtl({ rate: 0 });
      else return false;
      this.stir();
      return true;
    }
    if (this.page !== 'scenario') return false;
    if (k === 'enter') this.rehearse();
    else if (k === '[') this.pick(-1);
    else if (k === ']') this.pick(1);
    else if (k === 'arrowdown' && mine.scenario) this.act('sc:skip');
    else return false;
    return true;
  }

  private stir(): void {
    this.board.stamp++;
    this.strip.stamp++;
  }

  /** Something on the board, the strip or the ground pressed, by its id. */
  act(id: string): void {
    const mine = this.mine;
    if (!mine) return;
    const [what, arg] = id.split(':');
    const r = mine.played;
    if (what === 'page') this.show(arg as Page);
    else if (id === 'run:open' || id === 'run:stop') void this.run();
    else if (what === 'at' && r) {
      // A line of the run: to just before it, as the marks do.
      const e = this.entries[Number(arg)];
      if (e) mine.replayCtl({ seek: Math.max(0, e.t - LEAD) });
    } else if (what === 'moment' && r) mine.replayCtl({ seek: Number(arg) });
    else if (id === 'go:play' && r) mine.replayCtl({ play: !r.playing });
    else if (id === 'go:back') mine.replayCtl({ step: -5 });
    else if (id === 'go:on') mine.replayCtl({ step: 5 });
    else if (id === 'go:prev') mine.replayCtl({ jump: -1 });
    else if (id === 'go:next') mine.replayCtl({ jump: 1 });
    else if (id === 'go:rate') mine.replayCtl({ rate: 0 });
    else if (id === 'sc:prev') this.pick(-1);
    else if (id === 'sc:next') this.pick(1);
    else if (id === 'sc:run') this.rehearse();
    else if (id === 'sc:skip') mine.command({ type: 'scenario', skip: true });
    else if (id === 'hold') this.hold();
    this.stir();
  }

  /** Time stands still in the pit, or goes on. */
  hold(): void {
    const mine = this.mine;
    if (!mine) return;
    mine.hold = !mine.hold;
    this.hooks.toast(mine.hold ? 'Time stands still in the pit · Space: on · X: draw on the ground' : 'Time goes on');
    this.stir();
  }

  // ---- a run ----------------------------------------------------------------------

  /** Its way over the ground, and how the table is to show it. */
  private layRun(rec: RunRecord): void {
    const lines: GroundLine[] = [];
    let [pts, times]: [number[], number[]] = [[], []];
    let truck = rec.track[0][14] === 1;
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
    const end = () => {
      if (times.length > 1) lines.push({ pts, n: times.length, times, colour: RUN_COLOUR[truck ? 'truck' : 'dozer'], wide: 0.7, thin: 0.0026, arrows: 1 });
      [pts, times] = [[], []];
    };
    // (A long run is thinned until it fits.)
    const far = rec.track.reduce((s, p, i, t) => s + (i ? Math.hypot(p[1] - t[i - 1][1], p[3] - t[i - 1][3]) : 0), 0);
    const step = Math.max(STEP, far / (RUN_MAX * 0.8));
    for (const [i, s] of rec.track.entries()) {
      const [t, x, y, z] = s;
      const k = pts.length - 3;
      const gap = k >= 0 ? Math.hypot(x - pts[k], z - pts[k + 2]) : Infinity;
      // Another machine, or put somewhere else: a line of its own.
      if ((s[14] === 1) !== truck || (k >= 0 && gap > 12)) {
        end();
        truck = s[14] === 1;
      }
      if (pts.length && gap < step && i < rec.track.length - 1) continue;
      pts.push(x, y, z);
      times.push(t);
      [lo[0], lo[1], hi[0], hi[1]] = [Math.min(lo[0], x), Math.min(lo[1], z), Math.max(hi[0], x), Math.max(hi[1], z)];
    }
    end();
    this.way.set(lines);
    const r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]) / 2 + 10;
    this.frame = { x: (lo[0] + hi[0]) / 2, z: (lo[1] + hi[1]) / 2, scale: Math.max(18, Math.min(262, r / (DISC_R * 0.92))) };
  }

  /** What happened in it, in time order: what cost points and the instructor's notes numbered, the rest for the story. */
  private readRun(r: Replay): void {
    this.notes = r.notes.length;
    const all = [
      ...r.record.events.filter((e) => e.rule !== 'start' && !/^(Assessed run started|Run ended)/.test(e.text)).map((e) => ({ t: e.t, text: e.text, x: e.x, z: e.z, sev: e.severity === 'info' ? null : e.severity })),
      ...r.notes.map((n) => ({ t: n.t, text: n.text, x: n.x, z: n.z, sev: 'note' as const })),
    ].sort((a, b) => a.t - b.t);
    let n = 0;
    this.entries = all.map((e, i) => ({
      id: `at:${i}`,
      n: e.sev ? String(++n) : '',
      t: e.t,
      text: e.text,
      more: e.sev === 'note' ? 'note' : e.sev ? `−${POINTS[e.sev]}` : '',
      colour: e.sev ? MARK_COLOURS[e.sev] : '',
      state: 'next',
      quiet: !e.sev,
      sev: e.sev,
      x: e.x,
      z: e.z,
    }));
    // Those at one place and moment stand there as one.
    this.groups = [];
    for (const [i, e] of this.entries.entries()) {
      if (!e.sev) continue;
      const g = this.groups[this.groups.length - 1];
      const f = g && this.entries[g[0]];
      if (f && e.t - f.t < 1.5 && Math.hypot(all[i].x - all[g[0]].x, all[i].z - all[g[0]].z) < 4) g.push(i);
      else this.groups.push([i]);
    }
    this.places = all.map((e) => [e.x, e.z]);
    this.stir();
  }
  private groups: number[][] = [];
  private places: Array<[number, number]> = [];

  private stateAt(t: number, now: number): Entry['state'] {
    return t > now ? 'next' : now - t < NOW ? 'now' : 'past';
  }

  private runPins(r: Replay): Pin[] {
    const order: Array<Severity | 'note'> = ['critical', 'major', 'moderate', 'minor', 'note'];
    return this.groups.map((g) => {
      const es = g.map((i) => this.entries[i]);
      const worst = es.reduce((a, b) => (order.indexOf(b.sev!) < order.indexOf(a.sev!) ? b : a));
      const [x, z] = this.places[g[0]];
      const cost = es.reduce((s, e) => s + (e.sev === 'note' ? 0 : POINTS[e.sev!]), 0);
      return {
        id: es[0].id,
        n: es.length > 1 ? `${es[0].n}–${es[es.length - 1].n}` : es[0].n,
        x,
        y: this.mine!.groundAt(x, z),
        z,
        colour: worst.colour,
        head: `${clock(es[0].t)} · ${worst.sev === 'note' ? 'the instructor’s note' : `${worst.sev} · −${cost}`}`,
        lines: es.map((e) => e.text),
        state: this.stateAt(es[0].t, r.t),
      };
    });
  }

  private runPage(): RunPage | null {
    const r = this.mine?.played;
    if (!r) return null;
    const rec = r.record;
    const trucks = rec.track.some((s) => s[14] === 1);
    const dozers = rec.track.some((s) => s[14] !== 1);
    const when = rec.started ? new Date(rec.started) : null;
    const count = (s: Severity) => rec.events.filter((e) => e.severity === s).length;
    return {
      operator: rec.operator,
      what: [dozers && trucks ? 'Dozer and truck' : trucks ? 'Articulated truck' : 'Dozer', clock(rec.duration), when && !Number.isNaN(+when) ? when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · '),
      score: Math.round(rec.score),
      passed: rec.passed,
      playing: r.playing,
      rate: r.rate,
      counts: (['critical', 'major', 'moderate', 'minor'] as const).map((s) => [s, MARK_COLOURS[s], count(s)]),
      entries: this.entries.map((e) => ({ ...e, state: this.stateAt(e.t, r.t) })),
    };
  }

  private runStrip(r: Replay): StripView {
    const rec = r.record;
    const gone = this.entries.filter((e) => e.t <= r.t);
    const last = gone[gone.length - 1];
    const next = this.entries.find((e) => e.t > r.t && e.sev);
    return {
      chip: r.playing ? 'REPLAY' : r.t >= r.duration ? 'THE END' : 'PAUSED',
      title: `${rec.operator} · ${Math.round(rec.score)}`,
      verdict: { text: rec.passed ? '✓ PASS' : '✕ FAIL', colour: rec.passed ? '#41f08a' : '#ff7a6a' },
      right: `${clockDown(r.t)} / ${clockDown(r.duration)}`,
      t: r.t,
      duration: r.duration,
      marks: r.marks(),
      events: [],
      said: last ? last.text : next ? `First at ${clock(next.t)}: ${next.text}` : 'The cone from the seat: where the operator was looking',
      buttons: [
        { id: 'go:prev', icon: 'prev', label: '' },
        { id: 'go:back', icon: 'back', label: '5 s' },
        { id: 'go:play', icon: r.playing ? 'pause' : 'play', label: '' },
        { id: 'go:on', icon: 'on', label: '5 s' },
        { id: 'go:next', icon: 'next', label: '' },
        { id: 'go:rate', icon: null, label: `${r.rate}×` },
        { id: 'run:stop', icon: 'stop', label: '' },
      ],
    };
  }

  // ---- a scenario -------------------------------------------------------------------

  /** The machine it is for. */
  private machine(): Machine {
    return this.scenario?.machine ?? this.mine?.machine ?? 'dozer';
  }

  /** The ways its people and pickups take, and how near is too near; laid again when it, the machine or its clock's events change. */
  private layScenario(): void {
    const mine = this.mine!;
    const sc = this.scenario;
    if (!sc) return;
    const m = this.machine();
    const d = mine.poseOf(m);
    const fired = mine.scenario?.fired ?? -1;
    const key = `${JSON.stringify(sc.events)}|${sc.name}|${m}|${d.x.toFixed(1)}|${d.z.toFixed(1)}|${d.yaw.toFixed(2)}|${fired}`;
    if (key === this.laid) return;
    // (Another one is brought to the middle; one changed in the console, or its machine moved, is not, if one is looking elsewhere.)
    const again = this.laid !== '';
    this.laid = key;
    const lines: GroundLine[] = [];
    // Five and ten metres round the machine: the danger zone, and where the proximity system warns.
    const gap = d.gap ?? ((x: number, z: number) => footprintDistance(d.x, d.z, d.yaw, x, z));
    let reach = 16;
    for (const [far, colour] of [[PROX.near, '#ffb21a'], [PROX.danger, '#ff5a4a']] as const) {
      const pts: number[] = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        let [lo, hi] = [0, 40];
        for (let k = 0; k < 14; k++) {
          const r = (lo + hi) / 2;
          if (gap(d.x + Math.sin(a) * r, d.z + Math.cos(a) * r) < far) lo = r;
          else hi = r;
        }
        const [x, z] = [d.x + Math.sin(a) * lo, d.z + Math.cos(a) * lo];
        pts.push(x, mine.groundAt(x, z), z);
      }
      lines.push({ pts, n: pts.length / 3, colour, wide: 0.06, thin: 0.0011, strength: 0.75 });
    }
    this.spots = [];
    const seen = new Set<string>();
    for (const [i, e] of sc.events.entries()) {
      const path = mine.scriptPath(e.act, m);
      if (!path) {
        this.spots.push(e.act.do === 'fault' ? { x: d.x, z: d.z } : null);
        continue;
      }
      const at = place(path, d.x, d.z);
      this.spots.push(at);
      reach = Math.max(reach, Math.hypot(at.x - d.x, at.z - d.z) + 10);
      // (Sent the same way twice: one line.)
      const way = `${e.act.do}:${(e.act as { script: string }).script}`;
      if (seen.has(way) && i >= fired) continue;
      seen.add(way);
      const pts = along(path, mine);
      lines.push({ pts, n: pts.length / 3, colour: colourOf(e.act), wide: 0.25, thin: 0.0022, arrows: 1, strength: fired >= 0 && i >= fired ? 0.4 : 0.9 });
    }
    this.ways.set(lines);
    // (Still looking at where the machine was: along with it.)
    const there = !!this.frame && this.table.shows(this.frame.x, this.frame.z, this.frame.scale);
    this.frame = { x: d.x, z: d.z, scale: Math.max(24, Math.min(80, reach / (DISC_R * 0.86))) };
    if (!again || there) this.goTo();
    this.stir();
  }
  /** Where each of its events is to be marked. */
  private spots: Array<{ x: number; z: number } | null> = [];

  private eventState(i: number): Entry['state'] {
    const run = this.mine?.scenario;
    if (!run) return 'next';
    return i >= run.fired ? 'next' : run.time - run.scenario.events[i].at < NOW * 2 ? 'now' : 'past';
  }

  private scenarioPins(): Pin[] {
    const out: Pin[] = [];
    for (const [i, e] of (this.scenario?.events ?? []).entries()) {
      const s = this.spots[i];
      if (!s) continue;
      // (What is the matter with the machine: over its roof.)
      out.push({ id: `event:${i}`, n: String(i + 1), x: s.x, y: this.mine!.groundAt(s.x, s.z) + (e.act.do === 'fault' ? 3.6 : 0), z: s.z, colour: colourOf(e.act), head: `at ${clock(e.at)}`, lines: [describe(e.act)], state: this.eventState(i) });
    }
    return out;
  }

  private scenarioPage(): ScenarioPage | null {
    const sc = this.scenario;
    if (!sc) return null;
    const m = this.machine();
    return {
      i: this.at,
      of: this.list.length,
      name: sc.name,
      conditions: [{ dozer: 'Dozer', truck: 'Truck', excavator: 'Excavator' }[m], sc.night ? 'night' : sc.dusk ? 'dusk' : 'day', sc.weather, sc.detection ? 'proximity system on' : 'proximity system off'].join(' · '),
      notes: sc.notes,
      entries: sc.events.map((e, i) => ({ id: `event:${i}`, n: String(i + 1), t: e.at, text: describe(e.act), more: '', colour: colourOf(e.act), state: this.eventState(i), quiet: false })),
      t: this.mine?.scenario?.time ?? null,
    };
  }

  private scenarioStrip(): StripView {
    const sc = this.scenario!;
    const run = this.mine?.scenario ?? null;
    const held = !!this.mine?.hold;
    const last = sc.events[sc.events.length - 1]?.at ?? 0;
    const duration = Math.max(last + 30, run?.time ?? 0);
    const next = run?.next;
    const was = run && run.fired ? sc.events[run.fired - 1] : null;
    return {
      chip: !run ? 'SCENARIO' : held ? 'HELD' : 'RUNNING',
      title: sc.name,
      verdict: null,
      right: run ? clockDown(run.time) : `${sc.events.length} event${sc.events.length === 1 ? '' : 's'} · ${clock(last)}`,
      t: run?.time ?? 0,
      duration,
      marks: [],
      events: sc.events.map((e, i) => ({ t: e.at, n: String(i + 1), colour: colourOf(e.act), past: this.eventState(i) === 'past' })),
      said: !run
        ? 'Laid out round the machine. Run it: the events come on their clock, nobody driving'
        : was && run.time - was.at < NOW * 2
          ? describe(was.act)
          : next
            ? `Next at ${clock(next.at)}: ${describe(next.act)}`
            : 'All its events have come',
      buttons: run
        ? [
            { id: 'hold', icon: held ? 'play' : 'pause', label: '' },
            ...(next ? [{ id: 'sc:skip', icon: 'next' as const, label: 'Next event' }] : []),
            { id: 'sc:run', icon: 'stop', label: 'End' },
          ]
        : [{ id: 'sc:run', icon: 'play', label: 'Run' }],
    };
  }

  /** The strip's bar dragged along: the run follows. */
  scrub(right: number, eye: Vector3): void {
    const r = this.mine?.played;
    if (!r) return;
    this.mine!.replayCtl({ seek: Math.max(0, Math.min(r.duration, r.t + right * this.strip.perRadian(eye))) });
    this.stir();
  }
}

/** The machines by their ids on the hologram. */
const UNIT: Record<Machine, string> = { dozer: 'dozer', truck: 'adt', excavator: 'excavator30' };

function colourOf(a: ScenarioAction): string {
  switch (a.do) {
    case 'person':
      return KINDS.person.colour;
    case 'vehicle':
      return KINDS.pickup.colour;
    case 'fault':
      return a.on ? MARK_COLOURS.major : '#41f08a';
    case 'message':
      return MESSAGE;
    case 'clear':
      return '#9fb8c4';
    default:
      return WEATHER;
  }
}

/** m:ss, whole seconds gone by. */
const clockDown = (s: number): string => clock(Math.floor(s));

/** Where a way matters: where it waits the longest, or else comes nearest to the machine. */
function place(path: ScriptPath, x: number, z: number): { x: number; z: number } {
  const wait = path.reduce((a, b) => (b[2] > a[2] ? b : a));
  if (wait[2] > 0) return { x: wait[0], z: wait[1] };
  let best = { x: path[0][0], z: path[0][1] };
  let near = Infinity;
  for (let i = 1; i < path.length; i++) {
    for (let k = 0; k <= 20; k++) {
      const px = path[i - 1][0] + ((path[i][0] - path[i - 1][0]) * k) / 20;
      const pz = path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * k) / 20;
      const d = Math.hypot(px - x, pz - z);
      if (d < near) [near, best] = [d, { x: px, z: pz }];
    }
  }
  return best;
}

/** A way over the ground, a point every couple of metres. */
function along(path: ScriptPath, mine: MineScene): number[] {
  const out: number[] = [];
  const add = (x: number, z: number) => out.push(x, mine.groundAt(x, z), z);
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1];
    const [bx, bz] = path[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) add(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
  }
  return out;
}
