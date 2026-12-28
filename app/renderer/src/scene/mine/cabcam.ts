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
  Sphere,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from 'three';

/**
 * Cameras on a machine shown on its cab's monitor: each looks at ground the seat can't see (behind the
 * counterweight, along the right side), and the monitor shows them side by side, mirrored like a mirror
 * (left in the picture is the operator's left), as such monitors usually are. A picture is drawn only
 * while the monitor is in the eye's view, one camera a frame in turn, so out of sight they cost nothing.
 */
export interface CabCamSpec {
  name: string;
  /** Where it sits and what it looks at, in the machine's frame (the frame given to render()). */
  at: [number, number, number];
  look: [number, number, number];
  /** Vertical field of view (deg). */
  fov: number;
}

export interface CabCamMonitor {
  /** Middle of the screen's face, in the machine's frame, the way it faces (yaw about y, rad; 0 = +z), and its size (m). */
  at: [number, number, number];
  yaw: number;
  w: number;
  h: number;
}

export class CabCams {
  /** The screen's pictures; add to the machine's frame. */
  readonly group = new Group();
  readonly cams: PerspectiveCamera[] = [];
  readonly rt: WebGLRenderTarget;
  /** Pictures drawn so far (for checks). */
  drawn = 0;
  private next = 0;
  private readonly local: Matrix4[] = [];
  private readonly world = new Matrix4();
  private readonly frustum = new Frustum();
  private readonly sphere = new Sphere();
  private readonly vp = new Matrix4();
  private readonly screen: Vector3;
  private readonly radius: number;

  constructor(
    readonly specs: CabCamSpec[],
    monitor: CabCamMonitor,
    px = 320,
  ) {
    this.group.name = 'cab-cameras';
    const n = specs.length;
    const aspect = monitor.w / n / monitor.h;
    this.rt = new WebGLRenderTarget(px, Math.max(16, Math.round((px * monitor.h) / monitor.w)), {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
    });
    const mat = new MeshBasicMaterial({ map: this.rt.texture, color: '#c8ccd0', fog: false, toneMapped: true });
    const s = Math.sin(monitor.yaw);
    const c = Math.cos(monitor.yaw);
    for (let i = 0; i < n; i++) {
      // Each camera's strip of the screen, its picture mirrored left to right within the strip.
      const geo = new PlaneGeometry(monitor.w / n, monitor.h);
      const uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setX(j, (i + 1 - uv.getX(j)) / n);
      const mesh = new Mesh(geo, mat);
      mesh.name = `cab-camera-${specs[i].name}`;
      const off = (i + 0.5) * (monitor.w / n) - monitor.w / 2;
      mesh.position.set(monitor.at[0] + off * c, monitor.at[1], monitor.at[2] - off * s);
      mesh.rotation.y = monitor.yaw;
      this.group.add(mesh);
      const cam = new PerspectiveCamera(specs[i].fov, aspect, 0.2, 400);
      cam.matrixAutoUpdate = false;
      cam.matrixWorldAutoUpdate = false;
      const m = new Matrix4().lookAt(new Vector3(...specs[i].at), new Vector3(...specs[i].look), new Vector3(0, 1, 0)).setPosition(...specs[i].at);
      this.local.push(m);
      this.cams.push(cam);
    }
    this.screen = new Vector3(...monitor.at);
    this.radius = Math.hypot(monitor.w, monitor.h) / 2;
    this.monitor = monitor;
  }

  private readonly monitor: CabCamMonitor;
  /** How the pictures sit on the screen now: their scale and where their middle is (m, along the screen's right, up, out). */
  fitted = { scale: 1, right: 0, up: 0 };

  /**
   * Shrink the pictures (about the screen's middle) to `scale` and move their middle `right` and `up` across the
   * screen and `out` off it (m): for a monitor that shows them in part of its screen (exmonitor.ts).
   */
  fit(scale: number, right: number, up: number, out = 0): void {
    const m = this.monitor;
    const c = Math.cos(m.yaw);
    const s = Math.sin(m.yaw);
    const [px, py, pz] = m.at;
    const g = this.group;
    g.matrixAutoUpdate = false;
    // T(P + offset) · Ry(yaw) · S(scale) · Ry(-yaw) · T(-P).
    const ry = new Matrix4().makeRotationY(m.yaw);
    const sc = new Matrix4().makeScale(scale, scale, scale);
    const back = new Matrix4().makeTranslation(-px, -py, -pz);
    g.matrix
      .makeTranslation(px + right * c + out * s, py + up, pz - right * s + out * c)
      .multiply(ry)
      .multiply(sc)
      .multiply(ry.clone().transpose())
      .multiply(back);
    g.matrixWorldNeedsUpdate = true;
    this.fitted = { scale, right, up };
  }

  /** Each camera's world matrix for the machine's frame `frame` (also kept on the cameras). */
  place(frame: Matrix4): void {
    for (let i = 0; i < this.cams.length; i++) {
      const cam = this.cams[i];
      cam.matrixWorld.multiplyMatrices(frame, this.local[i]);
      cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    }
  }

  /** Draw the next camera's picture if the screen is in `view` (the machine's frame `frame`). */
  render(renderer: WebGLRenderer, scene: Scene, view: Camera, frame: Matrix4, layers: number, far: number): boolean {
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    this.sphere.center.copy(this.screen).applyMatrix4(this.world.copy(frame));
    this.sphere.radius = this.radius;
    if (!this.frustum.intersectsSphere(this.sphere)) return false;
    this.place(frame);
    const i = this.next;
    this.next = (this.next + 1) % this.cams.length;
    const cam = this.cams[i];
    cam.far = far;
    cam.updateProjectionMatrix();
    cam.layers.mask = layers;
    const w = this.rt.width / this.cams.length;
    const prevTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const planes = renderer.clippingPlanes;
    renderer.clippingPlanes = [];
    renderer.autoClear = true;
    this.rt.viewport.copy(this.strip.set(i * w, 0, w, this.rt.height));
    this.rt.scissor.copy(this.strip);
    this.rt.scissorTest = true;
    const shown = this.group.visible;
    this.group.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, cam);
    this.group.visible = shown;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = autoClear;
    renderer.clippingPlanes = planes;
    this.drawn++;
    return true;
  }

  private readonly strip = new Vector4();

  /** Is the world point p in camera i's picture? */
  sees(i: number, p: Vector3): boolean {
    const cam = this.cams[i];
    cam.updateProjectionMatrix();
    const q = p.clone().applyMatrix4(cam.matrixWorldInverse);
    if (q.z > -cam.near) return false;
    const v = q.applyMatrix4(cam.projectionMatrix);
    return Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
  }

  dispose(): void {
    this.rt.dispose();
  }
}
