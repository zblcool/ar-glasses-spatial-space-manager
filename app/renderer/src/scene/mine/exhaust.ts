/**
 * Turbo lag at the stack. A diesel's fuel follows the governor at once: floored, or loaded down, it
 * injects what the load asks for, and while it revs up it injects all it can. The air does not: the
 * turbo spools from the exhaust's own energy, about 0.7 s up and longer to run down (the same lag the
 * engine sound's whistle has, synth.ts). Until the boost catches up the mixture is rich and the stack
 * puffs black; the boost-compensated fuel limit lets a little more fuel through than the air can
 * burn clean, not much. Once spooled it clears to the thin grey of a working engine, and easing off
 * never smokes.
 *
 * Pure, one per machine: `update` takes the load the engine is under (0..1, as the stack's power) and
 * its speed, and gives the soot (0..1) the exhaust puffs carry.
 */

export const TURBO = {
  /** Spool time constants (s): up as the exhaust energy rises, down as it falls. */
  up: 0.7,
  down: 1.6,
  /** Fuel ahead of the boost that still burns clean (the limiter's margin), and to full black. */
  margin: 0.12,
  span: 0.45,
  /** Revving up at this rate (rpm/s) is full fuel. */
  revFull: 1200,
  /** How quickly the puff follows the mixture (s). */
  puff: 0.15,
};

export class Turbo {
  /** Boost, as the fuel it can burn clean (0..1). */
  boost = 0;
  /** What the engine is injecting (0..1). */
  fuel = 0;
  /** Black in the exhaust (0..1). */
  soot = 0;
  private rpm = -1;

  update(dt: number, load: number, rpm: number): number {
    if (dt <= 0) return this.soot;
    const rev = this.rpm < 0 ? 0 : Math.max(0, (rpm - this.rpm) / dt) / TURBO.revFull;
    this.rpm = rpm;
    this.fuel = clamp(Math.max(load, rev), 0, 1);
    this.boost += (this.fuel - this.boost) * (1 - Math.exp(-dt / (this.fuel > this.boost ? TURBO.up : TURBO.down)));
    const rich = clamp((this.fuel - this.boost - TURBO.margin) / TURBO.span, 0, 1);
    this.soot += (rich - this.soot) * (1 - Math.exp(-dt / TURBO.puff));
    return this.soot;
  }

  /** Engine stopped: no boost, nothing in the pipe. */
  reset(): void {
    this.boost = this.fuel = this.soot = 0;
    this.rpm = -1;
  }
}

function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}
