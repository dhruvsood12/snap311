"""Measure how serve/geo/resolver.py answers next to city lines, against the original TIGER/Line polygons.

Offline: it reads the TIGER places zip that scripts/build_boundaries.py downloaded, the boundary file and the
build manifest, and writes one JSON (--out, else stdout). The committed output is
docs/evidence/v2/boundary_line_check.json.

- **Lines.** For each pair in PAIRS (an adapter city and a neighbour), the shared line is taken from the
  original TIGER polygons and sampled every --step metres. Each sample is moved perpendicular to the line by
  each of OFFSETS_M, to both sides; a point counts on the side whose original polygon contains it. Each point
  is resolved on the simplified boundary file twice: as the API answers (the 15 m adapter snap on) and with
  the snap off, which is what the simplified polygons alone answer. The snap-off run lists every point on the
  city's side that does not answer the city.
- **Sweeps.** For each city in SWEEPS, its whole original boundary (every ring) is sampled every --step
  metres, and each sample is moved SWEEP_INSIDE_M into the city. A point that does not answer the city, with
  the snap on, is a residual miss; each is listed with its answer and near_boundary.
- **Manifest.** The build's tolerance_m and deviation_m block are copied from ca_boundaries.v1.build.json.

Needs pyshp and shapely (the geo venv); the resolver itself is standard library only.

Run, where <cache-dir> is the directory build_boundaries.py was given as --cache:
  <cache-dir>/geo-venv/bin/python -I scripts/check_boundary_line.py \
      --tiger <cache-dir>/tiger/tl_2026_06_place.zip \
      --geojson serve/cache/ca_boundaries.v1.geojson \
      --build <cache-dir>/ca_boundaries.v1.build.json \
      --out docs/evidence/v2/boundary_line_check.json
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
import shapefile
import shapely
from shapely.geometry import Point, shape

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from serve.geo import resolver

OFFSETS_M = (1, 2, 3, 5, 8, 10, 12, 15, 20)
PAIRS = (("0667000", "0617918"), ("0644000", "0606308"), ("0644000", "0617568"))
SWEEPS = ("0667000", "0644000", "0666000")
SWEEP_INSIDE_M = 1.0


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def tiger_places(path, geoids):
    reader = shapefile.Reader(str(path))
    fields = [f[0] for f in reader.fields[1:]]
    found = {}
    for record, shp in zip(reader.iterRecords(), reader.iterShapes()):
        row = dict(zip(fields, record))
        if row["GEOID"] in geoids:
            found[row["GEOID"]] = (row["NAME"], shape(shp.__geo_interface__))
    missing = set(geoids) - set(found)
    if missing:
        raise SystemExit(f"not in {path}: {sorted(missing)}")
    return found


class Frame:
    """A local metric frame (metres east and north of an origin), accurate enough over one city."""

    def __init__(self, lon0, lat0):
        self.lon0, self.lat0 = lon0, lat0
        self.kx = resolver.K * math.cos(math.radians(lat0))

    def to_m(self, geom):
        return shapely.transform(geom, lambda c: np.column_stack(((c[:, 0] - self.lon0) * self.kx,
                                                                   (c[:, 1] - self.lat0) * resolver.K)))

    def to_deg(self, p):
        return p.y / resolver.K + self.lat0, p.x / self.kx + self.lon0


def samples_along(lines, step):
    out = []
    for part in lines:
        n = int(part.length // step)
        for i in range(1, n - 1):
            a, b = part.interpolate(i * step), part.interpolate(i * step + 1.0)
            norm = math.hypot(b.x - a.x, b.y - a.y)
            out.append((a, -(b.y - a.y) / norm, (b.x - a.x) / norm))
    return out


def resolve(boundaries, lat, lng, snap):
    saved = resolver.ADAPTER_SNAP_M
    resolver.ADAPTER_SNAP_M = saved if snap else -1.0
    try:
        return boundaries.resolve(lat, lng)
    finally:
        resolver.ADAPTER_SNAP_M = saved


def check_line(boundaries, places, city_id, neighbour_id, step):
    city_name, city_deg = places[city_id]
    neighbour_name, neighbour_deg = places[neighbour_id]
    frame = Frame(neighbour_deg.centroid.x, neighbour_deg.centroid.y)
    city, neighbour = frame.to_m(city_deg), frame.to_m(neighbour_deg)
    shapely.prepare(city)
    shapely.prepare(neighbour)
    line = city.boundary.intersection(neighbour.buffer(1.0))
    parts = [p for p in getattr(line, "geoms", [line]) if p.length >= 2 * step]
    samples = samples_along(parts, step)
    runs = {}
    for run, snap in (("snap", True), ("no_snap", False)):
        offsets = {}
        for d in OFFSETS_M:
            tally = {"city_side": 0, "city_side_answered_city": 0, "neighbour_side": 0,
                     "neighbour_side_answered_neighbour": 0, "neighbour_side_answered_city": 0}
            misses = []
            for a, nx, ny in samples:
                for sign in (1, -1):
                    p = Point(a.x + sign * d * nx, a.y + sign * d * ny)
                    if abs(line.distance(p) - d) > 0.5:
                        continue
                    lat, lng = frame.to_deg(p)
                    j = resolve(boundaries, lat, lng, snap)
                    answered_city = j.place_geoid == city_id
                    if city.contains(p):
                        tally["city_side"] += 1
                        tally["city_side_answered_city"] += answered_city
                        if not answered_city:
                            misses.append({"lat": round(lat, 6), "lng": round(lng, 6), "answered": j.name,
                                           "near_boundary": j.near_boundary})
                    elif neighbour.contains(p):
                        tally["neighbour_side"] += 1
                        tally["neighbour_side_answered_neighbour"] += j.place_geoid == neighbour_id
                        tally["neighbour_side_answered_city"] += answered_city
            offsets[str(d)] = {**tally, "city_side_misses": misses}
        runs[run] = offsets
    return {"city": {"geoid": city_id, "name": city_name}, "neighbour": {"geoid": neighbour_id, "name": neighbour_name},
            "line_m": round(sum(p.length for p in parts), 1), "samples": len(samples), **runs}


def sweep(boundaries, places, city_id, step):
    name, city_deg = places[city_id]
    frame = Frame(city_deg.centroid.x, city_deg.centroid.y)
    city = frame.to_m(city_deg)
    shapely.prepare(city)
    boundary = city.boundary
    parts = [p for p in getattr(boundary, "geoms", [boundary]) if p.length >= 2 * step]
    checked, misses = 0, []
    for a, nx, ny in samples_along(parts, step):
        for sign in (1, -1):
            p = Point(a.x + sign * SWEEP_INSIDE_M * nx, a.y + sign * SWEEP_INSIDE_M * ny)
            if city.contains(p):
                break
        else:
            continue
        checked += 1
        lat, lng = frame.to_deg(p)
        j = boundaries.resolve(lat, lng)
        if j.place_geoid != city_id:
            misses.append({"lat": round(lat, 6), "lng": round(lng, 6), "answered": j.name, "id": j.id,
                           "near_boundary": j.near_boundary})
    return {"city": {"geoid": city_id, "name": name}, "boundary_m": round(sum(p.length for p in parts), 1),
            "points": checked, "misses": len(misses), "all_misses_near_boundary": all(m["near_boundary"] for m in misses),
            "miss_points": misses}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tiger", required=True, type=Path, help="tl_<year>_06_place.zip")
    ap.add_argument("--geojson", required=True, type=Path, help="ca_boundaries.v1.geojson")
    ap.add_argument("--build", required=True, type=Path, help="ca_boundaries.v1.build.json")
    ap.add_argument("--step", type=float, default=10.0)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()

    boundaries = resolver.Boundaries.from_file(args.geojson, resolver.BOUNDARIES_SHA256)
    manifest = json.loads(args.build.read_text())
    places = tiger_places(args.tiger, {g for pair in PAIRS for g in pair} | set(SWEEPS))
    out = {
        "generated_by": "scripts/check_boundary_line.py",
        "boundaries": {"file": args.geojson.name, "version": resolver.BOUNDARIES_VERSION,
                       "sha256": resolver.BOUNDARIES_SHA256},
        "tiger": {"file": args.tiger.name, "sha256": sha256(args.tiger)},
        "build_manifest": {"file": args.build.name, "tolerance_m": manifest.get("tolerance_m"),
                           "deviation_m": manifest.get("deviation_m")},
        "params": {"step_m": args.step, "offsets_m": list(OFFSETS_M), "snap_m": resolver.ADAPTER_SNAP_M,
                   "near_boundary_m": resolver.NEAR_BOUNDARY_M, "sweep_inside_m": SWEEP_INSIDE_M},
        "lines": [check_line(boundaries, places, city, neighbour, args.step) for city, neighbour in PAIRS],
        "sweeps": [sweep(boundaries, places, city, args.step) for city in SWEEPS],
    }
    text = json.dumps(out, indent=1, ensure_ascii=False) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text)
        print(f"wrote {args.out}")
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
