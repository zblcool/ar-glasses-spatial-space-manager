// The excavator's safety rules and its course (block E13, exrules.ts, trainees.ts): the rules fed by hand (each
// broken, held long enough, said again after a while, at most twice a stage, not in the stages that score it
// themselves); through a shift, a deduction from the stage it is in, on the timeline, a critical one failing it;
// the course in the trainee book (the quiz, the three drills, the assessed shift, the gates, the record); then
// in the cab (a person under the bucket in the batter drill, G for the assessed shift) and on the console.
import { pastSetup, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);

/** The rules on their own, and through a shift. */
async function rules(page, r) {
  const o = await page.evaluate(async () => {
    const { ExRules, EX_RULES, EX_POINTS } = await import('/src/scene/mine/exrules.ts');
    const { ExShift, shiftReportCsv, shiftReportHtml } = await import('/src/scene/mine/shift.ts');
    const S0 = { personTeeth: Infinity, personMachine: Infinity, reach: 6, swingRate: 0, over: false, tip: false, load: 0, rated: 0, radius: 0 };
    const F0 = { t: 0, x: 1, z: 2, engine: 'running', locked: false, belt: true, onFoot: false, track: 0, teethUp: 0.5, load: { overCab: '' }, tape: { fill: 0 } };
    // Frames every 0.1 s for `secs`, from `t0`, in a stage: the rules taken (rule:severity@t).
    const feed = (R, stage, t0, secs, f = {}, s = {}) => {
      const out = [];
      for (let k = 1; k <= Math.round(secs * 10); k++) {
        const t = +(t0 + k * 0.1).toFixed(2);
        for (const e of R.update({ ...F0, ...f, t, safety: { ...S0, ...s } }, stage)) out.push(`${e.rule}:${e.severity}@${t}`);
      }
      return out;
    };
    const out = { R: EX_RULES, P: EX_POINTS };
    let R = new ExRules();
    // The bucket over a person: at once, again 15 s on, then no more this stage; a new stage: again.
    out.person = feed(R, 'trench', 0, 40, {}, { personTeeth: 1.5 });
    R.stage();
    out.personNext = feed(R, 'backfill', 40, 1, {}, { personTeeth: 1.5 });
    out.personText = R.events[0].text;
    out.critical = R.critical;
    out.near = feed(new ExRules(), 'trench', 0, 3, {}, { personTeeth: 2.5 });
    // Swinging with a person in reach (6 m to the teeth and a metre); not swinging, or out of reach: nothing.
    out.swing = feed(new ExRules(), 'load', 0, 1, {}, { personMachine: 6.5, swingRate: 0.4 });
    out.swingStill = feed(new ExRules(), 'load', 0, 1, {}, { personMachine: 6.5, swingRate: 0 });
    out.swingFar = feed(new ExRules(), 'load', 0, 1, {}, { personMachine: 7.5, swingRate: 0.4 });
    // Over a truck's cab: the loading stage scores it itself.
    out.cab = feed(new ExRules(), 'slope', 0, 1, { load: { overCab: 'HT-3' } });
    out.cabLoad = feed(new ExRules(), 'load', 0, 1, { load: { overCab: 'HT-3' } });
    // Travelling with the bucket up: once it has gone 5 m so (0.5 m/s: 10 s from the first frame); a step of a few
    // metres repositioning is not travel; lower with soil in it; the travel stage scores its own carry.
    out.carry = feed(new ExRules(), 'trench', 0, 12, { track: 0.5, teethUp: 1.4 });
    out.carryShort = feed(new ExRules(), 'trench', 0, 9, { track: 0.5, teethUp: 1.4 });
    out.carryLoaded = feed(new ExRules(), 'trench', 0, 12, { track: 0.5, teethUp: 0.8, tape: { fill: 0.6 } });
    out.carryEmpty = feed(new ExRules(), 'trench', 0, 12, { track: 0.5, teethUp: 0.8 });
    out.carryTravel = feed(new ExRules(), 'travel', 0, 12, { track: 0.5, teethUp: 1.4 });
    // The load chart (2 s) and the balance (1 s).
    R = new ExRules();
    out.chart = feed(R, 'load', 0, 3, {}, { over: true, load: 4.2, rated: 3.1, radius: 8.5 });
    out.chartText = R.events[0]?.text;
    out.tip = feed(new ExRules(), 'load', 0, 2, {}, { tip: true });
    // Out of the seat with the lever down, the engine running; the lever up, or the engine off: fine.
    out.seat = feed(new ExRules(), 'walk', 0, 1, { onFoot: true });
    out.seatLocked = feed(new ExRules(), 'walk', 0, 1, { onFoot: true, locked: true });
    out.seatOff = feed(new ExRules(), 'walk', 0, 1, { onFoot: true, engine: 'off' });
    // Moving without the belt; the start-up stage scores its own.
    out.belt = feed(new ExRules(), 'travel', 0, 1, { belt: false, track: 0.5 });
    out.beltStart = feed(new ExRules(), 'start', 0, 1, { belt: false, track: 0.5 });
    out.beltStill = feed(new ExRules(), 'travel', 0, 1, { belt: false });

    // Through a shift (its walk-around alone, fed by hand): a major then a critical, each off the stage.
    const L0 = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
    const frame = (x) => ({
      t: 0, dt: 0.1, walk: { active: true, finished: false, count: 3, of: 8, score: 0, found: 0, faults: 1, falseAlarms: 0 }, onFoot: true, belt: false, engine: 'off', locked: true, oilT: 20,
      lever: { ...L0 }, joints: { swing: 0, boom: 0, stick: 0, bucket: 0 }, x: 40, z: -35, yaw: Math.PI / 2, pitch: 0, roll: 0, v: 0, track: 0, hi: false, cabForward: true, teethUp: 0, hit: false, horn: false, pad: false,
      teeth: [34, 0, -35], grade: { hub: false, slope: false, moved: false }, pours: [], fell: 0, design: null, ground: null, slope: null,
      tape: { y: 0, rpm: 0, headYaw: 0, headPitch: 0, fill: 0, soil: 0 },
      safety: { ...S0 },
      ...x,
      load: { passes: [], sent: [], knocks: 0, spilled: 0, overCab: '', floor: 0, bays: 0, waiting: false, total: 0, target: 38, scalePasses: 0, pending: false, tared: false, ...x.load },
    });
    const run = (sh, from, secs, x) => {
      for (let k = 1; k <= Math.round(secs * 10); k++) sh.update(frame({ t: +(from + k * 0.1).toFixed(2), ...x }));
      return from + secs;
    };
    {
      const sh = new ExShift({ x: 0, z: -31.5, yaw: Math.PI });
      const said = [];
      sh.onSay = (s) => said.push(s);
      let rep = null;
      sh.onDone = (x) => (rep = x);
      sh.start(0, ['walk']);
      let t = run(sh, 0, 2, {});
      // A person by the bucket's teeth (1.2 m across the ground) while the trainee walks round it.
      t = run(sh, t, 1, { safety: { ...S0, personTeeth: 1.2 } });
      const mid = { card: sh.card().lines.map((l) => l.text).join(' | '), said: said.filter((s) => s.startsWith('⚠')) };
      t = run(sh, t, 0.2, { walk: { active: false, finished: true, count: 8, of: 8, score: 96, found: 1, faults: 1, falseAlarms: 0 } });
      const rec = sh.record('B. Trainee');
      out.shift = {
        mid,
        score: sh.score,
        stage: sh.stages[0].score,
        marks: sh.stages[0].deductions,
        rep: rep && { passed: rep.passed, critical: rep.critical, score: rep.score },
        doneSaid: said.filter((s) => /done:/.test(s)).slice(-1)[0],
        title: sh.card().title,
        rec: { passed: rec.passed, events: rec.events.filter((e) => e.rule.startsWith('ex-')).map((e) => `${e.rule}|${e.severity}|${e.text}|${e.t}`), timeline: rec.events.filter((e) => e.rule.startsWith('shift-')).length },
        html: /not passed/.test(shiftReportHtml(rep, 'B. Trainee')) && /Failed: The bucket over a person/.test(shiftReportHtml(rep, 'B. Trainee')),
        csv: shiftReportCsv(rep).trim().split('\n').slice(-1)[0],
      };
    }
    // A major alone: points off, still passed.
    {
      const sh = new ExShift({ x: 0, z: -31.5, yaw: Math.PI });
      let rep = null;
      sh.onDone = (x) => (rep = x);
      sh.start(0, ['walk']);
      let t = run(sh, 0, 1, {});
      t = run(sh, t, 1, { load: { overCab: 'HT-2' } });
      run(sh, t, 0.2, { walk: { active: false, finished: true, count: 8, of: 8, score: 96, found: 1, faults: 1, falseAlarms: 0 } });
      out.major = { score: sh.stages[0].score, rep: rep && { passed: rep.passed, critical: rep.critical } };
    }
    return out;
  });
  const R = o.R;
  r.check(
    J(o.person) === J(['ex-over-person:critical@0.1', 'ex-over-person:critical@15.1']) && J(o.personNext) === J(['ex-over-person:critical@40.1']) && /^The bucket over a person \(1\.5 m from them\)$/.test(o.personText) && o.critical && !o.near.length && R.cap === 2 && R.rearm === 15 && o.P.critical === 40,
    'the bucket over a person (its teeth within 2 m across the ground): critical at once, again 15 s on, at most twice a stage (again in the next); 2.5 m off: nothing',
    J(o),
  );
  r.check(
    J(o.swing) === J(['ex-swing-person:major@0.1']) && !o.swingStill.length && !o.swingFar.length && J(o.cab) === J(['ex-over-cab:major@0.1']) && !o.cabLoad.length,
    'swinging with a person within its reach (the teeth\'s radius and a metre): a major, not standing still nor out of reach; the bucket over a truck\'s cab: a major (the loading stage scores its own)',
    J({ swing: o.swing, still: o.swingStill, far: o.swingFar, cab: o.cab, cabLoad: o.cabLoad }),
  );
  r.check(
    J(o.carry) === J(['ex-carry-high:moderate@10.1']) && !o.carryShort.length && J(o.carryLoaded) === J(['ex-carry-high:moderate@10.1']) && !o.carryEmpty.length && !o.carryTravel.length,
    'travelling with the bucket up: over 1 m (0.6 m with soil in it) for 5 m, moderate; not a step of a few metres; the travel stage scores its own carry',
    J({ carry: o.carry, short: o.carryShort, loaded: o.carryLoaded, empty: o.carryEmpty, travel: o.carryTravel }),
  );
  r.check(
    J(o.chart) === J(['ex-chart:moderate@2.1']) && o.chartText === 'Over the load chart: 4.2 t at 8.5 m, rated 3.1 t there' && J(o.tip) === J(['ex-tip:major@1.1']) && J(o.seat) === J(['ex-seat-lever:major@0.1']) && !o.seatLocked.length && !o.seatOff.length && J(o.belt) === J(['ex-belt:moderate@0.1']) && !o.beltStart.length && !o.beltStill.length,
    'over the load chart for 2 s (moderate), near tipping for 1 s (major); out of the seat with the lever down and the engine running (major); moving without the belt (moderate, not in the start-up)',
    J({ chart: o.chart, text: o.chartText, tip: o.tip, seat: o.seat, locked: o.seatLocked, off: o.seatOff, belt: o.belt, start: o.beltStart, still: o.beltStill }),
  );
  const s = o.shift;
  r.check(
    s.mid.said.length === 1 && /^⚠ The bucket over a person \(1\.\d m from them\) · −40 \(walk-around\) · the shift is failed$/.test(s.mid.said[0]) && /⚠ −40 The bucket over a person \(1\.2 m from them\)/.test(s.mid.card) && s.stage === 56 && J(s.marks) === J([{ text: 'The bucket over a person (1.2 m from them)', pts: 40 }]),
    'through the shift: said at once (its points, the stage, failed), on the card, off the stage it is in (96 − 40)',
    J(s),
  );
  r.check(
    s.rep && !s.rep.passed && s.rep.critical === 'The bucket over a person (1.2 m from them)' && /FAILED: the bucket over a person/.test(s.doneSaid ?? '') && / · FAILED$/.test(s.title) && !s.rec.passed && J(s.rec.events) === J(['ex-over-person|critical|−40 Walk-around: the bucket over a person (1.2 m from them)|2.1']) && s.rec.timeline === 0 && s.html && /"not passed: The bucket over a person/.test(s.csv) && o.major.score === 86 && o.major.rep.passed && o.major.rep.critical === null,
    'a critical one fails it whatever the score: the report, the card, the done line, its record (on the replay\'s timeline once, as the rule\'s event), the page and the spreadsheet; a major alone: 10 off, still passed',
    J({ s, major: o.major }),
  );
}

/** The excavator's course in the trainee book. */
async function course(page, r) {
  const o = await page.evaluate(async () => {
    const T = await import('/src/scene/mine/trainees.ts');
    const { QUIZZES } = await import('/src/scene/mine/quiz.ts');
    const C = T.courses(['Stockpile', 'Pad', 'Trench', 'Ground types']);
    const b = new T.TraineeBook();
    const t = b.add('Kai Moana', 'EX-7');
    const st = () => T.progress(t, C.excavator).stages.map((s) => `${s.stage}:${s.done ? 'done' : 'todo'}`).join(' ');
    const out = { ids: T.COURSE_IDS, def: C.excavator, quiz: QUIZZES.excavator.length };
    out.start = { drill: T.gate(t, C.excavator, 'drill'), run: T.gate(t, C.excavator, 'assessment').ok, detail: T.progress(t, C.excavator).stages[2].detail };
    b.log({ course: 'excavator', kind: 'quiz', name: 'Theory quiz', score: 80, passed: true, secs: 90 });
    out.quizzed = { drill: T.gate(t, C.excavator, 'drill').ok, run: T.gate(t, C.excavator, 'assessment'), dozer: T.gate(t, C.dozer, 'drill').ok };
    for (const [i, name] of T.EX_DRILLS.entries()) b.log({ course: 'excavator', kind: 'drill', name, score: 80 + i, passed: i !== 1, secs: 400 });
    out.two = { stages: st(), detail: T.progress(t, C.excavator).stages[1].detail, run: T.gate(t, C.excavator, 'assessment').ok };
    b.log({ course: 'excavator', kind: 'drill', name: T.EX_DRILLS[1], score: 77, passed: true, secs: 380 });
    out.three = { stages: st(), run: T.gate(t, C.excavator, 'assessment').ok };
    b.log({ course: 'excavator', kind: 'assessment', name: T.EX_ASSESSMENT, score: 84, passed: false, secs: 1500 });
    out.failed = { stages: st(), detail: T.progress(t, C.excavator).stages[2].detail };
    b.log({ course: 'excavator', kind: 'assessment', name: T.EX_ASSESSMENT, score: 81, passed: true, secs: 1400 });
    out.done = { stages: st(), next: T.progress(t, C.excavator).next, detail: T.progress(t, C.excavator).stages[2].detail };
    const ex = T.exportRecord(t, C.excavator, b.data.settings, new Date('2026-12-29T12:00:00Z'));
    out.export = { base: ex.base, task: ex.html.includes('New task training (30 CFR 46.7): Hydraulic excavator operation'), shift: (ex.html.match(/Excavator shift/g) ?? []).length, drills: T.EX_DRILLS.every((d) => ex.html.includes(d)), status: /Assessment: complete \(best 84 · passed · 2 goes\)/.test(ex.html), csv: ex.csv.split('\n').filter((l) => /,assessment,/.test(l)).length };
    // An older book (the two courses only) loads as it was: the excavator's course empty.
    const old = new T.TraineeBook(JSON.stringify({ version: 1, current: null, trainees: [{ id: 'a', name: 'Old Hand', employee: '', created: '2026-01-01T00:00:00Z', sessions: [{ at: '2026-01-02T00:00:00Z', course: 'dozer', kind: 'drill', name: 'Pad', score: 90, passed: true, secs: 300 }], signed: {} }], settings: {} }));
    out.old = { n: old.data.trainees.length, ex: T.progress(old.data.trainees[0], C.excavator).next, dozer: T.progress(old.data.trainees[0], C.dozer).drillsDone };
    return out;
  });
  r.check(
    J(o.ids) === J(['dozer', 'truck', 'excavator']) && o.def.title === 'Excavator' && o.def.drillPass === 70 && J(o.def.drills) === J(['Load three trucks at the face', 'Trench to grade, then backfill', 'Trim a batter, then shut down']) && o.def.assessment === 'Excavator shift' && o.quiz === 5,
    'the excavator course: its three drills (the shift\'s stages on their own) at 70, its assessment the whole shift, five quiz questions',
    J(o),
  );
  r.check(
    !o.start.drill.ok && /^Kai Moana: theory first/.test(o.start.drill.why) && !o.start.run && o.start.detail === 'not yet (pass every stage 70, nothing critical)' && o.quizzed.drill && !o.quizzed.run.ok && /practice first \(0 \/ 3 drills at 70 %\)/.test(o.quizzed.run.why) && !o.quizzed.dozer,
    'the gates: theory first, then the drills (the other courses still closed); the assessed shift after all three',
    J({ start: o.start, quizzed: o.quizzed }),
  );
  r.check(
    o.two.stages === 'theory:done practice:todo assessment:todo' && o.two.detail === '2 / 3 drills at 70 %' && !o.two.run && o.three.stages === 'theory:done practice:done assessment:todo' && o.three.run && o.failed.stages === 'theory:done practice:done assessment:todo' && o.failed.detail === 'best 84 · 1 go' && o.done.stages === 'theory:done practice:done assessment:done' && o.done.next === null && o.done.detail === 'best 84 · passed · 2 goes',
    'the course\'s progress: a drill not passed doesn\'t count; one shift not passed (whatever its score: a critical rule) leaves the assessment to do; one passed completes the course',
    J({ two: o.two, three: o.three, failed: o.failed, done: o.done }),
  );
  r.check(
    o.export.base === 'training-2026-12-29-Kai-Moana-excavator' && o.export.task && o.export.shift === 2 && o.export.drills && o.export.status && o.export.csv === 2 && o.old.n === 1 && o.old.ex === 'theory' && J(o.old.dozer) === J(['Pad']),
    'the excavator\'s training record (the page and the CSV: its task, the drills and the shifts, the course\'s status); an older book loads unchanged',
    J({ export: o.export, old: o.old }),
  );
}

/** In the cab: the gates in the menu, the quiz, a drill logged, G for the assessed shift, a person under the bucket. */
async function cab(page, r) {
  const o = await page.evaluate(async () => {
    const m = window.__vow.mine;
    const cam = window.__vow.camera;
    const out = {};
    if (m.machine !== 'excavator') m.switchMachine('excavator', true);
    m.simulate(cam, 0.3);
    const before = JSON.stringify(m.trainees.data);
    m.command({ type: 'trainee', op: 'add', name: 'Lou Park' });
    const row = (id) => {
      const i = m.menuItems().find((x) => x.id === id);
      return i ? `${i.label}|${i.value}|${i.disabled ?? 'open'}` : null;
    };
    out.held = { loading: row('loading'), shift: row('shift'), assess: row('exassess'), quiz: row('quiz'), course: m.snapshot().trainee.course };
    window.__toasts.splice(0);
    m.startBatter();
    out.gated = { on: m.shift.active, toast: window.__toasts.slice(-1)[0] };
    // The quiz, the excavator's: four right.
    m.startQuiz(m.course);
    const q = m.quiz;
    out.quiz = q.course;
    for (let i = 0; i < 5; i++) {
      const ans = q.question.answer;
      q.sel = i === 0 ? (ans + 1) % q.question.options.length : ans;
      m.quizEvent('menuPick');
      m.quizEvent('menuPick');
    }
    out.quizDone = { passed: q.passed, correct: q.correct, logged: m.trainees.current.sessions.filter((s) => s.kind === 'quiz').map((s) => `${s.course}:${s.passed}`) };
    m.quiz = null;
    out.open = { loading: row('loading'), assess: row('exassess') };
    // A drill done (its report by hand): logged as the course's practice.
    m.shiftPlan = 'batter';
    window.__toasts.splice(0);
    m.logShift({ name: 'Drill', at: new Date().toISOString(), secs: 400, score: 88, passed: true, critical: null, stages: [] });
    out.logged = { toast: window.__toasts.slice(-1)[0], row: row('batter') };
    m.shiftPlan = 'load';
    m.logShift({ name: 'Drill', at: new Date().toISOString(), secs: 400, score: 90, passed: true, critical: null, stages: [] });
    m.shiftPlan = 'trench';
    m.logShift({ name: 'Drill', at: new Date().toISOString(), secs: 400, score: 64, passed: false, critical: null, stages: [] });
    out.stillHeld = row('exassess');
    m.logShift({ name: 'Drill', at: new Date().toISOString(), secs: 400, score: 75, passed: true, critical: null, stages: [] });
    out.ready = { assess: row('exassess'), line: m.traineeLine() };
    // G: the assessed shift starts (the whole shift); G again: ended unfinished, nothing logged.
    window.__toasts.splice(0);
    m.onEvent('assess');
    m.simulate(cam, 0.2);
    out.g = { on: m.shift.active, plan: m.shiftPlan, n: m.shift.stages.length, row: row('exassess') };
    m.onEvent('assess');
    m.simulate(cam, 0.1);
    out.g2 = { on: m.shift.active, toast: window.__toasts.slice(-1)[0], n: m.trainees.current.sessions.filter((s) => s.kind === 'assessment').length };
    // A shift done, failed on a critical rule: logged, not passed.
    m.shiftPlan = 'shift';
    window.__toasts.splice(0);
    m.logShift({ name: 'Shift', at: new Date().toISOString(), secs: 1500, score: 82, passed: false, critical: 'The bucket over a person (1.2 m from them)', stages: [] });
    out.failed = { toast: window.__toasts.slice(-1)[0], line: m.traineeLine() };
    m.logShift({ name: 'Shift', at: new Date().toISOString(), secs: 1500, score: 85, passed: true, critical: null, stages: [] });
    out.passed = { line: m.traineeLine(), seat: m.trainees.current.sessions.some((s) => s.kind === 'seat' && s.course === 'excavator') || 'none yet' };
    // Back to free practice: the trainee taken out of the seat, the book as it was.
    m.command({ type: 'trainee', op: 'remove', id: m.trainees.current.id });
    out.book = JSON.stringify(m.trainees.data.trainees) === JSON.stringify(JSON.parse(before).trainees);
    return out;
  });
  r.check(
    /theory first/.test(o.held.loading?.split('|')[2] ?? '') && /theory first/.test(o.held.shift?.split('|')[2] ?? '') && /^Assessed shift · excavator\|\|.*theory first/.test(o.held.assess ?? '') && /^Theory quiz · excavator/.test(o.held.quiz ?? '') && o.held.course === 'excavator' && !o.gated.on && /^Lou Park: theory first/.test(o.gated.toast ?? ''),
    'a trainee in the excavator: its course; the drills and the shift held (theory first), its own assessed-shift row; a drill started anyway: held, said why',
    J(o),
  );
  r.check(
    o.quiz === 'excavator' && o.quizDone.passed && o.quizDone.correct === 4 && J(o.quizDone.logged) === J(['excavator:true']) && /\|open$/.test(o.open.loading ?? '') && /practice first/.test(o.open.assess ?? ''),
    "T → the theory quiz in the excavator: the excavator's questions, logged to its course; its drills open, the assessed shift still held",
    J({ quiz: o.quiz, done: o.quizDone, open: o.open }),
  );
  r.check(
    /^Lou Park: trim a batter, then shut down logged, 88\/100 · practice 1 \/ 3 drills at 70 % · the report on the console$/.test(o.logged.toast ?? '') && /\|✓ done\|open$/.test(o.logged.row ?? '') && /practice first \(2 \/ 3/.test(o.stillHeld ?? '') && /\|open$/.test(o.ready.assess ?? '') && /next: Assessment/.test(o.ready.line),
    'each drill done: logged as practice (one under 70 doesn\'t count), ✓ on its row; all three: the assessed shift open',
    J({ logged: o.logged, stillHeld: o.stillHeld, ready: o.ready }),
  );
  r.check(
    o.g.on && o.g.plan === 'shift' && o.g.n === 9 && /^End the assessed shift\|On\|open$/.test(o.g.row ?? '') && !o.g2.on && o.g2.toast === 'Assessed shift ended unfinished (not logged) · G: start it again' && o.g2.n === 0,
    'G in the excavator: the assessed shift (the whole shift, nine stages); G again: ended unfinished, nothing logged',
    J({ g: o.g, g2: o.g2 }),
  );
  r.check(
    /^Lou Park: excavator shift logged, 82\/100 · assessment not passed \(a critical rule\)/.test(o.failed.toast ?? '') && /next: Assessment/.test(o.failed.line) && o.passed.line === 'Lou Park · Excavator course complete' && o.book,
    'a shift failed on a critical rule: logged, not passed, the assessment still to do; one passed: the course complete',
    J({ failed: o.failed, passed: o.passed, book: o.book }),
  );
}

/** A person under the bucket in the batter drill, live: said, off the stage, on the console. */
async function live(page, r) {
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
    const o = await cabPage.evaluate(() => {
      const m = window.__vow.mine;
      window.__toasts = [];
      const say = m.onToast;
      m.onToast = (x) => {
        window.__toasts.push(x);
        say.call(m, x);
      };
      const cam = window.__vow.camera;
      m.pickMenu('batter');
      m.simulate(cam, 0.3);
      const T = m.ex30.toothTip(m.gv3).clone();
      const w = m.workers.spawn('path', m.pose(), (x, z) => m.ground.height(x, z));
      const pin = () => {
        w.x = T.x + 0.8;
        w.z = T.z;
        w.path = [[T.x + 0.8, T.z, 1e6]];
        w.i = 0;
        w.state = 'stand';
      };
      pin();
      window.__toasts.splice(0);
      for (let k = 0; k < 6; k++) {
        pin();
        m.simulate(cam, 1 / 30);
      }
      const sh = m.shift;
      const snap = m.snapshot();
      return {
        reading: +m.shiftFr.safety.personTeeth.toFixed(2),
        events: sh.rules.events.map((e) => `${e.rule}|${e.severity}`),
        toast: window.__toasts.find((t) => t.startsWith('⚠')),
        stage: sh.stage.deductions,
        live: snap.excavator && { rules: snap.excavator.rules.map((x) => `${x.severity}|${x.text.replace(/\(.*\)/, '()')}`), person: snap.excavator.person !== null && snap.excavator.person < 10, engine: snap.excavator.engine, locked: snap.excavator.locked, rated: snap.excavator.rated },
      };
    });
    r.check(
      o.reading < 2 && J(o.events) === J(['ex-over-person|critical']) && /^⚠ The bucket over a person \(0\.\d m from them\) · −40 \(batter\) · the drill is failed$/.test(o.toast ?? '') && o.stage.some((d) => d.pts === 40 && /^The bucket over a person/.test(d.text)) && o.live && J(o.live.rules) === J(['critical|The bucket over a person ()']) && o.live.person && o.live.engine === 'running' && !o.live.locked,
      'in the cab: a person under the bucket in the batter drill: the critical rule at once, said (its points, the stage, the drill failed), off the stage; in the snapshot',
      J(o),
    );
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1100 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForFunction(() => /Excavator EX-30/.test(document.querySelector('#machine')?.textContent ?? '') && document.querySelectorAll('#shrules li.critical').length === 1, null, { timeout: 120000 }).catch(() => {});
    const c = await con.evaluate(() => ({
      rows: [...document.querySelectorAll('#machine dt')].map((x) => x.textContent),
      person: document.querySelector('#machine')?.textContent.match(/Nearest person(\d+\.\d) m/)?.[1] ?? null,
      rules: [...document.querySelectorAll('#shrules li')].map((x) => `${x.className}|${x.textContent.replace(/\(.*\)/, '()')}`),
      shown: !document.querySelector('#shrules').hidden,
      export: !!document.querySelector('#texp-excavator'),
      assess: document.querySelector('#assess').textContent,
    }));
    r.check(
      J(c.rows) === J(['Machine', 'Engine', 'Lock lever', 'Tracks', 'Swing', 'Bucket', 'Load chart', 'Balance', 'Truck on the scale', 'Oil / coolant', 'Lamps', 'Nearest person', 'Belt / lights', 'Operator looks']) && c.person !== null && c.shown && c.rules.length === 1 && /^critical\|0:0\d critical The bucket over a person \(\)$/.test(c.rules[0]) && c.export && c.assess === 'Start assessed shift',
      "the console in the excavator: its monitor's figures (the lever, the swing, the bucket, the load chart, the balance, the scale, the lamps, the nearest person), the rules broken in the drill, the excavator record's export; its run button the assessed shift's",
      J(c),
    );
    await cabPage.evaluate(() => {
      const m = window.__vow.mine;
      m.workers.clear();
      m.pickMenu('free');
    });
  } finally {
    await ctx.close();
  }
}

export async function exrules(page, r) {
  await rules(page, r);
  await course(page, r);
  await cab(page, r);
  await live(page, r);
  await page.evaluate(() => {
    const m = window.__vow.mine;
    if (m.shift.active) m.pickMenu('free');
  });
  await until(page, () => !window.__vow.mine.shift.active, 10000).catch(() => {});
}
