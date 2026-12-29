// The excavator's shift (block E9, shift.ts): stage by stage, each stage's goals on the cab's card, ticked as
// they are met, scored when it is done, the whole on the instructor's console. The stages so far: the pre-start
// walk-around; start and warm up (into the seat, the belt, started with the lock lever up and idled, the oil
// warmed over the relief, each motion tried both ways); travel to the face (the horn first, the sprockets behind,
// low range, the bucket carried low); set up at the face (on the mark, square, the sprockets at the back, level,
// stopped). First the scoring on its own (frames fed by hand), then a whole shift in the cab, then the console.
import { frames, pastSetup, press, toasts, until } from './lib.mjs';
import { round } from './walkaround.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);

/** The stages fed frames by hand: what each takes off, and for what. */
async function rules(page, r) {
  const o = await page.evaluate(async () => {
    const { ExShift, SHIFT } = await import('/src/scene/mine/shift.ts');
    const done = { active: false, finished: true, count: 8, of: 8, score: 75, found: 1, faults: 2, falseAlarms: 0 };
    const frame = (x) => ({
      t: 0, dt: 0.1, walk: { active: true, finished: false, count: 3, of: 8, score: 0, found: 0, faults: 2, falseAlarms: 0 }, onFoot: true, belt: false, engine: 'off', locked: true, oilT: 17,
      lever: { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 }, joints: { swing: 0, boom: 0, stick: 0, bucket: 0 },
      x: 40, z: -31.5, yaw: Math.PI / 2, pitch: 0, roll: 0, v: 0, track: 0, hi: false, cabForward: true, teethUp: 0.5, hit: false, horn: false, pad: false, ...x,
    });
    const sh = new ExShift({ x: 0, z: -31.5, yaw: Math.PI });
    const said = [];
    sh.onSay = (s) => said.push(s);
    // (The first four stages: the trench's two have their own test, trench.mjs.)
    sh.start(0, ['walk', 'start', 'travel', 'setup']);
    let t = 0;
    const run = (secs, x) => {
      for (let k = 0; k < Math.round(secs / 0.1); k++) {
        t += 0.1;
        sh.update(frame({ t, ...(typeof x === 'function' ? x(t) : x) }));
      }
    };
    const out = {};
    // 1. The walk-around: its own score.
    run(1, {});
    out.walkCard = sh.card();
    run(0.1, { walk: done });
    out.s1 = { stage: sh.stage.id, score: sh.stages[0].score, said: said.slice(-1)[0] };
    // 2. Seated, belted, running: the lever down after 10 s; the boom at full lever on cold oil for 3 s, then the belt
    // undone while working; warmed; each motion tried.
    const up = { walk: done, onFoot: false, belt: true, engine: 'running' };
    run(10, { ...up, locked: true });
    out.early = sh.stage.checks.map((c) => c.done);
    const J0 = { swing: 0, boom: 0, stick: 0, bucket: 0 };
    run(3, (tt) => ({ ...up, locked: false, lever: { boom: 1, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 }, joints: { ...J0, boom: (tt - 10) * 0.2 } }));
    J0.boom = 0.6;
    run(1, { ...up, belt: false, locked: false, lever: { boom: 0, stick: 0, bucket: 0.5, swing: 0, left: 0, right: 0 }, joints: { ...J0 } });
    run(17, { ...up, locked: false, oilT: 21, joints: { ...J0 } });
    out.warmBeforeMoves = sh.stage.checks.map((c) => `${c.id}:${c.done}`);
    // Each motion: the joint 0.2 rad that way over a second.
    const moves = [['boom', -1], ['stick', -1], ['stick', 1], ['bucket', 1], ['bucket', -1], ['swing', 1], ['swing', -1]];
    for (const [j, s] of moves) {
      const from = J0[j];
      const t0 = t;
      run(1, (tt) => ({ ...up, locked: false, oilT: 21, joints: { ...J0, [j]: from + s * Math.min(0.2, (tt - t0) * 0.2) } }));
      J0[j] = from + s * 0.2;
      run(0.2, { ...up, locked: false, oilT: 21, joints: { ...J0 } });
    }
    out.s2 = { stage: sh.stage?.id, score: sh.stages[1].score, marks: sh.stages[1].deductions };
    // 3. Travel: no horn, 44 m west to the mark: the sprockets leading for 10 m, high range for 10, the bucket 2 m up for 10.
    const go = { ...up, locked: false, oilT: 21, joints: { ...J0 }, z: -31.5 };
    let x = 50;
    const leg = (m, extra) => {
      const n = Math.round(m / 0.1);
      for (let k = 0; k < n && sh.stage?.id === 'travel'; k++) {
        x -= 0.1;
        t += 0.1;
        sh.update(frame({ t, ...go, x, v: 1, track: 1, ...extra }));
      }
    };
    leg(1.5, {});
    out.hornMissed = { ...sh.stage.checks[0] };
    leg(4.5, {});
    leg(10, { v: -1, cabForward: true });
    leg(10, { hi: true });
    leg(10, { teethUp: 2 });
    const tr = sh.stages[2];
    leg(10, {});
    out.trv = { dist: tr.dist, wrong: tr.wrongWay, high: tr.high, bad: tr.badBucket };
    out.s3 = { stage: sh.stage?.id, score: tr.score, marks: tr.deductions };
    // 4. Set up: first the wrong way round (the sprockets to the face), then on the mark 0.8 m off, 3.5° out of square.
    run(1, { ...go, x: 0.8, yaw: 0 });
    out.wrongWay = { checks: sh.stage.checks.map((c) => `${c.id}:${c.done}`), hint: sh.card().lines.slice(-1)[0].text };
    run(4, { ...go, x: 0.8, yaw: Math.PI + (3.5 * Math.PI) / 180, pitch: 0.01 });
    out.s4 = { score: sh.stages[3].score, marks: sh.stages[3].deductions };
    out.end = { active: sh.active, finished: sh.finished, score: sh.score, scores: sh.stages.map((s) => s.score), said: said.slice(-1)[0], card: sh.card(), trucks: sh.trucks, snap: sh.snapshot(t) };
    out.SHIFT = SHIFT;
    return out;
  });
  r.check(
    o.walkCard.title === 'SHIFT 1/4 · PRE-START WALK-AROUND' && /3 of 8/.test(o.walkCard.lines[0].text) && o.s1.stage === 'start' && o.s1.score === 75 && /^✓ Pre-start walk-around: 75\/100 · stage 2 of 4, start and warm up/.test(o.s1.said),
    'the walk-around stage is scored as the walk-around scores itself; its end starts the next stage, said',
    J(o.s1),
  );
  const m2 = o.s2.marks.map((m) => `${m.pts} ${m.text}`);
  r.check(
    o.early.join() === 'true,true,false,false,false' &&
      o.warmBeforeMoves.join() === 'seat:true,belt:true,start:true,warm:true,motions:false' &&
      o.s2.stage === 'travel' &&
      o.s2.score === 79 &&
      m2.some((m) => /^10 Lock lever lowered after 10 s/.test(m)) &&
      m2.some((m) => /^6 Worked hard on cold oil/.test(m)) &&
      m2.some((m) => /^5 Worked without the seat belt/.test(m)),
    'start and warm up: idled 30 s before the lever comes down (−10 sooner), full lever on cold oil costs 2 a second (−6), working unbelted −5; done when warm and every motion is tried both ways',
    J({ early: o.early, warm: o.warmBeforeMoves, s2: o.s2 }),
  );
  // The travel's shares: of the way it went, the first 3 m of each forgiven.
  const tv = o.trv;
  const sh = (m, k) => Math.round((k * Math.max(0, m - 3)) / tv.dist);
  const want = 100 - 10 - sh(tv.wrong, 25) - sh(tv.high, 15) - sh(tv.bad, 25);
  const m3 = o.s3.marks.map((m) => m.text);
  r.check(
    o.hornMissed.failed && !o.hornMissed.done && o.s3.stage === 'setup' && o.s3.score === want && Math.abs(tv.wrong - 10) < 0.2 && Math.abs(tv.high - 10) < 0.2 && Math.abs(tv.bad - 10) < 0.2 && m3.includes('Moved off without a blast of the horn') && m3.some((t) => /^Sprockets leading/.test(t)) && m3.some((t) => /^High range for 10 m/.test(t)) && m3.some((t) => /^Bucket carried too high/.test(t)),
    `travel: moving off without the horn −10; the sprockets leading, high range and the bucket carried high each cost their share of the way (${tv.dist.toFixed(0)} m): ${o.s3.score}/100`,
    J({ tv, s3: o.s3 }),
  );
  r.check(
    o.wrongWay.checks.includes('sprockets:false') && o.wrongWay.checks.includes('square:true') && /turn it round/.test(o.wrongWay.hint) && o.s4.score === 88 && o.s4.marks.length === 2 && /0\.8 m off the mark/.test(o.s4.marks.map((m) => m.text).join()),
    'set up: square but the sprockets to the face is not set up (the hint says turn it round); scored on where it stopped: 0.8 m off −6, 3.5° out of square −6',
    J({ ww: o.wrongWay, s4: o.s4 }),
  );
  const mean = Math.round((75 + 79 + want + 88) / 4);
  r.check(
    !o.end.active && o.end.finished && o.end.score === mean && o.end.trucks && /Shift done: pre-start walk-around 75 · start and warm up 79 · travel to the work face \d+ · set up at the face 88 · overall \d+\/100/.test(o.end.said) && o.end.card.title === `SHIFT DONE · ${mean}/100` && o.end.snap.stages.every((s) => s.state === 'done') && o.end.snap.marks.length >= 7,
    `the shift done: the stages' mean (${mean}), said; the card and the console's snapshot list each stage and every point off`,
    J({ ...o.end, card: o.end.card.title, snap: { ...o.end.snap, marks: o.end.snap.marks.length } }),
  );
}

/** Lever commands for a while (s), simulated (the levers through the input, as the sticks would). */
const hold = (page, c, secs) =>
  page.evaluate(
    ([c, secs]) => {
      const m = window.__vow.mine;
      m.input.override = c;
      m.simulate(window.__vow.camera, secs);
      m.input.override = null;
    },
    [c, secs],
  );

/** A whole shift in the cab, from the training menu. */
async function cab(page, r) {
  await toasts(page);
  const st = (page) => page.evaluate(() => window.__vow.mine.state());
  const start = await page.evaluate(() => {
    const m = window.__vow.mine;
    const row = m.menuItems().find((i) => i.id === 'shift');
    m.pickMenu('shift');
    // Again with the fault this test reports on: a left track's shoe bolts backed out.
    m.startShift(['track-l']);
    m.simulate(window.__vow.camera, 0.2);
    const d = m.digger;
    const T = m.ex30.toothTip(window.__vow.camera.position.clone());
    return {
      row: row?.label,
      machine: m.machine,
      stage: m.state().shiftStage,
      walk: m.walk.active,
      onFoot: !!m.view.walking,
      engine: d.engine,
      locked: d.hyd.locked,
      oil: d.hyd.oilT,
      at: [d.x, d.z, d.yaw].map((v) => +v.toFixed(2)),
      teeth: +(T.y - m.ground.height(T.x, T.z)).toFixed(2),
      face: m.face.active,
      calls: m.face.calls,
      title: m.card(m.t).title,
      snap: m.snapshot().shift,
    };
  });
  r.check(
    start.row === 'Excavator · a shift, stage by stage' && start.machine === 'excavator' && start.stage === 'walk' && start.walk && start.onFoot && start.engine === 'off' && start.locked && start.oil === 17 && start.at.join() === '40,-35,1.57' && start.teeth > -0.05 && start.teeth < 0.25 && start.face && /^WALK-AROUND/.test(start.title) && start.snap.stages.map((s) => s.state).join() === 'now,next,next,next,next,next,next,next,next',
    'from the menu: the excavator parked on the bench east of the face, engine off, the lock lever up, the bucket on the ground, the oil at the morning\'s 17 °C; the face laid out; out on foot for the walk-around',
    J({ ...start, snap: start.snap.stages }),
  );

  // 1. The walk-around, round the machine; the planted fault found.
  await round(page, { 'track-l': '2' });
  const s1 = await page.evaluate(() => ({ s: window.__vow.mine.state(), card: window.__vow.mine.card(window.__vow.mine.t), toast: (window.__toasts ?? []).filter((t) => /Pre-start walk-around:/.test(t)).slice(-1)[0] }));
  r.check(
    s1.s.shiftStage === 'start' && s1.s.shiftScores.split(',')[0] === '100' && s1.card.title === 'SHIFT 2/9 · START AND WARM UP' && /^✓ Pre-start walk-around: 100\/100 · stage 2 of 9/.test(s1.toast ?? '') && s1.card.lines.slice(-1)[0].text === 'U: into the cab',
    'the walk-around done (the fault found): 100, and the start-up stage on the card, its first goal: into the cab',
    J({ stage: s1.s.shiftStage, scores: s1.s.shiftScores, card: s1.card, toast: s1.toast }),
  );

  // 2. Into the seat, the belt, the engine (the lock lever stays up), idled.
  await press(page, 'u');
  await press(page, 'c');
  const hint = () => page.evaluate(() => window.__vow.mine.card(window.__vow.mine.t).lines.slice(-1)[0].text);
  const h0 = await hint();
  await press(page, 'Enter');
  await until(page, () => window.__vow.mine.digger.engine === 'running', 15000);
  const h1 = await hint();
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 31));
  const h2 = await hint();
  await press(page, 'q');
  const unlocked = await page.evaluate(() => !window.__vow.mine.digger.hyd.locked);
  r.check(
    /^Enter: start the engine/.test(h0) && /^Idling: \d+ s more/.test(h1) && h2 === 'Q: lower the safety lock lever' && unlocked,
    'the card leads the start-up: start it, idle it with the lever up (counting down), then lower the lever',
    J({ h0, h1, h2, unlocked }),
  );
  // The oil warmed over the relief: the bucket curled to its stop and held there.
  const warm = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const o0 = d.hyd.oilT;
    m.input.override = { tilt: -1 };
    m.simulate(window.__vow.camera, 6);
    const relief = [...d.hyd.relieving];
    const o1 = d.hyd.oilT;
    let s = 6;
    while (d.hyd.oilT < 20 && s < 300) {
      m.simulate(window.__vow.camera, 5);
      s += 5;
    }
    m.input.override = null;
    m.simulate(window.__vow.camera, 0.2);
    return { o0, o1, relief, secs: s, oil: d.hyd.oilT, checks: m.snapshot().shift.checks.map((c) => `${c.id}:${c.done}`), hint: m.card(m.t).lines.slice(-1)[0].text };
  });
  r.check(
    warm.relief.includes('bucket') && warm.o1 > warm.o0 + 0.1 && warm.oil >= 20 && warm.secs < 200 && warm.checks.join() === 'seat:true,belt:true,start:true,warm:true,motions:false' && /^Try slowly: boom up, boom down, stick in, stick out, bucket dump, swing left, swing right$/.test(warm.hint),
    `the oil warmed over the relief (the bucket held curled at its stop): 17 → 20 °C in about ${warm.secs} s; then the motions still to try are listed`,
    J(warm),
  );
  // Each motion, slowly, both ways.
  // (Boom down last: the bucket up for the rest, clear of the ground.)
  for (const c of [{ lift: 0.6 }, { throttle: -0.6 }, { throttle: 0.6 }, { tilt: 0.6 }, { steer: -0.6 }, { steer: 0.6 }, { lift: -0.6 }]) await hold(page, c, 1.6);
  const s2 = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.simulate(window.__vow.camera, 0.2);
    return { s: m.state(), sh: m.snapshot().shift, card: m.card(m.t), toast: (window.__toasts ?? []).filter((t) => /Start and warm up:/.test(t)).slice(-1)[0] };
  });
  r.check(
    s2.s.shiftStage === 'travel' && s2.sh.stages[1].score === 100 && s2.card.title === 'SHIFT 3/9 · TRAVEL TO THE WORK FACE' && /^✓ Start and warm up: 100\/100 · stage 3 of 9, travel to the work face/.test(s2.toast ?? '') && s2.s.shiftMarkShown && s2.card.lines.slice(-1)[0].text === 'Space: a blast of the horn, then R: travel',
    'each motion tried both ways: the start-up done, 100; travel to the face next, the stand marked at the face',
    J({ stage: s2.s.shiftStage, scores: s2.s.shiftScores, card: s2.card, toast: s2.toast }),
  );

  // 3. The horn (a warning: no truck is called before the loading), travel, the bucket carried low.
  await press(page, 'Space');
  await press(page, 'r');
  const h3 = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.simulate(window.__vow.camera, 1.4);
    return { calls: m.face.calls, travel: m.digger.travel, horn: m.snapshot().shift.checks[0] };
  });
  // Raise the bucket off the ground to carry it.
  await page.evaluate(() => {
    const m = window.__vow.mine;
    const up = () => {
      const T = m.ex30.toothTip(window.__vow.camera.position.clone());
      return T.y - m.ground.height(T.x, T.z);
    };
    for (let k = 0; k < 40 && up() < 0.55; k++) {
      m.input.override = { lift: 0.5 };
      m.simulate(window.__vow.camera, 0.1);
    }
    m.input.override = null;
    m.simulate(window.__vow.camera, 0.3);
  });
  // Drive west along the bench, then turn to the face (pivot) and up to the mark: a simple pursuit on the tracks.
  const drive = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const cam = window.__vow.camera;
    const log = [];
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const go = (c, s) => {
      m.input.override = c;
      m.simulate(cam, s);
    };
    // West to x 0 on z -35.
    for (let k = 0; k < 400 && d.x > 0.2; k++) {
      const want = Math.atan2(-(0 - d.x), -(-35 - d.z));
      const e = wrap(want - d.yaw);
      go({ throttle: Math.abs(e) > 0.3 ? 0 : 1, steer: Math.max(-1, Math.min(1, -e * 3)) }, 0.25);
      if (k % 20 === 0) log.push(`${d.x.toFixed(1)},${d.z.toFixed(1)} ${m.state().shiftStage}`);
    }
    const stageAtFace = m.state().shiftStage;
    // Turn to face the face (yaw π), then up to the mark.
    for (let k = 0; k < 200; k++) {
      const e = wrap(Math.PI - d.yaw);
      if (Math.abs(e) < 0.006) break;
      go({ throttle: 0, steer: Math.max(-1, Math.min(1, -e * 4)) }, 0.1);
    }
    for (let k = 0; k < 200 && d.z < -31.55; k++) go({ throttle: Math.min(1, (-31.5 - d.z) * 1.2 + 0.2), steer: 0 }, 0.1);
    go({ throttle: 0, steer: 0 }, 0.6);
    m.input.override = null;
    return { log, stageAtFace, at: [d.x, d.z, d.yaw].map((v) => +v.toFixed(3)), travel: m.snapshot().shift.stages[2], card: m.card(m.t), marks: m.snapshot().shift.marks };
  });
  r.check(
    h3.calls === start.calls && h3.travel && h3.horn.done && drive.stageAtFace === 'setup' && drive.travel.score === 100,
    'travel: the horn blown first (no truck called: it is a warning until the loading), the tracks led by the idlers, low range, the bucket carried low: 100',
    J({ h3, stageAtFace: drive.stageAtFace, travel: drive.travel, marks: drive.marks, log: drive.log }),
  );
  // 4. Stopped on the mark, square: held 3 s. Loading the trucks is next (its own test: loading.mjs): the
  // marker put away; the horn now calls the trucks.
  const s4 = await page.evaluate(() => {
    const m = window.__vow.mine;
    const green = m.scene.getObjectByName('shift-stand').children[0].material.color.getHexString();
    m.simulate(window.__vow.camera, 3.5);
    const mk = m.scene.getObjectByName('shift-stand').position;
    return { s: m.state(), sh: m.snapshot().shift, card: m.card(m.t), green, mark: [mk.x, mk.z], toast: (window.__toasts ?? []).filter((t) => /^✓ Set up at the face/.test(t)).slice(-1)[0], row: m.menuItems().find((i) => i.id === 'shift').value };
  });
  r.check(
    s4.s.shiftOn && s4.s.shiftStage === 'load' && s4.green === '41f08a' && !s4.s.shiftMarkShown && s4.sh.stages.slice(0, 4).every((x) => x.state === 'done') && s4.sh.stages[3].score >= 90 && s4.s.shiftScore >= 95 && s4.card.title === 'SHIFT 5/9 · LOAD THREE TRUCKS' && /^✓ Set up at the face: \d+\/100 · stage 5 of 9, load three trucks: zero the scale on the empty bucket/.test(s4.toast ?? '') && s4.row === 'Stage 5/9' && /^Zero the scale: lift the empty bucket steadily, then , · Space once: call a truck in$/.test(s4.card.lines.slice(-1)[0].text),
    `set up on the mark (${drive.at.join(', ')}), square, the marker green; ${s4.s.shiftScores} → ${s4.s.shiftScore} so far, on the card, the menu, the console; loading the trucks next, the marker put away, the scale to zero first`,
    J({ scores: s4.s.shiftScores, score: s4.s.shiftScore, card: s4.card, toast: s4.toast, row: s4.row, green: s4.green, mark: s4.mark, stage: s4.s.shiftStage }),
  );
  // The horn was a warning until now; in the loading stage it calls the trucks: one blast, the first truck in.
  await press(page, 'Space');
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.6));
  const calls = await page.evaluate(() => window.__vow.mine.face.calls);
  r.check(calls === start.calls + 1, 'loading the trucks, the horn calls them (one blast: the next one in)', J({ calls, before: start.calls }));
  await page.evaluate(() => window.__vow.mine.pickMenu('shift'));
  await frames(page, 2);
  await page.evaluate(() => window.__vow.mine.pickMenu('free'));
  await frames(page, 2);
}

/** The instructor's console: starts the shift, follows its stages and goals, ends it. */
async function consoleTab(page, r) {
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const url = page.url();
  try {
    const cabPage = await ctx.newPage();
    cabPage.on('pageerror', (e) => r.check(false, `no page error in the cab tab (${e.message.slice(0, 200)})`));
    await cabPage.addInitScript(() => {
      localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true }));
      localStorage.setItem('vow.mine.tour', 'done');
    });
    await cabPage.goto(url);
    await cabPage.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 240000 });
    await pastSetup(cabPage);
    // The toasts collected, as openMine does for the main page.
    await cabPage.evaluate(() => {
      const m = window.__vow.mine;
      window.__toasts = [];
      const o = m.onToast;
      m.onToast = (s) => {
        window.__toasts.push(s);
        o.call(m, s);
      };
    });
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1100 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('#shgo', { timeout: 120000 });
    await con.waitForFunction(() => /not started/.test(document.querySelector('#shsub').textContent), null, { timeout: 60000 }).catch(() => {});
    const before = await con.evaluate(() => ({ sub: document.querySelector('#shsub').textContent, btn: document.querySelector('#shgo').textContent }));
    await con.click('#shgo');
    await until(cabPage, () => window.__vow.mine.shift.active, 60000);
    await con.waitForFunction(() => document.querySelectorAll('#shstages li').length === 9 && /stage 1 of 9/.test(document.querySelector('#shsub').textContent), null, { timeout: 60000 }).catch(() => {});
    const on = await con.evaluate(() => ({
      sub: document.querySelector('#shsub').textContent,
      btn: document.querySelector('#shgo').textContent,
      stages: [...document.querySelectorAll('#shstages li')].map((l) => `${l.className}:${l.querySelector('span').textContent}`),
      checks: [...document.querySelectorAll('#shchecks li')].map((l) => l.textContent),
      hint: document.querySelector('#shhint').textContent,
    }));
    r.check(
      before.sub === 'not started' && before.btn === 'Start shift' && /^stage 1 of 9 · 0:\d\d$/.test(on.sub) && on.btn === 'End shift' && on.stages.join('|') === 'now:1. Pre-start walk-around|next:2. Start and warm up|next:3. Travel to the work face|next:4. Set up at the face|next:5. Load three trucks|next:6. Dig the trench to grade|next:7. Backfill over the pipe|next:8. Trim the batter|next:9. Park and shut down' && /○ Each checkpoint looked at and reported .* 0 of 8/.test(on.checks[0] ?? '') && /^Walk-around: 0 of 8 checked/.test(on.hint),
      "the console's Start shift puts the trainee on the shift; it shows the stages, the one on now, its goals and what to do",
      J({ before, on }),
    );
    await con.click('#shgo');
    await until(cabPage, () => !window.__vow.mine.shift.active, 60000);
    await con.waitForFunction(() => /ended/.test(document.querySelector('#shsub').textContent), null, { timeout: 60000 }).catch(() => {});
    const off = await con.evaluate(() => ({ sub: document.querySelector('#shsub').textContent, btn: document.querySelector('#shgo').textContent }));
    const cabOff = await cabPage.evaluate(() => ({ said: (window.__toasts ?? []).slice(-4), walk: window.__vow.mine.walk.active, onFoot: !!window.__vow.mine.view.walking }));
    r.check(off.sub === 'ended' && off.btn === 'Start shift' && cabOff.said.includes('The instructor ended the shift') && !cabOff.walk && !cabOff.onFoot, 'End shift stops it in the cab (and says so), its walk-around with it', J({ off, cabOff }));
  } finally {
    await ctx.close();
  }
}

export async function shift(page, r) {
  await rules(page, r);
  await cab(page, r);
  await consoleTab(page, r);
}
