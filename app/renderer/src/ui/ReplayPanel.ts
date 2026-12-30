import { Euler, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D } from 'three';
import { canvasTexture, glassCard, makeCanvas, roundRect, UI_FONT } from './canvasKit';
import { directionFromAngles } from '../screens/VirtualScreen';
import type { Mark } from '../scene/mine/assessment';
import type { ReplayView } from '../scene/mine/MineScene';

const W = 1400;
const H = 236;
const WIDTH_M = 0.74;
const PAD = 40;
/** The bar: its left and right ends and its middle line (canvas px). */
const BX0 = PAD + 10;
const BX1 = W - PAD - 10;
const BY = 132;

const ACCENT = '#41f0ff';
/** The colour of a deduction by how bad it was, of an instructor's note, and of a shift's stage starting. */
export const MARK_COLOURS: Record<Mark['kind'], string> = { minor: '#ffd23a', moderate: '#ff9a3a', major: '#ff5a4a', critical: '#ff2a6a', note: ACCENT, stage: '#9fb8c4' };

/**
 * The after-action review's timeline (a replay playing): a glass strip below eye level with the
 * time, a bar marked with every deduction (coloured by severity) and the instructor's notes,
 * the playhead, and the keys. A 3D panel, so both eyes see it on the glasses. Redrawn only when
 * what it shows changes (the playhead in steps of a quarter second).
 */
export class ReplayPanel {
  readonly root = new Group();
  private readonly panel: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly canvas = makeCanvas(W, H);
  private sig = '';

  constructor(parent: Object3D) {
    this.panel = new Mesh(
      new PlaneGeometry(WIDTH_M, WIDTH_M * (H / W)),
      new MeshBasicMaterial({ map: canvasTexture(this.canvas[0]), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    this.panel.renderOrder = 43;
    // A glance down from ahead (the training menu, at -9°, is closed during a replay).
    const pitch = -16;
    this.panel.position.copy(directionFromAngles(0, pitch).multiplyScalar(0.95));
    this.panel.quaternion.setFromEuler(new Euler(MathUtils.degToRad(pitch), 0, 0, 'YXZ'));
    this.root.add(this.panel);
    this.root.visible = false;
    parent.add(this.root);
  }

  update(r: ReplayView | null): void {
    this.root.visible = !!r;
    if (!r) return;
    const sig = [Math.floor(r.t * 4), r.duration, r.rate, r.playing, r.marks.length, r.last, r.free, r.pad].join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.draw(r);
  }

  private draw(r: ReplayView): void {
    const [, g] = this.canvas;
    g.clearRect(0, 0, W, H);
    glassCard(g, 2, 2, W - 4, H - 4, 36, 0.9);
    g.textBaseline = 'middle';

    // Top line: the chip, who and how it went, the time, the speed, playing or paused.
    const chip = r.playing ? '▶ REPLAY' : '❚❚ PAUSED';
    g.font = `700 24px ${UI_FONT}`;
    const cw = g.measureText(chip).width + 32;
    roundRect(g, PAD - 12, 22, cw, 44, 22);
    g.fillStyle = 'rgba(65,240,255,0.22)';
    g.fill();
    g.fillStyle = ACCENT;
    g.fillText(chip, PAD + 4, 45);
    g.font = `600 28px ${UI_FONT}`;
    g.fillStyle = '#fff';
    const who = `${r.operator} · ${r.score} · `;
    g.fillText(who, PAD + cw + 4, 45);
    g.fillStyle = r.passed ? '#41f08a' : '#ff6a5a';
    g.fillText(r.passed ? 'PASS' : 'FAIL', PAD + cw + 4 + g.measureText(who).width, 45);
    g.textAlign = 'right';
    g.fillStyle = '#fff';
    g.font = `700 30px ${UI_FONT}`;
    g.fillText(`${clock(r.t)} / ${clock(r.duration)}  ·  ${r.rate}×`, W - PAD, 45);
    g.textAlign = 'left';

    timeline(g, BX0, BX1, BY, r.t, r.duration, r.marks);

    // What just happened, then the keys.
    g.font = `500 24px ${UI_FONT}`;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillText(fit(g, r.last || 'The cone from the seat: where the operator was looking', W - 2 * PAD), PAD, 178);
    g.font = `500 21px ${UI_FONT}`;
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText(
      fit(
        g,
        r.pad
          ? `A play / pause · d-pad ← → 5 s · LB / RB marks · R3 speed · X ${r.free ? 'next view (sticks fly)' : 'free camera'}`
          : `Space play / pause · ← → 5 s · ↑ ↓ marks · R speed · U ${r.free ? 'next view · W A S D Q E fly' : 'free camera'} · ⇧G stop`,
        W - 2 * PAD,
      ),
      PAD,
      214,
    );
    this.panel.material.map!.needsUpdate = true;
  }

  dispose(): void {
    this.panel.geometry.dispose();
    this.panel.material.map?.dispose();
    this.panel.material.dispose();
    this.root.removeFromParent();
  }
}

/** The bar from x0 to x1 about the line y: how far it is, every deduction and note on it, the playhead. */
export function timeline(g: CanvasRenderingContext2D, x0: number, x1: number, y: number, t: number, duration: number, marks: readonly Mark[]): void {
  const x = (at: number) => x0 + (duration > 0 ? Math.max(0, Math.min(1, at / duration)) : 0) * (x1 - x0);
  roundRect(g, x0, y - 7, x1 - x0, 14, 7);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fill();
  roundRect(g, x0, y - 7, Math.max(14, x(t) - x0), 14, 7);
  g.fillStyle = 'rgba(65,240,255,0.45)';
  g.fill();
  for (const m of marks) {
    const mx = x(m.t);
    g.fillStyle = MARK_COLOURS[m.kind];
    if (m.kind === 'stage') {
      // A stage of a shift starting: a line through the bar.
      g.fillRect(mx - 1.5, y - 16, 3, 32);
    } else if (m.kind === 'note') {
      // A note: a flag above the bar.
      g.fillRect(mx - 2, y - 34, 4, 30);
      g.beginPath();
      g.moveTo(mx + 2, y - 34);
      g.lineTo(mx + 22, y - 27);
      g.lineTo(mx + 2, y - 20);
      g.fill();
    } else {
      // A deduction: a diamond on the bar, bigger the worse it was.
      const s = m.kind === 'minor' ? 8 : m.kind === 'moderate' ? 10 : 13;
      g.beginPath();
      g.moveTo(mx, y - s);
      g.lineTo(mx + s, y);
      g.lineTo(mx, y + s);
      g.lineTo(mx - s, y);
      g.closePath();
      g.fill();
    }
  }
  g.fillStyle = '#fff';
  g.fillRect(x(t) - 2.5, y - 26, 5, 52);
}

function clock(s: number): string {
  const v = Math.max(0, s);
  return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
}

/** The text, cut with an ellipsis to fit w. */
function fit(g: CanvasRenderingContext2D, text: string, w: number): string {
  if (g.measureText(text).width <= w) return text;
  let s = text;
  while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}
