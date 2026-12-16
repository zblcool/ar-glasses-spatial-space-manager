import type { SiteGrid } from './surface';

/**
 * GeoTIFF DEM reader: the first band of the first image. Strips or tiles;
 * uncompressed, Deflate, LZW or PackBits; horizontal and floating-point
 * predictors; 8 to 64-bit integer or float samples. Georeferencing from the
 * pixel scale and tie point (or the transformation matrix), the CRS from the
 * GeoKeys, no-data from GDAL's tag. Not read: BigTIFF, JPEG, rotated grids.
 */

const enum Tag {
  Width = 256,
  Height = 257,
  Bits = 258,
  Compression = 259,
  StripOffsets = 273,
  Samples = 277,
  RowsPerStrip = 278,
  StripCounts = 279,
  Planar = 284,
  Predictor = 317,
  TileWidth = 322,
  TileLength = 323,
  TileOffsets = 324,
  TileCounts = 325,
  SampleFormat = 339,
  PixelScale = 33550,
  Tiepoint = 33922,
  Transform = 34264,
  GeoKeys = 34735,
  GeoDoubles = 34736,
  GeoAscii = 34737,
  NoData = 42113,
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8 };

export async function readGeoTiff(buf: ArrayBuffer): Promise<SiteGrid> {
  const dv = new DataView(buf);
  const order = dv.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) throw new Error('not a TIFF file');
  const le = order === 0x4949;
  const magic = dv.getUint16(2, le);
  if (magic === 43) throw new Error('BigTIFF is not supported: save the DEM as a classic GeoTIFF');
  if (magic !== 42) throw new Error('not a TIFF file');
  const ifd = dv.getUint32(4, le);
  const tags = new Map<number, number[] | string>();
  const n = dv.getUint16(ifd, le);
  for (let e = 0; e < n; e++) {
    const p = ifd + 2 + e * 12;
    const tag = dv.getUint16(p, le);
    const type = dv.getUint16(p + 2, le);
    const count = dv.getUint32(p + 4, le);
    const size = (TYPE_SIZE[type] ?? 1) * count;
    const at = size <= 4 ? p + 8 : dv.getUint32(p + 8, le);
    if (at + size > buf.byteLength) continue;
    if (type === 2) {
      tags.set(tag, new TextDecoder().decode(new Uint8Array(buf, at, Math.max(0, count - 1))));
      continue;
    }
    const vals: number[] = [];
    for (let i = 0; i < count; i++) {
      const q = at + i * (TYPE_SIZE[type] ?? 1);
      switch (type) {
        case 1:
        case 7:
          vals.push(dv.getUint8(q));
          break;
        case 6:
          vals.push(dv.getInt8(q));
          break;
        case 3:
          vals.push(dv.getUint16(q, le));
          break;
        case 8:
          vals.push(dv.getInt16(q, le));
          break;
        case 4:
          vals.push(dv.getUint32(q, le));
          break;
        case 9:
          vals.push(dv.getInt32(q, le));
          break;
        case 5:
          vals.push(dv.getUint32(q, le) / (dv.getUint32(q + 4, le) || 1));
          break;
        case 10:
          vals.push(dv.getInt32(q, le) / (dv.getInt32(q + 4, le) || 1));
          break;
        case 11:
          vals.push(dv.getFloat32(q, le));
          break;
        case 12:
          vals.push(dv.getFloat64(q, le));
          break;
        default:
          vals.push(0);
      }
    }
    tags.set(tag, vals);
  }
  const num = (t: Tag, d?: number): number => {
    const v = tags.get(t);
    if (Array.isArray(v) && v.length) return v[0];
    if (d === undefined) throw new Error(`TIFF tag ${t} missing`);
    return d;
  };
  const arr = (t: Tag): number[] | null => {
    const v = tags.get(t);
    return Array.isArray(v) ? v : null;
  };
  const W = num(Tag.Width);
  const H = num(Tag.Height);
  const spp = num(Tag.Samples, 1);
  const bits = num(Tag.Bits, 8);
  const fmt = num(Tag.SampleFormat, 1);
  const comp = num(Tag.Compression, 1);
  const pred = num(Tag.Predictor, 1);
  const planar = num(Tag.Planar, 1);
  if (![8, 16, 32, 64].includes(bits)) throw new Error(`${bits}-bit samples are not supported`);
  if (![1, 5, 8, 32946, 32773].includes(comp)) throw new Error(`TIFF compression ${comp} is not supported (use none, Deflate or LZW)`);
  const bps = bits / 8;
  // Bytes per pixel in the decoded blocks (the first band only when bands are planes).
  const ppx = planar === 2 ? bps : bps * spp;

  const tiled = tags.has(Tag.TileWidth);
  const bw = tiled ? num(Tag.TileWidth) : W;
  const bh = tiled ? num(Tag.TileLength) : Math.min(H, num(Tag.RowsPerStrip, H));
  const offs = arr(tiled ? Tag.TileOffsets : Tag.StripOffsets);
  const cnts = arr(tiled ? Tag.TileCounts : Tag.StripCounts);
  if (!offs || !cnts) throw new Error('TIFF has no image data');
  const across = Math.ceil(W / bw);
  const down = Math.ceil(H / bh);

  const heights = new Float32Array(W * H);
  const nd = tags.get(Tag.NoData);
  const noData = typeof nd === 'string' && nd.trim() !== '' ? Number(nd.trim()) : NaN;
  const nBlocks = Math.min(across * down, offs.length);
  const rowsOf = (b: number) => (tiled ? bh : Math.min(bh, H - Math.floor(b / across) * bh));
  // Deflate blocks all at once (each is a stream: one at a time waits a frame each).
  const inflated = comp === 8 || comp === 32946 ? await Promise.all(Array.from({ length: nBlocks }, (_, b) => inflate(new Uint8Array(buf, offs[b], Math.min(cnts[b], buf.byteLength - offs[b]))))) : null;
  for (let b = 0; b < nBlocks; b++) {
    const raw = new Uint8Array(buf, offs[b], Math.min(cnts[b], buf.byteLength - offs[b]));
    const rows = rowsOf(b);
    const size = bw * rows * ppx;
    let block: Uint8Array;
    if (inflated) block = inflated[b];
    else if (comp === 1) block = raw;
    else if (comp === 5) block = lzw(raw, size);
    else block = packBits(raw, size);
    if (block.length < size) {
      const pad = new Uint8Array(size);
      pad.set(block);
      block = pad;
    }
    let readLe = le;
    if (pred === 2) undoHorizontal(block, bw, rows, ppx / bps, bps, le);
    else if (pred === 3) {
      block = undoFloat(block, bw, rows, ppx / bps, bps);
      readLe = true;
    }
    const bdv = new DataView(block.buffer, block.byteOffset, block.byteLength);
    const bx = (b % across) * bw;
    const by = Math.floor(b / across) * bh;
    for (let y = 0; y < rows; y++) {
      const gy = by + y;
      if (gy >= H) break;
      for (let x = 0; x < bw; x++) {
        const gx = bx + x;
        if (gx >= W) continue;
        const q = (y * bw + x) * ppx;
        let v: number;
        if (fmt === 3) v = bps === 4 ? bdv.getFloat32(q, readLe) : bdv.getFloat64(q, readLe);
        else if (fmt === 2) v = bps === 1 ? bdv.getInt8(q) : bps === 2 ? bdv.getInt16(q, readLe) : bps === 4 ? bdv.getInt32(q, readLe) : Number(bdv.getBigInt64(q, readLe));
        else v = bps === 1 ? bdv.getUint8(q) : bps === 2 ? bdv.getUint16(q, readLe) : bps === 4 ? bdv.getUint32(q, readLe) : Number(bdv.getBigUint64(q, readLe));
        if (!Number.isFinite(v) || v === noData || v < -1e20 || v > 1e20) v = NaN;
        heights[gy * W + gx] = v;
      }
    }
  }

  // Georeferencing.
  const notes: string[] = [];
  const keys = geoKeys(arr(Tag.GeoKeys), arr(Tag.GeoDoubles), tags.get(Tag.GeoAscii));
  const area = (keys.get(1025) ?? 1) === 1; // RasterPixelIsArea: the tie point is a pixel's corner
  let sx = 1;
  let sy = 1;
  let e0 = 0;
  let n0 = 0;
  const m = arr(Tag.Transform);
  const scale = arr(Tag.PixelScale);
  const tie = arr(Tag.Tiepoint);
  if (m && m.length >= 16) {
    if (Math.abs(m[1]) > 1e-9 || Math.abs(m[4]) > 1e-9) notes.push('rotation in the transform ignored');
    sx = m[0];
    sy = -m[5];
    e0 = m[3] + (area ? 0.5 : 0) * sx;
    n0 = m[7] - (area ? 0.5 : 0) * sy;
  } else if (scale && tie && tie.length >= 6) {
    sx = scale[0];
    sy = scale[1];
    e0 = tie[3] + (0 - tie[0] + (area ? 0.5 : 0)) * sx;
    n0 = tie[4] - (0 - tie[1] + (area ? 0.5 : 0)) * sy;
  } else notes.push('no georeferencing: 1 m pixels assumed');
  let crs = 'local';
  const model = keys.get(1024);
  const projected = keys.get(3072);
  const geographic = keys.get(2048);
  if (typeof projected === 'number' && projected !== 32767) crs = `EPSG:${projected}`;
  else if (typeof geographic === 'number' && geographic !== 32767) crs = `EPSG:${geographic}`;
  const citation = keys.get(1026) ?? keys.get(3073);
  if (crs === 'local' && typeof citation === 'string' && citation) crs = citation;
  // Degrees (a geographic CRS) to metres, round the grid's middle.
  if (model === 2 || (Math.abs(sx) < 0.01 && Math.abs(e0) <= 180 && Math.abs(n0) <= 90)) {
    const lat = ((n0 - (sy * H) / 2) * Math.PI) / 180;
    const mx = 111320 * Math.cos(lat);
    const my = 110574;
    notes.push('geographic coordinates: converted to metres round the middle');
    sx *= mx;
    sy *= my;
    e0 *= mx;
    n0 *= my;
  }
  // Feet.
  const unit = keys.get(3076);
  const feet = unit === 9002 ? 0.3048 : unit === 9003 ? 1200 / 3937 : 1;
  if (feet !== 1) {
    sx *= feet;
    sy *= feet;
    e0 *= feet;
    n0 *= feet;
  }
  const vUnit = keys.get(4099);
  const vFeet = vUnit === 9002 ? 0.3048 : vUnit === 9003 ? 1200 / 3937 : feet;
  if (vFeet !== 1) for (let k = 0; k < heights.length; k++) heights[k] *= vFeet;
  if (Math.abs(Math.abs(sx) - Math.abs(sy)) > 0.01 * Math.abs(sx)) notes.push(`non-square pixels (${sx.toFixed(2)} × ${sy.toFixed(2)} m): resampled square`);
  const cell = Math.abs(sx);
  const grid = Math.abs(Math.abs(sx) - Math.abs(sy)) > 0.01 * Math.abs(sx) ? resample(heights, W, H, Math.abs(sx), Math.abs(sy)) : { h: heights, w: W, d: H };
  return { format: 'GeoTIFF DEM', nx: grid.w, nz: grid.d, cell, e0, n0, heights: grid.h, crs, notes };
}

/** Non-square pixels to square ones of the x size (nearest row). */
function resample(h: Float32Array, W: number, H: number, sx: number, sy: number): { h: Float32Array; w: number; d: number } {
  const d = Math.max(2, Math.round((H * sy) / sx));
  const out = new Float32Array(W * d);
  for (let j = 0; j < d; j++) {
    const src = Math.min(H - 1, Math.round((j * sx) / sy));
    out.set(h.subarray(src * W, src * W + W), j * W);
  }
  return { h: out, w: W, d };
}

function geoKeys(dir: number[] | null, doubles: number[] | null, ascii: number[] | string | undefined): Map<number, number | string> {
  const out = new Map<number, number | string>();
  if (!dir || dir.length < 4) return out;
  const n = dir[3];
  for (let k = 0; k < n; k++) {
    const [id, loc, count, off] = dir.slice(4 + k * 4, 8 + k * 4);
    if (loc === 0) out.set(id, off);
    else if (loc === Tag.GeoDoubles && doubles) out.set(id, doubles[off]);
    else if (loc === Tag.GeoAscii && typeof ascii === 'string') out.set(id, ascii.slice(off, off + count).replace(/\|$/, ''));
  }
  return out;
}

async function inflate(src: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(src.length);
  copy.set(src);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** TIFF LZW: MSB-first codes, 9 to 12 bits, early change. */
function lzw(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const len = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
    len[i] = 1;
  }
  let next = 258;
  let width = 9;
  let bit = 0;
  let op = 0;
  let prev = -1;
  const total = src.length * 8;
  const emit = (code: number) => {
    const l = len[code];
    let p = op + l - 1;
    let c = code;
    while (c >= 0) {
      if (p < size) out[p] = suffix[c];
      p--;
      c = prefix[c];
    }
    op += l;
  };
  while (bit + width <= total && op < size) {
    let code = 0;
    for (let k = 0; k < width; k++, bit++) code = (code << 1) | ((src[bit >> 3] >> (7 - (bit & 7))) & 1);
    if (code === 257) break;
    if (code === 256) {
      next = 258;
      width = 9;
      prev = -1;
      continue;
    }
    if (prev < 0) {
      emit(code);
      prev = code;
      continue;
    }
    if (code < next) {
      emit(code);
      if (next < 4096) {
        prefix[next] = prev;
        suffix[next] = first[code];
        first[next] = first[prev];
        len[next] = len[prev] + 1;
        next++;
      }
    } else {
      // The code being defined right now: prev + prev's first byte.
      if (next < 4096) {
        prefix[next] = prev;
        suffix[next] = first[prev];
        first[next] = first[prev];
        len[next] = len[prev] + 1;
        next++;
      }
      emit(next - 1);
    }
    prev = code < next ? code : next - 1;
    if (next + 1 >= 1 << width && width < 12) width++;
  }
  return out;
}

function packBits(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let i = 0;
  let o = 0;
  while (i < src.length && o < size) {
    const n = (src[i++] << 24) >> 24;
    if (n >= 0) {
      for (let k = 0; k <= n && o < size; k++) out[o++] = src[i++];
    } else if (n !== -128) {
      const v = src[i++];
      for (let k = 0; k < 1 - n && o < size; k++) out[o++] = v;
    }
  }
  return out;
}

/** Predictor 2: each sample is stored as the difference from the one to its left. */
function undoHorizontal(b: Uint8Array, w: number, rows: number, spp: number, bps: number, le: boolean): void {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let y = 0; y < rows; y++) {
    for (let x = 1; x < w; x++) {
      for (let s = 0; s < spp; s++) {
        const q = ((y * w + x) * spp + s) * bps;
        const p = q - spp * bps;
        if (bps === 1) b[q] = (b[q] + b[p]) & 0xff;
        else if (bps === 2) dv.setUint16(q, (dv.getUint16(q, le) + dv.getUint16(p, le)) & 0xffff, le);
        else if (bps === 4) dv.setUint32(q, (dv.getUint32(q, le) + dv.getUint32(p, le)) >>> 0, le);
      }
    }
  }
}

/** Predictor 3 (floating point): bytes split into planes (most significant first), then differenced. Out: little-endian. */
function undoFloat(b: Uint8Array, w: number, rows: number, spp: number, bps: number): Uint8Array {
  const out = new Uint8Array(b.length);
  const wc = w * spp;
  const row = wc * bps;
  for (let y = 0; y < rows; y++) {
    const r = b.subarray(y * row, y * row + row);
    for (let i = 1; i < row; i++) r[i] = (r[i] + r[i - 1]) & 0xff;
    for (let k = 0; k < wc; k++) for (let p = 0; p < bps; p++) out[y * row + k * bps + (bps - 1 - p)] = r[p * wc + k];
  }
  return out;
}
