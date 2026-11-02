"""Parity: the served artifact against the val logits saved when its members were trained.

Runs ml.infer.Predictor on the pre-registered val subset (reports/claude_prompt_dev_ids.csv,
340 val images) and compares, per member and for the ensemble, with each member run's
released val_logits.npz. Training scored val in bf16 on CUDA; this runs on whatever device
Predictor picks (MPS on a Mac, in float32), so small numeric differences are expected. The
tolerances below were fixed before the first run.

Usage:
  python scripts/fetch_images.py --ids reports/claude_prompt_dev_ids.csv
  python eval/parity.py --artifact artifacts/ens2-siglip2-dinov2-s13 \\
      --released artifacts/val-logits-release [--batch 16] [--out reports]

Writes reports/parity_<model_version>.json and exits 1 if any check fails.
Reads data/val.csv and val images only. Never the test split.
"""
from __future__ import annotations

import argparse
import json
import platform
import statistics
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from eval import metrics as M

DATA = ROOT / "data"
DEV_IDS = ROOT / "reports" / "claude_prompt_dev_ids.csv"
TOLERANCE = {
    "member_max_abs_logit_diff": 0.5,
    "ensemble_max_abs_prob_diff": 0.02,
    "ensemble_top1_agreement": 0.99,
    "abstain_agreement": 0.98,
}


def compare(ours: dict[str, np.ndarray], released: dict[str, np.ndarray], labels: np.ndarray,
            temperature: float, threshold: float, ids: list[str] | None = None) -> dict:
    """Per-member logit and ensemble probability agreement, with pass/fail per TOLERANCE."""
    members = []
    for run in released:
        a, b = np.asarray(ours[run], dtype=np.float64), np.asarray(released[run], dtype=np.float64)
        d = np.abs(a - b)
        flips = np.flatnonzero(a.argmax(1) != b.argmax(1))
        top2 = np.sort(b, axis=1)[:, -2:]
        margin = top2[:, 1] - top2[:, 0]
        members.append({
            "run": run,
            "max_abs_logit_diff": float(d.max()),
            "mean_abs_logit_diff": float(d.mean()),
            "top1_agreement": float((a.argmax(1) == b.argmax(1)).mean()),
            "top1_flips": int(len(flips)),
            "released_top2_margin_at_flips": [round(float(margin[i]), 4) for i in flips],
            "released_top2_margin_median": float(np.median(margin)),
        })
    pa = M.softmax(M.ensemble_logits([ours[r] for r in released]), temperature)
    pb = M.softmax(M.ensemble_logits([released[r] for r in released]), temperature)
    abstain_a, abstain_b = pa.max(1) < threshold, pb.max(1) < threshold
    dp = np.abs(pa - pb)
    row, cls = np.unravel_index(dp.argmax(), dp.shape)
    per_image = [np.abs(np.asarray(ours[r], np.float64) - np.asarray(released[r], np.float64)).mean(1)
                 for r in released]
    ensemble = {
        "max_abs_prob_diff": float(dp.max()),
        "member_diff_correlation": correlation(per_image[0], per_image[1]) if len(per_image) > 1 else None,
        "n_images_prob_diff_over_0.01": int((dp.max(1) > 0.01).sum()),
        "worst": {
            "service_request_id": ids[row] if ids else None,
            "class_index": int(cls),
            "prob_ours": float(pa[row, cls]),
            "prob_released": float(pb[row, cls]),
            "top_prob_ours": float(pa[row].max()),
            "top_prob_released": float(pb[row].max()),
            "abstains_in_both": bool(abstain_a[row] and abstain_b[row]),
        },
        "top1_agreement": float((pa.argmax(1) == pb.argmax(1)).mean()),
        "abstain_agreement": float((abstain_a == abstain_b).mean()),
        "abstain_rate_ours": float(abstain_a.mean()),
        "abstain_rate_released": float(abstain_b.mean()),
        "subset_top1_ours": float((pa.argmax(1) == labels).mean()),
        "subset_top1_released": float((pb.argmax(1) == labels).mean()),
    }
    checks = {
        "member_max_abs_logit_diff": max(m["max_abs_logit_diff"] for m in members) <= TOLERANCE["member_max_abs_logit_diff"],
        "ensemble_max_abs_prob_diff": ensemble["max_abs_prob_diff"] <= TOLERANCE["ensemble_max_abs_prob_diff"],
        "ensemble_top1_agreement": ensemble["top1_agreement"] >= TOLERANCE["ensemble_top1_agreement"],
        "abstain_agreement": ensemble["abstain_agreement"] >= TOLERANCE["abstain_agreement"],
    }
    return {"members": members, "ensemble": ensemble, "tolerance": TOLERANCE, "checks": checks,
            "pass": all(checks.values())}


def correlation(a: np.ndarray, b: np.ndarray) -> float | None:
    """Pearson r of two per-image difference vectors; None when either is constant."""
    if np.std(a) == 0 or np.std(b) == 0:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def load_subset() -> pd.DataFrame:
    ids = pd.read_csv(DEV_IDS, dtype={"service_request_id": str})
    if set(ids["split"]) != {"val"}:
        raise SystemExit(f"{DEV_IDS.name} must list val rows only")
    val = pd.read_csv(DATA / "val.csv", dtype={"service_request_id": str}).set_index("service_request_id")
    sub = val.loc[ids["service_request_id"]]
    missing = [p for p in sub["path"] if not (DATA / p).exists()]
    if missing:
        raise SystemExit(f"{len(missing)} val images missing (e.g. {missing[0]}): "
                         f"python scripts/fetch_images.py --ids reports/{DEV_IDS.name}")
    return sub


def load_released(released_dir: Path, run: str, ids: list[str]) -> tuple[np.ndarray, np.ndarray]:
    z = np.load(released_dir / f"{run}.val_logits.npz", allow_pickle=False)
    if str(z["run"]) != run:
        raise SystemExit(f"{run}.val_logits.npz says run={z['run']}")
    row = {i: k for k, i in enumerate(z["ids"].tolist())}
    idx = [row[i] for i in ids]
    return z["logits"][idx], z["labels"][idx]


def bf16_logits(predictor, model, transform, paths: list[str], batch: int) -> np.ndarray:
    import torch

    out = []
    with torch.no_grad():
        for i in range(0, len(paths), batch):
            x = torch.stack([transform(predictor._open(p)) for p in paths[i:i + batch]]).to(predictor.device)
            with torch.autocast(predictor.device.type, dtype=torch.bfloat16):
                out.append(model(x).float().cpu())
    return torch.cat(out).numpy()


def git_sha() -> str:
    out = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True)
    return out.stdout.strip() or "unknown"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--artifact", type=Path, required=True)
    ap.add_argument("--released", type=Path, required=True, help="directory with <run>.val_logits.npz per member")
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--autocast-bf16", action="store_true",
                    help="diagnostic: run the members under bf16 autocast, as training did on CUDA")
    ap.add_argument("--device", choices=["auto", "cpu", "mps", "cuda"], default="auto",
                    help="auto is what Predictor (and the API) picks")
    ap.add_argument("--save-logits-dir", type=Path,
                    help="also write this run's member logits as <run>.val_logits.npz, usable as --released")
    ap.add_argument("--tag", help="suffix for the report name, for example vs-cpu")
    ap.add_argument("--out", type=Path, default=ROOT / "reports")
    args = ap.parse_args()

    import timm
    import torch
    from ml.infer import Predictor

    sub = load_subset()
    ids, paths = sub.index.tolist(), [str(DATA / p) for p in sub["path"]]
    t0 = time.perf_counter()
    predictor = Predictor.from_artifact(args.artifact, device=None if args.device == "auto" else args.device)
    load_s = time.perf_counter() - t0
    meta = predictor.meta
    runs = [m["run"] for m in meta["members"]]

    released, labels = {}, None
    for run in runs:
        released[run], run_labels = load_released(args.released, run, ids)
        if labels is not None and not np.array_equal(labels, run_labels):
            raise SystemExit("member val_logits.npz files disagree on labels")
        labels = run_labels

    ours, member_s = {}, 0.0
    for run, (model, transform) in zip(runs, predictor.members):
        t0 = time.perf_counter()
        if args.autocast_bf16:
            ours[run] = bf16_logits(predictor, model, transform, paths, args.batch)
        else:
            ours[run] = predictor._member_logits(model, transform, paths, args.batch).numpy()
        member_s += time.perf_counter() - t0

    if args.save_logits_dir:
        args.save_logits_dir.mkdir(parents=True, exist_ok=True)
        for run, m in zip(runs, meta["members"]):
            np.savez(args.save_logits_dir / f"{run}.val_logits.npz", ids=np.array(ids),
                     logits=ours[run].astype(np.float32), labels=labels, run=np.array(run),
                     timm_name=np.array(m["timm_name"]))

    api_path_diff = None
    if not args.autocast_bf16:
        k = min(32, len(paths))
        api_path_diff = float(np.abs(predictor.logits(paths[:k], args.batch)
                                     - M.ensemble_logits([ours[r][:k] for r in runs])).max())

    predictor.probs(paths[:1], batch=1)
    single_ms = []
    for p in paths[:10]:
        t0 = time.perf_counter()
        predictor.probs([p], batch=1)
        single_ms.append((time.perf_counter() - t0) * 1000)

    temperature, threshold = predictor.calibration(with_location=False)
    result = compare(ours, released, labels, temperature, threshold, ids)
    result["ensemble"]["predictor_logits_vs_member_ensemble_max_abs_diff"] = api_path_diff
    device = predictor.device.type
    result.update({
        "model_version": meta["model_version"],
        "precision": "bf16 autocast (diagnostic)" if args.autocast_bf16 else "float32 (as served)",
        "subset": f"reports/{DEV_IDS.name}",
        "n_val_images": len(ids),
        "temperature": temperature,
        "abstain_threshold": threshold,
        "released_dir": str(args.released),
        "environment": {
            "device": device,
            "torch": torch.__version__,
            "timm": timm.__version__,
            "python": platform.python_version(),
            "machine": platform.machine(),
            "git_sha": git_sha(),
        },
        "timing": {
            "load_s": round(load_s, 2),
            "batched_ms_per_image_all_members": round(member_s / len(ids) * 1000, 1),
            "single_image_probs_ms_median_of_10": round(statistics.median(single_ms), 1),
            "mps_driver_allocated_gb": (round(torch.mps.driver_allocated_memory() / 1e9, 2)
                                        if device == "mps" else None),
        },
    })
    args.out.mkdir(parents=True, exist_ok=True)
    parts = [f"parity_{meta['model_version']}"]
    if args.device != "auto":
        parts.append(args.device)
    if args.autocast_bf16:
        parts.append("bf16")
    if args.tag:
        parts.append(args.tag)
    out = args.out / ("_".join(parts) + ".json")
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")

    for m in result["members"]:
        print(f"{m['run']}: max |dlogit| {m['max_abs_logit_diff']:.4f}, mean {m['mean_abs_logit_diff']:.4f}, "
              f"top-1 agreement {m['top1_agreement']:.4f}, flips at released margins {m['released_top2_margin_at_flips']}")
    e = result["ensemble"]
    print(f"ensemble: max |dprob| {e['max_abs_prob_diff']:.5f}, top-1 agreement {e['top1_agreement']:.4f}, "
          f"abstain agreement {e['abstain_agreement']:.4f}, worst {e['worst']}")
    print(f"{'PASS' if result['pass'] else 'FAIL'} {result['checks']} -> {out.relative_to(ROOT)}")
    return 0 if result["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
