// The assessed run's rules (block 3 of the roadmap): the rules themselves, fed made-up observations
// (assessment.ts and zones.ts straight from the dev server), then the wiring in the cab: both pedals
// with the keys, the retarder, coasting in N, the selector while moving, a speed zone, a rule
// switched off from the instructor's console.
import { frames, inTruck, press, pressUntil, running, toasts, until } from './lib.mjs';

const J = (x) => JSON.stringify(x);

/** The rules on their own: each scenario a fresh run, stepped at 10 Hz. */
async function logic(page, r) {
  const res = await page.evaluate(async () => {
    const A = await import('/src/scene/mine/assessment.ts');
    const Z = await import('/src/scene/mine/zones.ts');
    const base = (machine) => ({
      t: 0, dt: 0.1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, v: 0, gear: 1, lift: 0, tilt: 0, ripper: 0, load: 0, rpm: 800,
      engine: 'running', driving: true, blocked: 'none', headYaw: 0, headPitch: 0, view: 'cab', orbit: null, walked: null, displayWatched: false, cameraWatched: false,
      belt: true, horn: false, lights: false, dark: false, edge: Infinity, person: Infinity, bladeGap: 1, faults: { hydraulic: false, overheat: false },
      hit: null, drill: null, machine, body: 0, limit: machine === 'truck' ? 30 : Infinity, zone: machine === 'truck' ? 'haul road' : '',
      gas: 0, brakePedal: 0, dir: 1, retarder: false, loaded: false,
    });
    const run = (machine = 'truck', off = []) => {
      const a = new A.Assessment();
      for (const id of off) a.off.add(id);
      const o = base(machine);
      a.start(0, o, false);
      const step = (secs, patch = {}) => {
        Object.assign(o, patch);
        for (let t = 0; t < secs - 1e-9; t += 0.1) {
          o.t += 0.1;
          a.update(o);
        }
      };
      const blasts = (n) => {
        for (let i = 0; i < n; i++) {
          a.horn();
          step(0.3);
        }
        step(0.5);
      };
      const count = (rule) => a.events.filter((e) => e.rule === rule).length;
      const text = (rule) => a.events.filter((e) => e.rule === rule).map((e) => e.text);
      return { a, o, step, blasts, count, text };
    };
    const out = {};

    // Horn signals: one blast before the engine, two before moving forward, three before reversing.
    const h = run('truck');
    h.a.engineStart(h.o);
    out.startNoHorn = h.count('horn-start');
    h.step(1);
    h.blasts(2);
    h.step(1, { speed: 1 });
    out.twoForward = [h.count('horn-signal'), h.count('horn')];
    h.step(25, { speed: 0 });
    h.blasts(1);
    h.step(1, { speed: 1 });
    out.oneForward = h.text('horn-signal');
    h.step(25, { speed: 0 });
    h.blasts(3);
    h.step(1, { speed: -1 });
    out.threeBack = [h.count('horn-signal'), h.count('horn')];
    // A short stop, the last signal now stale: the truck reverses without one.
    h.step(12, { speed: 0 });
    h.step(1, { speed: -1 });
    out.backNoHorn = h.text('horn');
    const h2 = run('truck');
    h2.blasts(1);
    h2.a.engineStart(h2.o);
    out.startOneBlast = h2.count('horn-start');

    // The pedals and the selector.
    const p = run('truck');
    p.step(1, { speed: 1 });
    p.step(1, { gas: 1, brakePedal: 1 });
    out.gasBrake = p.count('gas-brake');
    p.step(0.5, { gas: 0, brakePedal: 0 });
    p.step(1.5, { dir: 0, speed: 3 });
    out.coast = p.count('neutral-coast');
    p.a.shuttle(p.o);
    out.shuttle = p.count('shuttle');
    const p2 = run('truck');
    p2.step(1, { speed: 1 });
    p2.step(0.3, { gas: 1, brakePedal: 1 });
    p2.step(2, { gas: 0, brakePedal: 0, dir: 0, speed: 1 });
    out.briefAndSlow = [p2.count('gas-brake'), p2.count('neutral-coast')];

    // Loaded down a ramp: the retarder, and not riding the service brakes.
    const d = run('truck');
    d.step(1, { speed: 1 });
    d.step(3, { loaded: true, speed: 5, pitch: -0.08 });
    out.noRetarder = d.count('retarder');
    d.step(6, { brakePedal: 0.5 });
    out.rodeBrakes = d.count('brake-downhill');
    const d2 = run('truck');
    d2.step(1, { speed: 1 });
    d2.step(3, { loaded: true, speed: 5, pitch: -0.08, retarder: true });
    const d3 = run('truck');
    d3.step(1, { speed: 1 });
    d3.step(3, { loaded: true, speed: 5, pitch: 0.08 });
    const d4 = run('truck');
    d4.step(1, { speed: 1 });
    d4.step(3, { loaded: false, speed: 5, pitch: -0.08 });
    out.retarderFine = [d2.count('retarder'), d3.count('retarder'), d4.count('retarder')];

    // Speed zones, and a rule group switched off.
    const L = (m, x, z, site = false, down = false) => {
      const l = Z.speedLimit(m, x, z, site, down);
      return `${l.limit} ${l.zone}`;
    };
    out.zones = [L('dozer', 61, -8.75), L('dozer', -61, -8.75), L('dozer', 0, 0), L('truck', 0, -120), L('truck', 0, -120, false, true), L('truck', -46, -170), L('truck', 46, -190), L('dozer', 61, -8.75, true)];
    const sp = run('dozer');
    sp.step(1, { speed: 1, limit: 8, zone: 'training yard' });
    sp.step(1.5, { speed: 3 });
    out.yardSpeed = sp.text('speed');
    const sp2 = run('dozer');
    sp2.step(1, { speed: 1, limit: 8, zone: 'training yard' });
    sp2.step(1.5, { speed: 2.4 });
    out.yardUnder = sp2.count('speed');
    const off = run('dozer', ['speed']);
    off.step(1, { speed: 1, limit: 8, zone: 'training yard' });
    off.step(1.5, { speed: 3 });
    out.offSpeed = [off.count('speed'), off.a.record().summary.rules_off];
    // Every rule a group: the console can switch any of them.
    out.groups = A.RULES.length;
    return out;
  });

  r.check(res.startNoHorn === 1 && res.startOneBlast === 0, 'horn: one blast before the engine starts, none costs', J(res));
  r.check(res.twoForward[0] === 0 && res.twoForward[1] === 0, 'horn: two blasts, then forward: no mark', J(res.twoForward));
  r.check(res.oneForward.length === 1 && /2 blasts before moving forward \(heard 1\)/.test(res.oneForward[0]), 'horn: one blast, then forward after a stop: the wrong signal', J(res.oneForward));
  r.check(res.threeBack[0] === 1 && res.threeBack[1] === 0, 'horn: three blasts, then reverse: no mark', J(res.threeBack));
  r.check(res.backNoHorn.length === 1 && /Reversed without sounding the horn \(3 blasts\)/.test(res.backNoHorn[0]), 'horn: the truck reversing without it', J(res.backNoHorn));
  r.check(res.gasBrake === 1, 'accelerator and service brake together', J(res));
  r.check(res.coast === 1, 'coasting in neutral', J(res));
  r.check(res.shuttle === 1, 'selector to F / R while moving', J(res));
  r.check(res.briefAndSlow[0] === 0 && res.briefAndSlow[1] === 0, 'a moment of both pedals, or creeping in N: no mark', J(res.briefAndSlow));
  r.check(res.noRetarder === 1 && res.rodeBrakes === 1, 'loaded down a ramp: no retarder, then riding the brakes', J(res));
  r.check(res.retarderFine.every((n) => n === 0), 'retarder on, uphill, or empty: no mark', J(res.retarderFine));
  r.check(
    J(res.zones) === J(['8 training yard', '8 training yard', 'Infinity ', '30 haul road', '20 loaded down a ramp', '10 loading area', '10 dump', 'Infinity ']),
    'speed zones: the yards, the loader, the dump, the road, loaded down a ramp; none on a survey',
    J(res.zones),
  );
  r.check(res.yardSpeed.length === 1 && /8 km\/h limit \(training yard\)/.test(res.yardSpeed[0]) && res.yardUnder === 0, 'the dozer over the yard limit (and not under it)', J(res.yardSpeed));
  r.check(res.offSpeed[0] === 0 && /Speed zones/.test(res.offSpeed[1]), 'a group switched off: not marked, and the record says so', J(res.offSpeed));
}

const events = () => window.__vow.mine.assessment.events.map((e) => e.rule);
const has = (rule) => window.__vow.mine.assessment.events.some((e) => e.rule === rule);

/** In the cab: the keys and the console reach the rules. */
async function cab(page, r) {
  await pressUntil(page, 'm', inTruck);
  // A clear, flat road: the haul drill's start on the pit floor, heading west to the loader.
  await page.evaluate(() => window.__vow.mine.teleport(14, -172, Math.PI / 2));
  await press(page, 'g', 4);
  await press(page, 'Enter');
  await page.waitForFunction(running, null, { timeout: 60000 }).catch(() => {});
  r.check(await page.evaluate(has, 'horn-start'), 'Enter in an assessed run, no horn: marked', J(await page.evaluate(events)));
  await press(page, 'e');
  await page.keyboard.down('w');
  await page.keyboard.down('s');
  await until(page, has, 120000, 'gas-brake').catch(() => {});
  await page.keyboard.up('s');
  await page.keyboard.up('w');
  r.check(await page.evaluate(has, 'gas-brake'), 'W and S held together in the truck: both pedals, marked', J(await page.evaluate(events)));

  await toasts(page);
  await press(page, 'r');
  const ret = await page.evaluate(() => [window.__vow.mine.truck.retarder, window.__vow.mine.guideState().retarder]);
  const t1 = await toasts(page);
  r.check(ret[0] && ret[1] && t1.some((x) => /Retarder on/.test(x)), 'R in the truck: the retarder on (not the ripper)', J(ret) + J(t1));
  // On the flat, off the accelerator: the retarder slows it more than the engine alone.
  const slow = await page.evaluate(() => {
    const m = window.__vow.mine;
    const k = m.truck;
    const cam = window.__vow.camera;
    const coast = (on) => {
      m.teleport(14, -172, Math.PI / 2);
      k.dir = 1;
      k.retarder = on;
      for (let i = 0; i < 60 && k.v < 4; i++) {
        m.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
        m.simulate(cam, 0.1);
      }
      const v0 = k.v;
      m.drive({ throttle: 0, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 2);
      const lost = v0 - k.v;
      m.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 2);
      return lost;
    };
    const off = coast(false);
    const on = coast(true);
    m.drive(null);
    return { off: +off.toFixed(2), on: +on.toFixed(2), still: m.truck.retarding };
  });
  r.check(slow.on > slow.off + 0.8, 'the retarder holds the truck back off the accelerator', J(slow));
  await press(page, 'r');
  r.check(!(await page.evaluate(() => window.__vow.mine.truck.retarder)), 'R again: the retarder off', '');

  // Coasting in N, then the selector to R while it still rolls.
  await page.evaluate(() => window.__vow.mine.teleport(14, -172, Math.PI / 2));
  await frames(page, 3);
  await press(page, 'e');
  await page.keyboard.down('w');
  await until(page, () => window.__vow.mine.truck.v > 3, 120000).catch(() => {});
  await page.keyboard.up('w');
  await press(page, 'n');
  await until(page, has, 120000, 'neutral-coast').catch(() => {});
  r.check(await page.evaluate(has, 'neutral-coast'), 'N while rolling: coasting in neutral, marked', J(await page.evaluate(events)));
  await toasts(page);
  await press(page, 'q');
  const sh = await page.evaluate(() => [window.__vow.mine.assessment.events.some((e) => e.rule === 'shuttle'), window.__vow.mine.truck.dir, Math.abs(window.__vow.mine.truck.v)]);
  const t2 = await toasts(page);
  r.check((sh[0] && sh[1] === 0 && t2.some((x) => /Stop first/.test(x))) || sh[2] < 0.6, 'Q to R while rolling: refused, marked', J(sh) + J(t2));
  await page.keyboard.down('s');
  await until(page, () => Math.abs(window.__vow.mine.truck.v) < 0.05, 120000).catch(() => {});
  await page.keyboard.up('s');

  // Driven into the loading area: its limit, on the dash and in a toast.
  await toasts(page);
  const zone = await page.evaluate(() => {
    const m = window.__vow.mine;
    const k = m.truck;
    const cam = window.__vow.camera;
    m.teleport(-14, -172, Math.PI / 2);
    k.dir = 1;
    for (let i = 0; i < 200 && k.x > -24; i++) {
      m.drive({ throttle: k.v < 2.5 ? 0.6 : 0, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 0.1);
    }
    m.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
    m.simulate(cam, 1);
    m.drive(null);
    const s = m.state();
    return { limit: s.limit, zone: s.zone, x: +k.x.toFixed(1) };
  });
  const t3 = await toasts(page);
  r.check(zone.limit === 10 && zone.zone === 'loading area' && t3.some((x) => /Loading area · 10 km\/h/.test(x)), 'driven into the loading area: 10 km/h, said once', J(zone) + J(t3));

  // The console switches a rule group off, and it is kept.
  const sw = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.command({ type: 'rule', id: 'speed', on: false });
    const snap = m.snapshot().rules.find((g) => g.id === 'speed');
    const kept = localStorage.getItem('vow.mine.rulesOff');
    const noted = m.assessment.events.some((e) => /Rule off: Speed zones/.test(e.text));
    m.command({ type: 'rule', id: 'speed', on: true });
    return { off: !snap.on, kept, noted, back: m.snapshot().rules.find((g) => g.id === 'speed').on, n: m.snapshot().rules.length };
  });
  r.check(sw.off && /speed/.test(sw.kept) && sw.noted && sw.back && sw.n >= 15, 'the console switches a rule group off and on (kept, noted in the run)', J(sw));
}

export async function rules(page, r) {
  await logic(page, r);
  await cab(page, r);
}
