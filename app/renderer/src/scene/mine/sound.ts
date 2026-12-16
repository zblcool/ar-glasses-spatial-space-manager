import { DozerSynth, type SynthParams } from './synth';
import workletUrl from './synth.worklet.ts?worker&url';

/**
 * The mine's sound on the page: the synth (synth.ts) on the audio thread, fed
 * the scene's parameters each frame; quiet, faded in and out with the mine.
 *
 * Browsers hold audio back until the page has had a key press or a click, so
 * the sound starts on the first frame after one.
 */
export class MineSound {
  muted = false;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private port: MessagePort | null = null;
  /** Where the worklet can't load: the same synth on the page's thread. */
  private local: DozerSynth | null = null;
  private starting = false;
  private shown = false;
  private sentAt = 0;
  private suspendTimer = 0;
  private pendingHit = 0;

  private ensure(): void {
    if (this.ctx || this.starting) return;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.starting = true;
    const ctx = new AC();
    this.ctx = ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(ctx.destination);
    this.out = out;
    const fallback = () => {
      const synth = new DozerSynth(ctx.sampleRate);
      this.local = synth;
      const node = ctx.createScriptProcessor(2048, 0, 2);
      node.onaudioprocess = (e) => {
        const b = e.outputBuffer;
        const L = b.getChannelData(0);
        const R = b.getChannelData(1);
        for (let i = 0; i < L.length; i += 128) synth.render(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, L.length - i));
      };
      node.connect(out);
    };
    const load = ctx.audioWorklet ? ctx.audioWorklet.addModule(workletUrl) : Promise.reject(new Error('no AudioWorklet'));
    load
      .then(() => {
        const node = new AudioWorkletNode(ctx, 'mine-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        node.connect(out);
        this.port = node.port;
      })
      .catch((err) => {
        console.warn('[mine] sound worklet failed, using the main thread:', err);
        fallback();
      })
      .finally(() => (this.starting = false));
  }

  /** Follow the scene. `shown`: the mine is on screen. */
  update(p: SynthParams, shown: boolean, now: number): void {
    if (shown) this.ensure();
    const ctx = this.ctx;
    const out = this.out;
    if (!ctx || !out) return;
    if (shown !== this.shown) {
      this.shown = shown;
      window.clearTimeout(this.suspendTimer);
      if (shown) void ctx.resume();
      // Fade out, then let the audio device rest.
      else this.suspendTimer = window.setTimeout(() => void ctx.suspend(), 600);
    }
    out.gain.setTargetAtTime(shown && !this.muted ? 1 : 0, ctx.currentTime, shown ? 0.4 : 0.12);
    if (!shown) return;
    // About 40 updates a second is plenty: the synth smooths between them.
    if (now - this.sentAt < 0.024 && !this.pendingHit) return;
    this.sentAt = now;
    const hit = this.pendingHit;
    this.pendingHit = 0;
    if (this.port) this.port.postMessage(hit ? { p, hit } : { p });
    else if (this.local) {
      this.local.set(p);
      if (hit) this.local.hit(hit);
    }
  }

  /** A knock (0..1.5). */
  hit(k: number): void {
    this.pendingHit += k;
  }

  dispose(): void {
    window.clearTimeout(this.suspendTimer);
    void this.ctx?.close();
    this.ctx = null;
  }
}
