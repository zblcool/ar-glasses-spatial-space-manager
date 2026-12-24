import {
  AdditiveBlending,
  Color,
  DoubleSide,
  type IUniform,
  MeshStandardMaterial,
  ShaderChunk,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
} from 'three';

/** How wide the window picture is (degrees), its shape, and where its horizon lies (from the top): tools/holoroom/exterior.py. */
export const VIEW_SPAN = (136 * Math.PI) / 180;
export const VIEW_ASPECT = 2560 / 8192;
export const VIEW_HORIZON = 0.52;

/** The hall's inside (room frame, m): reflections are projected onto it. */
export const HALL_MIN = new Vector3(-7.5, 0, -8.6);
export const HALL_MAX = new Vector3(7.5, 4.8, 4.6);

/** One line of room.json's materials (tools/holoroom/materials.py). */
export interface MaterialDef {
  tex?: string;
  tint?: [number, number, number];
  rough?: number;
  metal?: number;
  normal?: number;
  kind?: 'glass' | 'water';
  light?: [number, number, number];
  power?: number;
  group?: 'lamps' | 'holo';
}

export type Atlas = 'shell' | 'detail';

/** What every material of the room reads: the light groups' strengths, the reflections, the time. */
export interface RoomUniforms {
  /** Sky, lamps, projection: how much of each baked light. */
  uMixSky: IUniform<Vector3>;
  uMixLamps: IUniform<Vector3>;
  uMixHolo: IUniform<Vector3>;
  uProbe: IUniform<Vector3>;
  /** Light (as a white wall would look) at which reflections show in full; darker corners hide theirs. */
  uSpecRef: IUniform<number>;
  uTime: IUniform<number>;
  tView: IUniform<Texture | null>;
  uViewGain: IUniform<number>;
  [k: string]: IUniform;
}

export interface LightMaps {
  /** The sky's (it changes with the time of day). */
  sky: IUniform<Texture>;
  lamps: IUniform<Texture>;
  holo: IUniform<Texture>;
  /** What a full texel of each stands for. */
  range: IUniform<Vector3>;
}

/** The picture out of the window, by direction (room frame); beyond its sides mirrored, above it the sky carried on. */
export const VIEW_GLSL = /* glsl */ `
uniform sampler2D tView;
uniform float uViewGain;
vec3 windowView(vec3 d, float soft) {
  float el = asin(clamp(d.y, -1.0, 1.0));
  float yaw = atan(d.x, -d.z);
  float m = mod(yaw / ${VIEW_SPAN.toFixed(6)} + 0.5, 2.0);
  m = m > 1.0 ? 2.0 - m : m;
  float v = ${VIEW_HORIZON.toFixed(4)} - el / ${(VIEW_SPAN * VIEW_ASPECT).toFixed(6)};
  float lod = max(log2(max(fwidth(el), 1e-6) * ${(2560 / (VIEW_SPAN * VIEW_ASPECT)).toFixed(1)}), soft);
  vec3 c = textureLod(tView, vec2(clamp(m, 0.001, 0.999), clamp(v, 0.003, 0.997)), lod).rgb;
  // Over the picture's top: its last row, blurred along and deepening towards the zenith.
  float over = clamp(-v * 1.2, 0.0, 1.0);
  if (v < 0.03) c = mix(c, textureLod(tView, vec2(clamp(m, 0.02, 0.98), 0.02), 7.0).rgb, 1.0 - smoothstep(-0.02, 0.03, v));
  c *= mix(1.0, 0.55, over);
  return c * uViewGain;
}
`;

const BAKED_PARS = /* glsl */ `
uniform sampler2D tLightSky;
uniform sampler2D tLightLamps;
uniform sampler2D tLightHolo;
uniform vec3 uRange;
varying vec2 vLightUv;
vec3 cube(vec3 v) { return v * v * v; }
`;

const COMMON_PARS = /* glsl */ `
uniform vec3 uMixSky;
uniform vec3 uMixLamps;
uniform vec3 uMixHolo;
uniform vec3 uProbe;
uniform float uSpecRef;
varying vec3 vRoom;
const vec3 HALL_MIN = vec3(${HALL_MIN.toArray().map((v) => v.toFixed(2))});
const vec3 HALL_MAX = vec3(${HALL_MAX.toArray().map((v) => v.toFixed(2))});
/** Where a reflected ray meets the hall's walls, seen from where the reflections were taken. */
vec3 hallProject(vec3 r) {
  vec3 a = (HALL_MAX - vRoom) / r;
  vec3 b = (HALL_MIN - vRoom) / r;
  vec3 m = max(a, b);
  float t = max(min(min(m.x, m.y), m.z), 0.0);
  return normalize(vRoom + r * t - uProbe);
}
`;

const LIGHTS = /* glsl */ `
{
  vec3 lit = cube(texture2D(tLightSky, vLightUv).rgb) * uRange.x * uMixSky
    + cube(texture2D(tLightLamps, vLightUv).rgb) * uRange.y * uMixLamps
    + dot(cube(texture2D(tLightHolo, vLightUv).rgb), vec3(0.25, 0.55, 0.20)) * uRange.z * uMixHolo;
  float cavity = 1.0;
  #ifdef USE_ROUGHNESSMAP
    cavity = texture2D(roughnessMap, vRoughnessMapUv).r;
  #endif
  #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
    #ifdef USE_NORMALMAP
      // The baked light falls on the plain surface: its grain is lit by how the room's light turns with it.
      vec3 grainLit = getIBLIrradiance(geometryNormal);
      vec3 flatLit = getIBLIrradiance(nonPerturbedNormal);
      lit *= clamp((dot(grainLit, vec3(0.33)) + 0.02) / (dot(flatLit, vec3(0.33)) + 0.02), 0.45, 1.9);
    #endif
    float here = dot(lit, vec3(0.25, 0.55, 0.20));
    float seen = clamp(sqrt(here / uSpecRef), 0.06, 1.0);
    radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * seen * mix(1.0, cavity, 0.7);
  #endif
  irradiance += lit * PI * cavity;
}
`;

/** three's own reflection lookup, with the ray carried to the hall's walls first. */
function projected(shader: string): string {
  return shader.replace('#include <envmap_physical_pars_fragment>', () =>
    ENVMAP.replace('textureCubeUV( envMap, envMapRotation * reflectVec, roughness )', 'textureCubeUV( envMap, envMapRotation * hallProject( reflectVec ), roughness )'),
  );
}

const ENVMAP = ShaderChunk.envmap_physical_pars_fragment;

/** A surface whose light was baked (tools/holoroom/bake.py), mixed here from its groups. */
export function bakedMaterial(name: string, def: MaterialDef, tex: Record<string, Texture>, maps: LightMaps, u: RoomUniforms, env: Texture): MeshStandardMaterial {
  const mat = surface(name, def, tex, env);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, {
      tLightSky: maps.sky,
      tLightLamps: maps.lamps,
      tLightHolo: maps.holo,
      uRange: maps.range,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 uv1;\nvarying vec2 vLightUv;\nvarying vec3 vRoom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLightUv = uv1;\nvRoom = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = projected(sh.fragmentShader)
      .replace('#include <common>', `#include <common>\n${COMMON_PARS}${BAKED_PARS}`)
      .replace('#include <lights_fragment_maps>', LIGHTS);
  };
  mat.customProgramCacheKey = () => 'holo-room-baked';
  return mat;
}

/** A small thing without a light map (leaves, twigs, the grille): lit by the reflections' picture of the room. */
export function plainMaterial(name: string, def: MaterialDef, tex: Record<string, Texture>, u: RoomUniforms, env: Texture): MeshStandardMaterial {
  const mat = surface(name, def, tex, env);
  mat.envMapIntensity = name === 'leaf' ? 1.5 : 1;
  if (name === 'leaf') mat.side = DoubleSide;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = projected(sh.fragmentShader).replace('#include <common>', `#include <common>\n${COMMON_PARS}`);
  };
  mat.customProgramCacheKey = () => 'holo-room-plain';
  return mat;
}

function surface(name: string, def: MaterialDef, tex: Record<string, Texture>, env: Texture): MeshStandardMaterial {
  const t = def.tex;
  const mat = new MeshStandardMaterial({
    color: new Color().setRGB(...(def.tint ?? [1, 1, 1])),
    roughness: def.rough ?? 1,
    metalness: def.metal ?? 0,
    envMap: env,
  });
  mat.name = name;
  if (t) {
    mat.map = tex[`${t}_albedo`];
    mat.roughnessMap = tex[`${t}_orm`];
    mat.normalMap = tex[`${t}_normal`];
    const n = def.normal ?? 1;
    // glTF texture coordinates run down: the green channel turns with them.
    mat.normalScale = new Vector2(n, -n);
  }
  return mat;
}

/** A light one can see: its glow scaled with its group. `cap` keeps thin strips from burning out. */
export function lightMaterial(def: MaterialDef, group: IUniform<Vector3>, cap: number): ShaderMaterial {
  const p = Math.min(def.power ?? 1, cap);
  return new ShaderMaterial({
    uniforms: { uGlow: { value: new Color().setRGB(...def.light!).multiplyScalar(p) }, uGroup: group },
    side: DoubleSide,
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uGlow; uniform vec3 uGroup; void main() { gl_FragColor = vec4(uGlow * max(uGroup, vec3(0.0)), 1.0); }',
  });
}

/** A lamp's shade: brightest where one looks into it, softer at its rim. */
export function shadeMaterial(def: MaterialDef, group: IUniform<Vector3>, cap: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uGlow: { value: new Color().setRGB(...def.light!).multiplyScalar(Math.min(def.power ?? 1, cap)) }, uGroup: group },
    side: DoubleSide,
    vertexShader: 'varying float vF; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vF = abs(dot(normalize(normalMatrix * normal), normalize(-v.xyz))); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'uniform vec3 uGlow; uniform vec3 uGroup; varying float vF; void main() { gl_FragColor = vec4(uGlow * uGroup * mix(0.42, 1.0, pow(vF, 0.8)), 1.0); }',
  });
}

/** The window panes: nothing but what they reflect, over what is behind them. */
export function glassMaterial(u: RoomUniforms, env: Texture): MeshStandardMaterial {
  const mat = plainMaterial('glass', { tint: [0, 0, 0], rough: 0.02 }, {}, u, env);
  mat.transparent = true;
  mat.blending = AdditiveBlending;
  mat.depthWrite = false;
  mat.side = DoubleSide;
  mat.envMapIntensity = 0.55;
  return mat;
}

/** The pool on the terrace: the valley upside down, stirred by a light air. */
export function waterMaterial(u: RoomUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { tView: u.tView, uViewGain: u.uViewGain, uTime: u.uTime, uMixLamps: u.uMixLamps },
    vertexShader: 'varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
    fragmentShader: /* glsl */ `
varying vec3 vP;
uniform float uTime;
uniform vec3 uMixLamps;
${VIEW_GLSL}
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453) * 2.0 - 1.0; }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p), w = f * f * (3.0 - 2.0 * f);
  return mix(mix(dot(h2(i), f), dot(h2(i + vec2(1, 0)), f - vec2(1, 0)), w.x), mix(dot(h2(i + vec2(0, 1)), f - vec2(0, 1)), dot(h2(i + 1.0), f - 1.0), w.x), w.y); }
float swell(vec2 p) { return gn(p * vec2(1.1, 2.3) + uTime * vec2(0.10, 0.16)) * 0.6 + gn(p * vec2(3.1, 5.7) - uTime * vec2(0.17, 0.11)) * 0.25 + gn(p * vec2(8.3, 14.0) + uTime * vec2(0.3, -0.2)) * 0.08; }
void main() {
  vec3 v = normalize(vP - cameraPosition);
  float dist = length(vP - cameraPosition);
  vec2 e = vec2(0.02 + dist * 0.002, 0.0);
  float h = swell(vP.xz);
  vec2 g = vec2(swell(vP.xz + e.xy) - h, swell(vP.xz + e.yx) - h) / e.x;
  vec3 n = normalize(vec3(-g.x * 0.012, 1.0, -g.y * 0.012));
  vec3 r = reflect(v, n);
  r.y = abs(r.y);
  float f = 0.02 + 0.98 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 5.0);
  vec3 deep = vec3(0.006, 0.010, 0.013) * uViewGain;
  vec3 c = mix(deep, windowView(normalize(r), 2.0), f);
  gl_FragColor = vec4(c, 1.0);
}`,
  });
}

/** The sky, the mountains and the valley: at infinity, behind everything. */
export function viewMaterial(u: RoomUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { tView: u.tView, uViewGain: u.uViewGain },
    depthWrite: false,
    side: DoubleSide,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD;\n${VIEW_GLSL}\nvoid main() { gl_FragColor = vec4(windowView(normalize(vD), 0.0), 1.0); }`,
  });
}

/** The gas flames over their bed: a few curtains of noise, turned to the room. */
export function flameMaterial(u: RoomUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: u.uTime, uMixLamps: u.uMixLamps },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: 'varying vec2 vUv; varying float vL; void main() { vUv = uv; vL = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
varying vec2 vUv;
varying float vL;
uniform float uTime;
uniform vec3 uMixLamps;
float h1(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.0), f.x), f.y); }
float fbm(vec2 p) { return vn(p) * 0.55 + vn(p * 2.1 + 7.0) * 0.28 + vn(p * 4.3 + 3.0) * 0.17; }
void main() {
  float x = vUv.x * 13.0 + vL * 31.0;
  float y = vUv.y;
  float t = uTime + vL * 9.0;
  float sway = (fbm(vec2(x * 0.6, y * 1.6 - t * 1.3)) - 0.5) * 0.9 * y;
  float tongue = fbm(vec2(x + sway, t * 0.9)) * 0.75 + fbm(vec2(x * 2.3 + sway * 2.0, y * 1.2 - t * 2.2)) * 0.5;
  float reach = tongue * 1.05 - 0.13;
  float body = smoothstep(0.0, 0.16, reach - y);
  float ends = smoothstep(0.0, 0.03, vUv.x) * (1.0 - smoothstep(0.97, 1.0, vUv.x));
  float k = body * ends * (1.0 - 0.55 * y);
  vec3 c = mix(vec3(1.0, 0.24, 0.035), vec3(1.0, 0.62, 0.20), smoothstep(0.05, 0.5, reach - y));
  c = mix(vec3(0.10, 0.22, 0.9) * 0.35, c, smoothstep(0.0, 0.14, y));
  gl_FragColor = vec4(c * k * 2.6 * uMixLamps.x, 1.0);
}`,
  });
}
