// The excavator's 2D grade guidance (block E7): a benchmark touched with the teeth, a target below it (flat,
// a slope, a trench) set with the keys; the cab monitor's GRADE page, the light bar on the post and the tone
// saying how far the teeth are above or below it, read from the angle sensors (within a few centimetres of
// the truth); the hub, the offset stakes marked with their cut and the offset line painted on the ground;
// moved, the readings go dark until the benchmark is touched again; cleared, the stakes pulled.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';
const st = (page) => page.evaluate(() => window.__vow.mine.state());
const info = (page) => page.evaluate(() => window.__vow.mine.gradeInfo());
const screen = (page) => page.evaluate(() => window.__vow.mine.monitorScreen());

/**
 * The teeth put where they are wanted (in the page): the stick at `stick` (or searched for, to reach the
 * world point `at`), the boom searched for so the teeth stand `over` m above `y`; then a moment for the
 * sensors and the display to settle.
 */
async function teeth(page, want) {
  return page.evaluate((w) => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const m = mine.ex30;
    const cam = window.__vow.camera;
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
      return T();
    };
    d.bucket = w.bucket ?? 0.9;
    let best = null;
    const sticks = w.at ? Array.from({ length: 71 }, (_, i) => -0.4 + i * 0.02) : [w.stick ?? 0.4];
    for (const s of sticks) {
      d.stick = s;
      const p = boomFor(w.y + w.over);
      const e = w.at ? Math.hypot(p.x - w.at[0], p.z - w.at[1]) : 0;
      if (!best || e < best.e) best = { e, stick: s, boom: d.boom };
    }
    d.stick = best.stick;
    boomFor(w.y + w.over);
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    mine.drive(null);
    mine.simulate(cam, w.settle ?? 1);
    // (Held there: the boom sinks a little under its own weight as the valves leak, put it back.)
    boomFor(w.y + w.over);
    mine.simulate(cam, 0.3);
    const p = T();
    return { off: best.e, teeth: [p.x, p.y, p.z], ground: mine.ground.height(p.x, p.z) };
  }, want);
}

export async function grade(page, r) {
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  // A flat earth pad round the excavator, facing along -Z; the target cleared, the settings back to new.
  const pad = await page.evaluate(async () => {
    const { SOIL } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const g = mine.ground;
    mine.teleport(-14, -6, 0);
    const cx = d.x;
    const cz = d.z;
    const h0 = g.height(cx, cz);
    g.sculpt(cx - 20, cz - 20, cx + 20, cz + 20, () => ({ firm: h0, loose: 0, soil: SOIL }));
    mine.teleport(cx, cz, 0);
    d.swing = 0;
    d.fill = d.fillMass = 0;
    mine.grade.clear();
    mine.gradeMarks.clear();
    Object.assign(mine.grade, { kind: 'flat', depth: 1, slope: 0, toneOn: true });
    return { cx, cz, h0 };
  });
  await toasts(page);

  // The teeth in the air: no benchmark there.
  await teeth(page, { y: pad.h0, over: 1.2 });
  await press(page, 'x');
  let t = await toasts(page);
  let s = await st(page);
  r.check(!s.gradeSet && t.some((x) => /^To set a benchmark, rest the teeth on the ground \(they are 1\.\d\d m above it\)/.test(x)), `X with the teeth in the air: no benchmark (${t[0]})`, J({ t, s: s.gradeSet }));

  // On the ground: X sets the benchmark there; the target 1 m below it, flat; the GRADE page.
  await teeth(page, { y: pad.h0, over: 0.02 });
  await press(page, 'x');
  t = await toasts(page);
  await teeth(page, { y: pad.h0, over: 0.02, settle: 0.6 });
  s = await st(page);
  let scr = await screen(page);
  let I = await info(page);
  r.check(
    s.gradeSet && s.gradeKind === 'flat' && Math.abs(s.gradeDepth - 1) < 1e-9 && s.gradeShown && Math.abs(s.gradeErr - 1) < 0.03 && Math.abs(s.gradeErr - s.gradeTrue) < 0.03 && s.gradeLamp === 0 && s.gradeTone === 0 &&
      scr.page === 'grade' && scr.texts.includes('FLAT') && scr.texts.includes('DEPTH 1.00 m') && scr.texts.some((x) => /^CUT (0\.9[7-9]|1\.0[0-3])$/.test(x)) &&
      t.some((x) => /^Benchmark set at the teeth, its hub and the stakes out · target flat, 1\.00 m below the benchmark/.test(x)),
    `X with the teeth on the ground: a benchmark there, the target flat 1.00 m below it; the monitor turns to GRADE: ${scr.texts.find((x) => /^CUT/.test(x))} m to dig (the teeth truly ${s.gradeTrue.toFixed(3)} m above it), the top lamp lit, no tone yet`,
    J({ s: { set: s.gradeSet, err: s.gradeErr, tr: s.gradeTrue, lamp: s.gradeLamp, tone: s.gradeTone }, page: scr.page, texts: scr.texts, t }),
  );
  // Staked out: the hub at the benchmark, four offset stakes off the pad's corners marked with their cut, the offset line painted round it.
  const bm = I.target.bm;
  const fr = (x, z) => {
    const ax = x - bm[0];
    const az = z - bm[2];
    return [ax * I.target.dir[0] + az * I.target.dir[1], -ax * I.target.dir[1] + az * I.target.dir[0]];
  };
  const offs = I.stakes.filter((k) => k.kind === 'offset');
  const corners = offs.map((k) => fr(k.x, k.z).map((v) => Math.round(Math.abs(v) * 100) / 100));
  const cutsRight = offs.every((k) => Math.abs(k.cut - (k.ground - (bm[1] - 1))) < 0.01 && k.label[0] === `C ${k.cut.toFixed(2)}` && k.label[1] === 'O/S 1.0');
  const ring = I.lines[0] ?? [];
  const ringOut = ring.every(([x, z]) => {
    const [a, c] = fr(x, z);
    return Math.abs(Math.max(Math.abs(a), Math.abs(c)) - 4) < 0.01;
  });
  r.check(
    I.stakes.length === 5 && I.stakes[0].kind === 'bm' && I.stakes[0].label[0] === 'BM' && offs.length === 4 && corners.every(([a, c]) => a === 4 && c === 4) && cutsRight && I.lines.length === 1 && ring.length > 30 && ringOut && I.paintOff < 0.005 && s.gradeStakes === 5,
    `staked out: the benchmark hub (blue top) with its lath, an offset stake 1 m off each of the pad's corners marked with its cut to the target (${offs.map((k) => k.label[0]).join(', ')} · O/S 1.0), the offset line painted round the pad 1 m outside it, on the ground (within ${(I.paintOff * 1000).toFixed(1)} mm)`,
    J({ stakes: I.stakes, corners, n: ring.length, off: I.paintOff }),
  );

  // [ ] the depth: deeper to 1.50, then up to the benchmark itself: on grade, the green lamp, the steady tone.
  for (let i = 0; i < 5; i++) await press(page, ']', 1);
  await teeth(page, { y: pad.h0, over: 0.02, settle: 0.6 });
  const s150 = await st(page);
  for (let i = 0; i < 15; i++) await press(page, '[', 1);
  await teeth(page, { y: bm[1], over: 0, settle: 0.6 });
  s = await st(page);
  I = await info(page);
  scr = await screen(page);
  const card = await page.evaluate(() => window.__vow.mine.gs.card.lines.map((l) => l.text ?? l));
  r.check(
    Math.abs(s150.gradeDepth - 1.5) < 1e-9 && Math.abs(s150.gradeErr - 1.5) < 0.03 && s.gradeDepth === 0 && Math.abs(s.gradeErr) < 0.03 && s.gradeLamp === 3 && s.gradeTone === 2 && I.bar[3] === '#3ddc84' && I.bar.filter((c, i) => i !== 3).every((c) => c !== '#ffb21a' && c !== '#ff4030') && scr.texts.includes('ON GRADE') && card.some((x) => /^Grade FLAT: on grade · 0\.00 m below the benchmark/.test(x)),
    `] five times: 1.50 m deep (${s150.gradeErr.toFixed(2)} m to dig); [ back up to 0.00 with the teeth on the benchmark: ON GRADE, the light bar's middle lamp green and only it, the steady tone, on the card too`,
    J({ s150: s150.gradeErr, s: { d: s.gradeDepth, e: s.gradeErr, lamp: s.gradeLamp, tone: s.gradeTone }, bar: I.bar, card }),
  );

  // The light bar's bands and the tone: above the target the amber lamps and beeps (faster as it nears), below it the red ones and fast beeps.
  const band = {};
  for (const [name, over, presses] of [
    ['far', 0.6, 0],
    ['above', 0.2, 0],
    ['near', 0.065, 0],
    ['under', 0.14, -2],
    ['below', 0, 0],
    ['deep', 0, -3],
  ]) {
    for (let i = 0; i < -presses; i++) await press(page, '[', 1);
    await teeth(page, { y: bm[1], over, settle: 0.6 });
    const q = await st(page);
    band[name] = { err: q.gradeErr, lamp: q.gradeLamp, tone: q.gradeTone, rate: q.gradeRate, bar: (await info(page)).bar };
  }
  for (let i = 0; i < 5; i++) await press(page, ']', 1);
  r.check(
    band.far.lamp === 0 && band.far.tone === 0 && band.above.lamp === 1 && band.above.tone === 1 && band.near.lamp === 2 && band.near.tone === 1 && band.near.rate > band.above.rate + 0.8 && band.under.lamp === 4 && band.under.tone === 3 && band.below.lamp === 5 && band.deep.lamp === 6 && band.deep.tone === 3 && band.near.bar[2] === '#ffb21a' && band.deep.bar[6] === '#ff4030',
    `the light bar and the tone: ${['far', 'above', 'near', 'under', 'below', 'deep'].map((k) => `${band[k].err >= 0 ? '+' : ''}${band[k].err.toFixed(2)} m lamp ${band[k].lamp}`).join(', ')} (top to bottom: amber above, green on grade, red below); beeps above, ${band.above.rate.toFixed(1)} a second 0.2 m up and ${band.near.rate.toFixed(1)} close to it, fast below, none from 0.5 m up`,
    J(band),
  );

  // From the angle sensors: within a few centimetres of where the teeth truly are, a little noise.
  const acc = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const out = [];
    for (let i = 0; i < 30; i++) {
      mine.simulate(cam, 0.1);
      const q = mine.state();
      out.push([q.gradeErr, q.gradeTrue]);
    }
    return out;
  });
  const dev = acc.map(([e, tr]) => e - tr);
  const mean = dev.reduce((a, b) => a + b, 0) / dev.length;
  const sd = Math.sqrt(dev.reduce((a, b) => a + (b - mean) ** 2, 0) / dev.length);
  r.check(dev.every((v) => Math.abs(v) < 0.03) && sd < 0.012 && sd > 0, `read from the angle sensors, not the world: within ${(Math.max(...dev.map(Math.abs)) * 100).toFixed(1)} cm of where the teeth truly are, ±${(sd * 1000).toFixed(1)} mm of noise`, J({ dev, sd }));

  // SLOPE: ' then ⇧] four times, +2.0 %: the target rises away from the machine; read out along the boom's reach.
  await press(page, "'");
  for (let i = 0; i < 4; i++) await press(page, 'Shift+BracketRight', 1);
  const sl = {};
  for (const [name, stick] of [
    ['in', -0.05],
    ['mid', 0.4],
    ['out', 0.75],
  ]) {
    await teeth(page, { y: bm[1], over: 0, stick, settle: 0.6 });
    const q = await st(page);
    sl[name] = { err: q.gradeErr, tr: q.gradeTrue, reach: q.gradeReach };
  }
  scr = await screen(page);
  const slope = (sl.in.err - sl.out.err) / (sl.out.reach - sl.in.reach);
  r.check(
    (await st(page)).gradeKind === 'slope' && Math.abs(slope - 0.02) < 0.005 && Math.abs(sl.out.err - sl.out.tr) < 0.03 && Math.abs(sl.in.err - sl.in.tr) < 0.03 && sl.out.reach - sl.in.reach > 2 && scr.texts.includes('SLOPE') && scr.texts.includes('SLOPE +2.0 %'),
    `' and ⇧] four times: SLOPE +2.0 %: the teeth level ${(sl.out.reach - sl.in.reach).toFixed(1)} m further out read ${((sl.in.err - sl.out.err) * 100).toFixed(1)} cm less to dig (${(slope * 100).toFixed(2)} %), each within ${(Math.max(Math.abs(sl.out.err - sl.out.tr), Math.abs(sl.in.err - sl.in.tr)) * 100).toFixed(1)} cm of the truth`,
    J({ sl, slope, texts: scr.texts }),
  );

  // ⇧' mutes the tone (the lamps go on); again, back on.
  await press(page, "Shift+Quote");
  await teeth(page, { y: bm[1], over: 0.065, stick: 0.4, settle: 0.6 });
  const mute = await st(page);
  await press(page, "Shift+Quote");
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 0.2));
  const unmute = await st(page);
  r.check(!mute.gradeToneOn && mute.gradeTone === 0 && mute.gradeLamp === 2 && unmute.gradeToneOn && unmute.gradeTone === 1, `⇧': the tone off, the light bar still lit (lamp ${mute.gradeLamp}); ⇧' again, on`, J({ mute: [mute.gradeToneOn, mute.gradeTone, mute.gradeLamp], unmute: [unmute.gradeToneOn, unmute.gradeTone] }));

  // TRENCH: ' again, 1.0 m deep: staked along its left side, the cut to its bottom and the offset to its centre line marked; the offset line painted along them.
  await press(page, "'");
  for (let i = 0; i < 10; i++) await press(page, ']', 1);
  I = await info(page);
  const tr = I.target;
  const dsg = await page.evaluate(([a, b]) => {
    const mine = window.__vow.mine;
    const t = mine.grade.target;
    const p = (al, ac) => [t.bm[0] + t.dir[0] * al - t.dir[1] * ac, t.bm[2] + t.dir[1] * al + t.dir[0] * ac];
    const [x0, z0] = p(a, 0);
    const [x1, z1] = p(a, b);
    return { mid: mine.gradeInfo(x0, z0).design, side: mine.gradeInfo(x1, z1).design, bottom: mine.gradeInfo(x1, z1).bottom };
  }, [3, 1.7]);
  const tst = I.stakes.filter((k) => k.kind === 'offset').map((k) => ({ ...k, f: fr(k.x, k.z) }));
  const line = I.lines[0] ?? [];
  r.check(
    tr.kind === 'trench' && Math.abs(tr.depth - 1) < 1e-9 && tst.length === 3 && tst.every((k, i) => Math.abs(k.f[0] - 4 * i) < 0.01 && k.f[1] < -1.5 && /^C \d\.\d\d$/.test(k.label[0]) && k.label[1] === `O/S ${(-k.f[1]).toFixed(1)} CL`) &&
      line.length > 20 && line.every(([x, z]) => Math.abs(fr(x, z)[1] - tst[0].f[1]) < 0.01) && Math.abs(dsg.side - dsg.bottom - 2) < 1e-6 && Math.abs(dsg.mid - dsg.bottom) < 1e-6,
    `' again: TRENCH 1.0 m deep, ${tst.length} stakes along its left side ${(-tst[0].f[1]).toFixed(1)} m off its centre line (${tst.map((k) => k.label.join(' ')).join(', ')}), the offset line painted along them; its sides rise at the batter (0.5 across per 1 down: 2.0 m up at 1.7 m off the middle)`,
    J({ tst, n: line.length, dsg }),
  );

  // Moved: tracked back 1.5 m onto ground 0.25 m higher: the readings go dark (they would be 0.25 m out);
  // the teeth on the hub again, X carries the benchmark over and they hold again.
  const moved = await page.evaluate(async (p) => {
    const { SOIL } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const [hx, hz] = mine.gradeInfo().heading;
    const nx = d.x - hx * 1.5;
    const nz = d.z - hz * 1.5;
    mine.ground.sculpt(nx - 3.4, nz - 3.4, nx + 3.4, nz + 3.4, () => ({ firm: p.h0 + 0.25, loose: 0, soil: SOIL }));
    mine.teleport(nx, nz, 0);
    mine.simulate(window.__vow.camera, 0.5);
    return mine.state();
  }, pad);
  scr = await screen(page);
  await teeth(page, { y: pad.h0, over: 0.3, settle: 0.5 });
  await press(page, 'x');
  const far = await toasts(page);
  const hub = await teeth(page, { y: bm[1], over: 0.005, at: [bm[0], bm[2]], settle: 0.4 });
  const before = await st(page);
  await press(page, 'x');
  t = await toasts(page);
  await teeth(page, { y: bm[1], over: 0.4, stick: 0.4, settle: 0.6 });
  const after = await st(page);
  r.check(
    moved.gradeMoved && !moved.gradeShown && moved.gradeLamp === -1 && moved.gradeTone === 0 && scr.texts.includes('MOVED') && Math.abs(before.gradeRaw - before.gradeTrue + 0.25) < 0.05 &&
      far.some((x) => /^Rest the teeth on the benchmark hub \(the blue top, \d+\.\d m from them\), then X/.test(x)) && hub.off < 0.3 &&
      t.some((x) => /^Benchmark touched again: the readings carried over/.test(x)) && !after.gradeMoved && after.gradeShown && Math.abs(after.gradeErr - after.gradeTrue) < 0.03 && Math.abs(after.gradeMissed) < 0.02,
    `tracked 1.5 m back onto ground 0.25 m higher: MOVED, the light bar and the tone dark (the readings would be ${(before.gradeRaw - before.gradeTrue).toFixed(2)} m out); X away from the hub: "${far.find((x) => /^Rest the teeth/.test(x))}"; the teeth on the hub, X: carried over, within ${(Math.abs(after.gradeErr - after.gradeTrue) * 100).toFixed(1)} cm of the truth again`,
    J({ moved: [moved.gradeMoved, moved.gradeShown, moved.gradeLamp], texts: scr.texts, before: [before.gradeRaw, before.gradeTrue], far, hub, t, after: [after.gradeMoved, after.gradeErr, after.gradeTrue, after.gradeMissed] }),
  );

  // ⇧X: cleared, the stakes pulled, the light bar dark, the GRADE page empty.
  await press(page, 'Shift+X');
  t = await toasts(page);
  s = await st(page);
  I = await info(page);
  scr = await screen(page);
  const guide = await page.evaluate(() => window.__vow.mine.guideState().grade);
  r.check(
    !s.gradeSet && s.gradeStakes === 0 && I.lines.length === 0 && s.gradeLamp === -1 && I.bar.every((c) => c !== '#ffb21a' && c !== '#3ddc84' && c !== '#ff4030') && scr.texts.includes('NO TARGET') && guide === '' && t.some((x) => /^Grade target cleared, its stakes pulled/.test(x)),
    `⇧X: the target cleared, its stakes pulled and the paint gone, the light bar dark, the GRADE page says NO TARGET`,
    J({ s: [s.gradeSet, s.gradeStakes, s.gradeLamp], bar: I.bar, texts: scr.texts, guide, t }),
  );

  // In the dozer the keys say whose they are.
  await pressUntil(page, 'Shift+M', () => window.__vow.mine.machine === 'dozer', 5000);
  await toasts(page);
  await press(page, ']');
  const dz = await toasts(page);
  await pressUntil(page, 'Shift+M', inDigger, 5000);
  await toasts(page);
  r.check(dz.some((x) => /^The grade guidance's keys \(\[ \] and '\) are the excavator's/.test(x)), `in the dozer, ] says it is the excavator's key (${dz[0]})`, J(dz));
}
