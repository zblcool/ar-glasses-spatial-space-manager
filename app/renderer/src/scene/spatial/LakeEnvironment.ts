import { BackSide, CircleGeometry, Color, FrontSide, Group, LinearFilter, LinearMipmapLinearFilter, MathUtils, Matrix4, Mesh, NoColorSpace, RepeatWrapping, ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, Vector3, type Side } from 'three';
import { bend } from '../../screens/curve';
import type { VirtualScreen } from '../../screens/VirtualScreen';
import { makeCanvas } from '../../ui/canvasKit';
import type { Backdrop } from '../../ui/glass';
import { FLOOR_Y } from '../Grid';

export type Light = 'day' | 'dusk';

const RADIUS = 450;
/** The ground near you is a real floor, so it has depth in stereo and stays put as you lean; past this (m) the picture takes over. */
const GROUND = 40;
/** The display's light on the ground, from this many vertical strips of it. */
const STRIPS = 8;
const GLOW = 0.05;
const GLOW_EVERY_S = 0.25;
const FADE_S = 1.2;

const VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */ `
  uniform sampler2D uFrom, uTo, uWater;
  uniform float uMix, uAlpha, uImmersion, uForward, uTime, uGlow;
  uniform vec3 uStripPos[${STRIPS}], uStripDir[${STRIPS}], uStripLight[${STRIPS}];
  varying vec3 vWorld;
  const float PI = 3.141592653589793;

  vec2 toUv(vec3 d) { return vec2(0.5 + atan(d.x, -d.z) / (2.0 * PI), 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI); }

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y) * 2.0 - 1.0;
  }

  vec3 look(vec2 uv, vec2 dx, vec2 dy) {
    vec3 a = textureGrad(uTo, uv, dx, dy).rgb;
    return uMix >= 1.0 ? a : mix(textureGrad(uFrom, uv, dx, dy).rgb, a, uMix);
  }

  void main() {
    #ifdef GROUND
      // The picture was taken from the middle of the room: project it onto the floor from there.
      vec3 d = normalize(vWorld);
    #else
      vec3 d = normalize(vWorld - cameraPosition);
    #endif
    vec2 uv = toUv(d);
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x = fract(dx.x + 0.5) - 0.5; // no seam behind you
    dy.x = fract(dy.x + 0.5) - 0.5;

    // The lake moves: the reflection in the picture, shaken by slow ripples (less far out, where they average away).
    if (d.y < -0.0005) {
      float water = texture2D(uWater, uv).r;
      if (water > 0.02) {
        vec2 p = d.xz * (1.72 / -d.y);
        float r = length(p);
        float s = 1.0 / (0.5 + r * 0.02);
        float n = noise(p * vec2(1.1, 2.3) * s + vec2(uTime * 0.16, uTime * 0.31)) * 0.6 + noise(p * vec2(2.9, 5.1) * s - vec2(uTime * 0.23, uTime * 0.12)) * 0.4;
        float amp = 0.0042 * smoothstep(0.3, 1.0, water) * smoothstep(1.5, 9.0, r) / (1.0 + r * 0.004);
        vec2 to = uv + vec2(n * amp * 0.12, n * amp);
        if (texture2D(uWater, to).r > 0.5) uv = to;
      }
    }
    vec3 c = look(uv, dx, dy);

    #ifdef GROUND
      // Light from the display on the stones in front of it. How light a stone is: against its surroundings.
      vec3 e = vec3(0.0);
      for (int i = 0; i < ${STRIPS}; i++) {
        vec3 to = uStripPos[i] - vWorld;
        float q = dot(to, to);
        to /= sqrt(q);
        e += uStripLight[i] * max(to.y, 0.0) * max(-dot(to, uStripDir[i]), 0.0) / (q + 0.15);
      }
      float mean = dot(textureLod(uTo, uv, 6.0).rgb, vec3(0.333)) + 0.004;
      c += e * uGlow * clamp(c / mean, 0.0, 3.0);
    #endif

    // How much of the room it replaces (the Digital Crown): from a window ${120}° wide, soft-edged, to all round.
    float th = atan(d.x, -d.z) - uForward;
    th = abs(mod(th + PI, 2.0 * PI) - PI);
    float half_ = mix(PI / 3.0, 1.55 * PI, uImmersion);
    vec2 q = vec2(th / half_, asin(clamp(d.y, -1.0, 1.0)) / (half_ * mix(0.66, 1.0, uImmersion)));
    float edge = 1.0 - smoothstep(0.70, 1.0, length(q));
    float a = uAlpha * edge * smoothstep(0.0, 0.08, uImmersion);
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
    gl_FragColor.rgb += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0; // no bands in the evening sky
  }`;

/**
 * A lake among mountains, all round you, by day or at dusk: what the curved display stands in.
 * Pictures baked by tools/environment (nothing photographed); the water moves, the ground near you
 * is a floor with depth, and the display lights the stones under it.
 *
 * Immersion is Vision Pro's: from a soft-edged window in front of you out to everything. What it
 * doesn't cover stays black, which on the glasses is the real room.
 */
export class LakeEnvironment {
  readonly group = new Group();
  private readonly uniforms = {
    uFrom: { value: null as Texture | null },
    uTo: { value: null as Texture | null },
    uWater: { value: null as Texture | null },
    uMix: { value: 1 },
    uAlpha: { value: 0 },
    uImmersion: { value: 1 },
    uForward: { value: 0 },
    uTime: { value: 0 },
    uGlow: { value: GLOW },
    uStripPos: { value: Array.from({ length: STRIPS }, () => new Vector3()) },
    uStripDir: { value: Array.from({ length: STRIPS }, () => new Vector3(0, 0, 1)) },
    uStripLight: { value: Array.from({ length: STRIPS }, () => new Color(0, 0, 0)) },
  };
  private light: Light | null = null;
  private wanted: Light | null = null;
  private shown = false;
  private immersion = 1;
  private glowAt = 0;
  private glowFrom: unknown = null;
  private readonly sampler = makeCanvas(STRIPS, 2);
  private readonly m = new Matrix4();

  constructor(private readonly onError: (what: string) => void) {
    this.group.visible = false;
    const make = (side: Side, defines: Record<string, string>) =>
      new ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, side, defines, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
    const sky = new Mesh(new SphereGeometry(RADIUS, 48, 32), make(BackSide, {}));
    sky.renderOrder = -1.5; // over the see-through picture, under everything else
    sky.frustumCulled = false;
    const ground = new Mesh(new CircleGeometry(GROUND, 96), make(FrontSide, { GROUND: '' }));
    ground.rotation.x = -Math.PI / 2;
    // Not centred under you: a corner of its triangles exactly level with the eye (you, looking straight ahead) breaks some rasterizers.
    ground.position.set(0.37, FLOOR_Y, 0.53);
    ground.renderOrder = -1.4;
    this.group.add(sky, ground);
  }

  /** For glass in front of it, which shows it blurred. */
  get backdrop(): Backdrop {
    return this.uniforms;
  }

  /** The picture is there (at either light). */
  get ready(): boolean {
    return this.light !== null;
  }

  /** On screen, or still fading out. */
  get visible(): boolean {
    return this.group.visible;
  }

  setShown(on: boolean): void {
    this.shown = on;
    if (on) this.group.visible = true;
  }

  setImmersion(v: number): void {
    this.immersion = v;
  }

  /** Day or dusk; the first call loads the pictures, later ones cross-fade. */
  async setLight(light: Light): Promise<void> {
    if (light === this.wanted) return;
    this.wanted = light;
    try {
      const u = this.uniforms;
      u.uWater.value ??= await load('env/lake-water.png', false);
      const t = await load(`env/lake-${light}.jpg`, true);
      if (this.wanted !== light) return t.dispose(); // changed again meanwhile
      u.uFrom.value?.dispose();
      u.uFrom.value = u.uTo.value;
      u.uTo.value = t;
      u.uMix.value = this.light ? 0 : 1;
      this.light = light;
    } catch (err) {
      this.wanted = this.light;
      this.onError(String((err as Error).message ?? err));
    }
  }

  update(nowS: number, dt: number, screen: VirtualScreen | null): void {
    const u = this.uniforms;
    if (!this.group.visible) return;
    const to = this.shown && this.ready ? 1 : 0;
    u.uAlpha.value = MathUtils.clamp(u.uAlpha.value + Math.sign(to - u.uAlpha.value) * (dt / FADE_S), 0, 1);
    if (!this.shown && u.uAlpha.value <= 0) {
      this.group.visible = false;
      return;
    }
    u.uTime.value = nowS % 4096;
    // Turned like a dial: it follows, it doesn't jump.
    u.uImmersion.value += (this.immersion - u.uImmersion.value) * (1 - Math.exp(-dt * 9));
    if (u.uMix.value < 1) {
      u.uMix.value = Math.min(1, u.uMix.value + dt / FADE_S);
      if (u.uMix.value >= 1) {
        u.uFrom.value?.dispose(); // 180 MB of video memory
        u.uFrom.value = null;
      }
    }
    if (screen) this.lightFrom(screen, nowS);
  }

  /** The display's light: where its strips are, which way they face, and their average colours. */
  private lightFrom(screen: VirtualScreen, nowS: number): void {
    const { width, height } = screen.layout;
    const u = this.uniforms;
    screen.group.updateWorldMatrix(true, false);
    this.m.copy(screen.group.matrixWorld);
    for (let i = 0; i < STRIPS; i++) {
      const s = ((i + 0.5) / STRIPS - 0.5) * width;
      bend(s, 0, screen.radius, 0, u.uStripPos.value[i]).applyMatrix4(this.m);
      const a = Number.isFinite(screen.radius) ? s / screen.radius : 0;
      u.uStripDir.value[i].set(-Math.sin(a), 0, Math.cos(a)).transformDirection(this.m);
    }
    // As much as there is of it: it lights up as the display comes in.
    u.uGlow.value = GLOW * (screen.curved?.material.opacity ?? 1);
    const area = (width * height) / STRIPS;
    const tex = screen.content.material.map;
    const img = tex?.image as CanvasImageSource | null | undefined;
    // A video changes all the time; a canvas when its texture says so.
    const key = img instanceof HTMLVideoElement ? nowS : `${tex?.uuid}|${tex?.version}|${area.toFixed(3)}`;
    if (!img || key === this.glowFrom || nowS - this.glowAt < GLOW_EVERY_S) return;
    this.glowAt = nowS;
    this.glowFrom = key;
    const [c, g] = this.sampler;
    try {
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < STRIPS; i++) {
        const at = (k: number) => (px[i * 4 + k] + px[(i + STRIPS) * 4 + k]) / 510;
        u.uStripLight.value[i].setRGB(at(0), at(1), at(2), SRGBColorSpace).multiplyScalar(area);
      }
    } catch {
      /* the video has no frame yet */
    }
  }
}

async function load(path: string, colour: boolean): Promise<Texture> {
  const r = await fetch(new URL(path, document.baseURI));
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  // Decoded off the main thread, already the right way up for WebGL.
  const t = new Texture(await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none' }));
  t.flipY = false;
  t.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  t.wrapS = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = colour ? LinearMipmapLinearFilter : LinearFilter;
  t.generateMipmaps = colour;
  t.anisotropy = colour ? 8 : 1;
  t.needsUpdate = true;
  return t;
}
