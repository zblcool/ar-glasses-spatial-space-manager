import { Camera, Sprite, SpriteMaterial, Vector3, type CanvasTexture } from 'three';
import { canvasTexture, makeCanvas } from './canvasKit';

/** Angular size of the dot (fraction of its distance). */
const SIZE = 0.016;
/** The gaze reticle is a ring, a little bigger than the dot. */
const RING_SIZE = 0.032;
/** The dot shrinks a little while pressed (mouse button / pinch), like Viture's pointer. */
const PRESSED_SCALE = 0.7;
/** Where the dot floats when the ray hits nothing. */
const FREE_DISTANCE = 3;

export type CursorStyle = 'dot' | 'ring';

function dotTexture(): CanvasTexture {
  const [c, g] = makeCanvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,1)');
  grad.addColorStop(0.42, 'rgba(160,190,255,0.55)');
  grad.addColorStop(1, 'rgba(120,160,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return canvasTexture(c);
}

/**
 * Gaze reticle: a ring with a dark halo (readable on bright and dark), a
 * centre point; cyan while the hand is in view (a pinch will click), white
 * without; filled while pressed.
 */
function ringTexture(hand: boolean, pressed: boolean): CanvasTexture {
  const [c, g] = makeCanvas(96, 96);
  const col = hand ? 'rgba(120,235,255,1)' : 'rgba(255,255,255,0.9)';
  g.lineWidth = 12;
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.arc(48, 48, 34, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 6;
  g.strokeStyle = col;
  g.beginPath();
  g.arc(48, 48, 34, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = col;
  g.beginPath();
  g.arc(48, 48, pressed ? 26 : 6, 0, Math.PI * 2);
  g.fill();
  return canvasTexture(c);
}

/** Pinch meter steps: an arc round the pointer that closes as thumb and index come together. */
const METER_STEPS = 12;

function meterTexture(k: number): CanvasTexture {
  const [c, g] = makeCanvas(128, 128);
  const f = k / METER_STEPS;
  g.lineCap = 'round';
  g.lineWidth = 9;
  g.strokeStyle = 'rgba(0,0,0,0.3)';
  g.beginPath();
  g.arc(64, 64, 52, 0, Math.PI * 2);
  g.stroke();
  if (f > 0) {
    g.lineWidth = 6;
    // Amber while closing, cyan just before it clicks.
    g.strokeStyle = f >= 0.99 ? 'rgba(120,235,255,1)' : `rgba(255,${Math.round(180 + 50 * f)},${Math.round(60 + 140 * f)},0.95)`;
    g.beginPath();
    g.arc(64, 64, 52, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
    g.stroke();
  }
  return canvasTexture(c);
}

/**
 * Viture-style pointer: a soft white dot drawn in 3D at whatever the mouse
 * or hand ray hits, so it appears at the right depth in both eyes in stereo mode.
 * With gaze aim it is a ring at the centre of the view.
 */
export class Cursor3D {
  readonly sprite: Sprite;
  private readonly tmp = new Vector3();
  private pressed = false;
  private style: CursorStyle = 'dot';
  private hand = false;
  private readonly dot = dotTexture();
  /** Pinch meter round the pointer (a child of it, so it moves and scales with it). */
  private readonly meter: Sprite;
  private readonly meters = Array.from({ length: METER_STEPS + 1 }, (_, k) => meterTexture(k));
  private meterStep = -1;
  /** Ring textures by [hand][pressed]. */
  private readonly rings = [
    [ringTexture(false, false), ringTexture(false, true)],
    [ringTexture(true, false), ringTexture(true, true)],
  ];

  constructor() {
    this.sprite = new Sprite(new SpriteMaterial({ map: this.dot, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
    this.sprite.renderOrder = 100;
    this.sprite.visible = false;
    this.meter = new Sprite(new SpriteMaterial({ map: this.meters[0], depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
    this.meter.renderOrder = 101;
    this.meter.visible = false;
    this.sprite.add(this.meter);
  }

  /** Hand pinch closeness 0..1 (0 hides the meter). Shown while not pressed: pressed, the pointer itself says so. */
  setPinch(level: number): void {
    const k = level < 0.08 || this.pressed ? 0 : Math.round(level * METER_STEPS);
    if (k === this.meterStep) return;
    this.meterStep = k;
    this.meter.visible = k > 0;
    this.meter.material.map = this.meters[k];
    // Relative to the pointer: round the dot, or just outside the ring.
    this.meter.scale.setScalar(this.style === 'ring' ? 1.35 : 2.4);
  }

  /** Place at a hit point, or along the ray when nothing was hit. */
  place(camera: Camera, hit: Vector3 | null, rayDir: Vector3): void {
    const p = hit ?? this.tmp.copy(rayDir).multiplyScalar(FREE_DISTANCE).add(camera.getWorldPosition(new Vector3()));
    this.sprite.position.copy(p);
    const d = p.distanceTo(camera.getWorldPosition(this.tmp));
    const size = this.style === 'ring' ? RING_SIZE : SIZE * (this.pressed ? PRESSED_SCALE : 1);
    this.sprite.scale.setScalar(d * size);
    this.sprite.visible = true;
  }

  setPressed(on: boolean): void {
    if (on === this.pressed) return;
    this.pressed = on;
    if (this.style === 'dot') this.sprite.scale.multiplyScalar(on ? PRESSED_SCALE : 1 / PRESSED_SCALE);
    this.refresh();
  }

  setStyle(style: CursorStyle): void {
    if (style === this.style) return;
    this.style = style;
    this.refresh();
  }

  /** Gaze reticle: is a hand in view (so a pinch would click)? */
  setHand(on: boolean): void {
    if (on === this.hand) return;
    this.hand = on;
    this.refresh();
  }

  hide(): void {
    this.sprite.visible = false;
  }

  private refresh(): void {
    this.sprite.material.map = this.style === 'ring' ? this.rings[+this.hand][+this.pressed] : this.dot;
  }
}
