/** One line of the training menu. */
export interface MenuItem {
  id: string;
  label: string;
  /** What it is, in a line. */
  sub: string;
  /** Shown at the right: 'Now' for what is running, a score, ''. */
  value?: string;
  /** Why it can't be picked here (it still shows, dimmed, and says so when picked). */
  disabled?: string;
}

/** What the training menu's panel draws this frame. */
export interface MenuView {
  items: MenuItem[];
  sel: number;
  /** Name the gamepad's buttons rather than the keys. */
  pad: boolean;
  machine: 'dozer' | 'truck' | 'excavator';
  /** The trainee in the seat and the next stage of the course ('' : free practice). */
  who?: string;
}

/**
 * The training menu (T, gamepad B): every drill, the assessed run and the guided tour in one list,
 * so nothing has to be found by cycling. It opens on what comes next (the next dozer drill, or the
 * haul drill in the truck), so T twice starts it.
 */
export class TrainingMenu {
  open = false;
  sel = 0;
  items: MenuItem[] = [];

  show(items: MenuItem[], sel: number): void {
    this.items = items;
    this.sel = Math.max(0, Math.min(items.length - 1, sel));
    this.open = true;
  }

  close(): void {
    this.open = false;
  }

  /** Up (-1) or down (+1), round the ends. */
  move(d: number): void {
    const n = this.items.length;
    if (n) this.sel = (this.sel + d + n) % n;
  }

  get current(): MenuItem | null {
    return this.items[this.sel] ?? null;
  }
}
