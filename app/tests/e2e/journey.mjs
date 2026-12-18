// Journeys through the mine with real keys and a fake gamepad, looking for dead ends:
// places where a trainee is stuck, or a key does nothing without saying why.
import { frames, holdFrames, holdUntil, moving, openMine, padPress, press, pressUntil, running, state, still, toasts } from './lib.mjs';

// Page conditions, as expressions.
const machineIs = (m) => `window.__vow.mine.machine === '${m}'`;
const haulOn = 'window.__vow.mine.haul.active';
const drillIs = (i) => `window.__vow.mine.training.current === ${i}`;
const J = (s) => JSON.stringify(s);

/** Take the controls and drive off (engine started, selector F for the truck), until moving. */
async function driveOff(page, truck) {
  await press(page, 'Enter');
  await page.waitForFunction(running, null, { timeout: 60000 }).catch(() => {});
  if (truck) await press(page, 'e');
  await page.keyboard.down('w');
  await page.waitForFunction(moving, null, { timeout: 60000, polling: 100 }).catch(() => {});
}

export const SECTIONS = {
  async truck(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    let s = await state(page);
    r.check(s.m === 'truck', 'M climbs into the truck', J(s));
    await pressUntil(page, 't', haulOn);
    s = await state(page);
    r.check(s.haul === 'toLoader' && Math.abs(s.kx - 14) < 1, 'T parked starts the haul drill at its start', J(s));
    await driveOff(page, true);
    s = await state(page);
    r.check(s.drv && s.v > 0.5, 'Enter, E, W: the truck moves', J(s));
    await press(page, 'm');
    await page.keyboard.up('w');
    s = await state(page);
    r.check(s.m === 'truck', 'M while moving is refused', J(s));
    await holdUntil(page, 's', still);
    await pressUntil(page, 'm', machineIs('dozer'));
    s = await state(page);
    r.check(s.m === 'dozer' && !s.haul, 'stopped, M back to the dozer (the haul stops)', J(s));
    await pressUntil(page, 'm', machineIs('truck'));
    await pressUntil(page, 't', haulOn);
    s = await state(page);
    r.check(s.m === 'truck' && s.haul === 'toLoader', 'M, T again: the haul starts again', J(s));
    await press(page, 'Shift+T', 4);
    s = await state(page);
    r.check(s.haul === 'toLoader' && Math.abs(s.kx - 14) < 1, '⇧T starts the haul over', J(s));
    // N with the accelerator: the card says how to go.
    await toasts(page);
    await press(page, 'Enter');
    await page.waitForFunction(running, null, { timeout: 60000 }).catch(() => {});
    await holdFrames(page, 'w', 6);
    const t = await toasts(page);
    r.check(t.some((x) => /Selector in N/.test(x)), 'gas in N: the hint says E / Q', J(t));
  },

  async mix(page, r) {
    await pressUntil(page, 't', drillIs(0));
    let s = await state(page);
    r.check(s.drill === 0 && s.m === 'dozer', 'dozer T parked starts drill 1', J(s));
    await pressUntil(page, 'm', machineIs('truck'));
    s = await state(page);
    r.check(s.m === 'truck', 'M from a drill to the truck', J(s));
    await pressUntil(page, 't', haulOn);
    s = await state(page);
    r.check(s.haul === 'toLoader' && s.drill === -1, 'T in the truck: haul on, dozer drill off', J(s));
    await pressUntil(page, 'm', machineIs('dozer'));
    s = await state(page);
    r.check(s.m === 'dozer' && !s.haul, 'M back to the dozer (the haul stops)', J(s));
    await pressUntil(page, 't', drillIs(0));
    s = await state(page);
    r.check(s.drill === 0, 'T in the dozer again: drill 1', J(s));
    const start = await state(page);
    await driveOff(page, false);
    await frames(page, 6);
    await page.keyboard.up('w');
    await holdUntil(page, 's', still, 20000);
    await press(page, 'Backspace', 4);
    s = await state(page);
    r.check(s.drill === 0 && Math.hypot(s.dx - start.dx, s.dz - start.dz) < 0.5, '⌫ during a drill: back to the drill start', J(s));
  },

  async pad(page, r) {
    await page.evaluate(() => (window.__padOn = true));
    await frames(page, 3);
    await padPress(page, 3); // Y
    await page.waitForFunction(machineIs('truck'), null, { timeout: 30000 }).catch(() => {});
    let s = await state(page);
    r.check(s.m === 'truck', 'pad Y parked: into the truck', J(s));
    await padPress(page, 1); // B
    await page.waitForFunction(haulOn, null, { timeout: 30000 }).catch(() => {});
    s = await state(page);
    r.check(s.haul === 'toLoader', 'pad B parked in the truck starts the haul', J(s));
    await padPress(page, 9); // Start
    s = await state(page);
    r.check(s.drv, 'pad Start takes the controls', J(s));
    await padPress(page, 1, 4);
    s = await state(page);
    r.check(s.haul === 'toLoader', 'pad B driving: the haul (again)', J(s));
    await padPress(page, 9);
    s = await state(page);
    r.check(!s.drv, 'pad Start parks', J(s));
    await padPress(page, 8, 4); // Back
    s = await state(page);
    r.check(Math.abs(s.kx - 14) < 1 && s.haul === 'toLoader', 'pad Back parked: back to the drill start, haul on', J(s));
    await padPress(page, 3); // Y
    await page.waitForFunction(machineIs('dozer'), null, { timeout: 30000 }).catch(() => {});
    s = await state(page);
    r.check(s.m === 'dozer', 'pad Y parked: back to the dozer', J(s));
    await padPress(page, 1);
    await page.waitForFunction(drillIs(0), null, { timeout: 30000 }).catch(() => {});
    s = await state(page);
    r.check(s.drill === 0, 'pad B parked in the dozer: drill 1', J(s));
  },

  async assess(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    await press(page, 'g', 4);
    let s = await state(page);
    r.check(s.assess, 'G starts an assessed run in the truck', J(s));
    await pressUntil(page, 't', haulOn);
    s = await state(page);
    r.check(s.assess && s.haul === 'toLoader', 'T during the run starts the haul (the run goes on)', J(s));
    await driveOff(page, true);
    await page.keyboard.up('w');
    await holdUntil(page, 's', still);
    await press(page, 'Escape');
    await press(page, 'g', 4);
    s = await state(page);
    r.check(!s.assess, 'G ends the run', J(s));
    await pressUntil(page, 'Shift+G', () => !!window.__vow.mine.replay);
    s = await state(page);
    r.check(s.replay, '⇧G replays it', J(s));
    await toasts(page);
    await press(page, 't', 4);
    s = await state(page);
    const t = await toasts(page);
    r.check(s.replay && s.drill === -1 && t.some((x) => /replay is playing/.test(x)), 'T during the replay: held back, with a hint', J(s) + J(t));
    await press(page, 'm', 4);
    s = await state(page);
    r.check(s.m === 'truck' && s.replay, 'M during the replay: held back', J(s));
    await pressUntil(page, 'Shift+G', () => !window.__vow.mine.replay);
    s = await state(page);
    r.check(!s.replay, '⇧G stops the replay', J(s));
    await press(page, 'Enter');
    await press(page, 'e');
    await holdUntil(page, 'w', moving);
    s = await state(page);
    r.check(s.drv && s.v > 0.3, 'after the replay the truck drives again', J(s));
  },

  async tipped(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    await page.evaluate(() => {
      const m = window.__vow.mine;
      m.tipped = true;
      m.tipT = 5;
    });
    await press(page, 'm', 4);
    let s = await state(page);
    r.check(s.m === 'truck', 'M refused while rolled over', J(s));
    await pressUntil(page, 't', haulOn);
    s = await state(page);
    r.check(s.haul === 'toLoader' && !s.tipped, 'T while rolled over: recovered, the haul starts', J(s));
    await page.evaluate(() => {
      const m = window.__vow.mine;
      m.tipped = true;
      m.tipT = 5;
    });
    await press(page, 'Backspace', 4);
    s = await state(page);
    r.check(!s.tipped, '⌫ recovers', J(s));
  },

  async site(page, r) {
    await page.evaluate(async () => {
      const m = window.__vow.mine;
      const buf = await (await fetch('sites/pad-design.xml')).arrayBuffer();
      await m.loadSite('pad-design.xml', buf);
    });
    await frames(page, 4);
    await toasts(page);
    await press(page, 'm', 4);
    let s = await state(page);
    r.check(s.m === 'dozer' && s.site, 'M on a site: refused (the truck is in the pit)', J(s));
    await press(page, 't', 4);
    const t = await toasts(page);
    r.check(t.some((x) => /⇧P/.test(x)), 'M and T on a site say how to get back (⇧P)', J(t));
    await pressUntil(page, 'Shift+P', () => !window.__vow.mine.terrain.site);
    s = await state(page);
    r.check(!s.site, '⇧P on a site: back to the built-in pit', J(s));
    await pressUntil(page, 'm', machineIs('truck'));
    await pressUntil(page, 't', haulOn);
    s = await state(page);
    r.check(s.m === 'truck' && s.haul === 'toLoader', 'back in the pit: M, T start the haul', J(s));
  },

  async haulreset(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    await pressUntil(page, 't', haulOn);
    // As if load 1 were done.
    await page.evaluate(() => {
      const h = window.__vow.mine.haul;
      h.cycle = 1;
      h.results.push({ score: 0.8, payload: 38, time: 60, spot: 0, dumpErr: 1, level: 1, checked: true });
    });
    await driveOff(page, true);
    await page.keyboard.up('w');
    await holdUntil(page, 's', still);
    await press(page, 'Backspace', 4);
    const h = await page.evaluate(() => {
      const h = window.__vow.mine.haul;
      return { cycle: h.cycle, results: h.results.length, phase: h.phase, route0: h.route && h.route[0] };
    });
    const s = await state(page);
    r.check(
      h.cycle === 1 && h.results === 1 && h.phase === 'toLoader' && Math.abs(s.kx - 14) < 1 && h.route0 && Math.abs(h.route0[0] - 14) < 1,
      '⌫ in load 2: load 2 again from the start, load 1 kept',
      J(h) + J(s),
    );
    await press(page, 'Shift+T', 4);
    const h2 = await page.evaluate(() => ({ cycle: window.__vow.mine.haul.cycle, results: window.__vow.mine.haul.results.length }));
    r.check(h2.cycle === 0 && h2.results === 0, '⇧T: the whole drill over', J(h2));
  },
};

/** Run the sections named (all by default), each on a fresh page. */
export async function journey(browser, url, report, only = []) {
  for (const [name, fn] of Object.entries(SECTIONS)) {
    if (only.length && !only.includes(name)) continue;
    report.section(name);
    const page = await openMine(browser, url, report);
    try {
      await fn(page, report);
    } catch (e) {
      report.check(false, `${name}: ran to the end (${String(e).slice(0, 200)})`);
    }
    await page.close();
  }
}
