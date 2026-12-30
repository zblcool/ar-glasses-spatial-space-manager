import { type CanvasTexture, Mesh, MeshBasicMaterial, type PerspectiveCamera, PlaneGeometry, type Ray, Scene, Vector3 } from 'three';
import { canvasTexture, makeCanvas, roundRect, UI_FONT } from '../../ui/canvasKit';

/** The panes of light in the hall: the board beside the hologram, the strip before it. A picture drawn in lines and words, with places on it to point at and press. */

export const INK = '#f2fbff';
export const SOFT = 'rgba(206,240,250,0.88)';
export const FAINT = 'rgba(170,215,230,0.66)';
export const LINE = 'rgba(127,230,255,0.28)';

/** A place on a pane (its pixels) that can be pressed, and what it stands for. */
export interface Area {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

type Drawer = { autoClear: boolean; render(s: Scene, c: PerspectiveCamera): void };

export class Pane {
  readonly scene = new Scene();
  /** What can be pressed, as last drawn. */
  areas: Area[] = [];
  protected hot: string | null = null;
  /** Something in the hall stands before it. */
  behind = false;
  protected readonly g: CanvasRenderingContext2D;
  protected readonly map: CanvasTexture;
  protected readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private up = 0;

  /** Its picture's size, and its width in the room (m). */
  constructor(
    readonly W: number,
    readonly H: number,
    readonly wide: number,
  ) {
    const [canvas, g] = makeCanvas(W, H);
    this.g = g;
    this.map = canvasTexture(canvas);
    this.map.anisotropy = 8;
    this.mesh = new Mesh(new PlaneGeometry(wide, (wide * H) / W), new MeshBasicMaterial({ map: this.map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, opacity: 0 }));
    this.mesh.visible = false;
    this.scene.add(this.mesh);
  }

  get visible(): boolean {
    return this.mesh.visible && !this.behind;
  }

  /** Up, whether or not something stands before it. */
  get showing(): boolean {
    return this.mesh.visible;
  }

  /** Its middle (room frame). */
  get middle(): Vector3 {
    return this.mesh.position;
  }

  /** Come up or go, over about a third of a second; is any of it to be seen? */
  protected fade(dt: number, on: boolean): boolean {
    this.up += Math.sign((on ? 1 : 0) - this.up) * Math.min(Math.abs((on ? 1 : 0) - this.up), dt / 0.35);
    this.mesh.visible = this.up > 0;
    this.mesh.material.opacity = this.up;
    if (!this.up) this.hot = null;
    return this.mesh.visible;
  }

  /** The empty pane. */
  protected card(): void {
    const { g, W, H } = this;
    g.clearRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    roundRect(g, 3, 3, W - 6, H - 6, 30);
    g.fillStyle = 'rgba(6,18,26,0.80)';
    g.fill();
    g.strokeStyle = 'rgba(127,230,255,0.45)';
    g.lineWidth = 2;
    g.stroke();
  }

  protected text(t: string, x: number, y: number, font: string, colour: string, align: CanvasTextAlign = 'left', max?: number): void {
    const { g } = this;
    g.font = `${font} ${UI_FONT}`;
    g.fillStyle = colour;
    g.textAlign = align;
    g.fillText(max ? cut(g, t, max) : t, x, y);
    g.textAlign = 'left';
  }

  /** Something to press: lit when pointed at, or on. */
  protected area(id: string, x: number, y: number, w: number, h: number, on = false, r = 12): void {
    this.areas.push({ id, x, y, w, h });
    if (!on && this.hot !== id) return;
    roundRect(this.g, x, y, w, h, r);
    this.g.fillStyle = on ? 'rgba(127,230,255,0.26)' : 'rgba(127,230,255,0.13)';
    this.g.fill();
  }

  /** Where a ray (room frame) meets the pane, and what is there. */
  pick(ray: Ray): { at: Vector3; id: string | null; x: number; y: number } | null {
    if (!this.visible) return null;
    const m = this.mesh;
    m.updateMatrixWorld();
    const n = new Vector3(0, 0, 1).transformDirection(m.matrixWorld);
    const down = n.dot(ray.direction);
    if (Math.abs(down) < 1e-4) return null;
    const t = n.dot(new Vector3().setFromMatrixPosition(m.matrixWorld).sub(ray.origin)) / down;
    if (t <= 0) return null;
    const at = ray.at(t, new Vector3());
    const on = m.worldToLocal(at.clone());
    const x = (on.x / this.wide + 0.5) * this.W;
    const y = (0.5 - on.y / ((this.wide * this.H) / this.W)) * this.H;
    if (x < 0 || x > this.W || y < 0 || y > this.H) return null;
    const a = this.areas.find((a) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h);
    return { at, id: a?.id ?? null, x, y };
  }

  /** The middle of a place on it, in the room (for the tests). */
  spot(id: string, out: Vector3): Vector3 | null {
    const a = this.areas.find((a) => a.id === id);
    if (!a) return null;
    this.mesh.updateMatrixWorld();
    return this.mesh.localToWorld(out.set(((a.x + a.w / 2) / this.W - 0.5) * this.wide, (0.5 - (a.y + a.h / 2) / this.H) * ((this.wide * this.H) / this.W), 0));
  }

  hover(id: string | null): void {
    this.hot = id;
  }

  render(renderer: Drawer, cam: PerspectiveCamera): void {
    if (!this.visible) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, cam);
    renderer.autoClear = auto;
  }
}

/** The text, cut with an ellipsis to fit w (in the font set). */
export function cut(g: CanvasRenderingContext2D, text: string, w: number): string {
  if (g.measureText(text).width <= w) return text;
  let s = text;
  while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

/** The text in lines no wider than w, at most `max` of them (the last cut short). */
export function wrap(g: CanvasRenderingContext2D, text: string, w: number, max: number): string[] {
  const out: string[] = [];
  let line = '';
  const words = text.trim().split(/\s+/);
  for (const [i, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= w || !line) line = next;
    else if (out.length === max - 1) {
      out.push(cut(g, `${line} ${words.slice(i).join(' ')}`, w));
      return out;
    } else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(cut(g, line, w));
  return out;
}
