"""serve.area_name offline. DataSF and MyLA311 are fakes in place of each adapter's own _soql: they answer as the
cities do, with the rows inside the area the query names, newest first and at most $limit. San Diego is a small
open-requests file with the real file's columns, in tmp_path. Every row here is made up."""
import ast
import csv
import json
import logging
import math
import re
import threading
import time
import unicodedata
from pathlib import Path

import pytest

from serve import area_name as an
from serve import citydata
from serve.cities import ADAPTERS, la, sd

FIXTURES = Path(__file__).parent / "fixtures"
EXAMPLES = json.loads((FIXTURES / "area_name_examples.json").read_text(encoding="utf-8"))
SF_POINT = (37.765, -122.419)
LA_POINT = (34.05, -118.24)
SD_POINT = (32.716, -117.161)
POINTS = {"sf": SF_POINT, "la": LA_POINT, "sd": SD_POINT}
M_PER_DEG = 6_371_000.0 * math.pi / 180.0
LA_NAME = "locator_sr_neigborhood_council_1"
LA_LAT, LA_LNG = "geolocation__latitude__s", "geolocation__longitude__s"
SD_COLUMNS = ["service_request_id", "service_request_parent_id", "sap_notification_number", "date_requested",
              "case_age_days", "case_record_type", "service_name", "service_name_detail", "date_closed", "status",
              "lat", "lng", "street_address", "zipcode", "council_district", "comm_plan_code", "comm_plan_name",
              "park_name", "case_origin", "referred", "iamfloc", "floc", "public_description"]

NOT_SHOWN = {
    "la": ["VOICES NC", "LA-32 NC", "P.I.C.O. NC"],
    "sd": ["RESERVE AREA-Not a community plan", "MILITARY FACILITIES", "NCFUA SUBAREA II", "EAST ELLIOTT",
           "VIA DE LA VALLE"],
}
UNCONFIRMED_LA = [
    "EMPOWERMENT CONGRESS SOUTHEAST AREA NDC", "EMPOWERMENT CONGRESS CENTRAL AREA NC",
    "EMPOWERMENT CONGRESS NORTH AREA NC", "EMPOWERMENT CONGRESS WEST AREA NDC",
    "EMPOWERMENT CONGRESS SOUTHWEST AREA NDC", "COMMUNITY AND NEIGHBORS FOR NINTH DISTRICT UNITY (CANNDU)",
    "ZAPATA-KING NC", "UNITED NEIGHBORHOODS NC", "WESTSIDE NC", "HOLLYWOOD UNITED NC",
    "FOOTHILL TRAILS DISTRICT NC", "HISTORIC CULTURAL NORTH NC", "WESTCHESTER/PLAYA NC",
]


def moved(point, north_m, east_m=0.0):
    lat, lng = point
    return lat + north_m / M_PER_DEG, lng + east_m / (M_PER_DEG * math.cos(math.radians(lat)))


def metres(point, lat, lng):
    return citydata.haversine_m(point[0], point[1], lat, lng)


class Clock:
    def __init__(self):
        self.t = 5000.0

    def __call__(self):
        return self.t


class City:
    """A fake open-data service. rows are (raw name, metres north, metres east) around the point, newest first. A
    row whose name is MISSING has no name key, as SODA answers a null. slow adds seconds to the clock per call, and
    error is raised instead of an answer."""

    MISSING = object()

    def __init__(self, city, clock):
        self.city, self.clock = city, clock
        self.point = POINTS[city]
        self.rows, self.calls = [], []
        self.slow, self.error, self.extra = 0.0, None, []

    def put(self, *rows):
        self.rows = [(r + (0.0,))[:3] for r in rows]
        return self

    def where(self):
        return [params["$where"] for _, params, _ in self.calls]

    def _answer(self, params, inside, name_key, lat_key, lng_key, text):
        out = []
        for name, north, east in self.rows:
            lat, lng = moved(self.point, north, east)
            if name is None or name is self.MISSING or not inside(lat, lng):
                continue
            out.append({name_key: name, lat_key: text(lat), lng_key: text(lng)})
        return (self.extra + out)[:params["$limit"]]

    def _record(self, dataset, params, timeout):
        self.calls.append((dataset, params, timeout))
        self.clock.t += self.slow
        if self.error is not None:
            raise self.error

    def sf(self, params, timeout):
        self._record(None, params, timeout)
        lat, lng, radius = map(float, re.search(r"within_circle\(point, ([-\d.]+), ([-\d.]+), (\d+)\)",
                                                params["$where"]).groups())
        return self._answer(params, lambda a, b: metres((lat, lng), a, b) <= radius, "analysis_neighborhood",
                            "lat", "long", str)

    def la(self, dataset, params, timeout):
        self._record(dataset, params, timeout)
        south, north = box(params["$where"], LA_LAT)
        west, east = box(params["$where"], LA_LNG)
        return self._answer(params, lambda a, b: south <= a <= north and west <= b <= east, LA_NAME, LA_LAT, LA_LNG,
                            str)


def outcome(*args):
    """area_name's answer, or the exception it let out."""
    try:
        return an.area_name(*args)
    except Exception as e:
        return e


def box(where, column):
    return tuple(map(float, re.search(column + r" between ([-\d.]+) and ([-\d.]+)", where).groups()))


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(an, "_clock", c)
    return c


@pytest.fixture(autouse=True)
def asked(clock, monkeypatch, tmp_path):
    """An empty cache, no San Diego file and no city that answers. The list has every request made without a fake
    city: area_name turns every exception into None, so a test that expects no request checks that it is empty."""
    requests = []

    def nobody(*args, **kwargs):
        requests.append(args)
        raise OSError("no fake city here")

    monkeypatch.setattr(an, "_cache", type(an._cache)())
    monkeypatch.setattr(an, "_sd_index", None)
    monkeypatch.setattr(an, "_sd_build", None)
    monkeypatch.setattr(ADAPTERS["sd"], "cache_dir", tmp_path)
    monkeypatch.setattr(citydata, "_soql", nobody)
    monkeypatch.setattr(la, "_soql", nobody)
    before = set(threading.enumerate())
    yield requests
    for t in set(threading.enumerate()) - before:
        if t.name == "sd-area-index":
            t.join(10)
            assert not t.is_alive(), "a San Diego index thread was still running 10 s after its test"


@pytest.fixture
def sf_city(clock, monkeypatch):
    c = City("sf", clock)
    monkeypatch.setattr(citydata, "_soql", c.sf)
    return c


@pytest.fixture
def la_city(clock, monkeypatch):
    c = City("la", clock)
    monkeypatch.setattr(la, "_soql", c.la)
    return c


@pytest.fixture(params=["sf", "la"])
def city(request):
    return request.getfixturevalue(f"{request.param}_city")


@pytest.fixture
def sd_file(tmp_path):
    def write(*rows, columns=SD_COLUMNS, point=SD_POINT):
        """rows are (raw name, metres north, metres east) or a dict of columns to set."""
        path = tmp_path / sd.CSV_NAME
        part = tmp_path / "next.part"
        with open(part, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, columns, extrasaction="ignore", quoting=csv.QUOTE_ALL)
            w.writeheader()
            for i, row in enumerate(rows):
                extra = row if isinstance(row, dict) else {}
                name, north, east = ("", 0.0, 0.0) if extra else (row + (0.0,))[:3]
                lat, lng = moved(point, north, east)
                w.writerow({"service_request_id": str(4_100_000 + i), "service_name": "Pothole", "status": "New",
                            "date_requested": "2026-12-10 08:00:00.000", "lat": f"{lat:.8f}", "lng": f"{lng:.8f}",
                            "comm_plan_name": name, "public_description": "made up, for a test", **extra})
        part.replace(path)
        return path
    return write


NAMES = {"sf": ("Mission", "Castro/Upper Market", "Mission", "Castro and Upper Market"),
         "la": ("SILVER LAKE NC", "ECHO PARK NC", "Silver Lake", "Echo Park"),
         "sd": ("MID-CITY:CITY HEIGHTS", "NORTH PARK", "City Heights", "North Park")}


@pytest.fixture(params=["sf", "la", "sd"])
def place(request):
    """(put rows near the point, look the point up, raw A, raw B, shown A, shown B) for each of the three cities."""
    if request.param == "sd":
        put = request.getfixturevalue("sd_file")
    else:
        put = request.getfixturevalue(f"{request.param}_city").put

    def look():
        return an.area_name(*POINTS[request.param], request.param)
    return (put, look) + NAMES[request.param]


@pytest.mark.parametrize("example", EXAMPLES["accepted"], ids=lambda e: ascii(e["name"])[:40])
def test_clean_area_name_accepts(example):
    assert an.clean_area_name(example["text"]) == example["name"]


@pytest.mark.parametrize("example", EXAMPLES["refused"], ids=lambda e: e["why"])
def test_clean_area_name_refuses(example):
    assert an.clean_area_name(example["text"]) is None


@pytest.mark.parametrize("value", [None, 5, 1.5, True, b"Mission", ["Mission"], {"name": "Mission"}])
def test_clean_area_name_refuses_what_is_not_text(value):
    assert an.clean_area_name(value) is None


def test_a_clean_name_stays_as_it_is():
    for example in EXAMPLES["accepted"]:
        assert an.clean_area_name(example["name"]) == example["name"]


def test_the_set_is_one_constant_that_a_javascript_pattern_can_use_as_it_is():
    """serve/area_name.py says that the map's own check can copy AREA_NAME_CHARS into a RegExp. So it has only plain
    characters and \\uXXXX escapes, which both languages read alike."""
    assert an.AREA_NAME_CHARS.isascii()
    assert set(re.findall(r"\\(.)", an.AREA_NAME_CHARS)) == {"u", "-"}
    one = re.compile(f"[{an.AREA_NAME_CHARS}]")
    allowed = {chr(c) for c in range(0x110000) if one.fullmatch(chr(c))}
    assert {c for c in allowed if not c.isalpha()} == set(" .,'&()/:-")
    assert not any(c.isdigit() for c in allowed)


def test_only_the_curly_apostrophe_is_changed_into_the_set_beyond_nfc():
    one = re.compile(f"[{an.AREA_NAME_CHARS}]")
    changed = [chr(c) for c in range(0x110000) if not one.fullmatch(chr(c))
               and an.clean_area_name(f"a{chr(c)}a") is not None]
    assert "\u2019" in changed
    for ch in changed:
        assert ch == "\u2019" or all(one.fullmatch(x) for x in unicodedata.normalize("NFC", f"a{ch}a")), hex(ord(ch))


def test_every_table_is_the_checked_one():
    assert set(an.TABLES) == {"sf", "la", "sd"}
    assert {city: len(table) for city, table in an.TABLES.items()} == {"sf": 41, "la": 83, "sd": 52}
    sf_table, la_table, sd_table = an.TABLES["sf"], an.TABLES["la"], an.TABLES["sd"]
    assert sf_table["West of Twin Peaks"] == "the area west of Twin Peaks"
    assert sf_table["Oceanview/Merced/Ingleside"] == "Oceanview and Ingleside"
    assert la_table["WILSHIRE CENTER - KOREATOWN NC"] == "Wilshire Center and Koreatown"
    assert la_table["NC VALLEY VILLAGE"] == "Valley Village"
    assert sd_table["MID-CITY:CITY HEIGHTS"] == "City Heights"
    assert sd_table["RANCHO PENASQUITOS"] == "Rancho Pe\u00f1asquitos"
    assert sd_table["MIRAMAR RANCH NORTH"] == sd_table["SCRIPPS MIRAMAR RANCH"] == "Scripps Ranch"


def test_every_shown_name_passes_the_cleaning_function_unchanged():
    for city, table in an.TABLES.items():
        for raw, shown in table.items():
            assert an.clean_area_name(shown) == shown, (city, raw)


@pytest.mark.parametrize("city, raw", [(c, r) for c, names in NOT_SHOWN.items() for r in names]
                         + [("la", r) for r in UNCONFIRMED_LA])
def test_a_value_nobody_would_know_or_nobody_has_confirmed_is_in_no_table(city, raw):
    assert raw not in an.TABLES[city]


def test_no_raw_value_is_in_a_table_twice():
    def unique(pairs):
        keys = [k for k, _ in pairs]
        assert len(keys) == len(set(keys))
        return dict(pairs)

    assert json.loads(an.TABLES_PATH.read_text(encoding="utf-8"), object_pairs_hook=unique) == an.TABLES


@pytest.mark.parametrize("shown", ["District 4", " Mission", "Mission\u202e", "Fisherman\u2019s Wharf", "", None, 7])
def test_a_table_with_a_name_the_cleaning_function_would_change_is_refused_at_import(tmp_path, monkeypatch, shown):
    path = tmp_path / "area_names.json"
    path.write_text(json.dumps({"sf": {"Mission": "Mission"}, "la": {"X NC": shown}, "sd": {}}), encoding="utf-8")
    monkeypatch.setattr(an, "TABLES_PATH", path)
    with pytest.raises(ValueError, match="la"):
        an._load_tables()


def test_san_francisco_is_asked_for_names_near_the_rounded_point_and_nothing_else(sf_city):
    sf_city.put(*[("Mission", 10.0 * i) for i in range(1, 6)])
    assert an.area_name(37.76512345, -122.41871234, "sf") == "Mission"
    assert [params for _, params, _ in sf_city.calls] == [{
        "$select": "analysis_neighborhood,lat,long",
        "$where": "within_circle(point, 37.765, -122.419, 75) AND analysis_neighborhood IS NOT NULL",
        "$order": "requested_datetime DESC",
        "$limit": an.ROWS_MAX,
    }]


def test_los_angeles_is_asked_for_names_in_a_box_round_the_rounded_point_and_nothing_else(la_city):
    la_city.put(*[("SILVER LAKE NC", 10.0 * i) for i in range(1, 6)])
    assert an.area_name(34.05012345, -118.24031234, "la") == "Silver Lake"
    [(dataset, params, _)] = la_city.calls
    assert dataset == la._LIVE["dataset"]
    south, north = box(params["$where"], LA_LAT)
    west, east = box(params["$where"], LA_LNG)
    assert (south + north) / 2 == pytest.approx(34.05, abs=1e-6)
    assert (west + east) / 2 == pytest.approx(-118.24, abs=1e-6)
    assert params == {
        "$select": f"{LA_NAME},{LA_LAT},{LA_LNG}",
        "$where": f"{LA_NAME} IS NOT NULL AND {LA_LAT} between {south:.6f} and {north:.6f} "
                  f"AND {LA_LNG} between {west:.6f} and {east:.6f}",
        "$order": "createddate DESC",
        "$limit": an.ROWS_MAX,
    }


def test_the_los_angeles_box_holds_the_whole_circle(la_city):
    assert an.area_name(*LA_POINT, "la") is None
    for where, radius in zip(la_city.where(), an.RADII_M):
        south, north = box(where, LA_LAT)
        west, east = box(where, LA_LNG)
        for bearing in range(0, 360, 5):
            lat, lng = moved(LA_POINT, radius * math.cos(math.radians(bearing)),
                             radius * math.sin(math.radians(bearing)))
            assert south <= lat <= north and west <= lng <= east, (radius, bearing)


def test_a_query_never_carries_the_kind_of_problem_a_status_a_date_or_the_exact_point(sf_city, la_city):
    exact = {"sf": (37.76512345, -122.41871234), "la": (34.05012345, -118.24031234)}
    for city, fake in (("sf", sf_city), ("la", la_city)):
        assert an.area_name(*exact[city], city) is None
        assert fake.calls
        for _, params, _ in fake.calls:
            text = json.dumps(params).lower()
            for word in ("service", "subtype", "status", "type", ">=", "address", "user"):
                assert word not in text, (city, word)
            for value in exact[city]:
                assert f"{abs(value):.4f}" not in text and f"{abs(value):.5f}" not in text


def test_san_diego_asks_nobody(sd_file, asked):
    sd_file(("NORTH PARK", 20.0))
    assert an.area_name(*SD_POINT, "sd") == "North Park"
    assert an.area_name(SD_POINT[0] + 1, SD_POINT[1], "sd") is None
    assert asked == []


def test_the_module_has_no_http_client_of_its_own():
    tree = ast.parse(Path(an.__file__).read_text(encoding="utf-8"))
    names = {a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    names |= {(n.module or "").split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
    assert not names & {"urllib", "http", "socket", "ssl", "httpx", "requests", "subprocess"}


@pytest.mark.parametrize("city", ["ca_generic", "outside_ca", "caltrans", "SF", "", None, 5, ["sf"], {"id": "sf"}])
def test_any_other_place_has_no_name_and_no_request(city, sd_file, asked):
    sd_file(("NORTH PARK", 20.0))
    assert outcome(*SF_POINT, city) is None
    assert outcome(*SD_POINT, city) is None
    assert asked == []


@pytest.mark.parametrize("lat, lng", [
    (float("nan"), -122.419), (37.765, float("inf")), (float("-inf"), -122.419), (91.0, -122.419), (37.765, -181.0),
    (None, -122.419), ("37.765", "-122.419"), (37.765, None), ([37.765], -122.419), (10 ** 400, -122.419)])
@pytest.mark.parametrize("city_id", ["sf", "la", "sd"])
def test_a_point_that_is_not_on_the_map_has_no_name_and_no_request(lat, lng, city_id, sd_file, asked):
    sd_file(("NORTH PARK", 20.0))
    assert outcome(lat, lng, city_id) is None
    assert asked == []


ROUNDED_BY_CONVEX = [
    (37.7765, 37.777), (-122.4185, -122.418), (37.77649999, 37.776), (37.7765001, 37.777), (-122.4195, -122.419),
    (-117.1615, -117.161), (34.0525, 34.053), (32.7155, 32.716), (0.0005, 0.001), (-0.0005, 0.0), (-0.0004, 0.0),
    (0, 0.0), (37.765, 37.765), (-122.419, -122.419), (65.5355, 65.536), (1.0005, 1.001), (89.9995, 90.0),
    (-179.9995, -179.999), (37.0005, 37.001), (-118.2435, -118.243), (34.05249999999999, 34.052),
    (-122.41850000000001, -122.419)]


@pytest.mark.parametrize("value, rounded", ROUNDED_BY_CONVEX)
def test_the_point_is_rounded_as_the_map_rounds_it(value, rounded):
    """The right-hand values are roundCoord's in convex/functions/reports.ts, from Node: Math.round takes a half up,
    also below zero, where Python's round takes it to the even neighbour."""
    got = an._rounded(value)
    assert got == rounded and math.copysign(1.0, got) == math.copysign(1.0, rounded)


def test_the_most_common_name_of_the_five_nearest_wins(place):
    put, look, a, b, shown_a, _ = place
    put((b, 5.0), (b, 6.0), (a, 10.0), (a, 11.0), (a, 12.0))
    assert look() == shown_a


def test_a_report_past_the_fifth_has_no_vote(place):
    put, look, a, b, shown_a, _ = place
    put((b, 60.0), (b, 61.0), (b, 62.0), (b, 63.0), (b, 5.0), (b, 6.0), (a, 10.0), (a, 11.0), (a, 12.0))
    assert look() == shown_a


@pytest.mark.parametrize("near, far", [((10.0, 20.0), (30.0, 40.0)), ((10.0, 40.0), (20.0, 30.0)),
                                       ((10.0, 30.0), (20.0, 40.0))])
@pytest.mark.parametrize("nearest", ["a", "b"])
def test_a_tie_goes_to_the_nearest_report(place, near, far, nearest):
    put, look, a, b, shown_a, shown_b = place
    first, second = (a, b) if nearest == "a" else (b, a)
    put(*[(second, m) for m in far], *[(first, m) for m in near])
    assert look() == (shown_a if nearest == "a" else shown_b)


def test_one_report_is_enough(place):
    put, look, a, _, shown_a, _ = place
    put((a, 290.0))
    assert look() == shown_a


@pytest.mark.parametrize("north, east", [(301.0, 0.0), (0.0, 301.0), (-301.0, 0.0), (0.0, -301.0), (215.0, 215.0)])
def test_nothing_within_300_m_is_no_name(place, north, east):
    put, look, a, *_ = place
    put((a, north, east))
    assert look() is None


@pytest.mark.parametrize("north, east", [(299.0, 0.0), (0.0, 299.0), (-299.0, 0.0), (0.0, -299.0), (210.0, 210.0)])
def test_a_report_just_inside_300_m_counts_in_every_direction(place, north, east):
    put, look, a, _, shown_a, _ = place
    put((a, north, east))
    assert look() == shown_a


def test_a_report_farther_off_adds_to_the_near_ones_and_is_counted_once(city):
    """Two near reports and three between 75 m and 300 m: the second query returns all five, and the near two must
    not count twice."""
    a, b, _, shown_b = NAMES[city.city]
    city.put((a, 10.0), (a, 20.0), (b, 100.0), (b, 110.0), (b, 120.0))
    assert an.area_name(*city.point, city.city) == shown_b
    assert len(city.calls) == 2


def test_five_near_reports_need_one_query(city):
    a, _, shown_a, _ = NAMES[city.city]
    city.put(*[(a, 10.0 + i) for i in range(5)])
    assert an.area_name(*city.point, city.city) == shown_a
    assert len(city.calls) == 1


def test_a_row_the_city_sends_from_outside_the_circle_is_not_counted(city):
    a, b, shown_a, _ = NAMES[city.city]
    lat, lng = moved(city.point, 5000.0)
    keys = ("analysis_neighborhood", "lat", "long") if city.city == "sf" else (LA_NAME, LA_LAT, LA_LNG)
    city.extra = [dict(zip(keys, (b, str(lat), str(lng))))] * 6
    city.put((a, 250.0))
    assert an.area_name(*city.point, city.city) == shown_a


def test_every_type_and_status_of_report_counts_in_san_diego(sd_file):
    """The adapter's own index keeps only the types its pack maps and the open statuses. This one keeps them all."""
    lat, lng = moved(SD_POINT, 15.0)
    base = {"lat": str(lat), "lng": str(lng), "comm_plan_name": "NORTH PARK"}
    sd_file({**base, "service_name": "Other", "status": "Referred"},
            {**base, "service_name": "Nobody Maps This", "status": "Closed", "date_requested": ""},
            ("MID-CITY:CITY HEIGHTS", 5.0))
    assert an.area_name(*SD_POINT, "sd") == "North Park"


def test_a_report_without_a_name_has_no_vote(place):
    put, look, a, *_, = place
    put(("", 1.0), ("", 2.0), ("", 3.0), ("  ", 4.0), ("", 5.0), ("", 6.0), (a, 50.0))
    assert look() == place[4]


def test_two_raw_values_with_one_shown_name_vote_together(sd_file):
    sd_file(("CARMEL MOUNTAIN RANCH", 5.0), ("CARMEL MOUNTAIN RANCH", 6.0), ("SCRIPPS MIRAMAR RANCH", 10.0),
            ("MIRAMAR RANCH NORTH", 11.0), ("MIRAMAR RANCH NORTH", 12.0))
    assert an.area_name(*SD_POINT, "sd") == "Scripps Ranch"


UNCHECKED = ["<script>alert(1)</script>", "Mission\u202e", "Missi\u043en", "Mission ", " Mission", "MISSION", "mission",
             "Mission\n", "Nowhere At All", "x" * 5000, "\ud800", "Silver Lake", "City Heights"]


@pytest.mark.parametrize("raw", UNCHECKED, ids=lambda r: ascii(r)[:30])
def test_a_value_that_is_not_in_the_table_gives_no_name(city, raw):
    city.put(*[(raw, 10.0 + i) for i in range(5)])
    assert an.area_name(*city.point, city.city) is None


@pytest.mark.parametrize("raw", NOT_SHOWN["la"] + UNCONFIRMED_LA)
def test_a_los_angeles_council_without_a_checked_name_gives_none(la_city, raw):
    la_city.put(*[(raw, 10.0 + i) for i in range(5)])
    assert an.area_name(*LA_POINT, "la") is None


@pytest.mark.parametrize("raw", NOT_SHOWN["sd"] + ["<b>North Park</b>", "North Park"])
def test_a_san_diego_value_without_a_checked_name_gives_none(sd_file, raw):
    sd_file(*[(raw, 10.0 + i) for i in range(5)])
    assert an.area_name(*SD_POINT, "sd") is None


def test_unchecked_values_keep_their_votes_so_a_neighbour_is_not_named_instead(la_city):
    la_city.put(("ECHO PARK NC", 5.0), ("ECHO PARK NC", 6.0), ("VOICES NC", 7.0), ("ZAPATA-KING NC", 8.0),
                ("P.I.C.O. NC", 9.0))
    assert an.area_name(*LA_POINT, "la") is None


@pytest.mark.parametrize("junk", [
    None, 5, "row", [], {}, {"analysis_neighborhood": "Castro/Upper Market"},
    {"analysis_neighborhood": "Castro/Upper Market", "lat": "", "long": ""},
    {"analysis_neighborhood": "Castro/Upper Market", "lat": "nan", "long": "nan"},
    {"analysis_neighborhood": "Castro/Upper Market", "lat": None, "long": None},
    {"analysis_neighborhood": "Castro/Upper Market", "lat": "5000", "long": "-122.419"},
    {"analysis_neighborhood": "Castro/Upper Market", "lat": 10 ** 400, "long": "-122.419"},
    {"analysis_neighborhood": "Castro/Upper Market", "lat": ["37.765"], "long": "-122.419"},
    {"analysis_neighborhood": ["Castro/Upper Market"], "lat": "37.765", "long": "-122.419"},
    {"analysis_neighborhood": {"a": 1}, "lat": "37.765", "long": "-122.419"},
    {"analysis_neighborhood": 5, "lat": "37.765", "long": "-122.419"}])
def test_a_malformed_row_is_skipped(sf_city, junk):
    sf_city.extra = [junk] * 6
    sf_city.put(("Mission", 40.0))
    assert an.area_name(*SF_POINT, "sf") == "Mission"


def test_the_first_query_has_two_seconds_and_the_next_what_is_left(city):
    city.slow = 0.5
    assert an.area_name(*city.point, city.city) is None
    assert [timeout for *_, timeout in city.calls] == [pytest.approx(2.0), pytest.approx(1.5)]


def test_no_query_starts_after_two_seconds(city):
    city.slow = 2.0
    assert an.area_name(*city.point, city.city) is None
    assert len(city.calls) == 1


def test_an_answer_after_two_seconds_is_not_used(city):
    a, *_ = NAMES[city.city]
    city.put(*[(a, 10.0 + i) for i in range(5)])
    city.slow = 2.5
    assert an.area_name(*city.point, city.city) is None


@pytest.mark.parametrize("error", [TimeoutError("late"), OSError("down"), ValueError("bad json"), KeyError("k"),
                                   RecursionError(), MemoryError()], ids=lambda e: type(e).__name__)
def test_a_failing_service_gives_none_and_is_asked_again_next_time(city, error):
    a, _, shown_a, _ = NAMES[city.city]
    city.put(*[(a, 10.0 + i) for i in range(5)])
    city.error = error
    assert outcome(*city.point, city.city) is None
    city.error = None
    assert an.area_name(*city.point, city.city) == shown_a


def test_an_answer_that_is_not_rows_gives_none(monkeypatch):
    for answer in (None, 5, {"error": True}, "rows"):
        monkeypatch.setattr(citydata, "_soql", lambda params, timeout: answer)
        assert an.area_name(*SF_POINT, "sf") is None


def test_los_angeles_falls_back_to_last_year_while_this_years_dataset_is_new(la_city, monkeypatch):
    """In January the pack's dataset can hold almost nothing yet. A place name does not depend on the year."""
    live = dict(la._LIVE, dataset="new1-2027", history_dataset="old1-2026")
    monkeypatch.setattr(la, "_LIVE", live)
    everything = [("SILVER LAKE NC", 10.0, 0.0)]
    real = la_city.la

    def by_year(dataset, params, timeout):
        la_city.rows = everything if dataset == "old1-2026" else []
        return real(dataset, params, timeout)

    monkeypatch.setattr(la, "_soql", by_year)
    assert an.area_name(*LA_POINT, "la") == "Silver Lake"
    assert [d for d, *_ in la_city.calls] == ["new1-2027", "new1-2027", "old1-2026", "old1-2026"]


def test_one_los_angeles_dataset_is_asked_once_a_radius(la_city, monkeypatch):
    monkeypatch.setattr(la, "_LIVE", dict(la._LIVE, history_dataset=la._LIVE["dataset"]))
    assert an.area_name(*LA_POINT, "la") is None
    assert len(la_city.calls) == len(an.RADII_M)


def test_without_the_file_there_is_no_name_until_it_arrives(sd_file):
    assert an.area_name(*SD_POINT, "sd") is None
    sd_file(("NORTH PARK", 20.0))
    assert an.area_name(*SD_POINT, "sd") == "North Park"


def test_a_file_without_the_name_column_gives_none(sd_file):
    sd_file(("NORTH PARK", 20.0), columns=[c for c in SD_COLUMNS if c != "comm_plan_name"])
    assert an.area_name(*SD_POINT, "sd") is None


def test_an_empty_or_unreadable_file_gives_none(tmp_path):
    (tmp_path / sd.CSV_NAME).write_bytes(b"")
    assert an.area_name(*SD_POINT, "sd") is None
    (tmp_path / sd.CSV_NAME).write_bytes(b"\xff\xfe\x00garbage\n\x00")
    assert an.area_name(*SD_POINT, "sd") is None


def test_a_malformed_line_or_coordinate_is_skipped(sd_file):
    path = sd_file({"comm_plan_name": "MIRA MESA", "lat": "", "lng": ""},
                   {"comm_plan_name": "MIRA MESA", "lat": "nan", "lng": "nan"},
                   {"comm_plan_name": "MIRA MESA", "lat": "inf", "lng": "0"},
                   {"comm_plan_name": "MIRA MESA", "lat": "north", "lng": "west"},
                   {"comm_plan_name": "MIRA MESA", "lat": "5000", "lng": "-117.161"},
                   ("NORTH PARK", 20.0))
    with open(path, "ab") as f:
        f.write(b'"1","short"\n')
    assert an.area_name(*SD_POINT, "sd") == "North Park"


def test_the_file_is_read_once_until_it_changes(sd_file, monkeypatch):
    reads = []
    real = an._read_sd
    monkeypatch.setattr(an, "_read_sd", lambda path: reads.append(path) or real(path))
    sd_file(("NORTH PARK", 20.0))
    for i in range(4):
        assert an.area_name(SD_POINT[0] + 0.001 * i, SD_POINT[1], "sd") in ("North Park", None)
    assert len(reads) == 1


def wait_for_build():
    for t in threading.enumerate():
        if t.name == "sd-area-index":
            t.join(10)


def test_a_new_file_is_read_beside_the_old_one(sd_file, monkeypatch, clock):
    """The adapter replaces the file once a day. The names on file answer at once while the new one is read."""
    sd_file(("NORTH PARK", 20.0))
    assert an.area_name(*SD_POINT, "sd") == "North Park"
    clock.t += an.CACHE_TTL_S
    monkeypatch.setattr(an, "TIMEOUT_S", 8.0)
    gate = threading.Event()
    real = an._read_sd
    monkeypatch.setattr(an, "_read_sd", lambda path: gate.wait(20) and real(path))
    sd_file(("MID-CITY:CITY HEIGHTS", 20.0), ("MID-CITY:CITY HEIGHTS", 21.0))
    started = time.monotonic()
    assert an.area_name(*SD_POINT, "sd") == "North Park"
    assert time.monotonic() - started < 6, "the lookup waited for the new file"
    gate.set()
    wait_for_build()
    clock.t += an.CACHE_TTL_S
    assert an.area_name(*SD_POINT, "sd") == "City Heights"


def test_the_first_read_is_waited_for_no_longer_than_the_time_left(sd_file, monkeypatch):
    """The real clock, with a short limit: the lookup gives up on time, one read carries on, and it serves the next."""
    monkeypatch.setattr(an, "_clock", time.monotonic)
    monkeypatch.setattr(an, "TIMEOUT_S", 0.2)
    gate, reads = threading.Event(), []
    real = an._read_sd
    monkeypatch.setattr(an, "_read_sd", lambda path: reads.append(path) or (gate.wait(10) and real(path)))
    sd_file(("NORTH PARK", 20.0))
    started = time.monotonic()
    assert an.area_name(*SD_POINT, "sd") is None
    assert an.area_name(*SD_POINT, "sd") is None
    assert 0.3 < time.monotonic() - started < 5
    assert len(reads) == 1
    gate.set()
    wait_for_build()
    monkeypatch.setattr(an, "TIMEOUT_S", 10.0)
    assert an.area_name(*SD_POINT, "sd") == "North Park"
    assert len(reads) == 1


def test_a_read_that_cannot_start_gives_none_and_the_next_call_tries_again(sd_file, monkeypatch):
    sd_file(("NORTH PARK", 20.0))
    with monkeypatch.context() as mp:
        def boom(self):
            raise RuntimeError("can't start new thread")

        mp.setattr(threading.Thread, "start", boom)
        assert an.area_name(*SD_POINT, "sd") is None
    assert an.area_name(*SD_POINT, "sd") == "North Park"


def test_the_san_diego_grid_covers_300_m_at_both_ends_of_the_city(sd_file):
    for lat in (32.54, 33.114):
        for lng in (-117.281, -116.906):
            for bearing in range(0, 360, 15):
                north, east = 299.5 * math.cos(math.radians(bearing)), 299.5 * math.sin(math.radians(bearing))
                rlat, rlng = moved((lat, lng), north, east)
                grid = {sd._cell(rlat, rlng): [(rlat, rlng, "NORTH PARK")]}
                assert len(an._sd_within(grid, lat, lng)) == 1, (lat, lng, bearing)


def test_a_rounded_cell_is_asked_once_a_day(city, clock):
    a, b, shown_a, shown_b = NAMES[city.city]
    city.put(*[(a, 10.0 + i) for i in range(5)])
    lat, lng = city.point
    assert an.area_name(lat, lng, city.city) == shown_a
    city.put(*[(b, 10.0 + i) for i in range(5)])
    assert an.area_name(lat + 0.0003, lng - 0.0003, city.city) == shown_a
    clock.t += an.CACHE_TTL_S - 1
    assert an.area_name(lat, lng, city.city) == shown_a
    assert len(city.calls) == 1
    clock.t += 1
    assert an.area_name(lat, lng, city.city) == shown_b
    assert len(city.calls) == 2


def test_a_cell_with_no_name_is_remembered_too(city):
    assert an.area_name(*city.point, city.city) is None
    asked = len(city.calls)
    assert an.area_name(*city.point, city.city) is None
    assert len(city.calls) == asked


def test_another_cell_and_another_city_are_asked_for_themselves(sf_city, la_city):
    sf_city.put(*[("Mission", 10.0 + i) for i in range(5)])
    lat, lng = SF_POINT
    assert an.area_name(lat, lng, "sf") == "Mission"
    an.area_name(lat + 0.001, lng, "sf")
    assert len({w for w in sf_city.where()}) == len(sf_city.calls) > 1
    an.area_name(lat, lng, "la")
    assert la_city.calls


def test_the_cache_holds_at_most_its_cap_and_drops_the_oldest(sf_city, monkeypatch):
    monkeypatch.setattr(an, "CACHE_MAX", 3)
    lat, lng = SF_POINT
    for i in range(5):
        an.area_name(lat + 0.01 * i, lng, "sf")
        assert len(an._cache) <= 3
    asked = len(sf_city.calls)
    an.area_name(lat + 0.04, lng, "sf")
    assert len(sf_city.calls) == asked
    an.area_name(lat, lng, "sf")
    assert len(sf_city.calls) > asked


def test_nothing_is_logged_or_printed_whatever_happens(sf_city, la_city, sd_file, tmp_path, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    sf_city.put(*[("Mission", 10.0 + i) for i in range(5)])
    la_city.put(*[("<script>", 10.0 + i) for i in range(5)])
    assert an.area_name(*SD_POINT, "sd") is None
    sd_file(("NORTH PARK", 20.0))
    assert an.area_name(*SD_POINT, "sd") == "North Park"
    assert an.area_name(*SF_POINT, "sf") == "Mission"
    assert an.area_name(*LA_POINT, "la") is None
    for fake in (sf_city, la_city):
        fake.error = TimeoutError(f"no answer for {fake.point}")
        assert an.area_name(fake.point[0] + 0.01, fake.point[1], fake.city) is None
    (tmp_path / sd.CSV_NAME).write_bytes(b"")
    an.area_name(SD_POINT[0] + 0.01, SD_POINT[1], "sd")
    wait_for_build()
    an.area_name("37.765", None, "sf")
    assert caplog.records == []
    assert capfd.readouterr() == ("", "")
