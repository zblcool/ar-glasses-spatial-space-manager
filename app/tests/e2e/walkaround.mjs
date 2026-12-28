// The pre-start walk-around (block 12, sop.ts): from the training menu, engine off, out on foot beside the
// dozer at eye height; go round it, look at each checkpoint until its AR ring fills, report it (1 OK,
// 2 fault); faults planted on the machine; the card's count, the order the round suggests, the score.
import { frames, press, until } from './lib.mjs';

const J = (o) => ' ' + JSON.stringify(o).slice(0, 600);

/**
 * Aim the (mock) head so the camera looks at p (world): the head's yaw and pitch on top of the view's own,
 * refined a few times (the view's frame is pitched a little, so a big turn of the head is not just added).
 */
async function lookAt(page, p) {
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
  await frames(page, 3);
  for (let k = 0; k < 4; k++) {
    const off = await page.evaluate((p) => {
      const cam = window.__vow.camera;
      cam.updateMatrixWorld(true);
      // The camera in the mine: the view's frame on the head's.
      const e = window.__vow.mine.view.cab.clone().multiply(cam.matrixWorld).elements;
      const f = [-e[8], -e[9], -e[10]];
      const pos = [e[12], e[13], e[14]];
      const deg = 180 / Math.PI;
      const yaw0 = Math.atan2(-f[0], -f[2]) * deg;
      const pitch0 = Math.asin(Math.max(-1, Math.min(1, f[1]))) * deg;
      const d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
      const yaw = Math.atan2(-d[0], -d[2]) * deg;
      const pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])) * deg;
      let dy = yaw - yaw0;
      dy = ((dy + 540) % 360) - 180;
      const m = window.__vow.mock;
      Object.assign(m, { yaw: m.yaw + dy, pitch: m.pitch + (pitch - pitch0) });
      return Math.abs(dy) + Math.abs(pitch - pitch0);
    }, p);
    await frames(page, 2);
    if (off < 0.5) break;
  }
}

/** Where step i is in the mine, and the bearing round the machine (the view's frame of it) it faces. */
async function stepAt(page, i) {
  return page.evaluate((i) => {
    const mine = window.__vow.mine;
    const w = mine.walks[mine.machine];
    const s = w.run.proc.steps[i];
    w.root.updateMatrixWorld(true);
    const V = window.__vow.camera.position.constructor;
    const m = w.frames[i].matrixWorld;
    const p = new V(...s.at).applyMatrix4(m);
    const n = new V(...s.normal).transformDirection(m).transformDirection(mine.walkFrame(mine.machine).clone().invert());
    return { id: s.id, p: p.toArray(), th: n.lengthSq() > 1e-9 ? Math.atan2(n.x, n.z) : null };
  }, i);
}

/**
 * Round the machine you are on: for each step, walk round to its side, look at it, hold, report (`say`:
 * the reports other than OK, by step id). `snap(i)`: the ring colours after step i too.
 */
export async function round(page, say, snap = () => false) {
  const n = await page.evaluate(() => window.__vow.mine.walk.proc.steps.length);
  const log = [];
  for (let i = 0; i < n; i++) {
    const at = await stepAt(page, i);
    // Walk round to the step's bearing (or a little either side of it, for a corner; any for a step seen
    // from every side: the nearest to the last), keep where it can be seen from.
    let ok = false;
    const here = await page.evaluate(() => window.__vow.mine.view.chaseAz);
    const th = at.th ?? here;
    for (const az of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2].map((d) => th + d)) {
      await page.evaluate((az) => {
        window.__vow.mine.view.chaseAz = az;
        window.__vow.mine.view.walkGap = 1;
      }, az);
      await frames(page, 8);
      ok = await page.evaluate((i) => {
        const mine = window.__vow.mine;
        const cam = window.__vow.camera;
        cam.updateMatrixWorld(true);
        const V = cam.position.constructor;
        const eye = new V().setFromMatrixPosition(mine.view.cab.clone().multiply(cam.matrixWorld));
        return mine.walk.canSee(i, eye);
      }, i);
      if (ok) break;
    }
    await lookAt(page, at.p);
    await until(page, (i) => window.__vow.mine.walk.pending === i, 15000, i);
    const asked = await page.evaluate(() => ({ toast: (window.__toasts ?? []).slice(-1)[0], card: window.__vow.mine.card(window.__vow.mine.t).lines[0]?.text, flag: window.__vow.mine.input.walkReport, guide: window.__vow.mine.guideState().walk }));
    await press(page, say[at.id] ? 'Digit2' : 'Digit1', 3);
    await until(page, (i) => window.__vow.mine.walk.done[i], 5000, i);
    const st = await page.evaluate((i) => ({ done: window.__vow.mine.walk.done[i], count: window.__vow.mine.walk.count, report: window.__vow.mine.walk.reports[i], toast: (window.__toasts ?? []).slice(-1)[0] }), i);
    log.push({ i, id: at.id, ok, asked: i < 2 ? asked : undefined, ...st });
    if (snap(i)) {
      const mid = await page.evaluate(() => {
        const mine = window.__vow.mine;
        return mine.walks[mine.machine].marks.children.map((m) => '#' + m.children[0].material.color.getHexString());
      });
      log.push({ colours: mid });
    }
  }
  return log;
}

export async function walkaround(page, r) {
  const start = await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.vehicle.stopEngine?.();
    mine.vehicle.engine = 'off';
    const row = mine.menuItems().find((i) => i.id === 'walkaround');
    mine.pickMenu('walkaround');
    const planted = mine.walk.faulty.filter(Boolean).length;
    // Again with the faults this test reports on: a leaking hose and the extinguisher in the red.
    mine.startWalkaround(['hoses-l', 'extinguisher']);
    return { row: row?.label, active: mine.walk.active, mode: mine.view.mode, walking: !!mine.view.walking, machine: mine.machine, n: mine.walk.proc.steps.length, planted };
  });
  await frames(page, 6);
  const foot = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    cam.updateMatrixWorld(true);
    const V = cam.position.constructor;
    const e = new V().setFromMatrixPosition(mine.view.cab.clone().multiply(cam.matrixWorld));
    const ck = (n) => mine.walks.dozer.checks.groups.some((g) => g.getObjectByName(n)?.visible);
    return {
      eyeUp: +(e.y - mine.heightAt(e.x, e.z)).toFixed(2),
      off: +Math.hypot(e.x - mine.vehicle.x, e.z - mine.vehicle.z).toFixed(2),
      shown: mine.walks.dozer.checks.shown,
      leak: ck('check-hoses-l-fault'),
      extRed: ck('check-extinguisher-fault'),
      extOk: ck('check-extinguisher-ok'),
      fuelOk: ck('check-fuel-ok'),
      fuelLow: ck('check-fuel-fault'),
    };
  });
  r.check(
    start.walking && foot.eyeUp > 1.6 && foot.eyeUp < 1.8 && foot.off > 4 && foot.off < 9 && start.planted >= 1 && start.planted <= 2 && foot.leak && foot.extRed && !foot.extOk && foot.fuelOk && !foot.fuelLow,
    `on foot: the eye ${foot.eyeUp} m over the ground, ${foot.off} m from the dozer's middle; one or two faults planted at random (${start.planted}), the chosen ones shown on the machine`,
    J({ start, foot }),
  );
  const marks = await page.evaluate(() => {
    const g = window.__vow.mine.scene.getObjectByName('walkaround-marks-dozer');
    return { visible: g?.visible, rings: g?.children.length, overlay: g?.children[0]?.children[0]?.layers.mask };
  });
  r.check(start.active && start.mode === 'chase' && start.machine === 'dozer' && start.n === 10 && marks.visible && marks.rings === 10, `walk-around from the menu: out of the cab beside the dozer, ten checkpoints ringed in AR`, J({ start, marks }));

  // Round the machine: for each step, walk round to its side, look at it, hold, report. The reports: the
  // leak found, the extinguisher missed (reported OK), a false alarm at the fuel tank.
  const say = { 'hoses-l': '2', fuel: '2' };
  const log = await round(page, say, (i) => i === 3);
  const end = await page.evaluate(() => {
    const w = window.__vow.mine.walk;
    return {
      finished: w.finished,
      active: w.active,
      took: w.endT - w.startT,
      score: w.score(),
      row: window.__vow.mine.menuItems().find((i) => i.id === 'walkaround').value,
      toasts: (window.__toasts ?? []).filter((t) => /Walk-around|✓|⚠|1 OK/.test(t)),
      card: window.__vow.mine.card(window.__vow.mine.t),
    };
  });
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
  const colours = log.find((l) => l.colours)?.colours ?? [];
  r.check(
    log.filter((l) => l.done).length === 10 && /^Blade: 1 OK · 2 fault$/.test(log[0].asked?.toast ?? '') && log[0].asked?.flag && log[0].asked?.guide === 'Report' && colours.slice(0, 4).every((c) => c === '#41f08a') && colours[4] === '#41f0ff' && colours.slice(5).every((c) => c === '#ffb21a'),
    'each checkpoint is checked by walking round to its side and holding the gaze on it, then reported (1 / 2); the rings turn green, the next in the round cyan, the rest amber',
    J(log),
  );
  r.check(
    end.finished && !end.active && end.row === '✓ done' && end.toasts.some((t) => /^✓ Blade: OK · 1 of 10 · next: Work lights/.test(t)) && end.toasts.some((t) => /^⚠ Lift cylinder hoses, left: fault reported/.test(t)) && end.toasts.some((t) => /^Walk-around done: 10 checks .* faults found 1 of 2 · 1 false alarm · score 55\/100/.test(t)),
    `the toasts keep count and name the next; done in ${Math.round(end.took)} s, the menu row ticked`,
    J({ ...end, card: undefined }),
  );
  const lines = (end.card?.lines ?? []).map((l) => l.text);
  r.check(
    end.score.found === 1 && end.score.missed === 1 && end.score.falseAlarms === 1 && end.score.score === 55 && lines.some((t) => /^Missed: Fire extinguisher's gauge in the red/.test(t)) && lines.some((t) => /^Found: Oil leaking from a lift cylinder hose/.test(t)) && lines.some((t) => /^False alarm: Fuel tank was OK/.test(t)),
    'scored on the reports: the leak found, the extinguisher missed (−35), a false alarm at the fuel tank (−10): 55; the card says which',
    J({ score: end.score, title: end.card?.title, lines }),
  );
  // U from the walk: into the cab.
  await press(page, 'KeyU', 3);
  const cab = await page.evaluate(() => ({ mode: window.__vow.mine.view.mode, walking: !!window.__vow.mine.view.walking }));
  r.check(cab.mode === 'cab' && !cab.walking, 'U from the walk-around: into the cab', J(cab));
  // Looking from the wrong side doesn't count: the far track from the near side.
  const wrong = await page.evaluate(async () => {
    const { SopRun, DOZER_WALKAROUND } = await import('/src/scene/mine/sop.ts');
    const V = window.__vow.camera.position.constructor;
    const run = new SopRun(DOZER_WALKAROUND);
    run.start(0);
    const report = () => run.pending >= 0 && run.report(0, 'ok');
    const i = DOZER_WALKAROUND.steps.findIndex((s) => s.id === 'track-r');
    const p = new V(...DOZER_WALKAROUND.steps[i].at);
    const fromLeft = new V(-4.5, 1.7, -0.4);
    const fromRight = new V(4.5, 1.7, -0.4);
    for (let k = 0; k < 30; k++) run.update(k * 0.1, 0.1, fromLeft, p.clone().sub(fromLeft).normalize());
    const left = run.done[i];
    // From the right, but looking 20° off it: not either.
    const off = p.clone().sub(fromRight).normalize().applyAxisAngle(new V(0, 1, 0), 0.35);
    for (let k = 0; k < 30; k++) run.update(k * 0.1, 0.1, fromRight, off);
    const offAxis = run.done[i];
    for (let k = 0; k < 10; k++) run.update(k * 0.1, 0.1, fromRight, p.clone().sub(fromRight).normalize());
    const seen = run.pending === i;
    report();
    return { left, offAxis, seen, right: run.done[i], far: run.canSee(i, new V(6, 1.7, -0.4)), near: run.canSee(i, new V(4.5, 1.7, -0.4)) };
  });
  r.check(!wrong.left && !wrong.offAxis && wrong.seen && wrong.right && !wrong.far && wrong.near, 'only from its side, near enough and looked at squarely: the right track from the left, or 20° off, or 4.6 m away, does not count (3.1 m does)', J(wrong));

  // The truck's and the excavator's: from the menu on each, every fault they have planted, each found.
  for (const [machine, n, prop] of [['truck', 9, 'lights'], ['excavator', 8, 'boom-hoses']]) {
    const st = await page.evaluate((machine) => {
      const mine = window.__vow.mine;
      mine.switchMachine(machine, true);
      const k = machine === 'truck' ? mine.truck : mine.digger;
      k.stopEngine?.();
      k.engine = 'off';
      const row = mine.menuItems().find((i) => i.id === 'walkaround');
      const ids = mine.walk.proc.steps.filter((s) => s.fault).map((s) => s.id);
      mine.startWalkaround(ids);
      const w = mine.walks[machine];
      const seen = (id, v) => w.checks.groups.some((g) => g.getObjectByName(`check-${id}-${v}`)?.visible);
      return { machine: mine.machine, row: row?.label, ids, shown: w.checks.shown, active: mine.walk.active, walking: !!mine.view.walking, n: mine.walk.proc.steps.length, faultOn: seen(ids[0], 'fault'), okOff: !seen(ids[0], 'ok') };
    }, machine);
    await frames(page, 6);
    const foot = await page.evaluate(() => {
      const mine = window.__vow.mine;
      const cam = window.__vow.camera;
      cam.updateMatrixWorld(true);
      const V = cam.position.constructor;
      const e = new V().setFromMatrixPosition(mine.view.cab.clone().multiply(cam.matrixWorld));
      return +(e.y - mine.heightAt(e.x, e.z)).toFixed(2);
    });
    r.check(
      st.machine === machine && st.active && st.walking && st.n === n && st.row === `Pre-start walk-around · ${machine}` && st.shown.length === st.ids.length && st.ids.includes(prop) && st.faultOn && st.okOff && foot > 1.6 && foot < 1.8,
      `the ${machine}'s walk-around from the menu: on foot beside it (eye ${foot} m up), ${n} checkpoints, its faults planted on it (${st.ids.join(', ')})`,
      J({ st, foot }),
    );
    const say = Object.fromEntries(st.ids.map((id) => [id, '2']));
    const log = await round(page, say);
    const end = await page.evaluate(() => {
      const w = window.__vow.mine.walk;
      return { finished: w.finished, score: w.score(), title: window.__vow.mine.card(window.__vow.mine.t).title };
    });
    await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
    r.check(
      log.filter((l) => l.done).length === n && end.finished && end.score.found === st.ids.length && end.score.missed === 0 && end.score.falseAlarms === 0 && end.score.score === 100 && end.title === `WALK-AROUND · ${n} OF ${n}`,
      `round the ${machine}: each checkpoint seen from its side (the parts on its moving units with them), every fault found: 100`,
      J({ end, log: log.map((l) => [l.id, l.ok, l.report]) }),
    );
    await press(page, 'KeyU', 3);
  }
  // An assessed run: a walk-around finished since it began ticks its walk-around check; one before it does not.
  const assess = await page.evaluate(async () => {
    const A = await import('/src/scene/mine/assessment.ts');
    const tick = (walked) => {
      const a = new A.Assessment();
      const o = { t: 10, dt: 0.1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, v: 0, gear: 1, lift: 0, tilt: 0, ripper: 0, load: 0, rpm: 0, engine: 'off', driving: false, blocked: 'none', headYaw: 0, headPitch: 0, view: 'chase', orbit: null, walked: null, displayWatched: false, cameraWatched: false, belt: false, horn: false, lights: false, dark: false, edge: Infinity, person: Infinity, bladeGap: 1, faults: { hydraulic: false, overheat: false }, hit: null, drill: null, machine: 'dozer', body: 0, limit: Infinity, zone: '', gas: 0, brakePedal: 0, dir: 0, retarder: false, loaded: false };
      a.start(10, o, false);
      o.walked = walked;
      for (let k = 0; k < 5; k++) {
        o.t += 0.1;
        a.update(o);
      }
      return a.checks.find((c) => c.id === 'walkaround').done;
    };
    return { after: tick(10.2), before: tick(4), never: tick(null) };
  });
  // The key guide's 1 / 2 row says when a report is awaited.
  const guide = await page.evaluate(() => window.__vow.mine.guideState().walk);
  r.check(assess.after && !assess.before && !assess.never && guide === '', 'an assessed run takes a walk-around finished since it began as its walk-around check (not one from before); the key guide lists 1 / 2', J({ assess, guide }));
  // Back on the dozer, as the next sections expect.
  await page.evaluate(() => window.__vow.mine.switchMachine('dozer', true));
  await frames(page, 2);
}
