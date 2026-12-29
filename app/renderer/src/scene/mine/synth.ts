/**
 * The mine's sound, synthesised sample by sample (no recordings), quiet by design:
 *
 *  - the dozer's diesel built from its cylinders' firings (an uneven idle, the
 *    low throb, exhaust bark, a little injector clatter), with turbo spool,
 *    hydraulic pump whine while the blade moves, drive whine, the starter motor;
 *  - each track's shoes clanking at the rate they pass, the blade scraping and
 *    crackling through soil, a knock when the dozer hits something, the backup
 *    alarm (faint, from the back);
 *  - in the excavator (block E14): each function's own valve (boom low, stick in the middle, bucket higher), the
 *    swing motor's whine rising with its speed and its brake valve hissing as it starts and stops, the travel alarm;
 *  - the nearest haul truck and the excavator, wind outside, the fan in the cab.
 *
 * Each group of sounds is a mono source the scene places: a gain, a pan (-1
 * left .. 1 right) and a low-pass cut-off (the cab's walls, or air over distance).
 *
 * Runs in an AudioWorklet (or a ScriptProcessor where that can't load): no DOM here.
 */

/** Where a source is heard: level, pan (-1..1) and how muffled (low-pass cut-off, Hz). */
export interface Send {
  gain: number;
  pan: number;
  cut: number;
}

export interface SynthParams {
  /** Dozer engine speed (rpm), combustion on (0..1; off while cranking), starter turning (0/1), load (0..1). */
  rpm: number;
  fire: number;
  crank: number;
  load: number;
  /** Hydraulic flow (blade moving, 0..1) and a valve over relief (stick held at an end stop, 0..1). */
  hyd: number;
  relief: number;
  /** The excavator's valves: each function's flow (0..1); the swing motor's speed and how hard it is starting or stopping (0..1). */
  valveBoom: number;
  valveStick: number;
  valveBucket: number;
  swing: number;
  swingPush: number;
  /** Drive (track motors) speed, 0..1; each track's belt speed (m/s). */
  drive: number;
  beltL: number;
  beltR: number;
  /** Blade in the soil, 0..1. Backup alarm on (0/1). */
  scrape: number;
  backup: number;
  /** The horn held (0/1); the cab's warning beeper: 0 off, 1 slow (caution), 2 fast (danger). */
  horn: number;
  beep: number;
  /** The excavator's grade guidance tone (block E7): 0 off, 1 above the target (beeps `gradeRate` a second), 2 on grade (steady), 3 below (fast). */
  gradeTone: number;
  gradeRate: number;
  engine: Send;
  trackL: Send;
  trackR: Send;
  blade: Send;
  rear: Send;
  /** Nearest haul truck (engine speed, load 0..1, road speed m/s) and the excavator. */
  truck: Send & { rpm: number; load: number; speed: number };
  exc: Send & { rpm: number; load: number };
  /** Ambient levels: wind, the cab's fan. Overall level. */
  wind: number;
  fan: number;
  master: number;
}

export function silentParams(): SynthParams {
  const s = (): Send => ({ gain: 0, pan: 0, cut: 1000 });
  return {
    rpm: 0,
    fire: 0,
    crank: 0,
    load: 0,
    hyd: 0,
    relief: 0,
    valveBoom: 0,
    valveStick: 0,
    valveBucket: 0,
    swing: 0,
    swingPush: 0,
    drive: 0,
    beltL: 0,
    beltR: 0,
    scrape: 0,
    backup: 0,
    horn: 0,
    beep: 0,
    gradeTone: 0,
    gradeRate: 0,
    engine: s(),
    trackL: s(),
    trackR: s(),
    blade: s(),
    rear: s(),
    truck: { ...s(), rpm: 0, load: 0, speed: 0 },
    exc: { ...s(), rpm: 0, load: 0 },
    wind: 0,
    fan: 0,
    master: 0,
  };
}

const TAU = Math.PI * 2;
const SINE = new Float32Array(4097);
for (let i = 0; i <= 4096; i++) SINE[i] = Math.sin((i / 4096) * TAU);
/** Sine of a phase in turns (0..1). */
function sin1(p: number): number {
  const x = (p - Math.floor(p)) * 4096;
  const i = x | 0;
  return SINE[i] + (SINE[i + 1] - SINE[i]) * (x - i);
}

/** Small fast random source (xorshift), 0..1. */
class Rng {
  constructor(private s: number) {}
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }
}

/**
 * Two-pole band-pass resonator (a zero at DC, so a train of pulses doesn't
 * build up an offset), rung by an impulse: its peak is about the impulse's size.
 */
class Reso {
  private a1 = 0;
  private a2 = 0;
  private g = 0;
  private x1 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    private readonly sr: number,
    f: number,
    decay: number,
  ) {
    this.set(f, decay);
  }
  set(f: number, decay: number): void {
    const r = Math.exp(-1 / (decay * this.sr));
    const w = (TAU * f) / this.sr;
    this.a1 = 2 * r * Math.cos(w);
    this.a2 = -r * r;
    // sin(w) normalises the ring; the zero at DC takes 2 sin(w/2) at resonance back off.
    this.g = Math.cos(w / 2);
  }
  tick(x: number): number {
    const y = this.a1 * this.y1 + this.a2 * this.y2 + (x - this.x1) * this.g;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** One-pole low-pass (a = 1 - exp(-2 pi f / sr)). */
const lpA = (f: number, sr: number) => 1 - Math.exp((-TAU * f) / sr);

/** A diesel: firing pulses ring the block, the exhaust and the intake. */
class Engine {
  private phase = 0;
  private k = 0;
  private readonly cyl: number[] = [];
  private readonly thump: Reso;
  private readonly body: Reso;
  private readonly bark: Reso;
  private env = 0;
  private clat = 0;
  private hp = 0;
  private hpx = 0;
  private roar = 0;
  private roar2 = 0;
  private readonly envK: number;
  private readonly clatK: number;
  private readonly roarA: number;
  constructor(
    private readonly sr: number,
    private readonly cyls: number,
    f: [number, number, number],
    private readonly rnd: Rng,
    /** How much the injectors tick (a diesel at idle). */
    private readonly clatter: number,
  ) {
    for (let i = 0; i < cyls; i++) this.cyl.push(1 + (rnd.next() - 0.5) * 0.22);
    this.thump = new Reso(sr, f[0], 0.028);
    this.body = new Reso(sr, f[1], 0.014);
    this.bark = new Reso(sr, f[2], 0.006);
    this.envK = Math.exp(-1 / (0.009 * sr));
    this.clatK = Math.exp(-1 / (0.0022 * sr));
    this.roarA = lpA(180, sr);
  }
  /** One sample at `rpm`, combustion `fire` (0..1), load 0..1. */
  tick(rpm: number, fire: number, load: number): number {
    this.phase += ((rpm / 60) * (this.cyls / 2)) / this.sr;
    let x = 0;
    if (this.phase >= 1) {
      // A firing (or, cranking, just a compression).
      this.phase -= 1;
      this.k = (this.k + 1) % this.cyls;
      const c = this.cyl[this.k];
      const a = (0.28 + fire * (0.55 + 0.8 * load)) * c * (0.93 + 0.14 * this.rnd.next());
      x = a;
      this.env = a;
      this.clat = fire * this.clatter * (1 - 0.55 * load) * c;
    }
    const n = this.rnd.next() * 2 - 1;
    this.env *= this.envK;
    this.clat *= this.clatK;
    const e = x + this.env * n * 0.05;
    let y = this.thump.tick(e) + 0.55 * this.body.tick(e) + 0.32 * this.bark.tick(e * fire + this.env * n * 0.25 * fire);
    // Injector and combustion tick: high-passed noise, a hint of it.
    this.hp = 0.92 * (this.hp + n - this.hpx);
    this.hpx = n;
    y += this.hp * this.clat * 0.22;
    // Intake and exhaust roar: low noise, swelling with the firings and the load.
    this.roar += this.roarA * (n - this.roar);
    this.roar2 += this.roarA * (this.roar - this.roar2);
    y += this.roar2 * 9 * fire * (0.2 + 0.8 * load) * (0.45 + this.env);
    return y;
  }
}

/** A track: a clank as each shoe meets the sprocket and the idler, the pins rattling. */
class Track {
  private phase = 0.3;
  private phase2 = 0.8;
  private readonly metal: Reso[];
  private readonly thud: Reso;
  private hp = 0;
  private hpx = 0;
  private rum = 0;
  private readonly rumA: number;
  constructor(
    private readonly sr: number,
    private readonly rnd: Rng,
    detune: number,
  ) {
    this.metal = [new Reso(sr, 410 * detune, 0.045), new Reso(sr, 960 * detune, 0.02), new Reso(sr, 2350 * detune, 0.007)];
    this.thud = new Reso(sr, 88 * detune, 0.035);
    this.rumA = lpA(110, sr);
  }
  tick(belt: number): number {
    const v = Math.abs(belt);
    const sp = Math.min(1, v / 0.7);
    // Shoes 0.26 m apart: sprocket and idler each meet one in turn.
    const rate = v / 0.26 / this.sr;
    let x = 0;
    let x2 = 0;
    this.phase += rate;
    if (this.phase >= 1) {
      this.phase -= 1 + (this.rnd.next() - 0.5) * 0.3;
      x = (0.55 + 0.45 * this.rnd.next()) * sp;
    }
    this.phase2 += rate;
    if (this.phase2 >= 1) {
      this.phase2 -= 1 + (this.rnd.next() - 0.5) * 0.3;
      x2 = (0.25 + 0.3 * this.rnd.next()) * sp;
    }
    const m = this.metal;
    const hit = x + x2;
    let y = 0.7 * m[0].tick(hit) + 0.45 * m[1].tick(hit) + 0.22 * m[2].tick(x) + 1.1 * this.thud.tick(hit);
    const n = this.rnd.next() * 2 - 1;
    this.hp = 0.85 * (this.hp + n - this.hpx);
    this.hpx = n;
    y += this.hp * sp * 0.035;
    this.rum += this.rumA * (n - this.rum);
    y += this.rum * 3.5 * sp;
    return y;
  }
}

/** The blade through soil: a low grind and gravel crackle, now and then a stone. */
class Scrape {
  private lo = 0;
  private lo2 = 0;
  private hi = 0;
  private readonly loA: number;
  private readonly hiA: number;
  private readonly crack: Reso;
  private readonly crack2: Reso;
  private readonly stone: Reso;
  private crackHit = 0;
  private stoneHit = 0;
  constructor(
    private readonly sr: number,
    private readonly rnd: Rng,
  ) {
    this.loA = lpA(380, sr);
    this.hiA = lpA(55, sr);
    this.crack = new Reso(sr, 1200, 0.003);
    this.crack2 = new Reso(sr, 700, 0.004);
    this.stone = new Reso(sr, 240, 0.07);
  }
  tick(s: number): number {
    const r = this.rnd;
    const n = r.next() * 2 - 1;
    this.lo += this.loA * (n - this.lo);
    this.lo2 += this.loA * (this.lo - this.lo2);
    this.hi += this.hiA * (this.lo2 - this.hi);
    let y = (this.lo2 - this.hi) * 7 * s * (0.75 + 0.25 * Math.sin(this.lo2 * 3));
    if (s > 0.01) {
      if (r.next() < ((25 + 90 * s) / this.sr) * s) {
        const f = 600 + 1500 * r.next();
        this.crack.set(f, 0.002 + 0.003 * r.next());
        this.crackHit = (0.3 + 0.7 * r.next()) * s;
      }
      if (r.next() < (1.2 * s) / this.sr) {
        this.stone.set(180 + 160 * r.next(), 0.05 + 0.05 * r.next());
        this.stoneHit = (0.5 + 0.5 * r.next()) * s;
      }
    }
    y += 0.5 * this.crack.tick(this.crackHit) + 0.3 * this.crack2.tick(this.crackHit * 0.6) + 0.6 * this.stone.tick(this.stoneHit);
    this.crackHit = 0;
    this.stoneHit = 0;
    return y;
  }
}

/** Group output: two one-pole low-passes in a row (no resonance), then level and pan. */
class Bus {
  private z1 = 0;
  private z2 = 0;
  private a = 1;
  gl = 0;
  gr = 0;
  private gain = 0;
  private pan = 0;
  private cut = 1000;
  constructor(private readonly sr: number) {}
  /** Smooth toward the send; once per block. */
  follow(s: Send, k: number): void {
    this.gain += (s.gain - this.gain) * k;
    this.pan += (s.pan - this.pan) * k;
    this.cut += (s.cut - this.cut) * k;
    this.a = lpA(Math.min(this.sr * 0.45, Math.max(40, this.cut)), this.sr);
    const p = ((Math.max(-1, Math.min(1, this.pan)) + 1) * Math.PI) / 4;
    this.gl = Math.cos(p) * this.gain;
    this.gr = Math.sin(p) * this.gain;
  }
  filter(x: number): number {
    this.z1 += this.a * (x - this.z1);
    this.z2 += this.a * (this.z1 - this.z2);
    return this.z2;
  }
}

export class DozerSynth {
  private readonly p = silentParams();
  private readonly s = silentParams();
  private readonly rnd = new Rng(0x2468ace1);
  private readonly engine: Engine;
  private readonly truckEngine: Engine;
  private readonly excEngine: Engine;
  private readonly tracks: [Track, Track];
  private readonly scrape: Scrape;
  private readonly buses: Record<'engine' | 'trackL' | 'trackR' | 'blade' | 'rear' | 'truck' | 'exc', Bus>;
  /** Oscillator phases (turns) and slow states. */
  private ph = new Float64Array(16);
  private boost = 0;
  private gust = 0;
  private windL = 0;
  private windR = 0;
  private windL2 = 0;
  private windR2 = 0;
  private fanL = 0;
  private fanR = 0;
  private tire = 0;
  private hiss = 0;
  private hiss2 = 0;
  private alarmT = 0;
  private beepT = 0;
  private gradeT = 0;
  private gradeOn = 0;
  /** The excavator's valves (boom, stick, bucket) and its swing brake valve: noise rung through each one's band. */
  private readonly valves: Reso[];
  private readonly swingHiss: Reso;
  private readonly impact: Reso[];
  private impactHit = 0;
  private impactNoise = 0;
  private readonly impactK: number;
  private readonly sr: number;
  /** Output DC blockers. */
  private dcL = 0;
  private dcR = 0;
  private dcxL = 0;
  private dcxR = 0;

  constructor(sampleRate: number) {
    const sr = sampleRate;
    this.sr = sr;
    const r = this.rnd;
    this.engine = new Engine(sr, 6, [62, 145, 290], r, 1);
    this.truckEngine = new Engine(sr, 16, [44, 105, 220], r, 0.5);
    this.excEngine = new Engine(sr, 12, [50, 125, 260], r, 0.6);
    this.tracks = [new Track(sr, r, 1), new Track(sr, r, 1.04)];
    this.scrape = new Scrape(sr, r);
    this.buses = { engine: new Bus(sr), trackL: new Bus(sr), trackR: new Bus(sr), blade: new Bus(sr), rear: new Bus(sr), truck: new Bus(sr), exc: new Bus(sr) };
    this.impact = [new Reso(sr, 44, 0.2), new Reso(sr, 215, 0.35), new Reso(sr, 575, 0.2), new Reso(sr, 1340, 0.08)];
    this.impactK = Math.exp(-1 / (0.03 * sr));
    this.valves = [new Reso(sr, 640, 0.002), new Reso(sr, 1120, 0.002), new Reso(sr, 1880, 0.002)];
    this.swingHiss = new Reso(sr, 1650, 0.004);
  }

  set(p: SynthParams): void {
    Object.assign(this.p, p);
  }

  /** A knock: the dozer hit something (0..1.5). */
  hit(k: number): void {
    this.impactHit += Math.min(1.5, k);
  }

  /** Fill `n` frames of both channels. Call in blocks of about 128. */
  render(L: Float32Array, R: Float32Array, n: number): void {
    const sr = this.sr;
    const p = this.p;
    const s = this.s;
    // Smooth the parameters once a block (~50 ms).
    const k = 1 - Math.exp(-n / (0.05 * sr));
    const kf = 1 - Math.exp(-n / (0.12 * sr));
    for (const key of ['rpm', 'fire', 'load', 'hyd', 'relief', 'valveBoom', 'valveStick', 'valveBucket', 'swing', 'swingPush', 'drive', 'beltL', 'beltR', 'scrape', 'wind', 'fan', 'master'] as const) {
      s[key] += (p[key] - s[key]) * (key === 'rpm' || key === 'beltL' || key === 'beltR' ? kf : k);
    }
    s.crank = p.crank;
    s.backup = p.backup;
    s.beep = p.beep;
    s.gradeTone = p.gradeTone;
    s.gradeRate = p.gradeRate;
    // The horn sounds at once and stops at once (with a few ms of ramp, no click).
    s.horn += (p.horn - s.horn) * (1 - Math.exp(-n / (0.008 * sr)));
    s.truck.rpm += (p.truck.rpm - s.truck.rpm) * kf;
    s.truck.load += (p.truck.load - s.truck.load) * k;
    s.truck.speed += (p.truck.speed - s.truck.speed) * k;
    s.exc.rpm += (p.exc.rpm - s.exc.rpm) * kf;
    s.exc.load += (p.exc.load - s.exc.load) * k;
    const b = this.buses;
    b.engine.follow(p.engine, k);
    b.trackL.follow(p.trackL, k);
    b.trackR.follow(p.trackR, k);
    b.blade.follow(p.blade, k);
    b.rear.follow(p.rear, k);
    b.truck.follow(p.truck, k);
    b.exc.follow(p.exc, k);
    // Turbo: spools up with revs under load, slower to run down.
    const power = Math.max(0, Math.min(1, (s.rpm - 850) / 1050));
    const bT = power * (0.35 + 0.65 * s.load) * s.fire;
    this.boost += (bT - this.boost) * (1 - Math.exp(-n / ((bT > this.boost ? 0.7 : 1.6) * sr)));

    const rpm = s.rpm;
    const fire = s.fire;
    const load = s.load;
    const boost = this.boost;
    const hyd = s.hyd;
    const relief = s.relief;
    const drive = s.drive;
    const scrape = s.scrape;
    const crank = s.crank;
    const ph = this.ph;
    const dt = 1 / sr;
    const turboF = 2100 + 4200 * boost;
    const pumpF = (rpm / 60) * 9;
    const driveF = 380 + 820 * drive;
    const tr = s.truck;
    const ex = s.exc;
    const windA = lpA(420, sr);
    const fanA = lpA(1600, sr);
    const tireA = lpA(260, sr);
    const hissA = lpA(2600, sr);
    const vB = s.valveBoom;
    const vS = s.valveStick;
    const vK = s.valveBucket;
    const sw = s.swing;
    const swp = s.swingPush;
    const digOn = vB + vS + vK + sw + swp > 0.002;
    // The swing motor: nine pistons, about 2000 rpm at full swing; its reduction gears a little under it.
    const swingF = 70 + 230 * sw;
    const master = s.master;
    const alarmOn = s.backup > 0.5;
    const horn = s.horn;
    const beep = s.beep;
    const r = this.rnd;
    for (let i = 0; i < n; i++) {
      // ---- the dozer's engine bay: engine, turbo, pump, drive, starter
      let e = rpm > 20 ? this.engine.tick(rpm, fire, load) * 0.5 : 0;
      const nz = r.next() * 2 - 1;
      this.hiss += hissA * (nz - this.hiss);
      this.hiss2 += hissA * (this.hiss - this.hiss2);
      ph[0] += turboF * dt;
      e += (sin1(ph[0]) * 0.6 + sin1(ph[0] * 1.5) * 0.25) * 0.012 * boost * boost + (nz - this.hiss2) * 0.02 * boost;
      ph[1] += pumpF * dt;
      e += (sin1(ph[1]) * 0.5 + sin1(ph[1] * 2) * 0.35 + sin1(ph[1] * 3) * 0.15) * (0.012 * hyd + 0.003 * fire) + (nz - this.hiss2) * 0.012 * hyd;
      if (relief > 0.01) {
        ph[2] += 1270 * dt;
        e += (sin1(ph[2]) * 0.4 + (nz - this.hiss2) * 0.6) * 0.03 * relief;
      }
      if (digOn) {
        // RMS about 0.005 at full flow each (the resonators ring noise to about 2.9 RMS).
        e += (this.valves[0].tick(nz) * vB + this.valves[1].tick(nz) * vS + this.valves[2].tick(nz) * vK) * 0.0017;
        ph[14] += swingF * dt;
        ph[15] += swingF * 0.37 * dt;
        e += (sin1(ph[14]) * 0.6 + sin1(ph[14] * 2) * 0.25 + sin1(ph[15]) * 0.35) * 0.008 * sw * (0.5 + 0.5 * fire);
        e += this.swingHiss.tick(nz) * 0.0015 * swp;
      }
      ph[3] += driveF * dt;
      e += (sin1(ph[3] + 0.02 * sin1(ph[3] * 0.013)) * 0.7 + sin1(ph[3] * 2.3) * 0.3) * 0.009 * drive;
      if (crank) {
        // Starter: a geared whine, dragged down at each compression.
        ph[4] += (150 + 20 * sin1(ph[5])) * dt;
        ph[5] += ((rpm / 60) * 3) * dt;
        e += (sin1(ph[4]) * 0.5 + sin1(ph[4] * 2) * 0.3 + nz * 0.15) * 0.05 * (0.75 + 0.25 * sin1(ph[5]));
      }
      if (horn > 0.001) {
        // Air horn: two reedy tones a third apart, rich in harmonics, with a little flutter.
        ph[9] += 415 * (1 + 0.004 * sin1(ph[11])) * dt;
        ph[10] += 523 * dt;
        ph[11] += 6.5 * dt;
        const saw = (x: number) => 2 * (x - Math.floor(x + 0.5));
        e += (saw(ph[9]) * 0.55 + saw(ph[10]) * 0.45 + nz * 0.05) * 0.16 * horn;
      }
      e = b.engine.filter(e);

      // ---- tracks, blade, the alarm at the back
      const tl = b.trackL.filter(this.tracks[0].tick(s.beltL) * 0.35);
      const trR = b.trackR.filter(this.tracks[1].tick(s.beltR) * 0.35);
      const bl = b.blade.filter(scrape > 0.002 ? this.scrape.tick(scrape) * 0.4 : 0);
      let al = 0;
      if (alarmOn || this.alarmT > 0) {
        this.alarmT = (this.alarmT + dt) % 1;
        const on = this.alarmT < 0.5 ? Math.min(1, this.alarmT / 0.01, (0.5 - this.alarmT) / 0.01) : 0;
        if (!alarmOn && this.alarmT > 0.5) this.alarmT = 0;
        ph[6] += 1150 * dt;
        al = (sin1(ph[6]) + sin1(ph[6] * 3) * 0.25) * on * 0.06;
      }
      al = b.rear.filter(al);

      // ---- other machines
      let t = 0;
      if (b.truck.gl + b.truck.gr > 1e-4 && tr.rpm > 20) {
        t = this.truckEngine.tick(tr.rpm, 1, tr.load) * 0.5;
        this.tire += tireA * (nz - this.tire);
        t += this.tire * Math.min(1, tr.speed / 8) * 2.2;
      }
      t = b.truck.filter(t);
      let x = 0;
      if (b.exc.gl + b.exc.gr > 1e-4 && ex.rpm > 20) x = this.excEngine.tick(ex.rpm, 1, ex.load) * 0.5;
      x = b.exc.filter(x);

      // ---- the knock
      let im = 0;
      if (this.impactHit > 0 || this.impactNoise > 1e-4) {
        const h = this.impactHit;
        this.impactHit = 0;
        if (h > 0) this.impactNoise = h;
        this.impactNoise *= this.impactK;
        const q = this.impact;
        im = (1.2 * q[0].tick(h) + 0.5 * q[1].tick(h) + 0.3 * q[2].tick(h) + 0.15 * q[3].tick(h) + nz * this.impactNoise * 0.25) * 0.5;
      }

      // ---- ambience: wind (stereo, in gusts), the cab fan
      ph[7] += 0.07 * dt;
      ph[8] += 0.173 * dt;
      this.gust = 0.6 + 0.25 * sin1(ph[7]) + 0.15 * sin1(ph[8]);
      const nL = r.next() * 2 - 1;
      const nR = r.next() * 2 - 1;
      this.windL += windA * (nL - this.windL);
      this.windR += windA * (nR - this.windR);
      this.windL2 += windA * (this.windL - this.windL2);
      this.windR2 += windA * (this.windR - this.windR2);
      const wg = s.wind * this.gust * 3;
      this.fanL += fanA * (nR - this.fanL);
      this.fanR += fanA * (nL - this.fanR);
      const fg = s.fan * 0.5;

      // ---- the cab's warning beeper, right in front of the operator
      let bp = 0;
      if (beep > 0) {
        this.beepT = (this.beepT + dt * (beep > 1.5 ? 4 : 1.6)) % 1;
        const on = this.beepT < 0.45 ? Math.min(1, this.beepT / 0.005, (0.45 - this.beepT) / 0.005) : 0;
        ph[12] += 2400 * dt;
        bp = sin1(ph[12]) * on * 0.035;
      } else this.beepT = 0;
      // ---- the grade guidance's tone (block E7): beeps above, faster as it nears, steady on grade, fast below
      let gt = 0;
      const tone = s.gradeTone;
      if (tone > 0) {
        let want = 1;
        if (tone !== 2) {
          this.gradeT = (this.gradeT + dt * (tone === 3 ? 8 : s.gradeRate)) % 1;
          want = this.gradeT < 0.4 ? 1 : 0;
        }
        // A few ms of ramp each way: no clicks.
        this.gradeOn += (want - this.gradeOn) * Math.min(1, dt / 0.004);
        ph[13] += (tone === 3 ? 1560 : 1040) * dt;
        gt = sin1(ph[13]) * this.gradeOn * (tone === 2 ? 0.012 : 0.02);
      } else {
        this.gradeT = 0;
        this.gradeOn = 0;
      }

      let l = bp + gt + e * b.engine.gl + tl * b.trackL.gl + trR * b.trackR.gl + bl * b.blade.gl + al * b.rear.gl + t * b.truck.gl + x * b.exc.gl + im * b.engine.gl + this.windL2 * wg + this.fanL * fg;
      let rr = bp + gt + e * b.engine.gr + tl * b.trackL.gr + trR * b.trackR.gr + bl * b.blade.gr + al * b.rear.gr + t * b.truck.gr + x * b.exc.gr + im * b.engine.gr + this.windR2 * wg + this.fanR * fg;
      // Block any offset (below ~15 Hz), then a gentle limiter: nothing ever spikes.
      this.dcL = l - this.dcxL + 0.998 * this.dcL;
      this.dcxL = l;
      this.dcR = rr - this.dcxR + 0.998 * this.dcR;
      this.dcxR = rr;
      l = this.dcL * master;
      rr = this.dcR * master;
      L[i] = l / (1 + Math.abs(l));
      R[i] = rr / (1 + Math.abs(rr));
    }
  }
}
