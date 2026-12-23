"""Build the San Francisco, Los Angeles and San Diego outlines in mobile/src/place.ts from the cached boundary file.

Offline and standard library only. It reads the boundary file read-only, refuses it unless its sha256 is
SOURCE_SHA256 (the geo-boundaries-v1 release asset, serve/geo/resolver.py BOUNDARIES_SHA256), takes the place
features named in OUTLINES (TIGER 2026 geoids), and simplifies every ring of every part, holes included, with
Douglas-Peucker at TOLERANCE_M on a local equirectangular projection. Coordinates are rounded to DECIMALS places
and a ring keeps at least MIN_RING distinct points. San Francisco has its own entry in PRECISION: no simplification
and the file's own 6 decimals, so the app and the resolver agree on every point but the resolver's 15 m snap (#319). It prints the TypeScript constants place.ts carries, or with
--check compares them with place.ts and exits 1 on any difference. It fetches nothing.

- **Source.** <cache-dir>/ca_boundaries.v1.geojson, or serve/cache/ca_boundaries.v1.geojson
  after scripts/fetch_boundaries.sh, sha256 944c6758...a63a5 (SOURCE_SHA256).
- **Result.** VERTICES is the vertex count of each constant at TOLERANCE_M, and OUTLINE_SHA256 the sha256 of each
  constant's TypeScript block as place.ts carries it; --check fails if either drifts. serve/tests/test_city_outlines.py
  checks the hashes against place.ts even without the boundary file.
- **Use.** place.ts tests a point against each constant by even-odd ray casting over all its rings, so holes (Los
  Angeles' enclaves) and separate parts (San Diego's) need no structure beyond the ring list. The server's resolver
  stays the final word on a point (docs/V2-MUST-LAND.md row 1); near a city line the two can disagree, which
  serve/tests/test_city_outlines.py bounds.

Run, where <cache-dir> is the directory build_boundaries.py was given as --cache:
  python3 -I scripts/build_city_outlines.py <cache-dir>/ca_boundaries.v1.geojson
  python3 -I scripts/build_city_outlines.py <cache-dir>/ca_boundaries.v1.geojson --check
"""
import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "serve" / "cache" / "ca_boundaries.v1.geojson"
PLACE_TS = ROOT / "mobile" / "src" / "place.ts"
SOURCE_SHA256 = "944c67588b1feba2e4540afb2d568a828ea3efaf1b8ef766f909091a8bea63a5"
TOLERANCE_M = 50.0
DECIMALS = 4
MIN_RING = 3
PER_LINE = 5
OUTLINES = {"SAN_FRANCISCO": "0667000", "LOS_ANGELES": "0644000", "SAN_DIEGO": "0666000"}
PRECISION = {"SAN_FRANCISCO": (0.0, 6)}
VERTICES = {"SAN_FRANCISCO": 415, "LOS_ANGELES": 764, "SAN_DIEGO": 608}
OUTLINE_SHA256 = {
    "SAN_FRANCISCO": "cfdc5cc4c267dea9e5a9ed1dc9f35b591336e75647cbf1941387e6c8641f74bc",
    "LOS_ANGELES": "90af2bdcd6be9e16bad6d60cdf761d84445a45d6045168f7faf1caed37c45e45",
    "SAN_DIEGO": "f404c6bf31dff9ed0f59bfdd4a98d2b4d4cfb52be0eb26cb19edbd2cf29dac34",
}
M_PER_DEG_LAT = 110540.0
M_PER_DEG_LNG = 111320.0


def load(path):
    raw = Path(path).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != SOURCE_SHA256:
        raise SystemExit(f"{path}: sha256 {digest} is not the pinned {SOURCE_SHA256}")
    return json.loads(raw)


def place_feature(collection, geoid):
    found = [f for f in collection["features"]
             if f["properties"].get("kind") == "place" and str(f["properties"].get("geoid")) == geoid]
    if len(found) != 1:
        raise SystemExit(f"expected one place with geoid {geoid}, found {len(found)}")
    return found[0]


def polygons(feature):
    geometry = feature["geometry"]
    return geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]


def projector(lat0):
    kx = M_PER_DEG_LNG * math.cos(math.radians(lat0))
    return lambda p: (p[0] * kx, p[1] * M_PER_DEG_LAT)


def segment_distance(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    den = dx * dx + dy * dy
    t = 0.0 if den == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / den))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def douglas_peucker(points, tolerance, project):
    xy = [project(p) for p in points]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        best, index = -1.0, None
        for i in range(a + 1, b):
            d = segment_distance(xy[i], xy[a], xy[b])
            if d > best:
                best, index = d, i
        if index is not None and best > tolerance:
            keep[index] = True
            stack.extend([(a, index), (index, b)])
    return keep, xy


def simplify_ring(ring, tolerance, project, decimals=DECIMALS):
    points = ring if ring[0] == ring[-1] else ring + [ring[0]]
    keep, xy = douglas_peucker(points, tolerance, project)
    while sum(keep[:-1]) < MIN_RING:
        kept = [i for i, k in enumerate(keep) if k]
        best, index = -1.0, None
        for i, k in enumerate(keep):
            if not k:
                d = min(math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]) for j in kept)
                if d > best:
                    best, index = d, i
        if index is None:
            break
        keep[index] = True
    out = []
    for point, k in zip(points[:-1], keep[:-1]):
        if k:
            rounded = [round(point[0], decimals), round(point[1], decimals)]
            if not out or out[-1] != rounded:
                out.append(rounded)
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def outline(feature, tolerance=TOLERANCE_M, decimals=DECIMALS):
    ys = [p[1] for polygon in polygons(feature) for ring in polygon for p in ring]
    project = projector((min(ys) + max(ys)) / 2)
    return [simplify_ring(ring, tolerance, project, decimals) for polygon in polygons(feature) for ring in polygon]


def precision(name):
    return PRECISION.get(name, (TOLERANCE_M, DECIMALS))


def number(value, decimals=DECIMALS):
    text = f"{value:.{decimals}f}".rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def typescript(name, rings):
    decimals = precision(name)[1]
    lines = [f"const {name}: [number, number][][] = ["]
    for ring in rings:
        lines.append("  [")
        for start in range(0, len(ring), PER_LINE):
            chunk = ring[start:start + PER_LINE]
            lines.append("    " + " ".join(f"[{number(x, decimals)}, {number(y, decimals)}]," for x, y in chunk))
        lines.append("  ],")
    lines.append("];")
    return "\n".join(lines)


def build(collection):
    return {name: outline(place_feature(collection, geoid), *precision(name)) for name, geoid in OUTLINES.items()}


def block(text, name):
    match = re.search(rf"^const {name}: \[number, number\]\[\]\[\] = \[\n.*?^\];$", text, re.S | re.M)
    return match.group(0) if match else None


def parse_block(text, name):
    found = block(text, name)
    if found is None:
        return None
    body = found[found.index("= [") + 2:-1]
    return json.loads(re.sub(r",(\s*\])", r"\1", body))


def block_sha256(text):
    return hashlib.sha256(text.encode()).hexdigest()


def vertex_count(rings):
    return sum(len(ring) for ring in rings)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("source", nargs="?", default=str(DEFAULT_SOURCE))
    ap.add_argument("--check", action="store_true", help="compare with mobile/src/place.ts instead of printing")
    args = ap.parse_args(argv)
    outlines = build(load(args.source))
    counts = {name: vertex_count(rings) for name, rings in outlines.items()}
    hashes = {name: block_sha256(typescript(name, rings)) for name, rings in outlines.items()}
    if not args.check:
        print("\n\n".join(typescript(name, rings) for name, rings in outlines.items()))
        print(json.dumps({"source_sha256": SOURCE_SHA256, "tolerance_m": TOLERANCE_M, "precision": PRECISION, "geoids": OUTLINES,
                          "vertices": counts, "rings": {name: len(rings) for name, rings in outlines.items()},
                          "block_sha256": hashes}),
              file=sys.stderr)
        return 0
    text = PLACE_TS.read_text()
    problems = []
    for name, rings in outlines.items():
        if block(text, name) != typescript(name, rings):
            problems.append(f"{name} in mobile/src/place.ts is not what this script builds")
        if counts[name] != VERTICES[name]:
            problems.append(f"{name} has {counts[name]} vertices, VERTICES says {VERTICES[name]}")
        if hashes[name] != OUTLINE_SHA256[name]:
            problems.append(f"{name} hashes to {hashes[name]}, OUTLINE_SHA256 says {OUTLINE_SHA256[name]}")
    for line in problems:
        print(line, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
