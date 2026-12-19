// The haul drill end to end, driven by a simple autopilot through the dev API (mine.drive + mine.simulate,
// so it runs as fast as the machine allows and the same every time): to the loader (queueing at the bar
// while truck 21 is loaded), spot, load, check the payload, sound the horn when overloaded, haul to this
// load's dump (the bay; the paddock and the edge backing in), tip, lower the body; all the loads.
import { openMine } from './lib.mjs';

export async function haul(browser, url, r, cycles = 3) {
  r.section(`${cycles} load${cycles > 1 ? 's' : ''} with the autopilot`);
  const page = await openMine(browser, url, r, { width: 640, height: 360 });
  page.setDefaultTimeout(600000);
  await page.evaluate(async () => {
    const { pursue } = await import('/src/scene/mine/aitruck.ts');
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
    // Pure pursuit (the AI truck's) along pts at up to vmax; stop with the front axle on the last point.
    window.__follow = (pts, vmax, seconds) => {
      const dt = 1 / 30;
      const p = { path: pts, i: -1, reverse: false };
      let t = 0;
      while (t < seconds) {
        const g = pursue(k, p, 4 + Math.abs(k.v) * 0.6);
        const vT = Math.min(vmax, Math.sqrt(2 * 0.8 * Math.max(0, g.remain - 0.2)));
        let thr = k.v < vT - 0.15 ? 0.75 : k.v > vT + 0.15 ? -0.7 : 0.1;
        if (g.remain < 0.25) thr = -1;
        mine.drive({ throttle: thr, steer: g.remain < 0.25 ? 0 : g.steer, lift: 0, tilt: 0 });
        mine.simulate(cam, dt * 3, dt);
        t += dt * 3;
        if (g.remain < 0.3 && Math.abs(k.v) < 0.03) break;
        // The way in changed (the queue shut or opened): stop and take the new one.
        if (mine.haul.phase === 'toLoader' && mine.haul.route !== pts) break;
      }
      mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.5);
      return st();
    };
    // Backing in: the rear axle along pts (the drill's route while reversing) at up to vmax; stop at its end.
    window.__back = (pts, vmax, seconds) => {
      const dt = 1 / 30;
      const p = { path: pts, i: -1, reverse: true };
      k.dir = -1;
      let t = 0;
      while (t < seconds) {
        const g = pursue(k, p, 3.5);
        const vT = Math.min(vmax, Math.sqrt(2 * 0.6 * Math.max(0, g.remain - 0.1)));
        const sp = -k.v;
        let thr = sp < vT - 0.1 ? 0.8 : sp > vT + 0.1 ? -0.7 : 0.15;
        if (g.remain < 0.12) thr = -1;
        mine.drive({ throttle: thr, steer: g.steer, lift: 0, tilt: 0 });
        mine.simulate(cam, dt * 3, dt);
        t += dt * 3;
        if (g.remain < 0.15 && Math.abs(k.v) < 0.03) break;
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

  const kinds = await page.evaluate(async () => (await import('/src/scene/mine/haul.ts')).DUMPS);
  for (let c = 0; c < cycles; c++) {
    // To the loader: queue at the bar while truck 21 is in, on to the spot at the loader's one blast.
    const q = await page.evaluate(() => {
      const mine = window.__vow.mine;
      const h = mine.haul;
      mine.truck.dir = 1;
      const out = { shut: false, waited: 0, toQueue: null };
      for (let n = 0; n < 8 && h.phase === 'toLoader'; n++) {
        out.at = window.__follow(h.route, 2.6, 150);
        if (h.phase !== 'toLoader') break;
        if (h.queueShutNow) {
          // Stopped short of the bar (the way in changed under way): on to it first.
          if (mine.truck.x > -16.4 + 1.5) continue;
          if (!out.shut) out.toQueue = mine.truck.x;
          out.shut = true;
          for (; out.waited < 240 && h.queueShutNow; out.waited++) window.__wait(1);
        } else if (Math.hypot(mine.truck.x + 46.4, mine.truck.z + 172) < 3) break;
      }
      return out;
    });
    await flush();
    if (c === 0 || c === 2)
      r.check(q.shut && Math.abs(q.toQueue - -16.4) < 1.2 && q.waited > 3 && q.waited < 240, `load ${c + 1}: queued at the bar while truck 21 was loaded (${q.waited} s), then called in`, JSON.stringify(q));
    await page.evaluate(() => {
      window.__vow.mine.truck.dir = 0;
      return window.__wait(3, () => window.__vow.mine.haul.phase !== 'toLoader');
    });
    await flush();
    r.check((await phase()) === 'loading', `load ${c + 1}: spotted, the loader comes`, await page.evaluate(() => window.__st()));
    await page.evaluate(() => (window.__vow.mine.bucketWatch = { min: Infinity, over: 0 }));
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
    // The loader's bucket never goes through the body's sides, tipping or skimming (its arms and bucket
    // are the class's high-lift ones: realism.mjs).
    const bw = await page.evaluate(() => {
      const w = window.__vow.mine.bucketWatch;
      window.__vow.mine.bucketWatch = null;
      return w;
    });
    r.check(bw.over > 30 && bw.min > 0, `load ${c + 1}: the loader's bucket stays over the body's sides (lowest ${(bw.min * 100).toFixed(0)} cm above them, over them ${bw.over} frames)`, JSON.stringify(bw));
    // Pull away, then follow the route to the dump: into the bay, or past the square or slot to back in.
    const kind = kinds[c];
    const back = await page.evaluate((kind) => {
      const mine = window.__vow.mine;
      const cam = window.__vow.camera;
      const k = mine.truck;
      k.dir = 1;
      for (let i = 0; i < 300 && mine.haul.phase !== 'toDump'; i++) {
        mine.drive({ throttle: k.v < 1.5 ? 0.5 : 0, steer: 0, lift: 0, tilt: 0 });
        mine.simulate(cam, 0.1);
      }
      const there = window.__follow(mine.haul.route, 3.5, 200);
      if (kind === 'bay') return null;
      k.dir = -1;
      mine.simulate(cam, 0.3);
      const phase = mine.haul.phase;
      if (phase !== 'backing') return { phase, there };
      return { phase, there, at: window.__back(mine.haul.route, 1.3, 120) };
    }, kind);
    await flush();
    if (back) r.check(back.phase === 'backing', `load ${c + 1}: past the ${kind === 'paddock' ? 'square' : 'slot'}, R: backing in`, JSON.stringify(back));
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
    if (kind === 'edge') r.check(!!res && res.kind === 'edge' && res.dumpErr > -0.1 && res.dumpErr < 1.8 && !res.touched && !res.climbed && res.square < 12 && res.score > 0.8, `load ${c + 1}: backed square to the berm, stopped short of it, tipped over the edge, scored`, JSON.stringify(res));
    else r.check(!!res && res.kind === kind && res.dumpErr < 2 && res.score > 0.8, `load ${c + 1}: dumped ${kind === 'bay' ? 'in the bay' : 'in the paddock square'}, scored`, JSON.stringify(res));
  }
  const end = await page.evaluate(() => ({ phase: window.__vow.mine.haul.phase, loads: window.__vow.mine.haul.results.length, score: window.__vow.mine.haul.score }));
  if (cycles === 3) r.check(end.phase === 'done' && end.loads === 3, 'the drill completes after three loads', JSON.stringify(end));
  console.log(`  average score ${Math.round(end.score * 100)} %`);
  await page.close();
}

// The dumps' and the queue's own rules, set up directly: pulling past the queue bar while truck 21 is
// loaded, backing into the berm and up onto it (too fast, too), truck 21 giving way when the truck
// driven is at the loader first.
export async function dumpRules(browser, url, r) {
  r.section('the queue, the berm, giving way');
  const page = await openMine(browser, url, r, { width: 480, height: 270 });
  page.setDefaultTimeout(600000);
  const res = await page.evaluate(async () => {
    const { rearAxle } = await import('/src/scene/mine/aitruck.ts');
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    window.__vow.screens.workspace.visible = false;
    mine.switchMachine('truck', true);
    mine.startHaul();
    const h = mine.haul;
    const k = mine.truck;
    const charges = [];
    h.onCharge = (rule, sev) => charges.push(`${rule}:${sev}`);
    const out = {};
    // 1. Past the bar while truck 21 is loaded.
    out.shut = h.queueShutNow;
    out.route = h.route[h.route.length - 1];
    k.place(-10, -172, Math.PI / 2, mine.world);
    k.dir = 1;
    for (let i = 0; i < 60 && k.x > -21; i++) {
      mine.drive({ throttle: 0.6, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.2);
    }
    mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
    mine.simulate(cam, 1);
    out.jump = charges.splice(0);
    out.hint = h.card(k).lines[0].text;
    // 2. Truck 21 loaded and away, parked at its stockpile.
    k.place(14, -172, Math.PI / 2, mine.world);
    for (let i = 0; i < 160 && h.ai.state !== 'parked'; i++) mine.simulate(cam, 1);
    out.aiParked = h.ai.state;
    out.open = !h.queueShutNow;
    // 3. The truck driven at the loader first: truck 21, sent in, waits at its hold point.
    k.place(-46.4, -172, Math.PI / 2, mine.world);
    k.dir = 0;
    h.aiDispatch = true;
    for (let i = 0; i < 60 && h.ai.state !== 'waiting'; i++) mine.simulate(cam, 1);
    out.waiting = h.ai.state;
    out.stillShutForMe = h.queueShutNow;
    // Gone (as if hauling to a dump): in it goes.
    h.phase = 'toDump';
    k.place(30, -194, -Math.PI / 2, mine.world);
    for (let i = 0; i < 10 && h.ai.state === 'waiting'; i++) mine.simulate(cam, 1);
    out.goes = h.ai.state;
    // 4. The edge: back from 12 m out, fast, into the berm and on up it.
    h.cycle = 2;
    h.phase = 'toDump';
    k.place(29, -205.6 + 12 + 7.35, Math.PI, mine.world);
    k.payload = 38;
    k.dir = -1;
    charges.length = 0;
    let rise = 0;
    for (let i = 0; i < 120; i++) {
      mine.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1, 1 / 30);
      const ra = rearAxle(k);
      rise = Math.max(rise, mine.ground.height(ra.x, ra.z) - mine.ground.height(29, -200));
      if (charges.some((c) => c.startsWith('berm-climb'))) break;
    }
    mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
    mine.simulate(cam, 0.5);
    out.edge = { phase: h.phase, charges: charges.splice(0), rise: +rise.toFixed(2), alert: h.card(k).alert ?? '' };
    return out;
  });
  const J = (o) => JSON.stringify(o);
  r.check(res.shut && Math.abs(res.route[0] - -16.4) < 0.1, 'truck 21 at the loader: the way in stops at the queue bar', J(res));
  r.check(res.jump.includes('queue-jump:moderate') && /queue bar/.test(res.hint), 'pulled past the bar while it was loaded: charged, told to stop', J(res.jump) + res.hint);
  r.check(res.aiParked === 'parked' && res.open, 'truck 21 loaded, away, tipped on its stockpile and parked; the queue open', J(res));
  r.check(res.waiting === 'waiting' && !res.stillShutForMe, 'sent back in while the truck driven is at the loader: truck 21 waits its turn', J(res));
  r.check(res.goes === 'spotting', 'the loader free again: truck 21 goes in', J(res));
  const c = res.edge.charges;
  r.check(res.edge.phase === 'backing' && c.includes('reverse-fast:minor') && c.includes('berm-touch:minor') && c.includes('berm-climb:critical'), 'backing fast into the berm and up it: reverse-fast, berm-touch, berm-climb (critical)', J(res.edge));
  r.check(/ON THE BERM/.test(res.edge.alert), 'on the berm: the card says stop', J(res.edge));
  await page.close();
}
