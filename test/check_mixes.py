"""Listen to the rendered mixes without using anything the engine reports, and judge them.

    .venv/bin/python test/check_mixes.py <folder from tools/genre-mixes.mjs>

For each deck, at eight moments of the overlap, find which moment of the original song is
being heard by matching the audio. That gives each deck's place in its beat; the two must agree.
The song's own beat grid is checked against its drum hits in the same way (column "grid").
"""
import json
import sys
import warnings
from pathlib import Path

import numpy as np
import soundfile as sf

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[1]
SR = 44100
HOP = 44
FPS = SR / HOP  # curve points per second, close to one per millisecond
LIMIT = 15  # ms, from REQ-002


def attack(x, hop=HOP):
    """Curve of sudden rises. Differencing first favours clicks and snares over bass."""
    x = np.diff(x.mean(1), prepend=0)
    n = len(x) // hop
    env = np.log(np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-4)
    return np.maximum(0, np.r_[np.zeros(3), env[3:] - env[:-3]])


def original(song):
    """The song with and without its vocal: a blend mutes one vocal at a time."""
    part = {s: sf.read(ROOT / "library" / song["id"] / f"{s}.flac", dtype="float32")[0] for s in ("drums", "music", "vocals", "bass")}
    band = part["drums"] + part["music"] + part["bass"]
    return [attack(band + part["vocals"]), attack(band)]


def heard_at(deck, sources, t, guess, rate):
    return max((match_one(deck, s, t, guess, rate) for s in sources), key=lambda r: r[1])


def match_one(deck, source, t, guess, rate, window=5.0, reach=0.2):
    """Song position (seconds) that `deck` plays at time t, near `guess`. None if the match is unclear."""
    n = int(window * FPS)
    piece = deck[round(t * FPS): round(t * FPS) + n]
    lags = np.arange(-reach, reach, 0.001)
    where = (guess + lags[:, None] + np.arange(n) / FPS * rate) * FPS
    ok = where[:, 0] >= 0
    song = np.interp(where, np.arange(len(source)), source)
    p, s = piece - piece.mean(), song - song.mean(1, keepdims=True)
    score = np.where(ok, (s @ p) / (np.linalg.norm(s, axis=1) * np.linalg.norm(p) + 1e-9), -1)
    k = score.argmax()
    return (guess + lags[k], float(score[k])) if score[k] > 0.25 else (None, float(score[k]))


def grid_error(song):
    """Distance from the grid to the drum hits, in ms, over the whole song."""
    x = sf.read(ROOT / "library" / song["id"] / "drums.flac", dtype="float32")[0].mean(1)
    x = x - np.convolve(x, np.ones(176) / 176, "same")  # the click of a kick, not its slow body
    hop = 88
    n = len(x) // hop
    env = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1))
    rise = np.maximum(0, np.diff(env, prepend=0))
    beat = 60 / song["bpm"]
    off = (np.arange(n) * hop / SR - song["first"] + beat / 2) % beat - beat / 2
    near = np.abs(off) < 0.06
    h, e = np.histogram(off[near], 60, (-0.06, 0.06), weights=rise[near])
    return float(e[np.convolve(h, np.ones(3) / 3, "same").argmax()] * 1000 + 1)


def main(folder):
    songs = {s["title"]: s for s in json.loads((ROOT / "library/index.json").read_text())}
    bad = 0
    caught = tried = 0
    print(f"{'genre':19}{'beats apart (median, worst)':>28}{'match':>7}{'grids A, B':>14}{'quietest':>10}{'peak':>6}  verdict")
    for path in sorted(Path(folder).glob("*.json")):
        m = json.loads(path.read_text())
        a, b = songs[m["a"]], songs[m["b"]]
        x = sf.read(path.with_suffix(".wav"), dtype="float32")[0]
        hop = SR // 2  # shorter holes are part of some songs
        body = x[3 * SR:]
        lev = 20 * np.log10(np.sqrt((body[: len(body) // hop * hop].reshape(-1, hop, 2) ** 2).mean((1, 2))) + 1e-9)
        quiet, peak = lev.min() - np.median(lev), np.abs(x).max()
        t0, t1 = m["overlap"]
        deck = [attack(sf.read(path.with_suffix(s), dtype="float32")[0]) for s in (".a.wav", ".b.wav")]
        src = [original(a), original(b)]
        start = next((c["t"] for c in a["cues"] if c["name"] == "Peak"), a["cue"])
        start = min(start, a["duration"] - 90)  # as in genre-mixes.mjs
        beats = [60 / a["bpm"], 60 / b["bpm"]]
        fold = 2 ** round(np.log2(a["bpm"] / b["bpm"]))
        rate = [1.0, a["bpm"] / b["bpm"] / fold]
        gaps, match = [], []
        for t in np.linspace(t0 + 0.2, t1 - 5.2, 8):
            pa, sa = heard_at(deck[0], src[0], t, start + t, 1.0)
            pb, sb = heard_at(deck[1], src[1], t, b["cue"] + (t - t0) * rate[1], rate[1])
            match += [sa, sb]
            if pa is None or pb is None:
                continue
            # Beats of A against beats of B, wrapped to whichever beat is quicker.
            unit = min(1.0, fold)
            d = (pa - a["first"]) / beats[0] - (pb - b["first"]) / beats[1] * fold
            gaps.append((d - round(d / unit) * unit) * beats[0] * 1000)
        ga, gb = grid_error(a), grid_error(b)
        mid = float(np.median(gaps)) if gaps else np.nan
        worst = max(gaps, key=abs) if gaps else np.nan
        ok = m["mixed"] is not None and len(gaps) >= 4 and abs(worst) <= LIMIT and max(abs(ga), abs(gb)) <= LIMIT and quiet > -30 and peak <= 0.975
        tried += 1
        caught += any(abs(g + 60) > LIMIT for g in gaps)
        bad += not ok
        print(f"{m['genre']:19}{mid:>+14.1f}{worst:>+9.1f} of {len(gaps)}{np.median(match):>7.2f}{ga:>+8.0f}{gb:>+5.0f}{quiet:>8.1f}dB{peak:>6.2f}  {'ok' if ok else 'CHECK'}")
    print(f"{tried - bad} of {tried} pass. Control: with one deck moved 60 ms, {caught} of {tried} are caught.")
    return bool(bad)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
