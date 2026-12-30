import type { IconName } from './ui/canvasKit';

/**
 * The app's modes: one world at a time. Entering one leaves the one before (its screens, sounds and
 * keys put away), so they don't get in each other's way.
 *
 * - desktop: your computer's screens round you, over the panorama (or the dark)
 * - curved: one screen wrapped round you by a lake
 * - mine: the Dozer Cab, a mine simulator (dozer, articulated truck, excavator)
 * - room: the Holo Room, a hall with the live mine (or 3D models) on a hologram table
 *
 * Switched from the control center's top row, ⇧1–⇧4 anywhere, or the Mode menu (⌘1–⌘4 on a Mac).
 */
export type AppMode = 'desktop' | 'curved' | 'mine' | 'room';

export interface ModeInfo {
  id: AppMode;
  name: string;
  /** What it is, in a line. */
  line: string;
  icon: IconName;
  /** Its number: ⇧ and it, anywhere (⌘ and it in the Mac's Mode menu). */
  n: 1 | 2 | 3 | 4;
  /** The key that has always toggled it (the desktop has none: leave the others). */
  key: string;
}

export const MODES: readonly ModeInfo[] = [
  { id: 'desktop', name: 'Desktop', line: 'Your screens round you', icon: 'display', n: 1, key: '' },
  { id: 'curved', name: 'Curved Display', line: 'One wide screen by a lake', icon: 'curved', n: 2, key: 'W' },
  { id: 'mine', name: 'Dozer Cab', line: 'Dozer, truck and excavator', icon: 'dozer', n: 3, key: 'B' },
  { id: 'room', name: 'Holo Room', line: 'The mine on a hologram table', icon: 'holo', n: 4, key: 'Y' },
];

export const modeInfo = (m: AppMode): ModeInfo => MODES.find((x) => x.id === m)!;

/** The mode with this number (1–4), if any. */
export const modeByNumber = (n: number): AppMode | null => MODES.find((x) => x.n === n)?.id ?? null;

/** One line for the toasts and the help: "⇧1 Desktop · ⇧2 Curved Display · …". */
export const MODE_KEYS = MODES.map((m) => `⇧${m.n} ${m.name}`).join(' · ');
