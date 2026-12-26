import test from 'node:test';
import assert from 'node:assert/strict';
import { SR, newEngine, render, rms, song, tone } from './helpers.js';

async function pair(a = {}, b = {}) {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ bpm: 120, seconds: 90, ...a }) });
  e.command({ type: 'load', deck: 1, song: song({ bpm: 124, seconds: 90, ...b }) });
  e.command({ type: 'play', deck: 0 });
  render(e, 2);
  return e;
}
const quietest = (l) => {
  let m = 1;
  for (let i = 0; i + 4410 < l.length; i += 4410) m = Math.min(m, rms(l, i, i + 4410));
  return m;
};

test('blend starts on a phrase, swaps lows halfway and ends on the new song', async () => {
  const e = await pair();
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 8 });
  let startBeat = null;
  let swapBeat = null;
  let bothLows = 0;
  const { l } = render(e, 30, () => {
    const [a, b] = e.decks;
    if (b.playing && startBeat === null) startBeat = a.beat;
    if (e.transition?.swapped && swapBeat === null) swapBeat = a.beat;
    if (a.playing && b.playing && e.side(a) > 0.3 && e.side(b) > 0.3 && a.eq.gains[0].value > 0.9 && b.eq.gains[0].value > 0.9) bothLows++;
  });
  assert.ok(Math.abs(startBeat - 16) < 0.05, `started on beat ${startBeat}`);
  assert.ok(Math.abs(swapBeat - 32) < 0.05, `swapped on beat ${swapBeat}`);
  assert.equal(bothLows, 0, 'two basslines at once');
  assert.equal(e.decks[0].playing, false);
  assert.equal(e.decks[1].playing, true);
  assert.equal(e.xfade.value, 1);
  assert.ok(quietest(l) > 0.04, `quietest moment ${quietest(l)}`);
  assert.deepEqual(e.decks[0].eq.gains.map((g) => g.target), [1, 1, 1], 'old deck is reset');
  assert.deepEqual(e.decks[1].stems.map((s) => s.target), [1, 1, 1, 1]);
  assert.deepEqual(e.events.at(-1), { type: 'mixed', from: 0, to: 1, kind: 'blend' });
});

test('a control the DJ touches is left alone by the blend', async () => {
  const e = await pair();
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 4 });
  render(e, 8);
  e.command({ type: 'xfade', value: 0.4 });
  render(e, 4);
  assert.equal(e.xfade.target, 0.4);
});

test('cut switches on a bar line with no hole and no overlap', async () => {
  const e = await pair({ parts: [1, 0, 0, 0] }, { parts: [0, 0, 0, 1] });
  e.command({ type: 'transition', from: 0, kind: 'cut' });
  let at = null;
  const { l } = render(e, 4, () => {
    if (e.decks[1].playing && at === null) at = e.decks[0].beat;
  });
  assert.ok(Math.abs(at % 4 - 4) < 0.05 || at % 4 < 0.05, `cut on beat ${at}`);
  assert.ok(quietest(l) > 0.03, `quietest ${quietest(l)}`);
  const end = l.length;
  assert.ok(tone(l, 440, end - SR, end) < 0.001 && tone(l, 1000, end - SR, end) > 0.05);
});

test('echo out bridges songs with very different tempos', async () => {
  const e = await pair({ bpm: 128 }, { bpm: 95 });
  e.command({ type: 'transition', from: 0, kind: 'echo' });
  const { l } = render(e, 6);
  assert.equal(e.decks[1].playing, true);
  assert.equal(e.decks[1].rate, 1, 'the new song plays at its own tempo');
  assert.equal(e.decks[0].playing, false);
  assert.ok(quietest(l) > 0.04);
});

test('mixing back and forth five times keeps working', async () => {
  const e = await pair();
  for (let i = 0; i < 5; i++) {
    const from = e.decks[0].playing ? 0 : 1;
    e.command({ type: 'load', deck: 1 - from, song: song({ bpm: 118 + i * 3, seconds: 90 }) });
    e.command({ type: 'transition', from, kind: ['blend', 'cut', 'echo'][i % 3], bars: 4 });
    const { l } = render(e, 18);
    assert.equal(e.decks[from].playing, false, `round ${i}`);
    assert.equal(e.decks[1 - from].playing, true, `round ${i}`);
    assert.ok(quietest(l) > 0.03, `round ${i}: ${quietest(l)}`);
  }
});

test('pausing before the blend starts calls it off; running out of song hands over', async () => {
  const e = await pair();
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 8 });
  render(e, 1);
  e.command({ type: 'pause', deck: 0 });
  render(e, 2);
  assert.equal(e.transition, null);
  assert.equal(e.decks[1].playing, false);
  assert.equal(e.xfade.target, 0);
  assert.equal(e.decks[1].eq.gains[0].target, 1, 'lows given back');

  const f = await pair({ seconds: 6 });
  render(f, 2.5);
  f.command({ type: 'transition', from: 0, kind: 'blend', bars: 8 });
  const { l } = render(f, 6);
  assert.equal(f.decks[1].playing, true);
  assert.ok(rms(l, l.length - SR, l.length) > 0.03);
});
