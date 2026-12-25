import { type InstancedMesh, type Matrix4, type Mesh, type Object3D, StaticDrawUsage, type Vector3 } from 'three';
import type { MineScene } from '../mine/MineScene';

/**
 * What of the mine is worth drawing on the holo table. The pit is built to be sat in: every bolt of
 * three machines, the ground to a quarter of a metre. On the table a metre of it is a few pixels, so
 * most of its thousand things are smaller than one of them. Each frame this leaves out what is too
 * small to see or lies outside the disc, and draws the ground with as few columns as the eye can't
 * tell; close by, everything is back.
 */
export class TableLod {
  /** Off: everything drawn, as in the cab (to compare). */
  on = true;
  /** Things less than this many pixels across aren't drawn. */
  least = 2;
  /** ... and less than this many throw no shadow. */
  leastCast = 5;
  /** The ground's columns are doubled as long as they stay under this many pixels. */
  column = 9;
  /** Under so many pixels a metre, the fine ground round the machine driven isn't told from the pit's own. */
  patch = 4;
  /** What the last frame came to. */
  readonly count = { things: 0, small: 0, shadeless: 0, outside: 0, level: 0, patch: true };
  private readonly hidden: Object3D[] = [];
  private readonly masks: number[] = [];
  private readonly shadeless: Object3D[] = [];
  private readonly sizes = new WeakMap<Object3D, { version: number; r: number }>();
  private readonly eye = { x: 0, y: 0, z: 0 };

  /**
   * Once a frame, the mine updated and the table placed: choose. `eye`: the viewer, in the mine;
   * `focal`: pixels to a metre a metre away; the disc's middle and radius in the mine.
   */
  prepare(mine: MineScene, eye: Vector3, focal: number, x: number, y: number, z: number, radius: number): void {
    const c = this.count;
    this.hidden.length = this.shadeless.length = 0;
    c.things = c.small = c.outside = c.shadeless = 0;
    // (Both eyes, and the shadows, are drawn from these: see begin().)
    mine.scene.updateMatrixWorld();
    const perMetre = focal / Math.hypot(eye.x - x, eye.y - y, eye.z - z);
    c.level = this.on ? mine.tableGround(perMetre, this.column) : mine.tableGround(Infinity, 1);
    c.patch = !this.on || perMetre > this.patch;
    if (!this.on) return;
    Object.assign(this.eye, { x: eye.x, y: eye.y, z: eye.z });
    this.walk(mine.scene, focal, x, z, radius);
  }

  private walk(o: Object3D, focal: number, x: number, z: number, radius: number): void {
    if (!o.visible) return;
    const mesh = o as Mesh & Partial<InstancedMesh>;
    if (mesh.isMesh && mesh.frustumCulled !== false) {
      this.count.things++;
      const geo = mesh.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      let ball = geo.boundingSphere!;
      if (mesh.isInstancedMesh) {
        if (!mesh.boundingSphere) mesh.computeBoundingSphere!();
        ball = mesh.boundingSphere!;
      }
      const e = o.matrixWorld.elements;
      const { x: bx, y: by, z: bz } = ball.center;
      const px = e[0] * bx + e[4] * by + e[8] * bz + e[12];
      const py = e[1] * bx + e[5] * by + e[9] * bz + e[13];
      const pz = e[2] * bx + e[6] * by + e[10] * bz + e[14];
      const s = scaleOf(o.matrixWorld);
      const r = ball.radius * s;
      // (What stands just outside may still throw its shadow in.)
      if (Math.hypot(px - x, pz - z) > radius + r + (mesh.castShadow ? 6 : 0)) {
        this.hidden.push(o);
        this.count.outside++;
      } else {
        const size = mesh.isInstancedMesh ? this.instance(mesh as InstancedMesh) * s : r;
        const near = Math.max(1, Math.hypot(px - this.eye.x, py - this.eye.y, pz - this.eye.z) - (mesh.isInstancedMesh ? r : 0));
        const wide = (2 * size * focal) / near;
        if (wide < this.least) {
          this.hidden.push(o);
          this.count.small++;
        } else if (wide < this.leastCast && mesh.castShadow) {
          this.shadeless.push(o);
          this.count.shadeless++;
        }
      }
    }
    for (const k of o.children) this.walk(k, focal, x, z, radius);
  }

  /** How far the largest of a mesh's instances reaches; infinitely if they move or come and go, so that they are always drawn. */
  private instance(m: InstancedMesh): number {
    if (m.instanceMatrix.usage !== StaticDrawUsage) return Infinity;
    const known = this.sizes.get(m);
    if (known?.version === m.instanceMatrix.version) return known.r;
    // Changed since it was measured: it isn't still, whatever it says.
    let r = Infinity;
    if (!known) {
      r = 0;
      const a = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) for (let k = 0; k < 3; k++) r = Math.max(r, Math.hypot(a[i * 16 + k * 4], a[i * 16 + k * 4 + 1], a[i * 16 + k * 4 + 2]));
      const b = m.geometry.boundingSphere!;
      r *= b.radius + b.center.length();
      if (r === 0) r = Infinity;
    }
    this.sizes.set(m, { version: m.instanceMatrix.version, r });
    return r;
  }

  /** Before an eye's picture: what was left out put where no camera sees it (nor the sun's). */
  begin(mine: MineScene): void {
    for (const [i, o] of this.hidden.entries()) {
      this.masks[i] = o.layers.mask;
      o.layers.mask = 0;
    }
    for (const o of this.shadeless) o.castShadow = false;
    mine.scene.matrixWorldAutoUpdate = false;
    mine.tablePatch(this.count.patch);
  }

  /** After it: all as it was. */
  end(mine: MineScene): void {
    for (const [i, o] of this.hidden.entries()) o.layers.mask = this.masks[i];
    for (const o of this.shadeless) o.castShadow = true;
    mine.scene.matrixWorldAutoUpdate = true;
    mine.tablePatch(true);
  }
}

function scaleOf(m: Matrix4): number {
  const e = m.elements;
  return Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
}
