import test from 'node:test';
import assert from 'node:assert/strict';
import { SR, clicks, newEngine, render, song } from './helpers.js';

const ms = (samples) => (samples / SR) * 1000;
const drums = { parts: [0, 1, 0, 0] };

test('sync holds two decks together, including 87 against 174', async () => {
  for (const [a, b] of [[120, 126], [174, 87], [87, 174], [100, 92.5]]) {
    const e = await newEngine();
    e.command({ type: 'load', deck: 0, song: song({ ...drums, bpm: a, seconds: 90 }) });
    e.command({ type: 'load', deck: 1, song: song({ ...drums, bpm: b, first: 0.41, seconds: 90 }) });
    e.command({ type: 'play', deck: 0 });
    render(e, 3.17);
    e.command({ type: 'sync', deck: 1, on: true });
    e.command({ type: 'play', deck: 1 });
    render(e, 4);
    let worst = 0;
    const { l } = render(e, 20, () => (worst = Math.max(worst, Math.abs(e.state().phase))));
    assert.ok(worst * (60000 / a) < 6, `${a}/${b}: engine sees ${worst * (60000 / a)} ms`);
    // Listen to each deck alone from the same moment and compare click times.
    const solo = async (x) => {
      const f = await newEngine();
      f.command({ type: 'load', deck: 0, song: song({ ...drums, bpm: a, seconds: 90 }) });
      f.command({ type: 'load', deck: 1, song: song({ ...drums, bpm: b, first: 0.41, seconds: 90 }) });
      f.command({ type: 'xfade', value: x });
      f.command({ type: 'play', deck: 0 });
      render(f, 3.17);
      f.command({ type: 'sync', deck: 1, on: true });
      f.command({ type: 'play', deck: 1 });
      render(f, 4);
      return clicks(render(f, 20).l);
    };
    const [ca, cb] = [await solo(0), await solo(1)];
    const few = ca.length < cb.length ? ca : cb;
    const many = few === ca ? cb : ca;
    for (const t of few) {
      const near = many.reduce((m, x) => Math.min(m, Math.abs(x - t)), 1e9);
      assert.ok(ms(near) < 6, `${a}/${b}: beats ${ms(near)} ms apart`);
    }
    assert.ok(l.length);
  }
});

test('sync on a deck that is already playing lines it up at once', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ ...drums, bpm: 128 }) });
  e.command({ type: 'load', deck: 1, song: song({ ...drums, bpm: 122 }) });
  e.command({ type: 'play', deck: 0 });
  render(e, 1.1);
  e.command({ type: 'play', deck: 1, quantize: false });
  render(e, 1.3);
  e.command({ type: 'sync', deck: 1, on: true });
  render(e, 1.5);
  assert.ok(Math.abs(e.state().phase) < 0.01, `phase ${e.state().phase}`);
});

test('a pressed play waits for the other deck’s beat', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ ...drums, bpm: 100 }) });
  e.command({ type: 'load', deck: 1, song: song({ ...drums, bpm: 100 }) });
  e.command({ type: 'play', deck: 0 });
  render(e, 1.0); // 1.67 beats in
  e.command({ type: 'play', deck: 1 });
  assert.equal(e.state().decks[1].armed, true);
  render(e, 1);
  assert.ok(Math.abs(e.state().phase) < 0.002, `phase ${e.state().phase}`);
});
