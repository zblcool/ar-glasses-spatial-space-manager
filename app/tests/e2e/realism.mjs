// How real the machines are: the dozer's sizes against published figures for its class
// (scene/mine/reference.ts), and what it hides from the seat, after ISO 5006's 12 m test circle
// (scene/mine/visibility.ts). The pictures and tables for people are made by tests/realism/.
import { frames } from './lib.mjs';

const J = (o) => ' ' + JSON.stringify(o).slice(0, 600);

export async function realism(page, r) {
  const dims = await page.evaluate(() => window.__vow.mine.dims());
  const by = Object.fromEntries(dims.map((d) => [d.key, d]));
  for (const k of ['cabTop', 'stackTop', 'gauge', 'shoe', 'bladeWidth', 'lengthWithBlade']) {
    const d = by[k];
    r.check(d && d.ok, `dozer: ${d?.label ?? k} matches its class (${d?.model.toFixed(2)} m against ${d?.ref.toFixed(2)} m)`, J(d));
  }
  await page.evaluate(() => {
    window.__vow.mine.vehicle.lift = 0.3;
  });
  await frames(page, 4);
  const f = await page.evaluate(() => window.__vow.mine.visibility(2));
  const at = (deg) => Math.round((((deg % 360) + 360) % 360) / f.step);
  r.check(f.eye[1] > 3.5 && f.eye[1] < 3.8, `the seated eye is ${f.eye[1].toFixed(2)} m over the ground, as in a cab of this class`, J(f.eye));
  const ahead = [-4, -2, 0, 2, 4].every((d) => !f.head[at(d)]);
  const narrow = f.headMaskings.filter((m) => Math.abs(m.from) < 45 || Math.abs(m.to) < 45).every((m) => m.width <= 0.5);
  r.check(ahead && narrow, "from the seat a person 12 m ahead is in view over the hood and blade; the posts and stack hide no more than 0.5 m of the circle each", J(f.headMaskings));
  const front = f.sectors.ground.find((s) => s.name === 'front');
  r.check(front.masked > 8 && f.nearest[at(0)] >= 10, 'with the blade carried, the ground just ahead is hidden behind it (as from a real dozer seat)', J({ front, nearest: f.nearest[at(0)] }));
  r.check(f.nearest[at(90)] < 5 && f.nearest[at(-90)] < 5, `to the sides the ground is in view from ${f.nearest[at(90)].toFixed(1)} m (left) and ${f.nearest[at(-90)].toFixed(1)} m (right)`, J({ l: f.nearest[at(90)], r: f.nearest[at(-90)] }));
}
