/**
 * Reference sizes for the machines, from public specification sheets of real
 * machines of the same class, so the models can be checked against them (the
 * models stay generic: no make, no badge). Each figure says where it is from.
 *
 * Kept free of three.js and the DOM, so the checks run anywhere.
 */

export interface RefFigure {
  /** What is measured, in plain words. */
  label: string;
  /** The reference value (m). */
  ref: number;
  /** How close the model has to be (fraction of ref) to count as matched. */
  tol: number;
  /** Where the figure comes from. */
  source: string;
}

/**
 * A large crawler dozer, about 70 t with a semi-U blade: figures from the
 * published dimensions of machines in that class (dealer spec sheets of a
 * 70 t-class dozer with an SU blade). Heights include the grousers, as the
 * sheets do (measured from a hard surface).
 */
export const DOZER_REF = {
  cabTop: { label: 'height to the top of the cab (ROPS)', ref: 4.406, tol: 0.03, source: 'spec sheet: Height – ROPS/canopy 4406 mm (incl. grousers)' },
  stackTop: { label: 'height to the top of the exhaust stack', ref: 4.356, tol: 0.03, source: 'spec sheet: Height (top of stack) 4356 mm (incl. grousers)' },
  gauge: { label: 'track gauge', ref: 2.55, tol: 0.02, source: 'spec sheet: Track gauge 2550 mm' },
  shoe: { label: 'track shoe width', ref: 0.61, tol: 0.2, source: 'spec sheet: standard shoe 610 mm (wider shoes are an option)' },
  trackOnGround: { label: 'length of track on ground', ref: 3.88, tol: 0.03, source: 'spec sheet: Length – track on ground 3880 mm' },
  groundClearance: { label: 'ground clearance', ref: 0.725, tol: 0.05, source: 'spec sheet: Ground clearance 725 mm (incl. grousers)' },
  bladeWidth: { label: 'blade width over the end bits (SU)', ref: 4.94, tol: 0.02, source: 'spec sheet: SU blade width over end bits 4940 mm' },
  bladeHeight: { label: 'blade height (SU)', ref: 2.12, tol: 0.03, source: 'dealer spec sheets: SU blade height 2120 mm' },
  lengthWithBlade: { label: 'overall length with the SU blade, no ripper', ref: 7.416, tol: 0.03, source: 'spec sheet: Length with SU blade 7416 mm' },
  bladeAhead: { label: 'cutting edge ahead of the front of the tracks', ref: 7.416 - 5.324, tol: 0.15, source: 'spec sheet: length with SU blade 7416 mm less basic tractor 5324 mm' },
  shoePitch: { label: 'track pitch (shoe to shoe)', ref: 0.26, tol: 0.03, source: 'spec sheet: Pitch 260 mm' },
  grouserHeight: { label: 'grouser height', ref: 0.093, tol: 0.1, source: 'spec sheet: Grouser height 93 mm (extreme-service shoe)' },
} satisfies Record<string, RefFigure>;

export type DozerDims = { [K in keyof typeof DOZER_REF]: number };

/** A counted part: how many the reference machine has (each side). */
export interface RefCount {
  label: string;
  ref: number;
  source: string;
}

/** The dozer's undercarriage, counted, from the same spec sheet as `DOZER_REF`. */
export const DOZER_PART_REF = {
  shoesPerSide: { label: 'track shoes each side', ref: 44, source: 'spec sheet: Shoes/side 44' },
  trackRollersPerSide: { label: 'track rollers each side', ref: 8, source: 'spec sheet: Track rollers/side 8' },
  carrierRollersPerSide: { label: 'carrier rollers each side', ref: 1, source: 'spec sheet: Carrier rollers 1 per side (optional)' },
} satisfies Record<string, RefCount>;

export type DozerParts = { [K in keyof typeof DOZER_PART_REF]: number };

/** Counted parts against the reference: each has to be exactly as many. */
export function compareParts<T extends Record<string, RefCount>>(ref: T, model: { [K in keyof T]: number }): Array<{ key: string; label: string; model: number; ref: number; ok: boolean }> {
  return Object.entries(ref).map(([key, f]) => ({ key, label: f.label, model: model[key as keyof T], ref: f.ref, ok: model[key as keyof T] === f.ref }));
}

/**
 * A 40 t-class articulated dump truck (a 6x6 with the cab over the front axle):
 * figures from one machine's published technical specifications (a 41 t-class
 * truck, sheet AEXQ3096-03, all "approximate"), and for the width and the eye
 * from others in the class. Lengths are between axle centres or to the ends.
 */
export const TRUCK_REF = {
  transportHeight: { label: 'height to the top of the cab (transport position)', ref: 3.762, tol: 0.03, source: 'spec sheet AEXQ3096-03: Height transport position 3762 mm (others in the class: 3599, 3735 mm)' },
  overallLength: { label: 'overall length', ref: 11.432, tol: 0.03, source: 'spec sheet AEXQ3096-03: Overall length 11 432 mm' },
  frontOverhang: { label: 'front axle centre to the front of the machine', ref: 3.418, tol: 0.06, source: 'spec sheet AEXQ3096-03: Front axle center to machine front 3418 mm' },
  axleToMid: { label: 'front axle to the bogie\'s front (mid) axle', ref: 4.59, tol: 0.04, source: 'spec sheet AEXQ3096-03: Mid axle to front axle centers 4590 mm' },
  bogieSpacing: { label: 'bogie: mid axle to rear axle', ref: 1.966, tol: 0.05, source: 'spec sheet AEXQ3096-03: Mid axle to rear axle center 1966 mm' },
  groundClearance: { label: 'ground clearance', ref: 0.59, tol: 0.06, source: 'spec sheet AEXQ3096-03: Ground clearance 590 mm' },
  track: { label: 'track (tyre centres, 29.5R25)', ref: 2.687, tol: 0.03, source: 'dealer sheet of the same truck: track width 2687 mm (another 41 t truck: 2680 mm)' },
  width: { label: 'width over the body', ref: 3.45, tol: 0.04, source: 'two 40 t-class trucks: overall width 3403 and 3450 mm' },
  loadOverHeight: { label: 'load-over height (top of the body sides)', ref: 3.178, tol: 0.05, source: 'dealer sheet of the same truck: load-over height 3178 mm' },
  eyeToFront: { label: 'seated eye to the front of the machine', ref: 3.418, tol: 0.08, source: 'the operator sits centrally above the front axle (maker\'s description of a 39 t truck), so about the front overhang' },
  turningRadius: { label: 'turning radius (outside of the front tyre, full lock)', ref: 8.636, tol: 0.03, source: 'maker\'s product page: SAE turning radius 340 in (8636 mm), 29.5R25 tyres' },
} satisfies Record<string, RefFigure>;

export type TruckDims = { [K in keyof typeof TRUCK_REF]: number };

/** A figure the class spans, rather than one value: the model has to fall within it. */
export interface RefRange {
  label: string;
  lo: number;
  hi: number;
  unit: string;
  source: string;
}

/** The truck's body, against the 40 t class. (How fast it rises is R5's, with the other working speeds.) */
export const TRUCK_RANGE_REF = {
  dumpAngle: { label: 'body tipping angle', lo: 66, hi: 72, unit: '°', source: 'published specs of 38–41 t trucks: dump angle 66°, 70°, 72°' },
} satisfies Record<string, RefRange>;

export type TruckRanges = { [K in keyof typeof TRUCK_RANGE_REF]: number };

/**
 * Working speeds against the class (R5), in seconds. Spec sheets give the times under their
 * makers' own test conditions, which differ a little, so these are spans, not single figures.
 */
export const TRUCK_WORK_REF = {
  raiseTime: { label: 'body raise time (loaded)', lo: 10, hi: 12.5, unit: 's', source: 'spec sheets of four 39–41 t articulated trucks: 10, 12, 12 and 12.5 s' },
  lowerTime: { label: 'body lower time', lo: 7, hi: 12, unit: 's', source: 'the same sheets: 7, 8, 10 and 12 s' },
} satisfies Record<string, RefRange>;

/** The wheel loader that loads the truck (a 20–30 t machine): its hydraulic cycle. */
export const LOADER_WORK_REF = {
  raiseTime: { label: 'loader raise time (bucket on the ground to full height)', lo: 6.5, hi: 9.1, unit: 's', source: 'hydraulic cycle times on the spec sheets of three loaders of the class: 6.5, 6.6 and 9.1 s' },
  dumpTime: { label: 'loader dump time (bucket rolled back to fully tipped)', lo: 1.3, hi: 1.7, unit: 's', source: 'the same sheets: 1.3, 1.5 and 1.7 s' },
  lowerTime: { label: 'loader lower time (empty, floating down)', lo: 1.8, hi: 4.8, unit: 's', source: 'the same sheets: 1.8, 4.6 and 4.8 s' },
} satisfies Record<string, RefRange>;

/**
 * The loader (about 30 t, 5.5–6.5 m3 rock bucket, 26.5R25 tyres: the class that loads 40 t articulated
 * trucks in three or four passes). Spans of five or six machines' spec sheets; the arms are the
 * class's high-lift arrangement, the one fitted for loading trucks of this height (the bucket must clear
 * the body's 3.18 m sides).
 */
export const LOADER_REF = {
  wheelbase: { label: 'wheelbase', lo: 3.4, hi: 3.8, unit: 'm', source: 'spec sheets of five loaders of the class: 3.40, 3.45, 3.55, 3.57 and 3.80 m' },
  tread: { label: 'tread (tyre centres)', lo: 2.2, hi: 2.45, unit: 'm', source: 'two loaders of the class: 2.23 and 2.44 m' },
  widthOverTyres: { label: 'width over the tyres', lo: 2.85, hi: 3.1, unit: 'm', source: 'two loaders of the class: 2.89 and 3.02 m' },
  cabTop: { label: 'height to the top of the cab', lo: 3.45, hi: 3.85, unit: 'm', source: 'five loaders of the class: 3.48, 3.50, 3.57, 3.59 and 3.83 m' },
  bucketWidth: { label: 'bucket width', lo: 3.1, hi: 3.5, unit: 'm', source: 'a loader of the class: 3.17 m (rock buckets of the class span about 3.2–3.4 m)' },
  lengthBucketDown: { label: 'overall length, bucket on the ground', lo: 8.6, hi: 9.4, unit: 'm', source: 'four loaders of the class: 8.60, 8.97, 9.02 and 9.35 m' },
  hingePinMax: { label: 'hinge pin height at full lift (high lift)', lo: 4.7, hi: 4.85, unit: 'm', source: 'high-lift arms on two loaders of the class: 4.760 and 4.775 m (their standard arms: 4.22–4.59 m)' },
  dumpClearance: { label: 'dump clearance at full lift, 45° tipped (high lift)', lo: 3.35, hi: 3.6, unit: 'm', source: 'high-lift arms on two loaders of the class: 3.493 and 3.508 m (standard arms: 3.00–3.29 m)' },
} satisfies Record<string, RefRange>;

export type LoaderDims = { [K in keyof typeof LOADER_REF]: number };

/**
 * The rigid haul trucks in the background (the 180–230 t class on 40.00R57 tyres, the class the pit's
 * tyres put them in). Spans of the spec sheets of four or five trucks of the class; the figures vary
 * with the body and the tyres fitted.
 */
export const HAUL_REF = {
  wheelbase: { label: 'wheelbase', lo: 5.9, hi: 6.4, unit: 'm', source: 'four trucks of the class: 5.905, 6.119, 6.35 and 6.40 m' },
  frontTread: { label: 'front tread (tyre centres)', lo: 5.45, hi: 5.85, unit: 'm', source: 'a truck of the class: 5.61 m; another\'s width over the front tyres 6.86 m, less a tyre: about 5.8 m' },
  rearTread: { label: 'rear tread (centres of the dual pairs)', lo: 4.8, hi: 5.1, unit: 'm', source: 'a truck of the class: 4.96 m' },
  length: { label: 'overall length', lo: 12.8, hi: 14.4, unit: 'm', source: 'four trucks of the class: 12.86, 13.51, 13.90 and 14.40 m' },
  width: { label: 'overall width', lo: 7.3, hi: 8.1, unit: 'm', source: 'four trucks of the class: 7.32, 7.52–7.61 (over the tyres), 7.68 and 8.00 m' },
  canopy: { label: 'height to the top of the canopy', lo: 6.45, hi: 7.4, unit: 'm', source: 'four trucks of the class: 6.49, 6.88, 7.07, 7.17 and 7.38 m (bodies differ)' },
  cabTop: { label: 'height to the top of the cab (ROPS)', lo: 5.6, hi: 5.9, unit: 'm', source: 'a truck of the class: 5.746 m' },
  loadingHeight: { label: 'loading height, empty (body side over the rear axle)', lo: 5.85, hi: 6.3, unit: 'm', source: 'four sheets of the class: 5.87, 6.18, 6.19 and 6.28 m' },
} satisfies Record<string, RefRange>;

/**
 * The excavator at the pad (a 250 t class hydraulic backhoe with its mining boom and stick, the class
 * that loads 180–230 t trucks). Spans of the spec sheets of two or three machines of the class; the
 * working range is for an 8.6 m boom and a 4.0 m stick, and moves with the boom and stick fitted.
 */
export const EXC_REF = {
  trackLength: { label: 'crawler length overall', lo: 7.5, hi: 8.2, unit: 'm', source: 'a machine of the class: 7.914 m (6.00 m of it on the ground)' },
  width: { label: 'width over the crawlers', lo: 5.8, hi: 6.5, unit: 'm', source: 'a machine of the class: 6.00 m' },
  gauge: { label: 'track gauge (shoe centres)', lo: 4.8, hi: 5.3, unit: 'm', source: 'a machine of the class: about 5.0 m' },
  tailSwing: { label: 'tail swing radius (rear of the counterweight)', lo: 6.1, hi: 6.7, unit: 'm', source: 'two machines of the class: 6.29 and 6.52 m' },
  cabTop: { label: 'height to the top of the cab', lo: 7.3, hi: 8.0, unit: 'm', source: 'a machine of the class: 7.48 m (with its falling-object guard), 7.92 m on another sheet' },
  reach: { label: 'maximum digging reach', lo: 15.6, hi: 17.0, unit: 'm', source: 'two sheets of the class, 8.6 m boom and 4.0 m stick: 16.2 and 16.34 m' },
  digHeight: { label: 'maximum digging height', lo: 13.3, hi: 14.6, unit: 'm', source: 'two sheets of the class: 13.73 and 14.1 m' },
  digDepth: { label: 'maximum digging depth', lo: 7.5, hi: 8.6, unit: 'm', source: 'two sheets of the class: 7.9 and 8.19 m' },
  dumpHeight: { label: 'maximum dumping height', lo: 8.3, hi: 10.2, unit: 'm', source: 'three sheets of the class: 8.37, 9.0 and 10.1 m' },
  bucket: { label: 'bucket capacity (heaped)', lo: 15.0, hi: 17.0, unit: 'm3', source: 'two machines of the class: 15.7 and 16.5 m3' },
} satisfies Record<string, RefRange>;

export type ExcDims = { [K in keyof typeof EXC_REF]: number };

/**
 * The 30 t class hydraulic excavator you drive (excavator30.ts): spans for 28–32 t machines with a
 * boom of about 6 m and a stick of about 3 m. Where a figure is quoted it is from one machine's spec
 * sheet (a 6.45 m boom: 10.49 m reach and 6.81 m depth with a 2.63 m stick, 7.39 m depth with a
 * 3.23 m stick); the other spans are estimates for the class, to be narrowed with the sheets of the
 * machines the user's site runs.
 */
export const EXC30_REF = {
  trackLength: { label: 'crawler length overall', lo: 4.6, hi: 5.1, unit: 'm', source: 'estimate for the class (about 4.9 m)' },
  width: { label: 'width over 600 mm shoes', lo: 3.0, hi: 3.4, unit: 'm', source: 'estimate for the class (about 3.2 m)' },
  gauge: { label: 'track gauge (shoe centres)', lo: 2.5, hi: 2.7, unit: 'm', source: 'estimate for the class (about 2.6 m)' },
  tailSwing: { label: 'tail swing radius', lo: 2.85, hi: 3.25, unit: 'm', source: 'estimate for the class (about 3.0 m)' },
  cabTop: { label: 'height to the top of the cab', lo: 2.95, hi: 3.25, unit: 'm', source: 'estimate for the class (about 3.1 m)' },
  clearance: { label: 'counterweight clearance', lo: 1.0, hi: 1.25, unit: 'm', source: 'estimate for the class (about 1.1 m)' },
  boom: { label: 'boom length (pin to pin)', lo: 5.85, hi: 6.5, unit: 'm', source: 'one sheet: 6.45 m; estimate 5.85–6.5 m for the class' },
  stick: { label: 'stick length (pin to pin)', lo: 2.5, hi: 3.25, unit: 'm', source: 'one sheet: 2.63 and 3.23 m' },
  reach: { label: 'maximum digging reach', lo: 10.2, hi: 11.2, unit: 'm', source: 'one sheet: 10.49 m (2.63 m stick); longer with a 3.1 m stick' },
  digHeight: { label: 'maximum digging height', lo: 9.5, hi: 10.6, unit: 'm', source: 'estimate for the class (about 10 m)' },
  digDepth: { label: 'maximum digging depth', lo: 6.6, hi: 7.5, unit: 'm', source: 'one sheet: 6.81 m (2.63 m stick), 7.39 m (3.23 m stick)' },
  dumpHeight: { label: 'maximum dumping height', lo: 6.5, hi: 7.4, unit: 'm', source: 'estimate for the class (about 7 m)' },
  bucket: { label: 'bucket capacity (heaped)', lo: 1.2, hi: 2.0, unit: 'm3', source: 'estimate for the class (general-purpose buckets about 1.3–1.9 m3)' },
  eye: { label: 'seated eye over the ground', lo: 2.55, hi: 2.85, unit: 'm', source: 'estimate: cab floor about 1.5 m up, eye about 1.2 m above it' },
} satisfies Record<string, RefRange>;

/** Figures within the class's span. */
export function compareRanges<T extends Record<string, RefRange>>(ref: T, model: { [K in keyof T]: number }): Array<{ key: string; label: string; model: number; lo: number; hi: number; unit: string; ok: boolean }> {
  return Object.entries(ref).map(([key, f]) => {
    const m = model[key as keyof T];
    return { key, label: f.label, model: m, lo: f.lo, hi: f.hi, unit: f.unit, ok: m >= f.lo && m <= f.hi };
  });
}

/**
 * The seated operator's eye relative to the seat index point (SIP), as the
 * operator's-field-of-view test of ISO 5006 sets its lamps: 680 mm above it
 * and 20 mm ahead of it (as described in NIOSH's account of the method).
 */
export const EYE_OVER_SIP = { up: 0.68, ahead: 0.02 } as const;
/** The visibility test circle of ISO 5006: 12 m radius round the eye's foot. */
export const VTC_RADIUS = 12;
/** Eyes apart (m): a masking only hides what neither eye can see past. An assumption for our check, not quoted from the standard. */
export const EYE_SPACING = 0.065;

export interface DimCheck {
  key: string;
  label: string;
  model: number;
  ref: number;
  /** model / ref - 1. */
  off: number;
  ok: boolean;
  source: string;
}

/** The model's sizes against the reference, figure by figure. */
export function compareDims<R extends Record<string, RefFigure>>(ref: R, model: { [K in keyof R]: number }): DimCheck[] {
  return Object.entries(ref).map(([key, f]) => {
    const m = model[key as keyof R];
    const off = m / f.ref - 1;
    return { key, label: f.label, model: m, ref: f.ref, off, ok: Math.abs(off) <= f.tol, source: f.source };
  });
}

/** One run of masked bearings round the test circle. */
export interface Masking {
  /** Bearings (deg, 0 = straight ahead, + = to the left) where it starts and ends. */
  from: number;
  to: number;
  /** Its width along the circle (m). */
  width: number;
}

/** Group a list of masked flags (one per bearing step, starting dead ahead and turning left) into maskings. */
export function maskings(masked: boolean[], radius = VTC_RADIUS): Masking[] {
  const n = masked.length;
  const step = 360 / n;
  const out: Masking[] = [];
  if (masked.every(Boolean)) return [{ from: 0, to: 360, width: 2 * Math.PI * radius }];
  // Start at a clear bearing so a masking across dead ahead stays whole.
  const start = masked.findIndex((m) => !m);
  let run = -1;
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n;
    if (masked[i] && run < 0) run = i;
    if (!masked[i] && run >= 0) {
      const len = (i - run + n) % n;
      const from = run * step;
      out.push({ from: wrap(from), to: wrap(from + len * step), width: ((len * step * Math.PI) / 180) * radius });
      run = -1;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** Bearing into (-180, 180]. */
export function wrap(deg: number): number {
  const d = ((((deg + 180) % 360) + 360) % 360) - 180;
  return d === -180 ? 180 : d;
}

/** Sectors of the circle for the summary: name and bearing range (deg, + = left). */
export const SECTORS: Array<{ name: string; from: number; to: number }> = [
  { name: 'front', from: -45, to: 45 },
  { name: 'left', from: 45, to: 135 },
  { name: 'rear', from: 135, to: 225 },
  { name: 'right', from: -135, to: -45 },
];

/** How much of each sector is masked (m along the circle), and the widest single masking in it. */
export function sectorSummary(masked: boolean[], radius = VTC_RADIUS): Array<{ name: string; masked: number; widest: number }> {
  const n = masked.length;
  const step = 360 / n;
  const ms = maskings(masked, radius);
  return SECTORS.map((s) => {
    let count = 0;
    for (let i = 0; i < n; i++) {
      const b = i * step;
      const inside = ((b - s.from + 360) % 360) < s.to - s.from;
      if (inside && masked[i]) count++;
    }
    let widest = 0;
    for (const m of ms) {
      const mid = m.from + ((((m.to - m.from) % 360) + 360) % 360) / 2;
      if (((mid - s.from + 360) % 360) < s.to - s.from) widest = Math.max(widest, m.width);
    }
    return { name: s.name, masked: ((count * step * Math.PI) / 180) * radius, widest };
  });
}
