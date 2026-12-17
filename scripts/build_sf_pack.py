"""Builds contracts/jurisdictions/sf.json from contracts/categories.json, the single source for San
Francisco's departments and request types. Standard library only.

Write the pack:   python3 scripts/build_sf_pack.py
Check it is current (exit 1 if not):   python3 scripts/build_sf_pack.py --check
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = ROOT / "contracts" / "categories.json"
OUT = ROOT / "contracts" / "jurisdictions" / "sf.json"
PACK_VERSION = "1.0.0"
LAST_VERIFIED = "2026-12-17"
CLAUSE = r"{field}\s*(?:=\s*'([^']*)'|in\s*\(([^)]*)\))"


def _values(soql, field):
    found = re.search(CLAUSE.format(field=field), soql)
    if not found:
        return []
    if found.group(1) is not None:
        return [found.group(1)]
    return re.findall(r"'([^']*)'", found.group(2))


def request_types(soql):
    names, subtypes = _values(soql, "service_name"), _values(soql, "service_subtype")
    if not names:
        raise ValueError(f"no service_name in {soql!r}")
    if not subtypes:
        return names
    return [f"{name} / {subtype}" for name in names for subtype in subtypes]


def build():
    classes = json.loads(CATEGORIES.read_text())["classes"]
    types = {}
    for c in sorted(classes, key=lambda c: c["label"]):
        types[c["label"]] = {
            "request_type": request_types(c["sf311_filter"]),
            "match": c["sf311_filter"],
            "department": [c["primary_agency"]],
            "live_check": True,
            "fix_time": True,
            "caveat": None,
        }
    return {
        "schema_version": 1,
        "pack_version": PACK_VERSION,
        "id": "sf",
        "name": "San Francisco",
        "kind": "adapter_city",
        "channels": {
            "web": {"name": "SF311", "url": "https://sf311.org"},
            "app_ios": None,
            "app_android": None,
            "phone": [],
            "hours": None,
            "languages": [],
        },
        "emergency": {"number": "911", "note": None},
        "live_check": {
            "source": "socrata",
            "dataset": "vw6y-z8j6",
            "base_url": "https://data.sf.gov/resource/vw6y-z8j6.json",
            "history_dataset": None,
            "file": None,
            "fields": {
                "case_id": "service_request_id",
                "created": "requested_datetime",
                "closed": "closed_date",
                "status": "status_description",
                "type": "service_name",
                "subtype": "service_subtype",
                "address": "address",
                "lat": "lat",
                "lng": "long",
                "point": "point",
            },
            "open_statuses": ["Open"],
            "fix_time_statuses": [],
            "notes": "Read by serve/citydata.py. Fix time counts any case with a closed_date, whatever its status.",
        },
        "types": types,
        "not_handled": {},
        "last_verified": LAST_VERIFIED,
        "sources": [
            "contracts/categories.json",
            "serve/citydata.py",
            "https://data.sf.gov/resource/vw6y-z8j6.json",
            "https://sf311.org",
        ],
    }


def render():
    return json.dumps(build(), indent=2, ensure_ascii=False) + "\n"


def main():
    text = render()
    if "--check" in sys.argv[1:]:
        if not OUT.exists() or OUT.read_text() != text:
            print(f"FAIL {OUT.relative_to(ROOT)} is not what scripts/build_sf_pack.py builds; run it again")
            return 1
        print(f"ok {OUT.relative_to(ROOT)} matches contracts/categories.json")
        return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    print(f"wrote {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
