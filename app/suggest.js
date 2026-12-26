// Which song next? Tempo decides first, key second, then energy and clashing vocals.

/** Smallest tempo change (as a fraction) that brings `bpm` to `target`, counting half and double time. */
export function tempoShift(bpm, target) {
  const r = Math.log2(target / bpm);
  return Math.pow(2, r - Math.max(-1, Math.min(1, Math.round(r)))) - 1;
}

/** 0 same key, 1 neighbour or relative, 2 a small lift, 3 clash. Codes are Camelot: 1A..12B. */
export function keyGap(a, b) {
  if (!a || !b) return 2;
  const [na, nb] = [parseInt(a), parseInt(b)];
  const [ma, mb] = [a.slice(-1), b.slice(-1)];
  const up = (nb - na + 12) % 12;
  if (ma === mb) return up === 0 ? 0 : up === 1 || up === 11 ? 1 : up === 2 || up === 7 ? 2 : 3;
  return up === 0 ? 1 : up === 1 || up === 11 ? 2 : 3;
}

const sings = (song, from, to) => song.vocals.some(([a, b]) => a < to && b > from);

/**
 * @param now {song, bpm (as heard), t (seconds into it)}
 * @param mood 'keep' | 'lift' | 'cool'
 * @returns best first: [{song, shift, score, reasons, mix}]
 */
export function suggest(songs, now, { mood = 'keep', played = new Set(), limit = 5 } = {}) {
  if (!(now.song.energy > 0)) throw new Error(`"${now.song.id}" has no energy score, so songs cannot be ranked`);
  const want = now.song.energy + { keep: 0, lift: 2, cool: -2 }[mood];
  return songs
    .filter((s) => s.id !== now.song.id && !played.has(s.id))
    .map((song) => {
      const shift = tempoShift(song.bpm, now.bpm);
      const off = Math.abs(shift);
      const gap = keyGap(now.song.key?.camelot, song.key?.camelot);
      const bars = (240 / song.bpm) * 16;
      const clash = sings(now.song, now.t, now.t + 40) && sings(song, song.cue, song.cue + bars);
      const score =
        100 -
        (off <= 0.03 ? off * 100 : off <= 0.06 ? 8 + off * 150 : off <= 0.12 ? 45 : 70) -
        [0, 4, 12, 22][gap] -
        Math.min(20, Math.abs(song.energy - want) * 3) -
        (clash ? 8 : 0) -
        (song.grid < 0.85 ? 10 : 0);
      const pct = Math.round(shift * 100);
      const reasons = [
        off > 0.12 ? 'different tempo' : pct === 0 ? 'same tempo' : `tempo ${pct > 0 ? '+' : '-'}${Math.abs(pct)}%`,
        ['same key', 'keys fit', 'key shift', 'keys clash'][gap],
      ];
      const de = song.energy - now.song.energy;
      if (de >= 2) reasons.push('more energy');
      if (de <= -2) reasons.push('calmer');
      if (clash) reasons.push('both have vocals');
      if (song.grid < 0.85) reasons.push('loose beat');
      return { song, shift, score, reasons, mix: off > 0.12 ? 'echo' : 'blend' };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
