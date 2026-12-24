// The Holo Room (scene/room): the hall with its hologram table. The live mine on the table (its
// machines, turning, scaling, staying with one), the two looks, walking kept out of the well, the
// 3D models put out over the table and back, the time of day, and the Dozer Cab as it was afterwards.
import { frames, holdUntil, press, pressUntil, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 600);

/** Draw the room once and read it back: the mean colour of a box of the picture (fractions from the lower left). */
const look = (page, box) =>
  page.evaluate(([x0, y0, x1, y1]) => {
    const { renderer, camera, holo } = window.__vow;
    const gl = renderer.getContext();
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
    holo.render(camera);
    const [W, H] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const [x, y, w, h] = [Math.floor(x0 * W), Math.floor(y0 * H), Math.floor((x1 - x0) * W), Math.floor((y1 - y0) * H)];
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const c = [0, 0, 0];
    let bright = 0;
    for (let i = 0; i < px.length; i += 4) {
      for (let k = 0; k < 3; k++) c[k] += px[i + k];
      if (Math.max(px[i], px[i + 1], px[i + 2]) > 150) bright++;
    }
    return { r: Math.round(c[0] / (w * h)), g: Math.round(c[1] / (w * h)), b: Math.round(c[2] / (w * h)), bright: +(bright / (w * h)).toFixed(3), err: gl.getError() };
  }, box);

const lookAt = (page, yaw, pitch) =>
  page.evaluate(([y, p]) => {
    window.__vow.mock.yaw = y;
    window.__vow.mock.pitch = p;
  }, [yaw, pitch]);

/** Where the hologram's middle is on the page (CSS pixels). */
const middle = (page) =>
  page.evaluate(() => {
    const { holo, camera, renderer } = window.__vow;
    const p = camera.position.clone().set(0, 0.05, 0).applyMatrix4(holo.table.roomFromDisc).sub(holo.stand).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  });

export async function room(page, r) {
  await pressUntil(page, 'b', () => !window.__vow.mine.view.external && window.__vow.holo === null, 20000);
  await page.keyboard.press('y');
  await until(page, () => window.__vow.holo && window.__vow.holo.table.show >= 1, 150000);
  let s = await page.evaluate(() => {
    const { holo, mine, screens } = window.__vow;
    return { on: holo.table.on, show: holo.table.show, units: holo.table.units.slice(0, holo.table.unitCount).map((u) => u.id), ext: !!mine.view.external, put: screens.isSuspended, driving: mine.input.driving };
  });
  r.check(s.on && s.show >= 1 && s.ext && s.put && !s.driving, 'Y: the holo room, the mine up over its table, the screens put away', J(s));
  r.check(s.units.length >= 6 && new Set(s.units).size === s.units.length, 'its machines are known, each once', J(s.units));

  await lookAt(page, 0, -14);
  await frames(page, 2);
  const table = await look(page, [0.3, 0.25, 0.7, 0.65]);
  await lookAt(page, 0, 2);
  await frames(page, 2);
  const view = await look(page, [0.1, 0.4, 0.9, 0.9]);
  r.check(table.b > table.r * 1.2 && table.bright > 0.01 && !table.err, 'the hologram is drawn in the laser’s blue', J(table));
  r.check(view.r + view.g + view.b > 60 && view.r + view.g + view.b < 640 && !view.err, 'the valley beyond the glass is there', J(view));

  // The trucks go on working on the table.
  const t0 = await page.evaluate(() => window.__vow.holo.table.units.slice(0, window.__vow.holo.table.unitCount).map((u) => [u.id, u.x, u.z]));
  await frames(page, 12);
  const moved = await page.evaluate((t0) => t0.filter(([id, x, z]) => { const u = window.__vow.holo.table.unit(id); return u && Math.hypot(u.x - x, u.z - z) > 0.3; }).length, t0);
  r.check(moved >= 1, 'the mine runs on the table', `${moved} machines moved`);

  // The pointer: wheel, drag, a click on a machine.
  await lookAt(page, 0, -14);
  await frames(page, 2);
  const at = await middle(page);
  const before = await page.evaluate(() => ({ ...window.__vow.holo.table.pose }));
  await page.mouse.move(at.x, at.y);
  await frames(page, 2);
  await page.mouse.wheel(0, -400);
  await frames(page, 2);
  const zoomed = await page.evaluate(() => ({ ...window.__vow.holo.table.pose }));
  r.check(zoomed.scale < before.scale * 0.8, 'the wheel over the hologram brings it closer', J([before, zoomed]));
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 30, { steps: 3 });
  await frames(page, 1);
  await page.mouse.up();
  await frames(page, 2);
  const turned = await page.evaluate(() => ({ ...window.__vow.holo.table.pose, look: window.__vow.mock.yaw }));
  r.check(Math.abs(turned.yaw - zoomed.yaw) > 0.1 && turned.tilt > zoomed.tilt && turned.look === 0, 'dragging it turns and tilts it, not the view', J([zoomed, turned]));
  await page.keyboard.press('Tab');
  await until(page, () => window.__vow.holo.table.followed !== null, 10000);
  s = await page.evaluate(() => ({ f: window.__vow.holo.table.followed, scale: window.__vow.holo.table.pose.scale, card: window.__vow.interaction.panel?.isOpen ?? null }));
  r.check(!!s.f && s.scale <= 38, 'Tab stays with a machine, close', J(s));
  await press(page, 'g');
  s = await page.evaluate(() => ({ f: window.__vow.holo.table.followed, scale: window.__vow.holo.table.pose.scale }));
  r.check(!s.f && s.scale > 200, 'G: the whole pit again', J(s));

  // Each kind of machine in its own colour, all of it: seen close up, at the middle of its body.
  const colours = {};
  for (const id of ['truck-1', 'excavator', 'loader', 'dozer']) {
    const box = await page.evaluate(async (id) => {
      const { holo, camera } = window.__vow;
      const t = holo.table;
      const u = t.unit(id);
      const pose = { x: u.x, z: u.z, scale: 17, yaw: 0, tilt: 20 };
      Object.assign(t.want, pose);
      Object.assign(t.now, pose);
      // (The disc's height follows the ground in a second or so: at once here, or the machine is out of the picture.)
      t.lowAt = -1;
      t.ground(100);
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok))));
      const p = t.toRoom(t.unit(id).x, t.unit(id).y + 2.6, t.unit(id).z, camera.position.clone()).sub(holo.stand).project(camera);
      const [x, y] = [(p.x + 1) / 2, (p.y + 1) / 2];
      return [x - 0.012, y - 0.016, x + 0.012, y + 0.016];
    }, id);
    colours[id] = await look(page, box);
  }
  // (Their hues: amber near 35 degrees, orange-red under it, yellow over it, ice blue across the wheel.)
  const hue = ({ r, g, b }) => {
    const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
    const h = hi === lo ? 0 : hi === r ? (g - b) / (hi - lo) : hi === g ? 2 + (b - r) / (hi - lo) : 4 + (r - g) / (hi - lo);
    return Math.round((h * 60 + 360) % 360);
  };
  const [ht, he, hl, hd] = ['truck-1', 'excavator', 'loader', 'dozer'].map((id) => hue(colours[id]));
  r.check(ht > 25 && ht < 45 && he < ht - 10 && hl > ht + 10 && hl < 75 && hd > 170 && hd < 220, 'trucks in amber, the excavator in orange, the loader in yellow, the dozer in ice blue', J({ ht, he, hl, hd, colours }));
  await press(page, 'g');
  await frames(page, 4);

  // As it is, and back in laser lines.
  await press(page, 'u');
  await frames(page, 12);
  const real = await look(page, [0.3, 0.25, 0.7, 0.65]);
  r.check((await page.evaluate(() => window.__vow.holo.table.style)) === 'real' && real.r > real.b * 0.9 && !real.err, 'U: the mine as it is', J(real));
  await press(page, 'u');

  // Walking: forward ends at the well's rail, not on the table.
  await holdUntil(page, 'w', () => window.__vow.holo.stand.z < -0.15, 20000);
  await page.keyboard.down('w');
  await frames(page, 15);
  await page.keyboard.up('w');
  s = await page.evaluate(() => ({ x: window.__vow.holo.stand.x, z: window.__vow.holo.stand.z }));
  r.check(Math.hypot(s.x, s.z + 3.5) > 3.15, 'W walks to the well and no further', J(s));

  // 3D models over the table, and back where they were.
  const home = await page.evaluate(async () => {
    const g = window.__vow.gallery;
    if (!g.shown) await g.setShown(true);
    return g.items.map((m) => ({ ...m.layout }));
  });
  await press(page, 'q');
  await until(page, () => !window.__vow.holo.table.on, 30000);
  const over = await page.evaluate(() => window.__vow.gallery.items.map((m) => {
    const p = m.group.getWorldPosition(m.group.position.clone()).add(window.__vow.holo.stand);
    return [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)];
  }));
  r.check(over.length > 0 && over.every(([x, y, z]) => Math.hypot(x, z + 3.5) < 1.4 && y > -0.4 && y < 1.4), 'Q: the models stand over the table', J(over));
  await press(page, 'q');
  await until(page, () => window.__vow.holo.table.show >= 1, 60000);
  const back = await page.evaluate(() => window.__vow.gallery.items.map((m) => ({ ...m.layout })));
  r.check(J(back.map((l) => [l.yaw, l.pitch, l.distance, l.size])) === J(home.map((l) => [l.yaw, l.pitch, l.distance, l.size])), 'Q again: the mine, and the models back where they were', J([home, back]));

  // By day.
  await page.keyboard.press('n');
  await until(page, () => window.__vow.holo.room.dayTime === 'day', 60000);
  await lookAt(page, 0, 2);
  await frames(page, 3);
  const day = await look(page, [0.1, 0.4, 0.9, 0.9]);
  r.check(day.r + day.g + day.b > (view.r + view.g + view.b) * 1.2 && !day.err, 'N: a clear day outside', J([view, day]));

  // In 3D each eye's picture of the mine has the depths the room's has (or the hologram is cut away in part).
  const stereo = () => page.evaluate(() => window.__vow.interaction.hooks.controlAction({ kind: 'stereo' }));
  await stereo();
  await frames(page, 3);
  s = await page.evaluate(() => ({ near: window.__vow.mine.view.near, far: window.__vow.mine.view.far, want: [window.__vow.camera.near, window.__vow.camera.far] }));
  r.check(Math.abs(s.near / s.want[0] - 1) < 0.01 && Math.abs(s.far / s.want[1] - 1) < 0.05, 'in 3D: the hologram’s depths match the room’s', J(s));
  await stereo();
  await frames(page, 2);

  // Out again: the Dozer Cab is as it was.
  await pressUntil(page, 'y', () => !window.__vow.mine.view.external, 20000);
  s = await page.evaluate(() => ({ put: window.__vow.screens.isSuspended, stage: window.__vow.interaction.stage }));
  r.check(!s.put && s.stage === null, 'Y again: the panorama and the screens', J(s));
  await press(page, 'b', 6);
  s = await page.evaluate(async () => {
    const { LASER } = await import('/src/scene/mine/terrain.ts');
    const v = window.__vow.mine.view;
    return { mode: v.mode, laser: LASER.uLaser.value.x, mark: LASER.uGroundMark.value, planes: v.planes.length, scale: v.scale };
  });
  r.check(s.mode === 'cab' && s.laser === 0 && s.mark === 1 && s.planes === 0 && s.scale === 1, 'the Dozer Cab as it was', J(s));
}
