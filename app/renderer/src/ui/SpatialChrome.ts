import { CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, NoColorSpace, PlaneGeometry, type Intersection, type Object3D, type Raycaster, type Vector2 } from 'three';
import type { CurvedMode } from '../../../shared/types';
import { bend } from '../screens/curve';
import { canvasTexture, makeCanvas, roundRect, UI_FONT } from './canvasKit';
import { glassMesh, setBackdrop, type Backdrop, type GlassMesh } from './glass';

/**
 * The controls round the curved display, laid out as visionOS lays out a window's: under it a
 * window bar to move it by, and beside that a dot that opens into a close button when looked at; a
 * curved handle that shows at a lower corner when you look there; above it the display's name,
 * which opens into Standard · Wide · Ultrawide.
 *
 * Sizes are in visionOS points: an angle, not a length (a point is 1/1360 of the distance), so the
 * controls look the same size however far away the display is.
 */
export const POINTS_PER_METRE = 1360;

/** All in points. `docs/spatial/README.md` says where each figure comes from. */
export const CHROME = {
  corner: 22,
  bar: { width: 144, height: 10, gap: 30 },
  close: { dot: 14, open: 36, gap: 28 },
  /**
   * Handle: its line, how far outside the window's corner it runs, its arms' length, how far from the
   * corner it answers to a look, and how far in over the window (whose own corner stays clickable).
   */
  handle: { line: 11, off: 15, arm: 34, reach: 92, inside: 26 },
  menu: { closedW: 236, openW: 520, height: 52, openH: 76, gap: 28 },
};

export type ChromeAction = { kind: 'close' } | { kind: 'menu' } | { kind: 'mode'; mode: CurvedMode };
export type ChromePart = 'bar' | 'close' | 'menu' | 'handle';

const PLANE = new PlaneGeometry(1, 1);
const MODES: Array<{ mode: CurvedMode; label: string; w: number }> = [
  { mode: 'standard', label: 'Standard', w: 16 },
  { mode: 'wide', label: 'Wide', w: 21 },
  { mode: 'ultrawide', label: 'Ultrawide', w: 32 },
];
const EASE = 14; // per second

const smooth = (t: CanvasTexture): CanvasTexture => {
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  return t;
};
const layer = (c: HTMLCanvasElement, order: number) => {
  const m = new Mesh(PLANE, new MeshBasicMaterial({ map: smooth(canvasTexture(c)), transparent: true, depthWrite: false, toneMapped: false }));
  m.renderOrder = order;
  return m;
};

export class SpatialChrome {
  readonly group = new Group();
  /** Moves the display (Interaction treats it as the screen's pill). */
  readonly bar: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly close: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly menu: GlassMesh;
  /** Lower left, lower right. */
  readonly handles: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  private readonly closeCanvas = makeCanvas(256, 256);
  private readonly menuCanvas = makeCanvas(1560, 228);
  private readonly menuScale = 1560 / CHROME.menu.openW;
  private looked: { part: ChromePart; corner: number; uv: Vector2 | null } | null = null;
  private held: ChromePart | null = null;
  private hoverMode: CurvedMode | 'title' | null = null;
  private open = 0; // the close button, dot → ✕
  private menuT = 0;
  private barT = 0;
  private readonly shown = [0, 0];
  private mode: CurvedMode = 'ultrawide';
  private menuOpen = false;
  private pt = 1 / POINTS_PER_METRE;
  private drawnClose = -1;
  private drawnMenu = '';

  constructor(owner: object) {
    const [bc, bg] = makeCanvas(720, 64);
    bg.fillStyle = '#fff';
    roundRect(bg, 4, 4, 712, 56, 28);
    bg.fill();
    this.bar = layer(bc, 12);
    this.close = layer(this.closeCanvas[0], 12);
    const ink = smooth(canvasTexture(this.menuCanvas[0]));
    ink.colorSpace = NoColorSpace;
    this.menu = glassMesh(PLANE, ink);
    this.menu.material.uniforms.uPane.value.set(CHROME.menu.openW, CHROME.menu.openH);
    this.menu.renderOrder = 12;
    const arc = handleCanvas();
    for (const sx of [-1, 1]) {
      const h = layer(arc, 13);
      h.userData.corner = [sx, -1];
      h.material.opacity = 0;
      h.raycast = cornerOnly;
      this.handles.push(h);
    }
    // Interaction finds the screen, and what was hit, from these.
    for (const m of [this.bar, this.close, this.menu, ...this.handles]) m.userData.screen = owner;
    this.bar.userData.pill = true;
    this.close.userData.chrome = 'close';
    this.menu.userData.chrome = 'menu';
    this.group.add(this.bar, this.close, this.menu, ...this.handles);
  }

  /** What the glass shows blurred: the environment behind it. */
  setBackdrop(b: Backdrop): void {
    setBackdrop(this.menu, b);
  }

  get targets(): Object3D[] {
    return [this.bar, this.close, this.menu, ...this.handles];
  }

  get isMenuOpen(): boolean {
    return this.menuOpen;
  }

  setMode(mode: CurvedMode): void {
    this.mode = mode;
  }

  openMenu(on: boolean): void {
    this.menuOpen = on;
    if (!on) this.hoverMode = null;
  }

  /** What is being looked at (null: none of it), so only that shows. */
  look(part: ChromePart | null, corner = 0, uv: Vector2 | null = null): void {
    this.looked = part ? { part, corner, uv } : null;
    this.hoverMode = part === 'menu' && uv ? (this.menuOpen ? this.modeAt(uv) : 'title') : null;
  }

  /** Being dragged by its bar or a handle: that stays lit while the pointer runs ahead of it. */
  hold(part: ChromePart | null): void {
    this.held = part;
  }

  /** What a click there does. */
  action(part: 'close' | 'menu', uv: Vector2 | null): ChromeAction | null {
    if (part === 'close') return { kind: 'close' };
    if (!this.menuOpen) return { kind: 'menu' };
    const mode = uv ? this.modeAt(uv) : null;
    return mode ? { kind: 'mode', mode } : null;
  }

  private modeAt(uv: Vector2): CurvedMode | null {
    // The open menu fills the canvas: three equal segments.
    const x = uv.x * CHROME.menu.openW - 6;
    const w = (CHROME.menu.openW - 12) / 3;
    const i = Math.floor(x / w);
    return i >= 0 && i < 3 ? MODES[i].mode : null;
  }

  /** Place everything round a display w × h (m) bent to `radius`, `distance` away. */
  place(w: number, h: number, radius: number, distance: number): void {
    const pt = (this.pt = distance / POINTS_PER_METRE);
    const C = CHROME;
    const by = -h / 2 - (C.bar.gap + C.bar.height / 2) * pt;
    const bx = ((C.close.gap + C.close.dot) / 2) * pt; // the dot and the bar centred as a pair
    this.bar.position.set(bx, by, 0);
    this.close.position.set(bx - (C.bar.width / 2 + C.close.gap) * pt, by, 0);
    this.menu.position.set(0, h / 2 + (C.menu.gap + C.menu.height / 2) * pt, 0);
    this.handles.forEach((m, i) => {
      const sx = i ? 1 : -1;
      // The texture's window corner is at its middle (handleCanvas): put that on the display's, a hair in front.
      bend((sx * w) / 2, -h / 2, radius, 4 * pt, m.position);
      m.rotation.y = Number.isFinite(radius) ? -(sx * w) / 2 / radius : 0;
      m.scale.set(sx * C.handle.reach * 2 * pt, C.handle.reach * 2 * pt, 1);
    });
    this.sizeParts();
  }

  private sizeParts(): void {
    const { pt } = this;
    const C = CHROME;
    const grow = 1 + 0.10 * this.barT;
    // The canvas has a 4-pixel margin round the 56-pixel-high bar.
    this.bar.scale.set(C.bar.width * pt * (720 / 712), C.bar.height * pt * (64 / 56) * grow, 1);
    this.close.scale.setScalar(C.close.open * 1.12 * pt);
    this.menu.scale.set(C.menu.openW * pt, C.menu.openH * pt, 1);
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * EASE);
    const ease = (v: number, to: number) => (Math.abs(to - v) < 0.002 ? to : v + (to - v) * k);
    const at = this.held ?? this.looked?.part ?? null;
    this.barT = ease(this.barT, at === 'bar' ? 1 : 0);
    this.open = ease(this.open, at === 'close' ? 1 : 0);
    this.menuT = ease(this.menuT, this.menuOpen ? 1 : 0);
    this.bar.material.opacity = 0.62 + 0.38 * this.barT;
    this.handles.forEach((m, i) => {
      const on = at === 'handle' && (this.looked?.corner ?? 0) === i;
      this.shown[i] = ease(this.shown[i], on ? 1 : 0);
      m.material.opacity = this.shown[i] * 0.95;
    });
    this.sizeParts();
    this.drawClose();
    this.drawMenu();
  }

  private drawClose(): void {
    if (Math.abs(this.drawnClose - this.open) < 1e-3) return;
    this.drawnClose = this.open;
    const [c, g] = this.closeCanvas;
    const full = c.width / 1.12;
    const d = (CHROME.close.dot + (CHROME.close.open - CHROME.close.dot) * this.open) / CHROME.close.open;
    g.clearRect(0, 0, c.width, c.height);
    const r = (full * d) / 2;
    g.globalAlpha = 0.62 + 0.38 * this.open;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(c.width / 2, c.height / 2, r, 0, Math.PI * 2);
    g.fill();
    if (this.open > 0.15) {
      g.globalAlpha = (this.open - 0.15) / 0.85;
      g.strokeStyle = '#2a2c30';
      g.lineWidth = 17;
      g.lineCap = 'round';
      const a = r * 0.36;
      g.beginPath();
      g.moveTo(c.width / 2 - a, c.height / 2 - a);
      g.lineTo(c.width / 2 + a, c.height / 2 + a);
      g.moveTo(c.width / 2 + a, c.height / 2 - a);
      g.lineTo(c.width / 2 - a, c.height / 2 + a);
      g.stroke();
    }
    g.globalAlpha = 1;
    this.close.material.map!.needsUpdate = true;
  }

  /** The glass's shape, and its lettering: red a white plate, green white ink, blue dark ink on a plate (ui/glass.ts). */
  private drawMenu(): void {
    const key = `${this.mode}|${this.hoverMode}|${this.menuT.toFixed(3)}`;
    if (key === this.drawnMenu) return;
    this.drawnMenu = key;
    const [c, g] = this.menuCanvas;
    const s = this.menuScale; // canvas pixels per point
    const M = CHROME.menu;
    const t = this.menuT;
    const pw = M.closedW + (M.openW - 4 - M.closedW) * t;
    const ph = M.height + (M.openH - 4 - M.height) * t;
    const u = this.menu.material.uniforms;
    u.uShape.value.set(pw, ph);
    u.uLift.value = this.hoverMode === 'title' ? 1 : 0;
    const w = pw * s;
    const h = ph * s;
    const x = (c.width - w) / 2;
    const y = (c.height - h) / 2;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'lighter';
    g.textBaseline = 'middle';
    if (t < 0.5) {
      g.globalAlpha = 1 - t * 2;
      g.fillStyle = '#0f0';
      g.font = `600 ${17 * s}px ${UI_FONT}`;
      g.textAlign = 'left';
      const label = 'Mac Virtual Display';
      const tw = g.measureText(label).width;
      const icon = 24 * s;
      const x0 = c.width / 2 - (tw + icon + 9 * s) / 2;
      displayIcon(g, x0, c.height / 2 - 8.5 * s, icon, 17 * s, 1.9 * s);
      g.fillText(label, x0 + icon + 9 * s, c.height / 2 + 0.5 * s);
    } else {
      const seen = t * 2 - 1;
      const seg = (w - 8 * s) / 3;
      MODES.forEach((m, i) => {
        const sx = x + 4 * s + i * seg;
        const on = m.mode === this.mode;
        if (on || this.hoverMode === m.mode) {
          g.globalAlpha = seen * (on ? 1 : 0.16);
          g.fillStyle = '#f00';
          roundRect(g, sx + 1 * s, y + 4 * s, seg - 2 * s, h - 8 * s, (h - 8 * s) / 2);
          g.fill();
        }
        g.globalAlpha = seen;
        g.strokeStyle = g.fillStyle = on ? '#00f' : '#0f0';
        g.lineWidth = 1.9 * s;
        const iw = m.w * 1.12 * s;
        const ih = 15 * s;
        roundRect(g, sx + seg / 2 - iw / 2, c.height / 2 - 18 * s, iw, ih, 3 * s);
        g.stroke();
        g.font = `600 ${14.5 * s}px ${UI_FONT}`;
        g.textAlign = 'center';
        g.fillText(m.label, sx + seg / 2, c.height / 2 + 13 * s);
      });
    }
    g.globalAlpha = 1;
    u.uInk.value.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.bar, this.close, ...this.handles]) {
      m.material.map?.dispose();
      m.material.dispose();
    }
    this.menu.material.uniforms.uInk.value.dispose();
    this.menu.material.dispose();
    this.group.removeFromParent();
  }
}

/** A handle is a square round the window's corner: only a narrow strip of it lies over the window. */
function cornerOnly(this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
  const n = hits.length;
  Mesh.prototype.raycast.call(this, raycaster, hits);
  const { reach, inside } = CHROME.handle;
  const edge = 0.5 - inside / (reach * 2);
  // u runs outwards on both sides (the left one is mirrored), v upwards into the window.
  if (hits.length > n && hits[n].uv && hits[n].uv!.x < edge && hits[n].uv!.y > 1 - edge) hits.length = n;
}

/** A display with its menu bar, for the name above the window. */
function displayIcon(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, line: number): void {
  g.strokeStyle = g.fillStyle;
  g.lineWidth = line;
  roundRect(g, x + line / 2, y + line / 2, w - line, h * 0.78 - line, line * 1.6);
  g.stroke();
  g.beginPath();
  g.lineCap = 'round';
  g.moveTo(x + w * 0.32, y + h - line / 2);
  g.lineTo(x + w * 0.68, y + h - line / 2);
  g.stroke();
}

/** The lower-right handle: a thick line that runs round the window's corner, parallel to it. */
function handleCanvas(): HTMLCanvasElement {
  const N = 512;
  const [c, g] = makeCanvas(N, N);
  const H = CHROME.handle;
  const s = N / (H.reach * 2); // canvas pixels per point; the window's corner is at the middle
  const mid = N / 2;
  const r = (CHROME.corner + H.off) * s;
  const edge = mid + H.off * s;
  g.strokeStyle = '#fff';
  g.lineWidth = H.line * s;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(edge, edge - r - (H.arm - CHROME.corner * 0.5) * s);
  g.lineTo(edge, edge - r);
  g.arc(edge - r, edge - r, r, 0, Math.PI / 2);
  g.lineTo(edge - r - (H.arm - CHROME.corner * 0.5) * s, edge);
  g.stroke();
  return c;
}
