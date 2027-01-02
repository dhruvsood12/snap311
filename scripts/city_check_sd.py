"""V2 city spike: what does San Diego's public Get It Done data support for the 17 Snap311 labels?

It downloads the city's open file and two closed files into serve/cache/sd (gitignored), or into the folder that
SNAP311_SD_CACHE names, unless the copies there are still current. It waits while the machine is busy.

Without --run it says what it would do and sends nothing. With --run it needs --out, the file to write the result to.
The committed result is docs/evidence/v2/sd_mapping_check.json, and it changes only if --out names it.

Run from the repo root:
  .venv/bin/python scripts/city_check_sd.py
  .venv/bin/python scripts/city_check_sd.py --run --out <file>
"""
import argparse
import csv
import json
import math
import os
import resource
import sys
import time
import tracemalloc
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get("SNAP311_SD_CACHE") or ROOT / "serve" / "cache" / "sd").resolve()
CATEGORIES = ROOT / "contracts" / "categories.json"
BASE = "https://seshat.datasd.org/get_it_done_reports/"
UA = "snap311-v2-research"
TODAY = datetime(2026, 12, 17)
WINDOW_DAYS = 365
NEARBY_DAYS = 30
RADIUS_M = 75
CELL_M = 100
TEST_POINT = (32.7157, -117.1611)
LOAD_LIMIT = 15
CLOSED_YEARS = (2025, 2026)
FILES = ["get_it_done_requests_open_datasd.csv"] + [
    f"get_it_done_requests_closed_{y}_datasd.csv" for y in CLOSED_YEARS
]
SAMPLE_LABELS = ["pavement_defect", "graffiti", "garbage_debris"]

def R(name, detail=None, prefix=None):
    return {"service_name": name, "detail": detail, "detail_prefix": prefix}


MAPPING = {
    "abandoned_vehicle": [R("Parking - 72-Hours")],
    "blocking_driveway": [R("Parking Violation", "Blocked Driveway")],
    "curb_ramp_defect": [R("Pavement Maintenance", "DAMAGED CURB"),
                         R("Pavement Maintenance", "CONCRETE CURB RAMPS REPAIR ISSUE"),
                         R("Sidewalk Repair Issue", "Curb Maintenance")],
    "encampment": [R("Encampment")],
    "garbage_debris": [R("Illegal Dumping", "Illegal Dumping")],
    "graffiti": [R("Graffiti - Public"), R("Graffiti - Private")],
    "litter_receptacle": [R("Trash/Recycling Collection", "Street Litter Container")],
    "parked_on_sidewalk": [R("Parking Violation", "Sidewalk")],
    "pavement_defect": [R("Pothole")],
    "sidewalk_defect": [R("Sidewalk Repair Issue")],
    "streetlight": [R("Street Light Maintenance")],
    "traffic_sign": [R("Traffic Sign Maintenance"), R("ROW Maintenance", prefix="SIGN - MAINT")],
    "tree_issue": [R("Tree Maintenance")],
}
MAPPING_NULL = {
    "blocked_sidewalk": "no Get It Done type for objects blocking a sidewalk; nearest are Vegetation Encroachment (private plants) and Right-of-Way Code Enforcement/Trenches, neither the same issue",
    "illegal_posting": "no Get It Done type for illegal posters or flyers in the service-name list of the open file or the 365-day closed files",
    "sewer_flooding": "no sewer type in Get It Done; the nearest, Street Flooded and Stormwater, is storm water, not sanitary sewer",
    "sewer_vent_cover": "no Get It Done type for sewer vent covers",
}


def load_ok():
    for _ in range(21):
        one = os.getloadavg()[0]
        if one <= LOAD_LIMIT:
            return one
        time.sleep(60)
    raise SystemExit("load never dropped below %d" % LOAD_LIMIT)


def fetch(name):
    dest = CACHE / name
    meta = CACHE / (name + ".meta.json")
    url = BASE + name
    prev = json.loads(meta.read_text()) if meta.exists() and dest.exists() else {}
    headers = {"User-Agent": UA}
    if prev.get("etag"):
        headers["If-None-Match"] = prev["etag"]
    if prev.get("last_modified"):
        headers["If-Modified-Since"] = prev["last_modified"]
    req = urllib.request.Request(url, headers=headers)
    status = None
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            status = r.status
            tmp = dest.with_suffix(".part")
            with open(tmp, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
            tmp.rename(dest)
            info = {"etag": r.headers.get("ETag"), "last_modified": r.headers.get("Last-Modified")}
    except urllib.error.HTTPError as e:
        if e.code != 304:
            raise
        status = 304
        info = prev
    info.update({"url": url, "http_status": status, "bytes": dest.stat().st_size,
                 "fetched_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds")})
    meta.write_text(json.dumps(info))
    return info


def pdt(s):
    try:
        return datetime.strptime(s[:19], "%Y-%m-%d %H:%M:%S")
    except (ValueError, TypeError):
        try:
            return datetime.strptime(s[:10], "%Y-%m-%d")
        except (ValueError, TypeError):
            return None


def hav(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6371000.0 * math.asin(math.sqrt(a))


def pct(s, p):
    n = len(s)
    if n == 1:
        return s[0]
    k = (n - 1) * p
    lo, hi = math.floor(k), math.ceil(k)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


def read(name):
    with open(CACHE / name, newline="", encoding="utf-8", errors="replace") as f:
        rd = csv.DictReader(f)
        header = rd.fieldnames
        rows = []
        for r in rd:
            rows.append((r["service_name"], r["service_name_detail"], r["case_record_type"], r["status"],
                         pdt(r["date_requested"]), pdt(r["date_closed"]), r["lat"], r["lng"],
                         r["street_address"], r["service_request_id"]))
    return header, rows


def label_of(rule_map, svc, det):
    out = []
    for label, rules in rule_map.items():
        for ru in rules:
            if ru["service_name"] != svc:
                continue
            if ru.get("detail_prefix"):
                ok = (det or "").startswith(ru["detail_prefix"])
            else:
                ok = ru.get("detail") is None or ru["detail"] == det
            if ok:
                out.append(label)
                break
    return out


def can_write(out):
    """Whether out can be written, told without touching it: by out itself or, if it isn't there yet, by the nearest
    thing above it that is."""
    near = next(p for p in (out, *out.parents) if os.path.lexists(p))
    return os.access(near, os.W_OK) if near == out else os.path.isdir(near) and os.access(near, os.W_OK | os.X_OK)


def main():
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
        print(f"Nothing was sent. With --run, this downloads {len(FILES)} files from {BASE} into {CACHE}, unless the "
              f"copies there are still current: {', '.join(FILES)}. It writes the result to "
              f"{args.out or 'the file named with --out'}.")
        return
    CACHE.mkdir(parents=True, exist_ok=True)
    result = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "today_assumed": TODAY.date().isoformat(), "window_days": WINDOW_DAYS}
    result["load_1min_before_download"] = load_ok()
    result["files"] = {n: fetch(n) for n in FILES}
    load_ok()
    labels = [c["label"] for c in json.loads(CATEGORIES.read_text())["classes"]]
    data = {}
    for n in FILES:
        h, rows = read(n)
        data[n] = (h, rows)
    open_name = FILES[0]
    closed_names = FILES[1:]
    result["columns"] = data[open_name][0]
    result["columns_match_across_files"] = all(data[n][0] == data[open_name][0] for n in FILES)
    result["row_counts"] = {n: len(data[n][1]) for n in FILES}
    newest = {}
    for n in FILES:
        ds = [r[4] for r in data[n][1] if r[4]]
        newest[n] = max(ds).isoformat(sep=" ") if ds else None
    result["newest_date_requested"] = newest
    allnewest = max(pdt(v) for v in newest.values() if v)
    result["newest_date_requested_overall"] = allnewest.isoformat(sep=" ")
    result["lag_days_vs_today"] = round((TODAY - allnewest).total_seconds() / 86400, 1)

    cutoff = TODAY - timedelta(days=WINDOW_DAYS)
    open_rows = data[open_name][1]
    closed_rows = []
    seen_ids = set()
    dup = 0
    for n in closed_names:
        for r in data[n][1]:
            if r[9] in seen_ids:
                dup += 1
                continue
            seen_ids.add(r[9])
            closed_rows.append(r)
    result["closed_duplicate_ids_dropped"] = dup
    closed_win = [r for r in closed_rows if r[4] and r[4] >= cutoff]
    result["closed_rows_in_365d_window"] = len(closed_win)
    result["closed_files_date_requested_range"] = {
        n: [min(r[4] for r in data[n][1] if r[4]).isoformat(sep=" "),
            max(r[4] for r in data[n][1] if r[4]).isoformat(sep=" ")] for n in closed_names}
    result["status_open_file"] = Counter(r[3] for r in open_rows).most_common()
    result["status_closed_files"] = Counter(r[3] for r in closed_rows).most_common()
    result["open_file_date_requested_range"] = [
        min(r[4] for r in open_rows if r[4]).isoformat(sep=" "), max(r[4] for r in open_rows if r[4]).isoformat(sep=" ")]
    result["case_record_type_counts_open"] = Counter(r[2] for r in open_rows).most_common()
    result["case_record_type_counts_closed_365d"] = Counter(r[2] for r in closed_win).most_common()
    result["department_field"] = "none; closest is case_record_type"

    def top(rows, k=400):
        return [[a, b, n] for (a, b), n in Counter((r[0], r[1]) for r in rows).most_common(k)]

    result["service_counts_open_file"] = top(open_rows)
    result["service_counts_closed_365d"] = top(closed_win)
    result["service_name_counts_open_file"] = Counter(r[0] for r in open_rows).most_common()
    result["service_name_counts_closed_365d"] = Counter(r[0] for r in closed_win).most_common()

    anchors = {"today": TODAY, "newest_data": allnewest}
    per_label = {}
    fix_rows = defaultdict(list)
    for r in closed_win:
        if r[3] == "Closed" and r[5] and r[4] and r[5] >= r[4]:
            for lb in label_of(MAPPING, r[0], r[1]):
                fix_rows[lb].append((r[5] - r[4]).total_seconds() / 86400)
    allrows = [(r, "open") for r in open_rows] + [(r, "closed") for r in closed_win]
    for lb in labels:
        rules = MAPPING.get(lb)
        if not rules:
            per_label[lb] = {"mapped": None, "reason": MAPPING_NULL.get(lb, "no mapping defined")}
            continue
        e = {"mapped": rules, "case_record_types": sorted({r[2] for r, _ in allrows if lb in label_of({lb: rules}, r[0], r[1])})}
        cnt = {"open_file_rows": 0, "open_file_with_latlng": 0, "closed_365d": 0, "closed_365d_with_latlng": 0}
        win30 = {k: {"open_file_30d": 0, "open_file_30d_with_latlng": 0, "all_30d": 0, "all_30d_with_latlng": 0}
                 for k in anchors}
        for r, kind in allrows:
            if lb not in label_of({lb: rules}, r[0], r[1]):
                continue
            has = bool(r[6] and r[7])
            if kind == "open":
                cnt["open_file_rows"] += 1
                cnt["open_file_with_latlng"] += has
            else:
                cnt["closed_365d"] += 1
                cnt["closed_365d_with_latlng"] += has
            for k, a in anchors.items():
                if r[4] and r[4] >= a - timedelta(days=NEARBY_DAYS):
                    w = win30[k]
                    w["all_30d"] += 1
                    w["all_30d_with_latlng"] += has
                    if kind == "open":
                        w["open_file_30d"] += 1
                        w["open_file_30d_with_latlng"] += has
        e["counts"] = cnt
        e["last_30_days"] = win30
        d = sorted(fix_rows.get(lb, []))
        e["fix_time"] = {"n": len(d), "median_days": round(pct(d, 0.5), 2) if d else None,
                         "p75_days": round(pct(d, 0.75), 2) if d else None}
        per_label[lb] = e
    result["per_label"] = per_label
    result["lookup"] = lookup_test(open_rows, allnewest)
    result["peak_rss_mb"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1048576, 1)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=1, default=str) + "\n")
    print("wrote", args.out)


def cell(lat, lng):
    dlat = CELL_M / 111320.0
    dlng = CELL_M / (111320.0 * math.cos(math.radians(TEST_POINT[0])))
    return int(math.floor(lat / dlat)), int(math.floor(lng / dlng))


def lookup_test(open_rows, anchor):
    out = {"point": list(TEST_POINT), "radius_m": RADIUS_M, "cell_m": CELL_M, "labels": {}}
    items = []
    for r in open_rows:
        try:
            lat, lng = float(r[6]), float(r[7])
        except (TypeError, ValueError):
            continue
        for lb in label_of(MAPPING, r[0], r[1]):
            items.append((lb, lat, lng, r[4]))
    out["indexed_open_rows"] = len(items)
    tracemalloc.start()
    t0 = time.perf_counter()
    grid = defaultdict(list)
    for it in items:
        gi, gj = cell(it[1], it[2])
        grid[(it[0], gi, gj)].append(it)
    out["index_build_ms"] = round((time.perf_counter() - t0) * 1000, 1)
    cur, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    out["index_memory_mb_tracemalloc"] = round(cur / 1048576, 2)
    out["index_cells"] = len(grid)

    def query(lb, since):
        gi, gj = cell(*TEST_POINT)
        hits = []
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for it in grid.get((lb, gi + di, gj + dj), ()):
                    if it[3] and it[3] >= since:
                        d = hav(TEST_POINT[0], TEST_POINT[1], it[1], it[2])
                        if d <= RADIUS_M:
                            hits.append((round(d, 1), it[3].date().isoformat()))
        return sorted(hits)

    for lb in SAMPLE_LABELS:
        if lb not in MAPPING:
            out["labels"][lb] = "not mapped"
            continue
        res = {}
        for k, a in (("anchor_today", TODAY), ("anchor_newest_data", anchor)):
            since = a - timedelta(days=NEARBY_DAYS)
            reps = 200
            t0 = time.perf_counter()
            for _ in range(reps):
                hits = query(lb, since)
            ms = (time.perf_counter() - t0) * 1000 / reps
            res[k] = {"hits_within_75m_30d": len(hits), "lookup_ms": round(ms, 3), "nearest": hits[:3]}
        res["hits_within_75m_any_age_open"] = len(query(lb, datetime(2000, 1, 1)))
        out["labels"][lb] = res
    return out


if __name__ == "__main__":
    main()
