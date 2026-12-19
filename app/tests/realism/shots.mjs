// Fixed camera positions for checking how real the machines look: the same views every time, so a
// change to a cab or a model can be compared before and after (docs/realism/).
//
//   node tests/realism/shots.mjs --url=http://localhost:5180/ --machine=dozer --out=../docs/realism/dozer/current [--only=seat-front,out-side] [--light=dusk|night]
//
// The views from the seat are taken with the seat where it starts and the head turned by the
// mock head (yaw left +, pitch up +, degrees); the outside ones from the chase camera, orbited.
// Software WebGL by default (see tests/e2e/lib.mjs): the lighting is the same as on a GPU, the
// anti-aliasing is not.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { frames, launch, openMine, press, Report, until } from '../e2e/lib.mjs';

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split('=').slice(1).join('=');
const url = arg('url', 'http://localhost:5180/');
const machine = arg('machine', 'dozer');
const out = resolve(arg('out', `../docs/realism/${machine}/current`));
mkdirSync(out, { recursive: true });
/** --only=seat-front,out-side: just these views (a quick look). */
const only = arg('only', '').split(',').filter(Boolean);
const wanted = (name) => !only.length || only.includes(name);
/** --light=dusk or night: the same views at that time of day (day by default). */
const light = arg('light', 'day');

/** From the seat: name, head yaw, head pitch. */
export const SEAT = [
  ['seat-front', 0, -8],
  ['seat-front-down', 0, -30],
  ['seat-left-front', 45, -12],
  ['seat-left', 90, -15],
  ['seat-right-front', -45, -12],
  ['seat-right', -90, -15],
  ['seat-rear', 175, -20],
  ['seat-dash', -15, -42],
  ['seat-right-console', -70, -50],
];
/** The truck: each side's mirrors, looked at straight (the middle of the picture, cut out). */
const MIRRORS = [
  ['seat-left-mirrors', 47, -4],
  ['seat-right-mirrors', -47, -4],
];
/** Outside, the chase camera: name, orbit round the machine (degrees, 0 = from behind, + = round its left), distance, elevation. */
export const OUTSIDE = [
  ['out-rear-3q', -35, 16, 14],
  ['out-side', -90, 15, 6],
  ['out-front-3q', -140, 15, 10],
  ['out-front', 180, 16, 5],
];

const r = new Report('realism');
const b = await launch();
const page = await openMine(b, url, r, { width: 1280, height: 720 });
if (machine === 'truck') {
  await page.evaluate(() => window.__vow.mine.switchMachine('truck', true));
  await until(page, () => window.__vow.mine.machine === 'truck');
}
// Nothing over the scene: the page's debug and status text, the key guide (H), the 360° view (⇧H), the AR guidance (O).
await page.addStyleTag({ content: '#debug, #status, #toast, #help { display: none !important; }' });
await press(page, 'h');
await press(page, 'Shift+H');
await press(page, 'o');
if (light !== 'day') {
  await page.evaluate((l) => window.__vow.mine.command({ type: 'weather', dusk: l === 'dusk', night: l === 'night' }), light);
  await frames(page, 10);
}
const look = async (yaw, pitch) => {
  await page.evaluate(([y, p]) => Object.assign(window.__vow.mock, { yaw: y, pitch: p }), [yaw, pitch]);
  await frames(page, 12);
};
await page.evaluate(() => window.__vow.mine.view.set({ mode: 'cab' }));
await frames(page, 20);
for (const [name, y, p] of SEAT) {
  if (!wanted(name)) continue;
  await look(y, p);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 });
  console.log('shot', name);
}
for (const [name, y, p] of machine === 'truck' ? MIRRORS : []) {
  if (!wanted(name)) continue;
  await look(y, p);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88, clip: { x: 640 - 170, y: 360 - 190, width: 340, height: 380 } });
  console.log('shot', name);
}
for (const [name, az, d, el] of OUTSIDE) {
  if (!wanted(name)) continue;
  await page.evaluate(([az, d, el]) => {
    const v = window.__vow.mine.view;
    v.set({ mode: 'chase', chaseDist: d, chaseEl: el });
    v.chaseAz = (az * Math.PI) / 180;
  }, [az, d, el]);
  await look(0, 0);
  await frames(page, 20);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 });
  console.log('shot', name);
}
await page.evaluate(() => window.__vow.mine.view.set({ mode: 'cab' }));
await b.close();
console.log(`${r.failed.length ? 'FAILED ' + r.failed.join(' · ') : 'done'}: ${out}`);
process.exit(r.failed.length ? 1 : 0);
