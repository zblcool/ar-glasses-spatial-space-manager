// What the Holo Room costs, and that saving on it isn't seen: the first way in (made in pieces, nothing
// left to be compiled once the mine is up), what of the mine is left out on the table
// (scene/room/TableLod.ts), the steps of detail (scene/room/detail.ts) and who takes them
// (perf/AutoResolution.ts), the reflections taken a side a frame, the times by part in the debug panel
// (perf/GpuTimer.ts), and the phone-class quality. Frame times themselves mean nothing in software
// WebGL: counted here is what is drawn, and compared, how it looks.
import { frames, pastSetup, pressUntil, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 700);

/** A page of its own, not in the mine: the way in from the workspace. */
async function open(browser, url, r, { quality = null, width = 640, height = 360 } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => r.check(false, `no page error (${e.message.slice(0, 200)})`));
  page.on('console', (m) => m.type() === 'error' && console.log('  console error:', m.text().slice(0, 300)));
  await page.addInitScript(() => {
    localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'panorama', smoothing: 0, autoEnter: true }));
    localStorage.setItem('vow.mine.tour', 'done');
    localStorage.removeItem('vow.room');
  });
  const u = new URL(url);
  if (quality) u.searchParams.set('quality', quality);
  await page.goto(u.href);
  await page.waitForFunction(() => window.__vow, null, { timeout: 120000 });
  await pastSetup(page);
  await frames(page, 3);
  return page;
}

/** The whole picture of the hall as it stands, all clocks held: its pixels kept in the page under `name`. */
const keepPicture = (page, name) =>
  page.evaluate((name) => {
    const { renderer, camera, holo } = window.__vow;
    const gl = renderer.getContext();
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
    // (Twice: the shadows of the one before are those of another step.)
    for (let i = 0; i < 2; i++) {
      holo.table.fresh = true;
      renderer.shadowMap.needsUpdate = true;
      holo.render(camera);
    }
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    (window.__pictures ??= {})[name] = px;
    const m = window.__vow.mine.passCost;
    return { calls: m.calls, triangles: m.triangles, lod: { ...holo.table.lod.count }, err: gl.getError() };
  }, name);

/** Two of them: the mean difference (of 255), and the share of pixels that differ plainly (%). */
const compare = (page, a, b) =>
  page.evaluate(([a, b]) => {
    const [p, q] = [window.__pictures[a], window.__pictures[b]];
    let sum = 0;
    let far = 0;
    let lit = 0;
    for (let i = 0; i < p.length; i += 4) {
      const d = (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3;
      sum += d;
      if (d > 40) far++;
      lit += p[i] + p[i + 1] + p[i + 2];
    }
    const n = p.length / 4;
    return { mean: +(sum / n).toFixed(2), far: +((100 * far) / n).toFixed(2), light: Math.round(lit / n / 3) };
  }, [a, b]);

/** The clocks stopped (the mine, the hall), or running again. */
const hold = (page, on) =>
  page.evaluate((on) => {
    const { mine, holo } = window.__vow;
    if (on) {
      const [m, h] = [mine.update.bind(mine), holo.update.bind(holo)];
      mine.update = (c) => m(c, 0);
      holo.update = (_dt, c) => h(0, c);
    } else {
      delete mine.update;
      delete holo.update;
    }
  }, on);

export async function perf(_page, r) {
  const browser = _page.context().browser();
  const url = _page.url();

  // ---- who takes the steps, fed made-up frame times ----
  const page = await open(browser, url, r);
  const gov = await page.evaluate(async () => {
    const { AutoResolution } = await import('/src/perf/AutoResolution.ts');
    const at = (a) => `${a.detail}/${a.scale}`;
    /** `cost`: ms a frame takes with so much given up; a display shows it at the next of its own. */
    const run = (a, cost, hz, secs) => {
      const seen = [];
      const iv = 1000 / hz;
      for (let t = 0; t < secs * 1000; ) {
        const ms = Math.ceil(cost(a) / iv - 1e-6) * iv;
        if (a.frame(ms) !== null) seen.push(at(a));
        t += ms;
      }
      return seen;
    };
    const make = (n) => Object.assign(new AutoResolution(), { details: n });
    const out = {};
    // Quick enough for 120 Hz: nothing given up.
    out.quick = run(make(3), () => 7, 120, 20);
    // A little too slow for 120 Hz: a step of detail or two reaches it.
    let a = make(3);
    a.refresh = 1000 / 120;
    out.reach = run(a, (a) => 9.4 - a.detail * 0.8, 120, 30).slice(0, 2);
    // 60 fps on 120 Hz whatever is given up: tried, taken back, left alone.
    a = make(3);
    a.refresh = 1000 / 120;
    out.outOfReach = run(a, (a) => 14 - a.detail * 0.5, 120, 120);
    // Far too slow: the detail first, then the pixels.
    a = make(3);
    out.slow = run(a, (a) => (40 - a.detail * 4) * a.scale * a.scale, 60, 40);
    // Another scene: from the top.
    a.details = 0;
    out.next = at(a);
    a.enabled = false;
    out.off = at(a);
    return out;
  });
  r.check(
    gov.quick.length === 0 && gov.reach[0] === '1/1' && gov.reach.length <= 2 && JSON.stringify(gov.outOfReach) === '["1/1","2/1","3/1","0/1"]' && gov.slow.slice(0, 4).join() === '1/1,2/1,3/1,3/0.9' && gov.next === '0/1' && gov.off === '0/1',
    'detail is given up before pixels; to reach 120 Hz too, but taken back when that is out of reach',
    J(gov),
  );

  // ---- the first way in ----
  await page.evaluate(() => {
    const w = (window.__way = { frames: 0, hall: -1, mine: -1, up: -1, most: 0, programs: 0, sky: false, dark: false });
    let before = window.__vow.renderer.info.programs.length;
    const each = () => {
      const { holo, mine, renderer } = window.__vow;
      w.frames++;
      // The cab's own shaders come last, slowly: not what is counted here.
      if (mine && w.mine < 0) {
        w.mine = w.frames;
        mine.precompile = async () => {};
      }
      if (!holo && document.querySelector('#toast')?.textContent.includes('%')) w.told = true;
      const n = renderer.info.programs.length;
      w.most = Math.max(w.most, n - before);
      before = n;
      if (holo && w.hall < 0) {
        w.hall = w.frames;
        w.dark = holo.pass.fade < 0.5;
      }
      if (holo?.table.on && w.up < 0) {
        w.up = w.frames;
        w.programs = n;
      }
      if (holo?.table.show >= 1) w.after = n - w.programs;
      else requestAnimationFrame(each);
    };
    requestAnimationFrame(each);
  });
  await page.keyboard.press('y');
  await until(page, () => window.__way.after !== undefined, 400000);
  const way = await page.evaluate(() => window.__way);
  r.check(way.told && way.dark && way.hall > 20 && way.up > way.hall, 'Y the first time: how far it has got is told, then the hall opens out of the dark, then the mine comes up', J(way));
  r.check(way.up - 1 > 60 && way.most <= 12, 'the hall and the mine are made in pieces over many frames, the shaders a few at a time', J(way));
  r.check(way.after <= 3, 'once the mine comes up there is nothing left to compile', J(way));

  // ---- the reflections: a side a frame, and nothing left over ----
  const probe = await page.evaluate(async () => {
    const { holo, renderer } = window.__vow;
    const room = holo.room;
    const next = () => new Promise((res) => requestAnimationFrame(res));
    const settle = async () => {
      let n = 0;
      while ((room.side >= 0 || room.lastMix !== room.probedAt) && n++ < 200) await next();
      return n;
    };
    await settle();
    const out = { rounds: [], textures: [] };
    for (let i = 0; i < 4; i++) {
      const was = room.environment;
      room.probedAt = '';
      room.probeWait = 0;
      const sides = new Set();
      for (let k = 0; k < 40 && (room.environment === was || room.side >= 0); k++) {
        await next();
        sides.add(room.side);
      }
      out.rounds.push(sides.size);
      out.textures.push(renderer.info.memory.textures);
    }
    out.same = room.envUsers.every((m) => m.envMap === room.environment);
    return out;
  });
  r.check(probe.rounds.every((n) => n >= 6) && probe.same && probe.textures[3] === probe.textures[1], 'the reflections are taken a side a frame, and use no more memory each time', J(probe));

  // ---- what of the mine isn't drawn on the table isn't missed ----
  await page.evaluate(() => {
    const { holo, mock, camera } = window.__vow;
    camera.fov = 29; // as in the glasses
    camera.updateProjectionMatrix();
    mock.yaw = 0;
    mock.pitch = -9;
    holo.table.show = 1;
    holo.room.holo = 1;
  });
  await until(page, () => window.__vow.holo.onGlasses && Math.abs(window.__vow.holo.table.now.lift - window.__vow.holo.table.pose.lift) < 0.01, 120000);
  await hold(page, true);
  await frames(page, 2);
  const lodOf = async (on, name) => {
    await page.evaluate((on) => (window.__vow.holo.table.lod.on = on), on);
    return keepPicture(page, name);
  };
  const all = await lodOf(false, 'all');
  const less = await lodOf(true, 'less');
  const missed = await compare(page, 'all', 'less');
  r.check(
    !all.err && !less.err && less.calls < all.calls * 0.75 && less.triangles < all.triangles * 0.75 && less.lod.small > 50 && missed.mean < 1.5 && missed.far < 0.6,
    'the whole pit on the table: a quarter less to draw at least, and the picture the same',
    J({ all, less, missed }),
  );

  // ---- the steps of detail ----
  const step = (d) =>
    page.evaluate((d) => {
      const { autoRes, holo } = window.__vow;
      Object.defineProperty(autoRes, 'detail', { configurable: true, get: () => d });
      holo.setDetail(d);
    }, d);
  const steps = [];
  for (const d of [0, 1, 2, 3]) {
    await step(d);
    await frames(page, 2);
    steps.push({ d, ...(await keepPicture(page, `d${d}`)), ...(await compare(page, 'd0', `d${d}`)), ...(await page.evaluate(() => ({ at: window.__vow.holo.detail, samples: window.__vow.holo.pass.samples, map: window.__vow.mine.sun.shadow.mapSize.x, grass: window.__vow.holo.room.grass.map((m) => m.geometry.drawRange.count / m.geometry.index.count) }))) });
  }
  await step(0);
  await frames(page, 2);
  await keepPicture(page, 'again');
  const back = await compare(page, 'd0', 'again');
  r.check(
    steps.every((s, i) => s.at === i && !s.err && (!i || (s.triangles < steps[i - 1].triangles && s.calls <= steps[i - 1].calls && s.grass.every((g) => g < 0.7)))) && steps[3].triangles < steps[0].triangles * 0.8,
    'each step of detail draws less than the one before',
    J(steps),
  );
  r.check(steps.every((s) => s.mean < 6 && s.far < 4.5 && Math.abs(s.light - steps[0].light) < 4) && back.mean < 0.05, '... looks much the same, and back at the first all is as it was', J({ steps: steps.map((s) => [s.mean, s.far, s.light]), back }));
  await page.evaluate(() => delete window.__vow.autoRes.detail);
  await hold(page, false);

  // ---- the times by part ----
  const timer = await page.evaluate(async () => {
    const { GpuTimer } = await import('/src/perf/GpuTimer.ts');
    // A card that answers two frames later: 3 ms for one part, 1 for the other, twice a frame (both eyes).
    let frame = 0;
    let bad = false;
    let live = 0;
    const gl = {
      QUERY_RESULT_AVAILABLE: 1,
      QUERY_RESULT: 2,
      getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
      createQuery: () => (live++, {}),
      beginQuery: (_t, q) => { if (gl.now) throw new Error('one at a time'); gl.now = q; q.at = frame; },
      endQuery: () => (gl.now = null),
      getParameter: () => bad,
      getQueryParameter: (q, what) => (what === 1 ? frame >= q.at + 2 : q.ns),
    };
    const t = new GpuTimer({ getContext: () => gl, info: { autoReset: true, render: { calls: 7, triangles: 9 }, reset() {} } });
    const draw = (k) => { for (let eye = 0; eye < 2; eye++) for (const [name, ms] of [['room', 3], ['glow', 1]]) { t.mark(name); gl.now && (gl.now.ns = ms * 1e6 * k); } t.frame(); frame++; };
    draw(1);
    const off = t.parts.size;
    t.enabled = true;
    for (let i = 0; i < 30; i++) draw(1);
    const on = Object.fromEntries([...t.parts].map(([k, p]) => [k, +p.gpu.toFixed(2)]));
    bad = true;
    for (let i = 0; i < 30; i++) draw(50); // the card's clock jumped: not counted
    const still = +t.parts.get('room').gpu.toFixed(2);
    const lines = t.lines();
    t.enabled = false;
    return { off, on, still, queries: live, lines, after: t.parts.size };
  });
  r.check(timer.off === 0 && timer.on.room === 6 && timer.on.glow === 2 && timer.still === 6 && timer.queries <= 16 && timer.after === 0 && /room .*6\.00/.test(timer.lines[1]), 'the times by part: both eyes together, a jump of the card’s clock left out, nothing asked while off', J(timer));
  if (!(await page.evaluate(() => window.__vow.timer.parts.size > 0))) await page.keyboard.press('d');
  await until(page, () => /drawn/.test(document.getElementById('debug').textContent), 30000);
  const panel = await page.evaluate(() => document.getElementById('debug').textContent);
  r.check(['room', 'mine', 'hologram', 'glow', 'film', 'workspace'].every((k) => new RegExp(`\\n  ${k} `).test(panel)) && /detail step 0/.test(panel) && /\d+ calls · [\d.]+ M triangles/.test(panel), 'the debug panel shows them, with the step of detail and what was drawn', J(panel.slice(-600)));

  // ---- the graphics card reset: the hall's pictures are let go once they are on it, and must be fetched again ----
  await hold(page, true);
  await frames(page, 2);
  await keepPicture(page, 'before');
  const lost = await page.evaluate(async () => {
    const { renderer, holo } = window.__vow;
    const x = renderer.getContext().getExtension('WEBGL_lose_context');
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const old = holo.room.uniforms.tView.value.source;
    x.loseContext();
    await wait(500);
    const gone = renderer.getContext().isContextLost();
    x.restoreContext();
    return { gone, old: old.uuid };
  });
  await until(page, (old) => window.__vow.holo.room.uniforms.tView.value.source.uuid !== old && [...window.__vow.holo.room.from.keys()].every((t) => t.source.data.width === 0) && window.__vow.holo.room.probedAt === window.__vow.holo.room.lastMix && window.__vow.holo.room.side < 0, 240000, lost.old);
  await frames(page, 4);
  await keepPicture(page, 'after');
  const reset = await compare(page, 'before', 'after');
  r.check(lost.gone && reset.mean < 3, 'the graphics card reset under it: the hall is fetched again and looks as before', J({ lost, reset }));
  await page.close();

  // ---- a phone-class GPU, and someone who is gone again before it is ready ----
  const lite = await open(browser, url, r, { quality: 'lite' });
  // (Gone in the very frame its mine is there: a key pressed from out here can come much later.)
  const early = await lite.evaluate(
    () =>
      new Promise((res) => {
        const go = (kind) => window.__vow.interaction.hooks.controlAction({ kind });
        const each = () => {
          const { mine, holo } = window.__vow;
          if (!mine) return requestAnimationFrame(each);
          go('dozer');
          res(!holo?.table.on);
        };
        go('room');
        requestAnimationFrame(each);
      }),
  );
  await until(lite, () => window.__vow.mine && !window.__vow.mine.view.external && window.__vow.interaction.stage === null, 400000);
  await until(lite, () => window.__vow.holo && window.__vow.mine.compiled !== null, 400000);
  await frames(lite, 6);
  const cab = await lite.evaluate(async () => {
    const { LASER } = await import('/src/scene/mine/terrain.ts');
    const v = window.__vow.mine.view;
    return { mode: v.mode, laser: LASER.uLaser.value.x, planes: v.planes.length, scale: v.scale, size: v.shadowSize };
  });
  r.check(early && cab.mode === 'cab' && cab.laser === 0 && cab.planes === 0 && cab.scale === 1, 'off to the Dozer Cab while the hall is still being made: the cab is as ever, its shaders made too', J([early, cab]));
  // (Out of the cab first: Y in there looks through the machine.)
  await pressUntil(lite, 'b', () => window.__vow.interaction.stage === null && !window.__vow.screens.isSuspended, 60000);
  await lite.keyboard.press('y');
  await until(lite, () => window.__vow.mine.view.external && window.__vow.holo.table.show >= 1, 400000);
  await frames(lite, 3);
  const phone = await lite.evaluate(() => {
    const { holo, mine, renderer } = window.__vow;
    return { detail: holo.detail, samples: holo.pass.samples, map: mine.sun.shadow.mapSize.x, err: renderer.getContext().getError() };
  });
  r.check(phone.detail === 3 && phone.samples === 2 && phone.map === 1024 && !phone.err, 'on a phone-class GPU the hall starts from the fourth step', J(phone));
  await lite.close();
}
