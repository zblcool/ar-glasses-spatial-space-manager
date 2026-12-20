// The after-action review (block 4 of the roadmap): the replay's marks, jumps, speeds and notes
// (assessment.ts straight from the dev server), then in the cab: Space, ← →, ↑ ↓ and R on a
// replay, the instructor console's controls and notes, the free camera, saving the record with the
// notes, and leaving the replay.
import { frames, press, pressUntil, toasts, until } from './lib.mjs';

const J = (x) => JSON.stringify(x);

/**
 * A made-up run in the page (window.__aarRec): the dozer 60 s along the east training yard, with
 * deductions at 10 s (minor), 25 s (major) and 40 s (moderate) and an info line at 12 s.
 */
async function makeRun(page) {
  return page.evaluate(async () => {
    const A = await import('/src/scene/mine/assessment.ts');
    const m = window.__vow.mine;
    const a = new A.Assessment();
    a.operator = 'Review test';
    const o = {
      t: 0, dt: 0.1, x: 50, y: 0, z: -8.75, yaw: -Math.PI / 2, pitch: 0, roll: 0, speed: 0, v: 0, gear: 1, lift: 0, tilt: 0, ripper: 0, load: 0, rpm: 800,
      engine: 'running', driving: true, blocked: 'none', headYaw: 0, headPitch: 0, view: 'cab', orbit: null, walked: null, displayWatched: false, cameraWatched: false,
      belt: true, horn: false, lights: false, dark: false, edge: Infinity, person: Infinity, bladeGap: 1, faults: { hydraulic: false, overheat: false },
      hit: null, drill: null, machine: 'dozer', body: 0, limit: Infinity, zone: '', gas: 0, brakePedal: 0, dir: 1, retarder: false, loaded: false,
    };
    a.start(0, o, false);
    for (let i = 0; i < 600; i++) {
      o.t += 0.1;
      o.x = 50 + (i / 600) * 20;
      o.y = m.terrain.height(o.x, o.z);
      o.speed = 0.33;
      a.update(o);
    }
    const rec = a.end(o);
    const ev = (t, severity, text, rule = 'test') => ({ t, rule, severity, text, x: 50 + t / 3, z: -8.75 });
    rec.events = [ev(10, 'minor', 'Minor slip'), ev(12, 'info', 'Something noted', 'instructor'), ev(25, 'major', 'Major slip'), ev(40, 'moderate', 'Moderate slip')];
    window.__aarRec = rec;
    window.__aarObs = o;
    return { duration: rec.duration, samples: rec.track.length };
  });
}

/** The replay on its own: marks, jumps, speeds, notes, the CSV. */
async function logic(page, r) {
  const made = await makeRun(page);
  r.check(made.duration >= 59 && made.samples > 100, 'a 60 s run recorded to review', J(made));
  const res = await page.evaluate(async () => {
    const A = await import('/src/scene/mine/assessment.ts');
    const rec = structuredClone(window.__aarRec);
    const p = new A.Replay(rec);
    const out = {};
    out.marks = p.marks().map((m) => `${m.t} ${m.kind}`);
    // Paused: the clock stands; playing at 2×: one second is two.
    p.step(1, []);
    out.paused = p.t;
    p.playing = true;
    p.step(1, []);
    out.played = p.t;
    p.playing = false;
    // ↓ ↓ ↑ ↓ ↓ ↓: to 3 s before each mark, back, on, and nothing past the last.
    p.seek(0);
    const at = () => +p.t.toFixed(2);
    const seq = [];
    for (const d of [1, 1, -1, 1, 1, 1]) {
      const m = p.jump(d);
      seq.push(m ? `${m.t}@${at()}` : `none@${at()}`);
    }
    out.jumps = seq;
    // R: 2× → 4× → 0.5× → 1× → 2×.
    out.rates = [p.nextRate(), p.nextRate(), p.nextRate(), p.nextRate()];
    // Notes: at the moment, where the machine was; kept in time order; passed like events.
    p.seek(30);
    const n = p.annotate('Look back before reversing');
    p.seek(5);
    p.annotate('Good walk-round');
    out.note = { t: n.t, x: +n.x.toFixed(1), notes: p.notes.map((x) => x.t), inRecord: rec.notes.length };
    out.marksWithNotes = p.marks().map((m) => `${m.t} ${m.kind}`);
    p.seek(29);
    p.playing = true;
    p.rate = 1;
    const passed = [];
    p.step(2, passed);
    out.passed = passed.map((e) => e.text);
    out.csv = A.Assessment.csv(rec).split('\n').filter((l) => /,note,/.test(l));
    // On a live run: a note while it runs is in its record; none once it is over.
    const live = new A.Assessment();
    const o = { x: 3, z: 4 };
    live.annotate(o, 'Before the start');
    live.start(0, { ...window.__aarObs, t: 0, x: 3, z: 4 }, false);
    live.annotate(o, 'Watch the crest');
    out.live = live.record().notes.map((x) => x.text);
    return out;
  });
  r.check(J(res.marks) === J(['10 minor', '25 major', '40 moderate']), 'the marks: each deduction (not the info lines), in time order', J(res.marks));
  r.check(res.paused === 0 && Math.abs(res.played - 2) < 1e-6, 'paused, the replay waits; playing at 2×, a second is two', J([res.paused, res.played]));
  r.check(J(res.jumps) === J(['10@7', '25@22', '10@7', '25@22', '40@37', 'none@37']), 'jumps land 3 s before each mark, both ways; none past the last', J(res.jumps));
  r.check(J(res.rates) === J([4, 0.5, 1, 2]), 'R cycles 0.5× · 1× · 2× · 4×', J(res.rates));
  r.check(res.note.t === 30 && Math.abs(res.note.x - 60) < 0.6 && J(res.note.notes) === J([5, 30]) && res.note.inRecord === 2, 'a note: at its moment, where the machine was, in time order, in the record', J(res.note));
  r.check(res.marksWithNotes.includes('5 note') && res.marksWithNotes.includes('30 note') && res.marksWithNotes.length === 5, 'notes are marks on the timeline too', J(res.marksWithNotes));
  r.check(res.passed.some((t) => /✎ Look back before reversing/.test(t)), 'a note shows on the card as the replay passes it', J(res.passed));
  r.check(res.csv.length === 2 && res.csv.some((l) => /instructor/.test(l) && /Look back before reversing/.test(l)), 'the CSV has the notes as rows', J(res.csv));
  r.check(J(res.live) === J(['Watch the crest']), 'a note on a live run is kept (and not before it starts)', J(res.live));
}

const rp = () => {
  const p = window.__vow.mine.replay;
  return p ? { t: +p.t.toFixed(2), playing: p.playing, rate: p.rate, notes: p.notes.length } : null;
};

/** In the cab: the keys, the console, the free camera, saving, leaving. */
async function cab(page, r) {
  // A note during a real run reaches its record.
  await press(page, 'g', 4);
  const live = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.command({ type: 'note', text: 'Watch the crest' });
    return { notes: m.assessment.notes.length, snap: m.snapshot().assessment?.notes.map((n) => n.text) };
  });
  await press(page, 'g', 4);
  const kept = await page.evaluate(() => window.__vow.mine.lastRecord?.notes?.map((n) => n.text));
  r.check(live.notes === 1 && J(live.snap) === J(['Watch the crest']) && J(kept) === J(['Watch the crest']), 'the console notes a live run: in the snapshot and its record', J(live) + J(kept));

  // The made-up run, replayed (as "Replay a file…" does).
  await toasts(page);
  await page.evaluate(() => window.__vow.mine.command({ type: 'replayRecord', record: structuredClone(window.__aarRec) }));
  await until(page, () => !!window.__vow.mine.replay);
  await frames(page, 3);
  let s = await page.evaluate(() => {
    const m = window.__vow.mine;
    const v = m.replayView();
    return { on: !!m.replay, playing: m.replay?.playing, mode: m.view.mode, marks: v?.marks.length, panel: window.__vow.replayPanel.root.visible };
  });
  const t0 = await toasts(page);
  r.check(s.on && s.playing && s.mode === 'chase' && s.marks === 3 && s.panel, 'a file replays: playing, from behind, 3 marks, the timeline panel up', J(s));
  r.check(t0.some((x) => /Space pause · ← → 5 s · ↑ ↓ marks · R speed · U free camera/.test(x)), 'the replay says its keys', J(t0));

  // Space: pause (the clock stands), and play.
  await press(page, ' ');
  const a = await page.evaluate(rp);
  await frames(page, 10);
  const b = await page.evaluate(rp);
  r.check(!a.playing && a.t === b.t, 'Space pauses the replay (and not the horn)', J([a, b]));
  await press(page, ' ');
  r.check((await page.evaluate(rp)).playing, 'Space again: playing', '');
  await press(page, ' ');

  // ← →: 5 s; ↓ ↑: the marks (3 s before each).
  await page.evaluate(() => window.__vow.mine.command({ type: 'replayCtl', seek: 1 }));
  await frames(page, 2);
  await press(page, 'ArrowRight');
  const f = await page.evaluate(rp);
  await press(page, 'ArrowLeft');
  const bk = await page.evaluate(rp);
  r.check(Math.abs(f.t - 6) < 0.05 && Math.abs(bk.t - 1) < 0.05, '→ on 5 s, ← back 5 s', J([f, bk]));
  await toasts(page);
  await press(page, 'ArrowDown');
  const d1 = await page.evaluate(rp);
  await press(page, 'ArrowDown');
  const d2 = await page.evaluate(rp);
  await press(page, 'ArrowUp');
  const u1 = await page.evaluate(rp);
  const tj = await toasts(page);
  r.check(Math.abs(d1.t - 7) < 0.05 && Math.abs(d2.t - 22) < 0.05 && Math.abs(u1.t - 7) < 0.05, '↓ ↓ ↑: to the next marks and back', J([d1, d2, u1]));
  r.check(tj.some((x) => /Next: 0:25 major · Major slip/.test(x)) && tj.some((x) => /Previous: 0:10/.test(x)), 'each jump says the mark', J(tj));
  await press(page, 'r');
  r.check((await page.evaluate(rp)).rate === 4, 'R: faster (2× → 4×)', J(await page.evaluate(rp)));

  // The console: notes, seek, step, jump, speed, play.
  const c = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.command({ type: 'note', text: 'Good look back' });
    m.command({ type: 'note', text: 'Take this out' });
    const two = m.replay.notes.length;
    m.command({ type: 'unnote', i: 1 });
    const snap = m.snapshot().replay;
    const kinds = m.replayView().marks.map((x) => x.kind);
    m.command({ type: 'replayCtl', seek: 30 });
    const seek = m.replay.t;
    m.command({ type: 'replayCtl', step: -5 });
    const step = m.replay.t;
    m.command({ type: 'replayCtl', jump: 1 });
    const jump = m.replay.t;
    m.command({ type: 'replayCtl', rate: 1 });
    m.command({ type: 'replayCtl', play: true });
    const playing = m.replay.playing;
    m.command({ type: 'replayCtl', play: false });
    return { two, notes: snap.notes.map((n) => `${n.t} ${n.text}`), marks: snap.marks.length, kinds, seek, step, jump, rate: m.replay.rate, playing, paused: !m.replay.playing };
  });
  r.check(c.two === 2 && J(c.notes) === J(['7 Good look back']) && c.marks === 4 && c.kinds.includes('note'), 'the console adds a note at the moment (and takes one out); it is a mark', J(c));
  r.check(c.seek === 30 && c.step === 25 && c.jump === 37 && c.rate === 1 && c.playing && c.paused, 'the console seeks, steps, jumps, sets the speed, plays and pauses', J(c));

  // U to the free camera: W flies it, the machines stay put, no "replay is playing" hint.
  await toasts(page);
  for (let i = 0; i < 4 && (await page.evaluate(() => window.__vow.mine.view.mode)) !== 'free'; i++) await press(page, 'u', 4);
  const tf = await toasts(page);
  const p0 = await page.evaluate(() => {
    const m = window.__vow.mine;
    const p = m.view.freePos;
    return { mode: m.view.mode, x: p.x, y: p.y, z: p.z, vx: m.vehicle.x, flying: m.input.flying, free: m.replayView().free };
  });
  r.check(p0.mode === 'free' && p0.flying && p0.free && tf.some((x) => /Free camera · W A S D fly/.test(x)), 'U in the replay reaches the free camera', J(p0) + J(tf));
  await page.keyboard.down('w');
  await until(page, (p) => Math.hypot(window.__vow.mine.view.freePos.x - p.x, window.__vow.mine.view.freePos.z - p.z) > 1.5, 60000, p0);
  await page.keyboard.up('w');
  await page.keyboard.down('e');
  await until(page, (p) => window.__vow.mine.view.freePos.y > p.y + 0.5, 60000, p0);
  await page.keyboard.up('e');
  await frames(page, 2);
  const p1 = await page.evaluate(() => {
    const m = window.__vow.mine;
    const p = m.view.freePos;
    return { x: p.x, y: p.y, z: p.z, vx: m.vehicle.x, drv: m.input.driving, t: m.replay.t };
  });
  const tw = await toasts(page);
  const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  r.check(moved > 1.5 && p1.y > p0.y + 0.5 && Math.abs(p1.vx - p0.vx) < 1e-6 && !p1.drv, 'W flies the free camera forward, E up; the machine stays put', J({ moved, p0, p1 }));
  r.check(!tw.some((x) => /replay is playing/.test(x)), 'flying: no "replay is playing" hints', J(tw));

  // Saved during the review: the record with its notes.
  const saved = await page.evaluate(() => {
    const m = window.__vow.mine;
    let got = null;
    const o = m.onRecord;
    m.onRecord = (rec, csv) => (got = { notes: rec.notes.map((n) => n.text), csv: /Good look back/.test(csv) });
    m.command({ type: 'save' });
    m.onRecord = o;
    return got;
  });
  r.check(saved && J(saved.notes) === J(['Good look back']) && saved.csv, 'saving during the review: the record and CSV with the notes', J(saved));

  // ⇧G: out of the replay, out of the free camera; the free camera is not in the views any more.
  await pressUntil(page, 'Shift+G', () => !window.__vow.mine.replay);
  await frames(page, 3);
  s = await page.evaluate(() => {
    const m = window.__vow.mine;
    return { on: !!m.replay, mode: m.view.mode, freeOk: m.view.freeOk, panel: window.__vow.replayPanel.root.visible, flying: m.input.flying };
  });
  r.check(!s.on && s.mode !== 'free' && !s.freeOk && !s.panel && !s.flying, '⇧G stops: back from the free camera, the panel gone', J(s));
  const modes = [];
  for (let i = 0; i < 4; i++) {
    await press(page, 'u', 3);
    modes.push(await page.evaluate(() => window.__vow.mine.view.mode));
  }
  r.check(!modes.includes('free'), 'outside a replay, U has no free camera', J(modes));
}

export async function aar(page, r) {
  await logic(page, r);
  await cab(page, r);
}
