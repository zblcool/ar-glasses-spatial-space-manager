import { CanvasTexture, DoubleSide, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { GRADE, GRADE_LAMPS } from './grade';

/**
 * The excavator's cab monitor (block E4), as the class's machines have one in the right front corner: pages
 * the operator steps through (Y, or A on a pad; ⇧Y back), a header with the pages and the hour meter, and a
 * row of warning lamps along the bottom on every page.
 *
 *  - HOME: the rear and right cameras (as the class's monitors show them by default), the engine's speed,
 *    the work mode, the travel speed, auto-idle, the lock lever, fuel, coolant and hydraulic oil gauges, what
 *    it burns now;
 *  - LOAD: the payload scale (block E3): the bucket, the truck's total against its target, passes, what is
 *    still to go, the last pass, the zero;
 *  - CAMERA: the two cameras large;
 *  - DATA: each cylinder's head and rod pressure against the relief, the pumps', each link's angle, the
 *    swing, the upper's pitch and roll, the teeth's height, where the load is on the load chart;
 *  - GRADE: the 2D grade guidance (block E7, grade.ts): the bucket from the side over the target line, how far
 *    the teeth are above it (CUT) or below it (OVER), the target's kind, depth and slope, the light bar.
 *
 * It is drawn into a canvas (`draw`), a few times a second and only while it can be seen (MineScene); every
 * text it draws is kept in `texts`, so the tests can read the screen.
 */

export type MonitorPage = 'home' | 'load' | 'camera' | 'data' | 'grade';
export const MONITOR_PAGES: MonitorPage[] = ['home', 'load', 'camera', 'data', 'grade'];
export const PAGE_TITLE: Record<MonitorPage, string> = { home: 'HOME', load: 'LOAD', camera: 'CAMERA', data: 'DATA', grade: 'GRADE' };

export type LampLevel = 'red' | 'amber' | 'info';
export interface Lamp {
  id: 'coolant' | 'hydoil' | 'fuel' | 'lock' | 'overload' | 'tipping' | 'weigh' | 'hydfault' | 'nofuel';
  label: string;
  level: LampLevel;
}

export interface MonitorData {
  engine: 'off' | 'cranking' | 'running';
  rpm: number;
  mode: string;
  range: 'lo' | 'hi';
  autoIdle: boolean;
  idling: boolean;
  locked: boolean;
  travel: boolean;
  fuel: number;
  fuelRate: number;
  coolant: number;
  oilT: number;
  hours: number;
  /** Payload scale. */
  scale: {
    status: string;
    bucket: number;
    live: number;
    pending: boolean;
    total: number;
    target: number;
    passes: number;
    unweighed: number;
    remaining: number;
    lastPass: number | null;
    mean: number;
    zeroed: boolean;
  };
  /** Cylinders (bar): head, rod; the pumps' (bar); the relief. */
  cyl: Record<'boom' | 'stick' | 'bucket', { head: number; rod: number }>;
  pump: { a: number; b: number };
  relief: number;
  /** Sensors (deg, m). */
  sens: { boom: number; stick: number; bucket: number; swing: number; pitch: number; roll: number; tooth: number };
  /** The load chart where the bucket is (t, m): in the bucket, rated, radius; the balance's margin (m). */
  chart: { load: number; rated: number; radius: number; margin: number; by: string };
  /** Warnings already judged by the mine (over the chart, near tipping, a hydraulic fault). */
  over: boolean;
  tip: boolean;
  hydFault: boolean;
  outOfFuel: boolean;
  /**
   * The 2D grade guidance (block E7): a target set, its kind (as shown), depth (m) and slope (%); moved since the
   * bench; the error shown (m, + above the target; null: dark) and what it reads all the same; the lamp lit (-1
   * none); the tone on; the teeth's reach (m); the bucket's side and the stick down to its pin, about the teeth
   * (m: out, up).
   */
  grade: {
    set: boolean;
    kind: string;
    depth: number;
    slope: number;
    moved: boolean;
    err: number | null;
    raw: number | null;
    lamp: number;
    tone: boolean;
    reach: number;
    outline: Array<[number, number]>;
    stick: [[number, number], [number, number]];
  };
}

/** Thresholds the lamps light at. */
export const LAMP_AT = { coolant: 102, lowFuel: 0.1 } as const;

/** The lamps lit for this state, the worst first. */
export function monitorLamps(d: MonitorData, oilHot: boolean): Lamp[] {
  const out: Lamp[] = [];
  if (d.tip) out.push({ id: 'tipping', label: 'TIPPING', level: 'red' });
  if (d.coolant >= LAMP_AT.coolant) out.push({ id: 'coolant', label: 'COOLANT', level: 'red' });
  if (d.over) out.push({ id: 'overload', label: 'OVERLOAD', level: 'red' });
  if (d.hydFault) out.push({ id: 'hydfault', label: 'HYD FAULT', level: 'red' });
  if (d.outOfFuel && d.fuel <= 0) out.push({ id: 'nofuel', label: 'NO FUEL', level: 'red' });
  else if (d.fuel < LAMP_AT.lowFuel) out.push({ id: 'fuel', label: 'FUEL LOW', level: 'amber' });
  if (oilHot) out.push({ id: 'hydoil', label: 'HYD OIL', level: 'amber' });
  if (d.scale.status === 'void') out.push({ id: 'weigh', label: 'NOT WEIGHED', level: 'amber' });
  if (d.locked && d.engine !== 'off') out.push({ id: 'lock', label: 'LOCK', level: 'info' });
  return out;
}

const W = 608;
const H = 384;
const HEAD = 44;
const FOOT = 40;
/** Where the camera pictures go on the pages that show them: the middle of their region on the canvas (px) and its width (px). */
export const CAM_REGION: Partial<Record<MonitorPage, { cx: number; cy: number; w: number }>> = {
  home: { cx: 200, cy: 172, w: 384 },
  camera: { cx: W / 2, cy: HEAD + (H - HEAD - FOOT) / 2 - 6, w: 452 },
};
export const MONITOR_PX = { w: W, h: H } as const;

const LAMP_COLOUR: Record<LampLevel, [string, string]> = { red: ['#ff4030', '#2a0806'], amber: ['#ffb21a', '#2a1c04'], info: ['#7fd4ff', '#0c2230'] };

export class ExMonitor {
  readonly material: MeshStandardMaterial;
  readonly mesh: Mesh;
  page: MonitorPage = 'home';
  /** Every text drawn last time (for the tests), and the lamps lit. */
  texts: string[] = [];
  lamps: Lamp[] = [];
  /** Draws so far. */
  draws = 0;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private rpmShown = 0;

  constructor(w: number, h: number) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.material = new MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: this.tex, emissiveIntensity: 1.05, roughness: 0.25, metalness: 0, side: DoubleSide });
    // Backlit: dimmed at night, as the other screens are (MineScene).
    this.material.userData.backlit = 'screen';
    this.mesh = new Mesh(new PlaneGeometry(w, h), this.material);
    this.mesh.name = 'excavator30-monitor';
  }

  /** The next page (+1) or the one before (-1). */
  turn(step: 1 | -1): MonitorPage {
    const i = MONITOR_PAGES.indexOf(this.page);
    this.page = MONITOR_PAGES[(i + step + MONITOR_PAGES.length) % MONITOR_PAGES.length];
    return this.page;
  }

  private text(s: string, x: number, y: number, px: number, colour: string, align: CanvasTextAlign = 'left', weight = 600): void {
    const g = this.g;
    g.font = `${weight} ${px}px system-ui, sans-serif`;
    g.fillStyle = colour;
    g.textAlign = align;
    g.fillText(s, x, y);
    this.texts.push(s);
  }

  private bar(x: number, y: number, w: number, h: number, v: number, colour: string, marks: number[] = []): void {
    const g = this.g;
    g.fillStyle = '#1c3240';
    g.fillRect(x, y, w, h);
    g.fillStyle = colour;
    g.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h);
    g.fillStyle = '#e8f2f8';
    for (const m of marks) g.fillRect(x + w * m - 1, y - 2, 2, h + 4);
  }

  draw(d: MonitorData, oilHot: boolean): void {
    const g = this.g;
    this.texts = [];
    this.draws++;
    this.lamps = monitorLamps(d, oilHot);
    const on = d.engine !== 'off';
    this.rpmShown += (d.rpm - this.rpmShown) * 0.5;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0c1822');
    bg.addColorStop(1, '#04080c');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.textBaseline = 'middle';
    // The header: the pages (this one lit), the hour meter.
    g.fillStyle = '#132a38';
    g.fillRect(0, 0, W, HEAD);
    let x = 8;
    for (const p of MONITOR_PAGES) {
      const t = PAGE_TITLE[p];
      const w = 18 + t.length * 13;
      if (p === this.page) {
        g.fillStyle = '#2e6f92';
        g.fillRect(x, 6, w, HEAD - 12);
      }
      this.text(t, x + w / 2, HEAD / 2 + 1, 18, p === this.page ? '#ffffff' : '#7a98a8', 'center', p === this.page ? 700 : 600);
      x += w + 6;
    }
    this.text(`${d.hours.toFixed(1)} h`, W - 12, HEAD / 2 + 1, 18, '#c8d8e0', 'right');
    if (!on) {
      // Ignition off: the screen shows only its frame.
      this.text('ENGINE OFF', W / 2, H / 2, 30, '#5a7888', 'center');
    } else if (this.page === 'home') this.home(d);
    else if (this.page === 'load') this.load(d);
    else if (this.page === 'camera') this.camera();
    else if (this.page === 'grade') this.grade(d);
    else this.data(d);
    // The lamps.
    g.fillStyle = '#0a141c';
    g.fillRect(0, H - FOOT, W, FOOT);
    x = 8;
    for (const l of this.lamps) {
      const [fg, back] = LAMP_COLOUR[l.level];
      g.font = '700 16px system-ui, sans-serif';
      const w = g.measureText(l.label).width + 22;
      g.fillStyle = back;
      g.fillRect(x, H - FOOT + 6, w, FOOT - 12);
      g.strokeStyle = fg;
      g.lineWidth = 2;
      g.strokeRect(x + 1, H - FOOT + 7, w - 2, FOOT - 14);
      this.text(l.label, x + w / 2, H - FOOT / 2, 16, fg, 'center', 700);
      x += w + 8;
    }
    this.tex.needsUpdate = true;
  }

  private home(d: MonitorData): void {
    const g = this.g;
    const cam = CAM_REGION.home!;
    // Under the pictures (they are drawn over this): their names.
    const ch = cam.w / (W / H);
    g.fillStyle = '#000000';
    g.fillRect(cam.cx - cam.w / 2, cam.cy - ch / 2, cam.w, ch);
    this.text('REAR', cam.cx - cam.w / 4, cam.cy + ch / 2 + 14, 15, '#9fb7c4', 'center');
    this.text('RIGHT', cam.cx + cam.w / 4, cam.cy + ch / 2 + 14, 15, '#9fb7c4', 'center');
    const X = 410;
    const R = W - 12;
    this.text(String(Math.round(this.rpmShown / 10) * 10), R - 50, HEAD + 34, 40, '#ffffff', 'right', 700);
    this.text('rpm', R, HEAD + 40, 16, '#9fb7c4', 'right');
    // Mode, travel speed, auto-idle.
    const badge = (s: string, bx: number, lit: boolean, colour = '#7fd4ff') => {
      g.fillStyle = lit ? '#163848' : '#0e1c24';
      g.fillRect(bx, HEAD + 66, 58, 30);
      this.text(s, bx + 29, HEAD + 82, 17, lit ? colour : '#4c6878', 'center', 700);
    };
    badge(d.mode, X, true, '#ffffff');
    badge(d.range === 'hi' ? 'HI' : 'LO', X + 64, d.travel, '#ffd36a');
    badge('AI', X + 128, d.autoIdle, d.idling ? '#7be0a0' : '#7fd4ff');
    if (d.locked) this.text('LEVER LOCKED', X, HEAD + 116, 16, '#ffb21a');
    else this.text(d.travel ? 'TRAVEL' : 'DIG', X, HEAD + 116, 16, '#9fb7c4');
    // Fuel, coolant, hydraulic oil.
    const gauges: Array<[string, number, string, string]> = [
      ['FUEL', d.fuel, d.fuel < LAMP_AT.lowFuel ? '#ffb21a' : '#3ddc84', `${Math.round(d.fuel * 100)}%`],
      ['COOLANT', (d.coolant - 40) / 80, d.coolant >= LAMP_AT.coolant ? '#ff4030' : '#7fd4ff', `${Math.round(d.coolant)}°C`],
      ['HYD OIL', (d.oilT - 20) / 80, d.oilT >= 90 ? '#ffb21a' : '#7fd4ff', `${Math.round(d.oilT)}°C`],
    ];
    gauges.forEach(([label, v, colour, val], i) => {
      const y = HEAD + 144 + i * 46;
      this.text(label, X, y, 15, '#9fb7c4');
      this.text(val, R, y, 16, '#ffffff', 'right');
      this.bar(X, y + 12, R - X, 10, v, colour);
    });
    this.text(`${d.fuelRate.toFixed(1)} L/h`, R, H - FOOT - 14, 15, '#9fb7c4', 'right');
  }

  private camera(): void {
    const g = this.g;
    const cam = CAM_REGION.camera!;
    const ch = cam.w / (W / H);
    g.fillStyle = '#000000';
    g.fillRect(cam.cx - cam.w / 2, cam.cy - ch / 2, cam.w, ch);
    this.text('REAR', cam.cx - cam.w / 4, cam.cy + ch / 2 + 12, 15, '#9fb7c4', 'center');
    this.text('RIGHT', cam.cx + cam.w / 4, cam.cy + ch / 2 + 12, 15, '#9fb7c4', 'center');
  }

  private load(d: MonitorData): void {
    const s = d.scale;
    const L = 20;
    const M = W / 2 + 10;
    const R = W - 16;
    // The bucket.
    this.text('BUCKET', L, HEAD + 26, 17, '#9fb7c4');
    if (s.status === 'weighing') this.text(`${Math.max(0, s.live).toFixed(2)} t`, L, HEAD + 84, 54, '#9fe8ff', 'left', 700);
    else if (s.status === 'void') this.text('NOT WEIGHED', L, HEAD + 84, 34, '#ffb21a', 'left', 700);
    else this.text(s.pending ? `${s.bucket.toFixed(2)} t` : '— t', L, HEAD + 84, 54, '#ffffff', 'left', 700);
    this.text(s.status === 'weighing' ? 'weighing…' : s.status === 'void' ? 'lift steadily to weigh' : s.pending ? 'weighed' : 'lift steadily to weigh', L, HEAD + 126, 16, '#9fb7c4');
    this.text(s.zeroed ? 'ZEROED' : 'NOT ZEROED  ( , with the bucket empty)', L, HEAD + 156, 15, s.zeroed ? '#7be0a0' : '#ffb21a');
    // The truck.
    this.text('TRUCK', M, HEAD + 26, 17, '#9fb7c4');
    this.text(`${s.total.toFixed(1)} t`, M, HEAD + 72, 40, '#ffffff', 'left', 700);
    this.text(`of ${s.target} t`, R, HEAD + 78, 18, '#9fb7c4', 'right');
    const over = s.remaining < -0.05;
    this.bar(M, HEAD + 100, R - M, 16, s.total / Math.max(1, s.target), over ? '#ff4030' : s.remaining <= 0.05 ? '#7be0a0' : '#41f0ff', [1 - 0.0001]);
    this.text(`PASSES ${s.passes}${s.unweighed ? `  +${s.unweighed} unweighed` : ''}`, M, HEAD + 140, 16, s.unweighed ? '#ffb21a' : '#c8d8e0');
    this.text(s.remaining > 0.05 ? `TO GO ${s.remaining.toFixed(1)} t` : over ? `OVER ${(-s.remaining).toFixed(1)} t` : 'AT TARGET', M, HEAD + 168, 18, over ? '#ff4030' : '#ffffff', 'left', 700);
    if (s.lastPass !== null) this.text(`LAST PASS ${s.lastPass.toFixed(1)} t  (${Math.round((100 * s.lastPass) / Math.max(0.1, s.mean))}% of a bucket)`, M, HEAD + 198, 16, '#41f0ff');
    // A row of the passes' mean.
    this.text(s.passes ? `mean bucket ${s.mean.toFixed(2)} t` : '', L, HEAD + 198, 15, '#9fb7c4');
    this.text('. next truck', R, H - FOOT - 14, 14, '#5a7888', 'right');
  }

  private grade(d: MonitorData): void {
    const G = d.grade;
    const g = this.g;
    // The side view, on the left: the bucket over the target line.
    const VX = 10;
    const VY = HEAD + 8;
    const VW = 376;
    const VH = H - HEAD - FOOT - 34;
    g.fillStyle = '#081218';
    g.fillRect(VX, VY, VW, VH);
    if (!G.set) {
      this.text('NO TARGET', VX + VW / 2, VY + VH / 2 - 16, 26, '#5a7888', 'center', 700);
      this.text('rest the teeth on a benchmark, then X', VX + VW / 2, VY + VH / 2 + 16, 15, '#7a98a8', 'center');
    } else {
      const err = G.err ?? G.raw ?? 0;
      // Scaled so the teeth and the target are both in it; the teeth a little right of the middle.
      const span = Math.max(2.6, Math.abs(err) * 1.5 + 1.8);
      const k = VH / span;
      const cx = VX + VW * 0.58;
      const cy = VY + VH / 2 - (err * k) / 2;
      const s = G.kind === 'FLAT' ? 0 : G.slope / 100;
      const px = (r: number) => cx + r * k;
      const py = (y: number) => cy - y * k;
      const lineY = (r: number) => -err + s * r;
      g.save();
      g.beginPath();
      g.rect(VX, VY, VW, VH);
      g.clip();
      const r0 = (VX - cx) / k;
      const r1 = (VX + VW - cx) / k;
      // Below the target: the ground as it is to be left.
      g.fillStyle = '#2c2216';
      g.beginPath();
      g.moveTo(px(r0), py(lineY(r0)));
      g.lineTo(px(r1), py(lineY(r1)));
      g.lineTo(VX + VW, VY + VH);
      g.lineTo(VX, VY + VH);
      g.closePath();
      g.fill();
      // The tolerance band and the line.
      const tol = GRADE.tol;
      g.fillStyle = 'rgba(61, 220, 132, 0.22)';
      g.beginPath();
      g.moveTo(px(r0), py(lineY(r0) + tol));
      g.lineTo(px(r1), py(lineY(r1) + tol));
      g.lineTo(px(r1), py(lineY(r1) - tol));
      g.lineTo(px(r0), py(lineY(r0) - tol));
      g.closePath();
      g.fill();
      g.strokeStyle = G.err !== null && Math.abs(err) <= tol ? '#3ddc84' : '#e8f2f8';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(px(r0), py(lineY(r0)));
      g.lineTo(px(r1), py(lineY(r1)));
      g.stroke();
      // The stick down to the bucket's pin, the bucket's side.
      g.strokeStyle = '#d9a417';
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(px(G.stick[0][0]), py(G.stick[0][1]));
      g.lineTo(px(G.stick[1][0]), py(G.stick[1][1]));
      g.stroke();
      if (G.outline.length) {
        g.fillStyle = '#5c666c';
        g.strokeStyle = '#c8d4da';
        g.lineWidth = 2;
        g.beginPath();
        G.outline.forEach(([r, y], i) => (i ? g.lineTo(px(r), py(y)) : g.moveTo(px(r), py(y))));
        g.closePath();
        g.fill();
        g.stroke();
      }
      // The teeth, and from them to the target.
      if (G.err !== null) {
        g.strokeStyle = err > tol ? '#ffb21a' : err < -tol ? '#ff4030' : '#3ddc84';
        g.lineWidth = 2;
        g.setLineDash([6, 4]);
        g.beginPath();
        g.moveTo(px(0), py(0));
        g.lineTo(px(0), py(-err));
        g.stroke();
        g.setLineDash([]);
      }
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(px(0), py(0), 4, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // The reading, on the right.
    const X = 398;
    this.text(G.set ? G.kind : 'GRADE', X, HEAD + 22, 18, '#ffffff', 'left', 700);
    if (G.set && G.err === null) {
      this.text(G.moved ? 'MOVED' : '— —', X, HEAD + 70, 34, G.moved ? '#ffb21a' : '#5a7888', 'left', 700);
      this.text(G.moved ? 'touch the benchmark again' : '', X, HEAD + 100, 14, '#ffb21a');
    } else if (G.set && G.err !== null) {
      const e = G.err;
      const tol = GRADE.tol;
      if (Math.abs(e) <= tol) this.text('ON GRADE', X, HEAD + 70, 30, '#3ddc84', 'left', 700);
      else if (e > 0) this.text(`CUT ${e.toFixed(2)}`, X, HEAD + 70, 32, '#ffb21a', 'left', 700);
      else this.text(`OVER ${(-e).toFixed(2)}`, X, HEAD + 70, 32, '#ff4030', 'left', 700);
      this.text(Math.abs(e) <= tol ? `within ±${tol.toFixed(2)} m` : e > 0 ? 'm still to dig' : 'm dug too deep', X, HEAD + 100, 14, '#9fb7c4');
    }
    if (G.set) {
      this.text(`DEPTH ${G.depth.toFixed(2)} m`, X, HEAD + 136, 16, '#c8d8e0');
      this.text('below the benchmark', X, HEAD + 156, 13, '#7a98a8');
      this.text(G.kind === 'FLAT' ? 'SLOPE —' : `SLOPE ${G.slope >= 0 ? '+' : ''}${G.slope.toFixed(1)} %`, X, HEAD + 184, 16, '#c8d8e0');
      this.text(`REACH ${G.reach.toFixed(1)} m`, X, HEAD + 210, 16, '#c8d8e0');
      this.text(G.tone ? 'TONE ON' : 'TONE OFF', X, HEAD + 236, 14, G.tone ? '#7fd4ff' : '#5a7888');
    }
    // The light bar, at the right edge: the same as the one on the post.
    const LX = W - 38;
    const LH = 30;
    const LY = HEAD + 12;
    for (let i = 0; i < GRADE_LAMPS.length; i++) {
      const lit = i === G.lamp;
      g.fillStyle = lit ? GRADE_LAMPS[i] : '#16242c';
      g.fillRect(LX, LY + i * (LH + 6), 26, LH);
    }
    this.text("X bench · [ ] depth · ⇧[ ] slope · ' type", VX, H - FOOT - 14, 13, '#5a7888');
  }

  private data(d: MonitorData): void {
    const L = 16;
    const C1 = 116;
    const BW = 150;
    this.text('CYLINDERS (bar)', L, HEAD + 22, 15, '#9fb7c4');
    this.text('HEAD', C1 + BW / 2, HEAD + 22, 13, '#7a98a8', 'center');
    this.text('ROD', C1 + BW + 14 + BW / 2, HEAD + 22, 13, '#7a98a8', 'center');
    const rows: Array<[string, number, number]> = [
      ['BOOM', d.cyl.boom.head, d.cyl.boom.rod],
      ['STICK', d.cyl.stick.head, d.cyl.stick.rod],
      ['BUCKET', d.cyl.bucket.head, d.cyl.bucket.rod],
      ['PUMP A/B', d.pump.a, d.pump.b],
    ];
    rows.forEach(([label, a, b], i) => {
      const y = HEAD + 50 + i * 40;
      this.text(label, L, y, 15, '#c8d8e0');
      for (const [k, v] of [a, b].entries()) {
        const bx = C1 + k * (BW + 14);
        const col = v >= d.relief * 0.97 ? '#ff4030' : v > 250 ? '#ffb21a' : '#7fd4ff';
        this.bar(bx, y - 7, BW, 14, v / d.relief, col);
        this.text(String(Math.round(v)), bx + BW - 4, y - 16, 13, '#ffffff', 'right');
      }
    });
    // Angles, the teeth, the chart.
    const X = 452;
    const R = W - 14;
    const deg = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}°`;
    const angles: Array<[string, string]> = [
      ['BOOM', deg(d.sens.boom)],
      ['STICK', deg(d.sens.stick)],
      ['BUCKET', deg(d.sens.bucket)],
      ['SWING', deg(d.sens.swing)],
      ['PITCH', deg(d.sens.pitch)],
      ['ROLL', deg(d.sens.roll)],
      ['TEETH', `${d.sens.tooth >= 0 ? '+' : ''}${d.sens.tooth.toFixed(2)} m`],
    ];
    angles.forEach(([label, v], i) => {
      const y = HEAD + 22 + i * 27;
      this.text(label, X, y, 14, '#9fb7c4');
      this.text(v, R, y, 15, '#ffffff', 'right');
    });
    const c = d.chart;
    const y = HEAD + 220;
    const share = c.rated > 0 ? c.load / c.rated : 0;
    this.text('LOAD CHART', L, y, 15, '#9fb7c4');
    this.text(`${c.load.toFixed(1)} t at ${c.radius.toFixed(1)} m · rated ${c.rated.toFixed(1)} t (${c.by})`, L, y + 26, 15, share > 1 ? '#ff4030' : '#ffffff');
    // (The bar runs to 120 % of the rated load; the mark is the rated load.)
    this.bar(L, y + 44, 410, 12, share / 1.2, share > 1 ? '#ff4030' : share > 0.8 ? '#ffb21a' : '#7be0a0', [1 / 1.2]);
    this.text(`balance ${c.margin.toFixed(2)} m in`, R, y + 26, 15, c.margin < 0.12 ? '#ff4030' : '#c8d8e0', 'right');
  }
}
