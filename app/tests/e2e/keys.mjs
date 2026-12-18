// The mine keeps its keys parked or driving, and VOW keeps Tab and Esc (parked): no key means two things.
import { frames, openMine, press, train } from './lib.mjs';

const st = (page) =>
  page.evaluate(() => {
    const v = window.__vow;
    const m = v.mine;
    return { cc: v.controlCenter.open, drv: m.input.driving, lights: m.lights, belt: m.belt, ripper: m.vehicle.ripperDown, muted: m.sound.muted, machine: m.machine, dir: m.truck.dir, haul: m.haul.active };
  });

export async function keys(browser, url, r) {
  r.section('parked and driving, dozer and truck');
  const page = await openMine(browser, url, r);
  const J = (s) => JSON.stringify(s);
  let s = await st(page);
  r.check(!s.drv && s.machine === 'dozer', 'starts parked in the dozer', J(s));
  await page.keyboard.down('Space');
  await frames(page, 3);
  const horn = await page.evaluate(() => window.__vow.mine.input.horn);
  await page.keyboard.up('Space');
  await frames(page, 2);
  r.check(horn, 'Space held parked: the horn');
  await press(page, 'c');
  s = await st(page);
  r.check(s.belt, 'C parked: seat belt', J(s));
  await press(page, 'f');
  s = await st(page);
  r.check(s.lights, 'F parked: work lights', J(s));
  await press(page, 'r');
  s = await st(page);
  r.check(s.ripper, 'R parked: ripper down', J(s));
  await press(page, 'r');
  await press(page, 'w');
  s = await st(page);
  r.check(!s.drv && !s.cc, 'W parked: a hint, nothing else', J(s));
  await press(page, 'Tab');
  s = await st(page);
  r.check(s.cc, 'Tab: the control center', J(s));
  await press(page, 'Escape');
  s = await st(page);
  r.check(!s.cc, 'Esc parked: closes it', J(s));
  await press(page, 'n');
  s = await st(page);
  r.check(s.muted, 'N in the dozer: sound off', J(s));
  await press(page, 'Shift+N');
  s = await st(page);
  r.check(!s.muted, '⇧N in the dozer: sound on', J(s));
  await press(page, 'm', 4);
  s = await st(page);
  r.check(s.machine === 'truck', 'M: the truck', J(s));
  await press(page, 'Enter');
  await press(page, 'e');
  s = await st(page);
  r.check(s.drv && s.dir === 1, 'Enter, E: driving, selector F', J(s));
  await press(page, 'n');
  s = await st(page);
  r.check(s.dir === 0 && !s.muted, 'N in the truck: selector N (not the sound)', J(s));
  await press(page, 'Shift+N');
  s = await st(page);
  r.check(s.muted, '⇧N in the truck: sound off', J(s));
  await press(page, 'Shift+N');
  await press(page, 'Escape');
  s = await st(page);
  r.check(!s.drv && !s.cc, 'Esc driving: park (not the control center)', J(s));
  await train(page);
  s = await st(page);
  r.check(s.haul, 'T, T parked in the truck: the menu, the haul drill', J(s));
  await page.close();
}
