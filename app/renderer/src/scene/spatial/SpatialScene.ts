import { MathUtils, type Scene, type Vector2 } from 'three';
import { CURVED_SIZE, type CurvedMode, type SpatialPrefs, type VirtualMode } from '../../../../shared/types';
import { DemoDesktop } from '../../screens/DemoDesktop';
import type { ScreenManager } from '../../screens/ScreenManager';
import { DisplayCaptureSource, TestPatternSource } from '../../screens/ScreenSource';
import { LIMITS, type VirtualScreen } from '../../screens/VirtualScreen';
import type { ChromeAction } from '../../ui/SpatialChrome';
import { LakeEnvironment } from './LakeEnvironment';

/**
 * The display's axis runs through the viewer: every part of it is equally far from the eyes, so the
 * ends are as sharp and as large as the middle. Apple publishes no radius; docs/spatial/README.md
 * has how this one was arrived at.
 */
export const CURVE_RADIUS = 1;
/** Widest it may wrap round you (degrees): the ends stay within a turn of the head. */
const MAX_ARC = 200;
const MIN_SIZE = 0.18;
export const DEFAULT_SPATIAL: SpatialPrefs = { on: false, mode: 'ultrawide', light: 'dusk', immersion: 1, yaw: 0, pitch: 0, distance: 1.75, size: 0.6 };
const ORDER: CurvedMode[] = ['standard', 'wide', 'ultrawide'];
export const MODE_NAMES: Record<CurvedMode, string> = { standard: 'Standard', wide: 'Wide', ultrawide: 'Ultrawide' };
/** Unrolling to another width. */
const TWEEN_S = 0.65;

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
  private tween: { from: number; to: number; t: number } | null = null;
  /** Width ÷ height as shown now (between two shapes while unrolling). */
  private aspect = modeAspect('ultrawide');
  private last = { distance: 0, height: 0 };
  private busy = false;
  private demo: DemoDesktop | null = null;

  constructor(
    scene: Scene,
    private readonly screens: ScreenManager,
    readonly prefs: SpatialPrefs,
    private readonly hooks: SpatialHooks,
  ) {
    this.environment = new LakeEnvironment((what) => hooks.toast(`Lake environment: ${what}`));
    scene.add(this.environment.group);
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
      this.hooks.toast(`Curved display: ${MODE_NAMES[this.prefs.mode]} · ⇧W shape · L day / dusk · wheel on the scenery: immersion · W back`);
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
      this.start();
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
  press(part: 'close' | 'menu', uv: Vector2 | null): void {
    const chrome = this.screen?.curved?.chrome;
    const a: ChromeAction | null = chrome?.action(part, uv) ?? null;
    if (!chrome || !a) return;
    if (a.kind === 'close') this.toggle();
    else if (a.kind === 'menu') chrome.openMenu(true);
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
    if (this.tween) {
      const t = this.tween;
      t.t = Math.min(1, t.t + dt / TWEEN_S);
      const k = 1 - Math.pow(1 - t.t, 4);
      this.aspect = t.from + (t.to - t.from) * k;
      if (t.t >= 1) {
        this.tween = null;
        this.aspect = this.targetAspect();
        this.showDemo();
      }
      this.place();
    }
    if (this.screen) this.crop(this.screen);
    this.environment.update(nowS, dt, this.on ? this.screen : null);
  }

  // ---- taking a screen and giving it back ----

  private enter(preferred: VirtualScreen | null): void {
    this.id = preferred?.id ?? null;
    const env = this.environment;
    env.setImmersion(this.prefs.immersion);
    void env.setLight(this.prefs.light);
    env.setShown(true);
    this.askForDisplay();
    this.attach();
  }

  private leave(): void {
    this.prefs.on = false;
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
    s.curved!.chrome.setBackdrop(this.environment.backdrop);
    s.curved!.chrome.setMode(this.prefs.mode);
    this.aspect = this.targetAspect();
    this.showDemo();
    this.place();
    this.screens.setSolo(s.id);
    this.busy = false;
  }

  private release(): void {
    const s = this.screen;
    this.screen = null;
    this.tween = null;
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
    if (Math.abs((this.tween?.to ?? this.aspect) / to - 1) > 0.005) this.start();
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

  private start(): void {
    const to = this.targetAspect();
    this.tween = { from: this.aspect, to, t: 0 };
    // Unrolling wider: the wide picture is there at once, uncovered from the middle out. Rolling up: it goes at the end.
    if (to > this.aspect) this.showDemo();
  }

  /** The stand-in desktop, only while there is no computer to show. */
  private showDemo(): void {
    const s = this.screen;
    if (!s) return;
    if (!(s.source instanceof TestPatternSource)) {
      s.standIn = null;
      return;
    }
    if (this.demo?.mode !== this.prefs.mode && !(this.tween && this.tween.to < this.tween.from)) {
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
    p.size = MathUtils.clamp(p.size, MIN_SIZE, (MathUtils.degToRad(MAX_ARC) * CURVE_RADIUS) / this.targetAspect());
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
