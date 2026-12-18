// The haul drill end to end, driven by a simple autopilot through the dev API (mine.drive + mine.simulate,
// so it runs as fast as the machine allows and the same every time): to the loader, spot, load, check
// the payload, sound the horn when overloaded, haul to the bay, tip, lower the body; all the loads.
import { openMine } from './lib.mjs';

export async function haul(browser, url, r, cycles = 3) {
  r.section(`${cycles} load${cycles > 1 ? 's' : ''} with the autopilot`);
  const page = await openMine(browser, url, r, { width: 640, height: 360 });
  page.setDefaultTimeout(600000);
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    window.__vow.screens.workspace.visible = false;
    const log = (window.__log = []);
    const o = mine.onToast;
    mine.onToast = (m) => {
      log.push('toast: ' + m);
      o && o.call(mine, m);
    };
    mine.setView({ mode: 'cab' });
    mine.switchMachine('truck', true);
    mine.startHaul();
    mine.drive({ throttle: 0, steer: 0, lift: 0, tilt: 0 });
    mine.simulate(cam, 4);
    const k = mine.truck;
    const st = () => {
      const s = mine.state();
      return `t ${mine.t.toFixed(1)} ${s.haul}#${s.haulCycle} x ${s.x} z ${s.z} v ${s.speed} dir ${s.dir} tip ${s.tip} pay ${s.payload} loader ${s.loader}`;
    };
    window.__st = st;
    // Pure pursuit along pts at up to vmax; stop with the front axle on the last point.
    window.__follow = (pts, vmax, seconds) => {
      const dt = 1 / 30;
      const end = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      const L = Math.hypot(end[0] - prev[0], end[1] - prev[1]);
      const dir = [(end[0] - prev[0]) / L, (end[1] - prev[1]) / L];
      let idx = 0;
      let t = 0;
      while (t < seconds) {
        const fx = k.x;
        const fz = k.z;
        while (idx < pts.length - 1 && Math.hypot(pts[idx][0] - fx, pts[idx][1] - fz) < 7) idx++;
        const last = idx === pts.length - 1;
        const tg = last ? [end[0] + dir[0] * 4, end[1] + dir[1] * 4] : pts[idx];
        const want = Math.atan2(-(tg[0] - fx), -(tg[1] - fz));
        let err = want - k.yawF;
        err = Math.atan2(Math.sin(err), Math.cos(err));
        let steer = -err * 2.2;
        if (last) steer += -((fx - end[0]) * -dir[1] + (fz - end[1]) * dir[0]) * 0.25;
        steer = Math.max(-1, Math.min(1, steer));
        const along = (fx - end[0]) * dir[0] + (fz - end[1]) * dir[1];
        let vT = vmax;
        if (last) vT = Math.min(vmax, Math.sqrt(2 * 0.9 * Math.max(0, -along - 0.15)));
        let thr = k.v < vT - 0.15 ? 0.55 : k.v > vT + 0.15 ? -0.7 : 0.05;
        if (last && along > -0.25) thr = -1;
        mine.drive({ throttle: thr, steer: last && along > -0.25 ? 0 : steer, lift: 0, tilt: 0 });
        mine.simulate(cam, dt * 3, dt);
        t += dt * 3;
        if (last && along > -0.3 && Math.abs(k.v) < 0.03) break;
      }
      mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.5);
      return st();
    };
    window.__wait = (seconds, until) => {
      for (let t = 0; t < seconds; t += 1) {
        mine.simulate(cam, 1);
        if (until && until()) break;
      }
      return st();
    };
  });
  const flush = async () => {
    const l = await page.evaluate(() => window.__log.splice(0));
    for (const s of l) if (s.startsWith('toast: ')) console.log('  ' + s);
  };
  const phase = () => page.evaluate(() => window.__vow.mine.haul.phase);

  for (let c = 0; c < cycles; c++) {
    // To the loader and spot.
    await page.evaluate(() => {
      const mine = window.__vow.mine;
      mine.truck.dir = 1;
      return window.__follow(mine.haul.route, 2.6, 150);
    });
    await page.evaluate(() => {
      window.__vow.mine.truck.dir = 0;
      return window.__wait(3, () => window.__vow.mine.haul.phase !== 'toLoader');
    });
    await flush();
    r.check((await phase()) === 'loading', `load ${c + 1}: spotted, the loader comes`, await page.evaluate(() => window.__st()));
    // Loading (four passes).
    for (let i = 0; i < 40 && (await phase()) !== 'loaded'; i++) await page.evaluate(() => window.__wait(8, () => window.__vow.mine.haul.phase === 'loaded'));
    await flush();
    r.check((await phase()) === 'loaded', `load ${c + 1}: loaded`, await page.evaluate(() => window.__st()));
    // Check the payload (look at the display); horn when overloaded, the loader skims it.
    const pay = await page.evaluate(() => {
      const mine = window.__vow.mine;
      const k = mine.truck;
      const g = mine.gaugesInView;
      mine.gaugesInView = () => true;
      window.__wait(2);
      mine.gaugesInView = g;
      const before = k.payload;
      if (k.payload > 41.05) {
        mine.onEvent('horn');
        window.__wait(90, () => !mine.haul.skimming);
        window.__wait(3);
      }
      return { before, after: k.payload };
    });
    await flush();
    r.check(pay.after >= 35 && pay.after <= 41.1, `load ${c + 1}: payload in the band (${pay.before.toFixed(1)} → ${pay.after.toFixed(1)} t)`);
    if (c === 1) r.check(pay.before > 41.05 && pay.after < pay.before, 'load 2: overloaded, horn, skimmed back into the band', JSON.stringify(pay));
    // Pull away, then follow the route to the bay.
    await page.evaluate(() => {
      const mine = window.__vow.mine;
      const cam = window.__vow.camera;
      const k = mine.truck;
      k.dir = 1;
      for (let i = 0; i < 300 && mine.haul.phase !== 'toDump'; i++) {
        mine.drive({ throttle: k.v < 1.5 ? 0.5 : 0, steer: 0, lift: 0, tilt: 0 });
        mine.simulate(cam, 0.1);
      }
      return window.__follow(mine.haul.route, 3.5, 200);
    });
    await flush();
    // Tip, then lower the body.
    await page.evaluate(() => {
      const mine = window.__vow.mine;
      const cam = window.__vow.camera;
      const k = mine.truck;
      k.dir = 0;
      mine.simulate(cam, 1);
      for (let i = 0; i < 300 && (k.tip < 1.1 || k.payload > 0.3); i++) {
        mine.drive({ throttle: -1, steer: 0, lift: 1, tilt: 0 });
        mine.simulate(cam, 0.1);
      }
      for (let i = 0; i < 300 && k.tip > 0.001; i++) {
        mine.drive({ throttle: -1, steer: 0, lift: -1, tilt: 0 });
        mine.simulate(cam, 0.1);
      }
      mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 1);
    });
    await flush();
    const res = await page.evaluate((c) => window.__vow.mine.haul.results[c] ?? null, c);
    r.check(!!res && res.dumpErr < 2 && res.score > 0.8, `load ${c + 1}: dumped in the bay, scored`, JSON.stringify(res));
  }
  const end = await page.evaluate(() => ({ phase: window.__vow.mine.haul.phase, loads: window.__vow.mine.haul.results.length, score: window.__vow.mine.haul.score }));
  if (cycles === 3) r.check(end.phase === 'done' && end.loads === 3, 'the drill completes after three loads', JSON.stringify(end));
  console.log(`  average score ${Math.round(end.score * 100)} %`);
  await page.close();
}
