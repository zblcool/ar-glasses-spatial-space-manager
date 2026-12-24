import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, LinearFilter, LineBasicMaterial, LineSegments, type PerspectiveCamera, type Ray, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three';
import { makeCanvas, roundRect, UI_FONT } from '../../ui/canvasKit';
import type { FleetUnit } from '../mine/traffic';
import type { HoloTable } from './HoloTable';

/** The machines' name tags over the hologram, each on a thin line down to its machine; the same size to the eye at any distance. */

const W = 336;
const H = 96;
/** A tag's height to the eye (radians), and how far over its machine it floats (m of the room). */
const TALL = 0.029;
const FLOAT = 0.10;
const MAX = 14;
const COLOUR: Record<FleetUnit['kind'], string> = { truck: '#ffb84d', excavator: '#ff8f5a', loader: '#ffd76b', dozer: '#8fe3ff' };

interface Tag {
  sprite: Sprite;
  key: string;
  /** Where its line ends and the tag stands (m), and how it looks from the viewer: across and up (radians), how far. */
  at: Vector3;
  x: number;
  y: number;
  d: number;
  id: string;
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
  private readonly v = new Vector3();
  private readonly foot = new Vector3();

  constructor() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.lines = new LineSegments(g, new LineBasicMaterial({ color: new Color('#7fe6ff'), transparent: true, opacity: 0.55, depthTest: false }));
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.scene.add(this.group);
  }

  private tag(i: number): Tag {
    let t = this.tags[i];
    if (!t) {
      const map = new CanvasTexture(makeCanvas(W, H)[0]);
      map.colorSpace = SRGBColorSpace;
      map.minFilter = LinearFilter;
      map.generateMipmaps = false;
      const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, depthTest: false }));
      sprite.renderOrder = 2;
      sprite.center.set(0.5, 0);
      this.group.add(sprite);
      t = this.tags[i] = { sprite, key: '', at: new Vector3(), x: 0, y: 0, d: 1, id: '' };
    }
    return t;
  }

  /** Once a frame: a tag for each machine on the disc. `eye`: the viewer (room frame). */
  update(table: HoloTable, eye: Vector3): void {
    const up = table.on && table.show > 0.92;
    this.group.visible = up;
    if (!up) return;
    let n = 0;
    for (let i = 0; i < table.unitCount && n < MAX; i++) {
      const u = table.units[i];
      if (!table.covers(u.x, u.z)) continue;
      const t = this.tag(n);
      table.toRoom(u.x, u.y + u.h * 0.8, u.z, this.foot);
      t.at.copy(this.foot);
      t.at.y += FLOAT;
      t.id = u.id;
      this.v.copy(t.at).sub(eye);
      t.d = this.v.length();
      t.x = Math.atan2(this.v.x, -this.v.z);
      t.y = Math.asin(this.v.y / t.d);
      this.draw(t, u, table.followed === u.id);
      this.pos.set([this.foot.x, this.foot.y, this.foot.z], n * 6);
      n++;
    }
    // Tags that would cover each other are moved up, the lower ones staying where they are.
    this.order.length = 0;
    for (let i = 0; i < n; i++) this.order.push(this.tags[i]);
    this.order.sort((a, b) => a.y - b.y);
    const [wide, tall] = [(TALL * W) / H, TALL * 1.08];
    for (const [i, t] of this.order.entries()) {
      for (let again = 0; again < n; again++) {
        const o = this.order.find((o, j) => j < i && Math.abs(turn(o.x - t.x)) * Math.cos(t.y) < wide * 1.02 && Math.abs(o.y - t.y) < tall - 1e-4);
        if (!o) break;
        t.y = o.y + tall;
      }
    }
    for (let i = 0; i < n; i++) {
      const t = this.tags[i];
      const lit = this.hot === t.id || table.followed === t.id;
      const h = TALL * t.d * (lit ? 1.12 : 1);
      t.at.set(Math.sin(t.x) * Math.cos(t.y), Math.sin(t.y), -Math.cos(t.x) * Math.cos(t.y)).multiplyScalar(t.d).add(eye);
      t.sprite.position.copy(t.at);
      t.sprite.scale.set((h * W) / H, h, 1);
      t.sprite.visible = true;
      t.sprite.material.opacity = lit ? 1 : 0.88;
      this.pos.set([t.at.x, t.at.y, t.at.z], i * 6 + 3);
    }
    for (let i = n; i < this.tags.length; i++) this.tags[i].sprite.visible = false;
    this.lines.geometry.setDrawRange(0, n * 2);
    this.lines.geometry.attributes.position.needsUpdate = true;
  }

  private draw(t: Tag, u: FleetUnit, held: boolean): void {
    const state = u.speed > 0.2 ? `${u.state} · ${Math.round(u.speed * 3.6)} km/h` : u.state;
    const load = Math.round(u.load * 20);
    const key = `${u.name}|${state}|${load}|${held}`;
    if (t.key === key) return;
    t.key = key;
    const map = t.sprite.material.map as CanvasTexture;
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    g.clearRect(0, 0, W, H);
    roundRect(g, 3, 3, W - 6, H - 6, 18);
    g.fillStyle = held ? 'rgba(10,52,66,0.90)' : 'rgba(6,18,26,0.78)';
    g.fill();
    g.lineWidth = held ? 4 : 2;
    g.strokeStyle = held ? '#8ff0ff' : 'rgba(127,230,255,0.45)';
    g.stroke();
    g.fillStyle = COLOUR[u.kind];
    roundRect(g, 16, 18, 8, H - 36, 4);
    g.fill();
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#f2fbff';
    g.font = `600 32px ${UI_FONT}`;
    g.fillText(u.name, 38, 43);
    g.fillStyle = 'rgba(200,236,246,0.82)';
    g.font = `400 25px ${UI_FONT}`;
    g.fillText(state, 38, 75, u.kind === 'truck' ? 212 : 270);
    if (u.kind === 'truck') {
      // How full its body is.
      g.fillStyle = 'rgba(255,255,255,0.16)';
      roundRect(g, W - 72, 56, 50, 12, 6);
      g.fill();
      if (load > 0) {
        g.fillStyle = '#ffb84d';
        roundRect(g, W - 72, 56, Math.max(12, 2.5 * load), 12, 6);
        g.fill();
      }
    }
    map.needsUpdate = true;
  }

  /** The machine whose tag or body a ray (room frame) points at, or null. */
  pick(ray: Ray): string | null {
    if (!this.group.visible) return null;
    let best: string | null = null;
    let near = 1;
    const rx = Math.atan2(ray.direction.x, -ray.direction.z);
    const ry = Math.asin(ray.direction.y);
    for (const [i, t] of this.tags.entries()) {
      if (!t.sprite.visible) continue;
      const tag = Math.max((Math.abs(turn(t.x - rx)) * Math.cos(ry)) / (TALL * (W / H) * 0.52), Math.abs(ry - t.y - TALL / 2) / (TALL * 0.56));
      // The machine: a round spot at its line's foot.
      this.v.fromArray(this.pos, i * 6).sub(ray.origin);
      const body = this.v.angleTo(ray.direction) / 0.014;
      const s = Math.min(tag, body);
      if (s < near) {
        near = s;
        best = t.id;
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
