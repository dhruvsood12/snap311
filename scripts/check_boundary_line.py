"""Measure how serve/geo/resolver.py answers next to one city line, against the original TIGER/Line polygons.

Read-only and offline: it reads the TIGER places zip that scripts/build_boundaries.py downloaded and the
boundary file, and prints JSON to stdout. Nothing is written.

The shared line of --city and --neighbour is taken from the original (unsimplified) TIGER polygons and
sampled every --step metres. Each sample is moved perpendicular to the line by each offset, to both sides; a
point counts on the side whose original polygon contains it. Each point is then resolved on the simplified
boundary file, as the API would answer it. --no-snap turns off the resolver's adapter-city snap, to show what
the simplified polygons alone answer.

The default pair is San Francisco (0667000) and Daly City (0617918). Others used for V2:
  Los Angeles 0644000 with Beverly Hills 0606308, or Culver City 0617568.

Needs pyshp and shapely (the geo venv); the resolver itself is standard library only.

Run:
  /Users/dhruvsood/snap311-wt/v2-cache/geo-venv/bin/python -I scripts/check_boundary_line.py \
      --tiger /Users/dhruvsood/snap311-wt/v2-cache/tiger/tl_2026_06_place.zip \
      --geojson serve/cache/ca_boundaries.v1.geojson
"""
import argparse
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


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tiger", required=True, type=Path, help="tl_<year>_06_place.zip")
    ap.add_argument("--geojson", required=True, type=Path, help="ca_boundaries.v1.geojson")
    ap.add_argument("--city", default="0667000", help="GEOID of the adapter city")
    ap.add_argument("--neighbour", default="0617918", help="GEOID of the place across the line")
    ap.add_argument("--step", type=float, default=10.0)
    ap.add_argument("--no-snap", action="store_true")
    args = ap.parse_args()

    if args.no_snap:
        resolver.ADAPTER_SNAP_M = -1.0
    places = tiger_places(args.tiger, {args.city, args.neighbour})
    city_name, city_deg = places[args.city]
    neighbour_name, neighbour_deg = places[args.neighbour]
    lon0, lat0 = neighbour_deg.centroid.x, neighbour_deg.centroid.y
    kx = resolver.K * math.cos(math.radians(lat0))

    def to_m(c):
        return np.column_stack(((c[:, 0] - lon0) * kx, (c[:, 1] - lat0) * resolver.K))

    city, neighbour = shapely.transform(city_deg, to_m), shapely.transform(neighbour_deg, to_m)
    line = city.boundary.intersection(neighbour.buffer(1.0))
    parts = [p for p in getattr(line, "geoms", [line]) if p.length >= 2 * args.step]
    samples = []
    for part in parts:
        n = int(part.length // args.step)
        samples += [(part.interpolate(i * args.step), part.interpolate(i * args.step + 1.0)) for i in range(1, n - 1)]
    boundaries = resolver.Boundaries.from_file(args.geojson, resolver.BOUNDARIES_SHA256)
    out = {
        "generated_by": "scripts/check_boundary_line.py",
        "city": {"geoid": args.city, "name": city_name},
        "neighbour": {"geoid": args.neighbour, "name": neighbour_name},
        "snap_m": None if args.no_snap else resolver.ADAPTER_SNAP_M,
        "line_m": round(sum(p.length for p in parts), 1),
        "step_m": args.step,
        "samples": len(samples),
        "offsets": {},
    }
    for d in OFFSETS_M:
        tally = {"city_side": 0, "city_side_answered_city": 0, "neighbour_side": 0,
                 "neighbour_side_answered_neighbour": 0, "neighbour_side_answered_city": 0}
        city_side_misses = []
        for a, b in samples:
            tx, ty = b.x - a.x, b.y - a.y
            norm = math.hypot(tx, ty)
            nx, ny = -ty / norm, tx / norm
            for sign in (1, -1):
                p = Point(a.x + sign * d * nx, a.y + sign * d * ny)
                if abs(line.distance(p) - d) > 0.5:
                    continue
                lat, lng = p.y / resolver.K + lat0, p.x / kx + lon0
                j = boundaries.resolve(lat, lng)
                answered_city = j.place_geoid == args.city
                if city.contains(p):
                    tally["city_side"] += 1
                    tally["city_side_answered_city"] += answered_city
                    if not answered_city:
                        city_side_misses.append([round(lat, 6), round(lng, 6), j.name])
                elif neighbour.contains(p):
                    tally["neighbour_side"] += 1
                    tally["neighbour_side_answered_neighbour"] += j.place_geoid == args.neighbour
                    tally["neighbour_side_answered_city"] += answered_city
        out["offsets"][str(d)] = {**tally, "city_side_misses": city_side_misses}
    print(json.dumps(out, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
