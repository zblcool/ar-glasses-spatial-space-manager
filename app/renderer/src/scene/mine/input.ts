import type { Controls } from './vehicle';

/** One-off commands from the driver. */
export type DriveEvent = 'start' | 'stop' | 'gearUp' | 'gearDown' | 'reset' | 'sound';

/** Keys the dozer takes while driving (event.code, so any keyboard layout). */
const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyN', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Enter', 'NumpadEnter', 'Escape']);
const DEAD = 0.15;

/** Stick deadzone, rescaled so the stick still reaches 1. */
function dz(v: number): number {
  const a = Math.abs(v);
  return a < DEAD ? 0 : (Math.sign(v) * (a - DEAD)) / (1 - DEAD);
}

/**
 * Driving controls: the keyboard (Enter to take the controls, Esc to let go)
 * or a gamepad (its sticks take the controls straight away), like the twin
 * joysticks of a real dozer: left stick travel and steering, right stick
 * the blade (forward lowers it, sideways tilts it).
 *
 * Keys are caught before the workspace sees them, and only while the mine is
 * on screen and (except Enter) while driving.
 */
export class DriveInput {
  /** The mine is on screen: keys may be taken. */
  enabled = false;
  driving = false;
  source: 'keys' | 'pad' | null = null;
  readonly controls: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0 };
  private readonly keys = new Set<string>();
  private readonly events: DriveEvent[] = [];
  private padButtons: boolean[] = [];
  /** Commands injected by a test (dev), in place of keys and pads. */
  override: Partial<Controls> | null = null;

  constructor() {
    window.addEventListener('keydown', this.onDown, true);
    window.addEventListener('keyup', this.onUp, true);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onDown, true);
    window.removeEventListener('keyup', this.onUp, true);
    window.removeEventListener('blur', this.onBlur);
  }

  /** Events since the last call. */
  take(): DriveEvent[] {
    return this.events.splice(0);
  }

  start(source: 'keys' | 'pad'): void {
    if (this.driving && this.source === source) return;
    this.driving = true;
    this.source = source;
    this.events.push('start');
  }

  stop(): void {
    if (!this.driving) return;
    this.driving = false;
    this.source = null;
    this.keys.clear();
    this.events.push('stop');
  }

  private onDown = (e: KeyboardEvent): void => {
    if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.body.classList.contains('setup-open')) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const c = e.code;
    if (!this.driving) {
      if (c !== 'Enter' && c !== 'NumpadEnter') return;
      this.start('keys');
    } else {
      if (!DRIVE_KEYS.has(c)) return;
      if (!e.repeat) {
        if (c === 'Enter' || c === 'NumpadEnter' || c === 'Escape') this.stop();
        else if (c === 'KeyQ') this.events.push('gearDown');
        else if (c === 'KeyE') this.events.push('gearUp');
        else if (c === 'Backspace') this.events.push('reset');
        else if (c === 'KeyN') this.events.push('sound');
      }
      if (this.driving) this.keys.add(c);
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  private onUp = (e: KeyboardEvent): void => {
    if (this.keys.delete(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  private onBlur = (): void => this.keys.clear();

  /** Read the keys and the gamepad; once per frame. */
  poll(dt: number): Controls {
    const c = this.controls;
    let throttle = 0;
    let steer = 0;
    let lift = 0;
    let tilt = 0;
    let fromKeys = false;
    if (this.driving && this.source === 'keys') {
      const k = this.keys;
      throttle = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
      steer = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      lift = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
      tilt = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
      fromKeys = true;
    }
    const pad = this.enabled ? this.gamepad() : null;
    if (pad) {
      const [lx, ly, rx, ry] = [dz(pad.axes[0] ?? 0), dz(pad.axes[1] ?? 0), dz(pad.axes[2] ?? 0), dz(pad.axes[3] ?? 0)];
      const moved = lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0;
      if (moved && this.source !== 'pad') this.start('pad');
      const pressed = (i: number) => !!pad.buttons[i]?.pressed && !this.padButtons[i];
      if (this.driving) {
        if (pressed(4)) this.events.push('gearDown');
        if (pressed(5)) this.events.push('gearUp');
        if (pressed(8)) this.events.push('reset');
        if (pressed(3)) this.events.push('sound');
      }
      if (pressed(9)) {
        if (this.driving) this.stop();
        else this.start('pad');
      }
      this.padButtons = pad.buttons.map((b) => b.pressed);
      if (this.source === 'pad') {
        throttle = -ly;
        steer = lx;
        // Like the real stick: push forward to lower the blade.
        lift = ry;
        tilt = rx;
      }
    }
    if (this.override) {
      const o = this.override;
      throttle = o.throttle ?? 0;
      steer = o.steer ?? 0;
      lift = o.lift ?? 0;
      tilt = o.tilt ?? 0;
      fromKeys = true;
    }
    if (!this.driving && !this.override) throttle = steer = lift = tilt = 0;
    // Keys are on/off: ease them in so the machine doesn't lurch. Sticks pass straight through.
    const ease = (cur: number, to: number, rate: number) => (fromKeys ? cur + Math.max(-rate * dt, Math.min(rate * dt, to - cur)) : to);
    c.throttle = ease(c.throttle, throttle, 2.2);
    c.steer = ease(c.steer, steer, 3);
    c.lift = ease(c.lift, lift, 6);
    c.tilt = ease(c.tilt, tilt, 6);
    return c;
  }

  private gamepad(): Gamepad | null {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.axes.length >= 4) return p;
    return null;
  }
}
