import { DoubleSide, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, WebGLRenderer, type Object3D, type Scene } from 'three';

/**
 * Silhouettes for regression: a machine alone, drawn flat white on black from a fixed place in its
 * own frame, as a bit mask. Light, paint, dust and the rest of the pit don't enter into it, so the
 * same model gives the same mask every run; a change to its shape (a post moved, a part lost, a
 * cylinder through the hood) shows as pixels that differ. From the seat the glass is left out: what
 * is drawn is what hides the world (posts, dash, hood, blade).
 */
export interface SilhouetteView {
  name: string;
  /** The machine: only it is drawn. */
  machine: Object3D;
  /** The frame the eye and the aim are in (the machine's, or a part of it). */
  frame: Object3D;
  eye: [number, number, number];
  look: [number, number, number];
  /** Vertical field of view (deg). */
  fov: number;
}

export interface Silhouette {
  name: string;
  w: number;
  h: number;
  /** Pixels on. */
  on: number;
  /** Run lengths, alternating off and on from the top-left, row by row. */
  rle: string;
}

export const SILHOUETTE_SIZE = { w: 192, h: 108 };

/** Draw each view's mask (a second, small renderer of its own; the scene is put back after). */
export function silhouettes(scene: Scene, views: SilhouetteView[], w = SILHOUETTE_SIZE.w, h = SILHOUETTE_SIZE.h): Silhouette[] {
  const r = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: false });
  r.setPixelRatio(1);
  r.setSize(w, h, false);
  r.setClearColor(0x000000, 1);
  const white = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
  const cam = new PerspectiveCamera(50, w / h, 0.05, 200);
  // Every layer: the cab and the machine may be on their own (the two-pass render).
  cam.layers.enableAll();
  const buf = new Uint8Array(w * h * 4);
  const gl = r.getContext();
  const saved = { background: scene.background, fog: scene.fog, override: scene.overrideMaterial, autoUpdate: scene.matrixWorldAutoUpdate };
  const out: Silhouette[] = [];
  const m = new Matrix4();
  const p = new Vector3();
  try {
    scene.background = null;
    scene.fog = null;
    scene.overrideMaterial = white;
    scene.updateMatrixWorld(true);
    for (const v of views) {
      const hidden = isolate(scene, v.machine);
      v.frame.updateWorldMatrix(true, false);
      m.copy(v.frame.matrixWorld);
      cam.fov = v.fov;
      cam.updateProjectionMatrix();
      cam.position.set(...v.eye).applyMatrix4(m);
      cam.up.set(0, 1, 0).transformDirection(m);
      cam.lookAt(p.set(...v.look).applyMatrix4(m));
      cam.updateMatrixWorld(true);
      r.render(scene, cam);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      for (const o of hidden) o.visible = true;
      out.push(encode(v.name, buf, w, h));
    }
  } finally {
    scene.background = saved.background;
    scene.fog = saved.fog;
    scene.overrideMaterial = saved.override;
    white.dispose();
    r.dispose();
    r.forceContextLoss();
  }
  return out;
}

/** Hide all but the machine (and the glass in it); returns what was hidden, to show again. */
function isolate(scene: Scene, machine: Object3D): Object3D[] {
  const keep = new Set<Object3D>();
  for (let o: Object3D | null = machine; o; o = o.parent) keep.add(o);
  const hidden: Object3D[] = [];
  const inside = (o: Object3D): boolean => {
    for (let q: Object3D | null = o; q; q = q.parent) if (q === machine) return true;
    return false;
  };
  scene.traverse((o) => {
    if (!o.visible || o === scene || keep.has(o)) return;
    if (!inside(o)) {
      // Only the top of a branch that isn't on the machine's line needs hiding.
      if (o.parent && keep.has(o.parent)) {
        o.visible = false;
        hidden.push(o);
      }
      return;
    }
    const mat = (o as Mesh).material;
    const see = (x: unknown): boolean => {
      const mm = x as { transparent?: boolean; opacity?: number } | undefined;
      return !!mm && (mm.transparent === true || (mm.opacity ?? 1) < 1);
    };
    if ((o as Mesh).isMesh && (Array.isArray(mat) ? mat.every(see) : see(mat))) {
      o.visible = false;
      hidden.push(o);
    }
  });
  return hidden;
}

function encode(name: string, buf: Uint8Array, w: number, h: number): Silhouette {
  const runs: number[] = [];
  let cur = 0;
  let n = 0;
  let on = 0;
  // readPixels is bottom-up: walk the rows top-down.
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) {
      const bit = buf[(y * w + x) * 4] > 127 ? 1 : 0;
      on += bit;
      if (bit === cur) n++;
      else {
        runs.push(n);
        cur = bit;
        n = 1;
      }
    }
  }
  runs.push(n);
  return { name, w, h, on, rle: runs.join(',') };
}

/** Unpack a mask's bits (for comparing two). */
export function decodeSilhouette(s: Pick<Silhouette, 'w' | 'h' | 'rle'>): Uint8Array {
  const bits = new Uint8Array(s.w * s.h);
  let i = 0;
  let cur = 0;
  for (const t of s.rle.split(',')) {
    const n = +t;
    if (cur) bits.fill(1, i, i + n);
    i += n;
    cur ^= 1;
  }
  return bits;
}
