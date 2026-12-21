import { mineHost } from './host';

/** What the guided tour watches, each frame. */
export interface TourCtx {
  t: number;
  driving: boolean;
  running: boolean;
  machine: 'dozer' | 'truck' | 'excavator';
  /** The driven machine's position (m). */
  x: number;
  z: number;
  /** The dozer's blade height (m). */
  lift: number;
  gear: string;
  menuOpen: boolean;
  /** A dozer drill or the haul drill is on. */
  training: boolean;
}

interface Step {
  keys: string;
  pad: string;
  /** Done when this holds (s: what the step has seen since it began). */
  done: (c: TourCtx, s: StepSeen) => boolean;
}

interface StepSeen {
  t0: number;
  x0: number;
  z0: number;
  gear0: string;
  lowered: boolean;
  opened: boolean;
}

const STEPS: Step[] = [
  {
    keys: 'Welcome to the Dozer Cab. Turn your head to look round the cab and the pit',
    pad: 'Welcome to the Dozer Cab. Turn your head to look round the cab and the pit',
    done: (c, s) => c.t - s.t0 > 6,
  },
  {
    keys: 'Take the controls: Enter. The first time, the engine starts',
    pad: 'Take the controls: Start (or just move a stick). The first time, the engine starts',
    done: (c) => c.driving && c.running,
  },
  {
    keys: 'Drive: hold W to go, S to back up, A / D to steer',
    pad: 'Drive: left stick up to go, down to back up, sideways to steer',
    done: (c, s) => Math.hypot(c.x - s.x0, c.z - s.z0) > 6,
  },
  {
    keys: 'The blade: hold ↓ to lower it to the ground, then ↑ to raise it',
    pad: 'The blade: right stick forward lowers it to the ground, back raises it',
    done: (c, s) => {
      if (c.lift < 0.03) s.lowered = true;
      return s.lowered && c.lift > 0.3;
    },
  },
  {
    keys: 'Gears: E up, Q down. Push heavy soil in 1st',
    pad: 'Gears: RB up, LB down. Push heavy soil in 1st',
    done: (c, s) => c.gear !== s.gear0,
  },
  {
    keys: 'Park: Esc. The engine keeps idling',
    pad: 'Park: Start. The engine keeps idling',
    done: (c) => !c.driving,
  },
  {
    keys: 'Training: T opens the training menu',
    pad: 'Training: B opens the training menu',
    done: (c) => c.menuOpen,
  },
  {
    keys: 'Choose with ↑ ↓, start with Enter (or T again). Esc closes it',
    pad: 'Choose with the d-pad, start with A (or B again). Back closes it',
    done: (c, s) => {
      if (c.menuOpen) s.opened = true;
      return s.opened && !c.menuOpen;
    },
  },
  {
    keys: 'The truck: stop, then M climbs across to the articulated truck (M again: back)',
    pad: 'The truck: stop, then Y climbs across to the articulated truck (Y again: back)',
    done: (c) => c.machine === 'truck',
  },
  {
    keys: "That's the tour. T: training menu · H: every key · G: an assessed run",
    pad: "That's the tour. B: training menu · Y: machine · Start: drive · H on the keyboard: every key",
    done: (c, s) => c.t - s.t0 > 10,
  },
];

const STORE = 'vow.mine.tour';

/**
 * The guided tour: the first time in the mine, a card ahead walks through taking the controls,
 * driving, the blade, the gears, parking, the training menu and the truck. Each step moves on when
 * it sees it done. The training menu can start it again or end it; once ended it is remembered.
 */
export class Tour {
  active = false;
  step = 0;
  private seen: StepSeen = { t0: 0, x0: 0, z0: 0, gear0: '', lowered: false, opened: false };

  /** Not yet done or skipped on this computer. */
  static get firstTime(): boolean {
    return mineHost.store.get(STORE) !== 'done';
  }

  start(c: TourCtx): void {
    this.active = true;
    this.step = 0;
    this.begin(c);
  }

  /** End it (done or skipped); remembered. */
  stop(): void {
    this.active = false;
    mineHost.store.set(STORE, 'done');
  }

  /** Per frame; true when it moved on (or ended). */
  update(c: TourCtx): boolean {
    if (!this.active) return false;
    if (!STEPS[this.step].done(c, this.seen)) return false;
    this.step++;
    if (this.step >= STEPS.length) this.stop();
    else this.begin(c);
    return true;
  }

  /** The card's text now. */
  text(pad: boolean): string {
    const s = STEPS[this.step];
    return s ? (pad ? s.pad : s.keys) : '';
  }

  get count(): number {
    return STEPS.length;
  }

  private begin(c: TourCtx): void {
    this.seen = { t0: c.t, x0: c.x, z0: c.z, gear0: c.gear, lowered: false, opened: false };
  }
}
