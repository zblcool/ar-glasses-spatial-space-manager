import { type Camera, HalfFloatType, type Material, type Object3D, type Scene, type Texture, type WebGLProgram, type WebGLRenderer, WebGLRenderTarget } from 'three';

/**
 * Long work done a little at a time, so that the picture (and with it the world round the head) never
 * stands still: a loop calls step() between its pieces, and goes on in the next frame once this one's
 * share is used up.
 */
export class Slices {
  private until = 0;

  /** `budget`: ms a frame. `rest`: ms left between two shares (work that nobody waits for). */
  constructor(
    public budget = 7,
    public rest = 0,
  ) {}

  async step(): Promise<void> {
    if (performance.now() < this.until) return;
    if (this.rest) await new Promise((r) => setTimeout(r, this.rest));
    await nextFrame();
    this.until = performance.now() + this.budget;
  }

  /** Run a generator to its end, a share a frame. */
  async run<T>(work: Generator<unknown, T>): Promise<T> {
    for (;;) {
      await this.step();
      const r = work.next();
      if (r.done) return r.value;
    }
  }
}

/** The next frame (or a tenth of a second on, while the window is hidden and none come). */
export function nextFrame(): Promise<void> {
  return new Promise((res) => {
    let id = 0;
    const late = setTimeout(() => {
      cancelAnimationFrame(id);
      res();
    }, 100);
    id = requestAnimationFrame(() => {
      clearTimeout(late);
      res();
    });
  });
}

/** Run a generator to its end at once. */
export function finish<T>(work: Generator<unknown, T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

/** A picture as small as can be, of the same kind as a big one: what is compiled and first drawn into it is ready for that. */
export function tinyTarget(samples: number): WebGLRenderTarget {
  return new WebGLRenderTarget(8, 8, { type: HalfFloatType, samples });
}

export type Drawn = Object3D & { material?: Material | Material[]; isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };

/** Everything under `root` that can be drawn (also what is hidden now). */
export function drawables(root: Object3D): Drawn[] {
  const out: Drawn[] = [];
  root.traverse((o) => {
    const d = o as Drawn;
    if (d.material && (d.isMesh || d.isPoints || d.isLine || d.isSprite)) out.push(d);
  });
  return out;
}

/**
 * Make the shaders of `things` as `scene` draws them: the texts first, a few a frame (`around` sets up
 * and puts back what they depend on: the target, clip planes, lights), then wait until the GPU has them.
 */
export async function compileSlowly(renderer: WebGLRenderer, scene: Scene, camera: Camera, things: Drawn[], slices: Slices, around: (fn: () => void) => void): Promise<void> {
  // (three compiles all under a node: this one stands for a single thing.)
  const one = { traverse: (_f: (o: Object3D) => void) => {}, traverseVisible: () => {} };
  for (const o of things) {
    await slices.step();
    one.traverse = (f) => f(o);
    around(() => renderer.compile(one as unknown as Object3D, camera, scene));
  }
  await programsReady(renderer, slices);
}

/** Wait for every program made so far; each looked at once, so that its first use doesn't stop to. */
export async function programsReady(renderer: WebGLRenderer, slices: Slices): Promise<void> {
  for (const p of [...((renderer.info.programs ?? []) as (WebGLProgram & { isReady(): boolean; getUniforms(): unknown; getAttributes(): unknown })[])]) {
    // (One let go meanwhile is never ready, and has nothing left to look at.)
    const kept = () => !!renderer.info.programs?.includes(p);
    while (kept() && !p.isReady()) await nextFrame();
    await slices.step();
    if (!kept()) continue;
    p.getUniforms();
    p.getAttributes();
  }
}

/** Draw each of `things` for the first time, a few a frame, all else left out: their shapes and pictures go to the GPU, which makes ready what it draws them with. */
export async function drawSlowly(things: Object3D[], draw: () => void, slices: Slices, atATime = 6): Promise<void> {
  const live = things.filter((o) => o.visible);
  for (let i = 0; i < live.length; i += atATime) {
    await slices.step();
    const now = new Set(live.slice(i, i + atATime));
    const were = live.map((o) => ({ mask: o.layers.mask, culled: o.frustumCulled }));
    for (const o of live) {
      if (now.has(o)) o.frustumCulled = false;
      else o.layers.mask = 0;
    }
    draw();
    for (const [k, o] of live.entries()) {
      o.layers.mask = were[k].mask;
      o.frustumCulled = were[k].culled;
    }
  }
}

/** Pictures onto the GPU, one after the other. */
export async function uploadSlowly(renderer: WebGLRenderer, textures: Iterable<Texture>, slices: Slices): Promise<void> {
  for (const t of textures) {
    await slices.step();
    renderer.initTexture(t);
  }
}
