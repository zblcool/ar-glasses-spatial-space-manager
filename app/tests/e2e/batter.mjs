// Trimming the batter and shutting down (block E12, slope.ts and the shift's last two stages), and the shift's
// report: the bank of fill east of the bays, left proud of its batter by the dozer, trimmed to grade on the
// guidance (its design from the hub at its toe), read as a grade checker reads a batter (on grade, left high,
// over-cut), the trimmings taken from its toe; then parked on the mark, the bucket down, the lever up, idled to
// cool and the key turned. First the scoring fed by hand, then the drill in the cab, the engine's key (⇧Enter, a
// pad's Start held), then the report on the instructor's console.
import { frames, pastSetup, press, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);

/** The two stages fed frames by hand; the report; the long shift's card. */
async function rules(page, r) {
  const o = await page.evaluate(async () => {
    const { ExShift, SHIFT, shiftReportCsv, shiftReportHtml } = await import('/src/scene/mine/shift.ts');
    const { Replay } = await import('/src/scene/mine/assessment.ts');
    // The bank: its toe at the origin, the batter rising +z at 50 %. Along = z, across = -x.
    const D = { kind: 'slope', bm: [0, 0, 0], dir: [0, 1], depth: 0, slope: 50 };
    const ground = (top, toe = 0, firm = top) => ({
      made: () => 0,
      surface: (x, z) => top(z, -x),
      firm: (x, z) => firm(z, -x),
      account: () => ({ loose: toe, compacted: 0 }),
    });
    const proud = ground((a) => 0.5 * Math.max(0, a) + 0.4 * Math.min(1, Math.max(0, a)));
    const trimmed = (toe) => ground((a) => 0.5 * Math.max(0, a), toe);
    const L0 = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
    const frame = (x) => ({
      t: 0, dt: 0.1, walk: { active: false, finished: true, count: 8, of: 8, score: 100, found: 1, faults: 1, falseAlarms: 0 }, onFoot: false, belt: true, engine: 'running', locked: false, oilT: 40,
      lever: { ...L0 }, joints: { swing: 0, boom: 0, stick: 0, bucket: 0 }, x: 0, z: -4, yaw: Math.PI, pitch: 0, roll: 0, v: 0, track: 0, hi: false, cabForward: true, teethUp: 0.5, hit: false, horn: false, pad: false,
      teeth: [0, 0.2, 0], grade: { hub: false, slope: false, moved: false }, pours: [], fell: 0, design: null, ground: proud, slope: D,
      load: { passes: [], sent: [], knocks: 0, spilled: 0, overCab: '', floor: 0, bays: 0, waiting: false, total: 0, target: 38, scalePasses: 0, pending: false, tared: false },
      ...x,
    });
    const make = () => {
      const sh = new ExShift({ x: 0, z: -31.5, yaw: Math.PI });
      const said = [];
      sh.onSay = (s) => said.push(s);
      let t = 0;
      const run = (secs, x, step = 0.1) => {
        for (let k = 0; k < Math.round(secs / step); k++) {
          t += step;
          sh.update(frame({ t, dt: step, ...(typeof x === 'function' ? x(t) : x) }));
        }
      };
      return { sh, said, run };
    };
    const out = {};
    // A clean drill: the batter, then the shutdown.
    {
      const { sh, said, run } = make();
      sh.start(0, ['slope', 'shutdown']);
      const h = [];
      run(1, { z: -10, track: 0.5 });
      h.push(sh.card().lines.at(-1).text);
      run(1, {});
      h.push(sh.card().lines.at(-1).text);
      const on = { grade: { hub: false, slope: true, moved: false } };
      run(1, on);
      h.push(sh.card().lines.at(-1).text);
      out.proudChecks = sh.stage.checks.map((c) => `${c.id}:${c.done}${c.note ? `:${c.note}` : ''}`);
      run(1, { ...on, ground: trimmed(0.6) });
      h.push(sh.card().lines.at(-1).text);
      out.toeChecks = sh.stage.checks.map((c) => `${c.id}:${c.done}${c.note ? `:${c.note}` : ''}`);
      run(1, { ...on, ground: trimmed(0) });
      h.push(sh.card().lines.at(-1).text);
      run(2.5, { ...on, ground: trimmed(0), teeth: [0, 3, -2] });
      out.a = { stage: sh.stage?.id, score: sh.stages[0].score, marks: sh.stages[0].deductions, said: said.at(-1) };
      // Park and shut down: 10 m out, the bucket up; the horn, there, the bucket down, the lever up, idled, the key.
      const P = SHIFT.park;
      const base = { x: P.x - 10, z: P.z + 2, teethUp: 1.5 };
      run(0.5, base);
      h.push(sh.card().lines.at(-1).text);
      run(0.2, { ...base, horn: true });
      run(0.3, base);
      h.push(sh.card().lines.at(-1).text);
      // (Carried low on the way: travelling with it up is a safety rule's, exrules.ts.)
      run(5, (tt) => ({ ...base, x: P.x - 10 + Math.min(10, (tt - 6) * 2.5), z: P.z, track: 1, teethUp: 0.5 }));
      const there = { x: P.x, z: P.z, teethUp: 1.5 };
      run(0.5, there);
      h.push(sh.card().lines.at(-1).text);
      run(0.5, { ...there, teethUp: 0.1 });
      h.push(sh.card().lines.at(-1).text);
      run(0.5, { ...there, teethUp: 0.1, locked: true });
      h.push(sh.card().lines.at(-1).text);
      run(31, { ...there, teethUp: 0.1, locked: true });
      h.push(sh.card().lines.at(-1).text);
      out.shutChecks = sh.stage.checks.map((c) => `${c.id}:${c.done}`);
      run(2.5, { ...there, teethUp: 0.1, locked: true, engine: 'off' });
      out.c = { active: sh.active, finished: sh.finished, scores: sh.stages.map((s) => s.score), marks: sh.stages[1].deductions, said: said.at(-1), title: sh.card().title, lines: sh.card().lines.map((l) => l.text) };
      out.hints = h;
      const rep = sh.report();
      out.report = { name: rep.name, score: rep.score, stages: rep.stages.map((s) => `${s.id}:${s.score}:${s.marks.length}`), secs: rep.secs, at: rep.at, snap: !!sh.snapshot(0).report };
    }
    // Everything wrong: no design from the hub, cut under at the toe, left high at the top, slow; then moved off without the
    // horn, shut down 10 m off the mark with the bucket up and the lever down, after 12 s at idle.
    {
      const { sh, said, run } = make();
      sh.start(0, ['slope', 'shutdown']);
      const bad = ground(
        (a) => 0.5 * a + (a < 1.5 ? -0.2 : a > 4.5 ? 0.15 : 0),
        0,
        (a) => 0.5 * a + (a < 1.5 ? -0.2 : a > 4.5 ? 0.15 : 0),
      );
      run(700, { ground: bad, teeth: [0, -0.15, 0.5] }, 0.5);
      out.badMid = sh.stage.checks.map((c) => `${c.id}:${c.done}${c.note ? `:${c.note}` : ''}`);
      out.badHint = sh.card().lines.at(-1).text;
      run(2.5, { ground: bad, teeth: [0, 3, -2] });
      out.b = { stage: sh.stage?.id, score: sh.stages[0].score, marks: sh.stages[0].deductions };
      const P = SHIFT.park;
      run(4, (tt) => ({ x: P.x - 20 + Math.min(10, (tt - 702.5) * 2.5), z: P.z, track: 1, teethUp: 0.5 }));
      run(12.1, { x: P.x - 10, z: P.z, teethUp: 1.2 });
      run(2.5, { x: P.x - 10, z: P.z, teethUp: 1.2, engine: 'off' });
      out.d = { finished: sh.finished, score: sh.stages[1].score, marks: sh.stages[1].deductions, total: sh.score, said: said.at(-1) };
      const rep = sh.report();
      const csv = shiftReportCsv(rep);
      const html = shiftReportHtml(rep, 'A. Trainee');
      out.csv = csv.trim().split('\n');
      // Its record (the replay's): the tape, the stages' starts and ends, each point off when and where it was taken.
      const rec = sh.record('A. Trainee', ['night']);
      const tr = rec.track;
      out.rec = {
        kind: rec.kind, operator: rec.operator, conditions: rec.conditions.join(','), score: rec.score, passed: rec.passed, duration: rec.duration, secs: Math.round(rep.secs * 100) / 100,
        n: tr.length, flag: tr[0][14], firstT: tr[0][0], lastT: tr.at(-1)[0], len: [...new Set(tr.map((x) => x.length))].join(','), rising: tr.every((x, i) => !i || x[0] > tr[i - 1][0]),
        t2: Math.round(sh.stages[1].startT * 100) / 100, end: Math.round(sh.endT * 100) / 100,
        events: rec.events.map((e) => `${e.t}|${e.severity}|${e.text}`), sorted: rec.events.every((e, i) => !i || e.t >= rec.events[i - 1].t),
        check: rec.checklist.map((c) => `${c.item}:${c.done}`).join('|'), summary: rec.summary,
      };
      const R = new Replay(rec);
      out.rmarks = R.marks().map((m) => m.kind);
      R.seek(0);
      const j = R.jump(1);
      out.jump = { mark: j && `${j.kind}|${j.text}|${j.t}`, t: Math.round(R.t * 100) / 100 };
      out.html = { title: /<title>Excavator drill · A\. Trainee<\/title>/.test(html), head: /<h1>Excavator drill: \d+\/100 · not passed<\/h1>/.test(html) && !/Failed:/.test(html), rows: (html.match(/<tr><td>/g) ?? []).length, mark: html.includes('−15 Trimmed without the batter&#x27;s') || html.includes("−15 Trimmed without the batter's design from its hub (X)") };
    }
    // A replay between two samples: the swing the short way round (through half a turn), the bucket's load, its soil as it was.
    {
      const rec = { version: 1, app: 'Viture Open Walker · Dozer Cab', kind: 'shift', operator: 'x', started: '', duration: 1, score: 0, passed: false, checklist: [], events: [], summary: {}, conditions: [], track: [
        [0, 0, 0, 0, 0, 0, 0, 0.1, 0.2, 0.3, 0, 900, 0, 0, 2, 3.1, 0, 2],
        [1, 2, 0, 4, 0, 0, 0, 0.3, 0.4, 0.5, 1, 1100, 0, 0, 2, -3.1, 1.2, 2],
      ] };
      const R = new Replay(rec);
      R.seek(0.5);
      const q = R.step(0, []);
      out.interp = { x: q[1], z: q[3], boom: q[7], bucket: q[9], rpm: q[11], swing: q[15], fill: q[16], soil: q[17], m: q[14] };
    }
    // A whole shift's card, done: nine stages three to a line, then where the report is.
    {
      const sh = new ExShift({ x: 0, z: -31.5, yaw: Math.PI });
      sh.start(0);
      const sc = [100, 95, 90, 88, 72, 81, 94, 60, 100];
      sh.stages.forEach((s, i) => {
        s.startT = i * 600;
        s.endT = (i + 1) * 600;
        s.score = sc[i];
      });
      sh.active = false;
      sh.endT = 5400;
      out.long = { title: sh.card().title, lines: sh.card().lines.map((l) => `${l.text}|${l.colour}`), n: sh.stages.length, ids: sh.stages.map((s) => s.id).join(',') };
    }
    return out;
  });
  const H = o.hints;
  r.check(
    /^To the bank: 6\.0 m to its set-up mark, on its middle line, facing it$/.test(H[0]) &&
      H[1] === "The teeth on the batter's hub (the blue top at its toe), then X" &&
      /^Trim it: 9\d% still high, \d+\.\d m³ · draw the bucket up the face on the light bar$/.test(H[2]) &&
      H[3] === 'The trimmings at its toe: 0.6 m³ · bucket them away, clear of it' &&
      H[4] === 'Trimmed: lift the bucket clear' &&
      o.proudChecks[0] === 'line:true' && o.proudChecks[1] === 'bm:true' && /^grade:false:\d+% trimmed · \d+\.\d m³ to go$/.test(o.proudChecks[2]) &&
      o.toeChecks[2] === 'grade:true:100% trimmed' && o.toeChecks[3] === 'toe:false:0.6 m³ at it',
    'the batter, stage by stage on the card: to the bank, its design from the hub, trim it (how much is left), the trimmings at its toe, lift clear',
    J({ H: H.slice(0, 5), proud: o.proudChecks, toe: o.toeChecks }),
  );
  r.check(
    o.a.stage === 'shutdown' && o.a.score === 100 && !o.a.marks.length && /^✓ Trim the batter: 100\/100 · stage 2 of 2, park and shut down: a blast of the horn/.test(o.a.said),
    'trimmed on its design, the toe clear, the bucket lifted: 100, and on to the shutdown',
    J(o.a),
  );
  r.check(
    /^A blast of the horn \(Space\), then travel \(R\) to the parking mark: 10 m$/.test(H[5]) && H[6] === 'Travel (R) to the parking mark: 10 m' && H[7] === 'Lower the bucket to the ground (the boom down)' && H[8] === 'The safety lock lever up (Q)' && /^Hands off the levers: idling to cool it · \d+ of 30 s$/.test(H[9]) && H[10] === 'The engine off: ⇧Enter' && o.shutChecks.join(',') === 'park:true,bucket:true,lock:true,cool:true,off:false',
    'the shutdown on the card: the horn, travel to the mark, the bucket down, the lever up, idle 30 s with the levers still, the key',
    J({ H: H.slice(5), checks: o.shutChecks }),
  );
  r.check(
    !o.c.active && o.c.finished && o.c.scores.join(',') === '100,100' && !o.c.marks.length && /· Drill done: trim the batter 100 · park and shut down 100 · overall 100\/100 · the report on the instructor's console$/.test(o.c.said) && o.c.title === 'DRILL DONE · 100/100' && o.c.lines.join('|') === 'Trim the batter: 100/100|Park and shut down: 100/100',
    "all done right: 100; said, with where the report is; the card lists the two",
    J(o.c),
  );
  r.check(
    o.report.name === 'Drill' && o.report.score === 100 && o.report.stages.join(',') === 'slope:100:0,shutdown:100:0' && o.report.secs > 40 && /^\d{4}-\d\d-\d\dT/.test(o.report.at) && o.report.snap,
    "the report: each stage's score, its time, its points off; in the console's snapshot",
    J(o.report),
  );
  const bm = Object.fromEntries(o.b.marks.map((m) => [m.text, m.pts]));
  r.check(
    o.badMid.join('|').startsWith('line:true|bm:false|grade:true:90% trimmed · 36 under|toe:true') &&
      o.badHint === "The teeth on the batter's hub (the blue top at its toe), then X" &&
      o.b.stage === 'shutdown' &&
      bm["Trimmed without the batter's design from its hub (X)"] === 15 &&
      bm['Cut under the batter: 36 of 120 readings more than 10 cm under (worst 20 cm)'] === 12 &&
      bm['Left high: 12 of 120 readings (worst 15 cm)'] === 3 &&
      o.b.marks.some((m) => /^Took 11:4\d \(par 10:00\)$/.test(m.text) && m.pts === 3) &&
      o.b.marks.length === 4 &&
      o.b.score === 67,
    'a batter done badly, each point off: no design from the hub (−15), cut under at its toe (36 of 120 readings, −12), left high at its top (−3), slow (−3): 67',
    J({ mid: o.badMid, hint: o.badHint, b: o.b }),
  );
  const dm = Object.fromEntries(o.d.marks.map((m) => [m.text, m.pts]));
  r.check(
    o.d.finished && dm['Moved off without a blast of the horn'] === 5 && dm['Shut down 10.0 m from the parking mark'] === 10 && dm['Shut down with the bucket 1.2 m up: lower it to the ground first'] === 10 && dm['Shut down with the safety lock lever down'] === 10 && dm['Stopped after 12 s at idle (30 s to cool it)'] === 9 && o.d.marks.length === 5 && o.d.score === 56 && o.d.total === 62,
    'a shutdown done badly: moved off without the horn (−5), 10 m off the mark (−10), the bucket up (−10), the lever down (−10), 12 s of the 30 at idle (−9): 56; the drill 62',
    J(o.d),
  );
  r.check(
    o.csv[0] === 'stage,score,time (s),points off,what' && o.csv.length === 13 && o.csv[1].startsWith('"Trim the batter",67,') && o.csv.includes('"Trim the batter",,,15,"Trimmed without the batter\'s design from its hub (X)"') && /^"Drill \(\d{4}-.+\)",62,\d+,,"not passed"$/.test(o.csv.at(-1)) && o.html.title && o.html.head && o.html.rows === 2 && o.html.mark,
    'the report as a spreadsheet (a row a stage and a row a point off, the whole last, not passed: a stage under 70) and as a page (who, the score and the result, a row a stage)',
    J({ csv: o.csv, html: o.html }),
  );
  {
    const R = o.rec;
    const ev = new Set(R.events);
    const t2 = R.t2;
    const horn = R.events.find((e) => /\|moderate\|−5 Shutdown: moved off without a blast of the horn$/.test(e));
    const hornT = horn ? Number(horn.split('|')[0]) : NaN;
    const want = [
      '0.5|info|Stage 1/2: Trim the batter',
      `${t2}|info|✓ Trim the batter: 67/100`,
      `${t2}|info|Stage 2/2: Park and shut down`,
      `${t2}|major|−15 Batter: trimmed without the batter's design from its hub (X)`,
      `${t2}|moderate|−12 Batter: cut under the batter: 36 of 120 readings more than 10 cm under (worst 20 cm)`,
      `${t2}|minor|−3 Batter: left high: 12 of 120 readings (worst 15 cm)`,
      `${R.end}|info|✓ Park and shut down: 56/100`,
      `${R.end}|moderate|−10 Shutdown: shut down 10.0 m from the parking mark`,
      `${R.end}|moderate|−10 Shutdown: shut down with the safety lock lever down`,
      `${R.end}|moderate|−9 Shutdown: stopped after 12 s at idle (30 s to cool it)`,
    ];
    const missing = want.filter((w) => !ev.has(w));
    r.check(
      R.kind === 'shift' && R.operator === 'A. Trainee' && R.conditions === 'night' && R.score === 62 && !R.passed && R.duration === R.secs &&
        R.flag === 2 && R.firstT === 0.5 && R.lastT === R.duration && R.len === '18' && R.rising && R.n > 1400 &&
        R.sorted && !missing.length && hornT > t2 && hornT <= t2 + 0.6 && R.events.length === 13 &&
        R.check === 'Trim the batter: 67/100:false|Park and shut down: 56/100:false' && R.summary.machine === 'excavator' && R.summary.drill === 'Excavator drill' && R.summary.slope === 67 && R.summary.shutdown === 56,
      "the drill's record for its replay: the excavator's tape (10 a second, its joints, from the start to the key), the stages' starts and ends, each point off when it was taken (the stage's own figures at its end) as a deduction of its size; failed (a stage under 70)",
      J({ R: { ...R, events: R.events.length }, missing, horn, t2 }),
    );
    const marks = o.rmarks;
    r.check(
      marks.length === 11 && marks.filter((k) => k === 'stage').length === 2 && marks[0] === 'stage' && o.jump.mark === `stage|Stage 2/2: Park and shut down|${t2}` && Math.abs(o.jump.t - (t2 - 3)) < 0.01,
      "the replay's timeline: the stages' starts with the points off (not the stages' ends); ↓ from the start jumps to the second stage, 3 s before it",
      J({ marks, jump: o.jump, t2 }),
    );
    const q = o.interp;
    r.check(
      q.m === 2 && Math.abs(q.x - 1) < 1e-9 && Math.abs(q.z - 2) < 1e-9 && Math.abs(q.boom - 0.2) < 1e-9 && Math.abs(q.bucket - 0.4) < 1e-9 && q.rpm === 1000 && Math.abs(Math.abs(q.swing) - 3.1416) < 0.001 && Math.abs(q.fill - 0.6) < 1e-9 && q.soil === 2,
      "between two of the excavator's samples: where it was, its joints, the swing the short way round (through half a turn, not back round), the bucket's load; its soil as it was",
      J(q),
    );
  }
  const L = o.long.lines;
  r.check(
    o.long.n === 9 && o.long.ids === 'walk,start,travel,setup,load,trench,backfill,slope,shutdown' && o.long.title === 'SHIFT DONE · 87/100' && L.length === 4 && L[0] === 'Walk-around 100 · Start 95 · Travel 90|#41f08a' && L[1] === 'Set-up 88 · Loading 72 · Trench 81|#41f08a' && L[2] === 'Backfill 94 · Batter 60 · Shutdown 100|#ffb21a' && L[3] === "90:00 in all · the full report on the instructor's console (P)|#41f0ff",
    "a whole shift's nine stages done: the card lists their scores three to a line, how long it took and where the report is",
    J(o.long),
  );
}

/** The batter drill in the cab: set up, the design from the hub, trimmed (by hand here), the toe cleared; parked, the bucket down, the lever up, idled, the key. */
async function drill(page, r) {
  await page.evaluate(() => window.__vow.mine.pickMenu('batter'));
  await frames(page, 3);
  const s0 = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const mk = m.scene.getObjectByName('shift-stand').position;
    const sv = m.slopeSurvey();
    return { s: { ...m.state(), locked: d.hyd.locked }, at: [d.x, d.z], mark: [mk.x, mk.z], card: m.card(m.t), toast: (window.__toasts ?? []).filter((t) => /^Drill · stage 1 of 2/.test(t)).slice(-1)[0], row: m.menuItems().find((i) => i.id === 'batter'), sv: { n: sv.n, high: sv.high, low: sv.low, trimmed: sv.trimmed, left: +sv.left.toFixed(1), toe: sv.toe } };
  });
  r.check(
    s0.s.shiftOn && s0.s.shiftPlan === 'batter' && s0.s.shiftStage === 'slope' && s0.s.engine === 'running' && !s0.s.locked && Math.abs(s0.at[0] - 28) < 0.05 && Math.abs(s0.at[1] - -37) < 0.05 && s0.s.shiftMarkShown && Math.abs(s0.mark[0] - 28) < 0.01 && Math.abs(s0.mark[1] - -33) < 0.01 && s0.s.slopeDesignShown && s0.card.title === 'DRILL 1/2 · TRIM THE BATTER' && /trim the batter: over to the bank east of the bays/.test(s0.toast ?? '') && s0.row.label === 'End the batter drill' && s0.row.value === 'Stage 1/2' && s0.sv.n === 120 && s0.sv.high >= 108 && !s0.sv.low && s0.sv.left > 5 && s0.sv.toe < 0.05,
    'T, "Excavator · trim a batter, then shut down": the bank as the dozer left it (proud of its batter all over), its stakes; warm and running 4 m behind its set-up mark; the mark out; the card, the menu row',
    J(s0),
  );
  // Up to the mark (stopped a little short: the bucket reaches the ground past 4.1 m), the teeth beside the hub, X.
  await press(page, 'r');
  const set = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const cam = window.__vow.camera;
    for (let k = 0; k < 200 && d.z < -33.45; k++) {
      m.input.override = { throttle: Math.min(1, (-33.4 - d.z) * 0.8 + 0.15), steer: 0 };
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
    const B = mine.face.slope;
    d.swing = 0;
    d.bucket = 0.9;
    const want = [B.bm[0] + 0.3, B.bm[2] - 0.02];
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
    return { checks: m.snapshot().shift.checks, set: m.state().gradeSet, kind: m.grade.target?.kind, hint: m.snapshot().shift.hint, shown: m.state().slopeDesignShown, toast: (window.__toasts ?? []).filter((t) => /design taken from its hub/.test(t)).slice(-1)[0] };
  });
  r.check(
    set.line.done && !set.markShown && Math.abs(set.at[0] - 28) < 0.3 && Math.abs(set.at[1] - -33.4) < 0.3 && bm.set && bm.kind === 'slope' && bm.checks[1].done && !bm.shown && /^The batter's design taken from its hub: a slope \+50\.0 % away from the machine, 0\.00 m below the benchmark at it$/.test(bm.toast ?? '') && /^Trim it: \d+% still high/.test(bm.hint),
    `set up facing the bank (${set.at.join(', ')}), the mark put away; the teeth by the hub at its toe, X: its batter's design in the guidance (+50 %), its stakes put away`,
    J({ set, bm }),
  );
  // Trimmed (laid out by hand: the digging itself has its own tests), its trimmings left at the toe; then the toe
  // cleared and the bucket lifted clear.
  const trim = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const g = mine.ground;
    const cam = window.__vow.camera;
    const B = mine.face.slope;
    g.sculpt(B.bm[0] - 4, B.bm[2] - 0.2, B.bm[0] + 4, B.bm[2] + 5.4, (x, z) => {
      const a = z - B.bm[2];
      if (a < 0 || a > 5.2 || Math.abs(x - B.bm[0]) > 3.6) return null;
      return { firm: B.bm[1] + 0.5 * a, loose: 0 };
    });
    g.sculpt(B.bm[0] - 1, B.bm[2] - 1.8, B.bm[0] + 1, B.bm[2] - 0.6, () => ({ firm: B.bm[1], loose: 0.25 }));
    mine.simulate(cam, 0.8);
    const at = { hint: mine.snapshot().shift.hint, checks: mine.snapshot().shift.checks.map((c) => `${c.id}:${c.done}${c.note ? `:${c.note}` : ''}`), stage: mine.state().shiftStage };
    g.sculpt(B.bm[0] - 1.2, B.bm[2] - 2, B.bm[0] + 1.2, B.bm[2] - 0.4, () => ({ firm: B.bm[1], loose: 0 }));
    const d = mine.digger;
    d.boom = 0.5;
    d.stick = 0.2;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    mine.simulate(cam, 0.6);
    const clear = { hint: mine.snapshot().shift.hint, stage: mine.state().shiftStage };
    for (let k = 0; k < 10 && mine.state().shiftStage === 'slope'; k++) mine.simulate(cam, 0.5);
    const mk = mine.scene.getObjectByName('shift-stand').position;
    return { at, clear, stage: mine.state().shiftStage, scores: mine.state().shiftScores, said: (window.__toasts ?? []).filter((t) => /^✓ Trim the batter/.test(t)).slice(-1)[0], mark: [mk.x, mk.z], markShown: mine.state().shiftMarkShown, hint: mine.snapshot().shift.hint };
  });
  r.check(
    trim.at.stage === 'slope' && /^The trimmings at its toe: \d+\.\d m³ · bucket them away, clear of it$/.test(trim.at.hint) && trim.at.checks[2] === 'grade:true:100% trimmed' && /^toe:false:\d+\.\d m³ at it$/.test(trim.at.checks[3]) && trim.clear.hint === 'Trimmed: lift the bucket clear' && trim.stage === 'shutdown' && trim.scores.startsWith('100,') && /^✓ Trim the batter: 100\/100 · stage 2 of 2, park and shut down/.test(trim.said ?? '') && trim.markShown && Math.abs(trim.mark[0] - 40) < 0.01 && Math.abs(trim.mark[1] - -35) < 0.01 && /^A blast of the horn \(Space\), then travel \(R\) to the parking mark: \d+ m$/.test(trim.hint),
    'trimmed to its batter, the trimmings at its toe (the card says so); the toe cleared, the bucket lifted: 100, on to park and shut down, the mark out at the parking place',
    J(trim),
  );
  // The horn; on the mark (put there); the bucket down; the lever up; idled; the key.
  await press(page, 'Space');
  const park = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const m = mine.ex30;
    const cam = window.__vow.camera;
    mine.simulate(cam, 0.3);
    d.place(40, -35, Math.PI / 2, mine.world);
    mine.simulate(cam, 0.5);
    const a = { hint: mine.snapshot().shift.hint, park: mine.snapshot().shift.checks[0] };
    // The bucket down: the boom lowered until the teeth rest on the ground.
    const T = () => m.toothTip();
    d.stick = 0.3;
    d.bucket = 0.6;
    let lo = -1.05;
    let hi = 0.8;
    for (let i = 0; i < 40; i++) {
      d.boom = (lo + hi) / 2;
      d.pose(m);
      const p = T();
      if (p.y > mine.ground.height(p.x, p.z) + 0.05) hi = d.boom;
      else lo = d.boom;
    }
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    mine.simulate(cam, 0.5);
    return { a, b: { hint: mine.snapshot().shift.hint, checks: mine.snapshot().shift.checks.map((c) => `${c.id}:${c.done}`) } };
  });
  await press(page, 'q');
  const idle = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    mine.simulate(cam, 0.3);
    const lock = { hint: mine.snapshot().shift.hint, locked: mine.digger.hyd.locked };
    for (let k = 0; k < 64; k++) mine.simulate(cam, 0.5);
    return { lock, hint: mine.snapshot().shift.hint, checks: mine.snapshot().shift.checks.map((c) => `${c.id}:${c.done}`) };
  });
  r.check(
    park.a.park.done && park.a.hint === 'Lower the bucket to the ground (the boom down)' && park.b.checks.slice(0, 2).join(',') === 'park:true,bucket:true' && park.b.hint === 'The safety lock lever up (Q)' && idle.lock.locked && /^Hands off the levers: idling to cool it · \d+ of 30 s$/.test(idle.lock.hint) && idle.hint === 'The engine off: ⇧Enter' && idle.checks.join(',') === 'park:true,bucket:true,lock:true,cool:true,off:false',
    'the horn, on the parking mark, the bucket lowered to the ground, Q: the lever up; idled 30 s: the card says to turn the key',
    J({ park, idle }),
  );
  await press(page, 'Shift+Enter');
  const off = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    mine.simulate(cam, 0.3);
    const now = { engine: mine.digger.engine, toast: (window.__toasts ?? []).slice(-1)[0] };
    for (let k = 0; k < 6; k++) mine.simulate(cam, 0.5);
    const sn = mine.snapshot().shift;
    return { now, s: mine.state(), card: mine.card(mine.t), report: mine.shiftReport, snap: !!sn.report, said: (window.__toasts ?? []).filter((t) => /Drill done/.test(t)).slice(-1)[0], row: mine.menuItems().find((i) => i.id === 'batter') };
  });
  r.check(
    off.now.engine === 'off' && off.now.toast === 'Engine off · Enter starts it again' && !off.s.shiftOn && off.s.shiftDone && off.s.shiftScores === '100,100' && off.card.title === 'DRILL DONE · 100/100' && /· Drill done: trim the batter 100 · park and shut down 100 · overall 100\/100 · the report on the instructor's console$/.test(off.said ?? '') && off.report?.stages.length === 2 && off.report.score === 100 && off.snap && off.row.label === 'Excavator · trim a batter, then shut down',
    '⇧Enter: the key off ("Engine off"); 2 s on the drill is done, 100; its report kept for the console',
    J({ now: off.now, scores: off.s.shiftScores, card: off.card.title, said: off.said, report: off.report && { score: off.report.score, n: off.report.stages.length }, row: off.row }),
  );
  // The key again: off already (it says so); Enter starts it (the lever up); a pad's Start held turns it off.
  await press(page, 'Shift+Enter');
  const again = await page.evaluate(() => (window.__toasts ?? []).slice(-1)[0]);
  await press(page, 'Enter');
  const started = await page.evaluate(() => {
    const mine = window.__vow.mine;
    for (let k = 0; k < 8; k++) mine.simulate(window.__vow.camera, 0.5);
    return mine.digger.engine;
  });
  await press(page, 'Escape');
  await page.evaluate(() => {
    window.__padOn = true;
    window.__pad.buttons[9].pressed = true;
  });
  await page.waitForTimeout(1700);
  await frames(page, 10);
  await page.evaluate(() => {
    window.__pad.buttons[9].pressed = false;
  });
  await frames(page, 3);
  const padOff = await page.evaluate(() => ({ engine: window.__vow.mine.digger.engine, toasts: (window.__toasts ?? []).slice(-3), driving: window.__vow.mine.input.driving }));
  await page.evaluate(() => {
    window.__padOn = false;
  });
  r.check(
    again === 'The engine is off · Enter starts it (the safety lock lever up)' && started === 'running' && padOff.engine === 'off' && !padOff.driving && padOff.toasts.includes('Engine off · Start starts it again'),
    "the key again with the engine off: it says so; Enter starts it; a pad's Start held 1.5 s turns it off (parked)",
    J({ again, started, padOff }),
  );
}

/** The drill just done, replayed in the cab (⇧G): the excavator as it was at each moment, a jump to the next stage, back as it was. */
async function replayLive(page, r) {
  const before = await page.evaluate(() => {
    const m = window.__vow.mine;
    const d = m.digger;
    const rec = m.shiftRecord;
    return {
      pose: [d.x, d.z, d.yaw, d.swing, d.boom, d.stick, d.bucket],
      rec: rec && { kind: rec.kind, score: rec.score, passed: rec.passed, flag: rec.track[0][14], n: rec.track.length, stages: rec.events.filter((e) => e.rule === 'stage').map((e) => e.text) },
      has: m.snapshot().hasRecord,
    };
  });
  await press(page, 'Shift+G');
  const on = await page.evaluate(() => {
    const m = window.__vow.mine;
    const cam = window.__vow.camera;
    m.simulate(cam, 0.1);
    const toast = (window.__toasts ?? []).filter((t) => /^Replaying /.test(t)).slice(-1)[0];
    m.replayCtl({ play: false });
    // A moment in the trim, on a sample: the excavator where the tape has it.
    const tr = m.shiftRecord.track;
    const s = tr[Math.floor(tr.length / 3)];
    m.replayCtl({ seek: s[0] });
    m.simulate(cam, 0.05);
    const d = m.digger;
    const err = Math.max(...[d.x - s[1], d.z - s[3], d.yaw - s[4], d.swing - s[15], d.boom - s[7], d.stick - s[8], d.bucket - s[9]].map(Math.abs));
    const view = m.replayView();
    m.replayCtl({ seek: 0 });
    m.replayCtl({ jump: 1 });
    const next = (window.__toasts ?? []).slice(-1)[0];
    return { toast, next, machine: m.machine, mode: m.view.mode, err, gaze: m.gaze.visible, marks: view.marks.map((k) => k.kind).join(','), t: m.replay.t, duration: view.duration };
  });
  await press(page, 'Shift+G');
  const off = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.simulate(window.__vow.camera, 0.1);
    const d = m.digger;
    return { replay: !!m.replay, pose: [d.x, d.z, d.yaw, d.swing, d.boom, d.stick, d.bucket], toast: (window.__toasts ?? []).slice(-1)[0], machine: m.machine };
  });
  const back = Math.max(...off.pose.map((v, i) => Math.abs(v - before.pose[i])));
  r.check(
    before.rec?.kind === 'shift' && before.rec.score === 100 && before.rec.passed && before.rec.flag === 2 && before.rec.n > 100 && before.rec.stages.join('|') === 'Stage 1/2: Trim the batter|Stage 2/2: Park and shut down' && before.has &&
      /^Replaying Operator's excavator drill \(\d+:\d\d\) at 2× · Space pause · ← → 5 s · ↑ ↓ marks \(the stages too\) · R speed · U free camera · ⇧G stop$/.test(on.toast ?? '') &&
      on.machine === 'excavator' && on.mode === 'chase' && on.err < 1e-3 && on.gaze && on.marks === 'stage,stage',
    "⇧G in the excavator, the drill done: its replay (the drill's record, kept and saved); paused on a moment, the excavator where it was, its joints as they were, the operator's gaze; the two stages on the timeline",
    J({ before: before.rec, has: before.has, on }),
  );
  r.check(
    /^Next: \d+:\d\d stage · Stage 2\/2: Park and shut down$/.test(on.next ?? '') && !off.replay && off.toast === 'Replay stopped: back to the machine as you left it' && back < 1e-6 && off.machine === 'excavator',
    '↓ jumps to the next stage; ⇧G stops it: the excavator back as it was left',
    J({ next: on.next, off, back }),
  );
  // A drill on: its replay waits until it is done.
  await page.evaluate(() => window.__vow.mine.pickMenu('batter'));
  await frames(page, 3);
  await press(page, 'Shift+G');
  const busy = await page.evaluate(() => ({ replay: !!window.__vow.mine.replay, toast: (window.__toasts ?? []).slice(-1)[0], on: window.__vow.mine.shift.active }));
  r.check(busy.on && !busy.replay && busy.toast === 'The drill is still on: end it first (T, the menu) to replay one', 'a drill on: ⇧G says to end it first, nothing replays', J(busy));
}

/** The report on the instructor's console: each stage's time beside its score, and Save report. */
async function consoleReport(page, r) {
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
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1100 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('#shsave', { timeout: 120000 });
    const before = await con.evaluate(() => document.querySelector('#shsave').disabled);
    // The batter drill, its two stages finished (their figures set by hand: the drill itself is tested in the cab).
    await cabPage.evaluate(() => {
      const m = window.__vow.mine;
      m.pickMenu('batter');
      m.simulate(window.__vow.camera, 0.2);
      const sh = m.shift;
      // (On a clock past the stages' start: a stage ending before 0 would read as not done.)
      const t = Math.max(m.t, 1000);
      sh.stages.forEach((s, i) => {
        s.startT = t - 400 + i * 250;
        s.endT = t - 150 + i * 150;
        s.score = [88, 94][i];
      });
      sh.startT = t - 400;
      sh.endT = t;
      sh.active = false;
      sh.at = new Date().toISOString();
      m.shiftReport = sh.report();
      m.shiftRecord = sh.record('Operator');
    });
    await con.waitForFunction(() => /^done · 91\/100/.test(document.querySelector('#shsub').textContent) && !document.querySelector('#shsave').disabled, null, { timeout: 60000 }).catch(() => {});
    const done = await con.evaluate(() => ({ sub: document.querySelector('#shsub').textContent, stages: [...document.querySelectorAll('#shstages li')].map((l) => l.textContent), save: document.querySelector('#shsave').disabled }));
    await con.click('#shsave');
    await con.waitForFunction(() => /^Report saved: /.test(document.querySelector('#shsaved').textContent), null, { timeout: 30000 }).catch(() => {});
    const saved = await con.evaluate(() => document.querySelector('#shsaved').textContent);
    // Its replay from the console: played in the cab, the review card with the stage on its timeline; again, stopped.
    const rb = await con.evaluate(() => ({ disabled: document.querySelector('#shreplay').disabled, text: document.querySelector('#shreplay').textContent }));
    await con.click('#shreplay');
    await con.waitForFunction(() => !document.querySelector('#aar').hidden && document.querySelectorAll('#tlmarks .tlmark.stage').length >= 1, null, { timeout: 30000 }).catch(() => {});
    const playing = await con.evaluate(() => ({ card: !document.querySelector('#aar').hidden, stages: document.querySelectorAll('#tlmarks .tlmark.stage').length, text: document.querySelector('#shreplay').textContent }));
    const cab = await cabPage.evaluate(() => ({ replay: !!window.__vow.mine.replay, machine: window.__vow.mine.machine }));
    await con.click('#shreplay');
    await cabPage.waitForFunction(() => !window.__vow.mine.replay, null, { timeout: 30000 }).catch(() => {});
    const stopped = await cabPage.evaluate(() => !window.__vow.mine.replay);
    r.check(
      !rb.disabled && rb.text === 'Replay' && playing.card && playing.stages === 1 && playing.text === 'Stop replay' && cab.replay && cab.machine === 'excavator' && stopped,
      "the console's Replay: the drill played back in the cab, its stage on the review card's timeline; again: stopped",
      J({ rb, playing, cab, stopped }),
    );
    r.check(
      before && /^done · 91\/100 in 6:40$/.test(done.sub) && done.stages.join('|') === '1. Trim the batter88 4:10|2. Park and shut down94 2:30' && !done.save && /^Report saved: .*-excavator-drill-Operator\.html/.test(saved),
      "the console: the drill done, each stage's score and time; Save report keeps the page and the spreadsheet with the training records",
      J({ before, done, saved }),
    );
  } finally {
    await ctx.close();
  }
}

export async function batter(page, r) {
  await rules(page, r);
  await drill(page, r);
  await replayLive(page, r);
  await consoleReport(page, r);
  await page.evaluate(() => window.__vow.mine.pickMenu('free'));
  await until(page, () => !window.__vow.mine.shift.active, 10000).catch(() => {});
}
