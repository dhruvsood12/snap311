"""Selects option B's val subset for the non-SF report eval (docs/DECISIONS.md, 2026-12-19, option B,
chosen by Dhruv on 2026-12-21).

    python3 eval/select_subset_b.py          writes reports/claude_prompt_dev_ids_b119.csv

Reads only reports/claude_prompt_dev_ids.csv, and only its service_request_id, label, path and split
columns. It reads no prediction, no stop reason and no model output. The seed is fixed here. Rows are
7 per label, ordered so that row i has label i % 17, which gives every label every scenario of the eval's
round-robin.
"""
from __future__ import annotations

import csv
import io
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "reports" / "claude_prompt_dev_ids.csv"
TARGET = ROOT / "reports" / "claude_prompt_dev_ids_b119.csv"
SEED = 311
PER_LABEL = 7
FIELDS = ["service_request_id", "label", "path", "split"]


def select(source: Path = SOURCE) -> bytes:
    with open(source, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    labels = sorted({r["label"] for r in rows})
    rng = random.Random(SEED)
    picked = {}
    for label in labels:
        pool = sorted((r for r in rows if r["label"] == label), key=lambda r: r["service_request_id"])
        picked[label] = rng.sample(pool, PER_LABEL)
    ordered = [picked[label][k] for k in range(PER_LABEL) for label in labels]
    buf = io.StringIO(newline="")
    writer = csv.DictWriter(buf, fieldnames=FIELDS, lineterminator="\n")
    writer.writeheader()
    writer.writerows({k: r[k] for k in FIELDS} for r in ordered)
    return buf.getvalue().encode("utf-8")


def main() -> int:
    TARGET.write_bytes(select())
    print(f"wrote {TARGET}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
