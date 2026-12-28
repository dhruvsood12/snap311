"""V2 city spike: what does Los Angeles public 311 data support for the 17 Snap311 labels?

Read-only SODA GETs against data.lacity.org.

Without --run it says what it would do and sends nothing. With --run it needs --out, the file to write the result to.
The committed result is docs/evidence/v2/la_mapping_check.json, and it changes only if --out names it.

Run from the repo root:
  .venv/bin/python scripts/city_check_la.py
  .venv/bin/python scripts/city_check_la.py --run --out <file>
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = json.loads((ROOT / "contracts" / "categories.json").read_text(encoding="utf-8"))["classes"]

HOST = "https://data.lacity.org"
DS_2026 = "2cy6-i7zn"
DS_2025 = "73a2-6ar5"
UA = {"User-Agent": "snap311-v2-research"}
OPEN_STATUSES = ["New", "Reported", "Workorder Created", "In Progress"]
CITY_HALL = (34.0537, -118.2428)
RADIUS_M = 75
SAMPLE_LABELS = ["graffiti", "garbage_debris", "pavement_defect"]
LAT, LNG = "geolocation__latitude__s", "geolocation__longitude__s"

MAPPING = {
    "abandoned_vehicle": {"types": None, "reason": "No abandoned-vehicle request type in either dataset; vehicle complaints fall under the coarse 'Parking Issues' type with no subtype field, so they cannot be isolated."},
    "blocked_sidewalk": {"types": ["Obstructions"], "caveat": "Coarse: BSS Investigation and Enforcement right-of-way obstructions (construction material, vendors, objects). No sidewalk-only subtype."},
    "blocking_driveway": {"types": None, "reason": "No driveway-specific type; only the coarse 'Parking Issues' type exists and the dataset has no subtype, so a nearby-open check would match every parking complaint."},
    "curb_ramp_defect": {"types": ["Report a Sidewalk Problem"], "caveat": "Shares the sidewalk type with sidewalk_defect; no curb-ramp subtype. 'Curb Issues' is mostly LADOT curb marking, so it is not used."},
    "encampment": {"types": ["Homeless Encampment"], "caveat": "Reports are routed for outreach by City departments; sensitive, wording must stay neutral."},
    "garbage_debris": {"types": ["Illegal Dumping Item Pickup"], "caveat": "'Item Pickups' is scheduled bulky-item pickup, not a problem report, and is excluded."},
    "graffiti": {"types": ["Graffiti Removal"], "caveat": None},
    "illegal_posting": {"types": ["Illegal Sign Removal, News Rack Issues"], "caveat": "Also covers illegal signs and news racks."},
    "litter_receptacle": {"types": ["Public Street Receptacles"], "caveat": None},
    "parked_on_sidewalk": {"types": None, "reason": "No sidewalk-parking type; only the coarse 'Parking Issues' type, with no subtype field."},
    "pavement_defect": {"types": ["Street Pavement Issues"], "caveat": "Covers potholes and other pavement problems."},
    "sewer_flooding": {"types": ["Flooding"], "caveat": "Flooding type also includes storm drain and water main issues; mostly LASAN Conveyance."},
    "sewer_vent_cover": {"types": None, "reason": "No sewer vent cover type in either dataset."},
    "sidewalk_defect": {"types": ["Report a Sidewalk Problem"], "caveat": "Department DPW; repair is often via the Sidewalk Repair Program."},
    "streetlight": {"types": ["Streetlight Repair Services"], "caveat": "ADA streetlight repair is a separate type with low volume."},
    "traffic_sign": {"types": ["Traffic Sign Issues"], "caveat": None},
    "tree_issue": {"types": ["Tree Emergency", "Tree Obstruction", "Street Tree Inspection"], "caveat": "Three tree types combined; Tree Emergency is for hazards."},
}

def _ssl_context():
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        pass
    for f in ("/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt"):
        if os.path.exists(f):
            return ssl.create_default_context(cafile=f)
    return ssl.create_default_context()


SSL_CTX = _ssl_context()
QUERIES: list[dict] = []
LA_TZ = ZoneInfo("America/Los_Angeles")


def now_la() -> datetime:
    return datetime.now(LA_TZ).replace(tzinfo=None)


def iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


def soda(dataset: str, params: dict, purpose: str):
    url = f"{HOST}/resource/{dataset}.json?{urllib.parse.urlencode(params)}"
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=90, context=SSL_CTX) as r:
                rows = json.load(r)
            QUERIES.append({"purpose": purpose, "url": url, "fetched_at": iso(now_la()), "rows_returned": len(rows)})
            return rows
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
            time.sleep(3 * (attempt + 1))
    QUERIES.append({"purpose": purpose, "url": url, "error": str(last)})
    raise RuntimeError(f"{purpose}: {last}")


def meta(dataset: str) -> dict:
    url = f"{HOST}/api/views/{dataset}.json"
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60, context=SSL_CTX) as r:
        d = json.load(r)
    QUERIES.append({"purpose": f"column metadata {dataset}", "url": url, "fetched_at": iso(now_la())})
    return {"name": d["name"], "columns": [{"field": c["fieldName"], "type": c["dataTypeName"]} for c in d["columns"]]}


def sq(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def type_clause(types: list[str]) -> str:
    if len(types) == 1:
        return f"type={sq(types[0])}"
    return "type in (" + ", ".join(sq(t) for t in types) + ")"


def haversine_m(lat1, lng1, lat2, lng2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6371000.0 * math.asin(math.sqrt(a))


def pct_from_hist(hist: dict[int, int], p: float) -> float:
    n = sum(hist.values())
    s = sorted(hist.items())
    k = (n - 1) * p
    lo, hi = math.floor(k), math.ceil(k)

    def at(i: int) -> int:
        c = 0
        for v, cnt in s:
            c += cnt
            if i < c:
                return v
        return s[-1][0]

    a, b = at(lo), at(hi)
    return round(a + (b - a) * (k - lo), 2)


def can_write(out: Path) -> bool:
    """Whether out can be written, told without touching it: by out itself or, if it isn't there yet, by the nearest
    thing above it that is."""
    near = next(p for p in (out, *out.parents) if os.path.lexists(p))
    return os.access(near, os.W_OK) if near == out else os.path.isdir(near) and os.access(near, os.W_OK | os.X_OK)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
                                 allow_abbrev=False)
    ap.add_argument("--run", action="store_true", help="send the requests; without it nothing is sent")
    ap.add_argument("--out", type=Path, help="the JSON file to write the result to; --run needs it")
    args = ap.parse_args()
    if args.run and args.out is None:
        ap.error("--run needs --out, the file to write the result to")
    if args.run and os.path.isdir(args.out):
        ap.error(f"--out {args.out} is a folder, not a file to write the result to")
    if args.run and not can_write(args.out):
        ap.error(f"--out {args.out} can't be written, so nothing was sent")
    if not args.run:
        print(f"Nothing was sent. With --run, this reads request counts, fix times and open reports near City Hall from "
              f"the datasets {DS_2026} and {DS_2025} at {HOST}. It writes the result to "
              f"{args.out or 'the file named with --out'}.")
        return 0
    t0 = now_la()
    start365 = iso(t0 - timedelta(days=365))
    start30 = iso(t0 - timedelta(days=30))
    result: dict = {"generated_at": iso(t0), "timezone": "America/Los_Angeles (naive local timestamps)",
                    "window_365_start": start365, "window_30_start": start30,
                    "open_statuses_counted": OPEN_STATUSES}

    ds = {}
    for d in (DS_2026, DS_2025):
        m = meta(d)
        r = soda(d, {"$select": "min(createddate) as oldest,max(createddate) as newest,count(*) as n"}, f"{d} range")[0]
        m.update({"id": d, "oldest_createddate": r["oldest"], "newest_createddate": r["newest"], "rows": int(r["n"])})
        ds[d] = m
        print(d, m["name"], "newest", r["newest"], "rows", r["n"])
        print("  columns:", ", ".join(c["field"] for c in m["columns"]))
    result["datasets"] = ds
    ds2025_valid = ds[DS_2025]["newest_createddate"] >= start365
    result["dataset_2025_used_for_365_window"] = ds2025_valid
    result["dataset_2025_note"] = f"{DS_2025} covers {ds[DS_2025]['oldest_createddate']} to {ds[DS_2025]['newest_createddate']}; {DS_2026} starts {ds[DS_2026]['oldest_createddate']}."
    result["location_column_populated_check"] = soda(DS_2026, {"$select": "count(*) as n", "$where": "location IS NOT NULL"}, "rows with non-null location point")

    base = f"createddate >= '2026-01-01T00:00:00'"
    result["type_counts_2026"] = soda(DS_2026, {"$select": "type,count(*) as n", "$where": base, "$group": "type", "$order": "n DESC", "$limit": 500}, "request type counts 2026")
    result["department_counts_2026"] = soda(DS_2026, {"$select": "department_name__c,count(*) as n", "$where": base, "$group": "department_name__c", "$order": "n DESC", "$limit": 500}, "department counts 2026")
    result["status_counts_2026"] = soda(DS_2026, {"$select": "status,count(*) as n,count(closeddate) as with_closeddate", "$where": base, "$group": "status", "$order": "n DESC", "$limit": 100}, "status counts 2026")
    result["status_counts_2025_dataset"] = soda(DS_2025, {"$select": "status,count(*) as n", "$group": "status", "$order": "n DESC", "$limit": 100}, "status counts 73a2-6ar5")
    for k in ("type_counts_2026", "department_counts_2026", "status_counts_2026"):
        print(k, [(r.get(next(iter(r))), r["n"]) for r in result[k][:8]])

    datasets_365 = [DS_2026] + ([DS_2025] if ds2025_valid else [])
    labels_out = {}
    for c in CATEGORIES:
        lab = c["label"]
        mp = MAPPING[lab]
        entry = {"display_name": c["display_name"], "sf311_filter": c["sf311_filter"]}
        if not mp["types"]:
            entry.update({"la_types": None, "reason": mp["reason"], "match_clause": None})
            labels_out[lab] = entry
            print(lab, "null")
            continue
        clause = type_clause(mp["types"])
        entry.update({"la_types": mp["types"], "match_clause": clause, "caveat": mp["caveat"]})
        deps = soda(DS_2026, {"$select": "department_name__c,count(*) as n", "$where": f"{clause} AND {base}",
                              "$group": "department_name__c", "$order": "n DESC", "$limit": 8}, f"{lab} departments 2026")
        entry["departments_2026_top"] = deps
        c365 = 0
        per_ds = {}
        for d in datasets_365:
            r = soda(d, {"$select": "count(*) as n", "$where": f"{clause} AND createddate >= '{start365}'"}, f"{lab} count 365d {d}")
            per_ds[d] = int(r[0]["n"])
            c365 += per_ds[d]
        entry["count_365d"] = c365
        entry["count_365d_by_dataset"] = per_ds
        r = soda(DS_2026, {"$select": "count(*) as n",
                           "$where": f"{clause} AND createddate >= '{start30}' AND {LAT} IS NOT NULL AND {LAT} != 0"}, f"{lab} count 30d with coordinates")
        entry["count_30d_with_coordinates"] = int(r[0]["n"])
        r = soda(DS_2026, {"$select": "count(*) as n", "$where": f"{clause} AND createddate >= '{start30}'"}, f"{lab} count 30d all")
        entry["count_30d_all"] = int(r[0]["n"])

        hist: dict[int, int] = {}
        for d in datasets_365:
            rows = soda(d, {"$select": "date_diff_d(closeddate, createddate) as days,count(*) as n",
                            "$where": f"{clause} AND status='Closed' AND closeddate IS NOT NULL AND createddate >= '{start365}'",
                            "$group": "days", "$limit": 5000}, f"{lab} closed days histogram {d}")
            for row in rows:
                v = int(float(row["days"]))
                if v >= 0:
                    hist[v] = hist.get(v, 0) + int(row["n"])
        n = sum(hist.values())
        entry["fix_time"] = {"fields": "date_diff_d(closeddate, createddate), whole days (floored)", "status_filter": "status='Closed'",
                             "n": n, "median_days": pct_from_hist(hist, 0.5) if n else None, "p75_days": pct_from_hist(hist, 0.75) if n else None}
        entry["status_counts_2026"] = soda(DS_2026, {"$select": "status,count(*) as n,count(closeddate) as with_closeddate",
                                                      "$where": f"{clause} AND {base}", "$group": "status", "$order": "n DESC", "$limit": 50}, f"{lab} status counts 2026")
        if n == 0:
            h2: dict[int, int] = {}
            rows = soda(DS_2026, {"$select": "date_diff_d(closeddate, createddate) as days,count(*) as n",
                                  "$where": f"{clause} AND closeddate IS NOT NULL AND createddate >= '{start365}'", "$group": "days", "$limit": 5000},
                        f"{lab} days histogram any status with closeddate (no Closed rows)")
            for row in rows:
                v = int(float(row["days"]))
                if v >= 0:
                    h2[v] = h2.get(v, 0) + int(row["n"])
            n2 = sum(h2.values())
            entry["fix_time"]["no_closed_status_note"] = "No case of this type has status Closed; all sit in Reported with closeddate set at referral, so closeddate is not a resolution time."
            entry["fix_time"]["referral_closeddate_days"] = {"n": n2, "median_days": pct_from_hist(h2, 0.5) if n2 else None, "p75_days": pct_from_hist(h2, 0.75) if n2 else None}
        labels_out[lab] = entry
        print(lab, c365, entry["count_30d_with_coordinates"], entry["fix_time"])
    result["labels"] = labels_out

    lat0, lng0 = CITY_HALL
    dlat = 0.0009
    dlng = dlat / math.cos(math.radians(lat0))
    openclause = "status in (" + ", ".join(sq(s) for s in OPEN_STATUSES) + ")"
    samples = {}
    for lab in SAMPLE_LABELS:
        clause = labels_out[lab]["match_clause"]
        where = (f"{clause} AND {openclause} AND createddate >= '{start30}' AND {LAT} between {lat0 - dlat:.6f} and {lat0 + dlat:.6f} "
                 f"AND {LNG} between {lng0 - dlng:.6f} and {lng0 + dlng:.6f}")
        rows = soda(DS_2026, {"$select": f"casenumber,createddate,status,type,department_name__c,locator_gis_returned_address,{LAT},{LNG}",
                              "$where": where, "$order": "createddate DESC", "$limit": 200}, f"{lab} sample open within bbox at City Hall")
        hits = []
        for r in rows:
            try:
                d = haversine_m(lat0, lng0, float(r[LAT]), float(r[LNG]))
            except (KeyError, ValueError):
                continue
            if d <= RADIUS_M:
                hits.append({"distance_m": round(d, 1), "createddate": r["createddate"], "status": r["status"],
                             "type": r["type"], "department": r.get("department_name__c")})
        hits.sort(key=lambda h: h["distance_m"])
        samples[lab] = {"bbox_rows": len(rows), "within_75m": len(hits), "hits_nearest_first": hits[:5]}
        print("sample", lab, samples[lab]["bbox_rows"], samples[lab]["within_75m"])
    result["sample_open_within_75m_city_hall"] = {"point": CITY_HALL, "radius_m": RADIUS_M, "window_days": 30, "labels": samples}

    where = (f"locator_gis_returned_address IS NOT NULL AND {LAT} between {lat0 - 0.00036:.6f} and {lat0 + 0.00036:.6f} "
             f"AND {LNG} between {lng0 - 0.00045:.6f} and {lng0 + 0.00045:.6f}")
    rows = soda(DS_2026, {"$select": f"locator_gis_returned_address,{LAT},{LNG}", "$where": where, "$order": "createddate DESC", "$limit": 100},
                "nearest address sample within 40 m bbox at City Hall")
    best = None
    for r in rows:
        d = haversine_m(lat0, lng0, float(r[LAT]), float(r[LNG]))
        if d <= 40 and (best is None or d < best["distance_m"]):
            best = {"found": True, "distance_m": round(d, 1)}
    result["sample_nearest_address_40m"] = {"rows_in_bbox": len(rows), "nearest": best}
    print("nearest address found", best)

    result["queries"] = QUERIES
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    print("wrote", args.out, "queries", len(QUERIES))
    return 0


if __name__ == "__main__":
    sys.exit(main())
