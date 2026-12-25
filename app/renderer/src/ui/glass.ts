import { Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three';

/** What stands behind the glass: the environment's pictures, shared with it so that they fade together. */
export interface Backdrop {
  uFrom: IUniform<Texture | null>;
  uTo: IUniform<Texture | null>;
  uMix: IUniform<number>;
  uAlpha: IUniform<number>;
}

/** The curved display, for glass that floats in front of it: a small copy of its picture (PictureBlur), and where it is. */
export interface DisplayBehind {
  uPicture: IUniform<Texture | null>;
  /** World to the display's own axes. */
  uDisplay: IUniform<Matrix4>;
  /** Width along the curve, height, radius (m). */
  uDisplayShape: IUniform<Vector3>;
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
  uniform sampler2D uFrom, uTo, uInk, uPicture;
  uniform float uMix, uAlpha, uLift, uRadius, uPlate, uOpacity, uSpread, uRim;
  uniform vec2 uPane, uShape;
  uniform vec3 uBadge, uDisplayShape;
  uniform vec4 uTone;
  uniform mat4 uDisplay;
  varying vec2 vUv;
  varying vec3 vWorld;
  const float PI = 3.141592653589793;

  vec3 scenery(vec3 d) {
    if (uAlpha <= 0.0) return vec3(0.10, 0.105, 0.115);
    vec2 uv = vec2(0.5 + atan(d.x, -d.z) / (2.0 * PI), 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI);
    float lod = max(0.0, log2(float(textureSize(uTo, 0).x) / 512.0)); // 0.7° a texel
    vec3 a = textureLod(uTo, uv, lod).rgb;
    if (uMix < 1.0) a = mix(textureLod(uFrom, uv, lod).rgb, a, uMix);
    return mix(vec3(0.10, 0.105, 0.115), a, uAlpha);
  }

  /** What a line of sight meets behind the glass: the display's picture, or past its edges the scenery. */
  vec3 at(vec3 d) {
    #ifdef OVER_DISPLAY
      vec3 o = (uDisplay * vec4(cameraPosition, 1.0)).xyz;
      vec3 v = mat3(uDisplay) * d;
      o.z -= uDisplayShape.z; // from the curve's axis
      float a = dot(v.xz, v.xz), b = dot(o.xz, v.xz), c = dot(o.xz, o.xz) - uDisplayShape.z * uDisplayShape.z;
      float q = b * b - a * c;
      if (q > 0.0) {
        vec3 p = o + v * ((-b + sqrt(q)) / a);
        vec2 uv = vec2(atan(p.x, -p.z) * uDisplayShape.z, p.y) / uDisplayShape.xy + 0.5;
        // Softly over its edges, so that no line of sight crossing them leaves a step.
        vec2 in_ = (0.5 - abs(uv - 0.5)) * uDisplayShape.xy / uDisplayShape.y;
        float over = smoothstep(-0.012, 0.012, min(in_.x, in_.y));
        if (over > 0.0) {
          vec3 picture = textureLod(uPicture, uv, 3.0).rgb;
          return over >= 1.0 ? picture : mix(scenery(d), picture, over);
        }
      }
    #endif
    return scenery(d);
  }

  void main() {
    // The pane, in points: distance to its edge (inside negative).
    vec2 p = (vUv - 0.5) * uPane;
    vec2 q = abs(p) - (uShape * 0.5 - uRadius);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
    float w = max(fwidth(d), 1e-4);
    float cover = clamp(0.5 - d / w, 0.0, 1.0);
    if (cover <= 0.0) discard;

    // Frosted: what is behind, blurred, its brightness drawn in so that white lettering reads on it.
    vec3 f = normalize(vWorld - cameraPosition);
    vec3 x = normalize(cross(f, vec3(0.0, 1.0, 0.0)));
    vec3 y = cross(x, f);
    vec3 sum = at(f) * 0.10;
    float total = 0.10;
    for (int i = 0; i < TAPS; i++) {
      float a = float(i) * 2.39996;
      float s = sqrt((float(i) + 0.5) / float(TAPS));
      float k = exp(-2.0 * s * s) * 0.10;
      sum += at(normalize(f + (x * cos(a) + y * sin(a)) * s * uSpread)) * k;
      total += k;
    }
    vec3 back = sum / total;
    float l = dot(back, vec3(0.2126, 0.7152, 0.0722));
    back = mix(vec3(l), back, 0.7);
    float to = clamp(l * uTone.x + uTone.y, uTone.z, uTone.w);
    vec3 c = back * (to / max(l, 1e-3)) + uLift * 0.07;

    // Lit along the rim, most from above.
    float rim = smoothstep(-1.9, -0.7, d);
    float up = p.y / (uShape.y * 0.5);
    c += rim * uRim * (0.26 * smoothstep(0.1, 1.0, up) + 0.10 * smoothstep(0.2, 1.0, -up) + 0.05);

    // Pressed open it is a white plate. The badge is a blue disc (x, y, radius in points).
    c = mix(c, vec3(0.96), uPlate);
    if (uBadge.z > 0.0) {
      float r = length(p - uBadge.xy) - uBadge.z;
      c = mix(c, vec3(0.022, 0.215, 0.92), clamp(0.5 - r / w, 0.0, 1.0));
    }
    // The lettering: green white ink, blue dark ink; red a highlight behind it.
    vec3 ink = texture2D(uInk, vUv).rgb;
    c = mix(c, vec3(1.0), ink.r);
    c = mix(c, vec3(1.0), ink.g * 0.96);
    c = mix(c, vec3(0.055, 0.055, 0.06), ink.b);
    gl_FragColor = vec4(c, cover * uOpacity);
    #include <colorspace_fragment>
  }`;

export type GlassMesh = Mesh<PlaneGeometry, ShaderMaterial>;

/**
 * A pane of visionOS-like glass, cut and lit in the shader, with lettering from `ink` (channels as in
 * the shader). `uPane`: the mesh's size, `uShape` and `uRadius`: the pane's and its corners', in points.
 */
export function glassMesh(plane: PlaneGeometry, ink: Texture, overDisplay = false): GlassMesh {
  const m = new ShaderMaterial({
    uniforms: {
      uFrom: { value: null },
      uTo: { value: null },
      uMix: { value: 1 },
      uAlpha: { value: 0 },
      uInk: { value: ink },
      uLift: { value: 0 },
      uPlate: { value: 0 },
      uOpacity: { value: 1 },
      uRim: { value: overDisplay ? 0.4 : 0.8 },
      uBadge: { value: new Vector3(0, 0, 0) },
      uPane: { value: new Vector2(1, 1) },
      uShape: { value: new Vector2(1, 1) },
      uRadius: { value: 1 },
      /** How far round each point the frosting reaches (radians, near enough). */
      uSpread: { value: overDisplay ? 0.034 : 0.05 },
      /** Brightness: behind × x + y, kept within z … w. In front of a bright window it may go brighter than against the sky. */
      uTone: { value: overDisplay ? new Vector4(0.5, 0.055, 0.06, 0.5) : new Vector4(0.42, 0.06, 0.045, 0.25) },
      uPicture: { value: null },
      uDisplay: { value: new Matrix4() },
      uDisplayShape: { value: new Vector3(1, 1, 1) },
    },
    defines: overDisplay ? { OVER_DISPLAY: '', TAPS: 36 } : { TAPS: 16 },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  return new Mesh(plane, m);
}

export function setBackdrop(mesh: GlassMesh, b: Backdrop | DisplayBehind): void {
  for (const k of Object.keys(mesh.material.uniforms)) if (k in b) mesh.material.uniforms[k] = b[k as keyof typeof b];
}
