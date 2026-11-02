"""Does horizontal-flip test-time augmentation help on val? (PLAN 3.4 step 6: kept only if val improves.)

  python scripts/fetch_images.py --split val
  python eval/tta_delta.py --artifact artifacts/ens2-siglip2-dinov2-s13 [--released artifacts/val-logits-release]
      [--chunk 256] [--batch 16] [--work artifacts/tta] [--n-boot 1000] [--out reports/tta_delta.json]

Runs every member on each val image and on its mirror image the way ml/infer.py does with tta_hflip
(per member, the flipped logits are averaged with the original before the ensemble). Logits are saved
in chunks under --work, so an interrupted run resumes where it stopped. Then the flipped ensemble is
compared with the plain one on the same cluster-bootstrap resamples (eval/paired.py), each arm with its
own temperature. Both arms come from this run, so device numerics cancel. With --released it also
records how the plain logits compare with the released training-time val logits on all of val.

Reads data/val.csv and val images only. Never the test split.
"""
from __future__ import annotations

import argparse
import json
import platform
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from eval import metrics as M
from eval.paired import METRICS, calibrated, compare, scores
from eval.val_report import load_run, load_val


def plain_and_flipped(orig: dict[str, np.ndarray], flip: dict[str, np.ndarray], runs: list[str]):
    """The served ensemble without and with flip TTA, combined exactly as ml/infer.py does."""
    def combine(members):
        return members[0] if len(members) == 1 else M.ensemble_logits(members)
    return combine([orig[r] for r in runs]), combine([(orig[r] + flip[r]) / 2 for r in runs])


def both_views(predictor, model, transform, paths: list[str], batch: int) -> tuple[np.ndarray, np.ndarray]:
    import torch

    plain, flipped = [], []
    with torch.no_grad():
        for i in range(0, len(paths), batch):
            x = torch.stack([transform(predictor._open(p)) for p in paths[i:i + batch]]).to(predictor.device)
            plain.append(model(x).float().cpu())
            flipped.append(model(torch.flip(x, dims=[3])).float().cpu())
    return torch.cat(plain).numpy(), torch.cat(flipped).numpy()


def run_chunks(predictor, runs: list[str], ids: list[str], paths: list[str], chunk: int, batch: int,
               work: Path) -> None:
    work.mkdir(parents=True, exist_ok=True)
    n_chunks = (len(ids) + chunk - 1) // chunk
    t0 = time.perf_counter()
    for c in range(n_chunks):
        out = work / f"chunk_{c:04d}.npz"
        sl = slice(c * chunk, (c + 1) * chunk)
        if out.exists():
            continue
        arrays = {"ids": np.array(ids[sl]), "model_version": np.array(predictor.meta["model_version"])}
        for run, (model, transform) in zip(runs, predictor.members):
            arrays[f"{run}__orig"], arrays[f"{run}__flip"] = both_views(predictor, model, transform, paths[sl], batch)
        tmp = work / f"chunk_{c:04d}.tmp.npz"
        np.savez(tmp, **arrays)
        tmp.rename(out)
        done = min((c + 1) * chunk, len(ids))
        print(f"chunk {c + 1}/{n_chunks} done ({done}/{len(ids)} images, {time.perf_counter() - t0:.0f} s)", flush=True)


def load_chunks(runs: list[str], ids: list[str], chunk: int, work: Path, model_version: str):
    orig = {r: [] for r in runs}
    flip = {r: [] for r in runs}
    for c in range((len(ids) + chunk - 1) // chunk):
        z = np.load(work / f"chunk_{c:04d}.npz", allow_pickle=False)
        if str(z["model_version"]) != model_version or z["ids"].tolist() != ids[c * chunk:(c + 1) * chunk]:
            raise SystemExit(f"{work}/chunk_{c:04d}.npz was made for another artifact or val order; delete {work}")
        for r in runs:
            orig[r].append(z[f"{r}__orig"])
            flip[r].append(z[f"{r}__flip"])
    return {r: np.concatenate(v).astype(np.float64) for r, v in orig.items()}, \
           {r: np.concatenate(v).astype(np.float64) for r, v in flip.items()}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--artifact", type=Path, required=True)
    ap.add_argument("--released", type=Path, help="directory with <run>.val_logits.npz per member")
    ap.add_argument("--chunk", type=int, default=256)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--work", type=Path, default=ROOT / "artifacts" / "tta")
    ap.add_argument("--n-boot", type=int, default=1000)
    ap.add_argument("--out", type=Path, default=ROOT / "reports" / "tta_delta.json")
    args = ap.parse_args()

    import timm
    import torch
    from ml.infer import Predictor

    val = load_val()
    ids = val.index.tolist()
    paths = [str(ROOT / "data" / p) for p in val["path"]]
    missing = [p for p in paths if not Path(p).exists()]
    if missing:
        raise SystemExit(f"{len(missing)} val images missing (e.g. {missing[0]}): python scripts/fetch_images.py --split val")
    predictor = Predictor.from_artifact(args.artifact)
    runs = [m["run"] for m in predictor.meta["members"]]
    t0 = time.perf_counter()
    run_chunks(predictor, runs, ids, paths, args.chunk, args.batch, args.work)
    orig, flip = load_chunks(runs, ids, args.chunk, args.work, predictor.meta["model_version"])

    labels, groups = val["label_idx"].to_numpy(), val["group"].to_numpy()
    plain_logits, tta_logits = plain_and_flipped(orig, flip, runs)
    plain, tta = calibrated(plain_logits, labels), calibrated(tta_logits, labels)
    out = {
        "model_version": predictor.meta["model_version"], "members": runs, "n_val": int(len(labels)),
        "n_groups": int(len(np.unique(groups))), "n_boot": args.n_boot,
        "plain": {"scores": scores(plain, labels), "abstain_rule": M.abstain_threshold(plain, labels, target=0.90)},
        "tta_hflip": {"scores": scores(tta, labels), "abstain_rule": M.abstain_threshold(tta, labels, target=0.90)},
        "deltas": compare(plain, tta, labels, groups, n_boot=args.n_boot),
        "environment": {"device": predictor.device.type, "torch": torch.__version__, "timm": timm.__version__,
                        "python": platform.python_version()},
        "seconds_this_invocation": round(time.perf_counter() - t0, 1),
        "note": "aurc is lower-is-better; both arms from the same local run; not a test result",
        "source": "data/val.csv",
    }
    if args.released:
        out["plain_vs_released"] = []
        for r in runs:
            rel = load_run(args.released / f"{r}.val_logits.npz", val)[2]
            d = np.abs(orig[r] - rel)
            out["plain_vs_released"].append({"run": r, "max_abs_logit_diff": float(d.max()),
                                             "mean_abs_logit_diff": float(d.mean()),
                                             "top1_agreement": float((orig[r].argmax(1) == rel.argmax(1)).mean())})
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print("tta_hflip vs plain: " + "  ".join(
        f"d{k} {out['deltas'][k]['delta']:+.4f} [{out['deltas'][k]['ci95'][0]:+.4f}, {out['deltas'][k]['ci95'][1]:+.4f}]"
        for k in METRICS))
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
