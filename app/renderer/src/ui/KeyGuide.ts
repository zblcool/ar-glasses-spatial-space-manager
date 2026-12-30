import { Euler, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D } from 'three';
import { canvasTexture, glassCard, makeCanvas, roundRect, UI_FONT } from './canvasKit';
import { directionFromAngles } from '../screens/VirtualScreen';

/** What the guide shows about the Dozer Cab this frame. */
export interface GuideState {
  driving: boolean;
  source: 'keys' | 'pad' | null;
  view: 'cab' | 'chase' | 'table' | 'free';
  seeThrough: boolean;
  drill: string;
  gear: string;
  /** Blade load 0..1 of what it can push in this gear (1 = stalls). */
  push: number;
  /** Where on that scale the heap starts to slow the push. */
  slow: number;
  /** Gear 1..3. */
  gearN: number;
  ripper: boolean;
  lights: boolean;
  belt: boolean;
  /** AR guidance in the cab. */
  guidance: boolean;
  /** The reference grade, e.g. '12.40 m', or ''. */
  grade: string;
  /** An assessed run is on. */
  assessing: boolean;
  replaying: boolean;
  /** Which machine is driven; for the truck: body angle (deg), payload and rated payload (t), the band to load to. */
  machine: 'dozer' | 'truck' | 'excavator';
  /** The excavator: travelling (the left stick drives the tracks) or digging. */
  travel: boolean;
  /** The excavator's hydraulics: the safety lock lever up, the work mode, auto-idle, the travel range. */
  lock: boolean;
  mode: string;
  autoIdle: boolean;
  range: string;
  /** The excavator's payload scale: this truck's total and target (t). */
  scale: string;
  /** The excavator's cab monitor: the page it shows. */
  monitor: string;
  body: number;
  payload: number;
  /** The truck's retarder is on. */
  retarder: boolean;
  /** The walk-around on foot: '' (not on), 'On foot', or 'Report' (a checkpoint awaits 1 / 2). */
  walk: string;
  rated: number;
  band: [number, number];
  held: (code: string) => boolean;
}

interface Row {
  keys: string[];
  /** KeyboardEvent.code per keycap, to light it while held. */
  codes: string[];
  label: string;
  pad: string;
  /** Only works while driving (the drive and blade keys; parked they say how to drive). */
  drive?: boolean;
  value?: (s: GuideState) => string;
}

interface Section {
  title: string;
  color: string;
  rows: Row[];
  /** In the truck, these rows instead. */
  truck?: Row[];
  /** In the excavator, these rows instead (else the truck's, else the dozer's). */
  excavator?: Row[];
}

const rowsOf = (sec: Section, s: GuideState) =>
  s.machine === 'excavator' ? (sec.excavator ?? sec.truck ?? sec.rows) : s.machine === 'truck' && sec.truck ? sec.truck : sec.rows;
const MACHINE_NAME = { dozer: 'Dozer', truck: 'Truck', excavator: 'Excavator' } as const;

const onOff = (b: boolean) => (b ? 'On' : 'Off');

/** Two columns of sections. */
const COLUMNS: Section[][] = [
  [
    {
      title: 'DRIVE',
      color: '#ffb43c',
      rows: [
        { keys: ['Enter'], codes: ['Enter'], label: 'Drive / park', pad: 'Start', value: (s) => (s.driving ? (s.source === 'pad' ? 'Pad' : 'Driving') : 'Parked') },
        { keys: ['W', 'S'], codes: ['KeyW', 'KeyS'], label: 'Forward / reverse', pad: 'L stick ↕', drive: true },
        { keys: ['A', 'D'], codes: ['KeyA', 'KeyD'], label: 'Steer left / right', pad: 'L stick ↔', drive: true },
        { keys: ['↑', '↓'], codes: ['ArrowUp', 'ArrowDown'], label: 'Blade up / down', pad: 'R stick ↕', drive: true },
        { keys: ['←', '→'], codes: ['ArrowLeft', 'ArrowRight'], label: 'Blade tilt', pad: 'R stick ↔', drive: true },
        { keys: ['Q', 'E'], codes: ['KeyQ', 'KeyE'], label: 'Gear down / up', pad: 'LB RB', value: (s) => s.gear },
        { keys: ['R'], codes: ['KeyR'], label: 'Ripper down / up', pad: 'R3', value: (s) => (s.ripper ? 'Down' : 'Up') },
        { keys: ['M'], codes: ['KeyM'], label: 'Dozer / truck', pad: 'Y', value: (s) => MACHINE_NAME[s.machine] },
        { keys: ['⇧M'], codes: [''], label: 'Excavator', pad: 'T menu' },
        { keys: ['⌫'], codes: ['Backspace'], label: 'Back to start', pad: 'Back' },
        { keys: ['N'], codes: ['KeyN'], label: 'Sound on / off', pad: '' },
      ],
      truck: [
        { keys: ['Enter'], codes: ['Enter'], label: 'Drive / park', pad: 'Start', value: (s) => (s.driving ? (s.source === 'pad' ? 'Pad' : 'Driving') : 'Parked') },
        { keys: ['E', 'Q'], codes: ['KeyE', 'KeyQ'], label: 'Selector F · N · R', pad: 'RB LB', value: (s) => s.gear },
        { keys: ['N'], codes: ['KeyN'], label: 'Selector to N', pad: '' },
        { keys: ['W'], codes: ['KeyW'], label: 'Accelerator', pad: 'L stick ↑', drive: true },
        { keys: ['S'], codes: ['KeyS'], label: 'Brake (not with W)', pad: 'L stick ↓', drive: true },
        { keys: ['R'], codes: ['KeyR'], label: 'Retarder', pad: 'R3', value: (s) => onOff(s.retarder) },
        { keys: ['A', 'D'], codes: ['KeyA', 'KeyD'], label: 'Steer left / right', pad: 'L stick ↔', drive: true },
        { keys: ['↑', '↓'], codes: ['ArrowUp', 'ArrowDown'], label: 'Body raise / lower', pad: 'R stick ↕', drive: true, value: (s) => `${Math.round(s.body)}°` },
        { keys: ['M'], codes: ['KeyM'], label: 'Dozer / truck', pad: 'Y', value: (s) => MACHINE_NAME[s.machine] },
        { keys: ['⇧M'], codes: [''], label: 'Excavator', pad: 'T menu' },
        { keys: ['⌫'], codes: ['Backspace'], label: 'Back to start', pad: 'Back' },
        { keys: ['⇧N'], codes: [''], label: 'Sound on / off', pad: '' },
      ],
      excavator: [
        { keys: ['Enter'], codes: ['Enter'], label: 'Drive / park', pad: 'Start', value: (s) => (s.driving ? (s.source === 'pad' ? 'Pad' : 'Driving') : 'Parked') },
        { keys: ['R'], codes: ['KeyR'], label: 'Dig / travel', pad: 'R3', value: (s) => (s.travel ? 'Travel' : 'Dig') },
        { keys: ['W', 'S'], codes: ['KeyW', 'KeyS'], label: 'Stick out / in · travel', pad: 'L stick ↕', drive: true },
        { keys: ['A', 'D'], codes: ['KeyA', 'KeyD'], label: 'Swing left / right · turn', pad: 'L stick ↔', drive: true },
        { keys: ['↑', '↓'], codes: ['ArrowUp', 'ArrowDown'], label: 'Boom up / down', pad: 'R stick ↓ ↑', drive: true },
        { keys: ['←', '→'], codes: ['ArrowLeft', 'ArrowRight'], label: 'Bucket curl / dump', pad: 'R stick ↔', drive: true },
        { keys: ['⇧Enter'], codes: [''], label: 'Engine off (the key)', pad: 'Start held' },
        { keys: ['Q'], codes: ['KeyQ'], label: 'Safety lock lever', pad: 'LB', value: (s) => (s.lock ? 'Locked' : 'Down') },
        { keys: ['E'], codes: ['KeyE'], label: 'Travel speed', pad: 'RB', value: (s) => s.range },
        { keys: ['⇧E'], codes: [''], label: 'Work mode P · S · E', pad: '', value: (s) => s.mode },
        { keys: ['⇧Q'], codes: [''], label: 'Auto-idle', pad: '', value: (s) => onOff(s.autoIdle) },
        { keys: [','], codes: ['Comma'], label: 'Scale: zero (bucket empty)', pad: '' },
        { keys: ['.'], codes: ['Period'], label: 'Scale: next truck', pad: '', value: (s) => s.scale },
        { keys: ['Y', '⇧Y'], codes: ['KeyY', ''], label: 'Monitor page / back', pad: 'A', value: (s) => s.monitor },
        { keys: ['M'], codes: ['KeyM'], label: 'Dozer / truck', pad: 'Y', value: (s) => MACHINE_NAME[s.machine] },
        { keys: ['⌫'], codes: ['Backspace'], label: 'Back to its stand', pad: 'Back' },
        { keys: ['⇧N'], codes: [''], label: 'Sound on / off', pad: '' },
      ],
    },
    {
      title: 'VIEW',
      color: '#6ec8ff',
      rows: [
        { keys: ['U'], codes: ['KeyU'], label: 'Cab · chase · table', pad: 'X', value: (s) => ({ cab: 'Cab', chase: 'Chase', table: 'Table', free: 'Free' })[s.view] },
        { keys: ['Z', '⇧Z'], codes: ['KeyZ', ''], label: 'Zoom out / in', pad: 'LT RT' },
        { keys: ['I', 'K'], codes: ['KeyI', 'KeyK'], label: 'Seat / height', pad: 'D-pad ↕' },
        { keys: ['J', 'L'], codes: ['KeyJ', 'KeyL'], label: 'Orbit', pad: 'D-pad ↔' },
        { keys: ['1', '2'], codes: ['Digit1', 'Digit2'], label: 'Walk-around: OK / fault', pad: '', value: (s) => s.walk },
        { keys: ['Tab'], codes: ['Tab'], label: 'Control center', pad: '' },
        { keys: ['⇧R'], codes: [''], label: 'Recenter view', pad: '' },
        // The app's other modes (modes.ts), from here as from anywhere.
        { keys: ['⇧1', '⇧2', '⇧4'], codes: ['', '', ''], label: 'Desktop · curved · hall', pad: '' },
      ],
    },
  ],
  [
    {
      title: 'SAFETY',
      color: '#ff7a6a',
      rows: [
        { keys: ['Space'], codes: ['Space'], label: 'Horn: 1 start · 2 go · 3 back', pad: 'L3' },
        { keys: ['C'], codes: ['KeyC'], label: 'Seat belt', pad: '', value: (s) => onOff(s.belt) },
        { keys: ['F'], codes: ['KeyF'], label: 'Work lights', pad: '', value: (s) => onOff(s.lights) },
      ],
      // (At the work face the excavator's horn calls the trucks: block E8.)
      excavator: [
        { keys: ['Space'], codes: ['Space'], label: 'Horn: 1 call truck · 2 send off', pad: 'L3' },
        { keys: ['C'], codes: ['KeyC'], label: 'Seat belt', pad: '', value: (s) => onOff(s.belt) },
        { keys: ['F'], codes: ['KeyF'], label: 'Work lights', pad: '', value: (s) => onOff(s.lights) },
      ],
    },
    {
      title: '360° & AR GUIDANCE',
      color: '#7be0a0',
      rows: [
        { keys: ['Y'], codes: ['KeyY'], label: 'See through machine', pad: 'A', value: (s) => onOff(s.seeThrough) },
        { keys: ['⇧Y'], codes: [''], label: '360° camera', pad: '' },
        { keys: ['O'], codes: ['KeyO'], label: 'AR guidance', pad: '', value: (s) => onOff(s.guidance) },
        { keys: ['X', '⇧X'], codes: ['KeyX', ''], label: 'Set / clear grade', pad: '', value: (s) => s.grade },
      ],
      truck: [
        { keys: ['O'], codes: ['KeyO'], label: 'AR guidance', pad: '', value: (s) => onOff(s.guidance) },
        { keys: ['Y'], codes: ['KeyY'], label: '360° (dozer only)', pad: '' },
      ],
      excavator: [
        { keys: ['O'], codes: ['KeyO'], label: 'AR guidance', pad: '', value: (s) => onOff(s.guidance) },
        { keys: ['X', '⇧X'], codes: ['KeyX', ''], label: 'Grade: benchmark / clear', pad: '', value: (s) => s.grade },
        { keys: ['[', ']'], codes: ['BracketLeft', 'BracketRight'], label: 'Grade: depth − / +', pad: '' },
        { keys: ['⇧[', '⇧]'], codes: ['', ''], label: 'Grade: slope − / +', pad: '' },
        { keys: ["'", "⇧'"], codes: ['Quote', ''], label: 'Grade: type · tone', pad: '' },
      ],
    },
    {
      title: 'TRAINING',
      color: '#c9a0ff',
      rows: [
        { keys: ['T'], codes: ['KeyT'], label: 'Training menu', pad: 'B', value: (s) => s.drill || 'Free' },
        { keys: ['⇧T'], codes: [''], label: 'Restart drill', pad: '' },
        { keys: ['G'], codes: ['KeyG'], label: 'Assessed run', pad: '', value: (s) => (s.assessing ? 'On' : '') },
        { keys: ['⇧G'], codes: [''], label: 'Replay last run', pad: '', value: (s) => (s.replaying ? 'Playing' : '') },
        { keys: ['P'], codes: ['KeyP'], label: 'Instructor console', pad: '' },
        { keys: ['⇧P'], codes: [''], label: 'Import a site survey', pad: '' },
      ],
      truck: [
        { keys: ['T'], codes: ['KeyT'], label: 'Training menu', pad: 'B', value: (s) => s.drill || 'Free' },
        { keys: ['⇧T'], codes: [''], label: 'Restart drill', pad: '' },
        { keys: ['G'], codes: ['KeyG'], label: 'Assessed run', pad: '', value: (s) => (s.assessing ? 'On' : '') },
        { keys: ['⇧G'], codes: [''], label: 'Replay last run', pad: '', value: (s) => (s.replaying ? 'Playing' : '') },
        { keys: ['P'], codes: ['KeyP'], label: 'Instructor console', pad: '' },
        { keys: ['⇧P'], codes: [''], label: 'Import a site survey', pad: '' },
      ],
      // The excavator: its shift and drills on the menu, scored on the card; G the assessed shift; ⇧G replays the last one.
      excavator: [
        { keys: ['T'], codes: ['KeyT'], label: 'Training menu', pad: 'B', value: (s) => s.drill || 'Free' },
        { keys: ['G'], codes: ['KeyG'], label: 'Assessed shift', pad: '', value: (s) => (s.assessing ? 'On' : '') },
        { keys: ['⇧G'], codes: [''], label: 'Replay last shift', pad: '', value: (s) => (s.replaying ? 'Playing' : '') },
        { keys: ['P'], codes: ['KeyP'], label: 'Instructor console', pad: '' },
      ],
    },
  ],
];

const COL_W = 860;
const COL_GAP = 28;
const PAD = 34;
const W = 2 * PAD + 2 * COL_W + COL_GAP;
const ROW_H = 54;
const HEAD_H = 122;
const SEC_HEAD = 50;
const SEC_GAP = 16;
const FOOT_H = 66;
const colH = (c: Section[]) => c.reduce((a, s) => a + SEC_HEAD + Math.max(s.rows.length, s.truck?.length ?? 0, s.excavator?.length ?? 0) * ROW_H + SEC_GAP, 0);
const H = HEAD_H + Math.max(...COLUMNS.map(colH)) + FOOT_H;
const PANEL_W = 0.74;
const PILL_W = 240;
const PILL_H = 64;
const STORE = 'vow.mine.keyGuide';

/**
 * Dozer Cab key guide: a glass card beside the view (left of the windscreen) with every key, its
 * gamepad button and what it does, lit while held, with the live state (gear, view, drill) beside
 * it. A 3D panel so it reaches both eyes on the glasses. H folds it to a small tab.
 */
export class KeyGuide {
  readonly root = new Group();
  private readonly panel: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly pill: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly canvas = makeCanvas(W, H);
  private readonly pillCanvas = makeCanvas(PILL_W, PILL_H);
  private open = localStorage.getItem(STORE) !== '0';
  private sig = '';

  constructor(parent: Object3D, yawDeg = 53, pitchDeg = 4, dist = 1.05) {
    const mat = (c: HTMLCanvasElement) =>
      new MeshBasicMaterial({ map: canvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.panel = new Mesh(new PlaneGeometry(PANEL_W, PANEL_W * (H / W)), mat(this.canvas[0]));
    const pillW = 0.42 * (PILL_W / 900) * 1.3;
    this.pill = new Mesh(new PlaneGeometry(pillW, pillW * (PILL_H / PILL_W)), mat(this.pillCanvas[0]));
    for (const m of [this.panel, this.pill]) m.renderOrder = 40;
    // Panel top stays where the folded tab sits.
    this.pill.position.y = (PANEL_W * (H / W)) / 2 - (pillW * (PILL_H / PILL_W)) / 2;
    this.root.add(this.panel, this.pill);
    this.root.position.copy(directionFromAngles(yawDeg, pitchDeg).multiplyScalar(dist));
    this.root.quaternion.setFromEuler(new Euler(MathUtils.degToRad(pitchDeg), MathUtils.degToRad(yawDeg), 0, 'YXZ'));
    this.root.visible = false;
    parent.add(this.root);
    this.drawPill();
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(): void {
    this.open = !this.open;
    localStorage.setItem(STORE, this.open ? '1' : '0');
  }

  /** Per frame. state null: the mine is not on screen. */
  update(state: GuideState | null): void {
    this.root.visible = !!state;
    if (!state) return;
    this.panel.visible = this.open;
    this.pill.visible = !this.open;
    if (!this.open) return;
    let held = '';
    for (const col of COLUMNS) for (const s of col) for (const r of rowsOf(s, state)) for (const c of r.codes) held += c && state.held(c) ? '1' : '0';
    const st = state;
    const sig = [st.driving, st.source, st.view, st.seeThrough, st.drill, st.gear, Math.round(st.push * 20), st.slow, st.ripper, st.lights, st.belt, st.guidance, st.grade, st.assessing, st.replaying, st.machine, st.travel, Math.round(st.body), st.payload.toFixed(1), held].join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.draw(state);
  }

  private draw(s: GuideState): void {
    const [, g] = this.canvas;
    g.clearRect(0, 0, W, H);
    glassCard(g, 2, 2, W - 4, H - 4, 40, 0.9);

    // Header: title, state chip, how to fold.
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.font = `700 40px ${UI_FONT}`;
    g.fillText('Keys', PAD, 52);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = `500 24px ${UI_FONT}`;
    g.fillText(s.machine === 'truck' ? 'ARTICULATED TRUCK' : s.machine === 'excavator' ? 'EXCAVATOR CAB' : 'DOZER CAB', PAD + 104, 56);
    const chip = s.driving ? (s.source === 'pad' ? '● Driving · gamepad' : '● Driving · keys') : '○ Parked · Enter to drive';
    g.font = `600 24px ${UI_FONT}`;
    const cw = g.measureText(chip).width + 36;
    roundRect(g, W - PAD - cw, 32, cw, 44, 22);
    g.fillStyle = s.driving ? 'rgba(90,210,130,0.28)' : 'rgba(255,180,60,0.28)';
    g.fill();
    g.fillStyle = s.driving ? '#9ff0b8' : '#ffd28a';
    g.fillText(chip, W - PAD - cw + 18, 55);
    // Blade load bar: what stalls a push; in the truck, the payload against its band.
    if (s.machine === 'truck') this.payloadBar(g, s, PAD, 94, W - 2 * PAD);
    else this.loadBar(g, s, PAD, 94, W - 2 * PAD);

    COLUMNS.forEach((col, i) => {
      const x0 = PAD + i * (COL_W + COL_GAP);
      let y = HEAD_H;
      for (const sec of col) {
        g.fillStyle = sec.color;
        g.font = `700 24px ${UI_FONT}`;
        g.fillText(sec.title, x0 + 6, y + SEC_HEAD / 2 + 2);
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.font = `500 20px ${UI_FONT}`;
        g.textAlign = 'right';
        g.fillText('Gamepad', x0 + COL_W - 8, y + SEC_HEAD / 2 + 2);
        g.textAlign = 'left';
        y += SEC_HEAD;
        const rows = rowsOf(sec, s);
        roundRect(g, x0 - 8, y - 4, COL_W + 16, rows.length * ROW_H + 8, 20);
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.fill();
        for (const r of rows) {
          this.row(g, r, s, sec.color, x0, y);
          y += ROW_H;
        }
        y += SEC_GAP;
      }
    });

    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.font = `500 23px ${UI_FONT}`;
    g.textAlign = 'center';
    g.fillText('H  hide this guide   ·   ⇧H  360° view   ·   B  back to the desktop', W / 2, H - FOOT_H / 2 - 2);
    g.textAlign = 'left';
    this.panel.material.map!.needsUpdate = true;
  }

  private row(g: CanvasRenderingContext2D, r: Row, s: GuideState, color: string, x0: number, y: number): void {
    const dim = r.drive && !s.driving;
    const cy = y + ROW_H / 2;
    g.globalAlpha = dim ? 0.42 : 1;
    let x = x0 + 4;
    r.keys.forEach((k, i) => {
      x += this.keycap(g, k, x, cy, !!r.codes[i] && s.held(r.codes[i]), color) + 8;
    });
    g.fillStyle = '#fff';
    g.font = `500 27px ${UI_FONT}`;
    const lx = Math.max(x + 10, x0 + 200);
    g.fillText(r.label, lx, cy + 1);
    const lw = g.measureText(r.label).width;
    let right = x0 + COL_W - 8;
    if (r.pad) {
      g.font = `600 21px ${UI_FONT}`;
      const pw = g.measureText(r.pad).width + 22;
      roundRect(g, right - pw, cy - 16, pw, 32, 16);
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillText(r.pad, right - pw + 11, cy + 1);
      right -= pw + 14;
    }
    const v = r.value?.(s);
    if (v) {
      g.font = `700 23px ${UI_FONT}`;
      const vw = g.measureText(v).width;
      const minX = lx + lw + 16;
      if (right - vw >= minX) {
        g.fillStyle = color;
        g.fillText(v, right - vw, cy + 1);
      }
    }
    g.globalAlpha = 1;
  }

  /** A key cap; returns its width. */
  private keycap(g: CanvasRenderingContext2D, k: string, x: number, cy: number, held: boolean, color: string): number {
    g.font = `700 24px ${UI_FONT}`;
    const w = Math.max(46, g.measureText(k).width + 26);
    const h = 42;
    roundRect(g, x, cy - h / 2 + 2, w, h, 10);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fill();
    roundRect(g, x, cy - h / 2 - (held ? 0 : 2), w, h, 10);
    g.fillStyle = held ? color : 'rgba(255,255,255,0.16)';
    g.fill();
    g.strokeStyle = held ? '#fff' : 'rgba(255,255,255,0.35)';
    g.lineWidth = 1.5;
    g.stroke();
    g.fillStyle = held ? '#111' : '#fff';
    g.textAlign = 'center';
    g.fillText(k, x + w / 2, cy - (held ? 0 : 1));
    g.textAlign = 'left';
    return w;
  }

  private loadBar(g: CanvasRenderingContext2D, s: GuideState, x: number, y: number, w: number): void {
    const label = 'Blade load';
    g.font = `600 20px ${UI_FONT}`;
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillText(label, x, y);
    const bx = x + g.measureText(label).width + 16;
    const low = s.gearN > 1 ? ' · 1st gear' : '';
    const hint = s.push >= 0.98 ? `Stalled · lift, back up${low}` : s.push > s.slow ? `Slowing · lift a little${low}` : '';
    const hw = hint ? g.measureText(hint).width + 16 : 0;
    const bw = w - (bx - x) - hw;
    roundRect(g, bx, y - 7, bw, 14, 7);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fill();
    const p = Math.min(1, s.push);
    if (p > 0.005) {
      roundRect(g, bx, y - 7, Math.max(14, bw * p), 14, 7);
      g.fillStyle = p >= 0.98 ? '#ff5a4a' : p > s.slow ? '#ffb43c' : '#7be0a0';
      g.fill();
    }
    // Tick where it starts to slow.
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(bx + bw * s.slow - 1, y - 11, 2, 22);
    if (hint) {
      g.fillStyle = p >= 0.98 ? '#ff8a7a' : '#ffd28a';
      g.fillText(hint, bx + bw + 16, y);
    }
  }

  private payloadBar(g: CanvasRenderingContext2D, s: GuideState, x: number, y: number, w: number): void {
    const label = 'Payload';
    g.font = `600 20px ${UI_FONT}`;
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillText(label, x, y);
    const bx = x + g.measureText(label).width + 16;
    const [lo, hi] = s.band;
    const over = s.payload > hi + 0.05;
    const text = `${s.payload.toFixed(1)} t${over ? ' · OVERLOADED' : s.payload >= lo ? ' · in band' : ''}`;
    g.font = `700 22px ${UI_FONT}`;
    const hw = g.measureText(text).width + 16;
    const bw = w - (bx - x) - hw;
    const full = hi * 1.15;
    roundRect(g, bx, y - 7, bw, 14, 7);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fill();
    // The band to load to.
    g.fillStyle = 'rgba(123,224,160,0.3)';
    g.fillRect(bx + (bw * lo) / full, y - 7, (bw * (hi - lo)) / full, 14);
    const p = Math.min(1, s.payload / full);
    if (p > 0.005) {
      roundRect(g, bx, y - 4, Math.max(8, bw * p), 8, 4);
      g.fillStyle = over ? '#ff5a4a' : s.payload >= lo ? '#7be0a0' : '#ffb43c';
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(bx + (bw * s.rated) / full - 1, y - 11, 2, 22);
    g.fillStyle = over ? '#ff8a7a' : '#fff';
    g.fillText(text, bx + bw + 16, y);
  }

  private drawPill(): void {
    const [, g] = this.pillCanvas;
    g.clearRect(0, 0, PILL_W, PILL_H);
    glassCard(g, 2, 2, PILL_W - 4, PILL_H - 4, 30, 0.7);
    g.textBaseline = 'middle';
    roundRect(g, 14, 13, 40, 38, 9);
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fill();
    g.fillStyle = '#fff';
    g.font = `700 22px ${UI_FONT}`;
    g.textAlign = 'center';
    g.fillText('H', 34, 33);
    g.textAlign = 'left';
    g.font = `600 24px ${UI_FONT}`;
    g.fillText('Keys', 68, 33);
    this.pill.material.map!.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.panel, this.pill]) {
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    }
    this.root.removeFromParent();
  }
}
