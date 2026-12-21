"""Selects the val subset for run 2 of the non-SF report eval (docs/DECISIONS.md, 2026-12-21).

    python3 eval/select_subset_run2.py       writes reports/claude_prompt_dev_ids_run2.csv

Run 1's 119 rows informed the prompt and checker fixes, so run 2 draws from the dev ids that run 1 did
not use. Reads only reports/claude_prompt_dev_ids.csv and reports/claude_prompt_dev_ids_b119.csv, and
only their service_request_id, label, path and split columns. It reads no prediction, no record and no
model output. The seed was fixed in docs/DECISIONS.md before this script was run. The rule is the one
in eval/select_subset_b.py: up to 7 rows per label, ordered so that row i has label i % 17 when every
label has 7.
"""
from __future__ import annotations

import csv
import io
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "reports" / "claude_prompt_dev_ids.csv"
EXCLUDE = ROOT / "reports" / "claude_prompt_dev_ids_b119.csv"
TARGET = ROOT / "reports" / "claude_prompt_dev_ids_run2.csv"
SEED = 20261221
PER_LABEL = 7
FIELDS = ["service_request_id", "label", "path", "split"]


def _rows(path: Path) -> list[dict[str, str]]:
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def select(source: Path = SOURCE, exclude: Path = EXCLUDE) -> bytes:
    used = {r["service_request_id"] for r in _rows(exclude)}
    rows = [r for r in _rows(source) if r["service_request_id"] not in used]
    if any(r["split"] != "val" for r in rows):
        raise SystemExit("refused: every row must be val")
    labels = sorted({r["label"] for r in rows})
    rng = random.Random(SEED)
    picked = {}
    for label in labels:
        pool = sorted((r for r in rows if r["label"] == label), key=lambda r: r["service_request_id"])
        picked[label] = rng.sample(pool, min(PER_LABEL, len(pool)))
    ordered = [picked[label][k] for k in range(PER_LABEL) for label in labels if k < len(picked[label])]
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
