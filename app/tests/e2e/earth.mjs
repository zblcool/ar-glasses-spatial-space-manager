// How the ground answers the excavator (block E6): soil let go heaps into a cone at its angle of repose
// (earth steeper than sand, round, not a square pyramid); a face cut steeper than it stands falls in within
// seconds, one between that and the angle of repose ravels down over a minute, faster undercut, and faces
// not cut by the work (the pit's own) stay; soil in its three states (in place, loose, compacted) and its
// swell: what is dug in place, swollen in the bucket, heaped where it is tipped and pressed down by the
// tracks all come to the same in-place volume.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';

export async function earth(page, r) {
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  await toasts(page);

  // Pads laid out flat away from the work (each 24 m square), of earth and of sand.
  const cone = await page.evaluate(async () => {
    const { SOIL, SAND, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const g = mine.ground;
    const pad = (cx, cz, soil) => {
      const h0 = g.height(cx, cz);
      g.sculpt(cx - 12, cz - 12, cx + 12, cz + 12, () => ({ firm: h0, loose: 0, soil }));
      return h0;
    };
    // The heap's slope: from its top down to a quarter of its height, along eight ways out.
    const measure = (cx, cz, h0) => {
      let top = -Infinity;
      let px = cx;
      let pz = cz;
      for (let z = cz - 2; z <= cz + 2; z += 0.5) for (let x = cx - 2; x <= cx + 2; x += 0.5) if (g.height(x, z) > top) [top, px, pz] = [g.height(x, z), x, z];
      const h = top - h0;
      const ways = [];
      for (let a = 0; a < 8; a++) {
        const ux = Math.cos((a * Math.PI) / 4);
        const uz = Math.sin((a * Math.PI) / 4);
        let r = 0;
        while (r < 11 && g.height(px + ux * r, pz + uz * r) - h0 > h * 0.25) r += 0.05;
        ways.push({ r, slope: (Math.atan((0.75 * h) / r) * 180) / Math.PI });
      }
      const rs = ways.map((w) => w.r);
      return { h, slope: ways.reduce((s, w) => s + w.slope, 0) / 8, axes: (rs[0] + rs[2] + rs[4] + rs[6]) / 4, diag: (rs[1] + rs[3] + rs[5] + rs[7]) / 4 };
    };
    // (Flat ground well away from the work: 90 m behind the excavator's stand.)
    const at = (dx) => ({ x: mine.digger.x + dx, z: mine.digger.z + 90 });
    const out = {};
    for (const [name, soil, dx] of [
      ['earth', SOIL, -120],
      ['sand', SAND, -90],
    ]) {
      const c = at(dx);
      const h0 = pad(c.x, c.z, soil);
      const a0 = g.account(c.x - 12, c.z - 12, c.x + 12, c.z + 12);
      for (let i = 0; i < 8; i++) g.drop(c.x + 0.3 * Math.sin(i), c.z + 0.3 * Math.cos(i), 1.5, soil);
      const a1 = g.account(c.x - 12, c.z - 12, c.x + 12, c.z + 12);
      out[name] = { ...measure(c.x, c.z, h0), repose: SOILS[soil].repose, loose: a1.loose - a0.loose, bank: a1.bank - a0.bank, swell: SOILS[soil].swell };
    }
    return out;
  });
  const e = cone.earth;
  const s = cone.sand;
  r.check(
    Math.abs(e.slope - e.repose) < 4 && Math.abs(s.slope - s.repose) < 4 && e.slope > s.slope + 1.5 && Math.abs(e.diag / e.axes - 1) < 0.12 && Math.abs(s.diag / s.axes - 1) < 0.12,
    `tipped in one place, 12 m³ heaps into a cone at its angle of repose: earth ${e.slope.toFixed(1)}° (its ${e.repose}°, ${e.h.toFixed(2)} m high), sand ${s.slope.toFixed(1)}° (${s.repose}°); round (out along the diagonals ${((e.diag / e.axes - 1) * 100).toFixed(0)}% against the axes)`,
    J(cone),
  );
  r.check(
    Math.abs(e.loose - 12) < 0.05 && Math.abs(e.bank - 12 / e.swell) < 0.05 && Math.abs(s.loose - 12) < 0.05,
    `the heap holds what was tipped: ${e.loose.toFixed(2)} m³ loose, ${e.bank.toFixed(2)} m³ as it was in place (earth swells ${e.swell}×)`,
    J(cone),
  );

  // Cut faces: a pit 2 m deep cut straight down in earth falls in within seconds, then ravels down towards
  // its angle of repose; the same in sand falls straight to it; a face standing up from a fill (not cut by
  // the work, like the pit's own benches) stays.
  const wall = await page.evaluate(async () => {
    const { SOIL, SAND, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const g = mine.ground;
    const cam = window.__vow.camera;
    const run = (sec) => {
      mine.drive(null);
      mine.simulate(cam, sec);
    };
    // The steepest slope of any face over the box (deg), between corners 0.5 m apart.
    const steepest = (cx, cz, R) => {
      let m = 0;
      for (let z = cz - R; z <= cz + R; z += 0.5) {
        for (let x = cx - R; x <= cx + R; x += 0.5) {
          const h = g.height(x, z);
          m = Math.max(m, Math.abs(h - g.height(x + 0.5, z)), Math.abs(h - g.height(x, z + 0.5)));
        }
      }
      return (Math.atan(m / 0.5) * 180) / Math.PI;
    };
    const pit = (cx, cz, soil, depth, kind) => {
      const h0 = g.height(cx, cz);
      g.sculpt(cx - 12, cz - 12, cx + 12, cz + 12, (x, z, base) => {
        const inside = Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2;
        // kind: 'cut' straight down; 'fill': the ground raised round a hole left as it was made.
        if (kind === 'fill') return { firm: inside ? base : base + depth, loose: 0, soil };
        return { firm: inside ? h0 - depth : h0, loose: 0, soil };
      });
      mine.settleAt(cx, cz);
      return h0;
    };
    const out = {};
    for (const [name, soil, dx, kind] of [
      ['earth', SOIL, -60, 'cut'],
      ['sand', SAND, -30, 'cut'],
      ['fill', SOIL, 90, 'fill'],
    ]) {
      const cx = mine.digger.x + dx;
      const cz = mine.digger.z + 90;
      pit(cx, cz, soil, 2, kind);
      // (What has fallen: the loose soil in the box; the pads start with none.)
      const fallen = () => g.account(cx - 12, cz - 12, cx + 12, cz + 12).loose;
      const a0 = g.account(cx - 12, cz - 12, cx + 12, cz + 12);
      const s0 = steepest(cx, cz, 4);
      run(3);
      const f3 = fallen();
      const s3 = steepest(cx, cz, 4);
      run(57);
      const f60 = fallen();
      const s60 = steepest(cx, cz, 4);
      const a1 = g.account(cx - 12, cz - 12, cx + 12, cz + 12);
      out[name] = { s0, s3, s60, f3, f60, bank: a1.bank - a0.bank, loose: a1.loose, stand: SOILS[soil].stand, repose: SOILS[soil].repose, floor: g.height(cx, cz) };
    }
    return out;
  });
  const t1 = await toasts(page);
  const W = wall;
  r.check(
    W.earth.s0 > 75 && W.earth.f3 > 1 && W.earth.s3 < W.earth.stand + 2 && W.earth.s60 < W.earth.s3 - 8 && W.earth.s60 < 48,
    `a pit cut 2 m straight down in earth falls in within seconds (${W.earth.f3.toFixed(1)} m³ in 3 s, its sides from ${W.earth.s0.toFixed(0)}° to ${W.earth.s3.toFixed(0)}°, under the ${W.earth.stand}° it stands at), then ravels down towards its angle of repose (${W.earth.s60.toFixed(0)}° after a minute, ${W.earth.f60.toFixed(1)} m³ in all)`,
    J(W.earth),
  );
  r.check(
    W.sand.s3 < W.sand.stand + 6 && W.sand.f3 > W.earth.f3 && W.sand.s60 < W.sand.repose + 8,
    `in sand it runs in at once, more of it (${W.sand.f3.toFixed(1)} m³ in 3 s, ${W.sand.s3.toFixed(0)}°; ${W.sand.s60.toFixed(0)}° after a minute, its angle of repose ${W.sand.repose}°)`,
    J(W.sand),
  );
  r.check(W.fill.f60 === 0 && W.fill.s60 > 75, `a face not cut by the work (a fill round a hole, as the pit's own benches) stands: nothing falls (${W.fill.s60.toFixed(0)}°)`, J(W.fill));
  r.check(
    Math.abs(W.earth.bank) < 0.05 && Math.abs(W.sand.bank) < 0.05 && W.earth.loose > 1,
    `what falls is the same soil, loose: ${W.earth.loose.toFixed(1)} m³ of it lies in the pit, ${W.earth.bank.toFixed(3)} m³ changed as it was in place`,
    J({ earth: W.earth.bank, sand: W.sand.bank }),
  );
  r.check(t1.some((x) => /^The cut face is falling in: \d+\.\d m³ so far · cut the sides back/.test(x)), `and a toast: ${t1.find((x) => /^The cut face/.test(x))}`, J(t1));

  // Undercut: two faces 2 m high in earth (taller than it stands at near vertical: its critical height is
  // 1.8 m), both sloped at about 50° (steeper than its angle of repose, gentler than it stands at); one has
  // its foot dug out straight down. The undercut one falls faster.
  const under = await page.evaluate(async () => {
    const { SOIL } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const g = mine.ground;
    const cam = window.__vow.camera;
    const face = (cx, cz, undercut) => {
      const h0 = g.height(cx, cz);
      g.sculpt(cx - 12, cz - 12, cx + 12, cz + 12, (x) => {
        // Down the x axis: flat, then the face 2 m down over 1.7 m, then the floor.
        const u = x - cx;
        let f = u < 0 ? 0 : u < 1.7 ? -2 * (u / 1.7) : -2;
        // The undercut: the face's foot taken out a further 0.6 m, straight down.
        if (undercut && u >= 1.3 && u < 2.3) f = Math.min(f, -2.6);
        return { firm: h0 + f, loose: 0, soil: SOIL };
      });
      mine.settleAt(cx + 1, cz);
    };
    const res = {};
    for (const [name, dx, cut] of [
      ['plain', 30, false],
      ['undercut', 60, true],
    ]) {
      const cx = mine.digger.x + dx;
      const cz = mine.digger.z + 105;
      face(cx, cz, cut);
      mine.drive(null);
      mine.simulate(cam, 4);
      res[name] = { fell: g.account(cx - 12, cz - 12, cx + 12, cz + 12).loose };
    }
    return res;
  });
  await toasts(page);
  r.check(
    under.undercut.fell > 3 * under.plain.fell && under.plain.fell > 0.005,
    `undercut at its foot, a face falls in faster: ${under.undercut.fell.toFixed(2)} m³ in 4 s against ${under.plain.fell.toFixed(2)} for the same face left whole`,
    J(under),
  );

  // The three states and swell, with the machine: dug in place, swollen in the bucket, heaped where it is
  // tipped, the same in place; then tracked over, pressed down into compacted soil, still the same.
  const states = await page.evaluate(async () => {
    const { SOIL, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const g = mine.ground;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    const swingTo = (to) => {
      const dir = Math.sign(to - d.swing) || 1;
      let i = 0;
      while (i++ < 400) {
        const w = Math.abs(d.rate.swing);
        if ((to - d.swing) * dir <= (w * w) / (2 * Math.max(0.05, d.swingAlpha)) + w * 0.2) break;
        run({ steer: -dir }, 0.05);
      }
      i = 0;
      while (Math.abs(d.rate.swing) > 0.01 && i++ < 200) run(null, 0.05);
    };
    mine.teleport(-14, -6, 0.4);
    // The ground round it laid out as flat earth, so all of it is earth.
    const cx = d.x;
    const cz = d.z;
    const h0 = g.height(cx, cz);
    g.sculpt(cx - 16, cz - 16, cx + 16, cz + 16, () => ({ firm: h0, loose: 0, soil: SOIL }));
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.6;
    d.bucket = 0.6;
    d.fill = d.fillMass = 0;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    run({}, 0.3);
    const box = [cx - 16, cz - 16, cx + 16, cz + 16];
    const A0 = g.account(...box);
    run({ lift: -1 }, 2.5);
    run({ throttle: -1, lift: -0.3 }, 1.5);
    run({ throttle: -1, tilt: -0.6, lift: -0.2 }, 1.5);
    run({ throttle: -0.6, tilt: -1, lift: 0.3 }, 1.5);
    let i = 0;
    while (mine.ex30.mouthUp() < 0.75 && d.bucket < 1.6 && i++ < 40) run({ tilt: -1, throttle: -0.3 }, 0.1);
    i = 0;
    while (mine.ex30.toothTip().y < h0 + 1.9 && i++ < 60) run({ lift: 1, tilt: -1 }, 0.1);
    const A1 = g.account(...box);
    const dug = { fill: d.fill, firm: A1.firm - A0.firm, loose: A1.loose - A0.loose, bank: A1.bank - A0.bank };
    swingTo(Math.PI / 2);
    run(null, 0.5);
    const m = mine.ex30.mouth();
    const hb = [m.x - 4, m.z - 4, m.x + 4, m.z + 4];
    const H0 = g.account(...hb);
    const fill = d.fill;
    run({ tilt: 1 }, 3);
    run(null, 2);
    const A2 = g.account(...box);
    const H1 = g.account(...hb);
    const tipped = { fill: d.fill, carried: fill, spilled: d.spilled, heap: H1.loose - H0.loose, heapBank: H1.bank - H0.bank, bank: A2.bank - A0.bank };
    // Tracked over: loose soil laid 0.25 m deep where the machine goes, then driven over it.
    d.swing = 0;
    d.boom = 0.6;
    d.stick = 0.2;
    d.bucket = 1.2;
    for (const j of Object.keys(d.rate)) d.rate[j] = 0;
    const ya = d.yaw;
    const fx = -Math.sin(ya);
    const fz = -Math.cos(ya);
    // Behind the machine (the way it backs), clear of the dig.
    const lx = cx - fx * 9;
    const lz = cz - fz * 9;
    const hl = g.height(lx, lz);
    g.sculpt(lx - 4, lz - 4, lx + 4, lz + 4, () => ({ firm: hl, loose: 0.25, soil: SOIL }));
    const B0 = g.account(...box);
    const c0 = mine.digCompacted;
    d.travel = true;
    run({ throttle: -1 }, 9);
    run(null, 1);
    d.travel = false;
    const B1 = g.account(...box);
    return {
      swell: SOILS[SOIL].swell,
      shrink: SOILS[SOIL].shrink,
      dug,
      tipped,
      tracked: { moved: Math.hypot(d.x - cx, d.z - cz), loose: B1.loose - B0.loose, compacted: B1.compacted - B0.compacted, bank: B1.bank - B0.bank, lost: mine.digCompacted - c0, st: mine.state().compacted },
    };
  });
  const D = states.dug;
  const T = states.tipped;
  const K = states.tracked;
  r.check(
    D.fill > 1.3 && Math.abs(-D.bank * states.swell - D.fill) < 0.02 * D.fill,
    `dug: ${(-D.bank).toFixed(2)} m³ out of the ground in place, ${D.fill.toFixed(2)} m³ loose in the bucket (it swells ${states.swell}×; what fell in from the sides counted loose where it lies)`,
    J(states),
  );
  r.check(
    T.fill === 0 && Math.abs(T.heap - T.carried) < 0.05 && Math.abs(T.heapBank - T.carried / states.swell) < 0.04 && Math.abs(T.bank) < 0.03,
    `tipped out, the heap is ${T.heap.toFixed(2)} m³ loose (${T.carried.toFixed(2)} carried), ${T.heapBank.toFixed(2)} m³ as it was in place; the ground round it all the same as it was (${T.bank.toFixed(3)} m³ changed)`,
    J(T),
  );
  r.check(
    K.moved > 4 && K.compacted > 0.5 && K.loose < -0.5 && Math.abs(K.compacted - (K.lost * states.shrink) / (states.swell - states.shrink)) < 0.02 * K.compacted && Math.abs(K.bank) < 0.03 && Math.abs(K.st - K.lost) < 0.01,
    `tracked over loose earth, ${(K.compacted + K.lost).toFixed(2)} m³ of it pressed into ${K.compacted.toFixed(2)} m³ compacted (${states.shrink} of its volume in place against ${states.swell} loose), the same in place (${K.bank.toFixed(3)} m³ changed)`,
    J(K),
  );
  await page.evaluate(() => {
    const d = window.__vow.mine.digger;
    d.travel = false;
    d.fill = d.fillMass = 0;
  });
}
