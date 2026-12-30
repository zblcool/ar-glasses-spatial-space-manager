import { type IUniform, type Texture, Vector3, Vector4 } from 'three';

/** The light of the screens hung in the hall (Screens.ts) on its surfaces, as the baked materials work it out. */

/** At most this many light the hall and are mirrored in it. */
export const MAX_LIT = 4;

/** What the baked materials read of the screens (roomMaterials). */
export interface ScreenLight {
  uScreens: IUniform<number>;
  /** Each one's middle, and how bright it is; half its width along its right, half its height along its up. */
  uScreenAt: IUniform<Vector4[]>;
  uScreenR: IUniform<Vector3[]>;
  uScreenU: IUniform<Vector3[]>;
  /** What each shows, small, side by side. */
  tScreens: IUniform<Texture | null>;
  [k: string]: IUniform;
}

/** Pixels a side of each screen's small picture. */
export const TILE = 64;

export const screenLight = (): ScreenLight => ({
  uScreens: { value: 0 },
  uScreenAt: { value: Array.from({ length: MAX_LIT }, () => new Vector4()) },
  uScreenR: { value: Array.from({ length: MAX_LIT }, () => new Vector3()) },
  uScreenU: { value: Array.from({ length: MAX_LIT }, () => new Vector3()) },
  tScreens: { value: null },
});

/** The screens' light on a surface: what falls on it, and what it mirrors of them. */
export const SCREENS_GLSL = /* glsl */ `
uniform int uScreens;
uniform vec4 uScreenAt[${MAX_LIT}];
uniform vec3 uScreenR[${MAX_LIT}];
uniform vec3 uScreenU[${MAX_LIT}];
uniform sampler2D tScreens;
vec3 screenTile(int i, vec2 uv, float lod) {
  float e = 0.5 * exp2(ceil(lod)) / ${TILE.toFixed(1)};
  uv = clamp(uv, e, 1.0 - e);
  return textureLod(tScreens, vec2((uv.x + float(i)) / ${MAX_LIT.toFixed(1)}, uv.y), lod).rgb;
}
/** p, n: the surface; r: the way a mirrored ray goes. Added to \`lit\` (as a white wall would look), mixed into \`mirrored\`. */
void screensOn(vec3 p, vec3 n, vec3 r, float rough, inout vec3 lit, inout vec3 mirrored) {
  for (int i = 0; i < ${MAX_LIT}; i++) {
    if (i >= uScreens) break;
    vec4 at = uScreenAt[i];
    vec3 a = uScreenR[i], b = uScreenU[i];
    vec3 face = normalize(cross(a, b));
    vec3 d = at.xyz - p;
    float dd = dot(d, d);
    float area = 4.0 * length(a) * length(b);
    // A disc as large, seen from the surface: right on its axis, near enough beside it.
    float inv = inversesqrt(dd);
    float form = area * max(-dot(face, d) * inv, 0.0) * max(dot(n, d) * inv + 0.12, 0.0) / (1.12 * (3.14159 * dd + area));
    lit += screenTile(i, vec2(0.5), 5.0) * at.w * form * 1.7;
    // Mirrored, the more blurred the further off and the rougher.
    float down = dot(r, face);
    float t = dot(d, face) / (abs(down) < 1e-4 ? 1e-4 : down);
    if (t <= 0.0 || down >= 0.0) continue;
    vec3 q = r * t - d;
    vec2 uv = vec2(dot(q, a) / dot(a, a), dot(q, b) / dot(b, b));
    float blur = 0.02 + rough * t * 0.55;
    vec2 soft = blur / vec2(length(a), length(b));
    vec2 in_ = smoothstep(1.0 + soft, 1.0 - soft, abs(uv));
    float lod = clamp(log2(max(soft.x, soft.y) * ${(TILE / 2).toFixed(1)}), 0.0, 5.0);
    mirrored = mix(mirrored, screenTile(i, uv * 0.5 + 0.5, lod) * at.w * 1.5, in_.x * in_.y);
  }
}
`;
