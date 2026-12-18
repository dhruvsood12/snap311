import json
import threading
from pathlib import Path

import pytest

from serve.cities import la

FIX = json.loads((Path(__file__).parent / "fixtures" / "la" / "rows.json").read_text(encoding="utf-8"))
LAT, LNG = 34.0, -118.0


@pytest.fixture(autouse=True)
def _isolate(tmp_path, monkeypatch):
    monkeypatch.setattr(la, "CACHE_PATH", tmp_path / "la_fix_times.json")
    monkeypatch.setattr(la, "_now", lambda: la.datetime(2026, 5, 10, 12, 0, 0))
    monkeypatch.setattr(la, "_inflight", set())
    spawned = []
    monkeypatch.setattr(la, "_spawn", spawned.append)

    def no_network(*args, **kwargs):
        raise OSError("network disabled in tests")

    monkeypatch.setattr(la, "_soql", no_network)
    return spawned


@pytest.fixture
def spawned(_isolate):
    return _isolate


def write_cache(entries):
    la.CACHE_PATH.write_text(json.dumps(entries), encoding="utf-8")


FRESH = "2026-05-10T08:00:00"
OLD = "2026-05-01T08:00:00"


def fake(calls, rows=None, hist=None):
    def _soql(dataset, params, timeout):
        calls.append((dataset, params, timeout))
        if "max(" in params.get("$select", ""):
            return [{"newest": "2026-05-09T23:00:00.000"}]
        if "$group" in params:
            return hist if hist is not None else FIX["histogram"]
        return rows if rows is not None else FIX["nearby"]
    return _soql


def test_adapter_identity():
    assert la.ADAPTER.id == "la"
    assert la.ADAPTER.source_name == "MyLA311 open data"


def test_query_never_uses_within_circle(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    la.ADAPTER.context("graffiti", LAT, LNG)
    la.warm_cache(["graffiti"])
    assert calls
    for _, params, _ in calls:
        blob = json.dumps(params).lower()
        assert "within_circle" not in blob
        assert "location" not in params.get("$where", "").replace("geolocation", "")


def test_open_check_bbox_haversine_and_shape(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    dataset, params, timeout = calls[0]
    assert dataset == "2cy6-i7zn" and timeout == 5
    where = params["$where"]
    assert "geolocation__latitude__s between" in where and "geolocation__longitude__s between" in where
    assert "type='Graffiti Removal'" in where
    assert "status in ('New', 'Reported', 'Workorder Created', 'In Progress')" in where
    assert "createddate >= '2026-04-10T12:00:00'" in where
    assert "locator_gis_returned_address" not in params["$select"]
    assert "lat" in params["$select"]
    dlat = 75 / 111320.0
    dlng = dlat / la.math.cos(la.math.radians(LAT))
    assert f"geolocation__latitude__s between {LAT - dlat:.6f} and {LAT + dlat:.6f}" in where
    assert f"geolocation__longitude__s between {LNG - dlng:.6f} and {LNG + dlng:.6f}" in where
    assert body["nearby_checked"] is True
    ids = [i["service_request_id"] for i in body["nearby_open"]]
    assert ids == ["SYN-0002", "SYN-0001"]
    assert all(i["distance_m"] <= 75 for i in body["nearby_open"])
    assert set(body) == {"label", "address", "nearby_open", "nearby_checked", "fix_time", "data_as_of"}
    assert all(i["address"] is None for i in body["nearby_open"])
    assert set(body["nearby_open"][0]) == {"service_request_id", "distance_m", "requested_at", "days_open", "status", "address"}


def test_non_live_type_is_unchecked_and_makes_no_query(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    body = la.ADAPTER.context("encampment", LAT, LNG)
    assert calls == []
    assert body["nearby_checked"] is False and body["nearby_open"] == [] and body["fix_time"] is None


def test_unknown_label_is_unchecked(monkeypatch):
    monkeypatch.setattr(la, "_soql", fake([]))
    assert la.ADAPTER.context("not_a_label", LAT, LNG)["nearby_checked"] is False


def test_failure_means_unchecked(monkeypatch):
    def boom(*a, **k):
        raise TimeoutError("slow")
    monkeypatch.setattr(la, "_soql", boom)
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == []


def test_fix_time_never_fetched_in_request(monkeypatch, spawned):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["fix_time"] is None
    assert all("$group" not in p and "max(" not in p["$select"] for _, p, _ in calls)
    assert spawned


def test_stale_entry_triggers_exactly_one_refresh(spawned):
    entry = {"computed": "2026-05-01T00:00:00", "median_days": 3.0, "p75_days": 6.0, "n": 40, "scope": "s"}
    write_cache({"graffiti": entry, la.META_KEY: {"computed": FRESH, "newest": FRESH}})
    first = la.ADAPTER.context("graffiti", LAT, LNG)
    second = la.ADAPTER.context("graffiti", LAT, LNG)
    assert len(spawned) == 1
    assert first["fix_time"] == {"median_days": 3.0, "p75_days": 6.0, "n": 40, "scope": "s"} == second["fix_time"]


def test_fresh_entry_triggers_no_refresh(spawned):
    entry = {"computed": FRESH, "median_days": 3.0, "p75_days": 6.0, "n": 40, "scope": "s"}
    write_cache({"graffiti": entry, la.META_KEY: {"computed": FRESH, "newest": FRESH}})
    la.ADAPTER.context("graffiti", LAT, LNG)
    assert spawned == []


def test_refresh_runs_then_releases_guard(monkeypatch, spawned):
    monkeypatch.setattr(la, "_soql", fake([]))
    la._refresh_async("graffiti", lambda: la._refresh_label("graffiti"))
    la._refresh_async("graffiti", lambda: None)
    assert len(spawned) == 1
    spawned[0]()
    assert la._cached_fix_time("graffiti")["n"] == 20
    la._refresh_async("graffiti", lambda: None)
    assert len(spawned) == 2


def test_hard_deadline_returns_unchecked(monkeypatch):
    release = threading.Event()

    def slow(*a, **k):
        release.wait(5)
        return FIX["nearby"]

    monkeypatch.setattr(la, "_soql", slow)
    monkeypatch.setattr(la, "TIMEOUT_LIVE_S", -0.9)
    try:
        body = la.ADAPTER.context("graffiti", LAT, LNG)
    finally:
        release.set()
    assert body["nearby_checked"] is False and body["nearby_open"] == []


def test_stale_dataset_is_unchecked_and_data_as_of_from_newest(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    write_cache({la.META_KEY: {"computed": FRESH, "newest": OLD}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["data_as_of"] == OLD
    assert calls == []


def test_recent_dataset_is_checked_and_data_as_of_from_newest(monkeypatch):
    monkeypatch.setattr(la, "_soql", fake([]))
    write_cache({la.META_KEY: {"computed": FRESH, "newest": "2026-05-08T12:00:00"}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True
    assert body["data_as_of"] == "2026-05-08T12:00:00"


def test_warm_records_newest_record(monkeypatch):
    monkeypatch.setattr(la, "_soql", fake([]))
    out = la.warm_cache(["graffiti"])
    assert out[la.META_KEY]["newest"] == "2026-05-09T23:00:00"


def test_bad_input_never_raises():
    body = la.ADAPTER.context("graffiti", "north", None)
    assert body["nearby_checked"] is False and body["nearby_open"] == []


def test_quote_escaping_and_multi_type_clause():
    assert la._sq("O'Brien") == "'O''Brien'"
    assert la._type_clause(["Tree Emergency", "Tree Obstruction", "Street Tree Inspection"]) == (
        "type in ('Tree Emergency', 'Tree Obstruction', 'Street Tree Inspection')")


def test_warm_cache_then_context_reads_it(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    out = la.warm_cache(["graffiti"])
    assert out["graffiti"]["n"] == 20
    assert {c[0] for c in calls} == {"2cy6-i7zn", "73a2-6ar5"}
    assert all("status in ('Closed')" in c[1]["$where"] for c in calls if "$where" in c[1])
    calls.clear()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["fix_time"] == {"median_days": 1.5, "p75_days": 2.0, "n": 20, "scope": "citywide, last 12 months, whole days"}
    assert set(body["fix_time"]) == {"median_days", "p75_days", "n", "scope"}
    assert all("$group" not in c[1] for c in calls)


def test_warm_failure_leaves_cache_empty(monkeypatch):
    def boom(*a, **k):
        raise OSError("down")
    monkeypatch.setattr(la, "_soql", boom)
    assert la.warm_cache(["graffiti"]) == {}
    assert la.ADAPTER.context("graffiti", LAT, LNG)["fix_time"] is None


@pytest.fixture
def la_dispatch(monkeypatch, tmp_path):
    from serve.geo import resolver
    from serve.tests import test_resolver as tr

    resolver.reset()
    tr.install(monkeypatch, tmp_path / "synthetic.geojson", tr.synthetic_collection())
    yield
    resolver.reset()


def test_registry_holds_the_la_adapter():
    from serve.cities import ADAPTERS

    assert ADAPTERS["la"].id == "la" and isinstance(ADAPTERS["la"], la.LAAdapter)
    assert la._PACK is __import__("serve.packs", fromlist=["PACKS"]).PACKS["la"]


def test_context_dispatches_to_la_with_the_four_fields(la_dispatch, monkeypatch):
    from serve import packs
    from serve.context import get_context
    from serve.tests import test_resolver as tr

    calls = []
    lat, lng, _ = tr.SYNTHETIC_POINTS["la"]
    rows = [dict(r, **{k: f"{float(r[k]) + d:.6f}" for k, d in (("geolocation__latitude__s", lat - LAT),
                                                                  ("geolocation__longitude__s", lng - LNG))
                       if r.get(k)}) for r in FIX["nearby"]]
    monkeypatch.setattr(la, "_soql", fake(calls, rows=rows))
    body = get_context("graffiti", lat, lng)
    assert calls
    assert body["jurisdiction"]["id"] == "la" and body["pack_version"] == packs.pack_version("la")
    assert body["request_type"]["name"] == "Graffiti Removal"
    assert body["filing"]["name"] == "MyLA311"
    assert body["nearby_checked"] is True and body["nearby_open"]
    assert {r["service_request_id"] for r in body["nearby_open"]} >= {"SYN-0001", "SYN-0002"}
    assert "fix_time" in body and "data_as_of" in body and body["label"] == "graffiti"
    for _, params, _ in calls:
        assert "within_circle" not in json.dumps(params).lower()


def test_la_city_hall_resolves_to_la_on_the_real_file(monkeypatch):
    from serve.context import prepare
    from serve.geo import resolver

    if not resolver.BOUNDARIES_PATH.exists():
        pytest.skip("the boundary file is not in serve/cache/")
    resolver.reset()
    monkeypatch.setattr(la, "_soql", fake([]))
    body, fields = prepare("graffiti", 34.0537, -118.2428)
    assert fields["jurisdiction"]["id"] == "la" and body.__self__.id == "la"


@pytest.mark.parametrize("exc", [TimeoutError("slow"), ValueError("<html>")])
def test_la_failure_keeps_the_four_fields(la_dispatch, monkeypatch, exc):
    from fastapi.testclient import TestClient

    from serve import app as app_module
    from serve.tests import test_resolver as tr

    def boom(dataset, params, timeout):
        raise exc

    monkeypatch.setattr(la, "_soql", boom)
    lat, lng, _ = tr.SYNTHETIC_POINTS["la"]
    r = TestClient(app_module.app).get("/context", params={"label": "graffiti", "lat": lat, "lng": lng})
    assert r.status_code == 200
    j = r.json()
    assert j["nearby_checked"] is False and j["nearby_open"] == []
    for k in ("jurisdiction", "request_type", "filing", "pack_version"):
        assert j[k] is not None
    assert j["jurisdiction"]["id"] == "la"
