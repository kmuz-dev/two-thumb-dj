import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parents[1] / "tools"))
from grid import fit_grid


class Grid(unittest.TestCase):
    def check(self, bpm, anchor, jitter=0.012, drop=0.1, n=600):
        rng = np.random.default_rng(1)
        beats = anchor + np.arange(n) * 60 / bpm
        beats = (beats + rng.normal(0, jitter, n))[rng.random(n) > drop]
        grid = fit_grid(np.round(beats, 2))
        self.assertAlmostEqual(grid["bpm"], bpm, delta=0.01)
        err = (grid["anchor"] - anchor + 30 / bpm) % (60 / bpm) - 30 / bpm
        self.assertLess(abs(err), 0.004)

    def test_whole_tempo(self):
        self.check(128, 0.31)

    def test_fractional_tempo(self):
        self.check(93.37, 0.12)

    def test_fast_tempo(self):
        self.check(174, 0.05)

    def test_song_that_speeds_up_scores_low(self):
        beats = np.cumsum(np.linspace(0.45, 0.56, 500))
        self.assertLess(fit_grid(beats)["score"], 0.6)


if __name__ == "__main__":
    unittest.main()
