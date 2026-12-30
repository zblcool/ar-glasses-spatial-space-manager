// The app's four modes (renderer/src/modes.ts): Desktop, Curved Display, Dozer Cab, Holo Room. One at a
// time, switched by ⇧1–⇧4, by the keys that have always toggled each (W, B, Y), and by the control
// center's top row; whatever the mode before had out (screens put away or curved, the mine running and
// taking keys, the hall) put back or away, so that none of them gets in another's way.
import { frames, press, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 500);

/** What each mode has out now. */
const look = (page) =>
  page.evaluate(() => {
    const w = window.__vow;
    const { mine, holo, screens, spatial } = w;
    return {
      mode: w.mode,
      sky: w.prefs.skybox,
      curved: !!spatial?.on,
      bent: screens.screens.filter((s) => s.curved).length,
      put: screens.isSuspended,
      place: screens.place?.key ?? null,
      keys: mine ? mine.input.enabled : null,
      t: mine ? +mine.t.toFixed(3) : null,
      cab: mine ? !mine.view.external : null,
      hall: holo ? holo.shown : null,
      panel: w.controlCenter.open,
      toast: document.querySelector('.toast')?.textContent ?? '',
    };
  });

/** The mine's clock after a few frames: does it run? */
const runs = async (page) => {
  const t0 = (await look(page)).t;
  await frames(page, 6);
  return (await look(page)).t !== t0;
};

/** Where on the page a control center button is (its middle), by its action. */
const button = (page, kind, mode = null) =>
  page.evaluate(
    ([kind, mode]) => {
      const w = window.__vow;
      const cc = w.controlCenter;
      const b = cc.buttons.find((x) => x.action.kind === kind && (mode === null || x.action.mode === mode));
      if (!b) return null;
      const [canvas] = cc.canvas;
      const { width, height } = cc.mesh.geometry.parameters;
      cc.mesh.updateWorldMatrix(true, false);
      const V = cc.mesh.position.constructor;
      const p = cc.mesh.localToWorld(new V(((b.x + b.w / 2) / canvas.width - 0.5) * width, (0.5 - (b.y + b.h / 2) / canvas.height) * height, 0));
      w.camera.updateMatrixWorld();
      p.project(w.camera);
      const r = w.renderer.domElement.getBoundingClientRect();
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, on: !!b.on, label: b.label, sub: b.sub };
    },
    [kind, mode],
  );

const click = async (page, at) => {
  await page.mouse.move(at.x, at.y);
  await frames(page, 2);
  await page.mouse.down();
  await page.mouse.up();
  await frames(page, 3);
};

export async function modes(page, r) {
  let s = await look(page);
  r.check(s.mode === 'mine' && s.put && s.keys && s.cab && !s.curved, 'starts in the Dozer Cab: the screens put away, the mine has the keys', J(s));

  // ⇧1: the desktop. The mine stops (its clock and its keys), the screens come back round you.
  await press(page, 'Shift+Digit1', 4);
  s = await look(page);
  const still1 = !(await runs(page));
  r.check(s.mode === 'desktop' && s.sky === 'panorama' && !s.put && !s.keys && !s.curved && s.place === null && still1, '⇧1: the desktop, the screens out, the mine stopped and deaf', J(s));
  const flat = await page.evaluate(() => window.__vow.screens.screens.map((x) => ({ id: x.id, ...x.layout })));

  // ⇧2: the curved display, from the desktop.
  await press(page, 'Shift+Digit2', 4);
  await until(page, () => window.__vow.spatial.display && window.__vow.spatial.display.curved, 30000);
  s = await look(page);
  r.check(s.mode === 'curved' && s.curved && s.bent === 1 && !s.put && !s.keys && !(await runs(page)), '⇧2: the curved display, one screen bent, the mine still stopped', J(s));

  // ⇧3 from the curved display: it gives its screen back flat, where it was; the mine takes over.
  await press(page, 'Shift+Digit3', 4);
  s = await look(page);
  const back = await page.evaluate(() => window.__vow.screens.screens.map((x) => ({ id: x.id, ...x.layout })));
  const same = flat.every((a) => {
    const b = back.find((x) => x.id === a.id);
    return b && Math.abs(b.yaw - a.yaw) < 1e-6 && Math.abs(b.width - a.width) < 1e-6 && Math.abs(b.distance - a.distance) < 1e-6;
  });
  r.check(s.mode === 'mine' && !s.curved && s.bent === 0 && s.put && s.keys && s.cab && (await runs(page)), '⇧3 from the curved display: straight into the cab, nothing curved left', J(s));
  r.check(same && back.length === flat.length, '… the curved screen given back flat, where it was', J({ flat, back }));

  // ⇧4: the Holo Room. The mine runs on its table, without the cab's keys.
  await press(page, 'Shift+Digit4', 4);
  await until(page, () => window.__vow.holo && window.__vow.holo.table.show >= 1, 150000);
  s = await look(page);
  r.check(s.mode === 'room' && s.hall && s.put && !s.keys && !s.cab && !s.curved && (await runs(page)), '⇧4: the Holo Room, the mine on its table (not taking the keys)', J(s));

  // ⇧2 from the hall: out of it at once, the screen curved round you (not from the hall's places).
  await press(page, 'Shift+Digit2', 4);
  await until(page, () => window.__vow.spatial.display && window.__vow.spatial.display.curved, 30000);
  await frames(page, 3);
  s = await look(page);
  r.check(s.mode === 'curved' && s.curved && s.bent === 1 && !s.hall && s.place === null && !s.put && !s.keys && !(await runs(page)), '⇧2 from the Holo Room: the hall gone, its places too, one screen curved', J(s));

  // The keys that have always toggled each: Y, B, W, into one from another, and out to the desktop again.
  await press(page, 'y', 4);
  await until(page, () => window.__vow.holo.table.show >= 1, 60000);
  s = await look(page);
  r.check(s.mode === 'room' && s.hall && !s.curved && s.bent === 0, 'Y from the curved display: the Holo Room, nothing curved left', J(s));
  await press(page, 'b', 4);
  await frames(page, 3);
  s = await look(page);
  r.check(s.mode === 'mine' && !s.hall && s.cab && s.keys && s.put, 'B from the Holo Room: the cab, the hall put away', J(s));
  await press(page, 'b', 4);
  s = await look(page);
  r.check(s.mode === 'desktop' && !s.put && !s.keys, 'B again: the desktop', J(s));
  await press(page, 'w', 4);
  await until(page, () => window.__vow.spatial.display && window.__vow.spatial.display.curved, 30000);
  await press(page, 'w', 4);
  await frames(page, 3);
  s = await look(page);
  r.check(s.mode === 'desktop' && !s.curved && s.bent === 0, 'W, W: the curved display and back to the desktop', J(s));
  await press(page, 'Shift+Digit1', 3);
  s = await look(page);
  r.check(s.mode === 'desktop' && /already/.test(s.toast) && /⇧4 Holo Room/.test(s.toast), '⇧1 at the desktop: stays, and says where the others are', J(s));

  // The control center's top row.
  await press(page, 'c', 3);
  let card = await button(page, 'mode', 'desktop');
  const cab = await button(page, 'mode', 'mine');
  r.check((await look(page)).panel && card?.on && cab && !cab.on && cab.label === 'Dozer Cab', 'the control center opens with the modes across its top, the desktop lit', J({ card, cab }));
  const sky = await button(page, 'skybox');
  await click(page, sky);
  s = await look(page);
  r.check(s.mode === 'desktop' && s.sky === 'off', 'its Desktop Sky: the dark, still the desktop', J(s));
  await click(page, await button(page, 'skybox'));
  s = await look(page);
  r.check(s.sky === 'panorama', '… and the panorama again', J(s));
  await click(page, await button(page, 'mode', 'mine'));
  await frames(page, 4);
  s = await look(page);
  r.check(s.mode === 'mine' && s.put && s.keys, 'a click on Dozer Cab: in the cab', J(s));
  if (!s.panel) await press(page, 'Tab', 3);
  card = await button(page, 'mode', 'mine');
  r.check((await look(page)).panel && card?.on, 'Tab in the cab: the same control center, Dozer Cab lit', J(card));
  await click(page, await button(page, 'mode', 'desktop'));
  await frames(page, 4);
  s = await look(page);
  r.check(s.mode === 'desktop' && !s.put && !s.keys && !(await runs(page)), 'a click on Desktop: out of the cab, the screens back', J(s));
}
