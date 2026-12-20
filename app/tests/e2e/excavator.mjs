// The 30 t excavator you drive (block 10, part 2): climbing in (⇧M, the training menu, M back to the
// dozer), the ISO sticks on the keys moving each joint the right way, the joints stopping at the ends
// of their travel and the teeth at the ground, travelling on its tracks (along the undercarriage, so
// with the cab swung round the levers work backwards), stopping against another machine, the dozer
// stopping against it, the cab view swinging with the upper, the key guide and the card, the sound.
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
      d.boom = 0.3;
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
    // Boom down with the stick out over flat ground: the teeth stop on it.
    d.swing = 0;
    d.stick = 0.6;
    d.bucket = 0.2;
    mine.drive({ lift: -1 });
    mine.simulate(cam, 8);
    mine.drive(null);
    mine.simulate(cam, 0.3);
    const s = mine.state();
    return { up, swing, tipY: s.tipY, ground: s.tipGround, grounded: s.grounded, boom: d.boom };
  });
  r.check(
    Math.abs(ends.up.boom - 0.8) < 1e-6 && Math.abs(ends.up.stick + 0.4) < 1e-6 && Math.abs(ends.up.bucket - 1.4) < 1e-6,
    `held, each joint stops at the end of its travel (boom ${ends.up.boom}, stick ${ends.up.stick}, bucket ${ends.up.bucket} rad)`,
    J(ends),
  );
  r.check(ends.swing > 2.6 && ends.swing < 3.15, `the upper swings at about the class's 10 rpm (${ends.swing.toFixed(2)} rad in 3 s)`, J(ends));
  r.check(ends.grounded && ends.tipY > ends.ground - 0.07 && ends.tipY < ends.ground + 0.1 && ends.boom > -1.04, `boom held down: the teeth stop at the ground (${ends.tipY} m on ${ends.ground} m), not through it`, J(ends));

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
  await frames(page, 2);
}
