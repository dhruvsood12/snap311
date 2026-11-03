import numpy as np
import pytest

from eval.preflight_final import agreement


def test_agreement_counts_top1_flips_and_logit_gaps():
    local = np.array([[2.0, 0.0], [0.0, 1.0], [1.0, 0.5]])
    released = np.array([[1.5, 0.0], [0.0, 1.2], [0.4, 0.5]])
    r = agreement(local, released)
    assert r["top1_agreement"] == pytest.approx(2 / 3)
    assert r["max_abs_logit_diff"] == pytest.approx(0.6)
    assert r["mean_abs_logit_diff"] == pytest.approx(1.3 / 6)
