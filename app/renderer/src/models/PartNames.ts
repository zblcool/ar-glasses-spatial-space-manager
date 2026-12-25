import { BufferAttribute, BufferGeometry, type CanvasTexture, Color, Group, LineBasicMaterial, LineSegments, type Material, Points, PointsMaterial, Sprite, SpriteMaterial, Vector3 } from 'three';
import { canvasTexture, makeCanvas, roundRect, UI_FONT } from '../ui/canvasKit';
import type { ModelObject, NamedParts } from './ModelObject';

/**
 * The names of a model's pieces, in a column at either side of it, each with a line to its piece, as
 * in an exploded drawing. A name stands as large to the eye from anywhere. Those with one name share a tag.
 */

/** Names at most, and at most in a column. */
const MAX = 14;
const COLUMN = 7;
const W = 430;
const H = 64;
/** A tag's height to the eye (radians), the way from one to the next, and how far the columns are from the model. */
const TALL = 0.0225;
const STEP = 1.28;
const BESIDE = 0.042;

interface Tag {
  sprite: Sprite;
  key: string;
  /** Where it is, as the eye sees it (radians from the model's middle), gliding to where it should be. */
  x: number;
  y: number;
  of: string;
}

export class PartNames {
  readonly group = new Group();
  private readonly tags: Tag[] = [];
  private readonly lines: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly dots: Points<BufferGeometry, PointsMaterial>;
  private readonly linePos = new Float32Array(MAX * 12);
  private readonly dotPos = new Float32Array(MAX * 3);
  private up = 0;
  /** The names shown (for the tests). */
  shown: string[] = [];

  constructor() {
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(this.linePos, 3));
    this.lines = new LineSegments(lg, new LineBasicMaterial({ color: 0x9feaff, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    const dg = new BufferGeometry();
    dg.setAttribute('position', new BufferAttribute(this.dotPos, 3));
    this.dots = new Points(dg, new PointsMaterial({ color: 0xd8f8ff, size: 6, sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    for (const o of [this.lines, this.dots]) o.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.dots.renderOrder = 11;
    this.group.add(this.lines, this.dots);
  }

  private tag(i: number): Tag {
    let t = this.tags[i];
    if (!t) {
      const sprite = new Sprite(new SpriteMaterial({ map: canvasTexture(makeCanvas(W, H)[0]), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      sprite.renderOrder = 12;
      this.group.add(sprite);
      this.tags.push((t = { sprite, key: '', x: NaN, y: 0, of: '' }));
    }
    return t;
  }

  /** Once a frame. `eye`: the viewer; `model`: whose names (null: none). `half`: how far to the side they see, looking at it (radians): the names stay within that. */
  update(dt: number, eye: Vector3, model: ModelObject | null, half: number): void {
    const want = model?.showsNames ? 1 : 0;
    this.up += Math.sign(want - this.up) * Math.min(Math.abs(want - this.up), dt / 0.3);
    this.group.visible = this.up > 0 && !!model;
    if (!this.group.visible || !model) {
      this.shown = [];
      for (const t of this.tags) t.x = NaN;
      return;
    }
    const middle = new Vector3();
    model.middle(middle);
    const to = middle.clone().sub(eye);
    const far = to.length();
    const [yaw0, pitch0] = [Math.atan2(to.x, -to.z), Math.asin(to.y / far)];
    const v = new Vector3();
    const angles = (p: Vector3) => {
      v.copy(p).sub(eye);
      const yaw = Math.atan2(v.x, -v.z) - yaw0;
      return { x: Math.atan2(Math.sin(yaw), Math.cos(yaw)) * Math.cos(pitch0), y: Math.asin(v.y / v.length()) - pitch0 };
    };

    // Where each name's piece is: of several, the one furthest out to the side.
    const all: Array<{ of: NamedParts; p: Vector3; x: number; y: number; to: number }> = [];
    for (const n of model.namedParts) {
      if (all.length === MAX) break;
      let best: { p: Vector3; x: number; y: number } | null = null;
      for (const part of n.parts) {
        const p = model.nameAt(part, new Vector3());
        if (!p) continue;
        const a = angles(p);
        if (!best || Math.abs(a.x) > Math.abs(best.x)) best = { p, ...a };
      }
      if (best) all.push({ of: n, ...best, to: 0 });
    }
    // Half of them to each side, from the top down.
    all.sort((a, b) => a.x - b.x);
    const left = Math.min(COLUMN, Math.ceil(all.length / 2));
    const columns = [all.slice(0, left), all.slice(left)];
    const tall = TALL;
    const wide = (tall * W) / H;
    let wideAt = 0.06;
    model.outline((p) => (wideAt = Math.max(wideAt, Math.abs(angles(p).x))));
    const out = Math.max(0.05, Math.min(wideAt + BESIDE, half * 0.95 - wide));
    this.shown = all.map((a) => a.of.label);
    const hot = model.pointedAt;
    let i = 0;
    const placed: Array<{ t: Tag; a: (typeof all)[number]; side: number }> = [];
    for (const [c, col] of columns.entries()) {
      col.sort((a, b) => b.y - a.y);
      const step = tall * STEP;
      for (const a of col) a.to = a.y;
      // Pushed apart until none covers another.
      for (let n = 0; n < 24; n++) {
        for (let j = 1; j < col.length; j++) {
          const lack = step - (col[j - 1].to - col[j].to);
          if (lack > 0) {
            col[j - 1].to += lack / 2;
            col[j].to -= lack / 2;
          }
        }
      }
      const side = c ? 1 : -1;
      for (const a of col) placed.push({ t: this.tag(i++), a, side });
    }
    // (A tag goes on with the name it had, so a name glides and doesn't jump.)
    const k = 1 - Math.exp(-dt * 8);
    const had = new Map(this.tags.map((t) => [t.of, { x: t.x, y: t.y }]));
    placed.forEach(({ t, a, side }, n) => {
      const x = side * (out + wide / 2);
      const was = had.get(a.of.label);
      t.x = was && Number.isFinite(was.x) ? was.x + (x - was.x) * k : x;
      t.y = was && Number.isFinite(was.x) ? was.y + (a.to - was.y) * k : a.to;
      t.of = a.of.label;
      const lit = hot === a.of.label;
      this.draw(t, a.of, lit);
      const place = (ax: number, ay: number, p: Vector3) => {
        const [yaw, pitch] = [yaw0 + ax / Math.cos(pitch0), pitch0 + ay];
        return p.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far).add(eye);
      };
      place(t.x, t.y, t.sprite.position);
      const h = tall * far * (lit ? 1.1 : 1);
      t.sprite.scale.set((h * W) / H, h, 1);
      t.sprite.visible = true;
      t.sprite.material.opacity = this.up * (hot && !lit ? 0.6 : 1);
      const edge = place(t.x - Math.sign(t.x) * wide * 0.47, t.y, new Vector3());
      const knee = place(t.x - Math.sign(t.x) * (wide / 2 + BESIDE * 0.35), t.y, new Vector3());
      this.linePos.set([edge.x, edge.y, edge.z, knee.x, knee.y, knee.z, knee.x, knee.y, knee.z, a.p.x, a.p.y, a.p.z], n * 12);
      this.dotPos.set([a.p.x, a.p.y, a.p.z], n * 3);
    });
    for (let n = placed.length; n < this.tags.length; n++) {
      this.tags[n].sprite.visible = false;
      this.tags[n].of = '';
      this.tags[n].x = NaN;
    }
    this.lines.material.opacity = 0.65 * this.up;
    this.dots.material.opacity = this.up;
    this.lines.geometry.setDrawRange(0, placed.length * 4);
    this.dots.geometry.setDrawRange(0, placed.length);
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.dots.geometry.attributes.position.needsUpdate = true;
  }

  private draw(t: Tag, n: NamedParts, lit: boolean): void {
    const m = n.parts[0].obj.material as Material & { color?: Color; map?: unknown };
    const colour = !Array.isArray(m) && m.color && !m.map ? `#${m.color.getHexString()}` : '#9fb8c4';
    const count = n.parts.length > 1 ? `×${n.parts.length}` : '';
    const key = `${n.label}|${count}|${colour}|${lit}`;
    if (t.key === key) return;
    t.key = key;
    const map = t.sprite.material.map as CanvasTexture;
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    g.clearRect(0, 0, W, H);
    roundRect(g, 2, 2, W - 4, H - 4, 16);
    g.fillStyle = lit ? 'rgba(10,52,66,0.92)' : 'rgba(6,18,26,0.80)';
    g.fill();
    g.lineWidth = lit ? 4 : 2;
    g.strokeStyle = lit ? '#8ff0ff' : 'rgba(127,230,255,0.42)';
    g.stroke();
    // Its own colour, for the eye to find it by.
    roundRect(g, 14, 15, 10, H - 30, 5);
    g.fillStyle = colour;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.stroke();
    g.textBaseline = 'middle';
    g.font = `400 28px ${UI_FONT}`;
    const cw = count ? g.measureText(count).width + 14 : 0;
    g.fillStyle = 'rgba(200,236,246,0.85)';
    g.textAlign = 'right';
    if (count) g.fillText(count, W - 20, H / 2 + 1);
    g.textAlign = 'left';
    g.fillStyle = '#f2fbff';
    g.font = `600 31px ${UI_FONT}`;
    g.fillText(n.label, 38, H / 2 + 1, W - 38 - 20 - cw);
    map.needsUpdate = true;
  }
}
