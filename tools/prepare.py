"""Turn songs into everything the app needs: analysis, drawing data and four stems.

    .venv/bin/python tools/prepare.py song.mp3 ["another song.m4a" ...]
    .venv/bin/python tools/prepare.py --list demo-songs.json     (a list with titles, genres, licences)
    .venv/bin/python tools/prepare.py --index                    (work out the cues and the list again)

Writes library/<id>/song.json and four FLAC stems, then rebuilds library/index.json.
Only add files you trust: they are opened by ffmpeg and other audio tools.
"""
import base64
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import warnings
from pathlib import Path

import numpy as np
import soundfile as sf

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / "library"
SR = 44100
PPS = 150  # drawing points per second
STEMS = ["vocals", "drums", "bass", "music"]
sys.path.insert(0, str(ROOT / "tools"))
from grid import fit_grid  # noqa: E402


def decode(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
        check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.copy()


class Models:
    """Loads each model once, when first needed."""

    def __init__(self):
        import torch
        self.torch = torch
        self.device = "mps" if torch.backends.mps.is_available() else "cpu"
        self._beats = self._demucs = None

    def beats(self, audio):
        if self._beats is None:
            from beat_this.inference import Audio2Beats
            self._beats = Audio2Beats(checkpoint_path="final0", device=self.device, dbn=False)
        return self._beats(audio.mean(0), SR)

    def separate(self, audio):
        from demucs.apply import apply_model
        torch = self.torch
        if self._demucs is None:
            from demucs.pretrained import get_model
            self._demucs = get_model("htdemucs").to(self.device).eval()
        m = self._demucs
        x = torch.tensor(audio)
        mean, std = x.mean(), x.std() + 1e-8
        with torch.no_grad():
            y = apply_model(m, ((x - mean) / std)[None], device=self.device, split=True, overlap=0.25)[0]
        y = (y * std + mean).cpu().numpy()
        part = {name: y[m.sources.index(name)] for name in ("vocals", "drums", "bass")}
        # "music" is whatever is left, so the four parts always add up to the original song.
        part["music"] = audio - part["vocals"] - part["drums"] - part["bass"]
        return part


def envelope(x, hop):
    n = x.shape[-1] // hop
    return np.sqrt((x[..., : n * hop].reshape(*x.shape[:-1], n, hop) ** 2).mean((-1,) if x.ndim == 1 else (-1, 0)))


def refine_anchor(drums, grid):
    """How far to move the grid (seconds) to sit on the drum hits. The beat detector only reports 20 ms steps.

    Looks at six parts of the song. If the feel shifts between parts, the grid goes in the middle.
    """
    x = drums.mean(0)
    x = x - np.convolve(x, np.ones(176) / 176, "same")  # the click of a hit, not its slow body
    hop = 88
    env = envelope(x, hop)
    rise = np.maximum(0, np.diff(env, prepend=0))
    t = np.arange(len(rise)) * hop / SR
    period = 60 / grid["bpm"]
    away = (t - grid["anchor"] + period / 2) % period - period / 2
    found = []
    for part in np.array_split(np.arange(len(t)), 6):
        near = part[np.abs(away[part]) < 0.035]
        hist, edges = np.histogram(away[near], bins=35, range=(-0.035, 0.035), weights=rise[near])
        hist = np.convolve(hist, np.ones(3) / 3, "same")
        if hist.max() > 2 * hist.mean() > 0:
            found.append(edges[hist.argmax()] + 0.001)
    return float((min(found) + max(found)) / 2) if len(found) > 2 else 0.0


def bar_line(grid, downs, sections):
    """Pick which beat starts a bar, then which bar starts a four-bar phrase."""
    period = 60 / grid["bpm"]
    votes = np.bincount(np.round((np.asarray(downs) - grid["anchor"]) / period).astype(int) % 4, minlength=4)
    first = grid["anchor"] + int(votes.argmax()) * period
    bars = np.round((np.array([s["start"] for s in sections[1:]]) - first) / (4 * period)).astype(int) % 4
    if len(bars):
        phrase = np.bincount(bars, minlength=4)
        first += int(phrase.argmax()) * 4 * period
    return float(first), float(votes.max() / max(1, votes.sum()))


NOTES = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}
NAMES = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"]


def key_of(mu):
    ranges = mu.get("key", {}).get("ranges", [])
    if not ranges:
        return None
    v = max(ranges, key=lambda r: r["range"]["duration"])["value"]
    tonic = v["tonic"]
    pc = (NOTES[tonic[0].lower()] + (1 if "harp" in tonic else -1 if "lat" in tonic else 0)) % 12
    minor = v["mode"] == "minor"
    major_pc = (pc + 3) % 12 if minor else pc
    number = (major_pc * 7 + 7) % 12 + 1  # C major is 8B
    return dict(name=NAMES[pc] + (" minor" if minor else " major"), camelot=f"{number}{'A' if minor else 'B'}")


def bands(audio):
    """Low, mid and high loudness for each drawing point."""
    from numpy.fft import rfft
    hop = SR // PPS
    size = 2048
    mono = np.pad(audio.mean(0), (size // 2, size))
    n = audio.shape[1] // hop
    win = np.hanning(size)
    f = np.fft.rfftfreq(size, 1 / SR)
    masks = [f < 200, (f >= 200) & (f < 2500), f >= 2500]
    out = np.zeros((3, n))
    for a in range(0, n, 2000):
        idx = np.arange(a, min(n, a + 2000))
        spec = np.abs(rfft(mono[idx[:, None] * hop + np.arange(size)] * win, axis=1)) ** 2
        for b, m in enumerate(masks):
            out[b, idx] = np.sqrt(spec[:, m].sum(1))
    return out


def pack(x, top):
    """0..1 curve as base64 bytes, with a gentle curve so quiet parts stay visible."""
    v = np.clip(x / max(top, 1e-6), 0, 1) ** 0.7
    return base64.b64encode((v * 255).astype(np.uint8).tobytes()).decode()


def vocal_ranges(vocals, mix, bar, first, duration):
    """Bars where the voice is clearly present."""
    env = envelope(vocals, SR // 20)
    level = envelope(mix, SR // 20)
    on = env > max(0.012, 0.18 * np.quantile(level, 0.8))
    out = []
    b = int(np.floor(-first / bar))
    while first + b * bar < duration:
        a, z = max(0, first + b * bar), min(duration, first + (b + 1) * bar)
        part = on[int(a * 20): int(z * 20)]
        if len(part) and part.mean() > 0.25:
            if out and out[-1][1] >= a - 0.01:
                out[-1][1] = z
            else:
                out.append([a, z])
        b += 1
    return [[round(a, 3), round(z, 3)] for a, z in out]


def cue_points(song, part_level, drum_level):
    """Four useful places to start: first beat, first vocal, biggest section, way out."""
    bar = 240 / song["bpm"]
    first, dur = song["first"], song["duration"]
    snap = lambda t: first + round((t - first) / bar) * bar
    loud = np.where(part_level > 0.05 * part_level.max())[0]
    start = first + np.ceil((loud[0] / PPS - 0.06 - first) / bar) * bar
    # A quiet opening would leave a hole in a mix, so begin where the band and the drums are really playing.
    n = int(4 * bar * PPS)
    ahead = lambda x, t: x[max(0, int(t * PPS)): int(t * PPS) + n].mean()
    full, hit = np.median(part_level[part_level > 0]), np.median(drum_level[drum_level > 0])
    for k in range(int(0.35 * dur / bar)):
        if ahead(part_level, start + k * bar) > 0.6 * full and ahead(drum_level, start + k * bar) > 0.5 * hit:
            start += k * bar
            break
    cues = [dict(name="Start", t=max(0.0, start))]
    if song["vocals"]:
        cues.append(dict(name="Vocal", t=max(0.0, snap(song["vocals"][0][0]))))
    big = [s for s in song["sections"] if s["start"] > dur * 0.12 and s["end"] - s["start"] > 4 * bar]
    if big:
        cues.append(dict(name="Peak", t=max(big, key=lambda s: s["energy"])["start"]))
    late = [s for s in song["sections"] if s["start"] > dur * 0.6 and dur - s["start"] > 6 * bar]
    cues.append(dict(name="Out", t=late[-1]["start"] if late else snap(dur - 17 * bar)))
    seen = []
    for c in cues:
        if 0 <= c["t"] < dur and all(abs(c["t"] - s["t"]) > bar / 2 for s in seen):
            seen.append(dict(name=c["name"], t=round(float(c["t"]), 4)))
    return seen


def prepare(path, meta, models):
    path = Path(path)
    sid = meta.get("id") or re.sub(r"[^a-z0-9]+", "-", path.stem.lower()).strip("-")[:40] + "-" + hashlib.sha1(path.read_bytes()).hexdigest()[:6]
    out = LIB / sid
    audio = decode(path)
    if not 20 < audio.shape[1] / SR < 900:
        raise ValueError("songs must last between 20 seconds and 15 minutes")
    duration = audio.shape[1] / SR
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "song.wav"
        sf.write(wav, audio.T, SR, subtype="PCM_16")
        subprocess.run([str(ROOT / "tools" / "apple-mu"), tmp, str(wav)], check=True)
        mu = json.loads((Path(tmp) / "song.json").read_text())
    beats, downs = models.beats(audio)
    grid = fit_grid(beats)
    part = models.separate(audio)
    shift = refine_anchor(part["drums"], grid)
    grid["anchor"] += shift
    apple_sections = [dict(start=s["start"], end=s["start"] + s["duration"]) for s in mu["structure"]["sections"]]
    first, bar_agree = bar_line(grid, downs, apple_sections)
    bar = 240 / grid["bpm"]

    hop = SR // PPS
    env = {k: envelope(part[k], hop) for k in STEMS}
    mix_env = envelope(audio, hop)
    drive = env["drums"] + env["bass"] + 0.5 * env["music"] + 0.5 * env["vocals"]
    sections = []
    for s in apple_sections:
        a = max(0.0, first + round((s["start"] - first) / bar) * bar)
        z = min(duration, first + round((s["end"] - first) / bar) * bar)
        if z - a < bar * 0.9:
            continue
        seg = drive[int(a * PPS): int(z * PPS)]
        sections.append(dict(start=round(a, 3), end=round(z, 3), energy=float(seg.mean()) if len(seg) else 0.0))
    top = max((s["energy"] for s in sections), default=1) or 1
    for s in sections:
        s["energy"] = round(s["energy"] / top, 2)

    lufs = float(mu["loudness"]["integrated"]["value"])
    peak = float(np.abs(audio).max())
    song = dict(
        id=sid, title=meta.get("title") or path.stem, artist=meta.get("artist", ""), genre=meta.get("genre", ""),
        licence=meta.get("licence", ""), source=meta.get("source", ""),
        licenceUrl=meta.get("licenceUrl", ""), page=meta.get("page", ""),
        duration=round(duration, 3), length=audio.shape[1], sr=SR,
        bpm=round(grid["bpm"], 4), first=round(first, 5), grid=round(grid["score"], 3), bars=round(bar_agree, 2),
        gridShiftMs=round(shift * 1000, 1), appleBpm=round(float(mu["rhythm"]["beatsPerMinute"]), 2),
        key=key_of(mu), lufs=round(lufs, 1), gain=round(float(min(2.0, 10 ** ((-14 - lufs) / 20))), 3), peak=round(peak, 3),
        vocals=vocal_ranges(part["vocals"], audio, bar, first, duration), sections=sections,
    )
    song["cues"] = cue_points(song, mix_env, env["drums"])
    song["cue"] = song["cues"][0]["t"] if song["cues"] else 0
    # How busy the drums are, how fast it is and how dense it is. Not checked against a dance floor.
    onsets = np.maximum(0, np.diff(np.log(env["drums"] + 1e-3)))
    song["_energy"] = [float(np.mean(onsets > 0.5) * PPS), float(np.clip(grid["bpm"], 80, 175)), float(np.quantile(drive, 0.7) * song["gain"])]

    bnd = bands(audio)
    song["wave"] = dict(
        pps=PPS,
        stems=[pack(env[k], np.quantile(mix_env, 0.995)) for k in STEMS],
        bands=[pack(b, np.quantile(b, 0.995)) for b in bnd],
    )
    out.mkdir(parents=True, exist_ok=True)
    scale = 1.0 / max(1.0, max(float(np.abs(p).max()) for p in part.values()))
    song["gain"] = round(song["gain"] / scale, 3)
    song["stemScale"] = scale
    for k in STEMS:
        sf.write(out / f"{k}.flac", (part[k] * scale).T, SR, subtype="PCM_16")
    (out / "song.json").write_text(json.dumps(song, ensure_ascii=False))
    return song


def rebuild_index():
    songs = [json.loads(p.read_text()) for p in sorted(LIB.glob("*/song.json"))]
    if songs:
        raw = np.array([s["_energy"] for s in songs])
        ranks = raw.argsort(0).argsort(0) / max(1, len(songs) - 1)
        for s, r in zip(songs, ranks @ [0.4, 0.25, 0.35]):
            s["energy"] = int(1 + round(9 * float(r)))
    keep = lambda s: {k: v for k, v in s.items() if k not in ("wave", "_energy", "stemScale")}
    (LIB / "index.json").write_text(json.dumps([keep(s) for s in songs], ensure_ascii=False))
    lines = ["# Demo song credits", "", "Each song is used under the licence shown. Stems and analysis were made from the original by this project.", ""]
    link = lambda text, url: f"[{text}]({url})" if url else text
    for s in songs:
        title = link(s["title"].replace("[", "(").replace("]", ")"), s.get("page"))
        licence = link(s["licence"] or "your own file", s.get("licenceUrl"))
        lines.append(f"- {title} by {s['artist'] or 'unknown'} ({s['genre'] or 'no genre'}). Licence: {licence}. Source: {s['source'] or 'local file'}.")
    (LIB / "CREDITS.md").write_text("\n".join(lines) + "\n")
    return songs


def main(argv):
    if argv[:1] == ["--index"]:
        for p in LIB.glob("*/song.json"):  # cue rules may have changed; the slow parts stay as they are
            song = json.loads(p.read_text())
            part = {k: sf.read(p.parent / f"{k}.flac", dtype="float32")[0].T for k in STEMS}
            song["cues"] = cue_points(song, envelope(sum(part.values()), SR // PPS), envelope(part["drums"], SR // PPS))
            song["cue"] = song["cues"][0]["t"]
            p.write_text(json.dumps(song, ensure_ascii=False))
        print(len(rebuild_index()), "songs in the library")
        return 0
    jobs = [(j["file"], j) for j in json.loads(Path(argv[1]).read_text())] if argv[:1] == ["--list"] else [(a, {}) for a in argv]
    if not jobs:
        print(__doc__)
        return 1
    LIB.mkdir(exist_ok=True)
    models, failed = Models(), 0
    for path, meta in jobs:
        if meta.get("id") and (LIB / meta["id"] / "song.json").exists():
            continue
        try:
            s = prepare(path, meta, models)
            print(f"{s['title'][:32]:32} {s['bpm']:7.2f} bpm  grid {s['grid']:.2f}  bars {s['bars']:.2f}  shift {s['gridShiftMs']:+.0f} ms  {s['key'] and s['key']['camelot']}  cues {[c['name'] for c in s['cues']]}", flush=True)
        except Exception as e:  # one bad file must not stop the rest
            failed += 1
            print(f"FAILED {path}: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    rebuild_index()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
