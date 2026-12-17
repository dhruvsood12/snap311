import json
from pathlib import Path

import pytest

from serve.cities import la

FIX = json.loads((Path(__file__).parent / "fixtures" / "la" / "rows.json").read_text(encoding="utf-8"))
LAT, LNG = 34.0, -118.0


@pytest.fixture(autouse=True)
def _isolate(tmp_path, monkeypatch):
    monkeypatch.setattr(la, "CACHE_PATH", tmp_path / "la_fix_times.json")
    monkeypatch.setattr(la, "_now", lambda: la.datetime(2026, 5, 10, 12, 0, 0))


def fake(calls, rows=None, hist=None):
    def _soql(dataset, params, timeout):
        calls.append((dataset, params, timeout))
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
    assert body["nearby_checked"] is True
    ids = [i["service_request_id"] for i in body["nearby_open"]]
    assert ids == ["SYN-0002", "SYN-0001"]
    assert all(i["distance_m"] <= 75 for i in body["nearby_open"])
    assert set(body) == {"label", "address", "nearby_open", "nearby_checked", "fix_time", "data_as_of"}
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


def test_fix_time_never_fetched_in_request(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["fix_time"] is None
    assert all("$group" not in p for _, p, _ in calls)


def test_warm_cache_then_context_reads_it(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    out = la.warm_cache(["graffiti"])
    assert out["graffiti"]["n"] == 20
    assert {c[0] for c in calls} == {"2cy6-i7zn", "73a2-6ar5"}
    assert all("status in ('Closed')" in c[1]["$where"] for c in calls)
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
