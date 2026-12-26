// Draws both decks. Deck A grows up from the centre seam and deck B grows down,
// so matched kicks meet in the middle. Muted parts shrink away: you see what you hear.
const DPR = () => Math.min(2, window.devicePixelRatio || 1);
const COLOURS = [
  { stems: ['#f6efe2', '#f4775a', '#a4432c', '#f7ab91'], bands: ['#a4432c', '#f4775a', '#fbd3c4'], main: '#f4775a' },
  { stems: ['#f6efe2', '#4dbdb1', '#1f716b', '#a3dcd5'], bands: ['#1f716b', '#4dbdb1', '#c2e6e1'], main: '#4dbdb1' },
];
const ORDER = [2, 1, 3, 0]; // bass at the seam, vocals on the outside

export const decode = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class Waves {
  constructor(canvas) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.decks = [null, null];
    this.shown = [[1, 1, 1, 1], [1, 1, 1, 1]];
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * DPR());
    this.canvas.height = Math.round(r.height * DPR());
    this.over = Math.max(14, Math.round(this.h * 0.15));
    this.decks.forEach((d) => d && this.drawOverview(d));
  }

  setSong(i, song) {
    const d = { i, song, stems: song.wave.stems.map(decode), bands: song.wave.bands.map(decode), pps: song.wave.pps };
    this.decks[i] = d;
    this.shown[i] = [1, 1, 1, 1];
    this.drawOverview(d);
  }

  drawOverview(d) {
    const s = DPR();
    const [w, h] = [Math.max(1, Math.round(this.w * s)), Math.round(this.over * s)];
    d.map = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.bands(d, d.map.getContext('2d'), w, h, s);
  }

  /** The whole song in lows, mids and highs, with its sections and a strip where someone sings. */
  drawSong(i, canvas) {
    const d = this.decks[i];
    const r = canvas.getBoundingClientRect();
    if (!d || !r.width) return;
    const s = DPR();
    const [w, h] = [Math.round(r.width * s), Math.round(r.height * s)];
    Object.assign(canvas, { width: w, height: h });
    const c = canvas.getContext('2d');
    const x = (t) => (t / d.song.duration) * w;
    const strip = 7 * s;
    if (i === 1) c.translate(0, strip + 2 * s);
    this.bands(d, c, w, h - strip - 2 * s, s);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#17211f';
    d.song.sections.slice(1).forEach((p) => c.fillRect(x(p.start), 0, 2 * s, h));
    c.fillStyle = COLOURS[i].stems[0];
    d.song.vocals.forEach(([a, b]) => c.fillRect(x(a), i === 1 ? 0 : h - strip, Math.max(s, x(b) - x(a)), strip));
  }

  bands(d, c, w, h, s) {
    const n = d.bands[0].length;
    for (let x = 0; x < w; x += s) {
      const [a, b] = [Math.floor((x / w) * n), Math.max(Math.floor((x / w) * n) + 1, Math.floor(((x + s) / w) * n))];
      const v = d.bands.map((band) => {
        let sum = 0;
        for (let k = a; k < b; k++) sum += band[k];
        return sum / (b - a) / 255;
      });
      const total = v[0] + v[1] + v[2];
      let y = 0;
      v.forEach((part, k) => {
        const size = ((part / Math.max(1.6, total)) * h);
        c.fillStyle = COLOURS[d.i].bands[k];
        c.fillRect(x, d.i === 0 ? h - y - size : y, s, size);
        y += size;
      });
    }
  }

  /** view[i] = {t, rate, stems, loop:{start,end} in seconds, bpm, first, cues, playing} */
  draw(view) {
    const { c, w, h, over } = this;
    const s = DPR();
    c.setTransform(s, 0, 0, s, 0, 0);
    c.clearRect(0, 0, w, h);
    const seam = h / 2;
    const px = Math.max(70, w / 6.5); // pixels per heard second, the same for both decks
    view.forEach((v, i) => {
      const d = this.decks[i];
      if (!d || !v) return;
      this.lane(d, v, seam, h / 2 - over - 4, px, i === 0 ? -1 : 1);
      this.map(d, v, i === 0 ? 0 : h - over);
    });
    c.fillStyle = '#f6efe2';
    c.fillRect(w / 2 - 1, over + 2, 2, h - 2 * over - 4);
  }

  lane(d, v, seam, size, px, dir) {
    const { c, w } = this;
    const mid = w / 2;
    const shown = this.shown[d.i];
    v.stems.forEach((on, k) => (shown[k] += (on - shown[k]) * 0.25));
    const at = (t) => mid + ((t - v.t) / v.rate) * px;
    if (v.loop) {
      const [a, b] = [at(v.loop.start), at(v.loop.end)];
      c.fillStyle = COLOURS[d.i].main + '38';
      c.fillRect(a, dir < 0 ? seam - size : seam, b - a, size);
    }
    // Beats, with bar starts taller
    const beat = 60 / v.bpm;
    const half = (mid / px) * v.rate;
    c.fillStyle = '#b9c2ba';
    for (let b = Math.ceil((v.t - half - v.first) / beat); v.first + b * beat < v.t + half; b++) {
      const bar = ((b % 4) + 4) % 4 === 0;
      const tall = bar ? size : size * 0.16;
      c.globalAlpha = bar ? 0.42 : 0.6;
      c.fillRect(at(v.first + b * beat) - 0.5, dir < 0 ? seam - tall : seam, 1, tall);
    }
    c.globalAlpha = 1;
    const step = 2;
    const per = (step / px) * v.rate * d.pps;
    const paths = ORDER.map(() => new Path2D());
    // Columns stay glued to the song, so the picture slides without flicker.
    const firstCol = Math.floor(((v.t - half) * d.pps) / per);
    for (let col = firstCol; ; col++) {
      const x = at((col * per) / d.pps);
      if (x > w) break;
      const [a, b] = [Math.floor(col * per), Math.max(Math.floor(col * per) + 1, Math.floor((col + 1) * per))];
      if (b <= 0 || a >= d.stems[0].length) continue;
      let sum = 0;
      let square = 0;
      const vals = ORDER.map((k) => {
        let m = 0;
        for (let q = Math.max(0, a); q < b; q++) if (d.stems[k][q] > m) m = d.stems[k][q];
        const val = (m / 255) * shown[k];
        sum += val;
        square += val * val;
        return val;
      });
      if (sum < 0.01) continue;
      const total = Math.min(1, Math.sqrt(square)) * size * 0.96;
      let y = 0;
      vals.forEach((val, k) => {
        const part = (val / sum) * total;
        if (part > 0.2) paths[k].rect(x, dir < 0 ? seam - y - part : seam + y, step - 0.4, part);
        y += part;
      });
    }
    paths.forEach((p, k) => {
      c.fillStyle = COLOURS[d.i].stems[ORDER[k]];
      c.fill(p);
    });
    v.cues.forEach((cue, k) => {
      if (!cue) return;
      const x = at(cue.t);
      if (x < -10 || x > w) return;
      c.fillStyle = '#f6efe2';
      const y = dir < 0 ? seam - size : seam + size - 13;
      c.fillRect(x, dir < 0 ? seam - size : seam, 1.5, size);
      c.fillRect(x, y, 13, 13);
      c.fillStyle = '#17211f';
      c.font = '700 11px Archivo';
      c.fillText(String(k + 1), x + 3.5, y + 10.5);
    });
  }

  map(d, v, y) {
    const { c, w, over } = this;
    c.drawImage(d.map, 0, y, w, over);
    const x = (v.t / d.song.duration) * w;
    c.fillStyle = 'rgba(15,23,22,.62)';
    c.fillRect(0, y, x, over);
    c.fillStyle = '#17211f';
    d.song.sections.slice(1).forEach((s) => c.fillRect((s.start / d.song.duration) * w, y, 1.5, over));
    c.fillStyle = '#f6efe2';
    v.cues.forEach((cue) => cue && c.fillRect((cue.t / d.song.duration) * w - 1, y, 2, over * 0.35));
    c.fillRect(x - 1, y, 2, over);
  }
}
