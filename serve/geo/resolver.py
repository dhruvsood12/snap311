"""Offline California jurisdiction resolver (standard library only).

    from serve.geo import resolver
    if resolver.available():
        j = resolver.resolve(34.0537, -118.2428)   # Jurisdiction(id="la", kind="adapter_city", ...)

- **File.** `serve/cache/ca_boundaries.v1.geojson` (gitignored), built by `scripts/build_boundaries.py` from
  Census TIGER/Line places and counties and published as the `geo-boundaries-v1` release asset.
  `scripts/fetch_boundaries.sh` downloads it. The file is read once, and only when its sha256 equals
  BOUNDARIES_SHA256; a missing or different file leaves the resolver unavailable, so /context answers as v1 inside
  the app's v1 San Francisco box and makes no city call for any other point.
- **Lookup.** A point outside the whole file's extent, padded by the largest search radius, is outside_ca at
  once. Otherwise a bbox prefilter, then even-odd ray casting over each feature's edges, bucketed by latitude
  band. Line searches clamp cos(lat) from below, so no point on the map makes a search large.
- **near_boundary.** True when a city line (the edge of an incorporated place, LA's enclaves included) is within
  NEAR_BOUNDARY_M, measured point to segment. For a ca_generic answer a county line counts too, the state line
  included, since outside every city the next county may be the right one.
- **Coast.** A point outside every county but within COASTAL_BUFFER_M of one resolves to that county, unless
  the nearest California line is a land border (`snap311.land_border` in the file), so a point just inside
  Nevada, Oregon, Arizona or Mexico stays outside California.
- **Ids.** San Francisco, Los Angeles and San Diego answer as their adapter packs (sf, la, sd). San Francisco
  is a consolidated city and county, so any point in its county is the city. Any other incorporated place is
  ca_generic with kind ca_city; a point in a county but in no place is ca_generic with kind ca_unincorporated;
  anything else is outside_ca.
- **Simplification.** The file's lines were simplified with a 15 m tolerance, so a point near a line can land
  on the wrong side: the build manifest has 99.958% of original vertices within 15 m and a maximum deviation of
  57.58 m. A California point within ADAPTER_SNAP_M of an adapter city's line answers as that city, with
  near_boundary true, so a resident at the line keeps the city's live data and filing link. The app shows
  near_boundary only outside the three cities, so nobody within ADAPTER_SNAP_M is told to check which city
  it is. A 10 m sweep of each adapter city's original boundary leaves 1 SF, 0 LA and 2 SD residual misses,
  all near_boundary true. Figures: docs/evidence/v2/boundary_line_check.json.
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import threading
from dataclasses import dataclass
from pathlib import Path

log = logging.getLogger("snap311")

BOUNDARIES_VERSION = "geo-boundaries-v1"
BOUNDARIES_SHA256 = "944c67588b1feba2e4540afb2d568a828ea3efaf1b8ef766f909091a8bea63a5"
BOUNDARIES_PATH = Path(__file__).resolve().parent.parent / "cache" / "ca_boundaries.v1.geojson"

NEAR_BOUNDARY_M = 150.0
COASTAL_BUFFER_M = 300.0
ADAPTER_SNAP_M = 15.0
LAND_MATCH_M = 2.0
MIN_COS = 0.1
BAND_DEG = 0.01
CELL_DEG = 0.01
R_M = 6371008.8
K = R_M * math.pi / 180.0

ADAPTER_PLACES = {"0667000": "sf", "0644000": "la", "0666000": "sd"}
CITY_COUNTIES = {"06075": "0667000"}
OUTSIDE_NAME = "Outside California"


@dataclass(frozen=True)
class Jurisdiction:
    id: str
    kind: str
    name: str
    county: str | None
    near_boundary: bool
    place_geoid: str | None
    county_fips: str | None

    def to_contract(self) -> dict:
        return {"id": self.id, "kind": self.kind, "name": self.name, "county": self.county,
                "near_boundary": self.near_boundary}


class _Feature:
    __slots__ = ("geoid", "name", "kind", "county_fips", "bbox", "bands")


class _NotPinned(ValueError):
    """The file's sha256 is not the pinned one. Its own class, since a load failure is logged by class only."""


class Boundaries:
    """An index over one boundary FeatureCollection. Read-only once built, so lookups are thread-safe."""

    def __init__(self, collection: dict):
        self.cells: dict[tuple[int, int], list[tuple[float, float, float, float, int]]] = {}
        self.land_cells: dict[tuple[int, int], list[tuple[float, float, float, float, int]]] = {}
        self.features = [self._index_feature(i, f) for i, f in enumerate(collection["features"])]
        land = (collection.get("snap311") or {}).get("land_border") or {}
        for line in land.get("coordinates") or []:
            for (x1, y1), (x2, y2) in zip(line, line[1:]):
                if x1 != x2 or y1 != y2:
                    self._grid_segment((x1, y1, x2, y2), -1, self.land_cells)
        self.places = [f for f in self.features if f.kind == "place"]
        self.counties = [f for f in self.features if f.kind == "county"]
        self.places_by_geoid = {f.geoid: f for f in self.places}
        self.counties_by_geoid = {f.geoid: f for f in self.counties}
        self.adapter_indices = {i for i, f in enumerate(self.features) if f.kind == "place" and f.geoid in ADAPTER_PLACES}
        boxes = [f.bbox for f in self.features if f.bbox[0] <= f.bbox[2]]
        pad = max(COASTAL_BUFFER_M, NEAR_BOUNDARY_M, ADAPTER_SNAP_M) * 2
        if boxes:
            miny, maxy = min(b[1] for b in boxes), max(b[3] for b in boxes)
            pad_x = pad / (K * max(math.cos(math.radians(max(abs(miny), abs(maxy)))), MIN_COS))
            self.extent = (min(b[0] for b in boxes) - pad_x, miny - pad / K, max(b[2] for b in boxes) + pad_x,
                           maxy + pad / K)
        else:
            self.extent = (math.inf, math.inf, -math.inf, -math.inf)

    @classmethod
    def from_file(cls, path: Path, sha256: str) -> "Boundaries":
        raw = Path(path).read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        if digest != sha256:
            raise _NotPinned(f"sha256 {digest} is not the pinned {sha256}")
        return cls(json.loads(raw))

    def _index_feature(self, index: int, feature: dict) -> _Feature:
        props = feature["properties"]
        geometry = feature["geometry"]
        polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
        f = _Feature()
        f.geoid = str(props["geoid"])
        f.name = str(props["name"])
        f.kind = str(props["kind"])
        f.county_fips = props.get("county_fips")
        f.bands = {}
        minx = miny = math.inf
        maxx = maxy = -math.inf
        for polygon in polygons:
            for ring in polygon:
                for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                    if x1 == x2 and y1 == y2:
                        continue
                    edge = (x1, y1, x2, y2)
                    lo, hi = (y1, y2) if y1 <= y2 else (y2, y1)
                    for band in range(math.floor(lo / BAND_DEG), math.floor(hi / BAND_DEG) + 1):
                        f.bands.setdefault(band, []).append(edge)
                    self._grid_segment(edge, index, self.cells)
                    minx, maxx = min(minx, x1, x2), max(maxx, x1, x2)
                    miny, maxy = min(miny, lo), max(maxy, hi)
        f.bbox = (minx, miny, maxx, maxy)
        return f

    @staticmethod
    def _grid_segment(edge, index, cells) -> None:
        x1, y1, x2, y2 = edge
        steps = max(1, math.ceil(math.hypot(x2 - x1, y2 - y1) / (CELL_DEG / 2)))
        item = (x1, y1, x2, y2, index)
        seen = set()
        for s in range(steps + 1):
            t = s / steps
            key = (math.floor((x1 + t * (x2 - x1)) / CELL_DEG), math.floor((y1 + t * (y2 - y1)) / CELL_DEG))
            if key not in seen:
                seen.add(key)
                cells.setdefault(key, []).append(item)

    @staticmethod
    def _contains(f: _Feature, x: float, y: float) -> bool:
        minx, miny, maxx, maxy = f.bbox
        if x < minx or x > maxx or y < miny or y > maxy:
            return False
        inside = False
        for x1, y1, x2, y2 in f.bands.get(math.floor(y / BAND_DEG), ()):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                inside = not inside
        return inside

    def _nearest_line(self, x: float, y: float, radius_m: float, cells, kind: str | None = None,
                      only: set[int] | None = None):
        """(metres, feature index) of the closest line within radius_m, else (None, None). Index -1 is a land border."""
        kx = K * max(math.cos(math.radians(y)), MIN_COS)
        rx, ry = radius_m / kx, radius_m / K
        best, best_index = radius_m, None
        for ix in range(math.floor((x - rx) / CELL_DEG) - 1, math.floor((x + rx) / CELL_DEG) + 2):
            for iy in range(math.floor((y - ry) / CELL_DEG) - 1, math.floor((y + ry) / CELL_DEG) + 2):
                for x1, y1, x2, y2, index in cells.get((ix, iy), ()):
                    if (kind is not None and self.features[index].kind != kind) or (only is not None
                                                                                      and index not in only):
                        continue
                    ax, ay = (x1 - x) * kx, (y1 - y) * K
                    dx, dy = (x2 - x) * kx - ax, (y2 - y) * K - ay
                    den = dx * dx + dy * dy
                    t = 0.0 if den == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / den))
                    d = math.hypot(ax + t * dx, ay + t * dy)
                    if d <= best:
                        best, best_index = d, index
        return (None, None) if best_index is None else (best, best_index)

    def resolve(self, lat: float, lng: float) -> Jurisdiction:
        lat, lng = float(lat), float(lng)
        if not (math.isfinite(lat) and math.isfinite(lng)) or abs(lat) > 90 or abs(lng) > 180:
            raise ValueError("lat and lng must be a point on the map")
        x, y = lng, lat
        minx, miny, maxx, maxy = self.extent
        if x < minx or x > maxx or y < miny or y > maxy:
            return Jurisdiction("outside_ca", "outside_ca", OUTSIDE_NAME, None, False, None, None)
        place = next((f for f in self.places if self._contains(f, x, y)), None)
        county = next((f for f in self.counties if self._contains(f, x, y)), None)
        if county is None:
            d, index = self._nearest_line(x, y, COASTAL_BUFFER_M, self.cells, kind="county")
            if index is not None:
                d_land, _ = self._nearest_line(x, y, COASTAL_BUFFER_M, self.land_cells)
                if d_land is None or d_land > d + LAND_MATCH_M:
                    county = self.features[index]
        if place is None and county is not None:
            place = self.places_by_geoid.get(CITY_COUNTIES.get(county.geoid, ""))
        snapped = False
        if county is not None and (place is None or place.geoid not in ADAPTER_PLACES):
            _, index = self._nearest_line(x, y, ADAPTER_SNAP_M, self.cells, only=self.adapter_indices)
            if index is not None:
                place, snapped = self.features[index], True
                county = self.counties_by_geoid.get(place.county_fips or "", county)
        if place is not None and county is None:
            county = self.counties_by_geoid.get(place.county_fips or "")
        near = snapped or self._nearest_line(x, y, NEAR_BOUNDARY_M, self.cells, kind="place")[1] is not None
        if not near and county is not None and (place is None or place.geoid not in ADAPTER_PLACES):
            near = self._nearest_line(x, y, NEAR_BOUNDARY_M, self.cells, kind="county")[1] is not None
        county_name = county.name if county is not None else None
        county_fips = county.geoid if county is not None else None
        if place is not None:
            pack = ADAPTER_PLACES.get(place.geoid)
            return Jurisdiction(pack or "ca_generic", "adapter_city" if pack else "ca_city", place.name, county_name,
                                near, place.geoid, county_fips)
        if county is not None:
            return Jurisdiction("ca_generic", "ca_unincorporated", county.name, county_name, near, None, county_fips)
        return Jurisdiction("outside_ca", "outside_ca", OUTSIDE_NAME, None, near, None, None)


_lock = threading.Lock()
_index: Boundaries | None = None
_refused: tuple | None = None


def _stamp() -> tuple | None:
    try:
        st = BOUNDARIES_PATH.stat()
    except OSError:
        return None
    return str(BOUNDARIES_PATH), BOUNDARIES_SHA256, st.st_mtime_ns, st.st_size


def _boundaries() -> Boundaries | None:
    """The loaded index, loading it on first use. A file that failed is not read again until it changes, and the
    failure is logged by its exception's class only."""
    global _index, _refused
    if _index is not None:
        return _index
    stamp = _stamp()
    if stamp is None or stamp == _refused:
        return None
    with _lock:
        if _index is None and stamp != _refused:
            try:
                _index = Boundaries.from_file(BOUNDARIES_PATH, BOUNDARIES_SHA256)
                log.info("boundary file %s loaded (%s)", BOUNDARIES_PATH.name, BOUNDARIES_VERSION)
            except Exception as e:
                _refused = stamp
                log.warning("boundary file %s not used: %s", BOUNDARIES_PATH.name, type(e).__name__)
        return _index


def available() -> bool:
    return _boundaries() is not None


def resolve(lat: float, lng: float) -> Jurisdiction:
    boundaries = _boundaries()
    if boundaries is None:
        raise RuntimeError("the boundary file is not available; run scripts/fetch_boundaries.sh")
    return boundaries.resolve(lat, lng)


def loaded_version() -> str | None:
    """BOUNDARIES_VERSION once the file is loaded, else None. Never loads or blocks, so /health stays fast."""
    return BOUNDARIES_VERSION if _index is not None else None


def reset() -> None:
    """Forget the loaded or refused file, so the next call reads BOUNDARIES_PATH again."""
    global _index, _refused
    with _lock:
        _index, _refused = None, None
