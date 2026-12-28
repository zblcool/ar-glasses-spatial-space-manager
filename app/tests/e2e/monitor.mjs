// The excavator's cab monitor (block E4): its pages (home with the cameras and the gauges, the payload
// scale, the cameras large, the machine's data), stepped through with Y / ⇧Y and a pad's A; what each shows
// against the machine's own state; the engine's gauges (fuel burnt, the coolant warming, the hour meter);
// the warning lamps and the alarm (coolant hot, fuel low, out of fuel, hydraulic oil hot, the lock lever,
// over the load chart, near tipping, a bucket not weighed).
import { frames, padPress, press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';
const screen = (page) => page.evaluate(() => window.__vow.mine.monitorScreen());
const has = (s, ...words) => words.every((w) => s.texts.some((t) => t === w || t.includes(w)));

export async function monitor(page, r) {
  await toasts(page);
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.ex30.showPage('home');
    const d = mine.digger;
    d.overheat = false;
    d.coolant = 84;
    d.fuel = 0.62;
    d.hyd.oilT = 50;
    d.fill = d.fillMass = 0;
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.3;
    d.bucket = 1.0;
    mine.simulate(window.__vow.camera, 0.5);
  });
  await toasts(page);

  // HOME: the cameras over the left of the screen, the gauges beside them.
  const home = await screen(page);
  const st = await page.evaluate(() => ({ ...window.__vow.mine.state(), mode: window.__vow.mine.digger.hyd.mode }));
  r.check(
    home.page === 'home' &&
      has(home, 'HOME', 'LOAD', 'CAMERA', 'DATA', `${st.hours.toFixed(1)} h`, 'rpm', 'FUEL', `${Math.round(st.fuel * 100)}%`, 'COOLANT', 'HYD OIL', 'REAR', 'RIGHT', 'L/h') &&
      has(home, st.mode) &&
      home.cams &&
      home.fitted.scale > 0.5 &&
      home.fitted.scale < 0.7 &&
      home.fitted.right < 0,
    `HOME: the rear and right cameras over the left ${Math.round(home.fitted.scale * 100)}% of the screen; the engine speed, the work mode, travel speed, auto-idle, fuel ${Math.round(st.fuel * 100)}%, coolant, hydraulic oil, the hour meter (${st.hours.toFixed(1)} h), what it burns`,
    J(home),
  );

  // Y: the pages in turn, each said; ⇧Y back; a pad's A too.
  await press(page, 'y');
  const load = await screen(page);
  const t1 = await toasts(page);
  const sc = await page.evaluate(() => {
    const s = window.__vow.mine.digger.scale;
    return { total: s.total, target: s.target, passes: s.passes };
  });
  r.check(
    load.page === 'load' && !load.cams && has(load, 'BUCKET', 'TRUCK', `${sc.total.toFixed(1)} t`, `of ${sc.target} t`, `PASSES ${sc.passes}`) && t1.some((x) => /^Monitor: LOAD · Y: next page, ⇧Y: back/.test(x)),
    `Y: the LOAD page (the payload scale: ${sc.total.toFixed(1)} of ${sc.target} t, ${sc.passes} passes), the cameras' pictures off it and not drawn`,
    J({ load, t1 }),
  );
  const drawn0 = await page.evaluate(() => window.__vow.mine.digCams().drawn);
  await frames(page, 6);
  const drawn1 = await page.evaluate(() => window.__vow.mine.digCams().drawn);
  r.check(drawn1 === drawn0, `on a page without them, the cameras cost nothing (${drawn1 - drawn0} pictures in 6 frames)`, J({ drawn0, drawn1 }));
  await press(page, 'y');
  const cam = await screen(page);
  r.check(cam.page === 'camera' && cam.cams && cam.fitted.scale > home.fitted.scale + 0.05 && Math.abs(cam.fitted.right) < 0.005, `Y: the CAMERA page, the two pictures larger (${Math.round(cam.fitted.scale * 100)}% of the screen) and in the middle`, J(cam));
  await press(page, 'y');
  const data = await screen(page);
  const ds = await page.evaluate(() => window.__vow.mine.state());
  const deg = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}°`;
  r.check(
    data.page === 'data' &&
      !data.cams &&
      has(data, 'CYLINDERS (bar)', 'BOOM', 'STICK', 'BUCKET', 'PUMP A/B', 'SWING', 'PITCH', 'ROLL', 'TEETH', 'LOAD CHART') &&
      data.texts.includes(String(Math.round(ds.cylBoomHead))) &&
      data.texts.some((t) => Math.abs(parseFloat(t) - ds.sensBoom) < 0.2 && /°$/.test(t)) &&
      data.texts.some((t) => t === `${ds.toothHeight >= 0 ? '+' : ''}${ds.toothHeight.toFixed(2)} m`),
    `Y: the DATA page: each cylinder's head and rod pressure (the boom's ${Math.round(ds.cylBoomHead)} bar), the pumps', the links' angles (boom ${deg(ds.sensBoom)}), the swing, pitch and roll, the teeth (${ds.toothHeight.toFixed(2)} m), the load chart`,
    J({ data, ds: { cylBoomHead: ds.cylBoomHead, sensBoom: ds.sensBoom, toothHeight: ds.toothHeight } }),
  );
  await press(page, 'y');
  const gp = await screen(page);
  r.check(gp.page === 'grade' && !gp.cams && has(gp, 'GRADE') && (has(gp, 'NO TARGET') || gp.texts.some((t) => /^(CUT|OVER) \d|^ON GRADE$|^MOVED$/.test(t))), `Y: the GRADE page (the 2D grade guidance, block E7: ${gp.texts.includes('NO TARGET') ? 'no target set' : 'its reading'})`, J(gp));
  await press(page, 'y');
  const wrap = (await screen(page)).page;
  await press(page, 'Shift+Y');
  const back = (await screen(page)).page;
  await page.evaluate(() => (window.__padOn = true));
  await frames(page, 3);
  await padPress(page, 0);
  const padNext = (await screen(page)).page;
  const guide = await page.evaluate(() => window.__vow.mine.guideState().monitor);
  await page.evaluate(() => (window.__padOn = false));
  await frames(page, 3);
  r.check(wrap === 'home' && back === 'grade' && padNext === 'home' && guide === 'HOME', `Y wraps round to HOME, ⇧Y goes back (to GRADE), a pad's A steps on (to HOME); the key guide shows the page (${guide})`, J({ wrap, back, padNext, guide }));

  // The engine's gauges: worked a while, it burns more than idling, the coolant warms from cold, the hours run.
  const gauges = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    d.coolant = 25;
    mine.drive({});
    mine.simulate(cam, 6);
    const idle = { rate: d.fuelRate, rpm: d.rpm };
    const f0 = d.fuel;
    const h0 = d.hours;
    // Swing back and forth with the boom working: about 3 minutes.
    for (let i = 0; i < 36; i++) {
      mine.drive({ steer: i % 2 ? 1 : -1, lift: i % 2 ? 0.8 : -0.6 });
      mine.simulate(cam, 5);
    }
    mine.drive({ steer: 1, lift: 1 });
    mine.simulate(cam, 0.6);
    const work = { rate: d.fuelRate, rpm: d.rpm };
    mine.drive({});
    mine.simulate(cam, 0.5);
    return { idle, work, burnt: (f0 - d.fuel) * 490, hours: d.hours - h0, coolant: d.coolant };
  });
  r.check(
    gauges.work.rate > gauges.idle.rate * 3 && gauges.idle.rate > 1 && gauges.idle.rate < 6 && gauges.burnt > 0.3 && gauges.burnt < 3 && gauges.coolant > 60 && gauges.coolant < 95 && Math.abs(gauges.hours - 181 / 3600) < 0.002,
    `the engine's gauges: ${gauges.idle.rate.toFixed(1)} L/h idling, ${gauges.work.rate.toFixed(1)} working; ${gauges.burnt.toFixed(1)} L burnt in three minutes; the coolant from cold to ${Math.round(gauges.coolant)} °C; the hour meter ran ${(gauges.hours * 3600).toFixed(0)} s`,
    J(gauges),
  );

  // The lamps and the alarm.
  await toasts(page);
  const lamps = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const look = () => {
      mine.simulate(cam, 0.3);
      const s = mine.monitorScreen();
      return { lamps: s.lamps, beep: mine.sp.beep, toasts: window.__toasts.splice(0) };
    };
    const o = { calm: look() };
    // A cooling fault: the coolant climbs past the warning; the engine holds itself down.
    d.overheat = true;
    d.coolant = 101;
    mine.simulate(cam, 40);
    o.coolant = { ...look(), coolant: d.coolant };
    d.overheat = false;
    d.coolant = 84;
    o.cooled = look();
    d.fuel = 0.08;
    o.fuel = look();
    d.fuel = 0.62;
    d.hyd.oilT = 97;
    o.oil = look();
    d.hyd.oilT = 50;
    // Over the load chart, then near tipping (as the statics test sets them up).
    Object.assign(d, { swing: Math.PI / 2, boom: -0.05, stick: -0.4, bucket: 1.2 });
    d.fill = 1.4;
    d.fillMass = 9.5;
    o.over = look();
    d.fillMass = 12;
    o.tip = look();
    d.fill = d.fillMass = 0;
    Object.assign(d, { swing: 0, boom: 0.3, stick: 0.3, bucket: 1.0 });
    // A bucket not weighed (once the scale has seen the bucket emptied above).
    mine.simulate(cam, 0.3);
    d.scale.status = 'void';
    o.weigh = look();
    d.scale.status = 'idle';
    d.hyd.locked = true;
    o.lock = look();
    d.hyd.locked = false;
    o.after = look();
    return o;
  });
  const L = lamps;
  r.check(L.calm.lamps.length === 0 && L.calm.beep === 0, 'all well: no lamps, no alarm', J(L.calm));
  r.check(
    L.coolant.lamps[0] === 'COOLANT' && L.coolant.beep >= 1 && L.coolant.toasts.some((x) => /Engine coolant hot: 1\d\d °C/.test(x)) && L.coolant.coolant > 102 && L.cooled.lamps.length === 0,
    `a cooling fault: the coolant climbs to ${Math.round(L.coolant.coolant)} °C, the red COOLANT lamp, the alarm and a toast; cooled, it goes out`,
    J({ coolant: L.coolant, cooled: L.cooled }),
  );
  r.check(L.fuel.lamps.includes('FUEL LOW') && L.fuel.toasts.some((x) => /Fuel low: 8 % in the tank/.test(x)), 'fuel under a tenth: the amber FUEL LOW lamp and a toast with the hours left', J(L.fuel));
  r.check(L.oil.lamps.includes('HYD OIL') && L.oil.toasts.some((x) => /Hydraulic oil hot: 97 °C/.test(x)), 'the hydraulic oil over 95 °C: the HYD OIL lamp and a toast', J(L.oil));
  r.check(
    L.over.lamps.includes('OVERLOAD') && L.over.beep === 1 && L.tip.lamps[0] === 'TIPPING' && L.tip.beep === 2,
    'over the load chart: the red OVERLOAD lamp and the slow beep; near tipping: TIPPING first and the fast beep',
    J({ over: L.over, tip: L.tip }),
  );
  r.check(L.weigh.lamps.includes('NOT WEIGHED') && L.lock.lamps.includes('LOCK') && L.after.lamps.length === 0, 'a bucket not weighed: NOT WEIGHED; the lock lever up: LOCK; all clear again: none', J({ weigh: L.weigh, lock: L.lock, after: L.after }));

  // Out of fuel: the engine dies, the start is refused, its stand refuels it.
  await toasts(page);
  const dry = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    d.fuel = 0.00002;
    mine.drive({ lift: 1, steer: 1 });
    mine.simulate(cam, 3);
    mine.drive(null);
    mine.simulate(cam, 0.5);
    const s = mine.monitorScreen();
    return { engine: d.engine, out: d.outOfFuel, fuel: d.fuel, lamps: s.lamps, texts: s.texts, toasts: window.__toasts.splice(0) };
  });
  r.check(
    dry.engine === 'off' && dry.out && dry.lamps.includes('NO FUEL') && dry.texts.includes('ENGINE OFF') && dry.toasts.some((x) => /Out of fuel: the engine stopped/.test(x)),
    'the tank run dry: the engine dies, the NO FUEL lamp, the screen goes to ENGINE OFF, a toast says how to refuel',
    J(dry),
  );
  await page.evaluate(() => window.__vow.mine.input.stop());
  await frames(page, 3);
  await toasts(page);
  await press(page, 'q');
  await press(page, 'Enter');
  await frames(page, 30);
  const refused = await page.evaluate(() => ({ engine: window.__vow.mine.digger.engine, toasts: window.__toasts.splice(0) }));
  await press(page, 'Backspace', 4);
  const refuelled = await page.evaluate(() => ({ fuel: window.__vow.mine.digger.fuel, out: window.__vow.mine.digger.outOfFuel }));
  if (!(await page.evaluate(() => window.__vow.mine.digger.hyd.locked))) await press(page, 'q');
  await press(page, 'Enter');
  await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  const started = await page.evaluate(() => window.__vow.mine.digger.engine);
  r.check(
    refused.engine === 'off' && refused.toasts.some((x) => /The tank is empty: the engine won't start/.test(x)) && refuelled.fuel >= 0.9 && !refuelled.out && started === 'running',
    `empty, the starter is refused and says so; ⌫ back to its stand refuels it (${Math.round(refuelled.fuel * 100)}%) and it starts`,
    J({ refused, refuelled, started }),
  );
  await press(page, 'q');
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.ex30.showPage('home');
    mine.drive(null);
  });
}
