import { Mesh, PlaneGeometry, ShaderMaterial, Vector2, type IUniform, type Texture } from 'three';

/** What stands behind the glass: the environment's pictures, shared with it so that they fade together. */
export interface Backdrop {
  uFrom: IUniform<Texture | null>;
  uTo: IUniform<Texture | null>;
  uMix: IUniform<number>;
  uAlpha: IUniform<number>;
}

const VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */ `
  uniform sampler2D uFrom, uTo, uInk;
  uniform float uMix, uAlpha, uLift;
  uniform vec2 uPane, uShape;
  varying vec2 vUv;
  varying vec3 vWorld;
  const float PI = 3.141592653589793;

  vec3 at(vec3 d) {
    vec2 uv = vec2(0.5 + atan(d.x, -d.z) / (2.0 * PI), 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI);
    float lod = max(0.0, log2(float(textureSize(uTo, 0).x) / 512.0)); // 0.7° a texel
    vec3 a = textureLod(uTo, uv, lod).rgb;
    return uMix >= 1.0 ? a : mix(textureLod(uFrom, uv, lod).rgb, a, uMix);
  }

  void main() {
    // The capsule, in points: distance to its edge (inside negative).
    vec2 p = (vUv - 0.5) * uPane;
    float r = min(uShape.x, uShape.y) * 0.5;
    vec2 q = abs(p) - (uShape * 0.5 - r);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    float w = max(fwidth(d), 1e-4);
    float cover = clamp(0.5 - d / w, 0.0, 1.0);
    if (cover <= 0.0) discard;

    // Frosted: the scenery behind, blurred, its brightness drawn in towards a middle grey so that white
    // lettering reads on snow and on night sky alike.
    vec3 back = vec3(0.10, 0.105, 0.115);
    if (uAlpha > 0.0) {
      vec3 f = normalize(vWorld - cameraPosition);
      vec3 x = normalize(cross(f, vec3(0.0, 1.0, 0.0)));
      vec3 y = cross(x, f);
      vec3 sum = at(f) * 0.16;
      float total = 0.16;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 2.39996;
        float s = sqrt((float(i) + 0.5) / 12.0);
        float k = exp(-2.0 * s * s) * 0.12;
        sum += at(normalize(f + (x * cos(a) + y * sin(a)) * s * 0.055)) * k;
        total += k;
      }
      back = mix(back, sum / total, uAlpha);
    }
    float l = dot(back, vec3(0.2126, 0.7152, 0.0722));
    back = mix(vec3(l), back, 0.75);
    float to = clamp(mix(l, 0.12, 0.62), 0.045, 0.21);
    vec3 c = back * (to / max(l, 1e-3)) + vec3(0.022) + uLift * 0.07;

    // Lit from above along the rim, and fainter from below.
    float rim = smoothstep(-2.6, -0.6, d);
    float up = p.y / (uShape.y * 0.5);
    c += rim * (0.42 * smoothstep(0.1, 1.0, up) + 0.16 * smoothstep(0.2, 1.0, -up) + 0.03);

    // The lettering: red a white plate, green white ink, blue dark ink on a plate.
    vec3 ink = texture2D(uInk, vUv).rgb;
    c = mix(c, vec3(0.93), ink.r);
    c = mix(c, vec3(1.0), ink.g * 0.96);
    c = mix(c, vec3(0.012, 0.013, 0.016), ink.b);
    gl_FragColor = vec4(c, cover * 0.97);
    #include <colorspace_fragment>
  }`;

export type GlassMesh = Mesh<PlaneGeometry, ShaderMaterial>;

/**
 * A capsule of visionOS-like glass, cut and lit in the shader, with lettering from `ink` (channels as in
 * the shader). `uPane`: the mesh's size, `uShape`: the capsule's, both in points.
 */
export function glassMesh(plane: PlaneGeometry, ink: Texture): GlassMesh {
  const m = new ShaderMaterial({
    uniforms: {
      uFrom: { value: null },
      uTo: { value: null },
      uMix: { value: 1 },
      uAlpha: { value: 0 },
      uInk: { value: ink },
      uLift: { value: 0 },
      uPane: { value: new Vector2(1, 1) },
      uShape: { value: new Vector2(1, 1) },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  return new Mesh(plane, m);
}

export function setBackdrop(mesh: GlassMesh, b: Backdrop): void {
  Object.assign(mesh.material.uniforms, { uFrom: b.uFrom, uTo: b.uTo, uMix: b.uMix, uAlpha: b.uAlpha });
}
