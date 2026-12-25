// Reviews at the Holo Room's table (scene/room/Review.ts): an assessed run played back on the hologram
// (its way over the ground, a number where each point was lost, the board's page, the strip of time),
// a scenario laid out round the machine and run there with the pit put back after it, time held, lines
// drawn on the ground, the console's button, and the Dozer Cab as it was afterwards.
import { frames, pastSetup, press, pressUntil, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 900);

/** A made-up run on the pit's floor: 60 s, along and then across, two deductions at one place, two more, a note, a line for the story. */
const made = () => {
  const { mine } = window.__vow;
  const at = (t) => (t < 40 ? [-30 + t, -186] : [10, -186 + (t - 40)]);
  const track = [];
  for (let i = 0; i <= 600; i++) {
    const t = i / 10;
    const [x, z] = at(t);
    // [t, x, y, z, yaw, pitch, roll, lift, tilt, ripper, speed, rpm, headYaw, headPitch]: the dozer.
    track.push([t, x, mine.groundAt(x, z), z, t < 40 ? -Math.PI / 2 : Math.PI, 0, 0, 0, 0, 0, 1, 1500, 0.4, -0.1]);
  }
  const ev = (t, severity, text) => ({ t, rule: 'x', severity, text, x: at(t)[0], z: at(t)[1] });
  return {
    version: 1, app: 'test', operator: 'Trainee T', started: '2026-03-04T05:06:07.000Z', duration: 60, score: 43, passed: false, checklist: [],
    events: [ev(10, 'minor', 'No horn'), ev(10.6, 'moderate', 'Too fast'), ev(25, 'major', 'Blade high'), ev(30, 'info', 'Moved off'), ev(45, 'critical', 'Over the crest')],
    summary: {}, conditions: {}, track, notes: [{ t: 50, text: 'Look back first', x: at(50)[0], z: at(50)[1] }],
  };
};

/** The hologram, and the viewer, where they are going to be (it takes seconds of frames otherwise). */
const settle = async (page) => {
  await frames(page, 3);
  await page.evaluate(() => {
    const { holo } = window.__vow;
    const t = holo.table;
    for (let i = 0; i < 3; i++) {
      Object.assign(t.now, { x: t.want.x, z: t.want.z, scale: t.want.scale, yaw: t.want.yaw, tilt: t.want.tilt, lift: t.want.lift });
      t.lowAt = -1;
      t.ground(100);
    }
    holo.stand.copy(holo.want);
  });
  await frames(page, 4);
};

/** Look straight at something in the room, and where it then is on the page. `what`: 'strip' | 'board' | 'pins' and the id there. */
async function aim(page, what, id) {
  await page.evaluate(([what, id]) => {
    const { holo, mock } = window.__vow;
    const of = what === 'board' ? holo.board : holo.review[what];
    const p = of.spot(id, holo.eye.clone());
    if (!p) throw new Error(`nothing at ${id}`);
    const d = p.sub(holo.eye).normalize();
    mock.yaw = (Math.atan2(-d.x, -d.z) * 180) / Math.PI;
    mock.pitch = (Math.asin(d.y) * 180) / Math.PI;
  }, [what, id]);
  await frames(page, 3);
  return page.evaluate(([what, id]) => {
    const { holo, camera, renderer } = window.__vow;
    const of = what === 'board' ? holo.board : holo.review[what];
    const p = of.spot(id, holo.eye.clone()).sub(holo.stand).project(camera);
    const q = renderer.domElement.getBoundingClientRect();
    return { x: q.left + ((p.x + 1) / 2) * q.width, y: q.top + ((1 - p.y) / 2) * q.height };
  }, [what, id]);
}
async function click(page, what, id) {
  const at = await aim(page, what, id);
  await page.mouse.move(at.x, at.y);
  await frames(page, 2);
  await page.mouse.click(at.x, at.y);
  await frames(page, 3);
  return at;
}

/** The points laid on the ground by a set of lines (mine frame). */
const laid = (page, which) => page.evaluate((which) => {
  const { review } = window.__vow.holo;
  const l = review[which];
  const p = l.mesh.geometry.attributes.position.array;
  return Array.from({ length: l.count }, (_, i) => [p[i * 6], p[i * 6 + 1], p[i * 6 + 2]]);
}, which);

const now = () => {
  const { mine, holo } = window.__vow;
  const p = mine.played;
  return p && { t: +p.t.toFixed(2), playing: p.playing, rate: p.rate, page: holo.board.page };
};

async function run(page, r) {
  await page.evaluate(made).then((rec) => page.evaluate((rec) => window.__vow.mine.command({ type: 'replayRecord', record: rec }), rec));
  await until(page, () => window.__vow.holo.board.page === 'run' && window.__vow.holo.review.strip.visible, 60000);
  await page.evaluate(() => window.__vow.mine.replayCtl({ play: false }));
  await settle(page);

  // On the table: all of its way, on its own track, the hologram brought to it.
  const pts = await laid(page, 'way');
  let s = await page.evaluate((pts) => {
    const { holo, mine } = window.__vow;
    const track = mine.played.record.track;
    const off = Math.max(...pts.map(([x, y, z]) => Math.min(...track.map((t) => Math.hypot(t[1] - x, t[2] - y, t[3] - z)))));
    const out = track.filter((t) => !holo.table.covers(t[1], t[3])).length;
    return { n: pts.length, off: +off.toFixed(3), from: pts[0], to: pts[pts.length - 1], out, scale: Math.round(holo.table.now.scale), shown: holo.review.way.visible };
  }, pts);
  r.check(s.n > 50 && s.off < 0.05 && Math.hypot(s.from[0] + 30, s.from[2] + 186) < 0.1 && Math.hypot(s.to[0] - 10, s.to[2] + 166) < 0.1 && s.shown, 'a run on the table: its whole way over the ground', J(s));
  r.check(s.out === 0 && s.scale < 100, 'the hologram is brought to it, all of it in view', J(s));

  // A number where each point was lost, two at one place together; the board has the record's own words and marks.
  s = await page.evaluate(() => {
    const { holo } = window.__vow;
    const p = holo.review.runPage();
    return { pins: holo.review.pins.list.map((p) => [p.n, Math.round(p.x), Math.round(p.z)]), up: holo.review.pins.n, page: { ...p, entries: p.entries.map((e) => [e.n, e.t, e.text, e.more]) } };
  });
  r.check(J(s.pins) === J([['1–2', -20, -186], ['3', -5, -186], ['4', 10, -181], ['5', 10, -176]]) && s.up === 4, 'a number stands where each point was lost', J(s.pins));
  r.check(s.page.operator === 'Trainee T' && s.page.score === 43 && !s.page.passed && J(s.page.counts.map((c) => c[2])) === J([1, 1, 1, 1]) && J(s.page.entries.map((e) => [e[0], e[3]])) === J([['1', '−2'], ['2', '−5'], ['3', '−10'], ['', ''], ['4', '−40'], ['5', 'note']]), 'the board: whose, the score, each deduction with its points, the note', J(s.page));

  // The keys of the replay.
  await page.evaluate(() => window.__vow.mine.replayCtl({ seek: 0 }));
  await press(page, 'ArrowRight');
  const a = await page.evaluate(now);
  await press(page, 'ArrowDown');
  const b = await page.evaluate(now);
  await press(page, 'ArrowDown');
  await press(page, 'ArrowDown');
  const c = await page.evaluate(now);
  await press(page, 'r');
  const d = await page.evaluate(now);
  await press(page, ' ');
  const e = await page.evaluate(now);
  await press(page, ' ');
  r.check(a.t === 5 && b.t === 7 && c.t === 22 && d.rate !== c.rate && e.playing && !a.playing, '→ 5 s on, ↓ to just before the next marks, R the speed, Space plays', J([a, b, c, d, e]));

  // Its machine goes where the record has it, and the way behind it is lit up to there.
  await page.evaluate(() => window.__vow.mine.replayCtl({ seek: 35, play: false }));
  await frames(page, 4);
  s = await page.evaluate(() => {
    const { holo } = window.__vow;
    const u = holo.table.unit('dozer');
    return { x: +u.x.toFixed(1), z: +u.z.toFixed(1), state: u.state, now: holo.review.way.now.value, tags: holo.table.units.slice(0, holo.table.unitCount).filter(holo.review.tags).map((u) => u.id) };
  });
  r.check(Math.abs(s.x - 5) < 0.3 && Math.abs(s.z + 186) < 0.3 && s.state === 'played back' && Math.abs(s.now - 35) < 0.1 && J(s.tags) === J(['dozer']), 'the machine is where it was then, the way lit as far as there', J(s));

  // With the pointer: a line on the board, a number on the ground, the strip's buttons and its bar.
  await click(page, 'board', 'at:4');
  const onLine = await page.evaluate(now);
  await click(page, 'pins', 'at:2');
  const onPin = await page.evaluate(now);
  await click(page, 'strip', 'go:play');
  const onPlay = await page.evaluate(now);
  await click(page, 'strip', 'go:play');
  r.check(onLine.t === 42 && onPin.t === 22 && onPlay.playing, 'pressed: a line of the board and a number on the ground go to just before it, the strip plays', J([onLine, onPin, onPlay]));
  const bar = await click(page, 'strip', 'bar');
  const mid = await page.evaluate(now);
  await page.mouse.move(bar.x, bar.y);
  await page.mouse.down();
  await frames(page, 2);
  await page.mouse.move(bar.x + 24, bar.y, { steps: 3 });
  await frames(page, 3);
  await page.mouse.up();
  await frames(page, 2);
  const right = await page.evaluate(now);
  r.check(Math.abs(mid.t - 30) < 1 && right.t > mid.t + 2 && right.t < 60, 'the bar: pressed in its middle, half way; dragged to the right, later', J([mid, right]));

  // The strip stands clear before the hologram: under its near edge as one sees it.
  s = await page.evaluate(() => {
    const { holo } = window.__vow;
    const V3 = holo.eye.constructor;
    const m = holo.review.strip.mesh;
    m.updateMatrixWorld();
    const { height } = m.geometry.parameters;
    const down = (p) => (Math.atan2(p.y - holo.eye.y, Math.hypot(p.x - holo.eye.x, p.z - holo.eye.z)) * 180) / Math.PI;
    const top = down(m.localToWorld(new V3(0, height / 2, 0)));
    let edge = 90;
    for (let a = 0; a < 6.28; a += 0.05) edge = Math.min(edge, down(new V3(Math.sin(a) * 1.3, 0, Math.cos(a) * 1.3).applyMatrix4(holo.table.roomFromDisc)));
    return { top: +top.toFixed(1), edge: +edge.toFixed(1) };
  });
  r.check(s.top < s.edge + 0.3 && s.top > s.edge - 4, 'the strip lies just under the hologram’s near edge', J(s));

  // Over: the pit again.
  await press(page, 'Shift+G', 6);
  s = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    return { page: holo.board.page, played: !!mine.played, pins: holo.review.pins.list.length, whole: holo.table.isWhole, state: holo.table.unit('dozer').state };
  });
  r.check(s.page === 'pit' && !s.played && s.pins === 0 && s.whole && s.state !== 'played back', '⇧G ends it: the whole pit again', J(s));
}

async function scenario(page, r) {
  const before = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.setWeather({ dusk: true });
    m.workers.detection = false;
    return { weather: { ...m.weather }, detection: m.workers.detection, machine: m.machine, x: m.vehicle.x, z: m.vehicle.z };
  });
  await page.evaluate(() => window.__vow.holo.review.show('scenario'));
  await frames(page, 4);
  await settle(page);
  let s = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    const { review } = holo;
    const d = mine.poseOf('dozer');
    return { name: review.scenario.name, pins: review.pins.list.map((p) => p.n), of: review.scenario.events.length, off: +Math.hypot(holo.table.want.x - d.x, holo.table.want.z - d.z).toFixed(2), lines: review.ways.count, shown: review.ways.visible, running: !!mine.scenario, weather: { ...mine.weather } };
  });
  r.check(s.name === 'Wet shift on the bench' && s.of === 4 && J(s.pins) === J(['2', '3', '4']) && s.off < 0.1 && s.lines > 150 && s.shown, 'a scenario on the table: the ways round the machine, a number at each event with a place', J(s));
  r.check(!s.running && J(s.weather) === J(before.weather), 'laid out, it changes nothing in the pit', J(s));

  await press(page, ']');
  const next = await page.evaluate(() => window.__vow.holo.review.scenario.name);
  await press(page, '[');
  const back = await page.evaluate(() => window.__vow.holo.review.scenario.name);
  r.check(next !== back && back === 'Wet shift on the bench', '[ ]: through the list', J([next, back]));

  // Run: its conditions, and its people walk where the lines are laid.
  await press(page, 'Enter');
  s = await page.evaluate(() => {
    const m = window.__vow.mine;
    return { on: m.scenario?.scenario.name, rain: m.weather.rain, dusk: m.weather.dusk, detection: m.workers.detection };
  });
  r.check(s.on === 'Wet shift on the bench' && s.rain && !s.dusk && s.detection, 'Enter runs it, its conditions with it', J(s));
  await press(page, 'ArrowDown');
  s = await page.evaluate(() => {
    const { mine, camera, holo } = window.__vow;
    const sc = mine.scenario.scenario;
    const path = mine.scriptPath(sc.events[1].act, 'dozer');
    const off = (x, z) => {
      let best = 99;
      for (let i = 1; i < path.length; i++) {
        const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
        const l = (bx - ax) ** 2 + (bz - az) ** 2;
        const k = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)) : 0;
        best = Math.min(best, Math.hypot(ax + (bx - ax) * k - x, az + (bz - az) * k - z));
      }
      return best;
    };
    let [most, seen, alert, near] = [0, 0, 0, 99];
    const units = [];
    for (let i = 0; i < 900; i++) {
      mine.update(camera, 0.05);
      const n = mine.fleet(units);
      const p = units.slice(0, n).find((u) => u.kind === 'person');
      if (!p) continue;
      seen++;
      most = Math.max(most, off(p.x, p.z));
      const gap = Number(/(\d+) m off/.exec(p.state)?.[1] ?? 99);
      near = Math.min(near, gap);
      if (p.alert) alert++;
    }
    return { at: +mine.scenario.time.toFixed(0), fired: mine.scenario.fired, seen, most: +most.toFixed(2), alert, near, pins: holo.review.pins.list.length };
  });
  r.check(s.fired === 2 && s.seen > 300 && s.most < 0.3, '↓: the next event soon; the person walks the way that was laid', J(s));
  r.check(s.alert > 20 && s.near < 5, 'inside 5 m of the machine they are marked', J(s));
  await frames(page, 2);
  s = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    return { states: holo.review.scenarioPage().entries.map((e) => e.state), t: holo.review.scenarioPage().t, chip: holo.review.strip.view().chip, clock: mine.scenario.time };
  });
  r.check(s.states[0] === 'past' && s.states[2] === 'next' && s.states[3] === 'next' && s.chip === 'RUNNING', 'the board and the strip follow it', J(s));

  // Held: nothing moves, its clock neither.
  await press(page, ' ');
  const [h0, h1] = [await still(page), (await frames(page, 8), await still(page))];
  await press(page, ' ');
  await frames(page, 10);
  const h2 = await still(page);
  r.check(h0.hold && J(h0) === J(h1) && !h2.hold && J(h2.trucks) !== J(h1.trucks) && h2.clock > h1.clock, 'Space: time stands still in the pit, and goes on', J([h0, h1, h2]));

  // Ended: the pit is as it was.
  await click(page, 'strip', 'sc:run');
  await frames(page, 2);
  s = await page.evaluate(() => {
    const m = window.__vow.mine;
    return { on: !!m.scenario, weather: { ...m.weather }, detection: m.workers.detection, machine: m.machine, people: m.workers.list?.length ?? m.snapshot().workers.length, x: m.vehicle.x, z: m.vehicle.z, faults: m.vehicle.hydraulicFault };
  });
  r.check(!s.on && J(s.weather) === J(before.weather) && !s.detection && s.machine === before.machine && s.people === 0 && s.x === before.x && s.z === before.z && !s.faults, 'its End button: the weather, the people and the machine as before it', J([before, s]));
  await page.evaluate(() => {
    const m = window.__vow.mine;
    m.setWeather({ dusk: false });
    m.workers.detection = true;
  });

  // From the instructor's console: laid out as it is sent, changed as it is changed, taken off.
  const say = (c) => page.evaluate((c) => window.__vow.mine.command(c), c);
  const mineOne = { name: 'From the console', weather: 'fog', machine: 'truck', events: [{ at: 20, act: { do: 'person', script: 'left' } }] };
  await say({ type: 'scenario', show: true, scenario: mineOne });
  await frames(page, 4);
  const shown = () => {
    const { holo, mine } = window.__vow;
    return { page: holo.board.page, name: holo.review.scenario?.name, pins: holo.review.pins.list.length, table: mine.snapshot().table, room: mine.snapshot().room, running: !!mine.scenario };
  };
  const one = await page.evaluate(shown);
  await say({ type: 'scenario', show: true, scenario: { ...mineOne, events: [...mineOne.events, { at: 40, act: { do: 'vehicle', script: 'cross' } }] } });
  await frames(page, 4);
  const two = await page.evaluate(shown);
  await say({ type: 'scenario', show: false });
  await frames(page, 4);
  const off = await page.evaluate(shown);
  r.check(one.page === 'scenario' && one.name === 'From the console' && one.pins === 1 && one.table === 'From the console' && one.room && !one.running && two.pins === 2, 'sent from the console it is laid out, and follows its changes', J([one, two]));
  r.check(off.page === 'pit' && off.table === null, 'taken off there: the pit again', J(off));

  // Run from the console while the pit is on the table, and then a replay in the middle of it.
  const rain = await page.evaluate(() => window.__vow.mine.weather.fog);
  await page.evaluate(() => (window.__vow.mine.hold = true));
  await say({ type: 'scenario', scenario: mineOne });
  await frames(page, 4);
  const ran = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    return { page: holo.board.page, name: holo.review.scenario?.name, on: !!mine.scenario, fog: mine.weather.fog, machine: mine.machine, hold: mine.hold };
  });
  await page.evaluate(made).then((rec) => say({ type: 'replayRecord', record: rec }));
  await frames(page, 4);
  const mid = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    return { page: holo.board.page, on: !!mine.scenario, fog: mine.weather.fog, played: mine.played?.record.operator };
  });
  await press(page, 'Shift+G', 6);
  const end = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    return { page: holo.board.page, played: !!mine.played, machine: mine.machine, x: mine.vehicle.x, z: mine.vehicle.z };
  });
  r.check(ran.page === 'scenario' && ran.name === 'From the console' && ran.on && ran.fog && ran.machine === 'truck' && !ran.hold, 'run from the console, the table goes to it (and time goes on)', J(ran));
  r.check(mid.page === 'run' && !mid.on && mid.fog === rain && mid.played === 'Trainee T' && end.page === 'pit' && !end.played && end.machine === before.machine && end.x === before.x && end.z === before.z, 'a replay in the middle of it: the pit is put back first', J([mid, end, before]));
}

const still = (page) => page.evaluate(() => {
  const m = window.__vow.mine;
  return { hold: m.hold, trucks: m.traffic.trucks.map((t) => +t.s.toFixed(2)), clock: +(m.scenario?.time ?? 0).toFixed(2) };
});

async function pen(page, r) {
  await settle(page);
  await page.evaluate(() => {
    window.__vow.mock.yaw = 0;
    window.__vow.mock.pitch = -18;
  });
  await frames(page, 3);
  const mid = await page.evaluate(() => {
    const { holo, camera, renderer } = window.__vow;
    const p = camera.position.clone().set(0, 0.05, 0.35).applyMatrix4(holo.table.roomFromDisc).sub(holo.stand).project(camera);
    const q = renderer.domElement.getBoundingClientRect();
    return { x: q.left + ((p.x + 1) / 2) * q.width, y: q.top + ((1 - p.y) / 2) * q.height };
  });
  const yaw = await page.evaluate(() => window.__vow.holo.table.want.yaw);
  await press(page, 'x');
  const draw = async (dx, dy) => {
    await page.mouse.move(mid.x, mid.y);
    await frames(page, 2);
    await page.mouse.down();
    await frames(page, 2);
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(mid.x + (dx * i) / 6, mid.y + (dy * i) / 6);
      await frames(page, 2);
    }
    await page.mouse.up();
    await frames(page, 2);
  };
  await draw(60, 4);
  let s = await page.evaluate(([x, y]) => {
    const { holo, camera, renderer, mine } = window.__vow;
    const { strokes, count } = holo.pen;
    const pts = strokes[0]?.pts ?? [];
    const n = pts.length;
    const q = renderer.domElement.getBoundingClientRect();
    const p = holo.table.toRoom(pts[n - 3], pts[n - 2], pts[n - 1], holo.eye.clone()).sub(holo.stand).project(camera);
    const ground = [];
    for (let i = 0; i < n; i += 3) ground.push(Math.abs(mine.groundAt(pts[i], pts[i + 2]) - pts[i + 1]));
    return { count, n: n / 3, arrow: !!strokes[0]?.head, off: Math.round(Math.hypot(q.left + ((p.x + 1) / 2) * q.width - x, q.top + ((1 - p.y) / 2) * q.height - y)), up: +Math.max(...ground).toFixed(1), scale: Math.round(holo.table.scale), yaw: holo.table.want.yaw };
  }, [mid.x + 60, mid.y + 4]);
  r.check(s.count === 1 && s.n > 3 && s.arrow && s.off < 14 && s.up < 0.02 * s.scale && Math.abs(s.yaw - yaw) < 0.01, 'X, a drag: a line on the ground under the pointer, an arrow at its end, the hologram held still', J([s, yaw]));
  await draw(-50, 6);
  const two = await page.evaluate(() => window.__vow.holo.pen.count);
  await press(page, 'Backspace');
  const less = await page.evaluate(() => window.__vow.holo.pen.count);
  await press(page, 'Shift+X');
  const none = await page.evaluate(() => window.__vow.holo.pen.count);
  await press(page, 'x');
  await draw(60, 0);
  const turned = await page.evaluate(() => ({ n: window.__vow.holo.pen.count, yaw: window.__vow.holo.table.want.yaw }));
  r.check(two === 2 && less === 1 && none === 0 && turned.n === 0 && Math.abs(turned.yaw - yaw) > 0.05, '⌫ takes the last out, ⇧X wipes; X again and a drag turns the hologram', J([two, less, none, turned, yaw]));
}

/** The console's button, in a tab beside the cab's. */
async function button(page, r) {
  const ctx = await page.context().browser().newContext({ viewport: { width: 480, height: 270 } });
  const url = page.url();
  try {
    const cab = await ctx.newPage();
    cab.on('pageerror', (e) => r.check(false, `no page error in the room’s tab (${e.message.slice(0, 200)})`));
    await cab.addInitScript(() => {
      localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true }));
      localStorage.setItem('vow.mine.tour', 'done');
    });
    await cab.goto(url);
    await cab.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 240000 });
    await pastSetup(cab);
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1400 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForFunction(() => document.querySelector('#stable')?.textContent, null, { timeout: 120000 });
    const inCab = await con.evaluate(() => ({ off: document.querySelector('#stable').disabled, why: document.querySelector('#stable').title }));
    await cab.bringToFront();
    await pressUntil(cab, 'b', () => !document.body.classList.contains('setup-open') && window.__vow.interaction.stage === null && !window.__vow.screens.isSuspended, 60000);
    await cab.keyboard.press('y');
    await until(cab, () => window.__vow.holo?.table.show >= 1, 240000);
    await con.waitForFunction(() => !document.querySelector('#stable').disabled, null, { timeout: 120000 }).catch(() => {});
    await con.selectOption('#slib', 'sample:2');
    await con.click('#stable');
    await until(cab, () => window.__vow.holo.board.page === 'scenario', 60000);
    const name = await cab.evaluate(() => window.__vow.holo.review.scenario?.name);
    await con.waitForFunction(() => document.querySelector('#stable').classList.contains('on'), null, { timeout: 60000 }).catch(() => {});
    await con.fill('#sat', '5');
    await con.selectOption('#sact', 'vehicle:behind');
    await con.click('#sadd');
    await until(cab, () => window.__vow.holo.review.scenario.events.length === 4, 60000);
    const n = await cab.evaluate(() => window.__vow.holo.review.scenario.events.length);
    await con.click('#stable');
    await until(cab, () => window.__vow.holo.board.page === 'pit', 60000);
    const page_ = await cab.evaluate(() => window.__vow.holo.board.page);
    r.check(inCab.off && /Holo Room/.test(inCab.why) && name === 'Brake fade on the ramp' && n === 4 && page_ === 'pit', 'the console’s “Show on the table”: only with the Holo Room open; lays the draft out, follows the editor, takes it off', J([inCab, name, n, page_]));
  } finally {
    await ctx.close();
  }
}

export async function review(page, r) {
  await pressUntil(page, 'b', () => !window.__vow.mine.view.external, 20000);
  await page.keyboard.press('y');
  await until(page, () => window.__vow.holo && window.__vow.holo.table.show >= 1, 150000);
  await run(page, r);
  await scenario(page, r);
  await pen(page, r);

  // Left in the middle of a run, held: the Dozer Cab knows nothing of it.
  await page.evaluate(made).then((rec) => page.evaluate((rec) => window.__vow.mine.command({ type: 'replayRecord', record: rec }), rec));
  await until(page, () => window.__vow.holo.board.page === 'run', 60000);
  await page.evaluate(() => (window.__vow.mine.hold = true));
  await pressUntil(page, 'y', () => !window.__vow.mine.view.external, 20000);
  await press(page, 'b', 6);
  const s = await page.evaluate(() => {
    const { mine, holo } = window.__vow;
    return { mode: mine.view.mode, played: !!mine.played, hold: mine.hold, scenario: !!mine.scenario, page: holo.board.page, pen: holo.pen.on, table: mine.snapshot().table, state: mine.fleet(holo.table.units) && holo.table.unit('dozer').state };
  });
  r.check(s.mode === 'cab' && !s.played && !s.hold && !s.scenario && s.page === 'pit' && !s.pen && s.table === null && s.state !== 'played back', 'left in the middle of a run: the Dozer Cab as it was', J(s));
  await button(page, r);
}
