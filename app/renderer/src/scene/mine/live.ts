/**
 * The instructor watching live (block 13): what the operator sees, sent to the console a few times a
 * second as a small picture, with where they look; and the instructor pointing at something in it,
 * which shows in the operator's view as an AR marker there.
 *
 * - The picture is the frame just drawn (the left eye's half in stereo), scaled down to 400 px wide,
 *   as a JPEG: only while a console asks for it (it asks again every couple of seconds while its
 *   live view is open, so a console closed or gone stops it).
 * - Each picture keeps the camera it was drawn with (the last few), so a point clicked on it is a ray
 *   from where the eye was then: to the first machine it meets, else to the ground.
 * - The marker: a ring standing up at the point, a beam over it to see it from afar, a ring on the
 *   ground round its foot; drawn over everything (overlay layer), pulsing, for 10 s.
 */
import {
  AdditiveBlending,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  RingGeometry,
  Vector2,
  Vector3,
  type Camera,
  type Object3D,
} from 'three';

/** How often a picture goes (s), its width (px), how long a request keeps it going (s). */
export const LIVE_EVERY = 0.2;
export const LIVE_W = 400;
export const LIVE_HOLD = 5;
/** How long the instructor's marker stays (s). */
export const POINT_FOR = 10;

export interface LiveFrame {
  kind: 'frame';
  /** Its number (a point clicked on it names it), the run's clock. */
  id: number;
  t: number;
  /** The picture: a JPEG data URL; its size. */
  img: string;
  w: number;
  h: number;
  /** Where the operator looks: in words, and the head's yaw (+ left) and pitch (+ up) in the cab (deg). */
  look: string;
  yaw: number;
  pitch: number;
  view: string;
  machine: string;
}

/** What the operator looks at, in words, from the head's turn in the cab (rad: yaw + left, pitch + up). */
export function lookWords(yaw: number, pitch: number, view: string): string {
  if (view !== 'cab') return `${view} view`;
  const y = (yaw * 180) / Math.PI;
  const p = (pitch * 180) / Math.PI;
  const a = Math.abs(y);
  const side = y > 0 ? 'left' : 'right';
  if (a > 120) return `behind, over the ${side} shoulder`;
  if (p < -28 && a < 50) return 'down: the controls and the display';
  if (a > 60) return `out of the ${side} side`;
  if (a > 22) return `ahead ${side}`;
  return p < -12 ? 'ahead, down at the blade or the ground in front' : 'ahead';
}

export class LiveView {
  /** The run's clock until which the console wants pictures. */
  private until = -1;
  private last = -1;
  private n = 0;
  private readonly canvas: HTMLCanvasElement | null = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  /** The cameras of the last pictures (by id): world matrix and inverse projection. */
  private readonly cams: Array<{ id: number; world: Matrix4; projInv: Matrix4 }> = [];
  /** Frames sent (tests and the HUD). */
  sent = 0;

  readonly marker = new Group();
  private readonly mats: MeshBasicMaterial[] = [];
  private pointT = -100;
  /** Where the instructor last pointed (null: nowhere yet) and what at. */
  point: Vector3 | null = null;
  pointWhat = '';

  constructor(overlayLayer: number) {
    const m = (c: string, o: number) => {
      const mat = new MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: DoubleSide, blending: AdditiveBlending });
      this.mats.push(mat);
      return mat;
    };
    const ring = new Mesh(new RingGeometry(0.55, 0.75, 48), m('#ff4fd8', 0.95));
    ring.name = 'instructor-ring';
    const beam = new Mesh(new CylinderGeometry(0.06, 0.06, 14, 8, 1, true), m('#ff4fd8', 0.45));
    beam.position.y = 7.8;
    const foot = new Mesh(new RingGeometry(1.1, 1.3, 48), m('#ff4fd8', 0.7));
    foot.rotation.x = -Math.PI / 2;
    foot.name = 'instructor-foot';
    for (const o of [ring, beam, foot]) {
      o.renderOrder = 30;
      o.layers.set(overlayLayer);
      this.marker.add(o);
    }
    this.marker.name = 'instructor-point';
    this.marker.visible = false;
  }

  /** The console asks for pictures (again): for the next few seconds. */
  want(t: number, on: boolean): void {
    this.until = on ? t + LIVE_HOLD : -1;
  }

  get on(): boolean {
    return this.until >= 0;
  }

  /**
   * Right after the frame is drawn: a picture of it, if one is due and wanted (null otherwise).
   * `src` the canvas drawn to; `stereo`: side by side (the left half taken); `cam` the camera drawn with.
   */
  capture(t: number, src: HTMLCanvasElement, stereo: boolean, cam: Camera, look: Omit<LiveFrame, 'kind' | 'id' | 't' | 'img' | 'w' | 'h'>): LiveFrame | null {
    if (t > this.until) {
      this.until = -1;
      return null;
    }
    if (t - this.last < LIVE_EVERY && t >= this.last) return null;
    const c = this.canvas;
    if (!c || !src.width || !src.height) return null;
    this.last = t;
    const sw = stereo ? src.width / 2 : src.width;
    const sh = src.height;
    const w = LIVE_W;
    const h = Math.round((w * sh) / sw);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(src, 0, 0, sw, sh, 0, 0, w, h);
    const id = ++this.n;
    this.cams.push({ id, world: cam.matrixWorld.clone(), projInv: cam.projectionMatrixInverse.clone() });
    if (this.cams.length > 40) this.cams.shift();
    this.sent++;
    return { kind: 'frame', id, t, img: c.toDataURL('image/jpeg', 0.62), w, h, ...look };
  }

  /**
   * The instructor pointed at (u, v) on picture `id` (0..1 across and down): where that is in the mine,
   * the first of `targets` the line meets or else the ground (`height`), within 400 m; nothing nearer
   * than `near` (in the cab: its own glass and pillars). Null: the line meets nothing (the sky).
   */
  locate(id: number, u: number, v: number, targets: Object3D[], height: (x: number, z: number) => number, near = 0.3): { at: Vector3; what: string } | null {
    const c = this.cams.find((k) => k.id === id) ?? this.cams[this.cams.length - 1];
    if (!c) return null;
    const ndc = new Vector2(u * 2 - 1, 1 - v * 2);
    const o = new Vector3().setFromMatrixPosition(c.world);
    const d = new Vector3(ndc.x, ndc.y, 0.5).applyMatrix4(c.projInv).applyMatrix4(c.world).sub(o).normalize();
    let best: { at: Vector3; what: string } | null = null;
    let bestD = 400;
    const ray = new Raycaster(o, d, near, 400);
    ray.layers.enableAll();
    for (const hit of ray.intersectObjects(targets, true)) {
      if (!(hit.object as Mesh).isMesh || !hit.object.visible || hit.distance >= bestD) continue;
      let p: Object3D | null = hit.object;
      let name = '';
      while (p && !name) {
        if (p.userData.label) name = p.userData.label;
        p = p.parent;
      }
      best = { at: hit.point.clone(), what: name || 'that spot' };
      bestD = hit.distance;
      break;
    }
    // The ground: march out along the line until it goes under, then halve back.
    let prev = 0;
    for (let s = 0.5; s < bestD; s += Math.min(2, 0.2 + s * 0.05)) {
      const x = o.x + d.x * s;
      const z = o.z + d.z * s;
      if (o.y + d.y * s <= height(x, z)) {
        let a = prev;
        let b = s;
        for (let k = 0; k < 20; k++) {
          const m = (a + b) / 2;
          if (o.y + d.y * m <= height(o.x + d.x * m, o.z + d.z * m)) b = m;
          else a = m;
        }
        const at = o.clone().addScaledVector(d, b);
        at.y = height(at.x, at.z);
        best = { at, what: 'the ground' };
        break;
      }
      prev = s;
    }
    return best;
  }

  /** Show the marker at `at` (from now, for POINT_FOR s). */
  show(t: number, at: Vector3, what: string): void {
    this.point = at.clone();
    this.pointWhat = what;
    this.pointT = t;
    this.marker.position.copy(at);
    this.marker.visible = true;
  }

  /** Each frame: the marker pulses and faces the eye; gone after its time. */
  update(t: number, eye: Vector3, ground: number): void {
    const age = t - this.pointT;
    if (!this.marker.visible) return;
    if (age > POINT_FOR || age < 0) {
      this.marker.visible = false;
      return;
    }
    const [ring, , foot] = this.marker.children;
    // The ring 1.2 m over the point, turned to the eye; bigger the further it is, to stay findable.
    const far = Math.max(1, eye.distanceTo(this.marker.position) / 12);
    ring.position.set(0, 1.2 * far, 0);
    ring.scale.setScalar(far * (1 + 0.15 * Math.sin(age * 6)));
    ring.lookAt(eye);
    foot.position.y = ground - this.marker.position.y + 0.05;
    foot.scale.setScalar(far);
    const fade = Math.min(1, (POINT_FOR - age) / 1.5);
    this.mats[0].opacity = 0.95 * fade;
    this.mats[1].opacity = 0.45 * fade;
    this.mats[2].opacity = 0.7 * fade;
  }

  get pointing(): boolean {
    return this.marker.visible;
  }
}
