// Loading the trucks from the muckpile (block E11, the shift's loading stage in shift.ts): three trucks called
// in with the horn and loaded on the payload scale to their target (within 5 %), every bucket weighed on a
// steady lift, the bucket never over a truck's cab, no knocks on the steel, little spilled; sent off with two
// blasts; the spill cleaned off the bays' floor after. First the stage fed frames by hand (a clean job; one with
// everything wrong); then the loading drill in the cab, from the menu.
import { frames, press, toasts } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);

/** The stage on its own, fed frames by hand. */
async function rules(page, r) {
  const o = await page.evaluate(async () => {
    const { ExShift, LOAD } = await import('/src/scene/mine/shift.ts');
    const stand = { x: 0, z: -31.5, yaw: Math.PI };
    // A frame: the machine still on its mark; the face's loading as given.
    const F = (t, load = {}) => ({
      t, dt: 0.1, walk: { active: false, finished: true, count: 8, of: 8, score: 100, found: 0, faults: 0, falseAlarms: 0 }, onFoot: false, belt: true, engine: 'running', locked: false, oilT: 40,
      lever: { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 }, joints: { swing: 0, boom: 0.3, stick: 0.4, bucket: 0.6 }, x: 0, z: -31.5, yaw: Math.PI, pitch: 0, roll: 0, v: 0, track: 0, hi: false, cabForward: true, teethUp: 1, hit: false, horn: false, pad: false,
      teeth: [0, -14, -24], grade: { hub: false, moved: false }, pours: [], fell: 0, design: null, ground: null,
      load: { passes: [], sent: [], knocks: 0, spilled: 0, overCab: '', floor: 0, bays: 0, waiting: true, total: 0, target: 38, scalePasses: 0, pending: false, tared: false, ...load },
    });
    const hint = (S) => S.card().lines.slice(-1)[0].text;
    const line = (S, i) => S.card().lines[i];

    // A: a clean job. Zeroed, three trucks of 15 full buckets, 25 s apart, each weighed; 37.6, 38.4, 38.0 t.
    const A = new ExShift(stand, null, 38);
    const saidA = [];
    A.onSay = (s) => saidA.push(s);
    A.start(0, ['load']);
    let t = 0;
    const hintsA = {};
    A.update(F((t += 0.1), {}));
    hintsA.tare = hint(A);
    A.update(F((t += 0.1), { tared: true }));
    hintsA.call = hint(A);
    A.update(F((t += 0.1), { tared: true, waiting: false }));
    hintsA.coming = hint(A);
    const trucksOn = A.trucks;
    const payloads = [37.6, 38.4, 38.0];
    for (let k = 0; k < 3; k++) {
      const fleet = `3${k + 1}`;
      A.update(F((t += 1), { tared: true, bays: 1, waiting: false }));
      if (k === 0) hintsA.load = hint(A);
      for (let i = 0; i < 15; i++) {
        A.update(F((t += 25), { tared: true, bays: 1, waiting: false, passes: [{ fleet, mass: 2.55, weighed: true, share: 0.9 }], total: 2.55 * (i + 1), scalePasses: i + 1 }));
        if (k === 0 && i === 13) hintsA.last = hint(A);
      }
      A.update(F((t += 2), { tared: true, bays: 1, waiting: false, total: payloads[k], scalePasses: 15 }));
      if (k === 0) {
        hintsA.loaded = hint(A);
        hintsA.lines = A.card().lines.map((l) => l.text);
      }
      A.update(F((t += 2), { tared: true, bays: 0, waiting: true, sent: [{ fleet, payload: payloads[k] }] }));
      t += 60;
    }
    const sA = A.stages[0];
    const resA = { finished: A.finished, score: sA.score, marks: sA.deductions, cycle: sA.cycle, fill: sA.fill, passes: sA.passes.length, said: saidA.slice(-1)[0], title: A.card().title, trucksAfter: A.trucks };

    // The horn only calls trucks in the loading stage: not while setting up before it.
    const C = new ExShift(stand, null, 38);
    C.start(0, ['setup', 'load']);
    C.update(F(0.1, {}));
    const trucksInSetup = C.trucks;

    // B: everything wrong. Counts already on the clock as it begins (5 knocks, 2 m^3 spilled, 0.4 m^3 on the
    // bays' floor: only what comes after counts); part buckets (60 %), 40 s apart, one unweighed; the bucket over
    // truck 31's cab (and back over it at once: once), later over 32's (twice in all); 2 knocks, 1.1 m^3 spilled;
    // truck 31 sent short (34.0 t), 32 overloaded (41.0), 33 right (38.2); then 1.2 m^3 left on the floor,
    // cleaned to 0.2.
    const B = new ExShift(stand, null, 38);
    const saidB = [];
    B.onSay = (s) => saidB.push(s);
    B.start(0, ['load']);
    t = 0;
    const base = { tared: true, bays: 1, waiting: false, knocks: 5, spilled: 2, floor: 0.4 };
    B.update(F((t += 0.1), base));
    const sent = [34.0, 41.0, 38.2];
    const midB = {};
    for (let k = 0; k < 3; k++) {
      const fleet = `3${k + 1}`;
      const n = k === 0 ? 12 : 14;
      for (let i = 0; i < n; i++) {
        B.update(F((t += 40), { ...base, passes: [{ fleet, mass: 2.4, weighed: !(k === 0 && i === 2), share: 0.6 }], total: 2.4 * (i + 1), scalePasses: i + 1 }));
        if (k === 0 && i === 5) {
          // Over 31's cab for a second, clear half a second, over it again: counted once.
          for (let j = 0; j < 10; j++) B.update(F((t += 0.1), { ...base, overCab: '31' }));
          B.update(F((t += 0.5), base));
          B.update(F((t += 0.5), { ...base, overCab: '31' }));
          B.update(F((t += 0.1), base));
          midB.cabLine = line(B, 2);
          midB.cabHint = (() => {
            B.update(F((t += 0.1), { ...base, overCab: '31' }));
            const h = hint(B);
            B.update(F((t += 0.1), base));
            return h;
          })();
          midB.cabMarks = B.stages[0].deductions;
        }
        if (k === 1 && i === 3) for (let j = 0; j < 5; j++) B.update(F((t += 0.1), { ...base, overCab: '32' }));
      }
      if (k === 2) {
        base.knocks = 7;
        base.spilled = 3.1;
        base.floor = 1.6;
      }
      B.update(F((t += 2), { ...base, bays: 0, sent: [{ fleet, payload: sent[k] }] }));
      if (k === 0) midB.trucksLine = line(B, 0);
      t += 60;
    }
    const sB = B.stages[0];
    // The third sent with 1.6 m^3 on the floor (1.2 of it since the start): not done until it is cleaned.
    B.update(F((t += 1), { ...base, bays: 0 }));
    const dirty = { finished: B.finished, hint: hint(B), floor: line(B, 4), lines: B.card().lines.map((l) => ({ text: l.text, done: !!l.done, colour: l.colour ?? '' })) };
    B.update(F((t += 1), { ...base, bays: 0, floor: 0.6 }));
    const resB = { finished: B.finished, score: sB.score, marks: sB.deductions, cycle: Math.round(sB.cycle), fill: sB.fill, said: saidB.slice(-1)[0] };
    return { LOAD, hintsA, trucksOn, resA, trucksInSetup, midB, dirty, resB };
  });
  const A = o.resA;
  r.check(
    o.hintsA.tare === 'Zero the scale: lift the empty bucket steadily, then , · Space once: call a truck in' && o.hintsA.call === 'Space once: call the truck at the hold point into a bay' && o.hintsA.coming === 'The next truck is on its way to the hold point' && o.hintsA.load === 'Truck 1 of 3: 0.0 of 38 t · full buckets, each lifted steadily to weigh it' && o.hintsA.last === 'Last pass: 2.3 t, about 90 % of a bucket' && o.hintsA.loaded === 'Loaded: 37.6 t · Space twice: send it off',
    'the hints as the job goes: zero the scale and call a truck; the next one coming; load it; the last pass; loaded, send it off',
    J(o.hintsA),
  );
  r.check(
    o.trucksOn && !o.trucksInSetup && A.finished && A.score === 100 && A.marks.length === 0 && A.passes === 45 && Math.abs(A.cycle - 25) < 1e-6 && Math.abs(A.fill - 0.9) < 1e-9 && /^✓ Load three trucks: 100\/100 · Drill done: load three trucks 100 · overall 100\/100/.test(A.said) && A.trucksAfter,
    `a clean job: three trucks (37.6, 38.4, 38.0 t, all within ${(38 * 0.95).toFixed(1)}–${(38 * 1.05).toFixed(1)}), 45 buckets 90 % full, each weighed, a ${A.cycle.toFixed(0)} s cycle (the waits for a truck left out), the floor clean: 100; the horn calls trucks in this stage, not in the set-up before it`,
    J({ A, lines: o.hintsA.lines, trucksOn: o.trucksOn, trucksInSetup: o.trucksInSetup }),
  );
  const B = o.resB;
  const want = [
    ["Bucket over a truck's cab (2×)", 20],
    ['Truck 32 overloaded: 41.0 t (+8 %)', 13],
    ['Truck 31 sent off short: 34.0 t (-11 %)', 11],
    ['Cycle 40 s (par 30 s)', 10],
    ['Part buckets: 60 % full on average', 8],
    ["Knocked a truck's body 2×", 6],
    ['1.1 m³ spilled', 4],
    ['1 bucket tipped in unweighed', 2],
  ];
  const got = B.marks.map((m) => [m.text, m.pts]);
  r.check(
    B.finished && JSON.stringify(got) === JSON.stringify(want) && B.score === 26,
    `everything wrong, each point off as it should be (the counts already on the clock as it began left out): ${got.map(([t, p]) => `−${p} ${t}`).join('; ')} → ${B.score}`,
    J({ B }),
  );
  r.check(
    o.midB.cabLine.colour === '#ff6a5a' && /· missed$/.test(o.midB.cabLine.text) && o.midB.cabHint === "Over the truck's cab: swing back over its body · never over the cab, its driver is in it" && JSON.stringify(o.midB.cabMarks) === JSON.stringify([{ text: "Bucket over a truck's cab (1×)", pts: 10 }]) && o.midB.trucksLine.text === '3 trucks loaded to 36.1–39.9 t · 1 of 3 · 34.0 t · missed',
    'on the card as it goes: over the cab once (back over it within 2 s is the same time), missed, the hint says why; a truck sent short, missed',
    J(o.midB),
  );
  r.check(
    !o.dirty.finished && o.dirty.hint === "Clean up: 1.2 m³ spilled on the bays' floor · bucket it back onto the pile" && o.dirty.floor.text === "The bays' floor cleaned up after · 1.2 m³ on it" && !o.dirty.floor.done && /^✓ Load three trucks: 26\/100 \(−20 bucket over a truck's cab \(2×\); −13 truck 32 overloaded/.test(B.said ?? ''),
    "the third truck sent, the stage waits for the bays' floor: 1.2 m³ spilled on it, the card and the hint say so; cleaned to 0.2, done",
    J({ dirty: o.dirty, said: B.said }),
  );
}

/** The loading drill in the cab: set up at the face, the scale zeroed, a truck called, a bucket into it, the rest. */
async function drill(page, r) {
  await toasts(page);
  await page.evaluate(() => window.__vow.mine.pickMenu('loading'));
  await frames(page, 3);
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1));
  const start = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const s = m.state();
    const row = m.menuItems().find((i) => i.id === 'loading');
    return { stage: s.shiftStage, plan: s.shiftPlan, machine: m.machine, at: [d.x, d.z, d.yaw].map((v) => +v.toFixed(3)), engine: d.engine, locked: d.hyd.locked, tare: d.scale.tare, target: d.scale.target, card: m.card(m.t), row: [row.label, row.value], snap: m.snapshot().shift };
  });
  r.check(
    start.stage === 'load' && start.plan === 'load' && start.machine === 'excavator' && start.at.join() === `0,-31.5,${Math.PI.toFixed(3)}` && start.engine === 'running' && !start.locked && start.tare === 0 && start.target === 38 && start.card.title === 'DRILL 1/1 · LOAD THREE TRUCKS' && start.card.lines.slice(-1)[0].text === 'Zero the scale: lift the empty bucket steadily, then , · Space once: call a truck in' && start.row.join() === 'End the loading drill,0/3 trucks' && start.snap.name === 'Drill' && start.snap.stages[0].id === 'load',
    'the loading drill from the menu: the excavator set up on its mark at the face, running, the lever down, the scale cleared to 38 t and not zeroed; the card says to zero it and call a truck',
    J(start),
  );

  // Zero the scale: the empty bucket, curled in, lifted steadily on full lever (weighed: empty), then ",".
  const lifted = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const cam = window.__vow.camera;
    d.stick = -0.2;
    d.bucket = 1.7;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    m.drive({});
    m.simulate(cam, 0.5);
    let i = 0;
    while (!Number.isFinite(d.scale.emptyRead) && i++ < 90) {
      m.drive({ lift: 1 });
      m.simulate(cam, 1 / 30);
    }
    m.drive(null);
    m.simulate(cam, 0.3);
    return { read: d.scale.emptyRead, steps: i };
  });
  await press(page, 'Comma');
  const zeroed = await page.evaluate(() => ({ tare: window.__vow.mine.digger.scale.tare, toasts: window.__toasts.splice(0), hint: window.__vow.mine.card(window.__vow.mine.t).lines.slice(-1)[0].text }));
  r.check(
    zeroed.tare > 0 && zeroed.toasts.some((x) => /^Scale zeroed: the empty bucket read 0\.\d\d t, now 0\.00 t/.test(x)) && zeroed.hint === 'Space once: call the truck at the hold point into a bay',
    `the empty bucket lifted, ",": the scale zeroed (it read ${zeroed.tare.toFixed(2)} t); the card: call a truck`,
    J({ zeroed, lifted }),
  );

  // One blast: truck 31 backs into a bay.
  await press(page, 'Space');
  const called = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const q = mine.face.trucks[0];
    let t = 0;
    while (t < 120 && q.state !== 'loading') {
      mine.drive(null);
      mine.simulate(cam, 0.5);
      t += 0.5;
    }
    return { state: q.state, bay: q.bay, t, hint: mine.card(mine.t).lines.slice(-1)[0].text };
  });
  r.check(called.state === 'loading' && /^Truck 1 of 3: 0\.0 of 38 t/.test(called.hint), `one blast: truck 31 backs into the ${called.bay > 0 ? 'east' : 'west'} bay (${called.t} s); the card: load it`, J(called));

  // A bucket of shot rock dug from the muck, lifted steadily (weighed), swung round and tipped into truck 31.
  const pass = await page.evaluate(async () => {
    const { HEAP_Z, BODY } = await import('/src/scene/mine/adt.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const q = mine.face.trucks[0];
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    d.swing = 0;
    d.boom = 0.7;
    d.stick = 0.7;
    d.bucket = 0.3;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    run({}, 0.3);
    let i = 0;
    while (!d.grounded && i++ < 16) run({ lift: -1 }, 0.25);
    run({ throttle: -1, lift: -0.3 }, 2);
    run({ throttle: -1, tilt: -0.6, lift: -0.2 }, 1.5);
    run({ throttle: -0.6, tilt: -1, lift: 0.3 }, 1.5);
    i = 0;
    while (mine.ex30.mouthUp() < 0.75 && d.bucket < 1.6 && i++ < 40) run({ tilt: -1, throttle: -0.3 }, 0.1);
    const fill = d.fill;
    const top = q.body.localToWorld(new (mine.ex30.mouth().constructor)(0, BODY.side, 0)).y;
    i = 0;
    while (d.bucket < 1.65 && i++ < 30) run({ tilt: -1 }, 0.1);
    i = 0;
    while (mine.ex30.toothTip().y < top + 2.2 && i++ < 100) run({ lift: 1, throttle: mine.ex30.mouthUp() < 0.8 ? -1 : 0 }, 0.1);
    run({}, 0.3);
    const mid = q.body.localToWorld(new (mine.ex30.mouth().constructor)(0, 1, HEAP_Z));
    const rel = Math.atan2(-(mid.x - d.x), -(mid.z - d.z)) - d.yaw;
    const to = Math.atan2(Math.sin(rel), Math.cos(rel));
    const sgn = Math.sign(to - d.swing);
    i = 0;
    while (i++ < 400) {
      const w = Math.abs(d.rate.swing);
      if (sgn * (to - d.swing) <= (w * w) / (2 * Math.max(0.05, d.swingAlpha)) + w * 0.2) break;
      run({ steer: -sgn * 0.7 }, 0.05);
    }
    i = 0;
    while (Math.abs(d.rate.swing) > 0.01 && i++ < 200) run(null, 0.05);
    run(null, 0.3);
    const out = () => {
      const m = mine.ex30.mouth();
      return Math.hypot(m.x - d.x, m.z - d.z) - Math.hypot(mid.x - d.x, mid.z - d.z);
    };
    i = 0;
    while (Math.abs(out()) > 0.25 && i++ < 80) run({ throttle: out() > 0 ? -1 : 1, lift: mine.ex30.toothTip().y < top + 0.6 ? 0.5 : 0 }, 0.05);
    run(null, 0.3);
    const p0 = q.ai.k.payload;
    run({ tilt: 1 }, 3);
    run(null, 0.5);
    mine.drive(null);
    const st = mine.shift.stages[0];
    return {
      fill: +fill.toFixed(2),
      into: +(q.ai.k.payload - p0).toFixed(2),
      scale: { total: +d.scale.total.toFixed(2), passes: d.scale.passes, unweighed: d.scale.unweighed },
      passes: st.passes.map((p) => ({ fleet: p.fleet, share: +p.share.toFixed(2) })),
      knocks: mine.state().bumps,
      lines: mine.card(mine.t).lines.map((l) => l.text),
    };
  });
  r.check(
    pass.into > 0.5 && pass.scale.passes === 1 && pass.scale.unweighed === 0 && pass.passes.length === 1 && pass.passes[0].fleet === '31' && pass.passes[0].share > 0.3 && pass.lines[1] === 'Every bucket weighed on a steady lift · 1 bucket',
    `a bucket dug from the muck (${pass.fill} m³), weighed on the lift and tipped into truck 31: ${pass.into} t in, ${Math.round(pass.passes[0]?.share * 100)} % of a full bucket; the stage counts it, weighed`,
    J(pass),
  );

  // The bucket swung out over truck 31's front unit (its cab): counted, said on the card.
  const cab = await page.evaluate(async () => {
    const { ADT } = await import('/src/scene/mine/hauler.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const k = mine.face.trucks[0].ai.k;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    const F = ADT.frontBox;
    const cx = k.x + Math.sin(k.yawF) * F.cz;
    const cz = k.z + Math.cos(k.yawF) * F.cz;
    const rel = Math.atan2(-(cx - d.x), -(cz - d.z)) - d.yaw;
    d.swing = Math.atan2(Math.sin(rel), Math.cos(rel));
    d.rate.swing = 0;
    const want = Math.hypot(cx - d.x, cz - d.z);
    const out = () => {
      const m = mine.ex30.mouth();
      return Math.hypot(m.x - d.x, m.z - d.z) - want;
    };
    let i = 0;
    run(null, 0.1);
    while (Math.abs(out()) > 0.3 && i++ < 120) run({ throttle: out() > 0 ? -1 : 1, lift: mine.ex30.mouth().y < k.y + 4 ? 0.6 : 0 }, 0.05);
    run(null, 0.3);
    const s = mine.state();
    const res = { overCab: s.overCab, card: mine.card(mine.t).lines.map((l) => ({ text: l.text, colour: l.colour ?? '' })), marks: mine.shift.stages[0].deductions, mouthUp: +(mine.ex30.mouth().y - k.y).toFixed(2), off: +out().toFixed(2) };
    // Back over the body, clear of the cab.
    d.swing = 0;
    run(null, 0.3);
    res.after = mine.state().overCab;
    mine.drive(null);
    return res;
  });
  r.check(
    cab.overCab === '31' && cab.after === '' && JSON.stringify(cab.marks) === JSON.stringify([{ text: "Bucket over a truck's cab (1×)", pts: 10 }]) && cab.card[2].colour === '#ff6a5a' && cab.card.slice(-1)[0].text === "Over the truck's cab: swing back over its body · never over the cab, its driver is in it",
    `the bucket swung out over truck 31's cab (${cab.mouthUp} m over the truck): over its cab, −10, the card says so; swung back, clear`,
    J(cab),
  );

  // Rock spilled beside truck 31 (0.6 m^3, on its bay's floor); then 31 loaded (37.8 t), two blasts.
  const bay = called.bay;
  await page.evaluate(async (bay) => {
    const { GRAVEL } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    mine.digSoil.pour({ x: bay * (6.3 + 1.9), y: -13.5, z: -31.5 }, 0.6, 1.1, GRAVEL, false);
    mine.face.trucks[0].ai.k.payload = 37.8;
    mine.simulate(window.__vow.camera, 0.6);
  }, bay);
  await press(page, 'Space', 2);
  await press(page, 'Space', 2);
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.5));
  const one = await page.evaluate(() => {
    const m = window.__vow.mine;
    return { sent: m.shift.stages[0].sent, spill: m.state().loadSpill, floor: m.state().loadFloor, line: m.card(m.t).lines[0].text, row: m.menuItems().find((i) => i.id === 'loading').value };
  });
  r.check(
    one.sent.length === 1 && one.sent[0].fleet === '31' && Math.abs(one.sent[0].payload - 37.8) < 0.01 && one.line === '3 trucks loaded to 36.1–39.9 t · 1 of 3 · 37.8 t' && one.spill >= 0.6 && one.floor >= 0.3 && one.row === '1/3 trucks',
    `rock spilled beside truck 31 (${one.spill} m³ spilled; ${one.floor} m³ on the bays' floor); 31 sent off with 37.8 t: on the card and the menu`,
    J(one),
  );

  // Trucks 32 and 33: each called in (once the way is clear), loaded (38.3 t; 41.0 t: over), sent off.
  const next = async (fleet, payload) => {
    const got = await page.evaluate(
      async ({ fleet }) => {
        const mine = window.__vow.mine;
        const cam = window.__vow.camera;
        const q = mine.face.trucks.find((x) => x.fleet === fleet);
        let t = 0;
        // Wait for it at the hold point and the loading area clear; one blast (Space, via the face's horn).
        while (t < 200 && q.state !== 'spotting' && q.state !== 'backing' && q.state !== 'loading') {
          if (mine.face.waiting === q) {
            mine.face.horn(mine.t);
            mine.simulate(cam, 1.5);
            t += 1.5;
          } else {
            mine.simulate(cam, 1);
            t += 1;
          }
        }
        while (t < 320 && q.state !== 'loading') {
          mine.simulate(cam, 0.5);
          t += 0.5;
        }
        return { state: q.state, t };
      },
      { fleet },
    );
    await page.evaluate(({ fleet, payload }) => {
      window.__vow.mine.face.trucks.find((x) => x.fleet === fleet).ai.k.payload = payload;
    }, { fleet, payload });
    await press(page, 'Space', 2);
    await press(page, 'Space', 2);
    await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.5));
    return got;
  };
  const g32 = await next('32', 38.3);
  const g33 = await next('33', 41.0);
  const three = await page.evaluate(() => {
    const m = window.__vow.mine;
    const s = m.state();
    return { sent: m.shift.stages[0].sent, on: s.shiftOn, floor: s.loadFloor, lines: m.card(m.t).lines.map((l) => ({ text: l.text, done: !!l.done })) };
  });
  r.check(
    g32.state === 'loading' && g33.state === 'loading' && three.sent.map((q) => `${q.fleet}:${q.payload.toFixed(1)}`).join() === '31:37.8,32:38.3,33:41.0' && three.on && /^Clean up: \d+\.\d m³ spilled on the bays' floor · bucket it back onto the pile$/.test(three.lines.slice(-1)[0].text) && /^3 trucks loaded to 36\.1–39\.9 t · 3 of 3 · 37\.8, 38\.3, 41\.0 t · missed$/.test(three.lines[0].text),
    `trucks 32 and 33 called in (${g32.t} s, ${g33.t} s), loaded and sent off (33 over, missed); the stage waits on the bays' floor (${three.floor} m³ on it)`,
    J({ g32, g33, three }),
  );

  // The bays' floor cleaned (laid bare by hand): the drill done, its score and the points off.
  const done = await page.evaluate(() => {
    const m = window.__vow.mine;
    const g = m.ground;
    for (const b of [-1, 1]) {
      const x = b * 6.3;
      g.sculpt(x - 3, -42, x + 3, -28, (px, pz) => ({ firm: g.height(px, pz) - g.looseAt(px, pz), loose: 0 }));
    }
    m.simulate(window.__vow.camera, 1.2);
    const s = m.state();
    const st = m.shift.stages[0];
    return { on: s.shiftOn, done: s.shiftDone, floor: s.loadFloor, score: st.score, marks: st.deductions, said: (window.__toasts ?? []).filter((t) => /^✓ Load three trucks/.test(t)).slice(-1)[0], title: m.card(m.t).title, row: m.menuItems().find((i) => i.id === 'loading').label };
  });
  const sum = done.marks.reduce((a, x) => a + x.pts, 0);
  r.check(
    !done.on && done.done && done.floor < 0.05 && done.score === 100 - sum && done.marks.some((x) => x.text === "Bucket over a truck's cab (1×)" && x.pts === 10) && done.marks.some((x) => x.text === 'Truck 33 overloaded: 41.0 t (+8 %)' && x.pts === 13) && done.score >= 55 && done.score <= 77 && /^✓ Load three trucks: \d+\/100 .*· Drill done: load three trucks \d+ · overall \d+\/100/.test(done.said ?? '') && /^DRILL DONE · \d+\/100$/.test(done.title) && done.row === 'Excavator · load three trucks at the face',
    `the bays' floor cleaned: the drill done, ${done.score}/100 (${done.marks.map((x) => `−${x.pts} ${x.text}`).join('; ')})`,
    J(done),
  );
  await page.evaluate(() => window.__vow.mine.pickMenu('free'));
  await frames(page, 2);
}

export async function loading(page, r) {
  await rules(page, r);
  await drill(page, r);
}
