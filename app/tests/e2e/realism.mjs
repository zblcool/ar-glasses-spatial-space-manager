// How real the machines are: the dozer's and the truck's sizes against published figures for
// their class (scene/mine/reference.ts), what each hides from the seat, after ISO 5006's 12 m
// test circle (scene/mine/visibility.ts), and what the truck's mirrors show (scene/mine/mirrors.ts).
// The pictures and tables for people are made by tests/realism/.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frames, until } from './lib.mjs';

const J = (o) => ' ' + JSON.stringify(o).slice(0, 600);

export async function realism(page, r) {
  const dims = await page.evaluate(() => window.__vow.mine.dims());
  const by = Object.fromEntries(dims.map((d) => [d.key, d]));
  for (const k of ['cabTop', 'stackTop', 'gauge', 'shoe', 'bladeWidth', 'lengthWithBlade', 'shoePitch', 'grouserHeight']) {
    const d = by[k];
    r.check(d && d.ok, `dozer: ${d?.label ?? k} matches its class (${d?.model.toFixed(3)} m against ${d?.ref.toFixed(3)} m)`, J(d));
  }
  // The undercarriage counted: shoes, track rollers and the carrier roller, each side, as on the class's sheet.
  const parts = await page.evaluate(() => window.__vow.mine.parts());
  r.check(parts && parts.length === 3 && parts.every((p) => p.ok), `dozer: ${parts?.map((p) => `${p.label}: ${p.model}`).join(', ')}, as on the class's sheet`, J(parts));
  await exterior(page, r);
  await lighting(page, r);
  await page.evaluate(() => {
    window.__vow.mine.vehicle.lift = 0.3;
  });
  await frames(page, 4);
  const f = await page.evaluate(() => window.__vow.mine.visibility(2));
  const at = (deg) => Math.round((((deg % 360) + 360) % 360) / f.step);
  r.check(f.eye[1] > 3.5 && f.eye[1] < 3.8, `the seated eye is ${f.eye[1].toFixed(2)} m over the ground, as in a cab of this class`, J(f.eye));
  const ahead = [-4, -2, 0, 2, 4].every((d) => !f.head[at(d)]);
  // Each front post (with its glass band) masks about 4° at head height, the stack and precleaner 2°: a guard
  // against them growing, not a figure from the standard (whose allowed widths we have not seen).
  const narrow = f.headMaskings.filter((m) => Math.abs(m.from) < 45 || Math.abs(m.to) < 45).every((m) => m.width <= 0.9);
  r.check(ahead && narrow, "from the seat a person 12 m ahead is in view over the hood and blade; no post or the stack hides more than 0.9 m of the circle", J(f.headMaskings));
  const front = f.sectors.ground.find((s) => s.name === 'front');
  r.check(front.masked > 8 && f.nearest[at(0)] >= 10, 'with the blade carried, the ground just ahead is hidden behind it (as from a real dozer seat)', J({ front, nearest: f.nearest[at(0)] }));
  // Abeam (70°–110° each side; the door post stands somewhere in there): the nearest ground seen.
  const abeam = (sgn) => Math.min(...Array.from({ length: 21 }, (_, i) => f.nearest[at(sgn * (70 + i * 2))]));
  const [L, R] = [abeam(1), abeam(-1)];
  r.check(L < 5 && R < 5, `to the sides the ground is in view from ${L.toFixed(1)} m (left) and ${R.toFixed(1)} m (right)`, J({ L, R }));
  await truck(page, r);
  await motion(page, r);
  await stance(page, r);
  await loaderDims(page, r);
  await haulDims(page, r);
  await excDims(page, r);
  await ex30Dims(page, r);
  await ex30Cab(page, r);
  await cylinders(page, r);
  await silhouettes(page, r);
  await cabLight(page, r);
  await clods(page, r);
}

/**
 * Clods (R6): soil spilling round the ends of a loaded blade as the dozer pushes, falling, rolling
 * a little and lying in a row either side of the cut; none from a blade standing still or carried
 * empty. (The truck's tail lets its clods go with the rocks: the dump in stance().)
 */
async function clods(page, r) {
  const c = await page.evaluate(() => {
    const m = window.__vow.mine;
    const cam = window.__vow.camera;
    if (m.machine !== 'dozer') m.switchMachine('dozer', true);
    const v = m.vehicle;
    const from = { x: v.x, z: v.z, yaw: v.yaw };
    v.engine = 'running';
    // Carried empty, driving: nothing falls.
    v.lift = 0.3;
    const e0 = m.clods().emitted.blade;
    for (let i = 0; i < 20; i++) {
      m.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 0.1);
    }
    const carried = m.clods().emitted.blade - e0;
    m.drive(null);
    m.teleport(from.x, from.z, from.yaw);
    m.simulate(cam, 0.5);
    // Blade down, push 8 s.
    for (let i = 0; i < 30; i++) {
      m.drive({ throttle: 0, steer: 0, lift: -1, tilt: 0 });
      m.simulate(cam, 0.1);
    }
    const e1 = m.clods().emitted.blade;
    let load = 0;
    let air = 0;
    for (let i = 0; i < 80; i++) {
      m.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 0.1);
      load = Math.max(load, v.load);
      air = Math.max(air, m.clods().clods.filter((k) => k.state === 'air').length);
    }
    const pushed = m.clods().emitted.blade - e1;
    // Stopped against the load: nothing more falls.
    for (let i = 0; i < 10; i++) {
      m.drive({ throttle: 0, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 0.1);
    }
    const e2 = m.clods().emitted.blade;
    for (let i = 0; i < 20; i++) {
      m.drive({ throttle: 0, steer: 0, lift: 0, tilt: 0 });
      m.simulate(cam, 0.1);
    }
    const standing = m.clods().emitted.blade - e2;
    const b = v.blade;
    const out = m.clods().clods.filter((k) => k.src === 'blade');
    const across = out.map((k) => Math.abs((k.x - b.cx) * b.ux + (k.z - b.cz) * b.uz));
    const mesh = m.scene.getObjectByName('clods');
    const res = {
      carried,
      pushed,
      standing,
      load,
      air,
      states: [...new Set(out.map((k) => k.state))],
      across: [Math.min(...across), Math.max(...across)],
      halfW: b.halfW,
      left: out.filter((k, i) => (k.x - b.cx) * b.ux + (k.z - b.cz) * b.uz < 0).length,
      gap: Math.max(...out.filter((k) => k.state === 'rest').map((k) => Math.abs(k.y - k.ground - k.r * 0.5))),
      sizes: [Math.min(...out.map((k) => k.r)), Math.max(...out.map((k) => k.r))],
      instanced: !!mesh?.isInstancedMesh,
      drawn: mesh?.count,
    };
    m.drive(null);
    m.teleport(from.x, from.z, from.yaw);
    m.simulate(cam, 0.3);
    return res;
  });
  r.check(
    c.carried === 0 && c.standing === 0 && c.pushed >= 8 && c.load > 4 && c.air >= 1 && c.states.includes('rest') && c.across[0] > c.halfW - 0.3 && c.across[1] < c.halfW + 2.5 && c.left > 2 && c.left < c.pushed - 2 && c.gap < 0.06 && c.sizes[1] < 0.25 && c.instanced && c.drawn >= c.pushed,
    `pushing a ${c.load.toFixed(1)} m³ blade for 8 s, ${c.pushed} clods spill round its ends (${c.left} left), fall and lie ${c.across[0].toFixed(1)}–${c.across[1].toFixed(1)} m out from its middle either side; none with the blade carried empty or standing (one instanced draw)`,
    J(c),
  );
}

/**
 * The sky's light in the cabs (R6): a surface in the cab sees the sky and the ground only through
 * the glass, so the roof, the floor and the panels under the sills shade it, and the cab is no longer
 * lit as if out in the open. Outside, nothing changes.
 */
async function cabLight(page, r) {
  const c = await page.evaluate(async () => {
    const { skyView, CAB_BOUNCE } = await import('/src/scene/mine/cabshade.ts');
    const { DOZER_CAB: C } = await import('/src/scene/mine/dozer.ts');
    const V = window.__vow.camera.position.constructor;
    const F = C.floor, R = C.roof;
    const at = (p, n) => skyView(new V(...p), new V(...n).normalize(), C);
    return {
      bounce: CAB_BOUNCE,
      floor: at([0, F + 0.02, 0.4], [0, 1, 0]),
      roof: at([0, R - 0.02, 0], [0, -1, 0]),
      panel: at([C.x - 0.05, F + 0.15, 0], [-1, 0, 0]),
      glassUp: at([0, R - 0.3, 0.2], [0, 1, 0]),
      outside: at([0, R + 0.5, -2], [0, 1, 0]),
      cabs: window.__vow.mine.cabShade(),
    };
  });
  r.check(
    c.outside === 1 && c.floor > 0.3 && c.floor < 0.65 && c.panel < c.floor && c.roof < 0.7 && c.glassUp < c.floor && [c.floor, c.roof, c.panel, c.glassUp].every((v) => v >= c.bounce),
    `in the dozer's cab the sky comes in through the glass only: the floor sees ${(c.floor * 100).toFixed(0)} %, the roof's underside ${(c.roof * 100).toFixed(0)} %, a panel under the sill ${(c.panel * 100).toFixed(0)} %, a surface under the roof facing up ${(c.glassUp * 100).toFixed(0)} % (out in the open 100 %)`,
    J(c),
  );
  const { dozer, truck } = c.cabs;
  r.check(
    dozer.inside > 1000 && truck.inside > 1000 && dozer.mean > 0.25 && dozer.mean < 0.7 && truck.mean > 0.25 && truck.mean < 0.7 && dozer.materials >= 5 && truck.materials >= 5,
    `both cabs are shaded: dozer ${dozer.inside} vertices inside, ${(dozer.mean * 100).toFixed(0)} % of the sky on average; truck ${truck.inside}, ${(truck.mean * 100).toFixed(0)} %`,
    J(c.cabs),
  );
}

const SILHOUETTES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'silhouettes.json');
const unpack = (m) => {
  const bits = new Uint8Array(m.w * m.h);
  let i = 0, cur = 0;
  for (const t of m.rle.split(',')) {
    const n = +t;
    if (cur) bits.fill(1, i, i + n);
    i += n;
    cur ^= 1;
  }
  return bits;
};
/** Intersection over union of two masks, and the pixels gained and lost. */
const overlap = (a, b) => {
  const x = unpack(a), y = unpack(b);
  let both = 0, either = 0, gained = 0, lost = 0;
  for (let i = 0; i < x.length; i++) {
    both += x[i] & y[i];
    either += x[i] | y[i];
    gained += y[i] & (x[i] ^ 1);
    lost += x[i] & (y[i] ^ 1);
  }
  return { iou: either ? both / either : 1, gained, lost };
};

/**
 * The machines' shapes against the baseline in the repo (tests/e2e/silhouettes.json): each machine
 * alone, flat, from fixed places outside and from the seat (MineScene.silhouettes). The same model
 * gives the same masks every run; a change to its shape shows as pixels that differ, and a view
 * under 98.5 % overlap fails, with a picture of what changed. After a deliberate change, write a new
 * baseline with VOW_UPDATE_SILHOUETTES=1 and look at the pictures before committing it.
 */
async function silhouettes(page, r) {
  const now = await page.evaluate(() => window.__vow.mine.silhouettes());
  const again = await page.evaluate(() => window.__vow.mine.silhouettes());
  const steady = now.every((m, i) => m.rle === again[i].rle);
  if (process.env.VOW_UPDATE_SILHOUETTES || !existsSync(SILHOUETTES)) {
    writeFileSync(SILHOUETTES, JSON.stringify({ note: 'MineScene.silhouettes(); rewrite with VOW_UPDATE_SILHOUETTES=1', views: now }, null, 0) + '\n');
    r.check(steady && now.length >= 16, `silhouette baseline written for ${now.length} views (${path.basename(SILHOUETTES)})`, J({ steady }));
    return;
  }
  const base = JSON.parse(readFileSync(SILHOUETTES, 'utf8')).views;
  const rows = [];
  const bad = [];
  for (const b of base) {
    const m = now.find((x) => x.name === b.name);
    const o = m ? overlap(b, m) : { iou: 0, gained: 0, lost: b.on };
    rows.push(`${b.name} ${(o.iou * 100).toFixed(2)}%`);
    if (o.iou < 0.985) {
      bad.push({ name: b.name, ...o });
      if (m) {
        // What changed: white both, red lost, green new.
        const x = unpack(b), y = unpack(m);
        const url = await page.evaluate(([w, h, x, y]) => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const g = c.getContext('2d');
          const img = g.createImageData(w, h);
          for (let i = 0; i < w * h; i++) img.data.set(x[i] && y[i] ? [230, 230, 230, 255] : x[i] ? [230, 40, 40, 255] : y[i] ? [40, 220, 60, 255] : [15, 15, 15, 255], i * 4);
          g.putImageData(img, 0, 0);
          return c.toDataURL('image/png');
        }, [b.w, b.h, Array.from(x), Array.from(y)]);
        const file = path.join(tmpdir(), `vow-silhouette-${b.name}.png`);
        writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
        bad[bad.length - 1].picture = file;
      }
    }
  }
  r.check(steady && base.length === now.length && bad.length === 0, `the machines' shapes match the baseline in all ${base.length} views (outside and from the seat; drawn twice, the same)`, J({ steady, bad, rows }));
  // It would notice: the truck without its body.
  const lostBody = await page.evaluate(() => {
    const body = window.__vow.mine.scene.getObjectByName('adt-body');
    body.visible = false;
    try {
      return window.__vow.mine.silhouettes().find((m) => m.name === 'truck-side');
    } finally {
      body.visible = true;
    }
  });
  const o = overlap(base.find((m) => m.name === 'truck-side'), lostBody);
  r.check(o.iou < 0.9, `and it notices a change: the truck without its body overlaps its baseline ${(o.iou * 100).toFixed(1)} %`, J(o));
}

/**
 * The hydraulics (R5): every cylinder is a barrel on one pin and a rod on the other, sized from how far
 * apart its pins go over everything the machine can do (blade lift and tilt, ripper, hoist, both
 * articulations, the loader's arms and bucket). The rod stays in the barrel all the way out and never
 * bottoms all the way in, and it fits inside the barrel closed. The loader's Z-bar is a rigid
 * four-bar: its link keeps one length through the whole cycle.
 */
/**
 * The loader against its class (R6): wheelbase, tread, width, cab height and bucket width from the
 * spec sheets' spans, and measured on the model: the length with the bucket on the ground, the hinge
 * pin's height at full lift and the teeth's clearance tipped 45° there (the class's high-lift arms,
 * which clear the truck's sides).
 */
async function loaderDims(page, r) {
  const dims = await page.evaluate(() => window.__vow.mine.loaderDims());
  const off = dims.filter((d) => !d.ok);
  const f = (k) => dims.find((d) => d.key === k).model.toFixed(2);
  r.check(
    dims.length === 8 && off.length === 0,
    `loader: all eight figures within its class (length ${f('lengthBucketDown')} m bucket down, hinge pin ${f('hingePinMax')} m at full lift, teeth ${f('dumpClearance')} m up tipped 45°, cab ${f('cabTop')} m)`,
    J(off.length ? off : dims),
  );
}

/**
 * The background haul trucks against their class (R6): the 180–230 t class their 40.00R57 tyres put them
 * in, from four or five spec sheets: wheelbase, treads, length, width, canopy and cab heights, the body's
 * loading height (measured on the instanced model, one truck, no load).
 */
async function haulDims(page, r) {
  const dims = await page.evaluate(() => window.__vow.mine.haulDims());
  const off = dims.filter((d) => !d.ok);
  const f = (k) => dims.find((d) => d.key === k).model.toFixed(2);
  r.check(
    dims.length === 8 && off.length === 0,
    `haul trucks: all eight figures within their class (wheelbase ${f('wheelbase')} m, ${f('length')} m long, cab top ${f('cabTop')} m, loading height ${f('loadingHeight')} m)`,
    J(off.length ? off : dims),
  );
}

/**
 * The excavator at the pad against its class (a 250 t backhoe), from two or three spec sheets: its
 * crawlers, tail swing, cab top, working range (reach, digging height and depth, dumping height) and
 * bucket; the passes that fill a truck from that bucket; and its bucket through a whole loading cycle,
 * never down into the truck it loads, and over the truck's body when it tips.
 */
async function excDims(page, r) {
  const { dims, passes, dump } = await page.evaluate(() => window.__vow.mine.excDims());
  const off = dims.filter((d) => !d.ok);
  const f = (k) => dims.find((d) => d.key === k).model.toFixed(2);
  r.check(
    dims.length === 10 && off.length === 0,
    `excavator: all ten figures within its class (reach ${f('reach')} m, dumping height ${f('dumpHeight')} m, tail swing ${f('tailSwing')} m, cab top ${f('cabTop')} m, bucket ${f('bucket')} m3)`,
    J(off.length ? off : dims),
  );
  r.check(passes >= 6 && passes <= 8, `excavator: ${passes} passes fill a truck (its bucket at 1.8 t/m3 against a 200 t payload)`, J({ passes }));
  r.check(dump.clear > 0.5 && dump.inBody, `excavator: through its whole cycle its bucket stays ${dump.clear.toFixed(2)} m or more above the truck's sides, and tips over the body`, J(dump));
}

/**
 * The 30 t excavator you will drive (block 10): its fourteen figures against the class's, and the
 * ISO control pattern (left stick: swing and stick; right stick: boom and bucket).
 */
async function ex30Dims(page, r) {
  const { dims, iso } = await page.evaluate(() => window.__vow.mine.ex30Dims());
  const off = dims.filter((d) => !d.ok);
  const f = (k) => dims.find((d) => d.key === k).model.toFixed(2);
  r.check(
    dims.length === 14 && off.length === 0,
    `30 t excavator: all fourteen figures within its class (boom ${f('boom')} m, stick ${f('stick')} m, reach ${f('reach')} m, digging depth ${f('digDepth')} m, dumping height ${f('dumpHeight')} m, tail swing ${f('tailSwing')} m, bucket ${f('bucket')} m3, eye ${f('eye')} m)`,
    J(off.length ? off : dims),
  );
  const one = (o, k, v) => Object.entries(o).every(([kk, vv]) => (kk === k ? vv === v : vv === 0));
  r.check(
    one(iso.leftLeft, 'swing', 1) && one(iso.leftFwd, 'stick', 1) && one(iso.rightFwd, 'boom', -1) && one(iso.rightLeft, 'bucket', 1),
    '30 t excavator, ISO pattern: left stick left swings left, forward pushes the stick out; right stick forward lowers the boom, left curls the bucket in',
    J(iso),
  );
}

/**
 * The 30 t excavator's cab (block 10, part 4): what the operator sees from the seat, after the
 * ISO 5006 test circle at 12 m, with the arm in a digging pose; the bucket held high seen through
 * the roof window; and the sky coming into the cab through its glass only.
 */
async function ex30Cab(page, r) {
  const was = await page.evaluate(() => window.__vow.mine.machine);
  await page.evaluate(() => window.__vow.mine.switchMachine('excavator', true));
  await until(page, () => window.__vow.mine.machine === 'excavator');
  const v = await page.evaluate(async () => {
    const m = window.__vow.mine;
    const { EX30_ROOF_GLASS: G, EX30 } = await import('/src/scene/mine/excavator30.ts');
    const pose = (boom, stick, bucket) => {
      Object.assign(m.digger, { swing: 0, boom, stick, bucket });
      m.simulate(window.__vow.camera, 0.05);
    };
    pose(0.3, 0.4, 0.6);
    const f = m.visibility(2);
    // The bucket raised over the cab's front: where the line from the eye to its teeth passes the roof.
    pose(0.8, 0.9, 0.5);
    const e = m.ex30;
    e.group.updateMatrixWorld(true);
    const tip = e.toothTip();
    const a = e.upper.worldToLocal(m.camPos.clone()), b = e.upper.worldToLocal(tip.clone());
    const cross = a.clone().lerp(b, (EX30.cab.roof - a.y) / (b.y - a.y));
    const cx = (EX30.cab.x0 + EX30.cab.x1) / 2;
    const inWindow = cross.x - cx > G.x0 && cross.x - cx < G.x1 && cross.z > G.z0 && cross.z < G.z1;
    const up = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) * 57.3;
    const high = { sight: m.digSight([tip.toArray()])[0], inWindow, up, tipY: tip.y };
    pose(0.3, 0.4, 0.6);
    return { f, high, cabs: m.cabShade() };
  });
  const f = v.f;
  const at = (deg) => Math.round((((deg % 360) + 360) % 360) / f.step);
  const sector = (kind, name) => f.sectors[kind].find((s) => s.name === name);
  // Bearings: + to the left. The cab sits left of the boom, so the arm masks the right-front.
  const leftFront = [0, 2, 4, 6, 8, 10].every((d) => !f.head[at(d)]);
  const arm = f.headMaskings.some((mk) => mk.to <= 0 && mk.from >= -20);
  r.check(leftFront && arm, '30 t excavator: from the seat a person 12 m ahead and to the left-front is in view; the arm hides part of the right-front', J(f.headMaskings));
  const abeamL = Math.min(...Array.from({ length: 21 }, (_, i) => f.nearest[at(70 + i * 2)]));
  r.check(abeamL < 3.5 && sector('ground', 'left').masked < 2, `30 t excavator: to the left (the door side) the ground is in view from ${abeamL.toFixed(1)} m`, J({ abeamL, left: sector('ground', 'left') }));
  const right = sector('ground', 'right'), rear = sector('ground', 'rear');
  r.check(right.masked > 10 && rear.masked > 8, `30 t excavator: the ground to the right (${right.masked.toFixed(0)} m of the circle) and behind (${rear.masked.toFixed(0)} m) is hidden by the engine deck and counterweight: those need the mirrors and cameras`, J({ right, rear }));
  const h = v.high;
  r.check(h.sight.length === 0 && h.inWindow && h.up > 20, `30 t excavator: the bucket held ${h.tipY.toFixed(1)} m up over the cab's front is in view through the roof window (${h.up.toFixed(0)}° up)`, J(h));
  const c = v.cabs.excavator;
  r.check(c && c.inside > 1000 && c.mean > 0.25 && c.mean < 0.75 && c.min >= 0.16, `30 t excavator: the cab is shaded, ${c?.inside} vertices inside, ${((c?.mean ?? 0) * 100).toFixed(0)} % of the sky on average`, J(c));
  await page.evaluate((m) => window.__vow.mine.switchMachine(m, true), was);
  await until(page, (m) => window.__vow.mine.machine === m, 5000, was);
}

async function cylinders(page, r) {
  const s = await page.evaluate(() => window.__vow.mine.cylinderSweep());
  const bad = s.cylinders.filter((c) => !(c.stroke[0] >= 0 && c.stroke[1] <= 1 && c.rod <= c.barrel && c.max - c.min > 0.15));
  const names = s.cylinders.map((c) => `${c.machine} ${c.name} ${c.stroke[0]}–${c.stroke[1]}`);
  r.check(s.cylinders.length === 23 && bad.length === 0, `all ${s.cylinders.length} cylinders keep their rods within the stroke over the machines' whole range of movement (rods fit inside the barrels when closed)`, J({ bad, names }));
  const hoist = s.cylinders.find((c) => c.name === 'hoist R');
  const lift = s.cylinders.find((c) => c.name === 'blade lift R');
  r.check(hoist.max - hoist.min > 1.7 && lift.max - lift.min > 0.9, `the long strokes are long: truck hoist ${(hoist.max - hoist.min).toFixed(2)} m, dozer blade lift ${(lift.max - lift.min).toFixed(2)} m`, J({ hoist, lift }));
  r.check(Math.abs(s.link[0] - s.linkLength) < 0.001 && Math.abs(s.link[1] - s.linkLength) < 0.001 && s.linkLength > 1, `the loader's Z-bar link stays ${s.linkLength} m (within 1 mm) through the arm and bucket's whole travel`, J({ link: s.link, set: s.linkLength }));
  // Turbo lag at the stack: floored from idle, the fuel comes at once and the boost a second later;
  // the stack puffs black meanwhile, then clears; at a steady load, or easing off, it doesn't smoke.
  const t = await page.evaluate(async () => {
    const { Turbo } = await import('/src/scene/mine/exhaust.ts');
    const tb = new Turbo();
    const dt = 0.05;
    for (let i = 0; i < 100; i++) tb.update(dt, 0.1, 800);
    const idle = tb.soot;
    let peak = 0, at = 0, clear = null;
    for (let i = 1; i <= 120; i++) {
      const time = i * dt;
      const soot = tb.update(dt, 0.9, 800 + 1100 * Math.min(1, time / 1.2));
      if (soot > peak) [peak, at] = [soot, time];
      if (clear === null && time > at && peak > 0.3 && soot < 0.05) clear = time;
    }
    const steady = tb.soot, boost = tb.boost;
    let off = 0;
    for (let i = 0; i < 60; i++) off = Math.max(off, tb.update(dt, 0.15, 1900 - 1100 * Math.min(1, (i * dt) / 1)));
    // The machine being driven floored from a standstill.
    const mine = window.__vow.mine, cam = window.__vow.camera;
    const which = mine.machine;
    const k = which === 'truck' ? mine.truck : mine.vehicle;
    const from = { x: k.x, z: k.z, yaw: k.yaw };
    for (let i = 0; i < 60; i++) { mine.drive({ throttle: 0, steer: 0, lift: 0, tilt: 0 }); mine.simulate(cam, 0.05); }
    const truckIdle = mine.smoke()[which].soot;
    if (which === 'truck') k.dir = 1;
    let truckPeak = 0;
    for (let i = 0; i < 40; i++) { mine.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 }); mine.simulate(cam, 0.05); truckPeak = Math.max(truckPeak, mine.smoke()[which].soot); }
    for (let i = 0; i < 60; i++) { mine.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 }); mine.simulate(cam, 0.05); }
    const truckOn = mine.smoke()[which];
    mine.drive(null);
    if (which === 'truck') k.dir = 0;
    mine.teleport(from.x, from.z, from.yaw);
    return { idle, peak, at, clear, steady, boost, off, which, truckIdle, truckPeak, truckOn, engine: k.engine };
  });
  r.check(
    t.idle < 0.01 && t.peak > 0.5 && t.at < 1 && t.clear !== null && t.clear < 2.5 && t.steady < 0.01 && t.boost > 0.85 && t.off < 0.01,
    `turbo lag: floored from idle the stack puffs black (soot ${t.peak.toFixed(2)} at ${t.at.toFixed(2)} s) and clears by ${t.clear?.toFixed(1)} s as the boost catches up; steady or easing off, no smoke`,
    J(t),
  );
  r.check(t.truckIdle < 0.05 && t.truckPeak > 0.25 && t.truckOn.soot < 0.1, `the ${t.which} floored from a standstill puffs black (${t.truckPeak.toFixed(2)}) and runs clean once spooled (${t.truckOn.soot})`, J(t));
}

/**
 * The truck under its load and in a turn, and its dump (R5): loaded, the frames settle and the tyres
 * flatten a little, every wheel stays on the ground (the bogie's beams rock over the bumps), a bucket
 * pass lands with a squat; in a turn it leans out; tipped, the load leaves as rocks that slide off the
 * tail, fall and lie on the pile, and the body keeps its carry-back.
 */
async function stance(page, r) {
  const load = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const k = mine.truck;
    const from = { x: k.x, z: k.z, yaw: k.yaw };
    k.payload = 0;
    mine.teleport(from.x, from.z, from.yaw);
    mine.simulate(cam, 1);
    const empty = mine.stance();
    // One bucket pass lands.
    k.payload = 13;
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      mine.simulate(cam, 0.05);
      peak = Math.max(peak, mine.stance().sagR);
    }
    const pass = mine.stance();
    k.payload = 39;
    mine.simulate(cam, 2.5);
    const full = mine.stance();
    return { from, empty, peak, pass, full };
  });
  const { empty, pass, full } = load;
  const diff = full.tyres.map((t, i) => t - empty.tyres[i]);
  const onGround = empty.tyres.every((t) => t > -0.01 && t < 0.045);
  const flatF = diff.slice(0, 2).every((d) => d < -0.006 && d > -0.02);
  const flatR = diff.slice(2).every((d) => d < -0.022 && d > -0.05);
  // Against the ground the truck finds under each tyre: on it empty, into it by the tyre's flattening loaded.
  const seated = empty.contact.every((c) => Math.abs(c) < 0.006) && full.contact.slice(0, 2).every((c) => c < -0.006 && c > -0.02) && full.contact.slice(2).every((c) => c < -0.025 && c > -0.045);
  r.check(
    onGround && seated && flatF && flatR && full.sagF > 0.015 && full.sagF < 0.04 && full.sagR > 0.045 && full.sagR < 0.09 && full.sagR > full.sagF * 2,
    `loaded to 39 t the truck settles ${(full.sagF * 100).toFixed(1)} cm at the front, ${(full.sagR * 100).toFixed(1)} cm at the bogie; its tyres flatten ${(-diff[0] * 100).toFixed(1)} / ${(-diff[2] * 100).toFixed(1)} cm, every wheel on the ground (the bogie rocks over the bumps)`,
    J({ empty: empty.tyres, full: full.tyres, contact: [empty.contact, full.contact], sagF: full.sagF, sagR: full.sagR }),
  );
  const still = (13 / 39) * full.sagR;
  r.check(
    load.peak > still * 1.12 && Math.abs(pass.sagR - still) < still * 0.12,
    `a 13 t pass lands with a squat: down ${(load.peak * 100).toFixed(1)} cm at the bogie, back to ${(pass.sagR * 100).toFixed(1)} cm`,
    J({ peak: load.peak, pass: pass.sagR, still }),
  );
  // Loaded, round a right-hand bend.
  const turn = await page.evaluate((from) => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const k = mine.truck;
    k.dir = 1;
    let lean = { F: 0, R: 0, lat: 0 };
    let slip = 0;
    let blocked = 'none';
    let base = null;
    for (let i = 0; i < 45; i++) {
      mine.drive({ throttle: 1, steer: i < 25 ? 0 : 1, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1);
      const s = mine.stance();
      if (i === 20) base = s.contact;
      if (k.blocked !== 'none') blocked = k.blocked;
      if (Math.abs(s.leanR) > Math.abs(lean.R)) lean = { F: s.leanF, R: s.leanR, lat: s.lateral };
      if (base) slip = Math.max(slip, ...s.contact.map((t, j) => Math.abs(t - base[j])));
    }
    for (let i = 0; i < 40; i++) {
      mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1);
    }
    const after = mine.stance();
    mine.drive(null);
    k.dir = 0;
    k.v = 0;
    mine.teleport(from.x, from.z, from.yaw);
    mine.simulate(cam, 0.5);
    return { lean, slip, blocked, after: { F: after.leanF, R: after.leanR } };
  }, load.from);
  const { lean } = turn;
  r.check(
    turn.blocked === 'none' && lean.lat < -1 && lean.F > 0.3 && lean.R > lean.F && lean.R < 3 && turn.slip < 0.015 && Math.abs(turn.after.F) < 0.15 && Math.abs(turn.after.R) < 0.15,
    `loaded round a bend at ${(-lean.lat / 9.81).toFixed(2)} g it leans out ${lean.F.toFixed(1)}° at the front, ${lean.R.toFixed(1)}° at the body, its wheels on the ground; upright again once straight`,
    J(turn),
  );
  // Tipped: the load leaves as rocks.
  const dump = await page.evaluate((from) => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const k = mine.truck;
    k.payload = 39;
    mine.simulate(cam, 1);
    const before = mine.spillRocks().emitted;
    const tail0 = mine.clods().emitted.tail;
    const carryBefore = mine.stance().carry;
    let air = 0;
    let floor = 0;
    for (let i = 0; i < 300 && (k.tip < 1.1 || k.payload > 0.3); i++) {
      mine.drive({ throttle: -1, steer: 0, lift: 1, tilt: 0 });
      mine.simulate(cam, 0.1);
      const sp = mine.spillRocks().rocks;
      air = Math.max(air, sp.filter((x) => x.state === 'air').length);
      floor = Math.max(floor, sp.filter((x) => x.state === 'floor').length);
    }
    mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
    mine.simulate(cam, 3);
    const sp = mine.spillRocks();
    const out = sp.rocks;
    const back = out.map((x) => (x.x - k.rx) * Math.sin(k.yawR) + (x.z - k.rz) * Math.cos(k.yawR));
    const side = out.map((x) => Math.abs((x.x - k.rx) * Math.cos(k.yawR) - (x.z - k.rz) * Math.sin(k.yawR)));
    for (let i = 0; i < 300 && k.tip > 0.001; i++) {
      mine.drive({ throttle: -1, steer: 0, lift: -1, tilt: 0 });
      mine.simulate(cam, 0.1);
    }
    const carryAfter = mine.stance().carry;
    const lumps = mine.clods();
    const tailOut = lumps.clods.filter((x) => x.src === 'tail');
    const tailBack = tailOut.map((x) => (x.x - k.rx) * Math.sin(k.yawR) + (x.z - k.rz) * Math.cos(k.yawR));
    const mesh = mine.scene.getObjectByName('spill-rocks');
    mine.drive(null);
    mine.teleport(from.x, from.z, from.yaw);
    mine.simulate(cam, 0.3);
    return {
      emitted: sp.emitted - before,
      air,
      floor,
      states: [...new Set(out.map((x) => x.state))],
      lying: out.filter((x) => x.state === 'ground').length,
      gap: Math.max(...out.map((x) => Math.abs(x.y - x.ground - x.r * 0.45))),
      back: [Math.min(...back), Math.max(...back)],
      side: Math.max(...side),
      carryBefore,
      carryAfter,
      instanced: !!mesh?.isInstancedMesh,
      tail: lumps.emitted.tail - tail0,
      tailLying: tailOut.filter((x) => x.state === 'rest').length,
      tailBack: [Math.min(...tailBack), Math.max(...tailBack)],
    };
  }, load.from);
  r.check(
    dump.emitted >= 28 && dump.emitted <= 36 && dump.floor >= 3 && dump.air >= 3 && dump.lying === dump.emitted && dump.gap < 0.05 && dump.back[0] > 3.2 && dump.back[1] < 8 && dump.side < 2.2 && dump.instanced,
    `39 t tipped leaves as ${dump.emitted} rocks: down the floor, off the tail (up to ${dump.air} in the air at once), onto the pile ${dump.back[0].toFixed(1)}–${dump.back[1].toFixed(1)} m behind the bogie, all lying on it (one instanced draw)`,
    J(dump),
  );
  r.check(
    dump.tail >= dump.emitted * 2 && dump.tail <= dump.emitted * 4 && dump.tailLying >= dump.tail * 0.8 && dump.tailBack[0] > 2.5 && dump.tailBack[1] < 10,
    `with them ${dump.tail} clods of the load's fines off the tail, lying ${dump.tailBack[0].toFixed(1)}–${dump.tailBack[1].toFixed(1)} m behind the bogie`,
    J({ tail: dump.tail, lying: dump.tailLying, back: dump.tailBack }),
  );
  r.check(!dump.carryBefore && dump.carryAfter, 'the body keeps its carry-back after the dump (packed against the headboard and along the floor)', J({ before: dump.carryBefore, after: dump.carryAfter }));
}

/**
 * The machines working (R5): the cab on its rubber mounts (rocks back as the machine speeds up,
 * forward as it shuttles, gives to a jolt and settles, small and quick), in the truck's cab
 * driving off; and the working speeds against the class's published times.
 */
async function motion(page, r) {
  const m = await page.evaluate(async () => {
    const { CabMount, DOZER_MOUNT } = await import('/src/scene/mine/mount.ts');
    const c = new CabMount(DOZER_MOUNT);
    const dt = 1 / 60;
    let v = 0;
    let y = 10;
    const run = (secs, fv, fy = () => y) => {
      const out = { maxP: -1, minP: 1, maxH: -1, minH: 1 };
      for (let t = 0; t < secs; t += dt) {
        v = fv(t);
        y = fy(t);
        c.update(dt, v, y);
        out.maxP = Math.max(out.maxP, c.pitch);
        out.minP = Math.min(out.minP, c.pitch);
        out.maxH = Math.max(out.maxH, c.heave);
        out.minH = Math.min(out.minH, c.heave);
      }
      return { ...out, end: c.pitch, endH: c.heave };
    };
    const rest = run(1, () => 0);
    const go = run(1.5, (t) => 2 * t);
    const cruise = run(2, () => 3);
    const shuttle = run(1, (t) => 3 - 5 * t);
    const settle = run(2, () => -2);
    // A rock under the track: up 8 cm and down again in 0.3 s.
    const jolt = run(0.3, (t) => -2, (t) => 10 + 0.08 * Math.sin((Math.PI * t) / 0.3));
    const after = run(1.2, () => -2, () => 10);
    const jump = run(0.5, () => -2, (t) => (t < 0.1 ? 10 : 16));
    return { rest, go, cruise, shuttle, settle, jolt, after, jump, max: [DOZER_MOUNT.maxPitch, DOZER_MOUNT.maxHeave] };
  });
  const deg = (x) => ((x * 180) / Math.PI).toFixed(2);
  r.check(
    m.rest.maxP === 0 && m.go.maxP > 0.002 && m.go.maxP <= m.max[0] && Math.abs(m.cruise.end) < 0.0005 && m.shuttle.minP < -0.004 && m.shuttle.minP >= -m.max[0] && Math.abs(m.settle.end) < 0.0005,
    `the dozer's cab on its mounts rocks back ${deg(m.go.maxP)}° as it speeds up and forward ${deg(-m.shuttle.minP)}° in a shuttle (at most ${deg(m.max[0])}°), and settles once the speed is steady`,
    J(m),
  );
  r.check(
    m.jolt.minH < -0.002 && m.jolt.minH >= -m.max[1] && Math.abs(m.after.endH) < 0.001 && Math.abs(m.jump.maxH) < 0.003 && Math.abs(m.jump.minH) < 0.003,
    `a jolt sinks it ${(-m.jolt.minH * 1000).toFixed(0)} mm on its mounts and it comes back (at most ${(m.max[1] * 1000).toFixed(0)} mm); a teleport is not a jolt`,
    J({ jolt: m.jolt, after: m.after, jump: m.jump }),
  );
  // In the truck's cab: drive off from rest, the eye goes back a little (and the view doesn't turn).
  const drive = await page.evaluate(() => {
    const mine = window.__vow.mine;
    const cam = window.__vow.camera;
    const k = mine.truck;
    const from = { x: k.x, z: k.z, yaw: k.yaw };
    mine.teleport(from.x, from.z, from.yaw);
    k.dir = 1;
    mine.simulate(cam, 0.5);
    const still = mine.mount();
    let back = 0;
    for (let i = 0; i < 30; i++) {
      mine.drive({ throttle: 1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1);
      back = Math.max(back, mine.mount().surge);
    }
    let fwd = 0;
    for (let i = 0; i < 30; i++) {
      mine.drive({ throttle: -1, steer: 0, lift: 0, tilt: 0 });
      mine.simulate(cam, 0.1);
      fwd = Math.min(fwd, mine.mount().surge);
    }
    mine.drive(null);
    k.dir = 0;
    k.v = 0;
    mine.teleport(from.x, from.z, from.yaw);
    mine.simulate(cam, 0.3);
    return { still, back, fwd, machine: mine.machine };
  });
  r.check(
    drive.machine === 'truck' && Math.abs(drive.still.surge) < 0.001 && drive.back > 0.003 && drive.back < 0.03 && drive.fwd < -0.003 && drive.fwd > -0.03,
    `in the truck's cab the eye goes back ${(drive.back * 100).toFixed(1)} cm as it drives off and forward ${(-drive.fwd * 100).toFixed(1)} cm as it brakes (the head's turn stays the glasses')`,
    J(drive),
  );
  const work = await page.evaluate(() => window.__vow.mine.workRanges());
  r.check(work.length === 5 && work.every((w) => w.ok), `working speeds as the class's spec sheets: ${work.map((w) => `${w.label} ${w.model.toFixed(1)} s (${w.lo}–${w.hi})`).join('; ')}`, J(work));
}

/**
 * The machine from outside: its small parts (bolts, latches, clamps) are drawn near and dropped
 * far away, and the cab view stays within a draw-call budget (each eye's main pass; it was 417
 * before the outside details, 428 with them and the truck's and loader's).
 */
async function exterior(page, r) {
  const CAB_CALLS = 450;
  await frames(page, 4);
  const near = await page.evaluate(() => ({ shown: window.__vow.mine.detailShown(), cost: window.__vow.mine.drawCost() }));
  await page.evaluate(() => window.__vow.mine.view.set({ mode: 'chase', chaseDist: 70, chaseEl: 15 }));
  await frames(page, 8);
  const far = await page.evaluate(() => window.__vow.mine.detailShown());
  await page.evaluate(() => window.__vow.mine.view.set({ mode: 'chase', chaseDist: 15, chaseEl: 15 }));
  await frames(page, 8);
  const chase = await page.evaluate(() => window.__vow.mine.detailShown());
  await page.evaluate(() => window.__vow.mine.view.set({ mode: 'cab' }));
  await frames(page, 6);
  r.check(near.shown && chase && !far, `dozer: its small parts are drawn from the seat and 15 m away, and dropped from 70 m (${far ? 'still drawn' : 'dropped'})`, J({ near: near.shown, chase, far }));
  r.check(near.cost.calls > 0 && near.cost.calls <= CAB_CALLS, `the dozer's cab view draws in ${near.cost.calls} calls an eye (budget ${CAB_CALLS}), ${(near.cost.triangles / 1000).toFixed(0)}k triangles`, J(near.cost));
}

/**
 * Materials and light (R4): the paint wears at its edges and the machines take the pit's baked sun
 * shadows; dusk puts the sun low (its shadows baked again) and night or day after it put it back; a
 * scenario file can start at dusk or bring it on.
 */
/**
 * The mean brightness (0..255) of part of the frame just drawn (fractions of the width and
 * height), read back in the frame after the mine has drawn, with the cab glass reflecting
 * (`glare` 1) or not (0).
 */
const brightness = (page, glare, box) =>
  page.evaluate(
    async ({ glare, box }) => {
      const m = window.__vow.mine;
      m.setGlare(glare);
      const tick = () => new Promise((res) => requestAnimationFrame(res));
      await tick();
      await tick();
      const url = await new Promise((res) => requestAnimationFrame(() => res(m.renderer.domElement.toDataURL())));
      const img = new Image();
      await new Promise((res) => {
        img.onload = res;
        img.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const [x0, y0, x1, y1] = box;
      const d = g.getImageData(x0 * c.width, y0 * c.height, (x1 - x0) * c.width, (y1 - y0) * c.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      return sum / (d.length / 4) / 3;
    },
    { glare, box },
  );

/**
 * After dark the lit dials and screens show in the cab glass (scene/mine/cabghost.ts): mirrored
 * through each pane, seen only through it, as bright as glass reflects. At their true strength they
 * are a few levels at most, under the frame's noise, so the frame is compared with them turned up
 * twentyfold (looking back at the rear window): brighter with them than without, by far more than
 * two frames with them differ. Only in the cab you sit in, only at night (none by day or outside).
 */
async function ghosts(page, r) {
  const night = await page.evaluate(async () => {
    const m = window.__vow.mine;
    m.view.set({ mode: 'cab' });
    Object.assign(window.__vow.mock, { yaw: 160, pitch: 0 });
    const tick = () => new Promise((res) => requestAnimationFrame(res));
    for (let i = 0; i < 6; i++) await tick();
    const grab = async (on) => {
      m.glassGhosts(on, 20);
      await tick();
      await tick();
      const url = await new Promise((res) => requestAnimationFrame(() => res(m.renderer.domElement.toDataURL())));
      const img = new Image();
      await new Promise((res) => {
        img.onload = res;
        img.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    const net = (x, y) => {
      let s = 0;
      for (let i = 0; i < x.length; i += 4) s += (x[i] + x[i + 1] + x[i + 2] - y[i] - y[i + 1] - y[i + 2]) / 3;
      return Math.round((s / (x.length / 4)) * 1000) / 1000;
    };
    const a = await grab(true);
    const b = await grab(false);
    const a2 = await grab(true);
    const info = m.glassGhosts(true, 1);
    m.view.set({ mode: 'chase' });
    await tick();
    await tick();
    const chase = m.glassGhosts().shown.length;
    m.view.set({ mode: 'cab' });
    Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 });
    return { gain: net(a, b), noise: net(a2, a), shown: info.shown.length, dozerPairs: info.dozer.pairs.length, truckPairs: info.truck.pairs.length, pairs: info.dozer.pairs, chase };
  });
  r.check(
    night.shown === night.dozerPairs && night.dozerPairs >= 4 && night.truckPairs >= 4 && night.chase === 0 && night.gain > 0.05 && night.gain > 5 * Math.abs(night.noise),
    `at night the dozer's lit screens and dials show in its glass (${night.shown} images in its panes; none from outside), turned up 20× the frame is ${night.gain} levels brighter for them (two frames differ by ${night.noise})`,
    J(night),
  );
  return night;
}

async function lighting(page, r) {
  const day = await page.evaluate(() => window.__vow.mine.lighting());
  // The cab glass reflects the sky (a few per cent face on, more at a slant): the windscreen and the
  // door glass are brighter with it than without, by a little.
  await page.evaluate(() => window.__vow.mine.view.set({ mode: 'cab' }));
  const glass = {};
  for (const [name, yaw, box] of [
    ['windscreen', 0, [0.3, 0.25, 0.7, 0.55]],
    ['door', 70, [0.3, 0.25, 0.7, 0.55]],
  ]) {
    await page.evaluate((yaw) => Object.assign(window.__vow.mock, { yaw, pitch: 0 }), yaw);
    await frames(page, 4);
    const off = await brightness(page, 0, box);
    const on = await brightness(page, 1, box);
    glass[name] = Math.round((on - off) * 10) / 10;
  }
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
  glass.ghostsByDay = await page.evaluate(() => window.__vow.mine.glassGhosts().shown.length);
  r.check(glass.ghostsByDay === 0 && glass.windscreen >= 1 && glass.door >= 1 && glass.windscreen < 25 && glass.door < 25 && day.glare === 1, `the cab glass reflects the sky: the windscreen ${glass.windscreen} and the door glass ${glass.door} levels brighter for it (of 255); by day no screens are drawn in it`, J({ glass, glare: day.glare }));
  const attr = await page.evaluate(() => {
    const out = {};
    window.__vow.mine.scene.traverse((o) => {
      const n = o.material?.name;
      if ((n === 'yellow' || n === 'chrome') && !(n in out)) out[n] = !!o.geometry?.attributes?.edge;
    });
    return out;
  });
  r.check(day.worn >= 3 && attr.yellow && attr.chrome === false && day.sunMapped >= 20, `paint wears at the edges (${day.worn} paints, chrome doesn't), and ${day.sunMapped} machine materials take the pit's baked sun`, J({ day, attr }));
  const t0 = Date.now();
  await page.evaluate(() => window.__vow.mine.command({ type: 'weather', dusk: true }));
  const ms = Date.now() - t0;
  await frames(page, 4);
  const dusk = await page.evaluate(() => window.__vow.mine.lighting());
  r.check(
    dusk.time === 'dusk' && dusk.sunElevation === 7 && dusk.sun < day.sun / 2 && day.sunAtMachine === 1 && dusk.sunAtMachine === 0 && ms < 5000,
    `dusk: the sun ${dusk.sunElevation}° up and weaker; the dozer, in sun by day, is in the bench's shadow (baked again in ${ms} ms)`,
    J({ day, dusk, ms }),
  );
  await page.evaluate(() => window.__vow.mine.command({ type: 'weather', night: true }));
  await frames(page, 2);
  const night = await page.evaluate(() => window.__vow.mine.lighting());
  // The work lights on (the engine running): the tape shines back; off, it doesn't.
  const lit = await page.evaluate(async () => {
    const m = window.__vow.mine;
    const was = [m.vehicle.engine, m.lights];
    m.vehicle.engine = 'running';
    m.lights = true;
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const a = m.lighting();
    m.vehicle.engine = was[0];
    m.lights = was[1];
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const b = m.lighting();
    return { on: a.retro, off: b.retro, lampsOn: a.ownLamps, lampsOff: b.ownLamps, backlitOn: a.backlit, backlitOff: b.backlit };
  });
  // The dozer's own lamps glow with its work lights (the parked truck's don't); its dials are
  // backlit while the engine runs, brighter than by day; the screens dim at night.
  const level = (list, what) => Number(list.find((x) => x.startsWith(what))?.split(' ')[2]);
  const dial = { day: level(day.backlit, 'dozer dial'), on: level(lit.backlitOn, 'dozer dial'), off: level(lit.backlitOff, 'dozer dial') };
  const screen = { day: level(day.backlit, 'dozer screen'), night: level(lit.backlitOn, 'dozer screen') };
  r.check(
    lit.lampsOn[0] > 1 && lit.lampsOn[1] === 0 && lit.lampsOff[0] === 0 && dial.on > 0.5 && dial.off < 0.1 && screen.night < screen.day,
    `at night the dozer's lamps light with its work lights (${lit.lampsOn[0]}; the parked truck's stay dark; ${lit.lampsOff[0]} with the lights off), its dials are backlit while it runs (${dial.on}, ${dial.off} stopped) and its screens dim (${screen.day} → ${screen.night})`,
    J({ lit, dial, screen }),
  );
  r.check(
    night.stars && !dusk.stars && !day.stars && night.lamps > 1 && day.lamps < 0.5 && lit.on === 1 && lit.off === 0 && ['adt-rear', 'dozer', 'loader-rear'].every((n) => night.tape.includes(n)),
    `night: stars out, lamps lit (light towers too), and the reflective tape on the dozer, the truck and the loader shines in the work lights (${lit.on}) and not without them`,
    J({ night, lit }),
  );
  await ghosts(page, r);
  await page.evaluate(() => window.__vow.mine.command({ type: 'weather', night: false }));
  const back = await page.evaluate(() => window.__vow.mine.lighting());
  r.check(night.time === 'night' && night.sunElevation === 36 && back.time === 'day' && back.sunAtMachine === 1, 'night falling ends dusk (the moon high), and daylight after it puts the sun back', J({ night, back }));
  const sc = await page.evaluate(async () => {
    const S = await import('/src/scene/mine/scenario.ts');
    const a = S.parse({ name: 'Late shift', dusk: true, events: [{ at: 60, act: { do: 'dusk', on: false } }, { at: 90, act: { do: 'night', on: true } }] });
    const b = S.parse({ name: 'Both', dusk: true, night: true, events: [] });
    return { dusk: a.scenario.dusk, events: a.scenario.events.map((e) => S.describe(e.act)), problems: a.problems, both: [b.scenario.night, b.scenario.dusk] };
  });
  r.check(sc.dusk && sc.problems.length === 0 && sc.events[0] === 'Daylight' && sc.both[0] && !sc.both[1], 'a scenario starts at dusk or brings it on; night wins over dusk', J(sc));
}

/**
 * The truck from outside: its small parts (bolts, pin caps) drawn near and dropped far away, and
 * its cab view within a draw-call budget (381 before the outside details, 384 with them; the
 * mirrors' pictures are not counted).
 */
async function truckExterior(page, r) {
  const CAB_CALLS = 410;
  await frames(page, 4);
  const near = await page.evaluate(() => ({ shown: window.__vow.mine.detailShown(), cost: window.__vow.mine.drawCost() }));
  await page.evaluate(() => window.__vow.mine.view.set({ mode: 'chase', chaseDist: 70, chaseEl: 15 }));
  await frames(page, 8);
  const far = await page.evaluate(() => window.__vow.mine.detailShown());
  await page.evaluate(() => window.__vow.mine.view.set({ mode: 'cab' }));
  await frames(page, 6);
  r.check(near.shown && !far, `truck: its small parts are drawn from the seat and dropped from 70 m (${far ? 'still drawn' : 'dropped'})`, J({ near: near.shown, far }));
  r.check(near.cost.calls > 0 && near.cost.calls <= CAB_CALLS, `the truck's cab view draws in ${near.cost.calls} calls an eye (budget ${CAB_CALLS}), ${(near.cost.triangles / 1000).toFixed(0)}k triangles`, J(near.cost));
}

/** The articulated truck: its sizes, the view from its seat, its mirrors. */
async function truck(page, r) {
  await page.evaluate(() => window.__vow.mine.switchMachine('truck', true));
  await until(page, () => window.__vow.mine.machine === 'truck');
  await frames(page, 6);
  const dims = await page.evaluate(() => window.__vow.mine.dims());
  const by = Object.fromEntries(dims.map((d) => [d.key, d]));
  for (const k of ['transportHeight', 'overallLength', 'frontOverhang', 'axleToMid', 'bogieSpacing', 'groundClearance', 'track', 'width', 'loadOverHeight', 'eyeToFront', 'turningRadius']) {
    const d = by[k];
    r.check(d && d.ok, `truck: ${d?.label ?? k} matches its class (${d?.model.toFixed(2)} m against ${d?.ref.toFixed(2)} m)`, J(d));
  }
  // The body tips as far as the class's (a span of published figures, not one value).
  const ranges = await page.evaluate(() => window.__vow.mine.ranges());
  r.check(ranges.length > 0 && ranges.every((x) => x.ok), `truck: ${ranges.map((x) => `${x.label} ${x.model.toFixed(0)}${x.unit} (class ${x.lo}–${x.hi}${x.unit})`).join(', ')}`, J(ranges));
  await truckExterior(page, r);
  const f = await page.evaluate(() => window.__vow.mine.visibility(2));
  const at = (deg) => Math.round((((deg % 360) + 360) % 360) / f.step);
  r.check(f.eye[1] > 2.95 && f.eye[1] < 3.25, `truck: the seated eye is ${f.eye[1].toFixed(2)} m over the ground`, J(f.eye));
  const ahead = [-4, -2, 0, 2, 4].every((d) => !f.head[at(d)]);
  const abeam = (sgn) => Math.min(...Array.from({ length: 21 }, (_, i) => f.nearest[at(sgn * (70 + i * 2))]));
  const [L, R] = [abeam(1), abeam(-1)];
  const rear = f.sectors.ground.find((s) => s.name === 'rear');
  // Abeam the front tyres and their fenders stand beside the cab (the axle is under the seat), so the
  // ground beside it shows from a little further out than from the dozer.
  r.check(ahead && L < 6 && R < 6 && rear.masked > 12, `truck: a person 12 m ahead in view over the hood; the ground beside the cab from ${L.toFixed(1)} / ${R.toFixed(1)} m; behind, the body in the way (${rear.masked.toFixed(0)} m of the circle)`, J({ L, R, rear }));
  // Mirrors: from the seat each flat glass shows the truck's own rear unit down its side and the road
  // behind it; each convex glass the ground beside the truck and the bogie's tyres.
  const mv = await page.evaluate(() => window.__vow.mine.mirrorView());
  const share = (g, ...keys) => keys.reduce((a, k) => a + (g.seen[k] ?? 0), 0);
  const flat = mv.glasses.filter((g) => g.widen === 1);
  const convex = mv.glasses.filter((g) => g.widen > 1);
  r.check(
    flat.length === 2 && flat.every((g) => share(g, 'body', 'rear wheels', 'rear frame') > 0.15 && share(g, 'world') > 0.2),
    'truck: each flat mirror shows the body and the rear wheels down its side, and the road behind',
    J(flat),
  );
  r.check(convex.length === 2 && convex.every((g) => share(g, 'rear wheels', 'body') > 0.05 && share(g, 'world') > 0.3), "truck: each convex mirror shows the ground beside the truck and the bogie's tyres", J(convex));
  // The glasses are drawn live (only while in view): look at the left ones, then away.
  const before = mv.drawn;
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 47, pitch: -4 }));
  await frames(page, 10);
  const looked = await page.evaluate(() => window.__vow.mine.mirrorView().drawn);
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 180, pitch: 0 }));
  await frames(page, 6);
  const a = await page.evaluate(() => window.__vow.mine.mirrorView().drawn);
  await frames(page, 10);
  const b = await page.evaluate(() => window.__vow.mine.mirrorView().drawn);
  r.check(looked - before >= 6 && b === a, `truck: the mirrors are drawn live while looked at (${looked - before} pictures in 10 frames, one glass a frame in turn) and not at all when out of sight`, J({ before, looked, a, b }));
  await page.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
}
