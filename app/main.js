import { Audio, SR, getJson } from './audio.js';
import { Waves } from './waves.js';
import { suggest, tempoShift } from './suggest.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const LETTER = ['A', 'B'];
const keyName = (k) => k.name.replace('♭', 'b').replace('♯', '#'); // the typeface has no music signs
const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15L20 12z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5h4.5v15H6zM13.500 4.500H18v15h-4.500z"/></svg>',
};

const audio = new Audio();
let waves;
let songs = [];
const deck = [newDeck(), newDeck()];
const queue = [];
const played = new Set();
const ui = { tab: 'Fits', free: -1, mood: 'keep', page: ['play', 'play'], recording: false, snap: true, split: false };

function newDeck() {
  return { song: null, loading: 0, ticket: 0, loopSize: 4, fix: {}, cues: [], sungTo: 0 };
}

// --- things the browser remembers: grid fixes and the DJ's own cues -------
const memory = {
  read(id) {
    try {
      return JSON.parse(localStorage.getItem(`song:${id}`)) ?? {};
    } catch {
      return {};
    }
  },
  write(id, patch) {
    try {
      localStorage.setItem(`song:${id}`, JSON.stringify({ ...memory.read(id), ...patch }));
    } catch {
      /* private mode: the fix still works until the page closes */
    }
  },
};

let sayTimer;
function say(text, ms = 2600) {
  $('say').textContent = text;
  $('say').classList.add('on');
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => $('say').classList.remove('on'), ms);
}

const live = (i) => audio.state?.decks[i];
const send = (type, i, more = {}) => audio.send({ type, deck: i, ...more });
const gridOf = (i) => ({ bpm: deck[i].fix.bpm ?? deck[i].song.bpm, first: deck[i].fix.first ?? deck[i].song.first });

// --- pads -----------------------------------------------------------------
const stemPad = (n, name) => ({
  name, kind: 'stem', stem: n,
  lit: (d) => d.stems[n] > 0,
  down: (i, _, paint) => {
    const on = paint ?? !(live(i).stems[n] > 0);
    live(i).stems[n] = on ? 1 : 0; // show it now; the engine confirms
    send('stem', i, { stem: n, value: on ? 1 : 0 });
    return on;
  },
});
const loopName = (b) => (b >= 1 ? String(b) : `1/${1 / b}`);
const cuePad = (n) => ({
  name: (i) => deck[i].cues[n]?.name ?? 'Set cue',
  sub: (i) => (deck[i].cues[n] ? clock(deck[i].cues[n].t) : ''),
  empty: (i) => !deck[i].cues[n],
  down: (i, e) => {
    const D = deck[i];
    if (e?.shiftKey && D.cues[n]) {
      D.cues[n] = null;
      memory.write(D.song.id, { cues: D.cues });
    } else if (D.cues[n]) send('seek', i, { pos: D.cues[n].t * SR });
    else {
      const { bpm, first } = gridOf(i);
      const beat = 60 / bpm;
      const t = Math.max(0, first + Math.round((audio.heard(i) - first) / beat) * beat);
      D.cues[n] = { name: `Cue ${n + 1}`, t };
      memory.write(D.song.id, { cues: D.cues });
    }
  },
});
const PLAY = {
  name: (i) => (live(i)?.armed ? 'Ready' : ''),
  icon: (i) => (live(i)?.armed ? '' : live(i)?.playing ? 'pause' : 'play'),
  say: (i) => (live(i)?.playing ? 'Pause' : 'Play'),
  kind: 'play',
  lit: (d) => d.playing,
  wait: (d) => d.armed,
  down: (i) => send(live(i).playing || live(i).armed ? 'pause' : 'play', i),
};
const SYNC = { name: 'Sync', lit: (d) => d.sync, down: (i) => send('sync', i, { on: !live(i).sync }) };
const jump = (beats) => ({ name: beats < 0 ? 'Back' : 'Skip', sub: () => '4 beats', down: (i) => send('beatjump', i, { beats }) });

const PLAY_PAGE = [
  stemPad(0, 'Vocals'), stemPad(1, 'Drums'), stemPad(2, 'Bass'), stemPad(3, 'Music'),
  { name: 'Half', sub: () => 'loop', down: (i) => sizeLoop(i, 0.5) },
  {
    name: 'Loop', sub: (i) => `${loopName(live(i)?.loop?.beats ?? deck[i].loopSize)} ${(live(i)?.loop?.beats ?? deck[i].loopSize) === 1 ? 'beat' : 'beats'}`,
    lit: (d) => !!d.loop && d.slip === null,
    down: (i) => send('loop', i, { beats: live(i).loop ? 0 : deck[i].loopSize }),
  },
  { name: 'Double', sub: () => 'loop', down: (i) => sizeLoop(i, 2) },
  {
    name: 'Roll', sub: (i) => (deck[i].roll ? loopName(deck[i].roll) : 'hold'), hold: true, lit: (d) => d.slip !== null,
    down: (i) => roll(i, 0.5),
    move: (i, dx, dy) => roll(i, 2 ** clamp(-1 + Math.round((dx - dy) / 36) * -1, -3, 0)),
    up: (i) => {
      deck[i].roll = 0;
      send('roll', i, { beats: 0 });
    },
  },
  cuePad(0), cuePad(1), cuePad(2), cuePad(3),
];
const TRANSPORT = [[PLAY, SYNC, jump(-4), jump(4)], [jump(-4), jump(4), SYNC, PLAY]]; // play sits in the outer corner

const eqToKnob = (g) => (g <= 1 ? Math.sqrt(g) / 2 : 0.5 + (g - 1) / 2);
const knobToEq = (k) => (k <= 0.5 ? (k * 2) ** 2 : 1 + (k - 0.5) * 2);
const eqDial = (band, name) => ({
  name, dial: true, rest: 0.5,
  get: (i) => eqToKnob(live(i)?.eq[band] ?? 1),
  sub: (i) => dB(live(i)?.eq[band] ?? 1),
  set: (i, k) => send('eq', i, { band, value: knobToEq(k) }),
});
const dB = (g) => (g < 0.001 ? 'off' : `${Math.round(20 * Math.log10(g)) || 0} dB`);
const TONE_PAGE = [
  eqDial(0, 'Low'), eqDial(1, 'Mid'), eqDial(2, 'High'),
  {
    name: 'Tempo', dial: true, rest: 0.5,
    get: (i) => clamp(0.5 + ((live(i)?.rate ?? 1) - 1) / 0.32, 0, 1),
    sub: (i) => `${(live(i)?.rate ?? 1) >= 1 ? '+' : '-'}${Math.abs(((live(i)?.rate ?? 1) - 1) * 100).toFixed(1)}%`,
    set: (i, k) => send('tempo', i, { rate: 1 + (k - 0.5) * 0.32 }),
  },
  { name: 'Key down', down: (i) => send('key', i, { semitones: live(i).semitones - 1 }) },
  { name: 'Key up', sub: (i) => (live(i)?.semitones ? `now ${live(i).semitones > 0 ? '+' : ''}${live(i).semitones}` : ''), down: (i) => send('key', i, { semitones: live(i).semitones + 1 }) },
  { name: 'Key lock', lit: (d) => d.keyLock, down: (i) => send('keylock', i, { on: !live(i).keyLock }) },
  { name: 'Cue', sub: () => 'in ear', lit: (d) => d.cueOn, down: (i) => send('cue', i, { on: !live(i).cueOn }) },
  { name: 'Echo', sub: () => 'hold', hold: true, lit: (d) => d.echo, down: (i) => send('echo', i, { on: true }), up: (i) => send('echo', i, { on: false }) },
  { name: 'Brake', down: (i) => send('brake', i, { beats: 2 }) },
  { name: 'Push', sub: () => 'hold', hold: true, down: (i) => send('nudge', i, { amount: 1 }), up: (i) => send('nudge', i, { amount: 0 }) },
  { name: 'Drag', sub: () => 'hold', hold: true, down: (i) => send('nudge', i, { amount: -1 }), up: (i) => send('nudge', i, { amount: 0 }) },
];
const lowKill = { name: 'Low', lit: (d) => d.eq[0] > 0.05, down: (i) => send('eq', i, { band: 0, value: live(i).eq[0] > 0.05 ? 0 : 1 }) };
const filterDial = {
  name: 'Filter', dial: true, rest: 0.5, detent: true,
  get: (i) => (live(i)?.filter ?? 0) / 2 + 0.5,
  sub: (i) => ((f) => (Math.abs(f) < 0.02 ? 'off' : `${f < 0 ? 'low' : 'high'} ${Math.round(Math.abs(f) * 100)}`))(live(i)?.filter ?? 0),
  set: (i, k) => send('filter', i, { value: (k - 0.5) * 2 }),
};

const KEYS = [
  [['1', '2', '3', '4'], ['q', 'w', 'e', 'r'], ['a', 's', 'd', 'f'], ['z', 'x', 'c', 'v']],
  [['7', '8', '9', '0'], ['u', 'i', 'o', 'p'], ['j', 'k', 'l', ';'], ['m', ',', '.', '/']],
].map((side) => side.flat());
let drawn = []; // {pad, i, node, ...} for every pad on screen

function sizeLoop(i, by) {
  const now = live(i).loop?.beats ?? deck[i].loopSize;
  deck[i].loopSize = clamp(now * by, 0.125, 32);
  if (live(i).loop) send('loopsize', i, { beats: deck[i].loopSize });
}
function roll(i, beats) {
  if (deck[i].roll === beats) return;
  deck[i].roll = beats;
  send('roll', i, { beats });
}
function fixGrid(i, times, beats) {
  const g = gridOf(i);
  const bpm = g.bpm * times;
  if (bpm < 40 || bpm > 260) return say(`${Math.round(bpm)} BPM is outside the range the app can use.`);
  deck[i].fix = { bpm, first: g.first + (beats * 60) / bpm };
  memory.write(deck[i].song.id, { fix: deck[i].fix });
  send('grid', i, { bpm, first: deck[i].fix.first * SR });
  say('Beat grid changed. The app will remember it for this song.');
}

function makePad(pad, i, key) {
  const node = el('button', { type: 'button', className: `pad ${pad.kind ?? ''} ${pad.dial ? 'dial' : ''} ${LETTER[i].toLowerCase()}` });
  const icon = el('span');
  const name = el('span');
  const sub = el('small');
  node.append(icon, name, sub);
  if (key) node.append(el('kbd', { textContent: key.toUpperCase() }));
  const rec = { pad, i, node, icon, name, sub, last: {} };
  if (pad.dial) dial(rec);
  else press(rec);
  drawn.push(rec);
  return node;
}

function ready(i) {
  if (deck[i].song && live(i)?.loaded) return true;
  say(deck[i].loading ? `Deck ${LETTER[i]} is still loading.` : `Deck ${LETTER[i]} is empty. Tap Songs to load one.`);
  return false;
}

function press(rec) {
  const { pad, i, node } = rec;
  let from = null;
  rec.down = (e) => {
    if (from || !ready(i)) return false;
    from = { x: e?.clientX ?? 0, y: e?.clientY ?? 0 };
    node.classList.add('down');
    rec.paint = pad.down(i, e);
    return true;
  };
  rec.up = () => {
    if (!from) return;
    from = null;
    node.classList.remove('down');
    pad.up?.(i);
  };
  node.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    if (rec.down(e)) node.setPointerCapture(e.pointerId);
  });
  node.addEventListener('pointermove', (e) => {
    if (!from) return;
    pad.move?.(i, e.clientX - from.x, e.clientY - from.y);
    if (pad.kind !== 'stem') return;
    // Slide across the parts to switch them all the same way: one swipe leaves only the vocal.
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.pad.stem');
    const other = over && over !== node && drawn.find((r) => r.node === over && r.i === i);
    if (other && live(i).stems[other.pad.stem] > 0 !== rec.paint) other.pad.down(i, null, rec.paint);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(t, rec.up);
  // Keyboard users who tab to a pad press Enter or Space.
  node.addEventListener('click', (e) => {
    if (e.detail === 0 && rec.down()) setTimeout(rec.up, pad.hold ? 500 : 0);
  });
}

/** A value you drag from where you touch. Double tap puts it back. */
function dial(rec) {
  const { pad, i, node } = rec;
  let from = null;
  let tapped = 0;
  node.setAttribute('role', 'slider');
  node.setAttribute('aria-valuemin', 0);
  node.setAttribute('aria-valuemax', 100);
  if (pad.rest === 0.5) node.classList.add('mid');
  const put = (k) => {
    let v = clamp(k, 0, 1);
    if (Math.abs(v - pad.rest) < 0.035) v = pad.rest;
    pad.set(i, v);
  };
  node.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    if (!ready(i)) return;
    if (e.timeStamp - tapped < 300) return put(pad.rest);
    tapped = e.timeStamp;
    from = { x: e.clientX, y: e.clientY, k: pad.get(i) };
    node.setPointerCapture(e.pointerId);
    node.classList.add('down');
  });
  node.addEventListener('pointermove', (e) => {
    if (!from) return;
    const move = e.clientX - from.x - (e.clientY - from.y);
    if (Math.abs(move) > 2) put(from.k + move / 220);
  });
  const end = () => {
    from = null;
    node.classList.remove('down');
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(t, end);
  node.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
    if (by === undefined && e.key !== 'Home') return;
    e.preventDefault();
    e.stopPropagation();
    if (ready(i)) pad.set(i, by === undefined ? pad.rest : clamp(pad.get(i) + by, 0, 1));
  });
}

/** Let go of every held pad on a deck, because its pad is about to go away. */
function letGo(i) {
  drawn.forEach((r) => r.i === i && r.up?.());
}
function buildPads(i) {
  letGo(i);
  drawn = drawn.filter((r) => r.i !== i || r.fixed);
  const pads = [...(ui.page[i] === 'play' ? PLAY_PAGE : TONE_PAGE), ...TRANSPORT[i]]; // play and sync never leave
  $(`pads${LETTER[i]}`).replaceChildren(...pads.map((p, n) => makePad(p, i, KEYS[i][n])));
  coverPads();
}

function set(rec, key, value, apply) {
  if (rec.last[key] === value) return;
  rec.last[key] = value;
  apply(value);
}
const of = (x, i) => (typeof x === 'function' ? x(i) : x);

function paintPad(rec) {
  const { pad, i, node } = rec;
  const d = live(i);
  const on = !!(d?.loaded && deck[i].song);
  set(rec, 'name', of(pad.name, i), (v) => (rec.name.textContent = v));
  set(rec, 'sub', (on && pad.sub?.(i)) || '', (v) => (rec.sub.textContent = v));
  if (pad.icon) set(rec, 'icon', pad.icon(i), (v) => (rec.icon.innerHTML = ICON[v] ?? ''));
  if (pad.say) set(rec, 'say', `${pad.say(i)} deck ${LETTER[i]}`, (v) => node.setAttribute('aria-label', v));
  if (pad.lit) {
    set(rec, 'lit', on && !!pad.lit(d), (v) => {
      node.classList.toggle('lit', v);
      node.setAttribute('aria-pressed', v);
    });
  }
  if (pad.wait) set(rec, 'wait', on && !!pad.wait(d), (v) => node.classList.toggle('wait', v));
  if (pad.empty) set(rec, 'empty', pad.empty(i), (v) => node.classList.toggle('empty', v));
  if (pad.kind === 'stem') {
    const peak = on && d.playing ? Math.min(1, d.peaks[pad.stem] * 1.6) : 0;
    rec.level = Math.max(peak, (rec.level ?? 0) * 0.86);
    set(rec, 'level', rec.level.toFixed(2), (v) => node.style.setProperty('--level', v));
  }
  if (pad.dial) {
    const k = on ? pad.get(i) : pad.rest;
    const level = pad.rest === 0.5 ? (k - 0.5) * 2 : k;
    set(rec, 'level', level.toFixed(2), (v) => {
      node.style.setProperty('--level', v);
      node.setAttribute('aria-valuenow', Math.round(k * 100));
      node.setAttribute('aria-valuetext', pad.sub?.(i) ?? '');
      node.setAttribute('aria-label', `${of(pad.name, i)}, deck ${LETTER[i]}`);
    });
  }
}

// --- loading songs ---------------------------------------------------------
/** The deck the crowd does not hear. -1 when both are out loud. */
function freeDeck() {
  const loud = [0, 1].map((i) => !!live(i)?.audible);
  if (loud[0] && loud[1]) return -1;
  if (loud[0]) return 1;
  if (loud[1]) return 0;
  return !deck[0].song && !deck[0].loading ? 0 : !deck[1].song && !deck[1].loading ? 1 : audio.state?.xfade < 0.5 ? 1 : 0;
}
/** The deck to mix out of or match: the one the crowd heard first. */
const lead = () => audio.state?.lead ?? -1;
const leader = () => (lead() >= 0 ? lead() : deck[0].song ? 0 : deck[1].song ? 1 : -1);

async function load(id, i = freeDeck()) {
  if (i < 0) return say('Both decks are playing. Move the crossfader or stop one first.');
  const D = deck[i];
  if (D.loading && D.wanted === id) return;
  D.wanted = id;
  const mine = ++D.ticket;
  const known = memory.read(id);
  D.loading = 0.01;
  refresh();
  try {
    const song = await audio.load(i, id, known.fix, (p) => mine === D.ticket && (D.loading = p), () => {
      if (mine !== D.ticket) return false;
      if (live(i)?.audible) {
        say(`Deck ${LETTER[i]} is playing, so the new song was not loaded.`);
        return false;
      }
      return true;
    });
    if (!song) return;
    song.energy = songs.find((s) => s.id === id).energy; // only the list knows it: it compares songs
    if (audio.state?.transition) say('Transition stopped: a new song was loaded.');
    Object.assign(D, { song, fix: known.fix ?? {}, cues: known.cues ?? [0, 1, 2, 3].map((n) => song.cues[n] ?? null), loopSize: 4, roll: 0 });
    const q = queue.indexOf(id); // only a song that really loaded leaves the queue
    if (q >= 0) queue.splice(q, 1);
    waves.setSong(i, song);
    const other = live(1 - i);
    if (other?.playing && Math.abs(tempoShift(gridOf(i).bpm, gridOf(1 - i).bpm * other.rate)) <= 0.12) send('sync', i, { on: true });
    refresh();
  } catch (e) {
    if (mine === D.ticket) say(`Could not load that song. ${e.message}`, 5000);
  } finally {
    if (mine === D.ticket) {
      D.loading = 0;
      refresh();
    }
  }
}

function ideas(limit = 5) {
  const i = leader();
  if (i < 0) return [];
  const bpm = gridOf(i).bpm * (live(i)?.rate ?? 1);
  const skip = new Set([...played, deck[1 - i].song?.id]);
  return suggest(songs, { song: deck[i].song, bpm, t: audio.heard(i) }, { mood: ui.mood, played: skip, limit });
}
function nextUp() {
  if (queue.length) return { song: songs.find((s) => s.id === queue[0]), reasons: ['first in your queue'] };
  return ideas(1)[0];
}

// --- centre column ----------------------------------------------------------
const MIXES = [
  { kind: 'blend', name: 'Blend', sub: '8 bars' },
  { kind: 'cut', name: 'Cut', sub: 'next bar' },
  { kind: 'echo', name: 'Echo', sub: 'and swap' },
];
function mix(kind) {
  if (audio.state?.transition) return audio.send({ type: 'cancel' });
  const from = lead();
  if (from < 0) return say('Start a song first.');
  if (!ready(1 - from)) return;
  if (kind === 'blend' && Math.abs(gapBetween(from)) > 0.12) say('These tempos are far apart, so the beats will not match. Echo hides that.', 4000);
  audio.send({ type: 'transition', from, kind, bars: 8 });
}
function gapBetween(from) {
  return tempoShift(gridOf(1 - from).bpm, gridOf(from).bpm * (live(from)?.rate ?? 1));
}
let mixShown = '';
function paintMix() {
  const t = audio.state?.transition;
  const from = lead();
  const can = from >= 0 && !!deck[1 - from].song && !deck[1 - from].loading;
  const best = can ? (Math.abs(gapBetween(from)) > 0.12 ? 'echo' : 'blend') : '';
  const want = t ? 'busy' : `${can}${best}${from}`;
  const box = $('mix');
  if (want !== mixShown) {
    mixShown = want;
    box.classList.toggle('busy', !!t);
    if (t) box.replaceChildren(el('button', { type: 'button', className: 'cancel', onclick: () => mix() }, el('i'), el('span')));
    else {
      box.replaceChildren(
        ...MIXES.map((m) => el('button', { type: 'button', disabled: !can, className: best === m.kind ? 'best' : '', onclick: () => mix(m.kind) }, m.name, el('small', { textContent: m.sub }))),
      );
    }
  }
  if (t) {
    const name = MIXES.find((m) => m.kind === t.kind).name;
    const text = t.beatsLeft > 0 ? `${name} in ${Math.ceil(t.beatsLeft)}. Tap to stop` : `${name} to ${LETTER[t.to]}. Tap to stop`;
    if (box.dataset.text !== text) box.querySelector('span').textContent = box.dataset.text = text;
    box.querySelector('.cancel').style.setProperty('--level', clamp(t.progress, 0, 1).toFixed(3));
  } else box.dataset.text = '';
}

function slideFader() {
  const f = $('fader');
  let from = null;
  const span = () => f.clientWidth - 52;
  const put = (x) => audio.send({ type: 'xfade', value: clamp(x, 0, 1) });
  f.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const x = (e.clientX - f.getBoundingClientRect().left - 26) / span();
    const now = audio.state?.xfade ?? 0;
    const onKnob = Math.abs(x - now) * span() < 30;
    from = { x: e.clientX, v: onKnob ? now : clamp(x, 0, 1) };
    if (!onKnob) put(x);
    f.setPointerCapture(e.pointerId);
  });
  f.addEventListener('pointermove', (e) => from && put(from.v + (e.clientX - from.x) / span()));
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) f.addEventListener(t, () => (from = null));
}

function seekLanes() {
  [$('laneA'), $('laneB')].forEach((lane, i) => {
    let hold;
    const go = (x) => {
      const r = lane.getBoundingClientRect();
      send('seek', i, { pos: clamp((x - r.left) / r.width, 0, 0.999) * deck[i].song.duration * SR });
    };
    lane.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      if (!ready(i)) return;
      if (!live(i).audible) return go(e.clientX);
      // The crowd hears this deck, so a stray tap must not move it.
      say('Hold to jump: this deck is playing.', 1200);
      hold = setTimeout(() => go(e.clientX), 400);
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) lane.addEventListener(t, () => clearTimeout(hold));
    lane.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      if (ready(i)) send('beatjump', i, { beats: by });
    });
  });
}

// --- deck information -------------------------------------------------------
const info = [$('infoA'), $('infoB')].map((node, i) => {
  const parts = { name: el('span', { className: 'name' }), by: el('span', { className: 'by' }), bpm: el('span', { className: 'bpm' }), key: el('span'), left: el('span', { className: 'left' }), page: el('span') };
  node.append(el('span', {}, parts.name, parts.by), el('span', { className: 'nums' }, parts.bpm, parts.key), el('span', { className: 'foot' }, parts.left, parts.page));
  node.addEventListener('click', () => flip(i));
  return { node, parts, last: {} };
});
function flip(i) {
  ui.page[i] = ui.page[i] === 'play' ? 'tone' : 'play';
  buildPads(i);
}
function paintInfo(i) {
  const { parts, last } = info[i];
  const put = (k, v) => last[k] !== v && ((last[k] = v), (parts[k].textContent = v));
  const D = deck[i];
  if (D.loading) {
    put('name', 'Loading');
    put('by', `${Math.round(D.loading * 100)}%`);
  } else if (!D.song) {
    put('name', `Deck ${LETTER[i]}`);
    put('by', 'Tap Songs to load');
  } else {
    put('name', D.song.title);
    put('by', D.song.artist);
  }
  const d = live(i);
  const has = !!D.song && !!d;
  put('bpm', has ? (gridOf(i).bpm * d.rate).toFixed(1) : '');
  put('key', has && D.song.key ? `${D.song.key.camelot} ${keyName(D.song.key)}` : '');
  const left = has ? D.song.duration - audio.heard(i) : 0;
  put('left', has ? `-${clock(left)}` : '');
  const soon = has && d.playing && left < 30;
  if (last.soon !== soon) parts.left.classList.toggle('soon', (last.soon = soon));
  put('page', ui.page[i] === 'play' ? 'Tone' : 'Pads');
  if (last.label !== parts.name.textContent + ui.page[i]) {
    last.label = parts.name.textContent + ui.page[i];
    info[i].node.setAttribute('aria-label', `Deck ${LETTER[i]}, ${parts.name.textContent}. Show ${ui.page[i] === 'play' ? 'tone controls' : 'pads'}`);
  }
}

// --- songs drawer -----------------------------------------------------------
function openDrawer(open = !$('drawer').classList.contains('open')) {
  $('drawer').classList.toggle('open', open);
  $('drawer').inert = !open;
  $('songs').setAttribute('aria-expanded', open);
  coverPads();
  if (open) refresh();
}

/** The songs list hides the upper pads. The bottom row stays in view, so it stays live. */
function coverPads() {
  const open = $('drawer').classList.contains('open');
  for (const i of [0, 1]) {
    if (open) letGo(i);
    drawn.filter((r) => r.i === i && !r.fixed).forEach((r, n) => (r.node.inert = open && n < 12));
  }
  for (const id of ['nextrow', 'mix', 'tone']) $(id).inert = open;
}

function choices(options, current, pick) {
  return el('div', { className: 'choices' }, ...options.map(([value, text]) => {
    const b = el('button', { type: 'button', textContent: text, onclick: () => pick(value) });
    b.setAttribute('aria-pressed', value === current);
    return b;
  }));
}

function row(song, why) {
  const to = freeDeck();
  const queued = queue.includes(song.id);
  const on = deck.findIndex((d) => d.song?.id === song.id);
  const loadBtn = el('button', { type: 'button', className: `load ${to === 1 ? 'b' : 'a'}`, textContent: to < 0 ? 'Both on' : `To ${LETTER[to]}`, disabled: to < 0, onclick: () => load(song.id) });
  const queueBtn = el('button', { type: 'button', className: 'queue', textContent: queued ? 'Remove' : 'Queue', onclick: () => {
    if (queued) queue.splice(queue.indexOf(song.id), 1);
    else queue.push(song.id);
    refresh();
  } });
  loadBtn.setAttribute('aria-label', `Load ${song.title}${to < 0 ? '' : ` to deck ${LETTER[to]}`}`);
  queueBtn.setAttribute('aria-label', `${queued ? 'Remove' : 'Queue'} ${song.title}`);
  const power = el('span', { className: 'power', title: `Energy ${song.energy} of 10` }, el('i'));
  power.firstChild.style.width = `${song.energy * 10}%`;
  const note = on >= 0 ? `On deck ${LETTER[on]}` : why?.join(', ') || `${song.artist} · ${song.genre} · ${clock(song.duration)}`;
  return el('div', { className: `row ${played.has(song.id) ? 'played' : ''}` },
    el('span', {}, el('span', { className: 'name', textContent: song.title }), el('span', { className: 'why', textContent: note })),
    el('span', { className: 'bpm', textContent: Math.round(song.bpm * 10) / 10 }),
    el('span', { className: 'key', textContent: song.key?.camelot ?? '', title: song.key?.name ?? '' }),
    power, queueBtn, loadBtn);
}

function refresh() {
  const n = nextUp();
  $('next').firstChild.textContent = n?.song ? n.song.title : 'Next song';
  $('next').lastChild.textContent = n?.song ? `Load next: ${n.reasons.join(', ')}` : 'Load a song to see ideas';
  if (!$('drawer').classList.contains('open')) return;
  const genres = [...new Set(songs.map((s) => s.genre))].sort();
  const tabs = ['Fits', 'Queue', 'All', 'Decks', ...genres, 'Setup'];
  $('tabs').replaceChildren(el('button', { type: 'button', className: 'close', textContent: 'Close', onclick: () => openDrawer(false) }), ...tabs.map((t) => {
    const b = el('button', { type: 'button', textContent: { Fits: 'What fits', Queue: `Queue ${queue.length || ''}`, All: 'All songs', Decks: 'On decks' }[t] ?? t, onclick: () => {
      ui.tab = t;
      $('list').scrollTop = 0;
      refresh();
    } });
    b.setAttribute('aria-current', t === ui.tab);
    return b;
  }));
  const list = $('list');
  if (ui.tab === 'Setup') return list.replaceChildren(...setup());
  if (ui.tab === 'Decks') return list.replaceChildren(...[0, 1].map(songPage));
  if (ui.tab === 'Fits') {
    const got = ideas(5);
    list.replaceChildren(
      ...(got.length ? got.map((g) => row(g.song, g.reasons)) : [el('p', { className: 'none', textContent: 'Load a song and the best matches show here.' })]),
      choices([['cool', 'Calmer'], ['keep', 'Keep level'], ['lift', 'More energy']], ui.mood, (m) => ((ui.mood = m), ($('list').scrollTop = 0), refresh())),
    );
  } else if (ui.tab === 'Queue') {
    list.replaceChildren(...(queue.length ? queue.map((id) => row(songs.find((s) => s.id === id))) : [el('p', { className: 'none', textContent: 'The queue is empty. Tap Queue next to a song to line it up.' })]));
  } else list.replaceChildren(...songs.filter((s) => ui.tab === 'All' || s.genre === ui.tab).map((s) => row(s)));
}

/** Everything the analysis knows about the song on a deck, and the tools to correct its beats. */
function songPage(i) {
  const D = deck[i];
  const box = el('section', { className: `song ${LETTER[i].toLowerCase()}` });
  if (!D.song) {
    box.append(el('p', { className: 'none', textContent: `Deck ${LETTER[i]} is empty.` }));
    return box;
  }
  const s = D.song;
  const { bpm } = gridOf(i);
  const sung = s.vocals.reduce((n, [a, b]) => n + b - a, 0) / s.duration;
  const facts = [
    ['Length', clock(s.duration)],
    ['Tempo', `${bpm.toFixed(1)} BPM`],
    ['Key', s.key ? `${s.key.camelot}, ${keyName(s.key)}` : 'not clear'],
    ['Loudness', `${s.lufs.toFixed(1)} LUFS`],
    ['Energy', `${Math.round(s.energy)} of 10`],
    ['Bars', Math.floor(((s.duration - s.first) * bpm) / 240)],
    ['Sections', s.sections.length],
    ['Vocals', `${Math.round(sung * 100)}% of the song`],
  ];
  const graph = el('canvas');
  graph.setAttribute('role', 'img');
  graph.setAttribute('aria-label', `Song graph. Sections start at ${s.sections.map((x) => clock(x.start)).join(', ')}.`);
  const key = el('p', { className: 'legend' }, ...[['low', 'Lows'], ['mid', 'Mids'], ['high', 'Highs'], ['sung', 'Vocals']].map(([c, t]) => el('span', {}, el('i', { className: c }), t)), el('span', { textContent: 'Lines mark sections' }));
  const fix = (text, times, beats) => el('button', { type: 'button', textContent: text, onclick: () => (fixGrid(i, times, beats), refresh()) });
  box.append(
    el('h3', { textContent: `${LETTER[i]}: ${s.title}` }),
    graph, key,
    el('dl', {}, ...facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v })))),
    el('div', { className: 'choices' }, el('span', { textContent: 'Beats look wrong?' }), fix('Halve BPM', 0.5, 0), fix('Double BPM', 2, 0), fix('Beat 1 earlier', 1, -1), fix('Beat 1 later', 1, 1)),
  );
  requestAnimationFrame(() => waves.drawSong(i, graph));
  return box;
}

function setup() {
  const line = (label, ...x) => el('div', { className: 'set' }, ...x, el('span', { textContent: label }));
  const flip = (on, text, act) => {
    const b = el('div', { className: 'choices' }, el('button', { type: 'button', textContent: text, onclick: act }));
    b.firstChild.setAttribute('aria-pressed', on);
    return b;
  };
  return [
    line('Saves your mix as a WAV file when you stop.', flip(ui.recording, ui.recording ? 'Stop recording' : 'Record', record)),
    line('Jumps, loops and starts land on the beat.', flip(ui.snap, 'Snap to beat', () => {
      ui.snap = !ui.snap;
      audio.send({ type: 'quantize', on: ui.snap });
      refresh();
    })),
    line('Crowd in the left ear, the deck you Cue in the right.', flip(ui.split, 'Split headphones', () => {
      ui.split = !ui.split;
      audio.send({ type: 'split', on: ui.split });
      refresh();
    })),
    el('p', { className: 'note', textContent: 'Demo songs are Creative Commons. The credits are in library/CREDITS.md. Shift and a cue key clears that cue.' }),
  ];
}

async function record() {
  ui.recording = !ui.recording;
  if (ui.recording) audio.record(true);
  else {
    const blob = await audio.record(false);
    const a = el('a', { href: URL.createObjectURL(blob), download: `mix-${new Date().toISOString().slice(0, 16).replace(':', '')}.wav` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    say('Recording saved to your downloads.');
  }
  refresh();
}

// --- keyboard ----------------------------------------------------------------
function keyboard() {
  const held = new Map();
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? fade(e) : undefined;
    const k = e.key.length === 1 ? (e.code.startsWith('Digit') ? e.code.slice(5) : e.key.toLowerCase().replace(':', ';').replace('<', ',').replace('>', '.').replace('?', '/')) : e.key;
    const focused = document.activeElement?.closest('button,[role=slider]');
    if ((k === ' ' || k === 'Enter') && focused) return;
    document.body.classList.add('keys');
    if (k === 'Escape') return openDrawer(false);
    if (k === 'ArrowLeft' || k === 'ArrowRight') return fade(e);
    const covered = $('drawer').classList.contains('open'); // keys do only what you can see
    if (k === ' ' && covered) return e.preventDefault();
    if (k === ' ') return e.preventDefault(), mix($('mix').querySelector('.best')?.textContent.startsWith('Echo') ? 'echo' : 'blend');
    if (k === 'h') return openDrawer();
    if (k === 'n' && !covered) return $('next').click();
    if (k === 't') return flip(0);
    if (k === 'y') return flip(1);
    for (const i of [0, 1]) {
      const n = KEYS[i].indexOf(k);
      if (n < 0) continue;
      const rec = drawn.filter((r) => r.i === i && !r.fixed)[n];
      e.preventDefault();
      if (rec?.node.inert) return;
      if (rec?.down?.(e)) held.set(e.code, rec);
      else if (rec?.pad.dial) rec.node.focus();
    }
  });
  addEventListener('keyup', (e) => {
    held.get(e.code)?.up();
    held.delete(e.code);
  });
  addEventListener('blur', () => {
    held.forEach((r) => r.up());
    held.clear();
  });
  const fade = (e) => {
    e.preventDefault();
    audio.send({ type: 'xfade', value: clamp((audio.state?.xfade ?? 0) + (e.key === 'ArrowLeft' ? -0.08 : 0.08), 0, 1) });
  };
}

// --- each frame ----------------------------------------------------------------
let idea = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!audio.state) return;
  drawn.forEach(paintPad);
  paintInfo(0);
  paintInfo(1);
  paintMix();
  const f = $('fader');
  f.firstElementChild.style.transform = `translateX(${audio.state.xfade * (f.clientWidth - 52)}px)`;
  const xf = Math.round(audio.state.xfade * 100);
  if (f.dataset.v !== String(xf)) f.setAttribute('aria-valuenow', (f.dataset.v = xf));
  waves.draw([0, 1].map((i) => {
    const d = live(i);
    if (!deck[i].song || !d?.loaded) return null;
    const t = audio.heard(i);
    // A song counts as played once the crowd has heard 20 seconds of it.
    if (d.audible && !played.has(deck[i].song.id) && (deck[i].sungTo += 1 / 60) > 20) played.add(deck[i].song.id);
    return { t, rate: d.rate || 1, stems: d.stems, loop: d.loop && { start: d.loop.start / SR, end: d.loop.end / SR }, cues: deck[i].cues, ...gridOf(i) };
  }));
  if (now - idea > 2000) {
    idea = now;
    const n = nextUp();
    const free = freeDeck();
    if ((n?.song && $('next').firstChild.textContent !== n.song.title) || free !== ui.free) refresh();
    ui.free = free;
    [0, 1].forEach((i) => deck[i].song && $(`lane${LETTER[i]}`).setAttribute('aria-valuenow', Math.round((audio.heard(i) / deck[i].song.duration) * 100)));
  }
}

// --- opening -----------------------------------------------------------------
async function begin(genre) {
  $('intro').textContent = 'Getting your decks ready.';
  $('genres').inert = true;
  try {
    await audio.start();
  } catch (e) {
    $('genres').inert = false;
    $('intro').textContent = `The sound engine did not start. ${e.message}`;
    return;
  }
  $('booth').inert = false;
  $('start').classList.add('leaving');
  setTimeout(() => ($('start').hidden = true), 220);
  waves = new Waves($('waves'));
  requestAnimationFrame(frame);
  const own = songs.filter((s) => s.genre === genre).sort((a, b) => b.grid - a.grid);
  const first = own[0];
  const second = suggest(songs, { song: first, bpm: first.bpm, t: 0 })[0]?.song;
  await Promise.all([load(first.id, 0), second && load(second.id, 1)]);
  say('Press play on deck A, then tap Blend.', 5000);
}

async function open() {
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) document.body.classList.add('keys');
  [0, 1].forEach(buildPads);
  for (const [pad, i] of [[lowKill, 0], [filterDial, 0], [filterDial, 1], [lowKill, 1]]) {
    $('tone').append(makePad(pad, i));
    drawn.at(-1).fixed = true;
  }
  slideFader();
  seekLanes();
  keyboard();
  $('songs').onclick = () => openDrawer();
  $('next').onclick = () => {
    const n = nextUp();
    if (n?.song) load(n.song.id);
    else openDrawer(true);
  };
  audio.onEvent = (e) => {
    if (e.type === 'mixed') {
      say(`Deck ${LETTER[e.to]} is live.`);
      refresh();
    } else if (e.type === 'taken') say('You have the fader, so the app stopped its mix.');
  };
  audio.onBroken = (t) => say(t, 60000);
  document.addEventListener('visibilitychange', () => !document.hidden && audio.ctx?.state !== 'running' && audio.ctx?.resume());
  try {
    songs = await getJson('/library/index.json');
  } catch {
    songs = [];
  }
  if (!songs.length) {
    $('intro').textContent = 'There are no songs yet. Run tools/prepare.py with a song file, then reload this page.';
    return;
  }
  const genres = [...new Set(songs.map((s) => s.genre || 'Your songs'))].sort();
  songs.forEach((s) => (s.genre ||= 'Your songs'));
  $('genres').replaceChildren(...genres.map((g) => el('button', { type: 'button', textContent: g, onclick: () => begin(g) })));
}
open();
window.dj = { audio, deck, load, queue }; // for tests and the console
