// The excavator's work face (block E8): a blasted muckpile on the -15 m bench (shot rock, loose, on the bench's
// rock floor, a few big rocks in it the bucket rides on), a truck bay each side of the excavator; trucks wait at
// the hold point and come in on the horn (one blast: the next backs into the free bay on the bucket's side; two:
// the loaded one pulls out and goes round the haul); a bucket dug from the muck and tipped goes into that truck
// and onto the scale; a trench staked out from a benchmark hub, its design taken with X by the hub; a spoil area.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';
const st = (page) => page.evaluate(() => window.__vow.mine.state());

/** The trucks as they are (fleet, state, bay, where, heading, payload). */
const trucks = (page) =>
  page.evaluate(() =>
    window.__vow.mine.face.trucks.map((q) => ({ fleet: q.fleet, state: q.state, bay: q.bay, x: +q.ai.k.x.toFixed(2), z: +q.ai.k.z.toFixed(2), yaw: +q.ai.k.yawF.toFixed(3), payload: +q.ai.k.payload.toFixed(2), shown: q.ai.model.group.visible })),
  );

/** Simulate (in the page) until a truck is in `state` (or `s` seconds pass); its record, and how long it took. */
const simUntil = (page, fleet, state, s) =>
  page.evaluate(
    ({ fleet, state, s }) => {
      const mine = window.__vow.mine;
      const cam = window.__vow.camera;
      const q = mine.face.trucks.find((t) => t.fleet === fleet);
      let t = 0;
      while (t < s && q.state !== state) {
        mine.drive(null);
        mine.simulate(cam, 0.5);
        t += 0.5;
      }
      return { t, state: q.state };
    },
    { fleet, state, s },
  );

export async function face(page, r) {
  await toasts(page);
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');

  // From the training menu: the excavator at its stand, square to the muckpile; the face laid out.
  const lay = await page.evaluate(async () => {
    const { FACE } = await import('/src/scene/mine/face.ts');
    const { GRAVEL, ROCK } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const g = mine.ground;
    const F = mine.face;
    window.__toasts.splice(0);
    const row = mine.menuItems().find((i) => i.id === 'face');
    mine.pickMenu('face');
    mine.simulate(window.__vow.camera, 0.3);
    const toeZ = FACE.stand.z + 2.47 + FACE.muck.gap;
    const acc = g.account(-FACE.muck.half - 1, toeZ - 0.5, FACE.muck.half + 1, toeZ + 14);
    const prof = [0, 1.5, 3, 4.5].map((dz) => +(g.height(0, toeZ + dz) - FACE.floor).toFixed(2));
    const slope = (Math.atan((prof[3] - prof[1]) / 3) * 180) / Math.PI;
    const rocks = F.group.children.flatMap((c) => (c.name === 'work-face-props' ? c.children.filter((o) => o.name === 'face-rock') : []));
    const hardOn = FACE.rocks.map(([x, z]) => +(mine.digSoil.hard(x, z) - g.height(x, z)).toFixed(2));
    const props = F.group.getObjectByName('work-face-props').children.map((o) => o.name);
    return {
      row: row ? { label: row.label, disabled: row.disabled ?? null } : null,
      st: (({ faceOn, faceTrucks, faceDesignShown }) => ({ faceOn, faceTrucks, faceDesignShown }))(mine.state()),
      at: { x: +d.x.toFixed(2), z: +d.z.toFixed(2), yaw: +d.yaw.toFixed(3), fill: d.fill },
      stand: FACE.stand,
      loose: +acc.loose.toFixed(0),
      prof,
      slope: +slope.toFixed(1),
      surface: g.surfaceAt(0, toeZ + 2).id,
      bank: g.bankAt(0, toeZ + 2).id,
      GRAVEL,
      ROCK,
      rocks: rocks.length,
      hardOn,
      stakes: F.marks.stakes.length,
      design: F.design && { kind: F.design.kind, depth: F.design.depth, bm: F.design.bm.map((v) => +v.toFixed(2)) },
      cones: props.filter((n) => n === 'spoil-cone').length,
      boards: props.filter((n) => n.startsWith('board-')),
      scale: { target: d.scale.target, total: d.scale.total },
      card: mine.gs.card.lines.map((l) => l.text).filter((l) => /^Work face/.test(l)),
      toasts: window.__toasts.splice(0),
    };
  });
  r.check(
    lay.row && !lay.row.disabled && lay.st.faceOn && Math.abs(lay.at.x - lay.stand.x) < 0.05 && Math.abs(lay.at.z - lay.stand.z) < 0.05 && Math.abs(lay.at.yaw - lay.stand.yaw) < 0.01 && lay.toasts.some((x) => /^The work face: dig the muckpile/.test(x)) && lay.card.length === 1,
    `the training menu's "${lay.row?.label}": the excavator at its stand square to the face, a toast and the card say what to do`,
    J(lay),
  );
  r.check(
    lay.loose > 250 && lay.prof[0] < 0.3 && lay.prof[3] > 2.2 && lay.slope > 25 && lay.slope < 37 && lay.surface === lay.GRAVEL && lay.bank === lay.ROCK,
    `the muckpile: ${lay.loose} m³ of shot rock lying loose on rock (the bench's floor blasted under it) against the face, its front at ${lay.slope}° (under its angle of repose), ${lay.prof[3]} m high 4.5 m in`,
    J(lay),
  );
  r.check(
    lay.rocks === 3 && lay.hardOn.every((h) => h > 0.3),
    `three big rocks in the muck, too big for the bucket: the teeth ride on them (${lay.hardOn.join(', ')} m over the muck)`,
    J(lay),
  );
  r.check(
    lay.design?.kind === 'trench' && lay.design.depth === 1.5 && lay.stakes >= 3 && lay.cones === 4 && lay.boards.includes('board-spoil') && lay.boards.includes('board-hold') && lay.st.faceDesignShown,
    `a trench staked out from its benchmark hub (${lay.stakes} stakes), the spoil area coned off and signed, the trucks' hold point signed`,
    J(lay),
  );
  const t0 = await trucks(page);
  r.check(
    t0[0].state === 'waiting' && t0[0].shown && Math.abs(t0[0].z - -43) < 0.3 && t0[1].state === 'coming' && t0[2].state === 'away' && !t0[2].shown && lay.scale.target === 38 && lay.scale.total === 0,
    `truck 31 waits at the hold point, 32 comes up behind, 33 is out on its haul; the scale set for ${lay.scale.target} t`,
    J({ t0, scale: lay.scale }),
  );

  // One blast, the bucket over to the west: truck 31 pulls past and backs into the west bay, square to the
  // excavator, its body a swing away.
  await page.evaluate(() => {
    const d = window.__vow.mine.digger;
    d.swing = -0.6;
    d.pose(window.__vow.mine.ex30);
    window.__toasts.splice(0);
  });
  await press(page, 'Space');
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.5));
  const called = await page.evaluate(() => ({ toasts: window.__toasts.splice(0), calls: window.__vow.mine.face.calls }));
  const t1 = await trucks(page);
  r.check(
    called.calls === 1 && t1[0].state === 'spotting' && t1[0].bay === -1 && called.toasts.some((x) => /^Truck 31 called: it pulls past and backs into the west bay/.test(x)),
    'one blast of the horn: truck 31 is called, to the bay on the bucket\'s side (west)',
    J({ called, t1 }),
  );
  const in1 = await simUntil(page, '31', 'loading', 60);
  // (Stopped, it straightens its hitch where it stands.)
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 3));
  const spot = await page.evaluate(async () => {
    const { HEAP_Z } = await import('/src/scene/mine/adt.ts');
    const { FACE, FaceSite } = await import('/src/scene/mine/face.ts');
    const mine = window.__vow.mine;
    const q = mine.face.trucks[0];
    const V = mine.ex30.mouth().constructor;
    const c = q.body.localToWorld(new V(0, 1, HEAP_Z));
    return { mid: [+c.x.toFixed(2), +c.z.toFixed(2)], want: [FaceSite.bayX(-1), FACE.stand.z], yaw: +q.ai.k.yawF.toFixed(3), yawR: +q.ai.k.yawR.toFixed(3), toasts: window.__toasts.splice(0), card: mine.gs.card.lines.map((l) => l.text).filter((l) => /^Work face/.test(l)) };
  });
  const off = Math.hypot(spot.mid[0] - spot.want[0], spot.mid[1] - spot.want[1]);
  r.check(
    in1.state === 'loading' && in1.t < 45 && off < 0.8 && Math.abs(spot.yaw) < 0.2 && Math.abs(spot.yaw - spot.yawR) < 0.08 && spot.toasts.some((x) => /^Truck 31 in the west bay: load it to 38 t/.test(x)) && /truck 31 west bay 0\.0 of 38 t/.test(spot.card[0] ?? ''),
    `it backs in (${in1.t} s): its body's middle ${off.toFixed(2)} m from the bay's mark, ${((Math.abs(spot.yaw) * 180) / Math.PI).toFixed(0)}° off square, straight; the card shows it`,
    J({ in1, spot }),
  );

  // A bucket dug from the muck (shot rock) and tipped over its body: into truck 31, and on the scale.
  const pass = await page.evaluate(async () => {
    const { HEAP_Z, BODY } = await import('/src/scene/mine/adt.ts');
    const { GRAVEL } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const q = mine.face.trucks[0];
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    // Dig: square to the face, the stick out, the bucket open; the boom down onto the pile, crowd and curl, lift.
    d.swing = 0;
    d.boom = 0.7;
    d.stick = 0.7;
    d.bucket = 0.3;
    d.fill = d.fillMass = 0;
    d.scale.emptied(false);
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    run({}, 0.3);
    let i = 0;
    while (!d.grounded && i++ < 16) run({ lift: -1 }, 0.25);
    run({ throttle: -1, lift: -0.3 }, 2);
    run({ throttle: -1, tilt: -0.6, lift: -0.2 }, 1.5);
    run({ throttle: -0.6, tilt: -1, lift: 0.3 }, 1.5);
    i = 0;
    while (mine.ex30.mouthUp() < 0.75 && d.bucket < 1.6 && i++ < 40) run({ tilt: -1, throttle: -0.3 }, 0.1);
    const dug = { fill: +d.fill.toFixed(2), mass: +d.fillMass.toFixed(2), soil: d.fillSoil, GRAVEL };
    // Curled right in, lift steadily clear of the pile (weighed on the way), the stick crowding in to keep the
    // mouth up (lifted with the stick out, the bucket tips forward and the heap runs over the lip); swing round
    // to the body, out over its middle, tip.
    const top = q.body.localToWorld(new (mine.ex30.mouth().constructor)(0, BODY.side, 0)).y;
    i = 0;
    while (d.bucket < 1.65 && i++ < 30) run({ tilt: -1 }, 0.1);
    const spill0 = d.spilled;
    i = 0;
    while (mine.ex30.toothTip().y < top + 2.2 && i++ < 100) run({ lift: 1, throttle: mine.ex30.mouthUp() < 0.8 ? -1 : 0 }, 0.1);
    run({}, 0.3);
    const weighedOnLift = d.scale.status;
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
    const weighed = d.scale.status;
    run({ tilt: 1 }, 3);
    run(null, 0.5);
    const s = mine.state();
    return {
      dug,
      swing: [+d.swing.toFixed(2), +to.toFixed(2)],
      weighed,
      weighedOnLift,
      spilled: +(d.spilled - spill0).toFixed(2),
      into: +(q.ai.k.payload - p0).toFixed(2),
      left: +d.fill.toFixed(2),
      scale: { total: +d.scale.total.toFixed(2), passes: d.scale.passes, target: d.scale.target },
      pourFleet: s.pourFleet,
      pouredTo: s.pouredTo,
      card: mine.gs.card.lines.map((l) => l.text).filter((l) => /^Into truck|^Work face|^Scale/.test(l)),
    };
  });
  r.check(
    pass.dug.fill > 0.6 && pass.dug.soil === pass.dug.GRAVEL && pass.spilled < 0.25 * pass.dug.fill && pass.into > 0.75 * pass.dug.mass && pass.pourFleet === '31' && pass.pouredTo === 'truck' && pass.card.some((l) => /^Into truck 31: payload \d/.test(l)),
    `a bucket of shot rock dug from the muck (${pass.dug.fill} m³, ${pass.dug.mass} t), lifted with the stick crowding in (${pass.spilled} m³ off the heap), swung round and tipped: ${pass.into} t into truck 31, its heap in its body; the card says so`,
    J(pass),
  );
  r.check(
    pass.scale.passes >= 1 && pass.scale.total > 0.8 * pass.dug.mass && pass.scale.target === 38,
    `the scale weighed it on the lift and added it to truck 31's total: ${pass.scale.total} of ${pass.scale.target} t, ${pass.scale.passes} pass`,
    J(pass),
  );

  // Two blasts: truck 31 leaves (loaded or not, the operator says), round past the bays and away east; the
  // scale starts again for the next.
  await page.evaluate(() => {
    window.__vow.mine.face.trucks[0].ai.k.payload = 37.6;
    window.__toasts.splice(0);
  });
  await press(page, 'Space', 2);
  await press(page, 'Space', 2);
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 0.5));
  const sent = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const s = mine.state();
    return { sent: s.faceSent, last: s.faceLastSent, toasts: window.__toasts.splice(0), scale: { total: mine.digger.scale.total, target: mine.digger.scale.target } };
  });
  const t2 = await trucks(page);
  r.check(
    sent.sent === 1 && Math.abs(sent.last - 37.6) < 0.01 && t2[0].state === 'leaving' && sent.toasts.some((x) => /^Truck 31 sent off with 37\.6 t/.test(x)) && sent.scale.total === 0 && sent.scale.target === 38,
    'two blasts: truck 31 is sent off with its 37.6 t (said), the scale ready for the next truck',
    J({ sent, t2 }),
  );
  const gone = await simUntil(page, '31', 'away', 50);
  const t3 = await trucks(page);
  r.check(gone.state === 'away' && !t3[0].shown, `it pulls out, turns east along the bench and is gone round the haul (${gone.t} s)`, J({ gone, t3 }));

  // Double-sided loading: one blast with the bucket to the east calls truck 32 to the east bay; while it is
  // loaded, one more calls truck 33 to the west bay; with both bays full, a third blast says so.
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    d.swing = 0.6;
    d.pose(mine.ex30);
    window.__toasts.splice(0);
  });
  await until(page, () => window.__vow.mine.face.waiting?.fleet === '32', 30000);
  await press(page, 'Space');
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.5));
  const in2 = await simUntil(page, '32', 'loading', 60);
  const t4 = await trucks(page);
  // (Truck 33 out on its haul at the start: back at the hold point by now, or soon.)
  const w33 = await page.evaluate(() => {
    const mine = window.__vow.mine;
    let t = 0;
    while (t < 80 && mine.face.waiting?.fleet !== '33') {
      mine.drive(null);
      mine.simulate(window.__vow.camera, 0.5);
      t += 0.5;
    }
    return { t, waiting: mine.face.waiting?.fleet ?? null };
  });
  await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.digger.swing = 0.6;
    mine.digger.pose(mine.ex30);
    window.__toasts.splice(0);
  });
  await press(page, 'Space');
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.5));
  const call3 = await page.evaluate(() => window.__toasts.splice(0));
  const in3 = await simUntil(page, '33', 'loading', 60);
  await press(page, 'Space');
  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 1.5));
  const full = await page.evaluate(() => ({ toasts: window.__toasts.splice(0), card: window.__vow.mine.gs.card.lines.map((l) => l.text).filter((l) => /^Work face/.test(l)) }));
  const t5 = await trucks(page);
  r.check(
    in2.state === 'loading' && t4[1].bay === 1 && w33.waiting === '33' && call3.some((x) => /^Truck 33 called: .* west bay/.test(x)) && in3.state === 'loading' && t5[2].bay === -1,
    `double-sided loading: truck 32 to the east bay (the bucket's side, ${in2.t} s), truck 33 back from its haul (${w33.t} s) to the other, west, while 32 is loaded`,
    J({ in2, t4, w33, call3, in3, t5 }),
  );
  r.check(
    full.toasts.some((x) => /^Both bays have a truck/.test(x)) && /truck 32 east bay .* · truck 33 west bay/.test(full.card[0] ?? ''),
    'with both bays full one blast calls no one (said); the card lists both trucks and their loads',
    J(full),
  );

  // The trench: the teeth rested by its hub, X takes its design into the guidance (its stakes now the
  // guidance's); ⇧X clears it, the design's stakes back.
  const bm = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const m = mine.ex30;
    const cam = window.__vow.camera;
    const D = mine.face.design;
    mine.teleport(D.bm[0] + 6.5, D.bm[2], Math.PI / 2);
    d.swing = 0;
    d.bucket = 0.9;
    const want = [D.bm[0] + 0.3, D.bm[2]];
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
    mine.drive(null);
    mine.simulate(cam, 1);
    boomFor(gy + 0.01);
    mine.simulate(cam, 0.3);
    window.__toasts.splice(0);
    const p = T();
    return { teeth: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], hub: D.bm.map((v) => +v.toFixed(2)), off: +best.e.toFixed(2) };
  });
  await press(page, 'x');
  const took = await page.evaluate(() => {
    const s = window.__vow.mine.state();
    return { toasts: window.__toasts.splice(0), st: (({ gradeSet, gradeKind, gradeDepth, gradeMissed, gradeStakes, faceDesignShown }) => ({ gradeSet, gradeKind, gradeDepth, gradeMissed, gradeStakes, faceDesignShown }))(s), bm: window.__vow.mine.grade.target?.bm };
  });
  r.check(
    took.st.gradeSet && took.st.gradeKind === 'trench' && took.st.gradeDepth === 1.5 && Math.abs(took.st.gradeMissed) < 0.1 && took.st.gradeStakes >= 3 && !took.st.faceDesignShown && took.toasts.some((x) => /^The trench's design taken from its hub: a trench 1\.4 m wide, 1\.50 m below/.test(x)) && Math.abs(took.bm[0] - bm.hub[0]) < 1e-6,
    `the teeth by the trench's hub (${bm.off} m off), X: its design taken into the guidance (a trench, 1.5 m deep), its stakes now the guidance's`,
    J({ bm, took }),
  );
  await press(page, 'Shift+X');
  const cleared = await page.evaluate(() => ({ toasts: window.__toasts.splice(0), set: window.__vow.mine.state().gradeSet, shown: window.__vow.mine.state().faceDesignShown }));
  r.check(!cleared.set && cleared.shown && cleared.toasts.some((x) => /^Grade target cleared.*the trench's or the batter's hub: its design/.test(x)), '⇧X: the target cleared, the designs\' stakes back by the trench and the bank', J(cleared));

  // Back to free work: the face packed up, its trucks gone; the menu no longer says "Now".
  const stop = await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.pickMenu('free');
    mine.simulate(window.__vow.camera, 0.3);
    const s = mine.state();
    return { on: s.faceOn, shown: mine.face.trucks.map((q) => q.ai.model.group.visible), group: mine.face.group.visible, now: mine.menuItems().find((i) => i.id === 'face').value };
  });
  r.check(!stop.on && stop.shown.every((v) => !v) && !stop.group && stop.now === '', 'free driving from the menu: the face packed up, its trucks gone', J(stop));
  await toasts(page);
}
