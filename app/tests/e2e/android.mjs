// The mine in an Android browser (block 15): what the neckband would run, emulated. An Android
// phone's browser (its user agent, a touch screen, 2 device pixels a pixel) in a 640 × 360 window (small,
// so software WebGL keeps up), the processor slowed 4× for a phone-class chip. The mine picks its lite
// quality there (scene/mine/host.ts), runs and draws, and is driven with a gamepad. What a frame costs
// is printed for docs/PORTING.md; in software WebGL only the comparison between the two qualities,
// and the processor's share, mean anything, not the frame rate itself.
const J = (x) => ' ' + JSON.stringify(x).slice(0, 700);
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Mobile Safari/537.36';

async function open(browser, url, r, quality) {
  const ctx = await browser.newContext({ userAgent: ANDROID_UA, viewport: { width: 640, height: 360 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => r.check(false, `no page error on Android (${quality ?? 'auto'}): ${e.message.slice(0, 200)}`));
  await page.addInitScript(() => {
    localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true }));
    localStorage.setItem('vow.mine.tour', 'done');
    const pad = { id: 'test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad];
  });
  const u = new URL(url);
  if (quality) u.searchParams.set('quality', quality);
  const t0 = Date.now();
  await page.goto(u.href, { timeout: 180000 });
  await page.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 300000 });
  const cont = page.getByText('Continue · 繼續');
  if (await cont.count()) await cont.click({ timeout: 30000 }).catch(() => {});
  return { ctx, page, loadS: (Date.now() - t0) / 1000 };
}

/** n frames: the median gap between them, and the mine's own processor time a frame (update, and handing the frame to WebGL). */
function measure(page, n) {
  return page.evaluate(async (n) => {
    const m = window.__vow.mine;
    const up = m.update.bind(m);
    const rd = m.render.bind(m);
    const cpu = { update: [], render: [] };
    m.update = (...a) => {
      const t = performance.now();
      up(...a);
      cpu.update.push(performance.now() - t);
    };
    m.render = (...a) => {
      const t = performance.now();
      rd(...a);
      cpu.render.push(performance.now() - t);
    };
    const gaps = [];
    let last = performance.now();
    await new Promise((res) => {
      let i = 0;
      const f = () => {
        const now = performance.now();
        gaps.push(now - last);
        last = now;
        if (++i >= n) res();
        else requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    delete m.update;
    delete m.render;
    const med = (a) => {
      const s = [...a].sort((x, y) => x - y);
      return +(s[s.length >> 1] ?? 0).toFixed(1);
    };
    const r = window.__vow.renderer;
    return {
      frame: med(gaps.slice(2)),
      update: med(cpu.update),
      render: med(cpu.render),
      calls: m.passCost.calls,
      triangles: m.passCost.triangles,
      geometries: r.info.memory.geometries,
      textures: r.info.memory.textures,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null,
    };
  }, n);
}

export async function android(_page, r) {
  const browser = _page.context().browser();
  const url = _page.url();
  const lite = await open(browser, url, r);
  try {
    const page = lite.page;
    const setup = await page.evaluate(() => {
      const v = window.__vow;
      const c = v.renderer.domElement;
      return { ua: navigator.userAgent.includes('Android'), touch: navigator.maxTouchPoints > 0, dpr: window.devicePixelRatio, ratio: v.renderer.getPixelRatio(), w: c.width, h: c.height, shadow: v.mine.sun.shadow.mapSize.x, gl2: v.renderer.capabilities.isWebGL2, maxTex: v.renderer.capabilities.maxTextureSize };
    });
    r.check(setup.ua && setup.touch && setup.dpr === 2 && setup.ratio === 1.5 && setup.w === 960 && setup.h === 540 && setup.shadow === 2048 && setup.gl2, 'Android: the mine picks its lite quality (pixel ratio held to 1.5, a 2048 shadow map) on WebGL 2', J(setup));

    // What a frame costs: as it is, then with the processor 4× slower.
    await page.evaluate(() => new Promise((res) => setTimeout(res, 3000)));
    const asIs = await measure(page, 24);
    const cdp = await lite.ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const slow = await measure(page, 16);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log(`  android lite: load ${lite.loadS.toFixed(0)} s · ${J({ asIs, cpu4x: slow })}`);
    r.check(asIs.calls > 50 && asIs.calls < 1500 && slow.update > asIs.update && slow.update < 60, 'Android: it runs and draws; the mine\'s own processor time a frame is measured, as it is and with the processor 4× slower', J({ asIs, slow }));

    // Driven with a gamepad (the neckband has no keyboard): Start takes the controls, the stick drives.
    const drive = await page.evaluate(async () => {
      const m = window.__vow.mine;
      const pad = window.__pad;
      const frames = (n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      pad.buttons[9].pressed = true;
      pad.buttons[9].value = 1;
      await frames(3);
      pad.buttons[9].pressed = false;
      pad.buttons[9].value = 0;
      await frames(3);
      const driving = m.input.driving;
      const until = async (fn, k) => { for (let i = 0; i < k && !fn(); i++) await frames(1); return fn(); };
      await until(() => m.state().engine === 'running', 400);
      const x0 = m.vehicle.x;
      const z0 = m.vehicle.z;
      pad.axes[1] = -1;
      const moved = await until(() => Math.hypot(m.vehicle.x - x0, m.vehicle.z - z0) > 0.5, 600);
      pad.axes[1] = 0;
      return { driving, engine: m.state().engine, moved, source: m.input.source };
    });
    r.check(drive.driving && drive.moved && drive.source === 'pad', 'Android: driven with a gamepad (Start, then the left stick)', J(drive));

    await lite.ctx.close();
    lite.closed = true;
    // The same in full quality: lite draws a frame quicker.
    const full = await open(browser, url, r, 'full');
    try {
      const f = await full.page.evaluate(() => ({ ratio: window.__vow.renderer.getPixelRatio(), shadow: window.__vow.mine.sun.shadow.mapSize.x }));
      await full.page.evaluate(() => new Promise((res) => setTimeout(res, 3000)));
      const fm = await measure(full.page, 24);
      console.log(`  android full: load ${full.loadS.toFixed(0)} s · ${J({ f, fm })}`);
      r.check(f.ratio === 2 && f.shadow === 4096 && asIs.frame < fm.frame, '?quality=full overrides it (2 device pixels a pixel, a 4096 shadow map); lite draws a frame quicker', J({ lite: asIs.frame, full: fm.frame, f }));
    } finally {
      await full.ctx.close();
    }
  } finally {
    if (!lite.closed) await lite.ctx.close();
  }
}
