import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  type MeshStandardMaterial,
  NoColorSpace,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mineHost } from '../mine/host';
import {
  type Atlas,
  bakedMaterial,
  flameMaterial,
  glassMaterial,
  lightMaterial,
  type LightMaps,
  type MaterialDef,
  plainMaterial,
  type RoomUniforms,
  shadeMaterial,
  viewMaterial,
  waterMaterial,
} from './roomMaterials';

/**
 * The holo room: a hall on an alpine terrace with a projector table sunk in its floor. Its geometry is
 * made and its light baked offline (tools/holoroom, Blender's Cycles); here the baked light is mixed
 * from its groups (the sky by dusk or day, the lamps and the fire, the projection), so the room dims
 * when the hologram comes up and glows with it. Reflections are taken from the room itself.
 *
 * Room frame: metres, Y up, the floor at 0, the start point at the origin looking to -Z (the glass).
 */

/** The table: its centre, its top's height, its radius, and the well it stands in (tools/holoroom/model.py). */
export const TABLE = { x: 0, z: -3.5, y: -0.5, r: 1.38 };
export const WELL_R = 3.0;
/** Where the reflections are taken from. */
const PROBE = new Vector3(0, 1.75, -1.6);
/** Eye height over the floor, standing. */
export const EYE_H = 1.65;

export type DayTime = 'dusk' | 'day';

interface RoomFile {
  light: Record<string, number>;
  materials: Record<string, MaterialDef>;
}

/** How bright each light is, by time of day: the sky's light in the hall, the picture outside, the lamps. */
const LOOK: Record<DayTime, { sky: number; view: number; lamps: number }> = {
  dusk: { sky: 3.0, view: 1.1, lamps: 1.7 },
  day: { sky: 1.0, view: 1.0, lamps: 0.45 },
};
/** The projection's light, against the strength it was baked with. */
const HOLO_GAIN = 5;

export class HoloRoom {
  readonly scene = new Scene();
  readonly uniforms: RoomUniforms;
  /** 0: the lamps up, no projection; 1: the projection on, the lamps down for it. */
  holo = 0;
  /** The projection's light on the room (linear colour, 1 = as baked). */
  readonly holoTint = new Vector3(0.45, 1.1, 1.3);
  /** Lamps while the projection is on, against without it. */
  lampsWithHolo = 0.55;
  dayTime: DayTime = 'dusk';
  private readonly pmrem: PMREMGenerator;
  private probe: WebGLRenderTarget | null = null;
  private readonly envUsers: MeshStandardMaterial[] = [];
  private readonly glass: Mesh[] = [];
  private readonly maps = {} as Record<Atlas, LightMaps>;
  private readonly sky: Record<Atlas, Partial<Record<DayTime, Texture>>> = { shell: {}, detail: {} };
  private readonly views: Partial<Record<DayTime, Texture>> = {};
  private file!: RoomFile;
  private readonly loader = new TextureLoader();
  /** What the reflections were last taken with; taken again when the light has moved on from it. */
  private probedAt = '';
  private probeWait = 0;
  private lastMix = '';
  private t = 0;

  private constructor(private readonly renderer: WebGLRenderer) {
    this.pmrem = new PMREMGenerator(renderer);
    this.uniforms = {
      uMixSky: { value: new Vector3(1, 1, 1) },
      uMixLamps: { value: new Vector3(1, 1, 1) },
      uMixHolo: { value: new Vector3() },
      uProbe: { value: PROBE },
      uSpecRef: { value: 0.2 },
      uTime: { value: 0 },
      tView: { value: null },
      uViewGain: { value: 1 },
    };
  }

  static async load(renderer: WebGLRenderer, dayTime: DayTime = 'dusk'): Promise<HoloRoom> {
    const room = new HoloRoom(renderer);
    room.dayTime = dayTime;
    await room.build();
    return room;
  }

  private url(name: string): string {
    return new URL(`room/${name}`, document.baseURI).href;
  }

  private async texture(name: string, kind: 'colour' | 'data' | 'light' | 'view'): Promise<Texture> {
    const t = await this.loader.loadAsync(this.url(name));
    t.flipY = false;
    t.colorSpace = kind === 'colour' || kind === 'view' ? SRGBColorSpace : NoColorSpace;
    if (kind === 'light' || kind === 'view') {
      // The light maps' islands lie close together: no smaller copies, they would run into each other.
      t.generateMipmaps = kind === 'view';
      t.minFilter = kind === 'view' ? LinearMipmapLinearFilter : LinearFilter;
      t.magFilter = LinearFilter;
      if (mineHost.quality === 'lite') halve(t);
    } else {
      t.wrapS = t.wrapT = RepeatWrapping;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    }
    return t;
  }

  /** The sky's maps for a time of day (each loaded when first wanted). */
  private async skyFor(day: DayTime): Promise<void> {
    if (this.views[day]) return;
    const [view, shell, detail] = await Promise.all([this.texture(`view-${day}.webp`, 'view'), this.texture(`light-shell-${day}.webp`, 'light'), this.texture(`light-detail-${day}.webp`, 'light')]);
    this.views[day] = view;
    this.sky.shell[day] = shell;
    this.sky.detail[day] = detail;
  }

  private async build(): Promise<void> {
    const file = (this.file = (await (await fetch(this.url('room.json'))).json()) as RoomFile);
    const names = [...new Set(Object.values(file.materials).flatMap((d) => (d.tex ? [d.tex] : [])))];
    const tex: Record<string, Texture> = {};
    const lamps = {} as Record<Atlas, Texture>;
    const holo = {} as Record<Atlas, Texture>;
    const [gltf] = await Promise.all([
      new GLTFLoader().loadAsync(this.url('room.glb')),
      this.skyFor(this.dayTime),
      ...names.flatMap((n) => [
        this.texture(`${n}_albedo.webp`, 'colour').then((t) => (tex[`${n}_albedo`] = t)),
        this.texture(`${n}_normal.webp`, 'data').then((t) => (tex[`${n}_normal`] = t)),
        this.texture(`${n}_orm.webp`, 'data').then((t) => (tex[`${n}_orm`] = t)),
      ]),
      ...(['shell', 'detail'] as const).flatMap((a) => [this.texture(`light-${a}-lamps.webp`, 'light').then((t) => (lamps[a] = t)), this.texture(`light-${a}-holo.webp`, 'light').then((t) => (holo[a] = t))]),
    ]);

    const u = this.uniforms;
    u.tView.value = this.views[this.dayTime]!;
    // An empty room's reflections, to take the first real ones with.
    this.probe = this.pmrem.fromScene(new Scene(), 0, 0.1, 10, { size: 256 });
    const env = this.probe.texture;

    const root = new Group();
    root.add(gltf.scene);
    this.scene.add(root);
    gltf.scene.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    gltf.scene.traverse((o) => (o as Mesh).isMesh && meshes.push(o as Mesh));
    const group = (d: MaterialDef) => (d.group === 'holo' ? u.uMixHolo : u.uMixLamps);
    for (const a of ['shell', 'detail'] as const) {
      const r = file.light;
      this.maps[a] = { sky: { value: this.sky[a][this.dayTime]! }, lamps: { value: lamps[a] }, holo: { value: holo[a] }, range: { value: new Vector3(r[`${a}-${this.dayTime}`], r[`${a}-lamps`], r[`${a}-holo`]) } };
    }
    const reflecting = (m: MeshStandardMaterial) => {
      this.envUsers.push(m);
      return m;
    };
    for (const m of meshes) {
      const name = (m.material as { name: string }).name;
      const def = file.materials[name];
      if (!def) throw new Error(`the room's model has a material the table lacks: ${name}`);
      const atlas: Atlas | null = m.geometry.attributes.uv1 ? (/^detail/.test(m.parent?.name ?? '') || /^detail/.test(m.name) ? 'detail' : 'shell') : null;
      m.matrixAutoUpdate = false;
      if (name === 'glass') {
        m.material = reflecting(glassMaterial(u, env));
        m.renderOrder = 20;
        this.glass.push(m);
      } else if (name === 'water') m.material = waterMaterial(u);
      else if (name === 'shade' || name === 'shade_linen') m.material = shadeMaterial(def, group(def), name === 'shade' ? 5 : 3.2);
      else if (def.light) m.material = lightMaterial(def, group(def), name.startsWith('ring') ? 4.5 : name === 'fire' ? 3 : def.group === 'holo' ? 3 / HOLO_GAIN : 5);
      else if (atlas) m.material = reflecting(bakedMaterial(name, def, tex, this.maps[atlas], u, env));
      else m.material = reflecting(plainMaterial(name, def, tex, u, env));
    }

    const view = new Mesh(new SphereGeometry(1, 48, 32), viewMaterial(u));
    view.frustumCulled = false;
    view.renderOrder = 10;
    this.scene.add(view);
    const flames = new Mesh(flameSheets(), flameMaterial(u));
    flames.renderOrder = 30;
    this.scene.add(flames);
    this.mix();
  }

  /** Another time of day (its maps are loaded first; the room stays as it was till then). */
  async setDayTime(day: DayTime): Promise<void> {
    await this.skyFor(day);
    this.dayTime = day;
    this.uniforms.tView.value = this.views[day]!;
    for (const a of ['shell', 'detail'] as const) {
      this.maps[a].sky.value = this.sky[a][day]!;
      this.maps[a].range.value.x = this.file.light[`${a}-${day}`];
    }
    this.probedAt = '';
  }

  private mix(): void {
    const u = this.uniforms;
    const l = LOOK[this.dayTime];
    const h = this.holo;
    const lamps = l.lamps * (1 + (this.lampsWithHolo - 1) * h);
    u.uMixSky.value.setScalar(l.sky);
    u.uMixLamps.value.setScalar(lamps);
    u.uMixHolo.value.copy(this.holoTint).multiplyScalar(h * HOLO_GAIN);
    u.uViewGain.value = l.view;
    u.uSpecRef.value = 0.10 + 0.22 * lamps + (this.dayTime === 'day' ? 0.4 : 0);
    this.lastMix = `${this.dayTime} ${lamps.toFixed(2)} ${h.toFixed(1)}`;
  }

  update(dt: number): void {
    this.t += dt;
    this.uniforms.uTime.value = this.t;
    this.mix();
    // The reflections follow the light in steps: a few times through a fade, once it has settled.
    this.probeWait -= dt;
    if (this.lastMix !== this.probedAt && this.probeWait <= 0) this.reflect();
  }

  /** Take the room's reflections as it is lit now. */
  private reflect(): void {
    this.probedAt = this.lastMix;
    this.probeWait = 0.35;
    for (const g of this.glass) g.visible = false;
    const next = this.pmrem.fromScene(this.scene, 0, 0.05, 200, { size: 256, position: PROBE });
    for (const g of this.glass) g.visible = true;
    const old = this.probe;
    this.probe = next;
    for (const m of this.envUsers) m.envMap = next.texture;
    old?.dispose();
  }

  /** The room's reflections, for what else is lit by them (models on the table). */
  get environment(): Texture | null {
    return this.probe?.texture ?? null;
  }
}

/** Half the picture's size, for a phone-class GPU. */
function halve(t: Texture): void {
  const im = t.image as HTMLImageElement;
  const cv = document.createElement('canvas');
  cv.width = im.width >> 1;
  cv.height = im.height >> 1;
  cv.getContext('2d')!.drawImage(im, 0, 0, cv.width, cv.height);
  t.image = cv;
}

/** Three upright sheets over the fire's bed (tools/holoroom/model.py: fire-bed), for the flames. */
function flameSheets(): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const [i, x] of [7.68, 7.73, 7.78].entries()) {
    const z0 = 0.47;
    const z1 = -1.67;
    const y0 = 0.655;
    const y1 = 1.03;
    pos.push(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}
