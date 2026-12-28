/**
 * The 30 t excavator's hydraulic system (block E1): what stands between the sticks and the joints.
 *
 * Two main pumps, driven by the engine, share their oil among the functions the way the class's
 * open-centre (negative-flow) and load-sensing circuits commonly do:
 *   - pump A feeds the boom, the bucket and the right track; pump B the stick, the swing and the left track;
 *   - the boom raising and the stick take the other pump's spare oil too (boom and stick merging), so
 *     either alone is as fast as both pumps make it, and together they slow each other;
 *   - the swing has priority on its pump (it is served before the stick); on the other, the boom and the
 *     bucket share it as a parallel circuit does, the oil going first to the one at the lower pressure;
 *   - a function held against something takes no oil while another moves (the oil goes the easy way);
 *   - each track has a pump of its own (straight travel), the arm getting what the tracks leave.
 * The pumps are held to the engine's power (constant-power control): the higher the working pressure,
 * the less oil, so a hard dig slows everything and pulls the engine down; at the main relief the
 * function stalls. The work mode sets the engine speed and how much of its power the pumps may take.
 * Auto-idle drops the engine after 4 s with every lever in neutral and brings it back as soon as one
 * moves. The safety lock lever (the pilot cut-off) up, nothing moves. The oil warms with the work and
 * cold oil is sluggish.
 *
 * Figures are the class's (30 t excavators' sheets and hydraulic diagrams, commonly): two variable
 * pumps of about 250 L/min each, a main relief of 34.3 MPa (37.3 with power boost; not modelled),
 * about 150 kW net, rated speed 2000 rpm, auto-idle about 1050 rpm.
 *
 * Pure: no three.js, no mine; the Digger asks it each step how fast each joint may go.
 */

export type WorkMode = 'P' | 'S' | 'E';
export type TravelRange = 'lo' | 'hi';
export type HydFn = 'boom' | 'stick' | 'bucket' | 'swing' | 'left' | 'right';
export const HYD_FNS: HydFn[] = ['boom', 'stick', 'bucket', 'swing', 'left', 'right'];

export const HYD = {
  /** Each main pump's most flow at rated speed (L/min). */
  pumpMax: 254,
  /** Engine speeds (rpm): rated, low idle, auto-idle. */
  ratedRpm: 2000,
  lowIdle: 750,
  autoIdleRpm: 1050,
  /** Levers in neutral this long (s) and the engine drops to auto-idle. */
  autoIdleAfter: 4,
  /** Engine net power (kW) and the pumps' overall efficiency. */
  power: 150,
  efficiency: 0.85,
  /** Main relief and the swing's (bar). Standby pressure with the levers in neutral. */
  relief: 343,
  swingRelief: 280,
  standby: 30,
  /**
   * The flow each function takes at full lever (L/min) to go at its full speed (the class's, at rated engine
   * speed): its speed is the share of this it gets. The boom raising and the stick take both pumps.
   */
  full: { boomUp: 508, boomDown: 240, stick: 508, bucket: 254, swing: 200, left: 254, right: 254 },
  /** Travel: the high and low ranges' top speeds (km/h). */
  travel: { hi: 5.5, lo: 3.2 },
  /** Oil temperature (°C): working range, overheat; below `cold` the functions are sluggish (at -10 °C, 60 %). */
  oil: { work: [45, 75] as [number, number], hot: 95, cold: 20, coldest: -10, coldFactor: 0.6 },
  /** Heat: the share of the hydraulic power lost to heat, the cooler's rate (kW per °C over the air), the heat capacity (kJ/°C). */
  heat: { loss: 0.22, cool: 0.55, capacity: 1050 },
};

/** The work modes: engine speed and the share of its power the pumps may take. */
export const MODES: Record<WorkMode, { rpm: number; power: number; label: string }> = {
  P: { rpm: 2000, power: 1, label: 'P · power' },
  S: { rpm: 1850, power: 0.9, label: 'S · standard' },
  E: { rpm: 1650, power: 0.78, label: 'E · economy' },
};

/**
 * A pilot joystick's response: a dead band round neutral, then the spool opens progressively, so half a
 * lever is much less than half speed (fine control near neutral); full lever is full. Keys give 0 or 1.
 */
export function leverCurve(v: number): number {
  const a = Math.abs(v);
  const DEAD = 0.06;
  if (a <= DEAD) return 0;
  const t = Math.min(1, (a - DEAD) / (1 - DEAD));
  return Math.sign(v) * t * (0.35 + 0.65 * t);
}

export interface HydCommand {
  boom: number;
  stick: number;
  bucket: number;
  swing: number;
  left: number;
  right: number;
}

/** What each function's cylinder or motor works against now (bar), from the machine (the Digger sets these). */
export type HydLoads = Record<HydFn, number>;

export class Hydraulics {
  mode: WorkMode = 'P';
  range: TravelRange = 'lo';
  autoIdle = true;
  /** The safety lock lever up: the pilot oil is cut off and no lever does anything. */
  locked = true;
  /** Engine speed (rpm), the governor's target, the load on it (0..1 of its power). */
  rpm = 0;
  rpmTarget = 0;
  load = 0;
  /** At auto-idle now; how long the levers have been in neutral (s). */
  idling = false;
  private still = 0;
  /** Oil temperature (°C) and the air's. */
  oilT = 25;
  ambient = 25;
  /** Each pump's flow (L/min) and pressure (bar) this step, and each function's share of its full speed (0..~1). */
  readonly pump = { a: 0, b: 0, pa: HYD.standby, pb: HYD.standby };
  readonly speed: Record<HydFn, number> = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
  readonly flow: Record<HydFn, number> = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
  /**
   * Functions over their relief: held against something (a joint at the end of its travel, the teeth on rock),
   * the lever still pushing. Kept a moment after the last step that held it, so the card and the sound
   * don't flicker while the arm creeps against what holds it.
   */
  readonly relieving = new Set<HydFn>();
  private readonly reliefT: Record<HydFn, number> = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
  /** Hydraulic power out (kW) and heat into the oil (kW). */
  power = 0;
  heat = 0;

  /** The engine's governed speed now: the mode's, or idle. */
  governed(running: boolean): number {
    if (!running) return 0;
    return this.idling ? HYD.autoIdleRpm : MODES[this.mode].rpm;
  }

  /** Cold oil is thick: the functions' speed factor (1 when warm). */
  get coldFactor(): number {
    const o = HYD.oil;
    if (this.oilT >= o.cold) return 1;
    const t = Math.max(0, (this.oilT - o.coldest) / (o.cold - o.coldest));
    return o.coldFactor + (1 - o.coldFactor) * t;
  }

  get overheated(): boolean {
    return this.oilT >= HYD.oil.hot;
  }

  /**
   * One step. `cmd` the levers (-1..1, after the curve); `loads` each function's working pressure (bar)
   * were it to move; `stalled` the functions held against something (at relief). Sets `speed` (each
   * function's share of its full speed, sign not included) and the engine's load. `rpm` is the engine's
   * actual speed (the Digger's): the pumps turn with it.
   */
  step(dt: number, cmd: HydCommand, loads: HydLoads, stalled: ReadonlySet<HydFn>, running: boolean, rpm: number): void {
    this.rpm = rpm;
    const c: Record<HydFn, number> = this.locked || !running ? { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 } : { ...cmd };
    // Auto-idle: the levers (the pilot pressure switches) still for 4 s.
    const any = HYD_FNS.some((f) => Math.abs(c[f]) > 0.03);
    this.still = any ? 0 : this.still + dt;
    this.idling = this.autoIdle && this.still >= HYD.autoIdleAfter;
    this.rpmTarget = this.governed(running);

    // Demands (L/min) for full speed; the pumps give in proportion to the engine's speed.
    const turn = Math.max(0, rpm) / HYD.ratedRpm;
    const F = HYD.full;
    const want: Record<HydFn, number> = {
      boom: Math.abs(c.boom) * (c.boom >= 0 ? F.boomUp : F.boomDown),
      stick: Math.abs(c.stick) * F.stick,
      bucket: Math.abs(c.bucket) * F.bucket,
      swing: Math.abs(c.swing) * F.swing,
      left: Math.abs(c.left) * F.left,
      right: Math.abs(c.right) * F.right,
    };
    // A function held against something takes no oil while another can move: the oil goes the easy way, to
    // the one that moves. Only when nothing else is asked for does the pump push it up to the relief.
    const moving = HYD_FNS.some((f) => want[f] > 0 && !stalled.has(f));
    const held: HydFn[] = [];
    for (const f of HYD_FNS) {
      if (want[f] > 0 && stalled.has(f)) {
        held.push(f);
        if (moving) want[f] = 0;
      }
    }
    // Constant power: each pump's most flow at the pressure it works against.
    const press = (fns: HydFn[]) => {
      let p = HYD.standby;
      for (const f of fns) if (want[f] > 0) p = Math.max(p, stalled.has(f) ? (f === 'swing' ? HYD.swingRelief : HYD.relief) : Math.min(HYD.relief, loads[f]));
      return p;
    };
    // Each pump works at the highest pressure of what it feeds (the merged function too).
    const pa = press(['boom', 'bucket', 'right', 'stick']);
    const pb = press(c.boom > 0 ? ['stick', 'swing', 'left', 'boom'] : ['stick', 'swing', 'left']);
    const kw = HYD.power * MODES[this.mode].power * HYD.efficiency;
    // Total power control: each pump may take half the power, nearly all of it while the other idles.
    const share = (p: number, other: number) => ((kw * 600) / p) * (other <= HYD.standby + 1 ? 0.95 : 0.5);
    const qMax = HYD.pumpMax * turn;
    const capA = Math.min(qMax, share(pa, pb));
    const capB = Math.min(qMax, share(pb, pa));

    // Pump A: the right track first (its own pump in straight travel), then the boom and the bucket.
    const give: Record<HydFn, number> = { boom: 0, stick: 0, bucket: 0, swing: 0, left: 0, right: 0 };
    const split = (cap: number, fns: HydFn[], limit: Partial<Record<HydFn, number>>): number => {
      let total = 0;
      for (const f of fns) total += Math.min(want[f] - give[f], limit[f] ?? Infinity);
      if (total <= 0) return cap;
      const k = Math.min(1, cap / total);
      for (const f of fns) give[f] += Math.min(want[f] - give[f], limit[f] ?? Infinity) * k;
      return Math.max(0, cap - total * k);
    };
    let restA = split(capA, ['right'], {});
    // The boom and the bucket on a parallel circuit: the oil goes first to the one working at the lower
    // pressure (a bucket curling in the air before a boom lifting a load); near the same, they share it.
    const pBoom = Math.min(HYD.relief, loads.boom);
    const pBucket = Math.min(HYD.relief, loads.bucket);
    if (Math.abs(pBoom - pBucket) < 0.1 * Math.max(pBoom, pBucket)) restA = split(restA, ['boom', 'bucket'], { boom: qMax });
    else {
      const [first, then]: HydFn[] = pBucket < pBoom ? ['bucket', 'boom'] : ['boom', 'bucket'];
      restA = split(restA, [first], { boom: qMax });
      restA = split(restA, [then], { boom: qMax });
    }
    // Pump B: the left track, then the swing (priority), then the stick.
    let restB = split(capB, ['left'], {});
    restB = split(restB, ['swing'], {});
    restB = split(restB, ['stick'], { stick: qMax });
    // Merging: the boom raising takes B's spare, the stick A's.
    if (c.boom > 0) restB = split(restB, ['boom'], {});
    restA = split(restA, ['stick'], {});

    const cold = this.coldFactor;
    this.relieving.clear();
    this.power = 0;
    for (const f of HYD_FNS) {
      this.flow[f] = give[f];
      const full = f === 'boom' ? (c.boom >= 0 ? F.boomUp : F.boomDown) : F[f];
      const isHeld = held.includes(f);
      // Held, it is the machine that stops it (the cylinder bottomed, the teeth on rock): it would move as
      // fast as its pump alone could drive it, the moment what holds it gives.
      const merged = f === 'stick' || (f === 'boom' && c.boom > 0);
      const alone = Math.abs(c[f]) * Math.min(1, (qMax * (merged ? 2 : 1)) / full);
      this.speed[f] = isHeld ? alone * cold : want[f] > 0 ? (give[f] / full) * cold : 0;
      const p = isHeld ? (f === 'swing' ? HYD.swingRelief : HYD.relief) : Math.min(HYD.relief, loads[f]);
      this.power += (p * give[f]) / 600;
      this.reliefT[f] = c[f] === 0 ? 0 : isHeld ? 0.3 : Math.max(0, this.reliefT[f] - dt);
      if (this.reliefT[f] > 0) this.relieving.add(f);
    }
    this.pump.a = capA - restA;
    this.pump.b = capB - restB;
    this.pump.pa = pa;
    this.pump.pb = pb;
    this.load = Math.min(1, this.power / Math.max(1, HYD.power * HYD.efficiency) + (running ? 0.06 : 0));

    // The oil: heated by what the system loses, cooled towards the air.
    this.heat = this.power * HYD.heat.loss + (running ? 1.5 : 0);
    this.oilT += ((this.heat - (this.oilT - this.ambient) * HYD.heat.cool) / HYD.heat.capacity) * dt;
  }
}
