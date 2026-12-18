/**
 * Speed zones in the built-in pit (km/h): what the limit is where a machine is.
 *
 * Inside a zone its limit holds for both machines. Outside them the articulated
 * truck keeps to the haul-road limit, and to a lower one loaded down a ramp; the
 * dozer has none (it is slower than any road limit). On an imported site survey
 * there are no zones, only the road limit.
 *
 * Plain data and arithmetic (no three.js, no Electron): the haul drill, the
 * assessed run and the cab displays all ask here, so they always agree.
 */

export interface SpeedZone {
  name: string;
  x: number;
  z: number;
  /** Radius (m). */
  r: number;
  limit: number;
}

/** Outside the zones: the truck on the haul roads and benches; loaded, going down a ramp. */
export const ROAD_LIMIT = 30;
export const RAMP_LOADED_LIMIT = 20;
/** Grade (rise over run, along the way it is going) past which "down a ramp" counts. */
export const RAMP_GRADE = 0.05;

/** The zones, smallest limit first (where two overlap, the lower holds). */
export const ZONES: readonly SpeedZone[] = [
  // The training yards, on the dozer's bench either side of the start.
  { name: 'training yard', x: 61, z: -8.75, r: 24, limit: 8 },
  { name: 'training yard', x: -61, z: -8.75, r: 24, limit: 8 },
  // The pit floor: the wheel loader at the muck pile, and the dump bays (the haul drill's).
  { name: 'loading area', x: -46.4, z: -172, r: 25, limit: 10 },
  { name: 'dump', x: 46, z: -186, r: 32, limit: 10 },
];

export interface Limit {
  /** km/h; Infinity where there is none. */
  limit: number;
  /** The zone's name, 'haul road', 'loaded down a ramp', or '' (no limit). */
  zone: string;
}

/**
 * The limit for a machine at (x, z). `site`: on an imported survey (no zones);
 * `loadedDown`: the truck is loaded and going down a grade steeper than RAMP_GRADE.
 */
export function speedLimit(machine: 'dozer' | 'truck', x: number, z: number, site = false, loadedDown = false, out: Limit = { limit: Infinity, zone: '' }): Limit {
  out.limit = Infinity;
  out.zone = '';
  if (!site) {
    for (const s of ZONES) {
      if (s.limit < out.limit && Math.hypot(x - s.x, z - s.z) < s.r) {
        out.limit = s.limit;
        out.zone = s.name;
      }
    }
  }
  if (machine === 'truck') {
    const road = loadedDown ? RAMP_LOADED_LIMIT : ROAD_LIMIT;
    if (road < out.limit) {
      out.limit = road;
      out.zone = loadedDown ? 'loaded down a ramp' : 'haul road';
    }
  }
  return out;
}
