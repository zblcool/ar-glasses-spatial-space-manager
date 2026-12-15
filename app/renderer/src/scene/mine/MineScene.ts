import {
  ACESFilmicToneMapping,
  CircleGeometry,
  Color,
  DirectionalLight,
  FogExp2,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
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
import { DUST_COLOUR, Dust } from './dust';
import { Ground } from './ground';
import { DriveInput, type DriveEvent } from './input';
import { TrackMarks } from './marks';
import { Kit } from './materials';
import { Props } from './props';
import { EngineSound } from './sound';
import { Terrain } from './terrain';
import { gravelTexture, rockTexture, setAnisotropy } from './textures';
import { Traffic } from './traffic';
import { CAPACITY, Vehicle, type Controls, type Obstacle, type World } from './vehicle';

/** Clip planes for the mine: the cab interior is close, the mountains are kilometres off. */
const NEAR = 0.1;
const FAR = 12000;
/** Sun: from behind and to the left of the dozer's start, mid-morning. */
const SUN_ELEVATION = 36;
const SUN_AZIMUTH = 38; // degrees from straight behind (+Z) toward the left (-X)
const EXPOSURE = 0.62;
/** Shadow box half size round the dozer (m) and its map size. */
const SHADOW_HALF = 14;
const SHADOW_MAP = 4096;
/** How far from the pit centre the dozer may go: 40 m past the rim. */
const BEYOND_RIM = 40;

/**
 * "Dozer Cab": you sit in the operator's seat of a crawler dozer on a working
 * bench of an open-pit mine, and can drive it: down the haul ramps to the pit
 * floor and up to the rim, pushing soil with the blade. Built procedurally on
 * first use.
 *
 * The mine stays put and the camera rides in the cab (its pose times the
 * seat times the head), so sky, sun and fog need nothing special.
 *
 * Rendered as its own pass before the VOW scene (screens, UI), with its own
 * camera clip planes, tone mapping and shadows; the workspace is drawn on top
 * so the cab's pillars never hide a screen.
 */
/** The soil steps at this fixed interval (s). */
const SOIL_DT = 1 / 30;

export class MineScene {
  readonly scene = new Scene();
  private readonly cam = new PerspectiveCamera();
  private readonly sun: DirectionalLight;
  private readonly sunDir: Vector3;
  private readonly sky: Sky;
  private readonly ground: Ground;
  private readonly dozer: Dozer;
  private readonly props: Props;
  private readonly traffic: Traffic;
  private readonly dust: Dust;
  private readonly marks: TrackMarks;
  readonly vehicle = new Vehicle();
  readonly input = new DriveInput();
  private readonly sound = new EngineSound();
  private readonly world: World;
  private readonly obstacles: Obstacle[] = [];
  private readonly textures: Texture[] = [];
  private brightness = 1;
  private t = 0;
  /** Where the viewer's eye is, in the dozer's frame: the operator's seat unless moved for a look round (dev). */
  private readonly eye = EYE.clone();
  /** Dozer frame (with the seat and the shaking) to mine frame, this frame. */
  private readonly cab = new Matrix4();
  private readonly seat = new Matrix4();
  private readonly camPos = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly dustAcc = [0, 0, 0];
  /** Last blade position the soil saw, and whether that step changed anything. */
  private lastBlade = '';
  private soilBusy = true;
  private soilAcc = 0;
  /** Messages for the user (main wires this to the toast). */
  onToast: (msg: string) => void = () => {};

  constructor(private readonly renderer: WebGLRenderer) {
    patchFog();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // Shadows are rendered once per frame (in update), not once per eye.
    renderer.shadowMap.autoUpdate = false;

    const az = (SUN_AZIMUTH * Math.PI) / 180;
    const el = (SUN_ELEVATION * Math.PI) / 180;
    const sunDir = new Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.sunDir = sunDir;

    // Sky with drifting clouds; it follows the eye so it stays at infinity.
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

    // Sunlight with a tight shadow box that follows the dozer: crisp pillar shadows in the cab.
    this.sun = new DirectionalLight('#ffe4c2', 4.3);
    const sc = this.sun.shadow.camera;
    sc.left = -SHADOW_HALF;
    sc.right = SHADOW_HALF;
    sc.top = SHADOW_HALF;
    sc.bottom = -SHADOW_HALF;
    sc.near = 60;
    sc.far = 190;
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target);

    const kit = new Kit();
    const gravel = gravelTexture();
    const rock = rockTexture();
    this.textures.push(...kit.textures, gravel, rock);

    const terrain = new Terrain();
    this.scene.add(terrain.build(sunDir, gravel, rock));
    this.ground = new Ground(terrain);
    this.scene.add(this.ground.mesh);
    this.dozer = buildDozer(kit);
    this.scene.add(this.dozer.group);
    this.props = new Props(terrain, this.ground, kit, gravel, rock);
    this.scene.add(this.props.group);
    this.dust = new Dust();
    this.scene.add(this.dust.mesh);
    this.traffic = new Traffic(terrain, this.ground, kit, this.dust);
    this.scene.add(this.traffic.group);
    this.marks = new TrackMarks();
    this.textures.push(this.marks.texture);
    this.scene.add(this.marks.mesh);
    setAnisotropy(this.textures, Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    const ground = this.ground;
    const props = this.props;
    this.world = {
      support: (x, z) => Math.max(ground.height(x, z), props.supportAt(x, z)),
      wall: (b) => ground.wall(b),
      obstacles: this.obstacles,
      inBounds: (x, z) => terrain.toPolar(x, z)[0] < terrain.rimRho + BEYOND_RIM,
    };
    // The way the dozer came in: tracks across the bench behind it.
    const h = (x: number, z: number) => ground.height(x, z);
    for (let z = 38; z >= 0; z -= 0.3) {
      this.marks.lay(0, -1.275, z, 0, -1, h);
      this.marks.lay(1, 1.275, z, 0, -1, h);
    }
    this.vehicle.place(0, 0, 0, this.world);
    // Soil seeded above (spoil, windrows, the excavator's muck pile) into the pit mesh, then the patch.
    ground.flush();
    ground.update(0, 0);

    this.environment(sunDir);
    this.placeCamera(new Vector3());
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

  // ---- dev hooks (tests) -----------------------------------------------------

  /** Dev: look from another point of the dozer's frame (null = back in the seat). */
  viewFrom(p: Vector3 | null): void {
    this.eye.copy(p ?? EYE);
  }

  /** Dev: drive with these commands instead of keys and pads (null = hand back). */
  drive(c: Partial<Controls> | null): void {
    this.input.override = c;
  }

  /** Dev: put the dozer somewhere (mine frame), facing yaw (0 = -Z). */
  teleport(x: number, z: number, yaw = 0): void {
    this.vehicle.place(x, z, yaw, this.world);
    this.marks.lift();
  }

  /** Dev: what the dozer is doing. */
  state(): Record<string, number | string | boolean> {
    const v = this.vehicle;
    return {
      x: +v.x.toFixed(3),
      z: +v.z.toFixed(3),
      y: +v.y.toFixed(3),
      yaw: +v.yaw.toFixed(4),
      pitch: +((v.pitch * 180) / Math.PI).toFixed(2),
      roll: +((v.roll * 180) / Math.PI).toFixed(2),
      speed: +v.speed.toFixed(3),
      gear: v.gearLabel,
      lift: +v.lift.toFixed(3),
      tilt: +v.tilt.toFixed(3),
      load: +v.load.toFixed(2),
      slip: +v.slip.toFixed(2),
      rpm: Math.round(v.rpm),
      blocked: v.blocked,
      driving: this.input.driving,
      source: this.input.source ?? '',
    };
  }

  /** Dev: soil moved over a box (m^3, + heaped, - dug) and the ground height at a point. */
  soil(x0: number, z0: number, x1: number, z1: number): number {
    return this.ground.volume(x0, z0, x1, z1);
  }

  heightAt(x: number, z: number): number {
    return this.ground.height(x, z);
  }

  /** Dev: run the mine for `seconds` without drawing (tests: the browser is slow to draw it headless). */
  simulate(head: Camera, seconds: number, step = 1 / 30): void {
    for (let s = 0; s < seconds - 1e-9; s += step) this.update(head, step);
  }

  // ---- frame -------------------------------------------------------------------

  /** Cinema dims the scenery: 1 = normal. */
  setBrightness(k: number): void {
    this.brightness = k;
  }

  /** Whether the mine is on screen (main calls this every frame): keys and sound only then. */
  setShown(on: boolean): void {
    this.input.enabled = on;
    if (!on) {
      if (this.input.driving) this.input.stop();
      this.sound.update(0, 0, 0, false);
    }
  }

  private onEvent(e: DriveEvent): void {
    const v = this.vehicle;
    switch (e) {
      case 'start':
        this.sound.start();
        this.onToast(
          this.input.source === 'pad'
            ? 'Driving (gamepad): left stick drive · right stick blade · LB/RB gear · Start: park'
            : 'Driving: W/S go · A/D steer · ↑↓ blade · ←→ tilt · Q/E gear · Esc: park',
        );
        break;
      case 'stop':
        this.onToast('Dozer parked · Enter to drive');
        break;
      case 'gearUp':
      case 'gearDown':
        v.shiftGear(e === 'gearUp' ? 1 : -1);
        this.onToast(`Gear ${v.gear}`);
        break;
      case 'reset':
        this.teleport(0, 0, 0);
        v.lift = 0;
        v.tilt = 0;
        this.onToast('Dozer back at the start');
        break;
      case 'sound':
        this.sound.muted = !this.sound.muted;
        this.onToast(this.sound.muted ? 'Engine sound off' : 'Engine sound on');
        break;
    }
  }

  /** Soil against the blade (skipped while nothing moves or settles). */
  private soilStep(): void {
    const v = this.vehicle;
    const b = v.blade;
    const key = `${b.cx.toFixed(3)},${b.cz.toFixed(3)},${b.yL.toFixed(3)},${b.yR.toFixed(3)},${b.ux.toFixed(4)}`;
    if (key === this.lastBlade && !this.soilBusy) return;
    this.lastBlade = key;
    const res = this.ground.push(b);
    this.soilBusy = res.area !== null;
    v.load += (res.load - v.load) * Math.min(1, SOIL_DT * 8);
    if (res.area) this.marks.erase(res.area[0], res.area[1], res.area[2], res.area[3], (x, z) => this.ground.height(x, z));
  }

  /** Once per frame, before rendering. */
  update(head: Camera, dt: number): void {
    this.t += dt;
    const t = this.t;
    const v = this.vehicle;
    const c = this.input.poll(dt);
    for (const e of this.input.take()) this.onEvent(e);
    v.engaged = this.input.driving || !!this.input.override;

    // What the dozer can run into: near obstacles, the trucks where they are now.
    this.obstacles.length = 0;
    for (const o of this.props.obstacles) if (Math.abs(o.x - v.x) < 45 && Math.abs(o.z - v.z) < 45) this.obstacles.push(o);
    this.traffic.obstacles(this.obstacles);

    // Drive in steps of at most 1/60 s; the soil moves at a steady 30 Hz whatever the frame rate,
    // so it slumps and spills the same on every headset.
    const n = Math.max(1, Math.ceil(dt * 60 - 1e-6));
    for (let i = 0; i < n; i++) {
      v.step(dt / n, c, this.world);
      this.soilAcc += dt / n;
      if (this.soilAcc >= SOIL_DT) {
        this.soilAcc = Math.min(this.soilAcc - SOIL_DT, SOIL_DT);
        this.soilStep();
      }
    }
    const b = v.blade;
    this.props.update(dt, this.tmp.set(v.x, v.y, v.z), v.yaw, v.y, b);

    // Track prints under each track's middle.
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const h = (x: number, z: number) => this.ground.height(x, z);
    for (const side of [0, 1] as const) {
      const lx = side === 0 ? -1.275 : 1.275;
      this.marks.lay(side, v.x + lx * Math.cos(v.yaw) - 0.2 * Math.sin(v.yaw), v.z - lx * Math.sin(v.yaw) - 0.2 * Math.cos(v.yaw), fx, fz, h);
    }
    this.marks.flush();
    this.ground.update(v.x, v.z);
    const fp = v.footprint(0);
    this.traffic.update(dt, { x: fp.x, y: v.y, z: fp.z, yaw: v.yaw, hx: fp.hx ?? 0, hz: fp.hz ?? 0 });

    // The machine: pose, blade, sticks, belts, monitor.
    const dz = this.dozer;
    dz.group.matrix.copy(v.matrix);
    dz.update(t, dt, {
      lift: v.lift,
      tilt: v.tilt,
      stickL: [v.controls.steer, v.controls.throttle],
      stickR: [v.controls.tilt, -v.controls.lift],
      beltL: v.beltL,
      beltR: v.beltR,
      rpm: v.rpm,
      gear: v.gearLabel,
      speed: Math.abs(v.speed),
      load: v.load,
      mode: !v.engaged ? 'PARK' : this.input.source === 'pad' ? 'PAD' : 'KEYS',
    });

    this.effects(dt);
    this.placeCamera(head.position);
    this.sky.position.copy(this.camPos);
    this.sky.material.uniforms.time.value = t;
    this.dust.update(dt, this.camPos);
    this.followSun();
    const belt = Math.max(Math.abs(v.v - v.w), Math.abs(v.v + v.w));
    this.sound.update(v.rpm, Math.min(1, v.load / CAPACITY), belt, true);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Dust off the tracks and the blade, exhaust from the stack. */
  private effects(dt: number): void {
    const v = this.vehicle;
    const m = v.matrix;
    const p = this.tmp;
    const vel = this.tmp2;
    const belts = [v.v - (v.w * 2.55) / 2, v.v + (v.w * 2.55) / 2];
    for (let side = 0; side < 2; side++) {
      const speed = Math.abs(belts[side]);
      if (speed < 0.25) continue;
      this.dustAcc[side] += dt * (2.5 * speed + 8 * v.slip);
      while (this.dustAcc[side] >= 1) {
        this.dustAcc[side] -= 1;
        const back = belts[side] > 0 ? 1.9 : -2.3;
        p.set((side ? 1 : -1) * 1.275 + (Math.random() - 0.5) * 0.6, 0.25, back).applyMatrix4(m);
        vel.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, Math.sign(back) * (0.4 + Math.random() * 0.6)).transformDirection(m).multiplyScalar(1 + speed * 0.4);
        this.dust.emit(p, vel, 4 + Math.random() * 3, 0.5, 2.6 + Math.random() * 1.5, 0.06 + 0.05 * v.slip + Math.min(0.05, speed * 0.015), DUST_COLOUR, 0.1);
      }
    }
    // Soil rolling over in front of the blade.
    const b = v.blade;
    if (v.load > 0.6 && (Math.abs(v.speed) > 0.2 || v.slip > 0.3)) {
      this.dustAcc[2] += dt * (2 + v.load * 0.4);
      while (this.dustAcc[2] >= 1) {
        this.dustAcc[2] -= 1;
        const u = (Math.random() - 0.5) * 2 * b.halfW;
        const ahead = 0.8 + Math.min(2.5, v.load * 0.15);
        p.set(b.cx + b.ux * u + b.vx * ahead, (b.yL + b.yR) / 2 + 0.6 + Math.random() * 0.6, b.cz + b.uz * u + b.vz * ahead);
        vel.set(b.vx * 0.6 + (Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.5, b.vz * 0.6 + (Math.random() - 0.5) * 0.6);
        this.dust.emit(p, vel, 4 + Math.random() * 3, 0.6, 3 + Math.random() * 2, 0.1, DUST_COLOUR, 0.12);
      }
    }
    const power = Math.max(0, Math.min(1, (v.rpm - 800) / 1100)) * (0.5 + 0.5 * Math.min(1, v.load / CAPACITY + v.slip));
    this.dust.emitExhaust(p.copy(this.dozer.exhaust).applyMatrix4(m), dt, power);
  }

  /** The eye in the cab: the dozer's pose, the seat, and the cab shaking (engine, tracks, knocks). */
  private placeCamera(headPos: Vector3): void {
    const v = this.vehicle;
    const t = this.t;
    const idle = 0.00045 + 0.0009 * Math.max(0, (v.rpm - 750) / 1150);
    const run = Math.min(1, Math.abs(v.speed) / 2 + v.slip * 0.5);
    const shoe = (t * Math.abs(v.v) * Math.PI * 2) / 0.26;
    const knock = 0.03 * v.shake;
    const e = this.eye;
    this.tmp.set(
      e.x + idle * Math.sin(t * 151) * Math.sin(t * 2.1) + 0.0012 * run * Math.sin(shoe * 0.5 + 1) + knock * (Math.random() - 0.5),
      e.y + idle * 1.4 * Math.sin(t * 173 + 1) + 0.0012 * Math.sin(t * 1.7) + 0.0035 * run * Math.abs(Math.sin(shoe)) + knock * (Math.random() - 0.5),
      e.z + idle * Math.sin(t * 137 + 2) + knock * (Math.random() - 0.5),
    );
    this.cab.copy(v.matrix).multiply(this.seat.makeTranslation(this.tmp.x, this.tmp.y, this.tmp.z));
    this.camPos.copy(headPos).applyMatrix4(this.cab);
  }

  /** Keep the sun's shadow box on the dozer, moved in whole shadow-map texels so edges don't crawl. */
  private followSun(): void {
    const v = this.vehicle;
    const d = this.sunDir;
    const right = this.tmp.set(d.z, 0, -d.x).normalize();
    const up = this.tmp2.crossVectors(d, right);
    const texel = (2 * SHADOW_HALF) / SHADOW_MAP;
    // Centre a little ahead of the cab, so the blade's shadow is in the box too.
    const px = v.x - Math.sin(v.yaw) * 1.5;
    const py = v.y + 2;
    const pz = v.z - Math.cos(v.yaw) * 1.5;
    const a = Math.round((px * right.x + py * right.y + pz * right.z) / texel) * texel;
    const b = Math.round((px * up.x + py * up.y + pz * up.z) / texel) * texel;
    const c = px * d.x + py * d.y + pz * d.z;
    const target = this.sun.target.position;
    target.set(right.x * a + up.x * b + d.x * c, right.y * a + up.y * b + d.y * c, right.z * a + up.z * b + d.z * c);
    this.sun.position.copy(target).addScaledVector(d, 120);
    this.sun.target.updateMatrixWorld();
  }

  /** Draw the mine for one eye (or the mono camera). */
  render(renderer: WebGLRenderer, eye: PerspectiveCamera | Camera): void {
    eye.updateMatrixWorld();
    const c = this.cam;
    c.matrixAutoUpdate = false;
    c.matrixWorldAutoUpdate = false;
    c.matrixWorld.multiplyMatrices(this.cab, eye.matrixWorld);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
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
