import type { SiteGrid } from './surface';

/**
 * LandXML TIN surfaces (<Surface><Definition surfType="TIN"> with <Pnts> and
 * <Faces>) to a height grid. A file with an existing-ground surface and a
 * design surface (named "design", "FG", "finished", "proposed"...) gives both:
 * the ground to drive on and the design the blade is guided to. Points are
 * "northing easting elevation", as LandXML has them; feet are converted.
 */

interface Tin {
  name: string;
  /** Easting, northing, height per point (by index). */
  e: Float64Array;
  n: Float64Array;
  z: Float32Array;
  /** Triangles as point indices. */
  tri: Uint32Array;
}

const DESIGN = /design|\bfg\b|^fg|final|finish|proposed|pad|formation|subgrade|bulk/i;
const EXISTING = /\beg\b|^eg|exist|natural|ground|survey|original|\bog\b|topo/i;

export function readLandXml(buf: ArrayBuffer): SiteGrid {
  const text = new TextDecoder().decode(buf);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('the LandXML file is not well-formed XML');
  const all = (el: Document | Element, name: string) => Array.from(el.getElementsByTagNameNS('*', name));
  const notes: string[] = [];
  // Units.
  let k = 1;
  const imperial = all(doc, 'Imperial')[0];
  if (imperial) {
    const u = (imperial.getAttribute('linearUnit') ?? 'foot').toLowerCase();
    k = u.includes('survey') ? 1200 / 3937 : 0.3048;
    notes.push(`${u} converted to metres`);
  }
  const tins: Tin[] = [];
  for (const s of all(doc, 'Surface')) {
    const def = all(s, 'Definition')[0];
    if (!def) continue;
    const type = (def.getAttribute('surfType') ?? 'TIN').toUpperCase();
    if (type !== 'TIN') {
      notes.push(`surface "${s.getAttribute('name') ?? '?'}" is ${type}: skipped`);
      continue;
    }
    const ids = new Map<string, number>();
    const P = all(def, 'P');
    const e = new Float64Array(P.length);
    const n = new Float64Array(P.length);
    const z = new Float32Array(P.length);
    let np = 0;
    for (const p of P) {
      const v = (p.textContent ?? '').trim().split(/\s+/).map(Number);
      if (v.length < 3 || v.some((x) => !Number.isFinite(x))) continue;
      ids.set(p.getAttribute('id') ?? String(np + 1), np);
      n[np] = v[0] * k;
      e[np] = v[1] * k;
      z[np] = v[2] * k;
      np++;
    }
    const F = all(def, 'F');
    const tri = new Uint32Array(F.length * 3);
    let nf = 0;
    for (const f of F) {
      if (f.getAttribute('i') === '1') continue; // an invisible face (outside the boundary)
      const v = (f.textContent ?? '').trim().split(/\s+/);
      if (v.length < 3) continue;
      const a = ids.get(v[0]);
      const b = ids.get(v[1]);
      const c = ids.get(v[2]);
      if (a === undefined || b === undefined || c === undefined) continue;
      tri[nf * 3] = a;
      tri[nf * 3 + 1] = b;
      tri[nf * 3 + 2] = c;
      nf++;
    }
    if (np >= 3 && nf >= 1) tins.push({ name: s.getAttribute('name') ?? `Surface ${tins.length + 1}`, e: e.subarray(0, np), n: n.subarray(0, np), z: z.subarray(0, np), tri: tri.subarray(0, nf * 3) });
  }
  if (!tins.length) throw new Error('no TIN surface with points and faces in the LandXML file');

  // Which is the ground and which the design.
  let ground = tins.find((t) => EXISTING.test(t.name) && !DESIGN.test(t.name)) ?? null;
  let design = tins.find((t) => t !== ground && DESIGN.test(t.name)) ?? null;
  if (!ground) ground = tins.find((t) => t !== design) ?? tins[0];
  if (!design && tins.length > 1) design = tins.find((t) => t !== ground) ?? null;
  if (design === ground) design = null;
  if (tins.length > 2) notes.push(`${tins.length} surfaces: using "${ground.name}"${design ? ` and "${design.name}"` : ''}`);

  // Grid over the ground's extent, about a third of its typical edge.
  let e0 = Infinity;
  let e1 = -Infinity;
  let n0 = Infinity;
  let n1 = -Infinity;
  for (let i = 0; i < ground.e.length; i++) {
    e0 = Math.min(e0, ground.e[i]);
    e1 = Math.max(e1, ground.e[i]);
    n0 = Math.min(n0, ground.n[i]);
    n1 = Math.max(n1, ground.n[i]);
  }
  const edges: number[] = [];
  for (let f = 0; f < ground.tri.length && edges.length < 4000; f += 3 * Math.max(1, Math.floor(ground.tri.length / 12000))) {
    const a = ground.tri[f];
    const b = ground.tri[f + 1];
    edges.push(Math.hypot(ground.e[a] - ground.e[b], ground.n[a] - ground.n[b]));
  }
  edges.sort((a, b) => a - b);
  const typical = edges[edges.length >> 1] || 2;
  let cell = Math.max(0.5, Math.min(2, typical / 3));
  cell = Math.round(cell * 4) / 4;
  while (((e1 - e0) / cell + 1) * ((n1 - n0) / cell + 1) > 1000 * 1000) cell *= 1.25;
  const nx = Math.floor((e1 - e0) / cell) + 1;
  const nz = Math.floor((n1 - n0) / cell) + 1;
  const heights = raster(ground, nx, nz, cell, e0, n1);
  const g: SiteGrid = { format: design ? 'LandXML TIN + design' : 'LandXML TIN', nx, nz, cell, e0, n0: n1, heights, notes };
  if (design) g.design = raster(design, nx, nz, cell, e0, n1);
  const proj = all(doc, 'CoordinateSystem')[0];
  const crs = proj?.getAttribute('epsgCode') ?? proj?.getAttribute('name') ?? proj?.getAttribute('ogcWktCode');
  if (crs) g.crs = /^\d+$/.test(crs) ? `EPSG:${crs}` : crs;
  notes.unshift(`"${ground.name}" ${ground.tri.length / 3} triangles${design ? `, design "${design.name}"` : ''}`);
  return g;
}

/** Heights of a TIN on a grid (row 0 at northing nTop, column 0 at easting e0); NaN off the TIN. */
function raster(t: Tin, nx: number, nz: number, cell: number, e0: number, nTop: number): Float32Array {
  const out = new Float32Array(nx * nz).fill(NaN);
  const X = (i: number) => (t.e[i] - e0) / cell;
  const Y = (i: number) => (nTop - t.n[i]) / cell;
  for (let f = 0; f < t.tri.length; f += 3) {
    const a = t.tri[f];
    const b = t.tri[f + 1];
    const c = t.tri[f + 2];
    const ax = X(a);
    const ay = Y(a);
    const bx = X(b);
    const by = Y(b);
    const cx = X(c);
    const cy = Y(c);
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-12) continue;
    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 1e-6));
    const i1 = Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx) + 1e-6));
    const j0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 1e-6));
    const j1 = Math.min(nz - 1, Math.floor(Math.max(ay, by, cy) + 1e-6));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const u = ((by - cy) * (i - cx) + (cx - bx) * (j - cy)) / den;
        const v = ((cy - ay) * (i - cx) + (ax - cx) * (j - cy)) / den;
        const w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        out[j * nx + i] = u * t.z[a] + v * t.z[b] + w * t.z[c];
      }
    }
  }
  return out;
}
