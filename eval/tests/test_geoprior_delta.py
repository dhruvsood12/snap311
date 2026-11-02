"""Unit tests for eval/geoprior_delta.py on synthetic logits and lifts (no data, no images)."""
import numpy as np

from eval import geoprior_delta as G

C = 17


def synthetic(n=600, seed=0):
    rng = np.random.default_rng(seed)
    labels = rng.integers(0, C, size=n)
    logits = rng.normal(0, 1, size=(n, C))
    logits[np.arange(n), labels] += 1.0
    groups = rng.integers(0, 120, size=n)
    return logits, labels, groups


def test_zero_lift_gives_zero_deltas_with_zero_width_intervals():
    logits, labels, groups = synthetic()
    _, rows = G.paired_deltas(logits, np.zeros_like(logits), labels, groups, [0.5], n_boot=50)
    for name in G.METRICS:
        assert abs(rows[0][name]["delta"]) < 1e-9
        assert np.allclose(rows[0][name]["ci95"], 0.0, atol=1e-9)


def test_an_informative_lift_shows_a_positive_gain_that_excludes_zero():
    logits, labels, groups = synthetic()
    lift = np.zeros_like(logits)
    lift[np.arange(len(labels)), labels] = 1.5
    baseline, rows = G.paired_deltas(logits, lift, labels, groups, [1.0], n_boot=200)
    gain = rows[0]["macro_f1"]
    assert gain["delta"] > 0 and gain["ci95"][0] > 0
    assert rows[0]["aurc"]["delta"] < 0
    assert 0 < baseline["macro_f1"] < 1
