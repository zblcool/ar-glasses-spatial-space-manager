import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';

/**
 * Rain: streaks falling in a box round the eye, wrapped as they leave it, so it is raining
 * wherever you look and costs the same anywhere. Off, it is hidden and does nothing.
 */
const N = 1400;
const W = 36;
const H = 18;
const FALL = 11;
const LEN = 0.55;

export class Rain {
  readonly lines: LineSegments;
  private readonly pos: Float32Array;
  /** Each streak's place in the box (x, y, z), before the box follows the eye. */
  private readonly drops = new Float32Array(N * 3);

  constructor() {
    for (let i = 0; i < N; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * W;
      this.drops[i * 3 + 1] = Math.random() * H;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * W;
    }
    this.pos = new Float32Array(N * 6);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.lines = new LineSegments(g, new LineBasicMaterial({ color: '#c9d3dc', transparent: true, opacity: 0.38, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.name = 'rain';
  }

  update(dt: number, eye: { x: number; y: number; z: number }, on: boolean): void {
    this.lines.visible = on;
    if (!on) return;
    const d = this.drops;
    const p = this.pos;
    // A little wind: the streaks lean and drift the same way.
    const wx = 1.4;
    for (let i = 0; i < N; i++) {
      let y = d[i * 3 + 1] - FALL * dt;
      let x = d[i * 3] + wx * dt;
      if (y < 0) y += H;
      if (x > W / 2) x -= W;
      d[i * 3] = x;
      d[i * 3 + 1] = y;
      const z = d[i * 3 + 2];
      const ax = eye.x + x;
      const ay = eye.y - H / 2 + y;
      const az = eye.z + z;
      p[i * 6] = ax;
      p[i * 6 + 1] = ay;
      p[i * 6 + 2] = az;
      p[i * 6 + 3] = ax - (wx / FALL) * LEN;
      p[i * 6 + 4] = ay + LEN;
      p[i * 6 + 5] = az;
    }
    (this.lines.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }
}
