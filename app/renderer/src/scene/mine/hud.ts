import { CanvasTexture, DoubleSide, MeshStandardMaterial, SRGBColorSpace } from 'three';

/** What the attitude display shows. */
export interface Attitude {
  /** Body pitch (nose up +) and roll (right side up +), radians. */
  pitch: number;
  roll: number;
  /** Compass heading, degrees clockwise from north (the pit's -Z). */
  heading: number;
  /** Height of the dozer above the bench it started on (m). */
  elevation: number;
  /** Ground speed (m/s, + forward). */
  speed: number;
  /** Cutting edge against firm ground: + clear, ~0 touching, - cutting (m). */
  bladeGap: number;
  /** Nose lifted by the blade bearing on the ground (rad). */
  noseLift: number;
  /** Why the last move was refused, if it was ('none', 'slope', 'edge', 'hit', 'wall'). */
  blocked: string;
  /** Slope limits, radians. */
  pitchMax: number;
  rollMax: number;
  /** 0..1: the heap on the blade is slowing the push (1 = stalled), and the gear it is in. */
  overload: number;
  gear: number;
}

const GREEN = '#5dffa8';
const GREEN_DIM = 'rgba(93,255,168,0.45)';
const AMBER = '#ffb21a';
const RED = '#ff5040';
const D = 180 / Math.PI;

/**
 * The second cab screen, on the left pillar: an attitude indicator in the
 * style of a fighter's head-down display. Artificial horizon with a pitch
 * ladder and roll scale round a fixed dozer symbol, a heading tape, pitch and
 * roll against the dozer's limits, elevation, and what the blade is doing.
 */
export class AttitudeDisplay {
  readonly material: MeshStandardMaterial;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;

  constructor() {
    this.canvas.width = 600;
    this.canvas.height = 396;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.material = new MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: this.tex, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0, side: DoubleSide });
    // Backlit: dimmed at night, as a real one does (MineScene).
    this.material.userData.backlit = 'screen';
  }

  draw(t: number, a: Attitude): void {
    const g = this.g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const font = (px: number, w = 600) => `${w} ${px}px ui-monospace, Menlo, monospace`;
    g.save();
    g.fillStyle = '#04080a';
    g.fillRect(0, 0, W, H);

    // Attitude ball: a circle in the middle, sky over ground, turned by roll and moved by pitch.
    const cx = W / 2;
    const cy = 176;
    const R = 132;
    const pxPerDeg = 6.5;
    const pitchD = a.pitch * D;
    const rollD = a.roll * D;
    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.clip();
    g.translate(cx, cy);
    g.rotate(a.roll);
    g.translate(0, pitchD * pxPerDeg);
    const sky = g.createLinearGradient(0, -R * 2, 0, 0);
    sky.addColorStop(0, '#0b2a46');
    sky.addColorStop(1, '#1d5a86');
    g.fillStyle = sky;
    g.fillRect(-R * 3, -R * 3, R * 6, R * 3);
    const ground = g.createLinearGradient(0, 0, 0, R * 2);
    ground.addColorStop(0, '#6a4a2a');
    ground.addColorStop(1, '#2e1f10');
    g.fillStyle = ground;
    g.fillRect(-R * 3, 0, R * 6, R * 3);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-R * 3, 0);
    g.lineTo(R * 3, 0);
    g.stroke();
    // Pitch ladder every 5°, numbered every 10°; dashed below the horizon, as in a fighter.
    g.font = font(15, 700);
    g.textBaseline = 'middle';
    for (let p = -40; p <= 40; p += 5) {
      if (p === 0) continue;
      const y = -p * pxPerDeg;
      const half = p % 10 === 0 ? 46 : 22;
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 2;
      g.setLineDash(p < 0 ? [7, 5] : []);
      g.beginPath();
      g.moveTo(-half, y);
      g.lineTo(half, y);
      g.stroke();
      g.setLineDash([]);
      if (p % 10 === 0) {
        g.fillStyle = '#ffffff';
        g.textAlign = 'right';
        g.fillText(String(Math.abs(p)), -half - 6, y);
        g.textAlign = 'left';
        g.fillText(String(Math.abs(p)), half + 6, y);
      }
    }
    g.restore();

    // Bezel ring and roll scale (0, 10, 20, 30, 45) with the roll pointer.
    g.strokeStyle = GREEN_DIM;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = GREEN;
    g.lineWidth = 3;
    for (const r of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
      const ang = (r - 90) / D;
      const l = r === 0 ? 16 : Math.abs(r) === 30 ? 14 : 9;
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * (R + 3), cy + Math.sin(ang) * (R + 3));
      g.lineTo(cx + Math.cos(ang) * (R + 3 + l), cy + Math.sin(ang) * (R + 3 + l));
      g.stroke();
    }
    const rollOver = Math.abs(a.roll) / a.rollMax;
    g.fillStyle = rollOver > 0.8 ? RED : rollOver > 0.6 ? AMBER : GREEN;
    const pa = (rollD - 90) / D;
    g.save();
    g.translate(cx + Math.cos(pa) * (R - 4), cy + Math.sin(pa) * (R - 4));
    g.rotate(pa + Math.PI / 2);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-9, 15);
    g.lineTo(9, 15);
    g.closePath();
    g.fill();
    g.restore();

    // The dozer, fixed in the middle: a W like a fighter's waterline, and a dot for the nose.
    g.strokeStyle = AMBER;
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - 70, cy);
    g.lineTo(cx - 28, cy);
    g.lineTo(cx - 14, cy + 14);
    g.lineTo(cx, cy);
    g.lineTo(cx + 14, cy + 14);
    g.lineTo(cx + 28, cy);
    g.lineTo(cx + 70, cy);
    g.stroke();
    g.fillStyle = AMBER;
    g.beginPath();
    g.arc(cx, cy, 4, 0, Math.PI * 2);
    g.fill();
    g.lineCap = 'butt';

    // Heading tape along the bottom.
    const ty = H - 38;
    g.fillStyle = 'rgba(4,8,10,0.92)';
    g.fillRect(0, ty - 26, W, 64);
    g.strokeStyle = GREEN;
    g.fillStyle = GREEN;
    g.lineWidth = 2;
    g.font = font(17, 700);
    g.textAlign = 'center';
    const pxPerHd = 4.2;
    const hd = ((a.heading % 360) + 360) % 360;
    for (let d = Math.floor((hd - 70) / 5) * 5; d <= hd + 70; d += 5) {
      const x = cx + (d - hd) * pxPerHd;
      if (x < 8 || x > W - 8) continue;
      const major = d % 30 === 0;
      g.beginPath();
      g.moveTo(x, ty - 24);
      g.lineTo(x, ty - 24 + (major ? 14 : 7));
      g.stroke();
      if (major) {
        const n = ((d % 360) + 360) % 360;
        const name = n === 0 ? 'N' : n === 90 ? 'E' : n === 180 ? 'S' : n === 270 ? 'W' : String(n / 10).padStart(2, '0');
        g.fillText(name, x, ty + 2);
      }
    }
    g.fillStyle = '#04080a';
    g.fillRect(cx - 36, ty + 12, 72, 26);
    g.strokeStyle = GREEN;
    g.strokeRect(cx - 36, ty + 12, 72, 26);
    g.fillStyle = GREEN;
    g.fillText(String(Math.round(hd) % 360).padStart(3, '0'), cx, ty + 26);
    g.beginPath();
    g.moveTo(cx, ty - 26);
    g.lineTo(cx - 7, ty - 36);
    g.lineTo(cx + 7, ty - 36);
    g.closePath();
    g.fill();

    // Left column: pitch and roll against the limits; right column: elevation, speed, blade.
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    const gauge = (x: number, y: number, label: string, v: number, max: number) => {
      const k = Math.min(1, Math.abs(v) / max);
      const col = k > 0.8 ? RED : k > 0.6 ? AMBER : GREEN;
      g.fillStyle = GREEN_DIM;
      g.font = font(15, 600);
      g.fillText(label, x, y);
      g.fillStyle = col;
      g.font = font(28, 800);
      g.fillText(`${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}°`, x, y + 30);
      g.fillStyle = 'rgba(93,255,168,0.15)';
      g.fillRect(x, y + 40, 112, 8);
      g.fillStyle = col;
      g.fillRect(x, y + 40, 112 * k, 8);
      g.fillStyle = GREEN_DIM;
      g.font = font(12, 600);
      g.fillText(`limit ${Math.round(max)}°`, x, y + 64);
    };
    gauge(14, 36, a.pitch >= 0 ? 'PITCH  nose up' : 'PITCH  nose dn', pitchD, a.pitchMax * D);
    gauge(14, 132, a.roll >= 0 ? 'ROLL   right up' : 'ROLL   left up', rollD, a.rollMax * D);

    const rx = W - 126;
    g.fillStyle = GREEN_DIM;
    g.font = font(15, 600);
    g.fillText('ELEV', rx, 36);
    g.fillStyle = GREEN;
    g.font = font(26, 800);
    g.fillText(`${a.elevation >= 0 ? '+' : '−'}${Math.abs(a.elevation).toFixed(1)}`, rx, 64);
    g.fillStyle = GREEN_DIM;
    g.font = font(15, 600);
    g.fillText('SPD km/h', rx, 100);
    g.fillStyle = GREEN;
    g.font = font(26, 800);
    g.fillText(`${a.speed < -0.05 ? 'R ' : ''}${Math.abs(a.speed * 3.6).toFixed(1)}`, rx, 128);
    g.fillStyle = GREEN_DIM;
    g.font = font(15, 600);
    g.fillText('BLADE', rx, 164);
    const gap = a.bladeGap;
    const [txt, col] = gap > 0.04 ? [`▲ ${gap.toFixed(2)}`, GREEN] : gap > -0.015 ? ['CONTACT', AMBER] : [`CUT ${(-gap).toFixed(2)}`, AMBER];
    g.fillStyle = col;
    g.font = font(gap > 0.04 ? 24 : 21, 800);
    g.fillText(txt, rx, 192);

    // Warnings, flashing, across the top of the ball.
    const warn: Array<[string, string]> = [];
    if (a.blocked === 'edge') warn.push(['EDGE', RED]);
    else if (a.blocked === 'slope') warn.push(['TOO STEEP', RED]);
    else if (Math.abs(a.pitch) > a.pitchMax * 0.75 || Math.abs(a.roll) > a.rollMax * 0.75) warn.push(['SLOPE', AMBER]);
    if (a.blocked === 'hit') warn.push(['IMPACT', RED]);
    if (a.blocked === 'wall') warn.push(['BLADE STALL', AMBER]);
    else if (a.overload > 0.02) warn.push([a.overload > 0.9 ? (a.gear > 1 ? 'OVERLOAD · 1ST GEAR' : 'OVERLOAD · LIFT') : 'HEAVY BLADE', a.overload > 0.9 ? RED : AMBER]);
    if (a.noseLift > 0.01) warn.push([`NOSE LIFT ${(a.noseLift * D).toFixed(1)}°`, AMBER]);
    if (warn.length && Math.sin(t * 7) > -0.3) {
      g.textAlign = 'center';
      g.font = font(18, 800);
      warn.slice(0, 2).forEach(([w, c], i) => {
        const y = cy - R + 34 + i * 26;
        const tw = g.measureText(w).width + 18;
        g.fillStyle = 'rgba(4,8,10,0.8)';
        g.fillRect(cx - tw / 2, y - 18, tw, 24);
        g.fillStyle = c;
        g.fillText(w, cx, y);
      });
    }
    g.restore();
    this.tex.needsUpdate = true;
  }
}
