/**
 * Audio thread: the mine's synth (see synth.ts), fed its parameters from the page.
 * Loaded with audioWorklet.addModule (Vite bundles it as its own file).
 */
import { DozerSynth, type SynthParams } from './synth';

// The worklet scope's globals (not in the DOM typings).
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class MineSynthProcessor extends AudioWorkletProcessor {
  private readonly synth = new DozerSynth(sampleRate);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<{ p?: SynthParams; hit?: number }>) => {
      if (e.data.p) this.synth.set(e.data.p);
      if (e.data.hit) this.synth.hit(e.data.hit);
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const o = outputs[0];
    const L = o[0];
    this.synth.render(L, o[1] ?? L, L.length);
    return true;
  }
}

registerProcessor('mine-synth', MineSynthProcessor);
