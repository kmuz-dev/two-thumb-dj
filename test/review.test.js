// Faults an outside review found by playing the app. Each test is one of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SR, newEngine, render, rms, song } from './helpers.js';

async function pair(live = 0) {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ bpm: 120, seconds: 60 }) });
  e.command({ type: 'load', deck: 1, song: song({ bpm: 122, seconds: 60 }) });
  e.command({ type: 'xfade', value: live });
  e.command({ type: 'play', deck: live });
  render(e, 2);
  return e;
}
const lows = (e, i) => e.decks[i].eq.gains[0].target;
const vocal = (e, i) => e.decks[i].stems[0].target;
const lastSecond = (l) => rms(l, l.length - SR);

for (const kind of ['blend', 'cut', 'echo']) {
  test(`${kind}: stopping the new song before it starts keeps the old one playing`, async () => {
    const e = await pair(1);
    e.command({ type: 'transition', from: 1, kind });
    render(e, 0.1);
    e.command({ type: 'pause', deck: 0 });
    const { l } = render(e, 25);
    assert.equal(e.decks[1].playing, true);
    assert.equal(e.xfade.target, 1);
    assert.equal(e.transition, null);
    assert.ok(lastSecond(l) > 0.03, `level ${lastSecond(l)}`);
  });
}

test('stopping the new song halfway through a blend brings the old one back whole', async () => {
  const e = await pair();
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 4 });
  render(e, 12.5);
  assert.ok(e.transition.swapped);
  e.command({ type: 'pause', deck: 1 });
  const { l } = render(e, 2);
  assert.equal(e.xfade.target, 0);
  assert.equal(lows(e, 0), 1);
  assert.equal(vocal(e, 0), 1);
  assert.ok(lastSecond(l) > 0.03);
});

test('a blend gives controls back as the DJ had them', async () => {
  const e = await pair();
  e.command({ type: 'stem', deck: 1, stem: 0, value: 0 }); // wants an instrumental
  e.command({ type: 'eq', deck: 1, band: 0, value: 0 });
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 4 });
  render(e, 1);
  e.command({ type: 'cancel' });
  assert.deepEqual([vocal(e, 1), lows(e, 1), vocal(e, 0), lows(e, 0)], [0, 0, 1, 1]);
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 4 });
  render(e, 18);
  assert.equal(e.transition, null);
  assert.equal(vocal(e, 1), 0, 'the muted vocal stays muted');
  assert.equal(lows(e, 1), 1, 'the bass came in');
});

test('stopping a blend midway hands it over with one bassline, and a second blend ends whole', async () => {
  const e = await pair();
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 8 });
  render(e, 10);
  assert.equal(e.decks[1].playing, true);
  e.command({ type: 'cancel' });
  assert.equal(lows(e, 0) + lows(e, 1), 1);
  const x = e.xfade.target;
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 4 });
  render(e, 9, () => assert.ok(e.xfade.target >= x - 1e-9, 'the fader never jumps back'));
  render(e, 12);
  assert.equal(e.transition, null);
  assert.deepEqual([e.decks[1].playing, lows(e, 1), vocal(e, 1)], [true, 1, 1]);
});

test('a new song on a deck gets back what a stopped blend took', async () => {
  const e = await pair();
  e.command({ type: 'transition', from: 0, kind: 'blend', bars: 8 });
  render(e, 10);
  e.command({ type: 'cancel' });
  e.command({ type: 'pause', deck: 1 });
  render(e, 0.2);
  e.command({ type: 'load', deck: 1, song: song({ seconds: 10 }) });
  assert.deepEqual([lows(e, 1), vocal(e, 1)], [1, 1]);
});

test('a roll inside a loop goes back to the loop, on the beat', async () => {
  const e = await pair();
  e.command({ type: 'loop', deck: 0, beats: 4 });
  const { start, end } = e.decks[0].loop;
  render(e, 1.3);
  e.command({ type: 'roll', deck: 0, beats: 0.5 });
  render(e, 3);
  const should = start + ((((e.decks[0].slip - start) % (end - start)) + (end - start)) % (end - start));
  e.command({ type: 'roll', deck: 0, beats: 0 });
  render(e, 0.05);
  const d = e.decks[0];
  assert.deepEqual([d.loop?.start, d.loop?.end, d.loop?.beats], [start, end, 4]);
  assert.ok(Math.abs(d.now - should - 0.05 * SR) < 400, `${d.now - should}`);
  render(e, 6);
  assert.ok(d.now >= start - 1 && d.now <= end + 1);
});

test('with both decks loud, the song that was playing first leads', async () => {
  const e = await pair(1);
  assert.equal(e.state().lead, 1);
  e.command({ type: 'xfade', value: 0.5 });
  e.command({ type: 'play', deck: 0 });
  render(e, 2);
  assert.equal(e.state().lead, 1);
  e.command({ type: 'xfade', value: 0 });
  render(e, 0.1);
  assert.equal(e.state().lead, 0);
  e.command({ type: 'pause', deck: 0 });
  e.command({ type: 'pause', deck: 1 });
  render(e, 0.1);
  assert.equal(e.state().lead, -1);
});

for (const stopAt of [6, 12]) {
  for (const next of ['blend', 'cut', 'echo']) {
    for (const back of [false, true]) {
      test(`blend stopped ${stopAt > 8 ? 'after' : 'before'} the swap, then ${next}${back ? ' back' : ''}: always one bass and one vocal`, async () => {
        const e = await pair();
        e.command({ type: 'transition', from: 0, kind: 'blend', bars: 4 });
        render(e, stopAt + 1);
        assert.equal(e.transition.swapped ?? false, stopAt > 8);
        e.command({ type: 'cancel' });
        render(e, 0.2);
        const from = back ? 1 : 0;
        e.command({ type: 'transition', from, kind: next, bars: 4 });
        render(e, 20, () => {
          const on = [0, 1].filter((i) => e.audible(e.decks[i]));
          assert.ok(on.some((i) => lows(e, i) > 0), 'no bass');
          assert.ok(on.some((i) => vocal(e, i) > 0), 'no vocal');
        });
        assert.equal(e.transition, null);
        assert.equal(e.decks[1 - from].playing, true);
        assert.deepEqual([lows(e, 1 - from), vocal(e, 1 - from)], [1, 1]);
        assert.deepEqual([lows(e, from), vocal(e, from)], [1, 1], 'old deck is reset');
      });
    }
  }
}

test('play works again after a song has run out', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ seconds: 3 }) });
  e.command({ type: 'play', deck: 0 });
  render(e, 4);
  assert.equal(e.decks[0].playing, false);
  e.command({ type: 'play', deck: 0 });
  const { l } = render(e, 1);
  assert.equal(e.decks[0].playing, true);
  assert.ok(rms(l) > 0.03);
});
