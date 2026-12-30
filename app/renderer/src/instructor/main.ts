/**
 * The instructor's console: a window on the laptop's own screen while the
 * trainee is in the Dozer Cab on the glasses. It shows the run live (a map
 * with the machine, where the operator is looking, people, crest edges, the
 * score and every deduction) and sends things into it: people walking into
 * blind spots, faults, fog and night, drills, a message, a site survey.
 *
 * It talks to the cab through window.vow (Electron's main process relays it;
 * in a plain browser, a BroadcastChannel to the cab's tab).
 */
import type { Mark, Note, RunEvent, RunRecord } from '../scene/mine/assessment';
import type { ConsoleMessage, InstructorCommand, MineSnapshot } from '../scene/mine/MineScene';
import { shiftReportCsv, shiftReportHtml } from '../scene/mine/shift';
import { COURSE_IDS, STAGES, STAGE_LABEL, backupFile, duration, exportRecord, progress, readBackup, trend, type BookData, type Course, type CourseDef, type Settings, type Trainee } from '../scene/mine/trainees';
import { SAMPLE_SITES } from '../scene/mine/site/samples';
import { FAULTS, LIBRARY, SAMPLES, WEATHERS, blank, clock as mmss, describe, fileName, library as savedIn, parse as parseScenario, type Scenario, type ScenarioAction } from '../scene/mine/scenario';
import { VEHICLE_SCRIPTS } from '../scene/mine/lightvehicle';
import { APP_VERSION, appStore, inElectron, reportErrors, vow } from '../vow';
import './style.css';

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const send = (c: InstructorCommand) => vow.sendInstructorCommand(c);
reportErrors('console');
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(1)}°`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

document.querySelector('#app')!.innerHTML = `
<header>
  <div class="brand"><b>VOW</b> Instructor console <span class="sub">Dozer Cab</span> <span id="ver" class="sub" title="This version (its update notes: CHANGELOG.md)">v${APP_VERSION}</span></div>
  <div id="site" class="site">—</div>
  <div id="link" class="link off">waiting for the cab…</div>
</header>
<main>
  <section class="mapwrap">
    <canvas id="map"></canvas>
    <div class="maptools">
      <button id="follow" class="on" title="Keep the machine in the middle">Follow</button>
      <button id="whole" title="The whole site">Whole site</button>
      <button id="refresh" title="Fetch the ground again (pushed soil)">Refresh map</button>
    </div>
    <div class="legend">
      <span><i class="dot dozer"></i>Dozer or truck · cone: where the operator looks</span>
      <span><i class="dot crest"></i>Crest edge</span>
      <span><i class="dot person"></i>Person (green · amber · red: distance)</span>
      <span><i class="dot machine"></i>Truck / excavator</span>
    </div>
    <div id="hud" class="hud"></div>
  </section>
  <aside>
    <div class="card" id="lcard">
      <h2>Operator's view <span id="lsub" class="sub">what the trainee sees, live</span></h2>
      <div class="row">
        <button id="live" class="toggle" title="The operator's view, a few pictures a second, with where they look">Watch live</button>
        <button id="rec" disabled title="Record the live view (with the gaze and the clock on it) as a clip to show other trainees">● Record</button>
        <button id="clipplay" class="quiet" disabled title="Play the last clip recorded here">Play last clip</button>
      </div>
      <div id="lwrap" class="lwrap" hidden>
        <canvas id="lcv" title="Click: a marker there in the operator's view, and they are told where to look"></canvas>
      </div>
      <div id="llook" class="llook"></div>
      <div id="lclip" class="lclip"></div>
      <video id="lvideo" class="lvideo" controls hidden></video>
    </div>
    <div class="card" id="tcard">
      <h2>Trainee <span id="tsub" class="sub"></span></h2>
      <div class="row">
        <select id="tsel" title="Who is in the seat: their drills, runs and time are logged, and the course's gates apply"></select>
        <button id="tdel" class="quiet" title="Remove this trainee and their log (click twice)">Remove</button>
      </div>
      <div class="row">
        <input id="tname" placeholder="New trainee: full name" maxlength="60" />
        <input id="temp" class="narrow" placeholder="Employee no." maxlength="30" />
        <button id="tadd">Add</button>
      </div>
      <div id="tbody" hidden>
        <div id="tcourses" class="tcourses"></div>
        <div id="tblocked" class="tblocked"></div>
        <div class="label tlegend">Scores over time <span><i class="lg run"></i>Assessed run</span><span><i class="lg drill"></i>Drill</span><span><i class="lg pass"></i>Pass ${75}</span></div>
        <svg id="ttrend" class="ttrend" viewBox="0 0 400 150" role="img" aria-label="Scores over time"></svg>
        <ol id="tlog" class="tlog"></ol>
        <div class="row">
          <button id="texp-dozer" title="The dozer course's training record: a page to print and sign, and a CSV">Export dozer record</button>
          <button id="texp-truck" title="The truck course's training record: a page to print and sign, and a CSV">Export truck record</button>
          <button id="texp-excavator" title="The excavator course's training record: the quiz, the three drills, the assessed shifts; a page to print and sign, and a CSV">Export excavator record</button>
        </div>
        <div id="texpd" class="texpd"></div>
      </div>
      <div class="row tbackup">
        <button id="tbak" class="quiet small" title="Save every trainee and their log to one file (to keep, or to take to another computer)">Back up trainees…</button>
        <button id="timp" class="quiet small" title="Bring trainees in from a backup or another computer's book: nothing here is lost, logs are combined">Import…</button>
        <input id="timpf" type="file" accept=".json,application/json" hidden />
        <span id="tbakd" class="texpd"></span>
      </div>
      <details id="tset">
        <summary>Training record details (go on every export)</summary>
        <div class="tsetgrid">
          <label>Competent person (instructor)<input data-set="instructor" maxlength="120" /></label>
          <label>Responsible for H&amp;S training<input data-set="responsible" maxlength="120" /></label>
          <label>Mine or contractor<input data-set="mine" maxlength="120" /></label>
          <label>MSHA mine / contractor ID<input data-set="mineId" maxlength="120" /></label>
          <label class="wide">Location of training<input data-set="location" maxlength="120" /></label>
        </div>
      </details>
    </div>
    <div class="card">
      <h2>Assessed run</h2>
      <div class="row">
        <input id="operator" placeholder="Operator name" maxlength="40" />
        <button id="assess" class="primary">Start run</button>
      </div>
      <div id="score" class="score"><span class="big">—</span><span class="phase">No run yet. Start one, then watch the pre-start checks tick off.</span></div>
      <ul id="checks" class="checks"></ul>
      <div class="row">
        <button id="save">Save record</button>
        <button id="replay">Replay last run</button>
        <button id="open">Replay a file…</button>
        ${inElectron ? '<button id="runs">Runs folder</button>' : ''}
      </div>
      <div class="label">Instructor's notes <span id="notewhen"></span></div>
      <div class="row">
        <input id="note" placeholder="A note at this moment, e.g. Good look back before reversing" maxlength="200" />
        <button id="addnote" title="Pinned to the run's clock: it shows on the replay's timeline and in the saved record">Add note</button>
      </div>
      <ul id="notes" class="notes"></ul>
      <ol id="events" class="events"></ol>
    </div>
    <div class="card" id="shcard">
      <h2>Excavator shift <span id="shsub" class="sub">not started</span></h2>
      <div class="row">
        <button id="shgo" title="Put the trainee on the excavator's shift: the walk-around, the start-up, the travel to the face, the set-up, the loading, the trench and its backfill, the batter, the shutdown, each stage scored">Start shift</button>
        <button id="shsave" disabled title="The last shift's (or drill's) report, each stage's score, time and points off: a page and a spreadsheet, kept with the training records">Save report</button>
        <button id="shreplay" disabled title="The last shift (or drill) played back in the cab: the machine as it moved, the stages' starts and each point off on the timeline below">Replay</button>
      </div>
      <div id="shsaved" class="sub"></div>
      <div id="shpass" class="sub"></div>
      <ol id="shstages" class="shstages"></ol>
      <ul id="shchecks" class="checks"></ul>
      <div id="shhint" class="shhint"></div>
      <ul id="shmarks" class="shmarks"></ul>
      <ul id="shrules" class="shrules" hidden title="The safety rules broken in it so far, the last first: each points off the stage it was in; a critical one fails it"></ul>
    </div>
    <div id="aar" class="card" hidden>
      <h2>After-action review <span id="aarsub" class="sub"></span></h2>
      <div id="tl" class="timeline" title="Click or drag to go to that moment · a mark: 3 s before it">
        <div class="tlbar"><div id="tlfill" class="tlfill"></div></div>
        <div id="tlmarks"></div>
        <div id="tlhead" class="tlhead"></div>
      </div>
      <div class="row tlctl">
        <button id="tlprev" title="The previous deduction or note (↑ in the cab)">⏮ Mark</button>
        <button id="tlback" title="Back 5 s (← in the cab)">−5 s</button>
        <button id="tlplay" class="primary">Pause</button>
        <button id="tlfwd" title="On 5 s (→ in the cab)">+5 s</button>
        <button id="tlnext" title="The next deduction or note (↓ in the cab)">Mark ⏭</button>
        <select id="tlrate" title="Playback speed (R in the cab)">
          <option value="0.5">0.5×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option>
        </select>
      </div>
      <div id="tlnow" class="tlnow"></div>
    </div>
    <div class="card">
      <h2>Inject</h2>
      <div class="label">A person walks in</div>
      <div class="row wrap">
        <button data-worker="rear">Behind</button>
        <button data-worker="left">Left blind spot</button>
        <button data-worker="right">Right side</button>
        <button data-worker="front">In front</button>
        <button data-worker="path">Across the path</button>
      </div>
      <div class="label">A light vehicle drives in</div>
      <div class="row wrap">
        <button data-vehicle="cross">Across the path</button>
        <button data-vehicle="oncoming">Head-on</button>
        <button data-vehicle="behind">Into the blind spot behind</button>
        <button id="clear" class="quiet">Clear people and vehicles</button>
      </div>
      <div class="label">Faults</div>
      <div class="row wrap">
        <button id="hyd" class="toggle">Hydraulic leak</button>
        <button id="heat" class="toggle">Engine overheat</button>
        <button id="brk" class="toggle">Brake fade</button>
      </div>
      <div class="label">Conditions</div>
      <div class="row wrap">
        <button id="fog" class="toggle">Fog</button>
        <button id="rain" class="toggle">Rain (slippery)</button>
        <button id="dust" class="toggle">Dust</button>
        <button id="dusk" class="toggle">Dusk</button>
        <button id="night" class="toggle">Night</button>
        <button id="detect" class="toggle">Proximity detection</button>
      </div>
      <div class="label">Message to the cab</div>
      <div class="row">
        <input id="msg" placeholder="e.g. Stop. Walk around the machine." maxlength="90" />
        <button id="sendmsg">Send</button>
      </div>
    </div>
    <div class="card" id="scard">
      <h2>Scenario <span id="ssub" class="sub">set up a session, save it, run it again</span></h2>
      <div id="snow" class="snow" hidden></div>
      <div class="row">
        <select id="slib" title="Ready-made and saved scenarios"></select>
        <button id="sopen" class="quiet" title="Load a scenario file (.json)">Open file…</button>
        <input id="sfile" type="file" accept=".json,application/json" hidden />
      </div>
      <div class="row"><input id="sname" placeholder="Scenario name" maxlength="80" /></div>
      <textarea id="snotes" rows="2" maxlength="2000" placeholder="For the instructor: what it trains, what to watch"></textarea>
      <div class="row wrap sconds">
        <label>Machine <select id="smach"><option value="">as it is</option><option value="dozer">Dozer</option><option value="truck">Truck</option></select></label>
        <label>Weather <select id="sweather"></select></label>
        <label><input id="sdusk" type="checkbox" /> Dusk</label>
        <label><input id="snight" type="checkbox" /> Night</label>
        <label><input id="sdetect" type="checkbox" checked /> Proximity detection</label>
      </div>
      <div class="label">Events <small>· seconds after the scenario starts</small></div>
      <ol id="sevents" class="sevents"></ol>
      <div class="row wrap sadd">
        <input id="sat" type="number" min="0" max="3600" step="5" value="30" title="Seconds after the start" />
        <select id="sact"></select>
        <input id="stext" placeholder="Message to the cab" maxlength="200" hidden />
        <button id="sadd">Add</button>
      </div>
      <div class="row wrap">
        <button id="srun">Run</button>
        <button id="sstop" class="quiet">Stop</button>
        <button id="stable" class="toggle" disabled title="Open the Holo Room on the glasses first (control center: Holo Room)">Show on the table</button>
        <button id="ssave">Save</button>
        <button id="snew" class="quiet">New</button>
        <button id="sdel" class="quiet" hidden>Delete from the list</button>
      </div>
      <div id="smsg" class="smsg"></div>
    </div>
    <div class="card">
      <h2>Rules <span class="sub">what an assessed run marks · click to switch off</span></h2>
      <div id="rules" class="row wrap rules"></div>
    </div>
    <div class="card">
      <h2>Machine <button id="swap" class="quiet small" title="Put the trainee in the other machine">Switch to the truck</button></h2>
      <dl id="machine" class="machine"></dl>
    </div>
    <div class="card">
      <h2>Drills &amp; site</h2>
      <div class="row">
        <select id="drill"></select>
        <button id="drillgo">Start drill</button>
        <button id="reset" class="quiet">Machine to start</button>
      </div>
      <div class="label">Import a site survey (GeoTIFF DEM · point cloud XYZ / CSV / PLY · LandXML TIN)</div>
      <div id="samples" class="row wrap"></div>
      <div class="row">
        <button id="sitefile">Load a survey file…</button>
        <button id="pit" class="quiet">Built-in open pit</button>
      </div>
    </div>
  </aside>
</main>`;

// ---- state -------------------------------------------------------------------

let snap: MineSnapshot | null = null;
let lastAt = 0;
const trail: Array<[number, number]> = [];
let lastTrail = 0;
/** The whole site's map (hillshade) and the latest close-up round the machine. */
interface Layer {
  canvas: HTMLCanvasElement;
  cx: number;
  cz: number;
  half: number;
}
let siteLayer: Layer | null = null;
let patchLayer: Layer | null = null;
let siteName = '';

const view = { cx: 0, cz: 0, scale: 2, follow: true };

// ---- messages from the cab -----------------------------------------------------

vow.onInstructorState((m) => {
  const msg = m as ConsoleMessage;
  if (!msg || typeof msg !== 'object') return;
  lastAt = performance.now();
  if (msg.kind === 'snapshot') {
    snap = msg.snap;
    const d = snap.dozer;
    if (snap.t - lastTrail > 0.5 || snap.t < lastTrail) {
      if (snap.t < lastTrail) trail.length = 0;
      lastTrail = snap.t;
      trail.push([d.x, d.z]);
      if (trail.length > 3000) trail.splice(0, trail.length - 3000);
    }
    panels();
    // The trainees' book: asked for again when the cab's is newer (at most once a second).
    if (snap.book !== bookVersion && performance.now() - bookAsked > 1000) {
      bookAsked = performance.now();
      send({ type: 'trainees' });
    }
    traineeLive(snap);
  } else if (msg.kind === 'frame') {
    liveFrame(msg);
  } else if (msg.kind === 'imported') {
    $('#tbakd').textContent = msg.text;
    $('#tbakd').classList.toggle('bad', !msg.ok);
  } else if (msg.kind === 'trainees') {
    book = msg.book;
    courseDefs = msg.courses;
    bookVersion = msg.version;
    renderTrainees();
  } else if (msg.kind === 'map') {
    const layer = { canvas: shade(msg.heights, msg.n, msg.half), cx: msg.cx, cz: msg.cz, half: msg.half };
    if (msg.whole) {
      siteLayer = layer;
      patchLayer = null;
      if (msg.site !== siteName) {
        siteName = msg.site;
        trail.length = 0;
        fitWhole();
      }
      $('#site').textContent = msg.site;
    } else patchLayer = layer;
  }
});
send({ type: 'map' });

/** Hillshade coloured by height, contours every 2 m (0.5 m close up). */
function shade(h: number[], n: number, half: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const img = g.createImageData(n, n);
  let lo = Infinity;
  let hi = -Infinity;
  for (const y of h) {
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  const cell = (2 * half) / n;
  const step = half >= 100 ? 5 : 1;
  const at = (i: number, j: number) => h[Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const y = at(i, j);
      const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * cell);
      const dz = (at(i, j + 1) - at(i, j - 1)) / (2 * cell);
      // Light from the north-west, high.
      const len = Math.hypot(dx, dz, 1);
      const lit = Math.max(0, (dx * 0.5 + dz * 0.5 + 1) / len / 1.22);
      const t = hi > lo ? (y - lo) / (hi - lo) : 0.5;
      // Low: dark ochre; high: pale sand.
      let r = 92 + 120 * t;
      let gg = 74 + 100 * t;
      let b = 58 + 74 * t;
      const k = 0.45 + 0.75 * lit;
      r *= k;
      gg *= k;
      b *= k;
      const band = Math.floor(y / step);
      if (band !== Math.floor(at(i + 1, j) / step) || band !== Math.floor(at(i, j + 1) / step)) {
        r = r * 0.72;
        gg = gg * 0.72;
        b = b * 0.72;
      }
      const q = (j * n + i) * 4;
      img.data[q] = r;
      img.data[q + 1] = gg;
      img.data[q + 2] = b;
      img.data[q + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ---- the map -------------------------------------------------------------------

const cv = $<HTMLCanvasElement>('#map');
const ctx = cv.getContext('2d')!;

function fitWhole(): void {
  const l = siteLayer;
  if (!l) return;
  view.cx = l.cx;
  view.cz = l.cz;
  view.scale = Math.min(cv.clientWidth, cv.clientHeight) / (2 * l.half);
  setFollow(false);
}

function setFollow(on: boolean): void {
  view.follow = on;
  $('#follow').classList.toggle('on', on);
}

function draw(): void {
  requestAnimationFrame(draw);
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#14181b';
  ctx.fillRect(0, 0, W, H);
  if (snap && view.follow) {
    view.cx += (snap.dozer.x - view.cx) * 0.15;
    view.cz += (snap.dozer.z - view.cz) * 0.15;
  }
  const s = view.scale;
  const X = (x: number) => W / 2 + (x - view.cx) * s;
  const Y = (z: number) => H / 2 + (z - view.cz) * s;
  ctx.imageSmoothingEnabled = true;
  for (const l of [siteLayer, patchLayer]) {
    if (!l) continue;
    ctx.drawImage(l.canvas, X(l.cx - l.half), Y(l.cz - l.half), 2 * l.half * s, 2 * l.half * s);
  }
  // Scale bar.
  const bar = [5, 10, 20, 50, 100, 200].find((m) => m * s > 70) ?? 500;
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.fillRect(12, H - 34, bar * s + 16, 24);
  ctx.fillStyle = '#e8e2d6';
  ctx.fillRect(20, H - 18, bar * s, 3);
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(`${bar} m`, 22, H - 22);
  ctx.fillText('N ↑', W - 36, 20);
  if (!snap) return;
  // Crest edges.
  ctx.fillStyle = '#ff4b3e';
  for (let i = 0; i < snap.edges.length; i += 2) {
    ctx.beginPath();
    ctx.arc(X(snap.edges[i]), Y(snap.edges[i + 1]), Math.max(1.5, 0.6 * s), 0, Math.PI * 2);
    ctx.fill();
  }
  // Trail.
  if (trail.length > 1) {
    ctx.strokeStyle = 'rgba(255, 210, 80, .55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    trail.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))));
    ctx.stroke();
  }
  // Deductions where they happened.
  for (const e of snap.assessment?.events ?? []) {
    if (e.severity === 'info') continue;
    ctx.fillStyle = e.severity === 'critical' || e.severity === 'major' ? '#ff4b3e' : '#ffb21a';
    ctx.fillRect(X(e.x) - 3, Y(e.z) - 3, 6, 6);
  }
  // Machines.
  for (const m of snap.machines) {
    ctx.fillStyle = '#9aa3a8';
    ctx.fillRect(X(m.x) - 3.5 * s, Y(m.z) - 3.5 * s, 7 * s, 7 * s);
  }
  // The dozer: body, blade, the operator's gaze.
  const d = snap.dozer;
  ctx.save();
  ctx.translate(X(d.x), Y(d.z));
  ctx.rotate(-d.yaw);
  const k = Math.max(s, 2.2);
  // Gaze: 70-degree cone, 30 m.
  const g = snap.head.yaw;
  ctx.fillStyle = 'rgba(120, 200, 255, .22)';
  ctx.beginPath();
  ctx.moveTo(0, -0.6 * k);
  ctx.arc(0, -0.6 * k, 30 * k, -Math.PI / 2 - g - 0.6, -Math.PI / 2 - g + 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f2c230';
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 1;
  if (snap.machine === 'truck') {
    // The articulated truck from its middle: the front unit ahead, the body behind.
    ctx.fillRect(-1.7 * k, -6 * k, 3.4 * k, 4.6 * k);
    ctx.strokeRect(-1.7 * k, -6 * k, 3.4 * k, 4.6 * k);
    ctx.fillStyle = snap.truck.payload > 0.5 ? '#8d7a66' : '#d9a514';
    ctx.fillRect(-1.7 * k, -0.6 * k, 3.4 * k, 6.4 * k);
    ctx.strokeRect(-1.7 * k, -0.6 * k, 3.4 * k, 6.4 * k);
  } else {
    ctx.fillRect(-1.6 * k, -2.9 * k, 3.2 * k, 6.4 * k);
    ctx.strokeRect(-1.6 * k, -2.9 * k, 3.2 * k, 6.4 * k);
    ctx.fillStyle = '#d9a514';
    ctx.fillRect(-2.2 * k, -5 * k, 4.4 * k, 0.9 * k);
  }
  ctx.restore();
  // People and their distance rings.
  for (const w of snap.workers) {
    const col = w.state === 'down' ? '#000' : w.level >= 2 ? '#ff4b3e' : w.level >= 1 ? '#ffb21a' : '#4be08a';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(X(w.x), Y(w.z), Math.max(4, 0.8 * s), 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(w.state === 'down' ? `${w.name} · STRUCK` : w.name, X(w.x) + 8, Y(w.z) - 6);
  }
  // Light vehicles: a white box the pickup's size (at least a few pixels), its beacon amber.
  for (const lv of snap.vehicles) {
    ctx.save();
    ctx.translate(X(lv.x), Y(lv.z));
    ctx.rotate(-lv.yaw);
    const k = Math.max(s, 1.6);
    ctx.fillStyle = '#eef0f0';
    ctx.strokeStyle = '#ffae22';
    ctx.lineWidth = 2;
    ctx.fillRect(-1 * k, -2.7 * k, 2 * k, 5.4 * k);
    ctx.strokeRect(-1 * k, -2.7 * k, 2 * k, 5.4 * k);
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(lv.state === 'yield' ? `${lv.name} · giving way` : lv.name, X(lv.x) + 10, Y(lv.z) - 8);
  }
  // Signal.
  const age = (performance.now() - lastAt) / 1000;
  const link = $('#link');
  link.classList.toggle('off', age > 2);
  link.textContent = age > 2 ? 'no signal from the cab (is the Dozer Cab open?)' : `live · ${clock(snap.t)}`;
}
requestAnimationFrame(draw);

cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * 0.0015);
  // Keep the point under the mouse where it is.
  const r = cv.getBoundingClientRect();
  const mx = (e.clientX - r.left - r.width / 2) / view.scale + view.cx;
  const mz = (e.clientY - r.top - r.height / 2) / view.scale + view.cz;
  view.scale = Math.max(0.3, Math.min(40, view.scale * f));
  view.cx = mx - (e.clientX - r.left - r.width / 2) / view.scale;
  view.cz = mz - (e.clientY - r.top - r.height / 2) / view.scale;
});
let drag: { x: number; y: number; cx: number; cz: number } | null = null;
cv.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3) setFollow(false);
  view.cx = drag.cx - (e.clientX - drag.x) / view.scale;
  view.cz = drag.cz - (e.clientY - drag.y) / view.scale;
});
cv.addEventListener('pointerup', () => (drag = null));
$('#follow').onclick = () => {
  setFollow(!view.follow);
  if (view.follow) view.scale = Math.max(view.scale, 3);
};
$('#whole').onclick = fitWhole;
$('#refresh').onclick = () => send({ type: 'map' });

// ---- panels --------------------------------------------------------------------

let drillsShown = '';
let rulesShown = '';
const limit = (tr: MineSnapshot['truck']) => `${tr.limit} km/h${tr.zone ? ` (${tr.zone})` : ''}`;
function panels(): void {
  const s = snap!;
  const d = s.dozer;
  const a = s.assessment;
  // Assessment (in the excavator: its assessed shift, the whole shift).
  const inEx = s.machine === 'excavator' && !a?.active;
  const on = !!a?.active || exShiftOn(s);
  $('#assess').textContent = on ? (inEx ? 'End shift' : 'End run') : inEx ? 'Start assessed shift' : 'Start run';
  $('#assess').classList.toggle('danger', on);
  const sc = $('#score');
  if (a) {
    const col = a.score >= 75 ? 'pass' : 'fail';
    sc.innerHTML = `<span class="big ${col}">${a.score}</span><span class="phase">${a.active ? (a.phase === 'prestart' ? 'Pre-start checks' : 'Operating') : a.passed ? 'Run over · PASS' : 'Run over · FAIL'} · ${clock(a.elapsed)}<br><small>pass mark 75</small></span>`;
    $('#checks').innerHTML = a.checks.map((c) => `<li class="${c.done ? 'done' : ''}">${c.done ? '✔' : '○'} ${esc(c.label)}${c.optional ? ' <small>(dark)</small>' : ''}</li>`).join('');
    $('#events').innerHTML = [...a.events]
      .reverse()
      .map((e: RunEvent) => `<li class="${e.severity}"><time>${clock(e.t)}</time>${e.severity === 'info' ? '' : `<b>${e.severity}</b> `}${esc(e.text)}</li>`)
      .join('');
  }
  $('#replay').textContent = s.replay ? `Stop replay (${clock(s.replay.t)} / ${clock(s.replay.duration)})` : 'Replay last run';
  ($('#replay') as HTMLButtonElement).disabled = !s.hasRecord && !s.replay;
  review(s);
  shiftPanel(s);
  // Toggles.
  $('#hyd').classList.toggle('on', s.faults.hydraulic);
  $('#heat').classList.toggle('on', s.faults.overheat);
  $('#brk').classList.toggle('on', s.faults.brakes);
  $('#fog').classList.toggle('on', s.weather.fog);
  $('#rain').classList.toggle('on', s.weather.rain);
  $('#dust').classList.toggle('on', s.weather.dust);
  $('#dusk').classList.toggle('on', !!s.weather.dusk);
  $('#night').classList.toggle('on', s.weather.night);
  scenarioLive(s);
  $('#detect').classList.toggle('on', s.detection);
  // Machine.
  const truck = s.machine === 'truck';
  $('#swap').textContent = truck ? 'Switch to the dozer' : 'Switch to the truck';
  const tr = s.truck;
  const ex = s.excavator;
  const rows: Array<[string, string, string?]> = ex
    ? [
        ['Machine', 'Excavator EX-30'],
        ['Engine', `${ex.engine} · ${ex.rpm} rpm · fuel ${Math.round(ex.fuel * 100)} %`, ex.fuel < 0.1 ? 'warn' : undefined],
        ['Lock lever', ex.locked ? 'up (controls dead)' : 'down (live)'],
        ['Tracks', ex.track > 0.05 ? `${(ex.track * 3.6).toFixed(1)} km/h · ${ex.range} range` : `still · ${ex.range} range`],
        ['Swing', `${deg(ex.swing)} ${ex.swing > 0.05 ? 'left' : ex.swing < -0.05 ? 'right' : 'ahead'}`],
        ['Bucket', `${ex.fill.toFixed(1)} m³ · ${ex.bucketT.toFixed(1)} t · teeth ${ex.teethUp.toFixed(1)} m up`, ex.track > 0.2 && ex.teethUp > 1 ? 'warn' : undefined],
        ['Load chart', ex.rated >= 0 ? `${ex.load.toFixed(1)} t of ${ex.rated.toFixed(1)} t at ${ex.radius.toFixed(1)} m` : `${ex.load.toFixed(1)} t over the tracks`, ex.rated >= 0 && ex.load > 0.2 && ex.load > ex.rated ? 'bad' : undefined],
        ['Balance', `${ex.margin.toFixed(2)} m in from the ${ex.edge}`, ex.margin < 0.12 ? 'bad' : ex.margin < 0.4 ? 'warn' : undefined],
        ['Truck on the scale', `${ex.truckT.toFixed(1)} t of ${ex.target} t`, ex.truckT > ex.target * 1.1 ? 'bad' : undefined],
        ['Oil / coolant', `${ex.oilT} °C / ${ex.coolant} °C`, ex.coolant >= 102 ? 'bad' : undefined],
        ['Lamps', ex.lamps.join(' · ') || 'none', ex.lamps.length ? 'warn' : undefined],
        ['Nearest person', ex.person === null ? 'none about' : `${ex.person.toFixed(1)} m`, ex.person !== null && ex.person < 8 ? 'bad' : ex.person !== null && ex.person < 15 ? 'warn' : undefined],
        ['Belt / lights', `${s.belt ? 'belt on' : 'NO BELT'} · lights ${s.lights ? 'on' : 'off'}`, s.belt ? undefined : 'warn'],
        ['Operator looks', `${deg(s.head.yaw)} ${s.head.yaw > 0.1 ? 'left' : s.head.yaw < -0.1 ? 'right' : 'ahead'} · view ${s.view}`],
      ]
    : truck
    ? [
        ['Machine', 'Articulated truck ADT-12'],
        ['Engine', `${d.engine} · ${Math.round(d.rpm)} rpm`],
        ['Driving', d.driving ? `yes · ${d.gear}` : 'parked'],
        ['Speed', `${(Math.abs(d.speed) * 3.6).toFixed(1)} km/h${d.speed < -0.05 ? ' reverse' : ''} · limit ${limit(tr)}`, Math.abs(d.speed) * 3.6 > tr.limit + 2 ? 'bad' : undefined],
        ['Selector / retarder', `${tr.dir} · retarder ${tr.retarder ? 'on' : 'off'}`, tr.dir === 'N' && Math.abs(d.speed) > 1.5 ? 'bad' : undefined],
        ['Payload', `${tr.payload.toFixed(1)} t of ${tr.rated} t`, tr.payload > 41.05 ? 'bad' : undefined],
        ['Body', `${deg(tr.body)}${tr.body > 0.09 && Math.abs(d.speed) > 0.6 ? ' · MOVING WITH IT UP' : ''}`, tr.body > 0.09 && Math.abs(d.speed) > 0.6 ? 'bad' : undefined],
        ['Pitch / roll', `${deg(d.pitch)} / ${deg(d.roll)}`, Math.abs(d.roll) > 0.2 ? 'bad' : Math.abs(d.roll) > 0.1 ? 'warn' : undefined],
        ['Ground', d.ground],
        ['Haul', d.cutting || '—'],
        ['Crest', Number.isFinite(s.edge) && s.edge < 30 ? `${s.edge.toFixed(1)} m` : '—', s.edge < 8 ? 'bad' : s.edge < 10 ? 'warn' : undefined],
        ['Belt / lights', `${s.belt ? 'belt on' : 'NO BELT'} · lights ${s.lights ? 'on' : 'off'}`, s.belt ? undefined : 'warn'],
        ['Operator looks', `${deg(s.head.yaw)} ${s.head.yaw > 0.1 ? 'left' : s.head.yaw < -0.1 ? 'right' : 'ahead'} · view ${s.view}`],
        ['Drill', s.drill ? `${s.drill.name} · ${Math.round(s.drill.score * 100)} %` : '—'],
      ]
    : [
    ['Engine', `${d.engine} · ${Math.round(d.rpm)} rpm`],
    ['Driving', d.driving ? `yes · ${d.gear}` : 'parked'],
    ['Speed', `${(Math.abs(d.speed) * 3.6).toFixed(1)} km/h${d.speed < -0.05 ? ' reverse' : ''}${Number.isFinite(tr.limit) ? ` · limit ${limit(tr)}` : ''}`, Math.abs(d.speed) * 3.6 > tr.limit + 2 ? 'bad' : undefined],
    ['Blade load', `${d.load.toFixed(1)} / ${d.stall.toFixed(0)} m³`, d.load > 0.9 * d.stall ? 'warn' : undefined],
    ['Blade', `${d.lift > 0 ? '+' : ''}${d.lift.toFixed(2)} m`],
    ['Ripper', d.ripper > 0.5 ? 'down' : 'up'],
    ['Pitch / roll', `${deg(d.pitch)} / ${deg(d.roll)}`, Math.abs(d.roll) > 0.26 ? 'bad' : Math.abs(d.roll) > 0.17 ? 'warn' : undefined],
    ['Ground', `${d.ground} · cutting ${d.cutting}`],
    ['Crest', Number.isFinite(s.edge) && s.edge < 30 ? `${s.edge.toFixed(1)} m` : '—', s.edge < 6.5 ? 'bad' : s.edge < 9 ? 'warn' : undefined],
    ['Belt / lights', `${s.belt ? 'belt on' : 'NO BELT'} · lights ${s.lights ? 'on' : 'off'}`, s.belt ? undefined : 'warn'],
    ['Operator looks', `${deg(s.head.yaw)} ${s.head.yaw > 0.1 ? 'left' : s.head.yaw < -0.1 ? 'right' : 'ahead'} · view ${s.view}`],
    ['Drill', s.drill ? `${s.drill.name} · ${Math.round(s.drill.score * 100)} % on grade` : '—'],
      ];
  // Rules: one switch per group (redrawn only when they change).
  const rulesKey = s.rules.map((g) => `${g.id}${g.on ? 1 : 0}`).join(' ');
  if (rulesKey !== rulesShown) {
    rulesShown = rulesKey;
    $('#rules').innerHTML = s.rules.map((g) => `<button class="toggle${g.on ? ' on' : ''}" data-rule="${g.id}" title="${g.on ? 'Marked: click to switch off' : 'Not marked: click to switch on'}">${esc(g.label)}</button>`).join('');
  }
  $('#machine').innerHTML = rows.map(([k, v, c]) => `<dt>${k}</dt><dd class="${c ?? ''}">${esc(v)}</dd>`).join('');
  const names = s.drills.join('|');
  if (names !== drillsShown) {
    drillsShown = names;
    $('#drill').innerHTML = s.drills.map((n, i) => `<option value="${i}">${i + 1}. ${esc(n)}</option>`).join('') + '<option value="-1">Free driving (no drill)</option>';
  }
}

/** The excavator's shift: its stages and their scores, the stage on now, its goals ticked, the points off. */
function shiftPanel(s: MineSnapshot): void {
  const sh = s.shift;
  $('#shgo').textContent = sh?.active ? 'End shift' : 'Start shift';
  $('#shgo').classList.toggle('danger', !!sh?.active);
  $('#shsub').textContent = !sh
    ? 'not started'
    : sh.active
      ? `${sh.name === 'Drill' ? `${{ load: 'loading', trench: 'trench', slope: 'batter' }[sh.stages[0]?.id ?? ''] ?? 'a'} drill · ` : ''}stage ${sh.stage + 1} of ${sh.of} · ${clock(sh.elapsed)}${sh.score !== null ? ` · ${sh.score} so far` : ''}`
      : sh.finished
        ? `done · ${sh.score}/100 in ${clock(sh.elapsed)}`
        : 'ended';
  $('#shstages').innerHTML = sh
    ? sh.stages
        .map((x, i) => {
          const secs = sh.report?.stages[i]?.secs;
          return `<li class="${x.state}"><span>${i + 1}. ${esc(x.title)}</span><b>${x.score ?? (x.state === 'now' ? '…' : '')}${secs !== undefined ? ` <small>${clock(secs)}</small>` : ''}</b></li>`;
        })
        .join('')
    : '<li class="empty">Walk-around, start and warm up, travel to the face, set up, load three trucks, dig the trench to grade, backfill it, trim the batter, park and shut down: each stage on the cab\'s card, scored here, the report at the end.</li>';
  ($('#shsave') as HTMLButtonElement).disabled = !sh?.report;
  const shr = $('#shreplay') as HTMLButtonElement;
  shr.disabled = !sh?.replay && !s.replay;
  shr.textContent = s.replay ? 'Stop replay' : 'Replay';
  $('#shchecks').innerHTML = (sh?.checks ?? [])
    .map((c) => `<li class="${c.done ? 'done' : c.failed ? 'failed' : ''}">${c.done ? '✔' : c.failed ? '✖' : '○'} ${esc(c.label)}${c.note ? ` <small>${esc(c.note)}</small>` : ''}</li>`)
    .join('');
  $('#shhint').textContent = sh?.active ? sh.hint : '';
  $('#shmarks').innerHTML = (sh?.marks ?? []).map((m) => `<li>${esc(m)}</li>`).join('');
  // The safety rules broken in it so far (block E13), the last first; a critical one fails it.
  const rules = s.excavator?.rules ?? [];
  $('#shrules').innerHTML = rules.map((r) => `<li class="${r.severity}"><time>${clock(r.t)}</time> <b>${r.severity}</b> ${esc(r.text)}</li>`).join('');
  $('#shrules').hidden = !rules.length;
  $('#shpass').textContent = sh?.report ? (sh.report.passed ? 'passed' : sh.report.critical ? `not passed · ${sh.report.critical}` : 'not passed (a stage under 70)') : '';
  $('#shpass').className = `sub ${sh?.report ? (sh.report.passed ? 'ok' : 'no') : ''}`;
}

// ---- trainees -------------------------------------------------------------------

let book: BookData | null = null;
let courseDefs: Record<Course, CourseDef> | null = null;
let bookVersion = -1;
let bookAsked = 0;
let removeArmed = 0;

/** The trainee in the seat (the console shows theirs). */
const seated = (): Trainee | null => (book && book.trainees.find((t) => t.id === book!.current)) ?? null;

/** The parts that change with the snapshot: what the cab last held the trainee back from. */
function traineeLive(s: MineSnapshot): void {
  const b = $('#tblocked');
  const why = s.trainee?.blocked ?? '';
  b.textContent = why ? `Held back: ${why}` : '';
  b.hidden = !why;
  $('#tsub').textContent = s.quiz
    ? s.quiz.done
      ? `theory quiz: ${s.quiz.correct} / ${s.quiz.of} · ${s.quiz.passed ? 'passed' : 'not yet'}`
      : `theory quiz on: question ${s.quiz.n} / ${s.quiz.of} · ${s.quiz.correct} right`
    : s.trainee
      ? s.trainee.line.replace(`${s.trainee.name} · `, '')
      : 'none: free practice (nothing logged)';
}

/** The trainees card, from the book (redrawn when it changes). */
function renderTrainees(): void {
  if (!book || !courseDefs) return;
  const t = seated();
  const sel = $('#tsel') as HTMLSelectElement;
  sel.innerHTML = '<option value="">— No trainee: free practice —</option>' + book.trainees.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.employee ? ` · ${esc(x.employee)}` : ''}</option>`).join('');
  sel.value = t?.id ?? '';
  ($('#tdel') as HTMLButtonElement).disabled = !t;
  $('#tbody').hidden = !t;
  for (const inp of document.querySelectorAll<HTMLInputElement>('[data-set]')) {
    if (document.activeElement !== inp) inp.value = book.settings[inp.dataset.set as keyof Settings] ?? '';
  }
  if (!t) return;
  // Each course: its three stages, done / released / to do, and the instructor's buttons.
  $('#tcourses').innerHTML = COURSE_IDS.map((cid) => {
    const c = courseDefs![cid];
    const p = progress(t, c);
    const tot = t.sessions.filter((x) => x.course === cid && x.kind === 'seat').reduce((a, x) => a + x.secs, 0);
    const chips = p.stages
      .map((st) => {
        const state = st.done ? 'done' : st.released ? 'released' : p.next === st.stage ? 'next' : 'todo';
        const icon = st.done ? '✔' : st.released ? '↷' : '○';
        // Theory: the quiz on the cab's card, or the instructor's sign-off (undone only if it was one).
        const signed = !!t.signed[`${cid}:theory`];
        const btn =
          st.stage === 'theory'
            ? st.done
              ? signed
                ? `<button class="small quiet" data-sign="${cid}:theory:0" title="Take the sign-off back">Undo</button>`
                : ''
              : `<span class="pair"><button class="small" data-quiz="${cid}" title="Put the theory quiz on the cab's card (the machine stops)">Quiz</button><button class="small quiet" data-sign="${cid}:theory:1" title="Sign theory off without the quiz (recorded with your name)">Sign off</button></span>`
            : st.done
              ? ''
              : `<button class="small quiet" data-sign="${cid}:${st.stage}:${st.released ? 0 : 1}" title="${st.released ? 'Take the release back' : 'Let the trainee past this stage unfinished (recorded)'}">${st.released ? 'Take back' : 'Release'}</button>`;
        return `<div class="stage ${state}"><span>${icon} ${STAGE_LABEL[st.stage]}</span><small title="${esc(st.detail)}">${esc(st.detail)}</small>${btn}</div>`;
      })
      .join('');
    return `<div class="tcourse"><div class="thead"><b>${esc(c.title)}</b><small>${p.next ? `next: ${STAGE_LABEL[p.next]}` : 'course complete'} · ${duration(tot)} in the simulator</small></div><div class="stages">${chips}</div></div>`;
  }).join('');
  drawTrend(t);
  // The log, newest first: the chart's table.
  const log = t.sessions.filter((x) => x.kind !== 'seat').slice(-14).reverse();
  $('#tlog').innerHTML = log.length
    ? log.map((x) => `<li class="${x.passed ? 'ok' : 'no'}"><time>${esc(x.at.slice(5, 16).replace('T', ' '))}</time><span>${esc(courseDefs![x.course].title)} · ${esc(x.name)}</span><b>${x.score ?? ''}</b><small>${x.passed ? 'pass' : 'not yet'} · ${esc(duration(x.secs))}</small></li>`).join('')
    : '<li class="empty">No drills or assessed runs yet.</li>';
}

/** Scores over time: assessed runs (blue dots on a line) and drills (orange squares), with the pass mark. */
function drawTrend(t: Trainee): void {
  const pts = trend(t);
  const svg = $('#ttrend');
  const W = 400;
  const H = 150;
  const L = 30;
  const R = 12;
  const T = 10;
  const B = 22;
  // Points start a little in from the axis, clear of its numbers.
  const x0 = L + 10;
  const x = (i: number) => (pts.length <= 1 ? (x0 + W - R) / 2 : x0 + (i / (pts.length - 1)) * (W - x0 - R));
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const grid = [0, 50, 100].map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const pass = `<line class="pass" x1="${L}" x2="${W - R}" y1="${y(75)}" y2="${y(75)}"/><text class="tick" x="${L - 6}" y="${y(75) + 4}" text-anchor="end">75</text>`;
  if (!pts.length) {
    svg.innerHTML = `${grid}${pass}<text class="empty" x="${(L + W - R) / 2}" y="${H / 2}" text-anchor="middle">Drills done and assessed runs show here</text>`;
    return;
  }
  const runs = pts.map((p, i) => ({ p, i })).filter((o) => o.p.kind === 'assessment');
  const line = runs.length > 1 ? `<polyline class="runline" points="${runs.map((o) => `${x(o.i).toFixed(1)},${y(o.p.score).toFixed(1)}`).join(' ')}"/>` : '';
  const tip = (p: (typeof pts)[number]) => `${p.at.slice(0, 16).replace('T', ' ')} · ${courseDefs?.[p.course].title ?? p.course} · ${p.name} · ${p.score}${p.passed ? ' · pass' : ' · not yet'}`;
  const marks = pts
    .map((p, i) => {
      const cx = x(i).toFixed(1);
      const cy = y(p.score).toFixed(1);
      const mark = p.kind === 'assessment' ? `<circle class="run" cx="${cx}" cy="${cy}" r="4.5"/>` : `<rect class="drill" x="${(+cx - 4).toFixed(1)}" y="${(+cy - 4).toFixed(1)}" width="8" height="8" rx="1.5"/>`;
      // A bigger, invisible target carries the tooltip.
      return `<g class="pt">${mark}<circle class="hit" cx="${cx}" cy="${cy}" r="10"><title>${esc(tip(p))}</title></circle></g>`;
    })
    .join('');
  const last = runs[runs.length - 1];
  const label = last ? `<text class="lab" x="${Math.min(W - R - 2, x(last.i) + 8).toFixed(1)}" y="${(y(last.p.score) - 8).toFixed(1)}" text-anchor="${x(last.i) > W - 60 ? 'end' : 'start'}">${last.p.score}</text>` : '';
  const ends = `<text class="tick" x="${L}" y="${H - 6}">${esc(pts[0].at.slice(0, 10))}</text>${pts.length > 1 ? `<text class="tick" x="${W - R}" y="${H - 6}" text-anchor="end">${esc(pts[pts.length - 1].at.slice(0, 10))}</text>` : ''}`;
  svg.innerHTML = grid + pass + line + marks + label + ends;
}

$('#tsel').onchange = () => send({ type: 'trainee', op: 'select', id: ($('#tsel') as HTMLSelectElement).value || null });
const addTrainee = () => {
  const name = ($('#tname') as HTMLInputElement).value.trim();
  if (!name) return;
  send({ type: 'trainee', op: 'add', name, employee: ($('#temp') as HTMLInputElement).value.trim() });
  ($('#tname') as HTMLInputElement).value = '';
  ($('#temp') as HTMLInputElement).value = '';
};
$('#tadd').onclick = addTrainee;
$('#tname').addEventListener('keydown', (e) => e.key === 'Enter' && addTrainee());
$('#tdel').onclick = () => {
  const t = seated();
  if (!t) return;
  // Twice, within 3 s: a log is not something to lose by a slip.
  if (performance.now() - removeArmed > 3000) {
    removeArmed = performance.now();
    $('#tdel').textContent = `Remove ${t.name}?`;
    window.setTimeout(() => ($('#tdel').textContent = 'Remove'), 3000);
    return;
  }
  removeArmed = 0;
  $('#tdel').textContent = 'Remove';
  send({ type: 'trainee', op: 'remove', id: t.id });
};
$('#tcourses').addEventListener('click', (e) => {
  const q = (e.target as HTMLElement).closest<HTMLElement>('[data-quiz]');
  if (q && (COURSE_IDS as string[]).includes(q.dataset.quiz!)) {
    send({ type: 'quiz', on: true, course: q.dataset.quiz as Course });
    return;
  }
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sign]');
  const t = seated();
  if (!b || !t) return;
  const [course, stage, on] = b.dataset.sign!.split(':');
  if ((COURSE_IDS as string[]).includes(course) && (STAGES as string[]).includes(stage)) send({ type: 'trainee', op: 'sign', id: t.id, course: course as Course, stage: stage as (typeof STAGES)[number], on: on === '1' });
});
$('#tbak').onclick = async () => {
  if (!book) {
    $('#tbakd').textContent = 'No trainees yet: start the Dozer Cab first';
    return;
  }
  const f = backupFile(book, APP_VERSION);
  const where = await vow.saveBackup(f.name, f.json).catch(() => null);
  $('#tbakd').classList.toggle('bad', !where);
  $('#tbakd').textContent = where ? `Backed up ${book.trainees.length} trainee${book.trainees.length === 1 ? '' : 's'}: ${where}` : 'Not backed up';
};
$('#timp').onclick = () => ($('#timpf') as HTMLInputElement).click();
$('#timpf').addEventListener('change', async () => {
  const inp = $('#timpf') as HTMLInputElement;
  const file = inp.files?.[0];
  inp.value = '';
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) {
    $('#tbakd').textContent = `Not imported: ${file.name} is too big for a trainees backup`;
    return;
  }
  const json = await file.text();
  // Checked here first, so a wrong file says so at once (the cab checks again, and merges).
  if (!readBackup(json)) {
    $('#tbakd').classList.add('bad');
    $('#tbakd').textContent = `Not imported: ${file.name} is not a trainees backup`;
    return;
  }
  $('#tbakd').classList.remove('bad');
  $('#tbakd').textContent = `Importing ${file.name}…`;
  send({ type: 'trainee', op: 'import', json, file: file.name });
});
for (const inp of document.querySelectorAll<HTMLInputElement>('[data-set]')) {
  inp.addEventListener('change', () => send({ type: 'trainee', op: 'settings', settings: { [inp.dataset.set!]: inp.value } }));
}
for (const cid of COURSE_IDS) {
  $(`#texp-${cid}`).onclick = async () => {
    const t = seated();
    if (!t || !book || !courseDefs) return;
    const r = exportRecord(t, courseDefs[cid], book.settings);
    const missing = (['instructor', 'responsible', 'mine', 'mineId', 'location'] as const).filter((k) => !book!.settings[k]);
    const where = await vow.saveTraining(r.base, r.html, r.csv).catch(() => null);
    $('#texpd').textContent = where ? `Saved: ${where}${missing.length ? ` · fill in the record details below (${missing.length} empty)` : ''}` : 'Not saved';
  };
}

// ---- after-action review -------------------------------------------------------

let marksShown = '';
let notesShown = '';
/** While the instructor drags the playhead: where it is (the cab catches up). */
let dragT: number | null = null;
const KIND_LABEL: Record<Mark['kind'], string> = { minor: 'minor', moderate: 'moderate', major: 'major', critical: 'critical', note: 'note', stage: 'stage' };

/** The review card (a timeline with every mark) while a replay runs, and the notes. */
function review(s: MineSnapshot): void {
  const r = s.replay;
  const card = $('#aar');
  card.hidden = !r;
  if (r) {
    const dur = Math.max(0.01, r.duration);
    const t = dragT ?? r.t;
    const pct = (v: number) => `${Math.max(0, Math.min(100, (v / dur) * 100)).toFixed(2)}%`;
    $('#aarsub').textContent = `${r.operator || 'Operator'} · ${r.score} ${r.passed ? 'PASS' : 'FAIL'} · ${r.marks.length} mark${r.marks.length === 1 ? '' : 's'}`;
    $('#tlhead').style.left = pct(t);
    $('#tlfill').style.width = pct(t);
    const key = `${dur}|${r.marks.map((m) => `${m.t.toFixed(2)}${m.kind}`).join(',')}`;
    if (key !== marksShown) {
      marksShown = key;
      $('#tlmarks').innerHTML = r.marks
        .map((m, i) => `<button class="tlmark ${m.kind}" data-mark="${i}" style="left:${pct(m.t)}" title="${clock(m.t)} · ${KIND_LABEL[m.kind]} · ${esc(m.text)}"></button>`)
        .join('');
    }
    $('#tlplay').textContent = r.playing ? '❚❚ Pause' : '▶ Play';
    const rate = $('#tlrate') as HTMLSelectElement;
    if (document.activeElement !== rate) rate.value = String(r.rate);
    const next = r.marks.find((m) => m.t > t + 0.05);
    $('#tlnow').innerHTML = `<b>${clock(t)}</b> / ${clock(r.duration)} · ${r.rate}×${r.playing ? '' : ' · paused'}${next ? ` · next ${clock(next.t)} ${esc(next.text)}` : ''}`;
  }
  // The notes: the replay's, else the run's (live or just over).
  const notes: Note[] = r?.notes ?? s.assessment?.notes ?? [];
  const live = !!r || !!s.assessment?.active;
  ($('#addnote') as HTMLButtonElement).disabled = !live;
  ($('#note') as HTMLInputElement).disabled = !live;
  $('#notewhen').textContent = r ? `· pinned at ${clock(r.t)} on the replay` : s.assessment?.active ? `· pinned at ${clock(s.assessment.elapsed)} on the run` : '· start a run or a replay to add one';
  const nk = `${live ? 1 : 0}|${notes.map((n) => `${n.t.toFixed(2)} ${n.text}`).join('|')}`;
  if (nk !== notesShown) {
    notesShown = nk;
    $('#notes').innerHTML = notes
      .map((n, i) => `<li><time>${clock(n.t)}</time>${esc(n.text)}${live ? `<button class="quiet x" data-unnote="${i}" title="Take this note out">×</button>` : ''}</li>`)
      .join('');
  }
}

/** Seek to a fraction of the timeline (dragging is throttled; the last one always goes). */
let seekAt = 0;
let seekTimer = 0;
function seekTo(x: number, final: boolean): void {
  const r = snap?.replay;
  if (!r) return;
  const box = $('#tl').getBoundingClientRect();
  const t = Math.max(0, Math.min(1, (x - box.left) / Math.max(1, box.width))) * r.duration;
  dragT = t;
  $('#tlhead').style.left = `${((t / Math.max(0.01, r.duration)) * 100).toFixed(2)}%`;
  window.clearTimeout(seekTimer);
  const now = performance.now();
  if (final || now - seekAt > 90) {
    seekAt = now;
    send({ type: 'replayCtl', seek: t });
  } else seekTimer = window.setTimeout(() => send({ type: 'replayCtl', seek: t }), 90);
}
const tl = $('#tl');
tl.addEventListener('pointerdown', (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>('[data-mark]');
  const mark = m && snap?.replay?.marks[Number(m.dataset.mark)];
  if (mark) {
    // A mark: just before it, so the lead-up shows.
    send({ type: 'replayCtl', seek: Math.max(0, mark.t - 3) });
    return;
  }
  tl.setPointerCapture(e.pointerId);
  seekTo(e.clientX, false);
});
tl.addEventListener('pointermove', (e) => {
  if (tl.hasPointerCapture(e.pointerId)) seekTo(e.clientX, false);
});
const endDrag = (e: PointerEvent) => {
  if (!tl.hasPointerCapture(e.pointerId)) return;
  seekTo(e.clientX, true);
  tl.releasePointerCapture(e.pointerId);
  // Let the cab's next snapshot carry the new time before the head follows it again.
  window.setTimeout(() => (dragT = null), 250);
};
tl.addEventListener('pointerup', endDrag);
tl.addEventListener('pointercancel', endDrag);
$('#tlprev').onclick = () => send({ type: 'replayCtl', jump: -1 });
$('#tlnext').onclick = () => send({ type: 'replayCtl', jump: 1 });
$('#tlback').onclick = () => send({ type: 'replayCtl', step: -5 });
$('#tlfwd').onclick = () => send({ type: 'replayCtl', step: 5 });
$('#tlplay').onclick = () => send({ type: 'replayCtl', play: !snap?.replay?.playing });
$('#tlrate').onchange = () => send({ type: 'replayCtl', rate: Number(($('#tlrate') as HTMLSelectElement).value) });
const addNote = () => {
  const t = ($('#note') as HTMLInputElement).value.trim();
  if (!t) return;
  send({ type: 'note', text: t });
  ($('#note') as HTMLInputElement).value = '';
};
$('#addnote').onclick = addNote;
$('#note').addEventListener('keydown', (e) => e.key === 'Enter' && addNote());
$('#notes').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-unnote]');
  if (b) send({ type: 'unnote', i: Number(b.dataset.unnote) });
});

// ---- commands ------------------------------------------------------------------

$('#rules').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-rule]');
  const g = b && snap?.rules.find((r) => r.id === b.dataset.rule);
  if (g) send({ type: 'rule', id: g.id, on: !g.on });
});

/** The excavator's assessed shift on (the whole shift, not a drill of it). */
const exShiftOn = (s: MineSnapshot | null) => !!s && s.machine === 'excavator' && !!s.shift?.active && s.shift.name === 'Shift';

$('#assess').onclick = () => {
  const on = !(snap?.assessment?.active || exShiftOn(snap));
  send({ type: 'assess', on, operator: ($('#operator') as HTMLInputElement).value.trim() || undefined });
};
$('#save').onclick = () => send({ type: 'save' });
$('#replay').onclick = () => send({ type: 'replay', on: !snap?.replay });
$('#open').onclick = async () => {
  const r = (await vow.openRun()) as RunRecord | null;
  if (r && Array.isArray(r.track)) send({ type: 'replayRecord', record: r });
};
document.querySelector<HTMLButtonElement>('#runs')?.addEventListener('click', () => vow.showRuns());
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-worker]')) b.onclick = () => send({ type: 'worker', script: b.dataset.worker as 'rear' });
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-vehicle]')) b.onclick = () => send({ type: 'vehicle', script: b.dataset.vehicle as 'cross' });
$('#clear').onclick = () => send({ type: 'clearWorkers' });
$('#hyd').onclick = () => send({ type: 'fault', what: 'hydraulic', on: !snap?.faults.hydraulic });
$('#heat').onclick = () => send({ type: 'fault', what: 'overheat', on: !snap?.faults.overheat });
$('#brk').onclick = () => send({ type: 'fault', what: 'brakes', on: !snap?.faults.brakes });
$('#fog').onclick = () => send({ type: 'weather', fog: !snap?.weather.fog });
$('#rain').onclick = () => send({ type: 'weather', rain: !snap?.weather.rain });
$('#dust').onclick = () => send({ type: 'weather', dust: !snap?.weather.dust });
$('#dusk').onclick = () => send({ type: 'weather', dusk: !snap?.weather.dusk });
$('#night').onclick = () => send({ type: 'weather', night: !snap?.weather.night });
$('#detect').onclick = () => send({ type: 'detection', on: !snap?.detection });
const sendMsg = () => {
  const t = ($('#msg') as HTMLInputElement).value.trim();
  if (!t) return;
  send({ type: 'message', text: t });
  ($('#msg') as HTMLInputElement).value = '';
};
$('#sendmsg').onclick = sendMsg;
$('#msg').addEventListener('keydown', (e) => e.key === 'Enter' && sendMsg());
$('#shgo').onclick = () => send({ type: 'shift', on: !snap?.shift?.active });
$('#shsave').onclick = async () => {
  const r = snap?.shift?.report;
  if (!r) return;
  const who = seated()?.name ?? 'Operator';
  const base = `${r.at.replace(/[:.]/g, '-').slice(0, 19)}-excavator-${r.name.toLowerCase()}-${who.replace(/[^A-Za-z0-9]+/g, '-')}`;
  const where = await vow.saveTraining(base, shiftReportHtml(r, who), shiftReportCsv(r)).catch(() => null);
  $('#shsaved').textContent = where ? `Report saved: ${where}` : 'The report could not be saved';
};
$('#shreplay').onclick = () => send(snap?.replay ? { type: 'replay', on: false } : { type: 'replay', on: true, shift: true });
$('#drillgo').onclick = () => send({ type: 'drill', i: Number(($('#drill') as HTMLSelectElement).value) });
$('#reset').onclick = () => send({ type: 'reset' });
$('#swap').onclick = () => send({ type: 'machine', to: snap?.machine === 'truck' ? 'dozer' : 'truck' });
$('#samples').innerHTML = SAMPLE_SITES.map((s) => `<button data-sample="${s.file}" title="${s.kind}">${esc(s.label)}<small>${esc(s.kind)}</small></button>`).join('');
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-sample]')) {
  b.onclick = async () => {
    const f = await vow.readSiteSample(b.dataset.sample!);
    if (f) send({ type: 'site', name: f.name, data: f.data });
  };
}
$('#sitefile').onclick = async () => {
  const f = await vow.openSite();
  if (f) send({ type: 'site', name: f.name, data: f.data });
};
$('#pit').onclick = () => send({ type: 'pit' });

// ---- the operator's view, live ---------------------------------------------------
// Pictures from the cab (only while this asks: again every 2 s), drawn with the line of sight (the
// picture's middle: the glasses follow the head) and where the operator looks; a click points at that
// spot for the operator (an AR marker in their view). Record makes a clip of it (WebM) to show others.

let liveOn = false;
let liveAsk = 0;
let liveLast: (ConsoleMessage & { kind: 'frame' }) | null = null;
let livePts: Array<{ u: number; v: number; at: number }> = [];
let recorder: MediaRecorder | null = null;
let recChunks: Blob[] = [];
let recStart = 0;
let clipUrl = '';
const lcv = $<HTMLCanvasElement>('#lcv');
const lg = lcv.getContext('2d')!;
const liveImg = new Image();

function setLive(on: boolean): void {
  liveOn = on;
  $('#live').classList.toggle('on', on);
  $('#live').textContent = on ? 'Stop watching' : 'Watch live';
  ($('#rec') as HTMLButtonElement).disabled = !on && !recorder;
  $('#lwrap').hidden = !on;
  if (!on && recorder) stopRec();
  liveAsk = 0;
  send({ type: 'live', on });
  if (!on) $('#llook').textContent = '';
}

/** A picture from the cab: drawn, with the gaze, the clock, a point just made, REC while recording. */
function liveFrame(f: ConsoleMessage & { kind: 'frame' }): void {
  if (!liveOn) return;
  liveLast = f;
  liveImg.onload = () => {
    if (lcv.width !== f.w || lcv.height !== f.h) {
      lcv.width = f.w;
      lcv.height = f.h;
    }
    lg.drawImage(liveImg, 0, 0, f.w, f.h);
    // The line of sight: the middle of the picture.
    const cx = f.w / 2;
    const cy = f.h / 2;
    lg.strokeStyle = 'rgba(120, 200, 255, .9)';
    lg.lineWidth = 1.5;
    lg.beginPath();
    lg.arc(cx, cy, 9, 0, Math.PI * 2);
    for (const [a, b] of [[-22, -12], [12, 22]]) {
      lg.moveTo(cx + a, cy);
      lg.lineTo(cx + b, cy);
      lg.moveTo(cx, cy + a);
      lg.lineTo(cx, cy + b);
    }
    lg.stroke();
    // Points made in the last few seconds.
    const now = performance.now();
    livePts = livePts.filter((p) => now - p.at < 3000);
    lg.strokeStyle = '#ff4fd8';
    lg.lineWidth = 2.5;
    for (const p of livePts) {
      lg.beginPath();
      lg.arc(p.u * f.w, p.v * f.h, 10 + ((now - p.at) / 3000) * 10, 0, Math.PI * 2);
      lg.stroke();
    }
    // The clock and where they look, along the bottom; REC at the top.
    lg.fillStyle = 'rgba(0, 0, 0, .55)';
    lg.fillRect(0, f.h - 20, f.w, 20);
    lg.fillStyle = '#e8eef2';
    lg.font = '12px system-ui, sans-serif';
    lg.fillText(`${clock(f.t)} · ${f.machine} · looking ${f.look}`, 6, f.h - 6);
    if (recorder) {
      lg.fillStyle = '#ff3b30';
      lg.beginPath();
      lg.arc(12, 12, 5, 0, Math.PI * 2);
      lg.fill();
      lg.fillStyle = '#fff';
      lg.fillText(`REC ${clock((now - recStart) / 1000)}`, 22, 16);
    }
  };
  liveImg.src = f.img;
  $('#llook').textContent = `Looking ${f.look} · head ${f.yaw > 0 ? `${f.yaw}° left` : f.yaw < 0 ? `${-f.yaw}° right` : 'straight'}, ${f.pitch >= 0 ? `${f.pitch}° up` : `${-f.pitch}° down`} · ${f.view} view`;
}

lcv.addEventListener('click', (e) => {
  if (!liveLast) return;
  const r = lcv.getBoundingClientRect();
  const u = (e.clientX - r.left) / r.width;
  const v = (e.clientY - r.top) / r.height;
  livePts.push({ u, v, at: performance.now() });
  send({ type: 'point', id: liveLast.id, u, v });
});

function startRec(): void {
  if (recorder || typeof MediaRecorder === 'undefined') return;
  // VP8: light enough to encode beside the console on a busy laptop (the picture is only 400 px).
  const type = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  recorder = new MediaRecorder(lcv.captureStream(10), type ? { mimeType: type, videoBitsPerSecond: 1_500_000 } : undefined);
  recChunks = [];
  recStart = performance.now();
  recorder.ondataavailable = (e) => e.data.size && recChunks.push(e.data);
  recorder.onstop = async () => {
    const blob = new Blob(recChunks, { type: 'video/webm' });
    recorder = null;
    $('#rec').textContent = '● Record';
    $('#rec').classList.remove('on');
    ($('#rec') as HTMLButtonElement).disabled = !liveOn;
    if (!blob.size) {
      // No picture came in while it ran (the cab paused, or the encoder gave nothing): nothing to keep.
      $('#lclip').textContent = 'Nothing was recorded: no picture came from the cab while it ran';
      (window as unknown as { __lastClip?: { size: number; where: string | null } }).__lastClip = { size: 0, where: null };
      return;
    }
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(blob);
    ($('#clipplay') as HTMLButtonElement).disabled = false;
    const who = (seated()?.name ?? 'operator').replace(/[^A-Za-z0-9]+/g, '-');
    const name = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${who}.webm`;
    const where = await vow.saveClip(name, await blob.arrayBuffer());
    $('#lclip').textContent = where ? `Clip saved (${(blob.size / 1e6).toFixed(1)} MB, ${clock((performance.now() - recStart) / 1000)}): ${where}` : 'The clip could not be saved';
    (window as unknown as { __lastClip?: { size: number; where: string | null } }).__lastClip = { size: blob.size, where };
  };
  recorder.start(1000);
  $('#rec').textContent = '■ Stop recording';
  $('#rec').classList.add('on');
  $('#lclip').textContent = 'Recording the operator\'s view…';
}

function stopRec(): void {
  if (!recorder || recorder.state === 'inactive') return;
  recorder.requestData();
  recorder.stop();
}

$('#live').onclick = () => setLive(!liveOn);
$('#rec').onclick = () => (recorder ? stopRec() : startRec());
$('#clipplay').onclick = () => {
  const v = $<HTMLVideoElement>('#lvideo');
  v.hidden = false;
  v.src = clipUrl;
  void v.play();
};
// Keep the pictures coming while watching (the cab stops a few seconds after the last ask).
setInterval(() => {
  if (!liveOn) return;
  liveAsk++;
  send({ type: 'live', on: true });
}, 2000);

// ---- scenarios ---------------------------------------------------------------
// The editor holds a draft; the list holds the samples and the ones saved here (this console's
// local storage), and Save also writes the file (<userData>/scenarios/ in the app, a download in
// a browser). Run sends the draft to the cab, which checks it and plays it on its own clock.

let draft: Scenario = blank();
let libSel = '';

const library = (): Scenario[] => savedIn(appStore);

function storeLibrary(list: Scenario[]): void {
  appStore.set(LIBRARY, JSON.stringify(list));
}

const ACTIONS: Array<[string, string]> = [
  ['person:rear', 'Person: into the rear blind spot'],
  ['person:left', 'Person: beside the left side'],
  ['person:right', 'Person: beside the right side'],
  ['person:front', 'Person: across the path ahead'],
  ['person:path', 'Person: walking at the machine'],
  ...Object.entries(VEHICLE_SCRIPTS).map(([k, v]): [string, string] => [`vehicle:${k}`, `Light vehicle: ${v.toLowerCase()}`]),
  ['clear', 'Clear the people and vehicles'],
  ...Object.entries(FAULTS).flatMap(([k, v]): Array<[string, string]> => [[`fault:${k}:1`, `${v} on`], [`fault:${k}:0`, `${v} fixed`]]),
  ...WEATHERS.map((w): [string, string] => [`weather:${w}`, w === 'clear' ? 'Weather clears' : `Weather: ${w}`]),
  ['dusk:1', 'Dusk: the sun goes low'],
  ['dusk:0', 'Daylight again'],
  ['night:1', 'Night falls'],
  ['night:0', 'Daylight'],
  ['message', 'Message to the cab…'],
];

function action(v: string, text: string): ScenarioAction | null {
  const [k, a, b] = v.split(':');
  switch (k) {
    case 'person':
      return { do: 'person', script: a as 'rear' };
    case 'vehicle':
      return { do: 'vehicle', script: a as 'cross' };
    case 'clear':
      return { do: 'clear' };
    case 'fault':
      return { do: 'fault', what: a as 'hydraulic', on: b === '1' };
    case 'weather':
      return { do: 'weather', weather: a as 'clear' };
    case 'night':
      return { do: 'night', on: a === '1' };
    case 'dusk':
      return { do: 'dusk', on: a === '1' };
    case 'message':
      return text.trim() ? { do: 'message', text: text.trim() } : null;
  }
  return null;
}

// Laid out on the holo room's table: people's and pickups' ways round the machine, a number at each event. It follows the editor.
let onTable = false;
let later = 0;
function table(show = onTable, wait = 0): void {
  clearTimeout(later);
  if (!show && !onTable) return;
  later = window.setTimeout(() => send(show ? { type: 'scenario', show: true, scenario: { ...draft, name: draft.name.trim() || 'Untitled scenario' } } : { type: 'scenario', show: false }), wait);
}

/** The editor from the draft. */
function renderDraft(): void {
  table();
  ($('#sname') as HTMLInputElement).value = draft.name;
  ($('#snotes') as HTMLTextAreaElement).value = draft.notes;
  ($('#smach') as HTMLSelectElement).value = draft.machine ?? '';
  ($('#sweather') as HTMLSelectElement).value = draft.weather;
  ($('#snight') as HTMLInputElement).checked = draft.night;
  ($('#sdusk') as HTMLInputElement).checked = draft.dusk;
  ($('#sdetect') as HTMLInputElement).checked = draft.detection;
  $('#sevents').innerHTML = draft.events.length
    ? draft.events.map((e, i) => `<li><b>${mmss(e.at)}</b><span>${esc(describe(e.act))}</span><button class="small quiet" data-sx="${i}" title="Take it out">×</button></li>`).join('')
    : '<li class="empty">No events: the conditions only. Add some below.</li>';
}

function renderLibrary(): void {
  const saved = library();
  const opt = (k: string, sc: Scenario) => `<option value="${esc(k)}">${esc(sc.name)} · ${sc.events.length} events</option>`;
  $('#slib').innerHTML =
    '<option value="">— Start from… —</option>' +
    `<optgroup label="Ready-made">${SAMPLES.map((sc, i) => opt(`sample:${i}`, sc)).join('')}</optgroup>` +
    (saved.length ? `<optgroup label="Saved here">${saved.map((sc, i) => opt(`saved:${i}`, sc)).join('')}</optgroup>` : '');
  ($('#slib') as HTMLSelectElement).value = libSel;
  $('#sdel').hidden = !libSel.startsWith('saved:');
}

const smsg = (t: string) => ($('#smsg').textContent = t);

/** The scenario running in the cab (from the snapshot). */
function scenarioLive(s: MineSnapshot): void {
  onTable = !!s.table;
  const b = $('#stable') as HTMLButtonElement;
  b.disabled = !s.room;
  b.classList.toggle('on', onTable);
  const label = onTable ? 'On the table' : 'Show on the table';
  if (b.textContent !== label) b.textContent = label;
  b.title = s.room ? 'Lay it out on the hologram in the Holo Room: who comes from where, and when. It follows what is changed here' : 'Open the Holo Room on the glasses first (control center: Holo Room)';
  const box = $('#snow');
  const sc = s.scenario;
  box.hidden = !sc;
  $('#ssub').textContent = sc ? `running: ${sc.name}` : 'set up a session, save it, run it again';
  if (!sc) return;
  const next = sc.next !== null && sc.nextAt !== null ? `next at ${mmss(sc.nextAt)}: ${sc.next}` : 'all events done';
  const html = `<div class="shead"><b>▶ ${esc(sc.name)}</b><span>${mmss(sc.t)} · ${sc.fired} / ${sc.of} events · ${esc(next)}</span></div>${sc.log.length ? `<ul>${sc.log
    .slice()
    .reverse()
    .map((l) => `<li>${esc(l)}</li>`)
    .join('')}</ul>` : ''}`;
  if (box.dataset.html !== html) {
    box.innerHTML = html;
    box.dataset.html = html;
  }
}

($('#sweather') as HTMLSelectElement).innerHTML = WEATHERS.map((w) => `<option value="${w}">${w[0].toUpperCase()}${w.slice(1)}</option>`).join('');
($('#sact') as HTMLSelectElement).innerHTML = ACTIONS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
$('#sact').addEventListener('change', () => ($('#stext').hidden = ($('#sact') as HTMLSelectElement).value !== 'message'));
for (const id of ['#sname', '#snotes']) $(id).addEventListener('input', () => table(onTable, 400));
for (const id of ['#smach', '#sweather', '#snight', '#sdusk', '#sdetect']) $(id).addEventListener('change', () => table());
$('#sname').addEventListener('input', () => (draft.name = ($('#sname') as HTMLInputElement).value));
$('#snotes').addEventListener('input', () => (draft.notes = ($('#snotes') as HTMLTextAreaElement).value));
$('#smach').addEventListener('change', () => (draft.machine = (($('#smach') as HTMLSelectElement).value || null) as Scenario['machine']));
$('#sweather').addEventListener('change', () => (draft.weather = ($('#sweather') as HTMLSelectElement).value as Scenario['weather']));
$('#snight').addEventListener('change', () => {
  draft.night = ($('#snight') as HTMLInputElement).checked;
  // One time of day.
  if (draft.night) ($('#sdusk') as HTMLInputElement).checked = draft.dusk = false;
});
$('#sdusk').addEventListener('change', () => {
  draft.dusk = ($('#sdusk') as HTMLInputElement).checked;
  if (draft.dusk) ($('#snight') as HTMLInputElement).checked = draft.night = false;
});
$('#sdetect').addEventListener('change', () => (draft.detection = ($('#sdetect') as HTMLInputElement).checked));
$('#sadd').onclick = () => {
  const at = Number(($('#sat') as HTMLInputElement).value);
  const a = action(($('#sact') as HTMLSelectElement).value, ($('#stext') as HTMLInputElement).value);
  if (!Number.isFinite(at) || at < 0 || at > 3600) return smsg('The time is seconds after the start: 0 to 3600');
  if (!a) return smsg('Write the message first');
  draft.events.push({ at: Math.round(at * 10) / 10, act: a });
  draft.events.sort((x, y) => x.at - y.at);
  ($('#sat') as HTMLInputElement).value = String(Math.round(at + 30));
  ($('#stext') as HTMLInputElement).value = '';
  smsg('');
  renderDraft();
};
$('#sevents').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sx]');
  if (!b) return;
  draft.events.splice(Number(b.dataset.sx), 1);
  renderDraft();
});
$('#slib').addEventListener('change', () => {
  libSel = ($('#slib') as HTMLSelectElement).value;
  const [k, i] = libSel.split(':');
  const src = k === 'sample' ? SAMPLES[Number(i)] : k === 'saved' ? library()[Number(i)] : null;
  if (src) {
    draft = structuredClone(src);
    renderDraft();
    smsg(draft.notes ? '' : `Loaded: ${draft.name}`);
  }
  $('#sdel').hidden = !libSel.startsWith('saved:');
});
$('#sopen').onclick = () => ($('#sfile') as HTMLInputElement).click();
$('#sfile').addEventListener('change', async () => {
  const input = $('#sfile') as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  const { scenario, problems } = parseScenario(await f.text());
  if (!scenario) return smsg(`Not a scenario: ${problems[0]}`);
  draft = scenario;
  libSel = '';
  renderLibrary();
  renderDraft();
  smsg(`Opened ${f.name}${problems.length ? ` · left out: ${problems.join('; ')}` : ''} · Save keeps it in the list`);
});
$('#srun').onclick = () => {
  if (!draft.name.trim()) draft.name = 'Untitled scenario';
  send({ type: 'scenario', scenario: draft });
  smsg(`Sent to the cab: ${draft.name}`);
};
$('#stable').onclick = () => table(!onTable);
$('#sstop').onclick = () => send({ type: 'scenario', stop: true });
$('#ssave').onclick = async () => {
  const { scenario } = parseScenario(JSON.parse(JSON.stringify(draft)));
  if (!scenario) return;
  const list = library().filter((x) => x.name !== scenario.name);
  list.push(scenario);
  list.sort((a, b) => a.name.localeCompare(b.name));
  storeLibrary(list);
  libSel = `saved:${list.findIndex((x) => x.name === scenario.name)}`;
  renderLibrary();
  const where = await vow.saveScenario(fileName(scenario), JSON.stringify(scenario, null, 2)).catch(() => null);
  smsg(`Saved in the list${where ? ` and to ${where}` : ''}`);
};
$('#snew').onclick = () => {
  draft = blank();
  libSel = '';
  renderLibrary();
  renderDraft();
  smsg('');
};
$('#sdel').onclick = () => {
  if (!libSel.startsWith('saved:')) return;
  const list = library();
  const [gone] = list.splice(Number(libSel.slice(6)), 1);
  storeLibrary(list);
  libSel = '';
  renderLibrary();
  smsg(gone ? `Taken out of the list: ${gone.name} (its file stays)` : '');
};
renderLibrary();
renderDraft();
