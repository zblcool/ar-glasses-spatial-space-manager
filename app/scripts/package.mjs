// `npm run package`: build the code and package the app for this computer.
//
//   macOS     release/Viture Open Walker.app (see below).
//   Windows   release/Viture Open Walker-win32-x64/ (a self-contained folder: run
//             "Viture Open Walker.exe") and the same folder as a .zip.
//   --win     On macOS/Linux: make the Windows package too (cross-build: Electron for
//             Windows is downloaded, the helper is cross-compiled with MinGW-w64).
//   --no-helper  Windows: package without viture-pose-helper (mouse only, simulated head).
//   Windows also gets "Viture Open Walker Setup <version>.exe" (an installer) when NSIS's
//             makensis is installed (--installer: insist on it; --no-installer: skip it).
//   --dmg     macOS: a self-contained copy of the app to hand out, and a disk image of it:
//             release/dist/Viture Open Walker.app and "Viture Open Walker <version>.dmg"
//             (ad-hoc signed: on another Mac, right-click → Open the first time).
//
// macOS: "Viture Open Walker.app" for this Mac only (ad-hoc signed, not notarized).
//
// The bundle is a *linked* launcher: Electron's runtime plus a tiny constant
// loader that runs the app code from this repository (app/dist, app/dist-electron,
// helper/build). Rebuilding the code therefore never changes the signed bundle,
// so its code identity (cdhash) stays the same and macOS keeps the Screen
// Recording / Accessibility permissions you granted. (An ad-hoc signed app's
// identity *is* its cdhash; any change to the bundle makes macOS treat it as a
// new app that must be granted again.)
//
// The bundle is only re-created when the loader or the Electron version changes;
// the script prints the cdhash and says whether permissions need re-granting.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_DIR } from './electron-build.mjs';
import { hasMakensis, macDiskImage, windowsInstaller } from './installer.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(APP_DIR, '..');
const NAME = 'Viture Open Walker';
const OUT_DIR = path.join(APP_DIR, 'release');
const force = process.argv.includes('--force');
const noHelper = process.argv.includes('--no-helper');
const forWindows = process.platform === 'win32' || process.argv.includes('--win');
const wantInstaller = process.argv.includes('--installer');
const noInstaller = process.argv.includes('--no-installer');
const wantDmg = process.argv.includes('--dmg');
const VERSION = JSON.parse(readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).version;
const electronVersion = require('electron/package.json').version;

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const step = (msg) => console.log(`\n[package] ${msg}`);
const has = (cmd, args = ['--version']) => !spawnSync(cmd, args, { stdio: 'ignore' }).error;

if (process.platform !== 'darwin' && !forWindows) {
  console.error(`[package] nothing to package on ${process.platform}: use --win to make the Windows package`);
  process.exit(1);
}

step('building renderer + main');
run('node', [path.join(APP_DIR, 'scripts/build.mjs')]);

if (process.platform === 'darwin') packageMac();
if (process.platform === 'darwin' && wantDmg) packageMacDist();
if (forWindows) await packageWindows();

/**
 * The app code a self-contained package carries, into `appDir` (resources/app):
 *   package.json, dist/ (the renderer), dist-electron/ (main + preload, no source maps),
 *   assets/ (the panorama, the models, the sample sites), CHANGELOG.md.
 */
function copyAppFiles(appDir) {
  mkdirSync(appDir, { recursive: true });
  // Same name as the dev build and the Mac app: settings, layouts and trainees live in the same data folder.
  writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'viture-open-walker', version: VERSION, main: 'dist-electron/main.cjs' }, null, 2) + '\n');
  const noMaps = (src) => !src.endsWith('.map');
  cpSync(path.join(APP_DIR, 'dist'), path.join(appDir, 'dist'), { recursive: true });
  cpSync(path.join(APP_DIR, 'dist-electron'), path.join(appDir, 'dist-electron'), { recursive: true, filter: noMaps });
  cpSync(path.join(APP_DIR, 'CHANGELOG.md'), path.join(appDir, 'CHANGELOG.md'));
  // What the main process reads from assets/ (the renderer's public files are already in dist/).
  const assets = path.join(APP_DIR, 'assets');
  for (const f of readdirSync(assets)) {
    if (/^panorama\.(jpe?g|png|webp)$/i.test(f)) cpSync(path.join(assets, f), path.join(appDir, 'assets', f));
  }
  for (const d of ['models', 'public/sites']) {
    if (existsSync(path.join(assets, d))) cpSync(path.join(assets, d), path.join(appDir, 'assets', d), { recursive: true });
  }
}

/**
 * macOS, to hand out: a self-contained app (its code inside it, unlike the linked one above)
 * and a disk image. Each build is a new identity to macOS, so permissions are granted again
 * after installing a new version — fine for other people's Macs, which is what it is for.
 */
function packageMacDist() {
  const DIST = path.join(OUT_DIR, 'dist');
  const APP = path.join(DIST, `${NAME}.app`);
  step('self-contained app for the disk image');
  const electronApp = path.join(path.dirname(require.resolve('electron/package.json')), 'dist/Electron.app');
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  run('ditto', [electronApp, APP]);
  const plist = path.join(APP, 'Contents/Info.plist');
  for (const [key, value] of [
    ['CFBundleName', NAME],
    ['CFBundleDisplayName', NAME],
    ['CFBundleIdentifier', 'local.viture-open-walker'],
    ['CFBundleShortVersionString', VERSION],
    ['CFBundleVersion', VERSION],
    ['NSCameraUsageDescription', 'Viture Open Walker uses the camera only for hand tracking (point and pinch), when you turn on Hands. Video stays on this Mac.'],
  ]) {
    run('plutil', ['-replace', key, '-string', value, plist]);
  }
  rmSync(path.join(APP, 'Contents/Resources/default_app.asar'), { force: true });
  copyAppFiles(path.join(APP, 'Contents/Resources/app'));
  // The native helpers built above (packageMac): the glasses' pose helper and the display helper.
  const helperOut = path.join(ROOT, 'helper/build');
  const helperDir = path.join(APP, 'Contents/Resources/helper');
  mkdirSync(helperDir, { recursive: true });
  for (const f of readdirSync(helperOut)) {
    const src = path.join(helperOut, f);
    if (statSync(src).isFile() && (/\.dylib$/.test(f) || !/\./.test(f))) cpSync(src, path.join(helperDir, f));
  }
  step('ad-hoc signing the self-contained app');
  run('codesign', ['--force', '--deep', '--sign', '-', APP]);
  run('codesign', ['--verify', '--deep', '--strict', APP]);
  step('disk image');
  const dmg = macDiskImage({ name: NAME, version: VERSION, app: APP, outDir: OUT_DIR });
  console.log(`\n[package] done: ${path.relative(ROOT, dmg)}`);
  console.log('  Open it, drag the app to Applications. Not notarized: the first time, right-click the app → Open.');
}

function packageMac() {
  const APP = path.join(OUT_DIR, `${NAME}.app`);
  const APP_RES = path.join(APP, 'Contents/Resources/app');
  // codesign prints its details on stderr.
  const cdhash = () => spawnSync('codesign', ['-dvvv', APP], { encoding: 'utf8' }).stderr.match(/CDHash=(\w+)/)?.[1] ?? null;

  step('building native helpers');
  run('node', [path.join(ROOT, 'helper/build.mjs')]);

  // Everything inside the bundle is derived from these, so identical inputs give an identical bundle.
  const loader = [
    '// Linked build: run the app code from the repository, so rebuilding the code',
    '// never changes this signed bundle (and macOS keeps its permissions).',
    `process.env.VOW_APP_ROOT = ${JSON.stringify(APP_DIR)};`,
    `require(${JSON.stringify(path.join(APP_DIR, 'dist-electron/main.cjs'))});`,
    '',
  ].join('\n');
  const pkg = JSON.stringify({ name: 'viture-open-walker', version: '1.0.0', main: 'loader.cjs', electron: electronVersion }, null, 2) + '\n';

  const upToDate =
    !force &&
    existsSync(path.join(APP_RES, 'loader.cjs')) &&
    readFileSync(path.join(APP_RES, 'loader.cjs'), 'utf8') === loader &&
    readFileSync(path.join(APP_RES, 'package.json'), 'utf8') === pkg;

  const before = existsSync(APP) ? cdhash() : null;
  if (upToDate) {
    step('app bundle unchanged (code runs from the repo) — not touching it');
  } else {
    step('creating the app bundle');
    const electronApp = path.join(path.dirname(require.resolve('electron/package.json')), 'dist/Electron.app');
    rmSync(APP, { recursive: true, force: true });
    mkdirSync(OUT_DIR, { recursive: true });
    run('ditto', [electronApp, APP]); // ditto keeps framework symlinks intact
    const plist = path.join(APP, 'Contents/Info.plist');
    for (const [key, value] of [
      ['CFBundleName', NAME],
      ['CFBundleDisplayName', NAME],
      ['CFBundleIdentifier', 'local.viture-open-walker'],
      // Electron's own string is generic; macOS shows this in the camera prompt (Hands toggle).
      ['NSCameraUsageDescription', 'Viture Open Walker uses the camera only for hand tracking (point and pinch), when you turn on Hands. Video stays on this Mac.'],
    ]) {
      run('plutil', ['-replace', key, '-string', value, plist]);
    }
    rmSync(path.join(APP, 'Contents/Resources/default_app.asar'), { force: true });
    mkdirSync(APP_RES, { recursive: true });
    writeFileSync(path.join(APP_RES, 'package.json'), pkg);
    writeFileSync(path.join(APP_RES, 'loader.cjs'), loader);
    step('ad-hoc signing the bundle');
    run('codesign', ['--force', '--deep', '--sign', '-', APP]);
  }
  run('codesign', ['--verify', '--deep', '--strict', APP]);

  const after = cdhash();
  console.log(`\n[package] done: ${path.relative(ROOT, APP)}`);
  console.log(`  code identity (cdhash): ${after}`);
  if (before && before === after) console.log('  ✓ same identity as before: existing permissions still apply');
  else if (before) console.log('  ⚠ identity changed: re-grant Screen Recording and Accessibility (toggle off/on in System Settings)');
  else console.log('  first build: grant Screen Recording and Accessibility on first launch');
  console.log(`  Uses the code in ${path.relative(ROOT, APP_DIR) || '.'}/ and helper/build/ — keep the repository where it is.`);
  console.log('  Open it with:  open "app/release/Viture Open Walker.app"');
}

/**
 * Windows: a self-contained folder (no installer, nothing linked to the repository):
 *   Viture Open Walker.exe            Electron, renamed
 *   resources/app/                    package.json, dist/, dist-electron/, assets/
 *   resources/helper/                 viture-pose-helper.exe + the VITURE SDK DLLs
 * Unsigned, so SmartScreen warns on first launch ("More info" → "Run anyway").
 */
async function packageWindows() {
  const arch = process.platform === 'win32' ? process.arch : 'x64';
  const DIR = path.join(OUT_DIR, `${NAME}-win32-${arch}`);
  const HELPER_OUT = path.join(ROOT, 'helper/build');
  const helperExe = path.join(HELPER_OUT, 'viture-pose-helper.exe');

  if (!noHelper) {
    step('building the Windows helper');
    const args = [path.join(ROOT, 'helper/build.mjs'), ...(process.platform === 'win32' ? [] : ['--win'])];
    const r = spawnSync('node', args, { stdio: 'inherit' });
    if (r.status !== 0 || !existsSync(helperExe)) {
      console.error('[package] the Windows helper did not build (see above). Fix that (SDK_DIR, CMake/MinGW),');
      console.error('          or package without it (no glasses tracking): npm run package -- --win --no-helper');
      process.exit(1);
    }
  }

  step(`Electron ${electronVersion} for Windows ${arch}`);
  const electronDir = await windowsElectron(arch);

  step(`assembling ${path.relative(ROOT, DIR)}`);
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  cpSync(electronDir, DIR, { recursive: true });
  renameSync(path.join(DIR, 'electron.exe'), path.join(DIR, `${NAME}.exe`));
  rmSync(path.join(DIR, 'resources/default_app.asar'), { force: true });

  const res = path.join(DIR, 'resources');
  copyAppFiles(path.join(res, 'app'));

  if (!noHelper) {
    const helperDir = path.join(res, 'helper');
    mkdirSync(helperDir, { recursive: true });
    for (const f of readdirSync(HELPER_OUT).filter((f) => /\.(exe|dll)$/i.test(f))) cpSync(path.join(HELPER_OUT, f), path.join(helperDir, f));
  }

  const zip = `${DIR}.zip`;
  rmSync(zip, { force: true });
  const name = path.basename(DIR);
  let zipped = true;
  try {
    if (process.platform === 'win32') run('tar', ['-a', '-c', '-f', zip, name], { cwd: OUT_DIR }); // bsdtar, Windows 10+
    else if (process.platform === 'darwin') run('ditto', ['-c', '-k', '--keepParent', DIR, zip]);
    else run('zip', ['-qry', zip, name], { cwd: OUT_DIR });
  } catch {
    zipped = false;
  }

  let setup = null;
  if (!noInstaller && (wantInstaller || hasMakensis())) {
    if (!hasMakensis()) {
      console.error('[package] --installer: makensis (NSIS) is not installed (Windows: nsis.sourceforge.io; macOS: brew install makensis; Linux: apt install nsis)');
      process.exit(1);
    }
    step('the installer (NSIS)');
    setup = windowsInstaller({ name: NAME, version: VERSION, dir: DIR, outDir: OUT_DIR });
  }

  const mb = (p) => `${(statSync(p).size / 1e6).toFixed(0)} MB`;
  console.log(`\n[package] done: ${path.relative(ROOT, DIR)}${zipped ? `  (+ .zip, ${mb(zip)})` : ''}`);
  if (setup) console.log(`  Installer: ${path.relative(ROOT, setup)} (${mb(setup)}): installs for this user, Start menu, uninstall in Settings → Apps.`);
  else console.log('  No installer: install NSIS (makensis) to get one too.');
  console.log(`  Run "${NAME}.exe" in that folder (unsigned: SmartScreen asks once — More info → Run anyway).`);
  console.log(
    noHelper
      ? '  Packaged without the helper: simulated head, no glasses tracking.'
      : '  Includes viture-pose-helper.exe and the VITURE SDK DLLs — check the SDK licence before sharing it.',
  );
}

/** Electron's Windows runtime folder: this install's on Windows, else downloaded (cached) and unpacked. */
async function windowsElectron(arch) {
  if (process.platform === 'win32') return path.join(path.dirname(require.resolve('electron/package.json')), 'dist');
  const dir = path.join(OUT_DIR, `.electron-v${electronVersion}-win32-${arch}`);
  if (existsSync(path.join(dir, 'electron.exe'))) return dir;
  // @electron/get comes with the electron package (it downloads Electron on npm install).
  const fromElectron = createRequire(require.resolve('electron/package.json'));
  const { downloadArtifact } = await import(pathToFileURL(fromElectron.resolve('@electron/get')).href);
  const zip = await downloadArtifact({ version: electronVersion, platform: 'win32', arch, artifactName: 'electron' });
  console.log(`[package] unpacking ${zip}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (has('unzip', ['-v'])) run('unzip', ['-q', zip, '-d', dir]);
  else run('tar', ['-xf', zip, '-C', dir]); // bsdtar (macOS) reads zip files
  return dir;
}
