import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  Mesh,
  MeshBasicMaterial,
  CircleGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShaderChunk,
  Vector3,
  type Camera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { buildDozer, EYE, type Dozer } from './dozer';
import { Kit } from './materials';
import { buildProps } from './props';
import { Terrain } from './terrain';
import { gravelTexture, rockTexture, setAnisotropy } from './textures';
import { Traffic } from './traffic';
import { Dust } from './dust';

/** Clip planes for the mine: the cab interior is close, the mountains are kilometres off. */
const NEAR = 0.1;
const FAR = 12000;
/** Sun: from behind and to the left of the dozer, mid-morning. */
const SUN_ELEVATION = 36;
const SUN_AZIMUTH = 38; // degrees from straight behind (+Z) toward the left (-X)
const EXPOSURE = 0.62;

/**
 * "Dozer Cab": you sit in the operator's seat of a crawler dozer parked on a
 * working bench of an open-pit mine. Built procedurally on first use.
 *
 * Rendered as its own pass before the VOW scene (screens, UI), with its own
 * camera clip planes, tone mapping and shadows; the workspace is drawn on top
 * so the cab's pillars never hide a screen.
 */
export class MineScene {
  readonly scene = new Scene();
  /** The dozer's frame; shifted so the operator's eye is at the origin (the head). */
  private readonly world = new Group();
  private readonly cam = new PerspectiveCamera();
  private readonly sun: DirectionalLight;
  private readonly sky: Sky;
  private readonly dozer: Dozer;
  private readonly traffic: Traffic;
  private readonly dust: Dust;
  private readonly textures: Texture[] = [];
  private brightness = 1;
  private t = 0;
  /** Where the viewer's eye is, in the dozer's frame: the operator's seat unless moved for a look round (dev). */
  private readonly eye = EYE.clone();

  constructor(private readonly renderer: WebGLRenderer) {
    patchFog();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // Shadows are rendered once per frame (in update), not once per eye.
    renderer.shadowMap.autoUpdate = false;

    const az = (SUN_AZIMUTH * Math.PI) / 180;
    const el = (SUN_ELEVATION * Math.PI) / 180;
    const sunDir = new Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));

    this.scene.add(this.world);
    this.world.position.copy(EYE).negate();

    // Sky with drifting clouds; it follows the head so it stays at infinity.
    this.sky = new Sky();
    this.sky.scale.setScalar(10000);
    this.sky.renderOrder = -10;
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6.5;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.0055;
    u.mieDirectionalG.value = 0.84;
    u.sunPosition.value.copy(sunDir);
    u.cloudCoverage.value = 0.34;
    u.cloudDensity.value = 0.5;
    u.cloudScale.value = 0.00018;
    u.cloudSpeed.value = 0.00004;
    u.cloudElevation.value = 0.55;
    this.scene.add(this.sky);
    this.scene.fog = new FogExp2(new Color('#bfb6a8'), 0.00042);

    // Sunlight with a tight shadow box round the dozer: crisp pillar shadows in the cab.
    this.sun = new DirectionalLight('#ffe4c2', 4.3);
    this.sun.position.copy(sunDir).multiplyScalar(120).add(new Vector3(0, 2, 0));
    this.sun.target.position.set(0, 2, -1);
    const sc = this.sun.shadow.camera;
    sc.left = -12;
    sc.right = 12;
    sc.top = 12;
    sc.bottom = -12;
    sc.near = 60;
    sc.far = 190;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    this.sun.castShadow = true;
    this.world.add(this.sun, this.sun.target);

    const kit = new Kit();
    const gravel = gravelTexture();
    const rock = rockTexture();
    this.textures.push(...kit.textures, gravel, rock);
    setAnisotropy(this.textures, Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    const terrain = new Terrain();
    this.world.add(terrain.build(sunDir, gravel, rock));
    this.dozer = buildDozer(kit);
    this.world.add(this.dozer.group);
    this.world.add(buildProps(terrain, kit, gravel, rock));
    this.dust = new Dust();
    this.world.add(this.dust.mesh);
    this.traffic = new Traffic(terrain, kit, this.dust);
    this.world.add(this.traffic.group);

    this.environment(sunDir);
  }

  /** Image-based light from the same sky (no sun disc) over a dirt-coloured ground. */
  private environment(sunDir: Vector3): void {
    const envScene = new Scene();
    const sky = new Sky();
    sky.scale.setScalar(80);
    const u = sky.material.uniforms;
    for (const key of Object.keys(u)) {
      const src = this.sky.material.uniforms[key].value;
      u[key].value = src?.clone ? src.clone() : src;
    }
    u.sunPosition.value.copy(sunDir);
    u.showSunDisc.value = 0;
    envScene.add(sky);
    const ground = new Mesh(new CircleGeometry(60, 32), new MeshBasicMaterial({ color: new Color('#6b5a48') }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -4;
    envScene.add(ground);
    const pmrem = new PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(envScene, 0.02, 0.1, 200).texture;
    pmrem.dispose();
    this.scene.environment = env;
    // Sky light fills the shadows; kept low so the sun reads as a clear, hard morning light.
    this.scene.environmentIntensity = 0.5;
  }

  /** Dev: look from another point of the dozer's frame (null = back in the seat). */
  viewFrom(p: Vector3 | null): void {
    this.eye.copy(p ?? EYE);
  }

  /** Cinema dims the scenery: 1 = normal. */
  setBrightness(k: number): void {
    this.brightness = k;
  }

  /** Once per frame, before rendering. */
  update(head: Camera, dt: number): void {
    this.t += dt;
    const t = this.t;
    // Idle engine: a faint, fast shiver of the whole cab around the seat.
    const shiver = 0.00045;
    const eye = this.eye;
    this.world.position.set(
      -eye.x + shiver * Math.sin(t * 151) * Math.sin(t * 2.1),
      -eye.y + shiver * 1.4 * Math.sin(t * 173 + 1) + 0.0012 * Math.sin(t * 1.7),
      -eye.z + shiver * Math.sin(t * 137 + 2),
    );
    this.sky.position.copy(head.position);
    this.sky.material.uniforms.time.value = t;
    this.dozer.update(t, dt);
    this.traffic.update(dt);
    this.dust.emitExhaust(this.dozer.exhaust, dt);
    this.dust.update(dt, head.position.clone().sub(this.world.position));
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Draw the mine for one eye (or the mono camera). */
  render(renderer: WebGLRenderer, eye: PerspectiveCamera | Camera): void {
    eye.updateMatrixWorld();
    const c = this.cam;
    c.matrixAutoUpdate = false;
    c.matrixWorldAutoUpdate = false;
    c.matrixWorld.copy(eye.matrixWorld);
    c.matrixWorldInverse.copy(eye.matrixWorld).invert();
    c.projectionMatrix.copy(eye.projectionMatrix);
    const e = c.projectionMatrix.elements;
    e[10] = -(FAR + NEAR) / (FAR - NEAR);
    e[14] = (-2 * FAR * NEAR) / (FAR - NEAR);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.near = NEAR;
    c.far = FAR;
    const tm = renderer.toneMapping;
    const ex = renderer.toneMappingExposure;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE * this.brightness;
    renderer.render(this.scene, c);
    renderer.toneMapping = tm;
    renderer.toneMappingExposure = ex;
  }
}

let fogPatched = false;
/**
 * three's FogExp2 is exp(-(d*z)^2): clear up close, then a wall. Dusty air reads
 * better as plain exponential haze, capped so distant ridges stay as silhouettes.
 * Only scenes with FogExp2 use this chunk (the VOW scene has no fog).
 */
function patchFog(): void {
  if (fogPatched) return;
  fogPatched = true;
  ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace(
    'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    'float fogFactor = min( 0.9, 1.0 - exp( - fogDensity * vFogDepth ) );',
  );
}
