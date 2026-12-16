import {
  ACESFilmicToneMapping,
  BoxGeometry,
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
  Quaternion,
  Scene,
  ShaderChunk,
  Vector3,
  type Camera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Builder } from './build';
import { buildDozer, CAB_FLOOR, EYE, type Dozer } from './dozer';
import { DUST_COLOUR, Dust } from './dust';
import { Ground } from './ground';
import { DriveInput, type DriveEvent } from './input';
import { TrackMarks } from './marks';
import { Kit } from './materials';
import { Props } from './props';
import { DISPLAY_H, DISPLAY_W, LAYER_MACHINE, LAYER_OVERLAY, SurroundView, type SurroundState } from './surround';
import { DRILL_COUNT, Training } from './training';
import { MineSound } from './sound';
import { silentParams, type Send } from './synth';
import { Terrain, VIEW_SCALE } from './terrain';
import { gravelTexture, rockTexture, setAnisotropy } from './textures';
import { Traffic, type MachineSound } from './traffic';
import type { Attitude } from './hud';
import type { GuideState } from '../../ui/KeyGuide';
import { SOILS } from './soil';
import { CAPACITY, CARRY_LIFT, PITCH_MAX, RIPPER_DEPTH, RIPPER_Z, ROLL_MAX, Vehicle, type Controls, type Obstacle, type World } from './vehicle';
import { ViewRig, type ViewPrefs, type ViewSubject } from './view';

/** Sun: from behind and to the left of the dozer's start, mid-morning. */
const SUN_ELEVATION = 36;
const SUN_AZIMUTH = 38; // degrees from straight behind (+Z) toward the left (-X)
const EXPOSURE = 0.62;
/** Shadow map size (the box round the dozer, or the sand table, is the view's). */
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
 * seat times the head), so sky, sun and fog need nothing special. The view
 * rig can also put it behind the dozer, or make the mine a sand table in the room.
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
  private readonly terrain: Terrain;
  private readonly dozer: Dozer;
  private readonly props: Props;
  private readonly traffic: Traffic;
  private readonly dust: Dust;
  private readonly marks: TrackMarks;
  /** The 360 camera system (cab display, see-through) and the training yard. */
  readonly surround = new SurroundView();
  private readonly surroundState: SurroundState;
  /** The cameras still need their turn this frame (after the first eye's view). */
  private surroundDue = false;
  /** The floating 360° panel is in front of the eyes (set by the app each frame): run the cameras every frame. */
  surroundWatched = false;
  readonly training: Training;
  readonly vehicle = new Vehicle();
  readonly input = new DriveInput();
  private readonly sound = new MineSound();
  /** What the synth is told each frame, and where things are heard from. */
  private readonly sp = silentParams();
  private readonly truckSnd: MachineSound = { on: false, x: 0, y: 0, z: 0, rpm: 0, load: 0, speed: 0 };
  private readonly excSnd: MachineSound = { on: false, x: 0, y: 0, z: 0, rpm: 0, load: 0, speed: 0 };
  private readonly listener = new Matrix4();
  private readonly lisPos = new Vector3();
  private readonly lisRight = new Vector3();
  private lastLift = 0;
  private lastTilt = 0;
  private lastShake = 0;
  private readonly world: World;
  private readonly obstacles: Obstacle[] = [];
  private readonly textures: Texture[] = [];
  private brightness = 1;
  private t = 0;
  /** The eye in the dozer's frame when moved for a look round (dev); else the seat's. */
  private eyeOverride: Vector3 | null = null;
  private readonly eye = EYE.clone();
  /** Cab, chase or sand table: where the mine is seen from. */
  readonly view: ViewRig;
  private readonly subject: ViewSubject;
  private shadowHalf = 0;
  private readonly camPos = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly dustAcc = [0, 0, 0];
  /** Last blade position the soil saw, and whether that step changed anything. */
  private lastBlade = '';
  private soilBusy = true;
  private readonly attitude: Attitude = { pitch: 0, roll: 0, heading: 0, elevation: 0, speed: 0, bladeGap: 1, noseLift: 0, blocked: 'none', overload: 0, gear: 2, pitchMax: PITCH_MAX, rollMax: ROLL_MAX };
  private soilAcc = 0;
  /** What most of the load on the blade is (soil.ts). */
  private loadSoil = 0;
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
    // Drawn after the ground and everything else opaque: it sits on the far plane, so the depth test
    // skips its (costly, cloudy) shader wherever something hides it.
    this.sky.renderOrder = 1000;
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
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    this.view = new ViewRig(sunDir);
    this.view.onToast = (msg) => this.onToast(msg);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target);

    const kit = new Kit();
    const gravel = gravelTexture();
    const rock = rockTexture();
    this.textures.push(...kit.textures, gravel, rock);

    const terrain = new Terrain();
    this.terrain = terrain;
    this.scene.add(terrain.build(sunDir, gravel, rock));
    this.ground = new Ground(terrain);
    this.scene.add(this.ground.mesh);
    this.dozer = buildDozer(kit);
    this.mountDisplay(kit);
    // The machine on its own layer (glass in see-through, out of its own cameras); its screens stay solid.
    this.dozer.group.traverse((o) => o.layers.set(o.userData.overlay ? LAYER_OVERLAY : LAYER_MACHINE));
    this.scene.add(this.dozer.group, this.surround.decal);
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
      firm: (x, z) => ground.height(x, z) - ground.looseAt(x, z),
      wall: (b) => ground.wall(b),
      surface: (x, z) => ground.surfaceAt(x, z),
      bank: (x, z) => ground.bankAt(x, z),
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
    const v = this.vehicle;
    this.subject = { x: 0, y: 0, z: 0, yaw: 0, matrix: v.matrix, height: (x, z) => ground.drawnHeight(x, z) };
    this.surroundState = { matrix: v.matrix, x: 0, y: 0, z: 0, yaw: 0, reversing: false, height: (x, z) => ground.drawnHeight(x, z) };
    this.training = new Training({
      height: (x, z) => ground.height(x, z),
      sculpt: (x0, z0, x1, z1, shape) => ground.sculpt(x0, z0, x1, z1, shape),
      settle: (x0, z0, x1, z1) => {
        ground.flush();
        this.marks.erase(x0, z0, x1, z1, h);
      },
    });
    this.training.onToast = (msg) => this.onToast(msg);
    this.scene.add(this.training.group);
    // Soil seeded above (spoil, windrows, the excavator's muck pile) into the pit mesh, then the patch.
    ground.flush();
    ground.update(0, 0);

    this.environment(sunDir);
    this.placeCamera(new Vector3(), 0);
  }

  /**
   * The 360 view's display: on a short stand on the right of the dash, below
   * the blade's corner as seen from the seat, turned to the operator.
   */
  private mountDisplay(kit: Kit): void {
    const F = CAB_FLOOR;
    const at = new Vector3(0.42, F + 0.685, -0.735);
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(EYE, at, new Vector3(0, 1, 0)));
    const d = this.surround.display;
    d.position.copy(at);
    d.quaternion.copy(q);
    d.userData.overlay = true;
    const bezel = new Mesh(new BoxGeometry(DISPLAY_W + 0.03, DISPLAY_H + 0.03, 0.03), kit.plastic);
    bezel.position.copy(at).add(new Vector3(0, 0, -0.017).applyQuaternion(q));
    bezel.quaternion.copy(q);
    bezel.castShadow = bezel.receiveShadow = true;
    const stand = new Builder(1);
    const foot = new Vector3(0, -DISPLAY_H / 2 + 0.03, -0.05).applyQuaternion(q).add(at);
    stand.rod(kit.darkSteel, [foot.x, foot.y, foot.z], [foot.x, F + 0.56, foot.z - 0.01], 0.02);
    stand.box(kit.plastic, [0.12, 0.015, 0.09], [foot.x, F + 0.567, foot.z - 0.01]);
    this.dozer.group.add(bezel, d, stand.build('surround-stand'));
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
  viewFrom(p: { x: number; y: number; z: number } | null): void {
    this.eyeOverride = p ? new Vector3(p.x, p.y, p.z) : null;
  }

  /** Dev: set the view (mode, seat, zoom, ...). */
  setView(p: Partial<ViewPrefs>): void {
    this.view.set(p);
  }

  /** Dev: drive with these commands instead of keys and pads (null = hand back). */
  drive(c: Partial<Controls> | null): void {
    this.input.override = c;
    if (c) this.vehicle.runEngine();
  }

  /** Dev: put the dozer somewhere (mine frame), facing yaw (0 = -Z). */
  teleport(x: number, z: number, yaw = 0): void {
    this.vehicle.place(x, z, yaw, this.world);
    this.marks.lift();
  }

  /** For the key guide beside the view. */
  guideState(): GuideState {
    const v = this.vehicle;
    const g = this.guide;
    g.driving = this.input.driving;
    g.source = this.input.source;
    g.view = this.view.mode;
    g.seeThrough = this.surround.seeThrough;
    g.drill = this.training.name;
    g.gear = ['1st', '2nd', '3rd'][v.gear - 1];
    g.push = Math.min(1, v.load / v.pushStall);
    g.slow = v.pushStart / v.pushStall;
    g.gearN = v.gear;
    return g;
  }

  private readonly guide: GuideState = {
    driving: false,
    source: null,
    view: 'cab',
    seeThrough: false,
    drill: '',
    gear: '',
    push: 0,
    slow: 0.7,
    gearN: 2,
    held: (c) => this.input.held(c),
  };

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
      ground: v.under.name,
      cutting: v.cutting.name,
      ripper: +v.ripper.toFixed(2),
      pushStall: +v.pushStall.toFixed(2),
      view: this.view.mode,
      driving: this.input.driving,
      source: this.input.source ?? '',
    };
  }

  /** Dev: start a drill (0..), or stop the training (-1). */
  drill(i: number): void {
    if (i < 0) this.training.stop();
    else this.startDrill(i);
  }

  /** Dev: see through the machine (the 360 view's memory of the ground under it). */
  seeThrough(on: boolean): void {
    this.surround.seeThrough = on;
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
      this.sound.update(this.sp, false, this.t);
    }
  }

  private onEvent(e: DriveEvent): void {
    const v = this.vehicle;
    switch (e) {
      case 'start': {
        const starting = v.startEngine();
        // Like an operator moving off: the blade up to carry height first.
        if (v.lift < CARRY_LIFT) v.carryTo = CARRY_LIFT;
        const how =
          this.input.source === 'pad'
            ? 'Driving (gamepad): left stick drive · right stick blade · LB/RB gear · Start: park'
            : 'Driving: W/S go · A/D steer · ↑↓ blade · ←→ tilt · Q/E gear · Esc: park';
        this.onToast(starting ? `Starting the engine… · ${how}` : how);
        break;
      }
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
      case 'view':
        this.view.next();
        break;
      case 'sound':
        this.sound.muted = !this.sound.muted;
        this.onToast(this.sound.muted ? 'Engine sound off' : 'Engine sound on');
        break;
      case 'seeThrough': {
        const sv = this.surround;
        sv.seeThrough = !sv.seeThrough;
        this.onToast(
          sv.seeThrough
            ? 'See-through on: the machine turns to glass; the ground under it is what the 4 cameras saw before you drove over it · Y: off'
            : 'See-through off · Y: on · ⇧Y: camera on the 360 display',
        );
        break;
      }
      case 'camera': {
        const f = this.surround.nextFeed();
        this.onToast(f === 'auto' ? '360 display camera: auto (front, rear when reversing)' : `360 display camera: ${f}`);
        break;
      }
      case 'drill': {
        const i = this.training.current + 1;
        if (i >= DRILL_COUNT) {
          this.training.stop();
          this.onToast('Training off · T: the drills again');
        } else this.startDrill(i);
        break;
      }
      case 'redrill':
        this.startDrill(Math.max(0, this.training.current));
        break;
      case 'ripper':
        v.ripperDown = !v.ripperDown;
        this.onToast(v.ripperDown ? 'Ripper down: drive forward slowly in 1st to break up rock · never reverse with it in the ground · R: raise' : 'Ripper up · R: lower it');
        break;
    }
  }

  /** Lay a drill out (or again) and put the dozer at its start, blade carried. */
  private startDrill(i: number): void {
    const p = this.training.start(i);
    this.teleport(p.x, p.z, p.yaw);
    const v = this.vehicle;
    v.lift = CARRY_LIFT;
    v.tilt = 0;
    v.load = 0;
    this.soilBusy = true;
    this.onToast(`${this.training.how(i)} · the 360 display shows the blade against the design · Y: see under the machine`);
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
    if (res.load > 0.3) v.loadDensity += (res.density - v.loadDensity) * Math.min(1, SOIL_DT * 4);
    this.loadSoil = res.loadSoil;
    if (res.area) this.marks.erase(res.area[0], res.area[1], res.area[2], res.area[3], (x, z) => this.ground.height(x, z));
  }

  /** The ripper's shank, down and moving forward, breaks up rock and road base where it goes. */
  private rip(dt: number): void {
    const v = this.vehicle;
    let whole = 0;
    if (v.ripper > 0.25 && v.speed > 0.02) {
      const p = this.tmp.set(0, 0, RIPPER_Z).applyMatrix4(v.matrix);
      whole = this.ground.rip(p.x, p.z, v.ripper * RIPPER_DEPTH);
    } else if (v.ripper > 0.25) whole = v.ripLoad;
    v.ripLoad += (whole - v.ripLoad) * Math.min(1, dt * 3);
  }

  /** Once per frame, before rendering. */
  update(head: Camera, dt: number): void {
    this.t += dt;
    const t = this.t;
    const v = this.vehicle;
    const c = this.input.poll(dt);
    for (const e of this.input.take()) this.onEvent(e);
    this.view.adjust(this.input.look, dt, t);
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
      this.rip(dt / n);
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
    this.terrain.updateLod(v.x, v.z);
    const fp = v.footprint(0);
    this.traffic.update(dt, { x: fp.x, y: v.y, z: fp.z, yaw: v.yaw, hx: fp.hx ?? 0, hz: fp.hz ?? 0 });

    // The machine: pose, blade, sticks, belts, monitor.
    const dz = this.dozer;
    dz.group.matrix.copy(v.matrix);
    const at = this.attitude;
    at.pitch = v.pitch;
    at.roll = v.roll;
    at.heading = (((-v.yaw * 180) / Math.PI) % 360 + 360) % 360;
    at.elevation = v.y;
    at.speed = v.speed;
    at.bladeGap = v.bladeGap;
    at.noseLift = v.noseLift;
    at.blocked = v.blocked;
    at.overload = v.overload;
    at.gear = v.gear;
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
      loadSlow: v.pushStart,
      loadStall: v.pushStall,
      ripper: v.ripper,
      ground: v.under.short,
      cutting: v.load > 0.5 ? `${v.cutting.short} · LOAD ${SOILS[this.loadSoil].short}` : v.cutting.short,
      faults: this.faultList(),
      mode: v.engine === 'off' ? 'OFF' : v.engine === 'cranking' ? 'START' : !v.engaged ? 'PARK' : this.input.source === 'pad' ? 'PAD' : 'KEYS',
      attitude: this.attitude,
    });

    // The 360 cameras (they take their pictures after the view is drawn) and the drill's numbers.
    this.training.update(t);
    const ss = this.surroundState;
    ss.x = v.x;
    ss.y = v.y;
    ss.z = v.z;
    ss.yaw = v.yaw;
    ss.reversing = v.v < -0.1;
    const sv = this.surround;
    sv.info = this.training.info(b, t);
    sv.update(ss, t);
    // The cameras run flat out while their pictures are looked at (the display in view, or
    // see-through), else at a quarter of the rate, just keeping the memory of the ground fresh.
    sv.everyN = sv.seeThrough || this.surroundWatched || this.displayInView(head) ? 1 : 4;
    sv.active = true;
    this.surroundDue = true;

    this.effects(dt);
    this.placeCamera(head.position, dt);
    this.sky.position.copy(this.camPos);
    // On the sand table the mine floats in the room: no sky round it.
    this.sky.visible = this.view.mode !== 'table';
    this.sky.material.uniforms.time.value = t;
    this.dust.update(dt, this.camPos);
    this.followSun();
    head.updateMatrixWorld();
    this.hear(head, dt);
    this.renderer.shadowMap.needsUpdate = true;
  }

  private readonly faults: string[] = [];
  private faultList(): string[] {
    const f = this.faults;
    f.length = 0;
    if (this.vehicle.hydraulicFault) f.push('HYD FAULT');
    if (this.vehicle.overheat) f.push('OVERHEAT');
    return f;
  }

  /** Is the 360 display in front of the eyes (cab view, within 55 degrees of where the head points)? */
  private displayInView(head: Camera): boolean {
    if (this.view.mode !== 'cab' || this.eyeOverride) return false;
    const L = this.listener.multiplyMatrices(this.view.cab, head.matrixWorld);
    const eye = this.tmp.setFromMatrixPosition(L);
    const fwd = this.tmp2.setFromMatrixColumn(L, 2).normalize().negate();
    const at = this.surround.display.getWorldPosition(this.lisPos).sub(eye).normalize();
    return fwd.dot(at) > Math.cos((55 * Math.PI) / 180);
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
    // Exhaust: none while off, a wisp on the starter, a black puff as it catches.
    if (v.engine === 'off' && v.rpm < 60) return;
    let power = Math.max(0, Math.min(1, (v.rpm - 800) / 1100)) * (0.5 + 0.5 * Math.min(1, v.load / CAPACITY + v.slip));
    power = Math.max(power, v.puff * 0.95);
    this.dust.emitExhaust(p.copy(this.dozer.exhaust).applyMatrix4(m), v.engine === 'cranking' ? dt * 0.3 : dt, power);
  }

  /**
   * Place the camera rig. In the cab: the dozer's pose, the seat, and the cab
   * shaking (engine, tracks, knocks); else the chase or table rig.
   */
  private placeCamera(headPos: Vector3, dt: number): void {
    const v = this.vehicle;
    const t = this.t;
    // Engine shake: a hum while it runs, a slow shudder on the starter, a shrug as it catches.
    const on = v.engine === 'running' ? Math.min(1, v.rpm / 600) : 0;
    const idle = on * (0.00035 + 0.0007 * Math.max(0, (v.rpm - 750) / 1150)) + (v.engine === 'cranking' ? 0.0006 * (1 + Math.sin(t * 2 * Math.PI * 9)) : 0) + 0.002 * v.puff * v.puff;
    const run = Math.min(1, Math.abs(v.speed) / 2 + v.slip * 0.5);
    const shoe = (t * Math.abs(v.v) * Math.PI * 2) / 0.26;
    const knock = 0.03 * v.shake;
    // The blade cutting firm ground judders through the frame; carried clear, it doesn't.
    const cut = Math.min(1, Math.max(0, -v.bladeGap) / 0.08) * Math.min(1, Math.abs(v.speed) / 0.6 + v.slip);
    const jud = 0.0035 * cut;
    const e = this.eyeOverride ?? this.view.seatEye(this.eye);
    this.tmp.set(
      e.x + idle * Math.sin(t * 151) * Math.sin(t * 2.1) + 0.0006 * run * Math.sin(shoe * 0.5 + 1) + jud * Math.sin(t * 57 + Math.sin(t * 13)) + knock * (Math.random() - 0.5),
      e.y + idle * 1.4 * Math.sin(t * 173 + 1) + 0.0008 * Math.sin(t * 1.7) + 0.0016 * run * Math.abs(Math.sin(shoe)) + jud * 1.3 * Math.sin(t * 71 + 2 * Math.sin(t * 9)) + knock * (Math.random() - 0.5),
      e.z + idle * Math.sin(t * 137 + 2) + jud * 0.6 * Math.sin(t * 43 + 1) + knock * (Math.random() - 0.5),
    );
    const s = this.subject;
    s.x = v.x;
    s.y = v.y;
    s.z = v.z;
    s.yaw = v.yaw;
    this.view.update(s, this.tmp, headPos, dt);
    VIEW_SCALE.value = this.view.scale;
    this.camPos.copy(headPos).applyMatrix4(this.view.cab);
  }

  /**
   * The sound: what the machine is doing, and where each part of it (and the
   * nearest truck, the excavator) is heard from: panned by where the head
   * faces, muffled by the cab's walls inside, open and fading with distance outside.
   */
  private hear(head: Camera, dt: number): void {
    const v = this.vehicle;
    const sp = this.sp;
    const c = v.controls;
    const running = v.engine === 'running';
    const k = 1 / Math.max(dt, 1e-3);
    const liftRate = Math.abs(v.lift - this.lastLift) * k;
    const tiltRate = Math.abs(v.tilt - this.lastTilt) * k;
    this.lastLift = v.lift;
    this.lastTilt = v.tilt;
    const hyd = Math.min(1, liftRate / 0.5 + tiltRate / 0.25);
    // A valve over relief: the stick held but the blade going nowhere (at its stop, or pressed into the ground).
    const relief = running ? Math.max(Math.abs(c.lift) > 0.3 && liftRate < 0.03 ? Math.abs(c.lift) : 0, Math.abs(c.tilt) > 0.3 && tiltRate < 0.02 ? Math.abs(c.tilt) : 0) : 0;
    const climb = Math.max(0, Math.sin(v.pitch) * Math.sign(v.v)) * 3;
    const cut = Math.min(1, Math.max(0, -v.bladeGap) / 0.05) * Math.min(1, Math.abs(v.speed) / 0.5 + v.slip);
    const carry = Math.min(1, v.load / 6) * Math.min(1, Math.abs(v.speed) / 0.6 + v.slip);
    sp.rpm = v.rpm;
    sp.fire = running ? 1 : 0;
    sp.crank = v.engine === 'cranking' ? 1 : 0;
    sp.load = running ? Math.min(1, 0.08 + 0.3 * Math.abs(c.throttle) + 0.4 * Math.min(1, v.load / CAPACITY) + 0.6 * v.slip + 0.2 * hyd + 0.3 * relief + 0.3 * climb) : 0;
    sp.hyd = running ? hyd : 0;
    sp.relief = relief;
    sp.drive = Math.min(1, Math.abs(v.v) / 2.5 + Math.abs(v.w) * 0.8);
    sp.beltL = v.v - (v.w * 2.55) / 2;
    sp.beltR = v.v + (v.w * 2.55) / 2;
    sp.scrape = Math.min(1, cut * 0.8 + carry * 0.6);
    sp.backup = running && v.engaged && v.v < -0.15 ? 1 : 0;
    if (v.shake > this.lastShake + 0.15) this.sound.hit(v.shake - this.lastShake);
    this.lastShake = v.shake;

    // The listener: the mine camera's pose (the rig times the head).
    const L = this.listener.multiplyMatrices(this.view.cab, head.matrixWorld);
    const pos = this.lisPos.setFromMatrixPosition(L);
    const right = this.lisRight.setFromMatrixColumn(L, 0).normalize();
    const inCab = this.view.mode === 'cab' && !this.eyeOverride;
    const p = this.tmp;
    const place = (send: Send, x: number, y: number, z: number, local: boolean, cabGain: number, cabCut: number) => {
      if (local) p.set(x, y, z).applyMatrix4(v.matrix);
      else p.set(x, y, z);
      p.sub(pos);
      const d = Math.max(1e-3, p.length());
      const pan = p.dot(right) / d;
      if (inCab && local) {
        // Through the cab: mostly the frame and the floor carry it, so it hardly pans.
        send.gain = cabGain;
        send.pan = pan * 0.4;
        send.cut = cabCut;
        return;
      }
      const air = Math.min(16000, Math.max(450, 16000 * Math.exp(-d / 260)));
      send.gain = Math.min(1, 6 / Math.max(6, d)) * (inCab ? 0.45 : 1);
      send.pan = pan * (inCab ? 0.6 : 1);
      send.cut = inCab ? Math.min(air, 850) : air;
    };
    place(sp.engine, 0, 2.4, -2.6, true, 0.8, 1000);
    place(sp.trackL, -1.275, 0.5, -0.2, true, 0.6, 1300);
    place(sp.trackR, 1.275, 0.5, -0.2, true, 0.6, 1300);
    place(sp.blade, 0, 0.8, -5.3, true, 0.6, 1100);
    place(sp.rear, 0, 1.6, 3.0, true, 0.3, 1500);
    const tr = this.truckSnd;
    const ex = this.excSnd;
    this.traffic.sounds(v.x, v.z, tr, ex);
    place(sp.truck, tr.x, tr.y, tr.z, false, 0, 0);
    sp.truck.gain = tr.on ? sp.truck.gain * 0.9 : 0;
    sp.truck.rpm = tr.rpm;
    sp.truck.load = tr.load;
    sp.truck.speed = tr.speed;
    place(sp.exc, ex.x, ex.y, ex.z, false, 0, 0);
    sp.exc.gain *= 0.7;
    sp.exc.rpm = ex.rpm;
    sp.exc.load = ex.load;
    sp.wind = inCab ? 0.012 : this.view.mode === 'table' ? 0.02 : 0.05;
    // The cab's fan runs with the ignition.
    sp.fan = inCab && v.engine !== 'off' ? 0.02 : 0;
    sp.master = 0.32;
    this.sound.update(sp, true, this.t);
  }

  /**
   * Keep the sun's shadow box on what's being looked at (the dozer, or the whole
   * sand table), moved in whole shadow-map texels so edges don't crawl.
   */
  private followSun(): void {
    const d = this.sunDir;
    const half = this.view.shadowHalf;
    const back = Math.max(120, 2 * half + 60);
    if (half !== this.shadowHalf) {
      this.shadowHalf = half;
      const sc = this.sun.shadow.camera;
      sc.left = sc.bottom = -half;
      sc.right = sc.top = half;
      sc.near = back - Math.max(60, 1.5 * half);
      sc.far = back + Math.max(70, 1.5 * half);
      sc.updateProjectionMatrix();
    }
    const right = this.tmp.set(d.z, 0, -d.x).normalize();
    const up = this.tmp2.crossVectors(d, right);
    const texel = (2 * half) / SHADOW_MAP;
    const { x: px, y: py, z: pz } = this.view.shadowCentre;
    const a = Math.round((px * right.x + py * right.y + pz * right.z) / texel) * texel;
    const b = Math.round((px * up.x + py * up.y + pz * up.z) / texel) * texel;
    const c = px * d.x + py * d.y + pz * d.z;
    const target = this.sun.target.position;
    target.set(right.x * a + up.x * b + d.x * c, right.y * a + up.y * b + d.y * c, right.z * a + up.z * b + d.z * c);
    this.sun.position.copy(target).addScaledVector(d, back);
    this.sun.target.updateMatrixWorld();
  }

  /** Draw the mine for one eye (or the mono camera). */
  render(renderer: WebGLRenderer, eye: PerspectiveCamera | Camera): void {
    eye.updateMatrixWorld();
    const c = this.cam;
    c.matrixAutoUpdate = false;
    c.matrixWorldAutoUpdate = false;
    const view = this.view;
    c.matrixWorld.multiplyMatrices(view.cab, eye.matrixWorld);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    c.projectionMatrix.copy(eye.projectionMatrix);
    const e = c.projectionMatrix.elements;
    // A wider field of view than the display's (seen from further back): scale the image about
    // its centre, but keep each eye's offset, so far things stay where the eyes expect them.
    e[0] /= view.zoom;
    e[5] /= view.zoom;
    const near = view.near;
    const far = view.far;
    e[10] = -(far + near) / (far - near);
    e[14] = (-2 * far * near) / (far - near);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.near = near;
    c.far = far;
    const tm = renderer.toneMapping;
    const ex = renderer.toneMappingExposure;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE * this.brightness;
    const table = view.mode === 'table';
    const planes = renderer.clippingPlanes;
    if (table) renderer.clippingPlanes = view.planes;
    const sv = this.surround;
    // The world and the operator's overlays; the machine too, unless it is seen through.
    c.layers.set(0);
    c.layers.enable(LAYER_OVERLAY);
    if (!sv.seeThrough) c.layers.enable(LAYER_MACHINE);
    renderer.render(this.scene, c);
    if (sv.seeThrough) {
      // The machine as glass over the remembered ground.
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      c.layers.set(LAYER_MACHINE);
      this.scene.overrideMaterial = sv.ghost;
      renderer.render(this.scene, c);
      this.scene.overrideMaterial = null;
      renderer.autoClear = ac;
    }
    if (this.surroundDue) {
      // Once a frame, after the first eye (its shadows are reused): the 360 cameras.
      this.surroundDue = false;
      const vs = VIEW_SCALE.value;
      VIEW_SCALE.value = 1;
      this.terrain.coarsest();
      sv.render(renderer, this.scene);
      this.terrain.updateLod(this.vehicle.x, this.vehicle.z);
      VIEW_SCALE.value = vs;
    }
    if (table) {
      // The table's earth sides and board, not cut by its own sides.
      renderer.clippingPlanes = planes;
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(view.tableScene, c);
      renderer.autoClear = ac;
    }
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
