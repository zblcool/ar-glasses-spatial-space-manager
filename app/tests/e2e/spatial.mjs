// The curved display (scene/spatial): one screen bent round the viewer by a lake, with visionOS-like
// controls. Its shape in numbers, every control with a real mouse, the keys, leaving it again, and a
// computer's virtual display remade at each shape (a fake Electron bridge: no macOS needed).
import { frames, pastSetup, press, until } from './lib.mjs';

const J = (x) => JSON.stringify(x).slice(0, 700);
const W = 960;
const H = 600;

const OFF = { skybox: 'panorama', smoothing: 0, autoEnter: true, seenVersion: '99' };

async function open(browser, url, r, { prefs = OFF, init } = {}) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => r.check(false, `no page error (${e.message.slice(0, 200)})`));
  page.on('console', (m) => m.type() === 'error' && r.check(false, `no console error (${m.text().slice(0, 200)})`));
  await page.addInitScript((p) => {
    if (!localStorage.getItem('vow.prefs')) localStorage.setItem('vow.prefs', JSON.stringify(p));
    window.__toasts = [];
  }, prefs);
  if (init) await page.addInitScript(init);
  await page.goto(url);
  await ready(page);
  return page;
}

async function ready(page) {
  await page.waitForFunction(() => window.__vow?.spatial, null, { timeout: 120000 });
  await frames(page, 3);
  await pastSetup(page);
  await frames(page, 2);
}

/** The scene, short. */
const state = (page) =>
  page.evaluate(() => {
    const v = window.__vow;
    const s = v.spatial.display;
    const p = v.spatial.prefs;
    return {
      on: v.spatial.on,
      mode: p.mode,
      light: p.light,
      immersion: +p.immersion.toFixed(3),
      size: +p.size.toFixed(4),
      distance: +p.distance.toFixed(4),
      yaw: +p.yaw.toFixed(3),
      pitch: +p.pitch.toFixed(3),
      menu: !!s?.curved?.chrome.isMenuOpen,
      aspect: s ? +(s.layout.width / s.layout.height).toFixed(4) : 0,
      id: s?.id ?? null,
      shown: v.screens.shown.map((x) => x.id),
      env: v.spatial.environment.visible,
      cinemaToast: document.querySelector('.toast')?.textContent ?? '',
    };
  });

/** Where a control, or a point of the display (u, v from the lower left), is on the page. */
const at = (page, what, uv = [0.5, 0.5]) =>
  page.evaluate(
    ([what, u, v]) => {
      const w = window.__vow;
      const s = w.spatial.display;
      const c = s.curved.chrome;
      const V = s.group.position.constructor;
      w.camera.updateMatrixWorld();
      s.group.updateWorldMatrix(true, true);
      let p;
      if (what === 'display') {
        const { width, height } = s.layout;
        const a = ((u - 0.5) * width) / s.radius;
        p = s.group.localToWorld(new V(s.radius * Math.sin(a), (v - 0.5) * height, s.radius * (1 - Math.cos(a))));
      } else {
        const m = what === 'left' ? c.handles[0] : what === 'right' ? c.handles[1] : c[what];
        p = m.localToWorld(new V(u - 0.5, v - 0.5, 0));
      }
      p.project(w.camera);
      const b = w.renderer.domElement.getBoundingClientRect();
      return { x: b.left + ((p.x + 1) / 2) * b.width, y: b.top + ((1 - p.y) / 2) * b.height };
    },
    [what, ...uv],
  );

const moveTo = async (page, p, n = 2) => {
  await page.mouse.move(p.x, p.y);
  await frames(page, n);
};
const click = async (page, p) => {
  await moveTo(page, p);
  await page.mouse.down();
  await frames(page, 1);
  await page.mouse.up();
  await frames(page, 2);
};
const drag = async (page, a, b) => {
  await moveTo(page, a);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / 4, a.y + ((b.y - a.y) * i) / 4);
    await frames(page, 1);
  }
  await page.mouse.up();
  await frames(page, 2);
};
/** The shape has finished unrolling. */
const settled = (page, aspect) =>
  page
    .waitForFunction((a) => Math.abs(window.__vow.spatial.aspect - a) < 1e-6 && !window.__vow.spatial.tween, aspect, { timeout: 20000 })
    .then(() => true, () => false);
/** It has appeared, controls and all. */
const arrived = (page) => page.waitForFunction(() => window.__vow.spatial.display && !window.__vow.spatial.arrival, null, { timeout: 30000 }).then(() => true, () => false);
/** What the display looks like at every frame from now until `done`: its width, blur, size and controls. */
const film = (page) =>
  page.evaluate(() => {
    const v = window.__vow;
    window.__film = [];
    window.__filming = true;
    const shot = () => {
      const c = v.spatial.display?.curved;
      if (c) {
        const u = c.material.userData;
        window.__film.push({ a: +v.spatial.aspect.toFixed(4), blur: +u.blur.value.toFixed(4), fresh: +u.fresh.value.toFixed(2), grown: +c.grown.toFixed(3), solid: +c.material.opacity.toFixed(3), controls: c.chrome.targets.length, waiting: c.chrome.connecting });
      }
      if (window.__filming) requestAnimationFrame(shot);
    };
    shot();
  });
const cut = (page) => page.evaluate(() => ((window.__filming = false), window.__film));
/** The menu's three rows, from the top. */
const ROW = { standard: [0.5, 0.82], wide: [0.5, 0.5], ultrawide: [0.5, 0.18] };
const look = (page, yaw, pitch = 0) => page.evaluate(([y, p]) => Object.assign(window.__vow.mock, { yaw: y, pitch: p }), [yaw, pitch]).then(() => frames(page, 3));

/** The brightness of the page at a point (0..255), from a screenshot. */
async function brightness(page, x, y) {
  const png = (await page.screenshot({ clip: { x: x - 4, y: y - 4, width: 8, height: 8 } })).toString('base64');
  return page.evaluate(async (b64) => {
    const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(8, 8).getContext('2d');
    g.drawImage(i, 0, 0);
    const d = g.getImageData(0, 0, 8, 8).data;
    let s = 0;
    for (let k = 0; k < d.length; k += 4) s += (d[k] + d[k + 1] + d[k + 2]) / 3;
    return s / 64;
  }, png);
}

export async function spatial(browser, url, r) {
  await inBrowser(browser, url, r);
  await withComputer(browser, url, r);
}

async function inBrowser(browser, url, r) {
  r.section('the curved display, in a browser');
  const page = await open(browser, url, r);
  const before = await page.evaluate(() => window.__vow.screens.screens.map((s) => ({ ...s.layout })));
  await film(page);
  await press(page, 'w');
  await until(page, () => window.__vow.spatial.environment.ready, 60000);
  const there = await arrived(page);
  const coming = await cut(page);
  let s = await state(page);
  r.check(s.on && s.mode === 'ultrawide' && s.shown.length === 1 && before.length === 2 && s.env, 'W: one screen, curved, the other put away, the lake round it', J(s));

  const first = coming[0];
  const last = coming.at(-1);
  const growing = coming.every((f, i) => !i || f.grown >= coming[i - 1].grown);
  r.check(there && first.grown < 0.6 && first.solid < 0.6 && !first.controls && growing && last.grown === 1 && last.solid === 1 && last.controls > 0, 'it appears small and faint, grows to its size, then its controls come', J({ n: coming.length, first, last }));

  const shape = await page.evaluate(() => {
    const s = window.__vow.spatial.display;
    const V = s.group.position.constructor;
    s.group.updateWorldMatrix(true, true);
    const pos = s.content.geometry.attributes.position;
    const h = s.layout.height;
    const axis = new V(0, 0, 2.76 * h); // in its own axes, in front of its middle
    const d = [];
    let arc = 0;
    let last = null;
    for (let i = 0; i < pos.count; i += 2) {
      const p = new V().fromBufferAttribute(pos, i);
      d.push(Math.hypot(p.x - axis.x, p.z - axis.z) / h);
      if (last) arc += p.distanceTo(last);
      last = p;
    }
    const mid = s.group.getWorldPosition(new V());
    return { min: Math.min(...d), max: Math.max(...d), arc: arc / h, deg: ((arc / h / 2.76) * 180) / Math.PI, away: mid.length(), want: s.layout.distance, facets: pos.count / 2 - 1 };
  });
  r.check(Math.abs(shape.min - 2.76) < 1e-4 && Math.abs(shape.max - 2.76) < 1e-4 && Math.abs(shape.deg - 73.8) < 0.1 && Math.abs(shape.away - shape.want) < 1e-6, "a piece of a cylinder, 74° of it, its radius 2.76 heights as in Apple's film", J(shape));
  r.check(Math.abs(shape.arc - 32 / 9) < 0.002 && shape.facets >= 73, '32:9 along the curve, in facets of a degree', J(shape));

  // ---- the controls, by mouse ----
  const open0 = await page.evaluate(() => window.__vow.spatial.display.curved.chrome.open);
  await moveTo(page, await at(page, 'close'));
  const opened = await page.waitForFunction(() => window.__vow.spatial.display.curved.chrome.open > 0.9, null, { timeout: 15000 }).then(() => true, () => false);
  await moveTo(page, await at(page, 'display'));
  const shut = await page.waitForFunction(() => window.__vow.spatial.display.curved.chrome.open < 0.1, null, { timeout: 15000 }).then(() => true, () => false);
  r.check(open0 === 0 && opened && shut, 'the dot beside the bar opens into ✕ when pointed at, and closes again', J({ open0, opened, shut }));

  await click(page, await at(page, 'menu'));
  s = await state(page);
  const menuOpen = s.menu;
  await page.waitForFunction(() => window.__vow.spatial.display.curved.chrome.menuT === 1, null, { timeout: 15000 }).catch(() => {});
  await click(page, await at(page, 'display', [0.5, 0.05]));
  s = await state(page);
  r.check(menuOpen && !s.menu && s.on, 'the name above it opens the shape menu; a click elsewhere puts it away', J(s));

  const sizeBefore = s.size;
  await click(page, await at(page, 'menu'));
  await page.waitForFunction(() => window.__vow.spatial.display.curved.chrome.menuT === 1, null, { timeout: 15000 }).catch(() => {});
  const lit = await page.evaluate(() => window.__vow.spatial.display.curved.chrome.menu.material.uniforms.uPlate.value);
  await moveTo(page, await at(page, 'shapes', ROW.wide));
  const pointed = await page.evaluate(() => window.__vow.spatial.display.curved.chrome.hoverMode);
  r.check(lit === 1 && pointed === 'wide', 'open, the name is a white plate; the row pointed at lights up', J({ lit, pointed }));
  await film(page);
  await click(page, await at(page, 'shapes', ROW.standard));
  const std = await settled(page, 16 / 9);
  const change = await cut(page);
  s = await state(page);
  r.check(std && s.mode === 'standard' && Math.abs(s.aspect - 16 / 9) < 0.001 && !s.menu && s.size === sizeBefore, 'Standard in the menu: rolls up to 16:9, as high as before', J(s));

  const mid = change.filter((f) => f.a < 3.5 && f.a > 1.79);
  const soft = Math.max(...change.map((f) => f.blur));
  const cleared = change.at(-1);
  r.check(soft > 0.08 && mid.every((f) => f.blur > 0.03 && !f.controls) && cleared.blur === 0 && cleared.fresh === 1 && cleared.controls > 0, 'on the way its picture blurs, the width changes behind the blur, then the new one clears and the controls come back', J({ soft, mid: mid.slice(0, 3), cleared }));
  await click(page, await at(page, 'menu'));
  const again = (await state(page)).menu;
  await click(page, await at(page, 'menu'));
  r.check(again && !(await state(page)).menu, 'the name shuts the menu again too');

  // Resize: the corner follows the pointer, the shape stays.
  const corner = await at(page, 'display', [1, 0]);
  await drag(page, corner, { x: corner.x - 60, y: corner.y - 40 });
  const now = await at(page, 'display', [1, 0]);
  const small = await state(page);
  r.check(small.size < s.size && Math.abs(small.aspect - 16 / 9) < 0.001 && Math.min(Math.abs(now.x - corner.x + 60), Math.abs(now.y - corner.y + 40)) < 12, 'a lower corner resizes it, keeping its shape, and follows the pointer', J({ corner, now, small }));

  // Move by the bar: turns round you at the same distance and size.
  const bar = await at(page, 'bar');
  await drag(page, bar, { x: bar.x + 90, y: bar.y - 30 });
  const barNow = await at(page, 'bar');
  const moved = await state(page);
  r.check(moved.yaw < -1 && moved.pitch > 1 && moved.size === small.size && moved.distance === small.distance && Math.hypot(barNow.x - bar.x - 90, barNow.y - bar.y + 30) < 14, 'the bar moves it round you, under the pointer', J({ bar, barNow, moved }));

  // Pushed away it keeps its size to the eye.
  const px = async () => {
    const a = await at(page, 'display', [0.5, 0]);
    const b = await at(page, 'display', [0.5, 1]);
    return a.y - b.y;
  };
  const h0 = await px();
  await page.evaluate(() => {
    const v = window.__vow;
    v.spatial.display.layout.distance *= 2;
    v.screens.changed();
  });
  await frames(page, 2);
  const far = await state(page);
  const h1 = await px();
  r.check(Math.abs(far.distance - moved.distance * 2) < 0.01 && Math.abs(h1 / h0 - 1) < 0.02, 'pushed twice as far away it is twice as large: the same to the eye', J({ h0, h1, far }));

  await press(page, 'Shift+Backspace');
  s = await state(page);
  r.check(s.on && s.yaw === 0 && s.pitch === 0 && s.distance === 1.75 && s.size === 0.6, '⇧⌫: back in front, at its usual size', J(s));

  // ---- the environment ----
  await press(page, 'l');
  const day = await page.waitForFunction(() => window.__vow.spatial.environment.light === 'day', null, { timeout: 60000 }).then(() => true, () => false);
  s = await state(page);
  r.check(day && s.light === 'day', 'L: day', J(s));
  await page.waitForFunction(() => window.__vow.spatial.environment.uniforms.uMix.value === 1, null, { timeout: 15000 }).catch(() => {});
  await look(page, 150);
  await page.evaluate(() => { window.__vow.spatial.environment.uniforms.uAlpha.value = 1; });
  const full = await brightness(page, W / 2, 60);
  await page.mouse.move(W / 2, 60);
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 300);
  s = await state(page);
  await page.waitForFunction(() => window.__vow.spatial.environment.uniforms.uImmersion.value < 0.01, null, { timeout: 15000 }).catch(() => {});
  await frames(page, 2);
  const none = await brightness(page, W / 2, 60);
  r.check(s.immersion === 0 && full > 25 && none < 3, 'the wheel on the scenery turns the immersion down: behind you it gives way to the room (black)', J({ full, none, s }));
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -300);
  await look(page, 0);
  s = await state(page);
  r.check(s.immersion === 1, '… and up again', J(s));

  // ---- keys that would undo its shape, and leaving ----
  await press(page, 'Shift+W');
  const wide = await settled(page, 3360 / 1440);
  s = await state(page);
  r.check(wide && s.mode === 'wide', '⇧W: the next shape, 21:9', J(s));
  await press(page, 't');
  s = await state(page);
  r.check(s.on && Math.abs(s.aspect - 3360 / 1440) < 0.001 && s.distance === 1.75, 'T (cinema) leaves it alone', J(s));
  await page.reload();
  await ready(page);
  s = await state(page);
  r.check(s.on && s.mode === 'wide' && s.light === 'day', 'still there after a restart', J(s));
  await until(page, () => window.__vow.spatial.environment.ready, 60000);
  await arrived(page);

  await moveTo(page, await at(page, 'close'));
  await click(page, await at(page, 'close'));
  s = await state(page);
  const after = await page.evaluate(() => window.__vow.screens.screens.map((s) => ({ l: { ...s.layout }, curved: !!s.curved, map: s.content.material.map.repeat.toArray(), visible: s.group.visible })));
  const same = after.every((a, i) => !a.curved && a.visible && a.map.join() === '1,1' && ['yaw', 'pitch', 'distance', 'width', 'height'].every((k) => Math.abs(a.l[k] - before[i][k]) < 1e-6));
  r.check(!s.on && s.shown.length === 2 && same, '✕ closes it: both screens flat again, where they were', J({ s, after, before }));
  const gone = await page.waitForFunction(() => !window.__vow.spatial.environment.visible, null, { timeout: 20000 }).then(() => true, () => false);
  r.check(gone, 'the lake fades out');
  await page.close();
}

/** The Electron side, faked: a computer whose virtual displays really are remade when asked to be. */
function fakeComputer() {
  const listeners = [];
  const calls = [];
  const usual = [1, 2].map((i) => ({ id: 100 + i, key: `vd${i}`, name: `VOW Virtual ${i}`, kind: 'virtual', width: 1920, height: 1080, sourceId: `screen:${i}:0`, isMain: i === 1 }));
  const st = (status, displays) => ({ status, displays, permission: 'granted', accessibility: true, immersive: false });
  let now = st('ready', usual);
  let made = 0;
  const known = {
    getConfig: async () => ({ mock: true, dof: 3, fovGlasses: 29, fovDesktop: 50 }),
    getStatus: async () => ({ state: 'mock', mode: 'mock', detail: '', restarts: 0 }),
    getDisplays: async () => now,
    onDisplays: (cb) => (listeners.push(cb), () => {}),
    getSetup: async () => ({ platform: 'darwin', screen: 'granted', accessibility: true, glassesConnected: false, immersive: false }),
    getAppInfo: async () => ({ version: '0', platform: 'darwin', dataDir: null, logsDir: null, packaged: false }),
    loadPrefs: async () => JSON.parse(localStorage.getItem('vow.prefs') ?? 'null'),
    savePrefs: async (p) => localStorage.setItem('vow.prefs', JSON.stringify(p)),
    modelLibrary: async () => [],
    storeGet: (k) => localStorage.getItem(k),
    storeSet: (k, v) => localStorage.setItem(k, v),
    logError: (m) => console.error(m),
    setVirtualMode: (m) => {
      calls.push(m);
      now = st('starting', []);
      listeners.forEach((cb) => cb(now));
      setTimeout(() => {
        const n = ++made;
        // The way it is on a Mac: a new display, so a new id and capture source, under the same name.
        const cap = window.__refuse && m && m.width > 3000 ? { width: 1280, height: 720 } : m; // too large for it: 16:9 instead
        now = st('ready', cap ? [{ ...usual[0], id: 200 + n, width: cap.width, height: cap.height, sourceId: `screen:${200 + n}:0` }] : usual);
        listeners.forEach((cb) => cb(now));
      }, 150);
    },
  };
  window.__calls = calls;
  window.vow = new Proxy(known, { get: (t, k) => t[k] ?? (/^on[A-Z]/.test(String(k)) ? () => () => {} : async () => null) });
  window.__sizes = [];
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      getUserMedia: async (c) => {
        const { maxWidth, maxHeight } = c.video.mandatory;
        window.__sizes.push([maxWidth, maxHeight]);
        const v = document.createElement('canvas');
        v.width = maxWidth / 4;
        v.height = maxHeight / 4;
        const g = v.getContext('2d');
        const paint = () => {
          g.fillStyle = '#2b6';
          g.fillRect(0, 0, v.width, v.height);
        };
        paint();
        setInterval(paint, 200);
        return v.captureStream(10);
      },
      enumerateDevices: async () => [],
      addEventListener() {},
    },
  });
}

async function withComputer(browser, url, r) {
  r.section("the curved display, with a computer's virtual display");
  const page = await open(browser, url, r, { init: fakeComputer });
  const calls = () => page.evaluate(() => window.__calls);
  let s = await state(page);
  r.check(!s.on && s.shown.join() === 'vd1,vd2', 'two flat virtual displays to begin with', J(s));
  await film(page);
  await press(page, 'w');
  await until(page, () => window.__vow.spatial.display?.source.live && window.__vow.spatial.display.source.pixelWidth === 5120, 30000);
  await arrived(page);
  const coming = await cut(page);
  const waits = coming.filter((f) => f.waiting);
  r.check(waits.length > 0 && waits.every((f) => f.solid === 0 && !f.controls) && coming.at(-1).grown === 1 && coming.at(-1).solid === 1, '"Connecting…" until the computer\'s picture is there; only then does the display appear', J({ waits: waits.length, last: coming.at(-1) }));
  s = await state(page);
  let c = await calls();
  r.check(c.length === 1 && c[0].width === 5120 && c[0].height === 1440 && c[0].count === 1 && s.id === 'vd1' && s.shown.join() === 'vd1' && Math.abs(s.aspect - 32 / 9) < 0.001, 'W: the computer makes one 5120 × 1440 display, and that is what is curved', J({ s, c }));
  const uncropped = await page.evaluate(() => {
    const d = window.__vow.spatial.display;
    return { standIn: !!d.standIn, repeat: d.content.material.map.repeat.toArray(), live: d.source.live };
  });
  r.check(!uncropped.standIn && uncropped.live && uncropped.repeat.every((x) => Math.abs(x - 1) < 1e-3), "its own picture, all of it, not the preview's stand-in", J(uncropped));

  await film(page);
  await press(page, 'Shift+W');
  await until(page, () => window.__vow.spatial.display?.source.pixelWidth === 2560, 30000);
  const std = await settled(page, 16 / 9);
  const change = await cut(page);
  c = await calls();
  r.check(std && c.length === 2 && c[1].width === 2560, '⇧W: remade at 2560 × 1440 while the display rolls up', J(c));
  // Its own "Connecting…" card must not show through meanwhile: what is seen before the new picture is the old one, blurred.
  const hidden = change.filter((f) => f.fresh < 1);
  r.check(hidden.length > 0 && hidden.slice(3).every((f) => f.blur > 0) && change.at(-1).blur === 0, 'blurred until the new picture has come', J({ hidden: hidden.length, last: change.at(-1) }));

  await page.evaluate(() => (window.__refuse = true));
  await press(page, 'Shift+W');
  await until(page, () => window.__vow.spatial.display?.source.pixelWidth === 1280, 30000);
  const kept = await settled(page, 16 / 9);
  s = await state(page);
  r.check(kept && s.mode === 'wide' && Math.abs(s.aspect - 16 / 9) < 0.001, "a computer that can't make 21:9: shown in the shape it has, not stretched", J(s));

  await press(page, 'w');
  await until(page, () => window.__vow.screens.screens.length === 2 && window.__vow.screens.screens.every((s) => s.source.live), 30000);
  s = await state(page);
  c = await calls();
  const flat = await page.evaluate(() => window.__vow.screens.screens.map((s) => ({ curved: !!s.curved, a: +(s.layout.width / s.layout.height).toFixed(3) })));
  r.check(!s.on && c.at(-1) === null && s.shown.join() === 'vd1,vd2' && flat.every((f) => !f.curved && f.a === 1.778), 'W again: its usual two displays, flat', J({ s, c, flat }));
  await page.close();
}
