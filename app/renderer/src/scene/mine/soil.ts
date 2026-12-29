import { Color } from 'three';

/**
 * What the ground is made of, and how each kind behaves under the dozer.
 *
 * Every ground corner knows two materials: what it is made of in place (its
 * bank material: what the blade has to cut) and what lies loose on top of it
 * (what the blade pushes). Each material sets:
 *
 *  - bite: how readily the cutting edge goes into it (1 = ordinary earth; rock
 *    hardly at all until it is ripped);
 *  - swell: loose volume from one cubic metre cut in place;
 *  - repose: the steepest slope it stands at, loose;
 *  - stand: the steepest a face cut into it in place stands for a while (block E6): steeper, it falls in
 *    within seconds; between that and its loose angle of repose, it ravels down over a minute or so;
 *  - crit: a cohesive soil's critical height (block E10): a cut no taller than this stands near vertical
 *    for a good while (its cohesion holds it: about 2c/γ with the tension cracks a cut opens at its top);
 *    taller, or with spoil heaped by its edge, it falls in as above. Sands and broken rock have none;
 *  - shrink: its volume compacted (rolled, tracked over) from one cubic metre in place (block E6);
 *  - density: weight of a loose cubic metre (t), against what the dozer can push;
 *  - traction: grip of the tracks on it (1 = ordinary earth);
 *  - drag: top speed lost to the tracks sinking and rolling in it;
 *  - sink: how far the tracks settle into it (m).
 *
 * Ordinary earth (SOIL) is the reference: everything at 1, as the dozer
 * behaved before materials came in.
 */
export interface SoilType {
  readonly id: number;
  readonly name: string;
  readonly short: string;
  readonly bite: number;
  readonly swell: number;
  readonly repose: number;
  readonly stand: number;
  readonly crit: number;
  readonly shrink: number;
  readonly density: number;
  readonly traction: number;
  readonly drag: number;
  readonly sink: number;
  /** Colour when pushed loose. */
  readonly loose: Color;
  /** Tint of the ground in place, and how strongly it replaces the terrain's own colour (0 = not at all). */
  readonly bank: Color;
  readonly tint: number;
  /** A line for the operator: what to expect. */
  readonly note: string;
}

export const SOIL = 0;
export const SAND = 1;
export const CLAY = 2;
export const GRAVEL = 3;
export const COMPACTED = 4;
export const ROCK = 5;
export const RIPPED = 6;

const t = (
  id: number,
  name: string,
  short: string,
  p: { bite: number; swell: number; repose: number; stand: number; crit: number; shrink: number; density: number; traction: number; drag: number; sink: number },
  loose: string,
  bank: string,
  tint: number,
  note: string,
): SoilType => ({ id, name, short, ...p, loose: new Color(loose), bank: new Color(bank), tint, note });

export const SOILS: readonly SoilType[] = [
  t(SOIL, 'Earth', 'EARTH', { bite: 1, swell: 1.2, repose: 34, stand: 65, crit: 1.8, shrink: 0.9, density: 1.6, traction: 1, drag: 0, sink: 0 }, '#a27b53', '#a6835d', 0, 'ordinary earth: cuts and pushes easily'),
  t(SAND, 'Sand', 'SAND', { bite: 1.3, swell: 1.1, repose: 30, stand: 38, crit: 0, shrink: 0.95, density: 1.55, traction: 0.8, drag: 0.22, sink: 0.06 }, '#d2b27a', '#cdb07e', 0.75, 'sand: cuts easily, runs off the blade ends, tracks sink and slip'),
  t(CLAY, 'Wet clay', 'CLAY', { bite: 0.6, swell: 1.3, repose: 41, stand: 80, crit: 2.5, shrink: 0.9, density: 1.78, traction: 0.62, drag: 0.15, sink: 0.05 }, '#7a5643', '#80604c', 0.7, 'wet clay: heavy and sticky, stands steep, tracks slip: push smaller loads in 1st'),
  t(GRAVEL, 'Shot rock', 'SHOT ROCK', { bite: 0.8, swell: 1.05, repose: 37, stand: 50, crit: 0, shrink: 1.0, density: 1.85, traction: 1.05, drag: 0.04, sink: 0 }, '#8d847a', '#8f877d', 0.7, 'blasted rock: heavy, good grip, the blade judders'),
  t(COMPACTED, 'Road base', 'ROAD BASE', { bite: 0.35, swell: 1.3, repose: 36, stand: 75, crit: 1.5, shrink: 1.0, density: 1.75, traction: 1.1, drag: 0, sink: 0 }, '#b39a7a', '#b59874', 0, 'road base: the edge skates on it; rip it or cut thin'),
  t(ROCK, 'Rock', 'ROCK', { bite: 0.02, swell: 1.5, repose: 38, stand: 90, crit: 0, shrink: 1.3, density: 1.9, traction: 1, drag: 0, sink: 0 }, '#7d746a', '#6f665d', 0.75, 'solid rock: the blade cannot cut it; rip it first (R)'),
  t(RIPPED, 'Ripped rock', 'RIPPED', { bite: 0.8, swell: 1.5, repose: 38, stand: 55, crit: 0, shrink: 1.3, density: 1.9, traction: 1, drag: 0.03, sink: 0 }, '#7d746a', '#5f574f', 0.8, 'ripped rock: broken up, the blade can take it now'),
];

/** Push capacity on this ground with this load, against ordinary earth: grip of the tracks over the load's weight. */
export function pushFactor(under: SoilType, loadDensity: number): number {
  return under.traction * (SOILS[SOIL].density / loadDensity);
}

/** Largest height step between neighbouring corners (spaced `cell` apart) that loose material of each kind holds. */
export function reposeSteps(cell: number): Float32Array {
  return Float32Array.from(SOILS, (s) => Math.tan((s.repose * Math.PI) / 180) * cell);
}

/** Largest height step between neighbouring corners that a face cut into each kind in place holds for a while. */
export function standSteps(cell: number): Float32Array {
  return Float32Array.from(SOILS, (s) => (s.stand >= 89 ? Infinity : Math.tan((s.stand * Math.PI) / 180) * cell));
}

/** What a material is once it is loose (cut or dumped): rock comes away broken. */
export function looseOf(id: number): number {
  return id === ROCK ? RIPPED : id;
}

/** What ripping leaves of each material (rock and road base break up; the rest stays). */
export function ripped(id: number): number {
  return id === ROCK || id === COMPACTED ? RIPPED : id;
}
