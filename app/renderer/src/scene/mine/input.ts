import type { Controls } from './vehicle';

/** One-off commands from the driver. */
export type DriveEvent =
  | 'start'
  | 'stop'
  /** ⇧Enter (a pad: Start held): the key turned off, the engine stopped (parked first). */
  | 'engineOff'
  | 'gearUp'
  | 'gearDown'
  | 'reset'
  | 'sound'
  | 'view'
  | 'seeThrough'
  | 'camera'
  | 'drill'
  | 'redrill'
  | 'ripper'
  | 'horn'
  | 'lights'
  | 'belt'
  | 'assess'
  | 'replay'
  | 'guidance'
  | 'grade'
  | 'instructor'
  | 'site'
  | 'machine'
  /** ⇧M: into the excavator (in it, back to the dozer). */
  | 'digger'
  | 'neutral'
  | 'parked'
  /** ⇧E: the excavator's work mode (P / S / E); ⇧Q: its auto-idle. The other machines take them as E / Q. */
  | 'workMode'
  | 'scaleZero'
  | 'scaleNext'
  | 'autoIdle'
  /** The excavator's grade guidance (block E7): [ ] its depth, ⇧[ ⇧] its slope, ' the target's kind, ⇧' its tone (X / ⇧X: 'grade'). */
  | 'gradeDeeper'
  | 'gradeShallower'
  | 'gradeSlopeUp'
  | 'gradeSlopeDown'
  | 'gradeKind'
  | 'gradeTone'
  /** The walk-around's report on the checkpoint just looked at (1 / 2, while one awaits it). */
  | 'walkOk'
  | 'walkFault'
  // The training menu (T), while it is open.
  | 'menuUp'
  | 'menuDown'
  | 'menuPick'
  | 'menuClose'
  // A replay (the after-action review), while it plays.
  | 'replayPlay'
  | 'replayBack'
  | 'replayFwd'
  | 'replayPrev'
  | 'replayNext'
  | 'replayRate';

/** Camera commands, each -1..1: zoom out (+) / in (-), up (+) / down (-), round right (+) / left (-). */
export interface LookControls {
  zoom: number;
  up: number;
  side: number;
}

/**
 * Camera keys (and Y, the 360 view; G, the assessed run; ⇧G, its replay; O, the AR guidance;
 * P, the instructor's console; ⇧P, a site survey; M, the other machine; ⇧M, the excavator).
 */
const LOOK_KEYS = new Set(['KeyU', 'KeyZ', 'KeyI', 'KeyK', 'KeyJ', 'KeyL', 'KeyY', 'KeyG', 'KeyO', 'KeyP', 'KeyM']);

/**
 * The machine's keys (event.code, so any keyboard layout). The mine takes these and LOOK_KEYS
 * whenever it is on screen, driving or parked, so a key always does the same thing in the cab
 * (Space is the horn, never the control center; F the work lights, never fullscreen; and so on).
 * Parked, the drive and blade keys only say how to drive. Left to the workspace: Tab (the
 * control center, in the mine), ⇧R (recenter), H, B, V, 3, 9, 0, Esc while parked.
 */
const DRIVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'KeyN',
  'KeyT',
  'KeyR',
  'KeyF',
  'KeyX',
  'KeyC',
  'Comma',
  'Period',
  'BracketLeft',
  'BracketRight',
  'Quote',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Backspace',
  'Enter',
  'NumpadEnter',
  'Escape',
]);
const DEAD = 0.15;
/** The free camera's keys, in a replay: W A S D fly, Q / E down / up. */
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);
/** The replay's keys: play / pause, 5 s back / on, the previous / next mark, the speed. */
const REPLAY_EVENT: Record<string, DriveEvent> = {
  Space: 'replayPlay',
  ArrowLeft: 'replayBack',
  ArrowRight: 'replayFwd',
  ArrowUp: 'replayPrev',
  ArrowDown: 'replayNext',
  KeyR: 'replayRate',
};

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
 * Keys are caught before the workspace sees them, while the mine is on screen,
 * parked or driving (see DRIVE_KEYS).
 */
export class DriveInput {
  /** The mine is on screen: keys may be taken. */
  enabled = false;
  driving = false;
  source: 'keys' | 'pad' | null = null;
  readonly controls: Controls = { throttle: 0, steer: 0, lift: 0, tilt: 0, brake: 0 };
  /**
   * Two pedals (set by the mine in the truck): W the accelerator, S the service brake, and both
   * held is both pedals at once (riding the brake, which the assessed run marks). Else W / S are
   * one lever, forward and back (the dozer's).
   */
  twoPedals = false;
  readonly look: LookControls = { zoom: 0, up: 0, side: 0 };
  private readonly lookKeys = new Set<string>();
  private readonly keys = new Set<string>();
  private readonly events: DriveEvent[] = [];
  private padButtons: boolean[] = [];
  /** Commands injected by a test (dev), in place of keys and pads. */
  override: Partial<Controls> | null = null;
  /**
   * The training menu is open (set by the mine): ↑↓ / W S and the d-pad or left stick choose,
   * Enter / E / T / Space and pad A / B pick, Esc / ⌫ and pad Back close; the machine stands still.
   */
  menuOpen = false;
  /** A walk-around checkpoint awaits its report (set by the mine): 1 = OK, 2 = fault. */
  walkReport = false;
  /** A gamepad answered the last poll. */
  padConnected = false;
  /**
   * A replay plays (set by the mine): Space play / pause, ← → 5 s, ↑ ↓ the previous / next mark,
   * R the speed (pad: A, d-pad ← →, LB / RB, R3). `flying`: the free camera is on, W A S D and
   * Q / E (or the sticks) fly it; `fly` holds those commands, each -1..1.
   */
  replaying = false;
  flying = false;
  readonly fly = { fwd: 0, side: 0, rise: 0, turn: 0 };
  /** The left stick was pushed up / down past the menu's notch at the last poll. */
  private stickNav = 0;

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

  /** Is this key (KeyboardEvent.code) held down for the mine right now? */
  held(code: string): boolean {
    return this.keys.has(code) || this.lookKeys.has(code);
  }

  /** Shift was held with the last X (clear the grade instead of setting it). */
  shiftHeld = false;

  /** The horn is held (Space, or L3 on a pad). */
  get horn(): boolean {
    return this.keys.has('Space') || this.padHorn;
  }
  private padHorn = false;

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

  /** The controls last driven with (kept once parked: the keys a hint names). */
  lastSource: 'keys' | 'pad' | null = null;

  stop(): void {
    if (!this.driving) return;
    this.driving = false;
    this.lastSource = this.source;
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
    // ⇧R recenters the view (the workspace's R); plain R is the ripper.
    if (c === 'KeyR' && e.shiftKey) return;
    if (this.menuOpen) {
      const ev: DriveEvent | null =
        c === 'ArrowUp' || c === 'KeyW'
          ? 'menuUp'
          : c === 'ArrowDown' || c === 'KeyS'
            ? 'menuDown'
            : c === 'Enter' || c === 'NumpadEnter' || c === 'KeyE' || c === 'Space' || (c === 'KeyT' && !e.shiftKey)
              ? 'menuPick'
              : c === 'Escape' || c === 'Backspace'
                ? 'menuClose'
                : null;
      if (ev) {
        if (!e.repeat || ev === 'menuUp' || ev === 'menuDown') this.events.push(ev);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }
    if (this.replaying && !e.shiftKey) {
      const ev = REPLAY_EVENT[c];
      if (ev || (this.flying && FLY_KEYS.has(c))) {
        if (ev && (!e.repeat || ev === 'replayBack' || ev === 'replayFwd')) this.events.push(ev);
        if (!ev) this.keys.add(c);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }
    if (this.walkReport && !e.shiftKey && (c === 'Digit1' || c === 'Numpad1' || c === 'Digit2' || c === 'Numpad2')) {
      if (!e.repeat) this.events.push(c.endsWith('1') ? 'walkOk' : 'walkFault');
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (LOOK_KEYS.has(c)) {
      if (c === 'KeyU') {
        if (!e.repeat) this.events.push('view');
      } else if (c === 'KeyY') {
        if (!e.repeat) this.events.push(e.shiftKey ? 'camera' : 'seeThrough');
      } else if (c === 'KeyG') {
        if (!e.repeat) this.events.push(e.shiftKey ? 'replay' : 'assess');
      } else if (c === 'KeyO') {
        if (!e.repeat) this.events.push('guidance');
      } else if (c === 'KeyP') {
        if (!e.repeat) this.events.push(e.shiftKey ? 'site' : 'instructor');
      } else if (c === 'KeyM') {
        if (!e.repeat) this.events.push(e.shiftKey ? 'digger' : 'machine');
      } else this.lookKeys.add(c === 'KeyZ' && e.shiftKey ? 'ZoomIn' : c);
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!DRIVE_KEYS.has(c)) return;
    if ((c === 'Enter' || c === 'NumpadEnter') && e.shiftKey) {
      // ⇧Enter: the key off (parked first).
      if (!e.repeat) {
        this.stop();
        this.events.push('engineOff');
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!this.driving) {
      // Esc parked: the workspace's (closes the control center).
      if (c === 'Escape') return;
      if (c === 'Enter' || c === 'NumpadEnter') this.start('keys');
      else if (!e.repeat) this.events.push(this.action(c, e) ?? 'parked');
      if (c === 'Space') this.keys.add(c); // the horn sounds while held
    } else {
      if (!e.repeat) {
        if (c === 'Enter' || c === 'NumpadEnter' || c === 'Escape') this.stop();
        else {
          const ev = this.action(c, e);
          if (ev) this.events.push(ev);
        }
      }
      if (this.driving) this.keys.add(c);
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  /** What a machine key does (the same parked or driving); null for the drive and blade keys. */
  private action(c: string, e: KeyboardEvent): DriveEvent | null {
    switch (c) {
      case 'KeyQ':
        return e.shiftKey ? 'autoIdle' : 'gearDown';
      case 'KeyE':
        return e.shiftKey ? 'workMode' : 'gearUp';
      case 'Backspace':
        return 'reset';
      case 'KeyN':
        // N: the truck's selector to neutral (the dozer has none: its sound); ⇧N: sound, either machine.
        return e.shiftKey ? 'sound' : 'neutral';
      case 'KeyT':
        return e.shiftKey ? 'redrill' : 'drill';
      case 'KeyR':
        return 'ripper';
      case 'KeyF':
        return 'lights';
      case 'Space':
        return 'horn';
      case 'KeyC':
        return 'belt';
      case 'Comma':
        return 'scaleZero';
      case 'Period':
        return 'scaleNext';
      case 'BracketRight':
        return e.shiftKey ? 'gradeSlopeUp' : 'gradeDeeper';
      case 'BracketLeft':
        return e.shiftKey ? 'gradeSlopeDown' : 'gradeShallower';
      case 'Quote':
        return e.shiftKey ? 'gradeTone' : 'gradeKind';
      case 'KeyX':
        this.shiftHeld = e.shiftKey;
        return 'grade';
    }
    return null;
  }

  private onUp = (e: KeyboardEvent): void => {
    if (e.code === 'KeyZ') this.lookKeys.delete('ZoomIn');
    if (this.lookKeys.delete(e.code) || e.code === 'KeyZ') {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (this.keys.delete(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  /** When the pad's Start went down (ms, 0: up), and the key turned off for this hold. */
  private startHeld = 0;
  private startPolls = 0;
  private startOff = false;

  private onBlur = (): void => {
    this.keys.clear();
    this.lookKeys.clear();
  };

  /** Read the keys and the gamepad; once per frame. */
  poll(dt: number): Controls {
    const c = this.controls;
    let throttle = 0;
    let steer = 0;
    let lift = 0;
    let tilt = 0;
    let brake = 0;
    let fromKeys = false;
    if (this.driving && this.source === 'keys') {
      const k = this.keys;
      const w = k.has('KeyW');
      const s = k.has('KeyS');
      if (this.twoPedals) {
        throttle = w ? 1 : s ? -1 : 0;
        brake = w && s ? 1 : 0;
      } else throttle = (w ? 1 : 0) - (s ? 1 : 0);
      steer = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      lift = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
      tilt = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
      fromKeys = true;
    }
    const lk = this.lookKeys;
    let zoom = (lk.has('KeyZ') ? 1 : 0) - (lk.has('ZoomIn') ? 1 : 0);
    let up = (lk.has('KeyI') ? 1 : 0) - (lk.has('KeyK') ? 1 : 0);
    let side = (lk.has('KeyL') ? 1 : 0) - (lk.has('KeyJ') ? 1 : 0);
    const pad = this.enabled ? this.gamepad() : null;
    this.padConnected = !!pad;
    const menu = this.menuOpen;
    if (pad) {
      const [lx, ly, rx, ry] = [dz(pad.axes[0] ?? 0), dz(pad.axes[1] ?? 0), dz(pad.axes[2] ?? 0), dz(pad.axes[3] ?? 0)];
      const moved = lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0;
      if (moved && this.source !== 'pad' && !menu && !this.replaying) this.start('pad');
      const pressed = (i: number) => !!pad.buttons[i]?.pressed && !this.padButtons[i];
      if (menu) {
        // The menu: d-pad or left stick up / down choose, A or B picks, Back closes.
        const nav = ly < -0.6 ? -1 : ly > 0.6 ? 1 : Math.abs(ly) < 0.3 ? 0 : this.stickNav;
        if (pressed(12) || (nav === -1 && this.stickNav !== -1)) this.events.push('menuUp');
        if (pressed(13) || (nav === 1 && this.stickNav !== 1)) this.events.push('menuDown');
        this.stickNav = nav;
        if (pressed(0) || pressed(1)) this.events.push('menuPick');
        if (pressed(8)) this.events.push('menuClose');
      } else if (this.replaying) {
        // The replay: A play / pause, d-pad ← → 5 s, LB / RB the previous / next mark, R3 the speed.
        this.stickNav = 0;
        if (pressed(0)) this.events.push('replayPlay');
        if (pressed(14)) this.events.push('replayBack');
        if (pressed(15)) this.events.push('replayFwd');
        if (pressed(4)) this.events.push('replayPrev');
        if (pressed(5)) this.events.push('replayNext');
        if (pressed(11)) this.events.push('replayRate');
      } else {
        this.stickNav = 0;
        if (pressed(8)) this.events.push('reset');
        // B: the training menu (T).
        if (pressed(1)) this.events.push('drill');
        // A: see through the machine (the 360 view).
        if (pressed(0)) this.events.push('seeThrough');
      }
      // The other buttons do the same parked or driving, as the keys do (only the sticks need the controls).
      if (!this.replaying) {
        if (pressed(4)) this.events.push('gearDown');
        if (pressed(5)) this.events.push('gearUp');
      }
      // Y: climb across to the other machine (M), so a pad alone can reach the truck and its drill.
      if (pressed(3)) this.events.push('machine');
      // Sticks pressed in: L3 the horn, R3 the ripper.
      if (pressed(10)) this.events.push('horn');
      if (pressed(11) && !this.replaying) this.events.push('ripper');
      // Camera: X next view, d-pad up / down / round, triggers zoom out (left) / in (right).
      if (pressed(2)) this.events.push('view');
      const b = (i: number) => (pad.buttons[i]?.pressed ? 1 : 0);
      if (!menu) up += b(12) - b(13);
      if (!this.replaying) side += b(15) - b(14);
      zoom += (pad.buttons[6]?.value ?? 0) - (pad.buttons[7]?.value ?? 0);
      if (pressed(9)) {
        if (this.driving) this.stop();
        else this.start('pad');
      }
      // Start held 1.5 s by the clock (a slow frame's time is cut short) and over a few frames (a tap across two
      // slow frames is not a hold): the key off (parked as it was pressed).
      if (pad.buttons[9]?.pressed) {
        const now = performance.now();
        if (!this.startHeld) {
          this.startHeld = now;
          this.startPolls = 0;
        }
        this.startPolls++;
        if (now - this.startHeld >= 1500 && this.startPolls >= 6 && !this.startOff) {
          this.startOff = true;
          this.stop();
          this.events.push('engineOff');
        }
      } else {
        this.startHeld = 0;
        this.startOff = false;
      }
      this.padHorn = !!pad.buttons[10]?.pressed;
      this.padButtons = pad.buttons.map((b) => b.pressed);
      if (this.source === 'pad') {
        throttle = -ly;
        steer = lx;
        // Like the real stick: push forward to lower the blade.
        lift = ry;
        tilt = rx;
      }
    }
    // The free camera: the keys, and both sticks (left: fly, right: turn and climb).
    const f = this.fly;
    f.fwd = f.side = f.rise = f.turn = 0;
    if (this.flying) {
      const k = this.keys;
      f.fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
      f.side = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      f.rise = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
      if (pad) {
        f.fwd -= dz(pad.axes[1] ?? 0);
        f.side += dz(pad.axes[0] ?? 0);
        f.turn += dz(pad.axes[2] ?? 0);
        f.rise -= dz(pad.axes[3] ?? 0);
      }
      for (const key of ['fwd', 'side', 'rise', 'turn'] as const) f[key] = Math.max(-1, Math.min(1, f[key]));
    }
    if (this.override) {
      const o = this.override;
      throttle = o.throttle ?? 0;
      steer = o.steer ?? 0;
      lift = o.lift ?? 0;
      tilt = o.tilt ?? 0;
      brake = o.brake ?? 0;
      fromKeys = true;
    }
    this.look.zoom = Math.max(-1, Math.min(1, zoom));
    this.look.up = Math.max(-1, Math.min(1, up));
    this.look.side = Math.max(-1, Math.min(1, side));
    if ((!this.driving && !this.override) || menu) throttle = steer = lift = tilt = brake = 0;
    // Keys are on/off: ease them in so the machine doesn't lurch. Sticks pass straight through.
    const ease = (cur: number, to: number, rate: number) => (fromKeys ? cur + Math.max(-rate * dt, Math.min(rate * dt, to - cur)) : to);
    c.throttle = ease(c.throttle, throttle, 2.2);
    c.steer = ease(c.steer, steer, 3);
    c.lift = ease(c.lift, lift, 6);
    c.tilt = ease(c.tilt, tilt, 6);
    // A pedal goes down at once.
    c.brake = brake;
    return c;
  }

  private gamepad(): Gamepad | null {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.axes.length >= 4) return p;
    return null;
  }
}
