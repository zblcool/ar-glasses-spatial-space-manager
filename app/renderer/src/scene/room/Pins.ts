import { BufferAttribute, BufferGeometry, CanvasTexture, Group, LinearFilter, LineBasicMaterial, LineSegments, type PerspectiveCamera, type Ray, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three';
import { makeCanvas, roundRect, UI_FONT } from '../../ui/canvasKit';
import { badge } from './Board';
import type { HoloTable } from './HoloTable';
import { cut, INK, wrap } from './Pane';

/**
 * Numbers standing on the hologram's ground where something happens: what a run lost points for, what a
 * scenario sends in. The one pointed at, and the one happening now, say what it is on a card. The same
 * size to the eye at any distance; those that would cover each other stand one over the other.
 */

export interface Pin {
  id: string;
  /** What is on it: "3", or "1–6" for several at once. */
  n: string;
  /** Where (mine frame). */
  x: number;
  y: number;
  z: number;
  colour: string;
  /** What its card says: a line above, then the words (one entry a thing). */
  head: string;
  lines: string[];
  state: 'past' | 'now' | 'next';
}

/** To the eye: radians a pixel of the pictures, how high they float over the ground (m of the room). */
const PX = 0.00031;
const FLOAT = 0.07;
const MAX = 48;
const [BW, BH] = [160, 64];
const [CW, CH] = [620, 330];

/** A thing's place as the viewer sees it: across (its middle) and up (its foot), its size (radians). */
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Shown extends Spot {
  sprite: Sprite;
  key: string;
  pin: Pin;
}

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function picture(w: number, h: number): Sprite {
  const map = new CanvasTexture(makeCanvas(w, h)[0]);
  map.colorSpace = SRGBColorSpace;
  map.minFilter = LinearFilter;
  map.generateMipmaps = false;
  const s = new Sprite(new SpriteMaterial({ map, transparent: true, depthTest: false }));
  s.center.set(0.5, 0);
  s.visible = false;
  return s;
}

export class Pins {
  readonly scene = new Scene();
  /** Those there are. */
  list: readonly Pin[] = [];
  /** How large they are to the eye (1: as on a monitor). */
  size = 1;
  /** What they cover, for the name tags to keep clear of. */
  readonly spots: Spot[] = [];
  private readonly group = new Group();
  private readonly shown: Shown[] = [];
  private readonly cards: Shown[] = [];
  private readonly stems: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly pos = new Float32Array(MAX * 6);
  private readonly col = new Float32Array(MAX * 6);
  private n = 0;
  private hot: string | null = null;
  /** How far off the one is that pick() found. */
  at = 0;
  private readonly v = new Vector3();
  private readonly foot = new Vector3();

  constructor() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('color', new BufferAttribute(this.col, 3));
    this.stems = new LineSegments(g, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthTest: false }));
    this.stems.frustumCulled = false;
    this.group.add(this.stems);
    this.scene.add(this.group);
  }

  private take(from: Shown[], i: number, w: number, h: number, order: number): Shown {
    let s = from[i];
    if (!s) {
      s = from[i] = { sprite: picture(w, h), key: '', pin: null as unknown as Pin, x: 0, y: 0, w: 0, h: 0 };
      s.sprite.renderOrder = order;
      this.group.add(s.sprite);
    }
    return s;
  }

  /** Does something in the hall stand before that point (room frame)? */
  hidden: (at: Vector3) => boolean = () => false;

  /** Once a frame. `eye`: the viewer (room frame). */
  update(table: HoloTable, eye: Vector3): void {
    this.n = 0;
    this.spots.length = 0;
    const up = table.on && table.show > 0.92 && this.list.length > 0;
    this.group.visible = up;
    if (!up) return;
    const px = PX * this.size;
    let cards = 0;
    for (const p of this.list) {
      if (this.n >= MAX) break;
      if (!table.covers(p.x, p.z)) continue;
      const i = this.n++;
      const s = this.take(this.shown, i, BW, BH, 3);
      s.pin = p;
      const lit = p.id === this.hot || p.state === 'now';
      const wide = this.drawBadge(s, p);
      const big = lit ? 1.25 : 1;
      table.toRoom(p.x, p.y, p.z, this.foot);
      this.v.copy(this.foot);
      this.v.y += FLOAT;
      this.v.sub(eye);
      const d = this.v.length();
      s.w = wide * px * big;
      s.h = 54 * px * big;
      s.x = Math.atan2(this.v.x, -this.v.z);
      s.y = this.clear(Math.asin(this.v.y / d), s);
      this.stand(s, d, eye, BW * px * big, BH * px * big);
      s.sprite.material.opacity = p.state === 'next' && !lit ? 0.62 : 1;
      this.spots.push(s);
      // Its stem, from the ground to its foot.
      this.pos.set([this.foot.x, this.foot.y, this.foot.z, s.sprite.position.x, s.sprite.position.y, s.sprite.position.z], i * 6);
      const c = this.stems.material.color.set(p.colour);
      this.col.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
    }
    this.stems.material.color.set('#ffffff');
    const seen = this.shown.slice(0, this.n).filter((s, i) => {
      s.sprite.visible = !this.hidden(s.sprite.position);
      if (!s.sprite.visible) this.pos.copyWithin(i * 6 + 3, i * 6, i * 6 + 3);
      return s.sprite.visible;
    });
    // The cards, over all the numbers: what is pointed at, else what happens now.
    const said = seen.filter((s) => s.pin.id === this.hot);
    if (!said.length) said.push(...seen.filter((s) => s.pin.state === 'now').slice(-1));
    for (const of of said.slice(0, 1)) {
      const c = this.take(this.cards, cards++, CW, CH, 4);
      c.pin = of.pin;
      const tall = this.drawCard(c, of.pin);
      const d = of.sprite.position.distanceTo(eye);
      c.w = CW * px;
      c.h = tall * px;
      c.x = of.x;
      c.y = this.clear(of.y + of.h + 5 * px, c);
      this.stand(c, d, eye, c.w, c.h);
      this.spots.push(c);
    }
    for (let i = this.n; i < this.shown.length; i++) this.shown[i].sprite.visible = false;
    for (let i = cards; i < this.cards.length; i++) this.cards[i].sprite.visible = false;
    this.stems.geometry.setDrawRange(0, this.n * 2);
    this.stems.geometry.attributes.position.needsUpdate = true;
    this.stems.geometry.attributes.color.needsUpdate = true;
  }

  /** The lowest place from y up where it covers none of those there. */
  private clear(y: number, s: Spot): number {
    for (let again = 0; again < MAX; again++) {
      const o = this.spots.find((o) => Math.abs(turn(o.x - s.x)) * Math.cos(y) < (o.w + s.w) / 2 && y < o.y + o.h - 1e-5 && o.y < y + s.h - 1e-5);
      if (!o) break;
      y = o.y + o.h + 0.0012;
    }
    return y;
  }

  private stand(s: Shown, d: number, eye: Vector3, w: number, h: number): void {
    s.sprite.position.set(Math.sin(s.x) * Math.cos(s.y), Math.sin(s.y), -Math.cos(s.x) * Math.cos(s.y)).multiplyScalar(d).add(eye);
    s.sprite.scale.set(w * d, h * d, 1);
    s.sprite.visible = true;
  }

  /** Its number; how wide it is (pixels). */
  private drawBadge(s: Shown, p: Pin): number {
    const map = s.sprite.material.map as CanvasTexture;
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    const key = `${p.n}|${p.colour}`;
    if (s.key !== key) {
      s.key = key;
      g.clearRect(0, 0, BW, BH);
      // (On its lower edge: the stem ends there.)
      badge(g, BW / 2, BH - 28, 27, p.n, 'rgba(4,14,20,0.9)');
      badge(g, BW / 2, BH - 28, 23, p.n, p.colour);
      map.needsUpdate = true;
    }
    g.font = `700 36px ${UI_FONT}`;
    return Math.max(56, g.measureText(p.n).width + 24);
  }

  /** What it is, in words; how tall the card is (pixels). */
  private drawCard(s: Shown, p: Pin): number {
    const key = `${p.id}|${p.head}|${p.lines.join('|')}`;
    const map = s.sprite.material.map as CanvasTexture;
    if (s.key === key) return CH * map.repeat.y;
    s.key = key;
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    g.clearRect(0, 0, CW, CH);
    g.textBaseline = 'alphabetic';
    g.font = `600 33px ${UI_FONT}`;
    // One thing in up to three lines, two in two each, or several, a line each.
    const words = p.lines.length < 3 ? p.lines.flatMap((l) => wrap(g, l, CW - 64, 4 - p.lines.length)) : p.lines.slice(0, p.lines.length > 5 ? 4 : 5).map((l) => cut(g, l, CW - 64));
    if (p.lines.length > 5) words.push(`and ${p.lines.length - 4} more`);
    const tall = 66 + words.length * 41 + 16;
    roundRect(g, 3, 3, CW - 6, tall - 6, 20);
    g.fillStyle = 'rgba(6,18,26,0.92)';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = p.colour;
    g.stroke();
    g.fillStyle = p.colour;
    roundRect(g, 17, 20, 8, tall - 40, 4);
    g.fill();
    g.font = `500 27px ${UI_FONT}`;
    g.fillStyle = 'rgba(200,236,246,0.85)';
    g.fillText(p.head, 40, 47);
    g.font = `600 33px ${UI_FONT}`;
    g.fillStyle = INK;
    for (const [i, w] of words.entries()) g.fillText(w, 40, 92 + i * 41);
    // (Drawn in the picture's upper part, and only that is shown.)
    map.repeat.set(1, tall / CH);
    map.offset.set(0, 1 - tall / CH);
    map.needsUpdate = true;
    return tall;
  }

  /** The number or card a ray (room frame) points at, or null. */
  pick(ray: Ray, coarse = false): string | null {
    if (!this.group.visible) return null;
    const loose = coarse ? 0.012 : 0.002;
    const rx = Math.atan2(ray.direction.x, -ray.direction.z);
    const ry = Math.asin(ray.direction.y);
    let near = 1;
    let best: string | null = null;
    for (const s of [...this.cards, ...this.shown.slice(0, this.n)]) {
      if (!s.sprite.visible) continue;
      const k = Math.max((Math.abs(turn(s.x - rx)) * Math.cos(ry)) / (s.w / 2 + loose), Math.abs(ry - s.y - s.h / 2) / (s.h / 2 + loose));
      if (k >= near) continue;
      near = k;
      best = s.pin.id;
      this.at = s.sprite.position.distanceTo(ray.origin);
    }
    return best;
  }

  hover(id: string | null): void {
    this.hot = id;
  }

  /** Where one stands in the room (for the tests). */
  spot(id: string, out: Vector3): Vector3 | null {
    const s = this.shown.slice(0, this.n).find((s) => s.pin.id === id);
    return s ? out.copy(s.sprite.position).add(new Vector3(0, s.sprite.scale.y / 2, 0)) : null;
  }

  render(renderer: { autoClear: boolean; render(s: Scene, c: PerspectiveCamera): void }, cam: PerspectiveCamera): void {
    if (!this.group.visible) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, cam);
    renderer.autoClear = auto;
  }
}
