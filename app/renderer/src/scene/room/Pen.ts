import type { Ray, Vector3 } from 'three';
import { type GroundLayer, type GroundLine, GroundLines } from './GroundLines';
import type { HoloTable } from './HoloTable';

/**
 * Drawing on the hologram's ground, to explain something: a line of light where the pointer goes, with
 * an arrow's head at its end (not where it closes on itself: a ring round something). It lies on the
 * mine's ground, so it stays where it was drawn as the hologram turns and is brought closer.
 */

const COLOUR = '#ff7ae0';
const MAX = 3000;
const STROKES = 24;
/** A point at least so far from the last (m of the room). */
const STEP = 0.008;
/** Shorter than this (m of the room) it is a slip of the hand. */
const LEAST = 0.03;

export class Pen {
  /** The pointer draws. */
  on = false;
  private readonly lines: GroundLines;
  /** Each stroke's points (mine frame), and its arrow's head. */
  private readonly strokes: Array<{ pts: number[]; head: number[] | null }> = [];
  private drawing: number[] | null = null;
  private readonly last = { x: 0, z: 0 };

  constructor(layer: GroundLayer) {
    this.lines = new GroundLines(layer, MAX);
  }

  get count(): number {
    return this.strokes.length + (this.drawing ? 1 : 0);
  }

  update(dt: number, show: boolean): void {
    this.lines.fade(dt, show && this.count > 0);
  }

  /** Draw on to where the ray (room frame) meets the ground. */
  draw(table: HoloTable, ray: Ray): void {
    const p = table.hit(ray);
    if (!p) return;
    if (this.drawing && Math.hypot(p.x - this.last.x, p.z - this.last.z) < STEP) return;
    this.last.x = p.x;
    this.last.z = p.z;
    this.add(table.toMine(p));
  }

  private add(at: Vector3): void {
    if (!this.drawing) {
      while (this.strokes.length >= STROKES) this.strokes.shift();
      this.drawing = [];
    }
    this.drawing.push(at.x, at.y, at.z);
    this.lay();
  }

  /** The pointer is let go: the line is done. */
  lift(scale: number): void {
    const pts = this.drawing;
    if (!pts) return;
    this.drawing = null;
    const n = pts.length / 3;
    let long = 0;
    for (let i = 1; i < n; i++) long += Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 2] - pts[i * 3 - 1]);
    if (long > LEAST * scale) {
      const [ex, ey, ez] = pts.slice(-3);
      const closed = Math.hypot(ex - pts[0], ez - pts[2]) < 0.25 * long;
      let head: number[] | null = null;
      if (!closed) {
        // Which way it goes at its end: from a point a little back along it.
        const back = 0.05 * scale;
        let i = n - 2;
        while (i > 0 && Math.hypot(ex - pts[i * 3], ez - pts[i * 3 + 2]) < back) i--;
        const a = Math.atan2(ex - pts[i * 3], ez - pts[i * 3 + 2]);
        const size = Math.min(0.045 * scale, long * 0.4);
        const side = (s: number) => [ex - Math.sin(a + s * 0.55) * size, ey, ez - Math.cos(a + s * 0.55) * size];
        head = [...side(-1), ex, ey, ez, ...side(1)];
      }
      this.strokes.push({ pts, head });
    }
    this.lay();
  }

  /** Take the last line out; was there one? */
  undo(): boolean {
    const was = this.strokes.pop();
    this.lay();
    return !!was;
  }

  wipe(): void {
    this.strokes.length = 0;
    this.drawing = null;
    this.lay();
  }

  private lay(): void {
    const line = (pts: number[]): GroundLine => ({ pts, n: pts.length / 3, colour: COLOUR, wide: 0.05, thin: 0.0028 });
    const out: GroundLine[] = [];
    // (The newest first: if they are too many, the oldest go.)
    if (this.drawing) out.push(line(this.drawing));
    for (const s of [...this.strokes].reverse()) {
      out.push(line(s.pts));
      if (s.head) out.push(line(s.head));
    }
    this.lines.set(out);
  }
}
