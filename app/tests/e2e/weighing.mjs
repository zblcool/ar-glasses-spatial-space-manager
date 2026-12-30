// The excavator's payload scale (block E3): each bucket weighed on the move, from the boom cylinders'
// pressures, while the boom lifts it steadily out of the dig; thrown out when the lift jerks; zeroed on the
// empty bucket; each weighed bucket tipped into the truck added to the truck's total, compared with what the
// truck itself carries; what is still to go and the last pass; a bucket tipped elsewhere not added, one that
// went in unweighed said so; the next truck.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';

export async function weighing(page, r) {
  await toasts(page);
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  await toasts(page);

  // A lift: the bucket curled, clear of the ground, holding `t` tonnes; the boom raised at `lever` (with the
  // swing at `swing`), steadily, until it has weighed it (or thrown it out); `jerk`: the lever let go for a
  // moment once it weighs.
  const setup = () =>
    page.evaluate(() => {
      const mine = window.__vow.mine;
      const d = mine.digger;
      const cam = window.__vow.camera;
      window.__lift = (t, { lever = 1, swing = 0, jerk = false } = {}) => {
        // (Each lift a new bucket: the last one gone, as if tipped out.)
        d.scale.emptied(false);
        d.swing = 0;
        d.boom = 0.3;
        // (The stick part in and the bucket curled right in: its opening level, the heap carried.)
        d.stick = -0.2;
        d.bucket = 1.7;
        d.fill = t > 0 ? Math.min(1.5, t / 1.7) : 0;
        d.fillMass = t;
        for (const j of Object.keys(d.rate)) d.rate[j] = 0;
        mine.drive({});
        mine.simulate(cam, 0.5);
        const ev = [];
        let cut = -1;
        for (let i = 0; i < 75; i++) {
          if (jerk && cut < 0 && d.scale.status === 'weighing') cut = i;
          const L = cut >= 0 && i < cut + 4 ? 0 : lever;
          mine.drive({ lift: L, steer: swing });
          mine.simulate(cam, 1 / 30);
          ev.push(...d.scaleEvents.splice(0));
          if (i > 3 && (d.scale.status === 'weighed' || d.scale.status === 'void')) break;
        }
        mine.drive({});
        mine.simulate(cam, 0.3);
        const s = d.scale;
        return { t, status: s.status, why: s.why, bucket: +s.bucket.toFixed(3), pending: s.pending, empty: +s.emptyRead.toFixed(3), voids: s.voids, boom: +d.boom.toFixed(2) };
      };
    });
  await setup();

  // The empty bucket: under the scale's empty mark (it reads the calibration bucket's difference), then zeroed with ",".
  const empty = await page.evaluate(() => window.__lift(0));
  await press(page, 'Comma');
  const zero = await page.evaluate(() => ({ tare: window.__vow.mine.digger.scale.tare, toasts: window.__toasts.splice(0) }));
  r.check(
    empty.status === 'idle' && empty.empty > 0.05 && empty.empty < 0.3 && Math.abs(zero.tare - empty.empty) < 1e-3 && zero.toasts.some((x) => /Scale zeroed: the empty bucket read 0\.\d\d t/.test(x)),
    `the empty bucket lifted: it reads ${empty.empty} t (the bucket it was calibrated with is lighter), not a load; "," zeroes it`,
    J({ empty, zero }),
  );

  // Smooth lifts, zeroed: each reading within a few per cent of what is in the bucket, at full lever, half,
  // and swinging as it lifts.
  const acc = await page.evaluate(() => {
    const o = [];
    for (const t of [0.6, 1.2, 2, 2.6, 3.4]) o.push(window.__lift(t));
    o.push({ ...window.__lift(1.6, { lever: 0.5 }), lever: 0.5 });
    o.push({ ...window.__lift(2.6, { lever: 0.7, swing: 1 }), lever: 0.7, swing: 1 });
    window.__vow.mine.digger.scale.emptied(false);
    return o;
  });
  const err = acc.map((a) => (a.bucket - a.t) / a.t);
  const worst = Math.max(...err.map(Math.abs));
  const mean = err.reduce((a, e) => a + Math.abs(e), 0) / err.length;
  r.check(
    acc.every((a) => a.status === 'weighed' && a.pending) && worst < 0.05 && mean < 0.03,
    `lifted steadily, each bucket weighs within ${(worst * 100).toFixed(1)}% (${(mean * 100).toFixed(1)}% on average): ${acc.map((a) => `${a.t} t → ${a.bucket.toFixed(2)}`).join(', ')}; at half lever and swinging as it lifts too`,
    J(acc),
  );

  // Jerked as it weighs: thrown out, and said; a full bucket can't be zeroed on.
  await toasts(page);
  const jerk = await page.evaluate(() => {
    const o = window.__lift(2.4, { jerk: true });
    const s = window.__vow.mine.state();
    return { ...o, card: window.__vow.mine.gs.card.lines.map((l) => l.text).filter((l) => /Scale/.test(l)), toasts: window.__toasts.splice(0), state: s.scaleStatus };
  });
  await press(page, 'Comma');
  const full = await page.evaluate(() => ({ tare: window.__vow.mine.digger.scale.tare, toasts: window.__toasts.splice(0) }));
  r.check(
    jerk.status === 'void' && jerk.why === 'jerk' && jerk.state === 'void' && jerk.toasts.some((x) => /Weighing void: the boom jerked/.test(x)) && jerk.card.some((l) => /bucket not weighed/.test(l)),
    'the boom jerked while it weighs: the weighing is thrown out, a toast and the card say so',
    J(jerk),
  );
  r.check(full.toasts.some((x) => /empty the bucket first/.test(x)) && Math.abs(full.tare - zero.tare) < 1e-6, '"," with a load in the bucket: it says to empty it first, the zero stays', J(full));

  // Into the truck (the loading drill's, parked on the cab's side): three weighed buckets, the truck's total
  // against what the truck itself carries; one dumped on the ground, not added; one jerked all the way, in
  // unweighed; the last pass; "." for the next truck.
  const truck = await page.evaluate(async () => {
    const { HEAP_Z, BODY } = await import('/src/scene/mine/adt.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const k = mine.truck;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    d.fill = d.fillMass = 0;
    d.scale.emptied(false);
    run(null, 0.5);
    mine.pickMenu('digload');
    run(null, 0.3);
    const body = mine.adt.group.getObjectByName('adt-body');
    const V = mine.ex30.mouth().constructor;
    const mid = body.localToWorld(new V(0, 1, HEAP_Z));
    const rel = Math.atan2(-(mid.x - d.x), -(mid.z - d.z)) - d.yaw;
    const top = body.localToWorld(new V(0, BODY.side, 0)).y;
    const card = () => mine.gs.card.lines.map((l) => l.text).filter((l) => /Scale|Last pass/.test(l));
    // Round to the truck with the bucket full and curled, over the middle of the body, then tip.
    const tipInto = (onTruck = true) => {
      let i = 0;
      while (mine.ex30.toothTip().y < top + 0.8 && i++ < 60) run({ lift: 1 }, 0.1);
      i = 0;
      const to = onTruck ? rel : rel - 0.9;
      // (Let go in time for the upper to stop there: its motor's torque against its inertia.)
      while (i++ < 400) {
        const w = Math.abs(d.rate.swing);
        if (to - d.swing <= (w * w) / (2 * Math.max(0.05, d.swingAlpha)) + w * 0.2) break;
        run({ steer: -1 }, 0.05);
      }
      i = 0;
      while (Math.abs(d.rate.swing) > 0.01 && i++ < 200) run(null, 0.05);
      run(null, 0.3);
      // (Where the load will come out, tipped: over the middle of the body.)
      const pourAt = () => {
        const m = mine.ex30;
        const b0 = d.bucket;
        let p = m.mouth();
        for (let b = b0; b >= -1.6; b -= 0.05) {
          m.setJoints(d.swing, d.boom, d.stick, b, false);
          m.group.updateMatrixWorld(true);
          if (m.mouthUp() < -0.1) {
            p = m.mouth();
            break;
          }
        }
        m.setJoints(d.swing, d.boom, d.stick, b0, false);
        m.group.updateMatrixWorld(true);
        return p;
      };
      const out = () => {
        const m = pourAt();
        return Math.hypot(m.x - d.x, m.z - d.z) - Math.hypot(mid.x - d.x, mid.z - d.z);
      };
      i = 0;
      while (onTruck && Math.abs(out()) > 0.12 && i++ < 80) run({ throttle: out() > 0 ? -1 : 1, lift: mine.ex30.toothTip().y < top + 0.6 ? 0.5 : 0 }, 0.05);
      run(null, 0.3);
      run({ tilt: 1 }, 3);
      run(null, 0.5);
    };
    const pass = (t, opts) => {
      const p0 = k.payload;
      const lift = window.__lift(t, opts);
      tipInto(opts?.onTruck ?? true);
      return { t, lift, into: +(k.payload - p0).toFixed(3), total: +d.scale.total.toFixed(3), passes: d.scale.passes, unweighed: d.scale.unweighed, toasts: window.__toasts.splice(0), card: card() };
    };
    window.__toasts.splice(0);
    const o = { start: { total: d.scale.total, target: d.scale.target, passes: d.scale.passes } };
    o.passes = [pass(2.2), pass(1.9), pass(2.5)];
    o.payload = +k.payload.toFixed(3);
    o.total = +d.scale.total.toFixed(3);
    o.ground = pass(2.0, { onTruck: false });
    // Lifted in jerks the whole way: never steady, never weighed.
    const p0 = k.payload;
    d.swing = 0;
    d.boom = 0.3;
    d.stick = -0.2;
    d.bucket = 1.7;
    d.fill = 1.2;
    d.fillMass = 2.0;
    for (let i = 0; i < 30; i++) run({ lift: i % 6 < 3 ? 1 : 0 }, 1 / 30);
    const jerky = d.scale.status;
    tipInto(true);
    o.unweighed = { status: jerky, into: +(k.payload - p0).toFixed(3), unweighed: d.scale.unweighed, total: +d.scale.total.toFixed(3), toasts: window.__toasts.splice(0), card: card() };
    // The last pass: a little under a mean bucket still to go.
    d.scale.target = Math.round(d.scale.total + 1.6);
    run(null, 0.2);
    o.last = { remaining: +d.scale.remaining.toFixed(2), lastPass: d.scale.lastPass, card: card() };
    o.state = (({ scaleTotal, scaleTarget, scalePasses, scaleUnweighed, scaleRemaining, scaleLast, scaleTare }) => ({ scaleTotal, scaleTarget, scalePasses, scaleUnweighed, scaleRemaining, scaleLast, scaleTare }))(mine.state());
    o.guide = mine.guideState().scale;
    return o;
  });
  const P = truck.passes;
  const each = P.map((p) => Math.abs(p.lift.bucket - p.into) / p.into);
  const vsTruck = Math.abs(truck.total - truck.payload) / truck.payload;
  r.check(
    truck.start.total === 0 && truck.start.target === 20 && P.every((p) => p.lift.status === 'weighed' && p.into > 0.9 * p.t) && P.map((p) => p.passes).join() === '1,2,3' && Math.max(...each) < 0.05 && vsTruck < 0.03,
    `three buckets weighed and tipped into the truck: the scale's total ${truck.total.toFixed(2)} t against the truck's own ${truck.payload.toFixed(2)} t (${(vsTruck * 100).toFixed(1)}%), each within ${(Math.max(...each) * 100).toFixed(1)}%`,
    J({ P: P.map((p) => ({ t: p.t, bucket: p.lift.bucket, into: p.into, total: p.total })), payload: truck.payload }),
  );
  r.check(
    P[2].card.some((l) => new RegExp(`truck ${truck.total.toFixed(1)} of 20 t, 3 passes · ${(20 - truck.total).toFixed(1)} t to go`).test(l)),
    `the card: ${P[2].card[0]}`,
    J(P[2].card),
  );
  const G = truck.ground;
  r.check(G.lift.status === 'weighed' && G.into < 0.05 && G.passes === 3 && Math.abs(G.total - truck.total) < 1e-6, `a weighed bucket tipped on the ground beside the truck is not added (still ${G.total.toFixed(1)} t, 3 passes)`, J(G));
  const U = truck.unweighed;
  r.check(
    U.status !== 'weighing' && U.into > 1 && U.unweighed === 1 && Math.abs(U.total - truck.total) < 1e-6 && U.toasts.some((x) => /went in unweighed/.test(x)) && U.card.some((l) => /\(\+1 unweighed\)/.test(l)),
    `lifted in jerks the whole way, the bucket goes in unweighed: the toast says the total is short, the card counts it (+1 unweighed)`,
    J(U),
  );
  const L = truck.last;
  r.check(
    L.lastPass !== null && Math.abs(L.lastPass - L.remaining) < 0.01 && L.card.some((l) => /^Last pass: \d\.\d t \(\d+% of a bucket\)/.test(l)) && truck.state.scaleLast > 0 && truck.guide === `${truck.total.toFixed(1)} / ${truck.state.scaleTarget} t`,
    `a little under a bucket to go: ${L.card.find((l) => /Last pass/.test(l))} · in the state and the key guide (${truck.guide})`,
    J({ L, state: truck.state, guide: truck.guide }),
  );
  await toasts(page);
  await press(page, 'Period');
  const next = await page.evaluate(() => {
    const s = window.__vow.mine.digger.scale;
    return { total: s.total, passes: s.passes, unweighed: s.unweighed, tare: s.tare, toasts: window.__toasts.splice(0) };
  });
  r.check(
    next.total === 0 && next.passes === 0 && next.unweighed === 0 && Math.abs(next.tare - zero.tare) < 1e-6 && next.toasts.some((x) => /Scale: next truck · the last one had \d+\.\d t/.test(x)),
    '"." for the next truck: the total and passes cleared, the zero kept',
    J(next),
  );
  // The scale's keys are the excavator's: in the dozer they say so.
  await pressUntil(page, 'Shift+M', () => window.__vow.mine.machine === 'dozer', 5000);
  await toasts(page);
  await press(page, 'Comma');
  const dozer = await toasts(page);
  r.check(dozer.some((x) => /payload scale's keys .* are the excavator's/.test(x)), '"," in the dozer: the scale is the excavator\'s', J(dozer));
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    if (mine.digLoad.active) mine.digLoad.active = false;
    mine.drive(null);
  });
}
