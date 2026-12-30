// Journeys through the mine with real keys and a fake gamepad, looking for dead ends:
// places where a trainee is stuck, or a key does nothing without saying why.
import {
  bladeDown,
  frames,
  haulOff,
  haulOn,
  holdFrames,
  holdUntil,
  inDozer,
  inTruck,
  menuOpen,
  menuShut,
  moving,
  openMine,
  padPress,
  padTrain,
  press,
  pressUntil,
  running,
  state,
  still,
  toasts,
  tourAt,
  tourOff,
  train,
  until,
} from './lib.mjs';
import { aar as aarSection } from './aar.mjs';
import { trainees as traineesSection } from './trainees.mjs';
import { quiz as quizSection } from './quiz.mjs';
import { scenario as scenarioSection } from './scenario.mjs';
import { rules as rulesSection } from './rules.mjs';
import { realism as realismSection } from './realism.mjs';
import { drills as drillsSection } from './drills.mjs';
import { excavator as excavatorSection } from './excavator.mjs';
import { hydraulics as hydraulicsSection } from './hydraulics.mjs';
import { statics as staticsSection } from './statics.mjs';
import { weighing as weighingSection } from './weighing.mjs';
import { monitor as monitorSection } from './monitor.mjs';
import { bucket as bucketSection } from './bucket.mjs';
import { earth as earthSection } from './earth.mjs';
import { grade as gradeSection } from './grade.mjs';
import { face as faceSection } from './face.mjs';
import { shift as shiftSection } from './shift.mjs';
import { loading as loadingSection } from './loading.mjs';
import { trench as trenchSection } from './trench.mjs';
import { batter as batterSection } from './batter.mjs';
import { exrules as exrulesSection } from './exrules.mjs';
import { exfeel as exfeelSection } from './exfeel.mjs';
import { walkaround as walkaroundSection } from './walkaround.mjs';
import { live as liveSection } from './live.mjs';
import { room } from './room.mjs';
import { stage } from './stage.mjs';
import { review } from './review.mjs';
import { hung } from './hung.mjs';
import { perf } from './perf.mjs';
import { workspace } from './workspace.mjs';
import { android } from './android.mjs';
import { product } from './product.mjs';
import { modes } from './modes.mjs';

// Page conditions, as expressions.
const machineIs = (m) => (m === 'truck' ? inTruck : inDozer);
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
  // (How real the dozer is: realism.mjs. The assessed run's rules: rules.mjs. The after-action review: aar.mjs. Training management: trainees.mjs. The theory quiz: quiz.mjs. Scenarios: scenario.mjs. The berm, slot and ramp drills: drills.mjs. The excavator: excavator.mjs; its hydraulics: hydraulics.mjs; its statics and sensors: statics.mjs; its payload scale: weighing.mjs; its cab monitor: monitor.mjs; the load in its bucket: bucket.mjs; the ground's answer: earth.mjs; its grade guidance: grade.mjs; its work face: face.mjs; its shift, stage by stage: shift.mjs; loading the trucks: loading.mjs; the trench to grade and its backfill: trench.mjs; trimming the batter, shutting down and the shift's report: batter.mjs; its safety rules and its course: exrules.mjs; how it feels and sounds: exfeel.mjs.)
  rules: rulesSection,
  realism: realismSection,
  drills: drillsSection,
  excavator: excavatorSection,
  hydraulics: hydraulicsSection,
  statics: staticsSection,
  weighing: weighingSection,
  monitor: monitorSection,
  bucket: bucketSection,
  earth: earthSection,
  grade: gradeSection,
  face: faceSection,
  shift: shiftSection,
  loading: loadingSection,
  trench: trenchSection,
  batter: batterSection,
  exrules: exrulesSection,
  exfeel: exfeelSection,
  walkaround: walkaroundSection,
  aar: aarSection,
  trainees: traineesSection,
  quiz: quizSection,
  scenario: scenarioSection,
  live: liveSection,
  workspace,
  android,
  product,
  room,
  review,
  hung,
  perf,
  stage,
  // The four modes and the switch between them: modes.mjs.
  modes,
  async truck(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    let s = await state(page);
    r.check(s.m === 'truck', 'M climbs into the truck', J(s));
    await train(page);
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
    await train(page);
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
    await train(page);
    let s = await state(page);
    r.check(s.drill === 0 && s.m === 'dozer', 'dozer T parked starts drill 1', J(s));
    await pressUntil(page, 'm', machineIs('truck'));
    s = await state(page);
    r.check(s.m === 'truck', 'M from a drill to the truck', J(s));
    await train(page);
    s = await state(page);
    r.check(s.haul === 'toLoader' && s.drill === -1, 'T in the truck: haul on, dozer drill off', J(s));
    await pressUntil(page, 'm', machineIs('dozer'));
    s = await state(page);
    r.check(s.m === 'dozer' && !s.haul, 'M back to the dozer (the haul stops)', J(s));
    await train(page);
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
    await until(page, inTruck);
    let s = await state(page);
    r.check(s.m === 'truck', 'pad Y parked: into the truck', J(s));
    await padTrain(page); // B, B
    s = await state(page);
    r.check(s.haul === 'toLoader', 'pad B, B parked in the truck: the menu, the haul drill', J(s));
    await padPress(page, 9); // Start
    s = await state(page);
    r.check(s.drv, 'pad Start takes the controls', J(s));
    await padTrain(page);
    s = await state(page);
    r.check(s.haul === 'toLoader', 'pad B, B driving (standing): the haul (again)', J(s));
    await padPress(page, 9);
    s = await state(page);
    r.check(!s.drv, 'pad Start parks', J(s));
    await padPress(page, 8, 4); // Back
    s = await state(page);
    r.check(Math.abs(s.kx - 14) < 1 && s.haul === 'toLoader', 'pad Back parked: back to the drill start, haul on', J(s));
    await padPress(page, 3); // Y
    await until(page, inDozer);
    s = await state(page);
    r.check(s.m === 'dozer', 'pad Y parked: back to the dozer', J(s));
    await padTrain(page);
    s = await state(page);
    r.check(s.drill === 0, 'pad B, B parked in the dozer: drill 1', J(s));
  },

  async assess(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    await press(page, 'g', 4);
    let s = await state(page);
    r.check(s.assess, 'G starts an assessed run in the truck', J(s));
    await train(page);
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
    await train(page);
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
    await pressUntil(page, 't', menuOpen);
    const sel = await page.evaluate(() => window.__vow.mine.menu.current?.id);
    r.check(sel === 'free', 'T on a site: the menu opens on free driving', sel);
    await press(page, 'ArrowDown', 3); // drill 1: in the built-in pit only
    await press(page, 'Enter', 3);
    const open = await page.evaluate(() => window.__vow.mine.menu.open);
    const t = await toasts(page);
    r.check(open && t.some((x) => /⇧P/.test(x)), 'a drill on a site: not started, says how to get back (⇧P)', J(t));
    await pressUntil(page, 'Escape', menuShut);
    await pressUntil(page, 'Shift+P', () => !window.__vow.mine.terrain.site);
    s = await state(page);
    r.check(!s.site, '⇧P on a site: back to the built-in pit', J(s));
    await pressUntil(page, 'm', machineIs('truck'));
    await train(page);
    s = await state(page);
    r.check(s.m === 'truck' && s.haul === 'toLoader', 'back in the pit: M, T start the haul', J(s));
  },

  async menu(page, r) {
    const menu = () => page.evaluate(() => ({ open: window.__vow.mine.menu.open, sel: window.__vow.mine.menu.current?.id, panel: !!window.__vow.mine.trainingView().menu }));
    await pressUntil(page, 't', menuOpen);
    let m = await menu();
    r.check(m.open && m.panel && m.sel === 'drill:0', 'T in the dozer: the menu opens on drill 1', J(m));
    const before = await state(page);
    await press(page, 'ArrowDown');
    await press(page, 's');
    m = await menu();
    let s = await state(page);
    r.check(m.sel === 'drill:2' && !s.drv && s.dx === before.dx, '↓ and S choose (they do not drive)', J(m) + J(s));
    await press(page, 'w');
    m = await menu();
    r.check(m.sel === 'drill:1', 'W chooses up', J(m));
    await press(page, 'Escape');
    m = await menu();
    const cc = await page.evaluate(() => window.__vow.controlCenter.open);
    s = await state(page);
    r.check(!m.open && !cc && s.drill === -1, 'Esc closes the menu, nothing else', J(m) + J(s));
    // Choose the haul drill from the dozer: it climbs across to the truck.
    await pressUntil(page, 't', menuOpen);
    await page.evaluate(() => {
      const m = window.__vow.mine.menu;
      m.sel = m.items.findIndex((i) => i.id === 'haul') - 1;
    });
    await press(page, 'ArrowDown');
    await pressUntil(page, 'Enter', haulOn);
    s = await state(page);
    r.check(s.m === 'truck' && s.haul === 'toLoader' && !s.drv, 'haul drill from the dozer: into the truck, at the drill start (Enter picks, does not drive)', J(s));
    await pressUntil(page, 't', menuOpen);
    m = await menu();
    r.check(m.sel === 'haul', 'T in the truck: the menu opens on the haul drill', J(m));
    // Free driving ends the drill.
    await page.evaluate(() => (window.__vow.mine.menu.sel = 1));
    await press(page, 'ArrowUp');
    await pressUntil(page, 'Enter', haulOff);
    s = await state(page);
    r.check(!s.haul && s.drill === -1, 'free driving: the drill ends', J(s));
    // The gamepad: B opens, d-pad down chooses, Back closes.
    await page.evaluate(() => (window.__padOn = true));
    await padPress(page, 1);
    await until(page, menuOpen, 20000);
    const sel0 = (await menu()).sel;
    await padPress(page, 13);
    const sel1 = (await menu()).sel;
    await padPress(page, 8);
    m = await menu();
    s = await state(page);
    r.check(sel0 === 'haul' && sel1 === 'dig' && !m.open && s.kx === 14, 'pad: B opens, d-pad chooses (the excavator row after the haul), Back closes (not ⌫)', `${sel0} ${sel1} ${J(m)} ${J(s)}`);
    // Not while moving.
    await page.evaluate(() => (window.__padOn = false));
    await press(page, 'Enter');
    await page.waitForFunction(running, null, { timeout: 60000 }).catch(() => {});
    await press(page, 'e');
    await page.keyboard.down('w');
    await page.waitForFunction(moving, null, { timeout: 60000, polling: 100 }).catch(() => {});
    await toasts(page);
    await press(page, 't');
    await page.keyboard.up('w');
    m = await menu();
    const t = await toasts(page);
    r.check(!m.open && t.some((x) => /Stop first/.test(x)), 'T while moving: stop first', J(m) + J(t));
  },

  async tour(page, r) {
    const tour = () => page.evaluate(() => ({ on: window.__vow.mine.tour.active, step: window.__vow.mine.tour.step, card: window.__vow.mine.trainingView().tour?.text ?? '' }));
    const at = (n, ms = 120000) => until(page, tourAt, ms, n);
    let g = await tour();
    r.check(g.on && g.step === 0 && /Welcome/.test(g.card), 'first time in the mine: the tour starts, its card shows', J(g));
    await at(1);
    await press(page, 'Enter');
    await at(2);
    g = await tour();
    r.check(g.step === 2 && /hold W/.test(g.card), 'Enter: the controls taken, on to driving', J(g));
    await holdUntil(page, 'w', tourAt, 120000, 3);
    await holdUntil(page, 'ArrowDown', bladeDown, 60000);
    await holdUntil(page, 'ArrowUp', tourAt, 60000, 4);
    g = await tour();
    r.check(g.step === 4 && /Gears/.test(g.card), 'drove 6 m, blade down and up: on to the gears', J(g));
    await press(page, 'e');
    await at(5, 20000);
    await press(page, 'Escape');
    await at(6, 20000);
    await page.waitForFunction(still, null, { timeout: 30000 }).catch(() => {});
    await press(page, 't');
    await at(7, 20000);
    await press(page, 'Escape');
    await at(8, 20000);
    g = await tour();
    r.check(g.step === 8 && /M climbs/.test(g.card), 'gear, park, the menu opened and closed: on to the truck', J(g));
    await pressUntil(page, 'm', tourAt, 30000, 9);
    g = await tour();
    r.check(g.step === 9 && /That's the tour/.test(g.card), 'M: into the truck, the last card', J(g));
    // End it from the menu: remembered.
    await pressUntil(page, 't', menuOpen);
    await page.evaluate(() => {
      const m = window.__vow.mine.menu;
      m.sel = m.items.findIndex((i) => i.id === 'tour');
    });
    await pressUntil(page, 'Enter', tourOff);
    const stored = await page.evaluate(() => localStorage.getItem('vow.mine.tour'));
    g = await tour();
    r.check(!g.on && stored === 'done', 'the menu ends the tour, remembered', J(g) + stored);
  },

  async haulreset(page, r) {
    await pressUntil(page, 'm', machineIs('truck'));
    await train(page);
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
    const page = await openMine(browser, url, report, { tour: name === 'tour' });
    try {
      await fn(page, report);
    } catch (e) {
      report.check(false, `${name}: ran to the end (${String(e).slice(0, 200)})`);
    }
    await page.close();
  }
}
