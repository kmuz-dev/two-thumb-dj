// A voice plays one stretch of a song from any position at any speed.
// Both kinds share one interface:
//   begin(song, pos, rate)  get ready to be heard from `pos` (in song samples)
//   warm()                  do part of the preparation; true when ready
//   render(n, rate)         fill `out` (8 channels) and move `pos` on
// `pos` is always the song sample the listener hears next.

export const CHANNELS = 8; // four stereo stems
export const WARM_BLOCKS = 6;
const MAX_BLOCK = 128;

/** Keeps pitch while speed changes (Signalsmith Stretch). */
export class StretchVoice {
  constructor(wasm, sr) {
    this.m = wasm;
    wasm._main();
    const block = Math.round(sr * 0.12);
    const interval = Math.round(sr * 0.03);
    // `true` spreads the heavy work over many blocks instead of doing it in one.
    wasm._configure(CHANNELS, block, interval, true);
    this.inLat = wasm._inputLatency();
    this.outLat = wasm._outputLatency();
    this.seekLen = this.inLat + this.outLat;
    this.cap = Math.max(this.seekLen, MAX_BLOCK * 8);
    this.ptr = wasm._setBuffers(CHANNELS, this.cap);
    this.warmStep = Math.ceil(this.outLat / WARM_BLOCKS);
    this.out = null;
    this.views();
    this.semitones = 0;
    this.warmLeft = 0;
  }
  views() {
    const buffer = this.m.exports ? this.m.exports.memory.buffer : this.m.HEAP8.buffer;
    if (this.buffer === buffer) return;
    this.buffer = buffer;
    const at = (c) => new Float32Array(buffer, this.ptr + c * this.cap * 4, this.cap);
    this.in = Array.from({ length: CHANNELS }, (_, c) => at(c));
    this.out = Array.from({ length: CHANNELS }, (_, c) => at(c + CHANNELS));
  }
  /** Copies song samples [from, from+n) into the input, silence outside the song. */
  feed(from, n) {
    const { data, length } = this.song;
    for (let c = 0; c < CHANNELS; c++) {
      const src = c * length;
      const dst = this.in[c];
      for (let i = 0; i < n; i++) {
        const p = from + i;
        dst[i] = p >= 0 && p < length ? data[src + p] / 32768 : 0;
      }
    }
  }
  /** Input needed, in song samples, before the sample at `pos` can be heard. */
  headFor(pos, rate) {
    return Math.round(pos + this.inLat + this.outLat * rate);
  }
  begin(song, pos, rate) {
    this.song = song;
    this.warmRate = rate;
    this.target = pos;
    // The first `outLat` samples after a seek are incomplete, so start early and throw them away.
    this.pos = pos - this.outLat * rate;
    this.head = this.headFor(this.pos, rate);
    this.warmLeft = this.outLat;
    this.m._reset();
    this.m._setTransposeSemitones(this.semitones, 8000 / song.sr);
    this.feed(this.head - this.seekLen, this.seekLen);
    this.m._seek(this.seekLen, rate);
  }
  warm() {
    if (this.warmLeft <= 0) return true;
    const n = Math.min(this.warmStep, this.warmLeft);
    this.advance(n, this.warmRate);
    this.warmLeft -= n;
    if (this.warmLeft <= 0) this.pos = this.target;
    return this.warmLeft <= 0;
  }
  advance(n, rate) {
    this.pos += n * rate;
    const count = Math.max(0, Math.min(this.cap, this.headFor(this.pos, rate) - this.head));
    this.feed(this.head, count);
    this.head += count;
    this.m._setTransposeSemitones(this.semitones, 8000 / this.song.sr);
    this.m._process(count, n);
    this.views();
  }
  render(n, rate) {
    while (!this.warm());
    this.advance(n, rate);
    return this.out;
  }
}

/** Plays like vinyl: speed and pitch move together. No delay, any speed, even backwards. */
export class VinylVoice {
  constructor() {
    this.out = Array.from({ length: CHANNELS }, () => new Float32Array(MAX_BLOCK));
  }
  begin(song, pos) {
    this.song = song;
    this.pos = pos;
  }
  warm() {
    return true;
  }
  render(n, rate) {
    const { data, length } = this.song;
    for (let c = 0; c < CHANNELS; c++) {
      const src = c * length;
      const dst = this.out[c];
      let p = this.pos;
      for (let i = 0; i < n; i++, p += rate) {
        const k = Math.floor(p);
        if (k < 1 || k + 2 >= length) {
          dst[i] = 0;
          continue;
        }
        const t = p - k;
        const a = data[src + k - 1];
        const b = data[src + k];
        const d = data[src + k + 1];
        const e = data[src + k + 2];
        // Cubic (Hermite) interpolation between samples.
        const c1 = (d - a) / 2;
        const c2 = a - 2.5 * b + 2 * d - e / 2;
        const c3 = (e - a) / 2 + (3 * (b - d)) / 2;
        dst[i] = (((c3 * t + c2) * t + c1) * t + b) / 32768;
      }
    }
    this.pos += n * rate;
    return this.out;
  }
}
