"""serve.cities.la offline. serve/tests/conftest.py stubs la._soql, la._spawn and la.CACHE_PATH for every test;
a test here that needs a fake MyLA311 API monkeypatches la._soql (or la._urlopen, under the real _soql) itself."""
import json
import logging
import math
import sys
import threading
import time
import types
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

from serve.cities import la

REAL_SOQL = la._soql
FIX = json.loads((Path(__file__).parent / "fixtures" / "la" / "rows.json").read_text(encoding="utf-8"))
EXAMPLES = Path(__file__).resolve().parents[2] / "contracts" / "examples"
LAT, LNG = 34.0, -118.0
NOW = "2026-05-10T12:00:00"
FRESH = "2026-05-10T08:00:00"
OLD = "2026-05-01T08:00:00"
FRESH_META = {"computed": "2026-05-10T11:30:00", "newest": "2026-05-10T11:12:00"}
GOOD = {"computed": "2026-05-10T11:00:00", "median_days": 3.0, "p75_days": 6.0, "n": 40, "scope": "s"}
GOOD_BODY = {"median_days": 3.0, "p75_days": 6.0, "n": 40, "scope": "s"}


def write_cache(entries):
    la.CACHE_PATH.write_text(json.dumps(entries), encoding="utf-8")


def at(monkeypatch, stamp):
    monkeypatch.setattr(la, "_now", lambda: la.datetime.fromisoformat(stamp))


@pytest.fixture(autouse=True)
def _isolate(tmp_path, monkeypatch):
    monkeypatch.setattr(la, "CACHE_PATH", tmp_path / "la_fix_times.json")
    at(monkeypatch, NOW)
    monkeypatch.setattr(la, "_inflight", set())
    monkeypatch.setattr(la, "_live_slots", threading.BoundedSemaphore(getattr(la, "LIVE_SLOTS", 3)), raising=False)
    monkeypatch.setattr(la, "_warned", set(), raising=False)
    spawned = []
    monkeypatch.setattr(la, "_spawn", spawned.append)
    write_cache({la.META_KEY: FRESH_META})
    return spawned


@pytest.fixture
def spawned(_isolate):
    return _isolate


def fake(calls, rows=None, hist=None):
    def _soql(dataset, params, timeout):
        calls.append((dataset, params, timeout))
        if "max(" in params.get("$select", ""):
            return [{"newest": "2026-05-09T23:00:00.000"}]
        if "$group" in params:
            return hist if hist is not None else FIX["histogram"]
        return rows if rows is not None else FIX["nearby"]
    return _soql


def rows_at(lat, lng, rows=None):
    shift = {"geolocation__latitude__s": lat - LAT, "geolocation__longitude__s": lng - LNG}
    return [dict(r, **{k: f"{float(r[k]) + d:.6f}" for k, d in shift.items() if r.get(k)})
            for r in (rows if rows is not None else FIX["nearby"])]


class Hung:
    """A MyLA311 that never answers until release() is called; counts who got in."""

    def __init__(self):
        self.entered = []
        self.gate = threading.Event()
        self._lock = threading.Lock()

    def __call__(self, dataset, params, timeout):
        with self._lock:
            self.entered.append(dataset)
        self.gate.wait(15)
        raise OSError("hung upstream released")

    def release(self):
        self.gate.set()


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
    assert dataset == "2cy6-i7zn" and timeout == la.TIMEOUT_LIVE_S
    where = params["$where"]
    assert "geolocation__latitude__s between" in where and "geolocation__longitude__s between" in where
    assert "type='Graffiti Removal'" in where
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


def test_reported_is_open_only_without_a_closeddate(monkeypatch):
    calls = []
    rows = [
        {"casenumber": "SYN-R-REFERRED", "createddate": "2026-05-04T10:00:00.000", "status": "Reported",
         "closeddate": "2026-05-04T10:05:00.000", "geolocation__latitude__s": "34.000100",
         "geolocation__longitude__s": "-118.000000"},
        {"casenumber": "SYN-R-OPEN", "createddate": "2026-05-05T10:00:00.000", "status": "Reported",
         "geolocation__latitude__s": "34.000100", "geolocation__longitude__s": "-118.000000"},
        *FIX["nearby"],
    ]
    monkeypatch.setattr(la, "_soql", fake(calls, rows=rows))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    params = calls[0][1]
    assert ("(status in ('New', 'Workorder Created', 'In Progress') OR (status='Reported' AND closeddate IS NULL))"
            in params["$where"])
    assert "status in ('New', 'Reported'" not in params["$where"]
    assert "closeddate" in params["$select"].split(",")
    assert [i["service_request_id"] for i in body["nearby_open"]] == ["SYN-R-OPEN", "SYN-0002", "SYN-0001"]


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
    entry = {**GOOD, "computed": "2026-05-01T00:00:00"}
    write_cache({"graffiti": entry, la.META_KEY: FRESH_META})
    first = la.ADAPTER.context("graffiti", LAT, LNG)
    second = la.ADAPTER.context("graffiti", LAT, LNG)
    assert len(spawned) == 1
    assert first["fix_time"] == GOOD_BODY == second["fix_time"]


def test_fresh_entry_triggers_no_refresh(spawned):
    write_cache({"graffiti": GOOD, la.META_KEY: FRESH_META})
    la.ADAPTER.context("graffiti", LAT, LNG)
    assert spawned == []


def test_newest_record_is_refreshed_hourly(spawned):
    write_cache({"graffiti": GOOD, la.META_KEY: {"computed": "2026-05-10T10:30:00", "newest": FRESH}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert len(spawned) == 1 and body["data_as_of"] == FRESH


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
    hung = Hung()
    monkeypatch.setattr(la, "_soql", hung)
    monkeypatch.setattr(la, "LIVE_JOIN_S", 0.1)
    try:
        t0 = time.perf_counter()
        body = la.ADAPTER.context("graffiti", LAT, LNG)
        waited = time.perf_counter() - t0
    finally:
        hung.release()
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert waited < 1.0


def test_stale_dataset_is_unchecked_and_data_as_of_from_newest(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    write_cache({la.META_KEY: {"computed": FRESH_META["computed"], "newest": OLD}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["data_as_of"] == OLD
    assert calls == []


def test_recent_dataset_is_checked_and_data_as_of_from_newest(monkeypatch):
    monkeypatch.setattr(la, "_soql", fake([]))
    write_cache({la.META_KEY: {"computed": FRESH_META["computed"], "newest": "2026-05-09T18:00:00"}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True
    assert body["data_as_of"] == "2026-05-09T18:00:00"


def test_a_day_without_a_new_record_is_stale_and_logged(monkeypatch, caplog):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    write_cache({la.META_KEY: {"computed": FRESH_META["computed"], "newest": "2026-05-09T06:00:00"}})
    with caplog.at_level(logging.WARNING, logger="snap311"):
        body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and calls == []
    assert any("2026-05-09T06:00:00" in r.getMessage() for r in caplog.records)


ROLLOVER_NEWEST = "2026-12-31T23:58:00"


@pytest.mark.parametrize("now", ["2027-01-01T00:05:00", "2027-01-02T09:00:00", "2027-01-04T09:00:00",
                                 "2027-06-01T09:00:00"])
def test_year_rollover_is_unchecked_and_logged(monkeypatch, caplog, now):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    at(monkeypatch, now)
    computed = la._iso(la.datetime.fromisoformat(now) - la.timedelta(minutes=10))
    write_cache({la.META_KEY: {"computed": computed, "newest": ROLLOVER_NEWEST}})
    with caplog.at_level(logging.WARNING, logger="snap311"):
        body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["data_as_of"] == ROLLOVER_NEWEST
    assert calls == []
    messages = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert any("2cy6-i7zn" in m and "2026" in m and "2027" in m for m in messages), messages


def test_rollover_warning_is_logged_once(monkeypatch, caplog):
    monkeypatch.setattr(la, "_soql", fake([]))
    at(monkeypatch, "2027-01-02T09:00:00")
    write_cache({la.META_KEY: {"computed": "2027-01-02T08:50:00", "newest": ROLLOVER_NEWEST}})
    with caplog.at_level(logging.WARNING, logger="snap311"):
        la.ADAPTER.context("graffiti", LAT, LNG)
        la.ADAPTER.context("tree_issue", LAT, LNG)
    assert len([r for r in caplog.records if r.levelno == logging.WARNING]) == 1


def test_last_minutes_of_the_year_are_still_checked(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    at(monkeypatch, "2026-12-31T23:59:30")
    write_cache({la.META_KEY: {"computed": "2026-12-31T23:59:00", "newest": ROLLOVER_NEWEST}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True and calls


def test_cold_start_is_unchecked_until_the_newest_record_is_known(monkeypatch, spawned):
    la.CACHE_PATH.unlink()
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and calls == []
    assert body["data_as_of"] == NOW
    for run in list(spawned):
        run()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True and body["data_as_of"] == "2026-05-09T23:00:00"
    assert body["fix_time"]["n"] == 20


def test_warm_records_newest_record(monkeypatch):
    monkeypatch.setattr(la, "_soql", fake([]))
    out = la.warm_cache(["graffiti"])
    assert out[la.META_KEY]["newest"] == "2026-05-09T23:00:00"


def test_warm_saves_the_newest_record_before_the_fix_times(monkeypatch):
    la.CACHE_PATH.unlink()
    seen = []
    base = fake([])

    def soql(dataset, params, timeout):
        if "$group" in params:
            seen.append(json.loads(la.CACHE_PATH.read_text(encoding="utf-8")).get(la.META_KEY))
        return base(dataset, params, timeout)

    monkeypatch.setattr(la, "_soql", soql)
    la.warm_cache(["graffiti"])
    assert seen and all(m and m["newest"] == "2026-05-09T23:00:00" for m in seen)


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
    la.CACHE_PATH.unlink()
    assert la.warm_cache(["graffiti"]) == {}
    assert la.ADAPTER.context("graffiti", LAT, LNG)["fix_time"] is None


def test_a_failing_history_dataset_keeps_the_live_fix_times(monkeypatch, caplog):
    base = fake([])

    def soql(dataset, params, timeout):
        if dataset == "73a2-6ar5":
            raise TimeoutError("history dataset down")
        return base(dataset, params, timeout)

    monkeypatch.setattr(la, "_soql", soql)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        out = la.warm_cache(["graffiti", "tree_issue"])
    for label in ("graffiti", "tree_issue"):
        assert out[label]["n"] == 10 and out[label]["median_days"] == 1.5 and out[label]["p75_days"] == 2.0
        assert out[label]["scope"] == "citywide, MyLA311 Cases 2026 only, whole days"
    assert la.ADAPTER.context("graffiti", LAT, LNG)["fix_time"]["n"] == 10
    assert any("73a2-6ar5" in r.getMessage() for r in caplog.records)


def test_a_failing_live_dataset_keeps_the_cached_fix_time(monkeypatch):
    write_cache({"graffiti": {**GOOD, "computed": "2026-05-01T00:00:00"}, la.META_KEY: FRESH_META})
    base = fake([])

    def soql(dataset, params, timeout):
        if dataset == "2cy6-i7zn" and "$group" in params:
            raise TimeoutError("live dataset down")
        return base(dataset, params, timeout)

    monkeypatch.setattr(la, "_soql", soql)
    with pytest.raises(TimeoutError):
        la.compute_fix_time("graffiti")
    assert "graffiti" not in la.warm_cache(["graffiti"])
    assert la.ADAPTER.context("graffiti", LAT, LNG)["fix_time"] == GOOD_BODY


def test_malformed_histogram_rows_are_skipped(monkeypatch):
    hist = [{"days": "x", "n": "1"}, {"n": "2"}, {"days": "1", "n": None}, {"days": "1", "n": "5"}]
    monkeypatch.setattr(la, "_soql", fake([], hist=hist))
    entry = la.compute_fix_time("graffiti")
    assert entry["n"] == 10 and entry["median_days"] == 1.0


BAD_ENTRIES = [
    {k: v for k, v in GOOD.items() if k != "p75_days"},
    {k: v for k, v in GOOD.items() if k != "scope"},
    {**GOOD, "n": "40"},
    {**GOOD, "n": True},
    {**GOOD, "n": 0},
    {**GOOD, "n": 40.5},
    {**GOOD, "median_days": -1.0},
    {**GOOD, "median_days": "3"},
    {**GOOD, "median_days": 7.0},
    {**GOOD, "p75_days": math.nan},
    {**GOOD, "p75_days": math.inf},
    {**GOOD, "scope": ""},
    {**GOOD, "scope": None},
    "not an entry",
    [1, 2],
]


@pytest.mark.parametrize("entry", BAD_ENTRIES, ids=[str(i) for i in range(len(BAD_ENTRIES))])
def test_a_partial_cache_entry_is_never_served(spawned, entry):
    write_cache({"graffiti": entry, la.META_KEY: FRESH_META})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["fix_time"] is None
    assert len(spawned) == 1


@pytest.mark.parametrize("text", ["[1, 2]", "{not json", "\"a string\"", ""])
def test_a_broken_cache_file_never_raises(spawned, text):
    la.CACHE_PATH.write_text(text, encoding="utf-8")
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["fix_time"] is None and body["nearby_checked"] is False


@pytest.mark.parametrize("meta", [{"computed": FRESH_META["computed"], "newest": "yesterday"},
                                  {"computed": FRESH_META["computed"]}, "meta", None])
def test_an_unreadable_newest_record_is_unchecked(monkeypatch, spawned, meta):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    write_cache({la.META_KEY: meta})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and calls == [] and body["data_as_of"] == NOW


class FakeResponse:
    def __init__(self, body):
        self.body = body
        self.asked = []

    def read(self, n=-1):
        self.asked.append(n)
        return self.body if n is None or n < 0 else self.body[:n]

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@pytest.fixture
def real_soql(monkeypatch):
    seen = []
    replies = []

    def fake_urlopen(req, timeout):
        seen.append((req, timeout))
        reply = FakeResponse(replies.pop(0))
        seen.append(reply)
        return reply

    monkeypatch.setattr(la, "_soql", REAL_SOQL)
    monkeypatch.setattr(la, "_urlopen", fake_urlopen, raising=False)
    monkeypatch.delenv("SODA_APP_TOKEN", raising=False)
    return seen, replies


def test_real_soql_builds_the_request_and_reads_rows(real_soql):
    seen, replies = real_soql
    replies.append(json.dumps([{"newest": "2026-05-09T23:00:00.000"}]).encode())
    params = {"$select": "max(createddate) as newest", "$where": "type='O''Brien'"}
    rows = la._soql("2cy6-i7zn", params, 4)
    req, timeout = seen[0]
    url = urllib.parse.urlsplit(req.full_url)
    assert (url.scheme, url.hostname, url.path) == ("https", "data.lacity.org", "/resource/2cy6-i7zn.json")
    assert {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()} == params
    assert req.get_header("User-agent") == "snap311-la-context" and req.get_header("X-app-token") is None
    assert timeout == 4 and rows == [{"newest": "2026-05-09T23:00:00.000"}]
    assert seen[1].asked == [la.MAX_RESPONSE_BYTES + 1]


def test_real_soql_sends_the_app_token_from_the_environment(real_soql, monkeypatch):
    seen, replies = real_soql
    monkeypatch.setenv("SODA_APP_TOKEN", "test-token-not-real")
    replies.append(b"[]")
    assert la._soql("2cy6-i7zn", {"$limit": 1}, 4) == []
    assert seen[0][0].get_header("X-app-token") == "test-token-not-real"


@pytest.mark.parametrize("body", [b'{"error": true, "message": "bad query"}', b"<html>maintenance</html>", b""])
def test_real_soql_refuses_what_is_not_rows(real_soql, body):
    _, replies = real_soql
    replies.append(body)
    with pytest.raises(ValueError):
        la._soql("2cy6-i7zn", {"$limit": 1}, 4)


def test_real_soql_caps_the_response_size(real_soql):
    seen, replies = real_soql
    replies.append(b"[" + b" " * la.MAX_RESPONSE_BYTES + b"]")
    with pytest.raises(ValueError, match="larger than"):
        la._soql("2cy6-i7zn", {"$limit": 1}, 4)
    assert seen[1].asked == [la.MAX_RESPONSE_BYTES + 1]


def test_real_soql_result_drives_a_checked_context(real_soql):
    _, replies = real_soql
    replies.append(json.dumps(FIX["nearby"]).encode())
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True
    assert [i["service_request_id"] for i in body["nearby_open"]] == ["SYN-0002", "SYN-0001"]


def test_redirects_stay_on_the_city_host():
    handler = la._SameHostRedirect()
    req = urllib.request.Request("https://data.lacity.org/resource/2cy6-i7zn.json?%24limit=1")
    for target in ("https://evil.example/resource/2cy6-i7zn.json", "http://data.lacity.org/resource/2cy6-i7zn.json",
                   "https://data.lacity.org.evil.example/x", "//evil.example/x"):
        assert handler.redirect_request(req, None, 302, "Found", {}, target) is None, target
    same = handler.redirect_request(req, None, 302, "Found", {}, "/resource/2cy6-i7zn.json?%24limit=2")
    assert same is not None and urllib.parse.urlsplit(same.full_url).hostname == "data.lacity.org"
    assert any(isinstance(h, la._SameHostRedirect) for h in la._OPENER.handlers)
    assert not any(type(h) is urllib.request.HTTPRedirectHandler for h in la._OPENER.handlers)


def test_join_budget_and_slots_leave_room_for_other_cities():
    from serve import app as appmod

    assert la.TIMEOUT_LIVE_S < la.LIVE_JOIN_S and la.LIVE_JOIN_S + 1 <= appmod.CONTEXT_TIMEOUT_S
    assert 0 < la.LIVE_SLOTS <= appmod.CITY_SLOTS["la"]


def test_busy_slots_answer_unchecked_at_once_with_the_cached_fix_time(monkeypatch):
    write_cache({"graffiti": GOOD, la.META_KEY: FRESH_META})
    hung = Hung()
    monkeypatch.setattr(la, "_soql", hung)
    held = [threading.Thread(target=la.ADAPTER.context, args=("graffiti", LAT, LNG)) for _ in range(la.LIVE_SLOTS)]
    try:
        for t in held:
            t.start()
        deadline = time.monotonic() + 3
        while len(hung.entered) < la.LIVE_SLOTS and time.monotonic() < deadline:
            time.sleep(0.01)
        t0 = time.perf_counter()
        body = la.ADAPTER.context("graffiti", LAT, LNG)
        waited = time.perf_counter() - t0
        assert len(hung.entered) == la.LIVE_SLOTS
    finally:
        hung.release()
        for t in held:
            t.join(10)
    assert body["nearby_checked"] is False and body["fix_time"] == GOOD_BODY
    assert waited < 0.5, f"a fourth LA lookup waited {waited:.2f}s for a slot"
    monkeypatch.setattr(la, "_soql", fake([]))
    assert la.ADAPTER.context("graffiti", LAT, LNG)["nearby_checked"] is True


@pytest.fixture
def la_dispatch(monkeypatch, tmp_path):
    from serve.geo import resolver
    from serve.tests import test_resolver as tr

    resolver.reset()
    tr.install(monkeypatch, tmp_path / "synthetic.geojson", tr.synthetic_collection())
    yield
    resolver.reset()


@pytest.fixture
def fake_sf(monkeypatch):
    sf_body = json.loads((EXAMPLES / "context.response.json").read_text(encoding="utf-8"))
    module = types.ModuleType("serve.citydata")
    module.get_context = lambda label, lat, lng: {**sf_body, "label": label}
    monkeypatch.setitem(sys.modules, "serve.citydata", module)
    return sf_body


def point(name):
    from serve.tests import test_resolver as tr

    lat, lng, _ = tr.SYNTHETIC_POINTS[name]
    return {"label": "graffiti", "lat": lat, "lng": lng}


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
    monkeypatch.setattr(la, "_soql", fake(calls, rows=rows_at(lat, lng)))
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


def test_populated_la_context_follows_the_contract(la_dispatch, monkeypatch):
    from fastapi.testclient import TestClient

    from serve import app as appmod
    from serve.tests.test_contracts import validate

    q = point("la")
    write_cache({"graffiti": GOOD, la.META_KEY: FRESH_META})
    monkeypatch.setattr(la, "_soql", fake([], rows=rows_at(q["lat"], q["lng"])))
    r = TestClient(appmod.app).get("/context", params=q)
    assert r.status_code == 200
    body = r.json()
    validate(body, "context.response.schema.json")
    assert body["nearby_checked"] is True and len(body["nearby_open"]) == 2
    assert body["fix_time"] == GOOD_BODY and body["data_as_of"] == FRESH_META["newest"]
    assert body["jurisdiction"]["id"] == "la" and body["filing"]["name"] == "MyLA311"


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

    from serve import app as appmod

    def boom(dataset, params, timeout):
        raise exc

    monkeypatch.setattr(la, "_soql", boom)
    r = TestClient(appmod.app).get("/context", params=point("la"))
    assert r.status_code == 200
    j = r.json()
    assert j["nearby_checked"] is False and j["nearby_open"] == []
    for k in ("jurisdiction", "request_type", "filing", "pack_version"):
        assert j[k] is not None
    assert j["jurisdiction"]["id"] == "la"


def test_slow_la_keeps_the_cached_fix_time_through_the_app(la_dispatch, monkeypatch):
    from fastapi.testclient import TestClient

    from serve import app as appmod

    write_cache({"graffiti": GOOD, la.META_KEY: FRESH_META})
    hung = Hung()
    monkeypatch.setattr(la, "_soql", hung)
    monkeypatch.setattr(la, "LIVE_JOIN_S", 0.2)
    try:
        r = TestClient(appmod.app).get("/context", params=point("la"))
    finally:
        hung.release()
    j = r.json()
    assert j["nearby_checked"] is False and j["fix_time"] == GOOD_BODY and j["data_as_of"] == FRESH_META["newest"]


def test_a_hung_la_never_starves_sf(la_dispatch, fake_sf, monkeypatch):
    from fastapi.testclient import TestClient

    from serve import app as appmod

    hung = Hung()
    monkeypatch.setattr(la, "_soql", hung)
    client = TestClient(appmod.app)
    workers = appmod.CITY_SLOTS["la"] + appmod.CITY_SLOTS["sf"]
    la_bodies = []

    def la_request():
        la_bodies.append(client.get("/context", params=point("la")).json())

    threads = [threading.Thread(target=la_request) for _ in range(workers)]
    try:
        for t in threads:
            t.start()
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline and not (len(hung.entered) >= la.LIVE_SLOTS
                                                   and len(la_bodies) >= workers - la.LIVE_SLOTS):
            time.sleep(0.01)
        t0 = time.perf_counter()
        r = client.get("/context", params=point("sf"))
        waited = time.perf_counter() - t0
        entered = len(hung.entered)
    finally:
        hung.release()
        for t in threads:
            t.join(15)
    assert r.status_code == 200
    sf = r.json()
    assert sf["jurisdiction"]["id"] == "sf" and sf["nearby_checked"] is True
    assert sf["nearby_open"] == fake_sf["nearby_open"]
    assert waited < 1.0, f"SF waited {waited:.2f}s behind {workers} hung LA lookups"
    assert entered == la.LIVE_SLOTS
    assert len(la_bodies) == workers and all(b["nearby_checked"] is False for b in la_bodies)
