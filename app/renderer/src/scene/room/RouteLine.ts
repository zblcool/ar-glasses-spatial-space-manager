import { BufferAttribute, BufferGeometry, Color, DoubleSide, type IUniform, Matrix4, Mesh, Scene, ShaderMaterial, Vector2, Vector3 } from 'three';
import { DISC_R, type HoloTable, KINDS } from './HoloTable';

/** The road a machine has before it, laid over the hologram's ground: a band of light with arrows running the way it goes; faint where the ground is in front of it. */

const MAX = 420;
/** Written again this often (s): the machine moves on. */
const EVERY = 0.1;

export class RouteLine {
  readonly scene = new Scene();
  readonly uniforms: Record<string, IUniform> = {
    tMine: { value: null },
    tMineDepth: { value: null },
    uPx: { value: new Vector2() },
    uDiscFromMine: { value: new Matrix4() },
    uRoomFromDisc: { value: new Matrix4() },
    uScale: { value: 1 },
    uTime: { value: 0 },
    uShow: { value: 0 },
    uRim: { value: 0 },
    uColour: { value: new Color() },
    uEye: { value: new Vector3() },
  };
  private readonly pts = new Float32Array(MAX * 3);
  private readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private since = EVERY;
  private of: string | null = null;
  /** Points of the road shown (for the tests). */
  count = 0;

  constructor() {
    const g = new BufferGeometry();
    // Two corners a point: where it is, which way across, and how much road is left from there.
    g.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 6), 3));
    g.setAttribute('across', new BufferAttribute(new Float32Array(MAX * 6), 3));
    g.setAttribute('left', new BufferAttribute(new Float32Array(MAX * 2), 1));
    const index: number[] = [];
    for (let i = 0; i < MAX - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setIndex(index);
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
attribute vec3 across; attribute float left;
uniform mat4 uDiscFromMine; uniform mat4 uRoomFromDisc; uniform float uScale; uniform vec3 uEye;
varying vec2 vAt; varying float vLeft; varying vec2 vDisc; varying float vHalf;
void main() {
  // As wide as a lane's middle, but never too thin to see.
  vec3 mid = (uRoomFromDisc * uDiscFromMine * vec4(position, 1.0)).xyz;
  float wide = max(1.5, distance(mid, uEye) * 0.0034 * uScale);
  vec4 disc = uDiscFromMine * vec4(position + across * wide, 1.0);
  disc.y += 0.003 + 0.3 / uScale;
  vDisc = disc.xz;
  vAt = vec2(dot(across, across) > 0.0 ? (gl_VertexID % 2 == 0 ? -1.0 : 1.0) : 0.0, 0.0);
  vLeft = left; vHalf = wide;
  gl_Position = projectionMatrix * viewMatrix * uRoomFromDisc * disc;
}`,
        fragmentShader: /* glsl */ `
uniform sampler2D tMine; uniform sampler2D tMineDepth; uniform vec2 uPx; uniform mat4 projectionMatrix; uniform float uTime; uniform float uShow; uniform float uRim; uniform vec3 uColour;
varying vec2 vAt; varying float vLeft; varying vec2 vDisc; varying float vHalf;
float away(float z) { float a = projectionMatrix[2][2], b = projectionMatrix[3][2]; return b / (z * 2.0 - 1.0 + a); }
void main() {
  float r = length(vDisc);
  if (r > ${DISC_R.toFixed(3)}) discard;
  vec2 uv = gl_FragCoord.xy * uPx;
  // Behind the ground (a bench's edge, a wall) it shows through, faintly.
  float hidden = texture2D(tMine, uv).a > 0.05 ? smoothstep(0.012, 0.05, away(gl_FragCoord.z) - away(texture2D(tMineDepth, uv).r)) : 0.0;
  // Arrows, running on.
  float x = abs(vAt.x);
  float step_ = vHalf * 7.0;
  float k = fract((vLeft - x * vHalf * 1.3) / step_ + uTime * 0.9);
  float w = fwidth(vLeft / step_) + 0.02;
  float arrow = smoothstep(0.0, w, k) * (1.0 - smoothstep(0.42, 0.42 + w, k));
  float edge = 1.0 - smoothstep(1.0 - max(fwidth(vAt.x), 0.01) * 1.5, 1.0, x);
  float a = (0.80 + 0.20 * arrow) * edge * mix(1.0, 0.42, hidden) * uShow * (1.0 - smoothstep(${(DISC_R - 0.05).toFixed(3)}, ${DISC_R.toFixed(3)}, r));
  // A dark rim, for the bright ground of the pit as it is.
  float rim = smoothstep(0.62, 0.78, x);
  gl_FragColor = vec4(mix(mix(pow(uColour, vec3(1.15)) * 0.9, vec3(2.2), arrow), vec3(0.02, 0.03, 0.04), rim * uRim), a);
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.scene.add(this.mesh);
  }

  /** Once a frame: the road of the machine `id` (null: none). `eye`: the viewer (room frame). */
  update(dt: number, table: HoloTable, id: string | null, eye: Vector3): void {
    const u = this.uniforms;
    u.uTime.value += dt;
    this.since += dt;
    const show = table.show > 0.95 && id ? 1 : 0;
    u.uShow.value += (show - u.uShow.value) * (1 - Math.exp(-dt * 9));
    if (id && (id !== this.of || this.since >= EVERY)) {
      if (id !== this.of) u.uShow.value = 0;
      this.of = id;
      this.since = 0;
      this.lay(table.way(id, this.pts));
      const unit = table.unit(id);
      if (unit) (u.uColour.value as Color).set(KINDS[unit.kind].colour);
    } else if (!id && u.uShow.value < 0.02) {
      this.of = null;
      this.count = 0;
    }
    this.mesh.visible = this.count > 1 && u.uShow.value > 0.01;
    (u.uDiscFromMine.value as Matrix4).copy(table.discFromMine);
    (u.uRoomFromDisc.value as Matrix4).copy(table.roomFromDisc);
    u.uScale.value = table.scale;
    u.uRim.value = table.style === 'real' ? 1 : 0.35;
    (u.uEye.value as Vector3).copy(eye);
  }

  private lay(n: number): void {
    this.count = n;
    if (n < 2) return;
    const p = this.pts;
    const g = this.mesh.geometry;
    const at = g.attributes.position.array as Float32Array;
    const across = g.attributes.across.array as Float32Array;
    const left = g.attributes.left.array as Float32Array;
    let to = 0;
    for (let i = n - 1; i >= 0; i--) {
      const [a, b] = [Math.max(0, i - 1) * 3, Math.min(n - 1, i + 1) * 3];
      const [dx, dz] = [p[b] - p[a], p[b + 2] - p[a + 2]];
      const l = Math.hypot(dx, dz) || 1;
      if (i < n - 1) to += Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]);
      for (const side of [0, 1]) {
        const k = i * 2 + side;
        const s = side ? 1 : -1;
        at.set([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], k * 3);
        across.set([(-dz / l) * s, 0, (dx / l) * s], k * 3);
        left[k] = to;
      }
    }
    for (const name of ['position', 'across', 'left']) g.attributes[name].needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
  }
}
