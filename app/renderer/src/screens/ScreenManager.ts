import { Group, MathUtils } from 'three';
import type { DisplaysState, MirrorDisplay } from '../../../shared/types';
import { vow } from '../vow';
import { DisplayCaptureSource, TestPatternSource, type ScreenSource } from './ScreenSource';
import { LIMITS, VirtualScreen, type ScreenLayout } from './VirtualScreen';
import type { IconName } from '../ui/canvasKit';

const SAVE_DEBOUNCE_MS = 300;
const DEFAULT_DISTANCE = 2.4;
const DEFAULT_HEIGHT = 0.95;
/** Angular gap between neighbouring screens in the default arrangement. */
const GAP_DEG = 3;

interface SavedLayout {
  version: number;
  screens: ScreenLayout[];
  /** Where they hang in the holo room. */
  room?: ScreenLayout[];
}

/** A place the screens are in, other than the open space round the viewer: they have another arrangement there, kept apart. */
export interface ScreenPlace {
  readonly key: 'room';
  /** Keep a layout inside it. */
  fit(l: ScreenLayout): void;
  /** Where the next screen without a spot of its own goes, clear of those `taken`. */
  put(aspect: number, taken: readonly ScreenLayout[]): Pick<ScreenLayout, 'yaw' | 'pitch' | 'distance' | 'width' | 'height'>;
}

interface ScreenSpec {
  key: string;
  label: string;
  aspect: number;
  icon: IconName;
  accent: string;
  display: MirrorDisplay | null;
  /** Placed first (front and centre) in the default arrangement. */
  primary: boolean;
  source: () => ScreenSource;
}

const ACCENTS = ['#4aa3ff', '#3ddc84', '#f5c542', '#ff7ab6', '#b48cff', '#5ad1d1'];

/**
 * Keeps one screen per mirrored display (every display except the glasses),
 * creates/removes screens as displays come and go, and persists layouts by
 * display key so a display returns to where it was.
 */
export class ScreenManager {
  /** Parent of all screens; the anchor mode (spatial / smooth follow / head-locked) moves it. */
  readonly workspace = new Group();
  readonly screens: VirtualScreen[] = [];
  private readonly layouts = { free: new Map<string, ScreenLayout>(), room: new Map<string, ScreenLayout>() };
  private place: ScreenPlace | null = null;
  private selectedId: string | null = null;
  private saveTimer: number | null = null;
  private listeners = new Set<() => void>();
  private lastState: DisplaysState | null = null;
  /** Screens put away (the Dozer Cab is on): hidden, and their captures stopped to save the GPU and CPU. */
  private suspended = false;
  /** The curved display scene's screen: the only one shown, the others' captures stopped (null: all of them). */
  private soloId: string | null = null;

  async init(): Promise<void> {
    const raw = (await vow.loadLayout()) as Partial<SavedLayout> | null;
    const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    for (const [to, from] of [[this.layouts.free, raw?.screens], [this.layouts.room, raw?.room]] as const) {
      for (const s of Array.isArray(from) ? from : []) {
        if (s && typeof s.id === 'string' && num(s.yaw) && num(s.pitch) && num(s.distance) && num(s.width) && num(s.height)) {
          to.set(s.id, { ...s, aspectLocked: s.aspectLocked !== false });
        }
      }
    }
  }

  /** The kept arrangement of the place the screens are in. */
  private get saved(): Map<string, ScreenLayout> {
    return this.layouts[this.place?.key ?? 'free'];
  }

  /** Into another place (null: round the viewer again), each screen to its spot there. */
  setPlace(place: ScreenPlace | null): void {
    if (place === this.place) return;
    for (const s of this.screens) this.saved.set(s.id, { ...(s.parked ?? s.layout) });
    this.place = place;
    const specs = this.lastState ? this.specsFor(this.lastState) : [];
    const fresh: VirtualScreen[] = [];
    for (const s of this.screens) {
      const aspect = specs.find((x) => x.key === s.id)?.aspect ?? s.aspect;
      const saved = this.saved.get(s.id);
      s.layout = saved ? { ...saved } : this.newLayout(s.id, aspect);
      this.settle(s);
      s.fitAspect(aspect);
      if (!saved) fresh.push(s);
    }
    if (fresh.length) {
      this.placeDefaults(fresh, specs);
      this.changed();
    } else this.emit();
  }

  /** Bound by the place the screens are in, and drawn as they are there. */
  private settle(s: VirtualScreen): void {
    s.fit = this.place ? (l) => this.place?.fit(l) : null;
    s.setHung(!!this.place);
  }

  private newLayout(id: string, aspect: number): ScreenLayout {
    return { id, yaw: 0, pitch: 0, distance: DEFAULT_DISTANCE, width: DEFAULT_HEIGHT * aspect, height: DEFAULT_HEIGHT, aspectLocked: true };
  }

  get selected(): VirtualScreen | null {
    return this.screens.find((s) => s.id === this.selectedId) ?? null;
  }

  select(screen: VirtualScreen | null): void {
    if (screen?.id === this.selectedId) return;
    this.selected?.setSelected(false);
    this.selectedId = screen?.id ?? null;
    screen?.setSelected(true);
    this.emit();
  }

  cycle(dir: 1 | -1): void {
    const all = this.shown;
    if (!all.length) return;
    const i = all.findIndex((s) => s.id === this.selectedId);
    const next = i < 0 ? (dir > 0 ? 0 : all.length - 1) : (i + dir + all.length) % all.length;
    this.select(all[next]);
  }

  /** Screens that can be seen and picked (none while suspended). */
  get shown(): VirtualScreen[] {
    return this.suspended ? [] : this.screens.filter((s) => this.isOut(s));
  }

  private isOut(s: VirtualScreen): boolean {
    return !this.suspended && (this.soloId === null || s.id === this.soloId);
  }

  /** Show only this screen (null: all again). By id, so it holds when the display comes back as a new one. */
  setSolo(id: string | null): void {
    if (id === this.soloId) return;
    this.soloId = id;
    this.refreshShown();
  }

  /** After what is shown changed: hide the rest and stop their captures, bring back the shown ones'. */
  private refreshShown(): void {
    for (const s of this.screens) {
      s.group.visible = this.isOut(s);
      if (!this.isOut(s) && s.source instanceof DisplayCaptureSource) s.source.stop();
    }
    if (this.selected && !this.isOut(this.selected)) this.select(null);
    if (!this.suspended && this.lastState) this.sync(this.lastState);
  }

  get isSuspended(): boolean {
    return this.suspended;
  }

  /**
   * Put the screens away (hidden, display capture stopped) or bring them back
   * (capture restarted from the last known displays). Layouts are kept.
   */
  setSuspended(on: boolean): void {
    if (on === this.suspended) return;
    this.suspended = on;
    this.refreshShown();
  }

  /** Make the screen set match the mirrored displays. */
  sync(state: DisplaysState): void {
    this.lastState = state;
    const specs = this.specsFor(state);

    for (const s of [...this.screens]) {
      if (!specs.some((sp) => sp.key === s.id)) {
        if (s.id === this.selectedId) this.select(null);
        this.screens.splice(this.screens.indexOf(s), 1);
        s.dispose();
      }
    }

    const fresh: VirtualScreen[] = [];
    for (const spec of specs) {
      let screen = this.screens.find((s) => s.id === spec.key);
      if (!screen) {
        const saved = this.saved.get(spec.key);
        screen = new VirtualScreen(saved ? { ...saved } : this.newLayout(spec.key, spec.aspect), spec.source());
        this.settle(screen);
        screen.icon = spec.icon;
        screen.group.visible = this.isOut(screen);
        this.screens.push(screen);
        this.workspace.add(screen.group);
        if (!saved) fresh.push(screen);
      }
      screen.fitAspect(spec.aspect);
      if (screen.source instanceof DisplayCaptureSource && this.isOut(screen)) {
        screen.source.bind(spec.display, this.unavailableMessage(state));
      }
    }
    // Keep the configured order (primary first) for Tab cycling.
    this.screens.sort((a, b) => specs.findIndex((s) => s.key === a.id) - specs.findIndex((s) => s.key === b.id));
    if (fresh.length) {
      this.placeDefaults(fresh, specs);
      this.changed(); // persist, so new displays keep their spot next time
    } else this.emit();
  }

  /** Highlight the screen whose display currently has the cursor. */
  setCursorDisplay(displayId: number | null): void {
    for (const s of this.screens) {
      s.setActive(displayId !== null && s.source instanceof DisplayCaptureSource && s.source.displayId === displayId);
    }
  }

  /** Call after mutating any screen's layout; persists with a short debounce. */
  changed(): void {
    this.emit();
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.save();
    }, SAVE_DEBOUNCE_MS);
  }

  async save(): Promise<void> {
    // (A screen the curved display has: where it belongs, not where the curve has it.)
    for (const s of this.screens) this.saved.set(s.id, { ...(s.parked ?? s.layout) });
    const data: SavedLayout = { version: 2, screens: [...this.layouts.free.values()], room: [...this.layouts.room.values()] };
    await vow.saveLayout(data);
  }

  /** Forget the saved positions (in the place the screens are in) and lay the current screens out again. */
  reset(): void {
    this.saved.clear();
    const specs = this.lastState ? this.specsFor(this.lastState) : [];
    for (const s of this.screens) {
      const spec = specs.find((x) => x.key === s.id);
      s.layout = this.newLayout(s.id, spec?.aspect ?? s.aspect);
    }
    this.placeDefaults([...this.screens], specs);
    this.changed();
  }

  update(nowMs: number): void {
    if (this.suspended) return;
    for (const s of this.shown) {
      s.source.update(nowMs);
      s.standIn?.update(nowMs);
      s.update();
    }
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private unavailableMessage(state: DisplaysState): string {
    switch (state.status) {
      case 'starting':
        return 'Creating virtual display…';
      case 'unavailable':
      case 'error':
        return state.detail ?? 'Virtual display unavailable';
      default:
        return 'Display not available';
    }
  }

  private specsFor(state: DisplaysState): ScreenSpec[] {
    const specs: ScreenSpec[] = state.displays.map((d, i) => ({
      key: d.key,
      label: d.name,
      aspect: d.width / d.height,
      icon: d.kind === 'virtual' ? 'virtual' : /built-?in/i.test(d.name) || d.key === 'display-builtin' ? 'laptop' : 'display',
      accent: ACCENTS[i % ACCENTS.length],
      display: d,
      // The main display (menu bar, Dock, new windows) goes front and centre.
      primary: d.isMain,
      source: () => new DisplayCaptureSource(d.key, d.name, ACCENTS[i % ACCENTS.length]),
    }));
    // While virtual displays are still starting, keep placeholders so the layout doesn't jump.
    if (state.status === 'starting' && !specs.some((s) => s.key.startsWith('vd'))) {
      for (const key of ['vd1', 'vd2']) {
        specs.unshift({
          key,
          label: `VOW Virtual ${key.slice(2)}`,
          aspect: 16 / 9,
          icon: 'virtual',
          accent: ACCENTS[0],
          display: null,
          primary: key === 'vd1',
          source: () => new DisplayCaptureSource(key, `VOW Virtual ${key.slice(2)}`, ACCENTS[0]),
        });
      }
    }
    // Nothing to mirror (browser preview, no permission yet…): show test patterns instead of an empty room.
    if (!specs.length) {
      specs.push(
        { key: 'test-a', label: 'Test Pattern A', aspect: 16 / 9, icon: 'pattern', accent: '#4aa3ff', display: null, primary: true, source: () => new TestPatternSource('test-a', 'Test Pattern A', 1920, 1080, '#4aa3ff') },
        { key: 'test-b', label: 'Test Pattern B', aspect: 4 / 3, icon: 'pattern', accent: '#f5c542', display: null, primary: false, source: () => new TestPatternSource('test-b', 'Test Pattern B', 1024, 768, '#f5c542') },
      );
    }
    specs.sort((a, b) => Number(b.primary) - Number(a.primary));
    return specs;
  }

  /**
   * Default arrangement for screens without a saved position: the first goes
   * straight ahead if free, the rest into the nearest free angular slot,
   * alternating right / left, so they never land on top of screens already
   * placed (e.g. ones the user moved).
   */
  private placeDefaults(fresh: VirtualScreen[], specs: ScreenSpec[]): void {
    const ordered = [...fresh].sort((a, b) => specs.findIndex((s) => s.key === a.id) - specs.findIndex((s) => s.key === b.id));
    if (this.place) {
      const taken = this.screens.filter((s) => !fresh.includes(s)).map((s) => s.layout);
      for (const s of ordered) {
        Object.assign(s.layout, this.place.put(s.aspect, taken));
        s.apply();
        taken.push(s.layout);
      }
      return;
    }
    const halfWidth = (s: VirtualScreen) => MathUtils.radToDeg(Math.atan(s.layout.width / 2 / s.layout.distance));
    const occupied: Array<[number, number]> = this.screens
      .filter((s) => !fresh.includes(s) && Math.abs(s.layout.pitch) < 30)
      .map((s) => [s.layout.yaw - halfWidth(s), s.layout.yaw + halfWidth(s)]);
    const free = (lo: number, hi: number) => occupied.every(([a, b]) => hi + GAP_DEG <= a || lo - GAP_DEG >= b);
    for (const s of ordered) {
      const hw = halfWidth(s);
      let yaw = 0;
      // Scan outward from straight ahead: 0, -1, +1, -2, +2 … (right first).
      for (let step = 0; step <= 360; step++) {
        const candidate = (step % 2 === 1 ? -1 : 1) * Math.ceil(step / 2);
        if (free(candidate - hw, candidate + hw)) {
          yaw = candidate;
          break;
        }
      }
      occupied.push([yaw - hw, yaw + hw]);
      s.layout.yaw = yaw;
      s.layout.pitch = 0;
      s.layout.distance = MathUtils.clamp(s.layout.distance, LIMITS.minDistance, LIMITS.maxDistance);
      s.apply();
    }
  }
}
