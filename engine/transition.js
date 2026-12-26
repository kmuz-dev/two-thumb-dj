const PHRASE = 16; // beats: transitions wait for a four-bar line

/**
 * An assisted transition. It only moves controls the DJ has not touched since it began,
 * and it notes how they were in `engine.owed`, so it can give them back.
 *   blend  fade over many bars, swap the lows and the vocal halfway
 *   cut    switch on the next bar
 *   echo   the old song echoes away while the new one starts at its own tempo
 */
export class Transition {
  static kinds = ['blend', 'cut', 'echo'];

  constructor(engine, from, to, kind, bars) {
    Object.assign(this, { engine, from, to, kind });
    this.length = kind === 'blend' ? bars * 4 : 1;
    const line = kind === 'blend' ? PHRASE : 4;
    let wait = line - (((from.beat % line) + line) % line);
    if (from.loop) wait = Math.min(wait, 4); // a loop may never reach the phrase line
    if (wait < 0.5) wait += kind === 'blend' ? PHRASE : 4;
    this.start = from.beatsPlayed + wait;
    this.wait = wait;
    this.started = false;
    this.fi = engine.decks.indexOf(from);
    this.ti = engine.decks.indexOf(to);
    this.setUp();
  }

  setUp() {
    const { engine: e, from, to, kind } = this;
    this.near = Math.abs(Math.log2((from.song.bpm * from.rate) / to.song.bpm / e.beatRatio(to, from))) < Math.log2(1.12);
    this.set('level', this.ti, null, () => (to.level.target = 1));
    if (kind !== 'echo' && this.near) e.setSync(to, true);
    else if (!to.playing) {
      to.sync = false;
      to.rate = to.baseRate;
    }
    if (!to.playing) {
      if (to.sync) to.pos = to.posAt(Math.round(to.beatAt(to.pos)));
      e.arm(to, this.wait);
    }
    // A stopped blend may already have moved the bass and vocal over. If the crowd hears both, carry on from there.
    this.swapped = e.owed.has(`eq${this.fi}0`) && e.audible(to);
    if (!this.swapped) e.giveBack(this.fi);
    if (kind === 'blend' && !this.swapped) {
      this.take('eq', this.ti, to.eq.gains[0]);
      this.take('stem', this.ti, to.stems[0]);
    }
  }

  /** Turn a deck's low band or vocal off and remember how it was. */
  take(type, deck, ramp) {
    this.set(type, deck, 0, () => {
      const name = `${type}${deck}0`;
      if (!this.engine.owed.has(name)) this.engine.owed.set(name, ramp.target);
      ramp.target = 0;
    });
  }
  /** Bring in the new song's lows and vocal. A vocal the DJ had muted stays muted. */
  open() {
    this.engine.giveBack(this.ti);
    // Lows cut beforehand were cut for this swap.
    this.set('eq', this.ti, 0, () => (this.to.eq.gains[0].target = Math.max(1, this.to.eq.gains[0].target)));
  }

  /** Run `act` unless the DJ is holding that control. */
  set(type, deck, part, act) {
    if (!this.engine.touched.has(type + (deck ?? '') + (part ?? ''))) act();
  }
  fade(t) {
    const { xfade } = this.engine;
    this.x0 ??= xfade.target; // the fader may already be partway
    this.set('xfade', null, null, () => (xfade.target = this.x0 + (this.ti - this.x0) * t));
  }

  get progress() {
    return (this.from.beatsPlayed - this.start) / this.length;
  }

  /** Called once per block. Returns true when finished. */
  step() {
    const { from, to, kind } = this;
    if (!this.alive(to)) {
      this.undo(); // the new song was stopped, so the old one carries on
      return true;
    }
    if (!this.alive(from)) {
      // Stopped by the DJ while still waiting: they changed their mind. A song that ran out hands over.
      const ranOut = from.now >= from.song.length - this.engine.sr;
      if (this.progress < 0 && !ranOut) this.cancel();
      else this.finish();
      return true;
    }
    const p = this.progress;
    if (kind === 'echo' && p > -1) this.set('echo', this.fi, null, () => (from.echo.send.target = 1));
    // The switch happens a few samples early so the new song's first beat is whole.
    if (p < (kind === 'blend' ? 0 : -0.012)) return false;
    if (kind === 'blend') {
      this.fade(Math.min(1, p));
      if (p >= 0.5 && !this.swapped) {
        this.swapped = true;
        this.open();
        this.take('eq', this.fi, from.eq.gains[0]);
        this.take('stem', this.fi, from.stems[0]);
      }
      if (p < 1) return false;
    } else if (!this.started) {
      this.started = true;
      if (kind === 'echo') {
        from.dry.target = 0;
        this.set('echo', this.fi, null, () => (from.echo.send.target = 0));
      }
      this.engine.giveBack(this.ti);
      this.fade(1);
      return false;
    } else if (p < 0.5) return false;
    this.finish();
    return true;
  }

  finish() {
    const { from, to } = this;
    if (this.kind !== 'echo' || this.started) this.fade(1);
    if (!to.playing && to.armed) to.armed.at = 0;
    from.exitLoop();
    from.slip = null;
    from.echo.send.target = 0;
    from.restoreWhenStopped = true;
    if (from.playing) from.pause();
    else from.neutral();
    this.engine.giveBack(this.fi); // nobody hears it any more, so it can be whole again
    if (this.kind === 'blend' && !this.swapped) this.open();
    else this.engine.giveBack(this.ti);
    this.engine.events.push({ type: 'mixed', from: this.fi, to: this.ti, kind: this.kind });
  }

  alive(d) {
    return !!d.armed || (d.playing && d.gate.target > 0);
  }

  /** The DJ said stop. While waiting, all goes back. Once both songs are heard, the mix stays as it is. */
  cancel() {
    if (this.progress < 0 || !this.alive(this.to)) return this.undo();
    this.release();
  }
  undo() {
    if (!this.to.playing) this.to.armed = null;
    if (this.x0 !== undefined) this.fade(0);
    this.engine.giveBack(0);
    this.engine.giveBack(1);
    this.release();
  }
  release() {
    this.set('echo', this.fi, null, () => (this.from.echo.send.target = 0));
    this.from.dry.target = 1;
  }

  info() {
    return { kind: this.kind, from: this.fi, to: this.ti, progress: this.progress, beatsLeft: Math.max(0, this.start - this.from.beatsPlayed) };
  }
}
