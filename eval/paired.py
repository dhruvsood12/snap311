"""Paired val comparisons: two calibrated arms scored on the same cluster-bootstrap resamples.

Each arm gets its own temperature fitted on val, as eval/calibrate.py does. compare() reports
metric(arm) - metric(base) with a 95% CI from the cluster bootstrap over map-block groups, both
arms scored on every resample. AURC is lower-is-better. Val only; never the test split.
"""
from __future__ import annotations

import numpy as np

from eval import metrics as M

METRICS = {
    "macro_f1": lambda p, y: M.macro_f1(p.argmax(1), y),
    "top1": lambda p, y: M.top_k_accuracy(p, y, 1),
    "top3": lambda p, y: M.top_k_accuracy(p, y, 3),
    "aurc": lambda p, y: M.aurc(p, y),
}


def calibrated(logits: np.ndarray, labels: np.ndarray) -> np.ndarray:
    return M.softmax(logits, M.fit_temperature(logits, labels))


def scores(probs: np.ndarray, labels: np.ndarray) -> dict:
    return {name: f(probs, labels) for name, f in METRICS.items()}


def compare(base: np.ndarray, arm: np.ndarray, labels: np.ndarray, groups, n_boot: int = 1000,
            seed: int = 13) -> dict:
    out = {}
    for name, f in METRICS.items():
        lo, hi = M.cluster_bootstrap_ci(lambda idx: f(arm[idx], labels[idx]) - f(base[idx], labels[idx]),
                                        groups, n_boot=n_boot, seed=seed)
        out[name] = {"delta": f(arm, labels) - f(base, labels), "ci95": [lo, hi]}
    return out
