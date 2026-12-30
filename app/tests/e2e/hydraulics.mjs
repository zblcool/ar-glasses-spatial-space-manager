// The excavator's hydraulics (block E1): the two pumps sharing their oil (the boom and stick merging, the
// swing first), the engine's power holding the pumps back at high pressure, the relief, the work modes,
// auto-idle, the safety lock lever and the start interlock, the travel speeds, the oil warming; first the
// pure model (hydraulics.ts), then the same in the cab with the keys.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 700);
const inDigger = () => window.__vow.mine.machine === 'excavator';

export async function hydraulics(page, r) {
  const m = await page.evaluate(async () => {
    const { Hydraulics, HYD, MODES, leverCurve } = await import('/src/scene/mine/hydraulics.ts');
    const zero = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
    const light = { boom: 150, stick: 120, bucket: 100, swing: 120, left: 140, right: 140 };
    const none = new Set();
    /** Speeds and flows after `s` s of these levers, at this engine speed. */
    const run = (cmd, { loads = light, stalled = none, mode = 'P', rpm, locked = false, s = 0.5 } = {}) => {
      const h = new Hydraulics();
      h.mode = mode;
      h.locked = locked;
      const n = Math.round(s * 60);
      for (let i = 0; i < n; i++) h.step(1 / 60, { ...zero, ...cmd }, loads, stalled, true, rpm ?? MODES[mode].rpm);
      return { speed: { ...h.speed }, flow: { ...h.flow }, a: h.pump.a, b: h.pump.b, pa: h.pump.pa, pb: h.pump.pb, power: h.power, relieving: [...h.relieving], idling: h.idling, target: h.rpmTarget };
    };
    const o = {};
    o.curve = [0, 0.05, 0.25, 0.5, 0.75, 1].map((v) => +leverCurve(v).toFixed(3));
    o.curveNeg = leverCurve(-1);
    o.boom = run({ boom: 1 });
    o.stick = run({ stick: 1 });
    o.bucket = run({ bucket: 1 });
    o.swing = run({ swing: 1 });
    o.boomStick = run({ boom: 1, stick: 1 });
    o.three = run({ boom: 1, stick: 1, swing: 1 });
    o.hard = run({ boom: 1 }, { loads: { ...light, boom: 300 } });
    o.relief = run({ boom: 1 }, { stalled: new Set(['boom']) });
    o.heldPlus = run({ boom: 1, stick: 1 }, { stalled: new Set(['boom']) });
    o.modes = Object.fromEntries(['P', 'S', 'E'].map((k) => [k, run({ boom: 1 }, { mode: k }).speed.boom]));
    o.locked = run({ boom: 1, swing: 1 }, { locked: true });
    o.travel = run({ left: 1, right: 1, boom: 1 });
    // High range on the flat (the motors at 1.6 × the low range's pressure): both pumps' whole flow, within the power.
    o.travelHi = run({ left: 1, right: 1 }, { loads: { ...light, left: 128, right: 128 } });
    o.kw = HYD.power * HYD.efficiency;
    o.startsLocked = new Hydraulics().locked;
    // Auto-idle: 4 s of neutral, then a lever.
    const h = new Hydraulics();
    h.locked = false;
    for (let i = 0; i < 60 * 3; i++) h.step(1 / 60, zero, light, none, true, 2000);
    o.idle3 = h.idling;
    for (let i = 0; i < 60 * 1.2; i++) h.step(1 / 60, zero, light, none, true, 2000);
    o.idle4 = { idling: h.idling, target: h.rpmTarget };
    h.step(1 / 60, { ...zero, stick: 0.5 }, light, none, true, 1050);
    o.idleBack = { idling: h.idling, target: h.rpmTarget };
    h.autoIdle = false;
    for (let i = 0; i < 60 * 6; i++) h.step(1 / 60, zero, light, none, true, 2000);
    o.idleOff = { idling: h.idling, target: h.rpmTarget };
    // The oil: an hour of hard work from 25 °C; then cold oil.
    const w = new Hydraulics();
    w.locked = false;
    const work = { ...light, boom: 250, stick: 250, bucket: 250 };
    for (let i = 0; i < 3600 * 2; i++) w.step(0.5, { ...zero, boom: 1, stick: 1, bucket: 0.6 }, work, none, true, 1950);
    o.oilHour = w.oilT;
    const c = new Hydraulics();
    c.oilT = -10;
    const cold = c.coldFactor;
    c.oilT = 5;
    const cool = c.coldFactor;
    c.oilT = 40;
    o.cold = { cold, cool, warm: c.coldFactor };
    return o;
  });
  const near = (a, b, e = 0.03) => Math.abs(a - b) <= e;
  r.check(
    m.curve[0] === 0 && m.curve[1] === 0 && m.curve[2] < 0.15 && m.curve[3] < 0.4 && m.curve[4] < m.curve[5] && m.curve[5] === 1 && m.curveNeg === -1,
    `the levers: a dead band, then progressive (¼ lever ${m.curve[2]}, ½ lever ${m.curve[3]} of full speed), full lever full`,
    J(m.curve),
  );
  r.check(
    m.boom.speed.boom > 0.95 && m.boom.a > 200 && m.boom.b > 200 && m.stick.speed.stick > 0.95 && m.stick.a > 200 && m.stick.b > 200,
    `the boom raising and the stick each take both pumps (${Math.round(m.boom.a)} + ${Math.round(m.boom.b)} L/min): alone, each at full speed`,
    J({ boom: m.boom, stick: m.stick }),
  );
  r.check(m.bucket.speed.bucket > 0.95 && m.bucket.b < 1 && m.swing.speed.swing > 0.95 && m.swing.a < 1, 'the bucket on one pump, the swing on the other: full speed', J({ bucket: m.bucket, swing: m.swing }));
  r.check(
    m.boomStick.speed.boom < 0.75 && m.boomStick.speed.stick < 0.75 && m.boomStick.a + m.boomStick.b <= 2 * 254 + 1,
    `boom up and stick out together share the two pumps: each slower (${m.boomStick.speed.boom.toFixed(2)}, ${m.boomStick.speed.stick.toFixed(2)} of full)`,
    J(m.boomStick),
  );
  r.check(m.three.speed.swing > 0.95 && m.three.speed.stick < m.boomStick.speed.stick, `swing with boom and stick: the swing is served first (${m.three.speed.swing.toFixed(2)}), the stick gets less`, J(m.three));
  r.check(
    m.hard.speed.boom < m.boom.speed.boom * 0.85 && m.hard.power <= m.kw + 1,
    `at 300 bar the pumps hold to the engine's power: the boom slows to ${m.hard.speed.boom.toFixed(2)}, ${Math.round(m.hard.power)} of ${Math.round(m.kw)} kW`,
    J(m.hard),
  );
  r.check(
    m.relief.relieving.includes('boom') && m.relief.pa === 343 && m.relief.power > 100,
    `held against something (the cylinder at the end of its travel): the pump at the 343 bar relief, ${Math.round(m.relief.power)} kW going to heat`,
    J(m.relief),
  );
  r.check(
    m.heldPlus.relieving.includes('boom') && m.heldPlus.speed.stick > 0.95 && m.heldPlus.flow.boom === 0 && m.heldPlus.pa < 200,
    'one function held while another moves: the oil goes the easy way, the stick at full speed, none over the relief',
    J(m.heldPlus),
  );
  r.check(m.modes.P > m.modes.S && m.modes.S > m.modes.E && m.modes.E > 0.7, `work modes: the boom raising at P ${m.modes.P.toFixed(2)}, S ${m.modes.S.toFixed(2)}, E ${m.modes.E.toFixed(2)} of full speed`, J(m.modes));
  r.check(m.startsLocked && Object.values(m.locked.speed).every((v) => v === 0), 'the safety lock lever up (as the machine is left): no lever moves anything', J(m.locked));
  r.check(m.travelHi.speed.left > 0.95 && m.travelHi.speed.right > 0.95 && m.travelHi.power <= m.kw + 1, `high range on the flat: each track its pump's whole flow (${Math.round(m.travelHi.power)} of ${Math.round(m.kw)} kW)`, J(m.travelHi));
  r.check(m.travel.speed.left > 0.95 && m.travel.speed.right > 0.95 && m.travel.speed.boom < 0.5, `travelling, each track has a pump of its own (straight travel): the arm gets what's left (${m.travel.speed.boom.toFixed(2)})`, J(m.travel));
  r.check(
    !m.idle3 && m.idle4.idling && m.idle4.target === 1050 && !m.idleBack.idling && m.idleBack.target === 2000 && !m.idleOff.idling && m.idleOff.target === 2000,
    'auto-idle: 4 s with the levers in neutral, the engine to 1050 rpm; a lever brings it back; off, it holds the mode\'s speed',
    J(m),
  );
  r.check(m.oilHour > 50 && m.oilHour < 80, `an hour of hard digging warms the oil from 25 °C to ${m.oilHour.toFixed(0)} °C (its working range)`, J(m.oilHour));
  r.check(near(m.cold.cold, 0.6) && m.cold.cool > 0.6 && m.cold.cool < 1 && m.cold.warm === 1, `cold oil is sluggish: ${m.cold.cold} of full speed at -10 °C, ${m.cold.cool.toFixed(2)} at 5 °C, full when warm`, J(m.cold));

  // In the cab: started with the lock lever up; the levers do nothing until Q lowers it.
  await toasts(page);
  await pressUntil(page, 'Shift+M', inDigger, 5000);
  await press(page, 'Enter');
  await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  let t = await toasts(page);
  // ↑ held (as the key holds it) for 1.5 s.
  const hold = () =>
    page.evaluate(() => {
      const mine = window.__vow.mine;
      const d = mine.digger;
      d.boom = 0.4;
      const o = { b0: d.boom, locked: d.hyd.locked };
      mine.input.keys.add('ArrowUp');
      mine.simulate(window.__vow.camera, 1.5);
      o.boom = d.boom;
      o.lines = mine.gs.card.lines.map((l) => l.text);
      o.toasts = window.__toasts.slice();
      mine.input.keys.delete('ArrowUp');
      mine.simulate(window.__vow.camera, 0.3);
      return o;
    });
  let s = await hold();
  const locked = s;
  r.check(
    locked.locked && t.some((x) => /lower the safety lock lever/.test(x)) && Math.abs(s.boom - locked.b0) < 1e-6 && s.lines.some((l) => /Safety lock lever UP/.test(l)) && s.toasts.some((x) => /lock lever is up: nothing moves/.test(x)),
    'started with the safety lock lever up: ↑ moves nothing, and the card and a toast say Q lowers it',
    J({ locked, t, s }),
  );
  await toasts(page);
  await press(page, 'q');
  t = await toasts(page);
  s = await hold();
  r.check(!s.locked && t.some((x) => /lock lever down: the levers work/.test(x)) && s.boom > s.b0 + 0.3, `Q lowers it: ↑ raises the boom (${(s.boom - s.b0).toFixed(2)} rad in 1.5 s)`, J({ s, t }));

  // ⇧E the work mode, ⇧Q auto-idle: the engine follows.
  const modes = {};
  for (const want of ['S', 'E', 'P']) {
    await press(page, 'Shift+E');
    const st = await page.evaluate(() => {
      const mine = window.__vow.mine;
      const d = mine.digger;
      const cam = window.__vow.camera;
      mine.drive({ steer: -1 });
      mine.simulate(cam, 2);
      const rpm = d.rpm;
      mine.drive(null);
      return { mode: d.hyd.mode, rpm: Math.round(rpm) };
    });
    modes[want] = st;
  }
  t = await toasts(page);
  r.check(
    modes.S.mode === 'S' && modes.E.mode === 'E' && modes.P.mode === 'P' && modes.P.rpm > modes.S.rpm + 80 && modes.S.rpm > modes.E.rpm + 120 && t.some((x) => /Work mode E · economy: 1650 rpm/.test(x)),
    `⇧E: work mode P → S → E → P, the engine at ${modes.P.rpm} / ${modes.S.rpm} / ${modes.E.rpm} rpm swinging`,
    J({ modes, t }),
  );
  const idle = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    mine.drive({});
    mine.simulate(cam, 6);
    const on = { rpm: Math.round(d.rpm), idling: d.hyd.idling, line: mine.gs.card.lines.map((l) => l.text).find((l) => /^Mode /.test(l)) };
    mine.drive({ throttle: 1 });
    mine.simulate(cam, 1.5);
    const back = Math.round(d.rpm);
    mine.drive({});
    return { on, back };
  });
  await press(page, 'Shift+Q');
  t = await toasts(page);
  const idleOff = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    mine.drive({});
    mine.simulate(window.__vow.camera, 6);
    const o = { rpm: Math.round(d.rpm), idling: d.hyd.idling, auto: d.hyd.autoIdle };
    d.hyd.autoIdle = true;
    return o;
  });
  r.check(
    idle.on.idling && Math.abs(idle.on.rpm - 1050) < 40 && /auto-idle/.test(idle.on.line ?? '') && idle.back > 1700 && !idleOff.auto && !idleOff.idling && idleOff.rpm > 1900 && t.some((x) => /Auto-idle off/.test(x)),
    `auto-idle: levers still 6 s, the engine at ${idle.on.rpm} rpm (the card says so), back to ${idle.back} with a lever; ⇧Q off, it stays at ${idleOff.rpm}`,
    J({ idle, idleOff, t }),
  );

  // Held at the end of its travel: over the relief, the card says so, the engine pulled down a little.
  const rel = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    d.boom = 0.7;
    mine.drive({ lift: 1 });
    mine.simulate(cam, 2);
    const st = mine.state();
    const o = { relief: st.relief.split(' '), pressure: st.pressure, rpm: Math.round(d.rpm), boom: d.boom, lines: mine.gs.card.lines.map((l) => l.text) };
    mine.drive({});
    mine.simulate(cam, 0.5);
    return o;
  });
  r.check(
    rel.relief.includes('boom') && rel.pressure === 343 && rel.lines.some((l) => /Over relief \(343 bar\): boom/.test(l)) && rel.rpm < 1990 && rel.rpm > 1700,
    `boom held up at the end of its travel: over the relief at ${rel.pressure} bar, the card says so, the engine pulled to ${rel.rpm} rpm`,
    J(rel),
  );

  // Travel speed (E): low by default, high faster; turning on the spot in high, it shifts itself down.
  await press(page, 'r');
  const tr = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const go = () => {
      mine.teleport(-14, -6, 0.4);
      d.swing = 0;
      d.boom = 0.4;
      mine.drive({});
      mine.simulate(cam, 0.5);
      const a = { x: d.x, z: d.z };
      mine.drive({ throttle: 1 });
      mine.simulate(cam, 4);
      const v = d.v;
      const hi = d.travelHi;
      mine.drive({});
      mine.simulate(cam, 1);
      return { dist: Math.hypot(d.x - a.x, d.z - a.z), v, hi, pitch: +((d.pitch * 180) / Math.PI).toFixed(1) };
    };
    const lo = go();
    return { range: d.hyd.range, lo };
  });
  await toasts(page);
  await press(page, 'e');
  t = await toasts(page);
  const tr2 = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    d.boom = 0.4;
    mine.drive({});
    mine.simulate(cam, 0.5);
    const a = { x: d.x, z: d.z };
    mine.drive({ throttle: 1 });
    mine.simulate(cam, 4);
    const hi = { dist: Math.hypot(d.x - a.x, d.z - a.z), v: d.v, hi: d.travelHi };
    mine.drive({ steer: 1 });
    mine.simulate(cam, 2);
    const spin = { hi: d.travelHi, w: d.w };
    mine.drive({});
    mine.simulate(cam, 1);
    return { range: d.hyd.range, hi, spin, guide: (({ lock, mode, autoIdle, range }) => ({ lock, mode, autoIdle, range }))(mine.guideState()) };
  });
  r.check(
    tr.range === 'lo' && tr.lo.v > 0.8 && tr.lo.v < 0.92 && tr2.range === 'hi' && tr2.hi.hi && tr2.hi.v > tr.lo.v * 1.3 && tr2.hi.dist > tr.lo.dist * 1.3 && t.some((x) => /Travel speed high: up to 5.5 km\/h/.test(x)),
    `travel speed: low by default (${(tr.lo.v * 3.6).toFixed(1)} km/h), E for high (${(tr2.hi.v * 3.6).toFixed(1)} km/h, ${tr2.hi.dist.toFixed(1)} m against ${tr.lo.dist.toFixed(1)} m in 4 s)`,
    J({ tr, tr2, t }),
  );
  r.check(!tr2.spin.hi && Math.abs(tr2.spin.w) > 0.1, 'turning on the spot in high range the motors work hard: they shift themselves to low', J(tr2.spin));
  r.check(tr2.guide.lock === false && tr2.guide.mode === 'P' && tr2.guide.autoIdle && tr2.guide.range === 'High', 'the key guide shows the lock lever, the work mode, auto-idle and the travel speed', J(tr2.guide));

  // Esc parks it: the lock lever stays where it was, so the card says to raise it before leaving the seat.
  await press(page, 'r');
  await toasts(page);
  await press(page, 'Escape');
  t = await toasts(page);
  const parked = await page.evaluate(() => ({ locked: window.__vow.mine.digger.hyd.locked, driving: window.__vow.mine.input.driving }));
  r.check(!parked.locked && !parked.driving && t.some((x) => /safety lock lever is still down: Q raises it before you leave the seat/.test(x)), 'Esc parks it with the lock lever still down: it says to raise it (Q) before leaving the seat', J({ parked, t }));
  // The engine stopped with the lock lever down: the starter won't turn (and says so); Q raises it and it starts.
  await page.evaluate(() => window.__vow.mine.digger.stopEngine());
  await press(page, 'Enter');
  await page.waitForTimeout(300);
  const t2 = await toasts(page);
  const eng = await page.evaluate(() => ({ engine: window.__vow.mine.digger.engine, driving: window.__vow.mine.input.driving }));
  await press(page, 'q');
  await press(page, 'Enter');
  await until(page, () => window.__vow.mine.digger.engine !== 'off', 5000);
  const eng2 = await page.evaluate(() => ({ engine: window.__vow.mine.digger.engine, locked: window.__vow.mine.digger.hyd.locked }));
  r.check(
    eng.engine === 'off' && !eng.driving && t2.some((x) => /starter won't turn with the safety lock lever down/.test(x)) && eng2.engine !== 'off' && eng2.locked,
    "the start interlock: with the lock lever down the starter won't turn (and says so); Q raises it, Enter starts it",
    J({ eng, eng2, t2 }),
  );
}
