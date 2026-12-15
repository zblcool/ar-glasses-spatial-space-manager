/**
 * The dozer's engine and tracks, synthesised (no recordings): a diesel's
 * firing note and its rumble through a low-pass that opens with the revs,
 * turbo hiss, and the clatter of track shoes at the rate they pass.
 *
 * The browser only starts audio after a key or click, so this is started
 * when the driver takes the controls.
 */
export class EngineSound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fire!: OscillatorNode;
  private rumble!: OscillatorNode;
  private filter!: BiquadFilterNode;
  private hiss!: GainNode;
  private hissFilter!: BiquadFilterNode;
  private clank!: GainNode;
  private clankLfo!: OscillatorNode;
  private clankDepth!: GainNode;
  muted = false;
  private on = false;

  /** Create (or wake) the audio graph. Call from a key or click handler. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // Engine: sawtooth at the firing rate and a square an octave down, low-passed.
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 0.9;
    this.filter.connect(this.master);
    this.fire = ctx.createOscillator();
    this.fire.type = 'sawtooth';
    this.rumble = ctx.createOscillator();
    this.rumble.type = 'square';
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.45;
    this.fire.connect(this.filter);
    this.rumble.connect(rumbleGain).connect(this.filter);

    // Noise for the turbo and the tracks.
    const noise = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noise.buffer = buf;
    noise.loop = true;
    this.hissFilter = ctx.createBiquadFilter();
    this.hissFilter.type = 'bandpass';
    this.hissFilter.Q.value = 1.2;
    this.hiss = ctx.createGain();
    this.hiss.gain.value = 0;
    noise.connect(this.hissFilter).connect(this.hiss).connect(this.master);

    // Track clatter: noise through a bright band, gated by a square wave at the shoe rate.
    const clankBand = ctx.createBiquadFilter();
    clankBand.type = 'bandpass';
    clankBand.frequency.value = 1800;
    clankBand.Q.value = 0.8;
    this.clank = ctx.createGain();
    this.clank.gain.value = 0;
    this.clankLfo = ctx.createOscillator();
    this.clankLfo.type = 'square';
    this.clankDepth = ctx.createGain();
    this.clankDepth.gain.value = 0;
    this.clankLfo.connect(this.clankDepth).connect(this.clank.gain);
    noise.connect(clankBand).connect(this.clank).connect(this.master);

    for (const o of [this.fire, this.rumble, this.clankLfo]) o.start();
    noise.start();
  }

  /** Follow the machine: engine speed, load 0..1, track speed (m/s). `on`: the mine is showing. */
  update(rpm: number, load: number, track: number, on: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on !== this.on) {
      this.on = on;
      if (on) void ctx.resume();
      else void ctx.suspend();
    }
    if (!on) return;
    const t = ctx.currentTime;
    const f = (rpm / 60) * 3; // six cylinders, four-stroke: three firings a turn
    this.fire.frequency.setTargetAtTime(f, t, 0.08);
    this.rumble.frequency.setTargetAtTime(f / 2, t, 0.08);
    const power = Math.max(0, Math.min(1, (rpm - 750) / 1150));
    this.filter.frequency.setTargetAtTime(160 + power * 520 + load * 260, t, 0.1);
    this.hissFilter.frequency.setTargetAtTime(900 + power * 1400, t, 0.2);
    this.hiss.gain.setTargetAtTime(0.012 + power * 0.05, t, 0.2);
    const shoes = Math.abs(track) / 0.26;
    const clank = Math.min(1, Math.abs(track) / 1.5) * 0.06;
    this.clankLfo.frequency.setTargetAtTime(Math.max(0.5, shoes), t, 0.05);
    this.clank.gain.setTargetAtTime(clank, t, 0.1);
    this.clankDepth.gain.setTargetAtTime(clank, t, 0.1);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.11 + power * 0.07 + load * 0.03, t, 0.15);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
