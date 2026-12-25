import { Vector3 } from 'three';
import { roundRect, UI_FONT } from '../../ui/canvasKit';
import type { FleetUnit, PitOps, Trip, TruckOps } from '../mine/traffic';
import { TABLE } from './HoloRoom';
import { type HoloTable, KINDS } from './HoloTable';
import { FAINT, INK, LINE, Pane, SOFT, wrap } from './Pane';

/**
 * The war room's board: a pane of light beside the hologram, in three pages.
 * - The pit: its work, every number counted in the simulation (Traffic.ops). Loads taken out, trucks
 *   in line, how busy the excavator is; the haul road as a strip with the trucks on it; a line for each
 *   machine, to point at (it is marked on the hologram) and to press (stay with it).
 * - The run: an assessed run played back on the hologram, whose it is, how it went, what cost points
 *   and when, each to press (there it goes).
 * - Scenarios: one of the instructor's, its conditions and events, laid out on the hologram.
 * It keeps to the viewer's right as they walk round.
 */

export type Page = 'pit' | 'run' | 'scenario';
const TABS: Array<[Page, string]> = [['pit', 'THE PIT'], ['run', 'THE RUN'], ['scenario', 'SCENARIO']];

/** A line of a run or a scenario: its number on the hologram ('' for none), when, what, and what it cost. */
export interface Entry {
  id: string;
  n: string;
  t: number;
  text: string;
  more: string;
  colour: string;
  state: 'past' | 'now' | 'next';
  /** Said for the story only: it cost nothing. */
  quiet: boolean;
}
export interface RunPage {
  operator: string;
  /** What was driven, for how long, when. */
  what: string;
  score: number;
  passed: boolean;
  playing: boolean;
  rate: number;
  /** How many of each, the worst first. */
  counts: Array<[name: string, colour: string, n: number]>;
  entries: Entry[];
}
export interface ScenarioPage {
  i: number;
  of: number;
  name: string;
  conditions: string;
  notes: string;
  entries: Entry[];
  /** Its clock (s), or null: it isn't running. */
  t: number | null;
}

const W = 860;
const PAD = 34;
const ROW = 50;
/** Where the machines' lines begin. */
const ROWS_AT = 424;
/** The pane's width (m), how far to the viewer's right of the table's middle and how far behind it, and how high its middle is (with the hologram as it first stands). */
const WIDE = 1.2;
const ASIDE = 2.36;
const BEHIND = 0.6;
const HIGH = 1.5;
const MAX_ROWS = 11;
const H = ROWS_AT + ROW * 11 + 26;
/** Drawn again this often (s). */
const EVERY = 0.5;

/** "1:20", for how long something has lasted. */
export const lasted = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** "about 40 s", "about 3 min", for what is still to come. */
export const about = (s: number): string => (s < 55 ? `~${Math.max(10, Math.ceil(s / 10) * 10)} s` : `~${Math.max(1, Math.round(s / 60))} min`);
const metres = (m: number): string => (m < 995 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/** Where a machine is going, in a line. */
export function going(t: Trip): string {
  return t.to === 'crusher' ? `out of the pit · ${metres(t.left)} · ${about(t.eta)}` : `to the excavator · ${metres(t.left)} · ${about(t.eta)}`;
}

function doing(t: TruckOps, o: PitOps): string {
  switch (t.state) {
    case 'loading':
      return o.loading?.id === t.id ? `loading · pass ${Math.min(o.loading.of, o.loading.pass + 1)} of ${o.loading.of}` : 'at the excavator';
    case 'waiting':
      return `in line · ${lasted(t.time)}`;
    case 'away':
      return t.time > 0 ? `at the crusher · back in ${about(t.time)}` : 'at the crusher · due back';
    case 'hauling':
      return `hauling · out in ${about(t.trip?.eta ?? 0)}`;
    default:
      return `returning · there in ${about(t.trip?.eta ?? 0)}`;
  }
}

export class Board extends Pane {
  /** Wanted at all (T). */
  on = true;
  page: Page = 'pit';
  /** What the other pages show, asked for as they are drawn (null: nothing yet). */
  run: () => RunPage | null = () => null;
  scenario: () => ScenarioPage | null = () => null;
  /** Changed when a page has something new to show at once. */
  stamp = 0;
  private round: number | null = null;
  private high = HIGH;
  /** How large it is (1: as on a monitor). */
  size = 1;
  /** Lower by so much (m), for a view too narrow to have it and the hologram's middle in it at once. */
  lower = 0;
  /** And further aside by so much (m): clear of the hologram and the tags at its edge. */
  aside = 0;
  /** The pit's time stands still. */
  held = false;
  private since = EVERY;
  private drawn = '';
  private readonly at = new Vector3();
  /** What it shows (for the tests). */
  ops: PitOps | null = null;

  constructor() {
    super(W, H, WIDE);
  }

  /** Once a frame. `eye`: the viewer (room frame). */
  update(dt: number, table: HoloTable, eye: Vector3): void {
    if (!this.fade(dt, this.on && table.on && table.show > 0.92)) {
      this.round = null;
      return;
    }
    // To the viewer's right of the table, coming round with them.
    const a = Math.atan2(eye.x - TABLE.x, eye.z - TABLE.z);
    this.round = this.round === null ? a : this.round + Math.atan2(Math.sin(a - this.round), Math.cos(a - this.round)) * (1 - Math.exp(-dt * 1.8));
    const [s, c] = [Math.sin(this.round), Math.cos(this.round)];
    // (A little higher where the hologram is, so that it stays clear of its edge.)
    this.high += (HIGH - this.lower + Math.max(-0.2, (table.pose.lift - 0.72) * 0.4) - this.high) * (1 - Math.exp(-dt * 2));
    const aside = ASIDE + this.aside;
    this.at.set(TABLE.x + c * aside - s * BEHIND, this.high, TABLE.z - s * aside - c * BEHIND);
    this.mesh.scale.setScalar(this.size);
    this.mesh.position.copy(this.at);
    this.mesh.rotation.y = Math.atan2(eye.x - this.at.x, eye.z - this.at.z);

    this.since += dt;
    const lit = `${this.page}|${this.hot}|${table.followed}|${this.stamp}|${this.held}`;
    if (this.since < EVERY && lit === this.drawn) return;
    this.since = 0;
    this.drawn = lit;
    this.ops = table.ops();
    this.areas = [];
    this.card();
    const o = this.ops;
    if (this.page === 'run') this.drawRun(this.run());
    else if (this.page === 'scenario') this.drawScenario(this.scenario());
    else if (o) this.drawPit(o, table);
    this.map.needsUpdate = true;
  }

  /** The pages' names, the one shown lit; and what goes on at the right. */
  private tabs(right: string): void {
    let x = PAD;
    for (const [page, name] of TABS) {
      const on = page === this.page;
      this.g.font = `600 31px ${UI_FONT}`;
      const w = this.g.measureText(name).width;
      this.area(`page:${page}`, x - 12, 20, w + 24, 54);
      this.text(name, x, 58, '600 31px', on ? INK : FAINT);
      if (on) {
        this.g.fillStyle = '#7fe6ff';
        this.g.fillRect(x, 70, w, 4);
      }
      x += w + 34;
    }
    this.text(right, W - PAD, 58, '400 27px', FAINT, 'right');
  }

  private drawPit(o: PitOps, table: HoloTable): void {
    const g = this.g;
    this.tabs(this.held ? 'time stands still' : `running ${lasted(o.time)}`);

    // Three numbers.
    const wide = (W - 2 * PAD) / 3;
    const tiles: Array<[string, string, string]> = [
      ['Loads out', String(o.out), `${o.tonnes.toLocaleString('en-US')} t`],
      ['In line', String(o.queue), o.queue ? `first for ${lasted(o.waited)}` : 'nobody waits'],
      // (A share of the first seconds says nothing.)
      ['Excavator loading', o.time < 60 ? '–' : `${Math.round(o.busy * 100)}%`, o.time < 60 ? 'counting' : 'of the time'],
    ];
    for (const [i, [name, value, more]] of tiles.entries()) {
      const x = PAD + i * wide;
      this.text(name, x, 116, '400 27px', SOFT, 'left', wide - 16);
      this.text(value, x, 176, '600 60px', INK);
      this.text(more, x, 208, '400 27px', FAINT, 'left', wide - 16);
    }

    this.road(o);

    // Every machine: the trucks, people on foot and pickups, the rest; those parked go first if there is no room.
    g.fillStyle = LINE;
    g.fillRect(PAD, ROWS_AT - 8, W - 2 * PAD, 2);
    type Row = [id: string, kind: FleetUnit['kind'], name: string, state: string, dim: boolean];
    const rows: Row[] = o.trucks.map((t) => [t.id, 'truck', t.name, doing(t, o), t.state === 'away']);
    const units = table.units.slice(0, table.unitCount).filter((u) => !/^truck-\d+$/.test(u.id));
    const afoot = (u: FleetUnit) => (u.kind === 'person' || u.kind === 'pickup' ? 0 : 1);
    for (const u of units.sort((a, b) => afoot(a) - afoot(b))) {
      const state = u.speed > 0.2 ? `${u.state} · ${Math.round(u.speed * 3.6)} km/h` : u.state;
      const loading = u.id === 'excavator' && o.loading ? o.trucks.find((t) => t.id === o.loading!.id) : null;
      rows.push([u.id, u.kind, u.name, loading ? `loading ${loading.name}` : state, /parked/.test(u.state)]);
    }
    for (let i = rows.length - 1; i >= 0 && rows.length > MAX_ROWS; i--) if (rows[i][4]) rows.splice(i, 1);
    for (const [i, [id, kind, name, state, dim]] of rows.slice(0, MAX_ROWS).entries()) {
      const y = ROWS_AT + i * ROW;
      this.area(id, PAD - 16, y + 2, W - 2 * PAD + 32, ROW - 4, table.followed === id);
      g.fillStyle = KINDS[kind].colour;
      g.globalAlpha = dim ? 0.45 : 1;
      roundRect(g, PAD, y + 12, 8, ROW - 24, 4);
      g.fill();
      g.globalAlpha = 1;
      this.text(name, PAD + 24, y + 35, '600 28px', dim ? FAINT : INK);
      this.text(state, W - PAD, y + 35, '400 28px', dim ? FAINT : SOFT, 'right', 470);
    }
  }

  /** An assessed run: whose, how it went, what happened when. */
  private drawRun(r: RunPage | null): void {
    const g = this.g;
    if (!r) {
      this.tabs('');
      this.text('No run on the table', PAD, 150, '600 36px', INK);
      this.lines('An assessed run of the Dozer Cab, played back on the hologram: the way it went, and where and when it lost points.', PAD, 200, 7);
      this.button('run:open', '⇧G', 'Play the last run, or open a saved one', 340);
      return;
    }
    this.tabs(r.playing ? `replay ${r.rate}×` : 'paused');
    this.text(r.operator, PAD, 128, '600 42px', INK, 'left', 420);
    this.text(r.what, PAD, 168, '400 26px', FAINT, 'left', 560);
    // Passed or not, in a word and a mark as well as a colour.
    const colour = r.passed ? '#41f08a' : '#ff7a6a';
    this.text(String(r.score), W - PAD - 66, 162, '600 74px', INK, 'right');
    this.text('/ 100', W - PAD, 162, '400 25px', FAINT, 'right');
    this.text(r.passed ? '✓ PASS' : '✕ FAIL', W - PAD - 226, 126, '700 32px', colour, 'right');
    let x = PAD;
    for (const [name, c, n] of r.counts) {
      diamond(g, x + 9, 207, 9, c, n > 0 ? 1 : 0.4);
      this.text(`${n} ${name}`, x + 28, 216, '400 27px', n ? SOFT : FAINT);
      g.font = `400 27px ${UI_FONT}`;
      x += 28 + g.measureText(`${n} ${name}`).width + 30;
    }
    this.entries(r.entries, 236, 13);
    this.text('The trucks and the excavator are the pit’s now, not the run’s', PAD, H - 28, '400 25px', FAINT);
  }

  /** A scenario: what it is for, the conditions, its events. */
  private drawScenario(s: ScenarioPage | null): void {
    const g = this.g;
    this.tabs(s ? (s.t === null ? `${s.i + 1} of ${s.of}` : `running ${lasted(s.t)}`) : '');
    if (!s) {
      this.text('No scenarios', PAD, 150, '600 36px', INK);
      return;
    }
    // One and the next, while none runs.
    if (s.t === null) {
      for (const [id, x, d] of [['sc:prev', W - PAD - 140, -1], ['sc:next', W - PAD - 64, 1]] as const) {
        this.area(id, x, 90, 64, 58);
        g.strokeStyle = INK;
        g.lineWidth = 5;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x + 32 - d * 7, 105);
        g.lineTo(x + 32 + d * 7, 119);
        g.lineTo(x + 32 - d * 7, 133);
        g.stroke();
      }
    }
    this.text(s.name, PAD, 132, '600 38px', INK, 'left', s.t === null ? 640 : W - 2 * PAD);
    this.text(s.conditions, PAD, 172, '400 27px', '#a9c8ff', 'left', W - 2 * PAD);
    const end = this.lines(s.notes, PAD, 214, 5);
    if (s.entries.length) this.entries(s.entries, end + 4, Math.floor((H - 30 - end) / ROW));
    else this.text('No events: the conditions only', PAD, end + 40, '400 27px', FAINT);
  }

  /** Words in lines under each other; where the next thing can go. */
  private lines(t: string, x: number, y: number, max: number): number {
    this.g.font = `400 26px ${UI_FONT}`;
    const out = t ? wrap(this.g, t, W - 2 * PAD, max) : [];
    for (const [i, l] of out.entries()) this.text(l, x, y + i * 35, '400 26px', SOFT);
    return y - 22 + out.length * 35;
  }

  private button(id: string, key: string, t: string, y: number): void {
    const g = this.g;
    this.area(id, PAD, y, W - 2 * PAD, 74, this.hot === id, 18);
    roundRect(g, PAD, y, W - 2 * PAD, 74, 18);
    g.strokeStyle = 'rgba(127,230,255,0.55)';
    g.lineWidth = 2;
    g.stroke();
    this.text(t, PAD + 26, y + 47, '600 30px', INK);
    this.text(key, W - PAD - 26, y + 47, '400 28px', FAINT, 'right');
  }

  /** The lines of a run or a scenario, those round now if there are more than fit. */
  private entries(all: Entry[], y0: number, fit: number): void {
    const g = this.g;
    g.fillStyle = LINE;
    g.fillRect(PAD, y0 - 2, W - 2 * PAD, 2);
    const at = all.findIndex((e) => e.state !== 'past');
    const from = Math.max(0, Math.min(all.length - fit, (at < 0 ? all.length : at) - Math.ceil(fit / 2)));
    for (const [i, e] of all.slice(from, from + fit).entries()) {
      const y = y0 + i * ROW;
      this.area(e.id, PAD - 16, y + 2, W - 2 * PAD + 32, ROW - 4, e.state === 'now');
      const ink = e.quiet ? FAINT : e.state === 'past' ? SOFT : INK;
      if (e.n) badge(g, PAD + 24, y + ROW / 2, 17, e.n, e.colour);
      else {
        g.fillStyle = FAINT;
        g.beginPath();
        g.arc(PAD + 24, y + ROW / 2, 4, 0, Math.PI * 2);
        g.fill();
      }
      this.text(lasted(e.t), PAD + 122, y + 35, '400 27px', FAINT, 'right');
      g.font = `600 28px ${UI_FONT}`;
      const more = e.more ? g.measureText(e.more).width + 18 : 0;
      this.text(e.text, PAD + 140, y + 35, e.quiet ? '400 27px' : '400 28px', ink, 'left', W - 2 * PAD - 140 - more);
      if (e.more) this.text(e.more, W - PAD, y + 35, '600 28px', ink, 'right');
    }
    // How many there are out of sight, above and below.
    const under = all.length - from - fit;
    if (from > 0) this.text(`↑ ${from}`, W - PAD, y0 - 12, '400 24px', FAINT, 'right');
    if (under > 0) this.text(`↓ ${under} more`, W - PAD, y0 + fit * ROW + 22, '400 24px', FAINT, 'right');
  }

  /** The haul road, straightened: the lane in over the lane out, the trucks on it by their numbers. */
  private road(o: PitOps): void {
    const g = this.g;
    const text = (t: string, x: number, y: number, font: string, colour: string, align: CanvasTextAlign = 'left') => this.text(t, x, y, font, colour, align);
    const [x0, x1] = [PAD + 24, W - PAD - 64];
    const [yIn, yOut] = [302, 358];
    const R = 19;
    text('Pit rim', PAD, 262, '400 25px', FAINT);
    text('Excavator', W - PAD, 262, '400 25px', FAINT, 'right');
    // What the marks mean, between the two ends.
    const mid = W / 2;
    const mark = (x: number, y: number, r: number, full: boolean) => {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = full ? KINDS.truck.colour : '#0a1a22';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = KINDS.truck.colour;
      g.stroke();
    };
    mark(mid - 104, 254, 8, false);
    text('empty', mid - 88, 262, '400 25px', FAINT);
    mark(mid + 14, 254, 8, true);
    text('loaded', mid + 30, 262, '400 25px', FAINT);
    g.strokeStyle = 'rgba(127,230,255,0.42)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, yIn);
    g.lineTo(x1, yIn);
    g.arc(x1, (yIn + yOut) / 2, (yOut - yIn) / 2, -Math.PI / 2, Math.PI / 2);
    g.lineTo(x0, yOut);
    g.stroke();
    // Which way they go: an arrow at the end of each lane.
    for (const [x, y, d] of [[x0 + 4, yOut, -1], [x1 - 8, yIn, 1]]) {
      g.beginPath();
      g.moveTo(x - d * 9, y - 8);
      g.lineTo(x, y);
      g.lineTo(x - d * 9, y + 8);
      g.stroke();
    }
    // The excavator, where the road turns.
    const xe = x1 + (yOut - yIn) / 2;
    const ye = (yIn + yOut) / 2;
    g.fillStyle = KINDS.excavator.colour;
    roundRect(g, xe + 14, ye - 15, 30, 30, 7);
    g.fill();
    const dot = (t: TruckOps, x: number, y: number) => {
      const full = t.way === 'out';
      g.beginPath();
      g.arc(x, y, R + 3, 0, Math.PI * 2);
      g.fillStyle = '#0a1a22';
      g.fill();
      mark(x, y, R - 1.5, full);
      text(t.id.slice(6), x, y + 9, '700 25px', full ? '#1b1204' : INK, 'center');
    };
    for (const way of ['in', 'out'] as const) {
      // (Side by side where they stand closer than their marks are wide: the one ahead keeps its place.)
      let last = Infinity;
      const lane = o.trucks.filter((t) => t.way === way && t.state !== 'away' && t.state !== 'loading').sort((a, b) => b.along - a.along);
      for (const t of lane) {
        const along = Math.min((x1 - x0) * t.along, last - 2 * R - 5);
        last = along;
        dot(t, way === 'in' ? x0 + Math.max(0, along) : x1 - Math.max(0, along), way === 'in' ? yIn : yOut);
      }
    }
    const loading = o.trucks.find((t) => t.state === 'loading');
    if (loading) dot(loading, xe - 2, ye);
  }
}

/** A number in a spot of its colour, as it is on the hologram: a round one, or longer for more than one digit. */
export function badge(g: CanvasRenderingContext2D, x: number, y: number, r: number, n: string, colour: string): void {
  g.font = `700 ${Math.round(r * 1.32)}px ${UI_FONT}`;
  const w = Math.max(2 * r, g.measureText(n).width + r * 0.9);
  roundRect(g, x - w / 2, y - r, w, 2 * r, r);
  g.fillStyle = colour;
  g.fill();
  g.fillStyle = '#0a141a';
  g.textAlign = 'center';
  g.fillText(n, x, y + r * 0.47);
  g.textAlign = 'left';
}

export function diamond(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, alpha = 1): void {
  g.globalAlpha = alpha;
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
  g.fill();
  g.globalAlpha = 1;
}
