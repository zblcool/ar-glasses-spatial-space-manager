import {
  CircleGeometry,
  Color,
  type CanvasTexture,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  Group,
  HemisphereLight,
  type IUniform,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OneFactor,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SpotLight,
  Sprite,
  SpriteMaterial,
  type Texture,
  Vector3,
  Vector4,
  type WebGLRenderer,
  type WebGLRenderTarget,
  ZeroFactor,
} from 'three';
import { canvasTexture, makeCanvas, roundRect, UI_FONT } from '../ui/canvasKit';
import type { ModelObject } from './ModelObject';
import { PartNames } from './PartNames';
import { IDS } from './Section';
import { BODY, PLATE, SOLID } from './stageLayers';

/**
 * The holo room's stage for 3D models: a plate of dark glass that rises out of the projector table on a
 * column of its light. The models stand on it, mirrored in it, in the light of the hall and of three
 * lamps of their own (a warm one with a shadow, a cool one from behind, a little from below). It is
 * drawn with the room, so it gets the room's glow and film (RoomPass); what one reads and presses
 * (names, toolbar) is drawn over the finished picture.
 *
 * Frame: the viewer's, as the rest of the workspace; `group` is moved to where the plate is in the room.
 */

/** The plate's radius (m), and how thick it is. */
export const PLATE_R = 1.24;
const THICK = 0.028;
/** How far over the table it stands (m), and the least and most. */
const LIFT = { wide: 0.34, narrow: 0.72 };
const LIFTS = [0.05, 1.3] as const;
const RISE_T = 1.1;

/** How far the opening of a file has come. */
export interface Progress {
  title: string;
  /** What is being done now. */
  line: string;
  /** 0..1 of the whole way. */
  part: number;
}

export class ModelStage {
  readonly scene = new Scene();
  readonly group = new Group();
  readonly names = new PartNames();
  /** The viewer, from the middle of the plate's top. */
  readonly eye = new Vector3(0, 1, 4);
  on = false;
  narrow = false;
  /** 0..1: the plate risen. */
  up = 0;
  private lift = LIFT.wide;
  private liftWant = LIFT.wide;
  private ownLift = false;
  private lit = 0;
  private stamp = -1;
  private round = 0;
  private progress: Progress | null = null;
  private readonly note: Sprite;
  private noteKey = '';
  private readonly key = new SpotLight(0xfff0da, 0, 0, 0.38, 0.8, 2);
  private readonly rim = new SpotLight(0xa9dcff, 0, 0, 0.55, 1, 2);
  private readonly fill = new HemisphereLight(0xbfd0dc, 0x1c5a68, 0);
  private readonly cam = new PerspectiveCamera();
  private readonly mirrorCam = new PerspectiveCamera();
  private readonly beam: Mesh;
  readonly u: Record<string, IUniform> = {
    tMirror: { value: null },
    uMirror: { value: 0 },
    uMirrorFromWorld: { value: new Matrix4() },
    uTurn: { value: 0 },
    uRing: { value: 1 },
    uLoad: { value: -1 },
    uTime: { value: 0 },
    uLit: { value: 0 },
  };

  constructor() {
    this.scene.add(this.group, this.names.group);
    const top = new Mesh(new CircleGeometry(PLATE_R, 128).rotateX(-Math.PI / 2), this.glass());
    top.receiveShadow = true;
    const side = new Mesh(new CylinderGeometry(PLATE_R, PLATE_R, THICK, 128, 1, true).translate(0, -THICK / 2, 0), new MeshBasicMaterial({ color: new Color(0.42, 1.1, 1.3).multiplyScalar(1.5) }));
    const under = new Mesh(new CircleGeometry(PLATE_R, 96).rotateX(Math.PI / 2).translate(0, -THICK, 0), new MeshBasicMaterial({ color: 0x04090c }));
    this.beam = new Mesh(
      new CylinderGeometry(PLATE_R * 0.985, 1.2, 1, 128, 1, true).translate(0, -0.5, 0),
      new ShaderMaterial({
        uniforms: { uLit: this.u.uLit, uTime: this.u.uTime },
        side: DoubleSide,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
varying vec2 vAt; uniform float uLit; uniform float uTime;
void main() {
  float rays = 0.72 + 0.28 * sin(vAt.x * 402.0) * sin(vAt.x * 151.0 + uTime * 0.3);
  float v = mix(0.16, 0.045, smoothstep(0.0, 0.9, vAt.y)) + 0.12 * smoothstep(0.9, 1.0, vAt.y);
  gl_FragColor = vec4(vec3(0.42, 1.1, 1.3) * v * rays * uLit, 0.0);
}`,
      }),
    );
    this.group.add(top, side, under, this.beam);
    for (const m of [top, side, under, this.beam]) m.layers.set(PLATE);

    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 4;
    this.key.shadow.bias = -0.0008;
    this.key.shadow.normalBias = 0.014;
    Object.assign(this.key.shadow.camera, { near: 1.5, far: 8 });
    this.group.add(this.key, this.key.target, this.rim, this.rim.target, this.fill);
    for (const l of [this.key, this.rim, this.fill]) {
      l.layers.set(BODY);
      l.layers.enable(PLATE);
    }

    this.note = new Sprite(new SpriteMaterial({ map: canvasTexture(makeCanvas(720, 150)[0]), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.note.renderOrder = 15;
    this.note.visible = false;
    this.group.add(this.note);
    for (const c of [this.cam, this.mirrorCam]) c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false;
    this.cam.layers.set(BODY);
    this.cam.layers.enable(PLATE);
    this.mirrorCam.layers.set(BODY);
  }

  /** Dark polished glass: the hall's reflection and the lamps' light from the material, over them the models' mirror picture and the turntable's marks. */
  private glass(): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color: 0x11181c, roughness: 0.2, metalness: 0 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vAt; varying vec4 vMirror; uniform mat4 uMirrorFromWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = position.xz; vMirror = uMirrorFromWorld * modelMatrix * vec4(position, 1.0);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vAt; varying vec4 vMirror; uniform sampler2D tMirror; uniform float uMirror; uniform float uTurn; uniform float uRing; uniform float uLoad; uniform float uTime; uniform float uLit;')
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `#include <emissivemap_fragment>
{
  float r = length(vAt), w = fwidth(r);
  float edge = 1.0 - smoothstep(0.0, w * 1.5 + 0.0016, abs(r - ${(PLATE_R * 0.975).toFixed(4)}));
  float inner = 1.0 - smoothstep(0.0, w * 1.5 + 0.0007, abs(r - ${(PLATE_R * 0.86).toFixed(4)}));
  // The turntable's marks: one every 5 degrees, longer every 30, a wedge where it started from.
  float deg = degrees(atan(vAt.x, vAt.y)) - uTurn;
  float n = deg / 5.0, at = abs(fract(n + 0.5) - 0.5) * 5.0;
  float nth = mod(floor(n + 0.5) + 720.0, 6.0);
  float arc = radians(at) * r;
  float from = nth < 0.5 ? ${(PLATE_R * 0.9).toFixed(4)} : ${(PLATE_R * 0.93).toFixed(4)};
  float mark = (1.0 - smoothstep(0.0011, 0.0011 + fwidth(vAt.x) + fwidth(vAt.y), arc)) * smoothstep(from - w, from + w, r) * (1.0 - smoothstep(${(PLATE_R * 0.955).toFixed(4)} - w, ${(PLATE_R * 0.955).toFixed(4)} + w, r)) * (nth < 0.5 ? 1.0 : 0.45);
  float zero = abs(mod(deg + 180.0, 360.0) - 180.0);
  float wedge = (1.0 - smoothstep(0.0, 0.4, zero - (r - ${(PLATE_R * 0.87).toFixed(4)}) * 38.0)) * step(${(PLATE_R * 0.87).toFixed(4)}, r) * step(r, ${(PLATE_R * 0.9).toFixed(4)});
  float lines = edge * 1.5 + (inner * 0.35 + mark * 0.8 + wedge * 1.2) * uRing;
  // A file being opened: how far, round the ring.
  if (uLoad >= 0.0) {
    float a = fract(degrees(atan(vAt.x, -vAt.y)) / 360.0 + 1.0);
    float band = smoothstep(${(PLATE_R * 0.74).toFixed(4)} - w, ${(PLATE_R * 0.74).toFixed(4)} + w, r) * (1.0 - smoothstep(${(PLATE_R * 0.78).toFixed(4)} - w, ${(PLATE_R * 0.78).toFixed(4)} + w, r));
    lines += band * (step(a, uLoad) * 1.8 + 0.12);
  }
  totalEmissiveRadiance += vec3(0.42, 1.1, 1.3) * lines * uLit;
}`,
        )
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `#include <lights_fragment_end>
// (The lamps aren't to dazzle in it.)
reflectedLight.directSpecular *= 0.12;
if (uMirror > 0.0) {
  vec2 m = vMirror.xy / vMirror.w;
  // A polish that isn't perfect: a little soft.
  vec4 c = vec4(0.0);
  float s = 0.0016;
  c += texture2D(tMirror, m) * 0.28;
  c += (texture2D(tMirror, m + vec2(s, 0.0)) + texture2D(tMirror, m - vec2(s, 0.0)) + texture2D(tMirror, m + vec2(0.0, s * 1.6)) + texture2D(tMirror, m - vec2(0.0, s * 1.6))) * 0.18;
  float f = 0.10 + 0.90 * pow(1.0 - saturate(dot(normal, geometryViewDir)), 4.0);
  reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * (1.0 - c.a * uMirror) + c.rgb * f * uMirror;
}`,
        );
    };
    m.customProgramCacheKey = () => 'vow-plate';
    return m;
  }

  /** Higher or lower over the table (m). */
  raiseBy(m: number): void {
    this.liftWant = Math.max(LIFTS[0], Math.min(LIFTS[1], this.liftWant + m));
    this.ownLift = true;
  }

  /** At the height that suits the display again. */
  home(): void {
    this.ownLift = false;
  }

  /** What opening a file has come to (null: nothing is being opened). */
  opening(p: Progress | null): void {
    this.progress = p;
  }

  /**
   * Once a frame, the models updated before it. `table`: the middle of the table's top, `stand`: where
   * the viewer's start point is (both in the room), `head`: the viewer (viewer's frame), `sideways`:
   * how far to the side they see (radians).
   */
  update(dt: number, table: Vector3, stand: Vector3, head: Vector3, sideways: number, items: readonly ModelObject[], environment: Texture | null): void {
    this.up += Math.sign((this.on ? 1 : 0) - this.up) * Math.min(Math.abs((this.on ? 1 : 0) - this.up), dt / (this.on ? RISE_T : RISE_T * 0.6));
    this.group.visible = this.up > 0;
    this.names.group.visible = false;
    if (!this.up) return;
    if (!this.ownLift) this.liftWant = this.narrow ? LIFT.narrow : LIFT.wide;
    this.lift += (this.liftWant - this.lift) * (1 - Math.exp(-dt * 5));
    const e = this.up * this.up * (3 - 2 * this.up);
    const high = 0.02 + THICK + (this.lift - 0.02 - THICK) * e;
    this.group.position.set(table.x - stand.x, table.y + high - stand.y, table.z - stand.z);
    this.group.updateMatrixWorld();
    this.eye.copy(head).sub(this.group.position);
    this.beam.position.y = -THICK;
    this.beam.scale.y = Math.max(0.001, high - THICK);
    this.scene.environment = environment;
    this.scene.environmentIntensity = 1.15;

    // The lamps come round with the viewer, so there is always one over their left shoulder.
    const a = Math.atan2(this.eye.x, this.eye.z);
    this.round += Math.atan2(Math.sin(a - this.round), Math.cos(a - this.round)) * (1 - Math.exp(-dt * 1.2));
    const put = (l: SpotLight, side: number, y: number, front: number) => {
      const [s, c] = [Math.sin(this.round), Math.cos(this.round)];
      l.position.set(c * side + s * front, y, -s * side + c * front);
      l.target.position.set(0, 0.35, 0);
    };
    put(this.key, -1.9, 3.5, 2.1);
    put(this.rim, 2.0, 2.4, -2.6);
    this.lit += ((this.on ? 1 : 0) - this.lit) * (1 - Math.exp(-dt * 3));
    this.key.intensity = 95 * this.lit;
    this.rim.intensity = 70 * this.lit;
    this.fill.intensity = 0.35 * this.lit;

    const u = this.u;
    u.uTime.value += dt;
    u.uLit.value = this.lit;
    const only = items.length === 1 ? items[0] : null;
    u.uTurn.value = only?.layout.turn ?? 0;
    u.uRing.value = items.length > 1 ? 0 : 1;
    const active = items.find((m) => m.visible && m.toolbar.visible) ?? null;
    this.names.update(dt, head, this.on ? active : null, sideways);
    this.showProgress(items);
    this.cutting = items.filter((m) => m.visible && m.cut.cutting);
    const stamp = items.reduce((n, m) => n + m.stamp, items.length * 1e6) + Math.round(this.round * 200) + Math.round(high * 500);
    if (stamp !== this.stamp) {
      this.stamp = stamp;
      this.shadow = true;
    }
  }
  private shadow = true;
  private cutting: ModelObject[] = [];

  private showProgress(items: readonly ModelObject[]): void {
    const p = this.progress;
    this.u.uLoad.value = p ? p.part : -1;
    this.note.visible = !!p;
    if (!p) return;
    const y = Math.max(0.42, ...items.map((m) => (m.visible ? m.height + 0.34 : 0)));
    this.note.position.set(0, y, 0);
    const far = this.eye.distanceTo(this.note.position);
    this.note.scale.set((0.062 * far * 720) / 150, 0.062 * far, 1);
    const key = JSON.stringify(p);
    if (key === this.noteKey) return;
    this.noteKey = key;
    const map = this.note.material.map as CanvasTexture;
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    g.clearRect(0, 0, 720, 150);
    roundRect(g, 3, 3, 714, 144, 30);
    g.fillStyle = 'rgba(6,18,26,0.84)';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(127,230,255,0.45)';
    g.stroke();
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#f2fbff';
    g.font = `600 38px ${UI_FONT}`;
    g.fillText(p.title, 32, 54, 656);
    g.fillStyle = 'rgba(206,240,250,0.9)';
    g.font = `400 31px ${UI_FONT}`;
    g.fillText(p.line, 32, 98, 656);
    roundRect(g, 32, 118, 656, 10, 5);
    g.fillStyle = 'rgba(127,230,255,0.22)';
    g.fill();
    roundRect(g, 32, 118, Math.max(10, 656 * p.part), 10, 5);
    g.fillStyle = '#7fe6ff';
    g.fill();
    map.needsUpdate = true;
  }

  // ---- drawing (RoomPass) --------------------------------------------------------

  /** The models and their plate for one eye into `to`; `mirror`: a smaller picture for the plate's reflection; `solids`: one as large, for a cut (Section). */
  draw(r: WebGLRenderer, eye: PerspectiveCamera, to: WebGLRenderTarget, mirror: WebGLRenderTarget, solids: () => WebGLRenderTarget): void {
    const auto = r.autoClear;
    const alpha = r.getClearAlpha();
    r.setClearAlpha(0);
    r.autoClear = true;
    const sm = r.shadowMap;
    if (!sm.enabled) {
      sm.enabled = true;
      sm.type = PCFShadowMap;
      sm.autoUpdate = false;
    }
    if (this.shadow) sm.needsUpdate = true;
    this.shadow = false;
    this.reflect(eye);
    r.setRenderTarget(mirror);
    r.render(this.scene, this.mirrorCam);
    this.u.tMirror.value = mirror.texture;
    this.u.uMirror.value = 1;
    const c = this.cam;
    c.matrixWorld.copy(eye.matrixWorld);
    c.matrixWorldInverse.copy(eye.matrixWorldInverse);
    c.projectionMatrix.copy(eye.projectionMatrix);
    c.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
    if (this.cutting.length) {
      const ids = solids();
      const clear = r.getClearColor(CLEAR);
      r.setClearColor(0x000000, 0);
      c.layers.set(SOLID);
      for (const m of this.cutting) m.cut.solids(true);
      r.setRenderTarget(ids);
      r.render(this.scene, c);
      for (const m of this.cutting) m.cut.solids(false);
      c.layers.set(BODY);
      c.layers.enable(PLATE);
      r.setClearColor(clear, 0);
      IDS.tIds.value = ids.texture;
      IDS.uIdsOn.value = 1;
    }
    r.setRenderTarget(to);
    r.render(this.scene, c);
    IDS.uIdsOn.value = 0;
    r.autoClear = auto;
    r.setClearAlpha(alpha);
  }

  /** The camera under the plate that sees what the plate reflects to `eye`. */
  private reflect(eye: PerspectiveCamera): void {
    const y = this.group.position.y;
    const c = this.mirrorCam;
    // Mirrored in the plate, and its picture's sides swapped so that it is a camera again (three takes no left-handed one).
    const m = c.matrixWorld.copy(eye.matrixWorld).elements;
    for (let i = 1; i < 12; i += 4) m[i] = -m[i];
    m[13] = 2 * y - m[13];
    for (let i = 0; i < 3; i++) m[i] = -m[i];
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    const p = c.projectionMatrix.copy(eye.projectionMatrix).elements;
    p[8] = -p[8];
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    // Nothing under the plate: the near plane is laid along it (Lengyel's oblique frustum).
    const v = PLANE.set(0, 1, 0, -(y + 0.0005)).applyMatrix4(TMP.copy(c.matrixWorld).transpose());
    const q = Q.set((Math.sign(v.x) + p[8]) / p[0], (Math.sign(v.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    v.multiplyScalar(2 / v.dot(q));
    p[2] = v.x;
    p[6] = v.y;
    p[10] = v.z + 1;
    p[14] = v.w;
    (this.u.uMirrorFromWorld.value as Matrix4)
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(c.projectionMatrix)
      .multiply(c.matrixWorldInverse);
  }

  /** Names, pills and the toolbar, over the finished picture (`eye`: the eye last drawn). */
  chrome(r: WebGLRenderer, eye: PerspectiveCamera): void {
    if (!this.up) return;
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, eye);
    r.autoClear = auto;
  }
}

const PLANE = new Vector4();
const Q = new Vector4();
const TMP = new Matrix4();
const CLEAR = new Color();
