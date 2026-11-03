"""Val-only pre-flight for the one test run (docs/TEST_RUN.md). Reads no test data.

  .venv/bin/python eval/preflight_final.py [--artifact artifacts/ens2-siglip2-dinov2-s13]
      [--probe runs/probes/siglip2-square] [--released artifacts/val-logits-release]
      [--parity 64] [--batch 32] [--out reports/test_preflight.json]

Runs the loaders eval/final_eval.py runs before it reads test: the Predictor, final_eval's own parity
check against Predictor.probs on val, and the frozen probe. Then scores the probe's logits on the 340
pre-registered val dev ids against the released training-time val logits, so a broken probe baseline
shows up here and not in the one test run. Also records whether the ledger already has a final_eval
row and whether reports/final_eval.json exists.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import platform
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def agreement(local: np.ndarray, released: np.ndarray) -> dict:
    d = np.abs(np.asarray(local, dtype=np.float64) - np.asarray(released, dtype=np.float64))
    return {"max_abs_logit_diff": float(d.max()), "mean_abs_logit_diff": float(d.mean()),
            "top1_agreement": float((local.argmax(1) == released.argmax(1)).mean())}


def sha256_16(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--artifact", type=Path, default=ROOT / "artifacts" / "ens2-siglip2-dinov2-s13")
    ap.add_argument("--probe", type=Path, default=ROOT / "runs" / "probes" / "siglip2-square")
    ap.add_argument("--released", type=Path, default=ROOT / "artifacts" / "val-logits-release")
    ap.add_argument("--geoprior", type=Path, help="needed only when the artifact's geo_prior_beta > 0")
    ap.add_argument("--parity", type=int, default=64)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--out", type=Path, default=ROOT / "reports" / "test_preflight.json")
    args = ap.parse_args()
    args.artifact, args.probe, args.released = args.artifact.resolve(), args.probe.resolve(), args.released.resolve()

    import timm
    import torch

    from eval.final_eval import DATA, DEV_IDS, LEDGER, REPORTS, Probe, git_sha, ledger_row, load_predictor, parity_check
    from eval.geo import GeoPrior
    from eval.val_report import load_run, load_val

    t0 = time.perf_counter()
    meta = json.loads((args.artifact / "model_meta.json").read_text(encoding="utf-8"))
    mv, T = meta["model_version"], float(meta["temperature"])
    beta = float(meta.get("geo_prior_beta") or 0.0)
    if beta > 0 and not args.geoprior:
        raise SystemExit(f"artifact has geo_prior_beta={beta:g}: pass --geoprior")
    gp = GeoPrior(args.geoprior) if beta > 0 else None
    predictor = load_predictor(args.artifact)
    parity = parity_check(predictor, gp, beta, T, args.parity, args.batch)

    probe = Probe(args.probe, args.batch)
    ids = pd.read_csv(DEV_IDS, dtype={"service_request_id": str})["service_request_id"].tolist()
    val = load_val()
    local = probe.logits([str(DATA / val.loc[i, "path"]) for i in ids]).astype(np.float64)
    pos = {sid: k for k, sid in enumerate(val.index)}
    released = load_run(args.released / f"{probe.name}.val_logits.npz", val)[2][[pos[i] for i in ids]]

    out = {
        "model_version": mv, "model_meta_sha256_16": sha256_16(args.artifact / "model_meta.json"),
        "temperature": T, "abstain_threshold": float(meta["abstain_threshold"]), "geo_prior_beta": beta,
        "final_eval_parity_check": {**parity, "limit": 1e-4},
        "probe": {"dir": str(args.probe.relative_to(ROOT)), "head_sha256_16": sha256_16(args.probe / "head.npz"),
                  "name": probe.name, "device": probe.device.type, "n_val": len(ids),
                  "vs_released_val_logits": agreement(local, released)},
        "ledger_has_final_eval_row": ledger_row(mv, False) is not None,
        "ledger_rows": sum(1 for line in LEDGER.read_text(encoding="utf-8").splitlines()
                           if line.startswith("|") and not line.startswith("|---") and "When (PT)" not in line),
        "final_eval_json_exists": (REPORTS / "final_eval.json").exists(),
        "environment": {"python": platform.python_version(), "torch": torch.__version__, "timm": timm.__version__,
                        "device": predictor.device.type},
        "git_sha": git_sha(), "seconds": round(time.perf_counter() - t0, 1),
        "source": "val only (data/val.csv, reports/claude_prompt_dev_ids.csv); reads no test data",
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    a = out["probe"]["vs_released_val_logits"]
    print(f"parity max {parity['max_abs_diff']:.1e} (limit 1e-4); probe top-1 agreement {a['top1_agreement']:.4f}, "
          f"max {a['max_abs_logit_diff']:.3f}; ledger row {out['ledger_has_final_eval_row']}; wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
