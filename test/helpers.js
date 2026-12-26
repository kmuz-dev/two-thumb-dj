import makeWasm from '../vendor/signalsmith-stretch.mjs';
import { Engine } from '../engine/engine.js';

export const SR = 44100;
export const newEngine = () => Engine.create(SR, makeWasm);

/** A made-up song: vocal = 440 Hz, drums = a click per beat (louder on bar starts), bass = 60 Hz, music = 1 kHz. */
export function song({ bpm = 120, seconds = 60, first = 0.25, parts = [1, 1, 1, 1], gain = 1 } = {}) {
  const length = Math.round(seconds * SR);
  const data = new Int16Array(length * 8);
  const put = (stem, f) => {
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < length; i++) data[(stem * 2 + ch) * length + i] = Math.round(f(i) * 32767);
  };
  const sine = (hz, amp) => (i) => amp * Math.sin((2 * Math.PI * hz * i) / SR);
  if (parts[0]) put(0, sine(440, 0.15));
  if (parts[2]) put(2, sine(60, 0.15));
  if (parts[3]) put(3, sine(1000, 0.1));
  if (parts[1]) {
    const spb = (SR * 60) / bpm;
    for (let b = 0; ; b++) {
      const at = Math.round(first * SR + b * spb);
      if (at + 200 >= length) break;
      const amp = b % 4 === 0 ? 0.6 : 0.35;
      for (let k = 0; k < 200; k++) {
        const v = Math.round(amp * 32767 * Math.exp(-k / 30) * Math.cos(k * 0.9));
        data[2 * length + at + k] = data[3 * length + at + k] = v;
      }
    }
  }
  return { sr: SR, length, data, bpm, first: first * SR, gain, cue: first * SR };
}

/** Run the engine for `seconds`. `each(block)` may send commands. Returns {l, r}. */
export function render(engine, seconds, each) {
  const blocks = Math.ceil((seconds * SR) / 128);
  const L = new Float32Array(blocks * 128);
  const R = new Float32Array(blocks * 128);
  const l = new Float32Array(128);
  const r = new Float32Array(128);
  for (let b = 0; b < blocks; b++) {
    each?.(b);
    engine.process(l, r);
    L.set(l, b * 128);
    R.set(r, b * 128);
  }
  return { l: L, r: R };
}

export const rms = (x, a = 0, b = x.length) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / (b - a));
};
/** Loudness of one frequency (Goertzel), as an amplitude. */
export function tone(x, hz, a = 0, b = x.length) {
  let re = 0;
  let im = 0;
  for (let i = a; i < b; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a));
    re += x[i] * w * Math.cos((2 * Math.PI * hz * i) / SR);
    im += x[i] * w * Math.sin((2 * Math.PI * hz * i) / SR);
  }
  return (4 * Math.hypot(re, im)) / (b - a);
}
/** Click times in samples: local peaks above `level`, at least `gap` seconds apart. */
export function clicks(x, level = 0.12, gap = 0.12) {
  const out = [];
  let i = 0;
  while (i < x.length) {
    if (Math.abs(x[i]) > level) {
      let best = i;
      for (let k = i; k < Math.min(x.length, i + 250); k++) if (Math.abs(x[k]) > Math.abs(x[best])) best = k;
      out.push(best);
      i = best + Math.round(gap * SR);
    } else i++;
  }
  return out;
}
export const deckOnly = (e, i) => e.command({ type: 'xfade', value: i });
