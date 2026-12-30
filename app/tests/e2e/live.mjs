// The instructor watching live (block 13, live.ts): the console asks for the operator's view and
// gets pictures with where they look; a click on one puts an AR marker there in the cab, and the
// operator is told where to look; a recording of the view is saved as a clip; stopping ends it.
import { frames, until, pastSetup } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 600);

export async function live(page, r) {
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, acceptDownloads: true });
  const url = page.url();
  try {
    const cab = await ctx.newPage();
    cab.on('pageerror', (e) => r.check(false, `no page error in the cab tab (${e.message.slice(0, 200)})`));
    await cab.addInitScript(() => {
      localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true }));
      localStorage.setItem('vow.mine.tour', 'done');
      window.__toasts = [];
    });
    await cab.goto(url);
    await cab.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 240000 });
    await pastSetup(cab);
    await cab.evaluate(() => {
      const m = window.__vow.mine;
      const o = m.onToast;
      m.onToast = (s) => {
        window.__toasts.push(s);
        o.call(m, s);
      };
      Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 });
    });
    const con = await ctx.newPage();
    con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
    await con.setViewportSize({ width: 1280, height: 1400 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('#live', { timeout: 120000 });

    // Nothing is sent until the console asks.
    await frames(cab, 10);
    const idle = await cab.evaluate(() => ({ on: window.__vow.mine.live.on, sent: window.__vow.mine.live.sent }));
    await con.click('#live');
    await until(cab, () => window.__vow.mine.live.sent >= 3, 60000);
    await con.waitForFunction(() => /^Looking ahead/.test(document.querySelector('#llook').textContent), null, { timeout: 30000 }).catch(() => {});
    const first = await con.evaluate(() => {
      const c = document.querySelector('#lcv');
      // The picture is drawn: not all one colour.
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lo = 255;
      let hi = 0;
      for (let i = 0; i < d.length; i += 4 * 97) {
        lo = Math.min(lo, d[i + 1]);
        hi = Math.max(hi, d[i + 1]);
      }
      return { w: c.width, h: c.height, spread: hi - lo, look: document.querySelector('#llook').textContent, shown: !document.querySelector('#lwrap').hidden };
    });
    r.check(!idle.on && idle.sent === 0 && first.shown && first.w === 400 && first.h > 150 && first.spread > 40 && /^Looking ahead · head straight/.test(first.look), 'the operator\'s view: nothing sent until the console asks; then a picture a few times a second, and where they look', J({ idle, first }));

    // The head turned left in the cab: the console says so.
    await cab.evaluate(() => Object.assign(window.__vow.mock, { yaw: 90, pitch: 0 }));
    await con.waitForFunction(() => /out of the left side/.test(document.querySelector('#llook').textContent), null, { timeout: 30000 }).catch(() => {});
    const turned = await con.evaluate(() => document.querySelector('#llook').textContent);
    await cab.evaluate(() => Object.assign(window.__vow.mock, { yaw: 0, pitch: 0 }));
    await con.waitForFunction(() => /^Looking ahead/.test(document.querySelector('#llook').textContent), null, { timeout: 30000 }).catch(() => {});
    r.check(/^Looking out of the left side · head 90° left/.test(turned), 'the head turned: the console reads where they look', J(turned));

    // A click low on the picture: a marker there in the mine, where that pixel was; the operator told.
    await frames(cab, 6);
    const box = await con.locator('#lcv').boundingBox();
    const u = 0.62;
    const v = 0.8;
    await con.mouse.click(box.x + box.width * u, box.y + box.height * v);
    await until(cab, () => window.__vow.mine.live.pointing, 30000);
    await frames(cab, 3);
    const pt = await cab.evaluate(() => {
      const m = window.__vow.mine;
      const p = m.live.marker.position.clone().project(m.cam);
      return { ndc: [p.x, p.y], what: m.live.pointWhat, toast: window.__toasts.slice(-1)[0], card: m.card(m.t).lines.map((l) => l.text).find((t) => /^INSTRUCTOR: look at the marker/.test(t)), visible: m.live.marker.visible };
    });
    const near = Math.abs(pt.ndc[0] - (u * 2 - 1)) < 0.06 && Math.abs(pt.ndc[1] - (1 - v * 2)) < 0.06;
    r.check(near && pt.visible && /^Instructor: look here · (the dozer|the ground|the rocks), ahead \(\d+ m\)$/.test(pt.toast ?? '') && !!pt.card, 'a click on the picture: an AR marker in the cab where that spot is, the operator told to look there', J(pt));

    // Record a few seconds: a clip saved (a download here; <userData>/clips/ in the app), and it plays.
    const dl = con.waitForEvent('download', { timeout: 60000 }).catch(() => null);
    await con.bringToFront();
    await con.click('#rec');
    // Some seconds and at least three pictures (software WebGL draws the cab slowly on a busy machine).
    const sent0 = await cab.evaluate(() => window.__vow.mine.live.sent);
    await con.waitForTimeout(4000);
    await until(cab, (n) => window.__vow.mine.live.sent >= n + 3, 60000, sent0);
    const sent1 = await cab.evaluate(() => window.__vow.mine.live.sent);
    await con.click('#rec');
    await con.waitForFunction(() => window.__lastClip, null, { timeout: 30000 }).catch(() => {});
    const d = await dl;
    const clip = await con.evaluate(() => ({ ...window.__lastClip, text: document.querySelector('#lclip').textContent, play: !document.querySelector('#clipplay').disabled }));
    r.check(clip.size > 1000 && /\.webm \(downloaded\)$/.test(clip.where ?? '') && /\.webm$/.test(d?.suggestedFilename() ?? '') && clip.play && /^Clip saved/.test(clip.text), 'Record: the live view saved as a clip (WebM) to show other trainees; Play last clip', J({ clip, file: d?.suggestedFilename(), pictures: sent1 - sent0 }));

    // Stop watching: the cab stops at once; the marker goes after its time.
    await con.click('#live');
    await until(cab, () => !window.__vow.mine.live.on, 15000);
    const n0 = await cab.evaluate(() => window.__vow.mine.live.sent);
    await frames(cab, 20);
    const end = await cab.evaluate((n0) => ({ on: window.__vow.mine.live.on, more: window.__vow.mine.live.sent - n0 }), n0);
    await cab.evaluate(() => {
      const m = window.__vow.mine;
      m.t += 11;
    });
    await frames(cab, 3);
    const gone = await cab.evaluate(() => window.__vow.mine.live.pointing);
    r.check(!end.on && end.more === 0 && !gone, 'Stop watching: no more pictures; the marker goes after 10 s', J({ end, gone }));
  } finally {
    await ctx.close();
  }
  await frames(page, 1);
}
