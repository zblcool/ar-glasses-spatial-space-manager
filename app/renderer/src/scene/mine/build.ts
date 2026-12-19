import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Group,
  Material,
  Matrix4,
  Mesh,
  Quaternion,
  Shape,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type V3 = [number, number, number];

/** Position, rotation (radians, XYZ) and scale as a matrix. */
export function xf(p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): Matrix4 {
  return new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Euler(r[0], r[1], r[2])), new Vector3(...s));
}

/** A quad from four corners (counter-clockwise seen from the front), UVs 0..1. */
export function quad(a: V3, b: V3, c: V3, d: V3): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  g.computeVertexNormals();
  return g;
}

/**
 * Collects parts in one frame, then merges them into one mesh per material,
 * which keeps a machine with hundreds of parts to a dozen draw calls. Parts get
 * box-projected UVs in metres (divided by `uvScale`), so tiling textures have
 * the same density on every part whatever its size.
 */
export class Builder {
  private readonly byMat = new Map<Material, BufferGeometry[]>();
  private frame: Matrix4 | null = null;

  constructor(private readonly uvScale = 1.2) {}

  /** Build part of a model under a placement (e.g. one of several light towers). */
  at(m: Matrix4, fn: () => void): this {
    const prev = this.frame;
    this.frame = prev ? prev.clone().multiply(m) : m;
    try {
      fn();
    } finally {
      this.frame = prev;
    }
    return this;
  }

  /** Add a geometry under a transform. `keepUV` keeps its own UVs (e.g. a decal, a glass pane). */
  add(mat: Material, geo: BufferGeometry, m?: Matrix4, keepUV = false): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    faceEdges(g);
    if (m) g.applyMatrix4(m);
    if (this.frame) g.applyMatrix4(this.frame);
    if (!keepUV) boxProject(g, this.uvScale);
    const list = this.byMat.get(mat) ?? [];
    list.push(g);
    this.byMat.set(mat, list);
    return this;
  }

  box(mat: Material, size: V3, p: V3, r: V3 = [0, 0, 0], bevel = 0): this {
    const geo = bevel > 0 ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(bevel, Math.min(...size) / 2 - 1e-4)) : new BoxGeometry(...size);
    return this.add(mat, geo, xf(p, r));
  }

  /** Cylinder along Y by default; rotate with r. */
  cyl(mat: Material, rTop: number, rBot: number, h: number, p: V3, r: V3 = [0, 0, 0], seg = 16, open = false): this {
    return this.add(mat, new CylinderGeometry(rTop, rBot, h, seg, 1, open), xf(p, r));
  }

  /** Cylinder between two points (hoses, rods, struts). */
  rod(mat: Material, a: V3, b: V3, radius: number, seg = 10): this {
    const va = new Vector3(...a);
    const vb = new Vector3(...b);
    const len = va.distanceTo(vb);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    const m = new Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new Vector3(1, 1, 1));
    return this.add(mat, new CylinderGeometry(radius, radius, len, seg, 1), m);
  }

  /** A box from a to b (its length), with cross-section w (local x) by d (local z). */
  beam(mat: Material, a: V3, b: V3, w: number, d: number, bevel = 0): this {
    const va = new Vector3(...a);
    const vb = new Vector3(...b);
    const len = va.distanceTo(vb);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    const m = new Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new Vector3(1, 1, 1));
    const geo = bevel > 0 ? new RoundedBoxGeometry(w, len, d, 2, Math.min(bevel, Math.min(w, d, len) / 2 - 1e-4)) : new BoxGeometry(w, len, d);
    return this.add(mat, geo, m);
  }

  /** A bent tube through points (a hydraulic hose's run), smooth between them. */
  tube(mat: Material, pts: V3[], radius: number, seg = 8): this {
    const curve = new CatmullRomCurve3(pts.map((p) => new Vector3(...p)), false, 'centripetal');
    const steps = Math.max(6, Math.round(curve.getLength() / 0.06));
    return this.add(mat, new TubeGeometry(curve, steps, radius, seg, false));
  }

  /** A hose: the bent tube, and a crimped steel ferrule and a hex nut at each end. */
  hose(mat: Material, steel: Material, pts: V3[], radius: number): this {
    this.tube(mat, pts, radius);
    for (const [a, b] of [
      [0, 1],
      [pts.length - 1, pts.length - 2],
    ]) {
      const p = new Vector3(...pts[a]);
      const d = new Vector3(...pts[b]).sub(p).normalize();
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d);
      this.add(steel, new CylinderGeometry(radius * 1.35, radius * 1.35, radius * 3.2, 10), new Matrix4().compose(p.clone().addScaledVector(d, radius * 2.2), q, new Vector3(1, 1, 1)));
      this.add(steel, new CylinderGeometry(radius * 1.7, radius * 1.7, radius * 1.4, 6), new Matrix4().compose(p, q, new Vector3(1, 1, 1)));
    }
    return this;
  }

  /** A hex bolt head (or nut) at p, standing out along n, across flats d. */
  bolt(mat: Material, p: V3, n: V3, d = 0.03): this {
    const dir = new Vector3(...n).normalize();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir);
    const at = new Vector3(...p).addScaledVector(dir, d * 0.3);
    return this.add(mat, new CylinderGeometry(d * 0.577, d * 0.577, d * 0.6, 6), new Matrix4().compose(at, q, new Vector3(1, 1, 1)));
  }

  /** n bolts on a circle of radius r about c, in the plane square to n (x, y or z), the first at angle a0. */
  boltRing(mat: Material, c: V3, axis: 'x' | 'y' | 'z', sign: number, r: number, n: number, d = 0.03, a0 = 0): this {
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const u = Math.cos(a) * r;
      const v = Math.sin(a) * r;
      const p: V3 = axis === 'x' ? [c[0], c[1] + u, c[2] + v] : axis === 'y' ? [c[0] + u, c[1], c[2] + v] : [c[0] + u, c[1] + v, c[2]];
      const nn: V3 = axis === 'x' ? [sign, 0, 0] : axis === 'y' ? [0, sign, 0] : [0, 0, sign];
      this.bolt(mat, p, nn, d);
    }
    return this;
  }

  get empty(): boolean {
    return this.byMat.size === 0;
  }

  /** One mesh per material. */
  build(name: string, cast = true, receive = true): Group {
    const group = new Group();
    group.name = name;
    for (const [mat, geos] of this.byMat) {
      // Only paint wears at its edges: the others don't carry the attribute.
      if (!mat.userData.edgeWear) for (const g of geos) g.deleteAttribute('edge');
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new Mesh(merged, mat);
      mesh.castShadow = cast && !(mat as Material & { transparent: boolean }).transparent;
      mesh.receiveShadow = receive;
      mesh.name = `${name}:${mat.name || mat.type}`;
      group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.byMat.clear();
    return group;
  }
}

/**
 * Where each point of a part's face is on that face, for paint worn at the
 * edges: per vertex, its two coordinates across the face (metres from the
 * part's own bounding box, on the two axes other than the one the face
 * mostly looks along) and the box's size on those axes. A box's face is that
 * rectangle exactly; a prism's sides and a cylinder's ends come close enough.
 * Done in the part's own frame, before it is placed.
 */
function faceEdges(g: BufferGeometry): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const lo = [b.min.x, b.min.y, b.min.z];
  const size = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
  const out = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const n = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i)), Math.abs(nor.getZ(i))];
    const a = n[0] >= n[1] && n[0] >= n[2] ? 0 : n[1] >= n[2] ? 1 : 2;
    const u = a === 0 ? 1 : 0;
    const v = a === 2 ? 1 : 2;
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    out[i * 4] = p[u] - lo[u];
    out[i * 4 + 1] = p[v] - lo[v];
    out[i * 4 + 2] = size[u];
    out[i * 4 + 3] = size[v];
  }
  g.setAttribute('edge', new BufferAttribute(out, 4));
}

/**
 * A solid prism from a side profile: `points` are (z, y) pairs, extruded
 * across x from x0 to x1, with an optional rounded edge.
 */
export function prismX(points: Array<[number, number]>, x0: number, x1: number, bevel = 0): BufferGeometry {
  // Shape space (u, v) = (-z, y), extruded along +w = +x: a proper rotation, so faces stay outward.
  const shape = new Shape(points.map(([z, y]) => new Vector2(-z, y)));
  const depth = Math.max(1e-3, x1 - x0 - 2 * bevel);
  const geo = new ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 2, curveSegments: 4 });
  const basis = new Matrix4().makeBasis(new Vector3(0, 0, -1), new Vector3(0, 1, 0), new Vector3(1, 0, 0));
  basis.setPosition(x0 + bevel, 0, 0);
  geo.applyMatrix4(basis);
  return geo;
}

/** A surface swept along x from a (z, y) polyline: e.g. the curved face of a blade. */
export function sweepX(points: Array<[number, number]>, x0: number, x1: number, segX = 1): BufferGeometry {
  const rows = points.length;
  const cols = segX + 1;
  const pos = new Float32Array(rows * cols * 3);
  const uv = new Float32Array(rows * cols * 2);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const k = i * cols + j;
      pos[k * 3] = x0 + ((x1 - x0) * j) / segX;
      pos[k * 3 + 1] = points[i][1];
      pos[k * 3 + 2] = points[i][0];
      uv[k * 2] = j / segX;
      uv[k * 2 + 1] = i / (rows - 1);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Planar UVs per vertex from its dominant normal axis, in units of `scale` metres. */
function boxProject(g: BufferGeometry, scale: number): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else if (ax >= az) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv.setXY(i, u / scale, v / scale);
  }
  uv.needsUpdate = true;
}
