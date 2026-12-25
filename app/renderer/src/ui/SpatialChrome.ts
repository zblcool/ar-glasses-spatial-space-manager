import { CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, NoColorSpace, PlaneGeometry, type Intersection, type Object3D, type Raycaster, type Vector2 } from 'three';
import type { CurvedMode } from '../../../shared/types';
import { bend } from '../screens/curve';
import { canvasTexture, makeCanvas, roundRect, UI_FONT } from './canvasKit';
import { glassMesh, setBackdrop, type Backdrop, type DisplayBehind, type GlassMesh } from './glass';

/**
 * The controls round the curved display, laid out as visionOS lays out a window's: under it a
 * window bar to move it by, and beside that a dot that opens into a close button when looked at; a
 * curved handle that shows at a lower corner when you look there; above it the display's name. Tapped,
 * that turns white and drops a glass menu over the display: Standard, Wide, Ultrawide.
 *
 * Sizes are in visionOS points: an angle, not a length (a point is 1/1360 of the distance), so the
 * controls look the same size however far away the display is.
 */
export const POINTS_PER_METRE = 1360;

/** All in points. `docs/spatial/README.md` says where each figure comes from. */
export const CHROME = {
  corner: 10,
  bar: { width: 140, height: 10, gap: 26 },
  close: { dot: 14, open: 36, gap: 25 },
  /**
   * Handle: its line, its bend, how far outside the window's corner it runs, its arms' length, how far from
   * the corner it answers to a look, and how far in over the window (whose own corner stays clickable).
   */
  handle: { line: 11, bend: 37, off: 15, arm: 23, reach: 92, inside: 26 },
  /** The name: `gap` above the display; its badge, text and chevron, from its left end. */
  name: { width: 250, height: 44, gap: 18, badge: 23, text: 50, chevron: 227 },
  /** The menu: `gap` under the name, `front` of the display. */
  menu: { width: 324, row: 59, pad: 4, gap: 14, front: 8, corner: 24, tick: 30, text: 49, icon: 268, inset: 10 },
};
const MENU_H = CHROME.menu.row * 3 + CHROME.menu.pad * 2;
/** Clear pixels round the name's glass, for its smooth edge (points). */
const MARGIN = 4;

/** Seconds: the menu comes out (`opens`), and goes (`shuts`), as in Apple's film of it. */
const MENU_S = { opens: 0.2, shuts: 0.09 };

export type ChromeAction = { kind: 'close' } | { kind: 'menu' } | { kind: 'mode'; mode: CurvedMode };
/** What of the controls a pointer is on: `menu` is the name, `shapes` the menu under it. */
export type ChromePart = 'bar' | 'close' | 'menu' | 'shapes' | 'handle';
export type ChromeButton = 'close' | 'menu' | 'shapes';

const PLANE = new PlaneGeometry(1, 1);
/** Width, and how far its long sides bow in, of each shape's sign (points; all 20 high). */
const MODES: Array<{ mode: CurvedMode; label: string; w: number; bow: number }> = [
  { mode: 'standard', label: 'Standard', w: 26, bow: 0 },
  { mode: 'wide', label: 'Wide', w: 33, bow: 3 },
  { mode: 'ultrawide', label: 'Ultrawide', w: 47, bow: 4 },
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
  /** The display's name, which opens and shuts the menu. */
  readonly menu: GlassMesh;
  readonly shapes: GlassMesh;
  /** Lower left, lower right. */
  readonly handles: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  private readonly closeCanvas = makeCanvas(256, 256);
  /** Four pixels to a point. */
  private readonly nameCanvas = makeCanvas((CHROME.name.width + MARGIN * 2) * 4, (CHROME.name.height + MARGIN * 2) * 4);
  private readonly shapesCanvas = makeCanvas(CHROME.menu.width * 4, MENU_H * 4);
  private looked: { part: ChromePart; corner: number; uv: Vector2 | null } | null = null;
  private held: ChromePart | null = null;
  private hoverMode: CurvedMode | 'title' | null = null;
  private open = 0; // the close button, dot → ✕
  private menuT = 0; // the menu, shut → open
  private there = 1; // all of it, gone → there
  private connecting = false;
  private barT = 0;
  private readonly shown = [0, 0];
  private mode: CurvedMode = 'ultrawide';
  private menuOpen = false;
  private pt = 1 / POINTS_PER_METRE;
  private edge = 0.5; // the display's upper one, over its middle (m)
  private drawnClose = -1;
  private drawnName = '';
  private drawnShapes = '';

  constructor(owner: object) {
    const [bc, bg] = makeCanvas(720, 64);
    bg.fillStyle = '#fff';
    roundRect(bg, 4, 4, 712, 56, 28);
    bg.fill();
    this.bar = layer(bc, 12);
    this.close = layer(this.closeCanvas[0], 12);
    const ink = (c: HTMLCanvasElement) => {
      const t = smooth(canvasTexture(c));
      t.colorSpace = NoColorSpace;
      return t;
    };
    const N = CHROME.name;
    this.menu = glassMesh(PLANE, ink(this.nameCanvas[0]));
    let u = this.menu.material.uniforms;
    u.uPane.value.set(N.width + MARGIN * 2, N.height + MARGIN * 2);
    u.uShape.value.set(N.width, N.height);
    u.uRadius.value = N.height / 2;
    this.menu.renderOrder = 12;
    this.shapes = glassMesh(PLANE, ink(this.shapesCanvas[0]), true);
    u = this.shapes.material.uniforms;
    u.uPane.value.set(CHROME.menu.width, MENU_H);
    u.uShape.value.set(CHROME.menu.width, MENU_H);
    u.uRadius.value = CHROME.menu.corner;
    this.shapes.renderOrder = 14;
    this.shapes.visible = false;
    const arc = handleCanvas();
    for (const sx of [-1, 1]) {
      const h = layer(arc, 13);
      h.userData.corner = [sx, -1];
      h.material.opacity = 0;
      h.raycast = cornerOnly;
      this.handles.push(h);
    }
    // Interaction finds the screen, and what was hit, from these.
    for (const m of [this.bar, this.close, this.menu, this.shapes, ...this.handles]) m.userData.screen = owner;
    this.bar.userData.pill = true;
    this.close.userData.chrome = 'close';
    this.menu.userData.chrome = 'menu';
    this.shapes.userData.chrome = 'shapes';
    this.group.add(this.bar, this.close, this.menu, this.shapes, ...this.handles);
  }

  /** What the glass shows blurred: the environment behind it, and for the menu the display's own picture. */
  setBackdrop(b: Backdrop, d: DisplayBehind): void {
    setBackdrop(this.menu, b);
    setBackdrop(this.shapes, b);
    setBackdrop(this.shapes, d);
  }

  /** What a pointer can take hold of or press now: nothing while the controls are away. */
  get targets(): Object3D[] {
    if (this.there < 0.5 || this.connecting) return [];
    return [this.bar, this.close, this.menu, ...(this.menuOpen ? [this.shapes] : []), ...this.handles];
  }

  get isMenuOpen(): boolean {
    return this.menuOpen;
  }

  /** The menu can be seen (open, or on its way in or out): what it stands before must be kept up to date. */
  get menuShows(): boolean {
    return this.menuOpen || this.menuT > 0;
  }

  setMode(mode: CurvedMode): void {
    this.mode = mode;
  }

  openMenu(on: boolean): void {
    this.menuOpen = on;
    if (!on) this.hoverMode = null;
  }

  /** All the controls, faded (0: away … 1: there): away while the display appears or changes shape. */
  fade(there: number): void {
    this.there = there;
  }

  /** Waiting for the computer's picture: only its name shows, saying so, where the display will be. */
  setConnecting(on: boolean): void {
    this.connecting = on;
  }

  /** What is being looked at (null: none of it), so only that shows. */
  look(part: ChromePart | null, corner = 0, uv: Vector2 | null = null): void {
    this.looked = part ? { part, corner, uv } : null;
    this.hoverMode = part === 'menu' ? 'title' : part === 'shapes' && uv ? this.modeAt(uv) : null;
  }

  /** Being dragged by its bar or a handle: that stays lit while the pointer runs ahead of it. */
  hold(part: ChromePart | null): void {
    this.held = part;
  }

  /** What a click there does. */
  action(part: ChromeButton, uv: Vector2 | null): ChromeAction | null {
    if (part !== 'shapes') return { kind: part };
    const mode = uv ? this.modeAt(uv) : null;
    return mode ? { kind: 'mode', mode } : null;
  }

  private modeAt(uv: Vector2): CurvedMode | null {
    const i = Math.floor(((1 - uv.y) * MENU_H - CHROME.menu.pad) / CHROME.menu.row);
    return MODES[Math.min(2, Math.max(0, i))].mode;
  }

  /** Place everything round a display w × h (m) bent to `radius`, `distance` away. */
  place(w: number, h: number, radius: number, distance: number): void {
    const pt = (this.pt = distance / POINTS_PER_METRE);
    const C = CHROME;
    const by = -h / 2 - (C.bar.gap + C.bar.height / 2) * pt;
    this.bar.position.set(0, by, 0); // the bar in the middle, the dot beside it
    this.close.position.set(-(C.bar.width / 2 + C.close.gap + C.close.dot / 2) * pt, by, 0);
    this.edge = h / 2;
    this.handles.forEach((m, i) => {
      const sx = i ? 1 : -1;
      // The texture's window corner is at its middle (handleCanvas): put that on the display's, a hair in front.
      bend((sx * w) / 2, -h / 2, radius, 4 * pt, m.position);
      m.rotation.y = Number.isFinite(radius) ? -(sx * w) / 2 / radius : 0;
      m.scale.set(sx * C.handle.reach * 2 * pt, C.handle.reach * 2 * pt, 1);
    });
    this.sizeParts();
  }

  private out(): number {
    return 1 - Math.pow(1 - this.menuT, 1.6);
  }

  private sizeParts(): void {
    const { pt } = this;
    const C = CHROME;
    const grow = 1 + 0.10 * this.barT;
    // The canvas has a 4-pixel margin round the 56-pixel-high bar.
    this.bar.scale.set(C.bar.width * pt * (720 / 712), C.bar.height * pt * (64 / 56) * grow, 1);
    this.close.scale.setScalar(C.close.open * 1.12 * pt);
    this.menu.scale.set((C.name.width + MARGIN * 2) * pt, (C.name.height + MARGIN * 2) * pt, 1);
    this.menu.position.set(0, this.connecting ? -this.edge : this.edge + (C.name.gap + C.name.height / 2) * pt, 0);
    // The menu grows out of the middle of its top edge.
    const k = 0.35 + 0.65 * this.out();
    this.shapes.scale.set(C.menu.width * k * pt, MENU_H * k * pt, 1);
    this.shapes.position.set(0, this.edge + (C.name.gap - C.menu.gap - (MENU_H * k) / 2) * pt, C.menu.front * pt);
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * EASE);
    const ease = (v: number, to: number) => (Math.abs(to - v) < 0.002 ? to : v + (to - v) * k);
    const at = this.held ?? this.looked?.part ?? null;
    this.barT = ease(this.barT, at === 'bar' ? 1 : 0);
    this.open = ease(this.open, at === 'close' ? 1 : 0);
    this.menuT = Math.min(1, Math.max(0, this.menuT + (this.menuOpen ? dt / MENU_S.opens : -dt / MENU_S.shuts)));
    const there = this.connecting ? 0 : this.there;
    this.bar.material.opacity = (0.62 + 0.38 * this.barT) * there;
    this.close.material.opacity = there;
    this.menu.material.uniforms.uOpacity.value = this.connecting ? 1 : this.there;
    this.shapes.material.uniforms.uOpacity.value = this.menuT * there;
    this.shapes.visible = this.menuT > 0;
    this.handles.forEach((m, i) => {
      const on = at === 'handle' && (this.looked?.corner ?? 0) === i;
      this.shown[i] = ease(this.shown[i], on ? 1 : 0);
      m.material.opacity = this.shown[i] * 0.95 * there;
    });
    this.sizeParts();
    this.drawClose();
    this.drawName();
    if (this.shapes.visible) this.drawShapes();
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

  /** The name on its glass (ink: ui/glass.ts); as the menu opens it turns into dark lettering on a white plate. */
  private drawName(): void {
    const N = CHROME.name;
    const t = this.connecting ? 0 : this.menuT;
    const u = this.menu.material.uniforms;
    u.uPlate.value = t;
    u.uLift.value = this.hoverMode === 'title' ? 1 : 0;
    u.uBadge.value.set(N.badge - N.width / 2, 0, this.connecting ? 0 : 15);
    const key = `${this.connecting}|${t.toFixed(3)}`;
    if (key === this.drawnName) return;
    this.drawnName = key;
    const [c, g] = this.nameCanvas;
    begin(g, c);
    g.translate(MARGIN, MARGIN + N.height / 2);
    g.font = `500 17px ${UI_FONT}`;
    if (this.connecting) {
      g.textAlign = 'center';
      g.fillStyle = '#0f0';
      g.fillText('Connecting…', N.width / 2, 0.5);
    } else {
      g.fillStyle = g.strokeStyle = '#0f0';
      badgeSign(g, N.badge, 0);
      for (const [ink, seen] of [['#0f0', 1 - t], ['#00f', t]] as const) {
        if (seen <= 0) continue;
        g.fillStyle = g.strokeStyle = ink;
        g.globalAlpha = seen;
        fitText(g, 'Mac Virtual Display', N.text, 0.5, 158);
        // The chevron: › shut, ⌄ open.
        g.globalAlpha = seen * 0.6;
        g.lineWidth = 1.7;
        g.beginPath();
        if (ink === '#0f0') {
          g.moveTo(N.chevron - 2, -4.6);
          g.lineTo(N.chevron + 2.4, 0);
          g.lineTo(N.chevron - 2, 4.6);
        } else {
          g.moveTo(N.chevron - 4.6, -1.8);
          g.lineTo(N.chevron, 2.6);
          g.lineTo(N.chevron + 4.6, -1.8);
        }
        g.stroke();
      }
    }
    u.uInk.value.needsUpdate = true;
  }

  /** The menu: a tick, a name and a sign to each shape, the one pointed at on a lighter patch. */
  private drawShapes(): void {
    const key = `${this.mode}|${this.hoverMode}`;
    if (key === this.drawnShapes) return;
    this.drawnShapes = key;
    const [c, g] = this.shapesCanvas;
    const M = CHROME.menu;
    begin(g, c);
    MODES.forEach((m, i) => {
      const y = M.pad + (i + 0.5) * M.row;
      if (this.hoverMode === m.mode) {
        g.globalAlpha = 0.075;
        g.fillStyle = '#f00';
        roundRect(g, M.inset, y - M.row / 2 + 4, M.width - M.inset * 2, M.row - 8, 16);
        g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = g.strokeStyle = '#0f0';
      g.font = `500 17px ${UI_FONT}`;
      g.fillText(m.label, M.text, y + 0.5);
      if (m.mode === this.mode) {
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(M.tick - 6, y + 0.6);
        g.lineTo(M.tick - 2, y + 5.4);
        g.lineTo(M.tick + 6, y - 6);
        g.stroke();
      }
      shapeSign(g, M.icon, y, m.w, 20, m.bow);
    });
    this.shapes.material.uniforms.uInk.value.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.bar, this.close, ...this.handles]) {
      m.material.map?.dispose();
      m.material.dispose();
    }
    for (const m of [this.menu, this.shapes]) {
      m.material.uniforms.uInk.value.dispose();
      m.material.dispose();
    }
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

/** An empty ink canvas, to be drawn on in points. */
function begin(g: CanvasRenderingContext2D, c: HTMLCanvasElement): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'lighter';
  g.scale(4, 4);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.lineCap = g.lineJoin = 'round';
}

/** Text no wider than `max`, whatever font the machine has: made narrower, not cut. */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number): void {
  g.fillText(text, x, y, max);
}

/** On the name's blue badge: a laptop, and a headset before it. */
function badgeSign(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save();
  g.translate(x - 0.4, y);
  g.scale(1.14, 1.14);
  x = y = 0;
  g.lineWidth = 1.5;
  g.beginPath();
  // The laptop's lid, open at the lower right where the headset is, and its base.
  g.moveTo(x - 0.5, y + 4);
  g.lineTo(x - 9, y + 4);
  g.moveTo(x - 6.4, y + 4);
  g.lineTo(x - 6.4, y - 4.2);
  g.quadraticCurveTo(x - 6.4, y - 5.6, x - 5, y - 5.6);
  g.lineTo(x + 4, y - 5.6);
  g.quadraticCurveTo(x + 5.4, y - 5.6, x + 5.4, y - 4.2);
  g.lineTo(x + 5.4, y - 2.6);
  g.stroke();
  // The headset: a visor with a dip for the nose.
  g.beginPath();
  g.moveTo(x + 3.2, y);
  g.lineTo(x + 7, y);
  g.bezierCurveTo(x + 10.2, y, x + 10.6, y + 5.4, x + 8, y + 5.6);
  g.bezierCurveTo(x + 6.4, y + 5.6, x + 6.2, y + 4.2, x + 5.1, y + 4.2);
  g.bezierCurveTo(x + 4, y + 4.2, x + 3.8, y + 5.6, x + 2.2, y + 5.6);
  g.bezierCurveTo(x - 0.4, y + 5.4, x, y, x + 3.2, y);
  g.stroke();
  g.restore();
}

/** A shape's sign: the display as seen from the front, its long sides bowed in if it is curved. */
function shapeSign(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, bow: number): void {
  const l = x - w / 2;
  const r = x + w / 2;
  const t = y - h / 2;
  const b = y + h / 2;
  const k = bow ? 1.4 : 3.2; // corners
  g.lineWidth = 1.7;
  g.beginPath();
  g.moveTo(l + k, t + (bow ? k * 0.4 : 0));
  g.quadraticCurveTo(x, t + bow * 2, r - k, t + (bow ? k * 0.4 : 0));
  g.quadraticCurveTo(r, t, r, t + k);
  g.lineTo(r, b - k);
  g.quadraticCurveTo(r, b, r - k, b - (bow ? k * 0.4 : 0));
  g.quadraticCurveTo(x, b - bow * 2, l + k, b - (bow ? k * 0.4 : 0));
  g.quadraticCurveTo(l, b, l, b - k);
  g.lineTo(l, t + k);
  g.quadraticCurveTo(l, t, l + k, t + (bow ? k * 0.4 : 0));
  g.closePath();
  g.globalAlpha = 0.18;
  g.fill();
  g.globalAlpha = 1;
  g.stroke();
}

/** The lower-right handle: a thick line that runs round the window's corner, parallel to it. */
function handleCanvas(): HTMLCanvasElement {
  const N = 512;
  const [c, g] = makeCanvas(N, N);
  const H = CHROME.handle;
  const s = N / (H.reach * 2); // canvas pixels per point; the window's corner is at the middle
  const mid = N / 2;
  const r = H.bend * s;
  const edge = mid + H.off * s;
  g.strokeStyle = '#fff';
  g.lineWidth = H.line * s;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(edge, edge - r - H.arm * s);
  g.lineTo(edge, edge - r);
  g.arc(edge - r, edge - r, r, 0, Math.PI / 2);
  g.lineTo(edge - r - H.arm * s, edge);
  g.stroke();
  return c;
}
