import { Camera, Matrix4, Plane, Quaternion, Ray, Raycaster, Vector2, Vector3, type Intersection } from 'three';
import type { ModelGallery } from '../models/ModelGallery';
import { isSlider, type ModelHit, type ModelObject, type ToolbarItem, type ToolbarSlider } from '../models/ModelObject';
import type { MockHead } from '../pose/MockHead';
import type { ScreenManager } from '../screens/ScreenManager';
import { DisplayCaptureSource } from '../screens/ScreenSource';
import { onSurface } from '../screens/curve';
import type { ChromeButton } from '../ui/SpatialChrome';
import { anglesFromDirection, VirtualScreen } from '../screens/VirtualScreen';
import type { ControlAction, ControlCenter } from '../ui/ControlCenter';
import type { Cursor3D } from '../ui/Cursor3D';
import { KEY_EXIT, KEY_RETURN } from '../platform';
import { MODE_KEYS } from '../modes';

type Drag =
  | { kind: 'look'; x: number; y: number }
  /** Pressed on a live display: a click enters it, a drag turns into a move. */
  | { kind: 'press'; screen: VirtualScreen; x: number; y: number; dYaw: number; dPitch: number }
  | { kind: 'move'; screen: VirtualScreen; dYaw: number; dPitch: number }
  | {
      kind: 'resize';
      screen: VirtualScreen;
      plane: Plane;
      /** |x|, |y| of the grab point in screen-local metres, and the size at grab time. */
      grab: Vector2;
      w0: number;
      h0: number;
    }
  | { kind: 'panel'; x: number; y: number }
  /** The curved display's close button or its name (the shape menu). */
  | { kind: 'chrome'; screen: VirtualScreen; part: ChromeButton }
  /** What stands behind the workspace (the holo room's table): turn it, or slide it (Option). */
  | { kind: 'stage'; ndc: Vector2; reach: number }
  /** The 3D model: move it (like a screen), turn it on its ring, drag the explode slider, press a toolbar button. */
  | { kind: 'model-move'; model: ModelObject; dYaw: number; dPitch: number }
  | { kind: 'model-rotate'; model: ModelObject; x: number; y: number; ndc: Vector2; reach: number }
  | { kind: 'model-slider'; model: ModelObject; item: ToolbarSlider }
  | { kind: 'model-button'; model: ModelObject; item: ToolbarItem };

/** Something behind the workspace that takes the pointer where nothing of the workspace is (the holo room's table). */
export interface Stage {
  /** The point the ray is on (for the cursor), or null: not on it. `coarse`: aimed by hand or head, so small things take it from further off. */
  over(ray: Ray, coarse: boolean): Vector3 | null;
  /** The pointer is gone, or on something in front of it. */
  leave(): void;
  /** Dragged so far to the right and down (radians, as the eye sees it: the same on any display), and on this ray now; `slide`: moved along rather than turned. */
  drag(right: number, down: number, slide: boolean, ray: Ray): void;
  /** Let go. */
  drop(): void;
  /** Made larger or smaller (k < 1: closer), about the point under the ray if there is one. */
  zoom(k: number, ray: Ray | null): void;
  click(ray: Ray, coarse: boolean): void;
}

export interface InteractionHooks {
  recenter(): void;
  toggleDebug(): void;
  /** shift: ⇧H (in the Dozer Cab it folds the 360° panel). */
  toggleHelp(shift: boolean): void;
  adjustSmoothing(delta: number): void;
  toggleFullscreen(): void;
  nextDisplay(): void;
  toast(msg: string): void;
  /** Move the real cursor onto a mirrored display at normalised (u, v). */
  enterDisplay(displayId: number, u: number, v: number): void;
  openScreenRecordingSettings(): void;
  toggleControlCenter(): void;
  controlAction(action: ControlAction): void;
  toggleStereo(): void;
  toggleCinema(): void;
  /** Into the app's mode with this number (modes.ts: 1 Desktop · 2 Curved Display · 3 Dozer Cab · 4 Holo Room). */
  setMode(n: number): void;
  /** The curved display scene: on / off, the next shape, day / dusk, a click on one of its controls, its menu put away. */
  toggleSpatial(): void;
  cycleSpatial(): void;
  toggleSpatialLight(): void;
  pressSpatial(part: ChromeButton, uv: Vector2 | null): void;
  closeSpatialMenu(): boolean;
  /** The wheel over the scenery: more or less of the environment (false: no such scene now). */
  turnCrown(delta: number): boolean;
  /** ⇧⌫: everything back where it belongs. */
  resetLayout(): void;
  /** A toolbar button under the 3D model was clicked. */
  modelAction(model: ModelObject, item: Exclude<ToolbarItem, ToolbarSlider>): void;
  /** O: open a model file · ⇧O: the demo model. */
  openModel(demo: boolean): void;
}

type Hit =
  | { kind: 'panel'; uv: Vector2; point: Vector3 }
  | { kind: 'screen'; screen: VirtualScreen; part: 'content' | 'pill' | 'handle' | ChromeButton; corner: number; uv: Vector2 | null; point: Vector3 }
  | ({ kind: 'model'; model: ModelObject } & ModelHit);

/** One pointer reading, from the mouse or a tracked hand. */
export interface PointerSample {
  /** Where it points, in normalised device coordinates of the (mono) camera. */
  ndc: Vector2;
  /** The same point in canvas pixels: click slop and look-drag deltas use these. */
  x: number;
  y: number;
  /** Option held: a press on a live display moves it instead of entering it. */
  alt: boolean;
}

export type PointerSource = 'mouse' | 'hand';
/** How the hand aims: the head's gaze (a reticle at the centre, the hand only clicks), or the fingertip. */
export type HandAim = 'gaze' | 'finger';

const UP_AXIS = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const CLICK_SLOP_PX = 4;
/** Pinches wobble more than mouse clicks. */
const HAND_SLOP_PX = 14;
/**
 * Hand push / pull while holding a screen moves it through space (its real
 * size stays, so it looks smaller as it goes back): distance changes by
 * exp(GAIN × reach change), where reach is the log of the hand's apparent
 * size (≈ log of how much nearer the camera it got). Moving the hand ~15 %
 * of its distance doubles or halves the screen's distance. Small wobbles
 * inside the dead zone are ignored.
 */
const PUSH_GAIN = 4.5;
const PUSH_DEADZONE = 0.04;
const MOVE_STEP = 2; // degrees per arrow press
/** On the holo room's stage: how far a model turns and leans (degrees) for a radian of the pointer's way as the eye sees it. */
const STAGE_TURN = 230;
const STAGE_TILT = 110;
/** Turning the model on its ring: degrees per pixel of drag. */
const TURN_DEG_PER_PX = 0.45;
const SIZE_STEP = 1.05;
/**
 * Target assist for the hand (Look + pinch only): when its ray is on nothing you can press (empty
 * space, the control center's background, a toolbar's gap), look for a
 * button, pill or corner arc within these angles (degrees) and take the
 * nearest, the way Quest and Vision Pro snap a hand ray to targets.
 */
const SNAP_RINGS_DEG = [0.8, 1.6, 2.6];
const SNAP_SPOKES = 8;
/** The mouse keeps the pointer this long after it last moved, before gaze takes it back. */
const MOUSE_HOLD_MS = 1500;
/** A hand press with no hand frame for this long is dropped (the camera stalled or stopped mid-pinch). */
const HAND_STALE_MS = 600;

/**
 * Mouse, hand and keyboard control. Mouse and hand both arrive as a pointer
 * ray plus a pressed state (press / move / release), so they behave the same:
 * the hand's tap (or pinch) is a click. Mouse: drag a screen's pill (or the screen) to
 * move it, drag a corner arc to resize, wheel to scale (Option+wheel:
 * distance), drag empty space to look around (when the glasses aren't
 * tracking), click a live display to put the real cursor on it. The pointer is
 * shown as a 3D dot. Keyboard: see HELP below.
 */
export class Interaction {
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private drag: Drag | null = null;
  /** When the last hand frame came (ms). */
  private handAt = 0;
  private downAt: { x: number; y: number } | null = null;
  private hovered: VirtualScreen | null = null;
  /** What takes the pointer where the workspace has nothing. */
  stage: Stage | null = null;
  /** Which input owns the current press (the other one is ignored until release). */
  private active: PointerSource | null = null;
  /** Which input last placed the cursor dot. */
  private lastSource: PointerSource = 'mouse';
  private handDown = false;
  /** Hand aiming: the head's gaze (Vision Pro-style look-and-pinch) or the fingertip. */
  handAim: HandAim = 'finger';
  /** Gaze aim: how far the hand's movement since the press moves the pointer (NDC per NDC). */
  gazeDragGain = 1;
  /** Gaze aim: pointer in NDC (the centre, plus the hand's movement while pressed), and the hand at the press. */
  private readonly gazeNdc = new Vector2();
  private gazeRef: Vector2 | null = null;
  private mouseAt = -Infinity;
  /** The current pick is the hand's: snap to targets nearby. */
  private assist = false;
  /** ... and it is the hand's at all (aimed by the head or the fingertip). */
  private coarse = false;
  /** Hand reach at the press, and the held screen's distance then (push / pull). */
  private reach0 = 0;
  private reachNow = 0;
  private dist0 = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly screens: ScreenManager,
    private readonly mock: MockHead,
    private readonly cursor: Cursor3D,
    private readonly panel: ControlCenter,
    private readonly models: ModelGallery,
    private readonly isStereo: () => boolean,
    private readonly hooks: InteractionHooks,
  ) {
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', () => {
      if (this.active === 'hand' || this.lastSource === 'hand') return;
      this.cursor.hide();
      this.setHovered(null);
      this.stage?.leave();
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    // A press whose release never comes (the pointer taken away by the system, the window left for
    // another app or a mirrored display) is dropped, not left holding every later press off.
    canvas.addEventListener('lostpointercapture', () => {
      if (this.active === 'mouse') this.endPress();
    });
    window.addEventListener('blur', () => {
      if (this.active) this.cancel();
    });
  }

  /** Drop a press in progress without clicking (and the hand's pinch state with it). */
  cancel(): void {
    if (this.active) this.endPress();
    this.handDown = false;
    this.gazeRef = null;
    this.gazeNdc.set(0, 0);
  }

  /** Whether a press is in progress, and by what (for the tests). */
  get pressing(): 'mouse' | 'hand' | null {
    return this.active;
  }

  // ---- picking ------------------------------------------------------------

  /** Mouse → pointer sample. In side-by-side stereo each half of the window is one eye's full view. */
  private mouseSample(e: { clientX: number; clientY: number; altKey: boolean }): PointerSample {
    const r = this.canvas.getBoundingClientRect();
    let x = (e.clientX - r.left) / r.width;
    if (this.isStereo()) x = (x * 2) % 1;
    return { ndc: new Vector2(x * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), x: e.clientX, y: e.clientY, alt: e.altKey };
  }

  private setRay(s: PointerSample): void {
    this.ndc.copy(s.ndc);
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  /** What the ray is on; for the hand, snapped to a pressable target nearby if it's on none. */
  private pick(): Hit | null {
    let hit = this.pickRaw();
    if (hit && this.behindStage(hit)) hit = null;
    if (!this.assist || this.pressable(hit)) return hit;
    return this.snap() ?? hit;
  }

  /** Something that does a thing when pressed (a screen's surface counts; a panel's or toolbar's gap doesn't). */
  private pressable(h: Hit | null): boolean {
    if (!h) return false;
    if (h.kind === 'panel') return this.panel.isButton(h.uv);
    if (h.kind === 'model' && h.part === 'toolbar') return !!h.uv && !!h.model.toolbarAt(h.uv);
    return true;
  }

  /** The nearest pressable control (panel button, pill, corner arc, model toolbar) round the ray, or null. */
  private snap(): Hit | null {
    const ray = this.raycaster.ray;
    const d0 = this.snapDir.copy(ray.direction);
    const up = Math.abs(d0.y) < 0.99 ? UP_AXIS : X_AXIS;
    const u = this.snapU.crossVectors(d0, up).normalize();
    const v = this.snapV.crossVectors(u, d0);
    let best: Hit | null = null;
    rings: for (const deg of SNAP_RINGS_DEG) {
      const t = Math.tan((deg * Math.PI) / 180);
      for (let k = 0; k < SNAP_SPOKES; k++) {
        const a = (k / SNAP_SPOKES) * Math.PI * 2;
        ray.direction.copy(d0).addScaledVector(u, Math.cos(a) * t).addScaledVector(v, Math.sin(a) * t).normalize();
        const h = this.pickControl();
        if (h) {
          best = h;
          break rings;
        }
      }
    }
    ray.direction.copy(d0);
    return best;
  }

  /** Small controls only: a control-center button, a screen's pill or corner arc, a model's pill or toolbar button. */
  private pickControl(): Hit | null {
    if (this.panel.open) {
      const h = this.raycaster.intersectObject(this.panel.mesh, false)[0];
      if (h?.uv && this.panel.isButton(h.uv)) return { kind: 'panel', uv: h.uv, point: h.point };
    }
    const targets = this.screens.shown.flatMap((s) => s.controls);
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    if (hit) return this.screenHit(hit);
    const m = this.models.pickUi(this.raycaster);
    if (m && (m.hit.part === 'pill' || (m.hit.uv && m.model.toolbarAt(m.hit.uv)))) return { kind: 'model', model: m.model, ...m.hit };
    return null;
  }

  private readonly snapDir = new Vector3();
  private readonly snapU = new Vector3();
  private readonly snapV = new Vector3();

  private pickRaw(): Hit | null {
    if (this.panel.open) {
      const h = this.raycaster.intersectObject(this.panel.mesh, false)[0];
      if (h?.uv) return { kind: 'panel', uv: h.uv, point: h.point };
    }
    // (In the holo room the hall draws a screen's content, so that isn't visible itself.)
    const targets = this.screens.shown.flatMap((s) => [...s.controls, s.content]);
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    const m = this.models.pick(this.raycaster);
    // A model's pill and toolbar draw on top of everything; its body competes by distance.
    if (m && (!hit || m.hit.part === 'pill' || m.hit.part === 'toolbar' || m.hit.distance < hit.distance)) return { kind: 'model', model: m.model, ...m.hit };
    return hit ? this.screenHit(hit) : null;
  }

  private screenHit(hit: Intersection): Hit {
    const ud = hit.object.userData;
    return {
      kind: 'screen',
      screen: ud.screen as VirtualScreen,
      part: ud.corner ? 'handle' : ud.pill ? 'pill' : ((ud.chrome as ChromeButton | undefined) ?? 'content'),
      corner: ud.corner?.[0] > 0 ? 1 : 0,
      uv: hit.uv ?? null,
      point: hit.point,
    };
  }

  /** Screen under the centre of view (for gaze selection with the glasses). */
  pickCenter(): VirtualScreen | null {
    this.raycaster.setFromCamera(new Vector2(0, 0), this.camera);
    const h = this.pickRaw();
    return h?.kind === 'screen' && !this.behindStage(h) ? h.screen : null;
  }

  /** Is it a screen where the pointer meets something on the stage first (the hologram, a machine's tag)? */
  private behindStage(hit: Hit): boolean {
    if (hit.kind !== 'screen' || !this.stage) return false;
    const ray = this.raycaster.ray;
    const at = this.stage.over(ray, this.coarse);
    return !!at && at.distanceTo(ray.origin) < hit.point.distanceTo(ray.origin);
  }

  /** The display shown on a screen, if it is streaming. */
  private liveDisplay(screen: VirtualScreen): number | null {
    const src = screen.source;
    return src instanceof DisplayCaptureSource && src.live ? src.displayId : null;
  }

  /**
   * Where the ray points to at that distance from the workspace's middle, in its angles (screens live there; it may
   * follow the head). For a viewer at the middle that is the ray's direction; the holo room is walked about in.
   */
  private localAngles(distance: number): { yaw: number; pitch: number } {
    const ws = this.screens.workspace;
    const ray = this.localRay.copy(this.raycaster.ray).applyMatrix4(new Matrix4().compose(ws.position, ws.quaternion, ws.scale).invert());
    const b = ray.origin.dot(ray.direction);
    const c = ray.origin.lengthSq() - distance * distance;
    return anglesFromDirection(ray.at(Math.max(0, -b + Math.sqrt(Math.max(0, b * b - c))), new Vector3()));
  }
  private readonly localRay = new Ray();

  private setHovered(s: VirtualScreen | null): void {
    if (s === this.hovered) return;
    this.hovered?.setHover(false);
    this.hovered?.look(null);
    this.hovered = s;
    s?.setHover(true);
  }

  // ---- pointer --------------------------------------------------------------

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.active) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.press('mouse', this.mouseSample(e));
  };

  private onPointerMove = (e: PointerEvent): void => {
    this.mouseAt = performance.now();
    this.move('mouse', this.mouseSample(e));
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (this.active === 'mouse') this.release(this.mouseSample(e));
  };

  /**
   * Hand pointer, once per camera frame: where the hand points and whether it
   * is pinching, or null when no hand is in view (a press in progress is
   * dropped, not clicked).
   */
  handInput(ndc: Vector2 | null, pinched: boolean, reach = 0, pinch = 0): void {
    this.handAt = performance.now();
    this.cursor.setPinch(ndc ? pinch : 0);
    if (this.handAim === 'gaze') return this.gazeInput(ndc, pinched, reach);
    if (!ndc) {
      if (this.active === 'hand') this.endPress();
      this.handDown = false;
      if (this.lastSource === 'hand') {
        this.cursor.hide();
        this.panel.hover(null);
        this.setHovered(null);
      }
      return;
    }
    const r = this.canvas.getBoundingClientRect();
    const s: PointerSample = { ndc, x: ((ndc.x + 1) / 2) * r.width, y: ((1 - ndc.y) / 2) * r.height, alt: false };
    this.reachNow = reach;
    if (pinched && !this.handDown && !this.active) {
      this.reach0 = reach;
      this.press('hand', s);
      const d = this.drag;
      this.dist0 = d && 'screen' in d ? d.screen.layout.distance : d?.kind === 'model-move' ? d.model.layout.distance : d?.kind === 'stage' || (d?.kind === 'model-rotate' && d.model.staged) ? 1 : 0;
    }
    this.handDown = pinched;
    this.move('hand', s);
    if (!pinched && this.active === 'hand') this.release(s);
  }

  /**
   * Gaze aim (Vision Pro's look-and-pinch, with the head for the eyes): the
   * pointer is a reticle at the centre of the view, so you aim by looking;
   * the hand only clicks (pinch, tap or jab, anywhere the camera sees it).
   * While pressed, moving the hand moves the pointer from where it was
   * (to drag a screen or a slider), and so does turning the head.
   * The pointer itself moves every frame in gazeFrame(), with the head.
   */
  private gazeInput(ndc: Vector2 | null, pinched: boolean, reach: number): void {
    if (!ndc) {
      if (this.active === 'hand') this.endPress();
      this.handDown = false;
      this.gazeRef = null;
      this.gazeNdc.set(0, 0);
      this.cursor.setHand(false);
      return;
    }
    this.cursor.setHand(true);
    this.reachNow = reach;
    if (pinched) {
      this.gazeRef ??= ndc.clone();
      this.gazeNdc.copy(ndc).sub(this.gazeRef).multiplyScalar(this.gazeDragGain);
    } else {
      this.gazeRef = null;
      this.gazeNdc.set(0, 0);
    }
    const s = this.sampleAt(this.gazeNdc);
    if (pinched && !this.handDown && !this.active) {
      this.reach0 = reach;
      this.press('hand', s);
      const d = this.drag;
      this.dist0 = d && 'screen' in d ? d.screen.layout.distance : d?.kind === 'model-move' ? d.model.layout.distance : d?.kind === 'stage' || (d?.kind === 'model-rotate' && d.model.staged) ? 1 : 0;
    }
    this.handDown = pinched;
    if (!pinched && this.active === 'hand') this.release(s);
  }

  /**
   * Gaze aim, once per rendered frame (the head moves faster than the hand
   * camera's 30 fps): put the reticle where you look, hover what's there and
   * carry a drag along. Leaves the pointer to the mouse while it is in use.
   */
  gazeFrame(): void {
    // The hand camera stopped mid-pinch: drop the press rather than hold it for ever.
    if (this.active === 'hand' && performance.now() - this.handAt > HAND_STALE_MS) this.cancel();
    if (this.handAim !== 'gaze') return;
    if (this.active === 'mouse' || (!this.active && performance.now() - this.mouseAt < MOUSE_HOLD_MS)) return;
    this.cursor.setStyle('ring');
    this.move('hand', this.sampleAt(this.gazeNdc));
  }

  /** Gaze or fingertip aim changed: put the pointer back to a plain dot, or let gazeFrame take it. */
  setHandAim(aim: HandAim): void {
    if (this.active === 'hand') this.endPress();
    this.handAim = aim;
    this.handDown = false;
    this.gazeRef = null;
    this.gazeNdc.set(0, 0);
    this.cursor.setStyle(aim === 'gaze' ? 'ring' : 'dot');
    if (aim !== 'gaze') this.cursor.hide();
  }

  /** Hands off: drop the gaze reticle. */
  handsOff(): void {
    this.cancel();
    this.setHandAim(this.handAim);
    this.cursor.setStyle('dot');
    this.cursor.hide();
    this.panel.hover(null);
    this.setHovered(null);
    this.stage?.leave();
  }

  private sampleAt(ndc: Vector2): PointerSample {
    const r = this.canvas.getBoundingClientRect();
    return { ndc: ndc.clone(), x: ((ndc.x + 1) / 2) * r.width, y: ((1 - ndc.y) / 2) * r.height, alt: false };
  }

  private press(src: PointerSource, s: PointerSample): void {
    this.active = src;
    this.coarse = src === 'hand';
    this.assist = this.coarse && this.handAim === 'gaze';
    this.downAt = { x: s.x, y: s.y };
    this.setRay(s);
    const hit = this.pick();
    this.cursor.setPressed(true);

    if (hit?.kind === 'panel') {
      this.drag = { kind: 'panel', x: s.x, y: s.y };
    } else if (hit?.kind === 'model') {
      this.screens.select(null);
      const m = hit.model;
      this.models.touch(m);
      const item = hit.part === 'toolbar' && hit.uv ? m.toolbarAt(hit.uv) : null;
      if (hit.part === 'toolbar') {
        if (isSlider(item) && hit.uv) {
          this.drag = { kind: 'model-slider', model: m, item };
          m.slide(item, hit.uv);
        } else this.drag = item ? { kind: 'model-button', model: m, item } : { kind: 'panel', x: s.x, y: s.y };
      } else if (hit.part === 'ring' || m.staged || (s.alt && hit.part === 'body')) {
        // (On the holo room's stage it stays on its plate: any drag turns it.)
        this.drag = { kind: 'model-rotate', model: m, x: s.x, y: s.y, ndc: s.ndc.clone(), reach: 0 };
      } else {
        const ray = this.localAngles(m.layout.distance);
        this.drag = { kind: 'model-move', model: m, dYaw: m.layout.yaw - ray.yaw, dPitch: m.layout.pitch - ray.pitch };
      }
    } else if (hit) {
      const { x, y, alt } = s;
      const screen = hit.screen;
      this.screens.select(screen);
      const chrome = screen.curved?.chrome;
      if (hit.part !== 'menu' && hit.part !== 'shapes') this.hooks.closeSpatialMenu();
      if (hit.part === 'close' || hit.part === 'menu' || hit.part === 'shapes') {
        this.drag = { kind: 'chrome', screen, part: hit.part };
      } else if (hit.part === 'handle') {
        chrome?.hold('handle');
        const normal = new Vector3(0, 0, 1).applyQuaternion(screen.group.getWorldQuaternion(new Quaternion()));
        const plane = new Plane().setFromNormalAndCoplanarPoint(normal, screen.group.getWorldPosition(new Vector3()));
        const p = this.raycaster.ray.intersectPlane(plane, new Vector3());
        const local = (screen.curved && onSurface(this.raycaster.ray, screen.group, screen.radius)) || (p ? screen.group.worldToLocal(p) : new Vector3(screen.layout.width / 2, screen.layout.height / 2, 0));
        this.drag = { kind: 'resize', screen, plane, grab: new Vector2(Math.abs(local.x), Math.abs(local.y)), w0: screen.layout.width, h0: screen.layout.height };
        screen.showSize();
      } else {
        const ray = this.localAngles(screen.layout.distance);
        const dYaw = screen.layout.yaw - ray.yaw;
        const dPitch = screen.layout.pitch - ray.pitch;
        if (hit.part === 'pill') chrome?.hold('bar');
        const pressToEnter = hit.part === 'content' && !alt && this.liveDisplay(screen) !== null;
        this.drag = pressToEnter
          ? { kind: 'press', screen, x, y, dYaw, dPitch }
          : { kind: 'move', screen, dYaw, dPitch };
      }
    } else if (this.stage?.over(this.raycaster.ray, this.coarse)) {
      this.drag = { kind: 'stage', ndc: s.ndc.clone(), reach: 0 };
    } else if (this.mock.enabled) {
      this.drag = { kind: 'look', x: s.x, y: s.y };
    }
    this.canvas.classList.toggle('dragging', !!this.drag && this.drag.kind !== 'panel' && this.drag.kind !== 'model-button' && this.drag.kind !== 'chrome');
  }

  private move(src: PointerSource, s: PointerSample): void {
    if (this.active && this.active !== src) return;
    if (src === 'mouse') this.cursor.setStyle('dot');
    this.lastSource = src;
    this.coarse = src === 'hand';
    this.assist = this.coarse && this.handAim === 'gaze';
    this.setRay(s);
    const d = this.drag;
    if (!d || d.kind === 'panel' || d.kind === 'model-button' || d.kind === 'chrome') {
      const hit = this.pick();
      if (hit) this.stage?.leave();
      const under = hit?.point ?? this.stage?.over(this.raycaster.ray, this.coarse) ?? null;
      this.cursor.place(this.camera, under, this.raycaster.ray.direction);
      this.panel.hover(hit?.kind === 'panel' ? hit.uv : null);
      this.setHovered(hit?.kind === 'screen' ? hit.screen : null);
      if (hit?.kind === 'screen') hit.screen.look(hit.part === 'content' ? null : hit.part === 'pill' ? 'bar' : hit.part, hit.corner, hit.uv);
      this.models.hover(hit?.kind === 'model' ? { model: hit.model, hit } : null);
      return;
    }

    if (d.kind === 'model-move') {
      const m = d.model;
      const ray = this.localAngles(m.layout.distance);
      m.layout.yaw = ray.yaw + d.dYaw;
      m.layout.pitch = ray.pitch + d.dPitch;
      if (this.pushing(src)) {
        const dr = this.reachNow - this.reach0;
        m.layout.distance = this.dist0 * Math.exp(PUSH_GAIN * (dr - Math.sign(dr) * PUSH_DEADZONE));
      }
      m.apply();
      m.changed();
      this.cursor.hide();
      return;
    }
    if (d.kind === 'model-rotate') {
      if (d.model.staged) {
        // As far as the eye sees the pointer go, the same on any display; a hand pulled in brings it closer.
        const e = this.camera.projectionMatrix.elements;
        if (!this.downAt || Math.hypot(s.x - this.downAt.x, s.y - this.downAt.y) >= this.slop()) {
          this.downAt = null;
          d.model.rotateBy(((s.ndc.x - d.ndc.x) / e[0]) * STAGE_TURN, ((d.ndc.y - s.ndc.y) / e[5]) * STAGE_TILT);
          d.ndc.copy(s.ndc);
        }
        if (this.pushing(src)) {
          const dr = this.reachNow - this.reach0 - Math.sign(this.reachNow - this.reach0) * PUSH_DEADZONE;
          d.model.zoomBy(Math.exp(-PUSH_GAIN * (dr - d.reach)));
          d.reach = dr;
        }
      } else d.model.rotateBy((s.x - d.x) * TURN_DEG_PER_PX, (s.y - d.y) * TURN_DEG_PER_PX);
      d.x = s.x;
      d.y = s.y;
      this.cursor.hide();
      return;
    }
    if (d.kind === 'model-slider') {
      const uv = d.model.toolbarUv(this.raycaster);
      if (uv) d.model.slide(d.item, uv);
      this.cursor.place(this.camera, d.model.pick(this.raycaster)?.point ?? null, this.raycaster.ray.direction);
      return;
    }

    if (d.kind === 'stage') {
      // Still a click until it has moved past the slop.
      if (this.downAt && Math.hypot(s.x - this.downAt.x, s.y - this.downAt.y) >= this.slop()) this.downAt = null;
      if (!this.downAt) {
        const e = this.camera.projectionMatrix.elements;
        this.stage?.drag((s.ndc.x - d.ndc.x) / e[0], (d.ndc.y - s.ndc.y) / e[5], s.alt, this.raycaster.ray);
      }
      d.ndc.copy(s.ndc);
      if (this.pushing(src)) {
        // Pull the hand in: closer; push it away: further.
        const dr = this.reachNow - this.reach0 - Math.sign(this.reachNow - this.reach0) * PUSH_DEADZONE;
        this.stage?.zoom(Math.exp(PUSH_GAIN * (dr - d.reach)), null);
        d.reach = dr;
      }
      return;
    }

    if (d.kind === 'press') {
      // Past the click slop (or a hand push), a press on a display becomes a move.
      if (Math.hypot(s.x - d.x, s.y - d.y) < this.slop() && !this.pushing(src)) return;
      this.drag = { kind: 'move', screen: d.screen, dYaw: d.dYaw, dPitch: d.dPitch };
      this.move(src, s);
      return;
    }

    if (d.kind === 'look') {
      this.mock.drag(s.x - d.x, s.y - d.y);
      d.x = s.x;
      d.y = s.y;
      this.cursor.hide();
    } else if (d.kind === 'move') {
      const ray = this.localAngles(d.screen.layout.distance);
      d.screen.layout.yaw = ray.yaw + d.dYaw;
      d.screen.layout.pitch = ray.pitch + d.dPitch;
      if (this.pushing(src)) {
        // Push the hand forward = send the screen back, pull = bring it in.
        const dr = this.reachNow - this.reach0;
        d.screen.layout.distance = this.dist0 * Math.exp(PUSH_GAIN * (dr - Math.sign(dr) * PUSH_DEADZONE));
      }
      d.screen.apply();
      this.screens.changed();
      this.cursor.hide();
    } else {
      const screen = d.screen;
      const hitPoint = this.raycaster.ray.intersectPlane(d.plane, new Vector3());
      const surface = screen.curved ? onSurface(this.raycaster.ray, screen.group, screen.radius) : null;
      if (surface) this.cursor.hide();
      else if (hitPoint) this.cursor.place(this.camera, hitPoint.clone(), this.raycaster.ray.direction);
      const local = surface ?? (hitPoint ? screen.group.worldToLocal(hitPoint) : null);
      if (!local) return;
      // Size follows the cursor's movement relative to where the arc was grabbed
      // (centre stays fixed, so each edge moves by the cursor delta).
      const w = d.w0 + 2 * (Math.abs(local.x) - d.grab.x);
      const h = d.h0 + 2 * (Math.abs(local.y) - d.grab.y);
      if (screen.layout.aspectLocked) {
        const k = (w * d.w0 + h * d.h0) / (d.w0 * d.w0 + d.h0 * d.h0);
        if (k > 0) screen.scaleBy((d.w0 * k) / screen.layout.width);
      } else {
        screen.resize(w, h);
      }
      screen.showSize();
      this.screens.changed();
    }
  }

  private pushing(src: PointerSource): boolean {
    return src === 'hand' && this.dist0 > 0 && Math.abs(this.reachNow - this.reach0) > PUSH_DEADZONE;
  }

  private slop(): number {
    return this.active === 'hand' ? HAND_SLOP_PX : CLICK_SLOP_PX;
  }

  private release(s: PointerSample): void {
    const wasClick = !!this.downAt && Math.hypot(s.x - this.downAt.x, s.y - this.downAt.y) < this.slop();
    const d = this.drag;
    this.setRay(s);
    this.coarse = this.active === 'hand';
    this.assist = this.coarse && this.handAim === 'gaze';

    if (d?.kind === 'panel' && wasClick) {
      const hit = this.pick();
      const action = hit?.kind === 'panel' ? this.panel.click(hit.uv) : null;
      if (action) this.hooks.controlAction(action);
    } else if (d?.kind === 'chrome' && wasClick) {
      const hit = this.pick();
      if (hit?.kind === 'screen' && hit.screen === d.screen && hit.part === d.part) this.hooks.pressSpatial(d.part, hit.uv);
    } else if (d?.kind === 'model-button' && wasClick) {
      const hit = this.pick();
      const item = hit?.kind === 'model' && hit.model === d.model && hit.part === 'toolbar' && hit.uv ? d.model.toolbarAt(hit.uv) : null;
      if (item === d.item && item && !isSlider(item)) this.hooks.modelAction(d.model, item);
    } else if (d?.kind === 'press') {
      // Click on a live display: move the real cursor there, at the clicked point.
      const hit = this.pick();
      const id = this.liveDisplay(d.screen);
      if (hit?.kind === 'screen' && hit.screen === d.screen && hit.uv && id !== null) {
        this.hooks.enterDisplay(id, hit.uv.x, hit.uv.y);
        this.cursor.hide();
        this.hooks.toast(`Mouse is on ${d.screen.source.label} — click again to use it · ${KEY_RETURN} returns`);
      }
    } else if (d?.kind === 'stage') {
      if (wasClick) this.stage?.click(this.raycaster.ray, this.active === 'hand');
    } else if (wasClick && (!d || d.kind === 'look')) {
      // Click on empty space: deselect and close the control center.
      if (!this.pick()) {
        this.hooks.closeSpatialMenu();
        this.screens.select(null);
        if (this.panel.open) this.hooks.toggleControlCenter();
      }
    }
    this.endPress();
  }

  private endPress(): void {
    if (this.drag && 'screen' in this.drag) this.drag.screen.curved?.chrome.hold(null);
    if (this.drag?.kind === 'stage') this.stage?.drop();
    this.drag = null;
    this.downAt = null;
    this.active = null;
    this.dist0 = 0;
    this.cursor.setPressed(false);
    this.canvas.classList.remove('dragging');
  }

  private onWheel = (e: WheelEvent): void => {
    this.assist = this.coarse = false;
    this.setRay(this.mouseSample(e));
    const hit = this.pick();
    if (hit?.kind === 'model') {
      e.preventDefault();
      const m = hit.model;
      const factor = Math.exp(-e.deltaY * 0.0015);
      if (e.altKey && !m.staged) {
        m.layout.distance *= factor;
        m.apply();
        m.changed();
      } else m.scaleBy(factor);
      return;
    }
    if (!hit && this.stage) {
      e.preventDefault();
      this.stage.zoom(Math.exp(e.deltaY * 0.0012), this.raycaster.ray);
      return;
    }
    if (!hit && this.hooks.turnCrown(-e.deltaY * 0.0006)) return e.preventDefault();
    if (hit?.kind !== 'screen') return;
    e.preventDefault();
    const target = hit.screen;
    this.screens.select(target);
    const factor = Math.exp(-e.deltaY * 0.0015);
    if (e.altKey) {
      target.layout.distance *= factor;
      target.apply();
    } else {
      target.scaleBy(factor);
      target.showSize();
    }
    this.screens.changed();
  };

  // ---- keyboard -------------------------------------------------------------

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey) return; // leave system shortcuts alone
    if (document.body.classList.contains('setup-open')) return; // the setup screen has focus
    const sel = this.screens.selected;
    const step = e.shiftKey ? MOVE_STEP * 5 : MOVE_STEP;
    let handled = true;

    const nudge = (dYaw: number, dPitch: number) => {
      if (sel) {
        sel.layout.yaw += dYaw;
        sel.layout.pitch += dPitch;
        sel.apply();
        this.screens.changed();
      } else if (this.mock.enabled) {
        // No selection while not tracking: arrows turn the head instead.
        this.mock.drag(dYaw / 0.15, dPitch / 0.15);
      }
    };
    const resize = (sw: number, sh: number) => {
      if (!sel) return;
      sel.resize(sel.layout.width * sw, sel.layout.height * sh);
      sel.showSize();
      this.screens.changed();
    };
    const scale = (k: number) => {
      if (!sel) return;
      sel.scaleBy(k);
      sel.showSize();
      this.screens.changed();
    };

    // ⇧1–⇧4: the modes, from any of them (by the key's place, so any layout; the cab and the hall leave these alone).
    const modeKey = /^Digit([1-4])$/.exec(e.code);
    if (modeKey && e.shiftKey && !e.altKey) {
      if (!e.repeat) this.hooks.setMode(Number(modeKey[1]));
      e.preventDefault();
      return;
    }

    switch (e.key) {
      case 'Tab':
        // In the Dozer Cab (screens put away) Tab is the control center: Space and C are the machine's there.
        if (this.screens.isSuspended) this.hooks.toggleControlCenter();
        else this.screens.cycle(e.shiftKey ? -1 : 1);
        break;
      case 'g':
      case 'G': {
        const s = this.pickCenter();
        this.screens.select(s);
        this.hooks.toast(s ? `Selected ${s.source.label}` : 'No screen in view');
        break;
      }
      case 'Escape':
        if (this.panel.open) this.hooks.toggleControlCenter();
        else this.screens.select(null);
        break;
      case 'c':
      case 'C':
      case ' ':
        this.hooks.toggleControlCenter();
        break;
      case 'ArrowLeft':
        nudge(step, 0);
        break;
      case 'ArrowRight':
        nudge(-step, 0);
        break;
      case 'ArrowUp':
        nudge(0, step);
        break;
      case 'ArrowDown':
        nudge(0, -step);
        break;
      case '=':
      case '+':
        scale(SIZE_STEP);
        break;
      case '-':
      case '_':
        scale(1 / SIZE_STEP);
        break;
      case ']':
        resize(SIZE_STEP, 1);
        break;
      case '[':
        resize(1 / SIZE_STEP, 1);
        break;
      case "'":
        resize(1, SIZE_STEP);
        break;
      case ';':
        resize(1, 1 / SIZE_STEP);
        break;
      case 't':
      case 'T':
        this.hooks.toggleCinema();
        break;
      case 'w':
      case 'W':
        if (e.shiftKey) this.hooks.cycleSpatial();
        else this.hooks.toggleSpatial();
        break;
      case 'l':
      case 'L':
        this.hooks.toggleSpatialLight();
        break;
      case 'v':
      case 'V':
        this.hooks.controlAction({ kind: 'seeThrough' });
        break;
      case 'b':
      case 'B':
        this.hooks.controlAction({ kind: 'dozer' });
        break;
      case 'y':
      case 'Y':
        this.hooks.controlAction({ kind: 'room' });
        break;
      case 'x':
      case 'X':
        this.hooks.controlAction({ kind: 'explode' });
        break;
      case 'o':
      case 'O':
        this.hooks.openModel(e.shiftKey);
        break;
      case '.':
      case ',':
        if (sel) {
          sel.layout.distance *= e.key === '.' ? SIZE_STEP : 1 / SIZE_STEP;
          sel.apply();
          this.screens.changed();
        }
        break;
      case 'a':
      case 'A':
        if (sel?.curved) this.hooks.toast('The curved display keeps its shape · ⇧W: Standard / Wide / Ultrawide');
        else if (sel) {
          sel.layout.aspectLocked = !sel.layout.aspectLocked;
          this.screens.changed();
          this.hooks.toast(sel.layout.aspectLocked ? 'Aspect ratio locked' : 'Free resize');
        } else {
          this.hooks.toast('Select a screen first (Tab / click / G)');
        }
        break;
      case 'Backspace':
        if (e.shiftKey) {
          this.hooks.resetLayout();
          this.hooks.toast('Layout reset to defaults');
        } else handled = false;
        break;
      case 'r':
      case 'R':
        this.hooks.recenter();
        break;
      case '3':
        this.hooks.toggleStereo();
        break;
      case 'd':
      case 'D':
      case '`':
        this.hooks.toggleDebug();
        break;
      case 'h':
      case 'H':
      case '?':
        this.hooks.toggleHelp(e.key === 'H');
        break;
      case '9':
        this.hooks.adjustSmoothing(-0.05);
        break;
      case '0':
        this.hooks.adjustSmoothing(0.05);
        break;
      case 'p':
      case 'P':
        this.hooks.openScreenRecordingSettings();
        break;
      case 'f':
      case 'F':
        this.hooks.toggleFullscreen();
        break;
      case 'm':
      case 'M':
        this.hooks.nextDisplay();
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  };
}

export const HELP: Array<[string, string]> = [
  ['⇧1–⇧4', `the mode, one at a time: ${MODE_KEYS} (also the control center's top row; ⌘1–⌘4 in the Mac's Mode menu)`],
  ['C / ␣', 'control center (the modes, anchor modes, 3D, 6DoF…) · in the Dozer Cab: Tab'],
  ['click', 'a screen: put the mouse on that display'],
  [KEY_RETURN, 'bring the mouse back (works anywhere)'],
  ['drag', 'pill / screen: move · empty: look (no glasses)'],
  ['corner', 'drag the arc to resize'],
  ['tap', 'Hands on: the dot is your index fingertip · tap (dip the finger, like a key) = click · keep it down = drag · a quick jab forward or a pinch also clicks'],
  ['tap+push', 'hold a screen (tap and hold, or pinch), push hand away / pull back: move it far / near'],
  ['T', 'cinema: send screen far away, huge'],
  ['W  ⇧W', 'Curved Display (⇧2): one screen wrapped round you by a lake · Standard / Wide / Ultrawide · W again: the desktop'],
  ['L', 'curved display: day / dusk · wheel on the scenery: more or less of it (immersion)'],
  ['V', 'see-through: camera → outlines only → off'],
  ['B', 'Dozer Cab (⇧3): sit in a dozer at an open-pit mine (the screens are put away) · B again: the desktop'],
  ['Y', 'Holo Room (⇧4): a hall with a hologram table, the live mine on it (the screens are put away: ⇧Q) · Y again: the desktop'],
  ['⇧Q', 'Holo Room: your screens let down behind the table / drawn up again · click, drag, corner and wheel as elsewhere; their places there are kept apart'],
  ['drag  wheel', 'Holo Room: turn / tilt the hologram (⌥ drag: slide it) · closer / further · click a machine or its tag: stay with it'],
  ['W A S D', 'Holo Room: walk (⇧ faster) · J/L turn · I/K raise / lower (⇧ tilt) · Z/⇧Z closer / further'],
  ['U  G  Tab  T', 'Holo Room: laser / as it is · the whole pit again · next machine · the board with the pit’s work'],
  ['⇧G  ⇧T', 'Holo Room: play an assessed run back on the table (Space · ← → 5 s · ↑ ↓ marks · R speed; its lines, numbers and bar take a click) · the board’s next page: the pit, the run, the scenarios'],
  ['[ ]  Enter  ↓', 'Holo Room, scenarios: the one before / next · run it on the table, or end it · its next event now'],
  ['␣  X  ⌫  ⇧X  P', 'Holo Room: the pit’s time stands still / goes on · draw on the ground (drag) · the last line out · wipe it all · instructor’s console on the laptop'],
  ['Q  N  E', 'Holo Room: the mine / 3D models on the table · day / dusk outside · projection on / off'],
  ['V  [ ]  ⇧V', 'Holo Room, 3D models: cut open (side · front · top · whole) · move the cut · the other half'],
  ['X  T  G', 'Holo Room, 3D models: take apart · names of the parts · as it first stood (drag: turn · wheel: larger)'],
  ['H  ⇧H', 'Dozer Cab: show / fold the key guide · the floating 360° view'],
  ['Enter', 'Dozer Cab: drive · W/S go · A/D steer · ↑↓ blade · ←→ tilt · Q/E gear · ⌫ back to start · N sound · Esc park (or a gamepad)'],
  ['Tab  ⇧R', 'Dozer Cab: control center · recenter (the cab keeps Space, C, F, T, R, X for the machine, parked or driving)'],
  ['U', 'Dozer Cab: next view (cab · chase · sand table) · Z/⇧Z zoom · I/K seat or height · J/L round'],
  ['Y  ⇧Y', 'Dozer Cab: see through the machine (360° cameras) · next camera on the 360° display'],
  ['T  ⇧T', 'Dozer Cab: next training drill (stockpile · pad · trench · ground types) · start it over · in the truck: the haul drill'],
  ['R ␣ F C', 'Dozer Cab: ripper down / up · horn (people walk clear) · work lights · seat belt'],
  ['N  ⇧N', 'Dozer Cab, truck: selector to N (neutral) · sound on / off (the dozer: N is its sound)'],
  ['O  X ⇧X', 'Dozer Cab: AR guidance on / off (lightbars, crest markers, people) · set / clear a reference grade'],
  ['G  ⇧G', 'Dozer Cab: start / end an assessed run (pre-start checks, scoring, record saved) · replay the last run'],
  ['P  ⇧P', 'Dozer Cab: instructor console (a window on the laptop) · import a site survey (GeoTIFF, point cloud, LandXML)'],
  ['O  ⇧O', '3D model: open a file · the demo model'],
  ['X', '3D model: explode / assemble'],
  ['model', 'drag / tap-hold: move (push / pull: far / near) · ring: turn · ⌥ drag: turn'],
  ['wheel', 'scale screen · ⌥ wheel: distance'],
  ['Tab', 'cycle selection (⇧ reverse)'],
  ['G', 'select screen in centre of view'],
  ['←↑↓→', 'move selected (⇧ ×5) · no glasses: look'],
  ['+ −', 'scale selected'],
  ['[ ]', 'width   ; \'  height'],
  [', .', 'distance closer / farther'],
  ['A', 'toggle aspect lock / free resize'],
  ['R', 'recenter heading'],
  ['3', '3D (side-by-side) on / off'],
  ['9 0', 'smoothing less / more'],
  ['D', 'debug overlay'],
  ['F', 'fullscreen   M  next display'],
  ['P', 'setup / permissions (in the Dozer Cab: the instructor console)'],
  [KEY_EXIT, 'leave the glasses view (works anywhere)'],
  ['⇧⌫', 'reset layout'],
  ['Esc', 'close / deselect   H  this help'],
];
