// Random transitions, stops, pauses, loads and fader moves. The DJ never touches bass or vocal,
// so whatever happens, what the crowd hears must have both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newEngine, render, song } from './helpers.js';

const SONGS = [120, 124, 90].map((bpm) => song({ bpm, seconds: 40 }));
for (let seed = 1; seed <= 12; seed++) {
  test(`random transitions keep one bass, one vocal and the music (seed ${seed})`, async () => {
    let s = seed * 7919;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const e = await newEngine();
    e.command({ type: 'load', deck: 0, song: SONGS[0] });
    e.command({ type: 'load', deck: 1, song: SONGS[1] });
    const log = [];
    const does = (c) => {
      log.push(JSON.stringify({ ...c, song: undefined }));
      e.command(c);
    };
    does({ type: 'play', deck: 0 });
    let bare = 0;
    let asked = false; // did the DJ stop the last song?
    render(e, 60, (b) => {
      if (e.decks.some((d) => d.song.length - d.now < 256)) asked = true; // a song ran out by itself
      const loud = [0, 1].filter((i) => e.audible(e.decks[i]));
      if (b > 20 && loud.length) {
        const whole = loud.some((i) => e.decks[i].eq.gains[0].target > 0) && loud.some((i) => e.decks[i].stems[0].target > 0);
        bare = whole ? 0 : bare + 1; // the engine puts it right at the start of the next block, before any sound
        assert.ok(bare < 2, `no bass or no vocal after\n${log.slice(-6).join('\n')}`);
        asked = false;
      } else if (b > 20 && !asked && !e.decks.some((d) => d.armed)) assert.fail(`silence nobody asked for, ${e.decks.map((d, i) => `${'AB'[i]}: playing ${d.playing} gate ${d.gate.target} level ${d.level.target} at ${(d.now / 44100).toFixed(2)}s of ${d.song.length / 44100}`).join(', ')}, fader ${e.xfade.target}, after\n${log.slice(-6).join('\n')}`);
      if (b % 260 !== 7) return;
      const free = [0, 1].filter((i) => !e.audible(e.decks[i]));
      if (!loud.length) {
        does({ type: 'xfade', value: 0 });
        does({ type: 'play', deck: 0 });
        asked = true;
        return;
      }
      const c = pick([
        ...['blend', 'cut', 'echo'].map((kind) => ({ type: 'transition', from: e.lead, kind, bars: pick([1, 2, 4]) })),
        { type: 'cancel' }, { type: 'cancel' }, { type: 'play', deck: pick([0, 1]) }, { type: 'pause', deck: pick([0, 1]) },
        { type: 'xfade', value: pick([0, 0.3, 0.5, 0.7, 1]) }, { type: 'roll', deck: pick([0, 1]), beats: pick([0, 0.5]) },
        { type: 'loop', deck: pick([0, 1]), beats: pick([0, 4]) }, { type: 'seek', deck: pick([0, 1]), pos: rnd() * 30 * 44100 },
        ...(free.length ? [{ type: 'load', deck: free[0], song: pick(SONGS) }] : []),
      ]);
      // Only a pause, a fader move, a seek or a song's own end may silence the room.
      asked = ['pause', 'xfade'].includes(c.type) || asked;
      does(c);
    });
  });
}
