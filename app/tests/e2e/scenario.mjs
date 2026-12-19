// Scenarios (block 7 of the roadmap): the scenario file on its own (scenario.ts straight from the
// dev server: checking, the clock, the samples), then in the cab (conditions, timed events, rain
// on the ground, brake fade, light vehicles that give way, stop, a bad file), then the instructor's
// console (the editor, run, save, open a file, the new injects).
import { frames, toasts, until } from './lib.mjs';

const J = (x) => JSON.stringify(x);

async function logic(page, r) {
  const res = await page.evaluate(async () => {
    const S = await import('/src/scene/mine/scenario.ts');
    const out = {};
    out.samples = S.SAMPLES.map((x) => {
      const p = S.parse(JSON.stringify(x));
      return `${p.problems.length}:${JSON.stringify(p.scenario) === JSON.stringify(x)}`;
    });
    out.notJson = S.parse('{nope').scenario;
    out.notObj = S.parse('[1,2]').scenario;
    const p = S.parse({
      name: '  Mixed  ',
      weather: 'snow',
      machine: 'excavator',
      night: true,
      events: [
        { at: 90, act: { do: 'fault', what: 'brakes' } },
        { at: 10, act: { do: 'person', script: 'rear' } },
        { at: -5, act: { do: 'clear' } },
        { at: 30, act: { do: 'vehicle', script: 'sideways' } },
        { at: 40, act: { do: 'message', text: '' } },
        { at: 50, act: { do: 'launch' } },
        { at: 4000, act: { do: 'clear' } },
        { at: '20', act: { do: 'weather', weather: 'dust' } },
      ],
    });
    out.mixed = { name: p.scenario.name, weather: p.scenario.weather, machine: p.scenario.machine, night: p.scenario.night, detection: p.scenario.detection, events: p.scenario.events.map((e) => `${e.at}:${S.describe(e.act)}`), problems: p.problems };
    const run = new S.ScenarioRun(p.scenario);
    out.run = [run.tick(5).length, run.tick(5).map((e) => e.at), run.tick(15).map((e) => e.at), run.next?.at, run.done, run.tick(100).map((e) => e.at), run.done, run.fired, Math.round(run.time)];
    out.file = S.fileName({ ...S.blank('Wet shift: bench 3 / north') });
    out.clock = [S.clock(0), S.clock(65), S.clock(600)];
    return out;
  });
  r.check(res.samples.length === 3 && res.samples.every((x) => x === '0:true'), 'the ready-made scenarios read back as they are', J(res.samples));
  r.check(res.notJson === null && res.notObj === null, 'not JSON, or not a scenario object: refused', J([res.notJson, res.notObj]));
  const m = res.mixed;
  r.check(m.name === 'Mixed' && m.weather === 'clear' && m.machine === null && m.night && m.detection, 'a scenario checked field by field: unknown weather and machine left at their defaults', J(m));
  r.check(J(m.events) === J(['10:Person: into the rear blind spot', '20:Weather: dust', '90:Brake fade on']) && m.problems.length === 7, 'the events that can be read kept in time order; each one that cannot said why', J(m));
  r.check(J(res.run) === J([0, [10], [20], 90, false, [90], true, 3, 125]), 'the scenario clock: each event once, when its time comes', J(res.run));
  r.check(res.file === 'scenario-Wet-shift-bench-3-north.json' && J(res.clock) === J(['0:00', '1:05', '10:00']), 'file names and times', J([res.file, res.clock]));
}

const cabState = () => {
  const m = window.__vow.mine;
  const s = m.snapshot();
  return {
    weather: s.weather,
    wet: +m.wet.toFixed(2),
    faults: s.faults,
    vehicles: s.vehicles.length,
    people: s.workers.length,
    scenario: s.scenario && { name: s.scenario.name, fired: s.scenario.fired, of: s.scenario.of, next: s.scenario.next, log: s.scenario.log.length },
    detection: s.detection,
    machine: m.machine,
  };
};

async function cab(page, r) {
  await frames(page, 4);
  await toasts(page);
  await page.evaluate(() =>
    window.__vow.mine.command({
      type: 'scenario',
      scenario: {
        name: 'Test run',
        weather: 'rain',
        detection: false,
        events: [
          { at: 0, act: { do: 'message', text: 'Rain today' } },
          { at: 2, act: { do: 'vehicle', script: 'behind' } },
          { at: 3, act: { do: 'person', script: 'rear' } },
          { at: 4, act: { do: 'fault', what: 'brakes', on: true } },
          { at: 6, act: { do: 'weather', weather: 'dust' } },
          { at: 7, act: { do: 'night', on: true } },
        ],
      },
    }),
  );
  let s = await page.evaluate(cabState);
  const t0 = await toasts(page);
  r.check(s.scenario?.name === 'Test run' && s.scenario.of === 6 && s.weather.rain && !s.weather.dust && s.wet === 1 && !s.detection && t0.some((x) => /^Scenario: Test run · rain$/.test(x)), 'a scenario starts: its conditions now (rain: the ground wet already), proximity detection as it says', J(s) + J(t0));
  // Rain on the ground: less push before the blade stalls, the truck soaked too.
  const wet = await page.evaluate(() => {
    const v = window.__vow.mine.vehicle;
    const w = v.wet;
    v.wet = 1;
    const a = v.pushStall;
    v.wet = 0;
    const b = v.pushStall;
    v.wet = w;
    return { ratio: +(a / b).toFixed(2) };
  });
  r.check(wet.ratio === 0.7, 'wet ground: the dozer pushes 30 % less before it stalls', J(wet));

  await page.evaluate(() => window.__vow.mine.simulate(window.__vow.camera, 8, 0.1));
  s = await page.evaluate(cabState);
  const t1 = await toasts(page);
  const k = await page.evaluate(() => ({ dozer: window.__vow.mine.vehicle.brakeFade, wetK: +window.__vow.mine.truck.wet.toFixed(2), wetV: +window.__vow.mine.vehicle.wet.toFixed(2) }));
  r.check(s.scenario.fired === 6 && s.scenario.next === null && s.scenario.log === 6 && s.vehicles === 1 && s.people === 1, 'its events fire on its clock: the message, a light vehicle, a person', J(s));
  r.check(s.faults.brakes && k.dozer && s.weather.dust && !s.weather.rain && s.weather.night && t1.some((x) => /Brakes fading/.test(x)) && [...t0, ...t1].some((x) => /Instructor: Rain today/.test(x)) && t1.some((x) => /^Night and dust: lights on/.test(x)), 'then brake fade, dust in place of the rain, night: each said in the cab', J(s) + J(t1));
  r.check(s.wet < 1 && s.wet > 0.9 && Math.abs(k.wetK - s.wet) < 0.02 && Math.abs(k.wetV - s.wet) < 0.02, 'the rain stopped: the ground starts drying (both machines)', J({ wet: s.wet, k }));

  // The light vehicle: an obstacle, on the guidance, gives way; Clear takes it away.
  const lv = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.command({ type: 'detection', on: true });
    m.command({ type: 'clearWorkers' });
    m.command({ type: 'vehicle', script: 'oncoming' });
    const l = m.lightVehicles.list[0];
    let gapMin = Infinity;
    const states = new Set();
    for (let i = 0; i < 1200 && l.state !== 'wait'; i++) {
      l.update(0.05, m.pose(), (x, z) => m.ground.height(x, z));
      gapMin = Math.min(gapMin, m.lightVehicles.nearest(m.pose()));
      states.add(l.state);
    }
    const obs = [];
    m.lightVehicles.obstacles(obs);
    const hz = m.lightVehicles.hazards(m.pose()).map((h) => h.label);
    const y0 = m.ground.height(m.pose().x, m.pose().z);
    return { state: l.state, gapMin: +gapMin.toFixed(1), level: Math.abs(l.y - y0) < 2.5, obs: obs.map((o) => o.name), hz, n: m.lightVehicles.list.length };
  });
  r.check(lv.state === 'wait' && lv.gapMin > 2 && lv.level && J(lv.obs) === J(['Light vehicle 2']) && /^VEHICLE \d+ m · /.test(lv.hz[0] ?? ''), 'a light vehicle head-on: stops short of the machine on its level, is an obstacle, and is labelled in the AR', J(lv));
  await page.evaluate(() => window.__vow.mine.command({ type: 'clearWorkers' }));
  r.check((await page.evaluate(cabState)).vehicles === 0, 'Clear takes the people and the vehicles away');

  // Stop; then a file that is not a scenario.
  await toasts(page);
  await page.evaluate(() => window.__vow.mine.command({ type: 'scenario', stop: true }));
  s = await page.evaluate(cabState);
  await page.evaluate(() => window.__vow.mine.command({ type: 'scenario', scenario: 'not a scenario' }));
  const t2 = await toasts(page);
  r.check(s.scenario === null && s.weather.dust && (await page.evaluate(cabState)).scenario === null && t2.some((x) => /^Scenario ended: Test run/.test(x)) && t2.some((x) => /^Scenario not started: not JSON/.test(x)), 'Stop ends it (the conditions stay); something that is not a scenario is refused and said', J(s) + J(t2));

  // An assessed run notes the scenario; the light vehicle in its log.
  const run = await page.evaluate(() => {
    const m = window.__vow.mine;
    m.command({ type: 'weather', dust: false, night: false });
    m.command({ type: 'fault', what: 'brakes', on: false });
    m.command({ type: 'assess', on: true });
    m.command({ type: 'scenario', scenario: { name: 'Noted', events: [{ at: 0, act: { do: 'vehicle', script: 'behind' } }] } });
    m.simulate(window.__vow.camera, 0.3, 0.1);
    const c = [...m.assessment.conditions];
    m.command({ type: 'assess', on: false });
    m.command({ type: 'scenario', stop: true });
    m.command({ type: 'clearWorkers' });
    return c;
  });
  r.check(run.includes('Scenario started: Noted') && run.includes('Light vehicle sent in: behind'), 'during an assessed run: the scenario and what it sent in go in the record', J(run));
}

async function consoleTab(page, r) {
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, acceptDownloads: true });
  const url = page.url();
  try {
    const cabPage = await ctx.newPage();
    cabPage.on('pageerror', (e) => r.check(false, `no page error in the cab tab (${e.message.slice(0, 200)})`));
    await cabPage.addInitScript(() => {
      localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true }));
      localStorage.setItem('vow.mine.tour', 'done');
    });
    await cabPage.goto(url);
    await cabPage.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 240000 });
    const cont = cabPage.getByText('Continue · 繼續');
    // Auto-enter can take the setup screen away between seeing the button and clicking it.
    if (await cont.count()) await cont.click({ timeout: 5000 }).catch(() => {});
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1400 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('#slib', { timeout: 120000 });

    // A ready-made one into the editor, an event added, run.
    await con.selectOption('#slib', 'sample:2');
    const ed = await con.evaluate(() => ({ name: document.querySelector('#sname').value, mach: document.querySelector('#smach').value, n: document.querySelectorAll('#sevents li:not(.empty)').length }));
    await con.fill('#sat', '5');
    await con.selectOption('#sact', 'vehicle:behind');
    await con.click('#sadd');
    const first = await con.evaluate(() => document.querySelector('#sevents li')?.textContent);
    r.check(ed.name === 'Brake fade on the ramp' && ed.mach === 'truck' && ed.n === 3 && /^0:05Light vehicle: into the blind spot behind/.test(first ?? ''), 'the editor: a ready-made scenario loaded, an event added in time order', J(ed) + first);
    await con.click('#srun');
    await until(cabPage, () => window.__vow.mine.scenario?.scenario.name === 'Brake fade on the ramp', 60000);
    await con.waitForFunction(() => !document.querySelector('#snow').hidden, null, { timeout: 60000 }).catch(() => {});
    const live = await cabPage.evaluate(() => ({ machine: window.__vow.mine.machine, of: window.__vow.mine.scenario?.scenario.events.length }));
    const box = await con.evaluate(() => document.querySelector('#snow').textContent);
    r.check(live.machine === 'truck' && live.of === 4 && /▶ Brake fade on the ramp/.test(box) && /0 \/ 4 events|1 \/ 4 events/.test(box), 'Run: the cab plays it (into the truck, as it says), the console follows it', J(live) + box);

    // Save: in the list, and the file (a download in a browser).
    await con.fill('#sname', 'Brake fade, my version');
    const [dl] = await Promise.all([con.waitForEvent('download', { timeout: 60000 }), con.click('#ssave')]);
    const file = await dl.path();
    const saved = file ? JSON.parse((await import('node:fs')).readFileSync(file, 'utf8')) : null;
    const lib = await con.evaluate(() => ({ store: JSON.parse(localStorage.getItem('vow.scenarios') ?? '[]').map((x) => x.name), opts: [...document.querySelectorAll('#slib optgroup[label="Saved here"] option')].map((o) => o.textContent) }));
    r.check(dl.suggestedFilename() === 'scenario-Brake-fade-my-version.json' && saved?.name === 'Brake fade, my version' && saved.events.length === 4 && J(lib.store) === J(['Brake fade, my version']) && lib.opts.length === 1, 'Save: kept in the list and written as a file', J(lib) + dl.suggestedFilename());

    // Open a file written by hand.
    const hand = JSON.stringify({ name: 'From a file', weather: 'fog', events: [{ at: 12, act: { do: 'person', script: 'front' } }, { at: 'soon', act: { do: 'clear' } }] });
    await con.setInputFiles('#sfile', { name: 'hand.json', mimeType: 'application/json', buffer: Buffer.from(hand) });
    await con.waitForFunction(() => document.querySelector('#sname').value === 'From a file', null, { timeout: 30000 }).catch(() => {});
    const opened = await con.evaluate(() => ({ name: document.querySelector('#sname').value, weather: document.querySelector('#sweather').value, n: document.querySelectorAll('#sevents li:not(.empty)').length, msg: document.querySelector('#smsg').textContent }));
    r.check(opened.name === 'From a file' && opened.weather === 'fog' && opened.n === 1 && /left out: event 2/.test(opened.msg), 'Open file: a scenario written by hand, what cannot be read said', J(opened));

    // The new injects, then Stop.
    await con.click('[data-vehicle="cross"]');
    await con.click('#brk');
    await con.click('#rain');
    await until(cabPage, () => window.__vow.mine.lightVehicles.list.length >= 1 && window.__vow.mine.truck.brakeFade && window.__vow.mine.weather.rain, 60000);
    await con.waitForFunction(() => document.querySelector('#brk').classList.contains('on') && document.querySelector('#rain').classList.contains('on'), null, { timeout: 60000 }).catch(() => {});
    const inj = await con.evaluate(() => ({ brk: document.querySelector('#brk').classList.contains('on'), rain: document.querySelector('#rain').classList.contains('on') }));
    await con.click('#sstop');
    await until(cabPage, () => !window.__vow.mine.scenario, 60000);
    const end = await cabPage.evaluate(() => ({ scenario: !!window.__vow.mine.scenario, lv: window.__vow.mine.lightVehicles.list.length, brakes: window.__vow.mine.truck.brakeFade }));
    r.check(inj.brk && inj.rain && !end.scenario && end.lv >= 1 && end.brakes, 'Inject: a light vehicle, brake fade, rain from the console; Stop ends the scenario', J(inj) + J(end));
  } finally {
    await ctx.close();
  }
}

export async function scenario(page, r) {
  await logic(page, r);
  await cab(page, r);
  await consoleTab(page, r);
  await frames(page, 1);
}
