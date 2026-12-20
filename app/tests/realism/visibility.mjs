// The machine's sizes against the reference, and what it hides from the seat (after ISO 5006's
// visibility test circle): written to docs/realism/<machine>/ as visibility.json, visibility.svg
// (a plan of the 12 m circle, the masked bearings dark) and dims.md.
//
//   node tests/realism/visibility.mjs --url=http://localhost:5180/ --machine=dozer|truck|excavator30
//
// The dozer's blade is set to carry height (0.3 m) first; the truck stands straight and empty;
// the seat where it starts. For the truck, also what each rear-view mirror shows. The 30 t excavator
// swung straight, its arm in a carry pose (boom 0.3 rad up, stick 0.4 out, bucket 0.6 curled).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { frames, launch, openMine, Report, until } from '../e2e/lib.mjs';

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split('=').slice(1).join('=');
const url = arg('url', 'http://localhost:5180/');
const machine = arg('machine', 'dozer');
const out = resolve(arg('out', `../docs/realism/${machine}`));
mkdirSync(out, { recursive: true });

const r = new Report('realism');
const b = await launch();
const page = await openMine(b, url, r, { width: 640, height: 360 });
if (machine === 'excavator30') {
  await page.evaluate(() => {
    const m = window.__vow.mine;
    m.switchMachine('excavator', true);
    const d = m.digger;
    d.swing = 0;
    d.boom = 0.3;
    d.stick = 0.4;
    d.bucket = 0.6;
    m.simulate(window.__vow.camera, 0.2);
  });
} else if (machine === 'truck') {
  await page.evaluate(() => window.__vow.mine.switchMachine('truck', true));
  await until(page, () => window.__vow.mine.machine === 'truck');
} else {
  await page.evaluate(() => {
    window.__vow.mine.vehicle.lift = 0.3;
  });
}
await frames(page, 5);
const res = await page.evaluate(() => {
  const m = window.__vow.mine;
  const ex = m.machine === 'excavator';
  return { fov: m.visibility(2), dims: ex ? m.ex30Dims().dims : m.dims(), plan: m.plan(), mirrors: m.machine === 'truck' ? m.mirrorView() : null };
});
await b.close();
const { fov, dims, plan, mirrors } = res;
writeFileSync(`${out}/visibility.json`, JSON.stringify({ ...fov, dims, mirrors: mirrors?.glasses ?? null }, null, 1) + '\n');

// Plan view: the machine's eye at the centre, 12 m circle; bearing 0 up, + to the left.
const S = 22; // px per metre
const C = 300;
const pt = (deg, rm) => {
  const t = (deg * Math.PI) / 180;
  return [C - Math.sin(t) * rm * S, C - Math.cos(t) * rm * S];
};
const arcs = (flags, rm, color, w) =>
  flags
    .map((f, i) => {
      if (!f) return '';
      const [x1, y1] = pt(i * fov.step - fov.step / 2, rm);
      const [x2, y2] = pt(i * fov.step + fov.step / 2, rm);
      return `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} A${rm * S},${rm * S} 0 0 0 ${x2.toFixed(1)},${y2.toFixed(1)}" stroke="${color}" stroke-width="${w}" fill="none"/>`;
    })
    .join('');
const near = fov.nearest
  .map((rm, i) => pt(i * fov.step, rm))
  .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`)
  .join('') + 'Z';
const ring = `M${C - 12 * S},${C} A${12 * S},${12 * S} 0 1 0 ${C + 12 * S},${C} A${12 * S},${12 * S} 0 1 0 ${C - 12 * S},${C}Z`;
// The machine's outline (plan, machine frame: x right, z back), drawn round the eye.
const OUTLINES = {
  // Tracks and the blade at carry height.
  dozer: [[[-1.63, -2.8], [1.63, -2.8], [1.63, 2.25], [-1.63, 2.25]], [[-2.45, -5.0], [2.45, -5.0], [2.45, -4.27], [-2.45, -4.27]]],
};
const toSvg = ([x, z]) => [C + (x - fov.eye[0]) * S, C + (z - fov.eye[2]) * S];
// From the model where it gives its plan (rectangles x0, x1, z0, z1).
if (plan) OUTLINES[machine] = plan.map(([x0, x1, z0, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
const outline = (OUTLINES[machine] ?? [])
  .map((poly) => `<path d="${poly.map((p, i) => (i ? 'L' : 'M') + toSvg(p).map((v) => v.toFixed(1)).join(',')).join('')}Z" fill="none" stroke="#b08a00" stroke-width="1.5"/>`)
  .join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 640" font-family="sans-serif" font-size="12">
<rect width="600" height="640" fill="#f7f5f0"/>
<path d="${ring}${near}" fill="#d9ecd2" fill-rule="evenodd" stroke="#6a9a5c" stroke-width="1"/>
<circle cx="${C}" cy="${C}" r="${12 * S}" fill="none" stroke="#999" stroke-dasharray="4 4"/>
${[45, 135, 225, 315].map((d) => { const [x, y] = pt(d, 12.6); return `<line x1="${C}" y1="${C}" x2="${x}" y2="${y}" stroke="#ccc"/>`; }).join('')}
${arcs(fov.ground, 12, '#333', 9)}
${arcs(fov.head, 12.7, '#c0392b', 5)}
${outline}
<text x="${C}" y="${C - 12.9 * S}" text-anchor="middle">ahead</text>
<text x="10" y="600">Green: the ground the operator can see, from the nearest point on each bearing out to the 12 m test circle.</text>
<text x="10" y="616">Black on the circle: the ground at 12 m hidden for both eyes. Red outside: a 1.5 m head at 12 m hidden.</text>
<text x="10" y="632">Eye ${fov.eye.map((v) => v.toFixed(2)).join(', ')} m (${machine === 'excavator30' ? "upper's frame" : 'machine frame'}) · ${machine === 'truck' ? 'the truck straight, empty' : machine === 'excavator30' ? 'swung straight, arm carried' : 'blade at carry height'} · step ${fov.step}°</text>
</svg>
`;
writeFileSync(`${out}/visibility.svg`, svg);

const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)} %`;
const md = [
  `# ${machine}: sizes against the reference, and the view from the seat`,
  '',
  'Written by `app/tests/realism/visibility.mjs`; the reference figures and their sources are in `app/renderer/src/scene/mine/reference.ts`.',
  '',
  ...(dims[0] && 'lo' in dims[0]
    ? ['| Figure | Model | Class range | Within |', '|---|---|---|---|', ...dims.map((d) => `| ${d.label} | ${d.model.toFixed(2)} ${d.unit} | ${d.lo}–${d.hi} ${d.unit} | ${d.ok ? 'yes' : '**no**'} |`)]
    : ['| Figure | Model (m) | Reference (m) | Off | Matched |', '|---|---|---|---|---|', ...dims.map((d) => `| ${d.label} | ${d.model.toFixed(3)} | ${d.ref.toFixed(3)} | ${pct(d.off)} | ${d.ok ? 'yes' : '**no**'} |`)]),
  '',
  '## What the machine hides on the 12 m circle (m of the circle)',
  '',
  '| Sector | Ground: masked | Ground: widest masking | Head (1.5 m): masked | Head: widest |',
  '|---|---|---|---|---|',
  ...fov.sectors.ground.map((g, i) => {
    const h = fov.sectors.head[i];
    return `| ${g.name} | ${g.masked.toFixed(1)} | ${g.widest.toFixed(1)} | ${h.masked.toFixed(1)} | ${h.widest.toFixed(1)} |`;
  }),
  '',
  `Nearest ground seen (from the eye's foot; 12 m means none nearer than the circle): dead ahead ${fov.nearest[0].toFixed(1)} m ; to the left ${fov.nearest[Math.round(90 / fov.step)].toFixed(1)} m; to the right ${fov.nearest[Math.round(270 / fov.step)].toFixed(1)} m; behind ${fov.nearest[Math.round(180 / fov.step)].toFixed(1)} m.`,
  '',
  '![The view from the seat](visibility.svg)',
  '',
  ...(mirrors
    ? [
        '## What each rear-view mirror shows from the seat (share of its glass)',
        '',
        '| Mirror | Flat / convex | Body | Rear wheels | Rear frame | Own cab and front wheels | Ground and sky |',
        '|---|---|---|---|---|---|---|',
        ...mirrors.glasses.map((g) => {
          const v = (k) => `${Math.round((g.seen[k] ?? 0) * 100)} %`;
          const own = Math.round(((g.seen['own cab'] ?? 0) + (g.seen['front wheels'] ?? 0)) * 100);
          return `| ${g.name} | ${g.widen > 1 ? `convex (${g.widen}× the field)` : 'flat'} | ${v('body')} | ${v('rear wheels')} | ${v('rear frame')} | ${own} % | ${v('world')} |`;
        }),
        '',
      ]
    : []),
].join('\n');
writeFileSync(`${out}/dims.md`, md);
console.log(md);
process.exit(r.failed.length ? 1 : 0);
