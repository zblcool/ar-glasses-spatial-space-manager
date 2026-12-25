import { BufferGeometry, Float32BufferAttribute, Matrix4, MeshBasicMaterial, Vector2, Vector3, type IUniform, type Object3D, type Ray, type Texture } from 'three';
import { SOFT_GLSL, SOFTEST_SHARP } from './PictureBlur';

/**
 * A screen bent round a vertical axis. Local axes as for the flat screens: x right, y up, +z towards
 * the viewer, the middle of the surface at the origin. Widths are measured along the surface, so the
 * picture keeps its proportions however tight the curve.
 */

/** Longest chord of a facet, as an angle: 1° bows out 0.004 % of the radius, well under a pixel. */
const FACET = Math.PI / 180;

/** The point `s` metres along the surface from its middle, `y` up, `lift` metres off it (towards the axis). */
export function bend(s: number, y: number, radius: number, lift = 0, out = new Vector3()): Vector3 {
  if (!Number.isFinite(radius)) return out.set(s, y, lift);
  const a = s / radius;
  const r = radius - lift;
  return out.set(r * Math.sin(a), y, radius - r * Math.cos(a));
}

const inv = new Matrix4();
const from = new Vector3();
const dir = new Vector3();

/** Where a ray meets the whole surface (past the picture's edges too), as (s, y) on it: for dragging a corner. */
export function onSurface(ray: Ray, screen: Object3D, radius: number): Vector2 | null {
  inv.copy(screen.matrixWorld).invert();
  from.copy(ray.origin).applyMatrix4(inv);
  dir.copy(ray.direction).transformDirection(inv);
  // The axis stands at (0, radius) in x, z; from inside, the way out is the far crossing.
  const oz = from.z - radius;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = from.x * dir.x + oz * dir.z;
  const c = from.x * from.x + oz * oz - radius * radius;
  const q = b * b - a * c;
  if (a < 1e-9 || q < 0) return null;
  const t = (-b + Math.sqrt(q)) / a;
  if (t <= 0) return null;
  return new Vector2(Math.atan2(from.x + t * dir.x, -(oz + t * dir.z)) * radius, from.y + t * dir.y);
}

/** A width × height piece of a cylinder's inside; uv as on a PlaneGeometry (u along the arc). */
export function curvedGeometry(width: number, height: number, radius: number): BufferGeometry {
  const n = Number.isFinite(radius) ? Math.max(2, Math.ceil(width / radius / FACET)) : 1;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new Vector3();
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const s = (u - 0.5) * width;
    const a = Number.isFinite(radius) ? s / radius : 0;
    for (const v of [0, 1]) {
      bend(s, (v - 0.5) * height, radius, 0, p);
      pos.push(p.x, p.y, p.z);
      nor.push(-Math.sin(a), 0, Math.cos(a));
      uv.push(u, v);
    }
    if (i < n) idx.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export type PictureMaterial = MeshBasicMaterial & {
  userData: {
    size: IUniform<Vector2>;
    corner: IUniform<number>;
    /** Blur (standard deviation in display heights), and how far the new picture has come through it. */
    blur: IUniform<number>;
    fresh: IUniform<number>;
    held: IUniform<Texture | null>;
    now: IUniform<Texture | null>;
  };
};

/**
 * The picture's material: unlit, with round corners cut in the shader (a clean edge at any size,
 * where an alpha map would blur), continuous-curvature like Apple's: a superellipse, not a plain arc.
 * While the display changes shape its picture is blurred: from `held` to `now` (PictureBlur).
 */
export function cornerMaterial(map: Texture | null): PictureMaterial {
  const m = new MeshBasicMaterial({ map, transparent: true, toneMapped: false }) as PictureMaterial;
  const u = (m.userData = { size: { value: new Vector2(1, 1) }, corner: { value: 0 }, blur: { value: 0 }, fresh: { value: 1 }, held: { value: null }, now: { value: null } });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSize: u.size, uCorner: u.corner, uBlur: u.blur, uFresh: u.fresh, uHeld: u.held, uNow: u.now });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPane;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPane = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec2 uSize;\nuniform float uCorner, uBlur, uFresh;\nuniform sampler2D uHeld, uNow;\nvarying vec2 vPane;\n${SOFT_GLSL}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        if (uBlur > 0.0) {
          vec3 blurred = uFresh >= 1.0 ? soft(uNow, vPane, uBlur).rgb
            : uFresh <= 0.0 ? soft(uHeld, vPane, uBlur).rgb
            : mix(soft(uHeld, vPane, uBlur).rgb, soft(uNow, vPane, uBlur).rgb, uFresh);
          diffuseColor.rgb = mix(diffuseColor.rgb, blurred, min(1.0, uBlur / ${SOFTEST_SHARP.toFixed(6)}));
        }`,
      )
      .replace(
        '#include <alphamap_fragment>',
        /* glsl */ `
        {
          // The corner's reach is 1.28 radii: curvature eases in, as on Apple's windows.
          float reach = uCorner * 1.28;
          vec2 q = max(abs(vPane - 0.5) * uSize - (uSize * 0.5 - reach), 0.0) / reach;
          float d = (pow(pow(q.x, 2.6) + pow(q.y, 2.6), 1.0 / 2.6) - 1.0) * reach;
          vec2 e = (abs(vPane - 0.5) - 0.5) * uSize;
          d = max(d, max(e.x, e.y));
          float w = max(fwidth(d), 1e-6);
          diffuseColor.a *= clamp(0.5 - d / w, 0.0, 1.0);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'corner';
  return m;
}
