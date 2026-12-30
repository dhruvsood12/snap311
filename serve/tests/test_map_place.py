"""POST /map/save takes a point only where POST /report would write a report (issue #354).

- serve.app._report_decision is the one place rule. POST /report, GET /context's report_writer_on and POST /map/save all
  ask it, so San Francisco is open, Los Angeles and San Diego follow REPORT_V2_CITIES, everywhere else is closed, and
  without the boundary file the app's v1 San Francisco box decides.
- /report is asked about the exact point and the map only ever sees it rounded, which can carry it across a city's line.
  So the map asks about the rounded point and the corners and side middles of the square that rounds to it
  (mapwrite.unrounded).
- The map's settings are read once for each request, so a save that isn't checked is never sent.
- POST /map/confirm carries no place, so no entry on the map loses its +1.

Every place is asked on both routes of the real app, on the synthetic boundary file of test_resolver.py, on none, and
on the real file when it is in serve/cache/. Convex is test_map_write's stand-in and the Anthropic client a stub, so
nothing reaches the map, a city or the Claude API."""
import asyncio
import json
import logging
import random
import re
import threading
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from serve import claude_report as R
from serve import mapwrite
from serve.geo import resolver
from serve.tests.test_map_write import CONFIRM, ID, KEY, SAVE, Answer, AreaOf, clock, convex, lifted
from serve.tests.test_report_v2 import report
from serve.tests.test_report_wiring import (NOT_YET, UNRESOLVED_IN_SF, UNRESOLVED_OUTSIDE_SF, absent, api, at, body,
                                            city, fresh_resolver, made, synthetic)
from serve.tests.test_resolver import install, needs_real_file, place, square, synthetic_collection

ROOT = Path(__file__).resolve().parents[2]
REFUSED = {"error": "map_rejected", "detail": "the map only takes places where Fixline writes reports"}
FLAGS = {"": {"sf"}, "la": {"sf", "la"}, "sd": {"sf", "sd"}, "la,sd": {"sf", "la", "sd"},
         "la,sd,ca_generic,outside_ca": {"sf", "la", "sd"}}
PLACES = {"sf": "sf", "sf_county_outside_the_place": "sf", "la": "la", "sd_first_part": "sd", "sd_second_part": "sd",
          "fresno_city": "ca_generic", "fontana": "ca_generic", "la_enclave": "ca_generic",
          "fresno_unincorporated": "ca_generic", "la_unincorporated": "ca_generic", "open_ocean": "outside_ca",
          "just_over_the_land_border": "outside_ca", "past_the_land_border": "outside_ca",
          "no_county_at_all": "outside_ca"}
CITIES = {"la_city_hall": ((34.0537, -118.2428), "la"), "sd_city_admin": ((32.7157, -117.1611), "sd")}
SF_REAL = {"city_hall": (37.7793, -122.4193), "ocean_beach": (37.7594, -122.5107),
           "treasure_island": (37.8235, -122.3705), "just_north_of_daly_city": (37.70825, -122.4489),
           "the_countys_own_sea": (37.76, -122.525)}
ELSEWHERE = {"oakland": (37.8044, -122.2712), "daly_city": (37.6879, -122.4702), "fresno": (36.7378, -119.7871),
             "kern_county": (35.2, -118.9), "marin_county": (37.8270, -122.4990),
             "south_lake_tahoe": (38.9399, -119.9772), "stateline": (38.9627, -119.9390),
             "reno": (39.5296, -119.8138), "tijuana": (32.5149, -117.0382),
             "the_sea": (37.76, -123.3), "null_island": (0.0, 0.0)}


def save(api, lat, lng, **over):
    return api.post("/map/save", json={**SAVE, "lat": lat, "lng": lng, **over})


def assert_taken(r, convex, lat, lng):
    assert (r.status_code, r.json()) == (200, {"id": ID})
    [call] = convex.calls
    assert (call["body"]["lat"], call["body"]["lng"]) == (mapwrite._round(lat), mapwrite._round(lng))


def assert_refused(r, convex):
    assert (r.status_code, r.json()) == (422, REFUSED)
    assert convex.calls == []


def answer(pack="sf"):
    """What the stubbed Claude says: Los Angeles's report has to name its department, and no other may."""
    return report() if pack == "la" else report(next_steps="x")


def report_writes(api, lat, lng):
    r = api.post("/report", json=body(lat, lng, chosen_label="graffiti"))
    assert r.status_code == 200 or (r.status_code, r.json()) == (503, NOT_YET), r.text
    return r.status_code == 200


@pytest.mark.parametrize("name", sorted(PLACES))
@pytest.mark.parametrize("flag", sorted(FLAGS))
def test_the_map_takes_exactly_the_places_report_writes_for(api, synthetic, made, convex, lifted, monkeypatch, flag,
                                                            name):
    monkeypatch.setenv(R.V2_FLAG, flag)
    made.answer = answer(PLACES[name])
    r = save(api, *at(name))
    if PLACES[name] in FLAGS[flag]:
        assert_taken(r, convex, *at(name))
    else:
        assert_refused(r, convex)
    assert report_writes(api, *at(name)) is (PLACES[name] in FLAGS[flag])


@pytest.mark.parametrize("name", sorted(UNRESOLVED_IN_SF))
def test_without_the_boundary_file_the_v1_box_is_taken(api, absent, made, convex, lifted, name):
    made.answer = answer()
    assert_taken(save(api, *UNRESOLVED_IN_SF[name]), convex, *UNRESOLVED_IN_SF[name])
    assert report_writes(api, *UNRESOLVED_IN_SF[name])


@pytest.mark.parametrize("name,point", sorted({**UNRESOLVED_OUTSIDE_SF, **ELSEWHERE}.items()))
def test_without_the_boundary_file_any_other_point_is_refused_with_every_city_on(api, absent, convex, lifted,
                                                                                 monkeypatch, name, point):
    monkeypatch.setenv(R.V2_FLAG, "la,sd")
    assert_refused(save(api, *point), convex)
    assert not report_writes(api, *point)


@pytest.mark.parametrize("where,taken", [((37.7793, -122.4193), True), ((34.0537, -118.2428), False)])
def test_a_lookup_that_fails_leaves_the_v1_box_as_for_report(api, synthetic, made, convex, lifted, monkeypatch, where,
                                                             taken):
    def broken(lat, lng):
        raise RuntimeError("boundary lookup failed")

    monkeypatch.setenv(R.V2_FLAG, "la,sd")
    monkeypatch.setattr(resolver, "resolve", broken)
    made.answer = answer()
    r = save(api, *where)
    assert_taken(r, convex, *where) if taken else assert_refused(r, convex)
    assert report_writes(api, *where) is taken


@needs_real_file
@pytest.mark.parametrize("flag", ["", "la,sd"])
@pytest.mark.parametrize("name,point", sorted(SF_REAL.items()))
def test_on_the_real_file_san_francisco_is_taken(api, made, convex, lifted, monkeypatch, flag, name, point):
    monkeypatch.setenv(R.V2_FLAG, flag)
    made.answer = answer()
    assert_taken(save(api, *point), convex, *point)
    assert report_writes(api, *point)


@needs_real_file
@pytest.mark.parametrize("name", sorted(CITIES))
@pytest.mark.parametrize("flag", ["", "la", "sd", "la,sd"])
def test_on_the_real_file_los_angeles_and_san_diego_follow_the_setting(api, made, convex, lifted, monkeypatch, flag,
                                                                       name):
    monkeypatch.setenv(R.V2_FLAG, flag)
    point, pack = CITIES[name]
    made.answer = answer(pack)
    r = save(api, *point)
    assert_taken(r, convex, *point) if pack in flag.split(",") else assert_refused(r, convex)
    assert report_writes(api, *point) is (pack in flag.split(","))


@needs_real_file
@pytest.mark.parametrize("name,point", sorted(ELSEWHERE.items()))
def test_on_the_real_file_everywhere_else_is_refused_with_every_city_on(api, convex, lifted, monkeypatch, name, point):
    monkeypatch.setenv(R.V2_FLAG, "la,sd")
    assert_refused(save(api, *point), convex)
    assert not report_writes(api, *point)


def line_file(monkeypatch, tmp_path):
    """The synthetic file with Los Angeles's east line at -121.1004, a line no rounded point lies on."""
    collection = synthetic_collection()
    [i] = [i for i, f in enumerate(collection["features"]) if f["properties"]["geoid"] == "0644000"]
    collection["features"][i] = place("0644000", "Los Angeles", "06037", [square(-121.9, 37.1, -121.1004, 37.9)])
    install(monkeypatch, tmp_path / "line.geojson", collection)
    assert resolver.available()


@pytest.mark.parametrize("pack,exact", [("sf", (37.5, -122.0002)), ("la", (37.5, -121.10045))])
def test_a_written_report_near_the_line_is_taken_although_its_rounded_point_is_across_it(api, made, convex, lifted,
                                                                                         monkeypatch, tmp_path, pack,
                                                                                         exact):
    line_file(monkeypatch, tmp_path)
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = answer(pack)
    rounded = tuple(map(mapwrite._round, exact))
    assert report_writes(api, *exact) and not report_writes(api, *rounded)
    assert_taken(save(api, *exact), convex, *exact)
    convex.calls.clear()
    assert_taken(save(api, *rounded), convex, *exact)


@pytest.mark.parametrize("past", [(37.5, -121.999), (37.5, -121.099)], ids=["san_francisco", "los_angeles"])
def test_the_next_square_past_the_line_is_refused(api, convex, lifted, monkeypatch, tmp_path, past):
    line_file(monkeypatch, tmp_path)
    monkeypatch.setenv(R.V2_FLAG, "la")
    assert_refused(save(api, *past), convex)


REACHES = {"north": ((37.50045, -121.05), square(-121.0502, 37.5003, -121.0498, 37.7)),
           "south": ((37.49955, -121.05), square(-121.0502, 37.3, -121.0498, 37.4997)),
           "west": ((37.5, -121.05045), square(-121.09, 37.4998, -121.0503, 37.5002)),
           "east": ((37.5, -121.04955), square(-121.0497, 37.4998, -121.01, 37.5002))}


@pytest.mark.parametrize("side", sorted(REACHES))
def test_a_city_that_reaches_only_the_middle_of_one_side_is_taken(api, made, convex, lifted, monkeypatch, tmp_path,
                                                                  side):
    """A strip of Los Angeles, over 15 m (the resolver's snap) from the rounded point and from every corner."""
    exact, strip = REACHES[side]
    collection = synthetic_collection()
    [i] = [i for i, f in enumerate(collection["features"]) if f["properties"]["geoid"] == "0644000"]
    collection["features"][i] = place("0644000", "Los Angeles", "06037", [strip])
    install(monkeypatch, tmp_path / "strip.geojson", collection)
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = answer("la")
    assert tuple(map(mapwrite._round, exact)) == (37.5, -121.05)
    inside = [p for p in mapwrite.unrounded(37.5, -121.05) if resolver.resolve(*p).id == "la"]
    assert_taken(save(api, *exact), convex, *exact)
    assert report_writes(api, *exact) and len(inside) == 1


def test_the_map_asks_about_the_rounded_point_and_eight_around_its_square():
    points = list(mapwrite.unrounded(37.708, -122.449))
    assert points[0] == (37.708, -122.449)
    assert sorted((round(lat, 7), round(lng, 7)) for lat, lng in points[1:]) == [
        (37.7075, -122.4495), (37.7075, -122.449), (37.7075, -122.4485), (37.708, -122.4495), (37.708, -122.4485),
        (37.7085, -122.4495), (37.7085, -122.449), (37.7085, -122.4485)]


def test_every_point_that_rounds_to_a_save_is_inside_the_square_the_map_asks_about():
    rnd = random.Random(354)
    for _ in range(2000):
        lat, lng = rnd.uniform(32, 42), rnd.uniform(-125, -114)
        points = list(mapwrite.unrounded(mapwrite._round(lat), mapwrite._round(lng)))
        lats, lngs = [p[0] for p in points], [p[1] for p in points]
        assert min(lats) - 1e-9 <= lat <= max(lats) + 1e-9 and min(lngs) - 1e-9 <= lng <= max(lngs) + 1e-9


@pytest.mark.parametrize("lat,lng", [(90, 180), (-90, -180), (90, 0), (0, 180), (0, -180), (89.9999, -122.4)])
def test_a_point_at_the_edge_of_the_range_is_refused_and_never_asked_off_the_map(api, synthetic, convex, lifted, caplog,
                                                                                 lat, lng):
    points = list(mapwrite.unrounded(mapwrite._round(lat), mapwrite._round(lng)))
    assert len(points) in (4, 6) and all(abs(y) <= 90 and abs(x) <= 180 for y, x in points)
    with caplog.at_level(logging.DEBUG):
        assert_refused(save(api, lat, lng), convex)
    assert "could not resolve" not in caplog.text


def asks(answer=True):
    """A stand-in for reportable that records each point it is asked about."""
    def reportable(lat, lng):
        reportable.points.append((lat, lng))
        return answer

    reportable.points = []
    return reportable


def client_with(reportable, area_of=lambda lat, lng: None, load_env=lambda: None):
    app = FastAPI()
    app.include_router(mapwrite.make_router(lambda request: "caller", load_env, area_of, reportable))
    return TestClient(app, raise_server_exceptions=False)


@pytest.mark.parametrize("change", [{"lat": "37.765"}, {"lng": "west"}, {"lat": None}, {"lat": True}, {"lat": [37.7]},
                                    {"lat": float("nan")}, {"lng": float("inf")}, {"lat": 90.0001}, {"lng": -180.0001},
                                    {"lat": 10 ** 400}, {"category": ""}, {"request_id": "x"}, {"area": "Mission"}])
def test_a_malformed_save_is_a_400_before_the_place_is_asked(convex, lifted, change):
    reportable = asks()
    raw = json.dumps({**SAVE, **change}, allow_nan=True)
    r = client_with(reportable).post("/map/save", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 400 and r.json()["error"] == "bad_request"
    assert reportable.points == [] and convex.calls == []


def test_the_other_refusals_come_before_the_place(convex, lifted):
    reportable = asks(False)
    client = client_with(reportable)
    raw = json.dumps(SAVE).encode()
    assert client.post("/map/save", content=raw, headers={"content-type": "text/plain"}).status_code == 415
    assert client.post("/map/save", json={**SAVE, "display_name": "x" * mapwrite.BODY_MAX}).status_code == 413
    assert client.post("/map/save", json={**SAVE, "category": "encampment"}).json() == mapwrite.NOT_MAPPED
    assert client.post("/map/save", json={**SAVE, "model_version": "demo-seed"}).json() == mapwrite.REJECTED
    assert reportable.points == [] and convex.calls == []


def test_the_place_is_asked_once_with_the_rounded_point_and_a_refused_one_gets_no_area(convex, lifted):
    reportable, area_of = asks(False), AreaOf(convex)
    assert_refused(client_with(reportable, area_of).post("/map/save", json=SAVE), convex)
    assert reportable.points == [(37.765, -122.419)] and area_of.calls == []


@pytest.mark.parametrize("unset", ["MAP_CONVEX_URL", "MAP_WRITE_KEY"])
def test_a_map_that_is_not_set_up_is_still_a_503_and_the_place_is_not_asked(convex, lifted, monkeypatch, unset):
    monkeypatch.delenv(unset)
    reportable = asks(False)
    r = client_with(reportable).post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    assert reportable.points == [] and convex.calls == []


def test_the_place_is_asked_after_the_settings_file_is_read(convex, lifted, monkeypatch):
    monkeypatch.delenv("MAP_WRITE_KEY")
    reportable = asks(False)
    client = client_with(reportable, load_env=lambda: monkeypatch.setenv("MAP_WRITE_KEY", KEY))
    assert_refused(client.post("/map/save", json=SAVE), convex)
    assert len(reportable.points) == 1


@pytest.mark.parametrize("path,sent_body", [("/map/save", SAVE), ("/map/confirm", CONFIRM)])
def test_settings_that_arrive_after_the_look_are_left_for_the_next_request(convex, lifted, monkeypatch, path,
                                                                           sent_body):
    """Another request can load the map's settings while this one is on its way. This one has found the map not set
    up, so its place was never asked, and it has to stay a 503."""
    monkeypatch.delenv("MAP_WRITE_KEY")
    real = mapwrite.run_in_threadpool

    async def late(fn, *args):
        monkeypatch.setenv("MAP_WRITE_KEY", KEY)
        return await real(fn, *args)

    monkeypatch.setattr(mapwrite, "run_in_threadpool", late)
    convex.answer = Answer(200, {"id": ID, "confirmations": 1})
    reportable = asks(False)
    r = client_with(reportable, load_env=lambda: None).post(path, json=sent_body)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    assert convex.calls == [] and reportable.points == []


def test_a_save_uses_the_settings_it_was_checked_under(convex, lifted, monkeypatch):
    def reportable(lat, lng):
        monkeypatch.setenv("MAP_CONVEX_URL", "https://example-map-000.convex.cloud")
        monkeypatch.setenv("MAP_WRITE_KEY", "z" * 40)
        return True

    assert client_with(reportable).post("/map/save", json=SAVE).status_code == 200
    [call] = convex.calls
    assert call["url"].startswith("https://happy-otter-123.") and call["headers"]["authorization"] == f"Bearer {KEY}"


def test_a_place_check_that_raises_sends_nothing(convex, lifted):
    def broken(lat, lng):
        raise RuntimeError("the lookup broke")

    area_of = AreaOf(convex)
    r = client_with(broken, area_of).post("/map/save", json=SAVE)
    assert r.status_code == 500
    assert convex.calls == [] and area_of.calls == []


@pytest.mark.parametrize("noes", [0, 1])
def test_the_real_apis_place_check_never_turns_an_error_into_a_yes(api, synthetic, convex, lifted, monkeypatch, noes):
    """The test above has a stand-in for the check. This one asks the real one, serve.app._map_reportable, while the
    rule behind it fails, at the first point it asks about or after a no."""
    import serve.app as appmod

    asked = []

    def broken(lat, lng):
        asked.append((lat, lng))
        if len(asked) > noes:
            raise RuntimeError("the rule broke")
        return False, False, None

    monkeypatch.setattr(appmod, "_report_decision", broken)
    r = save(TestClient(appmod.app, raise_server_exceptions=False), *at("sf"))
    assert r.status_code == 500
    assert len(asked) == noes + 1 and convex.calls == []


def test_a_slow_place_check_does_not_hold_up_another_request(convex, lifted):
    """The check waits until a +1 that came after it has been answered. On the event loop it would hold that +1 up, and
    give up waiting after limit_s."""
    limit_s = 10
    asked, answered, held_up = threading.Event(), threading.Event(), []
    convex.answer = Answer(200, {"id": ID, "confirmations": 1})

    def reportable(lat, lng):
        asked.set()
        held_up.append(not answered.wait(limit_s))
        return True

    async def both():
        transport = httpx.ASGITransport(app=client_with(reportable).app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
            slow = asyncio.create_task(c.post("/map/save", json=SAVE))
            assert await asyncio.to_thread(asked.wait, limit_s)
            quick = await c.post("/map/confirm", json=CONFIRM)
            answered.set()
            return quick, await slow

    quick, slow = asyncio.run(both())
    assert held_up == [False]
    assert (quick.status_code, slow.status_code) == (200, 200)


def test_a_save_refused_for_its_place_counts_for_the_callers_limit(api, synthetic, convex, monkeypatch):
    codes = [save(api, *at("fontana")).status_code for _ in range(7)]
    assert codes == [422] * 5 + [429] * 2
    assert save(api, *at("sf")).json()["error"] == "caller_limited"
    assert convex.calls == []


def test_a_save_refused_for_its_place_counts_for_the_cap_on_everyone(api, synthetic, convex, monkeypatch):
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (3, 1000), "confirm": (600, 2000)})
    assert [save(api, *at("open_ocean")).status_code for _ in range(4)] == [422] * 3 + [429]
    assert save(api, *at("sf")).json()["error"] == "rate_limited"
    assert convex.calls == []


@pytest.mark.parametrize("claimed", ["sf", "la", "ca_generic", None])
def test_the_place_decides_and_never_the_bodys_jurisdiction(api, synthetic, convex, lifted, claimed):
    over = {"jurisdiction": claimed} if claimed else {}
    body_ = {k: v for k, v in SAVE.items() if k != "jurisdiction"}
    lat, lng = at("fontana")
    assert_refused(api.post("/map/save", json={**body_, "lat": lat, "lng": lng, **over}), convex)
    lat, lng = at("sf")
    assert_taken(api.post("/map/save", json={**body_, "lat": lat, "lng": lng, **over}), convex, lat, lng)


@pytest.mark.parametrize("open_", [True, False])
def test_report_context_and_the_map_ask_the_same_function(api, synthetic, made, convex, lifted, monkeypatch, open_):
    import serve.app as appmod

    asked = []
    lat, lng = at("fontana" if open_ else "sf")
    monkeypatch.setattr(appmod, "_report_decision", lambda *point: asked.append(point) or (open_, open_, None))
    made.answer = answer()
    assert report_writes(api, lat, lng) is open_
    said = api.get("/context", params={"label": "graffiti", "lat": lat, "lng": lng}).json()["report_writer_on"]
    assert said is open_ and asked == [(lat, lng)] * 2
    r = save(api, lat, lng)
    assert_taken(r, convex, lat, lng) if open_ else assert_refused(r, convex)
    assert asked[2:] == [(lat, lng)] if open_ else asked[2:] == list(mapwrite.unrounded(lat, lng))


def test_the_answer_is_one_the_app_shows_without_a_retry():
    """mobile/src/mapSave.ts reads a refusal by its status and error alone, and an unknown error offers Retry, which
    can't help here. So the place refusal carries the code the app already knows."""
    source = (ROOT / "mobile/src/mapSave.ts").read_text(encoding="utf-8")
    known = re.search(r"422: \[([^\]]*)\]", source).group(1)
    assert mapwrite.NOT_HERE == REFUSED and f"'{REFUSED['error']}'" in known


def test_a_refused_place_is_not_logged(api, synthetic, convex, lifted, caplog):
    with caplog.at_level(logging.DEBUG):
        assert_refused(save(api, *at("fontana")), convex)
    assert "37.2" not in caplog.text and "120.8" not in caplog.text


def demo_places():
    """The 7 demo reports' points in convex/functions/seed.ts, between REPORTS and MISSION."""
    source = (ROOT / "convex/functions/seed.ts").read_text(encoding="utf-8")
    listed = source[source.index("const REPORTS"):source.index("const MISSION")]
    points = [(float(a), float(b)) for a, b in re.findall(r"lat: (-?[\d.]+),\s*lng: (-?[\d.]+),", listed)]
    assert len(points) == 7
    return points


def test_a_plus_one_never_asks_about_a_place(convex, lifted):
    """/map/confirm takes an entry's id and a request id, nothing else, so an entry anywhere keeps its +1."""
    convex.answer = Answer(200, {"confirmations": 3})
    reportable = asks(False)
    r = client_with(reportable).post("/map/confirm", json=CONFIRM)
    assert (r.status_code, r.json()) == (200, {"confirmations": 3})
    assert reportable.points == [] and convex.calls[0]["body"] == CONFIRM
    assert mapwrite.confirm_args({**CONFIRM, "lat": 37.765, "lng": -122.419})[0][0] == 400


@pytest.mark.parametrize("boundaries", ["absent", pytest.param("real", marks=needs_real_file)])
def test_every_demo_report_is_in_a_place_the_map_still_takes(api, convex, lifted, request, boundaries):
    if boundaries == "absent":
        request.getfixturevalue("absent")
    for lat, lng in demo_places():
        convex.calls.clear()
        assert_taken(save(api, lat, lng), convex, lat, lng)
