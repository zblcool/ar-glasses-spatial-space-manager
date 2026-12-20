// The pre-start walk-around (block 12, sop.ts): from the training menu, engine off, out in the chase view
// close to the dozer; go round it and look at each checkpoint until its AR ring fills; the card's count,
// the order the round suggests, and the end.
import { frames, until } from './lib.mjs';

const J = (o) => ' ' + JSON.stringify(o).slice(0, 600);

/** Aim the (mock) head so the camera looks at p (world): the head's yaw and pitch on top of the view's own. */
async function lookAt(page, p) {
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
  await frames(page, 3);
  await page.evaluate((p) => {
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
    Object.assign(window.__vow.mock, { yaw: dy, pitch: pitch - pitch0 });
  }, p);
  await frames(page, 2);
}

export async function walkaround(page, r) {
  const start = await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.vehicle.stopEngine?.();
    mine.vehicle.engine = 'off';
    const row = mine.menuItems().find((i) => i.id === 'walkaround');
    mine.pickMenu('walkaround');
    return { row: row?.label, active: mine.walk.active, mode: mine.view.mode, machine: mine.machine, n: mine.walk.proc.steps.length };
  });
  await frames(page, 6);
  const marks = await page.evaluate(() => {
    const g = window.__vow.mine.scene.getObjectByName('walkaround-marks');
    return { visible: g?.visible, rings: g?.children.length, overlay: g?.children[0]?.children[0]?.layers.mask };
  });
  r.check(start.active && start.mode === 'chase' && start.machine === 'dozer' && start.n === 10 && marks.visible && marks.rings === 10, `walk-around from the menu: out in the chase view beside the dozer, ten checkpoints ringed in AR`, J({ start, marks }));

  // Round the machine: for each step, go round to its side (the chase view's orbit), look at it, hold.
  const log = [];
  for (let i = 0; i < start.n; i++) {
    const at = await page.evaluate((i) => {
      const mine = window.__vow.mine;
      const s = mine.walk.proc.steps[i];
      const g = mine.dozer.group;
      g.updateMatrixWorld(true);
      const V = window.__vow.camera.position.constructor;
      const p = new V(...s.at).applyMatrix4(g.matrixWorld);
      return { p: p.toArray(), th: Math.atan2(s.normal[0], s.normal[2]) };
    }, i);
    // Which way round the orbit goes: try the step's bearing both ways, keep the one it can be seen from.
    let ok = false;
    for (const az of [at.th, -at.th]) {
      await page.evaluate((az) => {
        window.__vow.mine.view.chaseAz = az;
      }, az);
      await frames(page, 8);
      ok = await page.evaluate((i) => {
        const mine = window.__vow.mine;
        const g = mine.dozer.group;
        const cam = window.__vow.camera;
        cam.updateMatrixWorld(true);
        const V = cam.position.constructor;
        const eye = new V().setFromMatrixPosition(mine.view.cab.clone().multiply(cam.matrixWorld)).applyMatrix4(g.matrixWorld.clone().invert());
        return mine.walk.canSee(i, eye);
      }, i);
      if (ok) break;
    }
    await lookAt(page, at.p);
    await until(page, (i) => window.__vow.mine.walk.done[i], 15000, i);
    const st = await page.evaluate((i) => ({ done: window.__vow.mine.walk.done[i], count: window.__vow.mine.walk.count, toast: (window.__toasts ?? []).slice(-1)[0] }), i);
    log.push({ i, ok, ...st });
    if (i === 3) {
      const mid = await page.evaluate(() => {
        const g = window.__vow.mine.scene.getObjectByName('walkaround-marks');
        return g.children.map((m) => '#' + m.children[0].material.color.getHexString());
      });
      log.push({ colours: mid });
    }
  }
  const end = await page.evaluate(() => ({ finished: window.__vow.mine.walk.finished, active: window.__vow.mine.walk.active, took: window.__vow.mine.walk.endT - window.__vow.mine.walk.startT, row: window.__vow.mine.menuItems().find((i) => i.id === 'walkaround').value, toasts: (window.__toasts ?? []).filter((t) => /Walk-around|✓/.test(t)) }));
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
  const colours = log.find((l) => l.colours)?.colours ?? [];
  r.check(
    log.filter((l) => l.done).length === 10 && colours.slice(0, 4).every((c) => c === '#41f08a') && colours[4] === '#41f0ff' && colours.slice(5).every((c) => c === '#ffb21a'),
    'each checkpoint is checked by going round to its side and holding the gaze on it; the rings turn green, the next in the round cyan, the rest amber',
    J(log),
  );
  r.check(
    end.finished && !end.active && end.row === '✓ done' && end.toasts.some((t) => /^✓ Blade · 1 of 10 · next: Work lights/.test(t)) && end.toasts.some((t) => /^Walk-around done: 10 checks/.test(t)),
    `the toasts keep count and name the next; done in ${Math.round(end.took)} s, the menu row ticked`,
    J(end),
  );
  // Looking from the wrong side doesn't count: the far track from the near side.
  const wrong = await page.evaluate(async () => {
    const { SopRun, DOZER_WALKAROUND } = await import('/src/scene/mine/sop.ts');
    const V = window.__vow.camera.position.constructor;
    const run = new SopRun(DOZER_WALKAROUND);
    run.start(0);
    const i = DOZER_WALKAROUND.steps.findIndex((s) => s.id === 'track-r');
    const p = new V(...DOZER_WALKAROUND.steps[i].at);
    const fromLeft = new V(-6, 1.7, -0.4);
    const fromRight = new V(6, 1.7, -0.4);
    for (let k = 0; k < 30; k++) run.update(k * 0.1, 0.1, fromLeft, p.clone().sub(fromLeft).normalize());
    const left = run.done[i];
    // From the right, but looking 20° off it: not either.
    const off = p.clone().sub(fromRight).normalize().applyAxisAngle(new V(0, 1, 0), 0.35);
    for (let k = 0; k < 30; k++) run.update(k * 0.1, 0.1, fromRight, off);
    const offAxis = run.done[i];
    for (let k = 0; k < 10; k++) run.update(k * 0.1, 0.1, fromRight, p.clone().sub(fromRight).normalize());
    return { left, offAxis, right: run.done[i], far: run.canSee(i, new V(20, 1.7, 0)) };
  });
  r.check(!wrong.left && !wrong.offAxis && wrong.right && !wrong.far, 'only from its side, near enough and looked at squarely: the right track from the left, or 20° off, or 20 m away, does not count', J(wrong));
  await frames(page, 2);
}
