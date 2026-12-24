"""serve.geo.resolver on a small synthetic boundary file, never real data, plus scripts/fetch_boundaries.sh.
Tests against the real boundary file run only when it is in serve/cache/ (scripts/fetch_boundaries.sh)."""
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest

from serve.geo import resolver
from serve.tests.api_harness import child_env

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "fetch_boundaries.sh"
REAL = resolver.BOUNDARIES_PATH
needs_real_file = pytest.mark.skipif(not REAL.exists(), reason="the boundary file is not in serve/cache/")


def square(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]


def county(geoid, name, ring):
    return {"type": "Feature", "properties": {"geoid": geoid, "name": name, "kind": "county", "county_fips": geoid},
            "geometry": {"type": "Polygon", "coordinates": [ring]}}


def place(geoid, name, county_fips, *polygons):
    geometry = ({"type": "Polygon", "coordinates": polygons[0]} if len(polygons) == 1
                else {"type": "MultiPolygon", "coordinates": list(polygons)})
    return {"type": "Feature", "properties": {"geoid": geoid, "name": name, "kind": "place", "county_fips": county_fips},
            "geometry": geometry}


def synthetic_collection():
    """Made-up squares. The west edge (lng -123) and the east edge of the lat 36-37 row (lng -121) are coast; the
    east edge of the lat 37-38 row (lng -120) and San Diego County's south edge (lat 36) are land borders. Los
    Angeles has an enclave, Long Beach, in a hole; San Diego is two parts, one on the land border; Fresno is both
    a city and a county."""
    return {
        "type": "FeatureCollection",
        "name": "synthetic",
        "snap311": {"land_border": {"type": "MultiLineString",
                                    "coordinates": [[[-120.0, 37.0], [-120.0, 38.0]], [[-122.0, 36.0], [-121.0, 36.0]]]}},
        "features": [
            county("06075", "San Francisco", square(-123.0, 37.0, -122.0, 38.0)),
            place("0667000", "San Francisco", "06075", [square(-122.9, 37.1, -122.1, 37.9)]),
            county("06037", "Los Angeles", square(-122.0, 37.0, -121.0, 38.0)),
            place("0644000", "Los Angeles", "06037",
                  [square(-121.9, 37.1, -121.1, 37.9), square(-121.6, 37.4, -121.4, 37.6)]),
            place("0643000", "Long Beach", "06037", [square(-121.6, 37.4, -121.4, 37.6)]),
            county("06071", "San Bernardino", square(-121.0, 37.0, -120.0, 38.0)),
            place("0624680", "Fontana", "06071", [square(-120.9, 37.1, -120.6, 37.4)]),
            place("0699990", "Smallville", "06071", [square(-120.4, 37.6, -120.1, 37.9)]),
            county("06019", "Fresno", square(-123.0, 36.0, -122.0, 37.0)),
            place("0627000", "Fresno", "06019", [square(-122.9, 36.1, -122.6, 36.4)]),
            county("06073", "San Diego", square(-122.0, 36.0, -121.0, 37.0)),
            place("0666000", "San Diego", "06073", [square(-121.9, 36.0, -121.7, 36.3)],
                  [square(-121.3, 36.7, -121.1, 36.9)]),
        ],
    }


SYNTHETIC_POINTS = {
    "sf": (37.5, -122.5, ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "sf_county_outside_the_place": (37.5, -122.95, ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "la": (37.2, -121.2, ("la", "adapter_city", "Los Angeles", "Los Angeles", False)),
    "la_enclave": (37.5, -121.5, ("ca_generic", "ca_city", "Long Beach", "Los Angeles", False)),
    "la_unincorporated": (37.5, -121.95, ("ca_generic", "ca_unincorporated", "Los Angeles", "Los Angeles", False)),
    "la_near_its_west_line": (37.5, -121.899, ("la", "adapter_city", "Los Angeles", "Los Angeles", True)),
    "la_near_the_enclave": (37.5, -121.601, ("la", "adapter_city", "Los Angeles", "Los Angeles", True)),
    "county_line_with_no_city_on_either_side": (37.5, -121.999,
                                                ("ca_generic", "ca_unincorporated", "Los Angeles", "Los Angeles", True)),
    "past_150_m_from_a_county_line": (37.5, -121.998,
                                      ("ca_generic", "ca_unincorporated", "Los Angeles", "Los Angeles", False)),
    "a_city_answer_near_a_county_line_only": (37.95, -122.001,
                                              ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "just_inside_the_state_line": (37.5, -120.001,
                                   ("ca_generic", "ca_unincorporated", "San Bernardino", "San Bernardino", True)),
    "enclave_within_the_snap": (37.5, -121.5999, ("la", "adapter_city", "Los Angeles", "Los Angeles", True)),
    "enclave_past_the_snap": (37.5, -121.5997, ("ca_generic", "ca_city", "Long Beach", "Los Angeles", True)),
    "unincorporated_within_the_snap": (37.5, -121.9001, ("la", "adapter_city", "Los Angeles", "Los Angeles", True)),
    "fontana": (37.2, -120.8, ("ca_generic", "ca_city", "Fontana", "San Bernardino", False)),
    "unlisted_city": (37.8, -120.2, ("ca_generic", "ca_city", "Smallville", "San Bernardino", False)),
    "san_bernardino_unincorporated": (37.5, -120.5,
                                      ("ca_generic", "ca_unincorporated", "San Bernardino", "San Bernardino", False)),
    "fresno_city": (36.2, -122.8, ("ca_generic", "ca_city", "Fresno", "Fresno", False)),
    "fresno_unincorporated": (36.8, -122.2, ("ca_generic", "ca_unincorporated", "Fresno", "Fresno", False)),
    "sd_first_part": (36.2, -121.8, ("sd", "adapter_city", "San Diego", "San Diego", False)),
    "sd_near_its_edge_with_unincorporated_land": (36.2, -121.7009,
                                                  ("sd", "adapter_city", "San Diego", "San Diego", True)),
    "sd_second_part": (36.8, -121.2, ("sd", "adapter_city", "San Diego", "San Diego", False)),
    "sd_at_its_land_border": (36.0001, -121.8, ("sd", "adapter_city", "San Diego", "San Diego", True)),
    "never_snapped_across_a_land_border": (35.9999, -121.8,
                                           ("outside_ca", "outside_ca", "Outside California", None, True)),
    "offshore_sf_within_the_buffer": (37.5, -123.002, ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "offshore_sd_county_within_the_buffer": (36.5, -120.999,
                                             ("ca_generic", "ca_unincorporated", "San Diego", "San Diego", True)),
    "open_ocean": (37.5, -123.01, ("outside_ca", "outside_ca", "Outside California", None, False)),
    "just_over_the_land_border": (37.5, -119.999, ("outside_ca", "outside_ca", "Outside California", None, False)),
    "past_the_land_border": (37.5, -119.99, ("outside_ca", "outside_ca", "Outside California", None, False)),
    "no_county_at_all": (36.5, -120.5, ("outside_ca", "outside_ca", "Outside California", None, False)),
}


def install(monkeypatch, path, collection=None, sha256=None):
    if collection is not None:
        path.write_text(json.dumps(collection))
    digest = sha256 or (hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else "0" * 64)
    monkeypatch.setattr(resolver, "BOUNDARIES_PATH", path)
    monkeypatch.setattr(resolver, "BOUNDARIES_SHA256", digest)
    resolver.reset()


@pytest.fixture(autouse=True)
def fresh_resolver():
    resolver.reset()
    yield
    resolver.reset()


@pytest.fixture()
def synthetic(monkeypatch, tmp_path):
    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    assert resolver.available()
    return resolver


@pytest.fixture()
def absent(monkeypatch, tmp_path):
    install(monkeypatch, tmp_path / "missing.geojson")
    return resolver


@pytest.mark.parametrize("name", sorted(SYNTHETIC_POINTS))
def test_synthetic_points_resolve(synthetic, name):
    lat, lng, (pack_id, kind, label, county_name, near) = SYNTHETIC_POINTS[name]
    j = resolver.resolve(lat, lng)
    assert (j.id, j.kind, j.name, j.county, j.near_boundary) == (pack_id, kind, label, county_name, near)


def test_geoids_follow_the_answer(synthetic):
    sf = resolver.resolve(37.5, -122.95)
    assert (sf.place_geoid, sf.county_fips) == ("0667000", "06075")
    enclave = resolver.resolve(37.5, -121.5)
    assert (enclave.place_geoid, enclave.county_fips) == ("0643000", "06037")
    unincorporated = resolver.resolve(37.5, -120.5)
    assert (unincorporated.place_geoid, unincorporated.county_fips) == (None, "06071")
    outside = resolver.resolve(37.5, -123.01)
    assert (outside.place_geoid, outside.county_fips) == (None, None)


def test_to_contract_is_the_five_contract_fields(synthetic):
    j = resolver.resolve(37.2, -121.2)
    assert j.to_contract() == {"id": "la", "kind": "adapter_city", "name": "Los Angeles", "county": "Los Angeles",
                               "near_boundary": False}
    with pytest.raises(Exception):
        j.id = "sf"


FAR_POINTS = [(90.0, 0.0), (-90.0, 0.0), (89.99999, 0.0), (-89.99999, 0.0), (90.0, 180.0), (90.0, -180.0),
              (-90.0, 180.0), (-90.0, -180.0), (0.0, 0.0), (-33.0, 151.0), (37.5, 179.9), (37.5, -179.9)]


def timed(fn, *args, give_up_s=5.0, clock=time.perf_counter):
    """(result, seconds) of fn(*args) run on a daemon thread, so a lookup that never returns fails the test
    instead of hanging the suite. clock is read on that thread: time.thread_time counts its CPU time only, so a
    busy machine does not count against a tight limit. give_up_s is always wall-clock time."""
    done, out = threading.Event(), {}

    def run():
        t0 = clock()
        try:
            out["value"] = fn(*args)
        except BaseException as e:
            out["error"] = e
        out["seconds"] = clock() - t0
        done.set()

    threading.Thread(target=run, daemon=True).start()
    assert done.wait(give_up_s), f"{getattr(fn, '__name__', fn)}{args} did not return within {give_up_s} s"
    if "error" in out:
        raise out["error"]
    return out["value"], out["seconds"]


@pytest.mark.parametrize("lat,lng", FAR_POINTS)
def test_far_and_polar_points_are_outside_and_fast(synthetic, lat, lng):
    j, seconds = timed(resolver.resolve, lat, lng, clock=time.thread_time)
    assert seconds < 0.05
    assert (j.id, j.kind, j.near_boundary) == ("outside_ca", "outside_ca", False)


@pytest.mark.parametrize("lat", [90.0, -90.0, 89.99999, -89.99999])
def test_a_line_search_stays_small_even_at_the_pole(synthetic, lat):
    boundaries = resolver._boundaries()
    for radius in (resolver.NEAR_BOUNDARY_M, resolver.COASTAL_BUFFER_M):
        found, seconds = timed(boundaries._nearest_line, 0.0, lat, radius, boundaries.cells, clock=time.thread_time)
        assert found == (None, None) and seconds < 0.05


@pytest.mark.parametrize("lat,lng", [(math.nan, -122.5), (37.5, math.inf), (91.0, -122.5), (37.5, -181.0)])
def test_a_point_off_the_map_is_a_value_error(synthetic, lat, lng):
    with pytest.raises(ValueError):
        resolver.resolve(lat, lng)


def test_a_missing_file_is_not_available_and_resolve_refuses(absent):
    assert resolver.available() is False
    assert resolver.loaded_version() is None
    with pytest.raises(RuntimeError):
        resolver.resolve(37.5, -122.5)


def test_a_file_with_another_sha256_is_never_used(monkeypatch, tmp_path, caplog):
    path = tmp_path / "synthetic.geojson"
    install(monkeypatch, path, synthetic_collection(), sha256="f" * 64)
    with caplog.at_level("WARNING", logger="snap311"):
        assert resolver.available() is False
    assert "not used: _NotPinned" in caplog.text
    assert resolver.loaded_version() is None
    with pytest.raises(RuntimeError):
        resolver.resolve(37.5, -122.5)


def test_a_refused_file_is_read_again_only_once_it_changes(monkeypatch, tmp_path):
    path = tmp_path / "synthetic.geojson"
    path.write_text("not the boundary file")
    good = json.dumps(synthetic_collection())
    install(monkeypatch, path, sha256=hashlib.sha256(good.encode()).hexdigest())
    assert resolver.available() is False
    reads = []
    real_from_file = resolver.Boundaries.from_file
    monkeypatch.setattr(resolver.Boundaries, "from_file",
                        classmethod(lambda cls, p, s: reads.append(p) or real_from_file.__func__(cls, p, s)))
    assert resolver.available() is False and reads == []
    path.write_text(good)
    os.utime(path, ns=(1, 1))
    assert resolver.available() is True and len(reads) == 1
    assert resolver.loaded_version() == resolver.BOUNDARIES_VERSION


def test_the_file_is_read_once(synthetic, monkeypatch):
    def fail(*args, **kwargs):
        raise AssertionError("the boundary file was read twice")

    monkeypatch.setattr(resolver.Boundaries, "from_file", classmethod(fail))
    for _ in range(3):
        assert resolver.available()
        resolver.resolve(37.5, -122.5)


def test_the_resolver_uses_only_the_standard_library():
    source = (ROOT / "serve" / "geo" / "resolver.py").read_text()
    imported = set(re.findall(r"^(?:from|import) ([a-z_]+)", source, flags=re.M))
    assert imported <= {"__future__", "hashlib", "json", "logging", "math", "threading", "dataclasses", "pathlib"}


def script_value(name):
    match = re.search(rf"^{name}=(\S+)$", SCRIPT.read_text(), flags=re.M)
    assert match, name
    return match.group(1)


def test_the_fetch_script_pins_the_file_the_resolver_checks():
    assert script_value("SHA256") == resolver.BOUNDARIES_SHA256
    assert script_value("TAG") == resolver.BOUNDARIES_VERSION
    assert script_value("ASSET") == resolver.BOUNDARIES_PATH.name
    assert script_value("REPO") == "dhruvsood12/snap311"
    assert resolver.BOUNDARIES_PATH.parent == ROOT / "serve" / "cache"
    assert "serve/cache/" in (ROOT / ".gitignore").read_text().split()
    assert os.access(SCRIPT, os.X_OK)


FAKE_GH = ('#!/bin/bash\nprintf "%s\\n" "$*" >> "$FAKE_GH_LOG"\ndest=""\n'
           'while [ $# -gt 0 ]; do\n  if [ "$1" = "-D" ]; then dest="$2"; fi\n  shift\ndone\n'
           'cp "$FAKE_GH_SOURCE" "$dest/ca_boundaries.v1.geojson"\n')


def run_fetch(tmp_path, source):
    """Runs a copy of the script in tmp_path/tree with a fake gh that serves `source`. (result, cache, gh calls)"""
    tree, bin_dir = tmp_path / "tree", tmp_path / "bin"
    if not tree.exists():
        (tree / "scripts").mkdir(parents=True)
        shutil.copy(SCRIPT, tree / "scripts" / SCRIPT.name)
        bin_dir.mkdir()
        (bin_dir / "gh").write_text(FAKE_GH)
        (bin_dir / "gh").chmod(0o755)
    log = tmp_path / "gh.log"
    log.write_text("")
    env = child_env(PATH=f"{bin_dir}:{os.environ['PATH']}", FAKE_GH_SOURCE=str(source), FAKE_GH_LOG=str(log))
    done = subprocess.run(["/bin/bash", str(tree / "scripts" / SCRIPT.name)], env=env, capture_output=True,
                          text=True, timeout=60)
    return done, tree / "serve" / "cache", log.read_text().splitlines()


def test_the_fetch_script_installs_nothing_when_the_sha256_differs(tmp_path, allow_subprocess):
    allow_subprocess(["bash"])
    junk = tmp_path / "junk.geojson"
    junk.write_text(json.dumps(synthetic_collection()))
    done, cache, calls = run_fetch(tmp_path, junk)
    assert done.returncode != 0 and "nothing was installed" in done.stderr
    assert len(calls) == 1
    assert calls[0].startswith("release download geo-boundaries-v1 -R dhruvsood12/snap311 "
                               "-p ca_boundaries.v1.geojson -D ")
    assert list(cache.iterdir()) == []


def test_the_fetch_script_stops_when_the_download_fails(tmp_path, allow_subprocess):
    allow_subprocess(["bash"])
    done, cache, calls = run_fetch(tmp_path, tmp_path / "no-such-file")
    assert done.returncode != 0 and len(calls) == 1
    assert list(cache.iterdir()) == []


@needs_real_file
def test_the_fetch_script_installs_the_release_file_once(tmp_path, allow_subprocess):
    allow_subprocess(["bash"])
    done, cache, calls = run_fetch(tmp_path, REAL)
    assert done.returncode == 0, done.stderr
    installed = cache / REAL.name
    assert hashlib.sha256(installed.read_bytes()).hexdigest() == resolver.BOUNDARIES_SHA256
    assert [p.name for p in cache.iterdir()] == [REAL.name] and len(calls) == 1
    again, _, calls = run_fetch(tmp_path, tmp_path / "no-such-file")
    assert again.returncode == 0 and calls == [] and "already" in again.stdout


@pytest.fixture(scope="module")
def real_file():
    return json.loads(REAL.read_bytes())


REAL_POINTS = {
    "sf_city_hall": (37.7793, -122.4193, ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "la_city_hall": (34.0537, -118.2428, ("la", "adapter_city", "Los Angeles", "Los Angeles", False)),
    "sd_city_admin": (32.7157, -117.1611, ("sd", "adapter_city", "San Diego", "San Diego", False)),
    "van_nuys": (34.1866, -118.4487, ("la", "adapter_city", "Los Angeles", "Los Angeles", False)),
    "east_la": (34.0239, -118.1720, ("ca_generic", "ca_unincorporated", "Los Angeles", "Los Angeles", False)),
    "beverly_hills": (34.0736, -118.4004, ("ca_generic", "ca_city", "Beverly Hills", "Los Angeles", False)),
    "west_hollywood": (34.0900, -118.3617, ("ca_generic", "ca_city", "West Hollywood", "Los Angeles", False)),
    "culver_city": (34.0211, -118.3965, ("ca_generic", "ca_city", "Culver City", "Los Angeles", True)),
    "santa_monica": (34.0195, -118.4912, ("ca_generic", "ca_city", "Santa Monica", "Los Angeles", False)),
    "sf_daly_city_line": (37.7083, -122.4600, ("sf", "adapter_city", "San Francisco", "San Francisco", True)),
    "yerba_buena_island": (37.8100, -122.3640, ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "santa_monica_pier": (34.0094, -118.4973, ("ca_generic", "ca_city", "Santa Monica", "Los Angeles", False)),
    "avalon": (33.3428, -118.3282, ("ca_generic", "ca_city", "Avalon", "Los Angeles", False)),
    "fresno_city_hall": (36.7378, -119.7871, ("ca_generic", "ca_city", "Fresno", "Fresno", False)),
    "stateline_nv": (38.9616, -119.9406, ("outside_ca", "outside_ca", "Outside California", None, False)),
    "tijuana": (32.5149, -117.0382, ("outside_ca", "outside_ca", "Outside California", None, False)),
    "open_ocean": (33.5, -120.5, ("outside_ca", "outside_ca", "Outside California", None, False)),
    "offshore_sf_150m": (37.7793, -122.586562, ("sf", "adapter_city", "San Francisco", "San Francisco", False)),
    "nevada_100m": (38.9616, -119.943665, ("outside_ca", "outside_ca", "Outside California", None, True)),
    "alameda_county": (37.6955, -122.0754, ("ca_generic", "ca_unincorporated", "Alameda", "Alameda", False)),
}


@pytest.fixture(scope="module")
def real_boundaries():
    return resolver.Boundaries.from_file(REAL, resolver.BOUNDARIES_SHA256)


@needs_real_file
@pytest.mark.parametrize("name", sorted(REAL_POINTS))
def test_real_file_points(real_boundaries, name):
    lat, lng, (pack_id, kind, label, county_name, near) = REAL_POINTS[name]
    j = real_boundaries.resolve(lat, lng)
    assert (j.id, j.kind, j.name, j.county, j.near_boundary) == (pack_id, kind, label, county_name, near)


@needs_real_file
def test_real_file_is_the_pinned_release_file():
    assert hashlib.sha256(REAL.read_bytes()).hexdigest() == resolver.BOUNDARIES_SHA256
    assert resolver.available() and resolver.loaded_version() == "geo-boundaries-v1"


LINE_CHECK = ROOT / "docs" / "evidence" / "v2" / "boundary_line_check.json"


def line_check():
    return json.loads(LINE_CHECK.read_text())


def sf_daly_city_misses():
    line = next(entry for entry in line_check()["lines"]
                if (entry["city"]["geoid"], entry["neighbour"]["geoid"]) == ("0667000", "0617918"))
    return [(m["lat"], m["lng"]) for m in line["no_snap"]["3"]["city_side_misses"]]


SF_SIDE_OF_THE_DALY_CITY_LINE = sf_daly_city_misses()


def test_the_line_check_is_for_this_boundary_file_and_pins_23_points():
    doc = line_check()
    assert doc["boundaries"]["sha256"] == resolver.BOUNDARIES_SHA256
    assert doc["boundaries"]["version"] == resolver.BOUNDARIES_VERSION
    assert doc["params"]["snap_m"] == resolver.ADAPTER_SNAP_M
    assert doc["params"]["near_boundary_m"] == resolver.NEAR_BOUNDARY_M
    assert len(SF_SIDE_OF_THE_DALY_CITY_LINE) == 23
    assert all(s["all_misses_near_boundary"] for s in doc["sweeps"])


@needs_real_file
@pytest.mark.parametrize("lat,lng", SF_SIDE_OF_THE_DALY_CITY_LINE)
def test_sf_points_the_simplified_line_puts_in_daly_city_answer_sf(real_boundaries, lat, lng, monkeypatch):
    """The 23 points 3 m inside San Francisco by the original TIGER 2026 line that the simplified polygons put
    in Daly City (docs/evidence/v2/boundary_line_check.json, no_snap, offset 3). The adapter snap brings each
    back to sf, flagged near_boundary."""
    j = real_boundaries.resolve(lat, lng)
    assert (j.id, j.name, j.county, j.near_boundary) == ("sf", "San Francisco", "San Francisco", True)
    monkeypatch.setattr(resolver, "ADAPTER_SNAP_M", -1.0)
    assert real_boundaries.resolve(lat, lng).name == "Daly City"


@needs_real_file
def test_a_city_shore_edge_is_a_city_line(real_boundaries):
    j = real_boundaries.resolve(32.8500, -117.2713)
    assert (j.id, j.near_boundary) == ("sd", True)
    d, index = real_boundaries._nearest_line(-117.2713, 32.8500, resolver.NEAR_BOUNDARY_M, real_boundaries.cells,
                                             kind="place")
    assert real_boundaries.features[index].name == "San Diego" and d < resolver.NEAR_BOUNDARY_M


@needs_real_file
@pytest.mark.parametrize("lat,lng", FAR_POINTS)
def test_real_file_far_and_polar_points_are_outside_and_fast(real_boundaries, lat, lng):
    j, seconds = timed(real_boundaries.resolve, lat, lng, clock=time.thread_time)
    assert seconds < 0.05 and j.id == "outside_ca" and j.near_boundary is False


@needs_real_file
def test_every_ca_generic_place_is_in_the_boundary_file(real_file):
    places = {f["properties"]["name"] for f in real_file["features"] if f["properties"]["kind"] == "place"}
    counties = {f["properties"]["geoid"]: f["properties"]["name"] for f in real_file["features"]
                if f["properties"]["kind"] == "county"}
    pack = json.loads((ROOT / "contracts" / "jurisdictions" / "ca_generic.json").read_text())
    for entry in pack["places"]:
        if entry["kind"] == "city":
            assert entry["name"] in places, entry["name"]
        else:
            assert counties.get(entry["fips"]) == entry["name"], entry["name"]
    assert len(counties) == 58


@needs_real_file
def test_the_sweep_residual_misses_answer_as_recorded(real_boundaries):
    for entry in line_check()["sweeps"]:
        for miss in entry["miss_points"]:
            j = real_boundaries.resolve(miss["lat"], miss["lng"])
            assert (j.name, j.id, j.near_boundary) == (miss["answered"], miss["id"], True)
