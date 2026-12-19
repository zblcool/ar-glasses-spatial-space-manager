// Training management (block 5 of the roadmap): the trainee book on its own (trainees.ts straight
// from the dev server: stages, gates, releases, time in the simulator, the trend, the training
// record export), then in the cab (gates on G and the drills, drills and assessed runs logged, the
// book kept), then the instructor's console in a tab of its own (add, sign off, export).
import { frames, press, toasts, until } from './lib.mjs';

const J = (x) => JSON.stringify(x);

async function logic(page, r) {
  const res = await page.evaluate(async () => {
    const T = await import('/src/scene/mine/trainees.ts');
    const C = T.courses(['Stockpile', 'Pad', 'Trench', 'Ground types']);
    const b = new T.TraineeBook(null);
    b.setSettings({ instructor: 'Sam Lee', responsible: 'Pat Kim', mine: 'North Pit', mineId: '12-34567', location: 'Site training room' });
    const t = b.add('Ana Torres', 'E-104');
    const out = {};
    const st = (c = 'dozer') => T.progress(t, C[c]).stages.map((s) => `${s.stage}:${s.done ? 'done' : s.released ? 'released' : 'todo'}`);
    out.start = { next: T.progress(t, C.dozer).next, drill: T.gate(t, C.dozer, 'drill'), current: b.current?.name };
    b.signOff(t.id, 'dozer', 'theory');
    out.signed = { drill: T.gate(t, C.dozer, 'drill').ok, run: T.gate(t, C.dozer, 'assessment'), by: t.signed['dozer:theory'].by, release: t.signed['dozer:theory'].release };
    b.log({ course: 'dozer', kind: 'drill', name: 'Stockpile', score: 93, passed: true, secs: 300 });
    b.log({ course: 'dozer', kind: 'drill', name: 'Pad', score: 91, passed: true, secs: 400 });
    b.log({ course: 'dozer', kind: 'drill', name: 'Trench', score: 80, passed: false, secs: 350 });
    b.log({ course: 'dozer', kind: 'drill', name: 'Ground types', score: 95, passed: true, secs: 200 });
    out.three = { stages: st(), detail: T.progress(t, C.dozer).stages[1].detail, run: T.gate(t, C.dozer, 'assessment').ok };
    b.log({ course: 'dozer', kind: 'drill', name: 'Trench', score: 92, passed: true, secs: 330 });
    out.four = { stages: st(), next: T.progress(t, C.dozer).next, run: T.gate(t, C.dozer, 'assessment').ok };
    b.log({ course: 'dozer', kind: 'assessment', name: 'Assessed run', score: 68, passed: false, secs: 600 });
    b.log({ course: 'dozer', kind: 'assessment', name: 'Assessed run', score: 84, passed: true, secs: 640 });
    out.done = { stages: st(), next: T.progress(t, C.dozer).next, detail: T.progress(t, C.dozer).stages[2].detail };
    // The truck course is its own: theory not signed there.
    out.truck = { next: T.progress(t, C.truck).next, drill: T.gate(t, C.truck, 'drill').ok };
    // Released past practice: the run may start; taken back, not.
    const u = b.add('Ben Ochoa');
    b.signOff(u.id, 'truck', 'theory');
    b.signOff(u.id, 'truck', 'practice');
    const rel = { stages: T.progress(u, C.truck).stages.map((s) => `${s.stage}:${s.done ? 'done' : s.released ? 'released' : 'todo'}`), run: T.gate(u, C.truck, 'assessment').ok };
    b.signOff(u.id, 'truck', 'practice', false);
    out.release = { ...rel, back: T.gate(u, C.truck, 'assessment').ok, current: b.current?.name };
    // Time in the simulator: one entry a day per course; a save each whole minute.
    b.select(t.id);
    const saves = [b.seat('dozer', 30), b.seat('dozer', 29.5), b.seat('dozer', 1), b.seat('dozer', 0.2)];
    const seat = t.sessions.filter((x) => x.kind === 'seat');
    out.seat = { saves, n: seat.length, secs: seat[0]?.secs, total: T.totals(t, 'dozer').secs, days: T.totals(t, 'dozer').days.length, by: T.totals(t, 'dozer').by };
    out.trend = T.trend(t).map((p) => `${p.kind}:${p.score}`);
    // The training record.
    const ex = T.exportRecord(t, C.dozer, b.data.settings, new Date('2026-12-18T12:00:00Z'));
    out.export = {
      base: ex.base,
      html: ['Ana Torres', 'E-104', 'New task training (30 CFR 46.7): Crawler dozer operation', 'Sam Lee', 'North Pit', '12-34567', 'Site training room', T.FALSE_CERTIFICATION, 'Pat Kim', "Trainee's acknowledgement", 'Assessment: complete'].filter((x) => !ex.html.includes(x.replace(/&/g, '&amp;').replace(/'/g, "'"))),
      csv: ex.csv.split('\n').slice(0, 3),
      rows: (ex.html.match(/<tr><td>/g) ?? []).length,
    };
    // The book round trip, and a broken one.
    const again = new T.TraineeBook(b.toJSON());
    out.round = { n: again.data.trainees.length, current: again.current?.name, sessions: again.current?.sessions.length, settings: again.data.settings.mineId };
    out.broken = new T.TraineeBook('{not json').data.trainees.length;
    b.remove(u.id);
    out.removed = b.data.trainees.map((x) => x.name);
    return out;
  });
  r.check(res.start.next === 'theory' && !res.start.drill.ok && /theory first/.test(res.start.drill.why) && res.start.current === 'Ana Torres', 'a new trainee: in the seat, theory first, the drills held back', J(res.start));
  r.check(res.signed.drill && !res.signed.run.ok && /practice first \(0 \/ 4 drills at 90 %\)/.test(res.signed.run.why) && res.signed.by === 'Sam Lee' && !res.signed.release, 'theory signed off: the drills open, the assessed run waits for practice', J(res.signed));
  r.check(J(res.three.stages) === J(['theory:done', 'practice:todo', 'assessment:todo']) && res.three.detail === '3 / 4 drills at 90 %' && !res.three.run, 'a drill under its pass mark does not count', J(res.three));
  r.check(res.four.next === 'assessment' && res.four.run, 'every drill at its mark: practice done, the assessed run opens', J(res.four));
  r.check(res.done.next === null && /best 84 · passed · 2 runs/.test(res.done.detail), 'an assessed run passed: the course complete', J(res.done));
  r.check(res.truck.next === 'theory' && !res.truck.drill, 'each machine is a course of its own', J(res.truck));
  r.check(J(res.release.stages) === J(['theory:done', 'practice:released', 'assessment:todo']) && res.release.run && !res.release.back, 'the instructor releases past practice (and takes it back)', J(res.release));
  r.check(J(res.seat.saves) === J([false, false, true, false]) && res.seat.n === 1 && res.seat.secs === 60 && res.seat.total === 2820 && res.seat.days === 1 && J(res.seat.by) === J(['Sam Lee']), 'time in the simulator: one entry a day, saved each minute; the totals', J(res.seat));
  r.check(J(res.trend) === J(['drill:93', 'drill:91', 'drill:80', 'drill:95', 'drill:92', 'assessment:68', 'assessment:84']), 'the trend: every drill and run, oldest first', J(res.trend));
  r.check(res.export.base === 'training-2026-12-18-Ana-Torres-dozer' && res.export.html.length === 0 && res.export.rows === 8, 'the training record: every §46.9(b) field, the statement, both signatures, the sessions', J(res.export));
  r.check(res.export.csv[0] === 'field,value' && /Printed full name.*Ana Torres/.test(res.export.csv[1]), 'the record as CSV', J(res.export.csv));
  r.check(res.round.n === 2 && res.round.current === 'Ana Torres' && res.round.sessions === 8 && res.round.settings === '12-34567' && res.broken === 0, 'the book is kept as JSON (and a broken one starts empty)', J(res.round));
  r.check(J(res.removed) === J(['Ana Torres']), 'a trainee removed', J(res.removed));
}

const book = () => {
  const m = window.__vow.mine;
  const t = m.trainees.current;
  return {
    name: t?.name ?? null,
    sessions: t ? t.sessions.map((s) => `${s.course}:${s.kind}:${s.name}:${s.score ?? ''}:${s.passed ?? ''}`) : [],
    seat: t ? t.sessions.filter((s) => s.kind === 'seat').reduce((a, s) => a + s.secs, 0) : 0,
    snap: m.snapshot().trainee,
  };
};

async function cab(page, r) {
  await toasts(page);
  await page.evaluate(() => window.__vow.mine.command({ type: 'trainee', op: 'add', name: 'Cara Nunez', employee: 'C-7' }));
  let b = await page.evaluate(book);
  const t0 = await toasts(page);
  r.check(b.name === 'Cara Nunez' && b.snap?.line.includes('next: Theory') && t0.some((x) => /Trainee in the seat: Cara Nunez/.test(x)), 'the console adds a trainee: in the seat, said in the cab', J(b) + J(t0));

  // Gates: G and the drills wait for the theory.
  await press(page, 'g', 4);
  const g1 = await page.evaluate(() => ({ on: window.__vow.mine.assessment.active, blocked: window.__vow.mine.snapshot().trainee.blocked }));
  const t1 = await toasts(page);
  r.check(!g1.on && /theory first/.test(g1.blocked) && t1.some((x) => /theory first/.test(x)), 'G before the theory is signed off: held back, said why (and on the console)', J(g1) + J(t1));
  const menu = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.drill(0);
    return { drill: m.training.current, items: m.menuItems().map((i) => `${i.id}:${i.disabled ? 'held' : 'open'}`), who: m.traineeLine() };
  });
  r.check(menu.drill === -1 && menu.items.includes('drill:0:held') && menu.items.includes('haul:held') && menu.items.includes('assess:held') && /^Cara Nunez · next: Theory/.test(menu.who), 'the drills held back too; the menu says so and who is in the seat', J(menu));

  // Theory signed off: the drills open; a drill done is logged.
  const s = await page.evaluate(() => {
    const m = window.__vow.mine;
    const id = m.trainees.current.id;
    m.command({ type: 'trainee', op: 'sign', id, course: 'dozer', stage: 'theory', on: true });
    m.drill(0);
    const started = m.training.current;
    m.training.onDone('Stockpile', 0.93, 140);
    m.training.onDone('Pad', 0.62, 200);
    m.training.stop();
    return { started, items: m.menuItems().filter((i) => i.id === 'drill:0' || i.id === 'assess').map((i) => `${i.id}:${i.value}:${i.disabled ? 'held' : 'open'}`) };
  });
  b = await page.evaluate(book);
  const t2 = await toasts(page);
  r.check(s.started === 0 && b.sessions.includes('dozer:drill:Stockpile:93:true') && b.sessions.includes('dozer:drill:Pad:62:false'), 'theory signed off: a drill starts; drills done are logged with their score', J(s) + J(b));
  r.check(s.items.includes('drill:0:✓ done:open') && s.items.includes('assess::held') && t2.some((x) => /Cara Nunez: Stockpile logged · practice 1 \/ 4 drills/.test(x)), 'the menu ticks the drill done; the run still waits for practice', J(s.items) + J(t2));

  // Practice released: an assessed run, under the trainee's name, logged when it ends.
  await page.evaluate(() => {
    const m = window.__vow.mine;
    m.command({ type: 'trainee', op: 'sign', id: m.trainees.current.id, course: 'dozer', stage: 'practice', on: true });
  });
  await press(page, 'g', 4);
  const run = await page.evaluate(() => ({ on: window.__vow.mine.assessment.active, op: window.__vow.mine.assessment.operator }));
  await press(page, 'g', 4);
  b = await page.evaluate(book);
  r.check(run.on && run.op === 'Cara Nunez' && b.sessions.some((x) => /^dozer:assessment:Assessed run:\d+:(true|false)$/.test(x)), 'practice released: G runs, under the trainee\'s name, and the run is logged', J(run) + J(b.sessions));

  // The haul drill's result goes to the truck course.
  await page.evaluate(() => window.__vow.mine.haul.onDone(0.74, 600));
  b = await page.evaluate(book);
  r.check(b.sessions.includes('truck:drill:Haul drill:74:true'), 'the haul drill done: logged in the truck course', J(b.sessions));

  // Time in the simulator, and the book kept in the browser.
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 61));
  b = await page.evaluate(book);
  const kept = await page.evaluate(() => {
    const j = JSON.parse(localStorage.getItem('vow.mine.trainees') ?? '{}');
    return { n: j.trainees?.length, current: j.current, sessions: j.trainees?.[0]?.sessions?.length };
  });
  r.check(b.seat >= 60 && kept.n === 1 && kept.sessions >= 5, 'a minute in the seat is logged; the book is kept in local storage', J({ seat: b.seat, kept }));

  // No trainee: free practice, no gates, nothing logged.
  await page.evaluate(() => window.__vow.mine.command({ type: 'trainee', op: 'select', id: null }));
  await press(page, 'g', 4);
  const free = await page.evaluate(() => ({ on: window.__vow.mine.assessment.active, snap: window.__vow.mine.snapshot().trainee }));
  await press(page, 'g', 4);
  const after = await page.evaluate(() => window.__vow.mine.trainees.data.trainees[0].sessions.filter((s) => s.kind === 'assessment').length);
  r.check(free.on && free.snap === null && after === 1, 'no trainee: G runs freely and nothing is logged', J(free) + J(after));
}

/** The console in a tab of its own beside a cab (one browser context, so they talk). */
async function consoleTab(page, r) {
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, acceptDownloads: true });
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
    const cont = cabPage.getByText('Continue · 繼續');
    // Auto-enter can take the setup screen away between seeing the button and clicking it.
    if (await cont.count()) await cont.click({ timeout: 5000 }).catch(() => {});
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1100 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('#tsel', { timeout: 120000 });
    await con.waitForFunction(() => document.querySelector('#tsel').options.length >= 1, null, { timeout: 120000 });

    await con.fill('#tname', 'Dee Park');
    await con.fill('#temp', 'D-9');
    await con.click('#tadd');
    await until(cabPage, () => window.__vow.mine.trainees.current?.name === 'Dee Park', 60000);
    await con.waitForFunction(() => !document.querySelector('#tbody').hidden, null, { timeout: 60000 }).catch(() => {});
    const card = await con.evaluate(() => ({ sel: document.querySelector('#tsel').selectedOptions[0]?.textContent, stages: [...document.querySelectorAll('.stage')].map((s) => s.className.replace('stage ', '')), sub: document.querySelector('#tsub').textContent }));
    r.check(card.sel === 'Dee Park · D-9' && card.stages.length === 6 && card.stages[0] === 'next' && /next: Theory/.test(card.sub), 'the console: a trainee added, in the seat, both courses with their stages', J(card));

    await con.click('[data-sign="dozer:theory:1"]');
    await until(cabPage, () => !!window.__vow.mine.trainees.current?.signed['dozer:theory'], 60000);
    await con.waitForFunction(() => document.querySelector('.stage')?.classList.contains('done'), null, { timeout: 60000 }).catch(() => {});
    const signed = await con.evaluate(() => document.querySelector('.stage').className);
    r.check(signed.includes('done'), 'Sign off on the console: the theory signed off in the cab and shown done', signed);

    // Settings, a run and a drill in the log, the chart, the export.
    await con.click('#tset summary');
    await con.fill('[data-set="instructor"]', 'Sam Lee');
    await con.press('[data-set="instructor"]', 'Tab');
    await con.fill('[data-set="mineId"]', '12-34567');
    await con.press('[data-set="mineId"]', 'Tab');
    await until(cabPage, () => window.__vow.mine.trainees.data.settings.mineId === '12-34567', 60000);
    await cabPage.evaluate(() => {
      const m = window.__vow.mine;
      m.training.onDone('Stockpile', 0.95, 120);
      m.trainees.log({ course: 'dozer', kind: 'assessment', name: 'Assessed run', score: 81, passed: true, secs: 500 });
    });
    await con.waitForFunction(() => document.querySelectorAll('#ttrend .run').length === 1 && document.querySelectorAll('#ttrend .drill').length === 1, null, { timeout: 60000 }).catch(() => {});
    const chart = await con.evaluate(() => ({ runs: document.querySelectorAll('#ttrend .run').length, drills: document.querySelectorAll('#ttrend .drill').length, pass: !!document.querySelector('#ttrend .pass'), log: document.querySelectorAll('#tlog li:not(.empty)').length, tip: document.querySelector('#ttrend title')?.textContent }));
    r.check(chart.runs === 1 && chart.drills === 1 && chart.pass && chart.log === 2 && /Stockpile · 95/.test(chart.tip ?? ''), 'the trend chart: the run and the drill, the pass line, the log beside it', J(chart));
    const [dl] = await Promise.all([con.waitForEvent('download', { timeout: 60000 }), con.click('#texp-dozer')]);
    const file = await dl.path();
    const html = file ? (await import('node:fs')).readFileSync(file, 'utf8') : '';
    r.check(/^training-\d{4}-\d{2}-\d{2}-Dee-Park-dozer\.html$/.test(dl.suggestedFilename()) && html.includes('Dee Park') && html.includes('12-34567') && html.includes('Sam Lee') && html.includes('False certification is punishable'), 'Export: the training record downloads, with the trainee, the mine ID, the competent person', dl.suggestedFilename());
  } finally {
    await ctx.close();
  }
}

export async function trainees(page, r) {
  await logic(page, r);
  await cab(page, r);
  await consoleTab(page, r);
  await frames(page, 1);
}
