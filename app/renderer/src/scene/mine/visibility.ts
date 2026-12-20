import { type Intersection, type Matrix4, Mesh, type Object3D, Raycaster, Vector3 } from 'three';
import { EYE_SPACING, maskings, sectorSummary, VTC_RADIUS, type Masking } from './reference';

/**
 * What the machine hides from the seat, after the operator's-field-of-view
 * test of ISO 5006: from the eye point, look at points round a circle of 12 m
 * radius on the ground (and at a standing person's head height); a bearing is
 * masked when the machine is in the way for both eyes. Glass doesn't mask; the
 * cab's posts, the hood, the stack, the blade, the screens and mirrors do.
 *
 * Works on the machine as it stands (its blade where it is), in its own frame:
 * bearings are from straight ahead, + to the left.
 */
export interface FieldOfView {
  /** Degrees per bearing step. */
  step: number;
  /** Eye point in the machine frame (m). */
  eye: [number, number, number];
  /** One flag per bearing, from dead ahead turning left: the ground at 12 m hidden; a person's head (1.5 m) at 12 m hidden. */
  ground: boolean[];
  head: boolean[];
  groundMaskings: Masking[];
  headMaskings: Masking[];
  sectors: { ground: ReturnType<typeof sectorSummary>; head: ReturnType<typeof sectorSummary> };
  /** For each bearing, the nearest ground point the operator can see (m from the eye's foot; 12 = none nearer than the circle). */
  nearest: number[];
}

/** Height of a standing person's head for the second ring (m). */
const HEAD = 1.5;

/** Does an object count as something that blocks the view? */
export function blocks(o: Object3D): boolean {
  if (!(o instanceof Mesh) || !o.visible) return false;
  const name = o.name.toLowerCase();
  if (name.includes('glass') || name.includes('windscreen') || name.includes('ar-')) return false;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  return !mats.every((m) => m.transparent && m.opacity < 0.5 && !m.map);
}

/** `frame`: the machine's frame, when it isn't the object's own (the truck: its front unit's). */
export function fieldOfView(machine: Object3D, eye: Vector3, step = 1, frame?: Matrix4): FieldOfView {
  machine.updateMatrixWorld(true);
  const meshes: Object3D[] = [];
  machine.traverseVisible((o) => {
    if (blocks(o)) meshes.push(o);
  });
  const m = frame ?? machine.matrixWorld;
  const ray = new Raycaster();
  // The machine is drawn on its own layers (cab, overlay screens): test them all.
  ray.layers.enableAll();
  const hits: Intersection[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const dir = new Vector3();
  const side = new Vector3();
  /** Is the machine in the way from local point p to local point q? */
  const hidden = (p: Vector3, q: Vector3) => {
    a.copy(p).applyMatrix4(m);
    b.copy(q).applyMatrix4(m);
    dir.subVectors(b, a);
    const far = dir.length();
    ray.set(a, dir.normalize());
    ray.far = far - 0.05;
    hits.length = 0;
    ray.intersectObjects(meshes, false, hits);
    return hits.length > 0;
  };
  const n = Math.round(360 / step);
  const ground: boolean[] = [];
  const head: boolean[] = [];
  const nearest: number[] = [];
  const eyes = [new Vector3(), new Vector3()];
  const target = new Vector3();
  for (let i = 0; i < n; i++) {
    const t = (i * step * Math.PI) / 180;
    // Bearing t from dead ahead (-z), + to the left (-x).
    const fx = -Math.sin(t);
    const fz = -Math.cos(t);
    side.set(-fz, 0, fx).multiplyScalar(EYE_SPACING / 2);
    eyes[0].copy(eye).add(side);
    eyes[1].copy(eye).sub(side);
    const seen = (r: number, y: number) => {
      target.set(eye.x + fx * r, y, eye.z + fz * r);
      return !hidden(eyes[0], target) || !hidden(eyes[1], target);
    };
    ground.push(!seen(VTC_RADIUS, 0));
    head.push(!seen(VTC_RADIUS, HEAD));
    // Nearest visible ground: out from the machine in 0.5 m steps to the first point seen, then back in 0.1 m steps.
    let r = VTC_RADIUS;
    for (let q = 0.5; q < VTC_RADIUS; q += 0.5) {
      if (seen(q, 0)) {
        r = q;
        while (r - 0.1 > 0 && seen(r - 0.1, 0)) r -= 0.1;
        break;
      }
    }
    nearest.push(Math.round(r * 100) / 100);
  }
  return {
    step,
    eye: [eye.x, eye.y, eye.z],
    ground,
    head,
    groundMaskings: maskings(ground),
    headMaskings: maskings(head),
    sectors: { ground: sectorSummary(ground), head: sectorSummary(head) },
    nearest,
  };
}
