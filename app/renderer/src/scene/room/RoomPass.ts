import {
  Camera,
  CustomBlending,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type Texture,
  UnsignedIntType,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { compileSlowly, drawables, type Slices, tinyTarget } from '../../perf/slices';
import type { ModelStage } from '../../models/ModelStage';
import type { GpuTimer } from '../../perf/GpuTimer';
import type { Detail } from './detail';
import { Dust } from './Dust';
import { HOLO_FRAGMENT, type HoloTable } from './HoloTable';
import type { GroundLayer } from './GroundLines';
import type { HoloRoom } from './HoloRoom';

/**
 * Draws the holo room for one eye, in high dynamic range: the room, the live mine into a picture of its
 * own, the two put together as a hologram over the table, the glow of what is bright, then the film
 * response (AgX, as the light was judged in Blender) onto the screen.
 *
 * What the computer's screens in the hall show (Screens) isn't put through the film response: letters
 * on white are to look as on any screen. The pictures' alpha says how much of a pixel is theirs: 0 all
 * of it, 1 none (what comes in front of it raises it again).
 */

/** Glow: how much of the blurred picture is mixed in, over how many halvings. */
const BLOOM = 0.055;
const BLOOM_LEVELS = 6;
/** Exposure before the film response. */
const EXPOSURE = 1.28;

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const pass = (uniforms: Record<string, { value: unknown }>, fragmentShader: string) =>
  new ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false });

export class RoomPass {
  /** Samples a pixel for the room and the hologram (0 off). */
  private samples_ = 4;
  /** The mine's picture, of the room's size; the glow's first, how many halvings down. */
  private mine = 1;
  private glow = 1;
  /** What each part takes (the debug panel). */
  timer: GpuTimer | null = null;
  exposure = EXPOSURE;
  /** Dimmed as the scenery is for the cinema (1: not). */
  brightness = 1;
  /** It opens out of the dark (0..1). */
  fade = 1;
  /** Room (its floor at 0) from the viewer's frame: where the viewer stands. */
  readonly roomFromHead = new Matrix4();
  private readonly cam = new PerspectiveCamera();
  private readonly quad = new Scene();
  private readonly flat = new Camera();
  private readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly vp = new Vector4();
  private rtRoom: WebGLRenderTarget | null = null;
  private rtMine: WebGLRenderTarget | null = null;
  private rtModels: WebGLRenderTarget | null = null;
  private rtMirror: WebGLRenderTarget | null = null;
  private rtSolids: WebGLRenderTarget | null = null;
  private rtHdr!: WebGLRenderTarget;
  private bloom: WebGLRenderTarget[] = [];
  /** The way back up, a picture for each level (one can't be read while it is drawn into). */
  private ups: WebGLRenderTarget[] = [];
  private w = 0;
  private h = 0;
  private readonly dust = new Dust();
  private readonly holo: ShaderMaterial;
  private readonly down: ShaderMaterial;
  private readonly up: ShaderMaterial;
  private readonly film: ShaderMaterial;
  private readonly copy: ShaderMaterial;
  private readonly over: ShaderMaterial;
  private readonly m = new Matrix4();

  constructor(private readonly renderer: WebGLRenderer) {
    this.holo = pass({ tRoom: { value: null }, tRoomDepth: { value: null }, tMine: { value: null }, tMineDepth: { value: null }, uDiscFromClip: { value: new Matrix4() }, uPx: { value: new Vector2() } }, HOLO_FRAGMENT);
    this.down = pass(
      { tFrom: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } },
      /* glsl */ `
varying vec2 vUv; uniform sampler2D tFrom; uniform vec2 uPx; uniform float uFirst;
vec3 s(float x, float y) { return texture2D(tFrom, vUv + uPx * vec2(x, y)).rgb; }
// The first step weighs its samples against their brightness, or a single hot pixel flickers through the glow.
vec3 k(vec3 c, float w, inout float sum) { float g = uFirst > 0.5 ? w / (1.0 + max(c.r, max(c.g, c.b))) : w; sum += g; return c * g; }
void main() {
  float t = 0.0; vec3 c = vec3(0.0);
  c += k((s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0)) * 0.25, 0.5, t);
  c += k((s(-2.0, -2.0) + s(0.0, -2.0) + s(-2.0, 0.0) + s(0.0, 0.0)) * 0.25, 0.125, t);
  c += k((s(2.0, -2.0) + s(0.0, -2.0) + s(2.0, 0.0) + s(0.0, 0.0)) * 0.25, 0.125, t);
  c += k((s(-2.0, 2.0) + s(0.0, 2.0) + s(-2.0, 0.0) + s(0.0, 0.0)) * 0.25, 0.125, t);
  c += k((s(2.0, 2.0) + s(0.0, 2.0) + s(2.0, 0.0) + s(0.0, 0.0)) * 0.25, 0.125, t);
  gl_FragColor = vec4(min(c / t, vec3(60.0)), 1.0);
}`,
    );
    this.up = pass(
      { tFrom: { value: null }, tSame: { value: null }, uPx: { value: new Vector2() } },
      /* glsl */ `
varying vec2 vUv; uniform sampler2D tFrom; uniform sampler2D tSame; uniform vec2 uPx;
vec3 s(float x, float y) { return texture2D(tFrom, vUv + uPx * vec2(x, y)).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 4.0 + (s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, -1.0) + s(0.0, 1.0)) * 2.0 + s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0);
  gl_FragColor = vec4(mix(texture2D(tSame, vUv).rgb, c / 16.0, 0.62), 1.0);
}`,
    );
    this.film = pass(
      { tHdr: { value: null }, tGlow: { value: null }, toneMappingExposure: { value: 1 }, uGlow: { value: BLOOM } },
      /* glsl */ `
varying vec2 vUv; uniform sampler2D tHdr; uniform sampler2D tGlow; uniform float uGlow;
#include <common>
#include <tonemapping_pars_fragment>
float n1(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 at = texture2D(tHdr, vUv);
  vec3 c = mix(at.rgb, texture2D(tGlow, vUv).rgb, uGlow);
  c = AgXToneMapping(max(c, vec3(0.0)));
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // A little more contrast and colour, as Blender's "medium high contrast" look has.
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.42);
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.12);
  vec3 s = clamp(at.rgb, 0.0, 1.0);
  s = mix(s * 12.92, 1.055 * pow(max(s, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, s));
  c = mix(c, s, clamp(1.0 - at.a, 0.0, 1.0));
  gl_FragColor = vec4(c + (n1(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`,
    );
    this.copy = pass({ tFrom: { value: null } }, 'varying vec2 vUv; uniform sampler2D tFrom; void main() { gl_FragColor = texture2D(tFrom, vUv); }');
    // The models on their plate into the room, behind what stands in front of them; light alone (the beam) is added.
    this.over = pass(
      { tModels: { value: null }, tModelsDepth: { value: null }, tRoomDepth: { value: null } },
      /* glsl */ `
varying vec2 vUv; uniform sampler2D tModels; uniform sampler2D tModelsDepth; uniform sampler2D tRoomDepth;
void main() {
  float d = texture2D(tModelsDepth, vUv).r;
  if (d < 1.0 && d > texture2D(tRoomDepth, vUv).r) discard;
  gl_FragColor = texture2D(tModels, vUv);
}`,
    );
    Object.assign(this.over, { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), this.film);
    this.mesh.frustumCulled = false;
    this.quad.add(this.mesh);
    this.cam.matrixAutoUpdate = this.cam.matrixWorldAutoUpdate = false;
  }

  /** Its own shaders made and used once, a little a frame, before the first picture. */
  async warm(table: HoloTable, lines: GroundLayer, slices: Slices): Promise<void> {
    const r = this.renderer;
    const rt = tinyTarget(0);
    Object.assign(this.holo.uniforms, table.uniforms);
    const into = (fn: () => void) => {
      const was = r.getRenderTarget();
      r.setRenderTarget(rt);
      fn();
      r.setRenderTarget(was);
    };
    const quads = [this.holo, this.down, this.up, this.film, this.copy, this.over].map((m) => new Mesh(this.mesh.geometry, m));
    await compileSlowly(r, this.quad, this.flat, quads, slices, into);
    for (const scene of [this.dust.scene, lines.scene]) await compileSlowly(r, scene, this.cam, drawables(scene), slices, into);
    for (const q of quads) {
      await slices.step();
      const was = r.getRenderTarget();
      this.blit(q.material, rt);
      r.setRenderTarget(was);
    }
    await slices.step();
    into(() => r.render(this.dust.scene, this.cam));
    rt.dispose();
  }

  /** The camera of the last eye drawn, in the room's frame (the labels are drawn with it). */
  get camera(): PerspectiveCamera {
    return this.cam;
  }

  get samples(): number {
    return this.samples_;
  }

  /** How finely it is drawn (detail.ts); the pictures are made again if that changes them. */
  setDetail(d: Pick<Detail, 'samples' | 'mine' | 'glow'>): void {
    if (d.samples === this.samples_ && d.mine === this.mine && d.glow === this.glow) return;
    this.samples_ = d.samples;
    this.mine = d.mine;
    this.glow = d.glow;
    this.dispose();
  }

  private target(depth: boolean, scale = 1): WebGLRenderTarget {
    const [w, h] = [Math.max(8, Math.round(this.w * scale)), Math.max(8, Math.round(this.h * scale))];
    const t = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: depth ? this.samples_ : 0, depthBuffer: depth, minFilter: LinearFilter, magFilter: LinearFilter });
    if (depth) {
      t.depthTexture = new DepthTexture(w, h, UnsignedIntType);
      t.depthTexture.minFilter = t.depthTexture.magFilter = NearestFilter;
    }
    return t;
  }

  private fit(w: number, h: number): void {
    if (this.rtRoom && w === this.w && h === this.h) return;
    this.dispose();
    this.w = w;
    this.h = h;
    this.rtRoom = this.target(true);
    this.rtHdr = this.target(false);
    let [bw, bh] = [w >> (this.glow - 1), h >> (this.glow - 1)];
    for (let i = this.glow - 1; i < BLOOM_LEVELS; i++) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      this.bloom.push(new WebGLRenderTarget(bw, bh, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    }
  }

  /** Give the pictures' memory back (the room put away). */
  dispose(): void {
    for (const t of [this.rtRoom, this.rtMine, this.rtModels, this.rtMirror, this.rtSolids, this.rtHdr, ...this.bloom, ...this.ups]) {
      t?.depthTexture?.dispose();
      t?.dispose();
    }
    this.rtRoom = this.rtMine = this.rtModels = this.rtMirror = this.rtSolids = null;
    this.bloom = [];
    this.ups = [];
  }

  private blit(mat: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.mesh.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.flat);
  }

  render(room: HoloRoom, eye: PerspectiveCamera, table: HoloTable | null, lines: GroundLayer | null = null, stage: ModelStage | null = null): void {
    const r = this.renderer;
    r.getCurrentViewport(this.vp);
    this.fit(Math.max(8, Math.round(this.vp.z)), Math.max(8, Math.round(this.vp.w)));
    eye.updateMatrixWorld();
    const cam = this.cam;
    cam.matrixWorld.multiplyMatrices(this.roomFromHead, eye.matrixWorld);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.projectionMatrix.copy(eye.projectionMatrix);
    cam.projectionMatrixInverse.copy(eye.projectionMatrixInverse);

    const auto = r.autoClear;
    r.autoClear = true;
    this.timer?.mark('room');
    r.setRenderTarget(this.rtRoom);
    r.render(room.scene, cam);
    let hdr: Texture = this.rtRoom!.texture;
    if (table?.on) {
      this.timer?.mark('mine');
      this.rtMine ??= this.target(true, this.mine);
      r.setRenderTarget(this.rtMine);
      const a = r.getClearAlpha();
      r.setClearAlpha(0);
      r.clear();
      table.draw(r, eye, this.rtMine.height);
      r.setClearAlpha(a);
      this.timer?.mark('hologram');
      const u = this.holo.uniforms;
      Object.assign(u, table.uniforms);
      u.tRoom.value = this.rtRoom!.texture;
      u.tRoomDepth.value = this.rtRoom!.depthTexture;
      u.tMine.value = this.rtMine.texture;
      u.tMineDepth.value = this.rtMine.depthTexture;
      u.uPx.value.set(1 / this.rtMine.width, 1 / this.rtMine.height);
      this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(table.roomFromDisc).invert();
      u.uDiscFromClip.value.copy(this.m);
      this.blit(this.holo, this.rtHdr);
      const d = this.dust.uniforms;
      d.tRoomDepth.value = u.tRoomDepth.value;
      d.tMine.value = u.tMine.value;
      d.tMineDepth.value = u.tMineDepth.value;
      d.uPx.value.set(1 / this.w, 1 / this.h);
      d.uTime.value = u.uTime.value;
      d.uLight.value = table.show;
      d.uTint.value.copy(room.holoTint);
      r.autoClear = false;
      if (lines) {
        lines.uniforms.tMine.value = u.tMine.value;
        lines.uniforms.tMineDepth.value = u.tMineDepth.value;
        lines.uniforms.tRoomDepth.value = u.tRoomDepth.value;
        lines.uniforms.uPx.value.set(1 / this.w, 1 / this.h);
        r.render(lines.scene, cam);
      }
      r.render(this.dust.scene, cam);
      r.autoClear = true;
      hdr = this.rtHdr.texture;
    }
    if (stage && stage.up > 0) {
      this.timer?.mark('models');
      this.rtModels ??= this.target(true);
      this.rtMirror ??= new WebGLRenderTarget(this.w >> 1, this.h >> 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
      stage.draw(r, eye, this.rtModels, this.rtMirror, () => (this.rtSolids ??= new WebGLRenderTarget(this.w, this.h, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false })));
      if (hdr !== this.rtHdr.texture) {
        this.copy.uniforms.tFrom.value = hdr;
        this.blit(this.copy, this.rtHdr);
        hdr = this.rtHdr.texture;
      }
      const o = this.over.uniforms;
      o.tModels.value = this.rtModels.texture;
      o.tModelsDepth.value = this.rtModels.depthTexture;
      o.tRoomDepth.value = this.rtRoom!.depthTexture;
      r.autoClear = false;
      this.blit(this.over, this.rtHdr);
      r.autoClear = true;
    }
    // The glow: down through the halvings, and back up over them.
    this.timer?.mark('glow');
    let from = hdr;
    let [w, h] = [this.w >> (this.glow - 1), this.h >> (this.glow - 1)];
    for (const [i, t] of this.bloom.entries()) {
      this.down.uniforms.tFrom.value = from;
      this.down.uniforms.uPx.value.set(1 / w, 1 / h);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.blit(this.down, t);
      from = t.texture;
      w = t.width;
      h = t.height;
    }
    for (let i = this.bloom.length - 2; i >= 0; i--) {
      const big = this.bloom[i];
      const small = this.bloom[i + 1];
      this.up.uniforms.tFrom.value = i === this.bloom.length - 2 ? small.texture : this.ups[i + 1].texture;
      this.up.uniforms.tSame.value = big.texture;
      this.up.uniforms.uPx.value.set(1 / small.width, 1 / small.height);
      this.blit(this.up, this.upAt(i));
    }
    this.timer?.mark('film');
    const f = this.film.uniforms;
    f.tHdr.value = hdr;
    f.tGlow.value = this.ups[0].texture;
    f.toneMappingExposure.value = this.exposure * this.brightness * this.fade;
    this.blit(this.film, null);
    r.autoClear = auto;
  }

  private upAt(i: number): WebGLRenderTarget {
    const b = this.bloom[i];
    const t = this.ups[i];
    if (t && t.width === b.width && t.height === b.height) return t;
    t?.dispose();
    return (this.ups[i] = new WebGLRenderTarget(b.width, b.height, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  }

}
