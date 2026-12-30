import type { MineQuality } from '../mine/host';

/**
 * How much the holo room draws. A step down is meant not to be noticed: what goes first is what one
 * sees least (how often shadows are drawn, how thick the grass outside stands), then the smoothing of
 * edges, then how finely the mine's picture is drawn. perf/AutoResolution.ts takes the steps when frames
 * come too slowly, before it draws everything coarser; a phone-class GPU (scene/mine/host.ts: lite, the
 * neckband's) starts from the fourth.
 */
export interface Detail {
  /** Samples a pixel for the edges, in the room and in the mine. */
  samples: number;
  /** The mine's picture, of the room's size. */
  mine: number;
  /** The mine's sun: its shadow map (texels a side), and how many frames each lasts. */
  shadowMap: number;
  shadowEvery: number;
  /** Things in the mine narrower than this aren't drawn; its ground's columns are doubled up to this (pixels). */
  least: number;
  column: number;
  /** How much of the grass on the terrace stands. */
  grass: number;
  /** How many of the computer's screens light the hall. */
  screens: number;
  /** The glow is taken from a half (1) or a quarter (2) of the picture's size. */
  glow: number;
}

export const DETAILS: readonly Detail[] = [
  { samples: 4, mine: 1, shadowMap: 2048, shadowEvery: 1, least: 2, column: 9, grass: 1, screens: 4, glow: 1 },
  { samples: 4, mine: 1, shadowMap: 2048, shadowEvery: 2, least: 3, column: 9, grass: 0.6, screens: 2, glow: 1 },
  { samples: 2, mine: 0.85, shadowMap: 1024, shadowEvery: 3, least: 4, column: 12, grass: 0.4, screens: 1, glow: 2 },
  { samples: 2, mine: 0.7, shadowMap: 1024, shadowEvery: 4, least: 5, column: 14, grass: 0.25, screens: 0, glow: 2 },
  { samples: 0, mine: 0.6, shadowMap: 512, shadowEvery: 6, least: 6, column: 20, grass: 0.12, screens: 0, glow: 2 },
];

/** Where a full and a phone-class GPU begin, and how far down each may go. */
export const RANGE: Record<MineQuality, readonly [first: number, last: number]> = { full: [0, 3], lite: [3, 4] };
