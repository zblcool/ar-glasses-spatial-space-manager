import type { WebGLRenderer } from 'three';

/**
 * How long each part of a picture takes, on the graphics card (where the browser can tell:
 * EXT_disjoint_timer_query_webgl2) and in the script that asks for it. For the debug panel (D): off,
 * it does nothing.
 *
 * mark(name) ends the part before and begins the next; frame() ends the picture. The card answers some
 * frames later, so what is shown is a running mean.
 */
interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}
interface Asked {
  q: WebGLQuery;
  name: string;
  frame: number;
}
/** How much of each new frame goes into the mean. */
const MIX = 0.08;

export class GpuTimer {
  private on = false;
  private readonly ext: TimerExt | null;
  private readonly free: WebGLQuery[] = [];
  private asked: Asked[] = [];
  private open = false;
  private n = 0;
  private part = '';
  private t0 = 0;
  /** This frame's, summed over both eyes (ms). */
  private script = new Map<string, number>();
  private card = new Map<string, number>();
  private cardFrame = -1;
  /** The means (ms a frame); `gpu` NaN where the card doesn't tell. */
  readonly parts = new Map<string, { gpu: number; script: number }>();

  /** Draw calls and triangles of the last picture. */
  calls = 0;
  triangles = 0;
  private readonly gl: WebGL2RenderingContext;

  constructor(private readonly renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
  }

  /** Can the card be asked? */
  get tells(): boolean {
    return !!this.ext;
  }

  set enabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    // (three counts one render() at a time by itself; here a picture is many.)
    this.renderer.info.autoReset = !on;
    this.renderer.info.reset();
    if (on) return;
    this.close();
    for (const a of this.asked) this.free.push(a.q);
    this.asked = [];
    this.parts.clear();
    this.script.clear();
    this.card.clear();
    this.cardFrame = -1;
  }

  mark(name: string): void {
    if (!this.on) return;
    this.close();
    this.part = name;
    this.t0 = performance.now();
    if (!this.ext || this.asked.length > 200) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open = true;
    this.asked.push({ q, name, frame: this.n });
  }

  private close(): void {
    if (this.open) this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
    this.open = false;
    if (this.part) this.script.set(this.part, (this.script.get(this.part) ?? 0) + performance.now() - this.t0);
    this.part = '';
  }

  /** The picture is done. */
  frame(): void {
    if (!this.on) return;
    this.close();
    this.n++;
    const { render } = this.renderer.info;
    this.calls = render.calls;
    this.triangles = render.triangles;
    this.renderer.info.reset();
    this.settle(this.script, 'script');
    this.collect();
  }

  private collect(): void {
    const { gl, ext } = this;
    if (!ext) return;
    // (The card was busy with something else, or changed its pace: what it says of these frames is no good.)
    const off = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    let i = 0;
    for (; i < this.asked.length; i++) {
      const a = this.asked[i];
      if (!gl.getQueryParameter(a.q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (a.frame !== this.cardFrame) {
        if (this.cardFrame >= 0) this.settle(this.card, 'gpu');
        this.cardFrame = a.frame;
      }
      if (!off) this.card.set(a.name, (this.card.get(a.name) ?? 0) + (gl.getQueryParameter(a.q, gl.QUERY_RESULT) as number) / 1e6);
      this.free.push(a.q);
    }
    this.asked.splice(0, i);
  }

  /** One frame's times into the means; a part that wasn't drawn is dropped. */
  private settle(of: Map<string, number>, kind: 'gpu' | 'script'): void {
    if (!of.size) return;
    if (kind === 'script') for (const k of [...this.parts.keys()]) if (!of.has(k)) this.parts.delete(k);
    for (const [k, ms] of of) {
      const p = this.parts.get(k);
      if (p) p[kind] = Number.isNaN(p[kind]) ? ms : p[kind] + (ms - p[kind]) * MIX;
      else if (kind === 'script') this.parts.set(k, { gpu: NaN, script: ms });
    }
    of.clear();
  }

  /** For the debug panel. */
  lines(): string[] {
    const f = (v: number) => (Number.isNaN(v) ? '  — ' : v.toFixed(2).padStart(5));
    const out = [...this.parts].map(([k, p]) => `  ${k.padEnd(13)}${f(p.gpu)} · ${f(p.script)} ms`);
    const sum = (k: 'gpu' | 'script') => [...this.parts.values()].reduce((s, p) => s + p[k], 0);
    return [`drawing        card  · script${this.ext ? '' : ' (this card does not say)'}`, ...out, `  ${'together'.padEnd(13)}${f(sum('gpu'))} · ${f(sum('script'))} ms`, `  drawn        ${this.calls} calls · ${(this.triangles / 1e6).toFixed(2)} M triangles`];
  }
}
