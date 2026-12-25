import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, LinearFilter, LineBasicMaterial, LineSegments, type PerspectiveCamera, type Ray, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three';
import { makeCanvas, roundRect, UI_FONT } from '../../ui/canvasKit';
import type { FleetUnit } from '../mine/traffic';
import { going } from './Board';
import { type HoloTable, KINDS } from './HoloTable';
import type { Spot } from './Pins';

/** The machines' name tags over the hologram, each on a thin line down to its machine; the same size to the eye at any distance. */

const W = 352;
const H = 96;
/** A tag of one line: a machine standing still while the whole pit is shown. */
const H1 = 54;
/** One of three: the machine stayed with or pointed at, and where it is going. */
const H3 = 134;
/** A tag's height to the eye (radians), and how far over its machine it floats (m of the room). */
const TALL = 0.029;
/** Half the room kept clear round each machine, so no tag covers it (radians). */
const CLEAR = 0.008;
/** From this scale on (mine metres to one of the room) idle machines have the small tags. */
const SMALL_FROM = 110;
const FLOAT = 0.10;
const MAX = 20;

interface Tag {
  sprite: Sprite;
  key: string;
  /** Where its line ends and the tag stands (m), and how it looks from the viewer: across and up (radians), how far. */
  at: Vector3;
  x: number;
  y: number;
  /** Its place over its machine, before it makes room for others (radians), and the side it is put to: -1, 0 or 1. */
  x0: number;
  y0: number;
  side: number;
  d: number;
  id: string;
  /** Its picture's height in use (H1, H or H3), and its height to the eye (radians). */
  px: number;
  tall: number;
}

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Labels {
  readonly scene = new Scene();
  private readonly group = new Group();
  private readonly tags: Tag[] = [];
  private readonly lines: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly pos = new Float32Array(MAX * 6);
  private readonly order: Tag[] = [];
  private hot: string | null = null;
  /** How large they are to the eye (1: as on a monitor). */
  size = 1;
  /** How far off the tag is that pick() found, or 0: it found the machine itself. */
  tagAt = 0;
  /** How far each tag is moved aside and up now (radians), and the side it was put on, by machine: it glides there rather than jumps. */
  private readonly moved = new Map<string, { x: number; y: number; side: number }>();
  private readonly spots: Array<{ x: number; y: number }> = [];
  /** Whose tags are wanted (all, but for a review); the one pointed at or stayed with always has its own. */
  only: (u: FleetUnit) => boolean = () => true;
  /** What else stands over the hologram, to keep clear of. */
  others: readonly Spot[] = [];
  /** Does something in the hall stand before that point (room frame)? */
  hidden: (at: Vector3) => boolean = () => false;
  private readonly v = new Vector3();
  private readonly foot = new Vector3();

  constructor() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.lines = new LineSegments(g, new LineBasicMaterial({ color: new Color('#7fe6ff'), transparent: true, opacity: 0.75, depthTest: false }));
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.scene.add(this.group);
  }

  private tag(i: number): Tag {
    let t = this.tags[i];
    if (!t) {
      const map = new CanvasTexture(makeCanvas(W, H3)[0]);
      map.colorSpace = SRGBColorSpace;
      map.minFilter = LinearFilter;
      map.generateMipmaps = false;
      const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, depthTest: false }));
      sprite.renderOrder = 2;
      sprite.center.set(0.5, 0);
      this.group.add(sprite);
      t = this.tags[i] = { sprite, key: '', at: new Vector3(), x: 0, y: 0, x0: 0, y0: 0, side: 0, d: 1, id: '', px: H, tall: TALL };
    }
    return t;
  }

  /** Once a frame: a tag for each machine on the disc. `eye`: the viewer (room frame). */
  update(dt: number, table: HoloTable, eye: Vector3): void {
    const up = table.on && table.show > 0.92;
    this.group.visible = up;
    if (!up) {
      this.moved.clear();
      return;
    }
    let n = 0;
    const tallest = TALL * this.size;
    this.spots.length = 0;
    for (let i = 0; i < table.unitCount && n < MAX; i++) {
      const u = table.units[i];
      if (!table.covers(u.x, u.z) || (!this.only(u) && u.id !== this.hot && u.id !== table.followed)) continue;
      const t = this.tag(n);
      table.toRoom(u.x, u.y + u.h * 0.8, u.z, this.foot);
      t.at.copy(this.foot);
      t.at.y += FLOAT;
      t.id = u.id;
      this.v.copy(this.foot).sub(eye);
      this.spots.push({ x: Math.atan2(this.v.x, -this.v.z), y: Math.asin(this.v.y / this.v.length()) });
      const held = table.followed === u.id;
      const lit = held || this.hot === u.id;
      const trip = lit ? table.trip(u.id) : null;
      t.px = trip ? H3 : table.scale > SMALL_FROM && !lit && u.speed < 0.2 && /parked|standing by|idl/.test(u.state) ? H1 : H;
      t.tall = (tallest * t.px) / H;
      this.v.copy(t.at).sub(eye);
      t.d = this.v.length();
      t.x = Math.atan2(this.v.x, -this.v.z);
      t.y = Math.asin(this.v.y / t.d);
      this.draw(t, u, held, trip ? going(trip) : '');
      this.pos.set([this.foot.x, this.foot.y, this.foot.z], n * 6);
      n++;
    }
    // Tags that would cover each other, or a machine, are put to one side of their line or moved up, whichever is less; the lower ones first.
    this.order.length = 0;
    for (let i = 0; i < n; i++) this.order.push(this.tags[i]);
    this.order.sort((a, b) => a.y - b.y);
    const wide = (tallest * W) / H;
    const gap = tallest * 0.08;
    for (const [i, t] of this.order.entries()) {
      [t.x0, t.y0] = [t.x, t.y];
      const was = this.moved.get(t.id)?.side ?? 0;
      let least = Infinity;
      for (const side of [0, -1, 1]) {
        const x = t.x0 + (side * wide * 0.44) / Math.cos(t.y0);
        const y = this.clear(i, x, t.y0, t.tall, wide, gap);
        // (It keeps the side it is on unless another is clearly better, so it doesn't go to and fro.)
        const cost = y - t.y0 + Math.abs(side) * tallest * 0.3 - (side === was ? tallest * 0.35 : 0);
        if (cost < least) {
          least = cost;
          [t.x, t.y, t.side] = [x, y, side];
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const t = this.tags[i];
      const k = 1 - Math.exp(-dt * 7);
      const [dx, dy] = [t.x - t.x0, t.y - t.y0];
      let w = this.moved.get(t.id);
      if (!w) this.moved.set(t.id, (w = { x: dx, y: dy, side: t.side }));
      w.x += (dx - w.x) * k;
      w.y += (dy - w.y) * k;
      w.side = t.side;
      [t.x, t.y] = [t.x0 + w.x, t.y0 + w.y];
      const lit = this.hot === t.id || table.followed === t.id;
      const h = t.tall * t.d * (lit ? 1.12 : 1);
      t.at.set(Math.sin(t.x) * Math.cos(t.y), Math.sin(t.y), -Math.cos(t.x) * Math.cos(t.y)).multiplyScalar(t.d).add(eye);
      t.sprite.position.copy(t.at);
      t.sprite.scale.set((h * W) / t.px, h, 1);
      t.sprite.visible = !this.hidden(t.at);
      if (!t.sprite.visible) {
        this.pos.copyWithin(i * 6 + 3, i * 6, i * 6 + 3);
        continue;
      }
      t.sprite.material.opacity = lit ? 1 : 0.88;
      // Its line comes to its lower edge, as near over the machine as that is.
      const off = Math.max(-0.42, Math.min(0.42, (-turn(t.x - t.x0) * Math.cos(t.y)) / wide));
      const x = t.x + (off * wide) / Math.cos(t.y);
      this.v.set(Math.sin(x) * Math.cos(t.y), Math.sin(t.y), -Math.cos(x) * Math.cos(t.y)).multiplyScalar(t.d).add(eye);
      this.pos.set([this.v.x, this.v.y, this.v.z], i * 6 + 3);
    }
    for (let i = n; i < this.tags.length; i++) this.tags[i].sprite.visible = false;
    this.lines.geometry.setDrawRange(0, n * 2);
    this.lines.geometry.attributes.position.needsUpdate = true;
  }

  /** The lowest place from y up where a tag at x covers neither the tags already placed (the first `placed` of the order) nor a machine. */
  private clear(placed: number, x: number, y: number, tall: number, wide: number, gap: number): number {
    const beside = (at: number, w: number) => Math.abs(turn(at - x)) * Math.cos(y) >= w;
    for (let again = 0; again < MAX * 2; again++) {
      const o = this.order.find((o, j) => j < placed && !beside(o.x, wide * 1.02) && y < o.y + o.tall + gap - 1e-4 && o.y < y + tall + gap - 1e-4);
      const m = o ? null : this.spots.find((m) => !beside(m.x, wide / 2 + CLEAR) && y < m.y + CLEAR - 1e-4 && m.y - CLEAR < y + tall - 1e-4);
      const p = o || m ? null : this.others.find((p) => !beside(p.x, (wide + p.w) / 2) && y < p.y + p.h - 1e-4 && p.y < y + tall - 1e-4);
      if (o) y = o.y + o.tall + gap;
      else if (m) y = m.y + CLEAR;
      else if (p) y = p.y + p.h + gap;
      else break;
    }
    return y;
  }

  private draw(t: Tag, u: FleetUnit, held: boolean, trip: string): void {
    const state = u.speed > 0.2 ? `${u.state} · ${Math.round(u.speed * 3.6)} km/h` : u.state;
    const load = Math.round(u.load * 20);
    const key = `${u.name}|${state}|${load}|${held}|${t.px}|${trip}|${u.alert}`;
    if (t.key === key) return;
    t.key = key;
    const map = t.sprite.material.map as CanvasTexture;
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    const h = t.px;
    const small = h === H1;
    // (Drawn in the picture's upper part, and only that is shown.)
    map.repeat.set(1, h / H3);
    map.offset.set(0, 1 - h / H3);
    g.clearRect(0, 0, W, H3);
    roundRect(g, 3, 3, W - 6, h - 6, small ? 14 : 18);
    g.fillStyle = held ? 'rgba(10,52,66,0.90)' : 'rgba(6,18,26,0.78)';
    g.fill();
    g.lineWidth = held ? 4 : 2;
    if (u.alert) g.lineWidth = 5;
    g.strokeStyle = u.alert ? '#ff5a4a' : held ? '#8ff0ff' : `rgba(127,230,255,${small ? 0.3 : 0.45})`;
    g.stroke();
    g.fillStyle = KINDS[u.kind].colour;
    roundRect(g, 15, small ? 14 : 18, 8, h - (small ? 28 : 36), 4);
    g.fill();
    g.textBaseline = 'alphabetic';
    if (small) {
      g.fillStyle = 'rgba(242,251,255,0.92)';
      g.font = `600 27px ${UI_FONT}`;
      g.fillText(u.name, 36, 37);
      const at = 36 + g.measureText(u.name).width + 12;
      g.fillStyle = 'rgba(200,236,246,0.75)';
      g.font = `400 25px ${UI_FONT}`;
      g.fillText(state, at, 37, W - at - 16);
    } else {
      g.fillStyle = '#f2fbff';
      g.font = `600 35px ${UI_FONT}`;
      g.fillText(u.name, 36, 43, W - 36 - (u.kind === 'truck' ? 84 : 18));
      g.fillStyle = 'rgba(206,240,250,0.92)';
      g.font = `400 29px ${UI_FONT}`;
      g.fillText(state, 36, 78, W - 54);
      if (trip) {
        g.font = `400 26px ${UI_FONT}`;
        g.fillText(trip, 36, 114, W - 54);
      }
      if (u.kind === 'truck') {
        // How full its body is.
        g.fillStyle = 'rgba(255,255,255,0.20)';
        roundRect(g, W - 72, 25, 52, 13, 6.5);
        g.fill();
        if (load > 0) {
          g.fillStyle = '#ffb84d';
          roundRect(g, W - 72, 25, Math.max(13, 2.6 * load), 13, 6.5);
          g.fill();
        }
      }
    }
    map.needsUpdate = true;
  }

  /** The machine whose tag or body a ray (room frame) points at, or null. `coarse`: aimed by hand or head, so from a little further off. */
  pick(ray: Ray, coarse = false): string | null {
    this.tagAt = 0;
    if (!this.group.visible) return null;
    let best: string | null = null;
    let near = 1;
    const loose = coarse ? 0.012 : 0;
    const rx = Math.atan2(ray.direction.x, -ray.direction.z);
    const ry = Math.asin(ray.direction.y);
    for (const [i, t] of this.tags.entries()) {
      if (!t.sprite.visible) continue;
      const wide = TALL * this.size * (W / H);
      const tag = Math.max((Math.abs(turn(t.x - rx)) * Math.cos(ry)) / (wide * 0.52 + loose), Math.abs(ry - t.y - t.tall / 2) / (t.tall * 0.56 + loose * 0.6));
      // The machine: a round spot at its line's foot.
      this.v.fromArray(this.pos, i * 6).sub(ray.origin);
      const body = this.v.angleTo(ray.direction) / (0.014 + loose);
      const s = Math.min(tag, body);
      if (s < near) {
        near = s;
        best = t.id;
        this.tagAt = tag <= body ? t.d : 0;
      }
    }
    return best;
  }

  hover(id: string | null): void {
    this.hot = id;
  }

  /** Over the finished picture, for the eye last drawn. */
  render(renderer: { autoClear: boolean; render(s: Scene, c: PerspectiveCamera): void }, cam: PerspectiveCamera): void {
    if (!this.group.visible) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, cam);
    renderer.autoClear = auto;
  }
}
