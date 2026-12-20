// The dozer drills of block 9: a safety berm along the crest, slot dozing, a ramp to a 10 % grade.
// Each laid out, scored, done only when its own check is met too; chosen from the training menu
// (which scrolls now that it holds more rows than it shows); and pushing soil in them changes what
// the display says the right way.
import { frames, menuOpen, press, pressUntil } from './lib.mjs';

const J = (s) => JSON.stringify(s);

export async function drills(page, r) {
  // From the menu: down past the old drills to the ramp (the last), Enter starts it.
  await pressUntil(page, 't', menuOpen);
  for (let i = 0; i < 6; i++) await press(page, 'ArrowDown');
  const m = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const items = mine.menu.items.map((i) => i.id);
    return { sel: mine.menu.current?.id, label: mine.menu.current?.label, n: items.length, drills: items.filter((i) => i.startsWith('drill:')).length };
  });
  await press(page, 'Enter');
  await frames(page, 4);
  const started = await page.evaluate(() => window.__vow.mine.training.name);
  r.check(m.drills === 7 && m.n > 9 && m.sel === 'drill:6' && /Ramp/.test(m.label) && started === 'Ramp', `the menu holds seven dozer drills (${m.n} rows, more than it shows at once) and scrolls down to the last: ${m.label}`, J({ m, started }));

  // Each laid out: well off grade to start, its own check on the display.
  const res = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const T = mine.training;
    const v = mine.vehicle;
    const out = {};
    const toasts = () => window.__toasts.splice(0);
    /** Build the design (scaled where `f` says), as if the work were done exactly. */
    const build = (i, f = (d) => d) => {
      const c = T.box(i);
      mine.ground.sculpt(c.x - 30, c.z - 30, c.x + 30, c.z + 30, (x, z) => {
        const d = T.designAt(x, z);
        return d === null ? null : { firm: c.floor + f(d - c.floor, x, z), loose: 0 };
      });
      mine.ground.flush();
      mine.simulate(cam, 0.6);
      return { score: +T.score.toFixed(3), check: T.checked, done: toasts().some((t) => / drill done in /.test(t)) };
    };
    for (const i of [4, 5, 6]) {
      mine.drill(i);
      mine.simulate(cam, 1);
      toasts();
      const lines = T.info(v.blade, 0).lines.map((l) => l.text);
      out[i] = { name: T.name, start: { score: +T.score.toFixed(3), check: T.checked }, lines };
    }
    // The berm built, but with a low spot about 2 m long on its top (the scoring box's middle is 3.8 m off
    // the berm's line): on grade, and still not done.
    mine.drill(4);
    mine.simulate(cam, 1);
    toasts();
    const c = T.box(4);
    out.bermNotch = build(4, (d, x, z) => (d > 0.9 && Math.hypot(x - c.x, z - c.z) < 4.2 ? 0.5 : d));
    out.bermDone = build(4);
    // The slot cut, and its walls cut into: not done.
    mine.drill(5);
    mine.simulate(cam, 1);
    toasts();
    out.slotWide = build(5, (d) => d * 0.6);
    out.slotDone = build(5);
    // The ramp too steep (1:7), then right.
    mine.drill(6);
    mine.simulate(cam, 1);
    toasts();
    out.rampSteep = build(6, (d, x, z) => Math.min(1.5, d * 1.4));
    out.rampDone = build(6);
    return out;
  });
  const b = res[4];
  const s = res[5];
  const p = res[6];
  r.check(
    b.name === 'Berm' && b.start.score < 0.6 && !b.start.check.ok && /^LOW 0\.00 m · need 0\.93$/.test(b.start.check.text) && b.lines.includes(b.start.check.text),
    `the berm drill: seven loads tipped on the yard, ${Math.round(b.start.score * 100)} % on grade, the display's "${b.start.check.text}" (half the truck's 1.86 m wheel)`,
    J(b),
  );
  r.check(
    s.name === 'Slot dozing' && s.start.score < 0.45 && s.start.check.ok && /^WALLS 100%/.test(s.start.check.text) && p.name === 'Ramp' && p.start.score < 0.4 && !p.start.check.ok && /^GRADE .* max 2\d%$/.test(p.start.check.text),
    `slot dozing starts ${Math.round(s.start.score * 100)} % on grade, walls standing; the ramp ${Math.round(p.start.score * 100)} %, "${p.start.check.text}" (tipped short and steep)`,
    J({ s, p }),
  );
  r.check(
    res.bermNotch.score >= 0.9 && !res.bermNotch.check.ok && !res.bermNotch.done && res.bermDone.check.ok && res.bermDone.done,
    `a berm on grade (${Math.round(res.bermNotch.score * 100)} %) with one low spot is not done ("${res.bermNotch.check.text}"); built up to 1.1 m all along it is ("${res.bermDone.check.text}")`,
    J({ notch: res.bermNotch, done: res.bermDone }),
  );
  r.check(
    !res.slotWide.check.ok && !res.slotWide.done && res.slotDone.check.ok && res.slotDone.done && !res.rampSteep.check.ok && !res.rampSteep.done && res.rampDone.check.ok && res.rampDone.done,
    `walls cut into: not done ("${res.slotWide.check.text}"); the slot as staked: done. A ramp at 1:7: not done ("${res.rampSteep.check.text}"); at 1:10: done ("${res.rampDone.check.text}")`,
    J({ slotWide: res.slotWide, slotDone: res.slotDone, rampSteep: res.rampSteep, rampDone: res.rampDone }),
  );

  // Driving: push a load toward the crest line and stop on the berm; cut along the slot.
  const drive = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const T = mine.training;
    const v = mine.vehicle;
    const height = (x, z) => mine.ground.height(x, z);
    mine.drill(4);
    mine.simulate(cam, 1);
    v.engine = 'running';
    v.lift = 0;
    let at = null;
    let load = 0;
    for (let k = 0; k < 250 && !at; k++) {
      mine.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1);
      load = Math.max(load, v.load);
      const b = v.blade;
      const d = T.designAt(b.cx + b.vx * 0.5, b.cz + b.vz * 0.5);
      if (d !== null && d - T.box(4).floor > 0.5) at = [b.cx + b.vx * 0.5, b.cz + b.vz * 0.5];
    }
    const before = at ? height(at[0], at[1]) - T.box(4).floor : null;
    for (let k = 0; k < 30; k++) {
      mine.drive({ throttle: -1, steer: 0, lift: 1, tilt: 0 });
      mine.simulate(cam, 0.1);
    }
    mine.drive(null);
    mine.simulate(cam, 0.6);
    const berm = { reached: !!at, load, raised: at ? height(at[0], at[1]) - T.box(4).floor : 0 };
    // The slot: blade down, straight in.
    mine.drill(5);
    mine.simulate(cam, 1);
    const cut0 = +T.info(v.blade, 0).lines[1].text.match(/CUT ([\d.]+)/)[1];
    v.engine = 'running';
    v.lift = 0;
    let slotLoad = 0;
    // On down the slot and out past its far end, a few metres on, then back.
    let inSlot = false;
    let past = 0;
    for (let k = 0; k < 450 && past < 30; k++) {
      mine.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1);
      slotLoad = Math.max(slotLoad, v.load);
      const here = T.designAt(v.blade.cx, v.blade.cz) !== null;
      if (here) inSlot = true;
      else if (inSlot) past++;
    }
    for (let k = 0; k < 30; k++) {
      mine.drive({ throttle: -1, steer: 0, lift: 1, tilt: 0 });
      mine.simulate(cam, 0.1);
    }
    mine.drive(null);
    mine.simulate(cam, 0.6);
    const cut1 = +T.info(v.blade, 0).lines[1].text.match(/CUT ([\d.]+)/)[1];
    const slot = { cut0, cut1, load: slotLoad, walls: T.checked, through: past >= 30 };
    mine.drill(-1);
    return { berm, slot, before };
  });
  r.check(
    drive.berm.reached && drive.berm.load > 3 && drive.berm.raised > 0.3 && drive.slot.load > 5 && drive.slot.through && drive.slot.cut1 < drive.slot.cut0 - 3 && drive.slot.walls.ok,
    `pushing a load at the crest line leaves ${drive.berm.raised.toFixed(2)} m of it on the berm; down the slot the blade carries ${drive.slot.load.toFixed(1)} m³, the cut left falls ${drive.slot.cut0.toFixed(1)} → ${drive.slot.cut1.toFixed(1)} m³, the walls still standing`,
    J(drive),
  );
}
