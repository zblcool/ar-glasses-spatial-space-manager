// Shared helpers for the end-to-end tests: a browser, the mine open in it, keys, a fake gamepad, checks.
// The tests drive the renderer in headless Chromium against the Vite dev server (window.__vow is dev-only).
// Waits count rendered frames or watch the state, never fixed times: headless WebGL (SwiftShader)
// runs the sim several times slower than real time, and how much slower varies.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Playwright, from app/node_modules (devDependency) or NODE_PATH. */
export function playwright() {
  try {
    return require('playwright');
  } catch {
    console.error('Playwright is missing: in app/, run `npm install`, then `npx playwright install chromium` once.');
    process.exit(2);
  }
}

/** Headless Chromium. Software WebGL (SwiftShader) by default, so it runs the same anywhere; VOW_TEST_GPU=1 uses the GPU. */
export async function launch() {
  const { chromium } = playwright();
  const args = process.env.VOW_TEST_GPU ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  return chromium.launch({ args });
}

/** A run of checks: PASS / FAIL lines, a count, page errors as failures. */
export class Report {
  constructor(name) {
    this.name = name;
    this.passed = 0;
    this.failed = [];
  }
  check(ok, what, extra = '') {
    if (ok) this.passed++;
    else this.failed.push(what);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${extra && !ok ? ` · ${extra}` : ''}`);
    return ok;
  }
  section(title) {
    console.log(`\n== ${this.name}: ${title}`);
  }
}

/**
 * Past the setup screen: its Continue pressed, or auto-enter taking it away first (it can, between
 * seeing the button and clicking it), whichever comes first, then the card gone. The click waits as
 * long as it needs: under the software renderer the button can take seconds to be clickable, and a
 * card left up swallows every key the tests press.
 */
export async function pastSetup(page) {
  const cont = page.getByText('Continue · 繼續');
  if (!(await cont.count())) return;
  const click = cont.click({ timeout: 30000 }).then(() => true, () => false);
  const gone = cont.waitFor({ state: 'hidden', timeout: 30000 }).then(() => true, () => false);
  await Promise.race([click, gone]);
  await cont.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
}

/**
 * A new page with the mine on screen (the Dozer Cab), past the setup card, with a fake gamepad
 * (window.__pad, plugged in by window.__padOn = true) and the toasts collected (window.__toasts).
 */
export async function openMine(browser, url, report, { width = 640, height = 360, tour = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => report.check(false, `no page error (${e.message.slice(0, 200)})`));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('  console error:', m.text().slice(0, 300));
  });
  await page.addInitScript((tour) => {
    localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true }));
    localStorage.removeItem('vow.mine.view');
    // The guided tour runs the first time only: done already, unless this test is about it.
    if (tour) localStorage.removeItem('vow.mine.tour');
    else localStorage.setItem('vow.mine.tour', 'done');
    // A gamepad the test presses (standard mapping).
    const pad = { id: 'test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    window.__padOn = false;
    navigator.getGamepads = () => (window.__padOn ? [pad] : []);
  }, tour);
  await page.goto(url);
  await page.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 240000 });
  await frames(page, 5);
  await pastSetup(page);
  await frames(page, 3);
  await page.evaluate(() => {
    const m = window.__vow.mine;
    window.__toasts = [];
    const o = m.onToast;
    m.onToast = (s) => {
      window.__toasts.push(s);
      o.call(m, s);
    };
  });
  return page;
}

/** Wait for n rendered frames (the mine handles its key events once a frame). */
export const frames = (page, n = 3) =>
  page.evaluate(
    (n) =>
      new Promise((r) => {
        let i = 0;
        const f = () => (++i >= n ? r() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

/** The mine's state, short. */
export const state = (page) =>
  page.evaluate(() => {
    const m = window.__vow.mine;
    const s = m.state();
    return {
      m: m.machine,
      drv: m.input.driving,
      haul: m.haul.active ? m.haul.phase : '',
      drill: m.training.current,
      v: +(s.speed ?? 0).toFixed(2),
      dir: m.truck.dir,
      eng: s.engine,
      tipped: m.tipped,
      assess: m.assessment.active,
      replay: !!m.replay,
      site: !!m.terrain.site,
      kx: +m.truck.x.toFixed(1),
      kz: +m.truck.z.toFixed(1),
      dx: +m.vehicle.x.toFixed(1),
      dz: +m.vehicle.z.toFixed(1),
    };
  });

/** The toasts since the last call. */
export const toasts = (page) => page.evaluate(() => window.__toasts.splice(0));

/** Press a key, then let a few frames handle it. */
export async function press(page, key, n = 3) {
  await page.keyboard.press(key);
  await frames(page, n);
}

/**
 * Wait (at most ms) until fn(arg) holds in the page. fn must be a function: the app's content
 * security policy forbids eval, so a string condition would fail at once (and be swallowed here).
 */
export async function until(page, fn, ms = 30000, arg = null) {
  if (typeof fn !== 'function') throw new Error('until(): pass a function, not a string (the CSP forbids eval)');
  await page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).catch(() => {});
}

/** Press a key and wait (at most ms) until fn(arg) holds in the page. */
export async function pressUntil(page, key, fn, ms = 30000, arg = null) {
  await page.keyboard.press(key);
  await until(page, fn, ms, arg);
  await frames(page, 1);
}

/** Hold a key until fn(arg) holds in the page (at most ms). */
export async function holdUntil(page, key, fn, ms = 30000, arg = null) {
  await page.keyboard.down(key);
  await until(page, fn, ms, arg);
  await page.keyboard.up(key);
  await frames(page, 2);
}

/** Hold a key for n frames. */
export async function holdFrames(page, key, n) {
  await page.keyboard.down(key);
  await frames(page, n);
  await page.keyboard.up(key);
  await frames(page, 2);
}

/** Press and release a gamepad button (standard mapping index), a few frames each. */
export async function padPress(page, i, n = 3) {
  await page.evaluate((i) => {
    window.__pad.buttons[i].pressed = true;
    window.__pad.buttons[i].value = 1;
  }, i);
  await frames(page, 2);
  await page.evaluate((i) => {
    window.__pad.buttons[i].pressed = false;
    window.__pad.buttons[i].value = 0;
  }, i);
  await frames(page, n);
}

/**
 * T, then T again: the training menu opens on what comes next (the next dozer drill, or the
 * haul drill in the truck) and T picks it. Waits until the menu has closed again.
 */
export async function train(page) {
  await pressUntil(page, 't', menuOpen, 20000);
  await pressUntil(page, 't', menuShut, 20000);
  await frames(page, 2);
}

/** The same with the gamepad: B, B. */
export async function padTrain(page) {
  await padPress(page, 1);
  await until(page, menuOpen, 20000);
  await padPress(page, 1);
  await until(page, menuShut, 20000);
  await frames(page, 2);
}

// Conditions for until() / waitForFunction (they run in the page).
export const menuOpen = () => window.__vow.mine.menu.open;
export const menuShut = () => !window.__vow.mine.menu.open;
export const haulOn = () => window.__vow.mine.haul.active;
export const haulOff = () => !window.__vow.mine.haul.active;
export const inTruck = () => window.__vow.mine.machine === 'truck';
export const inDozer = () => window.__vow.mine.machine === 'dozer';
/** The tour at step n or further, or ended (arg: n). */
export const tourAt = (n) => window.__vow.mine.tour.step >= n || !window.__vow.mine.tour.active;
export const tourOff = () => !window.__vow.mine.tour.active;
export const bladeDown = () => window.__vow.mine.vehicle.lift < 0.03;
export const moving = () => Math.abs(window.__vow.mine.state().speed ?? 0) > 0.6;
export const still = () => Math.abs(window.__vow.mine.state().speed ?? 0) < 0.05;
export const running = () => window.__vow.mine.state().engine === 'running';
