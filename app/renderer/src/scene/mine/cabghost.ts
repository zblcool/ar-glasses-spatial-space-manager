import { AdditiveBlending, Color, FrontSide, Matrix4, Mesh, MeshBasicMaterial, Vector3, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { GLARE } from './materials';

/** Dev: the reflections turned up (1 as glass does), to find them in a test's frame. */
export const GHOST_GAIN = { value: 1 };

/**
 * The cab's backlit dials and screens seen in its glass after dark, as they are in a real cab at
 * night: each pane is a weak mirror. Each lit thing is drawn again as its mirror image through a
 * pane's plane (where a plane mirror puts the image, so it sits right from any eye and moves
 * as the head moves), only where the eye's line to it passes through the pane (nowhere from outside
 * the cab), as bright as the glass reflects at that angle: Fresnel's 4 % face on, more at a slant
 * (a raked windscreen over the dash reflects it at a slant), off both faces of the glass. It adds
 * light, so by day the bright world behind drowns it, as it does a real one: MineScene draws it only
 * at dusk and night, in the cab you sit in, so daylight costs no draw calls.
 */
export class GlassGhosts {
  readonly ghosts: Mesh[] = [];
  private readonly pairs: Array<{ src: Mesh; pane: Pane; uniforms: GhostUniforms }> = [];
  private readonly panes: Pane[] = [];
  private readonly inv = new Matrix4();
  private readonly layerFrom: Mesh;

  /**
   * `glass`: the cab's glass materials (each pane a quad of its merged mesh). A lit thing is mirrored
   * in a pane only if its image can be seen through it from about where the head is (the cab's middle,
   * moved a hand or two each way), so the dozer's dash, too low for its upright windscreen, is not.
   */
  constructor(
    private readonly machine: Object3D,
    glass: Material[],
  ) {
    machine.updateMatrixWorld(true);
    this.inv.copy(machine.matrixWorld).invert();
    const sources: Mesh[] = [];
    let first: Mesh | null = null;
    machine.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      if (glass.includes(m.material as Material)) {
        first ??= m;
        const pos = m.geometry.getAttribute('position');
        const toMachine = this.inv.clone().multiply(m.matrixWorld);
        for (let q = 0; q + 6 <= pos.count; q += 6) {
          const c = [0, 1, 2, 5].map((i) => new Vector3().fromBufferAttribute(pos, q + i).applyMatrix4(toMachine));
          const n = new Vector3().subVectors(c[1], c[0]).cross(new Vector3().subVectors(c[3], c[0])).normalize();
          this.panes.push({ corners: c, normal: n, mirror: mirrorThrough(n, c[0]), name: (m.material as Material).name });
        }
      }
      if ((m.material as MeshStandardMaterial)?.userData?.backlit) sources.push(m);
    });
    if (!first) throw new Error('no cab glass');
    this.layerFrom = first;
    // About where the head is: the cab's middle (the glass's centre), and a hand or two each way.
    const mid = new Vector3();
    for (const p of this.panes) for (const c of p.corners) mid.add(c);
    mid.divideScalar(this.panes.length * 4);
    const heads: Vector3[] = [];
    for (const dx of [-0.3, 0, 0.3]) for (const dy of [0, 0.3]) for (const dz of [-0.3, 0, 0.3]) heads.push(mid.clone().add(new Vector3(dx, dy, dz)));
    for (const src of sources) {
      src.geometry.computeBoundingBox();
      const bb = src.geometry.boundingBox!;
      const toMachine = this.inv.clone().multiply(src.matrixWorld);
      const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(toMachine));
      for (const pane of this.panes) {
        if (!pts.some((p) => heads.some((h) => seenThrough(pane, h, p.clone().applyMatrix4(pane.mirror))))) continue;
        this.pairs.push({ src, pane, uniforms: this.ghostOf(src) });
      }
    }
  }

  private ghostOf(src: Mesh): GhostUniforms {
    const sm = src.material as MeshStandardMaterial;
    const uniforms: GhostUniforms = { uC: { value: [new Vector3(), new Vector3(), new Vector3(), new Vector3()] }, uN: { value: new Vector3() }, uGlare: GLARE, uGain: GHOST_GAIN };
    const mat = new MeshBasicMaterial({ map: sm.emissiveMap, color: new Color(0, 0, 0), transparent: true, blending: AdditiveBlending, depthWrite: false, side: FrontSide, fog: false });
    mat.name = 'glass-ghost';
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGhostW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvGhostW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uC[4];\nuniform vec3 uN;\nuniform float uGlare;\nuniform float uGain;\nvarying vec3 vGhostW;')
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          // Only through the pane: where the eye's line to the image crosses the glass's plane, inside its edges.
          vec3 dG = vGhostW - cameraPosition;
          float den = dot(dG, uN);
          if (abs(den) < 1e-6) discard;
          float tG = dot(uC[0] - cameraPosition, uN) / den;
          if (tG <= 0.0 || tG >= 1.0) discard;
          vec3 hG = cameraPosition + dG * tG;
          float e0 = dot(cross(uC[1] - uC[0], hG - uC[0]), uN);
          float e1 = dot(cross(uC[2] - uC[1], hG - uC[1]), uN);
          float e2 = dot(cross(uC[3] - uC[2], hG - uC[2]), uN);
          float e3 = dot(cross(uC[0] - uC[3], hG - uC[3]), uN);
          if (min(min(e0, e1), min(e2, e3)) < 0.0 && max(max(e0, e1), max(e2, e3)) > 0.0) discard;
          float cosG = abs(den) / length(dG);
          float fG = 0.04 + 0.96 * pow(1.0 - cosG, 5.0);
          // Both faces of the glass (their images a few millimetres apart): 2F / (1 + F).
          float fres = 2.0 * fG / (1.0 + fG) * uGlare * uGain;`,
        )
        .replace('#include <opaque_fragment>', 'outgoingLight *= fres;\n#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => 'glass-ghost';
    const g = new Mesh(src.geometry, mat);
    g.name = `${sm.name || 'screen'}:ghost`;
    g.matrixAutoUpdate = false;
    g.frustumCulled = false;
    g.visible = false;
    g.renderOrder = 1;
    this.machine.add(g);
    this.ghosts.push(g);
    return uniforms;
  }

  /** Show them (dark, in this cab) or not; each frame, before drawing. */
  update(on: boolean): void {
    for (const g of this.ghosts) g.visible = on;
    if (!on) return;
    const m = this.machine.matrixWorld;
    this.inv.copy(m).invert();
    this.pairs.forEach(({ src, pane, uniforms }, i) => {
      const g = this.ghosts[i];
      const sm = src.material as MeshStandardMaterial;
      pane.corners.forEach((c, j) => uniforms.uC.value[j].copy(c).applyMatrix4(m));
      uniforms.uN.value.copy(pane.normal).transformDirection(m);
      // Its mirror image: the source in the machine's frame, through the pane's plane.
      g.matrix.multiplyMatrices(pane.mirror, this.inv.clone().multiply(src.matrixWorld));
      g.layers.mask = this.layerFrom.layers.mask;
      (g.material as MeshBasicMaterial).color.copy(sm.emissive).multiplyScalar(sm.emissiveIntensity);
    });
  }

  /** Dev: the cab's panes and which lit thing shows in which (pane index, its glass, the thing). */
  describe(): { panes: number; pairs: string[] } {
    return { panes: this.panes.length, pairs: this.pairs.map(({ src, pane }) => `${(src.material as Material).name || 'screen'} in ${pane.name || 'glass'} ${this.panes.indexOf(pane)}`) };
  }
}

interface Pane {
  corners: Vector3[];
  normal: Vector3;
  mirror: Matrix4;
  name: string;
}

interface GhostUniforms {
  uC: { value: Vector3[] };
  uN: { value: Vector3 };
  uGlare: { value: number };
  uGain: { value: number };
}

/** The mirror through the plane at `a` with normal `n`: x' = x - 2 (n.x - n.a) n. */
function mirrorThrough(n: Vector3, a: Vector3): Matrix4 {
  const k = 2 * n.dot(a);
  return new Matrix4().set(
    1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, k * n.x,
    -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, k * n.y,
    -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, k * n.z,
    0, 0, 0, 1,
  );
}

/** Whether the line from the eye `e` to the point `p` crosses the pane between them, inside its edges. */
function seenThrough(pane: Pane, e: Vector3, p: Vector3): boolean {
  const n = pane.normal;
  const d = p.clone().sub(e);
  const den = d.dot(n);
  if (Math.abs(den) < 1e-9) return false;
  const t = pane.corners[0].clone().sub(e).dot(n) / den;
  if (t <= 0 || t >= 1) return false;
  const h = e.clone().addScaledVector(d, t);
  const s = pane.corners.map((c, i) => {
    const c1 = pane.corners[(i + 1) % 4];
    return c1.clone().sub(c).cross(h.clone().sub(c)).dot(n);
  });
  return Math.min(...s) >= 0 || Math.max(...s) <= 0;
}
