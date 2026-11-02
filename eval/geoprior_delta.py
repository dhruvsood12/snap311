"""Is the geo-prior's val gain real? Paired cluster-bootstrap differences against beta = 0.

  python eval/geoprior_delta.py --val-logits <member0>.val_logits.npz [<member1>.val_logits.npz ...]
      --geoprior artifacts/geoprior/geoprior.npz [--beta-grid 0.25,0.5,0.75,1.0,1.5] [--n-boot 1000]
      [--out reports/geoprior_delta.json]

Each beta arm is built exactly as eval/calibrate.py builds it: members combined as ml/infer.py does,
plus beta * log-lift, then a temperature refitted on val. For macro-F1, top-1, top-3 and AURC (lower
is better) it reports metric(beta) - metric(0) with a 95% CI from the cluster bootstrap over map-block
groups, both arms scored on the same resample. beta is chosen on this same val, so a gain here is
optimistic, and none of it is a test result.

Reads data/val.csv only. Never the test split.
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
from eval.geo import GeoPrior, fuse
from eval.val_report import load_run, load_val

METRICS = {
    "macro_f1": lambda p, y: M.macro_f1(p.argmax(1), y),
    "top1": lambda p, y: M.top_k_accuracy(p, y, 1),
    "top3": lambda p, y: M.top_k_accuracy(p, y, 3),
    "aurc": lambda p, y: M.aurc(p, y),
}


def arm(logits: np.ndarray, lift: np.ndarray, labels: np.ndarray, beta: float) -> np.ndarray:
    fused = fuse(logits, lift, beta)
    return M.softmax(fused, M.fit_temperature(fused, labels))


def paired_deltas(logits: np.ndarray, lift: np.ndarray, labels: np.ndarray, groups, betas: list[float],
                  n_boot: int = 1000, seed: int = 13) -> tuple[dict, list[dict]]:
    base = arm(logits, lift, labels, 0.0)
    baseline = {"beta": 0.0, **{name: f(base, labels) for name, f in METRICS.items()}}
    rows = []
    for beta in betas:
        p = arm(logits, lift, labels, beta)
        row = {"beta": beta}
        for name, f in METRICS.items():
            lo, hi = M.cluster_bootstrap_ci(lambda idx: f(p[idx], labels[idx]) - f(base[idx], labels[idx]),
                                            groups, n_boot=n_boot, seed=seed)
            row[name] = {"delta": f(p, labels) - f(base, labels), "ci95": [lo, hi]}
        rows.append(row)
    return baseline, rows


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--val-logits", nargs="+", type=Path, required=True, help="one per member, same order")
    ap.add_argument("--geoprior", type=Path, required=True)
    ap.add_argument("--beta-grid", default="0.25,0.5,0.75,1.0,1.5")
    ap.add_argument("--n-boot", type=int, default=1000)
    ap.add_argument("--out", type=Path, default=ROOT / "reports" / "geoprior_delta.json")
    args = ap.parse_args()

    val = load_val()
    labels, groups = val["label_idx"].to_numpy(), val["group"].to_numpy()
    members = [load_run(p, val) for p in args.val_logits]
    logits = members[0][2] if len(members) == 1 else M.ensemble_logits([m[2] for m in members])
    gp = GeoPrior(args.geoprior)
    lift = gp.log_lift_batch(val["lat"].to_numpy(), val["long"].to_numpy())
    betas = [float(x) for x in args.beta_grid.split(",")]
    baseline, rows = paired_deltas(logits, lift, labels, groups, betas, n_boot=args.n_boot)

    out = {"members": [m[0] for m in members], "geoprior": str(args.geoprior), "n_val": int(len(labels)),
           "n_groups": int(len(np.unique(groups))), "n_boot": args.n_boot, "baseline": baseline, "deltas": rows,
           "note": "beta is chosen on this val, so gains are optimistic; aurc is lower-is-better; not a test result",
           "source": "data/val.csv"}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    for r in rows:
        print(f"beta={r['beta']:<5g} " + "  ".join(
            f"d{k} {r[k]['delta']:+.4f} [{r[k]['ci95'][0]:+.4f}, {r[k]['ci95'][1]:+.4f}]" for k in METRICS))
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
