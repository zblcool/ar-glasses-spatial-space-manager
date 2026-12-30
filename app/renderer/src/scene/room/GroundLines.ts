import { BufferAttribute, BufferGeometry, Color, DoubleSide, type IUniform, Matrix4, Mesh, Scene, ShaderMaterial, Vector2, Vector3 } from 'three';
import { DISC_R, type HoloTable } from './HoloTable';

/**
 * Bands of light laid over the hologram's ground: the road before a truck, the way a run went, the
 * ways people and pickups take in a scenario, what is drawn by hand. Points are the mine's; a band
 * is cut at the disc's edge, and shows through faintly where the ground is in front of it.
 */

export interface GroundLine {
  /** x, y, z of its points (mine frame), and how many there are. */
  pts: ArrayLike<number>;
  n: number;
  colour: string;
  /** How wide on either side of its middle: metres of the mine, but at least so many radians to the eye. */
  wide: number;
  thin: number;
  /** Arrows running the way it goes (1), or none. */
  arrows?: number;
  /** How strong it is (1). */
  strength?: number;
  /** When each point was passed (s): what comes after `now` is faint, and it glows where `now` is. */
  times?: ArrayLike<number>;
}

/** What all the bands share: the picture of the mine they are laid over, where the hologram is. */
export class GroundLayer {
  readonly scene = new Scene();
  readonly uniforms: Record<string, IUniform> = {
    tMine: { value: null },
    tMineDepth: { value: null },
    tRoomDepth: { value: null },
    uPx: { value: new Vector2() },
    uDiscFromMine: { value: new Matrix4() },
    uRoomFromDisc: { value: new Matrix4() },
    uScale: { value: 1 },
    uTime: { value: 0 },
    uRim: { value: 0 },
    uEye: { value: new Vector3() },
  };

  /** Once a frame. `eye`: the viewer (room frame). */
  update(dt: number, table: HoloTable, eye: Vector3): void {
    const u = this.uniforms;
    u.uTime.value += dt;
    (u.uDiscFromMine.value as Matrix4).copy(table.discFromMine);
    (u.uRoomFromDisc.value as Matrix4).copy(table.roomFromDisc);
    u.uScale.value = table.scale;
    u.uRim.value = table.style === 'real' ? 1 : 0.35;
    (u.uEye.value as Vector3).copy(eye);
  }
}

const VERTEX = /* glsl */ `
attribute vec3 across; attribute vec3 run; attribute vec4 look; attribute vec2 size;
uniform mat4 uDiscFromMine; uniform mat4 uRoomFromDisc; uniform float uScale; uniform vec3 uEye;
varying float vSide; varying float vLeft; varying float vAt; varying vec2 vDisc; varying float vHalf; varying vec4 vLook; varying float vStrength;
void main() {
  // As wide as it is meant to be, but never too thin to see.
  vec3 mid = (uRoomFromDisc * uDiscFromMine * vec4(position, 1.0)).xyz;
  float wide = max(size.x, distance(mid, uEye) * abs(size.y) * uScale);
  vec4 disc = uDiscFromMine * vec4(position + across * wide, 1.0);
  disc.y += 0.003 + 0.3 / uScale;
  vDisc = disc.xz;
  vSide = run.z; vLeft = run.x; vAt = run.y; vHalf = wide;
  vLook = vec4(look.rgb, floor(look.a)); vStrength = fract(look.a) * 2.0;
  gl_Position = projectionMatrix * viewMatrix * uRoomFromDisc * disc;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tMine; uniform sampler2D tMineDepth; uniform sampler2D tRoomDepth; uniform vec2 uPx; uniform mat4 projectionMatrix; uniform float uTime; uniform float uShow; uniform float uNow; uniform float uRim;
varying float vSide; varying float vLeft; varying float vAt; varying vec2 vDisc; varying float vHalf; varying vec4 vLook; varying float vStrength;
float away(float z) { float a = projectionMatrix[2][2], b = projectionMatrix[3][2]; return b / (z * 2.0 - 1.0 + a); }
void main() {
  float r = length(vDisc);
  if (r > ${DISC_R.toFixed(3)}) discard;
  vec2 uv = gl_FragCoord.xy * uPx;
  // (Something of the room stands before it: a screen's panel, seen from behind.)
  if (texture2D(tRoomDepth, uv).r < gl_FragCoord.z) discard;
  // Behind the ground (a bench's edge, a wall) it shows through, faintly.
  float hidden = texture2D(tMine, uv).a > 0.05 ? smoothstep(0.012, 0.05, away(gl_FragCoord.z) - away(texture2D(tMineDepth, uv).r)) : 0.0;
  // Arrows, running on.
  float x = abs(vSide);
  float step_ = vHalf * 7.0;
  float k = fract((vLeft - x * vHalf * 1.3) / step_ + uTime * 0.9);
  float w = fwidth(vLeft / step_) + 0.02;
  float arrow = smoothstep(0.0, w, k) * (1.0 - smoothstep(0.42, 0.42 + w, k)) * vLook.a;
  float edge = 1.0 - smoothstep(1.0 - max(fwidth(vSide), 0.01) * 1.5, 1.0, x);
  // Of a run: still to come it is faint; just gone by, it glows.
  float timed = step(0.0, vAt);
  float gone = mix(1.0, smoothstep(-0.05, 0.05, uNow - vAt), timed);
  float glow = timed * gone * exp(-max(uNow - vAt, 0.0) / 2.5);
  float a = (0.80 + 0.20 * arrow) * edge * mix(1.0, 0.42, hidden) * uShow * vStrength * mix(0.26, 1.0, gone) * (1.0 - smoothstep(${(DISC_R - 0.05).toFixed(3)}, ${DISC_R.toFixed(3)}, r));
  // A dark rim, for the bright ground of the pit as it is.
  float rim = smoothstep(0.62, 0.78, x);
  vec3 c = mix(pow(vLook.rgb, vec3(1.15)) * 0.9, vec3(2.2), max(arrow * mix(0.35, 1.0, gone), glow));
  gl_FragColor = vec4(mix(c, vec3(0.02, 0.03, 0.04), rim * uRim), a);
}`;

/** One set of bands, shown and hidden together. */
export class GroundLines {
  /** 0: gone, 1: shown. */
  readonly show: IUniform = { value: 0 };
  /** The moment of the run (s), for bands with times. */
  readonly now: IUniform = { value: 0 };
  private readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly index: Uint32Array;
  private readonly colour = new Color();
  /** Points laid (for the tests). */
  count = 0;

  /** For at most `max` points. A later set is drawn over the earlier ones. */
  constructor(layer: GroundLayer, private readonly max: number) {
    const g = new BufferGeometry();
    // Two corners a point: where it is, which way across; how much is left from there, when it was passed, which side; its colour with arrows and strength; its widths.
    for (const [name, size] of [['position', 3], ['across', 3], ['run', 3], ['look', 4], ['size', 2]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(max * 2 * size), size));
    this.index = new Uint32Array(max * 6);
    g.setIndex(new BufferAttribute(this.index, 1));
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({ uniforms: { ...layer.uniforms, uShow: this.show, uNow: this.now }, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, toneMapped: false, vertexShader: VERTEX, fragmentShader: FRAGMENT }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = layer.scene.children.length;
    layer.scene.add(this.mesh);
  }

  /** Towards shown or not, in about 0.3 s. */
  fade(dt: number, on: boolean): void {
    this.show.value += ((on ? 1 : 0) - this.show.value) * (1 - Math.exp(-dt * 9));
    this.mesh.visible = this.count > 1 && this.show.value > 0.01;
  }

  get visible(): boolean {
    return this.mesh.visible;
  }

  /** Lay these bands in place of the ones before (those that no longer fit are left out). */
  set(lines: readonly GroundLine[]): void {
    const g = this.mesh.geometry;
    const [at, across, run, look, size] = ['position', 'across', 'run', 'look', 'size'].map((k) => g.attributes[k].array as Float32Array);
    let [c, faces] = [0, 0];
    for (const l of lines) {
      const { pts: p, n } = l;
      if (n < 2) continue;
      if (c + n > this.max) break;
      this.colour.set(l.colour);
      const strength = Math.min(0.995, l.strength ?? 0.995) / 2;
      let left = 0;
      for (let i = n - 1; i >= 0; i--) {
        const [a, b] = [Math.max(0, i - 1) * 3, Math.min(n - 1, i + 1) * 3];
        const [dx, dz] = [p[b] - p[a], p[b + 2] - p[a + 2]];
        const long = Math.hypot(dx, dz) || 1;
        if (i < n - 1) left += Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]);
        for (const s of [-1, 1]) {
          const k = (c + i) * 2 + (s > 0 ? 1 : 0);
          at.set([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], k * 3);
          across.set([(-dz / long) * s, 0, (dx / long) * s], k * 3);
          run.set([left, l.times ? l.times[i] : -1, s], k * 3);
          look.set([this.colour.r, this.colour.g, this.colour.b, (l.arrows ? 1 : 0) + strength], k * 4);
          size.set([l.wide, l.thin], k * 2);
        }
        if (i < n - 1) {
          const v = (c + i) * 2;
          this.index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], faces);
          faces += 6;
        }
      }
      c += n;
    }
    this.count = c;
    for (const k of ['position', 'across', 'run', 'look', 'size']) g.attributes[k].needsUpdate = true;
    g.index!.needsUpdate = true;
    g.setDrawRange(0, faces);
  }
}
