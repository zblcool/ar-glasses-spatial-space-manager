// The workspace's robustness and smoothness (block 14): the resolution kept to the frame rate
// (perf/AutoResolution.ts), the mine's shaders compiled ahead and its ground made ahead for where
// the view may jump (MineScene.precompile, Ground.warmPlaces), and the head-tracking helper restarted
// when its poses stop or the computer wakes (electron/helper.ts, run here in Node with a fake helper).
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 600);
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function workspace(page, r) {
  // ---- the resolution governor, fed made-up frame times ----
  const res = await page.evaluate(async () => {
    const { AutoResolution } = await import('/src/perf/AutoResolution.ts');
    const run = (a, ms, secs) => {
      const seen = [];
      for (let t = 0; t < secs * 1000; t += ms) {
        const s = a.frame(ms);
        if (s !== null) seen.push(s);
      }
      return seen;
    };
    const out = {};
    // On time at 60 Hz: full resolution throughout.
    let a = new AutoResolution();
    out.steady = run(a, 16.7, 20);
    // 120 Hz glasses at a steady 60 fps: not worth blurring.
    a = new AutoResolution();
    run(a, 8.3, 3);
    out.hz120 = { refresh: +a.refresh.toFixed(1), seen: run(a, 16.7, 10) };
    // 30 fps that a lower resolution helps (each step a fifth quicker): down until on time.
    a = new AutoResolution();
    out.helped = [];
    let ms = 33;
    for (let s = 0; s < 10; s++) {
      for (let t = 0; t < 1000; t += ms) {
        const x = a.frame(ms);
        if (x !== null) {
          out.helped.push(x);
          ms = Math.max(16.7, ms * (x < 1 ? 0.8 : 1.25));
        }
      }
    }
    out.helpedLevel = a.scale;
    // Then on time for a while: back up a step after 10 s.
    out.backUp = run(a, 16.7, 12);
    // 30 fps that a lower resolution doesn't help (the processor): one step down, taken back, then left alone.
    a = new AutoResolution();
    out.noGain = run(a, 33, 30);
    // A stall (a build, a hidden window) isn't the frame rate.
    a = new AutoResolution();
    out.gaps = run(a, 600, 30);
    // Off: always full.
    a = new AutoResolution();
    a.enabled = false;
    out.off = run(a, 50, 10);
    return out;
  });
  r.check(
    res.steady.length === 0 &&
      res.hz120.refresh < 9 &&
      res.hz120.seen.length === 0 &&
      res.helped[0] === 0.9 &&
      res.helpedLevel < 1 &&
      res.helpedLevel >= 0.6 &&
      res.backUp.length === 1 &&
      res.backUp[0] > res.helpedLevel &&
      JSON.stringify(res.noGain) === '[0.9,1]' &&
      res.gaps.length === 0 &&
      res.off.length === 0,
    'auto resolution: steps down a tenth when frames come too slowly and it helps, back up when on time; not for a CPU-bound scene, a stall, 60 fps on 120 Hz, or when off',
    J(res),
  );

  // ---- in the app: the share applied to the renderer's pixel ratio, the canvas drawn smaller ----
  const live = await page.evaluate(async () => {
    const v = window.__vow;
    const a = v.autoRes;
    const before = { on: a.enabled, ratio: v.renderer.getPixelRatio(), w: v.renderer.domElement.width };
    a.enabled = true;
    for (let i = 0; i < 2 * 30 + 2; i++) a.frame(33);
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const low = { scale: a.scale, ratio: v.renderer.getPixelRatio(), w: v.renderer.domElement.width };
    a.enabled = false; // as the tests run: full resolution again
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const back = { ratio: v.renderer.getPixelRatio(), w: v.renderer.domElement.width };
    return { before, low, back, dpr: window.devicePixelRatio };
  });
  r.check(
    !live.before.on && live.low.scale === 0.9 && Math.abs(live.low.ratio - live.dpr * 0.9) < 1e-6 && live.low.w < live.before.w && live.back.ratio === live.dpr && live.back.w === live.before.w,
    'auto resolution in the app: off in a scripted browser; on, the canvas is drawn at the lower share, and full again when off',
    J(live),
  );

  // ---- the mine's shaders compiled ahead: switching machine and the excavator's drill compile nothing new ----
  await until(page, () => window.__vow.mine.compiled !== null, 240000);
  const progs = await page.evaluate(async () => {
    const m = window.__vow.mine;
    const n = () => m.renderer.info.programs.length;
    const wait = (k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const out = { compiled: m.compiled };
    for (const [k, go] of [['truck', () => m.switchMachine('truck', true)], ['excavator', () => m.switchMachine('excavator', true)], ['digload', () => m.startDigLoad()], ['dozer', () => m.switchMachine('dozer', true)]]) {
      const n0 = n();
      go();
      await wait(6);
      out[k] = n() - n0;
    }
    return out;
  });
  r.check(progs.compiled > 20 && progs.truck === 0 && progs.excavator === 0 && progs.digload === 0 && progs.dozer === 0, "the mine's shaders compiled ahead: into the truck, the excavator, its loading drill and back compile nothing new", J(progs));

  // ---- its ground made ahead: a drill's start and the other machines need no new tiles ----
  await until(page, () => !window.__vow.mine.ground.warming && window.__vow.mine.ground.warmPlaces.length > 0, 240000);
  const ground = await page.evaluate(async () => {
    const m = window.__vow.mine;
    const g = m.ground;
    const wait = (k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const out = { warmed: g.warmed, places: g.warmPlaces.length };
    for (const [k, go] of [['drill', () => m.startDrill(0)], ['truck', () => m.switchMachine('truck', true)], ['excavator', () => m.switchMachine('excavator', true)], ['dozer', () => m.switchMachine('dozer', true)]]) {
      const t0 = g.tiles.size;
      go();
      await wait(3);
      out[k] = g.tiles.size - t0;
    }
    return out;
  });
  r.check(ground.warmed > 10 && ground.places >= 3 && ground.drill === 0 && ground.truck === 0 && ground.excavator === 0 && ground.dozer === 0, 'the ground made ahead (a few ms a frame) round the other machines and each drill: starting a drill or switching machine makes no tiles then', J(ground));

  // ---- a press whose release never comes is dropped, not left holding every later press off ----
  await page.mouse.move(320, 200);
  await page.mouse.down();
  const held = await page.evaluate(() => window.__vow.interaction.pressing);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const blurred = await page.evaluate(() => window.__vow.interaction.pressing);
  await page.mouse.up();
  const hand = await page.evaluate(async () => {
    const it = window.__vow.interaction;
    const V = it.ndc.constructor;
    it.handInput(new V(0, 0), true, 0, 1);
    const pinched = it.pressing;
    it.gazeFrame();
    const soon = it.pressing;
    await new Promise((res) => setTimeout(res, 700));
    it.gazeFrame(); // no hand frame since: the camera stalled
    const stale = it.pressing;
    it.handInput(new V(0, 0), true, 0, 1);
    const again = it.pressing;
    it.handsOff(); // Hands turned off mid-pinch
    return { pinched, soon, stale, again, off: it.pressing };
  });
  r.check(
    held === 'mouse' && blurred === null && hand.pinched === 'hand' && hand.soon === 'hand' && hand.stale === null && hand.again === 'hand' && hand.off === null,
    'a press is dropped when the window loses focus, when the hand camera stops mid-pinch, and when Hands is turned off',
    J({ held, blurred, hand }),
  );

  // ---- the head-tracking helper: restarted when its poses stop, and on waking ----
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vow-helper-'));
  try {
    const { transformWithOxc } = await import('vite');
    const src = await readFile(path.join(APP_DIR, 'electron/helper.ts'), 'utf8');
    const js = (await transformWithOxc(src, 'helper.ts', { lang: 'ts' })).code;
    await writeFile(path.join(dir, 'helper.mjs'), js);
    // A fake helper: says it tracks, sends a few poses, then goes quiet (as with the glasses pulled out mid-read).
    await writeFile(
      path.join(dir, 'fake.mjs'),
      `const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({ status: 'tracking', device: 'fake', dof: 3 });
let n = 0;
const t = setInterval(() => { out({ q: [0, 0, 0, 1], t: Date.now() }); if (++n >= 5) clearInterval(t); }, 20);
setInterval(() => {}, 1000);
process.on('SIGTERM', () => process.exit(0));`,
    );
    const { HelperProcess, POSE_STALL_MS } = await import(pathToFileURL(path.join(dir, 'helper.mjs')).href);
    const seen = { poses: 0, statuses: [] };
    const h = new HelperProcess({
      binary: process.execPath,
      args: [path.join(dir, 'fake.mjs')],
      onPose: () => seen.poses++,
      onStatus: (s) => seen.statuses.push({ state: s.state, detail: s.detail ?? '', restarts: s.restarts }),
    });
    h.start();
    const waitFor = async (fn, ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !fn()) await new Promise((res) => setTimeout(res, 50));
      return fn();
    };
    await waitFor(() => seen.poses >= 5, 5000);
    const t0 = Date.now();
    const stalled = await waitFor(() => seen.statuses.some((s) => s.state === 'crashed' && /no head pose/.test(s.detail)), POSE_STALL_MS + 4000);
    const after = Date.now() - t0;
    const posesAgain = await waitFor(() => seen.poses >= 10, 5000);
    // Woken from sleep: started afresh at once.
    const r0 = h.getStatus().restarts;
    h.kick('the computer woke from sleep');
    const woke = await waitFor(() => seen.statuses.some((s) => /woke from sleep/.test(s.detail)) && seen.poses >= 15, 5000);
    // Quiet while the glasses re-sync to 3D: a gap then is no stall.
    h.quiet(POSE_STALL_MS + 3000);
    const r1 = h.getStatus().restarts;
    await new Promise((res) => setTimeout(res, POSE_STALL_MS + 1500));
    const quietHeld = h.getStatus().restarts === r1;
    await h.stop();
    const stopped = h.getStatus().state === 'stopped';
    r.check(
      stalled && after > POSE_STALL_MS - 1500 && posesAgain && woke && h.getStatus().restarts >= r0 && quietHeld && stopped,
      `head tracking: no pose for ${POSE_STALL_MS / 1000} s while tracking restarts the helper, and poses come again; waking from sleep restarts it at once; not while the glasses re-sync`,
      J({ stalled, after, posesAgain, woke, quietHeld, stopped, poses: seen.poses, statuses: seen.statuses.slice(-6) }),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
