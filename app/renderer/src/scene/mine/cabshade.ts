import { BufferAttribute, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';

/**
 * The sky's light in a cab. The pit's light comes as the sun (shadowed) and the sky and ground round
 * it (the environment map), and the environment map knows nothing of the roof: inside, every
 * surface was lit as if out in the open, so the cab looked lit from within and its glass showed
 * little of the world. Here each vertex inside the cab gets how much of the sky and ground it sees
 * through the glass (a sky-view factor, weighted by how it faces each direction): the roof and the
 * floor and the panels under the sills block, the glass lets through. The cab's materials then scale
 * the environment's light by it. A little is kept everywhere, for the light the cab's own surfaces
 * bounce about.
 *
 * Pure geometry, no rays against meshes: the cab as a box with its glass bands (its front leaning
 * back with height), which is what blocks most of the sky; the posts and the glass's tint as a share of
 * what the glass band passes (CAB_GLASS).
 */
export interface CabBox {
  floor: number;
  roof: number;
  /** Half-width at the glass. */
  x: number;
  /** Front glass line at height y (leaning back), and the rear wall. */
  zFront: (y: number) => number;
  zRear: number;
  /** Lowest glass on each face (the top is the roof). */
  sill: { front: number; side: number; rear: number };
  /** The cab's middle across the machine, when it isn't on the centre line (the excavator's, on the left). */
  cx?: number;
  /** A window in the roof, across from x0 to x1 (from the cab's middle) and z0 to z1 (an excavator's, to look up at the bucket). */
  roofGlass?: { x0: number; x1: number; z0: number; z1: number };
}

/** Light the cab's own surfaces bounce about: the least a surface in it gets of the sky's share. */
export const CAB_BOUNCE = 0.16;
/**
 * What the glass band lets through: tinted cab glass passes about three quarters of the light, and the
 * posts, door frames and bonded black bands cover about a seventh of the band.
 */
export const CAB_GLASS = 0.75 * 0.85;

const DIRS: Vector3[] = (() => {
  const n = 96;
  const out: Vector3[] = [];
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    out.push(new Vector3(Math.cos(g * i) * r, y, Math.sin(g * i) * r));
  }
  return out;
})();

/** Whether a point is inside the cab (with a margin for the shell's own faces). */
export function inCab(p: Vector3, c: CabBox, margin = 0.03): boolean {
  return p.y > c.floor - margin && p.y < c.roof + margin && Math.abs(p.x - (c.cx ?? 0)) < c.x + margin && p.z > c.zFront(p.y) - margin && p.z < c.zRear + margin;
}

/** Does a ray from p along d leave the cab through glass? */
function throughGlass(p: Vector3, d: Vector3, c: CabBox): boolean {
  const px = p.x - (c.cx ?? 0);
  let t = Infinity;
  let face = '';
  const hit = (tt: number, f: string) => {
    if (tt > 1e-4 && tt < t) {
      t = tt;
      face = f;
    }
  };
  if (d.y > 0) hit((c.roof - p.y) / d.y, 'roof');
  if (d.y < 0) hit((c.floor - p.y) / d.y, 'floor');
  if (d.x > 0) hit((c.x - px) / d.x, 'side');
  if (d.x < 0) hit((-c.x - px) / d.x, 'side');
  if (d.z > 0) hit((c.zRear - p.z) / d.z, 'rear');
  if (d.z < 0) hit((c.zFront(p.y) - p.z) / d.z, 'front');
  if (face === 'roof' && c.roofGlass) {
    const g = c.roofGlass;
    const x = px + d.x * t;
    const z = p.z + d.z * t;
    return x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1;
  }
  if (face === 'roof' || face === 'floor' || !face) return false;
  const y = p.y + d.y * t;
  const top = c.roof - 0.07;
  return y < top && y > (face === 'front' ? c.sill.front : face === 'rear' ? c.sill.rear : c.sill.side);
}

/** How much of the sky and ground a surface at p facing n sees from in the cab (1 outside it). */
export function skyView(p: Vector3, n: Vector3, c: CabBox): number {
  if (!inCab(p, c)) return 1;
  let seen = 0;
  let all = 0;
  for (const d of DIRS) {
    const w = d.dot(n);
    if (w <= 0) continue;
    all += w;
    if (throughGlass(p, d, c)) seen += w;
  }
  const v = all > 0 ? (seen / all) * CAB_GLASS : 1;
  return CAB_BOUNCE + (1 - CAB_BOUNCE) * v;
}

/**
 * Give every mesh under root (built in the cab's frame) a `skyView` attribute and its materials the
 * shader that scales the environment's light by it. Materials are copied for these meshes (others
 * share the originals); glowing, glass and see-through ones are left alone, as they change at run
 * time or let the light through. Returns the vertices inside the cab and their mean sky view.
 */
export function shadeCab(root: Object3D, c: CabBox): { inside: number; mean: number } {
  const copies = new Map<Material, Material>();
  const p = new Vector3();
  const n = new Vector3();
  let inside = 0;
  let sum = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || (mesh as { isInstancedMesh?: boolean }).isInstancedMesh) return;
    const mat = mesh.material;
    if (Array.isArray(mat) || !(mat as MeshStandardMaterial).isMeshStandardMaterial || skip(mat as MeshStandardMaterial)) return;
    const g = mesh.geometry as BufferGeometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    if (!pos || !nor) return;
    const vis = new Float32Array(pos.count);
    let any = false;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i).normalize();
      vis[i] = skyView(p, n, c);
      if (vis[i] < 1) {
        any = true;
        inside++;
        sum += vis[i];
      }
    }
    if (!any) return;
    g.setAttribute('skyView', new BufferAttribute(vis, 1));
    let copy = copies.get(mat);
    if (!copy) {
      copy = shaded(mat as MeshStandardMaterial);
      copies.set(mat, copy);
    }
    mesh.material = copy;
  });
  return { inside, mean: inside ? sum / inside : 1 };
}

function skip(m: MeshStandardMaterial): boolean {
  return m.transparent || m.opacity < 1 || !!m.emissiveMap || m.emissive.getHex() !== 0 || m.userData.noSkyView === true;
}

/** A copy of the material whose environment light is scaled by the vertices' sky view. */
function shaded(orig: MeshStandardMaterial): MeshStandardMaterial {
  const m = orig.clone();
  m.userData = { ...orig.userData, skyView: true };
  const prevCompile = orig.onBeforeCompile;
  const prevKey = orig.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prevCompile.call(orig, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float skyView;\nvarying float vSkyView;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyView = skyView;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSkyView;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n\tiblIrradiance *= vSkyView;\n\tirradiance *= vSkyView;\n\t#if defined( RE_IndirectSpecular )\n\t\tradiance *= vSkyView;\n\t#endif');
  };
  m.customProgramCacheKey = () => `sky:${prevKey.call(orig)}`;
  return m;
}
