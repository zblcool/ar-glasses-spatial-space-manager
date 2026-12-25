import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  CubeCamera,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  type MeshStandardMaterial,
  NoBlending,
  NoColorSpace,
  PMREMGenerator,
  RepeatWrapping,
  RGFormat,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureSource,
  Vector3,
  Vector4,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { compileSlowly, drawables, drawSlowly, Slices, tinyTarget, uploadSlowly } from '../../perf/slices';
import { mineHost } from '../mine/host';
import {
  type Atlas,
  bakedMaterial,
  flameMaterial,
  glassMaterial,
  haloMaterial,
  lightMaterial,
  type LightMaps,
  type MaterialDef,
  plainMaterial,
  plantMaterial,
  type RoomUniforms,
  shadeMaterial,
  viewMaterial,
  waterMaterial,
} from './roomMaterials';
import { screenLight } from './screenLight';

/**
 * The holo room: a hall on an alpine terrace with a projector table sunk in its floor. Its geometry is
 * made and its light baked offline (tools/holoroom, Blender's Cycles); here the baked light is mixed
 * from its groups (the sky by dusk or day, the lamps, the fire, the projection), so the room dims when
 * the hologram comes up and glows with it, and the fire's light moves with its flames. Reflections are
 * taken from the room itself.
 *
 * Room frame: metres, Y up, the floor at 0, the start point at the origin looking to -Z (the glass).
 */

/** The table: its centre, its top's height, its radius, and the well it stands in (tools/holoroom/model.py). */
export const TABLE = { x: 0, z: -3.5, y: -0.5, r: 1.38 };
export const WELL_R = 3.0;
/** Lamps out of sight, under the well's steps and the hearth and on top of the ring: they did their work in the bake. Drawn, they glint through where two edges meet. */
const HIDDEN = new Set(['led', 'ring_up']);
/** Where the reflections are taken from. */
const PROBE = new Vector3(0, 1.75, -1.6);
/** ... in how many pixels a side. */
const PROBE_SIZE = 256;
/** What stands about the hall, for the viewer to walk round and not through: its middle, how far one keeps from it (x, z; m). */
export const STANDING: [x: number, z: number, rx: number, rz: number][] = [
  [6.62, -7.55, 1.15, 1.15],
  [-6.62, -7.58, 1.15, 1.15],
  [-3.45, -7.35, 0.7, 0.7],
  [4.74, -1.7, 0.75, 0.75],
  [4.74, 0.22, 0.75, 0.75],
  [5.0, -0.74, 0.6, 0.6],
  [6.55, -2.75, 0.4, 0.4],
  [-5.05, -1.35, 0.65, 1.35],
  [-6.72, 3.72, 0.85, 0.85],
];
/** Eye height over the floor, standing. */
export const EYE_H = 1.65;

export type DayTime = 'dusk' | 'day';
/** The lights that were baked apart. */
type LightGroup = DayTime | 'lamps' | 'fire' | 'holo';

interface RoomFile {
  light: Record<string, number>;
  materials: Record<string, MaterialDef>;
  /** The light round each plant, by group: its mean, and how much more comes from +x, +y, +z (bake.py). */
  plants: Record<string, Record<LightGroup, number[][]>>;
}

/** How bright each light is, by time of day: the sky's light in the hall, the picture outside, the lamps, the fire. */
const LOOK: Record<DayTime, { sky: number; view: number; lamps: number; fire: number }> = {
  dusk: { sky: 3.0, view: 1.1, lamps: 1.7, fire: 1.9 },
  day: { sky: 2.4, view: 0.9, lamps: 0.5, fire: 0.8 },
};
/** The fire's colour (tools/holoroom/materials.py), against how much of it there is. */
const FIRE = new Vector3(1.0, 0.36, 0.09).divideScalar(0.25 * 1.0 + 0.55 * 0.36 + 0.2 * 0.09);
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
  /** What isn't in the reflections' picture of the room (it moves about, and is mirrored by itself). */
  readonly apart = new Group();
  /** What a panel hung in the hall is made of (Screens). */
  panel!: MeshStandardMaterial;
  private readonly pmrem: PMREMGenerator;
  private probe: WebGLRenderTarget | null = null;
  private readonly envUsers: MeshStandardMaterial[] = [];
  private readonly glass: Mesh[] = [];
  /** The grass on the terrace, its blades in no order: the first so many of them stand. */
  private readonly grass: Mesh[] = [];
  /** The ring over the well as the reflections see it: wide and soft, as the picture they are taken with is too coarse for its line. */
  private halo: Mesh | null = null;
  private ring: Mesh | null = null;
  private readonly plants = new Map<string, { by: Record<LightGroup, Vector3[]>; now: { value: Vector3[] } }>();
  private readonly maps = {} as Record<Atlas, LightMaps>;
  private readonly sky: Record<Atlas, Partial<Record<DayTime, Texture>>> = { shell: {}, detail: {} };
  private readonly views: Partial<Record<DayTime, Texture>> = {};
  private file!: RoomFile;
  /** What the reflections were last taken with; taken again when the light has moved on from it. */
  private probedAt = '';
  private probeWait = 0;
  private lastMix = '';
  /** The reflections on their way: the hall from its middle, a side a frame, lit as when the first was taken. */
  private readonly cube = new WebGLCubeRenderTarget(PROBE_SIZE, { type: HalfFloatType, generateMipmaps: false });
  private readonly round = new CubeCamera(0.05, 200, this.cube);
  private side = -1;
  private readonly heldLight = [0, 1, 2, 3, 4].map(() => new Vector3());
  /** The one before the last, to filter the next into. */
  private spare: WebGLRenderTarget | null = null;
  /** Where each picture came from: they are let go once the GPU has them, and fetched again if it loses them. */
  private readonly from = new Map<Texture, string>();
  private t = 0;
  private readonly v = new Vector3();

  private constructor(private readonly renderer: WebGLRenderer) {
    this.pmrem = new PMREMGenerator(renderer);
    this.round.position.copy(PROBE);
    this.round.coordinateSystem = renderer.coordinateSystem;
    this.round.updateCoordinateSystem();
    this.round.updateMatrixWorld(true);
    renderer.domElement.addEventListener('webglcontextrestored', () => void this.restore());
    this.uniforms = {
      uMixSky: { value: new Vector3(1, 1, 1) },
      uMixLamps: { value: new Vector3(1, 1, 1) },
      uMixHolo: { value: new Vector3() },
      uMixFire: { value: new Vector3() },
      uFlicker: { value: new Vector3(1, 1, 1) },
      uProbe: { value: PROBE },
      uSpecRef: { value: 0.2 },
      uTime: { value: 0 },
      tView: { value: null },
      uViewGain: { value: 1 },
      uNight: { value: 1 },
      ...screenLight(),
    };
  }

  /** `progress`: how much of its files are in (0..1). `samples`: a pixel's, in the pictures it will be drawn into. */
  static async load(renderer: WebGLRenderer, dayTime: DayTime = 'dusk', samples = 4, progress: (share: number) => void = () => {}): Promise<HoloRoom> {
    const room = new HoloRoom(renderer);
    room.dayTime = dayTime;
    await room.build(progress);
    await room.warm(samples, new Slices(10));
    return room;
  }

  /** Everything the first look needs, on the GPU before it: the pictures, the shaders, the shapes, the reflections. */
  private async warm(samples: number, slices: Slices): Promise<void> {
    const r = this.renderer;
    await uploadSlowly(r, this.from.keys(), slices);
    const rt = tinyTarget(samples);
    const into = (fn: () => void) => {
      const was = r.getRenderTarget();
      r.setRenderTarget(rt);
      fn();
      r.setRenderTarget(was);
    };
    const eye = this.round.children[0] as Camera;
    const things = drawables(this.scene);
    await compileSlowly(r, this.scene, eye, things, slices, into);
    await drawSlowly(things, () => into(() => r.render(this.scene, eye)), slices);
    rt.dispose();
    do {
      await slices.step();
      this.takeSide();
    } while (this.side >= 0);
  }

  /** The GPU was reset: its pictures fetched and put there again. */
  private async restore(): Promise<void> {
    await Promise.all(
      [...this.from].map(async ([t, name]) => {
        const image = await this.picture(name);
        // (Another source: room for the old one was made from pixels long let go, of no size.)
        t.dispose();
        t.source = new TextureSource(image);
        t.needsUpdate = true;
      }),
    );
    for (const a of ['shell', 'detail'] as const) this.maps[a].glow.value = await this.pairUp(a);
    this.probedAt = '';
  }

  private url(name: string): string {
    return new URL(`room/${name}`, document.baseURI).href;
  }

  /** A picture's pixels, decoded off the main thread (an image element is decoded where it is put on the GPU, and all waits for it). */
  private async picture(name: string): Promise<ImageBitmap> {
    const got = await fetch(this.url(name));
    if (!got.ok) throw new Error(`${name}: ${got.status}`);
    const as = { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const;
    const full = await createImageBitmap(await got.blob(), as);
    if (mineHost.quality !== 'lite') return full;
    // Half the size a side, for a phone-class GPU: a quarter of the memory.
    const half = await createImageBitmap(full, { ...as, resizeWidth: full.width >> 1, resizeHeight: full.height >> 1, resizeQuality: 'medium' });
    full.close();
    return half;
  }

  private async texture(name: string, kind: 'colour' | 'data' | 'light' | 'view'): Promise<Texture> {
    const t = new Texture(await this.picture(name));
    t.needsUpdate = true;
    // (Once the GPU has it, the pixels here are let go: they are half a gigabyte in all.)
    t.onUpdate = () => (t.image as ImageBitmap).close();
    this.from.set(t, name);
    t.flipY = false;
    t.colorSpace = kind === 'colour' || kind === 'view' ? SRGBColorSpace : NoColorSpace;
    if (kind === 'light' || kind === 'view') {
      // The light maps' islands lie close together: no smaller copies, they would run into each other.
      t.generateMipmaps = kind === 'view';
      t.minFilter = kind === 'view' ? LinearMipmapLinearFilter : LinearFilter;
      t.magFilter = LinearFilter;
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
    await uploadSlowly(this.renderer, [view, shell, detail], new Slices());
    this.views[day] = view;
    this.sky.shell[day] = shell;
    this.sky.detail[day] = detail;
  }

  private async build(progress: (share: number) => void): Promise<void> {
    const file = (this.file = (await (await fetch(this.url('room.json'))).json()) as RoomFile);
    const names = [...new Set(Object.values(file.materials).flatMap((d) => (d.tex ? [d.tex] : [])))];
    const tex: Record<string, Texture> = {};
    const lamps = {} as Record<Atlas, Texture>;
    const glow = {} as Record<Atlas, Texture>;
    const wait: Promise<unknown>[] = [
      new GLTFLoader().loadAsync(this.url('room.glb')),
      this.skyFor(this.dayTime),
      ...names.flatMap((n) => [
        this.texture(`${n}_albedo.webp`, 'colour').then((t) => (tex[`${n}_albedo`] = t)),
        this.texture(`${n}_normal.webp`, 'data').then((t) => (tex[`${n}_normal`] = t)),
        this.texture(`${n}_orm.webp`, 'data').then((t) => (tex[`${n}_orm`] = t)),
      ]),
      ...(['shell', 'detail'] as const).flatMap((a) => [
        this.texture(`light-${a}-lamps.webp`, 'light').then((t) => (lamps[a] = t)),
        this.pairUp(a).then((t) => (glow[a] = t)),
      ]),
    ];
    let done = 0;
    for (const w of wait) void w.then(() => progress(++done / wait.length), () => {});
    const [gltf] = (await Promise.all(wait)) as [GLTF];

    const u = this.uniforms;
    u.tView.value = this.views[this.dayTime]!;
    // An empty room's reflections, to take the first real ones with.
    this.probe = this.pmrem.fromScene(new Scene(), 0, 0.1, 10, { size: PROBE_SIZE });
    const env = this.probe.texture;

    const root = new Group();
    root.add(gltf.scene);
    this.scene.add(root);
    gltf.scene.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    gltf.scene.traverse((o) => (o as Mesh).isMesh && meshes.push(o as Mesh));
    const group = (d: MaterialDef) => (d.group === 'holo' ? u.uMixHolo : d.group === 'fire' ? u.uMixFire : u.uMixLamps);
    for (const a of ['shell', 'detail'] as const) {
      const r = file.light;
      this.maps[a] = { sky: { value: this.sky[a][this.dayTime]! }, lamps: { value: lamps[a] }, glow: { value: glow[a] }, range: { value: new Vector4(r[`${a}-${this.dayTime}`], r[`${a}-lamps`], r[`${a}-holo`], r[`${a}-fire`]) } };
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
      if (name === 'ring_light') this.ring = m;
      if (HIDDEN.has(name)) m.visible = false;
      const plant = /^plant-(.+?)(_\d+)?$/.exec(m.parent?.name.startsWith('plant-') ? m.parent.name : m.name)?.[1];
      if (plant) {
        m.material = reflecting(plantMaterial(name, def, u, this.plantLight(plant), env, plant.startsWith('bed')));
        // (Stirred by the air, it leaves the box it was made in.)
        m.geometry.computeBoundingSphere();
        m.geometry.boundingSphere!.radius += 0.2 / m.matrixWorld.getMaxScaleOnAxis();
        if (name === 'grass') {
          shuffleBlades(m.geometry);
          this.grass.push(m);
        }
      } else if (name === 'glass') {
        m.material = reflecting(glassMaterial(u, env));
        m.renderOrder = 20;
        this.glass.push(m);
      } else if (name === 'water') m.material = waterMaterial(u);
      else if (name === 'shade' || name === 'shade_linen') m.material = shadeMaterial(def, group(def), name === 'shade' ? 5 : 3.2);
      else if (def.light) m.material = lightMaterial(def, group(def), name.startsWith('ring') ? 4.5 : name === 'fire' ? 0.8 : def.group === 'holo' ? 3 / HOLO_GAIN : /^led_(shelf|out)$/.test(name) ? 2.2 : 5);
      else if (atlas) m.material = reflecting(bakedMaterial(name, def, tex, this.maps[atlas], u, env));
      else m.material = reflecting(plainMaterial(name, def, tex, u, env));
    }

    this.panel = reflecting(plainMaterial('panel', { tint: [0.050, 0.052, 0.056], rough: 0.36, metal: 0.4 }, tex, u, env));
    this.scene.add(this.apart);
    this.halo = new Mesh(new RingGeometry(1.87, 2.275, 96, 2).rotateX(Math.PI / 2).translate(0, 3.54, TABLE.z), haloMaterial(file.materials.ring_light, u, 2.0725, 0.07, 1.5));
    this.halo.visible = false;
    this.scene.add(this.halo);
    const view = new Mesh(new SphereGeometry(1, 48, 32), viewMaterial(u));
    view.frustumCulled = false;
    view.renderOrder = 10;
    this.scene.add(view);
    const flames = new Mesh(flameSheets(), flameMaterial(u));
    flames.renderOrder = 30;
    this.scene.add(flames);
    this.mix();
  }

  /** The projection's light map and the fire's, in one. */
  private async pairUp(a: Atlas): Promise<Texture> {
    const [holo, fire] = await Promise.all((['holo', 'fire'] as const).map(async (g) => new Texture(await this.picture(`light-${a}-${g}.webp`))));
    for (const t of [holo, fire]) Object.assign(t, { flipY: false, generateMipmaps: false, minFilter: LinearFilter, needsUpdate: true });
    const both = pair(this.renderer, holo, fire);
    for (const t of [holo, fire]) (t.image as ImageBitmap).close();
    return both;
  }

  /** The light round a plant, mixed anew each frame. */
  private plantLight(name: string): { value: Vector3[] } {
    const known = this.plants.get(name);
    if (known) return known.now;
    const at = this.file.plants[name];
    if (!at) throw new Error(`the room's table lacks the light round a plant: ${name}`);
    const by = Object.fromEntries(Object.entries(at).map(([g, v]) => [g, v.map((c) => new Vector3(...(c as [number, number, number])))])) as Record<LightGroup, Vector3[]>;
    // The projection and the fire have one colour each, which the mix brings: how much of it is what counts.
    for (const g of ['holo', 'fire'] as const) for (const v of by[g]) v.setScalar(v.dot(MUCH));
    const now = { value: [0, 1, 2, 3].map(() => new Vector3()) };
    this.plants.set(name, { by, now });
    return now;
  }

  /** How much of the grass stands (0..1). */
  setGrass(share: number): void {
    for (const { geometry: g } of this.grass) g.setDrawRange(0, Math.round((g.index!.count * share) / 3) * 3);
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
    // The fire doesn't dim with the lamps, but the eye opens to the hologram less than to it.
    u.uMixFire.value.copy(FIRE).multiplyScalar(l.fire * (1 - 0.25 * h));
    u.uFlicker.value.set(burn(this.t, 0), burn(this.t, 1), burn(this.t, 2));
    u.uNight.value = this.dayTime === 'dusk' ? 1 : 0;
    const lick = (u.uFlicker.value.x + u.uFlicker.value.y + u.uFlicker.value.z) / 3;
    for (const p of this.plants.values()) {
      for (const [i, v] of p.now.value.entries()) {
        v.copy(p.by[this.dayTime][i]).multiplyScalar(l.sky);
        v.addScaledVector(p.by.lamps[i], lamps);
        v.addScaledVector(this.v.copy(p.by.holo[i]).multiply(u.uMixHolo.value), 1);
        v.addScaledVector(this.v.copy(p.by.fire[i]).multiply(u.uMixFire.value), lick);
      }
    }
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
    if (this.side >= 0 || (this.lastMix !== this.probedAt && this.probeWait <= 0)) this.takeSide();
  }

  /**
   * Take the room's reflections as it is lit now, spread over seven frames: the six sides of what is
   * seen from the hall's middle, then the blurring of them for rougher surfaces.
   */
  private takeSide(): void {
    const r = this.renderer;
    const u = this.uniforms;
    const light = [u.uMixSky.value, u.uMixLamps.value, u.uMixHolo.value, u.uMixFire.value, u.uFlicker.value];
    if (this.side < 0) {
      this.side = 0;
      this.probedAt = this.lastMix;
      this.probeWait = 0.35;
      for (const [i, v] of light.entries()) this.heldLight[i].copy(v);
    }
    if (this.side === 6) {
      this.side = -1;
      const old = this.probe;
      this.probe = this.spare ? this.pmrem.fromCubemap(this.cube.texture, this.spare) : this.pmrem.fromCubemap(this.cube.texture);
      for (const m of this.envUsers) m.envMap = this.probe.texture;
      this.spare = old;
      return;
    }
    const swap = (on: boolean) => {
      for (const g of this.glass) g.visible = !on;
      if (this.ring) this.ring.visible = !on;
      if (this.halo) this.halo.visible = on;
      this.apart.visible = !on;
      // (The light as it was for the first side: put in, and what it is now taken out.)
      for (const [i, v] of light.entries()) {
        this.v.copy(v);
        v.copy(this.heldLight[i]);
        this.heldLight[i].copy(this.v);
      }
    };
    const screens = u.uScreens.value;
    u.uScreens.value = 0;
    swap(true);
    const was = r.getRenderTarget();
    const auto = r.autoClear;
    r.autoClear = true;
    r.setRenderTarget(this.cube, this.side++);
    r.render(this.scene, this.round.children[this.side - 1] as Camera);
    r.setRenderTarget(was);
    r.autoClear = auto;
    swap(false);
    u.uScreens.value = screens;
  }

  /** The room's reflections, for what else is lit by them (models on the table). */
  get environment(): Texture | null {
    return this.probe?.texture ?? null;
  }
}

/** How much light a colour is. */
const MUCH = new Vector3(0.25, 0.55, 0.2);

/** How high one part of the fire burns at a time: a slow swell, and the lick of the flames over it. */
function burn(t: number, part: number): number {
  const n = (x: number) => {
    const i = Math.floor(x);
    const f = x - i;
    const h = (k: number) => {
      const s = Math.sin((k + part * 57.3) * 127.1) * 43758.5453;
      return s - Math.floor(s) - 0.5;
    };
    return h(i) + (h(i + 1) - h(i)) * f * f * (3 - 2 * f);
  };
  return 1 + 0.3 * n(t * 0.9) + 0.34 * n(t * 3.1 + 9) + 0.16 * n(t * 7.3 + 31);
}

/** Two light maps of one colour each in one texture: the first in its red, the second in its green. */
function pair(renderer: WebGLRenderer, a: Texture, b: Texture): Texture {
  const im = a.image as { width: number; height: number };
  const to = new WebGLRenderTarget(im.width, im.height, { format: RGFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const quad = new FullScreenQuad(
    new ShaderMaterial({
      uniforms: { a: { value: a }, b: { value: b } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform sampler2D a; uniform sampler2D b; void main() { gl_FragColor = vec4(texture2D(a, vUv).g, texture2D(b, vUv).g, 0.0, 1.0); }',
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    }),
  );
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(to);
  quad.render(renderer);
  renderer.setRenderTarget(was);
  (quad.material as ShaderMaterial).dispose();
  quad.dispose();
  a.dispose();
  b.dispose();
  return to.texture;
}

/** Put a bed's blades of grass in no order, so that the first half of the triangles is every other blade, all over. */
function shuffleBlades(g: BufferGeometry): void {
  // (Each blade has a number of its own for its colour, the same at all its corners: plants.py.)
  const uv = g.attributes.uv;
  const idx = g.index!;
  const of = Array.from({ length: idx.count / 3 }, (_, i) => {
    const at = uv.getX(idx.getX(i * 3)) * 8191;
    return { i, at: at - Math.floor(at) };
  }).sort((a, b) => a.at - b.at || a.i - b.i);
  const was = idx.array.slice();
  for (const [to, { i }] of of.entries()) for (let k = 0; k < 3; k++) idx.setX(to * 3 + k, was[i * 3 + k]);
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
