import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "evidence" / "v2" / "sd_mapping_check.json"
OUT = ROOT / "serve" / "cities" / "data" / "sd_fix_times.json"
SCOPE = "citywide, last 12 months, closed cases"


def build(evidence):
    out = {}
    for label, entry in sorted(evidence["per_label"].items()):
        ft = entry.get("fix_time")
        if not ft or ft.get("median_days") is None or ft.get("p75_days") is None:
            continue
        out[label] = {
            "median_days": ft["median_days"],
            "p75_days": ft["p75_days"],
            "n": ft["n"],
            "scope": SCOPE,
        }
    return out


def main():
    evidence = json.loads(SRC.read_text(encoding="utf-8"))
    out = build(evidence)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print("wrote", OUT, len(out), "labels")
    return 0


if __name__ == "__main__":
    sys.exit(main())
