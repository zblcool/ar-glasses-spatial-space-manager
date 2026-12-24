import { MathUtils, Quaternion, Vector3, type Camera, type Group, type Raycaster } from 'three';
import type { LibraryModel, ModelCredit, ModelPayload, Prefs } from '../../../shared/types';
import { anglesFromDirection } from '../screens/VirtualScreen';
import { vow } from '../vow';
import { buildDemoModel } from './demoModel';
import { extOf, loadModel, MODEL_EXTENSIONS } from './loadModel';
import { ModelObject, type ModelHit, type ToolbarItem } from './ModelObject';

export interface GalleryHooks {
  toast(msg: string): void;
  /** The set of models or their state changed (control center lines). */
  changed(): void;
  savePrefs(): void;
  /** Called before the first model appears (image-based lighting). */
  ensureEnvironment(): void;
}

export interface GalleryHit {
  model: ModelObject;
  hit: ModelHit;
}

/** Gap between neighbouring models, as a fraction of their width (room for the exploded view). */
const GAP = 0.8;

/**
 * The 3D models in the room: the built-in demo, files opened with Open Model
 * or dropped on the window, and the library (app/assets/models/: one folder
 * per model, e.g. an unzipped Sketchfab download). Several can be out at once;
 * new ones are put side by side in front of you. Which models are out and where
 * each one is are saved in prefs.json.
 */
export class ModelGallery {
  readonly items: ModelObject[] = [];
  private library: LibraryModel[] | null = null;
  private loading = new Set<string>();
  /** Bumped on every show / hide, so a load started before a hide doesn't bring the models back. */
  private showGen = 0;

  constructor(
    private readonly workspace: Group,
    private readonly camera: Camera,
    private readonly prefs: Prefs,
    private readonly hooks: GalleryHooks,
  ) {}

  get shown(): boolean {
    return this.prefs.model;
  }

  /**
   * Stood on a stage (the holo room's table; its middle in the workspace, m): the models are put out
   * over it, and back where they were when it is taken away (null). What is moved meanwhile isn't kept.
   */
  setStage(at: Vector3 | null): void {
    if (!at === !this.stage && !at) return;
    if (at && !this.stage) for (const m of this.items) this.home.set(m, { ...m.layout });
    this.stage = at;
    if (at) return this.arrange();
    for (const [m, l] of this.home) {
      m.layout = { ...l };
      m.apply();
    }
    this.home.clear();
  }
  private stage: Vector3 | null = null;
  private readonly home = new Map<ModelObject, ModelObject['layout']>();

  /** Side by side over the stage, each as large as there is room for. */
  private arrange(): void {
    const at = this.stage;
    if (!at) return;
    const n = this.items.length;
    this.items.forEach((m, i) => {
      if (!this.home.has(m)) this.home.set(m, { ...m.layout });
      const x = at.x + (i - (n - 1) / 2) * 1.25;
      const d = Math.hypot(x, at.y, at.z);
      Object.assign(m.layout, { yaw: MathUtils.radToDeg(Math.atan2(-x, -at.z)), pitch: MathUtils.radToDeg(Math.asin(at.y / d)), distance: d, size: n > 1 ? 0.95 : 1.25 });
      m.apply();
    });
  }

  /** For the control center tile: the model's name, or how many there are. */
  get line(): string {
    if (!this.prefs.model) return 'Off';
    if (this.loading.size && !this.items.length) return 'Loading…';
    return this.items.length === 1 ? this.items[0].name : `${this.items.length} models`;
  }

  get exploded(): boolean {
    return this.items.some((m) => m.layout.explode >= 0.5);
  }

  // ---- showing / hiding -----------------------------------------------------

  /** Show the saved set of models (or the whole library, or the demo), or hide them all. */
  async setShown(on: boolean): Promise<void> {
    const gen = ++this.showGen;
    this.prefs.model = on;
    this.hooks.savePrefs();
    for (const m of this.items) m.visible = on;
    this.hooks.changed();
    if (!on) return;
    const want = this.prefs.modelSet?.length ? this.prefs.modelSet : await this.defaultSet();
    for (const id of want) {
      if (gen !== this.showGen) return; // hidden (or shown again) meanwhile
      if (!this.find(id)) await this.loadById(id, gen);
    }
    if (gen === this.showGen && !this.items.length && !this.loading.size) await this.loadById('demo', gen);
  }

  /** Every library model (sorted by folder name), else the demo. */
  private async defaultSet(): Promise<string[]> {
    const lib = await this.getLibrary();
    return lib.length ? lib.map((l) => l.id) : ['demo'];
  }

  async getLibrary(): Promise<LibraryModel[]> {
    this.library ??= await vow.modelLibrary().catch(() => []);
    return this.library;
  }

  private async loadById(id: string, gen: number): Promise<void> {
    if (id === 'demo') return this.addDemo();
    if (id === 'file') {
      const payload = await vow.lastModel().catch(() => null);
      if (payload) await this.addPayload('file', payload, undefined, gen);
      else this.forget('file');
      return;
    }
    if (id.startsWith('lib:')) {
      const entry = (await this.getLibrary()).find((l) => l.id === id);
      if (!entry) return this.forget(id);
      this.loading.add(id);
      this.hooks.changed();
      try {
        const payload = await vow.readLibraryModel(id);
        if (payload) await this.addPayload(id, payload, entry.label, gen);
        else this.forget(id);
      } catch (err) {
        this.hooks.toast(`Could not read ${entry.label}: ${err instanceof Error ? err.message : err}`);
      } finally {
        this.loading.delete(id);
        this.hooks.changed();
      }
    }
  }

  // ---- adding ---------------------------------------------------------------

  addDemo(): void {
    const m = this.present('demo');
    m.setModel(buildDemoModel(), 'Gear Pump (demo)');
    m.setCredit('');
    this.settle(m);
  }

  /** Open Model…: replaces the previously opened file. */
  async openFile(): Promise<void> {
    let payload: ModelPayload | null;
    try {
      payload = await vow.openModel();
    } catch (err) {
      this.hooks.toast(`Could not read the model: ${err instanceof Error ? err.message : err}`);
      return;
    }
    if (payload) await this.addPayload('file', payload);
  }

  /** Files dropped on the window (the model plus its textures / .mtl). Not remembered: the app never learns their path. */
  async dropFiles(files: File[]): Promise<void> {
    const main = files.find((f) => MODEL_EXTENSIONS.includes(extOf(f.name)));
    if (!main) {
      if (files.length) this.hooks.toast(`Drop a 3D model (${MODEL_EXTENSIONS.join(', ')})`);
      return;
    }
    const rest = files.filter((f) => f !== main);
    const payload: ModelPayload = { files: await Promise.all([main, ...rest].map(async (f) => ({ name: f.name, data: await f.arrayBuffer() }))) };
    await this.addPayload('drop', payload);
  }

  /** `gen`: the show this load belongs to; if the models were hidden since, it is dropped. */
  private async addPayload(id: string, payload: ModelPayload, label?: string, gen?: number): Promise<boolean> {
    this.hooks.toast(`Opening ${label ?? payload.files[0]?.name ?? 'model'}…`);
    try {
      const { root, name } = await loadModel(payload.files);
      if (gen !== undefined && gen !== this.showGen) return false;
      const title = label ?? payload.credit?.title ?? name;
      const m = this.present(id);
      m.setModel(root, title);
      m.setCredit(creditLine(payload.credit));
      this.settle(m);
      this.hooks.toast(m.partCount > 1 ? `${title}: ${m.partCount} parts — X or the toolbar to explode` : `${title} (one piece: nothing to explode)`);
      return true;
    } catch (err) {
      this.hooks.toast(`Could not open the model: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }

  /** The ModelObject for an id: the existing one (its model gets replaced) or a new one placed next to the others. */
  private present(id: string): ModelObject {
    this.hooks.ensureEnvironment();
    let m = this.find(id);
    if (!m) {
      const saved = this.prefs.modelLayouts?.[id];
      m = new ModelObject(id, saved, () => this.saveLayout(m!));
      this.workspace.add(m.group);
      this.items.push(m);
      if (!saved) this.placeBeside(m);
      this.arrange();
    }
    return m;
  }

  private settle(m: ModelObject): void {
    m.visible = true;
    this.prefs.model = true;
    if (m.id !== 'drop') {
      const set = new Set(this.prefs.modelSet ?? this.items.filter((x) => x !== m && x.id !== 'drop').map((x) => x.id));
      set.add(m.id);
      this.prefs.modelSet = [...set];
    }
    this.hooks.savePrefs();
    this.hooks.changed();
  }

  /** Put a new model in front of you, in the nearest free slot beside the models already out (right first). */
  private placeBeside(m: ModelObject): void {
    const inv = this.workspace.getWorldQuaternion(new Quaternion()).invert();
    const gaze = anglesFromDirection(this.camera.getWorldDirection(new Vector3()).applyQuaternion(inv));
    const l = m.layout;
    const halfWidth = (size: number, distance: number) => MathUtils.radToDeg(Math.atan((size / 2) * (1 + GAP) / distance));
    const others = this.items.filter((x) => x !== m && x.visible).map((x) => [x.layout.yaw, halfWidth(x.layout.size, x.layout.distance)] as const);
    const hw = halfWidth(l.size, l.distance);
    const free = (yaw: number) => others.every(([y, w]) => Math.abs(MathUtils.euclideanModulo(yaw - y + 180, 360) - 180) >= w + hw);
    let yaw = gaze.yaw;
    for (let k = 0; k <= 12; k++) {
      const candidate = gaze.yaw + (k % 2 === 1 ? -1 : 1) * Math.ceil(k / 2) * 2 * hw;
      if (free(candidate)) {
        yaw = candidate;
        break;
      }
    }
    l.yaw = yaw;
    l.pitch = MathUtils.clamp(gaze.pitch - 8, -40, 20);
    m.apply();
    this.saveLayout(m);
  }

  // ---- removing / actions -----------------------------------------------------

  /** ✕ on a model's toolbar: put it away (the others stay). */
  remove(m: ModelObject): void {
    this.items.splice(this.items.indexOf(m), 1);
    this.home.delete(m);
    this.arrange();
    m.dispose();
    this.forget(m.id);
    if (!this.items.length) {
      this.prefs.model = false;
      this.hooks.toast('3D models hidden — Control Center › 3D Model brings them back');
    }
    this.hooks.savePrefs();
    this.hooks.changed();
  }

  private forget(id: string): void {
    if (this.prefs.modelSet) this.prefs.modelSet = this.prefs.modelSet.filter((x) => x !== id);
  }

  action(m: ModelObject, item: Exclude<ToolbarItem, 'slider'>): void {
    switch (item) {
      case 'explode':
        m.toggleExplode();
        break;
      case 'spin':
        m.toggleSpin();
        break;
      case 'reset':
        m.resetView();
        break;
      case 'close':
        this.remove(m);
        return;
    }
    this.hooks.changed();
  }

  /** X / the Explode tile: explode every model, or put them all back together if any is apart. */
  toggleExplodeAll(): void {
    const target = this.exploded ? 0 : 1;
    for (const m of this.items) m.setExplode(target);
    this.hooks.changed();
  }

  private saveLayout(m: ModelObject): void {
    if (m.id === 'drop' || this.stage) return;
    this.prefs.modelLayouts = { ...this.prefs.modelLayouts, [m.id]: { ...m.layout } };
    this.hooks.savePrefs();
  }

  find(id: string): ModelObject | undefined {
    return this.items.find((m) => m.id === id);
  }

  // ---- per frame / picking ------------------------------------------------------

  /** The model under a ray: any model's pill or toolbar first (they draw on top), else the nearest body / ring. */
  pick(raycaster: Raycaster): GalleryHit | null {
    let best: GalleryHit | null = null;
    const ui = (h: ModelHit) => h.part === 'pill' || h.part === 'toolbar';
    for (const model of this.items) {
      const hit = model.pick(raycaster);
      if (!hit) continue;
      if (!best || (ui(hit) && !ui(best.hit)) || (ui(hit) === ui(best.hit) && hit.distance < best.hit.distance)) best = { model, hit };
    }
    return best;
  }

  /** The nearest model pill or toolbar on the ray. */
  pickUi(raycaster: Raycaster): GalleryHit | null {
    let best: GalleryHit | null = null;
    for (const model of this.items) {
      const hit = model.pickUi(raycaster);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { model, hit };
    }
    return best;
  }

  hover(target: GalleryHit | null): void {
    for (const m of this.items) m.hover(target?.model === m ? target.hit : null);
  }

  update(dt: number): void {
    for (const m of this.items) m.update(dt);
  }
}

/** "by Anton Sereda · CC-BY-NC-4.0" */
function creditLine(c?: ModelCredit): string {
  if (!c) return '';
  return [c.author && `by ${c.author}`, c.license].filter(Boolean).join(' · ');
}
