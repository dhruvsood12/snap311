"""The app's San Francisco, Los Angeles and San Diego outlines (SAN_FRANCISCO, LOS_ANGELES and SAN_DIEGO in
mobile/src/place.ts) against
scripts/build_city_outlines.py and the server's resolver (serve/geo/resolver.py).

- Always: place.ts carries the three constants with the vertex counts the script records, and the script pins the
  boundary file's sha256 (the resolver's BOUNDARIES_SHA256), the TIGER 2026 geoids and the 50 m tolerance.
- With the real boundary file cached (it skips without it, as in CI, like the app's CALIFORNIA check in
  mobile/scripts/place.test.mjs): the script rebuilds exactly what place.ts holds, and on a grid over each city the
  app's outline and the resolver agree everywhere but within BAND_M of the city line.
- San Francisco is stricter (#319): its outline is not simplified, so every point the app counts as San Francisco is
  San Francisco to the resolver, and on land the resolver answers San Francisco for a point the app does not count only
  within ADAPTER_SNAP_M of the line, where near_boundary is true. At sea, outside every county, the resolver goes on to
  answer San Francisco for COASTAL_BUFFER_M past the line, since the city is its own county.
- The server stays the final word (docs/V2-MUST-LAND.md row 1). Near a line the app may say outside where the server
  answers the city, or the reverse; a point the app counts as Los Angeles or San Diego but the server does not goes to
  /report as a point the server resolves, and a city REPORT_V2_CITIES does not list answers 503. No point the app
  counts as Los Angeles or San Diego resolves to San Francisco, so none reaches the v1 SF writer."""
import hashlib
import importlib.util
import math
from pathlib import Path

import pytest

from serve.geo import resolver

ROOT = Path(__file__).resolve().parents[2]
PLACE_TS = ROOT / "mobile" / "src" / "place.ts"
BAND_M = 100.0
STEP_DEG = 0.005
PAD_DEG = 0.01
BAND_DEG = 0.01
PACKS = {"SAN_FRANCISCO": "sf", "LOS_ANGELES": "la", "SAN_DIEGO": "sd"}
OLD_SF_BOX = (37.708, 37.84, -122.53, -122.34)


def _builder():
    spec = importlib.util.spec_from_file_location("build_city_outlines", ROOT / "scripts" / "build_city_outlines.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = _builder()


class Rings:
    """Even-odd ray casting over every ring, as place.ts's inRings does, with edges bucketed by latitude band."""

    def __init__(self, rings):
        self.rings = rings
        self.bands = {}
        for ring in rings:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
                lo, hi = min(y1, y2), max(y1, y2)
                for band in range(math.floor(lo / BAND_DEG), math.floor(hi / BAND_DEG) + 1):
                    self.bands.setdefault(band, []).append((x1, y1, x2, y2))

    def contains(self, lat, lng):
        inside = False
        for x1, y1, x2, y2 in self.bands.get(math.floor(lat / BAND_DEG), ()):
            if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                inside = not inside
        return inside

    def distance_m(self, lat, lng):
        kx = B.M_PER_DEG_LNG * math.cos(math.radians(lat))
        best = math.inf
        for ring in self.rings:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
                a = ((x1 - lng) * kx, (y1 - lat) * B.M_PER_DEG_LAT)
                b = ((x2 - lng) * kx, (y2 - lat) * B.M_PER_DEG_LAT)
                best = min(best, B.segment_distance((0.0, 0.0), a, b))
        return best


def app_outlines():
    text = PLACE_TS.read_text()
    return {name: B.parse_block(text, name) for name in B.OUTLINES}


def test_place_ts_carries_the_outlines_the_script_records():
    assert B.SOURCE_SHA256 == resolver.BOUNDARIES_SHA256
    assert B.TOLERANCE_M == 50.0
    assert B.OUTLINES == {"SAN_FRANCISCO": "0667000", "LOS_ANGELES": "0644000", "SAN_DIEGO": "0666000"}
    assert B.PRECISION == {"SAN_FRANCISCO": (0.0, 6)}
    outlines = app_outlines()
    assert set(outlines) == set(PACKS)
    for name, rings in outlines.items():
        assert rings, f"{name} is missing from mobile/src/place.ts"
        assert B.vertex_count(rings) == B.VERTICES[name], name
        assert all(len(ring) >= B.MIN_RING for ring in rings), name
    assert len(outlines["LOS_ANGELES"]) > 1, "Los Angeles keeps its enclaves as holes"
    assert len(outlines["SAN_DIEGO"]) > 1, "San Diego keeps its separate parts"


def test_each_outline_block_in_place_ts_matches_the_script_pin_without_the_boundary_file():
    """Runs in CI too. A hand-edited coordinate changes the block's sha256, so it fails here even where the cached file
    (and so the rebuild check) is absent. scripts/build_city_outlines.py prints these hashes and --check compares them."""
    text = PLACE_TS.read_text()
    assert set(B.OUTLINE_SHA256) == set(B.OUTLINES)
    for name in B.OUTLINES:
        found = B.block(text, name)
        assert found, f"{name} is missing from mobile/src/place.ts"
        assert hashlib.sha256(found.encode()).hexdigest() == B.OUTLINE_SHA256[name], (
            f"{name} in mobile/src/place.ts is not the block scripts/build_city_outlines.py pins; rebuild it, never edit it")


def test_the_script_pins_its_source_and_fetches_nothing():
    text = (ROOT / "scripts" / "build_city_outlines.py").read_text()
    for name in ("urllib", "requests", "http.client", "socket", "subprocess"):
        assert name not in text, name


@pytest.fixture()
def real_boundaries():
    resolver.reset()
    if not resolver.BOUNDARIES_PATH.exists() or not resolver.available():
        resolver.reset()
        pytest.skip("serve/cache/ca_boundaries.v1.geojson is not cached; scripts/fetch_boundaries.sh fetches it")
    yield B.load(resolver.BOUNDARIES_PATH)
    resolver.reset()


def test_the_script_rebuilds_exactly_what_place_ts_holds(real_boundaries):
    assert B.main([str(resolver.BOUNDARIES_PATH), "--check"]) == 0


@pytest.mark.parametrize("name", sorted(PACKS))
def test_the_app_outline_agrees_with_the_resolver_except_within_100_m_of_the_city_line(real_boundaries, name):
    pack = PACKS[name]
    app = Rings(app_outlines()[name])
    feature = B.place_feature(real_boundaries, B.OUTLINES[name])
    line = Rings([ring for polygon in B.polygons(feature) for ring in polygon])
    lats = [p[1] for ring in line.rings for p in ring]
    lngs = [p[0] for ring in line.rings for p in ring]
    south, north = min(lats) - PAD_DEG, max(lats) + PAD_DEG
    west, east = min(lngs) - PAD_DEG, max(lngs) + PAD_DEG
    counties = Rings([ring for feature in real_boundaries["features"] if feature["properties"].get("kind") == "county"
                      for polygon in B.polygons(feature) for ring in polygon])
    checked = inside = near = sea = 0
    far, to_sf = [], []
    rows = int((north - south) / STEP_DEG) + 1
    cols = int((east - west) / STEP_DEG) + 1
    for i in range(rows):
        lat = south + i * STEP_DEG
        for j in range(cols):
            lng = west + j * STEP_DEG
            checked += 1
            in_app = app.contains(lat, lng)
            answer = resolver.resolve(lat, lng).id
            inside += answer == pack
            if pack != "sf" and in_app and answer == "sf":
                to_sf.append((lat, lng))
            if in_app != (answer == pack):
                off = line.distance_m(lat, lng)
                if name == "SAN_FRANCISCO" and not in_app and off <= resolver.COASTAL_BUFFER_M and not counties.contains(lat, lng):
                    sea += 1
                elif off > BAND_M:
                    far.append(f"{lat:.4f}, {lng:.4f}: app {in_app}, server {answer}, {off:.0f} m from the line")
                else:
                    near += 1
    assert checked > 10000 and inside > 2000, (checked, inside)
    assert to_sf == []
    assert far == [], f"{len(far)} of {checked} grid points disagree beyond {BAND_M:.0f} m"
    assert near < checked * 0.01, (near, checked)
    assert (sea > 0) == (name == "SAN_FRANCISCO") and sea < checked * 0.01, (sea, checked)


def _sf_points():
    """A grid over the old v1 box, and points a few metres either side of the San Francisco line where it meets land."""
    south, north, west, east = OLD_SF_BOX
    for i in range(round((north - south) / 0.001) + 1):
        for j in range(round((east - west) / 0.001) + 1):
            yield south + i * 0.001, west + j * 0.001
    for ring in app_outlines()["SAN_FRANCISCO"]:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if not (37.70 < y1 < 37.72 and -122.52 < x1 < -122.37):
                continue
            for metres in (-60, -25, -16, -5, 5, 16, 25, 60):
                yield (y1 + y2) / 2 + metres / B.M_PER_DEG_LAT, (x1 + x2) / 2


def test_the_app_never_counts_a_neighbours_point_as_san_francisco_and_keeps_every_san_francisco_point(real_boundaries):
    """#319. The old box took in Daly City, Brisbane, Oakland, Berkeley, Alameda and San Mateo County."""
    app = Rings(app_outlines()["SAN_FRANCISCO"])
    wrong, lost, snapped, others = [], [], 0, set()
    for lat, lng in _sf_points():
        place = resolver.resolve(lat, lng)
        if app.contains(lat, lng):
            if place.id != "sf":
                wrong.append((lat, lng, place.name))
        elif place.id == "sf":
            snapped += 1
            if not place.near_boundary or app.distance_m(lat, lng) > resolver.ADAPTER_SNAP_M + 1:
                lost.append((lat, lng))
        else:
            others.add(place.name)
    assert wrong == []
    assert lost == []
    assert snapped > 0, "the points reach the 15 m snap"
    assert {"Oakland", "Daly City", "Brisbane", "Berkeley", "Alameda", "San Mateo"} <= others
