/**
 * A cab on rubber mounts (viscous isolators), as on a dozer or an articulated truck: it rocks
 * against the frame when the machine speeds up, brakes or changes direction, and gives a
 * little and comes back when the frame is jolted (a rock under a track, a berm). Two damped
 * springs, pitch about the mounts under the floor and heave: what the seated eye feels.
 *
 * Kept small and quick, so it reads as the cab and not as the world swaying: a few tenths of a
 * degree for a hard shuttle, a centimetre or so for a knock, settled in about half a second.
 * The view takes it as the seated eye moving (back and forth, up and down: the cab on its
 * mounts and the operator on the seat), never as a turn: the head's own turn comes from the
 * glasses, and turning the world against it is what makes people sick.
 * Driven only by the frame's own motion (pure: the tests run it on made-up speeds).
 */
export interface MountSpec {
  /** Natural frequencies (Hz): rocking fore and aft, and up and down (stiffer). */
  pitchHz: number;
  heaveHz: number;
  /** Damping (fraction of critical). */
  damping: number;
  /** Pitch per fore-aft acceleration (rad per m/s^2): how soft the mounts are that way. */
  pitchPerAccel: number;
  /** Caps (rad, m). */
  maxPitch: number;
  maxHeave: number;
}

/** A dozer's cab: stiff-ish mounts, slow machine, sharp shuttles. */
export const DOZER_MOUNT: MountSpec = { pitchHz: 2.4, heaveHz: 5, damping: 0.32, pitchPerAccel: 0.0055, maxPitch: 0.016, maxHeave: 0.022 };
/** An articulated truck's cab: softer, on a sprung front axle; less shuttle, more road. */
export const TRUCK_MOUNT: MountSpec = { pitchHz: 1.8, heaveHz: 3.6, damping: 0.28, pitchPerAccel: 0.0045, maxPitch: 0.02, maxHeave: 0.03 };

export class CabMount {
  /** Rocked back (+, top towards the rear: speeding up) or forward (-, braking), rad. */
  pitch = 0;
  /** Up (+) or down (-) on the mounts, m. */
  heave = 0;
  private pitchV = 0;
  private heaveV = 0;
  private lastV = NaN;
  private lastY = NaN;
  private lastVy = 0;
  /** The fore-aft acceleration felt (m/s^2, smoothed a little). */
  accel = 0;

  constructor(readonly spec: MountSpec) {}

  /** The seated eye moved by the rocking (m, + towards the rear), `eyeUp` above the mounts. */
  surge(eyeUp: number): number {
    return this.pitch * eyeUp;
  }

  /** Snap to rest (a teleport, a machine switch, a replay): no lurch from the jump. */
  reset(): void {
    this.pitch = this.heave = this.pitchV = this.heaveV = this.accel = this.lastVy = 0;
    this.lastV = this.lastY = NaN;
  }

  /** One step: `v` the frame's speed along its heading (m/s, + forward), `y` its height (m). */
  update(dt: number, v: number, y: number): void {
    if (dt <= 0) return;
    const h = Math.min(dt, 1 / 30);
    const a = Number.isNaN(this.lastV) ? 0 : (v - this.lastV) / dt;
    // Jolts are the frame's vertical acceleration; a step in height (a teleport) is not one.
    const jump = Number.isNaN(this.lastY) || Math.abs(y - this.lastY) > 0.5;
    const vy = jump ? 0 : (y - this.lastY) / dt;
    const ay = jump ? 0 : (vy - this.lastVy) / dt;
    this.lastV = v;
    this.lastY = y;
    this.lastVy = vy;
    this.accel += (Math.max(-8, Math.min(8, a)) - this.accel) * Math.min(1, dt * 20);
    const s = this.spec;
    const steps = Math.max(1, Math.ceil(dt / h));
    const ddt = dt / steps;
    for (let i = 0; i < steps; i++) {
      // Pitch: the spring pulls it to the lean the acceleration asks for.
      const wp = 2 * Math.PI * s.pitchHz;
      const target = Math.max(-s.maxPitch, Math.min(s.maxPitch, this.accel * s.pitchPerAccel));
      this.pitchV += (wp * wp * (target - this.pitch) - 2 * s.damping * wp * this.pitchV) * ddt;
      this.pitch = Math.max(-s.maxPitch, Math.min(s.maxPitch, this.pitch + this.pitchV * ddt));
      // Heave: the frame's jolt pushes the cab the other way, the mounts bring it back.
      const wh = 2 * Math.PI * s.heaveHz;
      const jolt = Math.max(-25, Math.min(25, ay));
      this.heaveV += (-wh * wh * this.heave - 2 * s.damping * wh * this.heaveV - jolt) * ddt;
      this.heave = Math.max(-s.maxHeave, Math.min(s.maxHeave, this.heave + this.heaveV * ddt));
    }
  }
}
