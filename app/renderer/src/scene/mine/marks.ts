import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshStandardMaterial, type Texture } from 'three';
import { trackMarkTexture } from './textures';

/** Segments kept per track (older ones are reused). */
const MAX = 1500;
const WIDTH = 0.71;
/** A new segment every this far. */
const STEP = 0.3;
/** Metres per texture repeat: 22 grouser bars at the shoe pitch. */
const REPEAT = 22 * 0.26;
const LIFT = 0.03;

interface End {
  x: number;
  z: number;
  lx: number;
  lz: number;
  ly: number;
  rx: number;
  rz: number;
  ry: number;
  d: number;
}

/**
 * Track prints: a ribbon behind each track, laid on the ground as the dozer
 * goes. Where the blade scrapes or buries ground under them, they go.
 */
export class TrackMarks {
  readonly mesh: Mesh;
  readonly texture: Texture;
  private readonly pos: Float32Array;
  private readonly uv: Float32Array;
  private readonly posAttr: BufferAttribute;
  private readonly uvAttr: BufferAttribute;
  private readonly head = [0, 0];
  private readonly last: Array<End | null> = [null, null];
  private dirtyAll = false;
  private readonly ranges: number[] = [];

  constructor() {
    const n = 2 * MAX;
    this.pos = new Float32Array(n * 4 * 3);
    this.uv = new Float32Array(n * 4 * 2);
    const idx = new Uint32Array(n * 6);
    for (let s = 0; s < n; s++) {
      const b = s * 4;
      idx.set([b, b + 2, b + 1, b + 1, b + 2, b + 3], s * 6);
    }
    const g = new BufferGeometry();
    this.posAttr = new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage);
    this.uvAttr = new BufferAttribute(this.uv, 2).setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('uv', this.uvAttr);
    const nor = new Float32Array(n * 4 * 3);
    for (let i = 0; i < n * 4; i++) nor[i * 3 + 1] = 1;
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setIndex(new BufferAttribute(idx, 1));
    this.texture = trackMarkTexture();
    const mat = new MeshStandardMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      roughness: 1,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.name = 'track-marks';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
  }

  /** Track `side` (0 left, 1 right) is centred at (x, z) heading (fx, fz). */
  lay(side: 0 | 1, x: number, z: number, fx: number, fz: number, height: (x: number, z: number) => number): void {
    const prev = this.last[side];
    const dist = prev ? Math.hypot(x - prev.x, z - prev.z) : 0;
    if (prev && dist < STEP) return;
    // A long jump (a reset, a teleport): start a new ribbon.
    const joined = prev && dist < 3 ? prev : null;
    const hx = (fz * WIDTH) / 2;
    const hz = (-fx * WIDTH) / 2;
    const lx = x - hx;
    const lz = z - hz;
    const rx = x + hx;
    const rz = z + hz;
    const end: End = { x, z, lx, lz, ly: height(lx, lz) + LIFT, rx, rz, ry: height(rx, rz) + LIFT, d: (joined?.d ?? 0) + dist };
    if (joined) {
      const s = side * MAX + (this.head[side] % MAX);
      this.head[side]++;
      const p = this.pos;
      const b = s * 12;
      p.set([joined.lx, joined.ly, joined.lz, joined.rx, joined.ry, joined.rz, lx, end.ly, lz, rx, end.ry, rz], b);
      const v0 = joined.d / REPEAT;
      const v1 = end.d / REPEAT;
      this.uv.set([0, v0, 1, v0, 0, v1, 1, v1], s * 8);
      this.ranges.push(s);
    }
    this.last[side] = end;
  }

  /** No prints at all (new ground). */
  clear(): void {
    this.pos.fill(0);
    this.last[0] = this.last[1] = null;
    this.dirtyAll = true;
  }

  /** Start fresh ribbons (after the dozer is put back). */
  lift(): void {
    this.last[0] = this.last[1] = null;
  }

  /** Remove prints where the ground under them moved (scraped away or buried). */
  erase(x0: number, z0: number, x1: number, z1: number, height: (x: number, z: number) => number): void {
    const p = this.pos;
    for (let s = 0; s < 2 * MAX; s++) {
      const b = s * 12;
      if (p[b] === p[b + 9] && p[b + 2] === p[b + 11]) continue; // empty
      let gone = false;
      for (let v = 0; v < 4 && !gone; v++) {
        const x = p[b + v * 3];
        const z = p[b + v * 3 + 2];
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        if (Math.abs(height(x, z) + LIFT - p[b + v * 3 + 1]) > 0.05) gone = true;
      }
      if (gone) {
        for (let v = 1; v < 4; v++) p.copyWithin(b + v * 3, b, b + 3);
        this.dirtyAll = true;
      }
    }
  }

  /** Upload what changed; once per frame. */
  flush(): void {
    const pa = this.posAttr;
    const ua = this.uvAttr;
    if (this.dirtyAll) {
      pa.clearUpdateRanges();
      ua.clearUpdateRanges();
      pa.needsUpdate = ua.needsUpdate = true;
    } else if (this.ranges.length) {
      pa.clearUpdateRanges();
      ua.clearUpdateRanges();
      for (const s of this.ranges) {
        pa.addUpdateRange(s * 12, 12);
        ua.addUpdateRange(s * 8, 8);
      }
      pa.needsUpdate = ua.needsUpdate = true;
    }
    this.dirtyAll = false;
    this.ranges.length = 0;
  }
}
