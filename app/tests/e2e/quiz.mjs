// The theory quiz (block 6 of the roadmap): the question banks and the Quiz on their own (quiz.ts
// and trainees.ts straight from the dev server), then in the cab (T → Theory quiz on the card,
// answered with the keys and the gamepad, logged for the trainee, theory done on a pass, the
// drills open), then the instructor's console (its Quiz button puts the quiz on the cab's card).
import { frames, padPress, press, toasts, until } from './lib.mjs';

const J = (x) => JSON.stringify(x);

async function logic(page, r) {
  const res = await page.evaluate(async () => {
    const Q = await import('/src/scene/mine/quiz.ts');
    const T = await import('/src/scene/mine/trainees.ts');
    const C = T.courses(['Stockpile', 'Pad', 'Trench', 'Ground types']);
    const out = {};
    out.banks = Object.fromEntries(
      Object.entries(Q.QUIZZES).map(([c, qs]) => [c, qs.map((q) => `${q.options.length}:${q.answer >= 0 && q.answer < q.options.length}:${q.q.length > 10 && q.why.length > 10}`)]),
    );
    // Four right of five passes: the first answered wrong, the rest right.
    const z = new Q.Quiz('dozer', 'Dozer', 10);
    const first = z.question.answer;
    z.move(1);
    z.move(1);
    z.move(1);
    out.wrap = z.sel;
    while (z.sel === first) z.move(1);
    const wrong = z.sel;
    out.a1 = z.pick();
    z.move(1);
    out.a1view = { sel: z.sel, answered: z.view(false).answered, answer: z.view(false).answer, correct: z.correct, n: z.view(false).n, why: z.view(false).why.length > 0 };
    out.wrongWas = wrong;
    out.next = z.pick();
    out.n2 = z.view(true).n;
    const res = [];
    for (let i = 1; i < z.questions.length; i++) {
      while (z.sel !== z.question.answer) z.move(1);
      res.push(z.pick(), z.pick());
    }
    out.res = res;
    out.end = { done: z.done, correct: z.correct, score: z.score, passed: z.passed, view: z.view(false).done, close: z.pick() };
    // Three right: not yet.
    const y = new Q.Quiz('truck', 'Articulated truck', 0);
    for (let i = 0; i < y.questions.length; i++) {
      if (i < 3) while (y.sel !== y.question.answer) y.move(1);
      else while (y.sel === y.question.answer) y.move(1);
      y.pick();
      y.pick();
    }
    out.fail = { done: y.done, correct: y.correct, score: y.score, passed: y.passed };
    // In the trainee book: a quiz not passed leaves theory to do; a pass does it.
    const b = new T.TraineeBook(null);
    const t = b.add('Ana Torres');
    b.log({ course: 'dozer', kind: 'quiz', name: 'Theory quiz', score: 60, passed: false, secs: 90 });
    const p1 = T.progress(t, C.dozer);
    out.failed = { done: p1.stages[0].done, detail: p1.stages[0].detail, next: p1.next, gate: T.gate(t, C.dozer, 'drill') };
    b.log({ course: 'dozer', kind: 'quiz', name: 'Theory quiz', score: 80, passed: true, secs: 80 });
    const p2 = T.progress(t, C.dozer);
    out.passedQ = { done: p2.stages[0].done, detail: p2.stages[0].detail, next: p2.next, gate: T.gate(t, C.dozer, 'drill').ok, truck: T.progress(t, C.truck).stages[0].detail };
    out.trend = T.trend(t).length;
    out.record = T.exportRecord(t, C.dozer, b.data.settings, new Date('2026-12-18T12:00:00Z')).html.includes('Theory quiz');
    return out;
  });
  const okBank = (b) => b.length === 5 && b.every((x) => x === '3:true:true');
  r.check(okBank(res.banks.dozer) && okBank(res.banks.truck), 'a bank of five questions a course, three options each, the answer one of them, each with why', J(res.banks));
  r.check(res.wrap === 0 && res.a1 === 'answered' && res.a1view.answered === res.wrongWas && res.a1view.sel === res.wrongWas && res.a1view.correct === 0 && res.a1view.why, 'choose (round the options), answer: wrong is said, the choice then stays put, why is shown', J(res.a1view));
  r.check(res.next === 'next' && res.n2 === 2 && res.res.length === 8 && res.res.slice(-1)[0] === 'done', 'again: the next question; after the last, the result', J(res.res));
  r.check(res.end.done && res.end.correct === 4 && res.end.score === 80 && res.end.passed && res.end.view && res.end.close === 'close', 'four of five right passes (80 %)', J(res.end));
  r.check(res.fail.done && res.fail.correct === 3 && res.fail.score === 60 && !res.fail.passed, 'three of five: not yet', J(res.fail));
  r.check(!res.failed.done && res.failed.next === 'theory' && res.failed.detail === 'quiz best 60 % · pass 80 %' && !res.failed.gate.ok && /theory first · T → Theory quiz/.test(res.failed.gate.why), 'a quiz not passed: theory still to do, the best said, the drills held back', J(res.failed));
  r.check(res.passedQ.done && res.passedQ.next === 'practice' && res.passedQ.detail === 'quiz passed (80 %)' && res.passedQ.gate && res.passedQ.truck === 'the quiz to take (T)', 'a pass: theory done, the drills open (that course only)', J(res.passedQ));
  r.check(res.trend === 0 && res.record, 'quizzes are on the training record, not on the score trend', J({ trend: res.trend, record: res.record }));
}

const quizState = () => {
  const m = window.__vow.mine;
  const v = m.trainingView().quiz;
  const p = window.__vow.trainingPanel;
  return v ? { n: v.n, sel: v.sel, answered: v.answered, answer: v.answer, correct: v.correct, done: v.done, passed: v.passed, pad: v.pad, menu: m.menu.open, shown: p.menu.visible && p.menuSig.startsWith('quiz') } : null;
};
const sessions = () => window.__vow.mine.trainees.current.sessions.filter((s) => s.kind !== 'seat').map((s) => `${s.course}:${s.kind}:${s.score}:${s.passed}`);

/** Enter on each question: the right answer (by ↓) unless it is in wrong. */
async function answerAll(page, wrong = []) {
  for (let i = 0; i < 5; i++) {
    const want = await page.evaluate((w) => (w ? (window.__vow.mine.quiz.question.answer + 1) % 3 : window.__vow.mine.quiz.question.answer), wrong.includes(i));
    while ((await page.evaluate(() => window.__vow.mine.quiz.sel)) !== want) await press(page, 'ArrowDown', 2);
    await press(page, 'Enter', 2);
    await press(page, 'Enter', 2);
  }
  await frames(page, 2);
}

async function cab(page, r) {
  await toasts(page);
  await page.evaluate(() => window.__vow.mine.command({ type: 'trainee', op: 'add', name: 'Eve Lin' }));
  const m0 = await page.evaluate(() => window.__vow.mine.menuItems().find((i) => i.id === 'quiz'));
  await press(page, 't', 4);
  const open = await page.evaluate(() => ({ open: window.__vow.mine.menu.open, at: window.__vow.mine.menu.items[window.__vow.mine.menu.sel]?.id }));
  r.check(m0 && /^Theory quiz · dozer$/.test(m0.label) && !m0.disabled && open.open && open.at === 'quiz', 'T: the menu opens on the theory quiz (theory is next)', J(m0) + J(open));
  await press(page, 't', 4);
  let q = await page.evaluate(quizState);
  const t0 = await toasts(page);
  r.check(q && q.n === 1 && q.sel === 0 && !q.menu && q.shown && t0.some((x) => /Theory quiz · dozer: five questions, 4 right to pass/.test(x)), 'T again: the quiz on the card, question 1, the menu closed', J(q) + J(t0));

  await press(page, 'ArrowDown', 2);
  const down = (await page.evaluate(quizState)).sel;
  await press(page, 'ArrowUp', 2);
  const up = (await page.evaluate(quizState)).sel;
  await press(page, 'g', 3);
  const held = await page.evaluate(() => ({ assess: window.__vow.mine.assessment.active, machine: window.__vow.mine.machine }));
  const t1 = await toasts(page);
  r.check(down === 1 && up === 0 && !held.assess && t1.some((x) => /theory quiz is on the card · Esc leaves it/.test(x)), '↑ ↓ choose; the other keys wait while the quiz is on', J({ down, up, held, t1 }));

  // Question 1 wrong, the rest right: 4 / 5 passes.
  const wrong = await page.evaluate(() => (window.__vow.mine.quiz.question.answer + 1) % 3);
  while ((await page.evaluate(() => window.__vow.mine.quiz.sel)) !== wrong) await press(page, 'ArrowDown', 2);
  await press(page, 'Enter', 3);
  q = await page.evaluate(quizState);
  await press(page, 'ArrowDown', 2);
  const stays = (await page.evaluate(quizState)).sel;
  r.check(q.answered === wrong && q.answer !== wrong && q.correct === 0 && stays === wrong, 'Enter answers: the wrong choice and the right one shown, the choice stays put', J(q));
  await press(page, 'Enter', 3);
  q = await page.evaluate(quizState);
  r.check(q.n === 2 && q.answered === null && q.sel === 0, 'Enter again: question 2', J(q));
  for (let i = 1; i < 5; i++) {
    const want = await page.evaluate(() => window.__vow.mine.quiz.question.answer);
    while ((await page.evaluate(() => window.__vow.mine.quiz.sel)) !== want) await press(page, 'ArrowDown', 2);
    await press(page, 'Enter', 2);
    await press(page, 'Enter', 2);
  }
  await frames(page, 2);
  q = await page.evaluate(quizState);
  const after = await page.evaluate(() => {
    const m = window.__vow.mine;
    const T = m.trainees.current;
    return { sessions: T.sessions.filter((s) => s.kind === 'quiz').map((s) => `${s.course}:${s.score}:${s.passed}`), line: m.traineeLine(), drill: (() => { const d = m.menuItems().find((i) => i.id === 'drill:0'); return d ? !!d.disabled : null; })(), item: m.menuItems().find((i) => i.id === 'quiz')?.value, kept: (localStorage.getItem('vow.mine.trainees') ?? '').includes('Theory quiz') };
  });
  const t2 = await toasts(page);
  r.check(q.done && q.passed && q.correct === 4 && q.shown, '4 / 5: the result on the card, passed', J(q));
  r.check(J(after.sessions) === J(['dozer:80:true']) && /next: Practice/.test(after.line) && after.drill === false && after.item === '✓ done' && after.kept && t2.some((x) => /Theory quiz passed: 4 \/ 5 · Eve Lin: the dozer drills are open/.test(x)), 'the pass logged and kept: theory done, the drills open, the menu ticks the quiz', J(after) + J(t2));
  await press(page, 'Enter', 3);
  r.check((await page.evaluate(quizState)) === null, 'Enter on the result closes it');

  // The truck course from the console's command: 1 / 5 (the first option each time), not yet.
  await page.evaluate(() => window.__vow.mine.command({ type: 'quiz', on: true, course: 'truck' }));
  await frames(page, 2);
  await answerAll(page, [0, 1, 2, 3, 4]);
  q = await page.evaluate(quizState);
  const s2 = await page.evaluate(sessions);
  const t3 = await toasts(page);
  r.check(q.done && !q.passed && q.correct === 0 && s2.includes('truck:quiz:0:false') && t3.some((x) => /Theory quiz: 0 \/ 5, 4 needed · T → Theory quiz to take it again/.test(x)), 'none right: not yet, logged, said what is needed', J(q) + J(s2) + J(t3));
  await press(page, 'Escape', 3);
  const p = await page.evaluate(async () => {
    const T = await import('/src/scene/mine/trainees.ts');
    const m = window.__vow.mine;
    return T.progress(m.trainees.current, m.courseDefs.truck).stages[0];
  });
  r.check(!p.done && p.detail === 'quiz best 0 % · pass 80 %' && (await page.evaluate(quizState)) === null, 'the truck course: theory still to do; Esc closes the result', J(p));

  // Esc mid-way: left, not logged.
  const n0 = (await page.evaluate(sessions)).length;
  await page.evaluate(() => window.__vow.mine.command({ type: 'quiz', on: true }));
  await frames(page, 2);
  await press(page, 'Enter', 2);
  await press(page, 'Escape', 3);
  const n1 = (await page.evaluate(sessions)).length;
  const t4 = await toasts(page);
  r.check((await page.evaluate(quizState)) === null && n1 === n0 && t4.some((x) => /Quiz left unfinished \(not logged\)/.test(x)), 'Esc mid-way: the quiz left, nothing logged', J({ n0, n1, t4 }));

  // Not while moving.
  const moving = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.vehicle.speed = 2;
    m.startQuiz('dozer');
    const on = !!m.quiz;
    m.vehicle.speed = 0;
    return on;
  });
  const t5 = await toasts(page);
  r.check(!moving && t5.some((x) => /Stop first, then take the quiz/.test(x)), 'not while the machine moves', J(t5));

  // The gamepad: D-pad down, A answers, Back leaves; the card says the pad's buttons.
  await page.evaluate(() => {
    window.__padOn = true;
    window.__vow.mine.command({ type: 'quiz', on: true });
  });
  await frames(page, 4);
  await padPress(page, 13);
  const pd = (await page.evaluate(quizState)).sel;
  await padPress(page, 0);
  q = await page.evaluate(quizState);
  await padPress(page, 8, 4);
  const gone = await page.evaluate(quizState);
  await page.evaluate(() => (window.__padOn = false));
  r.check(pd === 1 && q.answered === 1 && q.pad && gone === null, 'the gamepad: D-pad chooses, A answers, Back leaves (the card says so)', J({ pd, q, gone }));
}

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
    const cont = cabPage.getByText('Continue · 繼續');
    // Auto-enter can take the setup screen away between seeing the button and clicking it.
    if (await cont.count()) await cont.click({ timeout: 5000 }).catch(() => {});
    await cabPage.evaluate(() => window.__vow.mine.command({ type: 'trainee', op: 'add', name: 'Fay Ng' }));
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1100 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('[data-quiz="dozer"]', { timeout: 120000 });
    const btns = await con.evaluate(() => ({ quiz: [...document.querySelectorAll('[data-quiz]')].map((b) => b.dataset.quiz), sign: !!document.querySelector('[data-sign="dozer:theory:1"]') }));
    await con.click('[data-quiz="truck"]');
    await until(cabPage, () => window.__vow.mine.quiz?.course === 'truck', 60000);
    await con.waitForFunction(() => /theory quiz on: question 1 \/ 5/.test(document.querySelector('#tsub').textContent), null, { timeout: 60000 }).catch(() => {});
    const sub = await con.evaluate(() => document.querySelector('#tsub').textContent);
    r.check(J(btns.quiz) === J(['dozer', 'truck']) && btns.sign && /theory quiz on: question 1 \/ 5 · 0 right/.test(sub), 'the console: Quiz beside Sign off; it puts the quiz on the cab card and follows it', J(btns) + sub);
    // Passed in the cab: the console shows theory done, by the quiz (nothing to undo).
    await cabPage.evaluate(() => {
      const m = window.__vow.mine;
      for (let i = 0; i < 5; i++) {
        while (m.quiz.sel !== m.quiz.question.answer) m.quiz.move(1);
        m.quizEvent('menuPick');
        m.quizEvent('menuPick');
      }
      m.quizEvent('menuPick');
    });
    await con.waitForFunction(() => document.querySelectorAll('.stage')[3]?.classList.contains('done'), null, { timeout: 60000 }).catch(() => {});
    const st = await con.evaluate(() => {
      const s = document.querySelectorAll('.stage')[3];
      return { cls: s?.className, detail: s?.querySelector('small')?.textContent, undo: !!s?.querySelector('button'), quiz: !!document.querySelector('[data-quiz="truck"]'), log: document.querySelector('#tlog li')?.textContent };
    });
    r.check(/done/.test(st.cls) && st.detail === 'quiz passed (100 %)' && !st.undo && !st.quiz && /Theory quiz/.test(st.log ?? ''), 'passed in the cab: the console shows the truck theory done by the quiz, in the log', J(st));
  } finally {
    await ctx.close();
  }
}

export async function quiz(page, r) {
  await logic(page, r);
  await cab(page, r);
  await consoleTab(page, r);
  await frames(page, 1);
}
