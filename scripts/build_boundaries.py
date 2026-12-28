"""Build the offline jurisdiction boundary file for V2 (California cities and counties).

Source: Census TIGER/Line (legal boundaries, not the clipped cartographic files).
  places:   tl_<year>_06_place.zip, incorporated places only (CDPs dropped)
  counties: tl_<year>_us_county.zip, filtered to STATEFP 06

Places and counties are cut into atoms (each place split by county, plus each
county's unincorporated remainder). The atoms form one polygonal coverage, which
is simplified with shapely.coverage_simplify so every shared edge (city to city,
city to county, county to county) keeps identical vertices. Places and counties
are then rebuilt as unions of their simplified atoms.

TIGER counties run about 3 nautical miles offshore, so piers sit inside them.
The FeatureCollection also carries snap311.land_border: the parts of the CA
outline shared with Arizona, Nevada, Oregon and Mexico, where a resolver must
not apply its coastal buffer.

Outputs in --cache:
  ca_boundaries.v1.geojson         properties {geoid, name, kind, county_fips}
  ca_boundaries.v1.geojson.sha256
  ca_boundaries.v1.build.json      sources (URL, bytes, Last-Modified), filter, counts, error stats
  tiger/                            downloaded zips (conditional GET)

This is a build tool. It needs pyshp and shapely (the geo venv); the runtime
resolver does not.

Without --run it says what it would do and sends nothing. With --run it needs --cache.

Run, where <cache-dir> is a directory outside the repo that holds the geo venv and the downloads:
  <cache-dir>/geo-venv/bin/python -I scripts/build_boundaries.py --cache <cache-dir> --run
"""
import argparse
import collections
import datetime
import hashlib
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
import shapefile
import shapely
from shapely.geometry import mapping, shape
from shapely.geometry.polygon import orient

UA = "snap311-v2-research"
STATEFP = "06"
OUT_NAME = "ca_boundaries.v1.geojson"
R_M = 6371008.8
K = R_M * math.pi / 180.0
LON0 = -119.5
MIN_ATOM_M2 = 1.0
PLACE_MTFCC = "G4110"
PLACE_CLASSFP = {"C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"}
NEIGHBOR_STATEFP = {"04": "AZ", "32": "NV", "41": "OR"}
NEIGHBOR_SNAP_M = 100.0
MEXICO_BOX = (-117.124, 32.0, -114.0, 32.72)


def tiger_urls(year):
    base = f"https://www2.census.gov/geo/tiger/TIGER{year}"
    return {
        "place": f"{base}/PLACE/tl_{year}_{STATEFP}_place.zip",
        "county": f"{base}/COUNTY/tl_{year}_us_county.zip",
    }


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(url, dest, state):
    prev = state.get(url) or {}
    headers = {"User-Agent": UA}
    if dest.exists() and prev.get("bytes") == dest.stat().st_size:
        if prev.get("etag"):
            headers["If-None-Match"] = prev["etag"]
        if prev.get("last_modified"):
            headers["If-Modified-Since"] = prev["last_modified"]
    req = urllib.request.Request(url, headers=headers)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=600) as resp:
            tmp = dest.with_name(dest.name + ".part")
            with open(tmp, "wb") as f:
                while True:
                    chunk = resp.read(1 << 20)
                    if not chunk:
                        break
                    f.write(chunk)
            declared = resp.headers.get("Content-Length")
            if declared is not None and int(declared) != tmp.stat().st_size:
                raise RuntimeError(f"short download for {url}: {tmp.stat().st_size} of {declared} bytes")
            os.replace(tmp, dest)
            status = resp.status
            final_url = resp.geturl()
            etag = resp.headers.get("ETag")
            last_modified = resp.headers.get("Last-Modified")
    except urllib.error.HTTPError as e:
        if e.code != 304:
            raise
        status = 304
        final_url = prev.get("final_url", url)
        etag = prev.get("etag")
        last_modified = prev.get("last_modified")
    rec = {
        "url": url,
        "final_url": final_url,
        "http_status": status,
        "etag": etag,
        "last_modified": last_modified,
        "bytes": dest.stat().st_size,
        "sha256": sha256_file(dest),
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "seconds": round(time.perf_counter() - t0, 1),
    }
    state[url] = rec
    return rec


def to_xy(coords):
    lon = coords[:, 0]
    lat = coords[:, 1]
    return np.column_stack([(lon - LON0) * np.cos(np.radians(lat)) * K, lat * K])


def to_lonlat(coords):
    lat = coords[:, 1] / K
    lon = coords[:, 0] / (K * np.cos(np.radians(lat))) + LON0
    return np.column_stack([lon, lat])


def polygonal(geom):
    if geom is None or geom.is_empty:
        return None
    queue = [geom]
    parts = []
    while queue:
        g = queue.pop(0)
        if g.geom_type == "Polygon":
            if g.area > 0:
                parts.append(g)
        elif g.geom_type in ("MultiPolygon", "GeometryCollection"):
            queue.extend(shapely.get_parts(g))
    if not parts:
        return None
    if len(parts) == 1:
        return parts[0]
    return shapely.multipolygons(parts)


def read_layer(zip_path, keep):
    reader = shapefile.Reader(str(zip_path))
    names = [f[0] for f in reader.fields[1:]]
    rows = []
    for i, rec in enumerate(reader.iterRecords()):
        row = dict(zip(names, rec))
        rows.append((i, row))
    kept = [(i, row) for i, row in rows if keep(row)]
    out = []
    for i, row in kept:
        geom = shape(reader.shape(i).__geo_interface__)
        out.append((row, geom))
    reader.close()
    return [row for _, row in rows], out


def make_valid_count(geoms):
    fixed = 0
    out = []
    for g in geoms:
        if not g.is_valid:
            g = polygonal(shapely.make_valid(g))
            fixed += 1
        out.append(g)
    return out, fixed


def union_parts(parts):
    if len(parts) == 1:
        return parts[0]
    merged = shapely.coverage_union_all(parts)
    if not merged.is_valid:
        merged = polygonal(shapely.make_valid(shapely.union_all(parts)))
    return polygonal(merged)


def deviation_m(original, simplified):
    pts = shapely.points(shapely.get_coordinates(original.boundary))
    coords = shapely.get_coordinates(simplified.boundary)
    rings = shapely.get_parts(simplified.boundary)
    segs = []
    for ring in rings:
        c = shapely.get_coordinates(ring)
        segs.extend(shapely.linestrings(np.stack([c[:-1], c[1:]], axis=1)))
    tree = shapely.STRtree(segs)
    _, dist = tree.query_nearest(pts, return_distance=True, all_matches=False)
    return dist, len(coords)


def lonlat_geometry(geom_xy):
    geom = shapely.transform(geom_xy, to_lonlat)
    gj = mapping(geom)

    def ring(r):
        out = []
        for x, y in r:
            p = [round(x, 6), round(y, 6)]
            if not out or out[-1] != p:
                out.append(p)
        if out[0] != out[-1]:
            out.append(out[0])
        return out if len(out) >= 4 else None

    def poly(rings):
        rs = [ring(r) for r in rings]
        if rs[0] is None:
            return None
        return [rs[0]] + [r for r in rs[1:] if r is not None]

    if gj["type"] == "Polygon":
        p = poly(gj["coordinates"])
        return {"type": "Polygon", "coordinates": p}
    polys = [p for p in (poly(c) for c in gj["coordinates"]) if p is not None]
    if len(polys) == 1:
        return {"type": "Polygon", "coordinates": polys[0]}
    return {"type": "MultiPolygon", "coordinates": polys}


def lonlat_lines(geom_xy):
    lines = []
    for part in shapely.get_parts(shapely.line_merge(geom_xy)):
        if part.geom_type != "LineString" or part.is_empty:
            continue
        out = []
        for x, y in to_lonlat(shapely.get_coordinates(part)):
            p = [round(float(x), 6), round(float(y), 6)]
            if not out or out[-1] != p:
                out.append(p)
        if len(out) >= 2:
            lines.append(out)
    return lines


def land_border(simplified_counties_xy, neighbors):
    outline = shapely.coverage_union_all(simplified_counties_xy).boundary
    zones = {}
    for fp, label in NEIGHBOR_STATEFP.items():
        geoms = [g for f, g in neighbors if f == fp]
        zones[label] = shapely.union_all(geoms).buffer(NEIGHBOR_SNAP_M)
    mx = shapely.segmentize(shapely.box(*MEXICO_BOX), 0.01)
    zones["MX"] = shapely.transform(mx, to_xy)
    parts = {}
    for label, zone in zones.items():
        piece = shapely.intersection(outline, zone)
        piece = shapely.multilinestrings([p for p in shapely.get_parts(piece) if p.geom_type == "LineString"])
        parts[label] = piece
    land = shapely.union_all(list(parts.values()))
    lengths = {label: round(p.length / 1000, 1) for label, p in parts.items()}
    lengths["outline_total"] = round(outline.length / 1000, 1)
    lengths["land_border_total"] = round(land.length / 1000, 1)
    return land, lengths


def oriented(geom):
    if geom.geom_type == "Polygon":
        return orient(geom, 1.0)
    return shapely.multipolygons([orient(p, 1.0) for p in shapely.get_parts(geom)])


def pct(values, q):
    return float(np.percentile(values, q)) if len(values) else None


def can_write(out):
    """Whether out can be written, told without touching it: by out itself or, if it isn't there yet, by the nearest
    thing above it that is."""
    near = next(p for p in (out, *out.parents) if os.path.lexists(p))
    return os.access(near, os.W_OK) if near == out else os.path.isdir(near) and os.access(near, os.W_OK | os.X_OK)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
                                 allow_abbrev=False)
    ap.add_argument("--run", action="store_true", help="download and build; without it nothing is sent")
    ap.add_argument("--cache", type=Path, help="the folder for the downloads and the outputs; --run needs it")
    ap.add_argument("--year", type=int, default=2026)
    ap.add_argument("--tolerance-m", type=float, default=15.0)
    args = ap.parse_args()
    if args.run and args.cache is None:
        ap.error("--run needs --cache, the folder for the downloads and the outputs")
    if not args.run:
        print(f"Nothing was sent. With --run, this downloads {' and '.join(tiger_urls(args.year).values())}, unless "
              f"the copies from an earlier run are still current. It writes {OUT_NAME}, {OUT_NAME}.sha256 and "
              f"ca_boundaries.v1.build.json to {args.cache or 'the folder named with --cache'}.")
        return 0

    cache = args.cache.resolve()
    tiger_dir = cache / "tiger"
    names = ("tiger_downloads.json", OUT_NAME, f"{OUT_NAME}.sha256", "ca_boundaries.v1.build.json")
    zips = [url.rsplit("/", 1)[1] for url in tiger_urls(args.year).values()]
    for place in [*(cache / name for name in names), *(tiger_dir / f"{name}.part" for name in zips)]:
        if os.path.isdir(place) or not can_write(place):
            ap.error(f"{place} can't be written, so nothing was sent")
    tiger_dir.mkdir(parents=True, exist_ok=True)
    state_path = cache / "tiger_downloads.json"
    state = json.loads(state_path.read_text()) if state_path.exists() else {}

    urls = tiger_urls(args.year)
    sources = {}
    for layer, url in urls.items():
        rec = fetch(url, tiger_dir / url.rsplit("/", 1)[1], state)
        sources[layer] = rec
        print(f"{layer}: HTTP {rec['http_status']} {rec['bytes']} bytes, Last-Modified {rec['last_modified']}, {url}")
    state_path.write_text(json.dumps(state, indent=2) + "\n")

    t0 = time.perf_counter()
    place_zip = tiger_dir / urls["place"].rsplit("/", 1)[1]
    county_zip = tiger_dir / urls["county"].rsplit("/", 1)[1]

    all_places, places = read_layer(
        place_zip,
        lambda r: r["STATEFP"] == STATEFP and r["MTFCC"] == PLACE_MTFCC and r["CLASSFP"] in PLACE_CLASSFP,
    )
    _, county_layer = read_layer(county_zip, lambda r: r["STATEFP"] == STATEFP or r["STATEFP"] in NEIGHBOR_STATEFP)
    counties = [(r, g) for r, g in county_layer if r["STATEFP"] == STATEFP]
    neighbors = [(r["STATEFP"], shapely.transform(g, to_xy)) for r, g in county_layer if r["STATEFP"] != STATEFP]
    place_classes = collections.Counter(
        (r["MTFCC"], r["CLASSFP"], r["LSAD"], r["FUNCSTAT"]) for r in all_places
    )
    print(f"read {len(all_places)} place records, kept {len(places)} incorporated; {len(counties)} CA counties")
    for (mtfcc, classfp, lsad, funcstat), n in sorted(place_classes.items()):
        mark = "keep" if mtfcc == PLACE_MTFCC and classfp in PLACE_CLASSFP else "drop"
        print(f"  {mark} MTFCC={mtfcc} CLASSFP={classfp} LSAD={lsad} FUNCSTAT={funcstat}: {n}")

    county_rows = [r for r, _ in counties]
    place_rows = [r for r, _ in places]
    county_xy, county_fixed = make_valid_count([shapely.transform(g, to_xy) for _, g in counties])
    place_xy, place_fixed = make_valid_count([shapely.transform(g, to_xy) for _, g in places])
    print(f"made valid: {county_fixed} counties, {place_fixed} places")

    tree = shapely.STRtree(county_xy)
    atoms = []
    for pi, pg in enumerate(place_xy):
        for ci in tree.query(pg, predicate="intersects"):
            part = polygonal(shapely.intersection(pg, county_xy[ci]))
            if part is not None and part.area >= MIN_ATOM_M2:
                atoms.append((part, int(ci), pi))
    by_county = collections.defaultdict(list)
    for geom, ci, pi in atoms:
        by_county[ci].append(geom)
    for ci, cg in enumerate(county_xy):
        inside = by_county.get(ci, [])
        rest = cg if not inside else shapely.difference(cg, shapely.union_all(inside))
        rest = polygonal(rest)
        if rest is not None and rest.area >= MIN_ATOM_M2:
            atoms.append((rest, ci, None))
    atom_geoms = np.array([a[0] for a in atoms], dtype=object)
    coverage_ok_before = bool(shapely.coverage_is_valid(atom_geoms))
    print(f"{len(atoms)} atoms; coverage valid before simplify: {coverage_ok_before}")

    simplified = shapely.coverage_simplify(atom_geoms, args.tolerance_m, simplify_boundary=True)
    coverage_ok_after = bool(shapely.coverage_is_valid(simplified))
    empty_atoms = int(sum(1 for g in simplified if g is None or g.is_empty))
    print(f"coverage valid after simplify: {coverage_ok_after}; empty atoms: {empty_atoms}")

    county_parts = collections.defaultdict(list)
    place_parts = collections.defaultdict(list)
    place_area = collections.defaultdict(collections.Counter)
    for (orig, ci, pi), geom in zip(atoms, simplified):
        if geom is None or geom.is_empty:
            continue
        county_parts[ci].append(geom)
        if pi is not None:
            place_parts[pi].append(geom)
            place_area[pi][ci] += orig.area

    features = []
    dev_all = []
    worst = []
    verts_in = 0
    verts_out = 0
    multi_county_places = []
    simplified_counties = []
    layers = [
        ("county", county_rows, county_xy, county_parts),
        ("place", place_rows, place_xy, place_parts),
    ]
    for kind, rows, originals, parts in layers:
        for idx in sorted(range(len(rows)), key=lambda i: rows[i]["GEOID"]):
            row = rows[idx]
            if idx not in parts:
                raise RuntimeError(f"{kind} {row['GEOID']} {row['NAME']} lost all atoms")
            geom = oriented(union_parts(parts[idx]))
            dist, nverts = deviation_m(originals[idx], geom)
            verts_in += len(shapely.get_coordinates(originals[idx]))
            verts_out += nverts
            dev_all.append(dist)
            worst.append((float(dist.max()), kind, row["GEOID"], row["NAME"]))
            if kind == "county":
                county_fips = row["GEOID"]
                simplified_counties.append(geom)
            else:
                ranked = place_area[idx].most_common()
                county_fips = county_rows[ranked[0][0]]["GEOID"]
                if len(ranked) > 1:
                    multi_county_places.append({
                        "geoid": row["GEOID"],
                        "name": row["NAME"],
                        "counties": [county_rows[c]["GEOID"] for c, _ in ranked],
                    })
            features.append({
                "type": "Feature",
                "properties": {
                    "geoid": row["GEOID"],
                    "name": row["NAME"],
                    "kind": kind,
                    "county_fips": county_fips,
                },
                "geometry": lonlat_geometry(geom),
            })

    land_xy, land_km = land_border(simplified_counties, neighbors)
    land_lines = lonlat_lines(land_xy)
    print(f"land border km: {land_km}")

    dev = np.concatenate(dev_all)
    worst.sort(reverse=True)
    fc = {
        "type": "FeatureCollection",
        "name": "ca_boundaries.v1",
        "snap311": {
            "source": "US Census Bureau TIGER/Line",
            "year": args.year,
            "urls": [urls["place"], urls["county"]],
            "place_filter": f"STATEFP={STATEFP}, MTFCC={PLACE_MTFCC}, CLASSFP in {sorted(PLACE_CLASSFP)}",
            "county_filter": f"STATEFP={STATEFP}",
            "simplify": f"shapely.coverage_simplify on county-by-place atoms, tolerance {args.tolerance_m} m",
            "coordinates": "lon,lat NAD83 degrees, 6 decimals",
            "county_fips": "5-digit state+county GEOID; for a place, the county holding most of its area",
            "land_border_rule": (
                f"parts of the simplified CA outline within {NEIGHBOR_SNAP_M:g} m of an AZ, NV or OR county, "
                f"plus the outline inside lon/lat box {list(MEXICO_BOX)} (US-Mexico land border); "
                "a resolver must not apply its coastal buffer across these lines"
            ),
            "land_border": {"type": "MultiLineString", "coordinates": land_lines},
        },
        "features": features,
    }
    out_path = cache / OUT_NAME
    data = json.dumps(fc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    out_path.write_bytes(data)
    digest = hashlib.sha256(data).hexdigest()
    (cache / (OUT_NAME + ".sha256")).write_text(f"{digest}  {OUT_NAME}\n")

    n_county = sum(1 for f in features if f["properties"]["kind"] == "county")
    n_place = sum(1 for f in features if f["properties"]["kind"] == "place")
    build = {
        "output": {"path": str(out_path), "bytes": len(data), "sha256": digest},
        "year": args.year,
        "tolerance_m": args.tolerance_m,
        "sources": sources,
        "place_records_total": len(all_places),
        "place_class_counts": [
            {"MTFCC": k[0], "CLASSFP": k[1], "LSAD": k[2], "FUNCSTAT": k[3], "count": n,
             "kept": k[0] == PLACE_MTFCC and k[1] in PLACE_CLASSFP}
            for k, n in sorted(place_classes.items())
        ],
        "features": {"county": n_county, "place": n_place, "total": len(features)},
        "atoms": len(atoms),
        "coverage_valid_before_simplify": coverage_ok_before,
        "coverage_valid_after_simplify": coverage_ok_after,
        "made_valid": {"county": county_fixed, "place": place_fixed},
        "vertices": {"before": verts_in, "after": verts_out},
        "deviation_m": {
            "what": "distance from each original TIGER boundary vertex to the simplified boundary of the same feature, metres in a sinusoidal projection",
            "p50": round(pct(dev, 50), 2),
            "p99": round(pct(dev, 99), 2),
            "p999": round(pct(dev, 99.9), 2),
            "max": round(float(dev.max()), 2),
            "share_within_15m": round(float((dev <= 15).mean()), 5),
            "share_within_30m": round(float((dev <= 30).mean()), 5),
            "worst_features": [
                {"max_m": round(m, 1), "kind": k, "geoid": g, "name": n} for m, k, g, n in worst[:5]
            ],
        },
        "multi_county_places": multi_county_places,
        "land_border_km": land_km,
        "land_border_lines": len(land_lines),
        "build_seconds": round(time.perf_counter() - t0, 1),
    }
    (cache / "ca_boundaries.v1.build.json").write_text(json.dumps(build, indent=2, ensure_ascii=False) + "\n")

    print(f"features: {n_county} counties, {n_place} places, {len(features)} total")
    print(f"vertices: {verts_in} before, {verts_out} after")
    print(f"deviation m: p50 {build['deviation_m']['p50']}, p99 {build['deviation_m']['p99']}, max {build['deviation_m']['max']}")
    print(f"wrote {out_path} ({len(data)} bytes, {len(data) / 1e6:.2f} MB)")
    print(f"sha256 {digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
