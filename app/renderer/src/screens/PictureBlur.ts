import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector4, WebGLRenderTarget, type IUniform, type Texture, type WebGLRenderer } from 'three';

/** Rows of the small copy; its columns follow the picture's shape, so that a texel is square on the display. */
const ROWS = 256;

/** How soft the copy already is at its largest, as a share of the display's height (standard deviation). */
export const SOFTEST_SHARP = 0.64 / ROWS;

/**
 * GLSL: `soft(tex, uv, sigma)`, a picture from PictureBlur blurred by `sigma` display heights. A cubic
 * B-spline over the two nearest mip levels: as smooth as a true Gaussian blur, for eight texture reads.
 */
export const SOFT_GLSL = /* glsl */ `
  vec4 softLevel(sampler2D t, vec2 uv, float level) {
    vec2 size = vec2(textureSize(t, int(level)));
    vec2 p = uv * size - 0.5;
    vec2 f = fract(p);
    p -= f;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 a = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
    vec2 b = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
    vec2 d = f3 / 6.0;
    vec2 g0 = a + b, g1 = 1.0 - g0;
    vec2 h0 = (p - 0.5 + b / g0) / size, h1 = (p + 1.5 + d / g1) / size;
    return g0.y * (g0.x * textureLod(t, vec2(h0.x, h0.y), level) + g1.x * textureLod(t, vec2(h1.x, h0.y), level))
         + g1.y * (g0.x * textureLod(t, vec2(h0.x, h1.y), level) + g1.x * textureLod(t, vec2(h1.x, h1.y), level));
  }
  vec4 soft(sampler2D t, vec2 uv, float sigma) {
    float lod = clamp(log2(max(sigma, 1e-5) * ${(1 / SOFTEST_SHARP).toFixed(3)}), 0.0, 6.0);
    float low = floor(lod);
    return mix(softLevel(t, uv, low), softLevel(t, uv, low + 1.0), lod - low);
  }`;

/**
 * Small copies of the display's picture with mip levels, to blur it from: `now` is what it shows at the
 * moment, `held` what it showed when a change of shape began. Made only when asked for (a change of
 * shape, an open menu), since each copy redraws the picture.
 */
export class PictureBlur {
  readonly now: IUniform<Texture>;
  readonly held: IUniform<Texture>;
  private readonly targets: Record<'now' | 'held', WebGLRenderTarget>;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  private readonly material: ShaderMaterial;

  constructor(private readonly renderer: WebGLRenderer) {
    const target = () =>
      new WebGLRenderTarget(ROWS, ROWS, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.targets = { now: target(), held: target() };
    this.now = { value: this.targets.now.texture };
    this.held = { value: this.targets.held.texture };
    this.material = new ShaderMaterial({
      uniforms: { uMap: { value: null }, uPart: { value: new Vector4(1, 1, 0, 0) }, uDecode: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform vec4 uPart;
        varying vec2 vUv;
        void main() {
          vUv = uv * uPart.xy + uPart.zw;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uDecode;
        varying vec2 vUv;
        void main() {
          // Sixteen reads across the texel: a video has no mip levels to average it by.
          vec2 dx = dFdx(vUv), dy = dFdy(vUv);
          vec3 c = vec3(0.0);
          for (int i = 0; i < 16; i++) {
            vec3 s = texture2D(uMap, vUv + dx * ((float(i % 4) + 0.5) / 4.0 - 0.5) + dy * ((float(i / 4) + 0.5) / 4.0 - 0.5)).rgb;
            c += uDecode > 0.5 ? mix(pow(s * 0.9478672986 + 0.0521327014, vec3(2.4)), s * 0.0773993808, vec3(lessThanEqual(s, vec3(0.04045)))) : s;
          }
          gl_FragColor = vec4(c / 16.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const quad = new Mesh(new PlaneGeometry(1, 1), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Copy the part of `map` that the display shows (its repeat and offset), `aspect` wide. */
  grab(which: 'now' | 'held', map: Texture | null, aspect: number): void {
    if (!map) return;
    const t = this.targets[which];
    t.setSize(Math.max(64, Math.round((ROWS * aspect) / 64) * 64), ROWS);
    const u = this.material.uniforms;
    u.uMap.value = map;
    u.uPart.value.set(map.repeat.x, map.repeat.y, map.offset.x, map.offset.y);
    // three.js uploads videos as they are and decodes them in its own materials.
    u.uDecode.value = (map as { isVideoTexture?: boolean }).isVideoTexture ? 1 : 0;
    const { renderer } = this;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(t);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    u.uMap.value = null;
  }
}
