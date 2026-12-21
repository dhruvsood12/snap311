"""Prototype of V2's offline jurisdiction resolver (standard library only).

Loads ca_boundaries.v1.geojson (built by scripts/build_boundaries.py) and answers
"which California city or unincorporated county is this point in?":
  - bbox prefilter, then even-odd ray casting over each feature's edges, bucketed
    by latitude band so a lookup only walks the edges that cross its row;
  - near_boundary when any city or county line is within 150 m, using
    point-to-segment distance in metres from a grid of boundary segments;
  - a coastal buffer: a point outside every county but within 300 m of one
    resolves to the nearest county (flagged), unless the nearest CA line is a
    land border (snap311.land_border in the file), so a point just inside
    Nevada, Oregon, Arizona or Mexico stays outside CA.

Writes docs/evidence/v2/boundaries_check.json.

Run from the repo root, where <cache-dir> is the directory build_boundaries.py was given as --cache:
  .venv/bin/python -I scripts/resolver_prototype.py \
      --geojson <cache-dir>/ca_boundaries.v1.geojson
"""
import argparse
import hashlib
import json
import math
import resource
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
R_M = 6371008.8
K = R_M * math.pi / 180.0
BAND_DEG = 0.01
CELL_DEG = 0.01
NEAR_BOUNDARY_M = 150.0
COASTAL_BUFFER_M = 300.0
LAND_MATCH_M = 2.0
REPEATS = 200

POINTS = [
    ("sf_city_hall", "SF City Hall", 37.7793, -122.4193, {"kind": "place", "name": "San Francisco"}),
    ("la_city_hall", "LA City Hall", 34.0537, -118.2428, {"kind": "place", "name": "Los Angeles"}),
    ("sd_city_admin", "SD City Admin", 32.7157, -117.1611, {"kind": "place", "name": "San Diego"}),
    ("van_nuys", "Van Nuys", 34.1866, -118.4487, {"kind": "place", "name": "Los Angeles"}),
    ("east_la", "East LA", 34.0239, -118.1720, {"kind": "county", "county": "Los Angeles"}),
    ("beverly_hills", "Beverly Hills", 34.0736, -118.4004, {"kind": "place", "name": "Beverly Hills"}),
    ("west_hollywood", "West Hollywood", 34.0900, -118.3617, {"kind": "place", "name": "West Hollywood"}),
    ("culver_city", "Culver City", 34.0211, -118.3965, {"kind": "place", "name": "Culver City"}),
    ("santa_monica", "Santa Monica", 34.0195, -118.4912, {"kind": "place", "name": "Santa Monica"}),
    ("sf_daly_city_line", "SF/Daly City line", 37.7083, -122.4600, {"near_boundary": True}),
    ("yerba_buena_island", "Yerba Buena Island", 37.8100, -122.3640, {"kind": "place", "name": "San Francisco"}),
    ("santa_monica_pier", "Santa Monica Pier", 34.0094, -118.4973, {"county": "Los Angeles"}),
    ("avalon", "Avalon", 33.3428, -118.3282, {"kind": "place", "name": "Avalon"}),
    ("fresno_city_hall", "Fresno City Hall", 36.7378, -119.7871, {"kind": "place", "name": "Fresno"}),
    ("stateline_nv", "Stateline NV", 38.9616, -119.9406, {"kind": "outside"}),
    ("tijuana", "Tijuana", 32.5149, -117.0382, {"kind": "outside"}),
    ("open_ocean", "Open ocean", 33.5, -120.5, {"kind": "outside"}),
]


class Feature:
    __slots__ = ("geoid", "name", "kind", "county_fips", "bbox", "bands", "edges")


class Resolver:
    def __init__(self, path, near_m=NEAR_BOUNDARY_M, coastal_m=COASTAL_BUFFER_M):
        self.near_m = near_m
        self.coastal_m = coastal_m
        t0 = time.perf_counter()
        raw = Path(path).read_bytes()
        t1 = time.perf_counter()
        fc = json.loads(raw)
        t2 = time.perf_counter()
        self.features = []
        self.cells = {}
        self.land_cells = {}
        for fi, feat in enumerate(fc["features"]):
            self.features.append(self._index_feature(fi, feat))
        land = (fc.get("snap311") or {}).get("land_border") or {"coordinates": []}
        self.land_segments = 0
        for line in land["coordinates"]:
            for i in range(len(line) - 1):
                (x1, y1), (x2, y2) = line[i], line[i + 1]
                if x1 != x2 or y1 != y2:
                    self._grid_segment((x1, y1, x2, y2), -1, self.land_cells)
                    self.land_segments += 1
        self.places = [f for f in self.features if f.kind == "place"]
        self.counties = [f for f in self.features if f.kind == "county"]
        t3 = time.perf_counter()
        self.sha256 = hashlib.sha256(raw).hexdigest()
        self.bytes = len(raw)
        self.timing_ms = {
            "read": round((t1 - t0) * 1000, 1),
            "json_parse": round((t2 - t1) * 1000, 1),
            "index": round((t3 - t2) * 1000, 1),
            "total": round((t3 - t0) * 1000, 1),
        }

    def _index_feature(self, fi, feat):
        props = feat["properties"]
        geom = feat["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        f = Feature()
        f.geoid = props["geoid"]
        f.name = props["name"]
        f.kind = props["kind"]
        f.county_fips = props["county_fips"]
        f.bands = {}
        f.edges = 0
        minx = miny = math.inf
        maxx = maxy = -math.inf
        for poly in polys:
            for ring in poly:
                for i in range(len(ring) - 1):
                    x1, y1 = ring[i]
                    x2, y2 = ring[i + 1]
                    if x1 == x2 and y1 == y2:
                        continue
                    edge = (x1, y1, x2, y2)
                    lo, hi = (y1, y2) if y1 <= y2 else (y2, y1)
                    for b in range(math.floor(lo / BAND_DEG), math.floor(hi / BAND_DEG) + 1):
                        f.bands.setdefault(b, []).append(edge)
                    self._grid_segment(edge, fi, self.cells)
                    f.edges += 1
                    minx = min(minx, x1, x2)
                    maxx = max(maxx, x1, x2)
                    miny = min(miny, lo)
                    maxy = max(maxy, hi)
        f.bbox = (minx, miny, maxx, maxy)
        return f

    @staticmethod
    def _grid_segment(edge, fi, cells):
        x1, y1, x2, y2 = edge
        steps = max(1, math.ceil(math.hypot(x2 - x1, y2 - y1) / (CELL_DEG / 2)))
        item = (x1, y1, x2, y2, fi)
        seen = set()
        for s in range(steps + 1):
            t = s / steps
            key = (math.floor((x1 + t * (x2 - x1)) / CELL_DEG), math.floor((y1 + t * (y2 - y1)) / CELL_DEG))
            if key not in seen:
                seen.add(key)
                cells.setdefault(key, []).append(item)

    @staticmethod
    def _contains(f, x, y):
        minx, miny, maxx, maxy = f.bbox
        if x < minx or x > maxx or y < miny or y > maxy:
            return False
        edges = f.bands.get(math.floor(y / BAND_DEG))
        if not edges:
            return False
        inside = False
        for x1, y1, x2, y2 in edges:
            if (y1 > y) != (y2 > y):
                if x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                    inside = not inside
        return inside

    def nearest_line(self, x, y, radius_m, kind=None, cells=None):
        cells = self.cells if cells is None else cells
        coslat = math.cos(math.radians(y))
        rx = radius_m / (K * coslat)
        ry = radius_m / K
        ix0 = math.floor((x - rx) / CELL_DEG) - 1
        ix1 = math.floor((x + rx) / CELL_DEG) + 1
        iy0 = math.floor((y - ry) / CELL_DEG) - 1
        iy1 = math.floor((y + ry) / CELL_DEG) + 1
        best = radius_m
        best_fi = None
        kx = K * coslat
        for ix in range(ix0, ix1 + 1):
            for iy in range(iy0, iy1 + 1):
                for x1, y1, x2, y2, fi in cells.get((ix, iy), ()):
                    if kind is not None and self.features[fi].kind != kind:
                        continue
                    ax = (x1 - x) * kx
                    ay = (y1 - y) * K
                    dx = (x2 - x) * kx - ax
                    dy = (y2 - y) * K - ay
                    den = dx * dx + dy * dy
                    t = 0.0 if den == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / den))
                    d = math.hypot(ax + t * dx, ay + t * dy)
                    if d <= best:
                        best = d
                        best_fi = fi
        if best_fi is None:
            return None, None
        return best, (self.features[best_fi] if best_fi >= 0 else None)

    def resolve(self, lat, lon):
        x, y = lon, lat
        place_hits = [f for f in self.places if self._contains(f, x, y)]
        county_hits = [f for f in self.counties if self._contains(f, x, y)]
        place = place_hits[0] if place_hits else None
        county = county_hits[0] if county_hits else None
        resolved_by = "polygon" if county is not None else None
        buffer_refused = None
        if county is None:
            d, f = self.nearest_line(x, y, self.coastal_m, kind="county")
            if f is not None:
                d_land, _ = self.nearest_line(x, y, self.coastal_m, cells=self.land_cells)
                if d_land is not None and d_land <= d + LAND_MATCH_M:
                    buffer_refused = f"land border {round(d_land, 1)} m from {f.name} County"
                else:
                    county = f
                    resolved_by = "coastal_buffer"
        line_m, line_f = self.nearest_line(x, y, self.near_m)
        near = line_f is not None or resolved_by == "coastal_buffer"
        if place is not None:
            kind, target = "place", place
        elif county is not None:
            kind, target = "county", county
        else:
            kind, target = "outside", None
        return {
            "kind": kind,
            "id": target.geoid if target else None,
            "name": target.name if target else None,
            "county": county.name if county else None,
            "county_fips": county.geoid if county else None,
            "near_boundary": near,
            "nearest_line_m": round(line_m, 1) if line_m is not None else None,
            "nearest_line_feature": f"{line_f.kind}:{line_f.name}" if line_f is not None else None,
            "resolved_by": resolved_by,
            "coastal_buffer_refused": buffer_refused,
            "hits": {"place": len(place_hits), "county": len(county_hits)},
        }


def in_any_county(resolver, lat, lon):
    return any(resolver._contains(f, lon, lat) for f in resolver.counties)


def walk_out(resolver, lat, lon, east, beyond_m, step_m=5.0, max_steps=20000):
    dlon = step_m / (K * math.cos(math.radians(lat))) * (1 if east else -1)
    inside = in_any_county(resolver, lat, lon)
    for _ in range(max_steps):
        if not inside:
            d, _ = resolver.nearest_line(lon, lat, beyond_m + 50, kind="county")
            if d is not None and d >= beyond_m:
                return lat, round(lon, 6)
        lon += dlon
        inside = in_any_county(resolver, lat, lon)
    return None


def derived_probes(resolver):
    probes = []
    p = walk_out(resolver, 37.7793, -122.4193, east=False, beyond_m=150.0)
    if p is not None:
        probes.append((
            "offshore_sf_150m",
            "Due west of SF City Hall, 150 m past the first county edge (TIGER's offshore line)",
            p[0], p[1],
            {"kind": "county", "county": "San Francisco", "resolved_by": "coastal_buffer"},
        ))
    lat, lon = 38.9616, -119.9406
    while not in_any_county(resolver, lat, lon):
        lon -= 5.0 / (K * math.cos(math.radians(lat)))
    p = walk_out(resolver, lat, lon, east=True, beyond_m=100.0)
    if p is not None:
        probes.append((
            "nevada_100m",
            "Stateline NV latitude, 100 m east of the CA line",
            p[0], p[1],
            {"kind": "outside", "near_boundary": True},
        ))
    return probes


def run_point(resolver, pid, label, lat, lon, expect):
    result = resolver.resolve(lat, lon)
    t0 = time.perf_counter()
    for _ in range(REPEATS):
        resolver.resolve(lat, lon)
    ms = (time.perf_counter() - t0) * 1000 / REPEATS
    misses = check(result, expect)
    flag = "PASS" if not misses else "FAIL"
    print(f"{flag} {pid:20s} {result['kind']:7s} {str(result['name']):22s} county={str(result['county']):16s} "
          f"near={result['near_boundary']!s:5s} line_m={result['nearest_line_m']} by={result['resolved_by']} "
          f"refused={result['coastal_buffer_refused']} {ms:.3f} ms")
    return {
        "id": pid,
        "label": label,
        "lat": lat,
        "lon": lon,
        "expect": expect,
        "result": result,
        "ms_per_lookup": round(ms, 3),
        "pass": not misses,
        "misses": misses,
    }, ms


def check(result, expect):
    misses = {}
    for key, want in expect.items():
        if result.get(key) != want:
            misses[key] = {"want": want, "got": result.get(key)}
    return misses


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--geojson", required=True, type=Path)
    ap.add_argument("--out", type=Path, default=ROOT / "docs" / "evidence" / "v2" / "boundaries_check.json")
    args = ap.parse_args()

    geojson = args.geojson.resolve()
    resolver = Resolver(geojson)
    sidecar = geojson.with_name(geojson.name + ".sha256")
    expected_sha = sidecar.read_text().split()[0] if sidecar.exists() else None
    build_path = geojson.with_name(geojson.name.replace(".geojson", ".build.json"))
    build = json.loads(build_path.read_text()) if build_path.exists() else None

    rows = []
    all_ms = []
    for pid, label, lat, lon, expect in POINTS:
        row, ms = run_point(resolver, pid, label, lat, lon, expect)
        rows.append(row)
        all_ms.append(ms)
    probe_rows = []
    for pid, label, lat, lon, expect in derived_probes(resolver):
        row, _ = run_point(resolver, pid, label, lat, lon, expect)
        probe_rows.append(row)

    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rss_mb = rss / 1e6 if sys.platform == "darwin" else rss / 1e3
    n_pass = sum(1 for r in rows if r["pass"])
    evidence = {
        "generated_by": "scripts/resolver_prototype.py",
        "python": sys.version.split()[0],
        "stdlib_only": True,
        "geojson": {
            "file": geojson.name,
            "bytes": resolver.bytes,
            "megabytes": round(resolver.bytes / 1e6, 2),
            "sha256": resolver.sha256,
            "sha256_sidecar": expected_sha,
            "sha256_matches_sidecar": expected_sha == resolver.sha256,
            "features": {"county": len(resolver.counties), "place": len(resolver.places)},
            "edges": sum(f.edges for f in resolver.features),
            "land_border_segments": resolver.land_segments,
            "grid_cells": len(resolver.cells),
        },
        "load_ms": resolver.timing_ms,
        "peak_rss_mb": round(rss_mb, 1),
        "params": {
            "near_boundary_m": resolver.near_m,
            "coastal_buffer_m": resolver.coastal_m,
            "band_deg": BAND_DEG,
            "cell_deg": CELL_DEG,
            "repeats_per_point": REPEATS,
        },
        "lookup_ms": {
            "mean": round(statistics.mean(all_ms), 3),
            "median": round(statistics.median(all_ms), 3),
            "max": round(max(all_ms), 3),
        },
        "summary": {
            "passed": n_pass,
            "total": len(rows),
            "derived_probes_passed": sum(1 for r in probe_rows if r["pass"]),
            "derived_probes_total": len(probe_rows),
        },
        "points": rows,
        "derived_probes_note": "Not from the brief: points the script finds by walking from brief coordinates, to show the coastal buffer working offshore and being refused at a land border.",
        "derived_probes": probe_rows,
    }
    if build is not None:
        evidence["build"] = {
            "year": build.get("year"),
            "tolerance_m": build.get("tolerance_m"),
            "sources": [
                {k: s.get(k) for k in ("url", "final_url", "http_status", "bytes", "last_modified", "sha256")}
                for s in build.get("sources", {}).values()
            ],
            "place_records_total": build.get("place_records_total"),
            "place_class_counts": build.get("place_class_counts"),
            "features": build.get("features"),
            "coverage_valid_before_simplify": build.get("coverage_valid_before_simplify"),
            "coverage_valid_after_simplify": build.get("coverage_valid_after_simplify"),
            "vertices": build.get("vertices"),
            "deviation_m": build.get("deviation_m"),
            "multi_county_places": build.get("multi_county_places"),
            "land_border_km": build.get("land_border_km"),
        }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(evidence, indent=2, ensure_ascii=False) + "\n")
    print(f"load {resolver.timing_ms['total']} ms, {resolver.bytes} bytes, sha256 {resolver.sha256}, "
          f"sidecar match {expected_sha == resolver.sha256}")
    n_probe = sum(1 for r in probe_rows if r["pass"])
    print(f"{n_pass}/{len(rows)} points pass, {n_probe}/{len(probe_rows)} derived probes pass; wrote {args.out}")
    return 0 if n_pass == len(rows) and n_probe == len(probe_rows) else 1


if __name__ == "__main__":
    sys.exit(main())
