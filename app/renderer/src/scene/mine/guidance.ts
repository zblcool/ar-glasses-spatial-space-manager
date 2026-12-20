import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Shape,
  ShapeGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  BoxGeometry,
} from 'three';
import { canvasTexture, makeCanvas, roundRect } from '../../ui/canvasKit';
import type { Blade } from './ground';
import { LAYER_OVERLAY } from './surround';

/**
 * In-cab AR guidance: what a machine-control system and a spotter would tell
 * the operator, drawn where it applies (in the mine, anchored to the ground or
 * the blade), not on a screen to look down at.
 *
 *  - Lightbars over the blade's two ends: how far each end is above or below
 *    the design (or, with no design, the ground), with arrows to raise or lower.
 *  - A cut / fill halo in front of the blade when the operator has set a
 *    reference grade (X): red to cut, blue to fill, green on grade.
 *  - A path on the ground: chevrons to where the most is left to cut, and on
 *    from there to where it should go.
 *  - Virtual delineators along the crest of any drop near the dozer.
 *  - Rings and labels round people and machines close by.
 *  - A task card floating ahead of the cab: the job, its steps, warnings.
 *
 * Everything sits on the overlay layer, so the 360 cameras never see it.
 */

/** A thing to keep clear of: a person, a vehicle (mine frame); level 0 noticed, 1 near, 2 danger. */
export interface Hazard {
  x: number;
  y: number;
  z: number;
  label: string;
  level: 0 | 1 | 2;
  /** Ring radius (m). */
  r: number;
}

/** A line on the task card. */
export interface CardLine {
  text: string;
  colour?: string;
  /** Check-box state for checklist lines (undefined: a plain line). */
  done?: boolean;
}

export interface Card {
  title: string;
  lines: CardLine[];
  /** A banner across the top (an alarm), or none. */
  alert?: string;
}

/** What the guidance shows this frame. */
export interface GuidanceState {
  blade: Blade;
  /** The dozer's pose (its matrix: the card rides in the cab). */
  matrix: Matrix4;
  /** Each blade end against the design (or ground): metres above (+) / below (-); null where there is none. */
  endL: number | null;
  endR: number | null;
  tolerance: number;
  /** What the ends are measured against. */
  against: 'design' | 'ground';
  /** Where the most is left to cut, and where it should go (mine frame x, z). */
  cut: [number, number] | null;
  fill: [number, number] | null;
  hazards: Hazard[];
  /** Crest points of drops near the dozer (x, y, z triples) and how many. */
  edges: Float32Array;
  edgeCount: number;
  card: Card;
  /** The machine: the truck has no blade (no lightbars, halo or cut path). */
  machine: 'dozer' | 'truck' | 'excavator';
  /** Where distances to hazards are measured from (mine frame x, z). */
  focus: [number, number];
  /** A way to drive (the truck): chevrons along these points (mine frame x, z), in this colour. */
  route: Array<[number, number]> | null;
  routeColour: string;
}

const AMBER = '#ffb21a';
const GREEN = '#41f08a';
const RED = '#ff4a3d';
const BLUE = '#4aa8ff';
const MAX_CHEVRONS = 48;
const MAX_POSTS = 160;
const MAX_HAZARDS = 8;
/** The reference-grade halo: ahead of the blade (m) and across it, in cells of this size. */
const HALO = { ahead: 12, half: 7, cell: 0.5, lift: 0.05 };

export class Guidance {
  readonly group = new Group();
  enabled = true;
  /** A level reference grade set by the operator (X), or null. */
  grade: number | null = null;
  /** A design surface (an imported site's), or null: the halo and lightbars then follow it. */
  design: ((x: number, z: number) => number | null) | null = null;
  private readonly bars: Array<{ sprite: Sprite; g: CanvasRenderingContext2D; tex: CanvasTexture; last: string }> = [];
  private readonly card: { mesh: Mesh; g: CanvasRenderingContext2D; tex: CanvasTexture; last: string; holder: Object3D };
  private readonly chevrons: InstancedMesh;
  private readonly posts: InstancedMesh;
  private readonly rings: Mesh[] = [];
  private readonly labels: Array<{ sprite: Sprite; g: CanvasRenderingContext2D; tex: CanvasTexture; last: string }> = [];
  private readonly halo: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3(1, 1, 1);
  private readonly up = new Vector3(0, 1, 0);
  private readonly c = new Color();
  private nextBars = 0;
  private nextHalo = 0;

  constructor(private readonly height: (x: number, z: number) => number) {
    this.group.name = 'guidance';

    // Lightbars: one sprite over each blade end.
    for (let i = 0; i < 2; i++) {
      const [cv, g] = makeCanvas(128, 288);
      const tex = canvasTexture(cv);
      const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      sprite.scale.set(0.42, 0.945, 1);
      sprite.renderOrder = 20;
      this.bars.push({ sprite, g, tex, last: '' });
      this.group.add(sprite);
    }

    // The task card: ahead and left of the operator, above the hood, turned to the seat.
    const [cv, g] = makeCanvas(800, 440);
    const tex = canvasTexture(cv);
    const mesh = new Mesh(new PlaneGeometry(1.0, 0.55), new MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    mesh.renderOrder = 30;
    const holder = new Object3D();
    holder.matrixAutoUpdate = false;
    mesh.position.set(-1.05, 3.62, -2.3);
    mesh.lookAt(0, 3.27, 0.12);
    holder.add(mesh);
    this.group.add(holder);
    this.card = { mesh, g, tex, last: '', holder };

    // Chevrons for the path.
    const sh = new Shape();
    sh.moveTo(-0.55, -0.25);
    sh.lineTo(0, 0.25);
    sh.lineTo(0.55, -0.25);
    sh.lineTo(0.55, -0.05);
    sh.lineTo(0, 0.45);
    sh.lineTo(-0.55, -0.05);
    sh.closePath();
    // Laid flat, tip toward +z: the instances turn +z to the way to go (the shape's tip is +y, which
    // rotateX(-90°) alone would leave pointing back along the path).
    const chev = new ShapeGeometry(sh).rotateX(-Math.PI / 2).rotateY(Math.PI);
    this.chevrons = new InstancedMesh(chev, new MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, side: DoubleSide }), MAX_CHEVRONS);
    this.chevrons.instanceMatrix.setUsage(DynamicDrawUsage);
    this.chevrons.frustumCulled = false;
    this.chevrons.renderOrder = 4;
    this.chevrons.count = 0;
    this.group.add(this.chevrons);

    // Delineators: red and white posts along a crest.
    const [pc, pg] = makeCanvas(16, 64);
    for (let i = 0; i < 4; i++) {
      pg.fillStyle = i % 2 ? '#ffffff' : '#ff2a1a';
      pg.fillRect(0, i * 16, 16, 16);
    }
    this.posts = new InstancedMesh(new BoxGeometry(0.09, 1.1, 0.09).translate(0, 0.55, 0), new MeshBasicMaterial({ map: canvasTexture(pc), toneMapped: false }), MAX_POSTS);
    this.posts.instanceMatrix.setUsage(DynamicDrawUsage);
    this.posts.frustumCulled = false;
    this.posts.count = 0;
    this.group.add(this.posts);

    // Rings and labels round hazards.
    for (let i = 0; i < MAX_HAZARDS; i++) {
      const ring = new Mesh(new RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, side: DoubleSide }));
      ring.renderOrder = 5;
      ring.visible = false;
      this.rings.push(ring);
      const [lc, lg] = makeCanvas(320, 96);
      const ltex = canvasTexture(lc);
      const sprite = new Sprite(new SpriteMaterial({ map: ltex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      sprite.scale.set(1.6, 0.48, 1);
      sprite.renderOrder = 25;
      sprite.visible = false;
      this.labels.push({ sprite, g: lg, tex: ltex, last: '' });
      this.group.add(ring, sprite);
    }

    // The reference-grade halo.
    const na = Math.round(HALO.ahead / HALO.cell);
    const nb = Math.round((2 * HALO.half) / HALO.cell);
    const nv = (na + 1) * (nb + 1);
    const hg = new BufferGeometry();
    hg.setAttribute('position', new BufferAttribute(new Float32Array(nv * 3), 3).setUsage(DynamicDrawUsage));
    hg.setAttribute('color', new BufferAttribute(new Float32Array(nv * 4), 4).setUsage(DynamicDrawUsage));
    const idx: number[] = [];
    for (let j = 0; j < na; j++) {
      for (let i = 0; i < nb; i++) {
        const a = j * (nb + 1) + i;
        idx.push(a, a + nb + 1, a + 1, a + 1, a + nb + 1, a + nb + 2);
      }
    }
    hg.setIndex(idx);
    this.halo = new Mesh(hg, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 3;
    this.halo.visible = false;
    this.group.add(this.halo);

    this.group.traverse((o) => o.layers.set(LAYER_OVERLAY));
  }

  /** Hidden for now (the sand table: the markers are sized for the real world). */
  suspended = false;

  update(t: number, s: GuidanceState): void {
    this.group.visible = this.enabled && !this.suspended;
    if (!this.group.visible) return;
    this.updateBars(t, s);
    this.updateCard(s);
    this.updatePath(t, s);
    this.updatePosts(t, s);
    this.updateHazards(t, s);
    this.updateHalo(t, s);
  }

  // ---- lightbars -----------------------------------------------------------

  private updateBars(t: number, s: GuidanceState): void {
    const blade = s.machine === 'dozer';
    for (const bar of this.bars) bar.sprite.visible = blade;
    if (!blade) return;
    const b = s.blade;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const bar = this.bars[i];
      const y = (i === 0 ? b.yL : b.yR) + b.top + 0.75;
      bar.sprite.position.set(b.cx + b.ux * b.halfW * side * 0.92, y, b.cz + b.uz * b.halfW * side * 0.92);
    }
    if (t < this.nextBars) return;
    this.nextBars = t + 0.1;
    for (let i = 0; i < 2; i++) {
      const v = i === 0 ? s.endL : s.endR;
      const bar = this.bars[i];
      const key = v === null ? 'none' : `${(Math.round(v * 100) / 100).toFixed(2)}${s.against}${s.tolerance}`;
      if (key === bar.last) continue;
      bar.last = key;
      drawBar(bar.g, v, s.tolerance, s.against);
      bar.tex.needsUpdate = true;
    }
  }

  // ---- task card -----------------------------------------------------------

  private updateCard(s: GuidanceState): void {
    const h = this.card.holder;
    h.matrix.copy(s.matrix);
    h.matrixWorldNeedsUpdate = true;
    const c = s.card;
    const key = JSON.stringify(c);
    if (key === this.card.last) return;
    this.card.last = key;
    drawCard(this.card.g, c);
    this.card.tex.needsUpdate = true;
  }

  // ---- path ----------------------------------------------------------------

  private updatePath(t: number, s: GuidanceState): void {
    const ch = this.chevrons;
    let n = 0;
    const b = s.blade;
    const size = s.machine === 'truck' ? 1.8 : 1;
    const lay = (x0: number, z0: number, x1: number, z1: number, colour: string, spacing: number) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 2) return;
      const yaw = Math.atan2(dx, dz);
      this.q.setFromAxisAngle(this.up, yaw);
      this.c.set(colour);
      // Chevrons march along the path.
      const off = (t * 1.6) % spacing;
      for (let d = 1.2 + off; d < len - 0.6 && n < MAX_CHEVRONS; d += spacing) {
        const x = x0 + (dx * d) / len;
        const z = z0 + (dz * d) / len;
        this.p.set(x, this.height(x, z) + 0.14, z);
        const fade = Math.min(1, d / 2, (len - d) / 1.5);
        this.s.set(fade * size, 1, fade * size);
        this.m.compose(this.p, this.q, this.s);
        ch.setMatrixAt(n, this.m);
        ch.setColorAt(n, this.c);
        n++;
      }
    };
    if (s.machine === 'truck') {
      const r = s.route;
      if (r) for (let i = 0; i + 1 < r.length; i++) lay(r[i][0], r[i][1], r[i + 1][0], r[i + 1][1], s.routeColour, 3.2);
    } else {
      if (s.cut) lay(b.cx + b.vx * 0.8, b.cz + b.vz * 0.8, s.cut[0], s.cut[1], AMBER, 1.4);
      if (s.cut && s.fill) lay(s.cut[0], s.cut[1], s.fill[0], s.fill[1], BLUE, 1.8);
    }
    ch.count = n;
    ch.instanceMatrix.needsUpdate = true;
    if (ch.instanceColor) ch.instanceColor.needsUpdate = true;
  }

  // ---- crest delineators -----------------------------------------------------

  private updatePosts(t: number, s: GuidanceState): void {
    const n = Math.min(MAX_POSTS, s.edgeCount);
    const e = s.edges;
    this.q.identity();
    const bob = 1 + 0.06 * Math.sin(t * 4);
    for (let i = 0; i < n; i++) {
      this.p.set(e[i * 3], e[i * 3 + 1], e[i * 3 + 2]);
      this.s.set(1, bob, 1);
      this.m.compose(this.p, this.q, this.s);
      this.posts.setMatrixAt(i, this.m);
    }
    this.posts.count = n;
    this.posts.instanceMatrix.needsUpdate = true;
  }

  // ---- people and machines ---------------------------------------------------

  private updateHazards(t: number, s: GuidanceState): void {
    for (let i = 0; i < MAX_HAZARDS; i++) {
      const hz = s.hazards[i];
      const ring = this.rings[i];
      const lab = this.labels[i];
      ring.visible = lab.sprite.visible = !!hz;
      if (!hz) continue;
      const pulse = hz.level === 2 ? 1 + 0.12 * Math.sin(t * 9) : 1;
      ring.position.set(hz.x, this.height(hz.x, hz.z) + 0.1, hz.z);
      ring.scale.setScalar(hz.r * pulse);
      (ring.material as MeshBasicMaterial).color.set(hz.level === 2 ? RED : hz.level === 1 ? AMBER : '#9fe4ff');
      lab.sprite.position.set(hz.x, hz.y + 2.4, hz.z);
      const d = Math.max(1, Math.hypot(hz.x - s.focus[0], hz.z - s.focus[1]));
      // Keep the label a steady size to the eye, within reason.
      const k = Math.min(3, Math.max(0.7, d / 12));
      lab.sprite.scale.set(1.6 * k, 0.48 * k, 1);
      if (lab.last !== hz.label + hz.level) {
        lab.last = hz.label + hz.level;
        drawLabel(lab.g, hz.label, hz.level);
        lab.tex.needsUpdate = true;
      }
    }
  }

  // ---- reference grade halo --------------------------------------------------

  private updateHalo(t: number, s: GuidanceState): void {
    const on = (this.grade !== null || this.design !== null) && s.machine === 'dozer';
    this.halo.visible = on;
    if (!on || t < this.nextHalo) return;
    this.nextHalo = t + 0.2;
    const design = this.grade === null ? this.design : null;
    const b = s.blade;
    const na = Math.round(HALO.ahead / HALO.cell);
    const nb = Math.round((2 * HALO.half) / HALO.cell);
    const geo = this.halo.geometry;
    const P = geo.getAttribute('position').array as Float32Array;
    const C = geo.getAttribute('color').array as Float32Array;
    const tol = s.tolerance;
    for (let j = 0; j <= na; j++) {
      for (let i = 0; i <= nb; i++) {
        const u = -HALO.half + i * HALO.cell;
        const v = 0.4 + j * HALO.cell;
        const x = b.cx + b.ux * u + b.vx * v;
        const z = b.cz + b.uz * u + b.vz * v;
        const h = this.height(x, z);
        const k = j * (nb + 1) + i;
        P[k * 3] = x;
        P[k * 3 + 1] = h + HALO.lift;
        P[k * 3 + 2] = z;
        const target = design ? design(x, z) : this.grade!;
        // Fade out at the halo's edges.
        const edge = Math.min(1, (HALO.half - Math.abs(u)) / 2, (HALO.ahead - j * HALO.cell) / 2.5);
        const e = target === null ? 0 : h - target;
        if (target === null) C.set([0, 0, 0, 0], k * 4);
        else if (Math.abs(e) <= tol) C.set([0.25, 1, 0.45, 0.28 * edge], k * 4);
        else {
          const m = Math.min(1, (Math.abs(e) - tol) / 0.6);
          if (e > 0) C.set([1, 0.35 - 0.25 * m, 0.2 - 0.15 * m, (0.3 + 0.35 * m) * edge], k * 4);
          else C.set([0.2 - 0.15 * m, 0.55 - 0.2 * m, 1, (0.3 + 0.35 * m) * edge], k * 4);
        }
      }
    }
    geo.getAttribute('position').needsUpdate = true;
    geo.getAttribute('color').needsUpdate = true;
  }
}

/** A lightbar: five lamps (two down arrows, centre, two up arrows) and the number. */
function drawBar(g: CanvasRenderingContext2D, v: number | null, tol: number, against: 'design' | 'ground'): void {
  const W = 128;
  const H = 288;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(8,14,20,0.62)';
  roundRect(g, 4, 4, W - 8, H - 8, 18);
  g.fill();
  const lit = (i: number): string | null => {
    if (v === null) return null;
    const over = Math.abs(v) - tol;
    if (i === 2) return over <= 0 ? GREEN : null;
    if (over <= 0) return null;
    // Above the design: lower (down arrows, bottom lamps); below: raise (up arrows, top lamps).
    const far = over > 0.1;
    if (v > 0) return i === 3 || (i === 4 && far) ? (far ? RED : AMBER) : null;
    return i === 1 || (i === 0 && far) ? (far ? BLUE : '#8fd0ff') : null;
  };
  for (let i = 0; i < 5; i++) {
    const cy = 34 + i * 42;
    const col = lit(i);
    g.fillStyle = col ?? 'rgba(255,255,255,0.12)';
    g.beginPath();
    if (i === 2) {
      g.rect(30, cy - 12, 68, 24);
    } else if (i < 2) {
      // Up arrow: raise.
      g.moveTo(64, cy - 16);
      g.lineTo(100, cy + 14);
      g.lineTo(28, cy + 14);
    } else {
      // Down arrow: lower.
      g.moveTo(64, cy + 16);
      g.lineTo(100, cy - 14);
      g.lineTo(28, cy - 14);
    }
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.font = '700 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(v === null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`, 64, 242);
  g.font = '600 18px system-ui, sans-serif';
  g.fillStyle = '#9fc4d4';
  g.fillText(against === 'design' ? 'TO GRADE' : 'TO GROUND', 64, 268);
}

function drawCard(g: CanvasRenderingContext2D, c: Card): void {
  const W = 800;
  const H = 440;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,18,26,0.68)';
  roundRect(g, 6, 6, W - 12, H - 12, 26);
  g.fill();
  g.strokeStyle = 'rgba(120,210,255,0.55)';
  g.lineWidth = 3;
  roundRect(g, 6, 6, W - 12, H - 12, 26);
  g.stroke();
  let y = 24;
  if (c.alert) {
    g.fillStyle = 'rgba(255,60,45,0.92)';
    roundRect(g, 18, y, W - 36, 64, 16);
    g.fill();
    g.fillStyle = '#ffffff';
    // As big as fits (an alarm must be read whole).
    let size = 34;
    do g.font = `800 ${size}px system-ui, sans-serif`;
    while (g.measureText(c.alert).width > W - 60 && --size > 20);
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillText(fit(g, c.alert, W - 60), W / 2, y + 33);
    g.textAlign = 'left';
    y += 78;
  }
  g.fillStyle = '#7fd4ff';
  g.font = '700 30px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(fit(g, c.title, W - 60), 30, y + 22);
  y += 56;
  g.font = '500 27px system-ui, sans-serif';
  for (const l of c.lines) {
    if (y > H - 30) break;
    let x = 30;
    if (l.done !== undefined) {
      g.strokeStyle = l.done ? GREEN : 'rgba(255,255,255,0.7)';
      g.lineWidth = 3;
      g.strokeRect(x, y - 11, 24, 24);
      if (l.done) {
        g.beginPath();
        g.moveTo(x + 4, y + 1);
        g.lineTo(x + 10, y + 8);
        g.lineTo(x + 21, y - 6);
        g.stroke();
      }
      x += 38;
    }
    g.fillStyle = l.colour ?? (l.done ? '#9fb8c4' : '#ffffff');
    g.fillText(fit(g, l.text, W - x - 30), x, y + 1);
    y += 40;
  }
}

function drawLabel(g: CanvasRenderingContext2D, text: string, level: number): void {
  g.clearRect(0, 0, 320, 96);
  g.fillStyle = level === 2 ? 'rgba(200,30,20,0.85)' : level === 1 ? 'rgba(120,80,0,0.8)' : 'rgba(10,30,45,0.7)';
  roundRect(g, 4, 8, 312, 80, 20);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '700 36px system-ui, sans-serif';
  // Shrink a long name (to 26 px) before cutting it short.
  const w = g.measureText(text).width;
  if (w > 290) g.font = `700 ${Math.max(26, Math.floor((36 * 290) / w))}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(fit(g, text, 290), 160, 49);
}

/** Shorten text with an ellipsis to fit a width. */
function fit(g: CanvasRenderingContext2D, text: string, w: number): string {
  if (g.measureText(text).width <= w) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > w) t = t.slice(0, -1);
  return `${t}…`;
}

/**
 * Crests near the dozer: points on its level where the ground falls away more
 * than DROP within a couple of metres, about every 2 m, and the nearest one.
 */
export class EdgeScan {
  readonly points = new Float32Array(MAX_POSTS * 3);
  count = 0;
  /** Distance from the dozer's centre to the nearest crest (m), Infinity if none in range. */
  nearest = Infinity;
  /** The nearest crest point. */
  readonly near = new Vector3();
  private next = 0;
  private readonly seen = new Set<number>();

  constructor(private readonly height: (x: number, z: number) => number) {}

  update(t: number, x: number, y: number, z: number): void {
    if (t < this.next) return;
    this.next = t + 0.5;
    const R = 26;
    const step = 1;
    const DROP = 2.5;
    const look = 2.5;
    const seen = this.seen;
    seen.clear();
    let n = 0;
    let best = Infinity;
    for (let dz = -R; dz <= R; dz += step) {
      for (let dx = -R; dx <= R; dx += step) {
        const d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        const px = Math.round(x + dx);
        const pz = Math.round(z + dz);
        const h = this.height(px, pz);
        if (Math.abs(h - y) > 3) continue;
        const low = Math.min(this.height(px + look, pz), this.height(px - look, pz), this.height(px, pz + look), this.height(px, pz - look));
        if (h - low < DROP) continue;
        const d = Math.sqrt(d2);
        if (d < best) {
          best = d;
          this.near.set(px, h, pz);
        }
        // One post per 2 m cell.
        const key = (Math.floor(px / 2) + 4096) * 8192 + Math.floor(pz / 2) + 4096;
        if (seen.has(key) || n >= MAX_POSTS) continue;
        seen.add(key);
        this.points[n * 3] = px;
        this.points[n * 3 + 1] = h;
        this.points[n * 3 + 2] = pz;
        n++;
      }
    }
    this.count = n;
    this.nearest = best;
  }
}
