// The Holo Room's stage for 3D models (models/ModelStage): a model stands on its plate, framed whole
// and apart, on a monitor and on the glasses; cut open; its pieces' names; turned and scaled by the
// pointer; a file opened there; and the workspace as it was afterwards.
import { frames, holdUntil, press, pressUntil, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 700);

/** How the models stand: their real vertices over the plate, in the room (m), and in the picture (-1..1) when looked at. */
const standing = (page) => page.evaluate(() => {
  const { gallery, holo, camera } = window.__vow;
  const V3 = camera.position.constructor;
  const v = new V3();
  const plate = holo.stage.group.getWorldPosition(new V3());
  return gallery.items.map((m) => {
    m.group.updateWorldMatrix(true, true);
    const o = { name: m.name, low: 9, high: -9, out: 0, x: [9, -9], z: [9, -9], sx: 0, sy: [9, -9] };
    for (const p of m.parts) {
      const pos = p.obj.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(p.obj.matrixWorld);
        const [x, y, z] = [v.x - plate.x, v.y - plate.y, v.z - plate.z];
        o.low = Math.min(o.low, y);
        o.high = Math.max(o.high, y);
        o.out = Math.max(o.out, Math.hypot(x, z));
        o.x = [Math.min(o.x[0], x), Math.max(o.x[1], x)];
        o.z = [Math.min(o.z[0], z), Math.max(o.z[1], z)];
        v.project(camera);
        o.sx = Math.max(o.sx, Math.abs(v.x));
        o.sy = [Math.min(o.sy[0], v.y), Math.max(o.sy[1], v.y)];
      }
    }
    return JSON.parse(JSON.stringify(o, (k, n) => (typeof n === 'number' ? +n.toFixed(3) : n)));
  });
});

/** What is to be read and pressed: how far out in the picture its corners are (1: the picture's edge). */
const chrome = (page) => page.evaluate(() => {
  const { gallery, holo, camera } = window.__vow;
  const V3 = camera.position.constructor;
  const m = gallery.active;
  const far = (o, w = 1) => {
    o.updateWorldMatrix(true, false);
    let r = 0;
    for (const [x, y] of [[-w / 2, -0.5], [w / 2, -0.5], [-w / 2, 0.5], [w / 2, 0.5]]) {
      const p = o.localToWorld(new V3(x, y, 0)).project(camera);
      r = Math.max(r, Math.abs(p.x), Math.abs(p.y));
    }
    return +r.toFixed(2);
  };
  return { toolbar: far(m.toolbar), pill: far(m.pill, m.pillWide / 1000), names: holo.stage.names.tags.filter((t) => t.sprite.visible).map((t) => far(t.sprite)) };
});

/** Look at the middle of the plate's models. */
const lookAtModel = (page) => page.evaluate(() => {
  const { gallery, mock, camera } = window.__vow;
  const p = camera.position.clone();
  gallery.active.middle(p);
  p.sub(camera.position);
  mock.yaw = (Math.atan2(-p.x, -p.z) * 180) / Math.PI;
  mock.pitch = (Math.asin(p.y / p.length()) * 180) / Math.PI;
});

/** A place on the active model's toolbar (canvas pixels: 1260 x 150 a row; two rows on the stage), on the page. */
const onToolbar = (page, x, row) => page.evaluate(([x, row]) => {
  const { gallery, camera, renderer } = window.__vow;
  const t = gallery.active.toolbar;
  t.updateWorldMatrix(true, false);
  const p = t.localToWorld(camera.position.clone().set(x / 1260 - 0.5, 0.5 - (row + 0.5) / (t.material.map.image.height / 150), 0)).project(camera);
  const r = renderer.domElement.getBoundingClientRect();
  return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
}, [x, row]);

/** The colour in the picture where a piece's name points to (without the names over it). */
const colourAt = (page, label) => page.evaluate((label) => {
  const { renderer, camera, holo, gallery } = window.__vow;
  const gl = renderer.getContext();
  const m = gallery.active;
  const p = m.nameAt(m.parts.find((p) => p.label === label), camera.position.clone());
  if (!p) return null;
  p.project(camera);
  renderer.setRenderTarget(null);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
  const names = holo.stage.names.group;
  const were = names.visible;
  names.visible = false;
  holo.render(camera);
  names.visible = were;
  const n = 3;
  const px = new Uint8Array(n * n * 4);
  gl.readPixels(Math.round(((p.x + 1) / 2) * gl.drawingBufferWidth) - 1, Math.round(((p.y + 1) / 2) * gl.drawingBufferHeight) - 1, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const c = [0, 0, 0];
  for (let i = 0; i < px.length; i++) if (i % 4 < 3) c[i % 4] += px[i] / (n * n);
  return { c: c.map(Math.round), err: gl.getError() };
}, label);

const click = async (page, at) => {
  await page.mouse.move(at.x, at.y);
  await frames(page, 2);
  await page.mouse.down();
  await frames(page, 1);
  await page.mouse.up();
  await frames(page, 2);
};

/** A solid tower as an STL's bytes (binary; height along Z, as for printing): a foot 20 x 20 x 4, a shaft up to 40. */
const tower = () => {
  const tri = [];
  const box = (x0, y0, z0, x1, y1, z1) => {
    const p = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
    for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) tri.push([p(a), p(b), p(c)], [p(a), p(c), p(d)]);
  };
  box(-10, -10, 0, 10, 10, 4);
  box(-5, -5, 4, 5, 5, 40);
  const b = new ArrayBuffer(84 + 50 * tri.length);
  const d = new DataView(b);
  d.setUint32(80, tri.length, true);
  tri.forEach((t, i) => t.flat().forEach((n, j) => d.setFloat32(84 + 50 * i + 12 + 4 * j, n, true)));
  return [...new Uint8Array(b)];
};

export async function stage(page, r) {
  await pressUntil(page, 'b', () => !window.__vow.mine.view.external && window.__vow.holo === null, 20000);
  // The demo alone, wherever the workspace has it.
  await page.evaluate(async () => {
    const g = window.__vow.gallery;
    for (const m of [...g.items]) g.action(m, 'close');
    await g.addDemo();
    Object.assign(g.items[0].layout, { yaw: 24, pitch: 6, distance: 2.4, size: 0.7, turn: 33, tilt: 9 });
    g.items[0].apply();
  });
  const home = await page.evaluate(() => window.__vow.gallery.items.map((m) => ({ ...m.layout })));
  await page.keyboard.press('y');
  await until(page, () => window.__vow.holo, 60000);
  await press(page, 'q');
  await until(page, () => window.__vow.holo.stage.up >= 1 && window.__vow.gallery.items.every((m) => m.built >= 1), 60000);
  await lookAtModel(page);
  await frames(page, 3);

  // Whole.
  let [s] = await standing(page);
  r.check(Math.abs(s.low - 0.001) < 0.004 && s.high < 1.21 && s.high > 0.5 && s.out < 1.24, 'Q: the model stands on the plate, upright, as large as there is room for', J(s));
  let c = await chrome(page);
  r.check(s.sx < 0.9 && s.sy[0] > -0.95 && s.sy[1] < 0.95 && c.toolbar < 0.97 && c.pill < 0.97, 'looked at, all of it is in the picture, with its name and toolbar', J([s, c]));
  r.check(c.names.length === 0, 'whole and closed: no names of parts', J(c));

  // Apart.
  await press(page, 'x');
  await until(page, () => window.__vow.gallery.active.shown >= 1, 30000);
  await until(page, () => window.__vow.holo.stage.names.up >= 1, 30000);
  await frames(page, 6);
  [s] = await standing(page);
  r.check(Math.abs(s.low - 0.001) < 0.004 && s.high < 1.21 && s.sx < 0.95, 'X: apart, it still stands on the plate, in the picture', J(s));
  c = await chrome(page);
  const names = await page.evaluate(() => [window.__vow.holo.stage.names.shown, window.__vow.gallery.active.namedParts.find((n) => n.label === 'Bolt')?.parts.length]);
  r.check(names[0].length >= 12 && new Set(names[0]).size === names[0].length && names[0].includes('Front Cover') && names[0].includes('Drive Gear') && names[1] === 16, 'its parts by the names in the file, those of one name together', J(names));
  r.check(c.names.length === names[0].length && c.names.every((x) => x < 1), 'the names are all in the picture', J(c));
  const over = await page.evaluate(() => {
    const t = window.__vow.holo.stage.names.tags.filter((t) => t.sprite.visible);
    let n = 0;
    for (const a of t) for (const b of t) if (a !== b && a.x * b.x > 0 && Math.abs(a.y - b.y) < 0.0225) n++;
    return n;
  });
  r.check(over === 0, 'and none covers another', J(over));
  await press(page, 't');
  await until(page, () => window.__vow.holo.stage.names.up <= 0, 30000);
  r.check(await page.evaluate(() => !window.__vow.holo.stage.names.group.visible), 'T: without the names');
  await press(page, 't');

  // As the glasses show it (29 degrees of height).
  const fov = await page.evaluate(() => {
    const cam = window.__vow.camera;
    const was = cam.fov;
    cam.fov = 29;
    cam.updateProjectionMatrix();
    return was;
  });
  await until(page, () => window.__vow.holo.stage.narrow && Math.abs(window.__vow.holo.stage.lift - 0.72) < 0.005 && window.__vow.holo.stand.z > 0.8, 60000);
  await lookAtModel(page);
  await frames(page, 6);
  [s] = await standing(page);
  c = await chrome(page);
  r.check(s.sx < 0.97 && Math.abs(s.sy[0]) < 0.97 && Math.abs(s.sy[1]) < 0.97 && c.toolbar < 0.98 && c.names.length >= 12 && c.names.every((x) => x < 1), 'on the glasses too: the model apart, its names and toolbar all in the picture', J([s, c]));
  await page.evaluate((f) => {
    const cam = window.__vow.camera;
    cam.fov = f;
    cam.updateProjectionMatrix();
  }, fov);
  await until(page, () => !window.__vow.holo.stage.narrow && Math.abs(window.__vow.holo.stage.lift - 0.34) < 0.005, 60000);
  await press(page, 'x');
  await until(page, () => window.__vow.gallery.active.shown <= 0, 30000);
  await lookAtModel(page);
  await frames(page, 2);

  // Cut open, by the toolbar.
  await click(page, await onToolbar(page, 100, 1));
  await until(page, () => window.__vow.gallery.active.cut.axis && Math.abs(window.__vow.gallery.active.cut.shown - 0.5) < 0.001, 30000);
  await frames(page, 3);
  let cut = await page.evaluate(() => {
    const m = window.__vow.gallery.active;
    const is = (l) => m.parts.find((p) => p.label === l).closed;
    return { axis: m.cut.axis, on: m.cut.cutting, frame: m.cut.frame.visible, solid: [is('Drive Gear'), is('Motor'), is('Bolt'), is('Housing')] };
  });
  r.check(cut.axis === 'x' && cut.on && cut.frame && J(cut.solid) === J([true, true, true, false]), 'Section: cut open along it; which pieces are solid is known', J(cut));
  // What fills a piece, in a colour of its own for once: is that what is seen in its middle?
  const filled = [];
  for (const label of ['Motor', 'Base Plate', 'Front Cover']) {
    const paint = (on) => page.evaluate(([label, on]) => {
      const c = window.__vow.gallery.active.parts.find((p) => p.label === label).obj.material.userData.cut.uCap.value;
      if (on) {
        window.__cap = c.toArray();
        c.setRGB(1, 0, 0);
      } else c.fromArray(window.__cap);
    }, [label, on]);
    const plain = await colourAt(page, label);
    await paint(true);
    const red = await colourAt(page, label);
    await paint(false);
    filled.push({ label, plain, red });
  }
  r.check(filled.every((f) => f.red && !f.red.err && f.red.c[0] > f.red.c[2] + 60 && f.plain.c[0] < f.plain.c[2] + 20), 'solid pieces are filled in at the cut, each in its colour', J(filled));
  // A ray at the front cover's near half goes through where that was.
  const ray = await page.evaluate(() => {
    const { gallery, camera, interaction } = window.__vow;
    const m = gallery.active;
    const cover = m.parts.find((p) => p.label === 'Front Cover');
    const V3 = camera.position.constructor;
    const mid = cover.box.getCenter(new V3());
    const at = [-1, 1].map((k) => mid.clone().setX(mid.x + (k * (cover.box.max.x - cover.box.min.x)) / 3).applyMatrix4(cover.obj.matrixWorld));
    return at.map((p) => {
      interaction.raycaster.set(camera.position, p.clone().sub(camera.position).normalize());
      const hit = m.pick(interaction.raycaster);
      return { away: m.cut.away(p), away2: hit ? m.cut.away(hit.point, 0.002) : null, piece: hit?.piece?.label ?? null };
    });
  });
  r.check(ray.filter((x) => x.away).length === 1 && ray.every((x) => !x.away2), 'pointed at, what is cut off isn’t there', J(ray));
  // Its slider.
  const from = await onToolbar(page, 420, 1);
  await page.mouse.move(from.x, from.y);
  await frames(page, 2);
  await page.mouse.down();
  const to = await onToolbar(page, 390, 1);
  await page.mouse.move(to.x, to.y, { steps: 2 });
  await frames(page, 2);
  await page.mouse.up();
  const slid = await page.evaluate(() => window.__vow.gallery.active.cut.at);
  await holdUntil(page, ']', () => window.__vow.gallery.active.cut.at > 0.6, 20000);
  const keyed = await page.evaluate(() => window.__vow.gallery.active.cut.at);
  r.check(slid < 0.35 && keyed > 0.6, 'the cut moves by its slider and by [ ]', J([slid, keyed]));
  const side = await page.evaluate(() => window.__vow.gallery.active.cut.side);
  await press(page, 'Shift+V');
  r.check((await page.evaluate(() => window.__vow.gallery.active.cut.side)) === -side, '⇧V: the other half');
  await press(page, 'v');
  await press(page, 'v');
  const top = await page.evaluate(() => window.__vow.gallery.active.cut.axis);
  await press(page, 'v');
  const whole = await page.evaluate(() => {
    const m = window.__vow.gallery.active;
    return { axis: m.cut.axis, on: m.cut.cutting, frame: m.cut.frame.visible, cut: m.parts.filter((p) => p.obj.material.defines?.VOW_CUT !== undefined || (p.obj.material.side === 2 && p.closed)).length };
  });
  r.check(top === 'y' && whole.axis === null && !whole.on && !whole.frame && whole.cut === 0, 'V: from each side in turn, then whole again', J([top, whole]));

  // By the pointer: a drag turns it where it stands, the wheel scales it.
  const at = await page.evaluate(() => {
    const { gallery, camera, renderer } = window.__vow;
    const m = gallery.active;
    const p = m.nameAt(m.parts.find((p) => p.label === 'Motor'), camera.position.clone()).project(camera);
    const b = renderer.domElement.getBoundingClientRect();
    return { x: b.left + ((p.x + 1) / 2) * b.width, y: b.top + ((1 - p.y) / 2) * b.height, turn: m.layout.turn, p: m.group.position.toArray() };
  });
  await page.mouse.move(at.x, at.y);
  await frames(page, 2);
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y, { steps: 4 });
  await frames(page, 2);
  await page.mouse.up();
  await frames(page, 1);
  let t = await page.evaluate(() => {
    const m = window.__vow.gallery.active;
    return { turn: m.layout.turn, p: m.group.position.toArray(), zoom: m.zoom };
  });
  r.check(t.turn - at.turn > 12 && t.turn - at.turn < 80 && J(t.p) === J(at.p), 'dragged, it turns on its plate', J([at, t]));
  await page.mouse.wheel(0, -300);
  await frames(page, 2);
  t = await page.evaluate(() => window.__vow.gallery.active.zoom);
  [s] = await standing(page);
  r.check(t > 1.05 && Math.abs(s.low - 0.001) < 0.004, 'the wheel makes it larger, still on the plate', J([t, s]));
  await page.keyboard.down('Shift');
  await holdUntil(page, 'i', () => Math.abs(window.__vow.gallery.active.layout.tilt) > 15, 20000);
  await page.keyboard.up('Shift');
  await frames(page, 2);
  [s] = await standing(page);
  r.check(Math.abs(s.low - 0.001) < 0.006, 'leaned over, its lowest point is on the plate', J(s));
  await press(page, 'g');
  t = await page.evaluate(() => {
    const m = window.__vow.gallery.active;
    return [m.zoom, m.layout.tilt, m.layout.explode];
  });
  r.check(J(t) === J([1, 0, 0]), 'G: as it first stood', J(t));

  // A file opened there: what is being done is shown over the plate; it stands beside the other, upright.
  const stl = tower();
  const opened = await page.evaluate(async (bytes) => {
    const { gallery, holo } = window.__vow;
    const lines = [];
    const say = holo.stage.opening;
    holo.stage.opening = function (p) {
      lines.push(p && [p.title, p.line, p.part]);
      say.call(this, p);
    };
    await gallery.dropFiles([new File([new Uint8Array(bytes)], 'tower.stl')]);
    delete holo.stage.opening;
    return { lines, after: holo.stage.progress, n: gallery.items.length };
  }, stl);
  r.check(opened.lines.length >= 3 && /^tower\.stl · 1 KB$/.test(opened.lines[0][0]) && opened.lines.slice(0, -1).every((l, i, a) => !i || l[2] >= a[i - 1][2]) && opened.after === null, 'a file dropped there: how far it is, step by step, then nothing', J(opened));
  await until(page, () => window.__vow.gallery.items.length === 2 && window.__vow.gallery.items.every((m) => m.built >= 1), 60000);
  await frames(page, 2);
  const two = await standing(page);
  const stood = two[1] ?? {};
  r.check(two.length === 2 && two.every((m) => Math.abs(m.low - 0.001) < 0.005 && m.out < 1.24) && two[0].x[1] < two[1].x[0], 'two models stand on the plate side by side', J(two));
  r.check(two.length === 2 && stood.high > (stood.x[1] - stood.x[0]) * 1.35, 'one made for printing stands up, not on its side', J(stood));
  r.check(await page.evaluate(() => window.__vow.gallery.items.filter((m) => m.toolbar.visible).length === 1 && window.__vow.gallery.active === window.__vow.gallery.items[1]), 'the new one has the toolbar, and only it');
  await press(page, 'Tab');
  r.check(await page.evaluate(() => window.__vow.gallery.active === window.__vow.gallery.items[0] && window.__vow.gallery.items[0].toolbar.visible && !window.__vow.gallery.items[1].toolbar.visible), 'Tab: the other one has it');

  const broken = await page.evaluate(async () => {
    const g = window.__vow.gallery;
    g.action(g.items[1], 'close');
    await g.dropFiles([new File(['not a model'], 'broken.glb')]);
    return { n: g.items.length, progress: window.__vow.holo.stage.progress, alone: g.items[0].slot.alone };
  });
  r.check(broken.n === 1 && broken.progress === null && broken.alone, 'a file that can’t be read leaves no empty place', J(broken));

  // Walking: the plate stays where the table is.
  const z = await page.evaluate(() => window.__vow.holo.stand.z);
  await holdUntil(page, 's', () => window.__vow.holo.stand.z > 1.2, 20000);
  await frames(page, 2);
  const plate = await page.evaluate(() => window.__vow.holo.stage.group.getWorldPosition(window.__vow.holo.eye.clone()).add(window.__vow.holo.stand).toArray());
  r.check(Math.abs(plate[0]) < 0.01 && Math.abs(plate[2] + 3.5) < 0.01 && Math.abs(plate[1] - -0.16) < 0.02, 'walked away from, the plate stays over the table', J([z, plate]));

  // Back to the mine, then to the workspace: the models as they were there.
  await press(page, 'v');
  await press(page, 'q');
  await frames(page, 3);
  const back = await page.evaluate(() => window.__vow.gallery.items.map((m) => ({ layout: { ...m.layout }, staged: m.staged, in: m.group.parent === window.__vow.screens.workspace, layer: m.parts[0].obj.layers.mask, cut: m.cut.cutting, rows: m.toolbar.material.map.image.height / 150 })));
  r.check(J(back[0].layout) === J(home[0]), 'Q again: the model where the workspace had it', J([home, back]));
  r.check(back.every((m) => !m.staged && m.in && m.layer === 1 && !m.cut && m.rows === 1), 'and whole, drawn with the workspace again', J(back));
  await pressUntil(page, 'y', () => !window.__vow.mine.view.external, 20000);

  // There it is moved, turned and taken apart as before.
  await page.evaluate(() => {
    const { mock, gallery } = window.__vow;
    [mock.yaw, mock.pitch] = [gallery.items[0].layout.yaw, gallery.items[0].layout.pitch];
  });
  await frames(page, 4);
  await click(page, await onToolbar(page, 100, 0));
  await until(page, () => window.__vow.gallery.items[0].shown >= 1, 30000);
  const apart = await page.evaluate(() => window.__vow.gallery.items[0].layout.explode);
  await click(page, await onToolbar(page, 100, 0));
  await until(page, () => window.__vow.gallery.items[0].shown <= 0, 30000);
  const body = await page.evaluate(() => {
    const { gallery, camera, renderer } = window.__vow;
    const m = gallery.items[0];
    const p = m.group.getWorldPosition(camera.position.clone()).project(camera);
    const b = renderer.domElement.getBoundingClientRect();
    return { x: b.left + ((p.x + 1) / 2) * b.width, y: b.top + ((1 - p.y) / 2) * b.height, yaw: m.layout.yaw, turn: m.layout.turn };
  });
  await page.mouse.move(body.x, body.y);
  await frames(page, 2);
  await page.mouse.down();
  await page.mouse.move(body.x + 50, body.y, { steps: 3 });
  await frames(page, 2);
  await page.mouse.up();
  const moved = await page.evaluate(() => ({ ...window.__vow.gallery.items[0].layout }));
  r.check(apart === 1 && Math.abs(moved.yaw - body.yaw) > 2 && moved.turn === body.turn, 'in the workspace its toolbar takes it apart and a drag moves it, as before', J([apart, body, moved]));
}
