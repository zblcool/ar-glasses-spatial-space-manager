// `npm run test:e2e [-- what...]`: start the Vite dev server, run the end-to-end tests in headless
// Chromium, stop the server; exits non-zero if anything failed.
//
//   what:  spatial · keys · journey · haul (default: all four, in that order; spatial: the curved display; haul: the three loads, then the queue and berm rules)
//          or journey sections: rules · realism · drills · excavator · hydraulics · statics · weighing · monitor · bucket · earth · grade · face · shift · loading · trench · batter · exrules · exfeel · walkaround · aar · trainees · quiz · scenario · live · workspace · android · product · room · review · hung · perf · stage · modes · truck · mix · pad · assess · tipped · site · menu · tour · haulreset
//   --url=http://localhost:5173/   use a dev server that is already running instead of starting one
//   VOW_HAUL_CYCLES=1              fewer loads in the haul test (default 3)
//   VOW_TEST_GPU=1                 WebGL on the GPU instead of SwiftShader
//   VOW_UPDATE_SILHOUETTES=1       rewrite the machines' silhouette baseline (tests/e2e/silhouettes.json) after a deliberate change
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dumpRules, haul } from './haul.mjs';
import { SECTIONS, journey } from './journey.mjs';
import { keys } from './keys.mjs';
import { Report, launch } from './lib.mjs';
import { spatial } from './spatial.mjs';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const urlArg = args.find((a) => a.startsWith('--url='))?.slice(6);
const what = args.filter((a) => !a.startsWith('--'));
const sections = what.filter((w) => w in SECTIONS);
const suites = what.filter((w) => !(w in SECTIONS));
for (const s of suites) {
  if (!['spatial', 'keys', 'journey', 'haul'].includes(s)) {
    console.error(`Unknown test "${s}": spatial, keys, journey, haul, or a journey section (${Object.keys(SECTIONS).join(', ')})`);
    process.exit(2);
  }
}
const want = (s) => (!suites.length && !sections.length) || suites.includes(s) || (s === 'journey' && sections.length > 0);

// A whole run takes about 150 min in software WebGL (with the excavator's sections); give up on a hang after 240 min.
const guard = setTimeout(() => {
  console.error('e2e: timed out');
  process.exit(3);
}, 240 * 60000);
guard.unref();

let server = null;
let url = urlArg;
if (!url) {
  const { createServer } = await import('vite');
  server = await createServer({ configFile: path.join(APP_DIR, 'vite.config.ts'), logLevel: 'warn', server: { port: 5180, strictPort: false } });
  await server.listen();
  url = server.resolvedUrls.local[0];
}
console.log(`e2e: renderer at ${url}`);

const reports = [];
const t0 = Date.now();
const browser = await launch();
try {
  if (want('spatial')) {
    const r = new Report('spatial');
    reports.push(r);
    await spatial(browser, url, r);
  }
  if (want('keys')) {
    const r = new Report('keys');
    reports.push(r);
    await keys(browser, url, r);
  }
  if (want('journey')) {
    const r = new Report('journey');
    reports.push(r);
    await journey(browser, url, r, sections);
  }
  if (want('haul')) {
    const r = new Report('haul');
    reports.push(r);
    await haul(browser, url, r, Math.max(1, Math.min(3, +(process.env.VOW_HAUL_CYCLES || 3))));
    await dumpRules(browser, url, r);
  }
} catch (e) {
  const r = new Report('run');
  reports.push(r);
  r.check(false, `the run finished (${String(e).slice(0, 300)})`);
} finally {
  await browser.close();
  await server?.close();
}

const failed = reports.flatMap((r) => r.failed.map((f) => `${r.name}: ${f}`));
const passed = reports.reduce((a, r) => a + r.passed, 0);
console.log(`\ne2e: ${passed} passed, ${failed.length} failed · ${((Date.now() - t0) / 60000).toFixed(1)} min`);
for (const f of failed) console.log(`  FAIL ${f}`);
process.exit(failed.length ? 1 : 0);
