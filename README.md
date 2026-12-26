# Two-Thumb DJ

A two-deck DJ app made for a phone held sideways and played with two thumbs.
It runs in a browser on a Mac today.
The iPhone app is planned, not built.

![The app on a laptop: two decks, their waveforms meeting in the middle, and lit pads](docs/images/screen.jpg)

> **Paused on 2026-12-26.**
> The Mac version works.
> To pick it up again, start with [Where it stopped](#where-it-stopped).

## What it does

- Plays two songs in sync, with key lock, loops, rolls, cues, EQ, filter, echo and a brake.
- Splits each song into vocals, drums, bass and music. Slide across the four pads to leave only the vocal.
- Mixes for you when you ask: Blend, Cut or Echo. Move the crossfader and it hands the mix back.
- Suggests the next song by tempo, key and energy, and says why.
- Shows each song's graph, key, BPM, loudness, sections and vocals.
- Records your mix as a WAV file.

## Run it

You need Node, Python 3.12, [uv](https://docs.astral.sh/uv/) and ffmpeg.
Preparing songs also needs macOS 27 and Apple's Command Line Tools, because the analysis uses Apple's MusicUnderstanding framework.

The songs are not in this repo.
The second block below downloads 24 Creative Commons songs and splits them.
That downloads about 213 MB and takes about 1.5 GB of disk space, plus the Python packages and the models they download.

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
swiftc -O tools/apple-mu.swift -o tools/apple-mu
```

```bash
.venv/bin/python tools/fetch-demo.py
```

```bash
npm start
```

Open http://localhost:8940, pick a genre, press `Z` to play and Space to blend.

To add your own song, run `.venv/bin/python tools/prepare.py "song.mp3"` and reload the page.

## Tests

`npm test` runs the engine without a browser and checks the sound it makes.
It also checks the beat grid code in Python, so do the setup in the first block of [Run it](#run-it) first.
To run only the engine and app tests, which need nothing but Node, use `node --test test/*.test.js`.
With the demo songs in place, two more commands measure a real mix in every genre:

```bash
node tools/genre-mixes.mjs /tmp/mixes
```

```bash
.venv/bin/python test/check_mixes.py /tmp/mixes
```

On 2026-12-26, 16 of 18 genres passed.
The cumbia band drifts up to 17 ms from a steady beat.
The drum and bass mix had too few clear moments to judge.

## Where it stopped

- Next step: a thumb test on a real iPhone (WP-7.1 in [the work list](docs/pm/wbs.md)).
- Nobody has checked the sound on a phone. Each loaded song uses about 210 MB of memory, which may be too much.
- The requirements and design are still drafts. See the [gate log](docs/pm/README.md).
- Known problems and decisions are in [the RAID log](docs/pm/raid.md).

| Folder | What is in it |
|---|---|
| `engine/` | All the sound. No browser code, so tests can run it alone. |
| `app/` | The screen. |
| `tools/` | Song analysis, the demo download and the local server. |
| `test/` | Tests for the engine, the mixes and the beat grid. |
| `docs/` | The plan, the decisions and the first thumb test. |

## Credits

The demo songs belong to their artists. Song pages, exact licences and sources are in [library/CREDITS.md](library/CREDITS.md).
Many of them do not allow commercial use.
They come from the [FMA dataset](https://github.com/mdeff/fma).

Time stretching is [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) (MIT licence, in the file).
The typeface is Archivo (SIL Open Font License, in `app/archivo-OFL.txt`).
Song splitting uses [Demucs](https://github.com/adefossez/demucs) and beat tracking uses [Beat This!](https://github.com/CPJKU/beat_this).

## Licence

The project's own code is under the [MIT licence](LICENSE).
Anyone may use, change, share or sell it, as long as they keep the copyright notice.
This does not cover the demo songs or the typeface, which keep the licences listed above.
