import {
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Plane,
  Quaternion,
  RingGeometry,
  Sphere,
  Texture,
  Vector2,
  Vector3,
  type Material,
  type Raycaster,
} from 'three';
import type { ModelLayout } from '../../../shared/types';
import { directionFromAngles } from '../screens/VirtualScreen';
import { canvasTexture, drawIcon, glassCard, makeCanvas, roundRect, UI_FONT, type IconName } from '../ui/canvasKit';
import { findParts, type Part } from './Exploder';

export const DEFAULT_MODEL_LAYOUT: ModelLayout = { yaw: 0, pitch: -10, distance: 1.5, size: 0.5, turn: -60, tilt: 12, explode: 0, spin: false };

export const MODEL_LIMITS = { minSize: 0.05, maxSize: 20, minDistance: 0.35, maxDistance: 40, maxPitch: 80, maxTilt: 90 };

/** Buttons on the toolbar under the model. */
export type ToolbarItem = 'explode' | 'slider' | 'spin' | 'reset' | 'close';
/** What a ray hit: the model itself, its name pill, the turntable ring, or the toolbar. */
export type ModelPart = 'body' | 'pill' | 'ring' | 'toolbar';

export interface ModelHit {
  part: ModelPart;
  point: Vector3;
  distance: number;
  /** On the pill / toolbar. */
  uv: Vector2 | null;
  /** The piece of the model under the ray (body hits). */
  piece: Part | null;
}

const TB_W = 1260;
const TB_H = 150;
const ITEMS: Array<{ item: ToolbarItem; x: number; w: number }> = [
  { item: 'explode', x: 14, w: 280 },
  { item: 'slider', x: 304, w: 420 },
  { item: 'spin', x: 734, w: 190 },
  { item: 'reset', x: 934, w: 210 },
  { item: 'close', x: 1154, w: 92 },
];
const SLIDER = ITEMS[1];
const TRACK = { x0: SLIDER.x + 36, x1: SLIDER.x + SLIDER.w - 112 };
const PILL_W = 760;
const PILL_H = 112;
const CREDIT_W = 1100;
const CREDIT_H = 64;
const PLANE = new PlaneGeometry(1, 1);
/** Exploded view eases toward its target at this rate (1/s). */
const EXPLODE_RATE = 4;
const SPIN_DEG_PER_S = 24;
/** Above this many triangles, picking uses the parts' boxes instead of their triangles. */
const PRECISE_PICK_TRIANGLES = 300_000;
const HIGHLIGHT = new Color(0x1d4a8f);
/** Radius of the drawn ring on its plane (226 px of 512). */
const RING_R = 226 / 512;

function ringTexture(): CanvasTexture {
  const [c, g] = makeCanvas(512, 512);
  const r = 226;
  g.translate(256, 256);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 9;
  g.shadowColor = 'rgba(0,0,0,0.4)';
  g.shadowBlur = 10;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.stroke();
  // Arrow heads around the ring: it turns.
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i * Math.PI) / 2);
    g.beginPath();
    g.moveTo(r + 22, -6);
    g.lineTo(r - 22, -6);
    g.lineTo(r, 30);
    g.closePath();
    g.fill();
    g.restore();
  }
  // Tick marks every 30° so a turn is visible.
  g.strokeStyle = 'rgba(255,255,255,0.45)';
  g.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.beginPath();
    g.moveTo(Math.cos(a) * (r - 26), Math.sin(a) * (r - 26));
    g.lineTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
    g.stroke();
  }
  return canvasTexture(c);
}

type Lit = Material & { emissive?: Color };

/**
 * A 3D model floating in the workspace, placed like a screen (yaw, pitch,
 * distance) so it moves the same way: drag it (or its name pill) with the
 * mouse or a pinch, push / pull the hand to send it back / bring it in. The
 * ring under it is a turntable: drag it to turn and tilt the model. The
 * toolbar below has the exploded view (toggle + slider), spin, reset and close.
 */
export class ModelObject {
  /** Placed in the workspace; faces the user around the vertical axis only, so the model stays upright. */
  readonly group = new Group();
  readonly pill: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly toolbar: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** Attribution line under the toolbar (CC licenses require credit). */
  private readonly creditLabel: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly creditCanvas = makeCanvas(CREDIT_W, CREDIT_H);
  private readonly spinner = new Group();
  private readonly fit = new Group();
  private readonly ring = new Group();
  private readonly ringHit: Mesh;
  private readonly pillCanvas = makeCanvas(PILL_W, PILL_H);
  private readonly tbCanvas = makeCanvas(TB_W, TB_H);
  private root: Object3D | null = null;
  private parts: Part[] = [];
  private centre = new Vector3();
  /** Bounding-sphere radius of the model, in its own units. */
  private radius = 1;
  private triangles = 0;
  /** The explode amount on screen (eases toward layout.explode). */
  private shown = 0;
  private hoverPiece: Part | null = null;
  private hoverItem: ToolbarItem | null = null;
  private pillKey = '';
  private tbKey = '';
  name = '';
  layout: ModelLayout;

  constructor(
    /** "demo", "file", "lib:<name>", "drop" (see Prefs.modelSet). */
    readonly id: string,
    layout: ModelLayout | undefined,
    private readonly onChange: () => void,
  ) {
    this.layout = { ...DEFAULT_MODEL_LAYOUT, ...layout };
    this.shown = this.layout.explode;

    const ringVis = new Mesh(PLANE, new MeshBasicMaterial({ map: ringTexture(), transparent: true, depthWrite: false, toneMapped: false }));
    this.ringHit = new Mesh(new RingGeometry(0.3, 0.5, 48), new MeshBasicMaterial({ visible: false }));
    this.ring.add(ringVis, this.ringHit);

    this.pill = new Mesh(PLANE, new MeshBasicMaterial({ map: canvasTexture(this.pillCanvas[0]), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.pill.renderOrder = 20;
    this.toolbar = new Mesh(PLANE, new MeshBasicMaterial({ map: canvasTexture(this.tbCanvas[0]), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.toolbar.renderOrder = 20;
    this.creditLabel = new Mesh(PLANE, new MeshBasicMaterial({ map: canvasTexture(this.creditCanvas[0]), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.creditLabel.renderOrder = 20;
    this.creditLabel.visible = false;

    // Lights only matter for the model (everything else is unlit); they go with it.
    const hemi = new HemisphereLight(0xffffff, 0x404858, 1.4);
    const key = new DirectionalLight(0xffffff, 2.0);
    key.position.set(1.2, 2.4, 2.0);
    key.target = this.group;

    this.spinner.add(this.fit);
    this.group.add(this.spinner, this.ring, this.pill, this.toolbar, this.creditLabel, hemi, key);
    this.group.visible = false;
    this.apply();
  }

  get visible(): boolean {
    return this.group.visible;
  }

  set visible(on: boolean) {
    this.group.visible = on;
    if (!on) this.hover(null);
  }

  get loaded(): boolean {
    return !!this.root;
  }

  get partCount(): number {
    return this.parts.length;
  }

  /** Show who made the model (e.g. "by Anton Sereda · CC-BY-NC-4.0"); empty hides the line. */
  setCredit(text: string): void {
    const [c, g] = this.creditCanvas;
    g.clearRect(0, 0, c.width, c.height);
    this.creditLabel.visible = !!text;
    if (!text) return;
    g.font = `400 38px ${UI_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 8;
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(text, c.width / 2, c.height / 2, c.width - 20);
    (this.creditLabel.material.map as CanvasTexture).needsUpdate = true;
  }

  /** Show a new model (the old one is disposed). */
  setModel(root: Object3D, name: string): void {
    if (this.root) {
      this.hover(null);
      disposeTree(this.root);
      this.root.removeFromParent();
    }
    root.updateMatrixWorld(true);
    this.parts = findParts(root);
    this.triangles = this.parts.reduce((n, p) => n + (p.obj instanceof Mesh ? (p.obj.geometry.index?.count ?? p.obj.geometry.attributes.position.count) / 3 : 0), 0);
    const box = new Box3().setFromObject(root);
    const sphere = box.getBoundingSphere(new Sphere());
    this.centre.copy(sphere.center);
    this.radius = sphere.radius > 0 && Number.isFinite(sphere.radius) ? sphere.radius : 1;
    this.root = root;
    this.name = name;
    this.fit.add(root);
    this.shown = this.layout.explode;
    this.placeParts();
    this.apply();
  }

  // ---- placement ----------------------------------------------------------

  /** Clamp the layout and push it into the scene graph. */
  apply(): void {
    const l = this.layout;
    l.size = MathUtils.clamp(l.size, MODEL_LIMITS.minSize, MODEL_LIMITS.maxSize);
    l.distance = MathUtils.clamp(l.distance, MODEL_LIMITS.minDistance, MODEL_LIMITS.maxDistance);
    l.pitch = MathUtils.clamp(l.pitch, -MODEL_LIMITS.maxPitch, MODEL_LIMITS.maxPitch);
    l.tilt = MathUtils.clamp(l.tilt, -MODEL_LIMITS.maxTilt, MODEL_LIMITS.maxTilt);
    l.yaw = wrap(l.yaw);
    l.turn = wrap(l.turn);
    l.explode = MathUtils.clamp(l.explode, 0, 1);

    this.group.position.copy(directionFromAngles(l.yaw, l.pitch)).multiplyScalar(l.distance);
    this.group.rotation.set(0, MathUtils.degToRad(l.yaw), 0);
    this.spinner.rotation.set(MathUtils.degToRad(l.tilt), MathUtils.degToRad(l.turn), 0);
    const s = l.size / 2 / this.radius;
    this.fit.scale.setScalar(s);
    this.fit.position.copy(this.centre).multiplyScalar(-s);

    // Chrome keeps about the same angular size, but never dwarfs a small model.
    const r = l.size / 2;
    const chrome = (perMetre: number, ofSize: number) => Math.min(perMetre * l.distance, ofSize * l.size);
    const tilt = MathUtils.degToRad(l.pitch); // the pill and toolbar lean toward the eye
    const rr = r * 1.08;
    this.ring.position.set(0, -r * 1.02, 0);
    this.ring.scale.setScalar(rr / RING_R);
    this.ring.rotation.set(-Math.PI / 2, 0, MathUtils.degToRad(l.turn), 'XYZ');

    const pillH = chrome(0.042, 0.3);
    this.pill.scale.set(pillH * (PILL_W / PILL_H), pillH, 1);
    this.pill.position.set(0, r * (1 + 0.5 * this.shown) + pillH * 0.8, 0);
    this.pill.rotation.set(tilt, 0, 0);

    const tbH = chrome(0.045, 0.3);
    this.toolbar.scale.set(tbH * (TB_W / TB_H), tbH, 1);
    // Below the ring and a little toward you, clear of the ring's front edge (which is grabbed to turn).
    this.toolbar.position.set(0, -r * 1.02 - tbH * 1.6, rr * 0.5);
    this.toolbar.rotation.set(tilt, 0, 0);

    const cH = tbH * 0.4;
    this.creditLabel.scale.set(cH * (CREDIT_W / CREDIT_H), cH, 1);
    this.creditLabel.position.set(0, this.toolbar.position.y - tbH * 0.5 - cH * 0.8, rr * 0.5);
    this.creditLabel.rotation.set(tilt, 0, 0);
  }

  dispose(): void {
    if (this.root) disposeTree(this.root);
    for (const m of [this.pill, this.toolbar, this.creditLabel, ...this.ring.children]) {
      const mat = (m as Mesh<PlaneGeometry, MeshBasicMaterial>).material;
      mat.map?.dispose();
      mat.dispose();
    }
    this.group.removeFromParent();
  }

  /** Per frame: ease the exploded view, spin, refresh the pill and toolbar. */
  update(dt: number): void {
    if (!this.group.visible) return;
    let dirty = false;
    if (this.layout.spin) {
      this.layout.turn += SPIN_DEG_PER_S * dt;
      dirty = true;
    }
    const target = this.layout.explode;
    if (this.shown !== target) {
      this.shown += (target - this.shown) * (1 - Math.exp(-dt * EXPLODE_RATE));
      if (Math.abs(this.shown - target) < 0.002) this.shown = target;
      this.placeParts();
      dirty = true;
    }
    if (dirty) this.apply();
    this.redrawPill();
    this.redrawToolbar();
  }

  private placeParts(): void {
    const k = this.shown * this.shown * (3 - 2 * this.shown);
    for (const p of this.parts) p.obj.position.copy(p.base).addScaledVector(p.offset, k);
  }

  // ---- actions --------------------------------------------------------------

  /** Set the explode amount (0..1); `immediate` skips the easing (slider drags). */
  setExplode(v: number, immediate = false): void {
    this.layout.explode = MathUtils.clamp(v, 0, 1);
    if (immediate) {
      this.shown = this.layout.explode;
      this.placeParts();
      this.apply();
    }
    this.onChange();
  }

  toggleExplode(): void {
    this.setExplode(this.layout.explode >= 0.5 ? 0 : 1);
  }

  toggleSpin(): void {
    this.layout.spin = !this.layout.spin;
    this.onChange();
  }

  /** Turn by a drag: horizontal = turntable, vertical = tilt toward / away from you. */
  rotateBy(dTurn: number, dTilt: number): void {
    this.layout.spin = false;
    this.layout.turn += dTurn;
    this.layout.tilt += dTilt;
    this.apply();
    this.onChange();
  }

  /** Back to the default view of the model (it stays where it is and keeps its size). */
  resetView(): void {
    Object.assign(this.layout, { turn: DEFAULT_MODEL_LAYOUT.turn, tilt: DEFAULT_MODEL_LAYOUT.tilt, explode: 0, spin: false });
    this.apply();
    this.onChange();
  }

  scaleBy(k: number): void {
    this.layout.size *= k;
    this.apply();
    this.onChange();
  }

  /** Call after changing the layout from outside (moves); persists. */
  changed(): void {
    this.onChange();
  }

  // ---- picking ----------------------------------------------------------------

  pick(raycaster: Raycaster): ModelHit | null {
    if (!this.group.visible) return null;
    // Pill and toolbar draw on top of everything, so they win.
    const ui = this.pickUi(raycaster);
    if (ui) return ui;
    let best: ModelHit | null = null;
    const ring = raycaster.intersectObject(this.ringHit, false)[0];
    if (ring) best = { part: 'ring', point: ring.point, distance: ring.distance, uv: null, piece: null };
    const body = this.pickBody(raycaster);
    if (body && (!best || body.distance < best.distance)) best = body;
    return best;
  }

  /** The pill or the toolbar only (cheap: for snapping a hand ray to controls). */
  pickUi(raycaster: Raycaster): ModelHit | null {
    if (!this.group.visible) return null;
    const ui = raycaster.intersectObjects([this.toolbar, this.pill], false)[0];
    return ui ? { part: ui.object === this.toolbar ? 'toolbar' : 'pill', point: ui.point, distance: ui.distance, uv: ui.uv ?? null, piece: null } : null;
  }

  private pickBody(raycaster: Raycaster): ModelHit | null {
    if (!this.root) return null;
    const precise = this.triangles <= PRECISE_PICK_TRIANGLES;
    let best: ModelHit | null = null;
    const box = new Box3();
    const p = new Vector3();
    for (const part of this.parts) {
      if (precise && part.obj instanceof Mesh) {
        const h = raycaster.intersectObject(part.obj, false)[0];
        if (h && (!best || h.distance < best.distance)) best = { part: 'body', point: h.point, distance: h.distance, uv: null, piece: part };
      } else {
        box.copy(part.box).applyMatrix4(part.obj.matrixWorld);
        if (raycaster.ray.intersectBox(box, p)) {
          const d = p.distanceTo(raycaster.ray.origin);
          if (!best || d < best.distance) best = { part: 'body', point: p.clone(), distance: d, uv: null, piece: part };
        }
      }
    }
    return best;
  }

  /** Hover feedback: highlight the piece under the ray, or the toolbar button. */
  hover(hit: ModelHit | null): void {
    const piece = hit?.part === 'body' ? hit.piece : null;
    if (piece !== this.hoverPiece) {
      if (this.hoverPiece) highlight(this.hoverPiece, false);
      this.hoverPiece = piece;
      if (piece) highlight(piece, true);
    }
    this.hoverItem = hit?.part === 'toolbar' && hit.uv ? this.toolbarAt(hit.uv) : null;
  }

  toolbarAt(uv: Vector2): ToolbarItem | null {
    const x = uv.x * TB_W;
    const y = (1 - uv.y) * TB_H;
    if (y < 8 || y > TB_H - 8) return null;
    return ITEMS.find((i) => x >= i.x && x <= i.x + i.w)?.item ?? null;
  }

  /** Explode amount under a toolbar uv (on the slider's track). */
  sliderValue(uv: Vector2): number {
    return MathUtils.clamp((uv.x * TB_W - TRACK.x0) / (TRACK.x1 - TRACK.x0), 0, 1);
  }

  /** Toolbar uv of a world point on its plane (for slider drags that leave the toolbar). */
  toolbarUv(raycaster: Raycaster): Vector2 | null {
    const n = new Vector3(0, 0, 1).applyQuaternion(this.toolbar.getWorldQuaternion(new Quaternion()));
    const plane = new Plane().setFromNormalAndCoplanarPoint(n, this.toolbar.getWorldPosition(new Vector3()));
    const p = raycaster.ray.intersectPlane(plane, new Vector3());
    if (!p) return null;
    const local = this.toolbar.worldToLocal(p);
    return new Vector2(local.x + 0.5, local.y + 0.5);
  }

  // ---- chrome -------------------------------------------------------------------

  private redrawPill(): void {
    const detail = this.hoverPiece ? this.hoverPiece.label : this.parts.length > 1 ? `${this.parts.length} parts` : '';
    const key = `${this.name}|${detail}`;
    if (key === this.pillKey) return;
    this.pillKey = key;
    const [c, g] = this.pillCanvas;
    g.clearRect(0, 0, c.width, c.height);
    g.font = `600 44px ${UI_FONT}`;
    const main = this.name || 'Model';
    const sub = detail ? `  ·  ${detail}` : '';
    const mainW = g.measureText(main).width;
    g.font = `400 40px ${UI_FONT}`;
    const subW = g.measureText(sub).width;
    const textW = Math.min(mainW + subW, c.width - 150);
    const w = textW + 140;
    const x = (c.width - w) / 2;
    glassCard(g, x, 8, w, 96, 48, 0.62);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(x + 54, 56, 34, 0, Math.PI * 2);
    g.fill();
    drawIcon(g, 'cube', x + 34, 36, 40, '#1b2230');
    g.textBaseline = 'middle';
    g.font = `600 44px ${UI_FONT}`;
    g.fillStyle = '#fff';
    const mw = Math.min(mainW, textW);
    g.fillText(main, x + 104, 58, mw);
    if (sub && textW > mw) {
      g.font = `400 40px ${UI_FONT}`;
      g.fillStyle = this.hoverPiece ? '#8fc3ff' : 'rgba(255,255,255,0.7)';
      g.fillText(sub, x + 104 + mw, 58, textW - mw);
    }
    (this.pill.material.map as CanvasTexture).needsUpdate = true;
  }

  private redrawToolbar(): void {
    const l = this.layout;
    const pct = Math.round(this.shown * 100);
    const key = `${this.hoverItem}|${l.explode >= 0.5}|${pct}|${l.spin}`;
    if (key === this.tbKey) return;
    this.tbKey = key;
    const [c, g] = this.tbCanvas;
    g.clearRect(0, 0, c.width, c.height);
    glassCard(g, 4, 4, TB_W - 8, TB_H - 8, (TB_H - 8) / 2, 0.62);
    const cy = TB_H / 2;
    const button = (item: ToolbarItem, icon: IconName, label: string, on: boolean) => {
      const it = ITEMS.find((i) => i.item === item)!;
      if (this.hoverItem === item) {
        roundRect(g, it.x + 4, 18, it.w - 8, TB_H - 36, (TB_H - 36) / 2);
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.fill();
      }
      const bx = label ? it.x + 52 : it.x + it.w / 2;
      g.beginPath();
      g.arc(bx, cy, 32, 0, Math.PI * 2);
      g.fillStyle = on ? '#2f7cf6' : 'rgba(255,255,255,0.22)';
      g.fill();
      drawIcon(g, icon, bx - 20, cy - 20, 40, '#fff');
      if (label) {
        g.fillStyle = '#fff';
        g.font = `500 36px ${UI_FONT}`;
        g.textBaseline = 'middle';
        g.fillText(label, bx + 46, cy + 2, it.x + it.w - bx - 56);
      }
    };
    button('explode', 'explode', l.explode >= 0.5 ? 'Assemble' : 'Explode', l.explode >= 0.5);
    button('spin', 'spin', 'Spin', l.spin);
    button('reset', 'recenter', 'Reset', false);
    button('close', 'close', '', false);

    // Explode slider.
    const t = this.shown;
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineCap = 'round';
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(TRACK.x0, cy);
    g.lineTo(TRACK.x1, cy);
    g.stroke();
    g.strokeStyle = '#2f7cf6';
    g.beginPath();
    g.moveTo(TRACK.x0, cy);
    g.lineTo(TRACK.x0 + (TRACK.x1 - TRACK.x0) * t, cy);
    g.stroke();
    g.beginPath();
    g.arc(TRACK.x0 + (TRACK.x1 - TRACK.x0) * t, cy, this.hoverItem === 'slider' ? 26 : 22, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,0.4)';
    g.shadowBlur = 8;
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = `500 32px ${UI_FONT}`;
    g.textBaseline = 'middle';
    g.fillText(`${pct}%`, TRACK.x1 + 28, cy + 2);
    (this.toolbar.material.map as CanvasTexture).needsUpdate = true;
  }
}

function highlight(part: Part, on: boolean): void {
  const mats = (Array.isArray(part.obj.material) ? part.obj.material : [part.obj.material]) as Lit[];
  for (const m of mats) {
    if (!m.emissive) continue;
    if (on) {
      m.userData.emissive0 ??= m.emissive.getHex();
      m.emissive.copy(HIGHLIGHT);
    } else if (m.userData.emissive0 !== undefined) m.emissive.setHex(m.userData.emissive0);
  }
}

function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof Texture) v.dispose();
      mat.dispose();
    }
  });
}

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
