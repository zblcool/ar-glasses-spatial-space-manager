import { Vector3 } from 'three';
import { roundRect, UI_FONT } from '../../ui/canvasKit';
import { timeline } from '../../ui/ReplayPanel';
import type { Mark } from '../mine/assessment';
import { badge } from './Board';
import { TABLE } from './HoloRoom';
import { DISC_R, type HoloTable } from './HoloTable';
import { INK, Pane } from './Pane';

/**
 * The strip of light before the hologram, at the viewer's feet of it: the time of the run played back
 * or the scenario running, with all that happens on it, and what one presses to play, step and stop.
 */

const W = 1400;
const H = 262;
const WIDE = 1.62;
const [X0, X1] = [50, W - 50];
const BAR = 122;
/** How far before the disc's edge it floats (m), and how far under it to the eye (radians). */
const BEFORE = 0.34;
const UNDER = 0.022;
const EVERY = 0.2;

export type Icon = 'play' | 'pause' | 'prev' | 'next' | 'back' | 'on' | 'stop';

export interface StripView {
  /** Its state in a word, at the left. */
  chip: string;
  title: string;
  /** After the title, in its colour. */
  verdict: { text: string; colour: string } | null;
  right: string;
  t: number;
  duration: number;
  marks: Mark[];
  /** Numbered events on the bar, in place of marks. */
  events: Array<{ t: number; n: string; colour: string; past: boolean }>;
  /** A line of words: what just happened, or what comes. */
  said: string;
  buttons: Array<{ id: string; icon: Icon | null; label: string }>;
}

export class Strip extends Pane {
  /** What it shows (null: it is put away). */
  view: (() => StripView) | null = null;
  /** Changed when there is something new to show at once. */
  stamp = 0;
  /** How large it is (1: as on a monitor). */
  size = 1;
  private since = EVERY;
  private drawn = '';
  private round: number | null = null;
  private duration = 0;
  private readonly v = new Vector3();
  private readonly at = new Vector3();

  constructor() {
    super(W, H, WIDE);
  }

  /** Once a frame. `eye`: the viewer (room frame). */
  update(dt: number, table: HoloTable, eye: Vector3): void {
    if (!this.fade(dt, !!this.view && table.on && table.show > 0.92)) {
      this.round = null;
      return;
    }
    // Before the hologram, on the viewer's side, coming round with them; its upper edge just under the disc's as they see it.
    const a = Math.atan2(eye.x - TABLE.x, eye.z - TABLE.z);
    this.round = this.round === null ? a : this.round + Math.atan2(Math.sin(a - this.round), Math.cos(a - this.round)) * (1 - Math.exp(-dt * 3));
    const [s, c] = [Math.sin(this.round), Math.cos(this.round)];
    const near = this.v.set(s * DISC_R, 0, c * DISC_R).applyMatrix4(table.roomFromDisc);
    const far = Math.hypot(eye.x - TABLE.x, eye.z - TABLE.z);
    const edge = Math.hypot(near.x - TABLE.x, near.z - TABLE.z);
    const down = Math.atan2(eye.y - near.y, Math.max(0.3, far - edge)) + UNDER;
    const out = DISC_R + BEFORE;
    const tall = ((WIDE * H) / W) * this.size;
    const y = eye.y - Math.tan(Math.min(1.35, down)) * Math.max(0.3, far - out) - (tall / 2) * Math.cos(down);
    this.at.set(TABLE.x + s * out, y, TABLE.z + c * out);
    this.mesh.position.copy(this.at);
    this.mesh.scale.setScalar(this.size);
    this.mesh.lookAt(eye);

    this.since += dt;
    const lit = `${this.hot}|${this.stamp}`;
    if (!this.view || (this.since < EVERY && lit === this.drawn)) return;
    this.since = 0;
    this.drawn = lit;
    this.areas = [];
    this.card();
    this.draw(this.view());
    this.map.needsUpdate = true;
  }

  private draw(v: StripView): void {
    const g = this.g;
    this.duration = v.duration;
    g.font = `700 25px ${UI_FONT}`;
    const cw = g.measureText(v.chip).width + 34;
    roundRect(g, 32, 22, cw, 46, 23);
    g.fillStyle = 'rgba(65,240,255,0.22)';
    g.fill();
    this.text(v.chip, 49, 54, '700 25px', '#7fe6ff');
    const at = 32 + cw + 20;
    g.font = `600 31px ${UI_FONT}`;
    this.text(v.title, at, 56, '600 31px', INK, 'left', 720);
    if (v.verdict) this.text(v.verdict.text, at + Math.min(720, g.measureText(v.title).width) + 18, 56, '700 29px', v.verdict.colour);
    this.text(v.right, X1, 56, '700 31px', INK, 'right');

    this.areas.push({ id: 'bar', x: X0 - 14, y: BAR - 34, w: X1 - X0 + 28, h: 68 });
    timeline(g, X0, X1, BAR, v.t, v.duration, v.marks);
    let last = -Infinity;
    for (const e of v.events) {
      // (Those that would cover each other stand side by side.)
      const x = Math.max(last + 40, X0 + (e.t / Math.max(1, v.duration)) * (X1 - X0));
      last = x;
      g.globalAlpha = e.past ? 0.55 : 1;
      badge(g, x, BAR, 18, e.n, e.colour);
      g.globalAlpha = 1;
    }

    // What there is to press, from the right; the words in what is left.
    let x = X1 + 14;
    for (const b of [...v.buttons].reverse()) {
      g.font = `600 27px ${UI_FONT}`;
      const words = b.label ? g.measureText(b.label).width : 0;
      const w = Math.max(84, words + (b.icon ? 62 : 0) + (b.label ? 34 : 0));
      x -= w;
      this.area(b.id, x, 172, w - 10, 68, false, 16);
      roundRect(g, x, 172, w - 10, 68, 16);
      g.strokeStyle = 'rgba(127,230,255,0.38)';
      g.lineWidth = 2;
      g.stroke();
      const mid = x + (w - 10) / 2;
      if (b.icon) icon(g, b.icon, b.label ? x + 40 : mid, 206);
      if (b.label) this.text(b.label, b.icon ? x + 70 : mid, 216, '600 27px', INK, b.icon ? 'left' : 'center');
    }
    this.text(v.said, X0 - 10, 216, '500 26px', 'rgba(230,248,255,0.88)', 'left', x - X0 - 14);
  }

  /** The moment (s) at a place on its bar, by the pixel across. */
  moment(x: number): number {
    return Math.max(0, Math.min(1, (x - X0) / (X1 - X0))) * this.duration;
  }

  /** Seconds of the bar to a radian of the pointer's way, as the eye sees it. */
  perRadian(eye: Vector3): number {
    return (this.duration * this.at.distanceTo(eye)) / (WIDE * this.size * ((X1 - X0) / W));
  }
}

/** The signs on the buttons, drawn (a font may lack them). */
function icon(g: CanvasRenderingContext2D, i: Icon, x: number, y: number): void {
  g.fillStyle = g.strokeStyle = INK;
  const tri = (cx: number, d: number, s = 12) => {
    g.beginPath();
    g.moveTo(cx - d * s * 0.8, y - s);
    g.lineTo(cx + d * s * 0.9, y);
    g.lineTo(cx - d * s * 0.8, y + s);
    g.fill();
  };
  const bar = (cx: number, w = 5) => g.fillRect(cx - w / 2, y - 12, w, 24);
  if (i === 'play') tri(x, 1, 15);
  else if (i === 'pause') {
    bar(x - 7, 7);
    bar(x + 7, 7);
  } else if (i === 'prev' || i === 'next') {
    const d = i === 'next' ? 1 : -1;
    tri(x - d * 5, d);
    bar(x + d * 10);
  } else if (i === 'back' || i === 'on') {
    const d = i === 'on' ? 1 : -1;
    tri(x - 9, d, 11);
    tri(x + 9, d, 11);
  } else {
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - 10, y - 10);
    g.lineTo(x + 10, y + 10);
    g.moveTo(x + 10, y - 10);
    g.lineTo(x - 10, y + 10);
    g.stroke();
  }
}
