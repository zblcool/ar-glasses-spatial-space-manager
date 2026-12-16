// Makes the sample site surveys in assets/public/sites/ (made-up sites, real formats):
//   quarry-bench-dem.tif   GeoTIFF DEM, float32, 1 m, Deflate + floating-point predictor, MGA zone 50
//   stockpile-drone.ply    binary PLY point cloud with colour (a drone survey of a stockpile yard)
//   haul-road-survey.xyz   text points (a GNSS pickup of a haul road: E N Z)
//   pad-design.xml         LandXML: existing ground and a design (a level pad with batters and a drain)
// Deterministic (seeded), so re-running gives the same files. Run: node scripts/make-sample-sites.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { APP_DIR } from './electron-build.mjs';

const OUT = path.join(APP_DIR, 'assets/public/sites');
mkdirSync(OUT, { recursive: true });

// ---- small helpers -------------------------------------------------------------

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Smooth value noise (bilinear on a hashed lattice, two octaves). */
function noise2(seed) {
  const r = rng(seed);
  const P = Array.from({ length: 512 }, () => r() * 2 - 1);
  const at = (i, j) => P[(((i * 73856093) ^ (j * 19349663)) >>> 0) % 512];
  const sm = (t) => t * t * (3 - 2 * t);
  const one = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = sm(x - i);
    const v = sm(y - j);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return a + (b - a) * v;
  };
  return (x, y) => one(x, y) * 0.7 + one(x * 2.3 + 17, y * 2.3 - 5) * 0.3;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---- 1. Quarry benches: GeoTIFF DEM ---------------------------------------------

function quarry() {
  const W = 260;
  const H = 220;
  const E0 = 391200; // top-left corner (pixel is area)
  const N0 = 6458900;
  const n = noise2(11);
  const nd = -9999;
  const z = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = i + 0.5; // metres east of the corner
      const y = j + 0.5; // metres south of the corner
      // Natural hillside rising to the north and east, a little rolling.
      let h = 252 + 0.12 * (H - y) + 0.04 * x + 2.2 * n(x / 60, y / 60);
      // The quarry: benches cut into the hill, faces 10 m high at about 70 degrees, 14 m berms.
      const cx = 120;
      const cy = 120;
      const d = Math.hypot((x - cx) / 1.25, y - cy); // stretched east-west
      const floor = 236;
      let cut = Infinity;
      for (let k = 0; k < 6; k++) {
        // Inside radius r: the bench at its level; a 70-degree face (3.6 m run for 10 m) beyond it.
        const r = 38 + 17 * k;
        if (d < r + 3.6) cut = Math.min(cut, floor + 10 * k + clamp((d - r) / 3.6, 0, 1) * 10);
      }
      if (Number.isFinite(cut)) h = Math.min(h, cut + 0.15 * n(x / 7, y / 7));
      // The haul ramp: a 12 m box cut running west from the floor at 1:10.
      if (x < 74 && Math.abs(y - cy) < 6) h = Math.min(h, floor + (74 - x) * 0.1 + 0.05 * n(x / 3, y / 3));
      // A ROM stockpile on the floor, and a sediment pond to the south.
      h = Math.max(h, floor + 6.5 - Math.hypot(x - 150, y - 112) * 0.7);
      h -= 2.2 * smooth(12, 4, Math.hypot((x - 215) / 1.6, y - 190));
      // The survey stops short of the trees in the south-west corner.
      if (x + (H - y) * 1.1 < 46 + 6 * n(x / 9, y / 9)) h = nd;
      z[j * W + i] = h;
    }
  }
  // Strips of 16 rows: floating-point predictor (bytes split into planes, MSB first, differenced), then Deflate.
  const RPS = 16;
  const strips = [];
  for (let r = 0; r < H; r += RPS) {
    const rows = Math.min(RPS, H - r);
    const raw = Buffer.alloc(rows * W * 4);
    for (let y = 0; y < rows; y++) {
      const row = Buffer.alloc(W * 4);
      for (let x = 0; x < W; x++) {
        const b = Buffer.alloc(4);
        b.writeFloatBE(z[(r + y) * W + x]);
        for (let p = 0; p < 4; p++) row[p * W + x] = b[p];
      }
      for (let k = row.length - 1; k > 0; k--) row[k] = (row[k] - row[k - 1]) & 0xff;
      row.copy(raw, y * W * 4);
    }
    strips.push(deflateSync(raw, { level: 9 }));
  }
  // GeoKeys: projected, pixel is area, GDA94 / MGA zone 50 (EPSG 28350), metres, vertical AHD (EPSG 5711).
  const citation = 'GDA94 / MGA zone 50|';
  const keys = [1, 1, 0, 5, 1024, 0, 1, 1, 1025, 0, 1, 1, 1026, 34737, citation.length, 0, 3072, 0, 1, 28350, 4096, 0, 1, 5711];
  const tags = [
    [256, 3, [W]],
    [257, 3, [H]],
    [258, 3, [32]],
    [259, 3, [8]],
    [262, 3, [1]],
    [273, 4, strips.map(() => 0)], // filled below
    [277, 3, [1]],
    [278, 3, [RPS]],
    [279, 4, strips.map((s) => s.length)],
    [284, 3, [1]],
    [317, 3, [3]],
    [339, 3, [3]],
    [33550, 12, [1, 1, 0]],
    [33922, 12, [0, 0, 0, E0, N0, 0]],
    [34735, 3, keys],
    [34737, 2, citation],
    [42113, 2, String(nd)],
  ];
  return tiff(tags, strips);
}

/** A little-endian classic TIFF: header, IFD, then the values that don't fit, then the strips. */
function tiff(tags, strips) {
  const size = { 2: 1, 3: 2, 4: 4, 12: 8 };
  const n = tags.length;
  const ifdAt = 8;
  let extra = ifdAt + 2 + n * 12 + 4;
  const blobs = [];
  const entries = [];
  const stripOffsetsIndex = tags.findIndex((t) => t[0] === 273);
  for (const [tag, type, val] of tags) {
    const bytes = type === 2 ? Buffer.from(`${val}\0`, 'latin1') : Buffer.alloc(val.length * size[type]);
    if (type !== 2) {
      val.forEach((v, i) => {
        if (type === 3) bytes.writeUInt16LE(v, i * 2);
        else if (type === 4) bytes.writeUInt32LE(v, i * 4);
        else bytes.writeDoubleLE(v, i * 8);
      });
    }
    const count = type === 2 ? bytes.length : val.length;
    if (bytes.length <= 4) entries.push({ tag, type, count, inline: bytes });
    else {
      if (extra % 2) extra++;
      entries.push({ tag, type, count, at: extra, bytes });
      blobs.push({ at: extra, bytes });
      extra += bytes.length;
    }
  }
  // Strip data after everything else; patch the offsets in.
  let dataAt = extra + (extra % 2);
  const offsets = strips.map((s) => {
    const o = dataAt;
    dataAt += s.length;
    return o;
  });
  const so = entries[stripOffsetsIndex];
  if (so.inline) so.inline.writeUInt32LE(offsets[0], 0);
  else offsets.forEach((o, i) => so.bytes.writeUInt32LE(o, i * 4));
  const out = Buffer.alloc(dataAt);
  out.write('II', 0, 'latin1');
  out.writeUInt16LE(42, 2);
  out.writeUInt32LE(ifdAt, 4);
  out.writeUInt16LE(n, ifdAt);
  entries.forEach((e, i) => {
    const p = ifdAt + 2 + i * 12;
    out.writeUInt16LE(e.tag, p);
    out.writeUInt16LE(e.type, p + 2);
    out.writeUInt32LE(e.count, p + 4);
    if (e.inline) e.inline.copy(out, p + 8);
    else out.writeUInt32LE(e.at, p + 8);
  });
  out.writeUInt32LE(0, ifdAt + 2 + n * 12);
  for (const b of blobs) b.bytes.copy(out, b.at);
  strips.forEach((s, i) => s.copy(out, offsets[i]));
  return out;
}

// ---- 2. Stockpile yard: drone point cloud (binary PLY, local coordinates) ----------

function stockpiles() {
  const r = rng(5);
  const n = noise2(21);
  const piles = [
    { x: 30, y: 32, rx: 14, ry: 11, h: 7.5, col: [128, 126, 120], name: 'crushed rock' },
    { x: 66, y: 30, rx: 18, ry: 9, h: 6, col: [150, 74, 46], name: 'iron ore fines' },
    { x: 48, y: 66, rx: 12, ry: 12, h: 5.5, col: [205, 178, 120], name: 'sand' },
  ];
  const W = 100;
  const D = 90;
  const pts = [];
  const count = 26000;
  for (let k = 0; pts.length < count && k < count * 3; k++) {
    const x = r() * W;
    const y = r() * D;
    // Gaps: the shadowed lee of the big pile and a puddle the drone saw no return from.
    if (Math.hypot(x - 84, y - 38) < 5 || (x > 6 && x < 14 && y > 70 && y < 80)) continue;
    let z = 101.2 + 0.012 * x - 0.008 * y + 0.12 * n(x / 9, y / 9);
    let c = [112 + 18 * n(x / 4, y / 4), 98 + 14 * n(x / 4, y / 4), 82 + 10 * n(x / 4, y / 4)];
    // Loader wheel tracks: darker, a few centimetres down.
    const track = Math.abs(y - 48 - 6 * Math.sin(x / 14));
    if (track < 1.6 && Math.abs(track - 0.8) > 0.5) {
      z -= 0.05;
      c = c.map((v) => v * 0.8);
    }
    for (const p of piles) {
      const d = Math.hypot((x - p.x) / p.rx, (y - p.y) / p.ry);
      if (d < 1) {
        // Cone at the angle of repose, rounded on top, lumpy.
        // A cone at the angle of repose, rounded on top, lumpy.
        const top = p.h * Math.min(1, (1 - d) * 1.35) + 0.18 * n(x / 3, y / 3);
        z = Math.max(z, 101.2 + top);
        const w = smooth(0.95, 0.75, d);
        c = c.map((v, i) => v + (p.col[i] + 12 * n(x / 2, y / 2) - v) * w);
      }
    }
    pts.push([x, y, z, ...c.map((v) => clamp(Math.round(v), 0, 255))]);
  }
  const header = [
    'ply',
    'format binary_little_endian 1.0',
    'comment VOW sample: drone survey of a stockpile yard (made up). Local grid, metres.',
    `element vertex ${pts.length}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header',
    '',
  ].join('\n');
  const body = Buffer.alloc(pts.length * 15);
  pts.forEach((p, i) => {
    const o = i * 15;
    body.writeFloatLE(p[0], o);
    body.writeFloatLE(p[1], o + 4);
    body.writeFloatLE(p[2], o + 8);
    body[o + 12] = p[3];
    body[o + 13] = p[4];
    body[o + 14] = p[5];
  });
  return Buffer.concat([Buffer.from(header, 'latin1'), body]);
}

// ---- 3. Haul road: GNSS pickup (text: E N Z) -----------------------------------

function haulRoad() {
  const r = rng(9);
  const n = noise2(33);
  const lines = ['# VOW sample: GNSS rover pickup of a haul road corridor (made up)', '# Easting Northing Elevation (MGA zone 50, AHD), metres', 'E,N,Z'];
  // Centreline: a 260 m road climbing at 8 % with a bend; 26 m corridor; windrows on both sides, a drain on the uphill side.
  const E0 = 391600;
  const N0 = 6458500;
  const centre = (s) => [E0 + s, N0 + 60 * Math.sin(s / 95)];
  for (let s = 0; s <= 260; s += 1.6) {
    const [ce, cn] = centre(s);
    const [de, dn] = centre(s + 0.5);
    const len = Math.hypot(de - ce, dn - cn);
    const ue = -(dn - cn) / len;
    const un = (de - ce) / len;
    const road = 310 + 0.08 * s;
    for (let o = -13; o <= 13; o += 1.3 + r() * 0.6) {
      const e = ce + ue * o + (r() - 0.5) * 0.4;
      const nn = cn + un * o + (r() - 0.5) * 0.4;
      let z = road - 0.03 * Math.abs(o); // 3 % crossfall from the crown
      if (Math.abs(o) > 7) z = road - 0.21 + (Math.abs(o) - 7) * (o > 0 ? 0.45 : -0.27); // cut batter uphill (+), fill batter down
      const w = Math.abs(Math.abs(o) - 6.2);
      if (w < 0.8 && o < 0) z += 1.1 * (1 - w / 0.8); // windrow on the drop side
      if (o > 7.6 && o < 9.4) z -= 0.55 * Math.sin(((o - 7.6) / 1.8) * Math.PI); // table drain
      z += 0.03 * n(e / 5, nn / 5);
      lines.push(`${e.toFixed(3)},${nn.toFixed(3)},${z.toFixed(3)}`);
    }
  }
  return Buffer.from(`${lines.join('\n')}\n`, 'latin1');
}

// ---- 4. Building pad: LandXML existing ground + design ----------------------------

function padDesign() {
  const n = noise2(41);
  const E0 = 392100;
  const N0 = 6457900;
  const W = 150;
  const D = 120;
  const step = 5;
  const eg = (x, y) => 98 + 0.045 * x + 0.025 * y + 0.9 * n(x / 40, y / 40);
  // The pad: 70 x 50 m, level at 102.40 with a 1 % fall to the south, batters 1:2 to the existing ground.
  const pad = { x0: 40, y0: 35, x1: 110, y1: 85, rl: 102.4 };
  const fg = (x, y) => {
    const dx = Math.max(pad.x0 - x, 0, x - pad.x1);
    const dy = Math.max(pad.y0 - y, 0, y - pad.y1);
    const d = Math.hypot(dx, dy);
    // The edge of the pad nearest (x, y), and its level there (1 % fall to the south).
    const top = pad.rl - 0.01 * (clamp(y, pad.y0, pad.y1) - pad.y0);
    const g = eg(x, y);
    // A V-drain along the pad's high (north-east) edge.
    const drain = d === 0 && y > pad.y1 - 3 ? -0.4 * (1 - Math.abs(y - (pad.y1 - 1.5)) / 1.5) : 0;
    if (d === 0) return top + drain;
    // Batter: 1 vertical in 2 horizontal toward the existing ground.
    const b = top + Math.sign(g - top) * (d / 2);
    return Math.abs(b - top) >= Math.abs(g - top) ? null : b;
  };
  const surf = (name, desc, at) => {
    const ids = new Map();
    const P = [];
    let id = 1;
    for (let j = 0; j <= D / step; j++) {
      for (let i = 0; i <= W / step; i++) {
        const z = at(i * step, j * step);
        if (z === null) continue;
        ids.set(`${i},${j}`, id);
        // LandXML points: northing easting elevation.
        P.push(`        <P id="${id}">${(N0 - j * step).toFixed(3)} ${(E0 + i * step).toFixed(3)} ${z.toFixed(3)}</P>`);
        id++;
      }
    }
    const F = [];
    for (let j = 0; j < D / step; j++) {
      for (let i = 0; i < W / step; i++) {
        const a = ids.get(`${i},${j}`);
        const b = ids.get(`${i + 1},${j}`);
        const c = ids.get(`${i},${j + 1}`);
        const d = ids.get(`${i + 1},${j + 1}`);
        if (a && b && c) F.push(`        <F>${a} ${b} ${c}</F>`);
        if (b && d && c) F.push(`        <F>${b} ${d} ${c}</F>`);
      }
    }
    return [`    <Surface name="${name}" desc="${desc}">`, '      <Definition surfType="TIN">', '        <Pnts>', ...P.map((p) => `  ${p}`), '        </Pnts>', '        <Faces>', ...F.map((f) => `  ${f}`), '        </Faces>', '      </Definition>', '    </Surface>'].join('\n');
  };
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-12-01" time="09:00:00">',
    '  <!-- VOW sample: a building pad (made up). EG: existing ground; FG Design: the pad, batters and drain. -->',
    '  <Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="HPA" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>',
    '  <CoordinateSystem name="GDA94 / MGA zone 50" epsgCode="28350"/>',
    '  <Project name="VOW sample pad"/>',
    '  <Application name="VOW make-sample-sites" version="1"/>',
    '  <Surfaces>',
    surf('EG', 'Existing ground (survey)', eg),
    surf('FG Design', 'Finished pad, batters 1:2, drain', fg),
    '  </Surfaces>',
    '</LandXML>',
    '',
  ].join('\n');
  return Buffer.from(xml, 'utf8');
}

const files = {
  'quarry-bench-dem.tif': quarry(),
  'stockpile-drone.ply': stockpiles(),
  'haul-road-survey.xyz': haulRoad(),
  'pad-design.xml': padDesign(),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(path.join(OUT, name), buf);
  console.log(`${name}: ${(buf.length / 1024).toFixed(0)} KB`);
}
