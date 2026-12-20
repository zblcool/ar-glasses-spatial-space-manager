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
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Texture,
} from 'three';
import { Builder, xf } from './build';
import type { Blade, Ground } from './ground';
import { sunMapped, type Kit } from './materials';
import { rng, Simplex } from './noise';
import { DOZER_CREST, PAD, RHO_D, type Terrain } from './terrain';
import { overlaps, type Obstacle } from './vehicle';
import { drillRig, lightTower, pickup } from './vehicles';
import { inYard } from './training';

interface Rock {
  x: number;
  z: number;
  y: number;
  /** Size class (the scale it was made at) and its scale per axis. */
  s: number;
  scale: Vector3;
  q: Quaternion;
  /** Footprint radius. */
  r: number;
  mesh: InstancedMesh;
  i: number;
  /** Too big to push: an obstacle. */
  fixed: boolean;
}

interface Stake {
  pivot: Object3D;
  x: number;
  z: number;
  /** 0 standing .. 1 flat. */
  fall: number;
  falling: boolean;
  axis: Vector3;
}

/**
 * Everything else on the ground: spoil the blade was pushing (as loose soil
 * in the ground), boulders (small ones get pushed and rolled, big ones stop
 * the dozer), survey stakes that go down when run over, parked machines,
 * light towers and the plant on the far rim.
 */
export class Props {
  readonly group = new Group();
  /** Things the dozer cannot drive through. */
  readonly obstacles: Obstacle[] = [];
  private readonly rocks: Rock[] = [];
  private near: Rock[] = [];
  private readonly nearAt = new Vector3(Infinity, 0, Infinity);
  private readonly stakes: Stake[] = [];
  private readonly m = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly axis = new Vector3();

  constructor(
    t: Terrain,
    private readonly ground: Ground,
    k: Kit,
    gravel: Texture,
    rock: Texture,
  ) {
    const group = this.group;
    group.name = 'props';
    const dirt = sunMapped(new MeshStandardMaterial({ color: '#b08860', map: gravel, roughness: 1, envMapIntensity: 0.6 }));

    this.heap();

    this.makeRocks(t, rock);

    const b = new Builder(1.2);
    const place = (x: number, z: number, yaw: number, fn: () => void) => b.at(xf([x, t.height(x, z), z], [0, yaw, 0]), fn);
    /** A box obstacle: centre (lz along the machine), half sizes, height. */
    const block = (x: number, z: number, yaw: number, lz: number, hx: number, hz: number, h: number, name: string) => {
      const y = t.height(x, z);
      this.obstacles.push({ x: x + lz * Math.sin(yaw), z: z + lz * Math.cos(yaw), hx, hz, yaw, y0: y - 0.5, y1: y + h, name });
    };
    // A pickup parked behind on the right, light towers about the benches.
    {
      const [x, z] = t.polarToXZ(RHO_D + 9, Math.PI / 2 - 0.08);
      const yaw = Math.PI / 2 + 0.35;
      place(x, z, yaw, () => pickup(b, k));
      block(x, z, yaw, 0, 1.0, 2.75, 2.2, 'pickup');
    }
    const towers: Array<[number, number, number]> = [[-13, 7, 0.5]];
    {
      const [x, z] = t.polarToXZ(PAD.rho - 6, PAD.theta - 0.16);
      towers.push([x, z, 1.2]);
    }
    {
      const [x, z] = t.polarToXZ(t.faces[5].crest + 7, Math.PI * 1.5 + 0.1);
      towers.push([x, z, Math.PI]);
    }
    for (const [x, z, yaw] of towers) {
      place(x, z, yaw, () => lightTower(b, k));
      block(x, z, yaw, -0.5, 1.35, 2.1, 10, 'light tower');
    }
    // Blasthole drill on the bench above, behind left: its mast shows over the edge.
    {
      const [x, z] = t.polarToXZ(t.faces[5].crest + 7, Math.PI / 2 + 0.12);
      place(x, z, 0.1, () => drillRig(b, k));
      block(x, z, 0.1, 0.2, 2.1, 3.45, 18, 'drill');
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
      const sb = new Builder(1.2);
      sb.box(wood, [0.045, 1.3, 0.02], [0, 0.6, 0], [0.05, x, 0.04]);
      sb.add(tape, new PlaneGeometry(0.05, 0.35), xf([0.08, 1.15, 0], [0, x, 0.9]), true);
      const pivot = new Object3D();
      pivot.position.set(x, ground.height(x, z), z);
      pivot.add(sb.build('stake'));
      group.add(pivot);
      this.stakes.push({ pivot, x, z, fall: 0, falling: false, axis: new Vector3(1, 0, 0) });
    }
    plant(b, t, k, dirt);
    group.add(b.build('props'));
    group.add(powerLine(t, this.obstacles));
  }

  /** Spoil the blade has been pushing: a heap just in front of it, windrows off its corners. */
  heap(): void {
    this.ground.addMound(0, -6.95, 2.75, 1.55, 1.3, 0, 3, 0.08);
    for (const s of [-1, 1]) this.ground.addMound(s * 3.15, -6.1, 0.7, 1.6, 0.45, s * 0.25, 4 + s, 0.05);
  }

  /** Top of any rock under (x, z), or -Infinity. */
  supportAt(x: number, z: number): number {
    let top = -Infinity;
    for (const r of this.near) {
      const dx = x - r.x;
      const dz = z - r.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r.r * r.r) continue;
      top = Math.max(top, r.y + r.scale.y * Math.sqrt(1 - d2 / (r.r * r.r)));
    }
    return top;
  }

  /** Rocks in front of the blade get shoved (and roll); stakes in the dozer's path go down. */
  update(dt: number, v: Vector3, yaw: number, y: number, blade: Blade): void {
    if (this.nearAt.distanceToSquared(v) > 9) {
      this.nearAt.copy(v);
      this.near = this.rocks.filter((r) => !r.fixed && Math.hypot(r.x - v.x, r.z - v.z) < 32);
    }
    const touched = new Set<InstancedMesh>();
    const e = (u: number) => blade.yL + (blade.yR - blade.yL) * Math.max(0, Math.min(1, (u + blade.halfW) / (2 * blade.halfW)));
    for (const r of this.near) {
      const px = r.x - blade.cx;
      const pz = r.z - blade.cz;
      const u = px * blade.ux + pz * blade.uz;
      const w = px * blade.vx + pz * blade.vz;
      let moved = false;
      const front = r.r * 0.85 + 0.05;
      if (Math.abs(u) < blade.halfW + r.r * 0.5 && w > -0.6 && w < front) {
        const edge = e(u);
        if (r.y + r.scale.y > edge + 0.05 && r.y < edge + blade.top) {
          const d = front - w;
          r.x += blade.vx * d;
          r.z += blade.vz * d;
          // Roll forward about the blade's line.
          this.turn.setFromAxisAngle(this.axis.set(blade.ux, 0, blade.uz), -d / Math.max(0.2, r.r));
          r.q.premultiply(this.turn);
          moved = true;
        }
      }
      // Ride the ground as the soil changes under it.
      const gy = this.ground.height(r.x, r.z) - r.s * 0.25;
      if (moved || Math.abs(gy - r.y) > 0.005) {
        r.y = gy;
        r.mesh.setMatrixAt(r.i, this.m.compose(this.axis.set(r.x, r.y, r.z), r.q, r.scale));
        touched.add(r.mesh);
      }
    }
    for (const im of touched) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    }
    // Stakes: knocked flat by anything the dozer touches them with.
    for (const st of this.stakes) {
      if (!st.falling && overlaps(v.x, v.z, yaw, y, { x: st.x, z: st.z, r: 0.25, y0: -1e3, y1: 1e3 })) {
        st.falling = true;
        // Down the way the dozer was heading.
        st.axis.set(-Math.cos(yaw), 0, Math.sin(yaw));
      }
      if (st.falling && st.fall < 1) {
        st.fall = Math.min(1, st.fall + dt * 2.2);
        const a = (Math.PI / 2 - 0.08) * st.fall * st.fall;
        st.pivot.quaternion.setFromAxisAngle(st.axis, a);
        st.pivot.position.y = this.ground.height(st.x, st.z);
      }
    }
  }

  /** Boulders: one instanced mesh per shape, each rock movable. */
  private makeRocks(t: Terrain, rockTex: Texture): void {
    const r = rng(404);
    const mat = sunMapped(new MeshStandardMaterial({ vertexColors: true, map: rockTex, roughness: 0.92 }));
    const geos = [boulder(1), boulder(2)];
    const list: Array<Omit<Rock, 'mesh' | 'i'>> = [];
    const add = (x: number, z: number, s: number) => {
      const y = this.ground.height(x, z);
      const q = new Quaternion().setFromAxisAngle(new Vector3(r() - 0.5, 1, r() - 0.5).normalize(), r() * 6.28);
      const scale = new Vector3(s * (0.8 + r() * 0.5), s * (0.55 + r() * 0.3), s * (0.8 + r() * 0.5));
      const rad = Math.max(scale.x, scale.z) * 0.9;
      // Keep the haul roads clear: graders would have.
      const [rho, th] = t.toPolar(x, z);
      if (t.sample(rho, th, x, z).road > 0.2) return;
      // And the training yards.
      if (inYard(x, z)) return;
      list.push({ x, z, y: y - s * 0.25, s, scale, q, r: rad, fixed: rad > 1.5 });
    };
    // On the dozer's bench round it (not under it, not on the road).
    for (let i = 0; i < 70; i++) {
      const x = (r() - 0.5) * 70;
      const z = -12 + r() * 24;
      if (Math.abs(x) < 4 && z > -9 && z < 5) continue;
      add(x, z, 0.2 + Math.pow(r(), 3) * 0.9);
    }
    // Along the berm in front and at the foot of the face behind (rockfall).
    for (let i = 0; i < 60; i++) {
      const th = Math.PI / 2 + (r() - 0.5) * 0.5;
      const [x, z] = t.polarToXZ(DOZER_CREST + 1 + r() * 3, th);
      add(x, z, 0.4 + r() * 0.9);
    }
    for (let i = 0; i < 70; i++) {
      const th = Math.PI / 2 + (r() - 0.5) * 0.9;
      const [x, z] = t.polarToXZ(t.faces[5].toe - 1 - r() * 5, th);
      add(x, z, 0.6 + Math.pow(r(), 2) * 2.2);
    }
    // Big blocks across the other benches.
    for (let i = 0; i < 90; i++) {
      const k = Math.floor(r() * 7);
      const th = r() * Math.PI * 2;
      const f = t.faces[k];
      const [x, z] = t.polarToXZ(f.crest + 4 + r() * 6, th);
      add(x, z, 1 + r() * 2.5);
    }
    geos.forEach((geo, gi) => {
      const mine = list.filter((_, i) => i % 2 === gi);
      const im = new InstancedMesh(geo, mat, mine.length);
      im.name = 'rocks';
      im.userData.label = 'the rocks';
      im.castShadow = true;
      im.receiveShadow = true;
      mine.forEach((rk, i) => {
        im.setMatrixAt(i, this.m.compose(new Vector3(rk.x, rk.y, rk.z), rk.q, rk.scale));
        const rock: Rock = { ...rk, mesh: im, i };
        this.rocks.push(rock);
        if (rock.fixed) this.obstacles.push({ x: rk.x, z: rk.z, r: rk.r * 0.85, y0: rk.y, y1: rk.y + rk.scale.y, name: 'boulder' });
      });
      im.computeBoundingSphere();
      this.group.add(im);
    });
  }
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
function powerLine(t: Terrain, obstacles: Obstacle[]): Group {
  const g = new Group();
  const b = new Builder(1);
  const poleMat = new MeshStandardMaterial({ color: '#6b5a48', roughness: 0.9 });
  const tops: Vector3[][] = [];
  const rho = t.rimRho + 22;
  for (let th = Math.PI * 1.15; th <= Math.PI * 1.85; th += 0.09) {
    const [x, z] = t.polarToXZ(rho, th);
    const y = t.height(x, z);
    b.cyl(poleMat, 0.18, 0.25, 15, [x, y + 7.5, z], [0, 0, 0], 6);
    obstacles.push({ x, z, r: 0.35, y0: y - 1, y1: y + 15, name: 'power pole' });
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

/** A craggy boulder with darker crevices (vertex colour) and rock-texture UVs. */
export function boulder(seed: number): BufferGeometry {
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
