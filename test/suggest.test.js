import test from 'node:test';
import assert from 'node:assert/strict';
import { keyGap, suggest, tempoShift } from '../app/suggest.js';

const s = (id, bpm, camelot, extra = {}) => ({ id, bpm, key: { camelot }, energy: 5, vocals: [], cue: 0, grid: 1, ...extra });

test('tempo shift counts half and double time', () => {
  assert.ok(Math.abs(tempoShift(87, 174)) < 1e-9);
  assert.ok(Math.abs(tempoShift(100, 105) - 0.05) < 1e-9);
  assert.ok(Math.abs(tempoShift(120, 90)) > 0.2);
});
test('key wheel wraps from 12 to 1', () => {
  assert.equal(keyGap('12A', '1A'), 1);
  assert.equal(keyGap('8A', '8B'), 1);
  assert.equal(keyGap('8A', '8A'), 0);
  assert.equal(keyGap('8A', '2A'), 3);
});
test('tempo beats key, key breaks ties, played songs are left out', () => {
  const now = { song: s('now', 120, '8A'), bpm: 120, t: 0 };
  const list = [s('far-same-key', 95, '8A'), s('near-clash', 121, '2A'), s('near-same', 121, '8A'), s('played', 120, '8A')];
  const got = suggest(list, now, { played: new Set(['played']) }).map((x) => x.song.id);
  assert.deepEqual(got, ['near-same', 'near-clash', 'far-same-key']);
  assert.equal(suggest(list, now)[0].reasons.length >= 2, true);
});
test('two vocals at once push a song down, and mood changes the order', () => {
  const now = { song: s('now', 120, '8A', { vocals: [[0, 60]] }), bpm: 120, t: 0 };
  const list = [s('sung', 120, '8A', { vocals: [[0, 30]] }), s('beat', 120, '8A')];
  assert.equal(suggest(list, now)[0].song.id, 'beat');
  const two = [s('hot', 120, '8A', { energy: 8 }), s('cold', 120, '8A', { energy: 2 })];
  assert.equal(suggest(two, now, { mood: 'lift' })[0].song.id, 'hot');
  assert.equal(suggest(two, now, { mood: 'cool' })[0].song.id, 'cold');
});
test('a song without an energy score is refused, not ranked at random', () => {
  const now = { song: s('now', 120, '8A', { energy: undefined }), bpm: 120, t: 0 };
  assert.throws(() => suggest([s('x', 120, '8A')], now));
});
