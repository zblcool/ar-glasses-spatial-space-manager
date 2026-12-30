import type { HoloTable } from './HoloTable';
import { KINDS } from './HoloTable';
import { type GroundLayer, GroundLines } from './GroundLines';

/** The road a machine has before it, laid over the hologram's ground, with arrows running the way it goes. */

const MAX = 420;
/** Written again this often (s): the machine moves on. */
const EVERY = 0.1;

export class RouteLine {
  private readonly pts = new Float32Array(MAX * 3);
  private readonly lines: GroundLines;
  private since = EVERY;
  private of: string | null = null;

  constructor(layer: GroundLayer) {
    this.lines = new GroundLines(layer, MAX);
  }

  /** Points of the road shown (for the tests). */
  get count(): number {
    return this.lines.count;
  }

  /** Once a frame: the road of the machine `id` (null: none). */
  update(dt: number, table: HoloTable, id: string | null): void {
    const l = this.lines;
    this.since += dt;
    if (id && (id !== this.of || this.since >= EVERY)) {
      if (id !== this.of) l.show.value = 0;
      this.of = id;
      this.since = 0;
      const unit = table.unit(id);
      l.set([{ pts: this.pts, n: table.way(id, this.pts), colour: KINDS[unit?.kind ?? 'truck'].colour, wide: 1.5, thin: 0.0034, arrows: 1 }]);
    } else if (!id && this.of && l.show.value < 0.02) {
      this.of = null;
      l.set([]);
    }
    l.fade(dt, table.show > 0.95 && !!id);
  }
}
