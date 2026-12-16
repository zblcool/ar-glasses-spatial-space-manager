import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { canvasTexture, makeCanvas } from '../../ui/canvasKit';

/**
 * 360° camera system: four wide cameras on the machine (front, rear, left,
 * right), their pictures projected onto the ground and stitched into one
 * view from above, like the surround view of a modern dozer.
 *
 * The ground under the machine is hidden from every camera, so what is shown
 * there is what the cameras saw before the machine drove over it: a memory of
 * the stitched ground in mine coordinates. That lets the operator see through
 * the machine (Y): on the cab display, and in the view itself, where the
 * machine turns to glass and the remembered ground is drawn beneath it.
 *
 * Simulated, not faked from the mine's own geometry: each camera renders the
 * mine (without the machine) from its mount, and only those pictures are
 * used, so the seams, the stretching of anything standing up, the blind
 * corners and the delay are those of the real thing.
 */

/**
 * Render layers in the mine: 0 the world (what the cameras film), the
 * machine itself (drawn as glass in see-through, kept out of its own
 * cameras), and what only the operator sees: displays, the see-through
 * ground, the training's design and grade colours.
 */
export const LAYER_MACHINE = 1;
export const LAYER_OVERLAY = 2;

/** Which camera: front, rear, left, right. */
export type CamName = 'front' | 'rear' | 'left' | 'right';
export const CAMS: CamName[] = ['front', 'rear', 'left', 'right'];
/** What the display's camera panel shows: the way it drives (auto) or one camera. */
export type FeedChoice = 'auto' | CamName;
const FEED_ORDER: FeedChoice[] = ['auto', 'front', 'right', 'rear', 'left'];

/** Camera mounts in the dozer frame (x right, y up, facing -z): position, turn about y, tilt down (deg). */
const MOUNTS: Record<CamName, { p: [number, number, number]; yaw: number; tilt: number; gain: [number, number, number] }> = {
  // On the radiator guard above the grille, looking over the blade.
  front: { p: [0, 2.55, -4.05], yaw: 0, tilt: 42, gain: [1, 1, 1] },
  // On the ripper frame, looking back.
  rear: { p: [0, 2.45, 3.35], yaw: 180, tilt: 42, gain: [0.97, 0.98, 1.02] },
  // On the cab roof's edges, looking down the sides.
  left: { p: [-1.0, 3.95, -0.2], yaw: 90, tilt: 52, gain: [1.03, 1.0, 0.95] },
  right: { p: [1.0, 3.95, -0.2], yaw: -90, tilt: 52, gain: [0.96, 0.99, 1.04] },
};
/** Each camera's horizontal field of view (deg) and picture size. */
const HFOV = 120;
const CAM_W = 384;
const CAM_H = 288;
/** Cameras rendered per frame, in turn (1: each updates at a quarter of the frame rate, 15 Hz at 60 fps, like a real one). */
const PER_FRAME = 1;

/** The stitched ground's memory: this many metres square, this many texels. */
const MEM_SIZE = 40;
const MEM_RES = 512;
const TEXEL = MEM_SIZE / MEM_RES;
/** Ground heights for the projection: samples across the memory. */
const H_RES = 81;
/** Move the memory when the machine is this far from its centre (m). */
const RECENTRE = 8;
/** The cameras' pictures are used out to this far from the machine (m). */
const RANGE = 13;
/**
 * Ground no camera sees: under the tracks and the body (dozer frame, m).
 * The blade's strip is seen from the front camera over it, so it is left out.
 */
const BLIND = { hx: 1.75, z0: -4.1, z1: 3.6 };

/** The bird's-eye panel's extent in the dozer frame (m): x right, z back. */
const BIRD = { x: 9, zFront: -11, zBack: 7 };
/** The display: 16:10, the bird's-eye square on the left. */
export const DISPLAY_W = 0.36;
export const DISPLAY_H = 0.225;
const BIRD_U = 0.625;
const OVERLAY_W = 640;
const OVERLAY_H = 400;

/** The decal under the machine (see-through): dozer frame extent (m) and cell size. */
const DECAL = { hx: 3.4, z0: -6.6, z1: 5.0, cell: 0.2 };

export interface SurroundState {
  /** The machine's pose: full matrix, and yaw / position on the ground. */
  matrix: Matrix4;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Driving backwards (the display's auto camera turns to the rear). */
  reversing: boolean;
  /** Ground height at (x, z). */
  height(x: number, z: number): number;
}

/** What the display's info panel says (the training drill, when one is on). */
export interface SurroundInfo {
  title: string;
  lines: Array<{ text: string; colour?: string }>;
  /** Blade ends against the design: metres above (+) or below (-) it, or null off the design. */
  bladeL: number | null;
  bladeR: number | null;
  tolerance: number;
}

export class SurroundView {
  /** The cab display (16:10), in the dozer frame: placed by the caller. */
  readonly display: Mesh<PlaneGeometry, ShaderMaterial>;
  /** The remembered ground under the machine, shown in see-through. */
  readonly decal: Mesh<BufferGeometry, ShaderMaterial>;
  /** The machine turned to glass (see-through): an override material for its own pass. */
  readonly ghost: ShaderMaterial;
  seeThrough = false;
  /** Take a picture every this many frames (1: each frame, one camera in turn). */
  everyN = 1;
  private frame = 0;
  feed: FeedChoice = 'auto';
  info: SurroundInfo | null = null;

  private readonly cams: PerspectiveCamera[] = [];
  private readonly mounts: Matrix4[] = [];
  private readonly targets: WebGLRenderTarget[] = [];
  /** View-projection of each camera when its picture was taken. */
  private readonly vps: Matrix4[] = CAMS.map(() => new Matrix4());
  private readonly taken = [false, false, false, false];
  private next = 0;
  private readonly mem: [WebGLRenderTarget, WebGLRenderTarget];
  private memIdx = 0;
  private readonly origin = new Vector2(NaN, NaN);
  /** Where the memory is said to be before anything is in it: nowhere near. */
  private readonly nowhere = new Vector2(1e9, 1e9);
  private readonly stitchScene = new Scene();
  private readonly stitchCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly stitch: ShaderMaterial;
  private readonly heights = new Uint16Array(H_RES * H_RES);
  private readonly heightTex: DataTexture;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly overlay: CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  private nextOverlay = 0;
  private readonly toLocal = new Matrix4();
  private readonly decalLocal: Float32Array;
  private shownFeed: CamName = 'front';
  /** The pictures need taking this frame (set by update, cleared by render). */
  private due = false;
  private lastState: SurroundState | null = null;

  constructor() {
    const aspect = CAM_W / CAM_H;
    const vfov = (2 * Math.atan(Math.tan((HFOV * Math.PI) / 360) / aspect) * 180) / Math.PI;
    for (const name of CAMS) {
      const m = MOUNTS[name];
      // Out to 70 m: the stitch uses 13 m of it, the fisheye panel the rest (the sky fills in beyond).
      const cam = new PerspectiveCamera(vfov, aspect, 0.3, 70);
      cam.matrixAutoUpdate = false;
      cam.matrixWorldAutoUpdate = false;
      cam.layers.set(0);
      this.cams.push(cam);
      this.mounts.push(
        new Matrix4()
          .makeTranslation(m.p[0], m.p[1], m.p[2])
          .multiply(new Matrix4().makeRotationY((m.yaw * Math.PI) / 180))
          .multiply(new Matrix4().makeRotationX((-m.tilt * Math.PI) / 180)),
      );
      const rt = new WebGLRenderTarget(CAM_W, CAM_H, { type: HalfFloatType, depthBuffer: true });
      rt.texture.minFilter = rt.texture.magFilter = LinearFilter;
      rt.texture.generateMipmaps = false;
      this.targets.push(rt);
    }
    const memTarget = () => {
      const rt = new WebGLRenderTarget(MEM_RES, MEM_RES, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = LinearFilter;
      rt.texture.generateMipmaps = false;
      return rt;
    };
    this.mem = [memTarget(), memTarget()];

    this.heightTex = new DataTexture(this.heights, H_RES, H_RES, RedFormat, HalfFloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = LinearFilter;
    this.heightTex.needsUpdate = true;

    this.stitch = new ShaderMaterial({
      uniforms: {
        prevMem: { value: null },
        shift: { value: new Vector2() },
        origin: { value: new Vector2() },
        size: { value: MEM_SIZE },
        heightTex: { value: this.heightTex },
        hRef: { value: 0 },
        toLocal: { value: this.toLocal },
        range: { value: RANGE },
        cam0: { value: this.targets[0].texture },
        cam1: { value: this.targets[1].texture },
        cam2: { value: this.targets[2].texture },
        cam3: { value: this.targets[3].texture },
        vp0: { value: this.vps[0] },
        vp1: { value: this.vps[1] },
        vp2: { value: this.vps[2] },
        vp3: { value: this.vps[3] },
        on: { value: new Vector3() },
        on3: { value: 0 },
        gain0: { value: new Vector3(...MOUNTS.front.gain) },
        gain1: { value: new Vector3(...MOUNTS.rear.gain) },
        gain2: { value: new Vector3(...MOUNTS.left.gain) },
        gain3: { value: new Vector3(...MOUNTS.right.gain) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D prevMem;
        uniform vec2 shift;
        uniform vec2 origin;
        uniform float size;
        uniform sampler2D heightTex;
        uniform float hRef;
        uniform mat4 toLocal;
        uniform float range;
        uniform sampler2D cam0;
        uniform sampler2D cam1;
        uniform sampler2D cam2;
        uniform sampler2D cam3;
        uniform mat4 vp0;
        uniform mat4 vp1;
        uniform mat4 vp2;
        uniform mat4 vp3;
        uniform vec3 on;
        uniform float on3;
        uniform vec3 gain0;
        uniform vec3 gain1;
        uniform vec3 gain2;
        uniform vec3 gain3;
        varying vec2 vUv;

        // A camera's picture of ground point P: colour, and how usable (0 outside its picture).
        vec3 look(sampler2D tex, mat4 vp, vec3 P, vec3 gain, float enabled, out float ok) {
          ok = 0.0;
          vec4 c = vp * vec4(P, 1.0);
          if (enabled < 0.5 || c.w <= 0.0) return vec3(0.0);
          vec2 n = c.xy / c.w;
          vec2 a = abs(n);
          if (a.x >= 1.0 || a.y >= 1.0) return vec3(0.0);
          ok = max(1e-3, 1.0 - smoothstep(0.82, 1.0, max(a.x, a.y)));
          // Lens fall-off toward the picture's corners.
          return texture2D(tex, n * 0.5 + 0.5).rgb * gain * (1.0 - 0.2 * dot(n, n));
        }

        void main() {
          vec2 xz = origin + vUv * size;
          vec2 puv = vUv + shift;
          vec4 old = vec4(0.0);
          if (puv.x > 0.0 && puv.x < 1.0 && puv.y > 0.0 && puv.y < 1.0) old = texture2D(prevMem, puv);
          vec3 P = vec3(xz.x, texture2D(heightTex, (vUv * ${(H_RES - 1).toFixed(1)} + 0.5) / ${H_RES.toFixed(1)}).r + hRef, xz.y);
          vec3 L = (toLocal * vec4(P, 1.0)).xyz;
          // Under the machine no camera sees the ground: keep what was seen there before.
          if (abs(L.x) < ${BLIND.hx.toFixed(2)} && L.z > ${BLIND.z0.toFixed(2)} && L.z < ${BLIND.z1.toFixed(2)}) {
            gl_FragColor = old;
            return;
          }
          if (length(L.xz) > range) {
            gl_FragColor = old;
            return;
          }
          // Each camera has its own sector, split at the machine's corners, blended over a narrow seam.
          vec2 q = vec2(L.x / 2.6, (L.z + 0.6) / 4.6);
          float sf = smoothstep(-0.1, 0.1, -q.y - abs(q.x));
          float sb = smoothstep(-0.1, 0.1, q.y - abs(q.x));
          float sl = smoothstep(-0.1, 0.1, -q.x - abs(q.y));
          float sr = smoothstep(-0.1, 0.1, q.x - abs(q.y));
          float k0, k1, k2, k3;
          vec3 c0 = look(cam0, vp0, P, gain0, on.x, k0);
          vec3 c1 = look(cam1, vp1, P, gain1, on.y, k1);
          vec3 c2 = look(cam2, vp2, P, gain2, on.z, k2);
          vec3 c3 = look(cam3, vp3, P, gain3, on3, k3);
          float w0 = k0 * (sf + 0.01);
          float w1 = k1 * (sb + 0.01);
          float w2 = k2 * (sl + 0.01);
          float w3 = k3 * (sr + 0.01);
          float ws = w0 + w1 + w2 + w3;
          if (ws < 1e-5) {
            gl_FragColor = old;
            return;
          }
          gl_FragColor = vec4((c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / ws, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.stitch);
    quad.frustumCulled = false;
    this.stitchScene.add(quad);

    [this.overlayCanvas, this.g] = makeCanvas(OVERLAY_W, OVERLAY_H);
    this.overlay = canvasTexture(this.overlayCanvas);

    this.display = new Mesh(
      new PlaneGeometry(DISPLAY_W, DISPLAY_H),
      new ShaderMaterial({
        uniforms: {
          mem: { value: this.mem[0].texture },
          memOrigin: { value: new Vector2() },
          memSize: { value: MEM_SIZE },
          dPos: { value: new Vector2() },
          dRight: { value: new Vector2(1, 0) },
          dBack: { value: new Vector2(0, 1) },
          feed: { value: this.targets[0].texture },
          feedTan: { value: new Vector2(Math.tan((HFOV * Math.PI) / 360), Math.tan((HFOV * Math.PI) / 360) / aspect) },
          feedMirror: { value: 0 },
          overlay: { value: this.overlay },
          seeThrough: { value: 0 },
          power: { value: 1 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D mem;
          uniform vec2 memOrigin;
          uniform float memSize;
          uniform vec2 dPos;
          uniform vec2 dRight;
          uniform vec2 dBack;
          uniform sampler2D feed;
          uniform vec2 feedTan;
          uniform float feedMirror;
          uniform sampler2D overlay;
          uniform float seeThrough;
          uniform float power;
          varying vec2 vUv;

          float box(vec2 p, vec2 c, vec2 h) {
            vec2 d = abs(p - c) - h;
            return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
          }
          vec3 noData(vec2 L) {
            return vec3(0.025) + 0.02 * step(0.5, fract((L.x + L.y) * 0.8));
          }
          // The machine seen from above: blade, tracks, body, cab, ripper. Returns colour and coverage.
          vec4 machine(vec2 L, float px) {
            float dTrack = min(box(L, vec2(-1.275, 0.1), vec2(0.33, 2.35)), box(L, vec2(1.275, 0.1), vec2(0.33, 2.35)));
            float dBody = box(L, vec2(0.0, -0.5), vec2(0.95, 3.5));
            float dCab = box(L, vec2(0.0, -0.03), vec2(0.84, 0.95));
            float dBlade = box(L, vec2(0.0, -5.05), vec2(2.45, 0.28));
            float dRip = box(L, vec2(0.0, 3.55), vec2(0.55, 0.55));
            float d = min(min(min(dTrack, dBody), min(dCab, dBlade)), dRip);
            vec3 col = vec3(0.05);
            if (dBody < 0.0 || dBlade < 0.0 || dRip < 0.0) col = vec3(0.62, 0.42, 0.04);
            if (dCab < 0.0) col = vec3(0.16, 0.2, 0.24);
            if (dTrack < 0.0 && dBody > 0.0) col = vec3(0.06);
            float fill = 1.0 - smoothstep(-px, px, d);
            float edge = 1.0 - smoothstep(px, 2.5 * px, abs(d));
            if (seeThrough > 0.5) {
              // See-through: only its outline (and a faint tint) over the ground.
              return vec4(mix(col, vec3(1.0, 0.8, 0.2), edge), max(edge * 0.95, fill * 0.12));
            }
            return vec4(mix(col, vec3(0.0), edge * 0.6), max(fill, edge * 0.8));
          }

          void main() {
            vec3 col = vec3(0.012, 0.016, 0.02);
            vec2 uv = vUv;
            if (uv.x < ${BIRD_U}) {
              // Bird's-eye: the remembered, stitched ground round the machine, forward up.
              vec2 p = vec2(uv.x / ${BIRD_U}, uv.y);
              vec2 L = vec2((p.x - 0.5) * ${(2 * BIRD.x).toFixed(1)}, mix(${BIRD.zBack.toFixed(1)}, ${BIRD.zFront.toFixed(1)}, p.y));
              vec2 W = dPos + dRight * L.x + dBack * L.y;
              vec2 m = (W - memOrigin) / memSize;
              vec4 gr = vec4(0.0);
              if (m.x > 0.0 && m.x < 1.0 && m.y > 0.0 && m.y < 1.0) gr = texture2D(mem, m);
              col = gr.a > 0.5 ? gr.rgb * 0.8 : noData(L);
              float px = ${((2 * BIRD.x) / (OVERLAY_H * 0.9)).toFixed(4)};
              // Distance lines round the machine: 1 m red, 3 m amber.
              float dm = box(L, vec2(0.0, -0.575), vec2(2.45, 4.775));
              col = mix(col, vec3(1.0, 0.12, 0.08), 0.75 * (1.0 - smoothstep(px, 2.0 * px, abs(dm - 1.0))));
              col = mix(col, vec3(1.0, 0.75, 0.1), 0.6 * (1.0 - smoothstep(px, 2.0 * px, abs(dm - 3.0))) * step(0.5, fract(L.x * 0.7 + L.y * 0.7)));
              vec4 mc = machine(L, px);
              col = mix(col, mc.rgb, mc.a);
            } else if (uv.y > 0.5) {
              // One camera's own picture, as its fisheye lens sees it.
              vec2 c = vec2((uv.x - ${(BIRD_U + (1 - BIRD_U) / 2).toFixed(4)}) / ${((1 - BIRD_U) / 2).toFixed(4)}, (uv.y - 0.75) / 0.25);
              c.x *= ${(((1 - BIRD_U) * 1.6) / 0.5).toFixed(4)};
              if (feedMirror > 0.5) c.x = -c.x;
              float r = length(c);
              float th = r * 1.13;
              vec2 dir = r > 1e-4 ? c / r : vec2(0.0);
              vec2 n = dir * tan(th) / feedTan;
              if (th < 1.5 && abs(n.x) < 1.0 && abs(n.y) < 1.0) col = texture2D(feed, n * 0.5 + 0.5).rgb * 0.8 * (1.0 - 0.35 * r * r);
              else col = vec3(0.0);
            }
            vec4 o = texture2D(overlay, uv);
            col = mix(col, o.rgb * 1.3, o.a);
            gl_FragColor = vec4(col * power, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.display.name = 'surround-display';
    this.display.layers.set(LAYER_OVERLAY);

    // The remembered ground under the machine: a grid in the dozer frame, laid on the ground each frame.
    const nx = Math.round((2 * DECAL.hx) / DECAL.cell);
    const nz = Math.round((DECAL.z1 - DECAL.z0) / DECAL.cell);
    const nv = (nx + 1) * (nz + 1);
    this.decalLocal = new Float32Array(nv * 2);
    const pos = new Float32Array(nv * 3);
    const loc = new Float32Array(nv * 2);
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        loc[k * 2] = this.decalLocal[k * 2] = -DECAL.hx + i * DECAL.cell;
        loc[k * 2 + 1] = this.decalLocal[k * 2 + 1] = DECAL.z0 + j * DECAL.cell;
      }
    }
    const idx = new Uint32Array(nx * nz * 6);
    let n = 0;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        const b = a + 1;
        const c = a + nx + 1;
        const d = c + 1;
        idx.set([a, c, b, b, c, d], n);
        n += 6;
      }
    }
    const dg = new BufferGeometry();
    dg.setAttribute('position', new BufferAttribute(pos, 3));
    dg.setAttribute('local', new BufferAttribute(loc, 2));
    dg.setIndex(new BufferAttribute(idx, 1));
    this.decal = new Mesh(
      dg,
      new ShaderMaterial({
        uniforms: UniformsUtils.merge([
          UniformsLib.fog,
          { mem: { value: null }, memOrigin: { value: new Vector2() }, memSize: { value: MEM_SIZE }, opacity: { value: 0.92 } },
        ]),
        vertexShader: /* glsl */ `
          attribute vec2 local;
          varying vec2 vW;
          varying vec2 vL;
          #include <fog_pars_vertex>
          #include <clipping_planes_pars_vertex>
          void main() {
            vW = position.xz;
            vL = local;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <clipping_planes_vertex>
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D mem;
          uniform vec2 memOrigin;
          uniform float memSize;
          uniform float opacity;
          varying vec2 vW;
          varying vec2 vL;
          #include <common>
          #include <fog_pars_fragment>
          #include <clipping_planes_pars_fragment>
          void main() {
            #include <clipping_planes_fragment>
            vec2 m = (vW - memOrigin) / memSize;
            vec4 g = texture2D(mem, m);
            vec3 col = g.a > 0.5 ? g.rgb : vec3(0.02) + 0.03 * step(0.5, fract((vL.x + vL.y) * 1.2));
            // A faint metre grid and a cyan rim: this is the cameras' picture, not the ground itself.
            vec2 f = abs(fract(vL + 0.5) - 0.5);
            float grid = 1.0 - smoothstep(0.0, 0.03, min(f.x, f.y));
            col = mix(col, vec3(0.45, 0.9, 1.0), 0.18 * grid);
            float edge = min(min(vL.x + ${DECAL.hx.toFixed(2)}, ${DECAL.hx.toFixed(2)} - vL.x), min(vL.y - (${DECAL.z0.toFixed(2)}), ${DECAL.z1.toFixed(2)} - vL.y));
            float a = opacity * smoothstep(0.0, 0.3, edge);
            // A thin rim just inside the edge: where the cameras' picture starts.
            col = mix(col, vec3(0.45, 0.9, 1.0), 0.55 * (1.0 - smoothstep(0.0, 0.05, abs(edge - 0.32))));
            gl_FragColor = vec4(col, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
        fog: true,
        clipping: true,
      }),
    );
    this.decal.name = 'surround-decal';
    this.decal.layers.set(LAYER_OVERLAY);
    this.decal.frustumCulled = false;
    this.decal.visible = false;
    this.decal.renderOrder = 1;

    // Glass machine: a bright rim where its surfaces turn away, almost clear where they face you.
    this.ghost = new ShaderMaterial({
      uniforms: { colour: { value: new Vector3(1.0, 0.78, 0.25) } },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        varying float vD;
        #include <common>
        #include <clipping_planes_pars_vertex>
        void main() {
          #include <beginnormal_vertex>
          #include <defaultnormal_vertex>
          #include <begin_vertex>
          #include <project_vertex>
          vN = normalize(transformedNormal);
          vV = normalize(-mvPosition.xyz);
          vD = length(mvPosition.xyz);
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 colour;
        varying vec3 vN;
        varying vec3 vV;
        varying float vD;
        #include <clipping_planes_pars_fragment>
        void main() {
          #include <clipping_planes_fragment>
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          // Fainter close up: from the seat the cab round you almost vanishes, the hood, tracks and blade stay drawn.
          float a = (0.012 + 0.26 * f * f * f) * (0.12 + 0.88 * smoothstep(0.8, 3.2, vD));
          gl_FragColor = vec4(colour * a, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      clipping: true,
    });
  }

  /** Whether the cameras are wanted at all (the display is in view, or see-through is on). */
  set active(on: boolean) {
    this.due = on;
  }

  /** Cycle the display's camera panel: auto (the way it drives) → front → right → rear → left. */
  nextFeed(): FeedChoice {
    this.feed = FEED_ORDER[(FEED_ORDER.indexOf(this.feed) + 1) % FEED_ORDER.length];
    return this.feed;
  }

  /** Once per frame, before rendering: the machine's pose, the display and the decal. */
  update(s: SurroundState, t: number): void {
    this.lastState = s;
    const memTex = this.mem[this.memIdx].texture;
    const du = this.display.material.uniforms;
    du.mem.value = memTex;
    du.memOrigin.value.copy(this.origin.x === this.origin.x ? this.origin : this.nowhere);
    du.dPos.value.set(s.x, s.z);
    du.dRight.value.set(Math.cos(s.yaw), -Math.sin(s.yaw));
    du.dBack.value.set(Math.sin(s.yaw), Math.cos(s.yaw));
    du.seeThrough.value = this.seeThrough ? 1 : 0;
    const shown: CamName = this.feed === 'auto' ? (s.reversing ? 'rear' : 'front') : this.feed;
    this.shownFeed = shown;
    du.feed.value = this.targets[CAMS.indexOf(shown)].texture;
    du.feedMirror.value = shown === 'rear' ? 1 : 0;
    if (t >= this.nextOverlay) {
      this.nextOverlay = t + 0.2;
      this.drawOverlay();
    }

    this.decal.visible = this.seeThrough;
    if (this.seeThrough) {
      const dm = this.decal.material.uniforms;
      dm.mem.value = memTex;
      dm.memOrigin.value.copy(du.memOrigin.value);
      const pos = this.decal.geometry.getAttribute('position') as BufferAttribute;
      const p = pos.array as Float32Array;
      const c = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      const L = this.decalLocal;
      for (let k = 0; k < L.length / 2; k++) {
        const lx = L[k * 2];
        const lz = L[k * 2 + 1];
        const x = s.x + lx * c + lz * sn;
        const z = s.z - lx * sn + lz * c;
        p[k * 3] = x;
        p[k * 3 + 1] = s.height(x, z) + 0.03;
        p[k * 3 + 2] = z;
      }
      pos.needsUpdate = true;
    }
  }

  /**
   * Take the due pictures and stitch them into the ground's memory. Call once
   * per frame after the view is drawn (the shadows are reused), with the mine's scene.
   */
  render(renderer: WebGLRenderer, scene: Scene): void {
    const s = this.lastState;
    if (!this.due || !s) return;
    this.due = false;
    if (++this.frame % Math.max(1, this.everyN) !== 0) return;

    // Keep the memory centred on the machine, moved in whole texels so nothing blurs.
    let shiftX = 0;
    let shiftZ = 0;
    const cx = this.origin.x + MEM_SIZE / 2;
    const cz = this.origin.y + MEM_SIZE / 2;
    if (!(Math.abs(s.x - cx) < RECENTRE && Math.abs(s.z - cz) < RECENTRE)) {
      const ox = Math.round((s.x - MEM_SIZE / 2) / TEXEL) * TEXEL;
      const oz = Math.round((s.z - MEM_SIZE / 2) / TEXEL) * TEXEL;
      if (this.origin.x === this.origin.x) {
        shiftX = (ox - this.origin.x) / MEM_SIZE;
        shiftZ = (oz - this.origin.y) / MEM_SIZE;
      } else {
        shiftX = shiftZ = 2; // nothing remembered yet
      }
      this.origin.set(ox, oz);
    }

    const prevTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const planes = renderer.clippingPlanes;
    renderer.clippingPlanes = [];
    renderer.autoClear = true;
    const vp = new Matrix4();
    for (let k = 0; k < PER_FRAME; k++) {
      const i = this.next;
      this.next = (this.next + 1) % CAMS.length;
      const cam = this.cams[i];
      cam.matrixWorld.multiplyMatrices(s.matrix, this.mounts[i]);
      cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      renderer.setRenderTarget(this.targets[i]);
      renderer.render(scene, cam);
      this.vps[i].copy(vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      this.taken[i] = true;
    }

    // Ground heights under the memory, relative to the machine (half floats keep cm there).
    const H = this.heights;
    const step = MEM_SIZE / (H_RES - 1);
    for (let j = 0; j < H_RES; j++) {
      for (let i = 0; i < H_RES; i++) {
        H[j * H_RES + i] = DataUtils.toHalfFloat(s.height(this.origin.x + i * step, this.origin.y + j * step) - s.y);
      }
    }
    this.heightTex.needsUpdate = true;

    const u = this.stitch.uniforms;
    u.prevMem.value = this.mem[this.memIdx].texture;
    u.shift.value.set(shiftX, shiftZ);
    u.origin.value.copy(this.origin);
    u.hRef.value = s.y;
    this.toLocal.copy(s.matrix).invert();
    u.on.value.set(this.taken[0] ? 1 : 0, this.taken[1] ? 1 : 0, this.taken[2] ? 1 : 0);
    u.on3.value = this.taken[3] ? 1 : 0;
    this.memIdx ^= 1;
    renderer.setRenderTarget(this.mem[this.memIdx]);
    renderer.render(this.stitchScene, this.stitchCam);

    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = autoClear;
    renderer.clippingPlanes = planes;
  }

  /** Labels, legend and the training drill's numbers, drawn over the display. */
  private drawOverlay(): void {
    const g = this.g;
    const W = OVERLAY_W;
    const H = OVERLAY_H;
    const bx = Math.round(W * BIRD_U);
    g.clearRect(0, 0, W, H);
    g.font = '600 15px ui-monospace, Menlo, monospace';
    g.textBaseline = 'top';
    // Panel frames.
    g.strokeStyle = 'rgba(120,200,230,0.55)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, W - 2, H - 2);
    g.beginPath();
    g.moveTo(bx, 0);
    g.lineTo(bx, H);
    g.moveTo(bx, H / 2);
    g.lineTo(W, H / 2);
    g.stroke();
    const tag = (x: number, y: number, text: string, colour = '#cfefff') => {
      const w = g.measureText(text).width + 10;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x, y, w, 20);
      g.fillStyle = colour;
      g.fillText(text, x + 5, y + 3);
    };
    tag(6, 6, '360° VIEW');
    if (this.seeThrough) tag(6, H - 26, 'SEE-THROUGH ▣', '#ffd45c');
    else tag(6, H - 26, 'Y: see through');
    const name = this.shownFeed.toUpperCase();
    tag(bx + 6, 6, this.feed === 'auto' ? `${name} · AUTO` : name);

    // Info panel: the drill, or the camera legend.
    const x0 = bx + 10;
    let y = H / 2 + 10;
    const info = this.info;
    if (info) {
      g.fillStyle = '#ffd45c';
      g.font = '700 16px ui-monospace, Menlo, monospace';
      g.fillText(info.title, x0, y);
      y += 24;
      g.font = '600 14px ui-monospace, Menlo, monospace';
      // Blade ends against the design, like a grade-control lightbar.
      const end = (label: string, v: number | null, x: number) => {
        g.fillStyle = '#9fb8c4';
        g.fillText(label, x, y);
        if (v === null) {
          g.fillStyle = '#56656c';
          g.fillText('—', x + 18, y + 18);
          return;
        }
        const ok = Math.abs(v) <= info.tolerance;
        g.fillStyle = ok ? '#5dffa0' : v > 0 ? '#ff6a5a' : '#64b4ff';
        const arrow = ok ? '●' : v > 0 ? '▼' : '▲';
        g.fillText(`${arrow}${v > 0 ? '+' : ''}${v.toFixed(2)}`, x, y + 18);
      };
      end('L', info.bladeL, x0);
      end('R', info.bladeR, x0 + 112);
      y += 44;
      for (const l of info.lines) {
        g.fillStyle = l.colour ?? '#cfefff';
        g.fillText(l.text, x0, y);
        y += 19;
      }
    } else {
      g.fillStyle = '#9fb8c4';
      g.font = '600 13px ui-monospace, Menlo, monospace';
      for (const line of ['4 cameras stitched', '— 1 m   - - 3 m', '⇧Y: camera', 'Y: see-through']) {
        g.fillText(line, x0, y);
        y += 20;
      }
      g.fillStyle = '#ff5a4a';
      g.fillRect(x0, H / 2 + 10 + 20 + 8, 14, 3);
    }
    this.overlay.needsUpdate = true;
  }

  /** The textures the scene samples (for tests). */
  get memory(): Texture {
    return this.mem[this.memIdx].texture;
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    for (const t of this.mem) t.dispose();
    this.heightTex.dispose();
    this.overlay.dispose();
    this.stitch.dispose();
    this.display.material.dispose();
    this.decal.material.dispose();
    this.decal.geometry.dispose();
    this.ghost.dispose();
  }
}
