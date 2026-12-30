import { MathUtils, Matrix4, Vector3, type Scene, type Vector2, type WebGLRenderer } from 'three';
import { CURVED_SIZE, type CurvedMode, type SpatialPrefs, type VirtualMode } from '../../../../shared/types';
import { DemoDesktop } from '../../screens/DemoDesktop';
import { PictureBlur } from '../../screens/PictureBlur';
import type { ScreenManager } from '../../screens/ScreenManager';
import { DisplayCaptureSource, TestPatternSource } from '../../screens/ScreenSource';
import { LIMITS, type VirtualScreen } from '../../screens/VirtualScreen';
import type { ChromeAction, ChromeButton } from '../../ui/SpatialChrome';
import { LakeEnvironment } from './LakeEnvironment';

/**
 * The curve's radius in heights of the display, the same for all three shapes: an ultrawide is 74° of a
 * circle. Measured from Apple's own film of it (docs/spatial/README.md); Apple publishes no figure.
 */
export const CURVE_RADIUS = 2.76;
/** Height ÷ distance. At its largest you sit well inside the curve: an ultrawide goes 156° round you. */
const MIN_SIZE = 0.18;
const MAX_SIZE = 1.1;
export const DEFAULT_SPATIAL: SpatialPrefs = { on: false, mode: 'ultrawide', light: 'dusk', immersion: 1, yaw: 0, pitch: 0, distance: 1.75, size: 0.6 };
const ORDER: CurvedMode[] = ['standard', 'wide', 'ultrawide'];
export const MODE_NAMES: Record<CurvedMode, string> = { standard: 'Standard', wide: 'Wide', ultrawide: 'Ultrawide' };
/**
 * Changing shape, in seconds from the tap, timed frame by frame from the same film: the controls go,
 * the picture blurs, the display springs to its new width, the new picture comes through and clears,
 * and the controls come back.
 */
const CHANGE = { controlsGo: 0.08, blur: 0.36, widen: 0.33, clear: 0.8, cross: 0.12, clearFor: 0.45, controls: 0.48, controlsFor: 0.14 };
/** The width's spring: critically damped, this many radians a second. */
const SPRING = 12;
/** The blur at its height: standard deviation in display heights. */
const BLUR = 0.13;
/** Appearing: from this share of its size, faint, in this long; its controls after. */
const APPEAR = { from: 0.25, faint: 0.18, for: 0.42, controls: 0.5, controlsFor: 0.15 };
/** Longest it waits for the computer's new picture (s) before showing what there is. */
const PATIENCE_S = 6;

const modeAspect = (m: CurvedMode) => CURVED_SIZE[m].width / CURVED_SIZE[m].height;

export interface SpatialHooks {
  toast(msg: string): void;
  /** Settings changed: keep them. */
  save(): void;
  /** Switched on or off: the app's own background and controls follow. */
  changed(): void;
  setVirtualMode(mode: VirtualMode | null): void;
}

/**
 * One display, curved round you, in a lake environment: visionOS's ultrawide Mac Virtual Display, for
 * these glasses. It borrows one of the workspace's screens (the first virtual display, if there is one),
 * bends it, puts the others away, and gives everything back on leaving.
 */
export class SpatialScene {
  readonly environment: LakeEnvironment;
  private screen: VirtualScreen | null = null;
  /** The chosen screen's id, which outlives the screen: a display remade at another size comes back as a new one. */
  private id: string | null = null;
  /** Changing shape: `t` seconds in; widening began at `widen`, the picture clears from `clear` on (null: not there yet). */
  private tween: { from: number; to: number; t: number; widen: number; clear: number | null; frames: number; displayId: number | null } | null = null;
  /** Appearing: `t` seconds in (0: still waiting for the picture, for `waited` seconds). */
  private arrival: { t: number; waited: number; frames: number } | null = null;
  private readonly blur: PictureBlur;
  /** Where the display is, for the glass before it. */
  private readonly behind: { uPicture: PictureBlur['now']; uDisplay: { value: Matrix4 }; uDisplayShape: { value: Vector3 } };
  /** Width ÷ height as shown now (between two shapes while unrolling). */
  private aspect = modeAspect('ultrawide');
  private last = { distance: 0, height: 0 };
  private busy = false;
  private demo: DemoDesktop | null = null;

  constructor(
    scene: Scene,
    renderer: WebGLRenderer,
    private readonly screens: ScreenManager,
    readonly prefs: SpatialPrefs,
    private readonly hooks: SpatialHooks,
  ) {
    this.environment = new LakeEnvironment((what) => hooks.toast(`Lake environment: ${what}`));
    scene.add(this.environment.group);
    this.blur = new PictureBlur(renderer);
    this.behind = { uPicture: this.blur.now, uDisplay: { value: new Matrix4() }, uDisplayShape: { value: new Vector3(1, 1, 1) } };
    screens.onChange(() => this.onScreens());
    if (prefs.on) this.enter(null);
  }

  get on(): boolean {
    return this.prefs.on;
  }

  get display(): VirtualScreen | null {
    return this.screen;
  }

  toggle(preferred: VirtualScreen | null = null): void {
    if (this.on) this.leave();
    else {
      this.prefs.on = true;
      this.enter(preferred);
      this.hooks.toast(`Curved display: ${MODE_NAMES[this.prefs.mode]} · ⇧W shape · L day / dusk · wheel on the scenery: immersion · W or ⇧1: back to the desktop`);
    }
    this.hooks.save();
    this.hooks.changed();
  }

  /** Standard → Wide → Ultrawide → Standard. */
  cycle(): void {
    this.setMode(ORDER[(ORDER.indexOf(this.prefs.mode) + 1) % ORDER.length]);
  }

  setMode(mode: CurvedMode): void {
    if (mode === this.prefs.mode) return;
    this.prefs.mode = mode;
    if (this.on) {
      this.askForDisplay();
      this.screen?.curved?.chrome.setMode(mode);
      this.screen?.curved?.chrome.openMenu(false);
      this.start(this.canBecome(this.screen) ? modeAspect(mode) : this.targetAspect());
      this.hooks.toast(`${MODE_NAMES[mode]} · ${CURVED_SIZE[mode].width} × ${CURVED_SIZE[mode].height}`);
    }
    this.hooks.save();
    this.hooks.changed();
  }

  toggleLight(): void {
    this.prefs.light = this.prefs.light === 'day' ? 'dusk' : 'day';
    void this.environment.setLight(this.prefs.light);
    this.hooks.save();
    this.hooks.changed();
  }

  /** Turn the crown: more (+) or less of the environment. */
  turn(delta: number): void {
    this.prefs.immersion = MathUtils.clamp(this.prefs.immersion + delta, 0, 1);
    this.environment.setImmersion(this.prefs.immersion);
    this.hooks.toast(`Immersion ${Math.round(this.prefs.immersion * 100)} %`);
    this.hooks.save();
  }

  /** Back in front, at the usual size. */
  reset(): void {
    const { yaw, pitch, distance, size } = DEFAULT_SPATIAL;
    Object.assign(this.prefs, { yaw, pitch, distance, size });
    this.place();
    this.hooks.save();
  }

  /** A click on one of the display's controls. */
  press(part: ChromeButton, uv: Vector2 | null): void {
    const chrome = this.screen?.curved?.chrome;
    const a: ChromeAction | null = chrome?.action(part, uv) ?? null;
    if (!chrome || !a) return;
    if (a.kind === 'close') this.toggle();
    else if (a.kind === 'menu') chrome.openMenu(!chrome.isMenuOpen);
    else {
      chrome.openMenu(false);
      this.setMode(a.mode);
    }
  }

  /** A click anywhere else puts the menu away; true if it was open. */
  closeMenu(): boolean {
    const chrome = this.screen?.curved?.chrome;
    if (!chrome?.isMenuOpen) return false;
    chrome.openMenu(false);
    return true;
  }

  update(nowS: number, dt: number): void {
    const s = this.screen;
    if (s?.curved) {
      this.change(s, dt);
      this.appear(s, dt);
      this.crop(s);
      this.copy(s);
    }
    this.environment.update(nowS, dt, this.on ? this.screen : null);
  }

  /** The next moment of a change of shape. */
  private change(s: VirtualScreen, dt: number): void {
    const t = this.tween;
    if (!t) return;
    // The new desktop is drawn and sent to the graphics card in the first frames: long ones, which must not eat the beginning.
    t.t += t.frames++ < 3 ? Math.min(dt, 1 / 60) : dt;
    const w = Math.max(0, t.t - t.widen) * SPRING;
    const k = 1 - (1 + w) * Math.exp(-w);
    this.aspect = k > 0.999 ? t.to : t.from + (t.to - t.from) * k;
    if (t.clear === null && t.t >= CHANGE.clear && (this.pictureIsThere(s, t.displayId) || t.t > PATIENCE_S)) {
      t.clear = t.t;
      // The display may have come in another shape than the one asked for (a computer that can't make it):
      // on from here to that one's, not stretched to the shape asked for.
      const to = this.targetAspect();
      if (Math.abs(to / t.to - 1) > 0.005) Object.assign(t, { from: this.aspect, to, widen: t.t });
    }
    const after = t.clear === null ? 0 : t.t - t.clear;
    const c = s.curved!;
    const u = c.material.userData;
    u.blur.value = BLUR * (after > 0 ? Math.pow(Math.max(0, 1 - after / CHANGE.clearFor), 1.6) : Math.pow(Math.min(1, t.t / CHANGE.blur), 1.4));
    u.fresh.value = Math.min(1, after / CHANGE.cross);
    c.chrome.fade(MathUtils.clamp(Math.max(1 - t.t / CHANGE.controlsGo, (after - CHANGE.controls) / CHANGE.controlsFor), 0, 1));
    this.place();
    if (after >= CHANGE.controls + CHANGE.controlsFor && this.aspect === t.to) this.settle(s);
  }

  /** No change of shape any more: sharp, controls and all. */
  private settle(s: VirtualScreen | null): void {
    if (this.tween) this.aspect = this.tween.to;
    this.tween = null;
    if (!s?.curved) return;
    const u = s.curved.material.userData;
    u.blur.value = 0;
    u.fresh.value = 1;
    s.curved.chrome.fade(1);
  }

  /** The next moment of its appearing: it grows and turns solid, then its controls come. */
  private appear(s: VirtualScreen, dt: number): void {
    const a = this.arrival;
    if (!a) return;
    const { chrome } = s.curved!;
    if (!a.t && !this.pictureIsThere(s, null) && (a.waited += dt) < PATIENCE_S) {
      s.present(APPEAR.from, 0);
      chrome.setConnecting(true);
      return;
    }
    chrome.setConnecting(false);
    a.t += a.frames++ < 3 ? Math.min(dt, 1 / 60) : dt;
    const x = Math.min(1, a.t / APPEAR.for);
    const k = 0.5 * Math.sin((x * Math.PI) / 2) + 0.5 * x * x * (3 - 2 * x);
    s.present(APPEAR.from + (1 - APPEAR.from) * k, APPEAR.faint + (1 - APPEAR.faint) * k);
    const controls = MathUtils.clamp((a.t - APPEAR.controls) / APPEAR.controlsFor, 0, 1);
    chrome.fade(controls);
    if (controls >= 1) this.arrival = null;
  }

  /** The picture the chosen shape is to show has come (or this one will not change). `before`: the display it is replacing. */
  private pictureIsThere(s: VirtualScreen, before: number | null): boolean {
    const src = s.source;
    if (!(src instanceof DisplayCaptureSource)) return true;
    if (!src.live || src.displayId === null) return false;
    return src.displayId !== before || Math.abs(src.pixelWidth / src.pixelHeight / modeAspect(this.prefs.mode) - 1) < 0.03;
  }

  /** Keep the small copy up to date while something shows it blurred: a change of shape, or the menu's glass. */
  private copy(s: VirtualScreen): void {
    const { chrome, material } = s.curved!;
    const blurred = !!this.tween && this.tween.clear !== null;
    if (!blurred && !chrome.menuShows) return;
    this.blur.grab('now', material.map, this.aspect);
    s.group.updateWorldMatrix(true, false);
    this.behind.uDisplay.value.copy(s.group.matrixWorld).invert();
    this.behind.uDisplayShape.value.set(s.layout.width, s.layout.height, s.radius);
  }

  // ---- taking a screen and giving it back ----

  private enter(preferred: VirtualScreen | null): void {
    this.id = preferred?.id ?? null;
    const env = this.environment;
    env.setImmersion(this.prefs.immersion);
    void env.setLight(this.prefs.light);
    env.setShown(true);
    this.askForDisplay();
    this.arrival = { t: 0, waited: 0, frames: 0 };
    this.attach();
  }

  private leave(): void {
    this.prefs.on = false;
    this.tween = this.arrival = null;
    this.release();
    this.environment.setShown(false);
    this.screens.setSolo(null);
    this.hooks.setVirtualMode(null);
    this.screens.changed();
  }

  private askForDisplay(): void {
    this.hooks.setVirtualMode({ ...CURVED_SIZE[this.prefs.mode], count: 1 });
  }

  private pick(): VirtualScreen | null {
    const all = this.screens.screens;
    // Only a virtual display can change its shape, so that one if there is one.
    return all.find((s) => s.id === 'vd1') ?? all.find((s) => s.id === this.id) ?? all[0] ?? null;
  }

  private attach(): void {
    const s = this.pick();
    if (s === this.screen || !s) return;
    this.busy = true;
    this.release();
    this.screen = s;
    this.id = s.id;
    s.parked = { ...s.layout };
    s.setCurved(CURVE_RADIUS);
    const { chrome, material } = s.curved!;
    chrome.setBackdrop(this.environment.backdrop, this.behind);
    chrome.setMode(this.prefs.mode);
    Object.assign(material.userData, { held: this.blur.held, now: this.blur.now });
    if (this.arrival) s.present(APPEAR.from, 0);
    if (this.arrival || this.tween) chrome.fade(0);
    if (!this.tween) this.aspect = this.targetAspect();
    this.showDemo();
    this.place();
    this.screens.setSolo(s.id);
    this.busy = false;
  }

  private release(): void {
    const s = this.screen;
    this.screen = null;
    if (!s) return;
    if (s.parked) s.layout = s.parked;
    s.parked = null;
    s.standIn = null;
    const map = s.content.material.map;
    map?.repeat.set(1, 1);
    map?.offset.set(0, 0);
    s.setCurved(null);
    this.demo?.dispose();
    this.demo = null;
  }

  /** Displays came, went or changed shape, or the user moved or resized the display. */
  private onScreens(): void {
    if (!this.on || this.busy) return;
    if (this.screen && !this.screens.screens.includes(this.screen)) this.screen = null; // gone (its layout with it)
    this.attach();
    const s = this.screen;
    if (!s) return;
    const to = this.targetAspect();
    // While the computer makes the new display, the old one's shape says nothing.
    const waiting = !!this.tween && this.tween.clear === null && !this.pictureIsThere(s, this.tween.displayId);
    if (!waiting && Math.abs((this.tween?.to ?? this.aspect) / to - 1) > 0.005) this.start(to);
    this.showDemo();
    if (!this.tween) this.readBack(s);
  }

  /** The width the picture wants: the chosen shape, or the display's own if it couldn't be given that. */
  private targetAspect(): number {
    const want = modeAspect(this.prefs.mode);
    const src = this.screen?.source;
    if (!(src instanceof DisplayCaptureSource) || src.displayId === null) return want;
    const own = src.pixelWidth / src.pixelHeight;
    return Math.abs(own / want - 1) < 0.03 ? want : own;
  }

  /** A display the app makes itself can be made again in another shape; a real monitor can't. */
  private canBecome(s: VirtualScreen | null): boolean {
    const src = s?.source;
    return !(src instanceof DisplayCaptureSource) || src.displayId === null || s!.id === 'vd1';
  }

  /** Begin to change to another shape, or turn a change under way towards it. */
  private start(to: number): void {
    const s = this.screen;
    const t = this.tween;
    const src = s?.source;
    const displayId = src instanceof DisplayCaptureSource ? src.displayId : null;
    if (t && t.clear === null) {
      Object.assign(t, { from: this.aspect, to, widen: Math.max(t.t, CHANGE.widen) });
    } else if (Math.abs(this.aspect / to - 1) > 0.005) {
      if (s) this.blur.grab('held', s.content.material.map, this.aspect);
      this.tween = { from: this.aspect, to, t: 0, widen: CHANGE.widen, clear: null, frames: 0, displayId };
    }
    this.showDemo();
  }

  /** The stand-in desktop, only while there is no computer to show. */
  private showDemo(): void {
    const s = this.screen;
    if (!s) return;
    if (!(s.source instanceof TestPatternSource)) {
      s.standIn = null;
      return;
    }
    if (this.demo?.mode !== this.prefs.mode) {
      const old = this.demo;
      this.demo = new DemoDesktop(this.prefs.mode);
      old?.dispose();
    }
    s.standIn = this.demo;
  }

  /** Fill the display with the picture without stretching it: the middle of it, if the shapes differ. */
  private crop(s: VirtualScreen): void {
    const map = s.content.material.map;
    if (!map) return;
    const src = s.standIn ?? s.source;
    const live = !(src instanceof DisplayCaptureSource) || src.live;
    const own = live ? src.pixelWidth / src.pixelHeight : 16 / 9; // the "Connecting…" card
    const k = this.aspect / own;
    const x = Math.min(1, k);
    const y = Math.min(1, 1 / k);
    if (map.repeat.x === x && map.repeat.y === y) return;
    map.repeat.set(x, y);
    map.offset.set((1 - x) / 2, (1 - y) / 2);
  }

  // ---- where and how large ----

  private place(): void {
    const s = this.screen;
    if (!s) return;
    const p = this.prefs;
    p.distance = MathUtils.clamp(p.distance, LIMITS.minDistance, 12);
    p.size = MathUtils.clamp(p.size, MIN_SIZE, MAX_SIZE);
    const height = p.size * p.distance;
    s.layout = { id: s.id, yaw: p.yaw, pitch: p.pitch, distance: p.distance, width: height * this.aspect, height, aspectLocked: true };
    s.apply();
    this.last = { distance: s.layout.distance, height: s.layout.height };
  }

  /** Take over a move or a resize the user made on the screen's layout. */
  private readBack(s: VirtualScreen): void {
    const p = this.prefs;
    const l = s.layout;
    const moved = Math.abs(l.distance - this.last.distance) > 1e-6;
    const sized = Math.abs(l.height - this.last.height) > 1e-6;
    if (!moved && !sized && l.yaw === p.yaw && l.pitch === p.pitch) return;
    p.yaw = l.yaw;
    p.pitch = l.pitch;
    p.distance = l.distance;
    // Pushed away it keeps its size to the eye (visionOS's dynamic scale); resized, it changes it.
    if (sized) p.size = l.height / l.distance;
    this.place();
    this.hooks.save();
  }
}
