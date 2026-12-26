import { BLOCK, Deck, wrap } from './deck.js';
import { WARM_BLOCKS } from './voices.js';
import { Limiter, Ramp } from './dsp.js';
import { Transition } from './transition.js';

const MAX_STEER = 0.05;

/** Two decks, a mixer and the rules that keep them together. */
export class Engine {
  /** @param makeWasm async function that returns a fresh stretcher module */
  static async create(sr, makeWasm) {
    const mods = await Promise.all([0, 1, 2, 3].map(() => makeWasm()));
    return new Engine(sr, mods);
  }

  constructor(sr, mods) {
    this.sr = sr;
    this.decks = [new Deck(sr, mods.slice(0, 2)), new Deck(sr, mods.slice(2, 4))];
    for (const d of this.decks) {
      d.sync = false;
      d.offset = 0; // the DJ's own nudge, in beats
      d.nudge = 0;
      d.baseRate = 1;
      d.armed = null; // waiting for the other deck's beat
      d.cueOn = false;
    }
    this.quantize = true;
    this.xfade = new Ramp(0, sr * 0.012); // 0 = deck A, 1 = deck B
    this.master = new Ramp(0.9, sr * 0.05);
    this.split = false; // left ear: crowd, right ear: cue
    this.limiter = new Limiter(sr);
    this.transition = null;
    this.touched = new Set(); // controls the DJ has taken over from a transition
    this.cueBuf = new Float32Array(BLOCK);
    this.owed = new Map(); // what a transition took and must give back: control name -> setting
    this.lead = -1; // the deck the crowd heard first
    this.events = [];
  }

  other(d) {
    return this.decks[d === this.decks[0] ? 1 : 0];
  }
  /** Loudness of a deck at the crossfader. Both decks are full in the middle. */
  side(d, x = this.xfade.value) {
    const open = d === this.decks[0] ? 1 - x : x;
    return Math.sin((Math.min(1, open * 2) * Math.PI) / 2);
  }
  audible(d) {
    return d.playing && d.gate.target > 0 && this.side(d, this.xfade.target) > 0.05 && d.level.target > 0.05;
  }

  // --- commands ----------------------------------------------------------
  /** Every touch arrives here as {type, deck, ...}. Unknown or impossible requests do nothing. */
  command(c) {
    const d = this.decks[c.deck];
    const control = c.type + (c.deck ?? '') + (c.band ?? c.stem ?? '');
    this.owed.delete(control); // the DJ has set it, so nothing is owed
    if (this.transition) this.touched.add(control);
    switch (c.type) {
      case 'load':
        this.cancelTransition();
        this.giveBack(c.deck);
        d.load(c.song);
        d.sync = false;
        d.armed = null;
        d.offset = 0;
        d.baseRate = 1;
        return;
      case 'quantize':
        this.quantize = !!c.on;
        return;
      case 'xfade':
        if (this.transition) {
          this.cancelTransition(); // whoever holds the fader is mixing
          this.events.push({ type: 'taken' });
        }
        this.xfade.target = clamp(c.value, 0, 1);
        return;
      case 'master':
        this.master.target = clamp(c.value, 0, 1);
        return;
      case 'split':
        this.split = !!c.on;
        return;
      case 'transition':
        this.startTransition(c);
        return;
      case 'cancel':
        this.cancelTransition();
        return;
    }
    if (!d || !d.song) return;
    const q = c.quantize ?? this.quantize;
    switch (c.type) {
      case 'play':
        return this.play(d, q);
      case 'pause':
        d.armed = null;
        return d.pause();
      case 'sync':
        return this.setSync(d, c.on);
      case 'tempo':
        return this.setTempo(d, clamp(c.rate, 0.5, 2));
      case 'nudge':
        d.nudge = clamp(c.amount, -1, 1) * 0.04;
        return;
      case 'seek':
        return d.goTo(clamp(c.pos, 0, d.song.length - 1), q);
      case 'beatjump':
        if (d.loop) {
          d.loop.start += c.beats * d.beatLen;
          d.loop.end += c.beats * d.beatLen;
        }
        return d.jump(c.beats * d.beatLen);
      case 'loop':
        return c.beats ? d.setLoop(c.beats, q) : d.exitLoop();
      case 'loopsize':
        return d.resizeLoop(clamp(c.beats, 0.125, 64));
      case 'roll':
        if (!c.beats) return d.endSlip();
        d.startSlip();
        return d.loop && d.loop !== d.loopUnder ? d.resizeLoop(c.beats) : d.setLoop(c.beats, q);
      case 'slip':
        return c.on ? d.startSlip() : d.endSlip();
      case 'stem':
        d.stems[c.stem].target = clamp(c.value, 0, 1);
        return;
      case 'eq':
        d.eq.gains[c.band].target = clamp(c.value, 0, 2);
        return;
      case 'filter':
        d.filter.knob.target = clamp(c.value, -1, 1);
        return;
      case 'echo':
        d.echo.send.target = c.on ? 1 : 0;
        return;
      case 'level':
        d.level.target = clamp(c.value, 0, 1);
        return;
      case 'cue':
        d.cueOn = !!c.on;
        return;
      case 'keylock':
        if (d.keyLock !== !!c.on) {
          d.keyLock = !!c.on;
          d.unprime();
          d.jump(0);
        }
        return;
      case 'key':
        d.semitones = clamp(Math.round(c.semitones), -12, 12);
        d.stretch.forEach((v) => (v.semitones = d.semitones));
        return;
      case 'brake':
        return d.startBrake(c.beats ?? 2);
      case 'grid':
        d.song.bpm = c.bpm ?? d.song.bpm;
        d.song.first = c.first ?? d.song.first;
        d.loopUnder = null;
        d.exitLoop();
        return;
    }
  }

  play(d, quantize) {
    const lead = this.other(d);
    if (d.playing) {
      d.gate.target = 1; // play pressed again during a fade-out
      return;
    }
    d.armed = null;
    if (d.now >= d.song.length - BLOCK) d.goTo(d.song.cue ?? 0, false); // it ran out: start again
    if (d.sync) this.followRate(d, lead);
    if (!quantize || !lead.playing) {
      if (!d.sync) d.rate = d.baseRate;
      return d.play();
    }
    if (d.sync) d.pos = d.posAt(Math.round(d.beatAt(d.pos)));
    const phase = mod(lead.beat, 1);
    if (phase < 0.3) {
      // A touch late: start now, as far into the beat as the leader is.
      d.pos += (phase / this.beatRatio(d, lead)) * d.beatLen;
      return d.play();
    }
    this.arm(d, 1 - phase);
  }

  /** Start `d` when the other deck has played this many more beats. */
  arm(d, beatsFromNow) {
    d.armed = { at: this.other(d).beatsPlayed + beatsFromNow };
  }

  setTempo(d, rate) {
    const lead = this.other(d);
    if (d.sync && lead.playing) {
      // Moving a follower moves the pair.
      lead.baseRate = clamp((lead.rate * rate) / d.rate, 0.5, 2);
      return;
    }
    d.baseRate = rate;
  }

  setSync(d, on) {
    const lead = this.other(d);
    if (!on || !lead.song) {
      d.baseRate = d.rate;
      d.sync = false;
      return;
    }
    if (lead.sync) {
      lead.baseRate = lead.rate;
      lead.sync = false;
    }
    d.sync = true;
    d.offset = 0;
    this.followRate(d, lead);
    if (d.playing && lead.playing) {
      // Line up whole bars if nobody can hear the jump, else just the nearest beat.
      const err = this.phaseError(d, lead, this.audible(d) ? 1 : 4);
      if (Math.abs(err) > 0.02) d.jump((-err / this.beatRatio(d, lead)) * d.beatLen);
    }
  }

  /** How many leader beats pass per follower beat: 0.5, 1 or 2. */
  beatRatio(d, lead) {
    const r = Math.log2((lead.song.bpm * lead.rate) / d.song.bpm);
    return Math.pow(2, clamp(Math.round(r), -1, 1));
  }
  followRate(d, lead) {
    d.rate = clamp((lead.song.bpm * lead.rate) / d.song.bpm / this.beatRatio(d, lead), 0.5, 2);
    return d.rate;
  }
  /** Follower's lead over the leader, in leader beats, wrapped to `bars` beats. */
  phaseError(d, lead, unit = 1) {
    const k = this.beatRatio(d, lead);
    return wrap(d.beat * k - lead.beat - d.offset, Math.min(unit, unit * k));
  }

  steer(d) {
    const lead = this.other(d);
    if (d.brake) return;
    if (!d.sync || !lead.playing || lead.brake) {
      if (d.sync && !lead.playing && d.playing) {
        // The leader has gone: this deck keeps its tempo and leads.
        d.sync = false;
        d.baseRate = d.rate;
      }
      d.rate = d.baseRate * (1 + d.nudge);
      return;
    }
    const base = this.followRate(d, lead);
    if (!d.playing) return;
    if (d.nudge) {
      d.rate = base * (1 + d.nudge);
      d.offset += (d.nudge * BLOCK * base * this.beatRatio(d, lead)) / d.beatLen;
      return;
    }
    // While a deck loops or rolls below one beat its phase is not comparable.
    if ((d.loop && d.loop.beats % 1) || (lead.loop && lead.loop.beats % 1)) return;
    const err = this.phaseError(d, lead);
    if (Math.abs(err) < 0.003) return;
    const beatSec = lead.beatLen / lead.rate / this.sr;
    d.rate = base * (1 - clamp((err * beatSec) / 0.35, -MAX_STEER, MAX_STEER));
  }

  /** Return a deck's low band and vocal to how the DJ had them. */
  giveBack(i) {
    const { eq, stems } = this.decks[i];
    for (const [name, ramp] of [[`eq${i}0`, eq.gains[0]], [`stem${i}0`, stems[0]]]) {
      if (this.owed.has(name)) ramp.target = this.owed.get(name);
      this.owed.delete(name);
    }
  }

  startTransition(c) {
    const from = this.decks[c.from];
    const to = this.other(from);
    if (!from?.playing || !to.song || !Transition.kinds.includes(c.kind)) return;
    this.cancelTransition();
    this.touched.clear();
    this.transition = new Transition(this, from, to, c.kind, clamp(c.bars ?? 8, 1, 32));
  }
  cancelTransition() {
    this.transition?.cancel();
    this.transition = null;
  }

  // --- sound -------------------------------------------------------------
  /** Fill l and r (128 samples each). */
  process(l, r) {
    const n = BLOCK;
    if (this.transition?.step()) this.transition = null;
    const loud = this.decks.map((d) => this.audible(d));
    if (loud[0] !== loud[1]) {
      this.lead = loud[0] ? 0 : 1;
      if (!this.transition) this.giveBack(this.lead); // a song heard alone is whole
    } else if (!loud[0]) this.lead = -1;
    else if (this.lead < 0) this.lead = 0;
    for (const d of this.decks) if (d.song) this.steer(d);
    const starts = this.decks.map((d) => this.startOffset(d));
    l.fill(0);
    r.fill(0);
    this.cueBuf.fill(0);
    const x0 = this.xfade.step(n);
    const x1 = this.xfade.value;
    this.decks.forEach((d, i) => {
      if (starts[i] !== null) d.play(starts[i]);
      d.render(n);
      const [a, b] = d.out;
      if (d.cueOn) for (let j = 0; j < n; j++) this.cueBuf[j] += (a[j] + b[j]) * 0.4;
      const lv0 = d.level.step(n);
      const lv1 = d.level.value;
      const g0 = this.side(d, x0) * lv0;
      const g1 = this.side(d, x1) * lv1;
      for (let j = 0; j < n; j++) {
        const g = g0 + ((g1 - g0) * j) / n;
        a[j] *= g;
        b[j] *= g;
      }
      if (d.song) d.echo.setTime((0.75 * d.beatLen) / d.rate / this.sr);
      d.echo.run(a, b, l, r, n);
      const y0 = d.dry.step(n);
      const y1 = d.dry.value;
      for (let j = 0; j < n; j++) {
        const y = y0 + ((y1 - y0) * j) / n;
        l[j] += a[j] * y;
        r[j] += b[j] * y;
      }
    });
    const m0 = this.master.step(n);
    const m1 = this.master.value;
    for (let j = 0; j < n; j++) {
      const m = m0 + ((m1 - m0) * j) / n;
      l[j] *= m;
      r[j] *= m;
    }
    this.limiter.run(l, r, n);
    if (this.split) {
      for (let j = 0; j < n; j++) {
        l[j] = (l[j] + r[j]) / 2;
        r[j] = Math.max(-1, Math.min(1, this.cueBuf[j]));
      }
    }
  }

  /** The sample in this block where an armed deck must start, or null. */
  startOffset(d) {
    if (!d.armed) return null;
    const lead = this.other(d);
    if (!lead.playing) {
      d.armed = null;
      return 0;
    }
    const left = ((d.armed.at - lead.beatsPlayed) * lead.beatLen) / lead.rate;
    if (left < (WARM_BLOCKS + 2) * BLOCK) {
      d.prime();
      d.voice.warm();
    }
    if (left >= BLOCK) return null;
    d.armed = null;
    return Math.max(0, Math.round(left));
  }

  state() {
    return {
      decks: this.decks.map((d) => ({
        loaded: !!d.song,
        playing: d.playing && d.gate.target > 0,
        armed: !!d.armed,
        pos: d.now,
        rate: d.rate,
        beat: d.song ? d.beat : 0,
        loop: d.loop && { start: d.loop.start, end: d.loop.end, beats: d.loop.beats },
        slip: d.slip,
        sync: d.sync,
        audible: this.audible(d),
        stems: d.stems.map((s) => s.target),
        peaks: Array.from(d.stemPeaks),
        eq: d.eq.gains.map((g) => g.target),
        filter: d.filter.knob.target,
        echo: d.echo.send.target > 0,
        cueOn: d.cueOn,
        keyLock: d.keyLock,
        semitones: d.semitones,
      })),
      phase: this.decks.every((d) => d.playing)
        ? this.phaseError(this.decks[0].sync ? this.decks[0] : this.decks[1], this.decks[0].sync ? this.decks[1] : this.decks[0])
        : null,
      xfade: this.xfade.target,
      lead: this.lead,
      transition: this.transition?.info() ?? null,
    };
  }
}

const clamp = (x, a, b) => (x === x ? Math.max(a, Math.min(b, x)) : a);
const mod = (x, m) => ((x % m) + m) % m;
