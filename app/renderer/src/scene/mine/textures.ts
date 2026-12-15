import { DataTexture, LinearMipmapLinearFilter, LinearFilter, RepeatWrapping, ClampToEdgeWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType, type Texture } from 'three';
import { rng } from './noise';

/**
 * Procedural textures for the mine, generated pixel by pixel (no image files,
 * no licences). All tile seamlessly unless noted.
 */

/** Periodic value noise: the lattice wraps every `p` cells, so textures tile. */
class PNoise {
  private readonly v = new Float32Array(256 * 256);
  constructor(seed: number) {
    const r = rng(seed);
    for (let i = 0; i < this.v.length; i++) this.v[i] = r();
  }
  value(x: number, y: number, p: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const w = (i: number) => (((i % p) + p) % p) & 255;
    const x0 = w(xi);
    const x1 = w(xi + 1);
    const y0 = w(yi) << 8;
    const y1 = w(yi + 1) << 8;
    const v = this.v;
    const a = v[y0 + x0] + (v[y0 + x1] - v[y0 + x0]) * fx;
    const b = v[y1 + x0] + (v[y1 + x1] - v[y1 + x0]) * fx;
    return a + (b - a) * fy;
  }
  /** Fractal value noise in [0, 1]; x, y in cells of the base period p. */
  fbm(x: number, y: number, p: number, octaves = 4): number {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.value(x * f, y * f, p * f);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }
}

function makeData(size: number, h = size): { data: Uint8Array; w: number; h: number } {
  return { data: new Uint8Array(size * h * 4), w: size, h };
}

function toTexture(d: { data: Uint8Array; w: number; h: number }, srgb: boolean, repeat = true): DataTexture {
  const tex = new DataTexture(d.data, d.w, d.h, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  if (srgb) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const b8 = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255)));

/** Splat a soft disc (wrapping) into a float buffer. */
function splat(buf: Float32Array, w: number, h: number, cx: number, cy: number, r: number, value: number, mode: 'max' | 'add' | 'set' = 'max') {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      const k = Math.sqrt(1 - d2 / r2);
      const i = (((y % h) + h) % h) * w + (((x % w) + w) % w);
      const v = value * k;
      if (mode === 'max') buf[i] = Math.max(buf[i], v);
      else if (mode === 'add') buf[i] += v;
      else buf[i] = buf[i] * (1 - k) + value * k;
    }
  }
}

/**
 * Ground detail for flat surfaces: compacted gravel and fines. RGB is a grey
 * multiplier around 0.8 (the terrain's vertex colour carries the hue), A is height.
 */
export function gravelTexture(size = 512): DataTexture {
  const n = new PNoise(11);
  const r = rng(12);
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  // Pebbles of several sizes.
  for (let i = 0; i < 2600; i++) {
    const rad = 1.5 + Math.pow(r(), 3) * 9;
    const x = r() * size;
    const y = r() * size;
    splat(height, size, size, x, y, rad, 0.5 + r() * 0.5);
    splat(tone, size, size, x, y, rad * 0.9, (r() - 0.5) * 0.5, 'set');
  }
  const d = makeData(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const u = (x / size) * 8;
      const v = (y / size) * 8;
      const base = n.fbm(u, v, 8, 5);
      const fine = n.value(x * 0.5, y * 0.5, size / 2);
      const h = base * 0.45 + height[i] * 0.5 + fine * 0.08;
      const g = 0.74 + (base - 0.5) * 0.22 + tone[i] * 0.2 + (fine - 0.5) * 0.07 + (r() - 0.5) * 0.03;
      d.data[i * 4] = b8(g * 1.02);
      d.data[i * 4 + 1] = b8(g);
      d.data[i * 4 + 2] = b8(g * 0.97);
      d.data[i * 4 + 3] = b8(h);
    }
  }
  return toTexture(d, true);
}

/**
 * Rock detail for steep faces: blasted rock with horizontal bedding, cracks and
 * blocky facets. Same layout as gravelTexture (RGB grey multiplier, A height).
 */
export function rockTexture(size = 512): DataTexture {
  const n = new PNoise(21);
  const r = rng(22);
  const d = makeData(size);
  const blocks = new Float32Array(size * size);
  // Blocky facets: large splats at random levels.
  for (let i = 0; i < 700; i++) {
    const rad = 6 + r() * 26;
    splat(blocks, size, size, r() * size, r() * size, rad, r(), 'set');
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const u = (x / size) * 4;
      const v = (y / size) * 4;
      const bedding = n.fbm(u * 0.5, v * 6, 2, 3); // stretched along x: layers
      const fracture = n.fbm(u * 6, v * 0.75, 3, 3); // stretched along y: blast fractures run down the face
      const crack = 1 - Math.abs(n.fbm(u * 2, v * 2, 8, 4) * 2 - 1);
      const crackLine = Math.pow(Math.max(0, crack - 0.9) / 0.1, 2);
      const grain = n.fbm(x / 8, y / 8, size / 8, 3);
      const h = blocks[i] * 0.25 + bedding * 0.3 + fracture * 0.3 + grain * 0.15 - crackLine * 0.15;
      const g = 0.72 + (bedding - 0.5) * 0.26 + (fracture - 0.5) * 0.22 + (blocks[i] - 0.5) * 0.04 + (grain - 0.5) * 0.1 - crackLine * 0.07;
      d.data[i * 4] = b8(g * 1.03);
      d.data[i * 4 + 1] = b8(g);
      d.data[i * 4 + 2] = b8(g * 0.96);
      d.data[i * 4 + 3] = b8(Math.max(0, h));
    }
  }
  return toTexture(d, true);
}

/** Paint wear: colour multiplier (white = clean paint; chips and scratches show dark primer). */
export function paintWear(size = 512): { map: DataTexture; rough: DataTexture } {
  const n = new PNoise(31);
  const r = rng(32);
  const chip = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = n.fbm((x / size) * 48, (y / size) * 48, 48, 3);
      chip[y * size + x] = Math.max(0, (v - 0.79) / 0.05);
    }
  }
  // Scratches: short thin strokes.
  for (let s = 0; s < 70; s++) {
    let x = r() * size;
    let y = r() * size;
    const a = r() * Math.PI * 2;
    const len = 4 + r() * 22;
    const k = 0.25 + r() * 0.35;
    for (let t = 0; t < len; t++) {
      x += Math.cos(a) + (r() - 0.5) * 0.3;
      y += Math.sin(a) + (r() - 0.5) * 0.3;
      const i = (((Math.round(y) % size) + size) % size) * size + (((Math.round(x) % size) + size) % size);
      chip[i] = Math.max(chip[i], k * 0.8);
    }
  }
  const map = makeData(size);
  const rough = makeData(size);
  for (let i = 0; i < size * size; i++) {
    const c = Math.min(1, chip[i]);
    const x = i % size;
    const y = (i / size) | 0;
    const mottle = n.fbm(x / 32, y / 32, size / 32, 3);
    const clean = 0.93 + (mottle - 0.5) * 0.12;
    // Chips show dull brown primer and a little bare steel.
    const g = clean * (1 - c) + 0.42 * c;
    map.data[i * 4] = b8(g);
    map.data[i * 4 + 1] = b8(g * (1 - c * 0.18));
    map.data[i * 4 + 2] = b8(g * (1 - c * 0.35));
    map.data[i * 4 + 3] = 255;
    rough.data[i * 4] = 0;
    rough.data[i * 4 + 1] = b8(0.5 + (mottle - 0.5) * 0.3 + c * 0.25); // roughness (G)
    rough.data[i * 4 + 2] = b8(c * 0.25); // metalness (B): some bare steel in chips
    rough.data[i * 4 + 3] = 255;
  }
  return { map: toTexture(map, true), rough: toTexture(rough, false) };
}

/** Diamond tread plate (walkways, fenders, steps): grey multiplier + height in A. */
export function treadPlate(size = 256): DataTexture {
  const d = makeData(size);
  const n = new PNoise(41);
  const cells = 8;
  const cs = size / cells;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const cx = (x % cs) / cs - 0.5;
      const cy = (y % cs) / cs - 0.5;
      const odd = (Math.floor(x / cs) + Math.floor(y / cs)) % 2 === 0;
      // A lentil-shaped bump, alternating direction per cell.
      const a = odd ? cx + cy : cx - cy;
      const b = odd ? cx - cy : cx + cy;
      const lentil = Math.max(0, 1 - (a * a) / 0.11 - (b * b) / 0.007);
      const wear = n.fbm(x / 16, y / 16, size / 16, 3);
      const g = 0.55 + lentil * 0.25 * wear + (wear - 0.5) * 0.25;
      d.data[i * 4] = b8(g);
      d.data[i * 4 + 1] = b8(g);
      d.data[i * 4 + 2] = b8(g);
      d.data[i * 4 + 3] = b8(Math.min(1, lentil * 1.4));
    }
  }
  return toTexture(d, true);
}

/** Radiator guard / grille: dark holes in a hex pattern on a light frame (A unused). */
export function grilleTexture(size = 256): DataTexture {
  const d = makeData(size);
  const pitch = size / 16;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / (pitch * 0.866));
      const ox = row % 2 ? pitch / 2 : 0;
      const cx = ((x + ox) % pitch) - pitch / 2;
      const cy = (y % (pitch * 0.866)) - (pitch * 0.866) / 2;
      const hole = Math.hypot(cx, cy) < pitch * 0.36;
      const g = hole ? 0.04 : 0.85;
      const i = (y * size + x) * 4;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = b8(g);
      d.data[i + 3] = 255;
    }
  }
  return toTexture(d, true);
}

/** Ribbed rubber floor mat: grey multiplier + height. */
export function matTexture(size = 256): DataTexture {
  const d = makeData(size);
  const n = new PNoise(51);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const rib = Math.pow(Math.max(0, Math.sin((y / size) * Math.PI * 2 * 16)), 0.6);
      const grime = n.fbm(x / 32, y / 32, size / 32, 3);
      const g = 0.5 + rib * 0.15 + (grime - 0.5) * 0.4;
      const i = (y * size + x) * 4;
      d.data[i] = b8(g * 1.05);
      d.data[i + 1] = b8(g);
      d.data[i + 2] = b8(g * 0.92);
      d.data[i + 3] = b8(rib);
    }
  }
  return toTexture(d, true);
}

/** Woven seat fabric. */
export function fabricTexture(size = 128): DataTexture {
  const d = makeData(size);
  const n = new PNoise(61);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = (Math.sin(x * 1.6) * Math.sin(y * 1.6) + 1) / 2;
      const mottle = n.fbm(x / 16, y / 16, size / 16, 3);
      const g = 0.65 + weave * 0.2 + (mottle - 0.5) * 0.25;
      const i = (y * size + x) * 4;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = b8(g);
      d.data[i + 3] = b8(weave);
    }
  }
  return toTexture(d, true);
}

/** Haul-truck tyre tread, wrapped once around the tyre (u) across its width (v). */
export function tyreTexture(w = 1024, h = 128): DataTexture {
  const d = makeData(w, h);
  const n = new PNoise(71);
  const lugs = 36;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = y / h - 0.5; // across the width
      const u = (x / w) * lugs; // around
      // Chevron lugs: offset by |v|.
      const phase = (u + Math.abs(v) * 1.6) % 1;
      const lug = phase < 0.55 && Math.abs(v) > 0.06 ? 1 : 0;
      const grime = n.fbm((x / w) * 32, (y / h) * 4, 32, 3);
      const g = 0.1 + lug * 0.06 + grime * 0.12;
      const i = (y * w + x) * 4;
      d.data[i] = b8(g * 1.15);
      d.data[i + 1] = b8(g * 1.05);
      d.data[i + 2] = b8(g);
      d.data[i + 3] = b8(lug);
    }
  }
  return toTexture(d, true);
}

/**
 * Window glass: a faint tint plus a film of mine dust, heavier toward the
 * edges and bottom. With `wiper`, the arc a windscreen wiper sweeps is clean,
 * with a ridge of dust along its edge. RGBA (A = opacity). Not tiling.
 */
export function glassTexture(wiper: boolean, w = 512, h = 384): DataTexture {
  const d = makeData(w, h);
  const n = new PNoise(wiper ? 81 : 82);
  const r = rng(83);
  const spots = new Float32Array(w * h);
  for (let i = 0; i < 500; i++) splat(spots, w, h, r() * w, r() * h, 0.8 + r() * 2, 0.3 + r() * 0.7);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h; // 0 = bottom (a DataTexture's first row is v = 0)
      const film = n.fbm(u * 6, v * 4.5, 6, 5);
      const edge = Math.max(Math.pow(1 - Math.min(u, 1 - u) * 2, 6), Math.pow(1 - Math.min(v, 1 - v) * 2, 6));
      let dust = 0.08 + film * 0.2 + edge * 0.3 + (1 - v) * 0.08;
      if (wiper) {
        // Pivot under the bottom middle; the blade sweeps ±72° at radii 0.12..0.92 (in heights).
        const px = (u - 0.5) * (w / h);
        const py = v + 0.04;
        const rad = Math.hypot(px, py);
        const ang = Math.abs(Math.atan2(px, py));
        const inArc = rad > 0.14 && rad < 0.92 && ang < 1.26;
        if (inArc) dust *= 0.18;
        // A ridge of dust where the blade stops.
        const ridge = Math.max(0, 1 - Math.abs(rad - 0.92) / 0.02) * (ang < 1.26 ? 1 : 0) + Math.max(0, 1 - Math.abs(ang - 1.26) / 0.03) * (rad > 0.14 && rad < 0.92 ? 1 : 0);
        dust += ridge * 0.18;
      }
      dust += spots[y * w + x] * 0.18;
      dust = Math.min(0.9, dust);
      const i = (y * w + x) * 4;
      // Tint (cool) blends to dust (warm) with the dust amount.
      d.data[i] = b8(0.55 + dust * 0.35);
      d.data[i + 1] = b8(0.6 + dust * 0.25);
      d.data[i + 2] = b8(0.6 + dust * 0.1);
      d.data[i + 3] = b8(0.03 + dust * 0.5);
    }
  }
  return toTexture(d, true, false);
}

/** Soft, lumpy puff for dust and exhaust particles (white; tinted per particle). Not tiling. */
export function puffTexture(size = 128): DataTexture {
  const d = makeData(size);
  const n = new PNoise(91);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / size - 0.5) * 2;
      const dy = (y / size - 0.5) * 2;
      const r = Math.hypot(dx, dy);
      const lump = n.fbm((x / size) * 4, (y / size) * 4, 4, 4);
      const a = Math.max(0, 1 - r * (0.85 + lump * 0.5));
      const i = (y * size + x) * 4;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = 255;
      d.data[i + 3] = b8(Math.pow(a, 1.6));
    }
  }
  return toTexture(d, false, false);
}

/** Track imprints left in the dirt: grouser bars across a strip (dark = pressed in). */
export function trackMarkTexture(w = 64, h = 512): DataTexture {
  const d = makeData(w, h);
  const n = new PNoise(101);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const bar = Math.pow(Math.max(0, Math.sin((y / h) * Math.PI * 2 * 22)), 3);
      const edge = Math.min(1, Math.min(x, w - 1 - x) / 6);
      const noise = n.fbm((x / w) * 2, (y / h) * 16, 2, 3);
      const i = (y * w + x) * 4;
      const g = 0.35 + bar * 0.25;
      d.data[i] = b8(g);
      d.data[i + 1] = b8(g * 0.95);
      d.data[i + 2] = b8(g * 0.88);
      d.data[i + 3] = b8(edge * (0.35 + bar * 0.35) * (0.6 + noise * 0.6));
    }
  }
  return toTexture(d, true);
}

export function setAnisotropy(textures: Texture[], n: number): void {
  for (const t of textures) {
    t.anisotropy = n;
    t.needsUpdate = true;
  }
}
