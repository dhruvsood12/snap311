"""Unit tests for eval/parity.py's comparison on synthetic logits (no model, no images)."""
import numpy as np

from eval import parity as P

C = 17


def runs(n=200, seed=0):
    rng = np.random.default_rng(seed)
    labels = rng.integers(0, C, size=n)
    out = {}
    for r in ("member_a", "member_b"):
        z = rng.normal(0, 1, size=(n, C))
        z[np.arange(n), labels] += 4.0
        out[r] = z.astype(np.float32)
    return out, labels


def test_identical_logits_pass_with_zero_differences():
    released, labels = runs()
    result = P.compare(released, released, labels, temperature=0.87, threshold=0.78)
    assert result["pass"]
    assert all(m["max_abs_logit_diff"] == 0.0 and m["top1_agreement"] == 1.0 for m in result["members"])
    assert result["ensemble"]["max_abs_prob_diff"] == 0.0
    assert result["ensemble"]["abstain_agreement"] == 1.0


def test_small_noise_within_tolerance_passes():
    released, labels = runs()
    rng = np.random.default_rng(1)
    ours = {r: z + rng.normal(0, 0.01, size=z.shape) for r, z in released.items()}
    result = P.compare(ours, released, labels, temperature=0.87, threshold=0.78)
    assert result["pass"], result["checks"]


def test_large_logit_drift_fails_the_member_check():
    released, labels = runs()
    ours = {r: z.copy() for r, z in released.items()}
    ours["member_a"][0, 0] += 1.0
    result = P.compare(ours, released, labels, temperature=0.87, threshold=0.78)
    assert not result["checks"]["member_max_abs_logit_diff"]
    assert not result["pass"]


def test_flips_report_the_released_margin_and_worst_case_names_the_image():
    released, labels = runs(n=50)
    ours = {r: z.copy() for r, z in released.items()}
    z = released["member_a"]
    top2 = np.argsort(z[7])[-2:]
    z[7, top2[0]] = z[7, top2[1]] - 0.05
    ours["member_a"][7] = z[7]
    ours["member_a"][7, top2[0]] += 0.1
    ids = [f"id{i}" for i in range(50)]
    result = P.compare(ours, released, labels, temperature=0.87, threshold=0.78, ids=ids)
    a = result["members"][0]
    assert a["top1_flips"] == 1
    assert a["released_top2_margin_at_flips"] == [0.05]
    assert result["ensemble"]["worst"]["service_request_id"] == "id7"


def test_member_diff_correlation_is_none_when_identical_and_high_for_shared_perturbation():
    released, labels = runs()
    assert P.compare(released, released, labels, 0.87, 0.78)["ensemble"]["member_diff_correlation"] is None
    rng = np.random.default_rng(2)
    scale = rng.random(len(labels))[:, None] * 0.05
    shared = {r: z + scale * rng.normal(0, 1, size=z.shape) for r, z in released.items()}
    own = {r: z + rng.random(len(labels))[:, None] * 0.05 * rng.normal(0, 1, size=z.shape)
           for r, z in released.items()}
    assert P.compare(shared, released, labels, 0.87, 0.78)["ensemble"]["member_diff_correlation"] > 0.7
    assert abs(P.compare(own, released, labels, 0.87, 0.78)["ensemble"]["member_diff_correlation"]) < 0.3


def test_shuffled_rows_fail_agreement():
    released, labels = runs()
    ours = {r: z[::-1].copy() for r, z in released.items()}
    result = P.compare(ours, released, labels, temperature=0.87, threshold=0.78)
    assert not result["checks"]["ensemble_top1_agreement"]
    assert not result["pass"]
