import { Box3, BufferAttribute, BufferGeometry, Group, Matrix3, Matrix4, Mesh, Object3D, Points, Sphere, Vector3, type Material } from 'three';

/** One piece of the model that moves on its own in the exploded view. */
export interface Part {
  obj: Mesh | Points;
  /** Position in its parent at explode = 0. */
  base: Vector3;
  /** How far it moves (in its parent's space) at explode = 1. */
  offset: Vector3;
  /** Its geometry's bounding box (geometry space), for cheap picking. */
  box: Box3;
  label: string;
  /** Is it a solid (looked at when the model is first cut open)? */
  closed?: boolean;
  /** Is the middle of its box in the piece itself, and not in a hole through it (looked at when its name is first shown)? */
  full?: boolean;
}

/** Parts move out to this many times their distance from the model's centre (plus 1) at explode = 1. */
const SPREAD = 1.1;
/** A single-mesh model is split into its connected pieces if it isn't bigger than this. */
const SPLIT_MAX_VERTICES = 800_000;
/** Pieces smaller than this share of the triangles stay put with the biggest piece (scan noise). */
const MIN_PIECE_SHARE = 0.002;
const MAX_PIECES = 256;

/**
 * Finds the parts of a model for the exploded view: every mesh is a part. A
 * model that is one single mesh (typical of OBJ / STL exports) is first split
 * into its connected pieces, so it can still come apart if it was built from
 * separate pieces. Each part gets its own copy of its material, so one part
 * can be highlighted.
 *
 * Direction: from the model's centre to the part's centre, unless the part or
 * one of its ancestors sets `userData.explode` (a vector in the model's space,
 * used by the demo model for a clean axial explode).
 */
export function findParts(root: Object3D): Part[] {
  root.updateMatrixWorld(true);
  const meshes = collect(root);
  if (meshes.length === 1 && meshes[0] instanceof Mesh) splitIntoPieces(meshes[0]);

  root.updateMatrixWorld(true);
  const objs = collect(root);
  const rootInv = new Matrix4().copy(root.matrixWorld).invert();
  const modelBox = new Box3().setFromObject(root);
  const centre = modelBox.getCenter(new Vector3());

  // Where each part goes at explode = 1, in the model's (root) space.
  const target = new Map<Object3D, Vector3>();
  const box = new Box3();
  for (const o of objs) {
    const preset = presetDirection(o, root);
    if (preset) {
      target.set(o, preset);
      continue;
    }
    box.setFromObject(o).applyMatrix4(rootInv);
    target.set(o, box.getCenter(new Vector3()).sub(centre).multiplyScalar(SPREAD));
  }

  const parts: Part[] = [];
  let n = 0;
  for (const o of objs) {
    // A part inside another part already moves with it: only add the difference.
    const move = target.get(o)!.clone();
    for (let a = o.parent; a && a !== root; a = a.parent) {
      const t = target.get(a);
      if (t) {
        move.sub(t);
        break;
      }
    }
    // Model-space vector → the part's parent space (keeps scale, so not transformDirection).
    const toParent = new Matrix4().copy(rootInv).multiply(o.parent!.matrixWorld).invert();
    const offset = move.applyMatrix3(new Matrix3().setFromMatrix4(toParent));
    o.material = cloneMaterial(o.material);
    const g = o.geometry as BufferGeometry;
    if (!g.boundingBox) g.computeBoundingBox();
    parts.push({ obj: o, base: o.position.clone(), offset, box: g.boundingBox!.clone(), label: labelFor(o, ++n) });
  }
  return parts;
}

function collect(root: Object3D): Array<Mesh | Points> {
  const out: Array<Mesh | Points> = [];
  root.traverse((o) => {
    if ((o instanceof Mesh || o instanceof Points) && o.geometry?.attributes?.position) out.push(o);
  });
  return out;
}

function presetDirection(o: Object3D, root: Object3D): Vector3 | null {
  for (let a: Object3D | null = o; a && a !== root.parent; a = a.parent) {
    const v = a.userData.explode;
    if (v instanceof Vector3) return v.clone();
  }
  return null;
}

function labelFor(o: Object3D, n: number): string {
  for (let a: Object3D | null = o; a; a = a.parent) {
    if (a.name && !/^(mesh|object|group|node|scene|root)?[_\s-]*\d*$/i.test(a.name)) return a.name.replace(/_/g, ' ');
  }
  return `Part ${n}`;
}

function cloneMaterial(m: Material | Material[]): Material | Material[] {
  return Array.isArray(m) ? m.map((x) => x.clone()) : m.clone();
}

/**
 * Replace a single mesh with one mesh per connected piece. The pieces share
 * the original vertex attributes and only get their own index, so this is
 * cheap. Vertices at the same position count as connected (UV seams split
 * vertices in most exports).
 */
function splitIntoPieces(mesh: Mesh): void {
  const g = mesh.geometry as BufferGeometry;
  const pos = g.attributes.position;
  if (Array.isArray(mesh.material) || g.morphAttributes.position || pos.count > SPLIT_MAX_VERTICES) return;
  const index = g.index;
  const tris = Math.floor((index ? index.count : pos.count) / 3);
  if (tris < 2) return;
  const vert = (i: number) => (index ? index.getX(i) : i);

  // Weld by position: canonical id per vertex.
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox!;
  const ext = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) || 1;
  const q = 1e6 / ext;
  const canon = new Int32Array(pos.count);
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round((pos.getX(i) - bb.min.x) * q)},${Math.round((pos.getY(i) - bb.min.y) * q)},${Math.round((pos.getZ(i) - bb.min.z) * q)}`;
    let c = seen.get(key);
    if (c === undefined) seen.set(key, (c = i));
    canon[i] = c;
  }
  seen.clear();

  // Union-find over the triangles' corners.
  const parent = new Int32Array(pos.count);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let t = 0; t < tris; t++) {
    const a = find(canon[vert(3 * t)]);
    const b = find(canon[vert(3 * t + 1)]);
    const c = find(canon[vert(3 * t + 2)]);
    if (a !== b) parent[b] = a;
    const a2 = find(a);
    if (a2 !== find(c)) parent[find(c)] = a2;
  }

  // Triangles per piece.
  const pieceOf = new Map<number, number[]>();
  for (let t = 0; t < tris; t++) {
    const r = find(canon[vert(3 * t)]);
    let list = pieceOf.get(r);
    if (!list) pieceOf.set(r, (list = []));
    list.push(t);
  }
  if (pieceOf.size < 2) return;
  const pieces = [...pieceOf.values()].sort((a, b) => b.length - a.length);
  const minTris = Math.max(12, tris * MIN_PIECE_SHARE);
  const kept = pieces.filter((p, i) => i < MAX_PIECES && p.length >= minTris);
  if (kept.length < 2) return;
  // Crumbs and the overflow stay with the biggest piece.
  for (const p of pieces) if (!kept.includes(p)) kept[0].push(...p);

  const big = pos.count > 65535;
  const group = new Group();
  group.name = mesh.name;
  group.position.copy(mesh.position);
  group.quaternion.copy(mesh.quaternion);
  group.scale.copy(mesh.scale);
  const v = new Vector3();
  kept.forEach((list, i) => {
    const idx = big ? new Uint32Array(list.length * 3) : new Uint16Array(list.length * 3);
    const box = new Box3();
    let k = 0;
    for (const t of list) {
      for (let c = 0; c < 3; c++) {
        const vi = vert(3 * t + c);
        idx[k++] = vi;
        box.expandByPoint(v.fromBufferAttribute(pos, vi));
      }
    }
    const piece = new BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) piece.setAttribute(name, attr);
    piece.setIndex(new BufferAttribute(idx, 1));
    // computeBoundingBox() would scan every vertex of the shared attribute, not just this piece's.
    piece.boundingBox = box;
    piece.boundingSphere = box.getBoundingSphere(new Sphere());
    const m = new Mesh(piece, mesh.material);
    m.name = `${mesh.name || 'Part'} ${i + 1}`;
    group.add(m);
  });
  mesh.parent?.add(group);
  // The original geometry is not disposed: its attributes now belong to the pieces.
  mesh.removeFromParent();
}

