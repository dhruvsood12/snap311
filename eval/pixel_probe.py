"""Are the model's input pixels the same under another Pillow? Hashes decode and cover-crop output.

Run the hash mode once per Pillow version (each in its own environment), then compare. Pillow
bundles its own libjpeg-turbo, so this covers JPEG decoding and the bicubic resize together. The
crop is ml/data.py's cover_crop, repeated here so this runs without torch.

Usage:
  python eval/pixel_probe.py hash --out probe-13.0.0.json        # in each Pillow environment
  python eval/pixel_probe.py compare probe-13.0.0.json probe-10.0.0.json [...] [--report reports/pixel_probe.json]

Reads the val images listed in reports/claude_prompt_dev_ids.csv. Never the test split.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
import PIL
from PIL import Image, features

ROOT = Path(__file__).resolve().parent.parent
DEV_IDS = ROOT / "reports" / "claude_prompt_dev_ids.csv"
SIDES = (384, 378)


def cover_crop(img, out_w, out_h):
    w, h = img.size
    s = max(out_w / w, out_h / h)
    nw, nh = max(out_w, round(w * s)), max(out_h, round(h * s))
    img = img.resize((nw, nh), Image.BICUBIC)
    left, top = (nw - out_w) // 2, (nh - out_h) // 2
    return img.crop((left, top, left + out_w, top + out_h))


def digest(a: np.ndarray) -> str:
    return hashlib.sha1(np.ascontiguousarray(a).tobytes()).hexdigest()


def hash_images() -> dict:
    rows = list(csv.DictReader(open(DEV_IDS)))
    if {r["split"] for r in rows} != {"val"}:
        raise SystemExit(f"{DEV_IDS.name} must list val rows only")
    images = {}
    for r in rows:
        img = Image.open(ROOT / "data" / r["path"]).convert("RGB")
        images[r["service_request_id"]] = {"decode": digest(np.asarray(img)),
                                           **{f"crop{s}": digest(np.asarray(cover_crop(img, s, s))) for s in SIDES}}
    return {"pillow": PIL.__version__, "libjpeg_turbo": features.version("libjpeg_turbo"), "images": images}


def compare(reference: dict, others: list[dict]) -> dict:
    keys = ["decode"] + [f"crop{s}" for s in SIDES]
    rows = []
    for o in others:
        ids = sorted(set(reference["images"]) & set(o["images"]))
        rows.append({"pillow": o["pillow"], "libjpeg_turbo": o["libjpeg_turbo"], "n_images": len(ids),
                     **{f"identical_{k}": sum(o["images"][i][k] == reference["images"][i][k] for i in ids) for k in keys}})
    return {"reference": {"pillow": reference["pillow"], "libjpeg_turbo": reference["libjpeg_turbo"]},
            "subset": f"reports/{DEV_IDS.name}", "versions": rows,
            "all_identical": all(r[f"identical_{k}"] == r["n_images"] for r in rows for k in keys)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    h = sub.add_parser("hash")
    h.add_argument("--out", type=Path, required=True)
    c = sub.add_parser("compare")
    c.add_argument("reference", type=Path)
    c.add_argument("others", type=Path, nargs="+")
    c.add_argument("--report", type=Path)
    args = ap.parse_args()
    if args.cmd == "hash":
        res = hash_images()
        args.out.write_text(json.dumps(res) + "\n", encoding="utf-8")
        print(f"Pillow {res['pillow']} (libjpeg-turbo {res['libjpeg_turbo']}): {len(res['images'])} images")
        return 0
    res = compare(json.loads(args.reference.read_text()), [json.loads(p.read_text()) for p in args.others])
    for r in res["versions"]:
        print(f"Pillow {r['pillow']} (libjpeg-turbo {r['libjpeg_turbo']}): decode {r['identical_decode']}/{r['n_images']}, "
              + ", ".join(f"crop{s} {r[f'identical_crop{s}']}/{r['n_images']}" for s in SIDES))
    print("all identical" if res["all_identical"] else "DIFFERENCES FOUND")
    if args.report:
        args.report.write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    return 0 if res["all_identical"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
