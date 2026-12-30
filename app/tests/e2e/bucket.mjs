// The load in the excavator's bucket (block E5): its rating (struck, and heaped with ISO 7451's 1:1 heap
// for a hoe bucket); each soil's fill factor; the load drawn as its shape (level struck, a heap above it,
// rock as lumps of their sizes); spilled when the bucket isn't curled in, or swung hard with the stick out,
// landing on the ground; wet clay left stuck after a dump, knocked or shaken out; and the swing's
// acceleration, slower with the arm out and the bucket full.
import { press, pressUntil, toasts, until } from './lib.mjs';

const J = (s) => ' ' + JSON.stringify(s).slice(0, 900);
const inDigger = () => window.__vow.mine.machine === 'excavator';

export async function bucket(page, r) {
  if (!(await page.evaluate(inDigger))) await pressUntil(page, 'Shift+M', inDigger, 5000);
  if ((await page.evaluate(() => window.__vow.mine.state().engine)) !== 'running') {
    await press(page, 'Enter');
    await until(page, () => window.__vow.mine.state().engine === 'running', 10000);
  }
  if (await page.evaluate(() => window.__vow.mine.digger.hyd.locked)) await press(page, 'q');
  await toasts(page);

  // The rating, from the bucket's own shape: the struck volume (level with the plane through the cutting
  // edge and the back of the opening) and the heap on it at 1:1 (a hip roof, L²W/4 − L³/12).
  const rate = await page.evaluate(async () => {
    const { EX30_BUCKET_RATING: R, EX30_BUCKET_SHAPE: B, EX30_BUCKET_M3 } = await import('/src/scene/mine/excavator30.ts');
    const { heapVolume } = await import('/src/scene/mine/bucketload.ts');
    const { SOIL, SAND, CLAY, GRAVEL, ROCK } = await import('/src/scene/mine/soil.ts');
    const d = window.__vow.mine.digger;
    return {
      ...R,
      rated: EX30_BUCKET_M3,
      L: B.length,
      W: B.width,
      hip: heapVolume(B.length, B.width),
      unit: heapVolume(1, 1),
      cap: { earth: d.capFor(SOIL), sand: d.capFor(SAND), clay: d.capFor(CLAY), shot: d.capFor(GRAVEL), rock: d.capFor(ROCK) },
    };
  });
  r.check(
    Math.abs(rate.heaped - 1.57) < 0.005 && Math.abs(rate.heaped - rate.rated) < 1e-6 && rate.struck > 1.0 && rate.struck < 1.15 && Math.abs(rate.heap - rate.hip) < 1e-6 && Math.abs(rate.unit - 1 / 6) < 1e-9,
    `the bucket's rating: ${rate.struck.toFixed(2)} m³ struck, ${rate.heaped.toFixed(2)} m³ heaped (a 1:1 heap of ${rate.heap.toFixed(2)} m³ on its ${rate.L.toFixed(2)} × ${rate.W.toFixed(2)} m opening)`,
    J(rate),
  );
  const c = rate.cap;
  r.check(
    Math.abs(c.earth - 1.05 * 1.57) < 0.01 && c.sand < c.earth && c.clay > c.sand && c.shot < c.sand && c.rock < c.shot && Math.abs(c.rock - 0.7 * 1.57) < 0.01,
    `each soil fills it its own way: earth ${c.earth.toFixed(2)} m³, wet clay ${c.clay.toFixed(2)}, sand ${c.sand.toFixed(2)}, shot rock ${c.shot.toFixed(2)}, blasted rock ${c.rock.toFixed(2)}`,
    J(c),
  );

  // Held still and level (the boom up, the stick in, the bucket curled right in), loaded by hand: the
  // drawn load is level up to the struck volume, then heaps.
  const shape = await page.evaluate(async () => {
    const { SOIL, GRAVEL, ROCK, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    mine.teleport(-14, -6, 0.4);
    const pose = (j) => {
      [d.swing, d.boom, d.stick, d.bucket] = j;
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
    };
    const fillWith = (soil, v) => {
      d.fill = v;
      d.fillMass = v * SOILS[soil].density;
      d.fillSoil = soil;
      d.loadSeed++;
    };
    const out = [];
    for (const [soil, v] of [
      [SOIL, 0.5],
      [SOIL, 1.0],
      [SOIL, 1.4],
      [SOIL, 1.65],
      [GRAVEL, 1.3],
      [ROCK, 1.05],
    ]) {
      pose([0, 0.4, -0.4, 1.6]);
      fillWith(soil, v);
      const s0 = d.spilled;
      mine.drive(null);
      mine.simulate(cam, 0.6);
      const L = mine.ex30.loadShown;
      const g = mine.ex30.load.geometry;
      g.computeBoundingBox();
      const size = g.boundingBox.getSize(g.boundingBox.min.clone()).length();
      out.push({ soil, v, fill: d.fill, lost: d.spilled - s0, top: L.top, heapVol: L.heapVol, lumps: L.lumps, big: Math.max(0, ...L.sizes.slice(0, L.lumps)), heapShown: mine.ex30.heap.visible, loadShown: mine.ex30.load.visible, size, tilt: d.tilt });
    }
    return out;
  });
  const [s05, s10, s14, s165, shot, rock] = shape;
  r.check(
    s05.loadShown && s05.heapVol === 0 && !s05.heapShown && s10.heapVol === 0 && s10.size > s05.size && s14.heapVol > 0.1 && s165.heapVol > s14.heapVol && s165.heapShown && s165.top > s14.top && shape.every((s) => s.lost < 0.01),
    `the load shows its shape: level in the bucket up to the struck volume (0.5, 1.0 m³), then heaped above it (${s14.heapVol.toFixed(2)} m³ of heap at 1.4, ${s165.heapVol.toFixed(2)} at 1.65); held level and still, none spills`,
    J(shape),
  );
  r.check(
    shot.lumps > 0 && shot.big <= 0.65 && shot.big > 0.15 && rock.lumps > 0 && rock.big <= 0.8 && s165.lumps === 0,
    `rock comes as lumps of their sizes: shot rock ${shot.lumps} on top (the biggest ${shot.big.toFixed(2)} m), blasted rock ${rock.lumps} (${rock.big.toFixed(2)} m); earth none`,
    J({ shot, rock, earth: s165 }),
  );

  // Swung round level and tucked in, heaped earth stays in; the bucket held out (stick out, bucket not curled
  // in), heaped sand runs off over the lip onto the ground, and the card and a toast say so.
  const spill = await page.evaluate(async () => {
    const { SOIL, SAND, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    const pose = (j) => {
      [d.swing, d.boom, d.stick, d.bucket] = j;
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
    };
    const fillWith = (soil, v) => {
      d.fill = v;
      d.fillMass = v * SOILS[soil].density;
      d.fillSoil = soil;
      d.loadSeed++;
    };
    const swingTo = (to, lever = 1) => {
      const dir = Math.sign(to - d.swing) || 1;
      let i = 0;
      while (i++ < 400) {
        const w = Math.abs(d.rate.swing);
        if ((to - d.swing) * dir <= (w * w) / (2 * Math.max(0.05, d.swingAlpha)) + w * 0.2) break;
        run({ steer: -dir * lever }, 0.05);
      }
      i = 0;
      while (Math.abs(d.rate.swing) > 0.01 && i++ < 200) run(null, 0.05);
    };
    mine.teleport(-14, -6, 0.4);
    pose([0, 0.4, -0.4, 1.6]);
    fillWith(SOIL, d.capFor(SOIL));
    run(null, 0.5);
    let s0 = d.spilled;
    swingTo(Math.PI / 2);
    run(null, 0.5);
    const level = { fill: d.fill, lost: d.spilled - s0, swing: d.swing };
    // Out, and not curled right in (its opening tipped a little over 50° towards the lip): sand.
    pose([Math.PI / 2, 0.4, 0.5, 1.35]);
    fillWith(SAND, d.capFor(SAND));
    run(null, 0.05);
    const m = mine.ex30.mouth();
    const box = [m.x - 6, m.z - 6, m.x + 6, m.z + 6];
    const g0 = mine.soil(...box);
    s0 = d.spilled;
    run(null, 0.4);
    const card = mine.gs.card.lines.map((l) => l.text);
    const mid = { rate: d.spillRate, over: d.spillOver, tilt: d.tilt };
    run(null, 2);
    const out = { fill: d.fill, lost: d.spilled - s0, rise: mine.soil(...box) - g0, card, ...mid, st: mine.state() };
    return { level, out };
  });
  const t1 = await toasts(page);
  const o = spill.out;
  r.check(spill.level.lost < 0.03 && spill.level.swing > 1.5, `curled in and tucked, a heaped bucket of earth swings a quarter turn and keeps its load (${spill.level.lost.toFixed(3)} m³ off)`, J(spill.level));
  r.check(
    o.lost > 0.2 && o.over === 'lip' && Math.abs(o.rise - o.lost) < 0.3 * o.lost + 0.05 && o.card.some((l) => /^Spilling over the lip: curl the bucket in/.test(l)) && o.st.spilled > 0.2 && o.st.spillOver === 'lip',
    `held out and not curled in, heaped sand runs off over the lip (${o.lost.toFixed(2)} m³, tilted ${o.tilt.toFixed(0)}°) onto the ground (${o.rise.toFixed(2)} m³ there); the card says to curl it in`,
    J({ ...o, st: undefined }),
  );
  r.check(t1.some((x) => /^Spilling: \d\.\d\d m³ off the heap over the lip · the bucket isn't curled in/.test(x)), `and a toast: ${t1.find((x) => /^Spilling/.test(x))}`, J(t1));

  // Swung at full lever, a heaped bucket of sand loses more than swung gently: the load leans to the swing's
  // start and stop, and outwards as it swings.
  const swing = await page.evaluate(async () => {
    const { SAND, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    const trial = (lever, brake) => {
      [d.swing, d.boom, d.stick, d.bucket] = [0, 0.4, -0.4, 1.6];
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
      run(null, 0.3);
      d.fill = d.capFor(SAND);
      d.fillMass = d.fill * SOILS[SAND].density;
      d.fillSoil = SAND;
      d.loadSeed++;
      run(null, 1.5);
      const s0 = d.spilled;
      const a = [];
      let i = 0;
      while (d.swing < 1.3 && i++ < 400) {
        run({ steer: -lever }, 0.05);
        a.push(d.tilt);
      }
      // Stopped: hard (the lever thrown the other way) or let go and coasted down.
      i = 0;
      while (d.rate.swing > 0.01 && i++ < 200) {
        run(brake ? { steer: 1 } : null, 0.05);
        a.push(d.tilt);
      }
      run(null, 1);
      return { lost: d.spilled - s0, tilt: Math.max(...a), over: d.spillOver };
    };
    mine.teleport(-14, -6, 0.4);
    const gentle = trial(0.35, false);
    const hard = trial(1, true);
    return { gentle, hard, alpha: d.swingAlpha };
  });
  await toasts(page);
  r.check(
    swing.hard.lost > swing.gentle.lost + 0.01 && swing.hard.tilt > swing.gentle.tilt + 2,
    `swung at full lever, heaped sand loses ${swing.hard.lost.toFixed(2)} m³ (leaning ${swing.hard.tilt.toFixed(0)}°); swung gently, ${swing.gentle.lost.toFixed(2)} m³ (${swing.gentle.tilt.toFixed(0)}°)`,
    J(swing),
  );

  // Wet clay, tipped out: some stays stuck in the bucket, the card and a toast say so; shaken (the lever
  // flicked each way) it comes loose, and knocked on the open stop the rest.
  const clay = await page.evaluate(async () => {
    const { CLAY, SOILS } = await import('/src/scene/mine/soil.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const run = (c, s) => {
      mine.drive(c);
      mine.simulate(cam, s);
    };
    mine.teleport(-14, -6, 0.4);
    [d.swing, d.boom, d.stick, d.bucket] = [Math.PI / 2, 0.5, -0.2, 1.6];
    for (const k of Object.keys(d.rate)) d.rate[k] = 0;
    run(null, 0.3);
    d.fill = 1.4;
    d.fillMass = 1.4 * SOILS[CLAY].density;
    d.fillSoil = CLAY;
    d.loadSeed++;
    run(null, 0.5);
    run({ tilt: 0.6 }, 2.5);
    run({ tilt: 0.4 }, 0.15);
    run(null, 0.8);
    const dumped = { fill: d.fill, stuck: d.stuck, bucket: d.bucket, card: mine.gs.card.lines.map((l) => l.text), st: mine.state().stuck };
    // Shaken: the bucket flicked back and forth.
    [d.bucket] = [0.2];
    for (let i = 0; i < 6; i++) run({ tilt: i % 2 ? 1 : -1 }, 0.25);
    run(null, 0.5);
    const shaken = { fill: d.fill, stuck: d.stuck };
    // Knocked: tipped right out onto its stop, hard.
    for (let i = 0; i < 3; i++) {
      run({ tilt: -1 }, 0.4);
      run({ tilt: 1 }, 1.4);
    }
    run(null, 0.5);
    const knocked = { fill: d.fill, stuck: d.stuck };
    return { dumped, shaken, knocked };
  });
  const t2 = await toasts(page);
  const k = clay;
  r.check(
    k.dumped.stuck > 0.05 && k.dumped.stuck < 0.5 && Math.abs(k.dumped.fill - k.dumped.stuck) < 0.02 && k.dumped.st > 0.05 && k.dumped.card.some((l) => /m³ of wet clay stuck in it: knock it out on the stop, or shake it/.test(l)),
    `wet clay tipped out leaves ${k.dumped.stuck.toFixed(2)} m³ stuck in the bucket (of 1.40), and the card says to knock it out or shake it`,
    J(k.dumped),
  );
  r.check(t2.some((x) => /^Wet clay stuck in the bucket: \d\.\d\d m³ · knock it out/.test(x)), `and a toast: ${t2.find((x) => /^Wet clay/.test(x))}`, J(t2));
  r.check(
    k.shaken.stuck < 0.6 * k.dumped.stuck && k.knocked.stuck < 0.02 && k.knocked.fill < 0.02,
    `shaken, it comes loose (${k.shaken.stuck.toFixed(2)} m³ left); knocked on the stop, the rest (${k.knocked.stuck.toFixed(2)} m³ left)`,
    J(k),
  );

  // The swing: the same motor's torque against the upper's inertia, more with the arm out and the bucket
  // full: it picks up and stops slower.
  const sw = await page.evaluate(async () => {
    const { SOIL, SOILS } = await import('/src/scene/mine/soil.ts');
    const { EX30_SWING_TORQUE } = await import('/src/scene/mine/digger.ts');
    const mine = window.__vow.mine;
    const d = mine.digger;
    const cam = window.__vow.camera;
    const at = (j, fill) => {
      [d.swing, d.boom, d.stick, d.bucket] = j;
      for (const k of Object.keys(d.rate)) d.rate[k] = 0;
      d.fill = fill;
      d.fillMass = fill * SOILS[SOIL].density;
      d.fillSoil = SOIL;
      mine.drive(null);
      mine.simulate(cam, 0.1);
      const s = mine.state();
      return { I: s.swingInertia, alpha: s.swingAlpha };
    };
    const tucked = at([0, 0.8, -0.4, 1.6], 0);
    const out = at([0, 0.1, 1.0, 0.6], 1.65);
    at([0, 0.4, -0.4, 1.6], 0);
    return { tucked, out, T: EX30_SWING_TORQUE };
  });
  r.check(
    sw.out.I > 2 * sw.tucked.I && sw.tucked.alpha > 2 * sw.out.alpha && Math.abs(sw.tucked.alpha * sw.tucked.I - sw.T) < 2 && Math.abs(sw.out.alpha * sw.out.I - sw.T) < 2,
    `the swing picks up at ${sw.tucked.alpha.toFixed(2)} rad/s² tucked in and empty (${sw.tucked.I.toFixed(0)} t·m²), ${sw.out.alpha.toFixed(2)} with the arm out and the bucket full (${sw.out.I.toFixed(0)} t·m²): ${sw.T} kN·m of swing torque`,
    J(sw),
  );
  await page.evaluate(() => {
    const d = window.__vow.mine.digger;
    d.fill = d.fillMass = 0;
    d.stuck = 0;
  });
}
