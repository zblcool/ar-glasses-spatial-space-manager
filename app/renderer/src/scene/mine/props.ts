import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Texture,
} from 'three';
import { Builder, xf } from './build';
import type { Kit } from './materials';
import { rng, Simplex } from './noise';
import { DOZER_CREST, PAD, RHO_D, type Terrain } from './terrain';
import { trackMarkTexture } from './textures';
import { lumpyMound } from './traffic';
import { drillRig, lightTower, pickup } from './vehicles';

/** Everything that stands still: spoil in front of the blade, rocks, parked gear, the plant on the far rim. */
export function buildProps(t: Terrain, k: Kit, gravel: Texture, rock: Texture): Group {
  const group = new Group();
  group.name = 'props';
  // Loose spoil: same hue as the bench, a shade darker (fresh, not sun-bleached).
  const dirt = new MeshStandardMaterial({ color: '#b08860', map: gravel, roughness: 1, envMapIntensity: 0.6 });

  // Spoil the blade has been pushing: a heap against it, and windrows off its corners.
  const heap = new Mesh(boxUV(lumpyMound(2.75, 1.3, 1.55, 3), 2.5), dirt);
  heap.position.set(0, -0.08, -6.6);
  heap.castShadow = heap.receiveShadow = true;
  group.add(heap);
  for (const s of [-1, 1]) {
    const w = new Mesh(boxUV(lumpyMound(0.7, 0.45, 1.6, 4 + s), 2.5), dirt);
    w.position.set(s * 2.75, -0.05, -6.0);
    w.rotation.y = s * 0.25;
    w.castShadow = w.receiveShadow = true;
    group.add(w);
  }

  // Track marks: the way the dozer came in, backwards across the bench.
  const marks = new MeshStandardMaterial({ map: trackMarkTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
  marks.map!.repeat.set(1, 34 / 6);
  for (const x of [-1.275, 1.275]) group.add(groundStrip(t, x, 2.2, 36, 0.74, marks));

  group.add(rocks(t, rock));

  const b = new Builder(1.2);
  const place = (x: number, z: number, yaw: number, fn: () => void) => b.at(xf([x, t.height(x, z), z], [0, yaw, 0]), fn);
  // A pickup parked behind on the right, a light tower behind on the left.
  {
    const [x, z] = t.polarToXZ(RHO_D + 9, Math.PI / 2 - 0.08);
    place(x, z, Math.PI / 2 + 0.35, () => pickup(b, k));
  }
  place(-13, 7, 0.5, () => lightTower(b, k));
  {
    const [x, z] = t.polarToXZ(PAD.rho - 6, PAD.theta - 0.16);
    place(x, z, 1.2, () => lightTower(b, k));
  }
  {
    const [x, z] = t.polarToXZ(t.faces[5].crest + 7, Math.PI * 1.5 + 0.1);
    place(x, z, Math.PI, () => lightTower(b, k));
  }
  // Blasthole drill on the bench above, behind left: its mast shows over the edge.
  {
    const [x, z] = t.polarToXZ(t.faces[5].crest + 7, Math.PI / 2 + 0.12);
    place(x, z, 0.1, () => drillRig(b, k));
  }
  // Survey stakes with flagging tape near the edge.
  const wood = new MeshStandardMaterial({ color: '#b39066', roughness: 0.9 });
  const tape = new MeshStandardMaterial({ color: '#ff3d8b', roughness: 0.7, side: DoubleSide });
  for (const [x, z] of [
    [-3.6, -10.2],
    [3.2, -10.8],
    [7.5, -9.8],
    [-8.2, -10.4],
  ]) {
    const y = t.height(x, z);
    b.box(wood, [0.045, 1.3, 0.02], [x, y + 0.6, z], [0.05, x, 0.04]);
    b.add(tape, new PlaneGeometry(0.05, 0.35), xf([x + 0.08, y + 1.15, z], [0, x, 0.9]), true);
  }
  plant(b, t, k, dirt);
  group.add(b.build('props'));
  group.add(powerLine(t));
  return group;
}

/** Processing plant beyond the far rim: mill, crusher, conveyor, silos, stack, stockpile. */
function plant(b: Builder, t: Terrain, k: Kit, dirt: MeshStandardMaterial): void {
  const y0 = t.height(t.plant.x, t.plant.z);
  const at = (x: number, z: number) => [t.plant.x + x, y0, t.plant.z + z] as const;
  const box = (mat: MeshStandardMaterial, size: [number, number, number], x: number, y: number, z: number) => {
    const [px, py, pz] = at(x, z);
    b.box(mat, size, [px, py + y, pz]);
  };
  box(k.concrete, [72, 32, 34], 0, 16, -30);
  box(k.rust, [74, 2.5, 36], 0, 33, -30);
  box(k.white, [28, 22, 22], -70, 11, 25);
  box(k.rust, [30, 2, 24], -70, 23, 25);
  box(k.concrete, [16, 14, 40], 50, 7, 15);
  for (const x of [52, 68]) {
    const [px, py, pz] = at(x, -10);
    b.cyl(k.white, 7, 7, 36, [px, py + 18, pz], [0, 0, 0], 24);
    b.cyl(k.rust, 7.3, 7.3, 2, [px, py + 37, pz], [0, 0, 0], 24);
  }
  {
    const [px, py, pz] = at(34, -62);
    b.cyl(k.concrete, 2.2, 2.6, 72, [px, py + 36, pz], [0, 0, 0], 16);
    b.cyl(k.red, 2.25, 2.25, 5, [px, py + 66, pz], [0, 0, 0], 16);
  }
  for (const x of [90, 112]) {
    const [px, py, pz] = at(x, 30);
    b.cyl(k.white, 9, 9, 11, [px, py + 5.5, pz], [0, 0, 0], 24);
  }
  const [cx, cy, cz] = at(-70, 25);
  const [dx, dy, dz] = at(-20, -14);
  b.beam(k.rust, [cx, cy + 20, cz], [dx, dy + 30, dz], 3.2, 3.2);
  for (let i = 1; i < 4; i++) {
    const f = i / 4;
    const x = cx + (dx - cx) * f;
    const z = cz + (dz - cz) * f;
    b.beam(k.darkSteel, [x, t.height(x, z), z], [x, cy + 20 + (dy + 10 - cy) * f, z], 1, 1);
  }
  const [sx, sy, sz] = at(-130, -10);
  b.add(dirt, new ConeGeometry(40, 25, 32, 1), xf([sx, sy + 12, sz]));
}

/** Power poles and sagging lines along the far rim. */
function powerLine(t: Terrain): Group {
  const g = new Group();
  const b = new Builder(1);
  const poleMat = new MeshStandardMaterial({ color: '#6b5a48', roughness: 0.9 });
  const tops: Vector3[][] = [];
  const rho = t.rimRho + 22;
  for (let th = Math.PI * 1.15; th <= Math.PI * 1.85; th += 0.09) {
    const [x, z] = t.polarToXZ(rho, th);
    const y = t.height(x, z);
    b.cyl(poleMat, 0.18, 0.25, 15, [x, y + 7.5, z], [0, 0, 0], 6);
    b.box(poleMat, [3.4, 0.2, 0.2], [x, y + 14, z], [0, -th, 0]);
    const across = new Vector3(Math.cos(-th), 0, -Math.sin(-th));
    tops.push([-1.5, 0, 1.5].map((o) => new Vector3(x, y + 14.2, z).addScaledVector(across, o)));
  }
  g.add(b.build('poles', false, false));
  const pos: number[] = [];
  for (let i = 0; i + 1 < tops.length; i++) {
    for (let w = 0; w < 3; w++) {
      const a = tops[i][w];
      const c = tops[i + 1][w];
      for (let s = 0; s < 8; s++) {
        const f0 = s / 8;
        const f1 = (s + 1) / 8;
        const sag = (f: number) => -3 * 4 * f * (1 - f) * 0.5;
        pos.push(a.x + (c.x - a.x) * f0, a.y + (c.y - a.y) * f0 + sag(f0), a.z + (c.z - a.z) * f0);
        pos.push(a.x + (c.x - a.x) * f1, a.y + (c.y - a.y) * f1 + sag(f1), a.z + (c.z - a.z) * f1);
      }
    }
  }
  const lg = new BufferGeometry();
  lg.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.add(new LineSegments(lg, new LineBasicMaterial({ color: '#4a4540', transparent: true, opacity: 0.7 })));
  return g;
}

/** Boulders: near ones cast shadows; the rest are scattered over benches and the berm. */
function rocks(t: Terrain, rockTex: Texture): Group {
  const g = new Group();
  const r = rng(404);
  const mat = new MeshStandardMaterial({ vertexColors: true, map: rockTex, roughness: 0.92 });
  const geos = [boulder(1), boulder(2)];
  const near: Matrix4[] = [];
  const far: Matrix4[] = [];
  const add = (x: number, z: number, s: number, list: Matrix4[]) => {
    const y = t.height(x, z);
    const q = new Quaternion().setFromAxisAngle(new Vector3(r() - 0.5, 1, r() - 0.5).normalize(), r() * 6.28);
    list.push(new Matrix4().compose(new Vector3(x, y - s * 0.25, z), q, new Vector3(s * (0.8 + r() * 0.5), s * (0.55 + r() * 0.3), s * (0.8 + r() * 0.5))));
  };
  // On the dozer's bench round it (not under it, not on the road).
  for (let i = 0; i < 70; i++) {
    const x = (r() - 0.5) * 70;
    const z = -12 + r() * 24;
    if (Math.abs(x) < 4 && z > -9 && z < 5) continue;
    const d = Math.hypot(x, z);
    add(x, z, 0.2 + Math.pow(r(), 3) * 0.9, d < 14 ? near : far);
  }
  // Along the berm in front and at the foot of the face behind (rockfall).
  for (let i = 0; i < 60; i++) {
    const th = Math.PI / 2 + (r() - 0.5) * 0.5;
    const [x, z] = t.polarToXZ(DOZER_CREST + 1 + r() * 3, th);
    add(x, z, 0.4 + r() * 0.9, Math.hypot(x, z) < 14 ? near : far);
  }
  for (let i = 0; i < 70; i++) {
    const th = Math.PI / 2 + (r() - 0.5) * 0.9;
    const [x, z] = t.polarToXZ(t.faces[5].toe - 1 - r() * 5, th);
    add(x, z, 0.6 + Math.pow(r(), 2) * 2.2, far);
  }
  // Big blocks across the other benches.
  for (let i = 0; i < 90; i++) {
    const k = Math.floor(r() * 7);
    const th = r() * Math.PI * 2;
    const f = t.faces[k];
    const [x, z] = t.polarToXZ(f.crest + 4 + r() * 6, th);
    add(x, z, 1 + r() * 2.5, far);
  }
  const split = (list: Matrix4[], cast: boolean) => {
    geos.forEach((geo, gi) => {
      const mine = list.filter((_, i) => i % 2 === gi);
      const im = new InstancedMesh(geo, mat, mine.length);
      mine.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = cast;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      g.add(im);
    });
  };
  split(near, true);
  split(far, false);
  return g;
}

/** A craggy boulder with darker crevices (vertex colour) and rock-texture UVs. */
function boulder(seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, 2);
  const n = new Simplex(seed * 31);
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const base = new Color('#94714f');
  for (let i = 0; i < p.count; i++) {
    const v = new Vector3(p.getX(i), p.getY(i), p.getZ(i));
    const k = 1 + 0.22 * n.noise(v.x * 1.4 + v.y, v.z * 1.4) + 0.1 * n.noise(v.x * 4, v.y * 4 + v.z);
    // Flatten a few facets: blasted rock is blocky.
    const f = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
    v.multiplyScalar(k * (0.75 + 0.25 / Math.max(0.6, f)));
    p.setXYZ(i, v.x, v.y, v.z);
    const shade = 0.75 + 0.25 * (k - 0.8) * 2;
    col[i * 3] = base.r * shade;
    col[i * 3 + 1] = base.g * shade;
    col[i * 3 + 2] = base.b * shade;
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A strip lying on the ground along -z..+z at x (decal), following the terrain. */
function groundStrip(t: Terrain, x: number, z0: number, len: number, w: number, mat: MeshStandardMaterial): Mesh {
  const seg = Math.round(len / 0.5);
  const pos = new Float32Array((seg + 1) * 2 * 3);
  const uv = new Float32Array((seg + 1) * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const z = z0 + (len * i) / seg;
    for (let j = 0; j < 2; j++) {
      const xx = x + (j - 0.5) * w;
      const k = i * 2 + j;
      pos[k * 3] = xx;
      pos[k * 3 + 1] = t.height(xx, z) + 0.02;
      pos[k * 3 + 2] = z;
      uv[k * 2] = j;
      uv[k * 2 + 1] = i / seg;
    }
    if (i < seg) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

/** World-space planar UVs (from above) for a mound, so the gravel texture tiles at a sane size. */
function boxUV<T extends BufferGeometry>(g: T, scale: number): T {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / scale;
    uv[i * 2 + 1] = p.getZ(i) / scale;
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}
