import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';
import { puffTexture } from './textures';

const MAX = 1400;

interface Particle {
  p: Vector3;
  v: Vector3;
  age: number;
  life: number;
  s0: number;
  s1: number;
  a: number;
  rot: number;
  spin: number;
  c: [number, number, number];
  rise: number;
}

/** Sunlit dust colour (linear, a little above 1 so it reads in bright sun). */
export const DUST_COLOUR: [number, number, number] = [1.05, 0.88, 0.7];
const EXHAUST_COLOUR: [number, number, number] = [0.32, 0.31, 0.3];
/** Breeze across the pit (m/s). */
const WIND = new Vector3(1.1, 0, 0.5);

/**
 * Dust and exhaust: soft camera-facing puffs, all in one instanced draw.
 * Haul trucks kick up trails, the excavator's bucket throws a cloud when it
 * dumps, and the dozer's stack puffs at idle.
 */
export class Dust {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly parts: Particle[] = [];
  private readonly pool: Particle[] = [];
  private readonly aPos: InstancedBufferAttribute;
  private readonly aSize: InstancedBufferAttribute;
  private readonly aAlpha: InstancedBufferAttribute;
  private readonly aCol: InstancedBufferAttribute;
  private readonly aRot: InstancedBufferAttribute;
  private exhaustAcc = 0;

  constructor() {
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    const mk = (n: number) => new InstancedBufferAttribute(new Float32Array(MAX * n), n).setUsage(DynamicDrawUsage);
    this.aPos = mk(3);
    this.aSize = mk(1);
    this.aAlpha = mk(1);
    this.aCol = mk(3);
    this.aRot = mk(1);
    g.setAttribute('iPos', this.aPos);
    g.setAttribute('iSize', this.aSize);
    g.setAttribute('iAlpha', this.aAlpha);
    g.setAttribute('iCol', this.aCol);
    g.setAttribute('iRot', this.aRot);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { map: { value: puffTexture() } }]),
      vertexShader: /* glsl */ `
        attribute vec3 iPos;
        attribute float iSize;
        attribute float iAlpha;
        attribute vec3 iCol;
        attribute float iRot;
        varying vec2 vUv;
        varying float vAlpha;
        varying vec3 vCol;
        #include <fog_pars_vertex>
        #include <clipping_planes_pars_vertex>
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
          // The view may be scaled (the sand table): sizes and distances in the mine's metres.
          float k = length(modelViewMatrix[0].xyz);
          float c = cos(iRot);
          float s = sin(iRot);
          mvPosition.xy += vec2(c * position.x - s * position.y, s * position.x + c * position.y) * iSize * k;
          gl_Position = projectionMatrix * mvPosition;
          vUv = uv;
          // Fade puffs that come very close to the eye.
          vAlpha = iAlpha * smoothstep(0.6, 2.5, -mvPosition.z / k);
          vCol = iCol;
          #include <clipping_planes_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec2 vUv;
        varying float vAlpha;
        varying vec3 vCol;
        #include <common>
        #include <fog_pars_fragment>
        #include <clipping_planes_pars_fragment>
        void main() {
          #include <clipping_planes_fragment>
          float a = texture2D(map, vUv).a * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vCol, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
      clipping: true,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  emit(p: Vector3, v: Vector3, life: number, s0: number, s1: number, alpha: number, colour = DUST_COLOUR, rise = 0.15): void {
    if (this.parts.length >= MAX) return;
    const q = this.pool.pop() ?? { p: new Vector3(), v: new Vector3(), age: 0, life: 1, s0: 1, s1: 1, a: 1, rot: 0, spin: 0, c: DUST_COLOUR, rise: 0 };
    q.p.copy(p);
    q.v.copy(v);
    q.age = 0;
    q.life = life;
    q.s0 = s0;
    q.s1 = s1;
    q.a = alpha;
    q.rot = Math.random() * Math.PI * 2;
    q.spin = (Math.random() - 0.5) * 0.4;
    q.c = colour;
    q.rise = rise;
    this.parts.push(q);
  }

  /** A burst (e.g. a bucket dumping, rock sliding). */
  burst(at: Vector3, n: number, spread: number, size: number, alpha = 0.3): void {
    const v = new Vector3();
    const p = new Vector3();
    for (let i = 0; i < n; i++) {
      p.set(at.x + (Math.random() - 0.5) * spread, at.y + Math.random() * spread * 0.4, at.z + (Math.random() - 0.5) * spread);
      v.set((Math.random() - 0.5) * 1.5, 0.4 + Math.random() * 1.2, (Math.random() - 0.5) * 1.5);
      this.emit(p, v, 5 + Math.random() * 4, size * 0.5, size * (1.6 + Math.random()), alpha);
    }
  }

  /**
   * A stack: thin grey puffs at idle, darker and thicker under power (0..1); soot (0..1, turbo lag,
   * exhaust.ts) makes them black, dense and big for the second or so the turbo takes to catch up.
   */
  emitExhaust(tip: Vector3, dt: number, power = 0, soot = 0): void {
    this.exhaustAcc += dt * (7 + 26 * power + 30 * soot);
    const v = new Vector3();
    const k = Math.max(0.12, 1 - 0.55 * power - 0.45 * soot);
    const colour: [number, number, number] = [EXHAUST_COLOUR[0] * k, EXHAUST_COLOUR[1] * k, EXHAUST_COLOUR[2] * k];
    while (this.exhaustAcc >= 1) {
      this.exhaustAcc -= 1;
      v.set((Math.random() - 0.5) * 0.25, 1.5 + Math.random() * 0.5 + power * 2.5 + soot, (Math.random() - 0.5) * 0.25);
      this.emit(tip, v, 2.2 + Math.random() + power * 1.5 + soot, 0.1, 0.75 + power * 1.4 + soot * 1.6, Math.min(0.62, 0.16 + power * 0.22 + soot * 0.3), colour, 0.25);
    }
  }

  update(dt: number, _eye: Vector3): void {
    let n = 0;
    const pos = this.aPos.array as Float32Array;
    const size = this.aSize.array as Float32Array;
    const alpha = this.aAlpha.array as Float32Array;
    const col = this.aCol.array as Float32Array;
    const rot = this.aRot.array as Float32Array;
    for (let i = 0; i < this.parts.length; i++) {
      const q = this.parts[i];
      q.age += dt;
      if (q.age >= q.life) {
        this.pool.push(q);
        this.parts[i] = this.parts[this.parts.length - 1];
        this.parts.pop();
        i--;
        continue;
      }
      const drag = Math.exp(-dt * 0.9);
      q.v.multiplyScalar(drag);
      q.v.y += q.rise * dt;
      q.p.addScaledVector(q.v, dt).addScaledVector(WIND, dt * Math.min(1, q.age * 0.5));
      q.rot += q.spin * dt;
      const k = q.age / q.life;
      const fade = Math.min(1, k * 8) * (1 - k) * (1 - k);
      pos[n * 3] = q.p.x;
      pos[n * 3 + 1] = q.p.y;
      pos[n * 3 + 2] = q.p.z;
      size[n] = q.s0 + (q.s1 - q.s0) * Math.sqrt(k);
      alpha[n] = q.a * fade;
      col[n * 3] = q.c[0];
      col[n * 3 + 1] = q.c[1];
      col[n * 3 + 2] = q.c[2];
      rot[n] = q.rot;
      n++;
    }
    this.mesh.geometry.instanceCount = n;
    for (const a of [this.aPos, this.aSize, this.aAlpha, this.aCol, this.aRot]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
