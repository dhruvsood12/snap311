"""Unit tests for eval/tta_delta.py's combination of plain and flipped logits (no model, no images)."""
import numpy as np

from eval import metrics as M
from eval import tta_delta as T


def members(seed=0, n=50, c=17):
    rng = np.random.default_rng(seed)
    return {"a": rng.normal(0, 1, (n, c)), "b": rng.normal(0, 1, (n, c))}


def test_identical_flip_leaves_the_ensemble_unchanged():
    orig = members()
    plain, tta = T.plain_and_flipped(orig, orig, ["a", "b"])
    assert np.allclose(plain, tta)
    assert np.allclose(plain, M.ensemble_logits([orig["a"], orig["b"]]))


def test_flip_is_averaged_per_member_before_the_ensemble():
    orig, flip = members(0), members(1)
    _, tta = T.plain_and_flipped(orig, flip, ["a", "b"])
    expected = M.ensemble_logits([(orig["a"] + flip["a"]) / 2, (orig["b"] + flip["b"]) / 2])
    assert np.allclose(tta, expected)


def test_single_member_needs_no_ensemble():
    orig, flip = members(0), members(1)
    plain, tta = T.plain_and_flipped(orig, flip, ["a"])
    assert np.allclose(plain, orig["a"]) and np.allclose(tta, (orig["a"] + flip["a"]) / 2)
