import { type CanvasTexture, Mesh, MeshBasicMaterial, type PerspectiveCamera, PlaneGeometry, Plane, type Ray, Scene, Vector3 } from 'three';
import { canvasTexture, makeCanvas, roundRect, UI_FONT } from '../../ui/canvasKit';
import type { FleetUnit, PitOps, Trip, TruckOps } from '../mine/traffic';
import { TABLE } from './HoloRoom';
import { type HoloTable, KINDS } from './HoloTable';

/**
 * The war room's board: a pane of light beside the hologram with the pit's work on it, every number
 * counted in the simulation (Traffic.ops). Loads taken out, trucks in line, how busy the excavator
 * is; the haul road as a strip with the trucks on it; a line for each machine, to point at (it is
 * marked on the hologram) and to press (stay with it). It keeps to the viewer's right as they walk round.
 */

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
const MAX_ROWS = 12;
const H = ROWS_AT + ROW * 11 + 26;
/** Drawn again this often (s). */
const EVERY = 0.5;

const INK = '#f2fbff';
const SOFT = 'rgba(206,240,250,0.88)';
const FAINT = 'rgba(170,215,230,0.66)';
const LINE = 'rgba(127,230,255,0.28)';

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

export class Board {
  readonly scene = new Scene();
  /** Wanted at all (T). */
  on = true;
  private readonly canvas = makeCanvas(W, H);
  private readonly map: CanvasTexture;
  private readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private rows: string[] = [];
  private hot: string | null = null;
  private round: number | null = null;
  private high = HIGH;
  /** How large it is (1: as on a monitor). */
  size = 1;
  /** Lower by so much (m), for a view too narrow to have it and the hologram's middle in it at once. */
  lower = 0;
  /** And further aside by so much (m): clear of the hologram and the tags at its edge. */
  aside = 0;
  private since = EVERY;
  private drawn = '';
  private up = 0;
  private readonly plane = new Plane();
  private readonly v = new Vector3();
  private readonly at = new Vector3();
  /** What it shows (for the tests). */
  ops: PitOps | null = null;

  constructor() {
    this.map = canvasTexture(this.canvas[0]);
    this.map.anisotropy = 8;
    this.mesh = new Mesh(new PlaneGeometry(WIDE, (WIDE * H) / W), new MeshBasicMaterial({ map: this.map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, opacity: 0 }));
    this.mesh.visible = false;
    this.scene.add(this.mesh);
  }

  get visible(): boolean {
    return this.mesh.visible;
  }

  /** Once a frame. `eye`: the viewer (room frame). */
  update(dt: number, table: HoloTable, eye: Vector3): void {
    const want = this.on && table.on && table.show > 0.92 ? 1 : 0;
    this.up += Math.sign(want - this.up) * Math.min(Math.abs(want - this.up), dt / 0.35);
    this.mesh.visible = this.up > 0;
    this.mesh.material.opacity = this.up;
    if (!this.up) {
      this.round = null;
      this.hot = null;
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
    const lit = `${this.hot}|${table.followed}`;
    if (this.since < EVERY && lit === this.drawn) return;
    this.since = 0;
    this.drawn = lit;
    this.ops = table.ops();
    if (this.ops) this.draw(this.ops, table);
    this.map.needsUpdate = true;
  }

  private draw(o: PitOps, table: HoloTable): void {
    const [, g] = this.canvas;
    const text = (t: string, x: number, y: number, font: string, colour: string, align: CanvasTextAlign = 'left', max?: number) => {
      g.font = `${font} ${UI_FONT}`;
      g.fillStyle = colour;
      g.textAlign = align;
      g.fillText(t, x, y, max);
    };
    g.clearRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    roundRect(g, 3, 3, W - 6, H - 6, 30);
    g.fillStyle = 'rgba(6,18,26,0.80)';
    g.fill();
    g.strokeStyle = 'rgba(127,230,255,0.45)';
    g.lineWidth = 2;
    g.stroke();

    text('THE PIT, LIVE', PAD, 58, '600 32px', INK);
    text(`running ${lasted(o.time)}`, W - PAD, 58, '400 28px', FAINT, 'right');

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
      text(name, x, 108, '400 27px', SOFT, 'left', wide - 16);
      text(value, x, 172, '600 62px', INK);
      text(more, x, 206, '400 27px', FAINT, 'left', wide - 16);
    }

    this.strip(g, o, text);

    // Every machine.
    g.fillStyle = LINE;
    g.fillRect(PAD, ROWS_AT - 8, W - 2 * PAD, 2);
    this.rows = [];
    const line = (id: string, kind: FleetUnit['kind'], name: string, state: string, dim: boolean) => {
      if (this.rows.length >= MAX_ROWS) return;
      const y = ROWS_AT + this.rows.length * ROW;
      this.rows.push(id);
      const held = table.followed === id;
      if (held || this.hot === id) {
        roundRect(g, PAD - 16, y + 2, W - 2 * PAD + 32, ROW - 4, 12);
        g.fillStyle = held ? 'rgba(127,230,255,0.26)' : 'rgba(127,230,255,0.13)';
        g.fill();
      }
      g.fillStyle = KINDS[kind].colour;
      g.globalAlpha = dim ? 0.45 : 1;
      roundRect(g, PAD, y + 12, 8, ROW - 24, 4);
      g.fill();
      g.globalAlpha = 1;
      text(name, PAD + 24, y + 35, '600 28px', dim ? FAINT : INK);
      text(state, W - PAD, y + 35, '400 28px', dim ? FAINT : SOFT, 'right', 470);
    };
    for (const t of o.trucks) line(t.id, 'truck', t.name, doing(t, o), t.state === 'away');
    for (let i = 0; i < table.unitCount; i++) {
      const u = table.units[i];
      if (/^truck-\d+$/.test(u.id)) continue;
      const state = u.speed > 0.2 ? `${u.state} · ${Math.round(u.speed * 3.6)} km/h` : u.state;
      const loading = u.id === 'excavator' && o.loading ? o.trucks.find((t) => t.id === o.loading!.id) : null;
      line(u.id, u.kind, u.name, loading ? `loading ${loading.name}` : state, /parked/.test(u.state));
    }
  }

  /** The haul road, straightened: the lane in over the lane out, the trucks on it by their numbers. */
  private strip(g: CanvasRenderingContext2D, o: PitOps, text: (t: string, x: number, y: number, font: string, colour: string, align?: CanvasTextAlign) => void): void {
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

  /** Where a ray (room frame) meets the pane, and the machine whose line it is on. */
  pick(ray: Ray): { at: Vector3; id: string | null } | null {
    if (!this.mesh.visible) return null;
    this.plane.setFromNormalAndCoplanarPoint(this.v.set(Math.sin(this.mesh.rotation.y), 0, Math.cos(this.mesh.rotation.y)), this.at);
    const p = ray.intersectPlane(this.plane, new Vector3());
    if (!p) return null;
    const on = this.mesh.worldToLocal(this.v.copy(p));
    const x = (on.x / WIDE + 0.5) * W;
    const y = (0.5 - on.y / ((WIDE * H) / W)) * H;
    if (x < 0 || x > W || y < 0 || y > H) return null;
    const i = Math.floor((y - ROWS_AT) / ROW);
    return { at: p, id: this.rows[i] ?? null };
  }

  hover(id: string | null): void {
    this.hot = id;
  }

  render(renderer: { autoClear: boolean; render(s: Scene, c: PerspectiveCamera): void }, cam: PerspectiveCamera): void {
    if (!this.mesh.visible) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, cam);
    renderer.autoClear = auto;
  }
}
