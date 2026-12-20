// The 30 t excavator you drive (block 10, parts 2 and 3): climbing in (⇧M, the training menu, M back to the
// dozer), the ISO sticks on the keys moving each joint the right way, the joints stopping at the ends
// of their travel and the teeth at the ground, travelling on its tracks (along the undercarriage, so
// with the cab swung round the levers work backwards), stopping against another machine, the dozer
// stopping against it, the cab view swinging with the upper, the key guide and the card, the sound; and
// digging: the bucket filling as it is dragged through the ground, the ground going down, carrying the
// load round, tipping it out into a heap or into the truck.
import { frames, menuOpen, press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 700);
const inDigger = () => window.__vow.mine.machine === 'excavator';

export async function excavator(page, r) {
  // ⇧M: in; M: back to the dozer; the menu's row: in again.
  await toasts(page);
  await pressUntil(page, 'Shift+M', inDigger, 5000);
  let t = await toasts(page);
  let m = await page.evaluate(() => window.__vow.mine.machine);
  r.check(m === 'excavator' && t.some((x) => /In the excavator EX-30/.test(x)), '⇧M parked: into the excavator, with its controls said', J({ m, t }));
  await pressUntil(page, 'm', () => window.__vow.mine.machine === 'dozer', 5000);
  m = await page.evaluate(() => window.__vow.mine.machine);
  r.check(m === 'dozer', 'M in the excavator: back to the dozer', m);
  await pressUntil(page, 't', menuOpen);
  const row = await page.evaluate(() => window.__vow.mine.menu.items.findIndex((i) => i.id === 'dig'));
  const cur = await page.evaluate(() => window.__vow.mine.menu.sel);
  for (let i = cur; i < row; i++) await press(page, 'ArrowDown', 2);
  for (let i = cur; i > row; i--) await press(page, 'ArrowUp', 2);
  await press(page, 'Enter', 4);
  m = await page.evaluate(() => window.__vow.mine.machine);
  r.check(row > 0 && m === 'excavator', 'T, the menu row "Excavator · free digging": into the excavator (a pad reaches it too)', J({ row, m }));

  // Enter starts it; each key moves its joint the ISO way.
  await press(page, 'Enter');
  await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  const keys = await page.evaluate(async () => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const j = () => ({ swing: d.swing, boom: d.boom, stick: d.stick, bucket: d.bucket });
    const out = {};
    // The keys go through the same commands as a pad's sticks: hold each as a key would be held.
    for (const [name, c] of [
      ['A', { steer: -1 }],
      ['D', { steer: 1 }],
      ['W', { throttle: 1 }],
      ['S', { throttle: -1 }],
      ['Up', { lift: 1 }],
      ['Down', { lift: -1 }],
      ['Left', { tilt: -1 }],
      ['Right', { tilt: 1 }],
    ]) {
      // The arm up, clear of the heap in front of the stand.
      d.boom = 0.6;
      d.stick = 0.2;
      d.bucket = 0.4;
      d.swing = 0;
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
      const a = j();
      mine.drive(c);
      mine.simulate(cam, 1);
      mine.drive(null);
      mine.simulate(cam, 0.6);
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
      const b = j();
      out[name] = Object.fromEntries(Object.keys(a).map((k) => [k, +(b[k] - a[k]).toFixed(3)]));
    }
    return out;
  });
  const only = (o, k, sign) => Math.sign(o[k]) === sign && Math.abs(o[k]) > 0.1 && Object.entries(o).every(([kk, v]) => kk === k || Math.abs(v) < 0.02);
  r.check(
    only(keys.A, 'swing', 1) && only(keys.D, 'swing', -1) && only(keys.W, 'stick', 1) && only(keys.S, 'stick', -1) && only(keys.Up, 'boom', 1) && only(keys.Down, 'boom', -1) && only(keys.Left, 'bucket', 1) && only(keys.Right, 'bucket', -1),
    'ISO on the keys: A/D swing left/right, W/S stick out/in, ↑↓ boom up/down, ← curls and → dumps the bucket, each alone',
    J(keys),
  );

  // Its joints stop at the ends of their travel; held down, the teeth stop at the ground; the swing goes round.
  const ends = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    d.bucket = 0.4;
    mine.drive({ lift: 1, throttle: -1, tilt: -1 });
    mine.simulate(cam, 5);
    const up = { boom: d.boom, stick: d.stick, bucket: d.bucket };
    // Swing at full stick for 3 s: the class's 10 rpm (about 1.05 rad/s), less the start.
    d.swing = 0;
    mine.drive({ steer: -1 });
    mine.simulate(cam, 3);
    const swing = d.swing;
    // Boom down with the stick out over flat ground: the teeth bite in, then stop (pressing alone doesn't fill it).
    d.swing = 0;
    d.stick = 0.6;
    d.bucket = 0.2;
    mine.drive({ lift: -1 });
    mine.simulate(cam, 8);
    mine.drive(null);
    mine.simulate(cam, 0.3);
    const s = mine.state();
    const out = { up, swing, tipY: s.tipY, ground: s.tipGround, grounded: s.grounded, boom: d.boom, fill: d.fill, blocked: d.blocked };
    d.empty(mine.ex30);
    return out;
  });
  r.check(
    Math.abs(ends.up.boom - 0.8) < 1e-6 && Math.abs(ends.up.stick + 0.4) < 1e-6 && Math.abs(ends.up.bucket - 1.4) < 1e-6,
    `held, each joint stops at the end of its travel (boom ${ends.up.boom}, stick ${ends.up.stick}, bucket ${ends.up.bucket} rad)`,
    J(ends),
  );
  r.check(ends.swing > 2.6 && ends.swing < 3.15, `the upper swings at about the class's 10 rpm (${ends.swing.toFixed(2)} rad in 3 s)`, J(ends));
  r.check(
    ends.grounded && ends.fill > 0.05 && ends.fill <= 0.31 && ends.boom > -0.3,
    `boom held down: the teeth bite in and stop (${ends.fill.toFixed(2)} m³ in: pressing alone doesn't fill it)`,
    J(ends),
  );

  // Travel (R): W along the tracks, D turns right; with the cab swung round, W still drives the tracks' way.
  await toasts(page);
  await press(page, 'r');
  t = await toasts(page);
  const tr = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    d.boom = 0.4;
    mine.simulate(cam, 0.2);
    const a = { x: d.x, z: d.z, yaw: d.yaw };
    mine.drive({ throttle: 1 });
    mine.simulate(cam, 3);
    const b = { x: d.x, z: d.z, yaw: d.yaw, v: d.v, swing: d.swing };
    mine.drive({ steer: 1 });
    mine.simulate(cam, 2);
    const c = { yaw: d.yaw };
    mine.drive(null);
    mine.simulate(cam, 1);
    // Swung round: forward on the levers is towards the operator's back.
    d.swing = Math.PI;
    const e = { x: d.x, z: d.z, yaw: d.yaw };
    mine.drive({ throttle: 1 });
    mine.simulate(cam, 2);
    const f = { x: d.x, z: d.z };
    const rev = d.reversedTravel;
    const lines = mine.gs.card.lines.map((l) => l.text);
    const card = mine.guideState();
    mine.drive(null);
    mine.simulate(cam, 1);
    const fwd = (p, q, yaw) => -(q.x - p.x) * Math.sin(yaw) - (q.z - p.z) * Math.cos(yaw);
    return { travel: d.travel, along: fwd(a, b, a.yaw), v: b.v, swingKept: b.swing, turned: c.yaw - b.yaw, backAlong: fwd(e, f, e.yaw), cabFwd: -fwd(e, f, e.yaw), rev, lines, guide: card ? { m: card.machine, travel: card.travel } : null };
  });
  r.check(tr.travel && t.some((x) => /^Travel: /.test(x)), 'R: travel (the left stick and W/S/A/D drive the tracks)', J({ tr, t }));
  r.check(tr.along > 2.5 && tr.along < 4.6 && Math.abs(tr.swingKept) < 0.01 && tr.turned < -0.3, `travelling: W goes ${tr.along.toFixed(2)} m along the tracks in 3 s (the class's 5.5 km/h at most), the upper stays, D turns it right`, J(tr));
  r.check(tr.rev && tr.backAlong > 1 && tr.lines.some((l) => /levers work backwards/.test(l)), `cab swung round: W still drives the tracks' way, towards the operator's back (${tr.backAlong.toFixed(2)} m), and the card says the levers work backwards`, J(tr));
  r.check(tr.guide && tr.guide.m === 'excavator' && tr.guide.travel, 'the key guide shows the excavator, in travel', J(tr.guide));

  // Into the dozer: stopped short, and the dozer stops against it too.
  const hit = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const v = mine.vehicle;
    const cam = window.__vow.camera;
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    // The dozer 9 m ahead of the excavator's tracks.
    const fx = -Math.sin(d.yaw);
    const fz = -Math.cos(d.yaw);
    v.place(d.x + fx * 9, d.z + fz * 9, d.yaw + Math.PI / 2, mine.world);
    mine.simulate(cam, 0.2);
    mine.drive({ throttle: 1 });
    mine.simulate(cam, 8);
    const blocked = d.blocked;
    const gap = Math.hypot(v.x - d.x, v.z - d.z);
    const t = window.__toasts.splice(0);
    mine.drive(null);
    mine.simulate(cam, 0.5);
    // The dozer driven into the excavator.
    mine.switchMachine('dozer', true);
    mine.teleport(d.x - fx * 12, d.z - fz * 12, d.yaw);
    mine.drive({ throttle: 1 });
    mine.simulate(cam, 10);
    const dz = { blocked: v.blocked, gap: Math.hypot(v.x - d.x, v.z - d.z), there: mine.obstacles.some((o) => /excavator/i.test(o.name ?? '')) };
    mine.drive(null);
    mine.simulate(cam, 0.5);
    return { blocked, gap, t, dz };
  });
  r.check(hit.blocked === 'machine' && hit.gap > 3 && hit.t.some((x) => /in the way of the tracks/.test(x)), `driven at the dozer it stops short (${hit.gap.toFixed(1)} m centre to centre) and says so`, J(hit));
  r.check(hit.dz.there && hit.dz.blocked === 'hit' && hit.dz.gap > 4, `the dozer driven at it stops against it (${hit.dz.gap.toFixed(1)} m)`, J(hit.dz));

  // The cab view swings with the upper; the card is the excavator's; the sound works the pumps.
  const cab = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    mine.switchMachine('excavator', true);
    mine.teleport(-14, -6, 0.4);
    mine.drive({});
    d.swing = 0;
    mine.simulate(cam, 0.3);
    const p0 = mine.camPos.clone();
    d.swing = Math.PI / 2;
    mine.simulate(cam, 0.3);
    const p1 = mine.camPos.clone();
    const card = mine.gs.card;
    mine.drive({ lift: 1 });
    mine.simulate(cam, 0.5);
    const sp = { hyd: mine.sp.hyd, fire: mine.sp.fire, load: mine.sp.load, rpm: Math.round(mine.sp.rpm) };
    mine.drive(null);
    mine.simulate(cam, 0.3);
    // Where the eye is from the swing axis, before and after: a quarter turn round it.
    const r0 = Math.hypot(p0.x - d.x, p0.z - d.z);
    const r1 = Math.hypot(p1.x - d.x, p1.z - d.z);
    const turn = Math.atan2(p1.x - d.x, p1.z - d.z) - Math.atan2(p0.x - d.x, p0.z - d.z);
    return { r0, r1, turn: ((turn + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, y: p0.y - d.y, card: { title: card.title, lines: card.lines.map((l) => l.text) }, sp, view: mine.view.mode };
  });
  r.check(
    cab.view === 'cab' && Math.abs(cab.r0 - cab.r1) < 0.05 && Math.abs(Math.abs(cab.turn) - Math.PI / 2) < 0.1 && cab.y > 2.4 && cab.y < 3.0,
    `in the cab: the eye ${cab.y.toFixed(2)} m up, swung a quarter turn round with the upper (${cab.turn.toFixed(2)} rad)`,
    J(cab),
  );
  r.check(cab.card.title === 'EXCAVATOR EX-30' && cab.card.lines.some((l) => /swing .* boom .* stick .* bucket/.test(l)), `the card is the excavator's: ${cab.card.lines[0]}`, J(cab.card));
  r.check(cab.sp.fire === 1 && cab.sp.hyd > 0.3 && cab.sp.load > 0.3 && cab.sp.rpm > 1100, `the boom raised: the pumps heard (hyd ${cab.sp.hyd.toFixed(2)}), the engine up to ${cab.sp.rpm} rpm`, J(cab.sp));

  // Digging (part 3): crowd and curl it through the ground and it fills; the ground goes down by what went in;
  // curled up it carries the load round; tipped out, it lands in a heap, or in the truck under it.
  const dig = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const d = mine.digger;
    const k = mine.truck;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    mine.teleport(-14, -6, 0.4);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.6;
    d.bucket = 0.6;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    run({}, 0.3);
    const s0 = mine.state();
    const box = [s0.tipX - 5, s0.tipZ - 5, s0.tipX + 5, s0.tipZ + 5];
    const v0 = mine.soil(...box);
    // Boom down to the ground, then the stick in and the bucket curling: the dig.
    run({ lift: -1 }, 2.5);
    run({ throttle: -1, lift: -0.3 }, 1.5);
    run({ throttle: -1, tilt: -0.6, lift: -0.2 }, 1.5);
    run({ throttle: -0.6, tilt: -1, lift: 0.3 }, 1.5);
    const full = { fill: d.fill, mass: d.fillMass, soil: mine.state().fillSoil, dug: v0 - mine.soil(...box), blocked: d.blocked, card: mine.gs.card.lines.map((l) => l.text), load: mine.ex30.load.visible };
    // Out of the ground, curled; swung a quarter turn left.
    run({ tilt: -1, lift: 1, throttle: -0.5 }, 2);
    run({ steer: -1, lift: 0.3 }, 1.5);
    run(null, 0.5);
    const carried = { fill: d.fill, up: mine.ex30.mouthUp(), swing: d.swing };
    // Tipped out over the ground: a heap there.
    const m = mine.ex30.mouth();
    const hb = [m.x - 5, m.z - 5, m.x + 5, m.z + 5];
    const h0 = mine.soil(...hb);
    const poured0 = d.poured;
    run({ tilt: 1 }, 3);
    run(null, 0.5);
    const heap = { fill: d.fill, rise: mine.soil(...hb) - h0, poured: d.poured - poured0, to: mine.state().pouredTo, load: mine.ex30.load.visible };
    // Again, then over the truck parked across the arm: into its body, and its payload.
    run({ tilt: -1, lift: -0.4 }, 1.5);
    run({ steer: 1, lift: -0.3 }, 1.5);
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.6;
    d.bucket = 0.6;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    run({}, 0.3);
    run({ lift: -1 }, 2.5);
    run({ throttle: -1, lift: -0.3 }, 1.5);
    run({ throttle: -1, tilt: -0.6, lift: -0.2 }, 1.5);
    run({ throttle: -0.6, tilt: -1, lift: 0.3 }, 1.5);
    run({ tilt: -1, lift: 1, throttle: -0.5 }, 2);
    run({ steer: -1, lift: 0.3 }, 1.5);
    run(null, 0.5);
    const before = { fill: d.fill, mass: d.fillMass };
    const mouth = mine.ex30.mouth();
    const body = mine.adt.group.getObjectByName('adt-body');
    let tx = mouth.x;
    let tz = mouth.z;
    const yaw = d.yaw + d.swing + Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      k.place(tx, tz, yaw, mine.world);
      mine.truckLeft = mine.t;
      run(null, 0.2);
      const c = body.localToWorld(mouth.clone().set(0, 1, -2));
      tx += mouth.x - c.x;
      tz += mouth.z - c.z;
    }
    const p0 = k.payload;
    run({ tilt: 1 }, 3);
    run(null, 0.5);
    const truck = { payload: k.payload - p0, to: mine.state().pouredTo, fill: d.fill, card: mine.gs.card.lines.map((l) => l.text), heap: mine.adt.group.getObjectByName('adt-load')?.visible };
    k.payload = 0;
    return { full, carried, heap, before, truck };
  });
  r.check(
    dig.full.fill > 1.4 && dig.full.mass > 1.8 && dig.full.soil === 'Earth' && dig.full.load && dig.full.card.some((l) => /^Bucket 1\.\d\d of 1\.57 m³/.test(l)),
    `boom down, stick in, curl: the bucket fills (${dig.full.fill.toFixed(2)} m³, ${dig.full.mass.toFixed(1)} t of ${dig.full.soil.toLowerCase()}), the load shows in it and on the card`,
    J(dig.full),
  );
  r.check(Math.abs(dig.full.dug * 1.2 - dig.full.fill) < 0.12, `the ground goes down by what went in (${dig.full.dug.toFixed(2)} m³ in the bank, swelling to ${dig.full.fill.toFixed(2)} m³ loose)`, J(dig.full));
  r.check(dig.full.blocked === 'ground' && dig.full.card.some((l) => /Bucket full/.test(l)), 'full, it takes no more: the arm stops in the ground and the card says to curl, lift and swing', J(dig.full));
  r.check(dig.carried.fill > 1.0 && dig.carried.up > 0.2 && dig.carried.swing > 1.2, `curled up out of the ground, it carries the load round (${dig.carried.fill.toFixed(2)} m³ swung ${dig.carried.swing.toFixed(2)} rad)`, J(dig.carried));
  r.check(
    dig.heap.fill === 0 && !dig.heap.load && dig.heap.to === 'ground' && Math.abs(dig.heap.rise - dig.carried.fill) < 0.25 * dig.carried.fill,
    `tipped out over the ground it empties into a heap (${dig.heap.rise.toFixed(2)} m³ there)`,
    J(dig.heap),
  );
  r.check(
    dig.truck.to === 'truck' && dig.truck.fill === 0 && Math.abs(dig.truck.payload - dig.before.mass) < 0.3 && dig.truck.heap && dig.truck.card.some((l) => /Into the truck: payload/.test(l)),
    `tipped out over the truck's body: its payload goes up ${dig.truck.payload.toFixed(2)} t (the bucket held ${dig.before.mass.toFixed(2)} t) and the load shows in it`,
    J(dig.truck),
  );
  // The truck's side is steel: moved so the bucket hangs over its side, the boom lowered, the bucket stops on
  // the side's top (it doesn't go through) and the card says to lift it clear; raised, it comes free.
  const side = await page.evaluate(async () => {
    const { BODY } = await import('/src/scene/mine/adt.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const k = mine.truck;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    const body = mine.adt.group.getObjectByName('adt-body');
    const V = mine.ex30.mouth().constructor;
    // The bucket brought down to half a metre over the side's top (set, not driven), then the truck moved
    // so that its side is under the middle of the bucket.
    const top = body.localToWorld(new V(BODY.inner + 0.05, BODY.side, -2)).y;
    while (d.boom > -0.5 && mine.ex30.toothTip().y > top + 0.5) {
      d.boom -= 0.01;
      run(null, 0.02);
    }
    const yaw = k.yawF;
    let tx = k.x;
    let tz = k.z;
    for (let i = 0; i < 4; i++) {
      const mouth = mine.ex30.mouth();
      const c = body.localToWorld(new V(BODY.inner + 0.05, 1, -2));
      tx += mouth.x - c.x;
      tz += mouth.z - c.z;
      k.place(tx, tz, yaw, mine.world);
      mine.truckLeft = mine.t;
      run(null, 0.2);
    }
    const b0 = d.bumps;
    const p0 = k.payload;
    const boom0 = d.boom;
    let deepest = 0;
    let blocked = false;
    let card = [];
    for (let i = 0; i < 15; i++) {
      run({ lift: -1 }, 0.2);
      deepest = Math.max(deepest, mine.digSoil.solid(d.hull(mine.ex30)));
      if (d.blocked === 'truck') {
        blocked = true;
        card = mine.gs.card.lines.map((l) => l.text);
      }
    }
    const held = { boom: d.boom, tipY: mine.ex30.toothTip().y };
    run({ lift: 1 }, 1);
    run(null, 0.2);
    return { blocked, bumps: d.bumps - b0, deepest, card, boom0, held, freed: { boom: d.boom, blocked: d.blocked }, payload: k.payload - p0, top };
  });
  r.check(
    side.blocked && side.bumps > 0 && side.deepest < 0.05 && side.held.boom < side.boom0 && side.payload === 0 && side.card.some((l) => /truck's side/.test(l)),
    `lowered onto the truck's side, the bucket stops on it (at most ${(side.deepest * 100).toFixed(0)} mm into the steel) and the card says to lift it clear`,
    J(side),
  );
  r.check(side.freed.boom > side.held.boom + 0.1 && side.freed.blocked !== 'truck', 'raised, it comes free of the side', J(side.freed));

  // The cab monitor: the rear camera (on the counterweight) and the right one (on the deck's rail) show the
  // ground the seat can't see; drawn while the monitor is in view, not when looking away.
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: -20, pitch: -12 }));
  await frames(page, 4);
  const camA = await page.evaluate(() => window.__vow.mine.digCams().drawn);
  await frames(page, 10);
  const cams = await page.evaluate(() =>
    window.__vow.mine.digCams([
      { name: 'behind', back: 6, right: 0 },
      { name: 'right', back: 0, right: 5 },
      { name: 'ahead', back: -7, right: -1 },
      { name: 'left', back: 0, right: -5 },
    ]),
  );
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 160, pitch: 0 }));
  await frames(page, 4);
  const camB = await page.evaluate(() => window.__vow.mine.digCams().drawn);
  await frames(page, 10);
  const camC = await page.evaluate(() => window.__vow.mine.digCams().drawn);
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
  const s = cams.sees;
  r.check(
    s.behind.join() === 'rear' && s.right.join() === 'right' && !s.ahead.length && !s.left.length && cams.spread.every((v) => v > 0.05),
    'the cab monitor shows the rear camera (ground 6 m behind the counterweight) and the right one (5 m off the right side), pictures not blank',
    J(cams),
  );
  r.check(cams.drawn - camA >= 6 && camC === camB, `the monitor is drawn live while looked at (${cams.drawn - camA} pictures in 10 frames, a camera a frame in turn) and not at all when out of sight`, J({ camA, drawn: cams.drawn, camB, camC }));
  await frames(page, 2);
}
