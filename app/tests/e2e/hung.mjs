// The computer's screens in the Holo Room (scene/room/Screens.ts): let down behind the table and drawn
// up again, inside the hall and clear of the hologram and the board, their picture as it is on the
// computer, behind what stands before them, in the floor's mirror; moved, resized and pointed at; an
// arrangement of their own, kept, and the workspace's as it was. And the models the room fetched, put away.
import { frames, pastSetup, press, pressUntil, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 900);

/** The hologram, the viewer and the panels, where they are going to be (it takes seconds of frames otherwise). */
const settle = async (page) => {
  await frames(page, 3);
  await page.evaluate(() => {
    const { holo } = window.__vow;
    const t = holo.table;
    for (let i = 0; i < 3; i++) {
      Object.assign(t.now, { x: t.want.x, z: t.want.z, scale: t.want.scale, yaw: t.want.yaw, tilt: t.want.tilt, lift: t.want.lift });
      t.lowAt = -1;
      t.ground(100);
    }
    holo.stand.copy(holo.want);
    holo.hung.settle();
  });
  await frames(page, 3);
};

const lookAt = async (page, yaw, pitch) => {
  await page.evaluate(([y, p]) => Object.assign(window.__vow.mock, { yaw: y, pitch: p }), [yaw, pitch]);
  await frames(page, 3);
};
/** Look straight at a point of a screen: u, v from its lower left, 0..1. */
const lookAtScreen = async (page, id, u = 0.5, v = 0.5) => {
  await page.evaluate(([id, u, v]) => {
    const { holo, mock } = window.__vow;
    const [a, b, , d] = holo.hung.corners(id);
    const p = a.clone().addScaledVector(b.clone().sub(a), u).addScaledVector(d.clone().sub(a), v).sub(holo.eye).normalize();
    mock.yaw = (Math.atan2(-p.x, -p.z) * 180) / Math.PI;
    mock.pitch = (Math.asin(p.y) * 180) / Math.PI;
  }, [id, u, v]);
  await frames(page, 3);
};
/** Where a point of a screen is on the page (CSS pixels). */
const onPage = (page, id, u = 0.5, v = 0.5) => page.evaluate(([id, u, v]) => {
  const { holo, camera, renderer } = window.__vow;
  const [a, b, , d] = holo.hung.corners(id);
  const p = a.clone().addScaledVector(b.clone().sub(a), u).addScaledVector(d.clone().sub(a), v).sub(holo.stand).project(camera);
  const q = renderer.domElement.getBoundingClientRect();
  return { x: q.left + ((p.x + 1) / 2) * q.width, y: q.top + ((1 - p.y) / 2) * q.height };
}, [id, u, v]);
/** The room drawn once, and the colours at those places of the page (3 x 3 pixels' mean). */
const colours = (page, at) => page.evaluate((at) => {
  const { renderer, camera, holo } = window.__vow;
  const gl = renderer.getContext();
  renderer.setRenderTarget(null);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
  holo.render(camera);
  const q = renderer.domElement.getBoundingClientRect();
  const px = new Uint8Array(36);
  return at.map(({ x, y }) => {
    gl.readPixels(Math.round(((x - q.left) / q.width) * gl.drawingBufferWidth) - 1, Math.round((1 - (y - q.top) / q.height) * gl.drawingBufferHeight) - 1, 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const c = [0, 0, 0];
    for (let i = 0; i < 36; i++) if (i % 4 < 3) c[i % 4] += px[i] / 9;
    return c.map(Math.round);
  });
}, at);
const layouts = (page) => page.evaluate(() => window.__vow.screens.screens.map((s) => ({ ...s.layout })));
const same = (a, b) => a.length === b.length && a.every((l, i) => ['yaw', 'pitch', 'distance', 'width', 'height'].every((k) => Math.abs(l[k] - b[i][k]) < 1e-6));

/** How the panels hang: all within the hall? left as they are by another fitting? */
const within = (page) => page.evaluate(() => {
  const { holo, screens } = window.__vow;
  const out = [];
  for (const s of screens.screens) {
    for (const p of holo.hung.corners(s.id)) if (Math.abs(p.x) > 7.12 || p.z < -8.37 || p.z > 4.32 || p.y < 0.1 || p.y > 4.38) out.push([s.id, ...p.toArray().map((n) => +n.toFixed(2))]);
    const l = { ...s.layout };
    holo.hung.fit(l);
    for (const k of ['yaw', 'pitch', 'distance', 'width', 'height']) if (Math.abs(l[k] - s.layout[k]) > 1e-6) out.push([s.id, k, s.layout[k], l[k]]);
  }
  return out;
});
/** What stands before the screens, from where one works with them; and is anything behind them that is to be read? */
const before = (page) => page.evaluate(() => {
  const { holo, interaction, screens, mine } = window.__vow;
  const R = interaction.raycaster.ray.constructor;
  const covered = {};
  for (const s of screens.screens) {
    const [a, b, , d] = holo.hung.corners(s.id);
    let n = 0;
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 6; j++) {
      const p = a.clone().addScaledVector(b.clone().sub(a), i / 10).addScaledVector(d.clone().sub(a), j / 6);
      const way = p.clone().sub(holo.eye);
      const far = way.length();
      const at = holo.over(new R(holo.eye.clone().sub(holo.stand), way.normalize()), false);
      if (at && at.add(holo.stand).distanceTo(holo.eye) < far) n++;
    }
    covered[s.id] = n;
  }
  holo.leave();
  return { covered, board: holo.board.visible, units: holo.table.unitCount, mine: !!mine };
});

export async function hung(page, r) {
  await pressUntil(page, 'b', () => !window.__vow.mine.view.external && window.__vow.holo === null, 20000);
  const ws = await layouts(page);
  const [A, B] = ws.map((l) => l.id);
  await page.keyboard.press('y');
  await until(page, () => window.__vow.holo && window.__vow.holo.table.show >= 1, 150000);
  let s = await page.evaluate(() => ({ put: window.__vow.screens.isSuspended, any: window.__vow.holo.hung.any, z: window.__vow.holo.want.z }));
  r.check(s.put && !s.any, 'into the hall: the screens are away, as before', J(s));

  // Down, by the key.
  await page.evaluate(() => {
    const { holo } = window.__vow;
    window.__way = [];
    const u = holo.hung.update.bind(holo.hung);
    holo.hung.update = (dt, list) => {
      u(dt, list);
      const p = list[0] && holo.hung.panel(list[0].id);
      if (p) window.__way.push([p.down, p.lit, Math.min(...holo.hung.corners(list[0].id).map((c) => c.y))]);
    };
  });
  await press(page, 'Shift+Q');
  await until(page, (id) => (window.__vow.holo.hung.panel(id)?.lit ?? 0) >= 1, 60000, A);
  s = await page.evaluate(() => {
    const { holo, screens } = window.__vow;
    delete holo.hung.update;
    const w = window.__way;
    return { put: screens.isSuspended, n: screens.shown.length, first: w[0], falls: w.every((x, i) => !i || x[2] <= w[i - 1][2] + 1e-6), dark: w.every((x) => x[0] > 0.72 || x[1] === 0), last: w[w.length - 1] };
  });
  r.check(!s.put && s.n === ws.length && s.first[2] > 3.5 && s.last[2] < 1.5 && s.falls && s.dark, '⇧Q: they are let down from the ceiling, dark, and come on as they settle', J(s));
  await settle(page);

  // Where they hang.
  let bad = await within(page);
  r.check(!bad.length, 'they hang inside the hall, and would be left as they are', J(bad));
  await lookAt(page, 0, -4);
  s = await before(page);
  r.check(s.units >= 6 && s.board && Object.values(s.covered).every((n) => n === 0), 'on a display (50°) neither the hologram nor the board stands before them', J(s));
  await page.evaluate(() => {
    const { camera } = window.__vow;
    window.__fov = camera.fov;
    camera.fov = 29;
    camera.updateProjectionMatrix();
  });
  await settle(page);
  s = await before(page);
  const wide = await page.evaluate((id) => {
    const { holo } = window.__vow;
    const [a, b, , d] = holo.hung.corners(id).map((p) => p.sub(holo.eye));
    return [a.angleTo(b), a.angleTo(d)].map((x) => (x * 180) / Math.PI);
  }, A);
  r.check(s.board && Object.values(s.covered).every((n) => n === 0) && wide[0] > 28 && wide[0] < 40 && wide[1] < 29, 'nor in the glasses (29°), where the first fills the width and has its whole height in view', J([s, wide]));

  // What they show, as it is on the computer: the test pattern's bars, 75 % of full.
  await lookAtScreen(page, A, 0.5, 0.8);
  const bars = [[0.5, 0], [1.5, 1], [2.5, 2], [3.5, 3], [4.5, 4], [5.5, 5], [6.5, 6]];
  const src = await page.evaluate((id) => {
    const c = window.__vow.screens.screens.find((x) => x.id === id).source.texture.image;
    const g = c.getContext('2d');
    return [0, 1, 2, 3, 4, 5, 6].map((i) => [...g.getImageData(Math.round(((i + 0.5) / 7) * c.width), Math.round(c.height * 0.15), 1, 1).data].slice(0, 3));
  }, A);
  const pts = [];
  for (const [u] of bars) pts.push(await onPage(page, A, u / 7, 0.85));
  let got = await colours(page, pts);
  r.check(got.every((c, i) => c.every((v, k) => Math.abs(v - src[i][k]) <= 2)), 'its colours are the computer’s own', J([src, got]));
  // The floor mirrors them and takes their light.
  await page.evaluate(() => {
    const { holo } = window.__vow;
    holo.want.set(-4.5, holo.want.y, 2.5); // (From here the way there is over the floor, not the well.)
    holo.walked = true;
  });
  await settle(page);
  s = await page.evaluate((id) => {
    const { holo, renderer, camera, screens } = window.__vow;
    const l = holo.room.uniforms;
    const one = screens.screens.find((x) => x.id === id);
    // The place on the floor where the eye sees the screen's colour bars mirrored.
    const [a, b, c, d] = holo.hung.corners(id);
    const m = a.lerp(b, 0.5).lerp(d.lerp(c, 0.5), 0.85);
    m.y = -m.y;
    const way = m.sub(holo.eye);
    const at = holo.eye.clone().addScaledVector(way, holo.eye.y / -way.y);
    camera.lookAt(at.clone().sub(holo.stand));
    camera.updateMatrixWorld();
    const gl = renderer.getContext();
    const px = new Uint8Array(4 * 40 * 20);
    const see = () => {
      renderer.setRenderTarget(null);
      renderer.setViewport(0, 0, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
      holo.render(camera);
      gl.readPixels(gl.drawingBufferWidth / 2 - 20, gl.drawingBufferHeight / 2 - 10, 40, 20, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let n = 0;
      for (let i = 0; i < px.length; i += 4) n += px[i] + px[i + 1] + px[i + 2];
      return n / (px.length / 4) / 3;
    };
    const withThem = see();
    const n = l.uScreens.value;
    l.uScreens.value = 0;
    const without = see();
    l.uScreens.value = n;
    return { n, at: at.toArray().map((x) => +x.toFixed(2)), withThem: +withThem.toFixed(1), without: +without.toFixed(1), label: one.source.label };
  }, A);
  await page.evaluate(() => {
    const { holo } = window.__vow;
    holo.walked = false;
    holo.settle();
  });
  await settle(page);
  r.check(s.n === ws.length && s.withThem > s.without + 1.5 && s.withThem < s.without + 90, 'the polished floor mirrors a screen, softly', J(s));

  await lookAtScreen(page, A, 0.5, 0.8);
  await page.evaluate(() => window.__vow.holo.setDay('day'));
  await frames(page, 6);
  pts.length = 0;
  for (const [u] of bars) pts.push(await onPage(page, A, u / 7, 0.85));
  got = await colours(page, pts);
  r.check(got.every((c, i) => c.every((v, k) => Math.abs(v - src[i][k]) <= 2)), 'by day too', J([src, got]));

  // Behind the hologram: hidden by it, and not to be pointed at there.
  const kept = await layouts(page);
  await page.evaluate((id) => {
    const { screens, camera } = window.__vow;
    camera.fov = window.__fov;
    camera.updateProjectionMatrix();
    const one = screens.screens.find((x) => x.id === id);
    Object.assign(one.layout, { yaw: 0, pitch: -4, distance: 7, width: 4, height: 2.25 });
    one.apply();
  }, A);
  await settle(page);
  await lookAt(page, 0, -14);
  s = await page.evaluate((id) => {
    const { holo, interaction, camera } = window.__vow;
    const V2 = interaction.ndc.constructor;
    const kind = (p) => {
      const q = p.clone().sub(holo.stand).project(camera);
      interaction.raycaster.setFromCamera(new V2(q.x, q.y), camera);
      const h = interaction.pick();
      return h ? `${h.kind} ${h.kind === 'screen' ? h.screen.id : ''}` : 'none';
    };
    const [a, b, c, d] = holo.hung.corners(id);
    const low = a.clone().lerp(b, 0.5).lerp(c.clone().lerp(d, 0.5), 0.08);
    const high = a.clone().lerp(b, 0.5).lerp(c.clone().lerp(d, 0.5), 0.9);
    const out = { low: kind(low), high: kind(high), id };
    holo.leave();
    return out;
  }, A);
  r.check(s.low === 'none' && s.high === `screen ${A}`, 'where the hologram stands before a screen the pointer is on the hologram, over it on the screen', J(s));
  const [lowAt, highAt] = [await onPage(page, A, 0.02, 0.8), await onPage(page, A, 0.5, 0.08)];
  got = await colours(page, [lowAt, highAt]);
  r.check(got[0].every((v) => Math.abs(v - 192) <= 3) && got[1][2] > got[1][0] + 20, 'and the picture shows it so', J(got));

  // Before the hologram: what is behind a screen is neither seen through it nor pointed at.
  await page.evaluate((id) => {
    const { screens } = window.__vow;
    const one = screens.screens.find((x) => x.id === id);
    Object.assign(one.layout, { yaw: 0, pitch: -20, distance: 1.4, width: 2.4, height: 1.35 });
    one.apply();
  }, A);
  await settle(page);
  s = await page.evaluate((id) => {
    const { holo } = window.__vow;
    const seen = holo.labels.tags.slice(0, holo.table.unitCount).filter((t) => t.sprite.visible);
    const hidden = holo.table.units.slice(0, holo.table.unitCount).length - seen.length;
    return { hidden, through: seen.filter((t) => holo.hung.hides(holo.eye, t.at)).length, id };
  }, A);
  r.check(s.hidden > 0 && s.through === 0, 'a tag behind a screen is not drawn through it', J(s));

  // Back to their own places: ⇧⌫ lays them out anew, in the hall only.
  await press(page, 'Shift+Backspace');
  await settle(page);
  bad = await within(page);
  r.check(same(await layouts(page), kept) && !bad.length, '⇧⌫: as they first hung there', J([kept, await layouts(page), bad]));

  // By the pointer, from where one stands (not the workspace's middle): dragged, the place taken hold of stays under it.
  await lookAtScreen(page, B);
  const from = await onPage(page, B, 0.5, 0.4);
  await page.mouse.move(from.x, from.y);
  await frames(page, 2);
  r.check(await page.evaluate((id) => window.__vow.screens.screens.find((x) => x.id === id).pill.visible && !window.__vow.screens.screens.find((x) => x.id !== id).pill.visible, B), 'pointed at, a screen says its name; the others don’t');
  await page.mouse.down();
  await page.mouse.move(from.x - 60, from.y - 4, { steps: 4 });
  await frames(page, 2);
  await page.mouse.up();
  await frames(page, 2);
  const to = await onPage(page, B, 0.5, 0.4);
  r.check(Math.abs(to.x - (from.x - 60)) < 9 && Math.abs(to.y - (from.y - 4)) < 9, 'dragged, it goes where the pointer goes', J([from, to]));
  await page.mouse.move(to.x, to.y);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, 4, { steps: 6 });
  await frames(page, 2);
  await page.mouse.up();
  await frames(page, 2);
  bad = await within(page);
  r.check(!bad.length, 'dragged to the ceiling, it stops there', J(bad));
  const was = (await layouts(page)).find((l) => l.id === B);
  await lookAtScreen(page, B);
  const on = await onPage(page, B);
  await page.mouse.move(on.x, on.y);
  await frames(page, 1);
  await page.mouse.wheel(0, 200);
  await frames(page, 2);
  let is = (await layouts(page)).find((l) => l.id === B);
  r.check(is.width < was.width * 0.9 && Math.abs(is.width / is.height - was.width / was.height) < 0.01, 'the wheel over it makes it smaller', J([was, is]));
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -900);
  await frames(page, 3);
  bad = await within(page);
  is = (await layouts(page)).find((l) => l.id === B);
  r.check(!bad.length && is.width > was.width, 'and larger only as far as the hall has room', J([is, bad]));

  const mineNow = await layouts(page);

  // Away, and the workspace: its own arrangement, as it was.
  await press(page, 'Shift+Q');
  await until(page, () => !window.__vow.holo.hung.any, 60000);
  s = await page.evaluate(() => ({ put: window.__vow.screens.isSuspended, up: window.__vow.holo.hung.up, z: window.__vow.holo.want.z, lit: window.__vow.holo.room.uniforms.uScreens.value }));
  r.check(s.put && !s.up && s.z < 0.5 && s.lit === 0, '⇧Q again: drawn up, put away; one stands at the table again', J(s));
  await press(page, 'Shift+Q');
  await settle(page);
  r.check(same(await layouts(page), mineNow), 'let down once more, they hang as they were left');
  await pressUntil(page, 'y', () => window.__vow.holo === null || !window.__vow.interaction.stage, 20000);
  await frames(page, 3);
  s = await page.evaluate(() => window.__vow.screens.screens.map((x) => x.content.visible && x.pill.visible && x.group.visible));
  r.check(same(await layouts(page), ws) && s.every(Boolean), 'in the workspace they are where they were, drawn there again', J([ws, await layouts(page), s]));

  await until(page, (w) => {
    const l = JSON.parse(localStorage.getItem('vow.layout') ?? '{}');
    return l.room?.some((x) => x.id === w.id && Math.abs(x.width - w.width) < 1e-6);
  }, 20000, mineNow.find((l) => l.id === B));

  // Opened again: both arrangements, and the hall with its screens down.
  await page.reload();
  await until(page, () => window.__vow && window.__vow.mine, 240000);
  await frames(page, 5);
  await pastSetup(page);
  await pressUntil(page, 'b', () => !window.__vow.mine.view.external && window.__vow.holo === null, 20000);
  await frames(page, 2);
  r.check(same(await layouts(page), ws), 'opened again: the workspace’s arrangement', J([ws, await layouts(page)]));
  await page.keyboard.press('y');
  await until(page, () => window.__vow.holo && window.__vow.holo.hung.any && window.__vow.holo.table.on, 150000);
  await settle(page);
  s = await page.evaluate(() => ({ put: window.__vow.screens.isSuspended, up: window.__vow.holo.hung.up }));
  r.check(!s.put && s.up && same(await layouts(page), mineNow), 'and the hall’s, the screens down as they were left', J([s, mineNow, await layouts(page)]));

  // The control center's tile does the same, clicked where it is.
  await lookAt(page, 20, 0);
  await page.keyboard.press('c');
  await until(page, () => window.__vow.controlCenter.open, 20000);
  await frames(page, 2);
  s = await page.evaluate(() => {
    const { controlCenter: cc, camera, renderer } = window.__vow;
    const b = cc.buttons.find((x) => x.action.kind === 'roomScreens');
    if (!b) return null;
    const { width, height } = cc.mesh.geometry.parameters;
    const c = cc.mesh.material.map.image;
    cc.mesh.updateMatrixWorld();
    const p = cc.mesh.localToWorld(camera.position.clone().set(((b.x + b.w / 2) / c.width - 0.5) * width, (0.5 - (b.y + b.h / 2) / c.height) * height, 0)).project(camera);
    const q = renderer.domElement.getBoundingClientRect();
    return { x: q.left + ((p.x + 1) / 2) * q.width, y: q.top + ((1 - p.y) / 2) * q.height, state: cc.state.roomScreens, cinema: cc.buttons.some((x) => x.action.kind === 'cinema') };
  });
  await page.mouse.click(s.x, s.y);
  await frames(page, 3);
  const said = await page.evaluate(() => ({ up: window.__vow.holo.hung.up, state: window.__vow.controlCenter.state.roomScreens, put: window.__vow.screens.isSuspended }));
  r.check(s.state && !s.cinema && !said.up && !said.state && said.put, 'the control center’s tile draws them up, and says so', J([s, said]));
  await page.keyboard.press('c');
  await until(page, () => !window.__vow.controlCenter.open, 20000);

  // Models the room fetched go away with it: none stand about in the hall over the mine, nor in the workspace.
  s = await page.evaluate(() => window.__vow.gallery.shown);
  await page.evaluate(() => window.__vow.holo.setContent('models'));
  await until(page, () => window.__vow.gallery.shown && window.__vow.gallery.items.length, 60000);
  await page.evaluate(() => window.__vow.holo.setContent('mine'));
  await frames(page, 3);
  const after = await page.evaluate(() => ({ shown: window.__vow.gallery.shown, seen: window.__vow.gallery.items.filter((m) => m.visible).length }));
  r.check(s === false && !after.shown && after.seen === 0, 'the models fetched for the table are put away with it', J([s, after]));

  // One's own, on the table when the hall is left: back in the workspace, where they were.
  await page.evaluate(() => window.__vow.gallery.setShown(true));
  const home = await page.evaluate(() => window.__vow.gallery.items.map((m) => ({ ...m.layout })));
  await page.evaluate(() => window.__vow.holo.setContent('models'));
  await until(page, () => window.__vow.gallery.items.every((m) => m.staged), 60000);
  await pressUntil(page, 'y', () => !window.__vow.interaction.stage, 20000);
  await frames(page, 3);
  s = await page.evaluate(() => window.__vow.gallery.items.map((m) => ({ layout: { ...m.layout }, staged: m.staged, there: m.visible && m.group.parent === window.__vow.screens.workspace })));
  r.check(home.length > 0 && s.every((m, i) => !m.staged && m.there && J(m.layout) === J(home[i])), 'the hall left with models on its table: they are in the workspace again', J([home, s]));
}
