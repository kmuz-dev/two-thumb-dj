// Everything between the screen and the audio thread: start-up, song files, commands, recording.
const SR = 44100;
const STEMS = ['vocals', 'drums', 'bass', 'music'];

export class Audio {
  constructor() {
    this.state = null;
    this.at = 0;
    this.onEvent = () => {};
    this.onBroken = () => {};
    this.tape = [];
    this.cache = new Map(); // song id -> song.json
  }

  /** Must be called from a tap: browsers block sound before one. */
  async start() {
    this.ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' });
    await this.ctx.audioWorklet.addModule('/app/worklet.js');
    this.node = new AudioWorkletNode(this.ctx, 'dj', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.onprocessorerror = () => this.onBroken('The sound engine stopped. Reload the page to start again.');
    const ready = new Promise((ok, no) => {
      this.node.port.onmessage = ({ data: m }) => {
        if (m.type === 'state') {
          this.state = m.state;
          this.at = m.at;
          m.events.forEach((e) => this.onEvent(e));
        } else if (m.type === 'tape') {
          this.tape.push(m.part);
          if (m.last) this.tapeDone?.();
        } else if (m.type === 'ready') ok();
        else if (m.type === 'broken') no(new Error(m.message));
      };
    });
    this.node.connect(this.ctx.destination);
    await this.ctx.resume();
    await ready;
  }

  send(command, transfer = []) {
    this.node?.port.postMessage(command, transfer);
  }

  /** Where the listener is in a deck's song right now, in seconds. */
  heard(i) {
    const d = this.state?.decks[i];
    if (!d) return 0;
    if (!d.playing) return d.pos / SR;
    const late = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    let t = d.pos / SR + (this.ctx.currentTime - late - this.at) * d.rate;
    if (d.loop) {
      const [a, b] = [d.loop.start / SR, d.loop.end / SR];
      if (t < a && d.pos / SR - t < b - a && d.beat > 0 && t > a - 0.2 && d.pos / SR < a + 0.2) t += b - a;
      else if (t >= b) t -= b - a;
    }
    return t;
  }

  async details(id) {
    if (!this.cache.has(id)) this.cache.set(id, await getJson(`/library/${id}/song.json`));
    return this.cache.get(id);
  }

  /** Load a song's four parts into a deck. `fix` holds the DJ's own grid corrections. */
  async load(deck, id, fix, onProgress, stillWanted) {
    const song = await this.details(id);
    const data = new Int16Array(song.length * 8);
    let done = 0;
    for (const pair of [[0, 1], [2, 3]]) {
      await Promise.all(
        pair.map(async (s) => {
          const res = await fetch(`/library/${id}/${STEMS[s]}.flac`);
          if (!res.ok) throw new Error(`The ${STEMS[s]} part of "${song.title}" is missing.`);
          const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
          for (let ch = 0; ch < 2; ch++) {
            const x = buf.getChannelData(ch);
            const at = (s * 2 + ch) * song.length;
            const n = Math.min(x.length, song.length);
            for (let i = 0; i < n; i++) data[at + i] = x[i] * 32767;
            await new Promise((ok) => setTimeout(ok));
          }
          onProgress(++done / 4);
        }),
      );
    }
    if (!stillWanted()) return null;
    const { bpm, first } = { ...song, ...fix };
    this.send(
      { type: 'load', deck, song: { sr: SR, length: song.length, data, bpm, first: first * SR, gain: song.gain, cue: song.cue * SR } },
      [data.buffer],
    );
    return song;
  }

  record(on) {
    if (on) {
      this.tape = [];
      this.send({ type: 'record', on: true });
      return null;
    }
    return new Promise((ok) => {
      this.tapeDone = () => ok(wav(this.tape));
      this.send({ type: 'record', on: false });
    });
  }
}

export async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function wav(parts) {
  const bytes = parts.reduce((n, p) => n + p.byteLength, 0);
  const h = new DataView(new ArrayBuffer(44));
  const text = (at, s) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  h.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, 2, true);
  h.setUint32(24, SR, true);
  h.setUint32(28, SR * 4, true);
  h.setUint16(32, 4, true);
  h.setUint16(34, 16, true);
  text(36, 'data');
  h.setUint32(40, bytes, true);
  return new Blob([h, ...parts], { type: 'audio/wav' });
}
export { SR };
