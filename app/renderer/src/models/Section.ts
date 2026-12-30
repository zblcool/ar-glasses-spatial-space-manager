import {
  Box3,
  type BufferAttribute,
  type BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  type IUniform,
  Material,
  type Matrix4,
  Mesh,
  MeshDepthMaterial,
  type Object3D,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  ZeroFactor,
} from 'three';
import type { Part } from './Exploder';
import { PLATE, SOLID } from './stageLayers';

/**
 * A model cut open along a plane (and, on the room's stage, built up out of its plate by a scan).
 *
 * The cut is made in the model's own materials: what is in front of the plane isn't drawn, and where
 * one then looks at the inside of a solid piece (the back of its far wall), the piece's own colour is
 * drawn instead, hatched as in a drawing. So any number of pieces are filled in one go. A piece that is
 * an open shell shows its inside, as it does when one looks into it.
 *
 * Pieces that stand in each other (a bolt drawn through a plate without a hole) would show through the
 * fill. So before that, a picture is made of which solid each point of the cut is in (`solids`): behind
 * the plane, every wall that leads out of a solid counts one up and every wall into it one down, what is
 * left is the solid one was in to begin with.
 */

/** Edges with only one triangle, as a share of all, over which a piece counts as an open shell. */
const OPEN = 0.01;
/** Larger pieces aren't looked at for that: taken for solid. */
const LOOK_MAX = 150_000;

export type CutAxis = 'x' | 'y' | 'z';

/** The picture of the solids at the cut (one for all models: they are drawn into it together). */
export const IDS: Record<'tIds' | 'uIdsOn', IUniform> = { tIds: { value: null }, uIdsOn: { value: 0 } };

export class Section {
  axis: CutAxis | null = null;
  /** Where along the model (0..1), wanted and shown; which side is taken off (+1: the higher). */
  at = 0.5;
  shown = 1;
  side: 1 | -1 = 1;
  readonly frame: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly u: Record<string, IUniform> = {
    uCutAt: { value: new Vector3() },
    uCutN: { value: new Vector3(0, 0, 1) },
    uCutU: { value: new Vector3(1, 0, 0) },
    uCutV: { value: new Vector3(0, 1, 0) },
    uCutStep: { value: 0.03 },
    uScan: { value: 1e4 },
  };
  private readonly depth: MeshDepthMaterial;
  private readonly sides = new Map<Material, Material['side']>();
  private parts: Part[] = [];
  private on = false;
  /** Each piece's number, the largest first. */
  private ranks: number[] = [];

  constructor() {
    this.depth = new MeshDepthMaterial();
    patch(this.depth, this.u);
    this.frame = new Mesh(new PlaneGeometry(1, 1), frameMaterial());
    this.frame.visible = false;
    this.frame.layers.set(PLATE);
  }

  /** The pieces to cut (their materials are their own: see findParts). */
  setParts(parts: Part[]): void {
    this.parts = parts;
    this.sides.clear();
    this.on = false;
    const order = parts.map((p) => p.box.getSize(new Vector3()).length());
    const rank = order.map((_, i) => i).sort((a, b) => order[b] - order[a]);
    this.ranks = [];
    rank.forEach((i, n) => {
      this.ranks[i] = n;
      const p = parts[i];
      for (const m of materials(p)) patch(m, this.u, { uPart: { value: n }, uClosed: { value: 0 }, uCap: { value: capColour(m) } });
      if (p.obj instanceof Mesh) p.obj.customDepthMaterial = this.depth;
    });
  }

  /** The way from an axis to the next: off, across, along, from above, off. */
  next(box: Box3): void {
    const s = box.getSize(new Vector3());
    // First the cut that lays open the model's length, then the one across it.
    const order: CutAxis[] = s.x < s.z ? ['x', 'z', 'y'] : ['z', 'x', 'y'];
    const i = this.axis ? order.indexOf(this.axis) + 1 : 0;
    const was = this.axis;
    this.axis = order[i] ?? null;
    if (this.axis && this.axis !== was) {
      this.at = 0.5;
      this.shown = 1;
      this.side = 1;
    }
  }

  get cutting(): boolean {
    return this.on;
  }

  /** The solids with what draws them into that picture (true), or as they are again. */
  solids(on: boolean): void {
    if (!this.on) return;
    for (const s of this.solid) s.obj.material = on ? s.id : s.own;
  }
  private solid: Array<{ obj: Mesh; own: Material | Material[]; id: ShaderMaterial }> = [];

  /** In the room's height (m, the viewer's frame): what is above isn't there yet. */
  set scan(y: number) {
    this.u.uScan.value = y;
  }

  /** From one line of the hatching to the next (m). */
  set hatch(m: number) {
    this.u.uCutStep.value = m;
  }

  /** Once a frame: `space` is what `box` (the model's bounds as it stands) is measured in; `scale`: metres to its unit. True while the cut is moving. */
  update(dt: number, box: Box3, space: Object3D, scale: number): boolean {
    const axis = this.axis;
    if (!!axis !== this.on) this.turnOn(!!axis);
    this.frame.visible = this.on;
    if (!axis) return false;
    const before = this.shown;
    // (Shown is measured from the side taken off, so the cut comes in from the outside.)
    const want = this.side > 0 ? this.at : 1 - this.at;
    this.shown += (want - this.shown) * (1 - Math.exp(-dt * 9));
    if (Math.abs(this.shown - want) < 5e-4) this.shown = want;
    const t = this.side > 0 ? this.shown : 1 - this.shown;
    const size = box.getSize(new Vector3());
    const p = box.getCenter(new Vector3());
    p[axis] = box.min[axis] + size[axis] * (0.0015 + 0.997 * t);
    const [n, a, b] = [new Vector3(), new Vector3(), new Vector3()];
    n[axis] = this.side;
    a[axis === 'x' ? 'z' : 'x'] = 1;
    b[axis === 'y' ? 'z' : 'y'] = 1;
    // The frame, a little larger than the model there.
    const f = this.frame;
    const [w, h] = [axis === 'x' ? size.z : size.x, axis === 'y' ? size.z : size.y];
    const more = 0.07 / scale;
    f.position.copy(p);
    f.rotation.set(axis === 'y' ? -Math.PI / 2 : 0, axis === 'x' ? Math.PI / 2 : 0, 0);
    f.scale.set(w + more, h + more, 1);
    f.material.uniforms.uSize.value.set((w + more) * scale, (h + more) * scale, 0);
    const m = space.matrixWorld;
    const u = this.u;
    (u.uCutAt.value as Vector3).copy(p).applyMatrix4(m);
    (u.uCutN.value as Vector3).copy(n).transformDirection(m);
    (u.uCutU.value as Vector3).copy(a).transformDirection(m);
    (u.uCutV.value as Vector3).copy(b).transformDirection(m);
    return this.shown !== before;
  }

  /** That point (world) on the plane, straight out from where it is. */
  onto(p: Vector3): Vector3 {
    const n = this.u.uCutN.value as Vector3;
    return p.addScaledVector(n, -p.dot(n) + (this.u.uCutAt.value as Vector3).dot(n));
  }

  /** How far a box (in `m`'s space) reaches over the plane into what is taken off, and into what stays (m; negative: not at all). */
  reach(box: Box3, m: Matrix4): { off: number; stays: number } {
    const n = this.u.uCutN.value as Vector3;
    const at = this.u.uCutAt.value as Vector3;
    let [off, stays] = [-Infinity, -Infinity];
    const v = new Vector3();
    for (let c = 0; c < 8; c++) {
      const d = v.set(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z).applyMatrix4(m).sub(at).dot(n);
      off = Math.max(off, d);
      stays = Math.max(stays, -d);
    }
    return { off, stays };
  }

  /** Is that point (world) in what the cut takes off? `by`: further than this from the plane (m). */
  away(p: Vector3, by = 0): boolean {
    if (!this.on) return false;
    const n = this.u.uCutN.value as Vector3;
    const at = this.u.uCutAt.value as Vector3;
    return (p.x - at.x) * n.x + (p.y - at.y) * n.y + (p.z - at.z) * n.z > by;
  }

  private turnOn(on: boolean): void {
    this.on = on;
    let left = 600_000;
    for (const p of this.parts) {
      if (on && p.closed === undefined && p.obj instanceof Mesh) {
        const n = triangles(p.obj.geometry);
        p.closed = n > LOOK_MAX || n > left ? true : isClosed(p.obj.geometry);
        left -= n;
      }
      for (const m of materials(p)) {
        if (on) {
          this.sides.set(m, m.side);
          m.defines = { ...m.defines, VOW_CUT: '' };
          m.side = DoubleSide;
          (m.userData.cut as Record<string, IUniform>).uClosed.value = p.closed ? 1 : 0;
        } else {
          delete m.defines?.VOW_CUT;
          m.side = this.sides.get(m) ?? m.side;
        }
        m.needsUpdate = true;
      }
    }
    for (const s of this.solid) {
      s.id.dispose();
      s.obj.layers.disable(SOLID);
    }
    this.solid = [];
    if (on) {
      this.parts.forEach((p, i) => {
        if (!p.closed || !(p.obj instanceof Mesh)) return;
        p.obj.layers.enable(SOLID);
        this.solid.push({ obj: p.obj, own: p.obj.material, id: idMaterial(this.ranks[i], this.u) });
      });
    }
    if (on) this.depth.defines = { VOW_CUT: '' };
    else delete this.depth.defines?.VOW_CUT;
    this.depth.needsUpdate = true;
  }

  dispose(): void {
    for (const s of this.solid) s.id.dispose();
    this.depth.dispose();
    this.frame.geometry.dispose();
    this.frame.material.dispose();
  }
}

const materials = (p: Part): Material[] => (Array.isArray(p.obj.material) ? p.obj.material : [p.obj.material]);

export const triangles = (g: BufferGeometry): number => (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;

/** A piece in the picture of the solids: a wall out of it +1, a wall into it -1 (its number in two parts, so that a half float holds the sums). */
function idMaterial(n: number, shared: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...shared, uId: { value: new Vector3(1, n % 32, Math.floor(n / 32)) } },
    side: DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: /* glsl */ `
varying vec3 vCutP;
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vCutP = mvPosition.xyz;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vCutP; uniform vec3 uCutAt; uniform vec3 uCutN; uniform vec3 uId;
void main() {
  if (dot(vCutP - (viewMatrix * vec4(uCutAt, 1.0)).xyz, (viewMatrix * vec4(uCutN, 0.0)).xyz) > 0.0) discard;
  gl_FragColor = vec4(gl_FrontFacing ? -uId : uId, 0.0);
}`,
  });
}

/** The colour of a piece's inside: its own, or a metal's grey where a picture gives its outside. */
function capColour(m: Material): Color {
  const c = (m as Material & { color?: Color; map?: unknown }).color;
  const plain = c && !(m as { map?: unknown }).map ? c.clone() : new Color(0.45, 0.47, 0.5);
  // (Black steel cut open isn't black, and nothing is as bright as the lit outside.)
  const l = Math.max(plain.r, plain.g, plain.b);
  if (l < 0.16) plain.lerp(new Color(0.2, 0.21, 0.23), 0.75);
  return plain.multiplyScalar(Math.min(0.8, 0.42 / l));
}

function patch(m: Material, shared: Record<string, IUniform>, own?: Record<string, IUniform>): void {
  m.userData.cut = own;
  // (three makes one program for all materials whose hook reads the same, so nothing here may depend on more than the material.)
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own, IDS);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCutP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCutP = mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CUT_PARS}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUT_AWAY}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${CUT_FILL}`);
  };
  m.customProgramCacheKey = () => 'vow-cut';
  m.needsUpdate = true;
}

const CUT_PARS = /* glsl */ `
varying vec3 vCutP;
uniform vec3 uCutAt; uniform vec3 uCutN; uniform vec3 uCutU; uniform vec3 uCutV; uniform float uCutStep; uniform float uScan;
uniform float uPart; uniform float uClosed; uniform vec3 uCap; uniform sampler2D tIds; uniform float uIdsOn;`;

const CUT_AWAY = /* glsl */ `
float cutScan = dot(vCutP - (viewMatrix * vec4(0.0, uScan, 0.0, 1.0)).xyz, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
if (cutScan > 0.0) discard;
#ifdef VOW_CUT
vec3 cutN = (viewMatrix * vec4(uCutN, 0.0)).xyz;
vec3 cutAt = (viewMatrix * vec4(uCutAt, 1.0)).xyz;
float cutD = dot(vCutP - cutAt, cutN);
if (cutD > 0.0) discard;
if (uIdsOn > 0.5) {
  // In the inside of one solid there (see SOLID): nothing else stands in it.
  vec3 ids = texelFetch(tIds, ivec2(gl_FragCoord.xy), 0).rgb;
  if (abs(ids.r - 1.0) < 0.01 && abs(ids.g + ids.b * 32.0 - uPart) > 0.5) discard;
}
#endif`;

const CUT_FILL = /* glsl */ `
gl_FragColor.rgb += vec3(0.42, 1.25, 1.5) * 2.2 * exp(cutScan / 0.007) * step(-0.2, cutScan);
#ifdef VOW_CUT
{
  if (!gl_FrontFacing && uClosed > 0.5) {
    // The point of the plane this pixel looks at.
    vec3 at = vCutP * (dot(cutAt, cutN) / min(dot(vCutP, cutN), -1e-5)) - cutAt;
    float a = dot(at, (viewMatrix * vec4(uCutU, 0.0)).xyz);
    float b = dot(at, (viewMatrix * vec4(uCutV, 0.0)).xyz);
    float hatch = (a + (mod(uPart, 2.0) > 0.5 ? b : -b)) / (uCutStep * (0.75 + 0.25 * mod(uPart, 3.0)));
    float wide = max(fwidth(hatch), 1e-4);
    // A line as wide as a sixth of the way to the next, and never thinner than a pixel; where the ways are too small to see, a shade.
    float half_ = max(0.085, wide * 0.5);
    float line = 1.0 - smoothstep(half_, half_ + wide, 0.5 - abs(fract(hatch) - 0.5));
    line = mix(line, 0.3, smoothstep(0.3, 0.6, wide));
    gl_FragColor = vec4(uCap * (1.0 - 0.6 * line), 1.0);
  }
  // The cut's edge, where a wall runs into it.
  else gl_FragColor.rgb += vec3(0.42, 1.15, 1.35) * 1.2 * (1.0 - smoothstep(0.0, max(fwidth(cutD), 1e-5) * 1.6, -cutD));
}
#endif`;

/** The cut's frame: a thin line round it, stronger at the corners, a breath of light inside. */
function frameMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uSize: { value: new Vector3(1, 1, 0) } },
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
varying vec2 vAt; uniform vec3 uSize;
void main() {
  // Metres from the nearest edges.
  vec2 e = min(vAt, 1.0 - vAt) * uSize.xy;
  float d = min(e.x, e.y);
  float w = max(fwidth(d), 1e-5);
  float line = 1.0 - smoothstep(max(0.0022, w), max(0.0022, w) + w, d);
  float corner = step(max(e.x, e.y), 0.09);
  float c = 0.035 + line * mix(0.55, 2.4, corner);
  gl_FragColor = vec4(vec3(0.42, 1.1, 1.3) * c, 0.0);
}`,
  });
}

/** Is a point in the solid the piece is (how much of all round it is walls, seen from there)? In a tube's or a ring's hole it isn't. */
export function isIn(g: BufferGeometry, p: Vector3): boolean {
  const pos = g.attributes.position;
  const n = Math.floor(triangles(g));
  const step = Math.max(1, Math.ceil(n / 20_000));
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const vert = (i: number, v: Vector3) => v.fromBufferAttribute(pos, g.index ? g.index.getX(i) : i).sub(p);
  let sum = 0;
  for (let t = 0; t < n; t += step) {
    vert(3 * t, a);
    vert(3 * t + 1, b);
    vert(3 * t + 2, c);
    const [la, lb, lc] = [a.length(), b.length(), c.length()];
    const over = a.dot(b) * lc + b.dot(c) * la + c.dot(a) * lb + la * lb * lc;
    sum += 2 * Math.atan2(a.dot(b.cross(c)), over);
  }
  return Math.abs(sum * step) > 0.75 * 4 * Math.PI;
}

/** Has every edge of the piece two sides (its corners put together by their place)? */
export function isClosed(g: BufferGeometry): boolean {
  const pos = g.attributes.position;
  const n = Math.floor(triangles(g));
  if (n < 4) return false;
  const vert = (i: number) => (g.index ? g.index.getX(i) : i);
  // (Corners in the same place to 1/100 000 of the piece's length are one: 17 bits a direction, so that the place is one number.)
  const box = g.boundingBox ?? new Box3().setFromBufferAttribute(pos as BufferAttribute);
  const size = box.getSize(new Vector3());
  const q = 1e5 / (Math.max(size.x, size.y, size.z) || 1);
  const [x0, y0, z0] = [box.min.x, box.min.y, box.min.z];
  const seen = new Map<number, number>();
  const id = (i: number): number => {
    const key = (Math.round((pos.getX(i) - x0) * q) * 131072 + Math.round((pos.getY(i) - y0) * q)) * 131072 + Math.round((pos.getZ(i) - z0) * q);
    let v = seen.get(key);
    if (v === undefined) seen.set(key, (v = seen.size));
    return v;
  };
  const edges = new Map<number, number>();
  const span = n * 3 + 1;
  for (let t = 0; t < n; t++) {
    const v = [id(vert(3 * t)), id(vert(3 * t + 1)), id(vert(3 * t + 2))];
    if (v[0] === v[1] || v[1] === v[2] || v[2] === v[0]) continue;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [v[k], v[(k + 1) % 3]];
      const key = a < b ? a * span + b : b * span + a;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const c of edges.values()) if (c === 1) open++;
  return edges.size > 0 && open <= edges.size * OPEN;
}
