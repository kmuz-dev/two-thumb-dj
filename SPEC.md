# Design: Two-Thumb DJ

Requirements are in `docs/pm/requirements.md`. This file says how they are met.

## Shape

```
audio files ─> tools/prepare.py ─> library/<id>/{song.json, *.flac} ─> app (browser)
                                                                        │
                     screen (app/)  ── commands ──>  engine (engine/, audio thread)
                                    <── state ────
```

- `tools/` turns a song into analysis plus four stems. It runs before a party, never during one.
- `engine/` makes all sound. It has no browser code, so tests run the same engine in Node and inspect the samples.
- `app/` draws the screen and sends commands. It never touches audio samples while playing.

## Rules the engine keeps

1. The audio code never waits, reads files or allocates large memory.
2. Every jump is a crossfade between two voices, so jumps cannot click.
3. The song's stems add up to the exact original.
4. A song's grid is one tempo plus one first downbeat.
5. The leader keeps its tempo. The follower jumps once, then steers by at most 5%.
6. A transition only moves controls the DJ is not touching.

## Voices

A deck owns two voices per playback mode.
To jump, the idle voice starts early, warms up out of hearing, and fades in so the fade ends exactly on the target.
A drum hit on the target therefore keeps its attack.
Loops, cues, beat jumps, rolls and sync corrections all use this one mechanism.

Key lock on uses Signalsmith Stretch on eight channels at once, so the four stems stay together.
Key lock off, and the brake effect, use plain resampling.

## Signal path

stems -> stem gains -> song gain -> EQ (250 Hz, 2.5 kHz) -> filter -> fader and crossfader -> echo -> master limiter

## Song file

`song.json` holds: title, artist, licence, genre, duration, bpm, first downbeat, grid score, key, Camelot code, loudness, sections, vocal ranges, cue points, energy, and drawing data for the waveform.

## Threats

| Threat | Answer |
|---|---|
| Another device on the network opens the server | It listens on 127.0.0.1 only |
| A song's title contains HTML | The screen writes text, never HTML |
| A request asks for a file outside the project | The server resolves the path and refuses anything outside the app, engine, vendor and library folders |
| A crafted audio file attacks the analysis tools | Only add files you trust. This is a known limit. |
