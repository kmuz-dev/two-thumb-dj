// Plays a real mix from every genre through the engine, as the app would, and writes each to a WAV.
// Usage: node tools/genre-mixes.mjs <out folder> [part] [of]   then test/check_mixes.py <out folder>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import makeWasm from '../vendor/signalsmith-stretch.mjs';
import { Engine } from '../engine/engine.js';
import { suggest } from '../app/suggest.js';

const [out, part = 0, of = 1] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SR = 44100;
const songs = JSON.parse(readFileSync('library/index.json', 'utf8'));
const raw = new Map();

function song(meta) {
  if (!raw.has(meta.id)) {
    if (raw.size > 3) raw.delete(raw.keys().next().value);
    const data = new Int16Array(meta.length * 8);
    ['vocals', 'drums', 'bass', 'music'].forEach((stem, s) => {
      const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', `library/${meta.id}/${stem}.flac`, '-f', 's16le', '-'], { maxBuffer: 2 ** 30 });
      const x = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
      for (let i = 0; i < Math.min(meta.length, x.length / 2); i++) {
        data[s * 2 * meta.length + i] = x[i * 2];
        data[(s * 2 + 1) * meta.length + i] = x[i * 2 + 1];
      }
    });
    raw.set(meta.id, data);
  }
  return { sr: SR, length: meta.length, data: raw.get(meta.id), bpm: meta.bpm, first: meta.first * SR, gain: meta.gain, cue: meta.cue * SR };
}

/** One run. `hear`: 'both', or 0/1 to record a single deck with the same moves. */
async function run(a, b, kind, hear) {
  const e = await Engine.create(SR, makeWasm);
  e.command({ type: 'load', deck: 0, song: song(a) });
  e.command({ type: 'load', deck: 1, song: song(b) });
  const start = a.cues.find((c) => c.name === 'Peak')?.t ?? a.cue;
  e.command({ type: 'seek', deck: 0, pos: Math.min(start, a.duration - 90) * SR });
  e.command({ type: 'play', deck: 0 });
  const blocks = Math.round((SR * (kind === 'blend' ? 24 + (16 + 32) * (60 / a.bpm) : 24)) / 128);
  const pcm = new Int16Array(blocks * 256);
  const l = new Float32Array(128);
  const r = new Float32Array(128);
  const log = { overlap: [null, null], mixed: null, worstPhase: 0, slowest: 0 };
  if (hear !== 'both') e.side = (d) => (d === e.decks[hear] ? 1 : 0);
  for (let i = 0; i < blocks; i++) {
    if (i === Math.round((6 * SR) / 128)) e.command({ type: 'transition', from: 0, kind, bars: 8 });
    const t0 = performance.now();
    e.process(l, r);
    log.slowest = Math.max(log.slowest, performance.now() - t0);
    const t = (i * 128) / SR;
    if (e.decks[0].playing && e.decks[1].playing) {
      log.overlap[0] ??= t;
      log.overlap[1] = t;
      const p = e.state().phase;
      if (kind === 'blend' && t > log.overlap[0] + 1) log.worstPhase = Math.max(log.worstPhase, Math.abs(p) * (60000 / a.bpm));
    }
    if (e.events.length) log.mixed ??= t, (e.events.length = 0);
    for (let k = 0; k < 128; k++) {
      pcm[(i * 128 + k) * 2] = l[k] * 32767;
      pcm[(i * 128 + k) * 2 + 1] = r[k] * 32767;
    }
  }
  return { pcm, log };
}

function save(name, pcm) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(SR), '-ac', '2', '-i', '-', join(out, name)], { input: Buffer.from(pcm.buffer), maxBuffer: 2 ** 28 });
}

const genres = [...new Set(songs.map((s) => s.genre))].sort();
for (const [n, genre] of genres.entries()) {
  if (n % of !== Number(part)) continue;
  const a = songs.filter((s) => s.genre === genre).sort((x, y) => y.grid - x.grid)[0];
  const top = suggest(songs, { song: a, bpm: a.bpm, t: a.cue })[0];
  const b = top.song;
  const kind = top.mix;
  const row = { genre, a: a.title, b: b.title, bpmA: a.bpm, bpmB: b.bpm, shift: top.shift, kind, reasons: top.reasons };
  const slug = genre.toLowerCase().replace(/[^a-z]+/g, '-');
  const { pcm, log } = await run(a, b, kind, 'both');
  save(`${slug}.wav`, pcm);
  Object.assign(row, log);
  if (kind === 'blend') {
    save(`${slug}.a.wav`, (await run(a, b, kind, 0)).pcm);
    save(`${slug}.b.wav`, (await run(a, b, kind, 1)).pcm);
  }
  writeFileSync(join(out, `${slug}.json`), JSON.stringify(row));
  console.log(genre, '|', a.title, '>', b.title, '|', kind, '|', top.reasons.join(', '), '| engine phase', log.worstPhase.toFixed(1), 'ms');
}
