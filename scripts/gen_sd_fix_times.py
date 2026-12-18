import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "evidence" / "v2" / "sd_mapping_check.json"
OUT = ROOT / "serve" / "cities" / "data" / "sd_fix_times.json"


def scope(evidence):
    end = date.fromisoformat(evidence["today_assumed"])
    return "citywide, closed cases requested in the 12 months to %s %d" % (end.strftime("%B"), end.year)


def build(evidence):
    text = scope(evidence)
    out = {}
    for label, entry in sorted(evidence["per_label"].items()):
        ft = entry.get("fix_time")
        if not ft or ft.get("median_days") is None or ft.get("p75_days") is None:
            continue
        out[label] = {
            "median_days": ft["median_days"],
            "p75_days": ft["p75_days"],
            "n": ft["n"],
            "scope": text,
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
