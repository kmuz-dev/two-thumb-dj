import test from 'node:test';
import assert from 'node:assert/strict';
import { SR, clicks, newEngine, render, rms, song, tone } from './helpers.js';

const ms = (samples) => (samples / SR) * 1000;
const drums = { parts: [0, 1, 0, 0] };

test('a deck plays at the right speed, and clicks land on the grid', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ ...drums, bpm: 120 }) });
  e.command({ type: 'play', deck: 0 });
  const { l } = render(e, 10);
  const c = clicks(l);
  assert.ok(c.length >= 19, `clicks ${c.length}`);
  for (let i = 1; i < c.length; i++) assert.ok(Math.abs(ms(c[i] - c[i - 1]) - 500) < 1.5, `gap ${ms(c[i] - c[i - 1])}`);
  // The reported position must match what is heard.
  const pos = e.decks[0].now;
  assert.ok(Math.abs(pos - (0.25 * SR + 10 * SR)) < 200, `pos ${pos}`);
  for (const x of c) {
    const late = ms(x - 64) % 500; // 64 samples of limiter delay
    assert.ok(Math.min(late, 500 - late) < 1.5, `beat heard ${late} ms off the grid`);
  }
});

test('key lock holds the pitch when tempo changes by 6%', async () => {
  for (const rate of [0.94, 1.06]) {
    const e = await newEngine();
    e.command({ type: 'load', deck: 0, song: song({ parts: [1, 0, 0, 0] }) });
    e.command({ type: 'tempo', deck: 0, rate });
    e.command({ type: 'play', deck: 0 });
    const { l } = render(e, 6);
    let best = 0;
    let at = 0;
    for (let c = -12; c <= 12; c += 0.5) {
      const v = tone(l, 440 * 2 ** (c / 1200), SR, 6 * SR);
      if (v > best) [best, at] = [v, c];
    }
    assert.ok(Math.abs(at) < 5, `${rate}: off by ${at} cents`);
    assert.ok(Math.abs(e.decks[0].now / SR - (0.25 + 6 * rate)) < 0.01);
  }
});

test('key lock off lets the pitch follow the speed', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ parts: [1, 0, 0, 0] }) });
  e.command({ type: 'keylock', deck: 0, on: false });
  e.command({ type: 'tempo', deck: 0, rate: 1.1 });
  e.command({ type: 'play', deck: 0 });
  const { l } = render(e, 3);
  assert.ok(tone(l, 484, SR, 3 * SR) > 0.1);
  assert.ok(tone(l, 440, SR, 3 * SR) < 0.01);
});

test('a loop keeps perfect time over many repeats and does not click', async () => {
  for (const beats of [4, 1, 0.5]) {
    const e = await newEngine();
    e.command({ type: 'load', deck: 0, song: song({ ...drums, bpm: 125 }) });
    e.command({ type: 'play', deck: 0 });
    render(e, 0.05);
    e.command({ type: 'loop', deck: 0, beats });
    const { l } = render(e, 32);
    const c = clicks(l);
    const spb = (SR * 60) / 125;
    const step = Math.min(1, beats) * spb;
    const drift = c.at(-1) - c[0] - Math.round((c.at(-1) - c[0]) / step) * step;
    assert.ok(Math.abs(ms(drift)) < 1.5, `${beats} beats drifted ${ms(drift)} ms`);
    for (let i = 1; i < c.length; i++) {
      const g = c[i] - c[i - 1];
      assert.ok(Math.abs(ms(g - Math.round(g / step) * step)) < 2, `${beats}: uneven gap ${ms(g)}`);
    }
  }
});

test('jumps, loops, stem taps and pauses make no clicks in a steady tone', async () => {
  const e = await newEngine();
  // 441 Hz and 1-beat = 0.5 s: a whole number of cycles, so a perfect jump is inaudible.
  const s = song({ bpm: 120, parts: [0, 0, 0, 0] });
  for (let i = 0; i < s.length; i++) s.data[i] = s.data[s.length + i] = Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / SR));
  e.command({ type: 'load', deck: 0, song: s });
  e.command({ type: 'play', deck: 0 });
  const acts = [
    [400, { type: 'beatjump', beats: 4 }],
    [900, { type: 'beatjump', beats: -8 }],
    [1300, { type: 'loop', beats: 1 }],
    [2300, { type: 'loop', beats: 0 }],
    [2600, { type: 'roll', beats: 0.25 }],
    [3000, { type: 'roll', beats: 0 }],
    [3300, { type: 'seek', pos: 10 * SR }],
  ];
  const { l } = render(e, 12, (b) => acts.forEach(([at, c]) => at === b && e.command({ deck: 0, ...c })));
  // Remove the tone and look at what is left: a click is a burst in the second difference.
  let worst = 0;
  const w = (2 * Math.PI * 440) / SR;
  for (let i = SR / 2; i < l.length - 2; i++) worst = Math.max(worst, Math.abs(l[i + 1] - 2 * Math.cos(w) * l[i] + l[i - 1]));
  assert.ok(worst < 0.004, `residue ${worst}`);
  let min = 1;
  for (let i = SR / 2; i + 441 < l.length; i += 441) min = Math.min(min, rms(l, i, i + 441));
  assert.ok(min > 0.1, `a hole in the sound: ${min}`);
});

test('solo vocal leaves only the vocal within a tenth of a second', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song() });
  e.command({ type: 'play', deck: 0 });
  render(e, 2);
  for (const stem of [1, 2, 3]) e.command({ type: 'stem', deck: 0, stem, value: 0 });
  render(e, 0.1);
  const { l } = render(e, 2);
  assert.ok(tone(l, 440) > 0.12);
  assert.ok(tone(l, 60) < 0.0005 && tone(l, 1000) < 0.0005);
});

test('all stems on gives back the original song', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ parts: [1, 0, 1, 1] }) });
  e.command({ type: 'play', deck: 0 });
  const { l } = render(e, 4);
  for (const [hz, amp] of [[440, 0.15], [60, 0.15], [1000, 0.1]]) {
    const v = tone(l, hz, SR, 3 * SR) / 0.9;
    assert.ok(Math.abs(20 * Math.log10(v / amp)) < 0.5, `${hz} Hz: ${v} against ${amp}`);
  }
});

test('low cut removes at least 24 dB at 60 Hz and leaves the mids', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song() });
  e.command({ type: 'play', deck: 0 });
  const before = render(e, 3).l;
  e.command({ type: 'eq', deck: 0, band: 0, value: 0 });
  render(e, 0.2);
  const after = render(e, 3).l;
  assert.ok(20 * Math.log10(tone(after, 60) / tone(before, 60, SR)) < -24);
  assert.ok(Math.abs(20 * Math.log10(tone(after, 1000) / tone(before, 1000, SR))) < 1);
});

test('a roll returns to where the song would have been', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song() });
  e.command({ type: 'play', deck: 0 });
  render(e, 2);
  e.command({ type: 'roll', deck: 0, beats: 0.5 });
  render(e, 1.7);
  e.command({ type: 'roll', deck: 0, beats: 0.25 });
  render(e, 0.4);
  e.command({ type: 'roll', deck: 0, beats: 0 });
  render(e, 1);
  const expected = 0.25 + (Math.ceil((2 * SR) / 128) + Math.ceil((1.7 * SR) / 128) + Math.ceil((0.4 * SR) / 128) + Math.ceil(SR / 128)) * (128 / SR);
  assert.ok(Math.abs(e.decks[0].now / SR - expected) < 0.003, `${e.decks[0].now / SR} against ${expected}`);
});

test('the brake slows to a stop', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song() });
  e.command({ type: 'play', deck: 0 });
  render(e, 1);
  e.command({ type: 'brake', deck: 0, beats: 2 });
  render(e, 1.5);
  assert.equal(e.decks[0].playing, false);
  assert.ok(e.decks[0].now / SR < 1.25 + 0.9);
  e.command({ type: 'play', deck: 0 });
  assert.ok(rms(render(e, 1).l) > 0.05, 'plays again afterwards');
});

test('split sends the crowd left and the cue right', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song({ parts: [1, 0, 0, 0] }) });
  e.command({ type: 'load', deck: 1, song: song({ parts: [0, 0, 0, 1] }) });
  e.command({ type: 'split', on: true });
  e.command({ type: 'cue', deck: 1, on: true });
  e.command({ type: 'play', deck: 0 });
  e.command({ type: 'play', deck: 1, quantize: false });
  const { l, r } = render(e, 3);
  assert.ok(tone(l, 440, SR) > 0.1 && tone(l, 1000, SR) < 0.001);
  assert.ok(tone(r, 1000, SR) > 0.05 && tone(r, 440, SR) < 0.001);
});

test('the limiter never lets two loud decks pass full scale', async () => {
  const e = await newEngine();
  for (const d of [0, 1]) {
    e.command({ type: 'load', deck: d, song: song({ gain: 4 }) });
    e.command({ type: 'play', deck: d, quantize: false });
  }
  e.command({ type: 'xfade', value: 0.5 });
  const { l } = render(e, 4);
  assert.ok(l.reduce((m, x) => Math.max(m, Math.abs(x)), 0) <= 0.9701);
});

test('a jump lands within 30 ms of the tap', async () => {
  const e = await newEngine();
  e.command({ type: 'load', deck: 0, song: song() });
  e.command({ type: 'play', deck: 0 });
  render(e, 1);
  const before = e.decks[0].now;
  let blocks = 0;
  e.command({ type: 'beatjump', deck: 0, beats: 8 });
  while (e.decks[0].now < before + SR && blocks < 100) {
    render(e, 128 / SR);
    blocks++;
  }
  assert.ok(ms(blocks * 128) < 30, `${ms(blocks * 128)} ms`);
});
