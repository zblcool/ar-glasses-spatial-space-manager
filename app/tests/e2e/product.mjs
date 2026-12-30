// The product around the simulator (block 16): the stores kept as files (electron/store.ts), the
// crash log (electron/log.ts), the installers (scripts/installer.mjs), the version and its update
// notes (CHANGELOG.md, the setup card), and the trainees backed up and imported on the console.
//
// The real app is started too (Playwright's Electron, the renderer from the test's Vite server, a
// data folder of its own): its stores land in files, a key from the page's old local storage moves
// over, errors and a crashed window reach the crash log, the window comes back, and the setup card
// welcomes a first run and shows what's new after an update. On Linux without a screen it runs
// under Xvfb when that is installed, and is skipped (said so) when not.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pastSetup, playwright, until } from './lib.mjs';

const J = (x) => ' ' + JSON.stringify(x).slice(0, 700);
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const VERSION = JSON.parse(readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).version;

/** An electron/*.ts module, made JavaScript (Node can't run its TypeScript) and imported. */
async function importTs(dir, name) {
  const { transformWithOxc } = await import('vite');
  const src = await readFile(path.join(APP_DIR, `electron/${name}.ts`), 'utf8');
  const js = (await transformWithOxc(src, `${name}.ts`, { lang: 'ts' })).code;
  await writeFile(path.join(dir, `${name}.mjs`), js);
  return import(pathToFileURL(path.join(dir, `${name}.mjs`)).href);
}

export async function product(page, r) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'vow-product-'));
  try {
    await files(r, tmp);
    await installer(r, tmp);
    await browserSide(page, r);
    await consoleBackup(page, r);
    await realApp(page, r, tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---- the stores and the crash log, in Node ----
async function files(r, tmp) {
  const mods = path.join(tmp, 'mods');
  await mkdir(mods, { recursive: true });
  const S = await importTs(mods, 'store');
  const L = await importTs(mods, 'log');

  const dir = path.join(tmp, 'data');
  const day1 = new Date('2026-03-01T09:00:00Z');
  const day2 = new Date('2026-03-02T09:00:00Z');
  const out = {};
  out.refused = [S.writeKey(dir, '../evil', 'x'), S.writeKey(dir, 'other', 'x'), S.writeKey(dir, 'vow.a b', 'x'), S.readKey(dir, '../etc/passwd')];
  out.view = S.writeKey(dir, 'vow.mine.view', '{"seat":1}', day1) && S.readKey(dir, 'vow.mine.view');
  out.viewFile = existsSync(path.join(dir, 'store/vow.mine.view.json'));
  S.writeKey(dir, S.TRAINEES_KEY, 'book-1', day1);
  out.noBackupFirst = !existsSync(path.join(dir, 'backups'));
  S.writeKey(dir, S.TRAINEES_KEY, 'book-2', day1);
  S.writeKey(dir, S.TRAINEES_KEY, 'book-3', day1);
  out.day1 = readFileSync(path.join(dir, 'backups/trainees-2026-03-01.json'), 'utf8');
  S.writeKey(dir, S.TRAINEES_KEY, 'book-4', day2);
  out.day2 = readFileSync(path.join(dir, 'backups/trainees-2026-03-02.json'), 'utf8');
  out.now = readFileSync(path.join(dir, 'trainees.json'), 'utf8');
  out.tmpLeft = readdirSync(dir).filter((n) => n.endsWith('.tmp'));
  r.check(
    out.refused.every((x) => x === false || x === null) && out.view === '{"seat":1}' && out.viewFile && out.noBackupFirst && out.day1 === 'book-1' && out.day2 === 'book-3' && out.now === 'book-4' && out.tmpLeft.length === 0,
    "stores as files: trainees.json and store/<key>.json, odd keys refused; the book's day backup holds it as it was at the day's first change",
    J(out),
  );

  // 35 days of backups: the newest 30 kept, the instructor's own left alone.
  for (let i = 0; i < 35; i++) S.writeKey(dir, S.TRAINEES_KEY, `b${i}`, new Date(Date.UTC(2026, 3, 1 + i, 9)));
  const own = S.saveBackup(dir, 'trainees-backup-2026-05-01-10-00.json', '{"kind":"vow-trainees"}');
  const bad = S.saveBackup(dir, 'x.json', '{not json');
  const evil = S.saveBackup(dir, '../../escape.json', '{}');
  S.pruneBackups(dir);
  const names = readdirSync(path.join(dir, 'backups'));
  const auto = names.filter((n) => /^trainees-\d{4}-\d{2}-\d{2}\.json$/.test(n));
  r.check(
    auto.length === 30 && names.includes(path.basename(own ?? '')) && bad === null && evil !== null && path.dirname(evil) === path.join(dir, 'backups'),
    'backups: the newest 30 days kept, an instructor backup kept beside them, a broken one refused, no way out of the folder',
    J({ auto: auto.length, first: auto.sort()[0], own, bad, evil }),
  );

  // The crash log: entries, a page's flood cut off, the file rotated.
  const logs = path.join(tmp, 'logs');
  const log = L.createCrashLog(logs, '9.9.9');
  log.add('main', 'uncaught exception: Error: boom\n    at x (main.cjs:1:2)');
  let kept = 0;
  const t0 = Date.UTC(2026, 0, 1, 10, 0, 5);
  for (let i = 0; i < 40; i++) kept += log.page('renderer', `error ${i}`, t0) ? 1 : 0;
  const nextMinute = log.page('renderer', 'later', t0 + 60_000);
  const text = readFileSync(log.file, 'utf8');
  const lines = { main: /\[main\] v9\.9\.9 \S+\n {2}uncaught exception: Error: boom\n +at x/.test(text), kept, cut: (text.match(/more errors this minute/g) ?? []).length, later: nextMinute && text.includes('later') };
  for (let i = 0; i < 400; i++) log.add('gpu', 'x'.repeat(8000));
  lines.rotated = existsSync(path.join(logs, 'errors.1.log')) && statSync(log.file).size < L.MAX_BYTES + 20000;
  r.check(lines.main && kept === L.PAGE_LIMIT && lines.cut === 1 && lines.later && lines.rotated, 'crash log: an entry says where, the version, the platform and the stack; a page throwing every frame is cut off at 30 a minute; the file rotates', J(lines));
}

// ---- the installers ----
async function installer(r, tmp) {
  const I = await import(pathToFileURL(path.join(APP_DIR, 'scripts/installer.mjs')).href);
  const name = 'Viture Open Walker';
  const stand = path.join(tmp, 'stand-in');
  await mkdir(path.join(stand, 'resources/app'), { recursive: true });
  // A stand-in for the packaged folder: an "exe" and the app's package.json.
  writeFileSync(path.join(stand, `${name}.exe`), 'MZ stand-in');
  writeFileSync(path.join(stand, 'resources/app/package.json'), JSON.stringify({ version: VERSION }));
  const script = I.nsisScript({ name, version: VERSION, dir: stand, out: path.join(tmp, 'setup.exe') });
  const has = {
    perUser: /RequestExecutionLevel user/.test(script) && /\$LOCALAPPDATA\\Programs\\Viture Open Walker/.test(script),
    startMenu: /CreateShortcut "\$SMPROGRAMS\\Viture Open Walker\.lnk"/.test(script),
    uninstall: /WriteUninstaller/.test(script) && /UninstallString/.test(script),
    keepsData: !(script.split('Section "Uninstall"')[1] ?? 'APPDATA').includes('APPDATA'),
    oldCodeOut: /RMDir \/r "\$INSTDIR\\resources"/.test(script),
    version: script.includes(`VIProductVersion "${VERSION.split('.').concat(['0', '0', '0']).slice(0, 4).join('.')}"`) && script.includes(`DisplayVersion" "${VERSION}"`),
  };
  r.check(Object.values(has).every(Boolean), 'the Windows installer script: for this user only (no administrator), Start menu, an uninstaller in Settings, the old code replaced, the data folder left alone', J(has));
  if (!I.hasMakensis()) {
    console.log('  (skipped: building the installer — makensis (NSIS) is not installed)');
    return;
  }
  const t = Date.now();
  const out = I.windowsInstaller({ name, version: VERSION, dir: stand, outDir: tmp });
  const head = readFileSync(out).subarray(0, 2).toString('latin1');
  const nsis = readFileSync(out).includes(Buffer.from('Nullsoft'));
  r.check(existsSync(out) && head === 'MZ' && nsis && path.basename(out) === `${name} Setup ${VERSION}.exe`, `makensis builds "${name} Setup ${VERSION}.exe" (a Windows program, ${Math.round(statSync(out).size / 1024)} kB, ${Date.now() - t} ms)`, J({ out, head, nsis }));
}

// ---- in the browser: the merge, the notes, the setup card ----
async function browserSide(page, r) {
  const m = await page.evaluate(async () => {
    const T = await import('/src/scene/mine/trainees.ts');
    const sess = (at, name, score) => ({ at, course: 'dozer', kind: 'drill', name, score, passed: score >= 75, secs: 60 });
    const here = new T.TraineeBook();
    const a = here.add('Ann Cole', 'A-1');
    a.sessions.push(sess('2026-03-01T10:00:00Z', 'Cut to grade', 80));
    const b = here.add('Ben Ode');
    b.sessions.push(sess('2026-03-01T11:00:00Z', 'Cut to grade', 60));
    here.select(b.id);
    // The other computer: Ann under another id (her number matches), with one session more and a sign-off;
    // Ben with nothing new; Cy, new. The record details fill only what is empty here.
    const there = new T.TraineeBook();
    const a2 = there.add('ann cole', 'A-1');
    a2.sessions.push(sess('2026-03-01T10:00:00Z', 'Cut to grade', 80), sess('2026-03-05T10:00:00Z', 'Safety berm', 90));
    a2.signed['dozer:theory'] = { by: 'Sam', at: '2026-03-04T10:00:00Z', release: false };
    const b2 = there.add('Ben Ode');
    b2.sessions.push(sess('2026-03-01T11:00:00Z', 'Cut to grade', 60));
    const c2 = there.add('Cy Dunn', 'C-3');
    c2.sessions.push(sess('2026-03-02T10:00:00Z', 'Slot dozing', 70));
    there.setSettings({ mine: 'North pit', instructor: 'Sam' });
    here.setSettings({ instructor: 'Lee' });
    const file = T.backupFile(there.data, '0.2.0', new Date('2026-03-06T08:30:00Z'));
    const v0 = here.version;
    const res = here.merge(file.json);
    const again = here.merge(file.json);
    const raw = here.merge(JSON.stringify(there.data)); // a stored book (trainees.json) is taken as is
    const ann = here.data.trainees.find((x) => x.employee === 'A-1');
    return {
      name: file.name,
      res,
      again,
      raw,
      changed: here.version > v0,
      n: here.data.trainees.length,
      ann: { name: ann.name, sessions: ann.sessions.map((x) => x.name), signed: Object.keys(ann.signed) },
      current: here.current?.name,
      settings: here.data.settings,
      junk: [here.merge('{not json'), here.merge('{"kind":"vow-trainees","book":{}}'), here.merge('[1,2]'), T.readBackup('{"trainees":"no"}')],
    };
  });
  r.check(
    m.name === 'trainees-backup-2026-03-06-08-30.json' &&
      m.res.total === 3 && m.res.added === 1 && m.res.updated === 1 && m.res.sessions === 2 && m.res.settings === 1 &&
      m.again.added === 0 && m.again.updated === 0 && m.again.sessions === 0 && m.raw.added === 0 && m.changed && m.n === 3 &&
      m.ann.name === 'Ann Cole' && m.ann.sessions.join() === 'Cut to grade,Safety berm' && m.ann.signed.join() === 'dozer:theory' &&
      m.current === 'Ben Ode' && m.settings.instructor === 'Lee' && m.settings.mine === 'North pit' && m.junk.every((x) => x === null),
    "import merges, losing nothing: the same trainee (by id, number or name) gets only what's new, new ones are added, the seat and filled-in details stay; twice changes nothing; not a book: refused",
    J(m),
  );

  const notes = await page.evaluate(async () => {
    const N = await import('/src/ui/notes.ts');
    const list = N.releaseNotes();
    return { first: list[0], versions: list.map((x) => x.version), newer: [N.newer('0.10.0', '0.9.9'), N.newer('0.2.0', '0.2.0'), N.newer('0.2', '0.2.1'), N.newer('1.0.0', '0.99.0')] };
  });
  r.check(
    notes.first?.version === VERSION && /^\d{4}-\d{2}-\d{2}$/.test(notes.first.date) && notes.first.points.length >= 3 && notes.first.points.every((p) => p.length < 240) && notes.newer.join() === 'true,false,false,true',
    `the update notes (CHANGELOG.md) begin with this version, ${VERSION}, dated, in short points`,
    J(notes),
  );

  // The setup card: after an update, what's new (once); on a first run, a welcome.
  const browser = page.context().browser();
  const url = page.url();
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  try {
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('vow.prefs', JSON.stringify({ seenVersion: '0.1.0', smoothing: 0 }));
        sessionStorage.setItem('seeded', '1');
      }
    });
    await p.goto(url);
    await p.waitForSelector('[data-news="updated"]', { timeout: 120000 }).catch(() => {});
    const upd = await p.evaluate(() => ({ text: document.querySelector('[data-news]')?.textContent.replace(/\s+/g, ' ').trim() ?? '', items: document.querySelectorAll('[data-news] li').length, ver: document.querySelector('.setup-ver')?.textContent }));
    await p.getByText('Continue · 繼續').click({ timeout: 30000 }).catch(() => {});
    await until(p, (v) => JSON.parse(localStorage.getItem('vow.prefs') ?? '{}').seenVersion === v, 10000, VERSION);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('vow.prefs') ?? '{}').seenVersion);
    await p.reload();
    await p.waitForSelector('.setup-card', { timeout: 120000 }).catch(() => {});
    const after = await p.evaluate(() => ({ card: !!document.querySelector('.setup-card'), news: document.querySelector('[data-news]')?.getAttribute('data-news') ?? null }));
    r.check(
      upd.ver === `v${VERSION}` && upd.text.startsWith(`Updated to ${VERSION}`) && upd.text.includes('from 0.1.0') && upd.items >= 3 && saved === VERSION && after.card && after.news === null,
      `after an update the setup card says what's new in ${VERSION} (from the update notes), once`,
      J({ upd, saved, after }),
    );
    await p.close();
    const ctx2 = await browser.newContext({ viewport: { width: 900, height: 700 } });
    try {
      const q = await ctx2.newPage();
      await q.goto(url);
      await q.waitForSelector('[data-news="welcome"]', { timeout: 120000 }).catch(() => {});
      const w = await q.evaluate(() => document.querySelector('[data-news]')?.textContent.replace(/\s+/g, ' ').trim() ?? '');
      r.check(w.startsWith('Welcome') && w.includes('kept in this browser only'), 'a first run: the setup card welcomes you and says where your data is kept', J(w));
    } finally {
      await ctx2.close();
    }
  } finally {
    await ctx.close();
  }
}

// ---- the console: Back up and Import ----
/** A cab and the console in one browser context of their own (so they talk), as trainees.mjs does. */
async function consoleBackup(page, r) {
  const url = page.url();
  const ctx = await page.context().browser().newContext({ viewport: { width: 640, height: 360 }, acceptDownloads: true });
  const cab = await ctx.newPage();
  cab.on('pageerror', (e) => r.check(false, `no page error in the cab tab (${e.message.slice(0, 200)})`));
  await cab.addInitScript(() => {
    localStorage.setItem('vow.prefs', JSON.stringify({ skybox: 'dozer', smoothing: 0, autoEnter: true, seenVersion: '0.0.0-test' }));
    localStorage.setItem('vow.mine.tour', 'done');
  });
  const con = await ctx.newPage();
  con.on('pageerror', (e) => r.check(false, `no page error in the console (${e.message.slice(0, 200)})`));
  try {
    await cab.goto(url);
    await cab.waitForFunction(() => window.__vow && window.__vow.mine, null, { timeout: 240000 });
    await pastSetup(cab);
    await cab.evaluate(() => window.__vow.mine.trainees.add('Kim Orr', 'K-5'));
    await con.setViewportSize({ width: 1280, height: 1100 });
    await con.goto(new URL('instructor.html', url).href);
    await con.waitForSelector('#tsel', { timeout: 120000 });
    await con.waitForFunction(() => [...document.querySelector('#tsel').options].some((o) => o.textContent.startsWith('Kim Orr')), null, { timeout: 120000 }).catch(() => {});
    const ver = await con.textContent('#ver');
    const n = await cab.evaluate(() => window.__vow.mine.trainees.data.trainees.length);
    const [dl] = await Promise.all([con.waitForEvent('download', { timeout: 30000 }).catch(() => null), con.click('#tbak')]);
    let bak = null;
    if (dl) {
      const f = await dl.path().catch(() => null);
      try {
        bak = { name: dl.suggestedFilename(), ...JSON.parse(readFileSync(f, 'utf8')) };
      } catch {
        bak = { name: dl.suggestedFilename() };
      }
    }
    const said = await con.textContent('#tbakd');
    r.check(
      ver === `v${VERSION}` && bak && /^trainees-backup-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/.test(bak.name) && bak.kind === 'vow-trainees' && bak.app === VERSION && bak.book?.trainees?.length === n && /^Backed up/.test(said ?? ''),
      'the console shows its version; Back up saves every trainee and their log to one file',
      J({ ver, n, name: bak?.name, kind: bak?.kind, app: bak?.app, len: bak?.book?.trainees?.length, said }),
    );

    // From another computer: one new trainee.
    const other = {
      kind: 'vow-trainees',
      app: VERSION,
      exported: new Date().toISOString(),
      book: { version: 1, current: null, settings: {}, trainees: [{ id: 'tother1', name: 'Rae Imported', employee: 'R-77', created: '2026-03-01T08:00:00Z', signed: {}, sessions: [{ at: '2026-03-01T10:00:00Z', course: 'truck', kind: 'drill', name: 'Haul drill', score: 82, passed: true, secs: 300 }] }] },
    };
    const file = (name, text) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
    await con.setInputFiles('#timpf', file('other.json', JSON.stringify(other)));
    await until(cab, () => window.__vow.mine.trainees.data.trainees.some((t) => t.name === 'Rae Imported'), 60000);
    await con.waitForFunction(() => /^Imported/.test(document.querySelector('#tbakd').textContent), null, { timeout: 30000 }).catch(() => {});
    const first = await con.textContent('#tbakd');
    const stored = await cab.evaluate(() => (localStorage.getItem('vow.mine.trainees') ?? '').includes('Rae Imported'));
    // (What crosses the channel, should the second import go unanswered.)
    const spy = (p, kind) =>
      p.evaluate((kind) => {
        window.__spy = [];
        new BroadcastChannel('vow-instructor').addEventListener('message', (e) => {
          const v = e.data?.kind === 'command' ? e.data.cmd : e.data?.state;
          if (e.data?.kind === kind && (v?.op === 'import' || v?.kind === 'imported')) window.__spy.push(v.text ?? `${v.op} ${v.file}`);
        });
      }, kind);
    await spy(cab, 'command');
    await spy(con, 'state');
    await con.setInputFiles('#timpf', file('other.json', JSON.stringify(other)));
    await con.waitForFunction(() => /already up to date/.test(document.querySelector('#tbakd').textContent), null, { timeout: 30000 }).catch(() => {});
    const second = await con.textContent('#tbakd');
    const crossed = { cab: await cab.evaluate(() => window.__spy), con: await con.evaluate(() => window.__spy) };
    const before = await cab.evaluate(() => window.__vow.mine.trainees.data.trainees.length);
    await con.setInputFiles('#timpf', file('junk.json', '{"hello":1}'));
    await con.waitForFunction(() => /^Not imported/.test(document.querySelector('#tbakd').textContent), null, { timeout: 30000 }).catch(() => {});
    const junk = await con.textContent('#tbakd');
    const afterN = await cab.evaluate(() => window.__vow.mine.trainees.data.trainees.length);
    await con.waitForFunction(() => [...document.querySelector('#tsel').options].some((o) => o.textContent.startsWith('Rae Imported')), null, { timeout: 30000 }).catch(() => {});
    const listed = await con.evaluate(() => [...document.querySelector('#tsel').options].some((o) => o.textContent === 'Rae Imported · R-77'));
    r.check(
      /^Imported from other\.json: 1 trainee \(1 new, 0 with something new, 0 already up to date\) · 1 session brought in/.test(first ?? '') &&
        stored && listed && /\(0 new, 0 with something new, 1 already up to date\)/.test(second ?? '') && junk === 'Not imported: junk.json is not a trainees backup' && afterN === before,
      "Import brings another computer's trainees in (kept, in the list); the same file again adds nothing; a file that isn't a backup is refused",
      J({ second, crossed, first, stored, listed, junk, before, afterN }),
    );
  } finally {
    await ctx.close();
  }
}

// ---- the real app (Electron) ----
async function realApp(page, r, tmp) {
  let display = process.env.DISPLAY;
  let xvfb = null;
  if (process.platform === 'linux' && !display) {
    if (spawnSync('which', ['Xvfb']).status !== 0) {
      console.log('  (skipped: the app itself — no screen and no Xvfb on this Linux)');
      return;
    }
    display = ':97';
    xvfb = spawn('Xvfb', [display, '-screen', '0', '1280x800x24'], { stdio: 'ignore' });
    await new Promise((res) => setTimeout(res, 800));
  }
  const { buildElectron } = await import(pathToFileURL(path.join(APP_DIR, 'scripts/electron-build.mjs')).href);
  await buildElectron();
  const { _electron } = playwright();
  const data = path.join(tmp, 'app-data');
  const url = new URL('/', page.url()).href;
  const start = () =>
    _electron.launch({
      // Software WebGL, as the browser tests use (a screenless Linux has no GPU for it).
      args: ['.', `--user-data-dir=${data}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(process.env.VOW_TEST_GPU ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])],
      cwd: APP_DIR,
      env: { ...process.env, ...(display ? { DISPLAY: display } : {}), MOCK_HEAD: '1', VITE_DEV_SERVER_URL: url, VOW_VIRTUAL_DISPLAYS: '0' },
      timeout: 180000,
    });
  const today = new Date().toISOString().slice(0, 10);
  let app = null;
  try {
    app = await start();
    let win = await app.firstWindow({ timeout: 180000 });
    await win.waitForSelector('[data-news="welcome"]', { timeout: 180000 }).catch(() => {});
    const first = await win.evaluate(async () => ({ info: await window.vow.getAppInfo(), news: document.querySelector('[data-news]')?.textContent.replace(/\s+/g, ' ').trim() ?? '' }));
    r.check(
      first.info.version === VERSION && first.info.dataDir === data && first.info.logsDir && first.news.startsWith('Welcome') && first.news.includes(data),
      `the app: version ${VERSION}, its data folder, and a first-run welcome naming that folder`,
      J(first),
    );

    // The stores: a key from the old local storage moved to its file; the book in trainees.json with today's backup.
    const st = await win.evaluate(async () => {
      localStorage.setItem('vow.mine.legacy', 'from-local-storage');
      const { appStore } = await import('/src/vow.ts');
      const moved = appStore.get('vow.mine.legacy');
      appStore.set('vow.mine.trainees', '{"version":1,"trainees":[],"current":null,"settings":{}}');
      appStore.set('vow.mine.trainees', '{"version":1,"trainees":[{"id":"x","name":"Kai"}],"current":null,"settings":{}}');
      const saved = await window.vow.saveBackup('trainees-backup-test.json', '{"kind":"vow-trainees","book":{"trainees":[]}}');
      return { moved, back: window.vow.storeGet('vow.mine.trainees'), saved };
    });
    await new Promise((res) => setTimeout(res, 500));
    const f = {
      legacy: existsSync(path.join(data, 'store/vow.mine.legacy.json')) && readFileSync(path.join(data, 'store/vow.mine.legacy.json'), 'utf8'),
      book: existsSync(path.join(data, 'trainees.json')) && readFileSync(path.join(data, 'trainees.json'), 'utf8').includes('Kai'),
      backup: existsSync(path.join(data, `backups/trainees-${today}.json`)) && !readFileSync(path.join(data, `backups/trainees-${today}.json`), 'utf8').includes('Kai'),
      own: st.saved === path.join(data, 'backups/trainees-backup-test.json') && existsSync(st.saved),
    };
    r.check(
      st.moved === 'from-local-storage' && f.legacy === 'from-local-storage' && st.back?.includes('Kai') && f.book && f.backup && f.own,
      "the app keeps its stores as files in the data folder: a key in the old local storage moved over, the book in trainees.json with today's backup, a console backup in backups/",
      J({ st, f }),
    );

    // Errors and a crash: in the crash log, and the window back by itself.
    await win.evaluate(() => {
      window.vow.logError('test: a reported error');
      setTimeout(() => {
        throw new Error('test: thrown and not caught');
      });
      void Promise.reject(new Error('test: a rejection no one handled'));
    });
    await new Promise((res) => setTimeout(res, 800));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());
    const back = await (async () => {
      for (let i = 0; i < 120; i++) {
        await new Promise((res) => setTimeout(res, 500));
        const ok = await app
          .evaluate(async ({ BrowserWindow }) => {
            const wc = BrowserWindow.getAllWindows()[0]?.webContents;
            return !!wc && !wc.isCrashed() && !wc.isLoading() && (await wc.executeJavaScript('!!(window.vow && document.querySelector("#setup"))').catch(() => false));
          })
          .catch(() => false);
        if (ok) return true;
      }
      return false;
    })();
    const logsDir = first.info.logsDir;
    const log = existsSync(path.join(logsDir, 'errors.log')) ? readFileSync(path.join(logsDir, 'errors.log'), 'utf8') : '';
    const got = {
      reported: log.includes('test: a reported error'),
      thrown: /renderer: Uncaught Error: test: thrown and not caught/.test(log),
      rejection: log.includes('unhandled rejection: Error: test: a rejection no one handled'),
      crash: /\[renderer\] v\S+ \S+\n {2}the app window went away: (crashed|killed)/.test(log),
      back,
    };
    r.check(Object.values(got).every(Boolean), "the crash log (logs/errors.log) gets the page's errors and the crashed window; the window is loaded again by itself", J({ got, log: log.slice(-600) }));
    await app.close();
    app = null;

    // An update: the next start, after an older version, shows what's new; the book is still there.
    const prefsFile = path.join(data, 'prefs.json');
    const prefs = existsSync(prefsFile) ? JSON.parse(readFileSync(prefsFile, 'utf8')) : {};
    writeFileSync(prefsFile, JSON.stringify({ ...prefs, seenVersion: '0.1.0' }));
    app = await start();
    win = await app.firstWindow({ timeout: 180000 });
    await win.waitForSelector('[data-news="updated"]', { timeout: 180000 }).catch(() => {});
    const upd = await win.evaluate(() => ({ news: document.querySelector('[data-news]')?.textContent.replace(/\s+/g, ' ').trim() ?? '', book: window.vow.storeGet('vow.mine.trainees') ?? '', folders: !!document.querySelector('[data-action="folder-logs"]') }));
    r.check(upd.news.startsWith(`Updated to ${VERSION}`) && upd.book.includes('Kai') && upd.folders, `the next start after 0.1.0: what's new in ${VERSION}, the trainees still there, the data and log folders a click away`, J(upd));
  } catch (e) {
    r.check(false, `the app started and answered (${String(e?.message ?? e).slice(0, 300)})`);
  } finally {
    await app?.close().catch(() => {});
    xvfb?.kill();
  }
}
