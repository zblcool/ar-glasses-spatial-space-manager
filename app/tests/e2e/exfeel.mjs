// How the excavator feels and sounds (block E14): the cylinders' end cushions (the joint slowed over the last of
// its stroke, a soft knock at the stop, the relief when held there); each function heard through its own valve,
// the swing motor and its brake valve, the travel alarm either way; the judder of the teeth through the ground
// felt in the seat; and the synth itself, rendered offline: each valve in its own band (boom lowest, bucket
// highest), the swing motor's whine rising with its speed, the brake valve's hiss, silence when nothing moves.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const fx = (x, n = 2) => (typeof x === 'number' ? x.toFixed(n) : String(x));
const inDigger = () => window.__vow.mine.machine === 'excavator';

/** In the cab, running, the lock lever up; out in the open on flat ground. */
async function ready(page) {
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  if (await page.evaluate(() => window.__vow.mine.digger.travel)) await press(page, 'r');
  await toasts(page);
}

/** The end cushions, the valves, the swing, the travel alarm, the judder: in the cab. */
async function cab(page, r) {
  await ready(page);
  const o = await page.evaluate(async () => {
    const { DIG_RATE, CUSHION } = await import('/src/scene/mine/digger.ts');
    const { EX30 } = await import('/src/scene/mine/excavator30.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const sp = mine.sp;
    const zero = () => {
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
    };
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    const hits = [];
    const hit0 = mine.sound.hit.bind(mine.sound);
    mine.sound.hit = (k) => {
      hits.push(+k.toFixed(3));
      hit0(k);
    };
    const out = { rate: DIG_RATE, cushion: CUSHION };
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    // Boom up to its stop at full lever, a step at a time: its speed against the room left to the stop. (The arm
    // up, clear of the ground.)
    d.boom = 0.45;
    d.stick = 0.2;
    d.bucket = 0.4;
    zero();
    run({}, 0.3);
    const trace = [];
    hits.length = 0;
    mine.drive({ lift: 1 });
    for (let i = 0; i < 150 && trace.filter((p) => p.room === 0).length < 20; i++) {
      const was = d.boom;
      mine.simulate(cam, 1 / 30);
      // (Its speed: the step's travel.)
      trace.push({ room: +(EX30.boom[1] - d.boom).toFixed(4), w: +((d.boom - was) * 30).toFixed(4), hit: +d.endHit.toFixed(3), relief: +sp.relief.toFixed(2) });
    }
    const open = trace.filter((p) => p.room > CUSHION.zone + 0.05);
    const inZone = trace.filter((p) => p.room > 0 && p.room < CUSHION.zone);
    const atStop = trace.findIndex((p) => p.room === 0);
    out.boom = {
      top: Math.max(...open.map((p) => p.w)),
      zone: inZone.map((p) => [p.room, p.w]),
      arrive: trace[atStop - 1]?.w,
      hitAt: trace[atStop]?.hit,
      hitAfter: Math.max(...trace.slice(atStop + 1).map((p) => p.hit)),
      relief: trace[trace.length - 1].relief,
      steps: atStop,
    };
    out.boomHits = hits.slice();
    run(null, 0.5);
    // The bucket curled to its stop the same way, and dumped to its other.
    d.bucket = 0.6;
    zero();
    run({}, 0.2);
    hits.length = 0;
    let arrive = 0;
    let endHit = 0;
    mine.drive({ tilt: -1 });
    for (let i = 0; i < 90 && d.bucket < EX30.bucket[1]; i++) {
      const was = d.bucket;
      mine.simulate(cam, 1 / 30);
      // (The speed it came in at: the last step's travel.)
      arrive = (d.bucket - was) * 30;
      endHit = Math.max(endHit, d.endHit);
    }
    out.curl = { at: d.bucket, arrive, endHit, hits: hits.slice() };
    run(null, 0.5);
    // Each function alone: its own valve heard, the others quiet.
    const alone = (c, set) => {
      Object.assign(d, set);
      zero();
      run({}, 0.3);
      run(c, 0.8);
      const v = { boom: +sp.valveBoom.toFixed(2), stick: +sp.valveStick.toFixed(2), bucket: +sp.valveBucket.toFixed(2), swing: +sp.swing.toFixed(2) };
      run(null, 0.6);
      return v;
    };
    out.vBoom = alone({ lift: 1 }, { boom: -0.2, stick: 0.3, bucket: 0.2 });
    out.vStick = alone({ throttle: 1 }, { boom: 0.6, stick: 0.2, bucket: 0.2 });
    out.vBucket = alone({ tilt: -1 }, { boom: 0.6, stick: 0.2, bucket: -0.4 });
    run(null, 0.5);
    // The swing: starting (the motor pushing as hard as it can), at speed, braking, stopped.
    d.swing = 0;
    d.boom = 0.4;
    zero();
    run({}, 0.3);
    run({ steer: -1 }, 0.4);
    out.swStart = { swing: +sp.swing.toFixed(2), push: +sp.swingPush.toFixed(2) };
    run({ steer: -1 }, 5);
    out.swSteady = { swing: +sp.swing.toFixed(2), push: +sp.swingPush.toFixed(2) };
    run(null, 0.3);
    out.swBrake = { swing: +sp.swing.toFixed(2), push: +sp.swingPush.toFixed(2) };
    run(null, 4);
    out.swStill = { swing: +sp.swing.toFixed(2), push: +sp.swingPush.toFixed(2), valves: sp.valveBoom + sp.valveStick + sp.valveBucket };
    // The judder: idle, then the teeth dragged through the ground (the eye's wobble, mm).
    const wobble = (c, s) => {
      mine.drive(c);
      const ys = [];
      let g = 0;
      for (let i = 0; i < Math.round(s * 30); i++) {
        mine.simulate(cam, 1 / 30);
        ys.push(mine.camPos.y);
        g = Math.max(g, mine.digGrind);
      }
      const m = ys.reduce((a, b) => a + b, 0) / ys.length;
      // (Less the slow drift: step to step.)
      let dd = 0;
      for (let i = 1; i < ys.length; i++) dd += (ys[i] - ys[i - 1]) ** 2;
      return { grind: +g.toFixed(2), mm: +(1000 * Math.sqrt(dd / (ys.length - 1))).toFixed(3), mean: m };
    };
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.6;
    d.bucket = 0.6;
    zero();
    run({}, 0.3);
    out.idle = wobble({}, 1);
    run({ lift: -1 }, 2.5);
    out.dig = wobble({ throttle: -1, lift: -0.3 }, 1.5);
    out.fill = d.fill;
    run({ tilt: -1, throttle: -0.3 }, 1.5);
    run({ lift: 1, tilt: -1 }, 2);
    d.empty(mine.ex30);
    run(null, 0.5);
    mine.sound.hit = hit0;
    return out;
  });
  const b = o.boom;
  const cap = (room) => o.rate.boom * (o.cushion.floor + (1 - o.cushion.floor) * (room / o.cushion.zone)) + 1e-6;
  r.check(
    b.top > 0.5 * o.rate.boom && b.zone.length >= 2 && b.zone.every(([room, w]) => w <= cap(room + w / 30)) && b.arrive < 0.45 * b.top,
    `the boom's end cushion: ${fx(b.top)} rad/s in the open, slowed over the last ${o.cushion.zone} rad (${b.zone.map(([x, w]) => `${fx(w)} at ${fx(x, 3)}`).join(', ')}), ${fx(b.arrive)} rad/s as it reaches the stop`,
    J(o.boom),
  );
  r.check(
    b.hitAt > 0 && b.hitAt <= 0.3 && b.hitAfter === 0 && o.boomHits.length === 1 && o.boomHits[0] <= 0.12 && b.relief > 0.3,
    `at the stop: a soft knock (${b.hitAt}, heard ${o.boomHits.join(', ')}), none while it is held there, the valve over relief (${b.relief})`,
    J({ boom: o.boom, hits: o.boomHits }),
  );
  r.check(
    o.curl.at === 1.7 && o.curl.endHit > 0 && o.curl.endHit <= 0.3 && Math.abs(o.curl.arrive) < 0.45 * o.rate.bucket,
    `the bucket curled to its stop: cushioned too (${fx(o.curl.arrive)} rad/s at the stop, a knock of ${fx(o.curl.endHit)})`,
    J(o.curl),
  );
  const own = (v, k) => v[k] > 0.6 && Object.entries(v).every(([kk, x]) => kk === k || x < 0.05);
  r.check(own(o.vBoom, 'boom') && own(o.vStick, 'stick') && own(o.vBucket, 'bucket'), 'each function heard through its own valve: boom, stick, bucket each alone', J({ boom: o.vBoom, stick: o.vStick, bucket: o.vBucket }));
  r.check(
    o.swStart.push > 0.8 && o.swStart.swing > 0.05 && o.swStart.swing < 0.6 && o.swSteady.swing > 0.9 && o.swSteady.push < 0.1 && o.swBrake.push > 0.8 && o.swBrake.swing < o.swSteady.swing && o.swStill.swing === 0 && o.swStill.push === 0,
    `the swing motor: its brake valve heard starting (${o.swStart.push}) and braking (${o.swBrake.push}), not at speed (${o.swSteady.push}, the motor at ${o.swSteady.swing}); quiet once stopped`,
    J({ start: o.swStart, steady: o.swSteady, brake: o.swBrake, still: o.swStill }),
  );
  r.check(
    o.idle.grind === 0 && o.dig.grind > 0.3 && o.fill > 0.1 && o.dig.mm > 2 * o.idle.mm && o.dig.mm < 3,
    `the teeth through the ground felt in the seat: the eye's step-to-step wobble ${o.dig.mm} mm digging (grind ${o.dig.grind}), ${o.idle.mm} mm idling`,
    J({ idle: o.idle, dig: o.dig, fill: o.fill }),
  );

  // The travel alarm: either way along the tracks, turning on the spot; not stopped, not with the arm only.
  await press(page, 'r');
  const al = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
      return mine.sp.backup;
    };
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    mine.carryPose();
    const o = { travel: d.travel, fwd: run({ throttle: 1 }, 1.5), stop: run(null, 2), back: run({ throttle: -1 }, 1.5), stop2: run(null, 2), spin: run({ steer: 1 }, 1.5), stop3: run(null, 2) };
    return o;
  });
  await press(page, 'r');
  const arm = await page.evaluate(() => {
    const mine = window.__vow.mine;
    mine.drive({ lift: 1 });
    mine.simulate(window.__vow.camera, 0.5);
    const b = mine.sp.backup;
    mine.drive(null);
    mine.simulate(window.__vow.camera, 0.5);
    return { travel: mine.digger.travel, backup: b };
  });
  r.check(
    al.travel && al.fwd === 1 && al.back === 1 && al.spin === 1 && al.stop === 0 && al.stop2 === 0 && al.stop3 === 0 && !arm.travel && arm.backup === 0,
    'the travel alarm: on travelling forward, back, and turning on the spot; off stopped, and with the arm only',
    J({ al, arm }),
  );
}

/** The synth on its own, rendered offline: each new sound where it should be, and silence. */
async function synth(page, r) {
  const o = await page.evaluate(async () => {
    const { DozerSynth, silentParams } = await import('/src/scene/mine/synth.ts');
    const SR = 48000;
    /** Half a second's settling, then a second measured: RMS, and zero crossings a second (where the energy is). */
    const hear = (set) => {
      const s = new DozerSynth(SR);
      const p = silentParams();
      p.master = 1;
      p.engine = { gain: 1, pan: 0, cut: 16000 };
      p.rear = { gain: 1, pan: 0, cut: 16000 };
      Object.assign(p, set);
      s.set(p);
      const L = new Float32Array(128);
      const R = new Float32Array(128);
      let acc = 0;
      let n = 0;
      let zc = 0;
      let last = 0;
      for (let b = 0; b < Math.round((1.5 * SR) / 128); b++) {
        s.render(L, R, 128);
        if (b * 128 < 0.5 * SR) continue;
        for (let i = 0; i < 128; i++) {
          acc += L[i] * L[i];
          n++;
          if ((L[i] >= 0) !== (last >= 0)) zc++;
          last = L[i];
        }
      }
      return { rms: +Math.sqrt(acc / n).toFixed(5), zc: Math.round(zc / 2) };
    };
    return {
      none: hear({}),
      boom: hear({ valveBoom: 1 }),
      stick: hear({ valveStick: 1 }),
      bucket: hear({ valveBucket: 1 }),
      swingSlow: hear({ swing: 0.25 }),
      swingFast: hear({ swing: 1 }),
      brake: hear({ swingPush: 1 }),
      alarm: hear({ backup: 1 }),
    };
  });
  const between = (x, a, b) => x.rms > a && x.rms < b;
  r.check(o.none.rms < 1e-4, `the synth silent with nothing moving (RMS ${o.none.rms})`, J(o.none));
  r.check(
    between(o.boom, 0.002, 0.012) && between(o.stick, 0.002, 0.012) && between(o.bucket, 0.002, 0.012) && o.boom.zc < o.stick.zc && o.stick.zc < o.bucket.zc && o.boom.zc > 400 && o.bucket.zc < 2400,
    `each valve in its own band, quiet: boom ${o.boom.zc} Hz, stick ${o.stick.zc} Hz, bucket ${o.bucket.zc} Hz (RMS ${o.boom.rms}, ${o.stick.rms}, ${o.bucket.rms})`,
    J({ boom: o.boom, stick: o.stick, bucket: o.bucket }),
  );
  r.check(
    between(o.swingFast, 0.001, 0.012) && o.swingSlow.rms > 0 && o.swingFast.zc > 1.5 * o.swingSlow.zc && between(o.brake, 0.002, 0.015) && o.brake.zc > 1000,
    `the swing motor's whine rising with its speed (${o.swingSlow.zc} Hz at a quarter, ${o.swingFast.zc} Hz flat out), its brake valve a hiss (${o.brake.zc} Hz, RMS ${o.brake.rms})`,
    J({ slow: o.swingSlow, fast: o.swingFast, brake: o.brake }),
  );
  r.check(o.alarm.rms > 0.005, `the travel alarm sounds (RMS ${o.alarm.rms})`, J(o.alarm));
}

export async function exfeel(page, r) {
  await synth(page, r);
  await cab(page, r);
}
