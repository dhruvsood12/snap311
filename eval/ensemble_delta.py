"""Final-model candidates on val: each candidate ensemble against the served one, paired.

  python eval/ensemble_delta.py --base <run_a>.val_logits.npz <run_b>.val_logits.npz \\
      --candidate NAME=<x>.val_logits.npz,<y>.val_logits.npz,... [--candidate ...] [--n-boot 1000] \\
      [--out reports/ensemble_delta.json]

Members are combined as ml/infer.py does (average softmax probabilities, log of the average), each arm
gets its own temperature on val, and every candidate is compared with the base on the same cluster-
bootstrap resamples (eval/paired.py). Candidates were found by greedy selection on this same val, so
their gains are optimistic. Reads data/val.csv only. Never the test split.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from eval import metrics as M
from eval.paired import METRICS, calibrated, compare, scores
from eval.val_report import load_run, load_val


def combined(paths: list[Path], val) -> tuple[list[str], np.ndarray]:
    runs = [load_run(p, val) for p in paths]
    logits = runs[0][2] if len(runs) == 1 else M.ensemble_logits([r[2] for r in runs])
    return [r[0] for r in runs], logits


def parse_candidate(spec: str) -> tuple[str, list[Path]]:
    name, _, files = spec.partition("=")
    if not name or not files:
        raise SystemExit(f"--candidate must be NAME=a.npz,b.npz,...; got {spec!r}")
    return name, [Path(f) for f in files.split(",")]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", nargs="+", type=Path, required=True)
    ap.add_argument("--candidate", action="append", required=True)
    ap.add_argument("--n-boot", type=int, default=1000)
    ap.add_argument("--out", type=Path, default=ROOT / "reports" / "ensemble_delta.json")
    args = ap.parse_args()

    val = load_val()
    labels, groups = val["label_idx"].to_numpy(), val["group"].to_numpy()
    base_runs, base_logits = combined(args.base, val)
    base = calibrated(base_logits, labels)
    candidates = []
    for name, paths in map(parse_candidate, args.candidate):
        runs, logits = combined(paths, val)
        p = calibrated(logits, labels)
        candidates.append({"name": name, "members": runs, "scores": scores(p, labels),
                           "abstain_rule": M.abstain_threshold(p, labels, target=0.90),
                           "deltas": compare(base, p, labels, groups, n_boot=args.n_boot)})

    out = {"base": {"members": base_runs, "scores": scores(base, labels),
                    "abstain_rule": M.abstain_threshold(base, labels, target=0.90)}, "candidates": candidates,
           "n_val": int(len(labels)), "n_groups": int(len(np.unique(groups))), "n_boot": args.n_boot,
           "note": "candidates were selected on this val, so gains are optimistic; aurc is lower-is-better; "
                   "not a test result", "source": "data/val.csv"}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    for c in candidates:
        print(f"{c['name']}: " + "  ".join(
            f"d{k} {c['deltas'][k]['delta']:+.4f} [{c['deltas'][k]['ci95'][0]:+.4f}, {c['deltas'][k]['ci95'][1]:+.4f}]"
            for k in METRICS))
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
