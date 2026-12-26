import test from 'node:test';
import assert from 'node:assert/strict';
import { SR, newEngine, render, rms, song } from './helpers.js';

function random(seed) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

// Deck A keeps playing, and its filter never removes the bass we listen for. Everything else is fair game, including nonsense values.
for (const seed of [1, 2, 3, 4]) {
  test(`random hammering never breaks the sound (seed ${seed})`, async () => {
    const e = await newEngine();
    const rnd = random(seed);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const songs = [song({ bpm: 128, seconds: 200 }), song({ bpm: 87, seconds: 200 }), song({ bpm: 174, seconds: 200, first: 0.02 })];
    e.command({ type: 'load', deck: 0, song: songs[0] });
    e.command({ type: 'load', deck: 1, song: songs[1] });
    e.command({ type: 'play', deck: 0 });
    let last = null;
    const history = [];
    e.t = 0;
    const act = () => {
      const deck = pick([0, 1]);
      const beats = pick([0.125, 0.25, 0.5, 1, 2, 4, 16]);
      const c = pick([
        { type: 'loop', beats: pick([0, beats]) }, { type: 'roll', beats: pick([0, beats]) }, { type: 'loopsize', beats },
        { type: 'beatjump', beats: pick([-4, -1, 1, 4]) }, { type: 'seek', pos: rnd() * 60 * SR }, { type: 'sync', on: rnd() > 0.3 },
        { type: 'tempo', rate: 0.9 + rnd() * 0.2 }, { type: 'nudge', amount: pick([-1, 0, 1]) }, { type: 'keylock', on: rnd() > 0.5 },
        { type: 'filter', value: deck ? rnd() * 2 - 1 : -rnd() }, { type: 'eq', band: pick([1, 2]), value: rnd() * 2 }, { type: 'echo', on: rnd() > 0.5 },
        { type: 'stem', stem: pick([0, 1, 3]), value: pick([0, 1]) }, { type: 'key', semitones: pick([-2, 0, 3]) },
        { type: 'tempo', rate: NaN }, { type: 'seek', pos: -1e9 }, { type: 'nonsense' }, { type: 'slip', on: rnd() > 0.5 },
        ...(deck === 1 ? [{ type: 'play' }, { type: 'pause' }, { type: 'brake' }, { type: 'load', song: pick(songs) }] : []),
      ]);
      last = { deck, ...c, song: undefined };
      history.push([e.t++, JSON.stringify(last)]);
      e.command({ deck, ...c });
    };
    const { l, r } = render(e, 40, (b) => {
      if (b % 23 === 0) act();
      if (b % 2000 === 0) e.command({ type: 'seek', deck: 0, pos: 5 * SR }); // stay inside the song
    });
    let peak = 0;
    for (let i = 0; i < l.length; i++) {
      if (l[i] !== l[i] || r[i] !== r[i]) assert.fail(`broken sample at ${i / SR}s`);
      peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    }
    assert.ok(peak <= 1 && peak > 0.1);
    assert.equal(e.decks[0].playing, true);
    // The bass on deck A is never cut, so no half second may be silent.
    for (let i = SR / 2; i + SR / 2 < l.length; i += SR / 2) if (rms(l, i, i + SR / 2) <= 0.003) {
      const step = Math.floor(i / 128 / 23);
      assert.fail(`silent at ${i / SR}s after\n${history.slice(Math.max(0, step - 12), step + 3).map((h) => h[1]).join('\n')}`);
    }
  });
}
