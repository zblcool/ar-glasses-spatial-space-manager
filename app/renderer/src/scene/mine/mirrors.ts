import {
  Frustum,
  Group,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Sphere,
  Vector3,
  WebGLRenderTarget,
  type Camera,
  type Intersection,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three';

/**
 * Rear-view mirrors that show what is really behind: each glass is a picture of the
 * scene drawn from the driver's eye reflected through the glass's plane, through
 * the glass as a window (an off-axis frustum), flipped left to right. A flat mirror
 * shows the world at its true size; a convex one a wider field, smaller, bent at
 * its edges. Drawn small, only while the glass is in view, one glass a frame in turn.
 *
 * Frames: the specs are in the machine's own frame (the truck's front unit).
 */
export interface MirrorSpec {
  name: string;
  /** Centre of the glass. */
  at: Vector3;
  /** The way the glass faces (toward the driver). */
  normal: Vector3;
  /** Glass size (m). */
  w: number;
  h: number;
  /** 1: flat. More: convex, its field this much wider than a flat glass's of the same size. */
  widen: number;
}

/** The normal that shows `aim` to an eye at `eye` in a mirror at `at` (the bisector). */
export function aimMirror(at: Vector3, eye: Vector3, aim: Vector3): Vector3 {
  const a = new Vector3().subVectors(eye, at).normalize();
  const b = new Vector3().subVectors(aim, at).normalize();
  return a.add(b).normalize();
}

/** The glass's frame: x right as the driver sees it, y up, z the normal (toward the driver). */
export function mirrorBasis(s: MirrorSpec, out = new Matrix4()): Matrix4 {
  const z = s.normal.clone().normalize();
  const y = new Vector3(0, 1, 0).addScaledVector(z, -z.y).normalize();
  const x = new Vector3().crossVectors(y, z);
  return out.makeBasis(x, y, z).setPosition(s.at);
}

/** How a convex glass bends the picture toward its edges (0: not at all). */
const BEND = 0.22;

interface Glass {
  spec: MirrorSpec;
  local: Matrix4;
  mesh: Mesh;
  rt: WebGLRenderTarget;
  cam: PerspectiveCamera;
  /** World matrix of the glass this frame, and its inverse. */
  world: Matrix4;
  inverse: Matrix4;
}

export class Mirrors {
  /** The glass panes; add to the machine (its frame). */
  readonly group = new Group();
  private readonly glasses: Glass[] = [];
  private next = 0;
  private readonly frustum = new Frustum();
  private readonly sphere = new Sphere();
  private readonly vp = new Matrix4();
  private readonly e = new Vector3();
  /** Pictures drawn so far (for checks). */
  drawn = 0;

  /** `px`: pixels along the glass's longer side. */
  constructor(specs: MirrorSpec[], px = 256) {
    this.group.name = 'adt-mirrors';
    for (const spec of specs) {
      const long = Math.max(spec.w, spec.h);
      const rt = new WebGLRenderTarget(Math.max(16, Math.round((px * spec.w) / long)), Math.max(16, Math.round((px * spec.h) / long)), {
        type: HalfFloatType,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        generateMipmaps: false,
        depthBuffer: true,
      });
      const geo = new PlaneGeometry(spec.w, spec.h, 8, 8);
      // Seen in a mirror, left is right: the picture is drawn as if through the glass from behind it.
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        let u = uv.getX(i) * 2 - 1;
        let v = uv.getY(i) * 2 - 1;
        if (spec.widen > 1) {
          // A convex glass squeezes its edges: the middle of the picture shows larger.
          const k = (1 + BEND * (u * u + v * v)) / (1 + 2 * BEND);
          u *= k;
          v *= k;
        }
        uv.setXY(i, (1 - u) / 2, (v + 1) / 2);
      }
      // A mirror gives back most of the light, a little cool.
      const mesh = new Mesh(geo, new MeshBasicMaterial({ map: rt.texture, color: '#d4d9dc', fog: false }));
      mesh.name = `mirror-${spec.name}`;
      const local = mirrorBasis(spec);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(local);
      // A hair in front of the housing.
      mesh.matrix.multiply(new Matrix4().makeTranslation(0, 0, 0.004));
      this.group.add(mesh);
      const cam = new PerspectiveCamera();
      cam.matrixAutoUpdate = false;
      cam.matrixWorldAutoUpdate = false;
      this.glasses.push({ spec, local, mesh, rt, cam, world: new Matrix4(), inverse: new Matrix4() });
    }
  }

  get specs(): MirrorSpec[] {
    return this.glasses.map((g) => g.spec);
  }

  /**
   * Draw up to `count` of the glasses in the eye camera's view (taking turns), for an eye at
   * `eye` (world), the machine's frame `frame`. `layers`: what the pictures show.
   */
  render(renderer: WebGLRenderer, scene: Scene, view: Camera, eye: Vector3, frame: Matrix4, layers: number, far: number, count = 1): void {
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    const due: Glass[] = [];
    for (let i = 0; i < this.glasses.length && due.length < count; i++) {
      const g = this.glasses[(this.next + i) % this.glasses.length];
      g.world.multiplyMatrices(frame, g.local);
      this.sphere.center.setFromMatrixPosition(g.world);
      this.sphere.radius = Math.hypot(g.spec.w, g.spec.h) / 2;
      if (this.frustum.intersectsSphere(this.sphere)) due.push(g);
    }
    if (!due.length) return;
    this.next = (this.glasses.indexOf(due[due.length - 1]) + 1) % this.glasses.length;
    const prevTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const planes = renderer.clippingPlanes;
    renderer.clippingPlanes = [];
    renderer.autoClear = true;
    // A glass doesn't show itself (or the others: they face the driver, not each other).
    this.group.visible = false;
    for (const g of due) {
      this.place(g, eye, far);
      g.cam.layers.mask = layers;
      renderer.setRenderTarget(g.rt);
      renderer.render(scene, g.cam);
      this.drawn++;
    }
    this.group.visible = true;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = autoClear;
    renderer.clippingPlanes = planes;
  }

  /** Aim a glass's camera: at the eye's reflection, through the glass. */
  private place(g: Glass, eye: Vector3, far: number): void {
    g.inverse.copy(g.world).invert();
    const e = this.e.copy(eye).applyMatrix4(g.inverse);
    const d = Math.max(0.05, e.z);
    const { w, h, widen } = g.spec;
    // At the reflected eye (behind the glass), looking out through it: its right is the glass's left.
    const cam = g.cam;
    cam.matrixWorld.copy(g.world).multiply(new Matrix4().makeBasis(new Vector3(-1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1)).setPosition(e.x, e.y, -d));
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const near = d + 0.003;
    const k = near / d;
    // Off-axis: the glass's edges, seen from the reflected eye (x mirrored); a convex glass as a
    // flat one `widen` times its size (a wider field about its middle, the picture smaller).
    const left = (e.x - (w / 2) * widen) * k;
    const right = (e.x + (w / 2) * widen) * k;
    const bottom = (-(h / 2) * widen - e.y) * k;
    const top = ((h / 2) * widen - e.y) * k;
    cam.near = near;
    cam.far = far;
    cam.projectionMatrix.makePerspective(left, right, top, bottom, near, far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  /**
   * What each glass shows an eye at `eye` (machine frame): rays from the reflected eye through a
   * grid on the glass, the first thing each meets among `targets`, counted by `kind`.
   */
  probe(eye: Vector3, frame: Matrix4, targets: Object3D[], kind: (o: Object3D) => string, grid = 9): Array<{ name: string; widen: number; seen: Record<string, number> }> {
    const ray = new Raycaster();
    ray.layers.enableAll();
    const eyeW = eye.clone().applyMatrix4(frame);
    const hits: Intersection[] = [];
    return this.glasses.map((g) => {
      g.world.multiplyMatrices(frame, g.local);
      g.inverse.copy(g.world).invert();
      const e = eyeW.clone().applyMatrix4(g.inverse);
      const from = new Vector3(e.x, e.y, -e.z).applyMatrix4(g.world);
      const seen: Record<string, number> = {};
      const { w, h, widen } = g.spec;
      for (let i = 0; i < grid; i++)
        for (let j = 0; j < grid; j++) {
          const px = (i / (grid - 1) - 0.5) * w;
          const py = (j / (grid - 1) - 0.5) * h;
          // Where on the glass's plane this ray crosses (a convex glass as a flat one `widen` times its size).
          const q = new Vector3(widen * px, widen * py, 0).applyMatrix4(g.world);
          const dir = new Vector3().subVectors(q, from).normalize();
          ray.set(q, dir);
          ray.far = 60;
          hits.length = 0;
          ray.intersectObjects(targets, true, hits);
          const hit = hits.find((x) => x.object.visible && !x.object.name.startsWith('mirror-'));
          const key = hit ? kind(hit.object) : 'world';
          seen[key] = (seen[key] ?? 0) + 1 / (grid * grid);
        }
      return { name: g.spec.name, widen, seen };
    });
  }

  dispose(): void {
    for (const g of this.glasses) {
      g.rt.dispose();
      g.mesh.geometry.dispose();
      (g.mesh.material as MeshBasicMaterial).dispose();
    }
  }
}
