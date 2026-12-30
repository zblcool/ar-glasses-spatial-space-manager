import { Box3, type BufferAttribute, Matrix4, type Object3D, Vector3 } from 'three';
import type { Part } from './Exploder';

/** The 26 ways of a cube's faces, edges and corners, from straight up down: the furthest point of each piece that way is kept. */
const WAYS: Vector3[] = [];
for (const y of [1, 0, -1]) for (const x of [0, 1, -1]) for (const z of [0, 1, -1]) if (x || y || z) WAYS.push(new Vector3(x, y, z).normalize());
/** More vertices than this in all are sampled. */
const MAX_VERTICES = 500_000;

/**
 * How much room a model takes, however far it has come apart and whichever way it leans: worked out
 * from each piece's outermost points, so it can be asked every frame. Exact straight down as it stands,
 * so the model stands on its plate and not over or in it.
 */
export class Extent {
  /** The pieces' outermost points, together, and how each piece moves when it comes apart (all in the space of the model's holder). */
  private readonly pts: Float32Array;
  private readonly move: Float32Array;
  private readonly tmp = new Vector3();

  /** `place(k)` puts the pieces as they are at k (0: together, 1: apart). `holder`: what the model hangs in. */
  constructor(parts: Part[], holder: Object3D, place: (k: number) => void) {
    this.pts = new Float32Array(parts.length * WAYS.length * 3);
    this.move = new Float32Array(parts.length * 3);
    const total = parts.reduce((n, p) => n + p.obj.geometry.attributes.position.count, 0);
    const step = Math.max(1, Math.ceil(total / MAX_VERTICES));
    const inv = new Matrix4();
    const at: Matrix4[] = [];
    const look = (k: number) => {
      place(k);
      holder.updateWorldMatrix(true, true);
      inv.copy(holder.matrixWorld).invert();
    };
    look(1);
    for (const p of parts) at.push(new Matrix4().multiplyMatrices(inv, p.obj.matrixWorld));
    look(0);
    const m = new Matrix4();
    const v = new Vector3();
    const best = new Float32Array(WAYS.length);
    parts.forEach((p, i) => {
      m.multiplyMatrices(inv, p.obj.matrixWorld);
      this.move.set([at[i].elements[12] - m.elements[12], at[i].elements[13] - m.elements[13], at[i].elements[14] - m.elements[14]], i * 3);
      best.fill(-Infinity);
      const pos = p.obj.geometry.attributes.position as BufferAttribute;
      const index = p.obj.geometry.index;
      const n = index ? index.count : pos.count;
      const o = i * WAYS.length * 3;
      for (let j = 0; j < n; j += step) {
        v.fromBufferAttribute(pos, index ? index.getX(j) : j).applyMatrix4(m);
        for (let w = 0; w < WAYS.length; w++) {
          const d = v.x * WAYS[w].x + v.y * WAYS[w].y + v.z * WAYS[w].z;
          if (d > best[w]) {
            best[w] = d;
            this.pts.set([v.x, v.y, v.z], o + w * 3);
          }
        }
      }
    });
  }

  /** The box round it at k. */
  box(k: number, out: Box3): Box3 {
    out.makeEmpty();
    this.each(k, (v) => void out.expandByPoint(v));
    return out;
  }

  /** Turned by `m` about `c`: how far down and up it reaches, and how far out from the upright through `c`. */
  reach(k: number, c: Vector3, m: Matrix4): { low: number; high: number; out: number } {
    let [low, high, out] = [Infinity, -Infinity, 0];
    this.each(k, (v) => {
      v.sub(c).applyMatrix4(m);
      low = Math.min(low, v.y);
      high = Math.max(high, v.y);
      out = Math.max(out, v.x * v.x + v.z * v.z);
    });
    return Number.isFinite(low) ? { low, high, out: Math.sqrt(out) } : { low: 0, high: 0, out: 0 };
  }

  /** One of a piece's outermost points (the first is its top) when it is apart by k. */
  point(piece: number, way: number, k: number, out: Vector3): Vector3 {
    const o = (piece * WAYS.length + way) * 3;
    const m = piece * 3;
    return out.set(this.pts[o] + this.move[m] * k, this.pts[o + 1] + this.move[m + 1] * k, this.pts[o + 2] + this.move[m + 2] * k);
  }
  readonly ways = WAYS.length;

  private each(k: number, see: (v: Vector3) => void): void {
    const v = this.tmp;
    const one = WAYS.length;
    for (let i = 0; i < this.move.length / 3; i++) {
      const [x, y, z] = [this.move[i * 3] * k, this.move[i * 3 + 1] * k, this.move[i * 3 + 2] * k];
      for (let w = 0; w < one; w++) {
        const o = (i * one + w) * 3;
        see(v.set(this.pts[o] + x, this.pts[o + 1] + y, this.pts[o + 2] + z));
      }
    }
  }
}
