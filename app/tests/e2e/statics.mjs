// The excavator's statics and sensors (block E2): the arm's cylinders (no linkage passing over centre, the
// digging forces as ISO 6015 rates them, the holding pressures), the load chart (ISO 10567: tipping and
// hydraulic), the balance, the inclinometers and the swing angle; then in the cab: the pumps working against
// what the statics says, the load chart's warnings, the ground pushing back on a held boom.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';

export async function statics(page, r) {
  const m = await page.evaluate(async () => {
    const { ArmStatics, ExSensors, EX30_MASS, EX30_MASS_T, cylAreas } = await import('/src/scene/mine/statics.ts');
    const { EX30, bucketLinkage, bucketArm } = await import('/src/scene/mine/excavator30.ts');
    const { HYD } = await import('/src/scene/mine/hydraulics.ts');
    const mine = window.__vow.mine;
    const ex = mine.ex30;
    const keep = ex.group.matrix.clone();
    ex.group.matrix.identity();
    const st = new ArmStatics();
    st.relief = HYD.relief;
    const o = { mass: EX30_MASS_T, cw: EX30_MASS.counterweight.t };
    const span = (a, n) => Array.from({ length: n + 1 }, (_, i) => a[0] + ((a[1] - a[0]) * i) / n);
    const stand = { swing: 0, boom: 0.1, stick: 0.1, bucket: 0.6 };
    const pose = (p) => ex.setPose(p.swing, p.boom, p.stick, p.bucket);
    // Each cylinder's moment arm over its joint's whole travel (the others standing).
    o.arms = {};
    for (const j of ['boom', 'stick', 'bucket']) {
      o.arms[j] = span(EX30[j], 20).map((t) => {
        pose({ ...stand, [j]: t });
        st.update(ex, 0);
        return st.cyl[j].arm;
      });
    }
    const lens = span(EX30.bucket, 60).map((t) => bucketLinkage(t).length);
    o.bucketStroke = Math.max(...lens) / Math.min(...lens);
    o.curlPushes = span(EX30.bucket, 20).every((t) => bucketArm(t) > 0);
    // The digging forces (ISO 6015) at the cylinders' relief: the bucket's the most over its travel; the
    // stick's the most over its travel with the bucket turned to put the teeth furthest from the stick's pivot.
    o.iso = { bucket: 0, stick: 0 };
    const sp = ex.group.position.clone();
    const tp = ex.group.position.clone();
    for (const stick of span(EX30.stick, 14)) {
      let far = null;
      for (const bucket of span(EX30.bucket, 30)) {
        pose({ swing: 0, boom: -0.2, stick, bucket });
        const f = st.isoForces(ex, HYD.relief);
        o.iso.bucket = Math.max(o.iso.bucket, f.bucket);
        const d = ex.toothTip(tp).distanceTo(ex.stick.getWorldPosition(sp));
        if (!far || d > far.d) far = { d, f: f.stick };
      }
      o.iso.stick = Math.max(o.iso.stick, far.f);
    }
    // Holding the arm still: the boom's cylinders, empty and with 3 t, standing and stretched out.
    const hold = (p, t) => {
      pose(p);
      st.update(ex, t);
      return { boom: st.cyl.boom.head, stick: Math.max(st.cyl.stick.head, st.cyl.stick.rod), bucket: Math.max(st.cyl.bucket.head, st.cyl.bucket.rod) };
    };
    const reach = { swing: 0, boom: -0.1, stick: -0.4, bucket: 1.0 };
    o.hold = { stand0: hold(stand, 0), stand3: hold(stand, 3), reach0: hold(reach, 0), reach3: hold(reach, 3) };
    o.relief = HYD.relief;
    o.areas = { boom: cylAreas('boom'), stick: cylAreas('stick'), bucket: cylAreas('bucket') };
    // The load chart: the rated load at the bucket's pin, over the side and over the front, at ground level.
    const at = (R, H, swing) => {
      let best = null;
      for (const boom of span(EX30.boom, 60))
        for (const stick of span(EX30.stick, 50)) {
          pose({ swing, boom, stick, bucket: 0.6 });
          const p = ex.bucket.getWorldPosition(ex.group.position.clone());
          const e = (Math.hypot(p.x, p.z) - R) ** 2 + (p.y - H) ** 2;
          if (!best || e < best.e) best = { e, boom, stick };
        }
      pose({ swing, boom: best.boom, stick: best.stick, bucket: 0.6 });
      st.update(ex, 0);
      const s = st.stab;
      return { R: s.radius, H: s.height, rated: s.rated, tipping: s.tipping, hydraulic: s.hydraulic, limit: s.limit };
    };
    o.chart = { side3: at(3, 0, Math.PI / 2), side6: at(6, 0, Math.PI / 2), side9: at(9, 0, Math.PI / 2), front6: at(6, 0, 0) };
    // The balance: 3 t stretched out over the front moves the centre of gravity forward.
    pose(reach);
    st.update(ex, 0);
    o.cg0 = { z: st.stab.z, margin: st.stab.margin };
    st.update(ex, 3);
    o.cg3 = { z: st.stab.z, margin: st.stab.margin, edge: st.stab.edge };
    // The sensors: each link's inclinometer turns with its own joint and with those before it (they read
    // the horizon, not the joint); the noise.
    const sens = new ExSensors();
    const read = (p) => {
      pose(p);
      const n = 120;
      const acc = { boom: 0, stick: 0, bucket: 0, swing: 0, pitch: 0, roll: 0 };
      const all = [];
      for (let i = 0; i < n; i++) {
        sens.read(ex, 1 / 60);
        for (const k in acc) acc[k] += sens[k] / n;
        all.push(sens.boom);
      }
      const sd = Math.sqrt(all.reduce((a, v) => a + (v - acc.boom) ** 2, 0) / n);
      return { ...acc, sd };
    };
    const s0 = read(stand);
    const sBoom = read({ ...stand, boom: stand.boom + 0.1 });
    const sStick = read({ ...stand, stick: stand.stick + 0.1 });
    const sBucket = read({ ...stand, bucket: stand.bucket + 0.1 });
    const sSwing = read({ ...stand, swing: 0.5 });
    o.sens = { s0, dBoom: [sBoom.boom - s0.boom, sBoom.stick - s0.stick, sBoom.bucket - s0.bucket], dStick: [sStick.boom - s0.boom, sStick.stick - s0.stick], dBucket: [sBucket.stick - s0.stick, sBucket.bucket - s0.bucket], swing: sSwing.swing };
    // On a 10° slope, nose up: the upper's inclinometer reads it as pitch, and as roll with the upper swung 90°.
    ex.group.matrix.makeRotationX((10 * Math.PI) / 180);
    o.slope = { ahead: read(stand), side: read({ ...stand, swing: Math.PI / 2 }) };
    ex.group.matrix.copy(keep);
    mine.digger.pose(ex);
    return o;
  });
  const arm = (a) => ({ min: Math.min(...a.map(Math.abs)).toFixed(2), sign: a.every((v) => v > 0) ? '+' : a.every((v) => v < 0) ? '-' : '±' });
  const arms = { boom: arm(m.arms.boom), stick: arm(m.arms.stick), bucket: arm(m.arms.bucket) };
  r.check(m.mass > 29 && m.mass < 32 && m.cw > 5 && m.cw < 6.5, `its weight is the class's: ${m.mass.toFixed(1)} t in all, ${m.cw} t of counterweight`, J(m.mass));
  r.check(
    Object.values(arms).every((a) => a.sign !== '±') && +arms.boom.min >= 0.2 && +arms.stick.min >= 0.2 && +arms.bucket.min >= 0.15 && m.curlPushes && m.bucketStroke < 1.75,
    `no cylinder passes over centre over its joint's travel (least moment arms: boom ${arms.boom.min}, stick ${arms.stick.min}, bucket through its linkage ${arms.bucket.min} m); the bucket turns about 190° on a stroke of ${m.bucketStroke.toFixed(2)} × its length, curling on the head side`,
    J({ arms, stroke: m.bucketStroke }),
  );
  r.check(
    m.iso.bucket > 165 && m.iso.bucket < 215 && m.iso.stick > 120 && m.iso.stick < 170,
    `digging forces (ISO 6015, at the ${m.relief} bar relief) within the class's: bucket ${m.iso.bucket.toFixed(0)} kN, stick ${m.iso.stick.toFixed(0)} kN`,
    J(m.iso),
  );
  const H = m.hold;
  r.check(
    H.stand0.boom > 50 && H.stand0.boom < 130 && H.stand3.boom > H.stand0.boom + 40 && H.reach3.boom > H.reach0.boom + 30 && Math.max(H.reach3.boom, H.reach3.stick, H.reach3.bucket) < m.relief,
    `holding the arm still: the boom's head side ${H.stand0.boom.toFixed(0)} bar empty, ${H.stand3.boom.toFixed(0)} with 3 t; stretched out ${H.reach0.boom.toFixed(0)} → ${H.reach3.boom.toFixed(0)} bar, all under the relief`,
    J(H),
  );
  const C = m.chart;
  r.check(
    C.side6.rated > 5 && C.side6.rated < 9.5 && C.side9.rated > 2.5 && C.side9.rated < 6 && C.side3.rated > C.side6.rated && C.side6.rated > C.side9.rated && C.front6.rated > C.side6.rated,
    `the load chart at ground level (ISO 10567): over the side ${C.side3.rated.toFixed(1)} t at ${C.side3.R.toFixed(1)} m, ${C.side6.rated.toFixed(1)} t at ${C.side6.R.toFixed(1)} m, ${C.side9.rated.toFixed(1)} t at ${C.side9.R.toFixed(1)} m; over the front ${C.front6.rated.toFixed(1)} t at ${C.front6.R.toFixed(1)} m (${C.front6.limit})`,
    J(C),
  );
  r.check(
    m.cg3.z < m.cg0.z - 0.3 && m.cg3.margin <= m.cg0.margin,
    `3 t stretched out over the front moves the centre of gravity ${(m.cg0.z - m.cg3.z).toFixed(2)} m forward (${m.cg3.margin.toFixed(2)} m from the nearest edge of the tracks, the ${m.cg3.edge})`,
    J({ cg0: m.cg0, cg3: m.cg3 }),
  );
  const S = m.sens;
  const deg = 0.1 * (180 / Math.PI);
  const near = (a, b, e = 0.35) => Math.abs(Math.abs(a) - b) < e;
  r.check(
    S.dBoom.every((d) => near(d, deg)) && Math.abs(S.dStick[0]) < 0.2 && near(S.dStick[1], deg) && Math.abs(S.dBucket[0]) < 0.2 && near(S.dBucket[1], deg) && near(S.swing, 28.65, 0.3),
    `the inclinometers read each link against the horizon: the boom up 0.1 rad turns all three ${deg.toFixed(1)}°, the stick only the stick's and the bucket's... and the swing encoder ${S.swing.toFixed(1)}°`,
    J(S),
  );
  r.check(S.s0.sd > 0.005 && S.s0.sd < 0.15, `each reading carries a little noise, as a sensor's does (${S.s0.sd.toFixed(3)}° spread)`, J(S.s0));
  r.check(
    Math.abs(m.slope.ahead.pitch - 10) < 0.3 && Math.abs(m.slope.ahead.roll) < 0.3 && Math.abs(m.slope.side.roll + 10) < 0.3 && Math.abs(m.slope.side.pitch) < 0.3,
    `on a 10° slope the upper's inclinometer reads pitch ${m.slope.ahead.pitch.toFixed(1)}° facing up it, roll ${m.slope.side.roll.toFixed(1)}° swung across it`,
    J(m.slope),
  );

  // ---- In the cab ----
  await toasts(page);
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  await toasts(page);
  // The boom raised with the bucket empty, then with 3 t in it: the pumps work against more.
  const lift = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const go = (t) => {
      d.swing = 0;
      d.boom = 0.2;
      d.stick = 0.3;
      d.bucket = 1.2;
      d.fill = t > 0 ? 1.4 : 0;
      d.fillMass = t;
      mine.input.keys.add('ArrowUp');
      mine.simulate(cam, 0.8);
      const s = mine.state();
      mine.input.keys.delete('ArrowUp');
      mine.simulate(cam, 0.3);
      return { head: s.cylBoomHead, pump: s.pressure, rate: d.rate.boom, fill: s.fillMass };
    };
    const o = { empty: go(0), full: go(3) };
    d.fill = d.fillMass = 0;
    return o;
  });
  r.check(
    lift.full.head > lift.empty.head + 30 && lift.full.pump > lift.empty.pump + 20,
    `raising the boom, the pumps work against the boom cylinders' pressure: ${lift.empty.head} bar empty, ${lift.full.head} bar with 3 t (pumps ${lift.empty.pump} → ${lift.full.pump} bar)`,
    J(lift),
  );
  // Stretched out over the side with a heavy load: over the load chart, then near tipping; brought in, neither.
  const chart = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const at = (p, t) => {
      Object.assign(d, p);
      d.fill = 1.4;
      d.fillMass = t;
      mine.simulate(cam, 0.5);
      const s = mine.state();
      return { over: s.overLoad, tip: s.tipWarn, rated: s.ratedLoad, by: s.ratedBy, R: s.loadRadius, margin: s.stabMargin, edge: s.stabEdge, beep: mine.sp.beep, lines: mine.gs.card.lines.map((l) => l.text).filter((l) => /Load chart|TIPPING/.test(l)), toasts: window.__toasts.splice(0) };
    };
    const out = { swing: Math.PI / 2, boom: -0.05, stick: -0.4, bucket: 1.2 };
    const o = { light: at(out, 1), over: at(out, 9.5), tucked: at({ swing: Math.PI / 2, boom: 0.6, stick: 1.0, bucket: 1.2 }, 1), tipping: at(out, 12) };
    d.fill = d.fillMass = 0;
    d.swing = 0;
    mine.simulate(cam, 0.3);
    return o;
  });
  r.check(
    !chart.light.over && chart.over.over && !chart.over.tip && chart.over.beep === 1 && chart.over.lines.some((l) => /OVER/.test(l)) && chart.over.toasts.some((x) => /Over the load chart/.test(x)),
    `9.5 t stretched out ${chart.over.R.toFixed(1)} m over the side: over the load chart (rated ${chart.over.rated} t there, by ${chart.over.by}): the card, a toast and the beeper say so`,
    J(chart.over),
  );
  r.check(
    chart.tipping.tip && chart.tipping.beep === 2 && chart.tipping.edge !== 'front' && chart.tipping.lines.some((l) => /NEAR TIPPING/.test(l)) && chart.tipping.toasts.some((x) => /Near tipping/.test(x)),
    `12 t out there: the balance ${chart.tipping.margin} m from the ${chart.tipping.edge} edge of the tracks: NEAR TIPPING, the fast beep`,
    J(chart.tipping),
  );
  r.check(!chart.tucked.over && !chart.tucked.tip && chart.tucked.beep === 0, 'the arm brought in, the warnings stop', J(chart.tucked));
  // The boom pressed down on the ground: held at the relief, the ground pushing the teeth up lifts weight
  // off the tracks' front (the balance moves back).
  const pressDown = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    d.swing = 0;
    d.stick = 0.5;
    d.bucket = 0.2;
    d.boom = -0.3;
    mine.simulate(cam, 0.3);
    // Down until the teeth are on the ground.
    for (let i = 0; i < 40 && mine.state().tipY - mine.state().tipGround > 0.02; i++) {
      d.boom -= 0.02;
      mine.simulate(cam, 0.05);
    }
    const rest = mine.state();
    mine.input.keys.add('ArrowDown');
    mine.simulate(cam, 2.5);
    const s = mine.state();
    mine.input.keys.delete('ArrowDown');
    mine.simulate(cam, 0.5);
    return { rest: { cgZ: rest.cgZ, toothUp: rest.toothUp }, pressed: { blocked: s.blocked, relief: s.relief, toothUp: s.toothUp, cgZ: s.cgZ, margin: s.stabMargin, edge: s.stabEdge, head: s.cylBoomHead, rod: s.cylBoomRod } };
  });
  r.check(
    pressDown.pressed.blocked === 'ground' && pressDown.pressed.toothUp > 50 && pressDown.pressed.cgZ > pressDown.rest.cgZ + 0.2 && pressDown.pressed.rod > 150,
    `the boom pressed down on the ground: its rod side ${pressDown.pressed.rod} bar, the ground pushing the teeth up ${pressDown.pressed.toothUp} kN, the balance ${(pressDown.pressed.cgZ - pressDown.rest.cgZ).toFixed(2)} m back (the front of the tracks lightens)`,
    J(pressDown),
  );
}
