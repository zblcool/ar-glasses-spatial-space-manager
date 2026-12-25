import {
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
  Matrix3,
  Matrix4,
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
import { Extent } from './Extent';
import { type CutAxis, isIn, Section, triangles } from './Section';
import { BODY, PLATE } from './stageLayers';

export const DEFAULT_MODEL_LAYOUT: ModelLayout = { yaw: 0, pitch: -10, distance: 1.5, size: 0.5, turn: -60, tilt: 12, explode: 0, spin: false };

export const MODEL_LIMITS = { minSize: 0.05, maxSize: 20, minDistance: 0.35, maxDistance: 40, maxPitch: 80, maxTilt: 90 };

/** Buttons on the toolbar under the model (from `section` on: on the room's stage only). */
export type ToolbarItem = 'explode' | 'slider' | 'spin' | 'reset' | 'close' | 'section' | 'cut' | 'flip' | 'names';
/** The two that are dragged along a track. */
export type ToolbarSlider = 'slider' | 'cut';
export const isSlider = (i: ToolbarItem | null): i is ToolbarSlider => i === 'slider' || i === 'cut';

/** A place on the holo room's stage: the model stands there, as large as there is room for. */
export interface StageSlot {
  /** What the model hangs in: its origin is the middle of the plate's top, its axes are the room's. */
  parent: Object3D;
  /** Where on the plate, and the room there: how far out and how high (m). */
  x: number;
  z: number;
  radius: number;
  height: number;
  /** The plate's own radius (m). */
  plate: number;
  /** The viewer, in the parent's frame (it changes as they walk), and half the height of their view (radians). */
  eye: Vector3;
  half: number;
  /** Has the only toolbar (the model last touched). */
  active: boolean;
  /** Stands by itself: the plate's ring is its turntable. */
  alone: boolean;
}

/** What a staged model shows of its pieces' names: those with the same name together. */
export interface NamedParts {
  label: string;
  parts: Part[];
}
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
const ITEMS: Array<{ item: ToolbarItem; x: number; w: number; row: number }> = [
  { item: 'explode', x: 14, w: 280, row: 0 },
  { item: 'slider', x: 304, w: 420, row: 0 },
  { item: 'spin', x: 734, w: 190, row: 0 },
  { item: 'reset', x: 934, w: 210, row: 0 },
  { item: 'close', x: 1154, w: 92, row: 0 },
  { item: 'section', x: 14, w: 280, row: 1 },
  { item: 'cut', x: 304, w: 420, row: 1 },
  { item: 'flip', x: 734, w: 190, row: 1 },
  { item: 'names', x: 934, w: 230, row: 1 },
];
const CUTS: Record<CutAxis, string> = { x: 'Cut: side', y: 'Cut: top', z: 'Cut: front' };
/** Coming apart on the stage, a model may reach this much further out than it stands (less where the names at its sides have less room). */
const APART = { wide: 1.42, narrow: 1.16 };
/** A scan builds it up in this time (s). */
const SCAN_T = 1.5;
const SLIDER = ITEMS[1];
const TRACK = { x0: SLIDER.x + 36, x1: SLIDER.x + SLIDER.w - 112 };
const PILL_W = 1000;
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
  private tbCanvas = makeCanvas(TB_W, TB_H);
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
  private pillWide = PILL_W;
  private tbKey = '';
  private readonly lights: Object3D[];
  private readonly ringVis: Mesh<PlaneGeometry, MeshBasicMaterial>;
  // ---- on the room's stage ----
  private slot: StageSlot | null = null;
  readonly cut = new Section();
  /** Larger or smaller than there is room for, by hand. */
  private zoom = 1;
  names = true;
  private extent: Extent | null = null;
  private readonly bounds = new Box3();
  private boundsAt = -1;
  private readonly stageCentre = new Vector3();
  /** As it stands on the stage: metres to its unit, how far up and out it reaches (m). */
  private readonly stood = { scale: 1, high: 0, out: 0, key: '' };
  /** 0..1: built up by the scan so far. */
  private built = 1;
  private named: NamedParts[] | null = null;
  /** Changes whenever its shape on the stage does (its shadow is then drawn again). */
  stamp = 0;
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
    this.ringVis = ringVis;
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

    this.lights = [hemi, key];
    this.fit.add(this.cut.frame);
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

  get triangleCount(): number {
    return this.triangles;
  }

  get staged(): boolean {
    return !!this.slot;
  }

  /** Stood on the room's stage, or (null) back in the workspace. */
  setStage(slot: StageSlot | null, home?: Object3D): void {
    const was = !!this.slot;
    this.slot = slot;
    if (!!slot !== was) {
      this.zoom = 1;
      this.cut.axis = null;
      this.cut.scan = 1e4;
      this.stood.key = '';
      this.ringVis.layers.set(slot ? PLATE : 0);
      this.ringVis.material.color.set(slot ? 0x7fe0ff : 0xffffff);
      for (const l of this.lights) l.visible = !slot;
      this.tbCanvas = makeCanvas(TB_W, TB_H * this.rows);
      this.toolbar.material.map?.dispose();
      this.toolbar.material.map = canvasTexture(this.tbCanvas[0]);
      this.tbKey = '';
      if (slot) this.layout.tilt = 0;
      else {
        this.toolbar.visible = this.ringHit.visible = this.ringVis.visible = true;
        this.group.rotation.set(0, 0, 0);
        this.spinner.position.set(0, 0, 0);
        this.creditLabel.visible = this.credited;
        this.update(0, true);
      }
      this.toStage();
    }
    (slot?.parent ?? home)?.add(this.group);
    this.apply();
  }

  private get rows(): number {
    return this.slot ? 2 : 1;
  }

  /** Its body with the room's picture, or with the workspace's; its materials ready to be cut. */
  private toStage(): void {
    if (!this.root) return;
    const on = !!this.slot;
    this.root.traverse((o) => {
      o.layers.set(on ? BODY : 0);
      if (o instanceof Mesh) o.castShadow = o.receiveShadow = on;
    });
    if (!on) return;
    if (!this.extent) {
      this.cut.setParts(this.parts);
      this.extent = new Extent(this.parts, this.fit, (k) => this.placeParts(k));
      this.placeParts();
    }
    this.boundsAt = -1;
    this.built = 0;
  }

  /** Its pieces by name, the largest first; only numbered pieces if it has no names. */
  get namedParts(): NamedParts[] {
    if (this.named) return this.named;
    const by = new Map<string, NamedParts & { size: number }>();
    for (const p of this.parts) {
      let n = by.get(p.label);
      if (!n) by.set(p.label, (n = { label: p.label, parts: [], size: 0 }));
      n.parts.push(p);
      n.size = Math.max(n.size, p.box.getSize(new Vector3()).applyMatrix3(SCALE.setFromMatrix4(p.obj.matrixWorld)).length());
    }
    const all = [...by.values()].sort((a, b) => b.size - a.size);
    const real = all.filter((n) => !/^part \d+$/i.test(n.label));
    return (this.named = this.parts.length > 1 ? (real.length ? real : all) : []);
  }

  /** Is a piece pointed at (its name)? */
  get pointedAt(): string | null {
    return this.hoverPiece?.label ?? null;
  }

  /** Are its names to be seen now: it is apart, or cut open? */
  get showsNames(): boolean {
    return this.names && this.visible && this.built >= 1 && (this.shown > 0.3 || this.cut.cutting);
  }

  /** Larger or smaller on the stage. */
  zoomBy(k: number): void {
    this.zoom = MathUtils.clamp(this.zoom * k, 0.3, 6);
  }

  /** Move the cut (0..1 of the model's length that way). */
  moveCut(to: number): void {
    this.cut.at = MathUtils.clamp(to, 0, 1);
  }

  nextCut(): void {
    this.cut.next(this.boundsNow());
    // The side taken off is the one towards the viewer.
    if (this.cut.axis && this.slot) {
      const n = new Vector3();
      n[this.cut.axis] = 1;
      n.transformDirection(this.fit.matrixWorld);
      const e = this.slot.eye;
      if (n.x * (e.x - this.slot.x) + n.y * e.y + n.z * (e.z - this.slot.z) < 0) this.cut.side = -1;
    }
  }

  private boundsNow(): Box3 {
    const k = this.eased;
    if (k !== this.boundsAt) this.extent?.box((this.boundsAt = k), this.bounds);
    return this.bounds;
  }

  /** Show who made the model (e.g. "by Anton Sereda · CC-BY-NC-4.0"); empty hides the line. */
  setCredit(text: string): void {
    const [c, g] = this.creditCanvas;
    g.clearRect(0, 0, c.width, c.height);
    this.credited = !!text;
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
    this.triangles = this.parts.reduce((n, p) => n + (p.obj instanceof Mesh ? triangles(p.obj.geometry) : 0), 0);
    this.named = null;
    this.extent = null;
    this.stood.key = '';
    this.cut.axis = null;
    const box = new Box3().setFromObject(root);
    const sphere = box.getBoundingSphere(new Sphere());
    this.centre.copy(sphere.center);
    this.radius = sphere.radius > 0 && Number.isFinite(sphere.radius) ? sphere.radius : 1;
    this.root = root;
    this.name = name;
    this.fit.add(root);
    this.shown = this.layout.explode;
    this.placeParts();
    this.toStage();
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
    if (this.slot) return this.stand(this.slot);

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

  /**
   * On the stage: stood on the plate, upright over its place, as large as there is room for. What comes
   * apart is fitted again as it goes. The pill floats over it; the toolbar is at the plate's front edge.
   */
  private stand(at: StageSlot): void {
    const l = this.layout;
    const k = this.eased;
    const st = this.stood;
    // (Upright, a turn changes neither its height nor how far out it reaches.)
    const key = `${at.half}|${k.toFixed(4)}|${l.tilt.toFixed(2)}|${l.tilt ? l.turn.toFixed(2) : ''}|${this.zoom.toFixed(4)}|${at.radius}|${at.height}`;
    this.spinner.rotation.set(MathUtils.degToRad(l.tilt), MathUtils.degToRad(l.turn), 0);
    if (key !== st.key && this.extent) {
      st.key = key;
      const c = this.boundsNow().getCenter(this.stageCentre);
      const r = this.extent.reach(k, c, TURN.makeRotationFromEuler(this.spinner.rotation));
      const s = Math.min((at.radius * MathUtils.lerp(1, at.half < 0.35 ? APART.narrow : APART.wide, k)) / (r.out || 1), at.height / (r.high - r.low || 1)) * this.zoom;
      Object.assign(st, { scale: s, high: (r.high - r.low) * s, out: r.out * s });
      this.fit.scale.setScalar(s);
      this.fit.position.copy(c).multiplyScalar(-s);
      this.spinner.position.set(0, -r.low * s + 0.001, 0);
    }
    this.cut.hatch = at.half < 0.35 ? 0.02 : 0.03;
    this.group.position.set(at.x, 0, at.z);
    this.group.rotation.set(0, 0, 0);
    const alone = at.alone;
    const rr = alone ? at.plate * 0.94 : at.radius * 1.12;
    this.ringVis.visible = !alone;
    this.ring.position.set(0, 0.002, 0);
    this.ring.scale.setScalar(rr / RING_R);
    this.ring.rotation.set(-Math.PI / 2, 0, MathUtils.degToRad(l.turn), 'XYZ');

    // To the viewer, wherever they have walked.
    const face = (m: Object3D, x: number, y: number, z: number) => {
      m.position.set(x - at.x, y, z - at.z);
      const [dx, dz] = [at.eye.x - x, at.eye.z - z];
      m.rotation.set(-Math.atan2(at.eye.y - y, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ');
      return Math.hypot(dx, at.eye.y - y, dz);
    };
    const far = Math.hypot(at.eye.x - at.x, at.eye.y - st.high, at.eye.z - at.z);
    const pillH = 0.034 * far;
    face(this.pill, at.x, st.high + pillH * 0.95, at.z);
    this.pill.scale.set(pillH * (PILL_W / PILL_H), pillH, 1);
    this.toolbar.visible = at.active;
    this.creditLabel.visible = at.active && this.credited;
    // The toolbar in front of the plate, as low as is still in the picture with the model in its middle.
    const a = Math.atan2(at.eye.x, at.eye.z);
    const away = Math.hypot(at.eye.x, at.eye.z);
    const out = Math.min(at.plate + 0.3, away * 0.6);
    const down = Math.atan2(at.eye.y - at.height * 0.45, away) + at.half * 0.74;
    const low = at.eye.y - Math.tan(down) * (away - out);
    const d = face(this.toolbar, Math.sin(a) * out, low, Math.cos(a) * out);
    const row = 0.036 * d;
    this.toolbar.scale.set(row * (TB_W / TB_H), row * this.rows, 1);
    face(this.creditLabel, Math.sin(a) * out, low + row * 1.35, Math.cos(a) * out);
    this.creditLabel.scale.set(row * 0.4 * (CREDIT_W / CREDIT_H), row * 0.4, 1);
  }

  /** How high it reaches over the plate (m), for what floats over it. */
  get height(): number {
    return this.stood.high;
  }

  /** Where a name points to its piece (world): the middle, or the top of one with a hole there; on the cut where it is cut. Null: nothing of it is to be seen there. */
  nameAt(p: Part, out: Vector3): Vector3 | null {
    const m = p.obj.matrixWorld;
    p.box.getCenter(out);
    p.full ??= p.obj instanceof Mesh && isIn(p.obj.geometry, out);
    out.applyMatrix4(m);
    const cut = this.cut;
    if (cut.cutting) {
      const r = cut.reach(p.box, m);
      // (What is all behind the cut is hidden by what is cut, unless the model is apart.)
      if (r.stays <= 0.002 || (r.off <= 0 && this.shown < 0.3)) return null;
      if (p.full && r.off > 0) return cut.onto(out);
    }
    if (p.full || !this.extent) return out;
    const i = this.parts.indexOf(p);
    for (let w = 0; w < this.extent.ways; w++) {
      this.extent.point(i, w, this.eased, out).applyMatrix4(this.fit.matrixWorld);
      if (!cut.away(out)) return out;
    }
    return null;
  }

  /** The corners round its pieces (world), for what is to stand clear of them. */
  outline(see: (p: Vector3) => void): void {
    const v = new Vector3();
    const step = Math.ceil(this.parts.length / 300);
    for (let i = 0; i < this.parts.length; i += step) {
      const { box, obj } = this.parts[i];
      for (let c = 0; c < 8; c++) see(v.set(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z).applyMatrix4(obj.matrixWorld));
    }
  }

  /** Its middle as it stands, and how far it reaches (m; world). */
  middle(out: Vector3): number {
    this.group.getWorldPosition(out);
    out.y += this.stood.high / 2;
    return Math.max(this.stood.out, this.stood.high / 2);
  }

  dispose(): void {
    if (this.root) disposeTree(this.root);
    this.cut.dispose();
    for (const m of [this.pill, this.toolbar, this.creditLabel, ...this.ring.children]) {
      const mat = (m as Mesh<PlaneGeometry, MeshBasicMaterial>).material;
      mat.map?.dispose();
      mat.dispose();
    }
    this.group.removeFromParent();
  }

  /** Per frame: ease the exploded view, spin, refresh the pill and toolbar. */
  update(dt: number, still = false): void {
    if (this.slot || still) this.updateStage(dt);
    if (!this.group.visible) return;
    // (On the stage it stays turned to the viewer's side as they walk.)
    let dirty = !!this.slot;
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

  /** The scan that builds it up, and the cut through it. */
  private updateStage(dt: number): void {
    if (!this.root) return;
    if (this.slot && this.built < 1) {
      this.built = Math.min(1, this.built + dt / SCAN_T);
      this.group.updateWorldMatrix(true, false);
      const e = this.built * this.built * (3 - 2 * this.built);
      this.cut.scan = this.built < 1 ? this.group.matrixWorld.elements[13] + (this.stood.high + 0.05) * e : 1e4;
    }
    this.fit.updateWorldMatrix(true, false);
    this.cut.update(dt, this.boundsNow(), this.fit, this.stood.scale);
    const c = this.cut;
    const l = this.layout;
    const key = `${this.stood.key}|${l.turn.toFixed(2)}|${this.built.toFixed(3)}|${c.axis}|${c.shown.toFixed(4)}|${c.side}`;
    if (key !== this.stampKey) {
      this.stampKey = key;
      this.stamp++;
    }
  }
  private stampKey = '';
  private credited = false;

  /** The explode amount shown, eased at both ends. */
  private get eased(): number {
    return this.shown * this.shown * (3 - 2 * this.shown);
  }

  private placeParts(k = this.eased): void {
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
    if (this.slot) {
      Object.assign(this.layout, { turn: DEFAULT_MODEL_LAYOUT.turn, tilt: 0, explode: 0, spin: false });
      this.zoom = 1;
      this.cut.axis = null;
      this.apply();
      return;
    }
    Object.assign(this.layout, { turn: DEFAULT_MODEL_LAYOUT.turn, tilt: DEFAULT_MODEL_LAYOUT.tilt, explode: 0, spin: false });
    this.apply();
    this.onChange();
  }

  scaleBy(k: number): void {
    if (this.slot) return this.zoomBy(k);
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
    raycaster.layers.enable(BODY);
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
    const ui = raycaster
      .intersectObjects(this.toolbar.visible ? [this.toolbar, this.pill] : [this.pill], false)
      // (The pill is as wide as its text.)
      .find((h) => h.object === this.toolbar || !h.uv || Math.abs(h.uv.x - 0.5) * PILL_W <= this.pillWide / 2);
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
        // (Through what the cut has taken off.)
        const h = raycaster.intersectObject(part.obj, false).find((i) => !this.cut.away(i.point));
        if (h && (!best || h.distance < best.distance)) best = { part: 'body', point: h.point, distance: h.distance, uv: null, piece: part };
      } else {
        box.copy(part.box).applyMatrix4(part.obj.matrixWorld);
        if (raycaster.ray.intersectBox(box, p) && !this.cut.away(box.getCenter(new Vector3()))) {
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
    const y = (1 - uv.y) * TB_H * this.rows;
    const row = Math.floor(y / TB_H);
    if (y - row * TB_H < 8 || y - row * TB_H > TB_H - 8) return null;
    const item = ITEMS.find((i) => i.row === row && x >= i.x && x <= i.x + i.w)?.item ?? null;
    return (item === 'cut' || item === 'flip') && !this.cut.axis ? null : item;
  }

  /** Explode amount under a toolbar uv (on the slider's track; the cut's track is under it). */
  sliderValue(uv: Vector2): number {
    return MathUtils.clamp((uv.x * TB_W - TRACK.x0) / (TRACK.x1 - TRACK.x0), 0, 1);
  }

  /** Drag one of the toolbar's sliders to where the pointer is. */
  slide(which: ToolbarSlider, uv: Vector2): void {
    if (which === 'slider') this.setExplode(this.sliderValue(uv), true);
    else this.moveCut(this.sliderValue(uv));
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
    const detail = this.hoverPiece ? this.hoverPiece.label : [this.parts.length > 1 && `${this.parts.length} parts`, this.slot && this.triangles >= 1000 && `${many(this.triangles)} triangles`].filter(Boolean).join(' · ');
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
    const w = (this.pillWide = textW + 140);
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
    const cut = this.cut.axis;
    const cutPct = Math.round(this.cut.at * 100);
    const key = `${this.hoverItem}|${l.explode >= 0.5}|${pct}|${l.spin}|${this.rows}|${cut}|${cutPct}|${this.names}`;
    if (key === this.tbKey) return;
    this.tbKey = key;
    const [c, g] = this.tbCanvas;
    g.clearRect(0, 0, c.width, c.height);
    // (On the stage it stands over the plate's bright ring.)
    glassCard(g, 4, 4, TB_W - 8, TB_H * this.rows - 8, (TB_H - 8) / 2, this.slot ? 0.84 : 0.62);
    const button = (item: ToolbarItem, icon: IconName, label: string, on: boolean, off = false) => {
      const it = ITEMS.find((i) => i.item === item)!;
      const cy = TB_H * (it.row + 0.5);
      g.globalAlpha = off ? 0.35 : 1;
      if (this.hoverItem === item) {
        roundRect(g, it.x + 4, it.row * TB_H + 18, it.w - 8, TB_H - 36, (TB_H - 36) / 2);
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
      g.globalAlpha = 1;
    };
    button('explode', 'explode', l.explode >= 0.5 ? 'Assemble' : 'Explode', l.explode >= 0.5);
    button('spin', 'spin', 'Spin', l.spin);
    button('reset', 'recenter', 'Reset', false);
    button('close', 'close', '', false);

    this.track('slider', this.shown, `${pct}%`);
    if (this.slot) {
      button('section', 'section', cut ? CUTS[cut] : 'Section', !!cut);
      button('flip', 'flip', 'Flip', false, !cut);
      button('names', 'names', 'Names', this.names);
      this.track('cut', this.cut.at, cut ? `${cutPct}%` : '', !cut);
    }
    (this.toolbar.material.map as CanvasTexture).needsUpdate = true;
  }

  /** A slider on the toolbar, at t (0..1). */
  private track(item: ToolbarSlider, t: number, says: string, off = false): void {
    const g = this.tbCanvas[1];
    const cy = TB_H * (ITEMS.find((i) => i.item === item)!.row + 0.5);
    g.globalAlpha = off ? 0.3 : 1;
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
    g.arc(TRACK.x0 + (TRACK.x1 - TRACK.x0) * t, cy, this.hoverItem === item ? 26 : 22, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,0.4)';
    g.shadowBlur = 8;
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = `500 32px ${UI_FONT}`;
    g.textBaseline = 'middle';
    g.fillText(says, TRACK.x1 + 28, cy + 2);
    g.globalAlpha = 1;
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

const TURN = new Matrix4();
const SCALE = new Matrix3();

/** "840", "12 k", "1.4 M". */
const many = (n: number): string => (n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${Math.round(n / 1000)} k` : `${(n / 1e6).toFixed(1)} M`);

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
