"""Unit tests for eval/paired.py and eval/ensemble_delta.py's argument parsing (no data)."""
from pathlib import Path

import numpy as np
import pytest

from eval import ensemble_delta as E
from eval import paired as P

C = 17


def logits_and_labels(n=600, seed=0, boost=1.0):
    rng = np.random.default_rng(seed)
    labels = rng.integers(0, C, size=n)
    z = rng.normal(0, 1, size=(n, C))
    z[np.arange(n), labels] += boost
    return z, labels, rng.integers(0, 120, size=n)


def test_an_arm_compared_with_itself_has_zero_deltas():
    z, y, g = logits_and_labels()
    p = P.calibrated(z, y)
    for v in P.compare(p, p, y, g, n_boot=50).values():
        assert v["delta"] == 0 and v["ci95"] == [0.0, 0.0]


def test_a_sharper_arm_beats_a_noisier_one():
    z, y, g = logits_and_labels(boost=1.0)
    better = z.copy()
    better[np.arange(len(y)), y] += 1.5
    d = P.compare(P.calibrated(z, y), P.calibrated(better, y), y, g, n_boot=200)
    assert d["macro_f1"]["delta"] > 0 and d["macro_f1"]["ci95"][0] > 0
    assert d["aurc"]["delta"] < 0


def test_candidate_spec_parsing():
    name, paths = E.parse_candidate("greedy3=a.npz,b.npz,c.npz")
    assert name == "greedy3" and paths == [Path("a.npz"), Path("b.npz"), Path("c.npz")]
    with pytest.raises(SystemExit):
        E.parse_candidate("no-equals-sign")
