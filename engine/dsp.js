// Small signal-processing parts. All work on Float32Array blocks, in place.

/** A control value that moves in a straight line, so changes never click. */
export class Ramp {
  constructor(value, samples) {
    this.value = this.target = value;
    this.samples = samples;
  }
  /** Advance n samples. Returns the value at the start; `this.value` is the value at the end. */
  step(n) {
    const start = this.value;
    const max = n / this.samples;
    const d = this.target - start;
    this.value = Math.abs(d) <= max ? this.target : start + Math.sign(d) * max;
    return start;
  }
  jump(v) {
    this.value = this.target = v;
  }
}

export class Biquad {
  constructor() {
    this.b0 = 1;
    this.b1 = this.b2 = this.a1 = this.a2 = 0;
    this.s = [0, 0, 0, 0];
  }
  static make(type, freq, sr, q = Math.SQRT1_2) {
    const f = new Biquad();
    const w = (2 * Math.PI * freq) / sr;
    const c = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0, b1, b2;
    if (type === 'low') [b0, b1, b2] = [(1 - c) / 2, 1 - c, (1 - c) / 2];
    else if (type === 'high') [b0, b1, b2] = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
    else [b0, b1, b2] = [1 - al, -2 * c, 1 + al]; // allpass
    const a0 = 1 + al;
    f.b0 = b0 / a0;
    f.b1 = b1 / a0;
    f.b2 = b2 / a0;
    f.a1 = (-2 * c) / a0;
    f.a2 = (1 - al) / a0;
    return f;
  }
  run(x, n, ch) {
    const { b0, b1, b2, a1, a2, s } = this;
    let z1 = s[ch * 2];
    let z2 = s[ch * 2 + 1];
    for (let i = 0; i < n; i++) {
      const v = x[i];
      const y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
    // Denormals and broken samples must not live on in a filter.
    s[ch * 2] = Math.abs(z1) < 1e-15 || z1 !== z1 ? 0 : z1;
    s[ch * 2 + 1] = Math.abs(z2) < 1e-15 || z2 !== z2 ? 0 : z2;
  }
}

/** Three-band DJ EQ (4th-order Linkwitz-Riley), so a cut band is really gone. */
export class Eq3 {
  constructor(sr, block, lowHz = 250, highHz = 2500) {
    const pair = (type, hz) => [Biquad.make(type, hz, sr), Biquad.make(type, hz, sr)];
    this.lowLp = pair('low', lowHz);
    this.lowHp = pair('high', lowHz);
    this.midLp = pair('low', highHz);
    this.midHp = pair('high', highHz);
    this.lowPhase = Biquad.make('all', highHz, sr);
    this.gains = [0, 1, 2].map(() => new Ramp(1, sr * 0.008));
    this.a = new Float32Array(block);
    this.b = new Float32Array(block);
  }
  run(l, r, n) {
    const from = this.gains.map((g) => g.step(n));
    const to = this.gains.map((g) => g.value);
    for (let ch = 0; ch < 2; ch++) {
      const x = ch ? r : l;
      const { a, b } = this;
      a.set(x.subarray(0, n));
      for (const f of this.lowLp) f.run(a, n, ch);
      this.lowPhase.run(a, n, ch);
      for (const f of this.lowHp) f.run(x, n, ch);
      b.set(x.subarray(0, n));
      for (const f of this.midLp) f.run(b, n, ch);
      for (const f of this.midHp) f.run(x, n, ch);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        x[i] =
          a[i] * (from[0] + (to[0] - from[0]) * t) +
          b[i] * (from[1] + (to[1] - from[1]) * t) +
          x[i] * (from[2] + (to[2] - from[2]) * t);
      }
    }
  }
}

/** One-knob filter: left of centre is low-pass, right is high-pass, centre is off. */
export class SweepFilter {
  constructor(sr) {
    this.sr = sr;
    this.knob = new Ramp(0, sr * 0.03);
    this.s = [0, 0, 0, 0];
  }
  run(l, r, n) {
    this.knob.step(n);
    const k = this.knob.value;
    const amount = Math.abs(k);
    if (amount < 0.005 && this.knob.target === k) {
      // Keep the filter's memory near the signal so switching on is smooth.
      this.s.fill(0);
      return;
    }
    const wet = Math.min(1, amount / 0.06);
    const hz = k < 0 ? 18000 * Math.pow(120 / 18000, amount) : 25 * Math.pow(7000 / 25, amount);
    const g = Math.tan((Math.PI * Math.min(hz, this.sr * 0.45)) / this.sr);
    const damp = 2 - 1.1 * Math.min(1, amount * 1.6);
    const h = 1 / (1 + damp * g + g * g);
    for (let ch = 0; ch < 2; ch++) {
      const x = ch ? r : l;
      let z1 = this.s[ch * 2];
      let z2 = this.s[ch * 2 + 1];
      for (let i = 0; i < n; i++) {
        const v = x[i];
        const hp = (v - (damp + g) * z1 - z2) * h;
        const bp = g * hp + z1;
        const lp = g * bp + z2;
        z1 = g * hp + bp;
        z2 = g * bp + lp;
        x[i] = v + ((k < 0 ? lp : hp) - v) * wet;
      }
      this.s[ch * 2] = z1 === z1 ? z1 : 0;
      this.s[ch * 2 + 1] = z2 === z2 ? z2 : 0;
    }
  }
}

/** Echo in time with the beat. The tail rings on after the song is gone. */
export class Echo {
  constructor(sr) {
    this.sr = sr;
    this.size = 1 << 17;
    this.buf = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0;
    this.send = new Ramp(0, sr * 0.01);
    this.delay = sr * 0.4;
    this.feedback = 0.6;
    this.hp = Biquad.make('high', 180, sr);
    this.tail = 0; // samples left before the echo is silent
    this.wet = [new Float32Array(1024), new Float32Array(1024)];
  }
  setTime(seconds) {
    const d = Math.min(this.size - 1024, Math.max(1024, Math.round(seconds * this.sr)));
    // Sync makes tiny tempo changes. Following them would crackle, so only follow real ones.
    if (this.tail <= 0 || Math.abs(d - this.delay) > this.delay * 0.02) this.delay = d;
  }
  /** Feeds (inL, inR) and adds the echoes to (outL, outR). */
  run(inL, inR, outL, outR, n) {
    const s0 = this.send.step(n);
    const s1 = this.send.value;
    if (s0 > 0 || s1 > 0) this.tail = this.sr * 8;
    if (this.tail <= 0) return;
    this.tail -= n;
    const mask = this.size - 1;
    for (let ch = 0; ch < 2; ch++) {
      const b = this.buf[ch];
      const wet = this.wet[ch];
      for (let i = 0; i < n; i++) wet[i] = b[(this.w + i - this.delay) & mask];
      this.hp.run(wet, n, ch);
      const x = ch ? inR : inL;
      const out = ch ? outR : outL;
      for (let i = 0; i < n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        b[(this.w + i) & mask] = x[i] * s + wet[i] * this.feedback;
        out[i] += wet[i] * 0.8;
      }
    }
    this.w = (this.w + n) & mask;
    if (this.tail <= 0) for (const b of this.buf) b.fill(0);
  }
}

/** Look-ahead limiter: the output can never pass the ceiling. */
export class Limiter {
  constructor(sr, ceiling = 0.97) {
    this.L = 64;
    this.ceiling = ceiling;
    this.x = [new Float32Array(this.L), new Float32Array(this.L)];
    this.need = new Float32Array(this.L).fill(1);
    this.box = new Float32Array(this.L).fill(1);
    this.i = 0;
    this.held = 1;
    this.sum = this.L;
    this.release = 1 - Math.exp(-1 / (sr * 0.12));
  }
  run(l, r, n) {
    const { L, need, box } = this;
    for (let i = 0; i < n; i++) {
      const j = this.i;
      const a = l[i] === l[i] ? l[i] : 0;
      const b = r[i] === r[i] ? r[i] : 0;
      const peak = Math.max(Math.abs(a), Math.abs(b));
      need[j] = peak > this.ceiling ? this.ceiling / peak : 1;
      let low = 1;
      for (let k = 0; k < L; k++) if (need[k] < low) low = need[k];
      this.held = Math.min(low, this.held + (1 - this.held) * this.release);
      this.sum += this.held - box[j];
      box[j] = this.held;
      const g = this.sum / L;
      const oldL = this.x[0][j];
      const oldR = this.x[1][j];
      this.x[0][j] = a;
      this.x[1][j] = b;
      l[i] = Math.max(-1, Math.min(1, oldL * g));
      r[i] = Math.max(-1, Math.min(1, oldR * g));
      this.i = (j + 1) % L;
    }
    // Recompute now and then so rounding errors cannot build up.
    let s = 0;
    for (let k = 0; k < L; k++) s += box[k];
    this.sum = s;
  }
}
