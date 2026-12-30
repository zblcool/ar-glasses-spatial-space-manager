import { BufferAttribute, BufferGeometry, CustomBlending, DstAlphaFactor, type IUniform, OneFactor, Points, Scene, ShaderMaterial, Vector2, Vector3, ZeroFactor } from 'three';
import { TABLE } from './HoloRoom';

/** Dust in the hall's air round the projection: seen only where its light falls on it, rising slowly. Drawn over the finished hologram, behind what stands in front of it. */

const COUNT = 520;
/** How high it goes over the table (m), and how far out. */
const HIGH = 2.3;
const OUT = 1.95;

export class Dust {
  readonly scene = new Scene();
  readonly uniforms: Record<string, IUniform> = {
    tRoomDepth: { value: null },
    tMine: { value: null },
    tMineDepth: { value: null },
    uPx: { value: new Vector2() },
    uTime: { value: 0 },
    uLight: { value: 0 },
    uTint: { value: new Vector3(0.4, 1.1, 1.3) },
    uTable: { value: new Vector3(TABLE.x, TABLE.y, TABLE.z) },
  };

  constructor() {
    // The same dust every time.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const at = new Float32Array(COUNT * 3);
    const own = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      const r = OUT * Math.sqrt(rnd());
      const a = rnd() * Math.PI * 2;
      at.set([r * Math.cos(a), rnd() * HIGH, r * Math.sin(a)], i * 3);
      own.set([rnd(), rnd(), rnd()], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(at, 3));
    g.setAttribute('own', new BufferAttribute(own, 3));
    const points = new Points(
      g,
      new ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        // (Light added, but not over what a screen shows: RoomPass, whose alpha says so and stays as it is.)
        blending: CustomBlending,
        blendSrc: DstAlphaFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
attribute vec3 own;
uniform float uTime; uniform vec2 uPx; uniform vec3 uTable;
varying float vL;
void main() {
  vec3 p = position;
  p.y = mod(p.y + uTime * mix(0.012, 0.045, own.x), ${HIGH.toFixed(2)});
  p.xz += 0.06 * vec2(sin(uTime * (0.2 + own.y * 0.3) + own.z * 40.0), cos(uTime * (0.17 + own.z * 0.3) + own.y * 40.0));
  float r = length(p.xz);
  // Lit most over the table's ring and close above the hologram, dying away up and out.
  vL = (exp(-pow((r - 1.25) / 0.42, 2.0)) + 0.35) * exp(-p.y * 0.85) * smoothstep(0.0, 0.08, p.y) * (1.0 - smoothstep(${(HIGH - 0.5).toFixed(2)}, ${HIGH.toFixed(2)}, p.y)) * (1.0 - smoothstep(${(OUT - 0.35).toFixed(2)}, ${OUT.toFixed(2)}, r));
  vL *= 0.55 + 0.45 * sin(uTime * (0.7 + own.y * 1.6) + own.x * 30.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p + uTable, 1.0);
  // As large as it is, but never under a pixel or so: then fainter instead.
  float size = projectionMatrix[1][1] * 0.5 / uPx.y * mix(0.0022, 0.0050, own.z * own.z) / gl_Position.w;
  gl_PointSize = max(size, 1.6);
  vL *= min(1.0, pow(size / 1.6, 2.0));
}`,
        fragmentShader: /* glsl */ `
uniform sampler2D tRoomDepth; uniform sampler2D tMine; uniform sampler2D tMineDepth; uniform vec2 uPx; uniform float uLight; uniform vec3 uTint;
varying float vL;
void main() {
  vec2 uv = gl_FragCoord.xy * uPx;
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0 || texture2D(tRoomDepth, uv).r < gl_FragCoord.z || (texture2D(tMine, uv).a > 0.05 && texture2D(tMineDepth, uv).r < gl_FragCoord.z)) discard;
  gl_FragColor = vec4(uTint * vL * uLight * (1.0 - d * d) * 1.5, 1.0);
}`,
      }),
    );
    points.frustumCulled = false;
    this.scene.add(points);
  }
}
