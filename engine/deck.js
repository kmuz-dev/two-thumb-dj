import { CHANNELS, StretchVoice, VinylVoice, WARM_BLOCKS } from './voices.js';
import { Echo, Eq3, Ramp, SweepFilter } from './dsp.js';

const FADE = 192; // samples of crossfade at every jump (4 ms)
const BLOCK = 128;
export const STEMS = ['vocals', 'drums', 'bass', 'music'];

const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (x, unit) => x - Math.round(x / unit) * unit;

/** One song player: position, tempo, loops, slip, stems and tone. Knows nothing of the other deck. */
export class Deck {
  constructor(sr, wasmModules) {
    this.sr = sr;
    this.stretch = wasmModules.map((m) => new StretchVoice(m, sr));
    this.vinyl = [new VinylVoice(), new VinylVoice()];
    this.eq = new Eq3(sr, BLOCK);
    this.filter = new SweepFilter(sr);
    this.echo = new Echo(sr);
    this.stems = STEMS.map(() => new Ramp(1, sr * 0.008));
    this.gate = new Ramp(0, sr * 0.004); // opens on play, closes on pause
    this.dry = new Ramp(1, sr * 0.008);
    this.level = new Ramp(1, sr * 0.02);
    this.out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    this.stemPeaks = new Float32Array(4);
    this.keyLock = true;
    this.semitones = 0;
    this.song = null;
    this.clear();
  }

  clear() {
    this.playing = false;
    this.primed = false; // a voice is ready to start on an exact sample
    this.pos = 0; // used while no voice is running
    this.rate = 1;
    this.beatsPlayed = 0; // never jumps back: the clock for transitions
    this.loop = null; // {start, end}
    this.slip = null; // position of the hidden playhead
    this.loopUnder = null;
    this.voice = null;
    this.next = null; // a jump being prepared
    this.request = null; // a jump asked for while another was fading
    this.brake = null;
  }

  load(song) {
    this.song = song;
    this.clear();
    this.gate.jump(0);
    this.stems.forEach((s) => s.jump(1));
    this.eq.gains.forEach((g) => (g.target = 1));
    this.filter.knob.target = 0;
    this.dry.jump(1);
    this.level.jump(1);
    this.echo.send.target = 0;
    this.restoreWhenStopped = false;
    this.semitones = 0;
    this.pos = song.cue ?? 0;
  }

  // --- the song's grid ---------------------------------------------------
  get beatLen() {
    return (this.sr * 60) / this.song.bpm;
  }
  beatAt(pos) {
    return (pos - this.song.first) / this.beatLen;
  }
  posAt(beat) {
    return this.song.first + beat * this.beatLen;
  }
  get now() {
    return this.voice && !this.primed ? this.voice.pos : this.pos;
  }
  get beat() {
    return this.beatAt(this.now);
  }

  // --- moving around -----------------------------------------------------
  /** Jump by `delta` samples: at once, or exactly when the playhead reaches `at`. */
  jump(delta, at = null) {
    if (!this.voice || !this.playing) {
      this.pos = this.now + delta;
      this.voice = null;
      this.primed = false;
      return;
    }
    if (this.next?.fading) {
      this.request = { delta, at };
      return;
    }
    const voice = this.pickVoice();
    // The new voice is ready after this many blocks have been heard.
    const lead = (WARM_BLOCKS - 1) * BLOCK * this.rate;
    const start = at === null ? this.now + lead : at - FADE * this.rate;
    voice.begin(this.song, start + delta, this.rate);
    this.next = { voice, delta, at, fading: false, fade: 0 };
  }

  pickVoice() {
    const pool = this.keyLock && !this.brake ? this.stretch : this.vinyl;
    const v = pool[0] === this.voice ? pool[1] : pool[0];
    v.semitones = this.semitones;
    return v;
  }

  /** Go to a song position. With quantize the beat carries on without a stumble. */
  goTo(target, quantize) {
    let delta = target - this.now;
    if (quantize && this.playing) delta = Math.round(delta / this.beatLen) * this.beatLen;
    this.loop = this.loopUnder = null;
    this.jump(delta);
  }

  setLoop(beats, quantize) {
    let start = this.now;
    if (quantize) {
      // Short loops lock to their own size, long loops to the beat just played.
      const unit = Math.min(1, beats);
      const b = this.beat / unit;
      start = this.posAt((b - Math.floor(b) > 0.8 ? Math.ceil(b) : Math.floor(b)) * unit);
    }
    this.loop = { start, end: start + beats * this.beatLen, beats };
    if (this.next && !this.next.fading) this.next = null;
  }

  resizeLoop(beats) {
    if (!this.loop) return;
    this.loop.beats = beats;
    this.loop.end = this.loop.start + beats * this.beatLen;
    if (this.next && !this.next.fading) this.next = null;
  }

  exitLoop() {
    this.loop = null;
    if (this.next && !this.next.fading && this.next.at !== null) this.next = null;
  }

  startSlip() {
    if (this.slip !== null) return;
    this.slip = this.now;
    this.loopUnder = this.loop; // a roll inside a loop goes back to that loop
  }
  endSlip() {
    if (this.slip === null) return;
    let back = this.slip;
    const under = this.loopUnder;
    this.slip = null;
    this.exitLoop();
    if (under) {
      const len = under.end - under.start;
      back = under.start + ((((back - under.start) % len) + len) % len);
      this.loop = under;
    }
    this.jump(back - this.now);
  }

  play(offsetInBlock = 0) {
    if (!this.song || this.playing) return;
    this.brake = null;
    if (!this.voice || !this.primed) {
      this.voice = null;
      this.prime();
    }
    while (!this.voice.warm());
    this.primed = false;
    this.playing = true;
    this.skip = offsetInBlock;
    this.gate.samples = this.sr * 0.0005; // short, to keep the first drum hit sharp
    this.gate.target = 1;
  }
  /** Get a voice ready so play() can start on an exact sample. */
  prime() {
    if (this.primed) return;
    const v = this.pickVoice();
    v.begin(this.song, this.pos, this.rate);
    this.voice = v;
    this.primed = true;
  }
  unprime() {
    if (!this.primed) return;
    this.voice = null;
    this.primed = false;
  }
  pause() {
    if (this.primed) this.unprime();
    this.gate.samples = this.sr * 0.006;
    this.gate.target = 0;
  }
  stopNow() {
    this.pos = this.now;
    this.voice = this.next = this.request = this.slip = this.brake = null;
    this.playing = false;
    this.primed = false;
    this.gate.jump(0);
    if (this.restoreWhenStopped) this.neutral();
  }
  /** Give back what a transition took: lows, vocals and direct sound. */
  neutral() {
    this.restoreWhenStopped = false;
    this.eq.gains.forEach((g) => (g.target = 1));
    this.stems.forEach((s) => (s.target = 1));
    this.dry.jump(1);
  }
  /** Slow to a stop like a turntable that lost power. */
  startBrake(beats) {
    if (!this.playing || this.brake) return;
    this.brake = { t: 0, len: (beats * this.beatLen) / this.rate };
    this.jump(0);
  }

  // --- sound -------------------------------------------------------------
  /** Render n samples of the deck, before the crossfader, into this.out. */
  render(n) {
    const [L, R] = this.out;
    L.fill(0);
    R.fill(0);
    this.stemPeaks.fill(0);
    if (this.playing) {
      const from = this.skip || 0;
      this.skip = 0;
      this.renderVoices(from, n);
      const g0 = this.gate.step(n);
      const g1 = this.gate.value;
      const gain = this.song.gain;
      for (let i = 0; i < n; i++) {
        const g = (g0 + ((g1 - g0) * i) / n) * gain;
        L[i] *= g;
        R[i] *= g;
      }
      if (g1 === 0 && this.gate.target === 0) this.stopNow();
    } else {
      for (const s of this.stems) s.step(n);
    }
    this.eq.run(L, R, n);
    this.filter.run(L, R, n);
  }

  renderVoices(from, n) {
    const count = n - from;
    if (count <= 0) return;
    let rate = this.rate;
    if (this.brake) {
      this.brake.t += count;
      const left = Math.max(0, 1 - this.brake.t / this.brake.len);
      if (this.voice === this.vinyl[0] || this.voice === this.vinyl[1]) rate *= left;
      if (left === 0) this.gate.target = 0;
    }
    this.scheduleLoop(rate);
    const mix = this.mixGains(count);
    const nx = this.next;
    let begin = count; // where in this block the fade starts
    if (nx && nx.voice.warm()) {
      if (nx.fading) begin = 0;
      else if (nx.at === null) begin = 0;
      else {
        const left = (nx.at - this.voice.pos) / rate - FADE;
        if (left < count) begin = Math.max(0, Math.round(left));
      }
    }
    if (begin >= count) {
      this.add(this.voice.render(count, rate), 0, count, from, mix, null);
    } else {
      if (begin > 0) this.add(this.voice.render(begin, rate), 0, begin, from, mix, null);
      if (!nx.fading) {
        // Line the new voice up with the old one to a fraction of a sample.
        nx.voice.pos = this.voice.pos + nx.delta;
        nx.fading = true;
      }
      const m = count - begin;
      const f0 = nx.fade;
      this.add(this.voice.render(m, rate), begin, m, from, mix, (i) => 1 - smooth(Math.min(1, (f0 + i) / FADE)));
      this.add(nx.voice.render(m, rate), begin, m, from, mix, (i) => smooth(Math.min(1, (f0 + i) / FADE)));
      nx.fade += m;
      if (nx.fade >= FADE) {
        this.voice = nx.voice;
        this.next = null;
        if (this.request) {
          const { delta, at } = this.request;
          this.request = null;
          this.jump(delta, at);
        }
      }
    }
    if (this.slip !== null) this.slip += count * rate;
    this.beatsPlayed += (count * rate) / this.beatLen;
    if (this.voice.pos >= this.song.length) this.stopNow();
  }

  scheduleLoop(rate) {
    const { loop } = this;
    if (!loop || this.next || rate <= 0) return;
    const len = loop.end - loop.start;
    const left = (loop.end - this.voice.pos) / rate;
    if (left < 0) {
      const over = Math.floor((this.voice.pos - loop.start) / len) * len;
      this.jump(-over);
    } else if (left < (WARM_BLOCKS + 2) * BLOCK + FADE) {
      this.jump(-len, loop.end);
    }
  }

  mixGains(n) {
    return this.stems.map((s) => [s.step(n), s.value]);
  }

  /** Mix a voice's stems into the output, from sample `at` of this block. */
  add(voiceOut, at, n, from, mix, fade) {
    const [L, R] = this.out;
    const total = BLOCK - from;
    for (let s = 0; s < CHANNELS / 2; s++) {
      const [g0, g1] = mix[s];
      if (g0 === 0 && g1 === 0) continue;
      const a = voiceOut[s * 2];
      const b = voiceOut[s * 2 + 1];
      let peak = this.stemPeaks[s];
      for (let i = 0; i < n; i++) {
        const g = (g0 + ((g1 - g0) * (at + i)) / total) * (fade ? fade(i) : 1);
        const x = a[i] * g;
        const y = b[i] * g;
        L[from + at + i] += x;
        R[from + at + i] += y;
        if (x > peak) peak = x;
        else if (-x > peak) peak = -x;
      }
      this.stemPeaks[s] = peak;
    }
  }
}

export { BLOCK, FADE, wrap };
