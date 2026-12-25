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
  type Vector4,
} from 'three';
import { type ScreenLight, SCREENS_GLSL } from './screenLight';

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
  kind?: 'glass' | 'water' | 'leaf';
  light?: [number, number, number];
  power?: number;
  group?: 'lamps' | 'fire' | 'holo';
}

export type Atlas = 'shell' | 'detail';

/** What every material of the room reads: the light groups' strengths, the reflections, the time. */
export interface RoomUniforms extends ScreenLight {
  /** Sky, lamps, projection: how much of each baked light. */
  uMixSky: IUniform<Vector3>;
  uMixLamps: IUniform<Vector3>;
  uMixHolo: IUniform<Vector3>;
  uMixFire: IUniform<Vector3>;
  /** How high the fire burns just now, in three parts along its bed (1 = as baked). */
  uFlicker: IUniform<Vector3>;
  uProbe: IUniform<Vector3>;
  /** Light (as a white wall would look) at which reflections show in full; darker corners hide theirs. */
  uSpecRef: IUniform<number>;
  uTime: IUniform<number>;
  tView: IUniform<Texture | null>;
  uViewGain: IUniform<number>;
  /** 1 when the valley's lamps are lit. */
  uNight: IUniform<number>;
  [k: string]: IUniform;
}

export interface LightMaps {
  /** The sky's (it changes with the time of day). */
  sky: IUniform<Texture>;
  lamps: IUniform<Texture>;
  /** The projection's (red) and the fire's (green): each of one colour, so how much of it is all there is to know. */
  glow: IUniform<Texture>;
  /** What a full texel of each stands for: sky, lamps, projection, fire. */
  range: IUniform<Vector4>;
}

/** The picture out of the window, by direction (room frame). Beyond its sides it runs back over itself, but wider and with lower
 *  hills, so nobody sees a mirror; above it the sky is carried on, below it the meadow. */
export const VIEW_GLSL = /* glsl */ `
uniform sampler2D tView;
uniform float uViewGain;
vec3 windowView(vec3 d, float soft) {
  float el = asin(clamp(d.y, -1.0, 1.0));
  float yaw = atan(d.x, -d.z);
  float x = yaw / ${VIEW_SPAN.toFixed(6)} + 0.5;
  float past = max(-x, x - 1.0);
  float m = past > 0.0 ? (x < 0.0 ? past * 0.64 : 1.0 - past * 0.64) : x;
  float v = ${VIEW_HORIZON.toFixed(4)} - el * (el > 0.0 ? 1.0 + 0.42 * smoothstep(0.0, 0.22, past) : 1.0) / ${(VIEW_SPAN * VIEW_ASPECT).toFixed(6)};
  float under = v - 0.985;
  if (under > 0.0) v = 0.985 - 0.16 * (1.0 - abs(1.0 - mod(under / 0.16, 2.0)));
  float lod = max(log2(max(fwidth(el), 1e-6) * ${(2560 / (VIEW_SPAN * VIEW_ASPECT)).toFixed(1)}), soft);
  vec3 c = textureLod(tView, vec2(clamp(m, 0.001, 0.999), clamp(v, 0.003, 0.997)), lod).rgb;
  // Over the picture's top: its last row, blurred along and deepening towards the zenith.
  float over = clamp(-v * 1.2, 0.0, 1.0);
  if (v < 0.03) c = mix(c, textureLod(tView, vec2(clamp(m, 0.02, 0.98), 0.02), 7.0).rgb, 1.0 - smoothstep(-0.02, 0.03, v));
  c *= mix(1.0, 0.55, over) * (1.0 - 0.45 * smoothstep(0.0, 0.5, under));
  return c * uViewGain;
}
`;

const BAKED_PARS = /* glsl */ `
uniform sampler2D tLightSky;
uniform sampler2D tLightLamps;
uniform sampler2D tLightGlow;
uniform vec4 uRange;
// (At a triangle's edge the picture's samples lie partly outside it: not "centroid", light from elsewhere on the map gets in.)
centroid varying vec2 vLightUv;
vec3 cube(vec3 v) { return v * v * v; }
/** The fire's light flickers with the part of the fire that is near; far off the parts even out. */
float flicker(vec3 p) {
  vec3 d = vec3(p.z) - vec3(0.15, -0.6, -1.35);
  vec3 w = 1.0 / (d * d + (7.6 - p.x) * (7.6 - p.x) + 0.12);
  return dot(uFlicker, w) / (w.x + w.y + w.z);
}
`;

const COMMON_PARS = /* glsl */ `
uniform vec3 uMixSky;
uniform vec3 uMixLamps;
uniform vec3 uMixHolo;
uniform vec3 uMixFire;
uniform vec3 uFlicker;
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
  vec2 glow = texture2D(tLightGlow, vLightUv).rg;
  glow *= glow * glow * uRange.zw;
  vec3 lit = cube(texture2D(tLightSky, vLightUv).rgb) * uRange.x * uMixSky
    + cube(texture2D(tLightLamps, vLightUv).rgb) * uRange.y * uMixLamps
    + glow.x * uMixHolo + glow.y * flicker(vRoom) * uMixFire;
  float cavity = 1.0;
  #ifdef USE_ROUGHNESSMAP
    cavity = texture2D(roughnessMap, vRoughnessMapUv).r;
  #endif
  vec3 mirrored = vec3(0.0);
  #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
    #ifdef USE_NORMALMAP
      // The baked light falls on the plain surface: its grain is lit by how the room's light turns with it.
      vec3 grainLit = getIBLIrradiance(geometryNormal);
      vec3 flatLit = getIBLIrradiance(nonPerturbedNormal);
      lit *= clamp((dot(grainLit, vec3(0.33)) + 0.02) / (dot(flatLit, vec3(0.33)) + 0.02), 0.45, 1.9);
    #endif
    float here = dot(lit, vec3(0.25, 0.55, 0.20));
    float seen = clamp(sqrt(here / uSpecRef), 0.06, 1.0);
    mirrored = getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * seen * mix(1.0, cavity, 0.7);
  #endif
  if (uScreens > 0) {
    vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
    screensOn(vRoom, n, reflect(normalize(vRoom - cameraPosition), n), material.roughness, lit, mirrored);
  }
  radiance += mirrored;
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
      tLightGlow: maps.glow,
      uRange: maps.range,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 uv1;\ncentroid varying vec2 vLightUv;\nvarying vec3 vRoom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLightUv = uv1;\nvRoom = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = projected(sh.fragmentShader)
      .replace('#include <common>', `#include <common>\n${COMMON_PARS}${BAKED_PARS}${SCREENS_GLSL}`)
      .replace('#include <lights_fragment_maps>', LIGHTS);
  };
  mat.customProgramCacheKey = () => 'holo-room-baked';
  return mat;
}

/** A small thing without a light map (the grille, the inlay): lit by the reflections' picture of the room. */
export function plainMaterial(name: string, def: MaterialDef, tex: Record<string, Texture>, u: RoomUniforms, env: Texture): MeshStandardMaterial {
  const mat = surface(name, def, tex, env);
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

/** What each sort of leaf does with its own colour: `tint`, `open` and its texture coordinates are at hand. */
const LEAF_LOOK: Record<string, string> = {
  // Olive: grey-green, silver underneath.
  leaf: `c *= mix(vec3(0.70, 0.78, 0.62), vec3(1.28, 1.20, 1.05), tint);
    if (!gl_FrontFacing) c = mix(c, vec3(0.27, 0.29, 0.23), 0.65);`,
  // Fig: a pale midrib and side veins, light between them.
  leaf_big: `float a = abs(vLeaf.x - 0.5) * 2.0;
    float rib = 1.0 - smoothstep(0.02, 0.07 + fwidth(a), a);
    float side = fract(vLeaf.y * 7.5 - a * 1.5);
    float vein = (1.0 - smoothstep(0.03, 0.12, min(side, 1.0 - side))) * (1.0 - a) * smoothstep(0.35, 0.0, fwidth(vLeaf.y * 7.5));
    c *= mix(vec3(0.72, 0.80, 0.70), vec3(1.30, 1.18, 1.10), tint);
    c = mix(c, vec3(0.20, 0.27, 0.11), max(rib * 0.75, vein * 0.35));
    if (!gl_FrontFacing) c = mix(c, vec3(0.14, 0.19, 0.09), 0.5);`,
  leaf_out: 'c *= mix(vec3(0.70, 0.78, 0.70), vec3(1.45, 1.20, 0.80), tint);',
  grass: 'c = mix(c * vec3(0.55, 0.70, 0.55), c * mix(vec3(0.9, 1.05, 0.8), vec3(1.5, 1.28, 0.95), tint), open);',
  bark: '',
  birch: 'c *= mix(0.35, 1.0, smoothstep(-0.55, 0.25, sin(vRoom.y * 41.0 + sin(vRoom.y * 13.0 + vRoom.x * 60.0) * 2.0)));',
};

/**
 * A plant's leaves, blades or bark: lit by the light measured where it stands (`light`: its mean and which way it comes
 * from), through the leaf as well as on it, less in the heart of the crown. Out of doors a light air stirs them.
 */
export function plantMaterial(name: string, def: MaterialDef, u: RoomUniforms, light: IUniform<Vector3[]>, env: Texture, outdoors: boolean): MeshStandardMaterial {
  const mat = surface(name, def, {}, env);
  const thin = def.kind === 'leaf';
  if (thin) mat.side = DoubleSide;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uLight: light });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vRoom;\nvarying vec2 vLeafUv;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
// (glTF counts texture rows from the top.)
vLeafUv = vec2(uv.x, 1.0 - uv.y);
vec3 stands = (modelMatrix * vec4(position, 1.0)).xyz;
${
  outdoors
    ? `float gust = 0.55 + 0.45 * sin(uTime * 0.37 + stands.x * 0.22 + stands.z * 0.31);
${name === 'grass' ? 'float give = vLeafUv.y * vLeafUv.y * 0.055;' : 'float give = pow(max(stands.y - 0.3, 0.0) / 5.0, 1.6) * 0.10;'}
give *= gust / length(modelMatrix[0].xyz);
transformed.x += give * (sin(uTime * 1.35 + stands.z * 0.9) + 0.4 * sin(uTime * 3.1 + stands.z * 7.0 + stands.x * 5.0));
transformed.z += give * 0.7 * cos(uTime * 1.13 + stands.x * 0.8);`
    : ''
}
vRoom = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    sh.fragmentShader = projected(sh.fragmentShader)
      .replace('#include <common>', `#include <common>\n${COMMON_PARS}uniform vec3 uLight[4];\nvarying vec2 vLeafUv;\nvec3 lightOn(vec3 n) { return max(uLight[0] + uLight[1] * n.x + uLight[2] * n.y + uLight[3] * n.z, uLight[0] * 0.12); }`)
      .replace(
        '#include <color_fragment>',
        `${name === 'leaf_big' ? 'vec2 vLeaf = clamp((fract(vLeafUv) - 0.05) / 0.9, 0.0, 1.0); float tint = floor(vLeafUv.x) / 7.0; float open = floor(vLeafUv.y) / 7.0;' : 'float tint = vLeafUv.x; float open = vLeafUv.y;'}
{ vec3 c = diffuseColor.rgb; ${LEAF_LOOK[name] ?? ''} diffuseColor.rgb = c; }`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `{
  vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
  vec3 lit = ${thin ? 'mix(lightOn(n), lightOn(-n) * vec3(1.05, 1.15, 0.75), 0.34)' : 'lightOn(n)'} * mix(0.22, 1.0, open);
  irradiance += lit * PI;
  radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(sqrt(dot(lit, vec3(0.25, 0.55, 0.20)) / uSpecRef), 0.0, 1.0) * open * ${outdoors ? '0.15' : '0.8'};
}`,
      );
  };
  mat.customProgramCacheKey = () => `holo-room-plant-${name}-${outdoors}`;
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

/** A ring of light with no edge: brightest at radius `r`, `soft` wide. */
export function haloMaterial(def: MaterialDef, u: RoomUniforms, r: number, soft: number, power: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uGlow: { value: new Color().setRGB(...def.light!).multiplyScalar(power) }, uGroup: u.uMixLamps },
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vP; uniform vec3 uGlow; uniform vec3 uGroup; void main() { float d = (length(vP - vec2(0.0, -3.5)) - ${r.toFixed(4)}) / ${soft.toFixed(4)}; gl_FragColor = vec4(uGlow * uGroup * exp(-d * d), 1.0); }`,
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

/** The pool on the terrace: the valley upside down, stirred by a light air; close by one sees down to its stone floor, lit
 *  from the near edge (tools/holoroom/model.py: glow-pool), the ripples' light playing on it. */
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
  float near = exp(-dist * 0.16);
  vec3 n = normalize(vec3(-g.x * (0.012 + 0.020 * near), 1.0, -g.y * (0.012 + 0.020 * near)));
  vec3 r = reflect(v, n);
  r.y = abs(r.y);
  float f = 0.02 + 0.98 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 5.0);
  // Down through it: the floor, its slabs, the lamps under the coping, what the ripples make of their light.
  vec3 t = refract(v, n, 0.752);
  float deep = 0.62;
  vec2 q = vP.xz + t.xz * (deep / max(-t.y, 0.2));
  float from = max(-10.5 - q.y, 0.0);
  float play = gn(q * vec2(3.2, 4.4) + uTime * vec2(0.23, 0.17)) + gn(q * vec2(4.6, 3.1) - uTime * vec2(0.19, 0.27));
  play = pow(max(1.0 - abs(play) * 1.7, 0.0), 3.0);
  vec2 slab = abs(fract(q * vec2(0.8, 1.6)) - 0.5);
  float joint = smoothstep(0.5, 0.488, max(slab.x, slab.y));
  float stone = (0.8 + 0.5 * gn(q * 2.3)) * mix(0.55, 1.0, joint);
  vec3 sky = textureLod(tView, vec2(0.5, 0.12), 9.0).rgb * uViewGain;
  vec3 lamp = vec3(1.0, 0.74, 0.47) * uMixLamps * (0.14 * exp(-from * 0.95) * (0.55 + 1.5 * play));
  float far = length(q - vP.xz) + deep;
  vec3 bed = vec3(0.115, 0.135, 0.130) * stone * (sky * 0.55 + lamp) * exp(-far * vec3(0.95, 0.42, 0.36));
  vec3 c = mix(bed + vec3(0.002, 0.005, 0.006) * uViewGain, windowView(normalize(r), 2.0), f);
  gl_FragColor = vec4(c, 1.0);
}`,
  });
}

/** The sky, the mountains and the valley: at infinity, behind everything. */
export function viewMaterial(u: RoomUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { tView: u.tView, uViewGain: u.uViewGain, uTime: u.uTime, uNight: u.uNight },
    depthWrite: false,
    side: DoubleSide,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `
varying vec3 vD;
uniform float uTime;
uniform float uNight;
${VIEW_GLSL}
void main() {
  vec3 d = normalize(vD);
  vec3 c = windowView(d, 0.0);
  // The valley's lamps shimmer through the miles of air, each in its own time.
  vec2 at = floor(vec2(atan(d.x, -d.z), d.y) * 260.0);
  float own = fract(sin(dot(at, vec2(41.3, 289.1))) * 43758.5453);
  float lamp = smoothstep(0.20, 0.60, c.r) * step(d.y, 0.0) * uNight;
  c *= 1.0 + lamp * 0.42 * sin(uTime * (1.7 + 3.9 * own) + own * 40.0) * sin(uTime * (0.6 + own) + own * 17.0);
  gl_FragColor = vec4(c, 1.0);
}`,
  });
}

/** The gas flames over their bed: a few curtains of noise, turned to the room. */
export function flameMaterial(u: RoomUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: u.uTime, uMixFire: u.uMixFire, uFlicker: u.uFlicker },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: 'varying vec2 vUv; varying float vL; void main() { vUv = uv; vL = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
varying vec2 vUv;
varying float vL;
uniform float uTime;
uniform vec3 uMixFire;
uniform vec3 uFlicker;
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
  // Each part of the fire burns as high as the light it throws just now.
  float high = vUv.x < 0.5 ? mix(uFlicker.x, uFlicker.y, smoothstep(0.1, 0.5, vUv.x)) : mix(uFlicker.y, uFlicker.z, smoothstep(0.5, 0.9, vUv.x));
  float reach = tongue * 1.05 * (1.0 + (high - 1.0) * 1.6) - 0.13;
  float body = smoothstep(0.0, 0.16, reach - y);
  float ends = smoothstep(0.0, 0.03, vUv.x) * (1.0 - smoothstep(0.97, 1.0, vUv.x));
  float k = body * ends * (1.0 - 0.55 * y);
  float hot = smoothstep(0.04, 0.55, reach - y);
  vec3 c = mix(vec3(0.85, 0.13, 0.012), vec3(1.0, 0.40, 0.075), hot) * mix(0.45, 1.0, hot);
  c = mix(vec3(0.05, 0.13, 0.55) * 0.35, c, smoothstep(0.0, 0.12, y));
  gl_FragColor = vec4(c * k * 0.62 * uMixFire.x, 1.0);
}`,
  });
}
