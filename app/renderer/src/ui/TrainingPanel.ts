import { Euler, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D } from 'three';
import { canvasTexture, glassCard, makeCanvas, roundRect, UI_FONT } from './canvasKit';
import { directionFromAngles } from '../screens/VirtualScreen';
import type { MenuView } from '../scene/mine/menu';
import type { QuizView } from '../scene/mine/quiz';

/** What the panel shows this frame (null: the mine is not on screen). */
export interface TrainingPanelState {
  menu: MenuView | null;
  /** The theory quiz (on the menu's card: the menu is closed while it is on). */
  quiz?: QuizView | null;
  tour: { text: string; n: number; of: number; pad: boolean } | null;
}

const MW = 1100;
const PAD = 40;
const HEAD = 104;
const ROW = 66;
/** The chosen row also shows what it is, on up to two lines. */
const SUB = 72;
const FOOT = 70;
const MAX_ROWS = 9;
const MH = HEAD + MAX_ROWS * ROW + SUB + FOOT;
const MENU_W = 0.6;

const TW = 1200;
const TH = 132;
const TOUR_W = 0.66;

const ACCENT = '#c9a0ff';

/**
 * The Dozer Cab's training menu (T) and the guided tour's card: glass panels straight ahead,
 * the menu just below eye level and the tour's step above it. 3D panels, so both eyes see them
 * on the glasses. Drawn only when what they show changes.
 */
export class TrainingPanel {
  readonly root = new Group();
  private readonly menu: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly tour: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly menuCanvas = makeCanvas(MW, MH);
  private readonly tourCanvas = makeCanvas(TW, TH);
  private menuSig = '';
  private tourSig = '';

  constructor(parent: Object3D) {
    const mat = (c: HTMLCanvasElement) =>
      new MeshBasicMaterial({ map: canvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.menu = new Mesh(new PlaneGeometry(MENU_W, MENU_W * (MH / MW)), mat(this.menuCanvas[0]));
    this.tour = new Mesh(new PlaneGeometry(TOUR_W, TOUR_W * (TH / TW)), mat(this.tourCanvas[0]));
    this.menu.renderOrder = 45;
    this.tour.renderOrder = 44;
    place(this.menu, 0, -9, 0.92);
    place(this.tour, 0, 17, 1.05);
    this.root.add(this.menu, this.tour);
    this.root.visible = false;
    parent.add(this.root);
  }

  update(s: TrainingPanelState | null): void {
    this.root.visible = !!s;
    if (!s) return;
    this.menu.visible = !!s.menu || !!s.quiz;
    this.tour.visible = !!s.tour;
    if (s.quiz) {
      const q = s.quiz;
      const sig = ['quiz', q.course, q.n, q.sel, q.answered ?? '', q.correct, q.done, q.pad].join('§');
      if (sig !== this.menuSig) {
        this.menuSig = sig;
        this.drawQuiz(q);
      }
    } else if (s.menu) {
      const m = s.menu;
      const sig = [m.sel, m.pad, m.machine, m.who ?? '', ...m.items.map((i) => `${i.label}|${i.value ?? ''}|${i.disabled ?? ''}`)].join('§');
      if (sig !== this.menuSig) {
        this.menuSig = sig;
        this.drawMenu(m);
      }
    }
    if (s.tour) {
      const t = s.tour;
      const sig = `${t.n}|${t.of}|${t.text}`;
      if (sig !== this.tourSig) {
        this.tourSig = sig;
        this.drawTour(t);
      }
    }
  }

  private drawMenu(m: MenuView): void {
    const [, g] = this.menuCanvas;
    g.clearRect(0, 0, MW, MH);
    const rows = Math.min(MAX_ROWS, m.items.length);
    const h = HEAD + rows * ROW + SUB + FOOT;
    // The card sits at the top of the canvas; the rest stays clear.
    glassCard(g, 2, 2, MW - 4, h - 4, 40, 0.92);
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.font = `700 40px ${UI_FONT}`;
    g.fillText('Training', PAD, 56);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = `500 24px ${UI_FONT}`;
    g.fillText(m.machine === 'truck' ? 'IN THE ARTICULATED TRUCK' : m.machine === 'excavator' ? 'IN THE EXCAVATOR' : 'IN THE DOZER', PAD + 172, 60);
    if (m.who) {
      // The trainee in the seat, and what the course asks next.
      g.textAlign = 'right';
      g.fillStyle = ACCENT;
      g.font = `600 26px ${UI_FONT}`;
      g.fillText(fit(g, m.who, MW - 2 * PAD - 560), MW - PAD, 58);
      g.textAlign = 'left';
    }

    // More than fit: a window of rows that keeps the chosen one in it, with marks for the rest.
    const first = Math.max(0, Math.min(m.items.length - rows, m.sel - Math.floor(rows / 2)));
    if (first > 0 || first + rows < m.items.length) {
      g.textAlign = 'right';
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.font = `600 22px ${UI_FONT}`;
      g.fillText(`${first > 0 ? '▲' : ' '} ${m.sel + 1} / ${m.items.length} ${first + rows < m.items.length ? '▼' : ' '}`, MW - PAD, HEAD - 14);
      g.textAlign = 'left';
    }
    let y = HEAD;
    m.items.slice(first, first + rows).forEach((it, k) => {
      const i = first + k;
      const on = i === m.sel;
      const rh = ROW + (on ? SUB : 0);
      if (on) {
        roundRect(g, PAD - 14, y + 4, MW - 2 * PAD + 28, rh - 8, 20);
        g.fillStyle = 'rgba(201,160,255,0.22)';
        g.fill();
        g.strokeStyle = ACCENT;
        g.lineWidth = 2.5;
        g.stroke();
      }
      g.globalAlpha = it.disabled ? 0.45 : 1;
      g.fillStyle = on ? '#fff' : 'rgba(255,255,255,0.86)';
      g.font = `${on ? 700 : 500} 30px ${UI_FONT}`;
      g.fillText(fit(g, it.label, MW - 2 * PAD - 150), PAD + 8, y + ROW / 2 + 2);
      if (it.value) {
        g.font = `700 24px ${UI_FONT}`;
        g.fillStyle = ACCENT;
        g.textAlign = 'right';
        g.fillText(it.value, MW - PAD - 8, y + ROW / 2 + 2);
        g.textAlign = 'left';
      }
      if (on) {
        g.font = `500 24px ${UI_FONT}`;
        g.fillStyle = it.disabled ? '#ffd28a' : 'rgba(255,255,255,0.7)';
        const lines = wrap(g, it.disabled ?? it.sub, MW - 2 * PAD - 16, 2);
        lines.forEach((l, k) => g.fillText(l, PAD + 8, y + ROW + 14 + k * 32));
      }
      g.globalAlpha = 1;
      y += rh;
    });

    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.font = `500 23px ${UI_FONT}`;
    g.textAlign = 'center';
    g.fillText(
      m.pad ? 'D-pad / left stick  choose   ·   A or B  start   ·   Back  close' : '↑ ↓  choose   ·   Enter or T  start   ·   Esc  close',
      MW / 2,
      h - FOOT / 2 - 4,
    );
    g.textAlign = 'left';
    this.menu.material.map!.needsUpdate = true;
  }

  /** The quiz: the question, its options (A B C), then right or not and why; at the end, the result. */
  private drawQuiz(q: QuizView): void {
    const [, g] = this.menuCanvas;
    g.clearRect(0, 0, MW, MH);
    g.textBaseline = 'middle';
    g.font = `500 26px ${UI_FONT}`;
    const whyLines = q.answered !== null && !q.done ? wrap(g, q.why, MW - 2 * PAD - 16, 3) : [];
    g.font = `700 34px ${UI_FONT}`;
    const qLines = q.done ? [] : wrap(g, q.q, MW - 2 * PAD, 2);
    const h = q.done ? 420 : HEAD + qLines.length * 44 + 20 + q.options.length * ROW + (whyLines.length ? 24 + whyLines.length * 34 : 0) + FOOT + 10;
    glassCard(g, 2, 2, MW - 4, h - 4, 40, 0.92);
    g.fillStyle = '#fff';
    g.font = `700 40px ${UI_FONT}`;
    g.fillText('Theory quiz', PAD, 56);
    const tw = g.measureText('Theory quiz').width;
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = `500 24px ${UI_FONT}`;
    g.fillText(q.title.toUpperCase(), PAD + tw + 18, 60);
    g.textAlign = 'right';
    g.fillStyle = ACCENT;
    g.font = `600 26px ${UI_FONT}`;
    g.fillText(q.done ? `${q.correct} / ${q.of} right` : `Question ${q.n} / ${q.of} · ${q.correct} right`, MW - PAD, 58);
    g.textAlign = 'left';
    if (q.done) {
      g.textAlign = 'center';
      g.font = `800 72px ${UI_FONT}`;
      g.fillStyle = q.passed ? '#5dffa0' : '#ff8a7a';
      g.fillText(q.passed ? 'PASSED' : 'NOT YET', MW / 2, 200);
      g.font = `600 30px ${UI_FONT}`;
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillText(`${q.correct} of ${q.of} right · ${q.pass} needed`, MW / 2, 272);
      g.font = `500 24px ${UI_FONT}`;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText(q.passed ? 'The course\'s drills are next (T)' : 'Read the explanations, then T → Theory quiz again', MW / 2, 318);
      g.fillText(q.pad ? 'A  close' : 'Enter  close', MW / 2, h - FOOT / 2 - 4);
      g.textAlign = 'left';
      this.menu.material.map!.needsUpdate = true;
      return;
    }
    let y = HEAD + 8;
    g.fillStyle = '#fff';
    g.font = `700 34px ${UI_FONT}`;
    for (const l of qLines) {
      g.fillText(l, PAD, y + 18);
      y += 44;
    }
    y += 20;
    const answered = q.answered !== null;
    q.options.forEach((o, i) => {
      const on = i === q.sel;
      const right = answered && i === q.answer;
      const wrong = answered && i === q.answered && i !== q.answer;
      if (on || right || wrong) {
        roundRect(g, PAD - 14, y + 4, MW - 2 * PAD + 28, ROW - 8, 20);
        g.fillStyle = right ? 'rgba(93,255,160,0.18)' : wrong ? 'rgba(255,110,90,0.2)' : 'rgba(201,160,255,0.22)';
        g.fill();
        g.strokeStyle = right ? '#5dffa0' : wrong ? '#ff8a7a' : ACCENT;
        g.lineWidth = 2.5;
        g.stroke();
      }
      // The letter, then the option; once answered, ✔ on the right one, ✘ on a wrong choice.
      g.font = `700 26px ${UI_FONT}`;
      g.fillStyle = right ? '#5dffa0' : wrong ? '#ff8a7a' : ACCENT;
      g.fillText(String.fromCharCode(65 + i), PAD + 8, y + ROW / 2 + 2);
      g.fillStyle = on || right ? '#fff' : 'rgba(255,255,255,0.82)';
      g.font = `${on ? 700 : 500} 29px ${UI_FONT}`;
      g.fillText(fit(g, o, MW - 2 * PAD - 120), PAD + 50, y + ROW / 2 + 2);
      if (right || wrong) {
        g.textAlign = 'right';
        g.font = `700 30px ${UI_FONT}`;
        g.fillStyle = right ? '#5dffa0' : '#ff8a7a';
        g.fillText(right ? '✔' : '✘', MW - PAD - 8, y + ROW / 2 + 2);
        g.textAlign = 'left';
      }
      y += ROW;
    });
    if (whyLines.length) {
      y += 16;
      g.font = `500 26px ${UI_FONT}`;
      g.fillStyle = q.answered === q.answer ? '#bfffd8' : '#ffd2c8';
      whyLines.forEach((l, k) => g.fillText(l, PAD + 8, y + 14 + k * 34));
    }
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.font = `500 23px ${UI_FONT}`;
    g.textAlign = 'center';
    const next = q.n < q.of ? 'next question' : 'the result';
    g.fillText(
      answered
        ? q.pad
          ? `A  ${next}   ·   Back  leave`
          : `Enter  ${next}   ·   Esc  leave`
        : q.pad
          ? 'D-pad / left stick  choose   ·   A  answer   ·   Back  leave'
          : '↑ ↓  choose   ·   Enter  answer   ·   Esc  leave',
      MW / 2,
      h - FOOT / 2 - 4,
    );
    g.textAlign = 'left';
    this.menu.material.map!.needsUpdate = true;
  }

  private drawTour(t: { text: string; n: number; of: number; pad: boolean }): void {
    const [, g] = this.tourCanvas;
    g.clearRect(0, 0, TW, TH);
    glassCard(g, 2, 2, TW - 4, TH - 4, 36, 0.9);
    g.textBaseline = 'middle';
    // Step chip, then the step, then how to leave the tour.
    const chip = `TOUR ${t.n}/${t.of}`;
    g.font = `700 24px ${UI_FONT}`;
    const cw = g.measureText(chip).width + 32;
    roundRect(g, 28, 24, cw, 44, 22);
    g.fillStyle = 'rgba(201,160,255,0.3)';
    g.fill();
    g.fillStyle = ACCENT;
    g.fillText(chip, 44, 47);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = `500 21px ${UI_FONT}`;
    g.textAlign = 'right';
    g.fillText(t.pad ? 'B: menu → End the guided tour' : 'T: menu → End the guided tour', TW - 32, 47);
    g.textAlign = 'left';
    g.fillStyle = '#fff';
    g.font = `600 31px ${UI_FONT}`;
    g.fillText(fit(g, t.text, TW - 64), 32, 98);
    this.tour.material.map!.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.menu, this.tour]) {
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    }
    this.root.removeFromParent();
  }
}

/** Put a panel at (yaw, pitch) degrees and dist metres, facing the viewer; its top edge at that point for the menu. */
function place(m: Mesh<PlaneGeometry, MeshBasicMaterial>, yawDeg: number, pitchDeg: number, dist: number): void {
  m.position.copy(directionFromAngles(yawDeg, pitchDeg).multiplyScalar(dist));
  m.quaternion.setFromEuler(new Euler(MathUtils.degToRad(pitchDeg), MathUtils.degToRad(yawDeg), 0, 'YXZ'));
}

/** The text, cut with an ellipsis to fit w. */
function fit(g: CanvasRenderingContext2D, text: string, w: number): string {
  if (g.measureText(text).width <= w) return text;
  let s = text;
  while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

/** The text in at most n lines of width w (the last cut to fit). */
function wrap(g: CanvasRenderingContext2D, text: string, w: number, n: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (g.measureText(next).width <= w || !line) line = next;
    else {
      lines.push(line);
      line = words[i];
      if (lines.length === n - 1) {
        lines.push(fit(g, words.slice(i).join(' '), w));
        return lines;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}
