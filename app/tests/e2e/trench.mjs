// The trench to grade (block E10, trench.ts and the shift's trench and backfill stages): a stretch of the work
// face's design trench dug on the grade guidance, measured as a grade checker would (the bottom on grade, left
// high or over-dug; the walls in line, a bucket wide and no wider than the design; the spoil in its area and a
// metre back from the edge), then backfilled over the pipe (placed, not dropped on it; filled back; tracked
// over). First the survey and the scoring on a ground made by hand; then how cut faces stand in cohesive soil
// (under its critical height: a trench's walls stand; taller, or loaded by spoil at the edge, they fall in;
// sand has none); then the trench drill in the cab, from the menu.
import { frames, press } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);

/** The survey and the two stages, on a ground made by hand. */
async function rules(page, r) {
  const o = await page.evaluate(async () => {
    const { surveyTrench, trenchStand } = await import('/src/scene/mine/trench.ts');
    const { ExShift } = await import('/src/scene/mine/shift.ts');
    const D = { kind: 'trench', bm: [0, 0, 0], dir: [-1, 0], depth: 1.5, slope: 0 };
    // A ground made flat at 0. (a, c): along the trench (out: -x) and across it (+ to the right: -z).
    // `cut(a, c)` the firm ground's height, `loose(a, c)` what lies on it; `pressed` the fill's share pressed down.
    const ground = (cut, loose = () => 0, pressed = 0) => ({
      made: () => 0,
      firm: (x, z) => cut(-x, -z),
      surface: (x, z) => cut(-x, -z) + loose(-x, -z),
      account: () => ({ loose: 10 * (1 - pressed), compacted: 10 * pressed }),
    });
    const inStretch = (a) => a >= 0 && a <= 5;
    // Dug straight down, a bucket wide (the corners within 0.72 m of the line).
    const dug = (bottom = () => -1.5, half = () => 0.72) => (a, c) => (inStretch(a) && Math.abs(c) <= (c < 0 ? half(a) : 0.72) ? bottom(a) : 0);
    const pick = (S) => (({ n, on, high, low, worstHigh, worstLow, dug, walled, crooked, narrowAt, wideAt, line, width, nearSpoil, nearest, filled, mound, cover }) => ({ n, on, high, low, worstHigh, worstLow, dug, walled, crooked, narrowAt, wideAt, line, width, nearSpoil, nearest, filled, mound, cover }))(S);
    const good = ground(dug());
    const over = (a) => (a < 2 ? -1.62 : -1.5);
    const spoilNear = (a, c) => (inStretch(a) && c >= -1.6 && c <= -1.3 ? 0.6 : 0);
    const surveys = {
      good: pick(surveyTrench(D, good)),
      over: pick(surveyTrench(D, ground(dug(over)))),
      high: pick(surveyTrench(D, ground(dug((a) => (a > 4 ? -1.38 : -1.5))))),
      crooked: pick(surveyTrench(D, ground(dug(undefined, (a) => (a >= 2 && a <= 3 ? 1.3 : 0.72))))),
      spoil: pick(surveyTrench(D, ground(dug(), spoilNear))),
      filled: pick(surveyTrench(D, ground(dug(), (a, c) => (inStretch(a) && Math.abs(c) <= 0.72 ? 1.7 : 0)))),
    };
    const stand = trenchStand(D);
    const frame = (x) => ({
      t: 0, dt: 0.1, walk: { active: false, finished: true, count: 8, of: 8, score: 100, found: 0, faults: 0, falseAlarms: 0 }, onFoot: false, belt: true, engine: 'running', locked: false, oilT: 40,
      lever: { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 }, joints: { swing: 0, boom: 0, stick: 0, bucket: 0 },
      x: stand.x, z: stand.z, yaw: stand.yaw, pitch: 0, roll: 0, v: 0, track: 0, hi: false, cabForward: true, teethUp: 1, hit: false, horn: false, pad: false,
      teeth: [-2, 1, 0], grade: { hub: true, moved: false }, pours: [], fell: 0, design: D, ground: good, ...x,
    });
    const area = { x0: -10, x1: 0, z0: -8, z1: -4 };
    // A: dug clean; then the backfill: two loads let go from 2 m over the bare pipe (one placed low), filled
    // back, tracked over.
    const A = new ExShift({ x: 0, z: 0, yaw: 0 }, area);
    const saidA = [];
    A.onSay = (s) => saidA.push(s);
    A.start(0, ['trench', 'backfill']);
    let t = 0;
    const run = (secs, x) => {
      for (let k = 0; k < Math.round(secs / 0.1); k++) {
        t += 0.1;
        A.update(frame({ t, ...(typeof x === 'function' ? x(t) : x) }));
      }
    };
    const card0 = A.card();
    run(3, {});
    const trenchA = { stage: A.stage?.id, score: A.stages[0].score, said: saidA.slice(-1)[0], card: A.card() };
    const high = { x: -2, y: 1.0, z: 0, vol: 0.2 };
    run(0.1, { pours: [high] });
    run(0.5, {});
    run(0.1, { pours: [{ x: -3, y: -0.6, z: 0, vol: 0.2 }] });
    run(2.5, {});
    run(0.1, { pours: [high] });
    run(1, {});
    const filled = ground(dug(), (a, c) => (inStretch(a) && Math.abs(c) <= 0.72 ? 1.7 : 0));
    run(1, { ground: filled });
    const mid = { checks: A.stage.checks.map((c) => ({ ...c })), hint: A.card().lines.slice(-1)[0].text };
    // Tracked over: the fill settles (lower now), the fill's check stays done.
    run(3, { ground: ground(dug(), (a, c) => (inStretch(a) && Math.abs(c) <= 0.72 ? 1.2 : 0), 0.3) });
    const backA = { active: A.active, finished: A.finished, scores: A.stages.map((s) => s.score), marks: A.stages[1].deductions, said: saidA.slice(-1)[0], card: A.card(), score: A.score, snap: A.snapshot(t) };
    // B: over-dug at the near end, spoil within a metre of the edge, a load tipped outside the area, a wall
    // fallen in, no benchmark from the hub, two minutes over par.
    const B = new ExShift({ x: 0, z: 0, yaw: 0 }, area);
    B.start(0, ['trench', 'backfill']);
    const gB = ground(dug(over), spoilNear);
    B.update(frame({ t: 0.1, grade: { hub: false, moved: false }, ground: gB, teeth: [-2, -1, 0] }));
    B.update(frame({ t: 0.2, grade: { hub: false, moved: false }, ground: gB, teeth: [-2, -1, 0], pours: [{ x: -2, y: 0.5, z: 5, vol: 1.0 }, { x: -5, y: 0.5, z: -6, vol: 1.5 }] }));
    for (let k = 0; k <= 22; k++) B.update(frame({ t: 840 + k * 0.1, grade: { hub: false, moved: false }, ground: gB, fell: 1.2 }));
    const trenchB = { stage: B.stage?.id, score: B.stages[0].score, marks: B.stages[0].deductions, outside: B.stages[0].outside };
    return { surveys, stand, card0, trenchA, mid, backA, trenchB };
  });
  const S = o.surveys;
  r.check(
    S.good.n === 30 && S.good.on === 30 && S.good.dug === 1 && S.good.walled === 10 && S.good.crooked === 0 && S.good.narrowAt === 0 && S.good.wideAt === 0 && Math.abs(S.good.width - 1.5) < 0.06 && S.good.nearSpoil === 0 && !Number.isFinite(S.good.nearest) && S.good.filled === 0,
    `the survey: a stretch dug a bucket wide to grade reads on grade at all ${S.good.n} bottom readings (ten stations, three across), its walls in line ${S.good.width.toFixed(2)} m apart half way down, no spoil near it`,
    J(S.good),
  );
  r.check(
    S.over.low === 12 && Math.abs(S.over.worstLow - 0.12) < 1e-6 && S.over.dug === 1 && S.high.high === 6 && Math.abs(S.high.dug - 0.8) < 1e-6 && S.crooked.crooked === 2 && Math.abs(S.crooked.line - 0.55) < 0.06 && Math.abs(S.spoil.nearSpoil - 0.75) < 0.01 && Math.abs(S.spoil.nearest - 0.75) < 0.01 && S.filled.filled === 1 && Math.abs(S.filled.mound - 0.2) < 1e-6 && Math.abs(S.filled.cover - 1.2) < 1e-6,
    'over-dug 12 cm over 2 m: 12 readings low; 12 cm left high over the last metre: 6 high, 80% down; a wall 0.55 m out of line at two stations; spoil 0.75 m from the edge (0.75 m³ within a metre); filled back 0.2 m proud, the pipe under 1.2 m',
    J({ over: S.over, high: S.high, crooked: S.crooked, spoil: S.spoil, filled: S.filled }),
  );
  const A = o.trenchA;
  r.check(
    o.stand.x === 4 && o.stand.z === 0 && Math.abs(o.stand.yaw - Math.PI / 2) < 1e-9 && o.card0.title === 'DRILL 1/2 · DIG THE TRENCH TO GRADE' && A.stage === 'backfill' && A.score === 100 && /^✓ Dig the trench to grade: 100\/100 · stage 2 of 2, backfill over the pipe: the crew has laid the pipe/.test(A.said) && A.card.title === 'DRILL 2/2 · BACKFILL OVER THE PIPE',
    'the trench stage: set up on its line 4 m behind the hub, the design from the hub, dug clean to grade, the bucket lifted out: 100; the backfill next',
    J({ stand: o.stand, card0: o.card0.title, ...A }),
  );
  const B = o.backA;
  const mid = Object.fromEntries(o.mid.checks.map((c) => [c.id, c.done]));
  r.check(
    mid.cover && mid.fill && !mid.tracked && /^Track over the fill: one track along the trench/.test(o.mid.hint) && !B.active && B.finished && B.scores.join(',') === '100,90' && B.marks.length === 1 && B.marks[0].pts === 10 && /^Fill dropped on the pipe from 2\.0 m \(2×\)$/.test(B.marks[0].text) && B.score === 95 && /Drill done: dig the trench to grade 100 · backfill over the pipe 90 · overall 95\/100/.test(B.said) && B.card.title === 'DRILL DONE · 95/100' && B.snap.name === 'Drill',
    'the backfill: two loads let go from 2 m over the bare pipe (−5 each; the one placed low is fine), filled back, tracked over (the fill settles, still filled), stopped: 90; the drill 95',
    J({ mid: o.mid, scores: B.scores, marks: B.marks, said: B.said, card: B.card.title, name: B.snap.name }),
  );
  const T = o.trenchB;
  const m = Object.fromEntries(T.marks.map((x) => [x.text.split(':')[0].split(' ')[0], x.pts]));
  r.check(
    T.stage === 'backfill' && T.outside === 1 && m.Dug === 15 && m['Over-dug'] === 16 && T.marks.some((x) => /^0\.[78] m³ of spoil within 1 m of the edge$/.test(x.text) && x.pts === 4) && m['1.0'] === 4 && m.A === 6 && m.Took === 4 && T.score === 51 && T.marks.some((x) => /^Took 14:0\d \(par 12:00\)$/.test(x.text)) && T.marks.some((x) => x.text === 'Over-dug: 12 of 30 bottom readings more than 5 cm low (worst 12 cm)'),
    'scored on the trench as it is: no design from the hub −15, over-dug at 12 of 30 readings −16, 0.8 m³ of spoil within a metre of the edge −4, 1 m³ tipped outside the area −4 (the one in it is fine), a wall fallen in −6, two minutes over par −4: 51',
    J(T),
  );
}

/** Cut faces in cohesive soil: under its critical height they stand; taller, loaded at the edge, or in sand, they fall in. */
async function cohesion(page, r) {
  const o = await page.evaluate(async () => {
    const { SOIL, SAND, CLAY, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const g = mine.ground;
    const cam = window.__vow.camera;
    // On the -15 m bench west of the face (flat, nothing else there): a trench 1.4 m wide, 6 m long.
    const cut = (cx, cz, soil, depth, spoil) => {
      // (The ground as it was made: a site cut before is laid out afresh.)
      const h0 = g.height(cx, cz) - g.deltaAt(cx, cz);
      g.sculpt(cx - 6, cz - 5, cx + 6, cz + 5, (x, z) => {
        const inside = Math.abs(x - cx) <= 3 && Math.abs(z - cz) <= 0.72;
        // Spoil heaped along one edge, from 0.25 to 1.25 m back from it.
        const heap = spoil && Math.abs(x - cx) <= 3 && z - cz >= 1.0 && z - cz <= 2.0 ? spoil : 0;
        return { firm: inside ? h0 - depth : h0, loose: heap, soil };
      });
      mine.settleAt(cx, cz);
      return () => g.account(cx - 6, cz - 5, cx + 6, cz + 5).loose;
    };
    const steep = (cx, cz) => {
      let m = 0;
      for (let x = cx - 2; x <= cx + 2; x += 0.5) for (let z = cz - 2; z <= cz + 2; z += 0.5) m = Math.max(m, Math.abs(g.height(x, z) - g.height(x, z + 0.5)));
      return (Math.atan(m / 0.5) * 180) / Math.PI;
    };
    const go = (cases, secs) => {
      const L0 = cases.map((c) => c.loose());
      mine.input.override = null;
      mine.simulate(cam, secs);
      return cases.map((c, i) => ({ name: c.name, fell: +(c.loose() - L0[i]).toFixed(3), steep: +steep(c.x, c.z).toFixed(0) }));
    };
    const at = [
      ['earth 1.5 m', -52, -44, SOIL, 1.5, 0],
      ['earth 2.5 m', -52, -33, SOIL, 2.5, 0],
      ['earth 1.5 m, spoil 0.6 m at its edge', -42, -44, SOIL, 1.5, 0.6],
      ['sand 1.5 m', -42, -33, SAND, 1.5, 0],
    ].map(([name, x, z, soil, d, sp]) => ({ name, x, z, loose: cut(x, z, soil, d, sp) }));
    const a = go(at, 60);
    const clay = [{ name: 'wet clay 2.2 m', x: -52, z: -44, loose: cut(-52, -44, CLAY, 2.2, 0) }];
    const b = go(clay, 60);
    return { res: Object.fromEntries([...a, ...b].map((x) => [x.name, x])), crit: { earth: SOILS[SOIL].crit, clay: SOILS[CLAY].crit, sand: SOILS[SAND].crit } };
  });
  const R = o.res;
  const e15 = R['earth 1.5 m'];
  const e25 = R['earth 2.5 m'];
  const sp = R['earth 1.5 m, spoil 0.6 m at its edge'];
  const sa = R['sand 1.5 m'];
  const cl = R['wet clay 2.2 m'];
  r.check(
    o.crit.earth === 1.8 && o.crit.clay === 2.5 && o.crit.sand === 0 && e15.fell < 0.15 && e15.steep > 70 && cl.fell < 0.15 && cl.steep > 70 && e25.fell > 1 && sa.fell > 1 && sp.fell > 0.3,
    `cohesion: a trench's walls 1.5 m high in earth stand a minute later (${e15.fell} m³ off them, ${e15.steep}°: its critical height is ${o.crit.earth} m), 2.2 m in wet clay too (${cl.fell} m³); 2.5 m in earth falls in (${e25.fell} m³), so does 1.5 m in sand (${sa.fell} m³) and 1.5 m in earth with spoil heaped at its edge (${sp.fell} m³)`,
    J(R),
  );
}

/** The trench drill in the cab: set up, the design from the hub, dug (by hand here), the spoil tipped, backfilled, tracked over. */
async function drill(page, r) {
  await page.evaluate(() => window.__vow.mine.pickMenu('trench'));
  await frames(page, 3);
  const s0 = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const mk = m.scene.getObjectByName('shift-stand').position;
    return { s: { ...m.state(), locked: d.hyd.locked }, at: [d.x, d.z, d.yaw], mark: [mk.x, mk.z], card: m.card(m.t), toast: (window.__toasts ?? []).filter((t) => /^Drill · stage 1 of 2/.test(t)).slice(-1)[0], row: m.menuItems().find((i) => i.id === 'trench'), name: m.snapshot().shift.name };
  });
  r.check(
    s0.s.shiftOn && s0.s.shiftPlan === 'trench' && s0.s.shiftStage === 'trench' && s0.s.engine === 'running' && !s0.s.locked && Math.abs(s0.at[0] - -14) < 0.05 && Math.abs(s0.at[1] - -30.5) < 0.05 && s0.s.shiftMarkShown && Math.abs(s0.mark[0] - -20) < 0.01 && s0.card.title === 'DRILL 1/2 · DIG THE TRENCH TO GRADE' && /dig the trench to grade: over to the trench/.test(s0.toast ?? '') && s0.row.label === 'End the trench drill' && s0.row.value === 'Stage 1/2' && s0.name === 'Drill',
    'T, "Excavator · trench to grade, then backfill": warm and running 6 m behind the trench\'s set-up mark, on its line; the mark out; the card, the menu row',
    J({ s: { on: s0.s.shiftOn, plan: s0.s.shiftPlan, stage: s0.s.shiftStage, engine: s0.s.engine, locked: s0.s.locked }, at: s0.at, mark: s0.mark, card: s0.card.title, toast: s0.toast, row: s0.row, name: s0.name }),
  );
  // Up to the mark, stopped; the teeth on the hub (just past it: the bucket reaches the ground 4.1 m out), X.
  await press(page, 'r');
  const set = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const cam = window.__vow.camera;
    for (let k = 0; k < 200 && d.x > -19.9; k++) {
      m.input.override = { throttle: Math.min(1, (d.x + 20) * 0.8 + 0.15), steer: 0 };
      m.simulate(cam, 0.1);
    }
    m.input.override = { throttle: 0, steer: 0 };
    m.simulate(cam, 0.8);
    m.input.override = null;
    return { at: [d.x, d.z, d.yaw].map((v) => +v.toFixed(3)), line: m.snapshot().shift.checks[0], markShown: m.state().shiftMarkShown };
  });
  await press(page, 'r');
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const m = mine.ex30;
    const cam = window.__vow.camera;
    const D = mine.face.design;
    d.swing = 0;
    d.bucket = 0.9;
    const want = [D.bm[0] - 0.3, D.bm[2]];
    const gy = mine.ground.height(want[0], want[1]);
    const T = () => m.toothTip();
    const boomFor = (y) => {
      let lo = -1.05;
      let hi = 0.8;
      for (let i = 0; i < 40; i++) {
        d.boom = (lo + hi) / 2;
        d.pose(m);
        if (T().y > y) hi = d.boom;
        else lo = d.boom;
      }
    };
    let best = null;
    for (let s = -0.4; s <= 1.0; s += 0.02) {
      d.stick = s;
      boomFor(gy + 0.01);
      const p = T();
      const e = Math.hypot(p.x - want[0], p.z - want[1]);
      if (!best || e < best.e) best = { e, s };
    }
    d.stick = best.s;
    boomFor(gy + 0.01);
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    mine.simulate(cam, 0.5);
    boomFor(gy + 0.01);
    mine.simulate(cam, 0.3);
  });
  await press(page, 'x');
  const bm = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.simulate(window.__vow.camera, 0.3);
    return { checks: m.snapshot().shift.checks, set: m.state().gradeSet, hint: m.snapshot().shift.hint };
  });
  r.check(
    set.line.done && !set.markShown && Math.abs(set.at[0] - -20) < 0.4 && Math.abs(set.at[1] - -30.5) < 0.1 && bm.set && bm.checks[1].done && /^Dig to grade: 100% of the bottom still high/.test(bm.hint),
    `set up on the trench's line (${set.at.join(', ')}), the mark put away; the teeth on the hub, X: its design in the guidance`,
    J({ set, bm }),
  );
  // Dug (laid out by hand: the digging itself has its own tests): the stretch a bucket wide to grade; a load
  // tipped in the spoil area, one beside the stakes (outside it); the bucket lifted out.
  const dug = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const g = mine.ground;
    const cam = window.__vow.camera;
    const D = mine.face.design;
    const bottom = D.bm[1] - D.depth;
    g.sculpt(D.bm[0] - 5, D.bm[2] - 0.8, D.bm[0], D.bm[2] + 0.8, (x, z) => (Math.abs(z - D.bm[2]) <= 0.72 ? { firm: bottom, loose: 0 } : null));
    mine.digSoil.pour({ x: -28, y: bottom + 2.5, z: -36 }, 1.0, 1.6, 0, false);
    mine.digSoil.pour({ x: -26, y: bottom + 2.5, z: -27 }, 1.0, 1.6, 0, false);
    mine.simulate(cam, 0.2);
    // (Out of the trench: over the ground as it was.)
    const up = () => {
      const T = mine.ex30.toothTip();
      return T.y - (g.height(T.x, T.z) - g.deltaAt(T.x, T.z));
    };
    for (let k = 0; k < 60 && up() < 0.7; k++) {
      mine.input.override = { lift: 0.6 };
      mine.simulate(cam, 0.1);
    }
    mine.input.override = null;
    mine.simulate(cam, 2.6);
    const pipe = mine.scene.getObjectByName('trench-pipe');
    return { s: mine.state(), snap: mine.snapshot().shift, toast: (window.__toasts ?? []).filter((t) => /^✓ Dig the trench to grade/.test(t)).slice(-1)[0], pipeToast: (window.__toasts ?? []).some((t) => /^The pipe is laid: 500 mm, 5 m of it/.test(t)), pipe: pipe && { shown: pipe.visible, y: pipe.position.y, x: pipe.position.x }, bottom, survey: mine.shift.stages[0].survey };
  });
  r.check(
    dug.s.shiftStage === 'backfill' && dug.snap.stages[0].score === 96 && /^✓ Dig the trench to grade: 96\/100 \(−4 1\.0 m³ tipped outside the spoil area\) · stage 2 of 2, backfill over the pipe/.test(dug.toast ?? '') && dug.pipeToast && dug.pipe.shown && dug.s.pipeShown && Math.abs(dug.pipe.y - dug.bottom) < 1e-6 && Math.abs(dug.pipe.x - -24) < 1e-6 && dug.survey.dug === 1 && dug.survey.crooked === 0,
    'dug to grade, a load tipped beside the stakes (outside the spoil area: −4), the bucket out: 96; the pipe laid on the bottom for the backfill',
    J({ stage: dug.s.shiftStage, score: dug.snap.stages[0].score, toast: dug.toast, pipe: dug.pipe, bottom: dug.bottom, survey: dug.survey && { dug: dug.survey.dug, on: dug.survey.on, line: dug.survey.line, width: dug.survey.width, nearSpoil: dug.survey.nearSpoil } }),
  );
  // The backfill: one load let go from 2 m over the bare pipe; the rest placed (laid back by hand), a little
  // proud; then one track along the trench over the fill, and stopped.
  const back = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const g = mine.ground;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const D = mine.face.design;
    const bottom = D.bm[1] - D.depth;
    mine.digSoil.pour({ x: -26, y: bottom + 2.5, z: -30.5 }, 0.3, 0.5, 0, false);
    mine.simulate(cam, 0.3);
    g.sculpt(D.bm[0] - 5, D.bm[2] - 0.8, D.bm[0], D.bm[2] + 0.8, (x, z, base) => (Math.abs(z - D.bm[2]) <= 0.72 ? { firm: bottom, loose: base + 0.25 - bottom } : null));
    mine.simulate(cam, 0.6);
    const mid = { checks: mine.snapshot().shift.checks, hint: mine.snapshot().shift.hint };
    // One track over the trench's line: the machine 1.3 m to its right, driven out along it (the bucket carried
    // low: travelling with it up is a safety rule's, exrules.ts).
    d.place(-20, -30.5 - 1.295, Math.PI / 2, mine.world);
    mine.carryPose();
    mine.simulate(cam, 0.3);
    return { mid };
  });
  await press(page, 'r');
  const done = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    for (let k = 0; k < 300 && d.x > -30.5; k++) {
      mine.input.override = { throttle: 1, steer: 0 };
      mine.simulate(cam, 0.1);
    }
    const tracked = mine.snapshot().shift.checks;
    mine.input.override = { throttle: 0, steer: 0 };
    mine.simulate(cam, 3);
    mine.input.override = null;
    return { s: mine.state(), tracked, at: [d.x, d.z], sh: mine.snapshot().shift, card: mine.card(mine.t), toast: (window.__toasts ?? []).filter((t) => /Drill done/.test(t)).slice(-1)[0], row: mine.menuItems().find((i) => i.id === 'trench') };
  });
  const mc = Object.fromEntries(back.mid.checks.map((c) => [c.id, c.done]));
  r.check(
    mc.cover && mc.fill && !mc.tracked && /^Track over the fill/.test(back.mid.hint) && !done.s.shiftOn && done.s.shiftDone && done.sh.stages[1].score === 95 && done.sh.marks.some((x) => /^Backfill over the pipe: −5 Fill dropped on the pipe from 2\.0 m \(1×\)$/.test(x)) && done.s.shiftScore === 96 && done.card.title === 'DRILL DONE · 96/100' && /Drill done: dig the trench to grade 96 · backfill over the pipe 95 · overall 96\/100/.test(done.toast ?? '') && done.s.pipeShown,
    `the backfill: a load dropped from 2 m on the bare pipe (−5), filled back a little proud, one track along it (${done.tracked.find((c) => c.id === 'tracked')?.note}), stopped: 95; the drill 96/100 on the card, the menu, the console`,
    J({ mid: back.mid, tracked: done.tracked, at: done.at, scores: done.s.shiftScores, marks: done.sh.marks, card: done.card.title, toast: done.toast }),
  );
  await page.evaluate(() => window.__vow.mine.pickMenu('free'));
  await frames(page, 2);
  const off = await page.evaluate(() => window.__vow.mine.state());
  r.check(!off.pipeShown && !off.shiftMarkShown && !off.shiftOn, 'free driving: the pipe and the mark put away', J({ pipe: off.pipeShown, mark: off.shiftMarkShown }));
}

export async function trench(page, r) {
  await rules(page, r);
  await cohesion(page, r);
  await drill(page, r);
}
