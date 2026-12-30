import { MathUtils, Quaternion, Vector3, type Camera, type Group, type Raycaster } from 'three';
import type { LibraryModel, ModelCredit, ModelPayload, Prefs } from '../../../shared/types';
import { anglesFromDirection } from '../screens/VirtualScreen';
import { vow } from '../vow';
import { buildDemoModel } from './demoModel';
import { extOf, loadModel, MODEL_EXTENSIONS } from './loadModel';
import { ModelObject, type ModelHit, type ToolbarItem, type ToolbarSlider } from './ModelObject';
import { type ModelStage, PLATE_R } from './ModelStage';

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
   * Stood on the holo room's stage: the models are put out on its plate, and back where they were when
   * it is taken away (null). How they are turned, cut and scaled meanwhile isn't kept.
   */
  setStage(stage: ModelStage | null): void {
    if (stage === this.stage) return;
    this.stage = stage;
    if (stage) return this.arrange();
    for (const m of this.items) {
      const l = this.home.get(m);
      if (l) m.layout = { ...l };
      m.setStage(null, this.workspace);
    }
    this.home.clear();
  }
  private stage: ModelStage | null = null;
  private readonly home = new Map<ModelObject, ModelObject['layout']>();
  /** The model on the stage that has the toolbar: the one last touched. */
  private active: ModelObject | null = null;

  /** One in the middle of the plate; two side by side; more in a ring: each as large as there is room for. */
  private arrange(): void {
    const stage = this.stage;
    if (!stage) return;
    const n = this.items.length;
    if (!this.active || !this.items.includes(this.active)) this.active = this.items[n - 1] ?? null;
    const ring = n < 2 ? 0 : n === 2 ? PLATE_R * 0.48 : PLATE_R * 0.62;
    const radius = n < 2 ? PLATE_R * 0.8 : Math.min(PLATE_R - ring, ring * Math.sin(Math.PI / n)) * 0.92;
    this.items.forEach((m, i) => {
      if (!this.home.has(m)) this.home.set(m, { ...m.layout });
      // (Two: left and right of the viewer; more: the first in front.)
      const a = n === 2 ? (i ? 1 : -1) * (Math.PI / 2) : (i / n) * Math.PI * 2;
      m.setStage({
        parent: stage.group,
        x: Math.sin(a) * ring,
        z: Math.cos(a) * ring,
        radius,
        height: Math.min(stage.narrow ? 1.0 : 1.2, radius * 2.1),
        plate: PLATE_R,
        eye: stage.eye,
        half: MathUtils.degToRad(stage.narrow ? 14.5 : 25),
        active: m === this.active,
        alone: n < 2,
      });
    });
  }

  /** The display changed (glasses or monitor): fit them again. */
  refit(): void {
    this.arrange();
  }

  /** A model was touched: on the stage it gets the toolbar. */
  touch(m: ModelObject): void {
    if (!this.stage || m === this.active) return;
    this.active = m;
    this.arrange();
  }

  /** The toolbar to the next of several models. */
  touchNext(step: number): void {
    const n = this.items.length;
    if (n > 1 && this.active) this.touch(this.items[(this.items.indexOf(this.active) + step + n) % n]);
  }

  /** On the stage, by keys: turn and lean every model (degrees), scale them, cut the one last touched open, show its names. */
  turnAll(turn: number, tilt: number): void {
    for (const m of this.items) m.rotateBy(turn, tilt);
  }
  zoomAll(k: number): void {
    for (const m of this.items) m.zoomBy(k);
  }
  nextCut(): ModelObject | null {
    this.active?.nextCut();
    return this.active;
  }
  flipCut(): void {
    if (this.active) this.active.cut.side = this.active.cut.side > 0 ? -1 : 1;
  }
  moveCut(by: number): void {
    if (this.active?.cut.axis) this.active.moveCut(this.active.cut.at + by);
  }
  toggleNames(): boolean {
    const on = !this.active?.names;
    for (const m of this.items) m.names = on;
    return on;
  }
  resetAll(): void {
    for (const m of this.items) m.resetView();
    this.hooks.changed();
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
        this.stage?.opening({ title: entry.label, line: 'Reading the file', part: 0.04 });
        await painted(!!this.stage);
        const payload = await vow.readLibraryModel(id);
        if (payload) await this.addPayload(id, payload, entry.label, gen);
        else this.forget(id);
      } catch (err) {
        this.hooks.toast(`Could not read ${entry.label}: ${err instanceof Error ? err.message : err}`);
      } finally {
        this.stage?.opening(null);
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
    const file = label ?? payload.files[0]?.name ?? 'model';
    this.hooks.toast(`Opening ${file}…`);
    const size = payload.files.reduce((n, f) => n + f.data.byteLength, 0);
    // How far it is, over the room's plate. (Reading a file's shape and finding its pieces hold everything up: what is being done is put there first.)
    const say = async (line: string, part: number) => {
      if (!this.stage) return;
      this.stage.opening({ title: `${file} · ${megabytes(size)}`, line, part });
      await painted(true);
    };
    try {
      await say('Reading its shape', 0.15);
      const { root, name } = await loadModel(payload.files, (s) => {
        if (s.step === 'pictures') this.stage?.opening({ title: `${file} · ${megabytes(size)}`, line: `Pictures: ${s.done} of ${s.of}`, part: 0.4 + (0.4 * s.done) / s.of });
      });
      if (gen !== undefined && gen !== this.showGen) return false;
      await say('Finding its parts', 0.85);
      const title = label ?? payload.credit?.title ?? name;
      const m = this.present(id);
      m.setModel(root, title);
      m.setCredit(creditLine(payload.credit));
      this.settle(m);
      this.hooks.toast(m.partCount > 1 ? `${title}: ${m.partCount} parts — X or the toolbar to explode` : `${title} (one piece: nothing to explode)`);
      return true;
    } catch (err) {
      this.hooks.toast(`Could not open the model: ${err instanceof Error ? err.message : err}`);
      // (Its empty place goes with it.)
      const m = this.find(id);
      if (m && !m.partCount) this.remove(m);
      return false;
    } finally {
      this.stage?.opening(null);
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
    this.touch(m);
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
    m.dispose();
    this.arrange();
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

  action(m: ModelObject, item: Exclude<ToolbarItem, ToolbarSlider>): void {
    switch (item) {
      case 'section':
        m.nextCut();
        break;
      case 'flip':
        m.cut.side = m.cut.side > 0 ? -1 : 1;
        break;
      case 'names':
        m.names = !m.names;
        break;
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

const megabytes = (n: number): string => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);

/** Once what was set has been on the screen (or a moment later, where nothing is drawn). */
const painted = (wait: boolean): Promise<void> =>
  wait
    ? new Promise((done) => {
        const t = setTimeout(done, 400);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(t);
            done();
          }),
        );
      })
    : Promise.resolve();

/** "by Anton Sereda · CC-BY-NC-4.0" */
function creditLine(c?: ModelCredit): string {
  if (!c) return '';
  return [c.author && `by ${c.author}`, c.license].filter(Boolean).join(' · ');
}
