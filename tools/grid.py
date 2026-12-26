"""Fit one steady beatgrid (tempo + first beat) to jittery detected beats.

A steady song's beats all share one phase at the right tempo. We score every
tempo near the detector's estimate by how well the phases agree (the length of
the mean phase vector, 0..1), so missed and extra beats do little harm.
"""
import numpy as np


def _score(beats, bpms):
    phase = np.exp(2j * np.pi * np.outer(bpms / 60.0, beats))
    return np.abs(phase.mean(axis=1))


def fit_grid(beats, span=0.06):
    """Return dict(bpm, anchor, score, residual_ms) for beat times in seconds."""
    beats = np.asarray(beats, float)
    if len(beats) < 16:
        raise ValueError("too few beats to fit a grid")
    rough = 60.0 / np.median((beats[8:] - beats[:-8]) / 8)
    length = beats[-1] - beats[0]
    # A tempo error of `step` BPM drifts step/60*length beats end to end; keep that near 1/20 beat.
    step = 60.0 / length / 20.0
    bpms = np.arange(rough * (1 - span), rough * (1 + span), step)
    best = bpms[np.argmax(_score(beats, bpms))]
    fine = np.linspace(best - step, best + step, 81)
    scores = _score(beats, fine)
    bpm, score = float(fine[np.argmax(scores)]), float(scores.max())
    # Producers type whole tempos: snap if it costs almost nothing.
    for whole in (round(bpm), round(bpm * 2) / 2):
        whole_score = float(_score(beats, np.array([whole]))[0])
        if abs(whole - bpm) < 0.06 and whole_score > score - 0.01:
            bpm, score = float(whole), whole_score
            break
    period = 60.0 / bpm
    offset = np.angle(np.exp(2j * np.pi * beats / period).mean()) / (2 * np.pi) * period
    residual = (beats - offset + period / 2) % period - period / 2
    return dict(bpm=bpm, anchor=float(offset % period), score=score,
                residual_ms=float(np.median(np.abs(residual)) * 1000))
