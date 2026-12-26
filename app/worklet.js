// The audio thread: runs the engine and reports back. Keeps no rules of its own.
import makeWasm from '/vendor/signalsmith-stretch.mjs';
import { Engine } from '/engine/engine.js';

const REPORT_EVERY = 6; // blocks, about 17 ms

class DjProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.waiting = [];
    this.count = 0;
    this.peaks = [new Float32Array(4), new Float32Array(4)];
    this.tape = null;
    this.port.onmessage = (e) => (this.engine ? this.handle(e.data) : this.waiting.push(e.data));
    Engine.create(sampleRate, makeWasm).then(
      (engine) => {
        this.engine = engine;
        this.waiting.forEach((m) => this.handle(m));
        this.port.postMessage({ type: 'ready' });
      },
      (err) => this.port.postMessage({ type: 'broken', message: String(err) }),
    );
  }

  handle(m) {
    if (m.type === 'record') {
      if (!m.on) this.flush(true);
      this.tape = m.on ? { data: new Int16Array(16384), n: 0 } : null;
      return;
    }
    if (m.type === 'load') {
      // Hand the old song back so this thread never pauses to free it.
      const old = this.engine.decks[m.deck].song?.data.buffer;
      this.engine.command(m);
      if (old) this.port.postMessage({ type: 'old' }, [old]);
      return;
    }
    this.engine.command(m);
  }

  flush(last) {
    if (!this.tape) return;
    const part = this.tape.data.slice(0, this.tape.n);
    this.tape.n = 0;
    this.port.postMessage({ type: 'tape', part, last }, [part.buffer]);
  }

  process(_, [out]) {
    if (!this.engine) return true;
    const [l, r] = [out[0], out[1] ?? new Float32Array(128)];
    this.engine.process(l, r);
    if (this.tape) {
      const { data } = this.tape;
      let { n } = this.tape;
      for (let i = 0; i < 128; i++) {
        data[n++] = l[i] * 32767;
        data[n++] = r[i] * 32767;
      }
      this.tape.n = n;
      if (n === data.length) this.flush(false);
    }
    this.engine.decks.forEach((d, i) => {
      for (let s = 0; s < 4; s++) this.peaks[i][s] = Math.max(this.peaks[i][s], d.stemPeaks[s]);
    });
    if (++this.count % REPORT_EVERY === 0) {
      const state = this.engine.state();
      state.decks.forEach((d, i) => {
        d.peaks = Array.from(this.peaks[i]);
        this.peaks[i].fill(0);
      });
      this.port.postMessage({ type: 'state', at: currentTime + 128 / sampleRate, state, events: this.engine.events.splice(0) });
    }
    return true;
  }
}
registerProcessor('dj', DjProcessor);
