"""Stage 1 gate of the pre-registered ViT-L experiment (docs/DECISIONS.md, 2026-11-03 and 2026-11-27).

Reads the ViT-L probe metrics from runs/probes/<backbone>-square/metrics.json and the ViT-B probe
baselines from the committed reports/probe_bakeoff.json (git HEAD, because ml.probe rewrites the
working copy), applies the fixed val macro-F1 margin, and writes reports/probe_vitl_gate.json.
Val only; never reads test.

Usage: python -m ml.vitl_gate
"""
import json
import subprocess

from ml.data import ROOT

MARGIN = 0.02
PAIRS = {"siglip2_l": "siglip2", "dinov2_l": "dinov2"}


def main():
    committed = subprocess.run(["git", "show", "HEAD:reports/probe_bakeoff.json"], cwd=ROOT, check=True,
                               capture_output=True, text=True).stdout
    base = json.loads(committed)["runs"]
    out = {"margin": MARGIN, "crop_mode": "square", "split": "val", "backbones": {}}
    for large, small in PAIRS.items():
        path = ROOT / "runs" / "probes" / f"{large}-square" / "metrics.json"
        if not path.exists():
            raise SystemExit(f"missing {path}: run ml.extract_features and ml.probe for {large} first")
        m = json.loads(path.read_text())
        b = base[f"{small}-square"]["val_macro_f1"]
        f1 = m["val_macro_f1"]
        out["backbones"][large] = {
            "val_macro_f1": f1, "val_top1": m["val_top1"], "val_top3": m["val_top3"],
            "vit_b": f"{small}-square", "vit_b_val_macro_f1": b, "vit_b_device": base[f"{small}-square"]["device"],
            "threshold": round(b + MARGIN, 6), "verdict": "pass" if f1 >= b + MARGIN else "fail",
            "C": m["C"], "device": m["device"], "timm_name": m["timm_name"],
            "n_train": m["n_train"], "n_val": m["n_val"], "extract_sec": m["extract_sec"],
        }
    out["finetune"] = sorted(k for k, v in out["backbones"].items() if v["verdict"] == "pass")
    (ROOT / "reports" / "probe_vitl_gate.json").write_text(json.dumps(out, indent=2) + "\n")
    for k, v in out["backbones"].items():
        print(f"{k}: val macro-F1 {v['val_macro_f1']:.5f} vs threshold {v['threshold']:.5f} -> {v['verdict']}")
    print("fine-tune:", ", ".join(out["finetune"]) or "none")


if __name__ == "__main__":
    main()
