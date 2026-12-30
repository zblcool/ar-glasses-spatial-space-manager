import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { CURVED_SIZE, type CurvedMode } from '../../../shared/types';
import type { ScreenSource } from './ScreenSource';

type G = CanvasRenderingContext2D;
const FONT = '-apple-system, "SF Pro Text", Inter, system-ui, "Helvetica Neue", sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, "DejaVu Sans Mono", monospace';
const MENU_H = 30;

/** Repeatable pseudo-random numbers, so the picture is the same every time. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/**
 * A made-up Mac desktop, drawn here: what the curved display shows when there is no computer to show
 * (the browser preview, no virtual display yet). At work with a film cut, code, the web, notes and music,
 * the way an ultrawide gets used. In the app the display shows the user's own Mac instead.
 */
export class DemoDesktop implements ScreenSource {
  readonly id = 'demo-desktop';
  readonly kind = 'test-pattern';
  readonly label = 'Mac';
  readonly texture: CanvasTexture;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  private readonly g: G;
  private minute = -1;
  /** The desktop under the menu bar, to redraw the clock over. */
  private readonly under: ImageData;

  constructor(readonly mode: CurvedMode) {
    const { width, height } = CURVED_SIZE[mode];
    this.pixelWidth = width;
    this.pixelHeight = height;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    this.g = c.getContext('2d', { willReadFrequently: true })!;
    wallpaper(this.g, width, height);
    windows(this.g, width, mode);
    dock(this.g, width, height);
    this.under = this.g.getImageData(0, 0, width, MENU_H);
    this.texture = new CanvasTexture(c);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 16;
    this.update(Date.now());
  }

  async start(): Promise<void> {}
  stop(): void {}

  update(nowMs: number): void {
    const m = Math.floor(nowMs / 60000);
    if (m === this.minute) return;
    this.minute = m;
    this.g.putImageData(this.under, 0, 0);
    menuBar(this.g, this.pixelWidth, new Date(nowMs));
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

// ---- drawing helpers ----

function rr(g: G, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
function fill(g: G, x: number, y: number, w: number, h: number, c: string | CanvasGradient, r = 0): void {
  g.fillStyle = c;
  if (r) {
    rr(g, x, y, w, h, r);
    g.fill();
  } else g.fillRect(x, y, w, h);
}
function text(g: G, s: string, x: number, y: number, size: number, c: string, weight = 400, font = FONT, align: CanvasTextAlign = 'left'): number {
  g.font = `${weight} ${size}px ${font}`;
  g.fillStyle = c;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillText(s, x, y);
  return g.measureText(s).width;
}
/** Text wrapped to a width; the y after its last line. */
function para(g: G, s: string, x: number, y: number, w: number, size: number, lead: number, c: string, weight = 400): number {
  g.font = `${weight} ${size}px ${FONT}`;
  let line = '';
  for (const word of s.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > w && line) {
      text(g, line, x, y, size, c, weight);
      y += lead;
      line = word;
    } else line = t;
  }
  text(g, line, x, y, size, c, weight);
  return y + lead;
}
function linear(g: G, x0: number, y0: number, x1: number, y1: number, ...stops: string[]): CanvasGradient {
  const l = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s, i) => l.addColorStop(i / (stops.length - 1), s));
  return l;
}

/** A small painted landscape: sky, sun, ranges fading with distance, water. */
function landscape(g: G, x: number, y: number, w: number, h: number, seed: number, r = 0): void {
  const rnd = seeded(seed * 7919 + 17);
  const pal = [
    ['#23305c', '#a35a78', '#f7b27a', '#3a2f55'],
    ['#3d79b8', '#9cc7e6', '#eaf3f6', '#2d4d5c'],
    ['#12253f', '#2f6076', '#c9d9c6', '#10262d'],
    ['#4a3f77', '#d87a86', '#ffd6a0', '#41305a'],
    ['#26667a', '#8fc6bf', '#f5ead0', '#1e4644'],
  ][seed % 5];
  g.save();
  rr(g, x, y, w, h, r);
  g.clip();
  fill(g, x, y, w, h, linear(g, 0, y, 0, y + h * 0.72, pal[0], pal[1], pal[2]));
  const sx = x + w * (0.2 + 0.6 * rnd());
  const sy = y + h * 0.5;
  const sun = g.createRadialGradient(sx, sy, 0, sx, sy, h * 0.6);
  sun.addColorStop(0, 'rgba(255,240,205,0.95)');
  sun.addColorStop(0.08, 'rgba(255,225,175,0.55)');
  sun.addColorStop(1, 'rgba(255,215,165,0)');
  fill(g, x, y, w, h, sun);
  for (let k = 0; k < 5; k++) {
    const base = y + h * (0.55 + 0.05 * k);
    const amp = h * (0.30 - 0.045 * k);
    const ph = rnd() * 40;
    g.beginPath();
    g.moveTo(x, y + h);
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const f = (n: number, a: number) => a * Math.abs(Math.sin(t * n + ph * a * 3));
      const v = f(3.1 + k, 0.5) + f(9.7 + k, 0.26) + f(23, 0.13) + f(61, 0.06) + f(140, 0.03);
      g.lineTo(x + t * w, base - amp * v);
    }
    g.lineTo(x + w, y + h);
    g.globalAlpha = 0.34 + 0.15 * k;
    g.fillStyle = pal[3];
    g.fill();
  }
  g.globalAlpha = 1;
  const wy = y + h * 0.79;
  fill(g, x, wy, w, y + h - wy, linear(g, 0, wy, 0, y + h, pal[1], pal[3]));
  g.globalAlpha = 0.25;
  for (let i = 0; i < 26; i++) fill(g, sx + (rnd() - 0.5) * w * 0.3 * (0.2 + i / 26), wy + (i / 26) * (y + h - wy), w * 0.06 * rnd(), Math.max(1, h * 0.004), pal[2]);
  g.restore();
}

// ---- the desktop ----

function wallpaper(g: G, W: number, H: number): void {
  // Broad overlapping sheets of light, blue into violet and coral.
  fill(g, 0, 0, W, H, linear(g, 0, 0, W, H, '#0d1a4a', '#2a2f8f', '#5a3aa5', '#1a1f5c'));
  const sheets: Array<[number, number, number, string, string]> = [
    [0.30, 0.55, 0.9, '#2b62e0', '#7fb8ff'],
    [0.46, 0.42, 1.7, '#7a4fe0', '#e6a6ff'],
    [0.62, 0.38, 2.6, '#e0568a', '#ffb58a'],
    [0.78, 0.30, 3.4, '#4b2f9c', '#8f7cff'],
    [0.93, 0.26, 4.6, '#14184f', '#3d53c4'],
  ];
  for (const [y0, amp, ph, a, b] of sheets) {
    g.beginPath();
    g.moveTo(0, H);
    for (let i = 0; i <= 240; i++) {
      const t = (i / 240) * (W / H);
      const y = H * (y0 + amp * 0.42 * Math.sin(t * 1.25 + ph) + amp * 0.16 * Math.sin(t * 2.9 + ph * 2.3) - 0.05);
      g.lineTo((i / 240) * W, y);
    }
    g.lineTo(W, H);
    g.closePath();
    g.save();
    g.clip();
    g.shadowColor = 'transparent';
    fill(g, 0, 0, W, H, linear(g, 0, H * (y0 - 0.45), W * 0.12, H * (y0 + 0.5), b, a, '#161a55'));
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.20)';
    g.lineWidth = 2.5;
    g.stroke();
  }
}

function menuBar(g: G, W: number, now: Date): void {
  fill(g, 0, 0, W, MENU_H, 'rgba(20,22,50,0.34)');
  const y = 20.5;
  // The system menu: a plain round mark.
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(26, 15, 6.5, 0, Math.PI * 2);
  g.fill();
  let x = 50;
  x += text(g, 'Cutting Room', x, y, 14.5, '#fff', 700) + 22;
  for (const m of ['File', 'Edit', 'Trim', 'Mark', 'Clip', 'Modify', 'View', 'Window', 'Help']) x += text(g, m, x, y, 14.5, 'rgba(255,255,255,0.96)', 500) + 22;
  const day = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  g.font = `500 14.5px ${FONT}`;
  let r = W - 18;
  text(g, `${day}  ${time}`, r, y, 14.5, '#fff', 500, FONT, 'right');
  r -= g.measureText(`${day}  ${time}`).width + 24;
  // Control center, search, Wi-Fi, battery.
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineWidth = 1.6;
  for (const [dy, dx] of [[10.5, 4], [18.5, -4]] as const) {
    rr(g, r - 16, dy - 3, 16, 6, 3);
    g.stroke();
    g.beginPath();
    g.arc(r - 8 + dx, dy, 2.2, 0, 7);
    g.fill();
  }
  r -= 40;
  g.beginPath();
  g.arc(r, 13.5, 5, 0, 7);
  g.moveTo(r + 3.7, 17.2);
  g.lineTo(r + 7.6, 21);
  g.stroke();
  r -= 28;
  for (const k of [2.4, 5.8, 9.2]) {
    g.beginPath();
    g.arc(r, 20.5, k, -Math.PI * 0.75, -Math.PI * 0.25);
    g.lineWidth = 2.1;
    g.stroke();
  }
  r -= 42;
  g.lineWidth = 1.4;
  rr(g, r, 10, 23, 11, 3.2);
  g.stroke();
  fill(g, r + 2, 12, 15, 7, '#fff', 1.6);
  fill(g, r + 24.4, 13.5, 1.8, 4, '#fff', 1);
}

function frame(g: G, x: number, y: number, w: number, h: number, bg: string | CanvasGradient): void {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.50)';
  g.shadowBlur = 60;
  g.shadowOffsetY = 24;
  fill(g, x, y, w, h, bg, 13);
  g.restore();
}
function rim(g: G, x: number, y: number, w: number, h: number, dark: boolean): void {
  g.lineWidth = 1;
  g.strokeStyle = dark ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.16)';
  rr(g, x + 0.5, y + 0.5, w - 1, h - 1, 12.5);
  g.stroke();
}
function lights(g: G, x: number, y: number, live = true): void {
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    g.fillStyle = live ? c : 'rgba(128,128,132,0.55)';
    g.beginPath();
    g.arc(x + i * 21, y, 6.5, 0, 7);
    g.fill();
  });
}

function windows(g: G, W: number, mode: CurvedMode): void {
  const c = W / 2;
  if (mode === 'ultrawide') {
    notes(g, c - 2490, 108, 660, 560);
    calendar(g, c - 2440, 724, 660, 560);
    code(g, c - 1760, 82, 820, 1190);
    browser(g, c + 950, 82, 990, 1190);
    music(g, c + 1994, 110, 500, 560);
    messages(g, c + 1970, 728, 526, 556);
    editor(g, c - 895, 66, 1790, 1220);
  } else if (mode === 'wide') {
    code(g, c - 1640, 96, 760, 1170);
    browser(g, c + 860, 96, 790, 1170);
    editor(g, c - 850, 66, 1690, 1220);
  } else {
    notes(g, c - 1240, 120, 640, 560);
    music(g, c + 740, 740, 480, 540);
    editor(g, c - 850, 70, 1600, 1160);
  }
}

/** A film editor: viewer, browser of clips, inspector, timeline. */
function editor(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, '#1d1d20');
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  fill(g, x, y, w, 52, '#2a2a2e');
  lights(g, x + 24, y + 26);
  text(g, 'North Shore — Cut 07', x + w / 2, y + 32, 15, '#e8e8ec', 600, FONT, 'center');
  ['▦', '♫', 'T', '✦'].forEach((s, i) => text(g, s, x + 120 + i * 42, y + 33, 18, i ? '#9a9aa2' : '#5aa2ff', 500));
  fill(g, x + w - 120, y + 13, 96, 27, '#3a6ff0', 7);
  text(g, 'Export', x + w - 72, y + 31.5, 14, '#fff', 600, FONT, 'center');
  const top = y + 52;
  const mid = Math.round(h * 0.565);
  const lib = Math.round(w * 0.245);
  const ins = Math.round(w * 0.185);
  // Clips.
  fill(g, x, top, lib, mid - 52, '#232326');
  text(g, 'North Shore', x + 20, top + 34, 15, '#f0f0f3', 600);
  text(g, '48 clips', x + lib - 20, top + 34, 13, '#8d8d95', 400, FONT, 'right');
  const tw = (lib - 52) / 2;
  const th = tw * 0.5625;
  g.save();
  g.beginPath();
  g.rect(x, top + 50, lib, mid - 102);
  g.clip();
  for (let i = 0; i < 12; i++) {
    const tx = x + 20 + (i % 2) * (tw + 12);
    const ty = top + 54 + Math.floor(i / 2) * (th + 32);
    landscape(g, tx, ty, tw, th, i + 3, 6);
    if (i === 2) {
      g.strokeStyle = '#ffc940';
      g.lineWidth = 3;
      rr(g, tx, ty, tw, th, 6);
      g.stroke();
    }
    text(g, `A00${1 + (i % 7)}_C0${12 + i * 3}`, tx + 2, ty + th + 18, 12, '#a6a6ae');
  }
  g.restore();
  // Viewer.
  const vx = x + lib;
  const vw = w - lib - ins;
  fill(g, vx, top, vw, mid - 52, '#131315');
  const pw = Math.min(vw - 40, (mid - 52 - 96) * 1.7778);
  const ph = pw / 1.7778;
  landscape(g, vx + (vw - pw) / 2, top + 26, pw, ph, 5, 3);
  const cy = top + 26 + ph + 40;
  text(g, '01:02:47:18', vx + vw / 2, cy + 6, 21, '#f0f0f3', 500, MONO, 'center');
  g.fillStyle = '#d6d6dc';
  g.beginPath();
  g.moveTo(vx + vw / 2 - 128, cy - 9);
  g.lineTo(vx + vw / 2 - 112, cy);
  g.lineTo(vx + vw / 2 - 128, cy + 9);
  g.fill();
  text(g, '78%', vx + vw - 24, cy + 5, 13, '#8d8d95', 400, FONT, 'right');
  // Inspector.
  const ix = x + w - ins;
  fill(g, ix, top, ins, mid - 52, '#232326');
  text(g, 'Color', ix + 20, top + 34, 15, '#f0f0f3', 600);
  const wr = Math.min(ins * 0.3, 88);
  const wx = ix + ins / 2;
  const wy = top + 62 + wr;
  const wheel = g.createConicGradient(0, wx, wy);
  ['#e5484d', '#e5a13d', '#c8d44b', '#4bcf6b', '#45c6d6', '#4b74e8', '#a154e0', '#e5488f', '#e5484d'].forEach((k, i) => wheel.addColorStop(i / 8, k));
  g.lineWidth = 11;
  g.strokeStyle = wheel;
  g.beginPath();
  g.arc(wx, wy, wr, 0, 7);
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(wx + 10, wy - 13, 6, 0, 7);
  g.fill();
  ['Temperature', 'Tint', 'Contrast', 'Highlights', 'Shadows', 'Saturation', 'Sharpness'].forEach((n, i) => {
    const sy = wy + wr + 46 + i * 41;
    if (sy > y + mid - 14) return;
    const v = [0.58, 0.47, 0.66, 0.36, 0.55, 0.62, 0.4][i];
    text(g, n, ix + 20, sy, 13, '#b4b4bc');
    text(g, `${Math.round((v - 0.5) * 100)}`, ix + ins - 20, sy, 13, '#e6e6ea', 500, FONT, 'right');
    fill(g, ix + 20, sy + 10, ins - 40, 4, '#3b3b41', 2);
    fill(g, ix + 20, sy + 10, (ins - 40) * v, 4, '#4f8dff', 2);
    g.fillStyle = '#f2f2f5';
    g.beginPath();
    g.arc(ix + 20 + (ins - 40) * v, sy + 12, 6.5, 0, 7);
    g.fill();
  });
  // Timeline.
  const ty = y + mid;
  fill(g, x, ty, w, h - mid, '#1a1a1d');
  fill(g, x, ty, w, 1, '#000');
  fill(g, x, ty + 1, w, 34, '#252529');
  const span = w - 40;
  for (let i = 0; i <= 48; i++) {
    const tx = x + 20 + (i / 48) * span;
    fill(g, tx, ty + (i % 4 ? 26 : 18), 1, i % 4 ? 9 : 17, '#5a5a62');
    if (i % 4 === 0) text(g, `01:0${Math.floor(i / 8)}:${i % 8 ? '30' : '00'}`, tx + 6, ty + 23, 11.5, '#8d8d95', 400, MONO);
  }
  const rnd = seeded(42);
  const rows = h - mid - 52;
  const track = (oy: number, rh: number, col: string, kind: 'video' | 'audio' | 'title', from: number, to: number, seed: number) => {
    let cx = x + 20 + from * span;
    const end = x + 20 + to * span;
    let n = seed;
    while (cx < end - 30) {
      const cw = Math.min(end - cx, (kind === 'audio' ? 220 : 90) + rnd() * (kind === 'audio' ? 420 : 170));
      const yy = ty + 46 + oy;
      g.save();
      rr(g, cx, yy, cw - 3, rh, 5);
      g.clip();
      fill(g, cx, yy, cw, rh, col);
      if (kind === 'video') {
        const fw = (rh - 20) * 1.7778;
        for (let fx = cx; fx < cx + cw; fx += fw) landscape(g, fx, yy + 18, fw, rh - 18, n);
        text(g, `A00${1 + (n % 7)}_C0${n + 11}`, cx + 7, yy + 13, 11, '#e4ecff', 500);
      } else if (kind === 'audio') {
        g.fillStyle = 'rgba(255,255,255,0.55)';
        for (let i = 0; i < cw; i += 2.5) {
          const a = (rh - 8) * (0.08 + 0.8 * Math.abs(Math.sin(i * 0.031 + n) * Math.sin(i * 0.17 + n * 2)) * (0.4 + 0.6 * rnd()));
          g.fillRect(cx + i, yy + rh / 2 - a / 2, 1.5, a);
        }
      } else text(g, 'Title', cx + 8, yy + rh / 2 + 4, 11.5, '#fff', 500);
      g.restore();
      cx += cw;
      n++;
    }
  };
  const u = rows / 100;
  track(0, 7.5 * u, '#8455d8', 'title', 0.06, 0.2, 1);
  track(0, 7.5 * u, '#8455d8', 'title', 0.55, 0.63, 1);
  track(9.5 * u, 16 * u, '#2d5fb8', 'video', 0.22, 0.46, 9);
  track(28 * u, 23 * u, '#2d5fb8', 'video', 0, 1, 2);
  track(54 * u, 12 * u, '#2c8f6d', 'audio', 0, 0.86, 3);
  track(68 * u, 10 * u, '#2c8f6d', 'audio', 0.12, 1, 8);
  track(80 * u, 10 * u, '#b0763a', 'audio', 0, 0.95, 5);
  const px = x + 20 + span * 0.523;
  fill(g, px, ty + 14, 2, h - mid - 24, '#ff5a4f');
  fill(g, px - 6, ty + 10, 14, 12, '#ff5a4f', 3);
  g.restore();
  rim(g, x, y, w, h, true);
}

function code(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, '#1f2228');
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  const side = Math.round(w * 0.27);
  fill(g, x, y, side, h, '#282c34');
  lights(g, x + 24, y + 26, false);
  text(g, 'ORBIT', x + 22, y + 78, 12, '#7f8694', 700);
  ['▾ Sources', '   Scene.swift', '   Curve.swift', '   Horizon.swift', '   Light.swift', '▾ Assets', '   Lake.usdz', '   Sky.exr', '▸ Tests', 'Package.swift', 'README.md'].forEach((s, i) => {
    if (i === 2) fill(g, x + 10, y + 92 + i * 30, side - 20, 28, '#3b4252', 6);
    text(g, s, x + 22, y + 111 + i * 30, 14, i === 2 ? '#fff' : '#b6bcc9');
  });
  fill(g, x + side, y, w - side, 52, '#23262d');
  fill(g, x + side, y + 14, 170, 38, '#1f2228');
  text(g, 'Curve.swift', x + side + 32, y + 38, 14, '#e5e9f0', 500);
  text(g, 'Horizon.swift', x + side + 200, y + 38, 14, '#8a91a0');
  const K = '#ff7ab2';
  const T = '#6bdfff';
  const S = '#ff8170';
  const N = '#d9c97c';
  const F = '#b281eb';
  const C = '#7f8c98';
  const P = '#dfdfe0';
  const lines: Array<Array<[string, string]>> = [
    [['import', K], [' RealityKit', P]],
    [['import', K], [' simd', P]],
    [],
    [['/// A display bent round the person looking at it.', C]],
    [['struct', K], [' CurvedDisplay', T], [' {', P]],
    [['    var', K], [' width: ', P], ['Float', T]],
    [['    var', K], [' height: ', P], ['Float', T]],
    [['    var', K], [' radius: ', P], ['Float', T], [' = ', P], ['1.6', N]],
    [],
    [['    /// The angle it takes up, seen from the middle.', C]],
    [['    var', K], [' angle: ', P], ['Float', T], [' { width / radius }', P]],
    [],
    [['    func', K], [' point', F], ['(', P], ['at', F], [' uv: ', P], ['SIMD2', T], ['<', P], ['Float', T], ['>) -> ', P], ['SIMD3', T], ['<', P], ['Float', T], ['> {', P]],
    [['        let', K], [' a = (uv.x - ', P], ['0.5', N], [') * angle', P]],
    [['        return', K], [' [', P]],
    [['            radius * ', P], ['sin', F], ['(a),', P]],
    [['            (uv.y - ', P], ['0.5', N], [') * height,', P]],
    [['            radius * (', P], ['1', N], [' - ', P], ['cos', F], ['(a))', P]],
    [['        ]', P]],
    [['    }', P]],
    [],
    [['    func', K], [' mesh', F], ['(', P], ['facets', F], [' n: ', P], ['Int', T], [' = ', P], ['128', N], [') -> ', P], ['MeshDescriptor', T], [' {', P]],
    [['        var', K], [' d = ', P], ['MeshDescriptor', T], ['(name: ', P], ['"display"', S], [')', P]],
    [['        let', K], [' columns = ', P], ['0', N], ['...n', P]],
    [['        d.positions = ', P], ['.init', F], ['(columns.', P], ['flatMap', F], [' { i in', P]],
    [['            let', K], [' u = ', P], ['Float', T], ['(i) / ', P], ['Float', T], ['(n)', P]],
    [['            return', K], [' [', P], ['point', F], ['(at: [u, ', P], ['0', N], [']),', P]],
    [['                    point', F], ['(at: [u, ', P], ['1', N], ['])]', P]],
    [['        })', P]],
    [['        return', K], [' d', P]],
    [['    }', P]],
    [['}', P]],
    [],
    [['#Preview', K], [' {', P]],
    [['    CurvedDisplay', T], ['(width: ', P], ['3.4', N], [', height: ', P], ['0.96', N], [')', P]],
    [['}', P]],
  ];
  lines.forEach((l, i) => {
    const ly = y + 86 + i * 25.5;
    if (ly > y + h - 190) return;
    if (i === 13) fill(g, x + side, ly - 18, w - side, 25, '#2b303a');
    text(g, `${i + 1}`, x + side + 40, ly, 13.5, i === 13 ? '#c5cad4' : '#5a6170', 400, MONO, 'right');
    let lx = x + side + 58;
    for (const [s, c] of l) lx += text(g, s, lx, ly, 14.5, c, 500, MONO);
  });
  const ty = y + h - 170;
  fill(g, x + side, ty, w - side, 170, '#181a1f');
  fill(g, x + side, ty, w - side, 1, '#343944');
  text(g, 'Terminal', x + side + 22, ty + 26, 13, '#aab1bf', 600);
  (
    [
      ['~/orbit % swift test', '#dfe3ea'],
      ['Building for debugging…  [42/42]', '#8d94a3'],
      ['Test Suite ‘CurveTests’ passed', '#5fd38a'],
      ['Executed 18 tests, with 0 failures in 0.41 s', '#5fd38a'],
      ['~/orbit % ▍', '#dfe3ea'],
    ] as const
  ).forEach(([s, c], i) => text(g, s, x + side + 22, ty + 56 + i * 23, 13.5, c, 400, MONO));
  g.restore();
  rim(g, x, y, w, h, true);
}

function browser(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, '#ffffff');
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  fill(g, x, y, w, 56, '#f3f3f5');
  fill(g, x, y + 56, w, 1, '#d9d9dd');
  lights(g, x + 24, y + 28, false);
  text(g, '‹', x + 116, y + 37, 27, '#55555b', 400);
  text(g, '›', x + 148, y + 37, 27, '#b9b9bf', 400);
  fill(g, x + w * 0.24, y + 12, w * 0.52, 33, '#e4e4e8', 9);
  text(g, 'fieldnotes.example', x + w / 2, y + 33.5, 14.5, '#2b2b30', 500, FONT, 'center');
  landscape(g, x, y + 57, w, h * 0.36, 9);
  fill(g, x, y + 57 + h * 0.2, w, h * 0.16, linear(g, 0, y + 57 + h * 0.2, 0, y + 57 + h * 0.36, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.55)'));
  text(g, 'Four days on the north shore', x + 44, y + 57 + h * 0.36 - 58, Math.min(44, w * 0.045), '#fff', 700);
  text(g, 'Field Notes · 12 min read', x + 46, y + 57 + h * 0.36 - 26, 16, 'rgba(255,255,255,0.88)', 500);
  const col = (w - 88 - 36) * 0.62;
  let py = y + 57 + h * 0.36 + 52;
  py = para(g, 'The lake is quietest before the wind comes down off the mountain, for an hour or so either side of dawn. The reflection holds, and you can count the trees twice.', x + 44, py, col, 19, 30, '#1d1d1f', 500) + 14;
  const body = [
    'We had carried the cameras in the evening before, three kilometres of root and river stone, and set them on the only flat piece of beach we could find. By four the mist had filled the basin and by five it was gone.',
    'What you notice first is how far sound carries. A fish on the other side. Somebody’s zip. Then the first light catches the summit, a long way up, while everything around you is still blue.',
    'It takes eleven minutes to come down to the tree line. We timed it on each of the four mornings and it never varied by more than a few seconds.',
  ];
  for (const t of body) py = para(g, t, x + 44, py, col, 16.5, 27, '#424245') + 13;
  const rx = x + 44 + col + 36;
  const rw = w - 88 - col - 36;
  let ry = y + 57 + h * 0.36 + 34;
  text(g, 'More like this', rx, ry + 10, 15, '#1d1d1f', 700);
  ry += 28;
  ['Mist, and how to wait for it', 'A tripod for river stones', 'The colour after sunset'].forEach((t, i) => {
    landscape(g, rx, ry, rw, rw * 0.5, i + 1, 9);
    ry = para(g, t, rx, ry + rw * 0.5 + 24, rw, 15, 21, '#1d1d1f', 600) + 16;
  });
  g.restore();
  rim(g, x, y, w, h, false);
}

function notes(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, '#ffffff');
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  const side = w * 0.36;
  fill(g, x, y, side, h, '#f1f1f3');
  fill(g, x + side, y, 1, h, '#dcdce0');
  lights(g, x + 24, y + 26, false);
  [
    ['Shot list, day 4', 'Dawn: wide, then the pier'],
    ['Music ideas', 'Something slow, strings'],
    ['Packing', 'Spare batteries, the filter'],
    ['Calls', 'Ranger station at nine'],
    ['Edit notes', 'Hold the opening longer'],
  ].forEach(([a, b], i) => {
    const ny = y + 62 + i * 66;
    if (!i) fill(g, x + 10, ny, side - 20, 60, '#ffe08a', 8);
    text(g, a, x + 24, ny + 26, 14.5, '#1d1d1f', 600);
    text(g, b, x + 24, ny + 46, 12.5, '#77777d');
  });
  const nx = x + side + 32;
  text(g, 'Shot list, day 4', nx, y + 84, 27, '#1d1d1f', 700);
  ['Wide of the lake, no wind', 'Summit, first light (long lens)', 'Hands on the rope', 'Boat leaving, from the pier', 'Trees, twice', 'Sound: water, 5 min', 'Drone: only if it’s calm'].forEach((t, i) => {
    const ny = y + 130 + i * 38;
    const done = i < 3;
    g.lineWidth = 1.8;
    g.beginPath();
    g.arc(nx + 10, ny - 5, 9.5, 0, 7);
    g.strokeStyle = done ? '#f0b400' : '#b6b6bc';
    g.fillStyle = '#f0b400';
    if (done) g.fill();
    g.stroke();
    if (done) {
      g.strokeStyle = '#fff';
      g.beginPath();
      g.moveTo(nx + 5.5, ny - 5);
      g.lineTo(nx + 9, ny - 1.5);
      g.lineTo(nx + 15, ny - 9);
      g.stroke();
    }
    text(g, t, nx + 32, ny, 16.5, done ? '#8b8b91' : '#1d1d1f');
  });
  g.restore();
  rim(g, x, y, w, h, false);
}

function calendar(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, '#ffffff');
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  fill(g, x, y, w, 96, '#f7f7f9');
  lights(g, x + 24, y + 26, false);
  text(g, 'June', x + 24, y + 78, 28, '#1d1d1f', 700);
  const dw = (w - 60) / 5;
  ['Mon 15', 'Tue 16', 'Wed 17', 'Thu 18', 'Fri 19'].forEach((d, i) => {
    text(g, d, x + 52 + dw * (i + 0.5), y + 88, 13, i === 2 ? '#e5484d' : '#6e6e74', 600, FONT, 'center');
    fill(g, x + 52 + dw * i, y + 96, 1, h, '#e6e6ea');
  });
  for (let i = 0; i < 9; i++) {
    const ly = y + 96 + ((h - 96) / 9) * i;
    fill(g, x + 52, ly, w, 1, '#ececf0');
    text(g, `${9 + i}`, x + 40, ly + 5, 11.5, '#98989e', 400, FONT, 'right');
  }
  const ev: Array<[number, number, number, string, string, string]> = [
    [0, 0.6, 1.4, 'Pack the van', '#dcebff', '#1f63c8'],
    [1, 2, 2.4, 'Drive north', '#ffe6d1', '#b85a12'],
    [2, 0.2, 1.7, 'Ranger station', '#ffdfe0', '#c23b40'],
    [2, 3.2, 2.2, 'First cut', '#e4dcff', '#6540c7'],
    [3, 1.2, 1.2, 'Call: music', '#d8f3e2', '#1c8152'],
    [3, 4, 2.8, 'Colour', '#e4dcff', '#6540c7'],
    [4, 0.6, 3, 'Screening', '#dcebff', '#1f63c8'],
    [0, 4.4, 1.6, 'Sound notes', '#d8f3e2', '#1c8152'],
  ];
  const rh = (h - 96) / 9;
  for (const [d, t, len, s, bg, ink] of ev) {
    fill(g, x + 55 + dw * d, y + 98 + rh * t, dw - 7, rh * len - 4, bg, 6);
    fill(g, x + 55 + dw * d, y + 98 + rh * t, 4, rh * len - 4, ink, 2);
    para(g, s, x + 66 + dw * d, y + 118 + rh * t, dw - 24, 13, 17, ink, 600);
  }
  g.restore();
  rim(g, x, y, w, h, false);
}

function music(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, linear(g, x, y, x + w, y + h, '#3a2a55', '#1c1830'));
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  lights(g, x + 24, y + 26, false);
  const a = Math.min(w - 170, h - 250);
  landscape(g, x + (w - a) / 2, y + 56, a, a, 8, 12);
  const ty = y + 56 + a + 40;
  text(g, 'Second Reflection', x + w / 2, ty, 20, '#fff', 700, FONT, 'center');
  text(g, 'Harbour Lights — Stillwater', x + w / 2, ty + 25, 14.5, 'rgba(255,255,255,0.68)', 400, FONT, 'center');
  fill(g, x + 46, ty + 50, w - 92, 5, 'rgba(255,255,255,0.22)', 3);
  fill(g, x + 46, ty + 50, (w - 92) * 0.38, 5, '#fff', 3);
  const cy = ty + 92;
  g.fillStyle = '#fff';
  fill(g, x + w / 2 - 11, cy - 13, 8, 26, '#fff', 2);
  fill(g, x + w / 2 + 3, cy - 13, 8, 26, '#fff', 2);
  for (const s of [-1, 1]) {
    for (const k of [0, 13]) {
      g.beginPath();
      g.moveTo(x + w / 2 + s * (72 + k), cy - 9);
      g.lineTo(x + w / 2 + s * (85 + k), cy);
      g.lineTo(x + w / 2 + s * (72 + k), cy + 9);
      g.fill();
    }
  }
  g.restore();
  rim(g, x, y, w, h, true);
}

function messages(g: G, x: number, y: number, w: number, h: number): void {
  frame(g, x, y, w, h, '#ffffff');
  g.save();
  rr(g, x, y, w, h, 13);
  g.clip();
  fill(g, x, y, w, 60, '#f6f6f8');
  fill(g, x, y + 60, w, 1, '#e0e0e4');
  lights(g, x + 24, y + 28, false);
  text(g, 'Film crew', x + w / 2, y + 36, 15.5, '#1d1d1f', 600, FONT, 'center');
  let my = y + 82;
  for (const [mine, s] of [
    [false, 'Wind drops after eight, they say'],
    [true, 'Then we go again tomorrow at four'],
    [false, 'Bringing the long lens this time'],
    [false, 'and coffee'],
    [true, 'The new cut is up: opening holds for eleven seconds now'],
    [false, 'Watching it on the big screen 🙌'],
  ] as const) {
    g.font = `400 16px ${FONT}`;
    const max = w * 0.62;
    const tw = Math.min(max, g.measureText(s).width);
    const lines = Math.ceil(g.measureText(s).width / (max - 6));
    const bh = 18 + lines * 22;
    const bx = mine ? x + w - 24 - tw - 28 : x + 24;
    fill(g, bx, my, tw + 28, bh, mine ? '#1f8bff' : '#e9e9ec', 19);
    para(g, s, bx + 14, my + 25, max, 16, 22, mine ? '#fff' : '#1d1d1f');
    my += bh + 11;
  }
  g.strokeStyle = '#cfcfd4';
  g.lineWidth = 1.2;
  rr(g, x + 24, y + h - 54, w - 48, 36, 18);
  g.stroke();
  text(g, 'Message', x + 42, y + h - 30, 15, '#a4a4aa');
  g.restore();
  rim(g, x, y, w, h, false);
}

function dock(g: G, W: number, H: number): void {
  const n = 13;
  const s = 62;
  const gap = 13;
  const w = n * (s + gap) + gap + 18;
  const x = (W - w) / 2;
  const y = H - 92;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.35)';
  g.shadowBlur = 30;
  fill(g, x, y, w, 84, 'rgba(150,150,190,0.42)', 25);
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.38)';
  g.lineWidth = 1.2;
  rr(g, x + 0.6, y + 0.6, w - 1.2, 82.8, 24.5);
  g.stroke();
  const pal = [
    ['#59b2ff', '#1469e8'], ['#ffffff', '#dfe6f2'], ['#5be27b', '#1cab44'], ['#ff8f6b', '#e33d5a'], ['#ffd65c', '#f59b17'], ['#ffffff', '#ececf0'], ['#9d7bff', '#5a35d6'],
    ['#ff6f91', '#e02466'], ['#3d3f47', '#17181c'], ['#62d9e6', '#1590b4'], ['#434a58', '#22262f'], ['#8e97a6', '#5b6371'], ['#e8ecf2', '#b9c0cc'],
  ];
  const marks = ['◐', '✦', '✉', '♫', '✎', '31', '✿', '▶', '❯_', '⛰', '{ }', '⚙', '🗑'];
  for (let i = 0; i < n; i++) {
    const ix = x + gap + i * (s + gap) + (i === n - 1 ? 18 : 0);
    if (i === n - 1) fill(g, ix - 16, y + 14, 1.2, 56, 'rgba(255,255,255,0.35)');
    fill(g, ix, y + 11, s, s, linear(g, 0, y + 11, 0, y + 11 + s, pal[i][0], pal[i][1]), 15);
    const light = i === 1 || i === 5 || i === n - 1;
    if (i === n - 1) {
      // The bin: a plain outline.
      g.strokeStyle = '#5a6270';
      g.lineWidth = 3;
      rr(g, ix + 19, y + 32, 24, 28, 4);
      g.stroke();
      fill(g, ix + 15, y + 25, 32, 3.5, '#5a6270', 2);
      fill(g, ix + 26, y + 20.5, 10, 3.5, '#5a6270', 2);
    } else text(g, marks[i], ix + s / 2, y + 11 + s / 2 + (i === 5 ? 10 : 11), i === 8 || i === 10 ? 22 : i === 5 ? 28 : 31, light ? '#e04545' : '#fff', 600, FONT, 'center');
    if ([0, 1, 3, 7, 10].includes(i)) fill(g, ix + s / 2 - 2, y + 76, 4, 4, 'rgba(255,255,255,0.85)', 2);
  }
}
