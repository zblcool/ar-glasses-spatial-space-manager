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

/** How far the board's near edge is from the hologram's, as the eye sees it (degrees). */
const clear = (page) => page.evaluate(() => {
  const { holo } = window.__vow;
  const V3 = holo.eye.constructor;
  const to = (p) => p.sub(holo.eye);
  const yaw = (p) => Math.atan2(p.x, -p.z);
  const b = holo.board;
  b.mesh.updateMatrixWorld();
  const { width } = b.mesh.geometry.parameters;
  const left = yaw(to(b.mesh.localToWorld(new V3(-width / 2, 0, 0))));
  let disc = -9;
  for (let a = 0; a < 6.28; a += 0.05) disc = Math.max(disc, yaw(to(new V3(Math.sin(a) * 1.3, 0, Math.cos(a) * 1.3).applyMatrix4(holo.table.roomFromDisc))));
  return +(((left - disc) * 180) / Math.PI).toFixed(1);
});

/**
 * Look for places where one sees out through the building: from its corners and its middle, in every
 * direction, all that is solid drawn black and what lies behind it magenta. (The glass counts as solid.)
 */
const holes = (page) => page.evaluate(async () => {
  const T = await import('/@id/three');
  const { holo, renderer: gl } = window.__vow;
  const scene = holo.room.scene;
  const black = [new T.MeshBasicMaterial({ color: 0, side: T.FrontSide }), new T.MeshBasicMaterial({ color: 0, side: T.DoubleSide })];
  const was = [];
  const wasClear = gl.getClearColor(new T.Color()).clone();
  const wasAlpha = gl.getClearAlpha();
  scene.traverse((m) => {
    if (!m.isMesh) return;
    was.push([m, m.material, m.visible]);
    const outside = m.geometry.type === 'SphereGeometry';
    if (outside || (m.material.blending === T.AdditiveBlending && m.material.name !== 'glass')) m.visible = false;
    else m.material = black[m.material.side === T.DoubleSide ? 1 : 0];
  });
  const N = 480;
  const t = new T.WebGLRenderTarget(N, N, { minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const cam = new T.PerspectiveCamera(90, 1, 0.05, 200);
  const px = new Uint8Array(N * N * 4);
  const out = {};
  let pictures = 0;
  gl.setClearColor(0xff00ff, 1);
  for (const [x, z] of [[-6.2, -6.2], [6.2, -6.2], [-6.2, 2.7], [6.2, 3.8], [0, 0]]) {
    for (const d of [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0.001], [0, -1, 0.001]]) {
      cam.position.set(x, 1.65, z);
      cam.lookAt(x + d[0], 1.65 + d[1], z + d[2]);
      cam.updateMatrixWorld();
      gl.setRenderTarget(t);
      gl.clear();
      gl.render(scene, cam);
      gl.readRenderTargetPixels(t, 0, 0, N, N, px);
      pictures++;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] > 100) n++;
      if (n) out[`${x},${z} to ${d.map(Math.round)}`] = n;
    }
  }
  gl.setRenderTarget(null);
  gl.setClearColor(wasClear, wasAlpha);
  t.dispose();
  for (const [m, mat, v] of was) [m.material, m.visible] = [mat, v];
  return { pictures, out };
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

  // Dragged to the right, its near side goes to the right, with the pointer.
  const near = () => page.evaluate(() => {
    const { holo, camera } = window.__vow;
    const t = holo.table;
    const V = camera.position.clone();
    // A point of the mine's ground at the disc's near side (kept from the first call on).
    const p = (window.__near ??= V.clone().set(0, 0, 0.9).applyMatrix4(t.mineFromDisc));
    return t.toRoom(p.x, p.y, p.z, V).sub(holo.stand).project(camera).x;
  });
  const x0 = await near();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y, { steps: 3 });
  await frames(page, 2);
  await page.mouse.up();
  await frames(page, 3);
  const x1 = await near();
  r.check(x1 > x0 + 0.02, 'dragged to the right, its near side goes to the right', J({ x0, x1 }));

  // On the glasses (29 degrees): lifted and further off, all of it in the picture; no tag over a machine or another tag.
  await press(page, 'g');
  await press(page, 'g');
  const glasses = await page.evaluate(async () => {
    const { holo, camera } = window.__vow;
    const wait = (n) => new Promise((ok) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : ok()); f(); });
    const t = holo.table;
    const old = camera.fov;
    camera.fov = 29;
    camera.updateProjectionMatrix();
    window.__vow.mock.pitch = -9;
    await wait(2);
    const home = { stand: holo.want.z, tilt: t.pose.tilt, lift: t.pose.lift, on: holo.onGlasses };
    // (There at once, not in a second or two.)
    for (const k of ['tilt', 'lift', 'scale', 'x', 'z', 'yaw']) t.now[k] = t.want[k];
    holo.stand.copy(holo.want);
    holo.labels.moved.clear();
    await wait(3);
    camera.updateMatrixWorld();
    const V = camera.position.clone();
    let out = 0;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const [x, z] = [1.3 * Math.cos(a), 1.3 * Math.sin(a)];
      V.set(x, t.heightAt(x, z), z).applyMatrix4(t.roomFromDisc).sub(holo.stand).project(camera);
      if (Math.abs(V.x) > 1 || Math.abs(V.y) > 1) out++;
    }
    const L = holo.labels;
    const tags = L.tags.filter((g) => g.sprite.visible).map((g) => ({ id: g.id, x: g.x0 + (g.side * 0.44 * 0.029 * L.size * 352) / 96, y: g.y, h: g.tall }));
    const w = (0.029 * L.size * 352) / 96;
    let over = 0;
    for (const [i, g] of tags.entries()) {
      for (const o of tags.slice(i + 1)) if (Math.abs(o.x - g.x) < w * 0.9 && g.y < o.y + o.h * 0.9 && o.y < g.y + g.h * 0.9) over++;
      for (const m of L.spots) if (Math.abs(m.x - g.x) < w * 0.45 && m.y > g.y && m.y < g.y + g.h) over++;
    }
    return { ...home, out, over, tags: tags.length, old };
  });
  await until(page, () => window.__vow.holo.board.visible, 60000);
  const beside = await clear(page);
  r.check(glasses.on && glasses.stand > 0.5 && glasses.lift > 0.9 && glasses.out === 0, 'on the glasses it stands higher and further off, all of it in view', J(glasses));
  r.check(glasses.tags >= 6 && glasses.over === 0, 'no tag covers a machine or another tag', J(glasses));

  // A hand: pinch it and move (it turns), pull (closer), push (further), pinch a machine (stay with it), with the fingertip and with the head aiming.
  const byHand = await page.evaluate(async () => {
    const { holo, camera, interaction: it } = window.__vow;
    const wait = (n) => new Promise((ok) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : ok()); f(); });
    const t = holo.table;
    const V2 = it.ndc.constructor;
    const pose = () => ({ yaw: t.pose.yaw, tilt: t.pose.tilt, scale: t.pose.scale });
    const out = {};
    const aim = it.handAim;
    const spot = camera.position.clone().set(0.5, 0.1, 0.5).applyMatrix4(t.roomFromDisc).sub(holo.stand).project(camera);
    for (const how of ['finger', 'gaze']) {
      it.setHandAim(how);
      if (how === 'gaze') window.__vow.mock.pitch = -14;
      await wait(2);
      const c = how === 'finger' ? new V2(spot.x, spot.y) : new V2(0.3, 0.3);
      const at = (dx, dy, pinched, reach = 0) => {
        it.handInput(new V2(c.x + dx, c.y + dy), pinched, reach, pinched ? 1 : 0);
        it.gazeFrame(); // (every frame, with Hands on)
      };
      const p0 = pose();
      at(0, 0, false);
      at(0, 0, true);
      for (let i = 1; i <= 5; i++) at(i * 0.04, 0, true);
      const p1 = pose();
      at(0.2, 0, true, -0.14);
      const p2 = pose();
      at(0.2, 0, true, 0.14);
      const p3 = pose();
      at(0.2, 0, false, 0.14);
      out[how] = { turned: +(p1.yaw - p0.yaw).toFixed(3), pulled: +(p2.scale / p1.scale).toFixed(3), pushed: +(p3.scale / p2.scale).toFixed(3), followed: t.followed };
    }
    // A pinch a little beside a truck's tag still takes it.
    it.setHandAim('finger');
    window.__vow.mock.pitch = -9;
    holo.whole();
    for (const k of ['scale', 'x', 'z']) t.now[k] = t.want[k];
    holo.labels.moved.clear();
    await wait(4);
    camera.updateMatrixWorld();
    const L = holo.labels;
    // (Just outside the end of the tag that has the most room there.)
    const tags = L.tags.filter((g) => g.sprite.visible);
    const w = (0.029 * L.size * 352) / 96;
    let best = { room: -1 };
    for (const g of tags) {
      for (const side of [-1, 1]) {
        const [x, y] = [g.x + side * (w / 2 + 0.007), g.y + g.tall / 2];
        const away = [...L.spots.map((m) => Math.hypot(m.x - x, m.y - y)), ...tags.filter((o) => o !== g).map((o) => Math.hypot(Math.max(0, Math.abs(o.x - x) - w / 2), Math.max(0, Math.abs(o.y + o.tall / 2 - y) - o.tall / 2)))];
        const room = Math.min(...away);
        if (room > best.room) best = { room, x, y, id: g.id };
      }
    }
    const g = best;
    const p = camera.position.clone().set(Math.sin(g.x) * Math.cos(g.y), Math.sin(g.y), -Math.cos(g.x) * Math.cos(g.y)).add(holo.eye).sub(holo.stand).project(camera);
    const n = new V2(p.x, p.y);
    it.handInput(n, false, 0, 0);
    it.handInput(n, true, 0, 1);
    it.handInput(n, false, 0, 0);
    out.pinched = [g.id, t.followed, +g.room.toFixed(4)];
    it.handInput(n, false, 0, 0);
    const lit = holo.hot;
    it.handsOff();
    out.left = [lit, holo.hot];
    it.setHandAim(aim);
    return out;
  });
  // (A fifth of the half picture to the right: as far round at either aim; the near side to the right is yaw down.)
  const turns = [byHand.finger.turned, byHand.gaze.turned];
  r.check(turns.every((a) => a < -0.12 && a > -0.45) && !byHand.finger.followed && !byHand.gaze.followed, 'a pinch and a move turn it, by fingertip and by gaze', J(byHand));
  r.check([byHand.finger, byHand.gaze].every((h) => h.pulled < 0.8 && h.pushed > 1.5), 'pulled it comes closer, pushed it goes back', J(byHand));
  r.check(byHand.pinched[0] === byHand.pinched[1], 'a pinch just beside a tag takes that machine', J(byHand.pinched));
  r.check(byHand.left[0] !== null && byHand.left[1] === null, 'the hand gone, no machine stays marked', J(byHand.left));
  await page.evaluate((fov) => {
    const { camera } = window.__vow;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }, glasses.old);
  await press(page, 'g');
  await press(page, 'g');
  await lookAt(page, 0, -14);
  s = await page.evaluate(() => ({ stand: window.__vow.holo.want.z, tilt: window.__vow.holo.table.pose.tilt, lift: window.__vow.holo.table.pose.lift, f: window.__vow.holo.table.followed }));
  r.check(s.stand === 0 && s.tilt === 20 && s.lift === 0.72 && !s.f, 'on a monitor again, and G twice: as it first stood', J(s));
  await until(page, () => Math.abs(window.__vow.holo.stand.z) < 0.01 && Math.abs(window.__vow.holo.table.now.lift - 0.72) < 0.01, 30000);

  // The board stands clear of the hologram and its tags, at either view.
  await until(page, () => window.__vow.holo.board.visible && window.__vow.holo.board.ops, 60000);
  const gaps = { monitor: await clear(page), glasses: beside };
  r.check(gaps.monitor > 0 && gaps.glasses > 1.5, 'the board stands beside the hologram, not over it', J(gaps));

  // A machine's line there takes one to it, and its road is laid over the ground as far as where it is going.
  const line = await page.evaluate(async () => {
    const { holo, camera, mock } = window.__vow;
    const V3 = camera.position.constructor;
    const b = holo.board;
    const id = b.ops.trucks.find((t) => t.state === 'hauling' || t.state === 'returning').id;
    // (Aim at the middle of that machine's line.)
    b.mesh.updateMatrixWorld();
    const { width, height } = b.mesh.geometry.parameters;
    const H = b.canvas[0].height;
    const y = 424 + (b.rows.indexOf(id) + 0.5) * 50;
    const p = b.mesh.localToWorld(new V3(-width * 0.2, (0.5 - y / H) * height, 0)).sub(holo.stand);
    const d = p.clone().sub(camera.position).normalize();
    mock.yaw = (Math.atan2(-d.x, -d.z) * 180) / Math.PI;
    mock.pitch = (Math.asin(d.y) * 180) / Math.PI;
    return { id, at: p.toArray() };
  });
  await frames(page, 3);
  const spot = await page.evaluate((at) => {
    const { camera, renderer } = window.__vow;
    const p = camera.position.clone().fromArray(at).project(camera);
    const q = renderer.domElement.getBoundingClientRect();
    return { x: q.left + ((p.x + 1) / 2) * q.width, y: q.top + ((1 - p.y) / 2) * q.height };
  }, line.at);
  await page.mouse.move(spot.x, spot.y);
  await frames(page, 2);
  const pointed = await page.evaluate(() => window.__vow.holo.hot);
  await page.mouse.click(spot.x, spot.y);
  await frames(page, 4);
  s = await page.evaluate(() => {
    const { holo, mine } = window.__vow;
    const id = holo.table.followed;
    const u = id && holo.table.unit(id);
    const pts = new Float32Array(420 * 3);
    const n = id ? mine.way(id, pts) : 0;
    let long = 0;
    for (let i = 1; i < n; i++) long += Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 2] - pts[i * 3 - 1]);
    const exc = holo.table.unit('excavator');
    const end = [pts[n * 3 - 3], pts[n * 3 - 1]];
    const trip = id && mine.trip(id);
    return { id, load: u && u.load, trip, n, shown: holo.route.count, long: Math.round(long), from: u && +Math.hypot(pts[0] - u.x, pts[2] - u.z).toFixed(1), toExc: exc && Math.round(Math.hypot(end[0] - exc.x, end[1] - exc.z)) };
  });
  r.check(pointed === line.id && s.id === line.id, 'the board: pointed at, a machine’s line is lit; pressed, the hologram goes to it', J([line, pointed, s.id]));
  r.check(s.n > 2 && s.shown > 2 && s.from < 14 && Math.abs(s.long - s.trip.left) < 0.12 * s.trip.left + 12, 'its road begins at the machine and is as long as it says', J(s));
  r.check(s.load > 0.99 ? s.trip.to === 'crusher' && s.toExc > 100 : s.trip.to === 'excavator' && s.toExc < 40, 'empty to the excavator, loaded out of the pit', J(s));

  // Its numbers are the simulation's: a quarter of an hour of it, counted here as well.
  s = await page.evaluate(() => {
    const { mine } = window.__vow;
    const T = mine.traffic;
    const o0 = mine.ops();
    const away = T.trucks.map((t) => t.state === 'away');
    let [out, most, wrong, worst] = [0, 0, 0, ''];
    const step = 0.05;
    for (let i = 0; i < 900 / step; i++) {
      T.update(step, mine.machineBoxes());
      T.trucks.forEach((t, k) => {
        const a = t.state === 'away';
        if (a && !away[k]) out++;
        away[k] = a;
      });
      if (i % 20) continue;
      const o = mine.ops();
      most = Math.max(most, o.queue);
      // In line: empty, before the loading point, standing or creeping up, another truck close in front of it.
      for (const [k, t] of T.trucks.entries()) {
        const c = o.trucks[k];
        const ahead = Math.min(...T.trucks.filter((x) => x !== t && x.state !== 'away' && x.s > t.s).map((x) => x.s - t.s));
        const bad = (c.state === 'waiting' && (t.load > 0.99 || t.s > T.loadS || t.v > 4 || ahead > 40)) || (c.state === 'loading') !== (t.state === 'loading') || (c.state === 'away') !== (t.state === 'away') || (c.state === 'hauling') !== (t.state === 'drive' && t.load > 0.99);
        if (bad) {
          wrong++;
          worst ||= JSON.stringify([c, { s: t.s, v: t.v, load: t.load, state: t.state }, ahead]);
        }
      }
    }
    const o = mine.ops();
    return { counted: out, out: o.out - o0.out, tonnes: o.tonnes - o0.tonnes, time: Math.round(o.time - o0.time), busy: +o.busy.toFixed(2), most, wrong, worst, trucks: o.trucks.length };
  });
  r.check(s.out >= 3 && s.out === s.counted && s.tonnes === s.out * 200 && s.time === 900 && s.trucks === 6, 'loads and tonnes on the board are those that left the pit', J(s));
  r.check(s.wrong === 0 && s.busy > 0 && s.busy < 1, 'each truck there is doing what it does in the pit', J(s));
  await press(page, 't');
  await until(page, () => !window.__vow.holo.board.visible, 30000);
  await press(page, 't');
  await until(page, () => window.__vow.holo.board.visible, 30000);
  r.check(true, 'T puts the board away and back', '');

  // Seen from far out, what is under the disc is still the pit's own ground.
  s = await page.evaluate(() => {
    const t = window.__vow.holo.table;
    t.follow('truck-1');
    if (!t.followed) t.follow('excavator');
    t.zoom(100);
    return t.followed;
  });
  await frames(page, 3);
  s = await page.evaluate(() => {
    const t = window.__vow.holo.table;
    const u = t.unit(t.followed);
    return { id: t.followed, scale: t.want.scale, reach: Math.round(Math.hypot(t.want.x / 1.35, t.want.z + 172)), off: +(Math.hypot(u.x - t.want.x, u.z - t.want.z) / t.want.scale).toFixed(2) };
  });
  r.check(!!s.id && s.off < 1.3 && (s.reach + 1.3 * s.scale < 460 || s.off > 0.6), 'followed from far out: the pit’s ground under it, the machine on it', J(s));
  await lookAt(page, 0, -14);
  await press(page, 'g');
  await until(page, () => window.__vow.holo.table.isWhole && Math.abs(window.__vow.holo.table.now.scale - 262) < 4, 60000);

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

  // What stands about the hall is walked round, not through.
  await page.evaluate(() => window.__vow.holo.want.set(4.74, window.__vow.holo.want.y, 2.4));
  await frames(page, 40);
  await holdUntil(page, 'w', () => window.__vow.holo.stand.z < 1.15, 20000);
  await page.keyboard.down('w');
  await frames(page, 25);
  await page.keyboard.up('w');
  s = await page.evaluate(async () => {
    const { STANDING } = await import('/src/scene/room/HoloRoom.ts');
    const { x, z } = window.__vow.holo.stand;
    return { x, z, near: Math.min(...STANDING.map(([a, b, rx, rz]) => Math.hypot((x - a) / rx, (z - b) / rz))) };
  });
  r.check(s.near > 0.97, 'the armchair is walked round, not through', J(s));

  // The fire: its light on the stone before it comes and goes with the flames, warm.
  await page.evaluate(() => window.__vow.holo.want.set(5.9, window.__vow.holo.want.y, 1.9));
  await lookAt(page, -62, -28);
  await frames(page, 40);
  const fire = await page.evaluate(async () => {
    const { holo } = window.__vow;
    const u = holo.room.uniforms;
    const seen = [];
    for (let i = 0; i < 40; i++) {
      await new Promise((ok) => requestAnimationFrame(ok));
      seen.push(u.uFlicker.value.x);
    }
    const c = u.uMixFire.value;
    return { low: Math.min(...seen), high: Math.max(...seen), warm: c.x / c.z };
  });
  const lit = async (k) => {
    await page.evaluate((v) => {
      const { room } = window.__vow.holo;
      room.mixWas ??= room.mix;
      room.mix = function () {
        this.mixWas();
        this.uniforms.uFlicker.value.setScalar(v);
      };
      room.update(0);
    }, k);
    return look(page, [0.3, 0.1, 0.7, 0.4]);
  };
  const [dim, high] = [await lit(0.5), await lit(1.5)];
  await page.evaluate(() => {
    const { room } = window.__vow.holo;
    delete room.mix;
    delete room.mixWas;
  });
  r.check(fire.high - fire.low > 0.02 && fire.low > 0.4 && fire.high < 1.6 && fire.warm > 5, 'the fire burns up and down', J(fire));
  r.check(high.r > dim.r + 2 && high.r - dim.r > high.b - dim.b && !high.err, 'and the stone before it with it', J([dim, high]));

  // The plants have the light of where they stand.
  s = await page.evaluate(() => {
    const { plants } = window.__vow.holo.room;
    const at = (n) => plants.get(n)?.now.value[0].toArray().map((v) => +v.toFixed(4));
    return { names: [...plants.keys()], in: at('spray'), out: at('bedL-grass') };
  });
  r.check(s.names.length >= 8 && s.in[0] > s.in[2] && s.out[2] > s.out[0] * 0.8 && s.in[0] > s.out[0] * 3, 'the plants: warm lamplight in the hall, the dusk on the terrace', J(s));

  // No gaps in the building, and nothing over the table that shouldn't be.
  s = await page.evaluate(async () => {
    const T = await import('/@id/three');
    const { TABLE } = await import('/src/scene/room/HoloRoom.ts');
    const solid = [];
    window.__vow.holo.room.scene.traverse((m) => m.isMesh && m.material.blending !== T.AdditiveBlending && m.geometry.type !== 'SphereGeometry' && solid.push(m));
    const down = (x, z) => +(new T.Raycaster(new T.Vector3(x, 1.65, z), new T.Vector3(0, -1, 0)).intersectObjects(solid, false)[0]?.point.y ?? -99).toFixed(2);
    return { top: TABLE.y, table: down(TABLE.x + 0.3, TABLE.z), well: down(TABLE.x + 1.9, TABLE.z), floor: down(0, 2) };
  });
  r.check(Math.abs(s.table - s.top) < 0.03 && s.well < -0.3 && Math.abs(s.floor) < 0.01, 'the well is open, the table stands in it', J(s));
  s = await holes(page);
  r.check(s.pictures === 30 && Object.keys(s.out).length === 0, 'from every corner, no gap in the walls, the floor or the roof', J(s));
  await lookAt(page, 0, 2);
  await page.evaluate(() => window.__vow.holo.want.set(0, window.__vow.holo.want.y, 0));
  await frames(page, 40);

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
