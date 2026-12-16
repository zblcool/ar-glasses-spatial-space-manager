import type { SiteGrid } from './surface';

/**
 * Point clouds to a height grid: XYZ / CSV / TXT / PTS text (x y z, optional
 * r g b, a header row naming the columns is understood) and PLY (ASCII or
 * binary, vertices with optional colour). Each grid cell gets the mean height
 * (and colour) of the points in it; empty cells are filled later.
 */

/** Points read: easting, northing, height, colour (0..1) or empty. */
interface Cloud {
  e: Float64Array;
  n: Float64Array;
  z: Float32Array;
  rgb: Float32Array | null;
  count: number;
  notes: string[];
  format: string;
}

export function readPointText(buf: ArrayBuffer, name: string): SiteGrid {
  const text = new TextDecoder().decode(buf);
  const lines = text.split(/\r?\n/);
  let ix = 0;
  let iy = 1;
  let iz = 2;
  let ir = -1;
  let ig = -1;
  let ib = -1;
  let headerSeen = false;
  const notes: string[] = [];
  let cap = 1 << 16;
  let e = new Float64Array(cap);
  let n = new Float64Array(cap);
  let z = new Float32Array(cap);
  let rgb: Float32Array | null = null;
  let count = 0;
  let maxC = 0;
  const pts = /\.pts$/i.test(name);
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li].trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const parts = line.split(/[\s,;]+/);
    const nums = parts.map(Number);
    if (!(Number.isFinite(nums[ix]) && Number.isFinite(nums[iy]) && Number.isFinite(nums[iz])) || parts.length < 3) {
      // A header: find the columns by name.
      if (!headerSeen && count === 0 && parts.some((p) => /[a-z]/i.test(p))) {
        headerSeen = true;
        const names = parts.map((p) => p.toLowerCase().replace(/[^a-z]/g, ''));
        const find = (re: RegExp) => names.findIndex((p) => re.test(p));
        const fx = find(/^(x|e|east|easting|eastings)$/);
        const fy = find(/^(y|n|north|northing|northings)$/);
        const fz = find(/^(z|h|elev|elevation|height|alt|altitude|rl)$/);
        if (fx >= 0 && fy >= 0 && fz >= 0) {
          ix = fx;
          iy = fy;
          iz = fz;
        }
        ir = find(/^(r|red)$/);
        ig = find(/^(g|green)$/);
        ib = find(/^(b|blue)$/);
      }
      continue;
    }
    if (!headerSeen && count === 0) {
      // No header: x y z, then colour (x y z r g b) or intensity and colour (PTS: x y z i r g b).
      if (nums.length >= 7) [ir, ig, ib] = [4, 5, 6];
      else if (nums.length === 6) [ir, ig, ib] = [3, 4, 5];
    }
    if (count === cap) {
      cap *= 2;
      const grow = <T extends Float64Array | Float32Array>(a: T, A: new (n: number) => T): T => {
        const b = new A(cap);
        b.set(a);
        return b;
      };
      e = grow(e, Float64Array);
      n = grow(n, Float64Array);
      z = grow(z, Float32Array);
      if (rgb) {
        const b = new Float32Array(cap * 3);
        b.set(rgb);
        rgb = b;
      }
    }
    e[count] = nums[ix];
    n[count] = nums[iy];
    z[count] = nums[iz];
    if (ir >= 0 && ig >= 0 && ib >= 0 && nums.length > Math.max(ir, ig, ib)) {
      rgb ??= new Float32Array(cap * 3).fill(NaN);
      rgb[count * 3] = nums[ir];
      rgb[count * 3 + 1] = nums[ig];
      rgb[count * 3 + 2] = nums[ib];
      maxC = Math.max(maxC, nums[ir], nums[ig], nums[ib]);
    }
    count++;
  }
  if (rgb) scaleColour(rgb, count, maxC);
  return grid({ e, n, z, rgb, count, notes, format: /\.csv$/i.test(name) ? 'CSV points' : pts ? 'PTS points' : 'XYZ points' });
}

export function readPly(buf: ArrayBuffer): SiteGrid {
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 65536)));
  const end = head.indexOf('end_header');
  if (!head.startsWith('ply') || end < 0) throw new Error('not a PLY file');
  const nl = head.indexOf('\n', end);
  const body = new TextEncoder().encode(head.slice(0, nl + 1)).length;
  let format = 'ascii';
  let vertices = 0;
  let inVertex = false;
  let before = 0; // bytes of elements that come before the vertices (binary) or their lines (ascii)
  let beforeLines = 0;
  const props: Array<{ name: string; type: string }> = [];
  const elements: Array<{ name: string; count: number; props: Array<{ name: string; type: string; list?: boolean }> }> = [];
  for (const raw of head.slice(0, end).split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t[0] === 'format') format = t[1];
    else if (t[0] === 'element') {
      elements.push({ name: t[1], count: Number(t[2]), props: [] });
      inVertex = t[1] === 'vertex';
      if (inVertex) vertices = Number(t[2]);
    } else if (t[0] === 'property' && elements.length) {
      const el = elements[elements.length - 1];
      if (t[1] === 'list') el.props.push({ name: t[4], type: t[3], list: true });
      else {
        el.props.push({ name: t[2], type: t[1] });
        if (inVertex) props.push({ name: t[2], type: t[1] });
      }
    }
  }
  const SIZE: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  for (const el of elements) {
    if (el.name === 'vertex') break;
    if (el.props.some((p) => p.list)) throw new Error('PLY with list elements before its vertices is not supported');
    before += el.count * el.props.reduce((s, p) => s + (SIZE[p.type] ?? 4), 0);
    beforeLines += el.count;
  }
  const at = (re: RegExp) => props.findIndex((p) => re.test(p.name));
  const ix = at(/^x$/);
  const iy = at(/^y$/);
  const iz = at(/^z$/);
  if (ix < 0 || iy < 0 || iz < 0) throw new Error('PLY vertices have no x, y, z');
  const ir = at(/^(red|r|diffuse_red)$/);
  const ig = at(/^(green|g|diffuse_green)$/);
  const ib = at(/^(blue|b|diffuse_blue)$/);
  const e = new Float64Array(vertices);
  const n = new Float64Array(vertices);
  const z = new Float32Array(vertices);
  const rgb = ir >= 0 && ig >= 0 && ib >= 0 ? new Float32Array(vertices * 3) : null;
  let maxC = 0;
  const notes: string[] = [];
  if (format === 'ascii') {
    const lines = new TextDecoder().decode(new Uint8Array(buf, body)).split(/\r?\n/);
    let k = 0;
    for (let li = beforeLines; li < lines.length && k < vertices; li++) {
      const v = lines[li].trim();
      if (!v) continue;
      const p = v.split(/\s+/).map(Number);
      e[k] = p[ix];
      n[k] = p[iy];
      z[k] = p[iz];
      if (rgb) {
        rgb[k * 3] = p[ir];
        rgb[k * 3 + 1] = p[ig];
        rgb[k * 3 + 2] = p[ib];
        maxC = Math.max(maxC, p[ir], p[ig], p[ib]);
      }
      k++;
    }
  } else {
    const le = format === 'binary_little_endian';
    if (!le && format !== 'binary_big_endian') throw new Error(`PLY format ${format} is not supported`);
    const dv = new DataView(buf);
    const offs: number[] = [];
    let stride = 0;
    for (const p of props) {
      offs.push(stride);
      stride += SIZE[p.type] ?? 4;
    }
    const read = (q: number, type: string): number => {
      switch (type) {
        case 'char':
        case 'int8':
          return dv.getInt8(q);
        case 'uchar':
        case 'uint8':
          return dv.getUint8(q);
        case 'short':
        case 'int16':
          return dv.getInt16(q, le);
        case 'ushort':
        case 'uint16':
          return dv.getUint16(q, le);
        case 'int':
        case 'int32':
          return dv.getInt32(q, le);
        case 'uint':
        case 'uint32':
          return dv.getUint32(q, le);
        case 'double':
        case 'float64':
          return dv.getFloat64(q, le);
        default:
          return dv.getFloat32(q, le);
      }
    };
    const base = body + before;
    const count = Math.min(vertices, Math.floor((buf.byteLength - base) / stride));
    for (let k = 0; k < count; k++) {
      const q = base + k * stride;
      e[k] = read(q + offs[ix], props[ix].type);
      n[k] = read(q + offs[iy], props[iy].type);
      z[k] = read(q + offs[iz], props[iz].type);
      if (rgb) {
        rgb[k * 3] = read(q + offs[ir], props[ir].type);
        rgb[k * 3 + 1] = read(q + offs[ig], props[ig].type);
        rgb[k * 3 + 2] = read(q + offs[ib], props[ib].type);
      }
    }
    if (rgb) maxC = props[ir].type.includes('char') || props[ir].type.includes('8') ? 255 : props[ir].type.includes('short') || props[ir].type.includes('16') ? 65535 : 1;
    if (count < vertices) notes.push(`file ends after ${count} of ${vertices} points`);
  }
  if (rgb) scaleColour(rgb, vertices, maxC);
  return grid({ e, n, z, rgb, count: vertices, notes, format: 'PLY points' });
}

function scaleColour(rgb: Float32Array, count: number, max: number): void {
  const s = max > 255 ? 1 / 65535 : max > 1 ? 1 / 255 : 1;
  for (let k = 0; k < count * 3; k++) rgb[k] *= s;
}

/**
 * Points to a grid: the cell from the points' spacing (over the ground they
 * cover, not their bounding box), each cell's height and colour by inverse
 * distance from the points within about two spacings. Cells with no point
 * that near stay gaps (filled later from their neighbours).
 */
function grid(c: Cloud): SiteGrid {
  if (c.count < 3) throw new Error('fewer than 3 points');
  let e0 = Infinity;
  let e1 = -Infinity;
  let n0 = Infinity;
  let n1 = -Infinity;
  for (let k = 0; k < c.count; k++) {
    if (!Number.isFinite(c.e[k] + c.n[k] + c.z[k])) continue;
    e0 = Math.min(e0, c.e[k]);
    e1 = Math.max(e1, c.e[k]);
    n0 = Math.min(n0, c.n[k]);
    n1 = Math.max(n1, c.n[k]);
  }
  const notes = c.notes;
  // Degrees (longitude, latitude) to metres round the middle.
  let kx = 1;
  let ky = 1;
  if (Math.abs(e0) <= 180 && Math.abs(e1) <= 180 && Math.abs(n0) <= 90 && Math.abs(n1) <= 90 && e1 - e0 < 1 && n1 - n0 < 1) {
    kx = 111320 * Math.cos((((n0 + n1) / 2) * Math.PI) / 180);
    ky = 110574;
    notes.push('longitude / latitude: converted to metres round the middle');
  }
  const W = (e1 - e0) * kx;
  const D = (n1 - n0) * ky;
  // Local x (east from the west edge) and y (south from the north edge) of every point.
  const px = new Float32Array(c.count);
  const py = new Float32Array(c.count);
  let n = 0;
  for (let k = 0; k < c.count; k++) {
    const x = (c.e[k] - e0) * kx;
    const y = (n1 - c.n[k]) * ky;
    if (!Number.isFinite(x + y + c.z[k])) {
      px[k] = py[k] = NaN;
      continue;
    }
    px[k] = x;
    py[k] = y;
    n++;
  }
  // Spacing: points over the area of 4 m squares that have any.
  const oc = 4;
  const ow = Math.floor(W / oc) + 1;
  const occ = new Uint8Array(ow * (Math.floor(D / oc) + 1));
  for (let k = 0; k < c.count; k++) if (px[k] === px[k]) occ[Math.floor(py[k] / oc) * ow + Math.floor(px[k] / oc)] = 1;
  let covered = 0;
  for (const o of occ) covered += o;
  const spacing = Math.sqrt((covered * oc * oc) / Math.max(1, n));
  let cell = Math.max(0.5, Math.min(5, Math.round(spacing * 0.9 * 4) / 4));
  while ((W / cell + 1) * (D / cell + 1) > 1200 * 1200) cell *= 1.25;
  const nx = Math.max(2, Math.floor(W / cell) + 1);
  const nz = Math.max(2, Math.floor(D / cell) + 1);
  // Points bucketed by the search radius.
  const R = Math.max(cell, spacing * 1.8);
  const bw = Math.floor(W / R) + 1;
  const bd = Math.floor(D / R) + 1;
  const start = new Int32Array(bw * bd + 1);
  for (let k = 0; k < c.count; k++) if (px[k] === px[k]) start[Math.floor(py[k] / R) * bw + Math.floor(px[k] / R) + 1]++;
  for (let b = 0; b < bw * bd; b++) start[b + 1] += start[b];
  const fillAt = start.slice();
  const order = new Int32Array(n);
  for (let k = 0; k < c.count; k++) if (px[k] === px[k]) order[fillAt[Math.floor(py[k] / R) * bw + Math.floor(px[k] / R)]++] = k;
  const heights = new Float32Array(nx * nz);
  const col = c.rgb ? new Float32Array(nx * nz * 3) : null;
  let empty = 0;
  const R2 = R * R;
  for (let j = 0; j < nz; j++) {
    const y = j * cell;
    const bj = Math.floor(y / R);
    for (let i = 0; i < nx; i++) {
      const x = i * cell;
      const bi = Math.floor(x / R);
      let sw = 0;
      let sz = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let b = Math.max(0, bj - 1); b <= Math.min(bd - 1, bj + 1); b++) {
        for (let a = Math.max(0, bi - 1); a <= Math.min(bw - 1, bi + 1); a++) {
          const q = b * bw + a;
          for (let o = start[q]; o < start[q + 1]; o++) {
            const k = order[o];
            const d2 = (px[k] - x) ** 2 + (py[k] - y) ** 2;
            if (d2 > R2) continue;
            const w = 1 / (d2 + 0.01 * cell * cell);
            sw += w;
            sz += w * c.z[k];
            if (c.rgb) {
              sr += w * c.rgb[k * 3];
              sg += w * c.rgb[k * 3 + 1];
              sb += w * c.rgb[k * 3 + 2];
            }
          }
        }
      }
      const q = j * nx + i;
      if (sw > 0) {
        heights[q] = sz / sw;
        if (col) {
          col[q * 3] = sr / sw;
          col[q * 3 + 1] = sg / sw;
          col[q * 3 + 2] = sb / sw;
        }
      } else {
        heights[q] = NaN;
        if (col) col[q * 3] = col[q * 3 + 1] = col[q * 3 + 2] = NaN;
        empty++;
      }
    }
  }
  notes.unshift(`${n.toLocaleString('en')} points, about ${spacing.toFixed(1)} m apart, on ${cell.toFixed(2)} m cells`);
  if (empty / heights.length > 0.02) notes.push(`${Math.round((empty / heights.length) * 100)}% of the box has no points (filled in)`);
  return { format: c.format, nx, nz, cell, e0: e0 * kx, n0: n1 * ky, heights, rgb: col ?? undefined, notes };
}
