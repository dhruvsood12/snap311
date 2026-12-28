"""serve.cities.la offline. serve/tests/conftest.py stubs la._soql, la._spawn and la.CACHE_PATH for every test;
a test here that needs a fake MyLA311 API monkeypatches la._soql (or la._urlopen, under the real _soql) itself."""
import json
import logging
import math
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import types
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

from serve.cities import la
from serve.tests.netguard import subprocesses_allowed

REAL_SOQL = la._soql
REAL_NOW = la._now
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
    monkeypatch.setattr(la, "_dns_slots", threading.BoundedSemaphore(getattr(la, "DNS_SLOTS", 3)), raising=False)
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
    assert dataset == "2cy6-i7zn" and 0 < timeout <= la.TIMEOUT_LIVE_S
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
    assert la._cached_fix_time("graffiti")["n"] == 10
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
    assert waited < 2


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


@pytest.mark.parametrize("now, asked", [
    ("2027-01-01T00:05:00", ["2cy6-i7zn"]), ("2027-01-02T09:00:00", ["2cy6-i7zn"]),
    ("2027-01-30T23:59:59", ["2cy6-i7zn"]), ("2027-01-31T00:00:00", []), ("2027-06-01T09:00:00", []),
])
def test_year_rollover_without_a_match_is_unchecked_and_logged(monkeypatch, caplog, now, asked):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls, rows=[]))
    at(monkeypatch, now)
    computed = la._iso(la.datetime.fromisoformat(now) - la.timedelta(minutes=10))
    write_cache({la.META_KEY: {"computed": computed, "newest": ROLLOVER_NEWEST}})
    with caplog.at_level(logging.WARNING, logger="snap311"):
        body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["data_as_of"] == ROLLOVER_NEWEST
    assert open_checks(calls) == asked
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
    assert body["fix_time"]["n"] == 10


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
    assert out["graffiti"]["n"] == 10
    assert {c[0] for c in calls} == {"2cy6-i7zn"}
    assert all("status in ('Closed')" in c[1]["$where"] for c in calls if "$group" in c[1])
    calls.clear()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["fix_time"] == {"median_days": 1.5, "p75_days": 2.0, "n": 10,
                                "scope": "citywide, MyLA311 Cases 2026 only, whole days"}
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
    with_next(monkeypatch)
    at(monkeypatch, "2027-03-01T09:00:00")
    write_cache({la.META_KEY: {"computed": "2027-03-01T08:55:00", "newest": "2027-03-01T08:50:00", "dataset": NEXT}})
    base = fake([])

    def soql(dataset, params, timeout):
        if dataset == "2cy6-i7zn":
            raise TimeoutError("history dataset down")
        return base(dataset, params, timeout)

    monkeypatch.setattr(la, "_soql", soql)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        out = la.warm_cache(["graffiti", "tree_issue"])
    for label in ("graffiti", "tree_issue"):
        assert out[label]["n"] == 10 and out[label]["median_days"] == 1.5 and out[label]["p75_days"] == 2.0
        assert out[label]["scope"] == "citywide, MyLA311 Cases 2027 only, whole days"
    assert la.ADAPTER.context("graffiti", LAT, LNG)["fix_time"]["n"] == 10
    assert any("2cy6-i7zn" in r.getMessage() for r in caplog.records)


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
    assert entry["n"] == 5 and entry["median_days"] == 1.0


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
    assert waited < 2, f"a fourth LA lookup waited {waited:.2f}s for a slot"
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
    monkeypatch.setattr(la, "LIVE_JOIN_S", 10)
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
    assert waited < 2, f"SF waited {waited:.2f}s behind {workers} hung LA lookups"
    assert entered == la.LIVE_SLOTS
    assert len(la_bodies) == workers and all(b["nearby_checked"] is False for b in la_bodies)


NEXT = "t3st-2027"
JAN = "2027-01-12T09:00:00"


def with_next(monkeypatch, dataset=NEXT, name="MyLA311 Cases 2027"):
    monkeypatch.setattr(la, "_LIVE", {**la._LIVE, "next_year_dataset": dataset, "next_year_dataset_name": name})


def case(case_id, created):
    return {"casenumber": case_id, "createddate": created, "status": "New",
            "geolocation__latitude__s": f"{LAT + 0.0001:.6f}", "geolocation__longitude__s": f"{LNG:.6f}"}


def by_dataset(calls, open_rows, newest="2027-01-12T08:40:00.000"):
    def _soql(dataset, params, timeout):
        calls.append((dataset, params, timeout))
        if "max(" in params.get("$select", ""):
            return [{"newest": newest}]
        if "$group" in params:
            return FIX["histogram"]
        rows = open_rows[dataset]
        if isinstance(rows, Exception):
            raise rows
        return rows
    return _soql


def open_checks(calls):
    return [c[0] for c in calls if "max(" not in c[1].get("$select", "") and "$group" not in c[1]]


def test_the_pack_picks_datasets_by_year_and_keeps_2026_as_history():
    live = la._PACK["live_check"]
    assert (live["dataset"], live["dataset_name"], live["dataset_year"]) == ("2cy6-i7zn", "MyLA311 Cases 2026", 2026)
    assert live["history_dataset"] == "2cy6-i7zn"
    assert "next_year_dataset" in live and live["next_year_dataset"] is None
    assert "next_year_dataset_name" in live and live["next_year_dataset_name"] is None


def test_january_checks_this_year_and_last_year_and_merges_by_case_id(monkeypatch):
    with_next(monkeypatch)
    at(monkeypatch, JAN)
    write_cache({la.META_KEY: {"computed": "2027-01-12T08:50:00", "newest": "2027-01-12T08:40:00", "dataset": NEXT}})
    calls = []
    rows = {NEXT: [case("SYN-JAN", "2027-01-10T10:00:00.000"), case("SYN-BOTH", "2027-01-02T10:00:00.000")],
            "2cy6-i7zn": [case("SYN-BOTH", "2027-01-02T10:00:00.000"), case("SYN-DEC", "2026-12-28T10:00:00.000")]}
    monkeypatch.setattr(la, "_soql", by_dataset(calls, rows))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert open_checks(calls) == [NEXT, "2cy6-i7zn"]
    assert calls[0][1] == calls[1][1] and "createddate >= '2026-12-13T09:00:00'" in calls[0][1]["$where"]
    assert body["nearby_checked"] is True
    assert [i["service_request_id"] for i in body["nearby_open"]] == ["SYN-JAN", "SYN-BOTH", "SYN-DEC"]
    assert body["data_as_of"] == "2027-01-12T08:40:00"


@pytest.mark.parametrize("now, sources", [
    ("2027-01-01T00:05:00", [NEXT, "2cy6-i7zn"]),
    ("2027-01-30T23:59:00", [NEXT, "2cy6-i7zn"]),
    ("2027-01-31T00:00:00", [NEXT]),
    ("2027-03-01T09:00:00", [NEXT]),
])
def test_last_years_dataset_is_read_only_while_the_window_reaches_into_it(monkeypatch, now, sources):
    with_next(monkeypatch)
    at(monkeypatch, now)
    write_cache({la.META_KEY: {"computed": now, "newest": now, "dataset": NEXT}})
    calls = []
    monkeypatch.setattr(la, "_soql", by_dataset(calls, {NEXT: [], "2cy6-i7zn": []}))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True and body["nearby_open"] == []
    assert open_checks(calls) == sources


@pytest.mark.parametrize("failing, asked", [(NEXT, [NEXT]), ("2cy6-i7zn", [NEXT, "2cy6-i7zn"])])
def test_january_is_unchecked_when_either_year_fails(monkeypatch, failing, asked):
    with_next(monkeypatch)
    at(monkeypatch, JAN)
    write_cache({la.META_KEY: {"computed": "2027-01-12T08:50:00", "newest": "2027-01-12T08:40:00", "dataset": NEXT}})
    rows = {NEXT: [case("SYN-JAN", "2027-01-10T10:00:00.000")], "2cy6-i7zn": [case("SYN-DEC", "2026-12-28T10:00:00.000")]}
    rows[failing] = TimeoutError("down")
    calls = []
    monkeypatch.setattr(la, "_soql", by_dataset(calls, rows))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert open_checks(calls) == asked


def test_last_years_newest_record_never_vouches_for_this_years_dataset(monkeypatch, spawned):
    with_next(monkeypatch)
    at(monkeypatch, "2027-01-02T09:00:00")
    write_cache({la.META_KEY: {"computed": "2027-01-02T08:55:00", "newest": "2027-01-02T08:50:00"}})
    calls = []
    rows = {NEXT: [case("SYN-JAN", "2027-01-02T08:00:00.000")], "2cy6-i7zn": []}
    monkeypatch.setattr(la, "_soql", by_dataset(calls, rows, newest="2027-01-02T08:45:00.000"))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and calls == []
    for run in list(spawned):
        run()
    assert [c[0] for c in calls if "max(" in c[1]["$select"]] == [NEXT]
    calls.clear()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True and body["data_as_of"] == "2027-01-02T08:45:00"
    assert open_checks(calls) == [NEXT, "2cy6-i7zn"]
    assert [i["service_request_id"] for i in body["nearby_open"]] == ["SYN-JAN"]


def test_without_this_years_dataset_fix_time_comes_from_2026_and_says_so(monkeypatch):
    at(monkeypatch, "2027-01-05T09:00:00")
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    entry = la.compute_fix_time("graffiti")
    assert [c[0] for c in calls] == ["2cy6-i7zn"]
    assert entry["n"] == 10 and entry["scope"] == "citywide, MyLA311 Cases 2026 only, whole days"


def test_fix_time_in_2027_reads_this_year_and_2026(monkeypatch):
    with_next(monkeypatch)
    at(monkeypatch, "2027-03-01T09:00:00")
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    entry = la.compute_fix_time("graffiti")
    assert [c[0] for c in calls] == [NEXT, "2cy6-i7zn"]
    assert entry["n"] == 20 and entry["scope"] == la.SCOPE


def newest_of(calls, created):
    """A fake SODA whose newest-record query is max(createddate) over `created`, honouring a createddate <= bound."""
    def _soql(dataset, params, timeout):
        calls.append((dataset, params, timeout))
        if "max(" in params.get("$select", ""):
            bound = re.search(r"createddate <= '([^']+)'", params.get("$where", ""))
            seen = [c for c in created if bound is None or c <= bound.group(1)]
            return [{"newest": max(seen) + ".000"}] if seen else [{}]
        if "$group" in params:
            return FIX["histogram"]
        return []
    return _soql


def test_a_future_dated_record_never_makes_a_stale_dataset_look_fresh(monkeypatch, spawned):
    la.CACHE_PATH.unlink()
    calls = []
    monkeypatch.setattr(la, "_soql", newest_of(calls, [OLD, "2026-07-04T00:00:00"]))
    la.ADAPTER.context("graffiti", LAT, LNG)
    for run in list(spawned):
        run()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    asked = [p for _, p, _ in calls if "max(" in p["$select"]]
    assert asked and all("createddate <= '2026-05-10T12:00:00'" in p["$where"] for p in asked)
    assert body["nearby_checked"] is False and body["data_as_of"] == OLD
    assert open_checks(calls) == []


def test_a_future_dated_record_never_defeats_the_rollover(monkeypatch, spawned):
    at(monkeypatch, "2027-01-02T09:00:00")
    la.CACHE_PATH.unlink()
    calls = []
    monkeypatch.setattr(la, "_soql", newest_of(calls, [ROLLOVER_NEWEST, "2027-03-01T00:00:00"]))
    la.ADAPTER.context("graffiti", LAT, LNG)
    for run in list(spawned):
        run()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["data_as_of"] == ROLLOVER_NEWEST
    assert open_checks(calls) == ["2cy6-i7zn"]


def test_a_cached_newest_record_in_the_future_never_vouches_or_dates_the_body(monkeypatch, spawned):
    calls = []
    monkeypatch.setattr(la, "_soql", fake(calls))
    write_cache({"graffiti": GOOD, la.META_KEY: {"computed": FRESH_META["computed"], "newest": "2026-05-11T09:00:00"}})
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and calls == []
    assert body["data_as_of"] == NOW and len(spawned) == 1


def test_both_january_queries_share_one_budget(monkeypatch):
    """On a clock of the test's own, which only the queries move, 2.5 s each."""
    with_next(monkeypatch)
    at(monkeypatch, JAN)
    seen, now = [], [1000.0]
    monkeypatch.setattr(la, "time", types.SimpleNamespace(monotonic=lambda: now[0]))

    def slow(dataset, params, timeout):
        seen.append((dataset, timeout))
        now[0] += 2.5
        return []

    monkeypatch.setattr(la, "_soql", slow)
    assert la.nearby_open("graffiti", LAT, LNG, timeout=6) == []
    assert seen == [(NEXT, 6), ("2cy6-i7zn", 3.5)]
    seen.clear()
    with pytest.raises(TimeoutError):
        la.nearby_open("graffiti", LAT, LNG, timeout=2)
    assert seen == [(NEXT, 2)]


TRICKLE_REPLY = (b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 4002\r\n\r\n["
                 + b" " * 4000 + b"]")


class Upstream:
    """A fake data.lacity.org on loopback. Its getaddrinfo and create_connection stand in for socket's, so the
    city's host resolves to a documentation address and every connection lands on a local server, and TLS is
    skipped. Each connection gets `reply` one byte every `every` seconds, for at most `for_s` seconds."""

    def __init__(self, reply, every, for_s):
        self.reply, self.every, self.for_s = reply, every, for_s
        self.lookups, self.connects = [], []
        self.stop = threading.Event()
        self.server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(8)
        self.server.settimeout(0.05)
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while not self.stop.is_set():
            try:
                conn, _ = self.server.accept()
            except OSError:
                continue
            threading.Thread(target=self._trickle, args=(conn,), daemon=True).start()

    def _trickle(self, conn):
        with conn:
            conn.settimeout(1)
            try:
                conn.recv(65536)
            except OSError:
                return
            ends = time.monotonic() + self.for_s
            for byte in self.reply:
                if self.stop.is_set() or time.monotonic() > ends:
                    return
                try:
                    conn.sendall(bytes([byte]))
                except OSError:
                    return
                self.stop.wait(self.every)

    def getaddrinfo(self, host, port, *args, **kwargs):
        self.lookups.append((host, port))
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.0.2.10", port))]

    def create_connection(self, address, timeout=None, *args, **kwargs):
        self.connects.append(address)
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if isinstance(timeout, (int, float)):
            s.settimeout(timeout)
        s.connect(self.server.getsockname())
        return s

    def close(self):
        self.stop.set()
        self.server.close()


@pytest.fixture
def upstream(monkeypatch):
    made = []

    def make(reply=TRICKLE_REPLY, every=0.02, for_s=5.0):
        up = Upstream(reply, every, for_s)
        made.append(up)
        monkeypatch.setattr(socket, "getaddrinfo", up.getaddrinfo)
        monkeypatch.setattr(socket, "create_connection", up.create_connection)
        monkeypatch.setattr(la._SSL, "wrap_socket", lambda sock, server_hostname=None, **kw: sock)
        monkeypatch.setattr(la, "_soql", REAL_SOQL)
        monkeypatch.delenv("SODA_APP_TOKEN", raising=False)
        return up

    yield make
    for up in made:
        up.close()


def slots_free_at(deadline):
    """The perf_counter time at which every LA slot could be taken, or inf if not by deadline."""
    while time.perf_counter() < deadline:
        taken = [s for s in range(la.LIVE_SLOTS) if la._live_slots.acquire(blocking=False)]
        for _ in taken:
            la._live_slots.release()
        if len(taken) == la.LIVE_SLOTS:
            return time.perf_counter()
        time.sleep(0.01)
    return math.inf


def test_a_trickling_city_api_is_cut_off_at_the_budget(upstream):
    up = upstream()
    t0 = time.perf_counter()
    with pytest.raises(TimeoutError):
        la._soql("2cy6-i7zn", {"$limit": 1}, 0.4)
    waited = time.perf_counter() - t0
    assert waited < 2, f"a 1-byte trickle held one SODA call for {waited:.2f}s"
    assert up.lookups == [("data.lacity.org", 443)] and up.connects == [("192.0.2.10", 443)]


def test_a_trickling_city_api_frees_its_slot_within_the_budget(monkeypatch, upstream):
    upstream()
    monkeypatch.setattr(la, "TIMEOUT_LIVE_S", 0.4)
    monkeypatch.setattr(la, "LIVE_JOIN_S", 0.6)
    t0 = time.perf_counter()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    freed = slots_free_at(t0 + 6)
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert freed - t0 < 2, f"a trickle held an LA slot for {freed - t0:.2f}s"


@pytest.fixture
def hung_dns(monkeypatch):
    """getaddrinfo hangs until the test ends. create_connection resolves first, as the real one does."""
    gate = threading.Event()
    lookups = []

    def getaddrinfo(host, port, *args, **kwargs):
        lookups.append(host)
        gate.wait(5)
        raise socket.gaierror("hung lookup released")

    def create_connection(address, *args, **kwargs):
        socket.getaddrinfo(*address)
        raise OSError("no route")

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    monkeypatch.setattr(socket, "create_connection", create_connection)
    monkeypatch.setattr(la, "_soql", REAL_SOQL)
    monkeypatch.delenv("SODA_APP_TOKEN", raising=False)
    yield lookups
    gate.set()


def test_a_hung_dns_lookup_frees_its_slot_within_the_budget(monkeypatch, hung_dns):
    monkeypatch.setattr(la, "TIMEOUT_LIVE_S", 0.4)
    monkeypatch.setattr(la, "LIVE_JOIN_S", 0.6)
    t0 = time.perf_counter()
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    freed = slots_free_at(t0 + 6)
    assert hung_dns == ["data.lacity.org"]
    assert body["nearby_checked"] is False
    assert freed - t0 < 2, f"a hung DNS lookup held an LA slot for {freed - t0:.2f}s"


def test_hung_dns_lookups_are_capped_and_then_fail_at_once(hung_dns):
    for _ in range(la.DNS_SLOTS):
        with pytest.raises(TimeoutError):
            la._soql("2cy6-i7zn", {"$limit": 1}, 0.1)
    t0 = time.perf_counter()
    with pytest.raises(TimeoutError, match="in flight"):
        la._soql("2cy6-i7zn", {"$limit": 1}, 4)
    assert time.perf_counter() - t0 < 2, "a lookup that found every DNS slot held waited for one"
    assert len(hung_dns) == la.DNS_SLOTS


def test_a_redirect_keeps_the_first_requests_deadline():
    handler = la._SameHostRedirect()
    req = urllib.request.Request("https://data.lacity.org/resource/2cy6-i7zn.json?%24limit=1")
    req.deadline = 1234.5
    same = handler.redirect_request(req, None, 302, "Found", {}, "/resource/2cy6-i7zn.json?%24limit=2")
    assert same is not None and same.deadline == 1234.5


def test_a_request_without_a_deadline_never_opens_a_socket(no_network):
    req = urllib.request.Request("https://data.lacity.org/resource/2cy6-i7zn.json?%24limit=1")
    with pytest.raises(ValueError, match="deadline"):
        la._urlopen(req, 4)
    assert no_network == []


def test_2028_never_reuses_the_2027_dataset(monkeypatch, caplog):
    with_next(monkeypatch)
    at(monkeypatch, "2028-01-05T12:00:00")
    write_cache({la.META_KEY: {"computed": "2028-01-05T11:55:00", "newest": "2028-01-05T11:00:00", "dataset": NEXT}})
    calls = []
    rows = {NEXT: [case("SYN-2028", "2028-01-04T10:00:00.000")], "2cy6-i7zn": []}
    monkeypatch.setattr(la, "_soql", by_dataset(calls, rows))
    with caplog.at_level(logging.WARNING, logger="snap311"):
        body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and body["nearby_open"] == [] and open_checks(calls) == []
    messages = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert any("2028" in m and NEXT in m and "2cy6-i7zn" in m and "null" not in m for m in messages), messages


def test_in_2028_the_body_is_dated_by_the_newest_dataset_the_pack_has(monkeypatch, spawned):
    with_next(monkeypatch)
    at(monkeypatch, "2028-01-05T12:00:00")
    write_cache({la.META_KEY: {"computed": "2028-01-05T11:55:00", "newest": "2026-12-31T23:00:00",
                               "dataset": "2cy6-i7zn"}})
    calls = []
    monkeypatch.setattr(la, "_soql", by_dataset(calls, {NEXT: [], "2cy6-i7zn": []}, newest="2027-12-31T23:59:00.000"))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["data_as_of"] == "2028-01-05T12:00:00"
    for run in list(spawned):
        run()
    assert [c[0] for c in calls if "max(" in c[1]["$select"]] == [NEXT]
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["data_as_of"] == "2027-12-31T23:59:00" and body["nearby_checked"] is False


def test_the_la_example_shows_the_fix_time_scope_la_serves_in_2026(monkeypatch):
    monkeypatch.setattr(la, "_soql", fake([]))
    example = json.loads((EXAMPLES / "context.response.la.json").read_text(encoding="utf-8"))
    assert example["fix_time"]["scope"] == la.compute_fix_time("graffiti")["scope"]


def run_soql(budget, limit=4.0):
    """The real la._soql in a thread: (seconds it took, or None if it still ran after limit; what it raised)."""
    out = {}

    def run():
        t0 = time.monotonic()
        try:
            la._soql("2cy6-i7zn", {"$limit": 1}, budget)
        except BaseException as e:
            out["error"] = e
        out["took"] = time.monotonic() - t0

    t = threading.Thread(target=run, daemon=True)
    t.start()
    t.join(limit)
    return out.get("took"), out.get("error")


@pytest.fixture
def loopback_city(monkeypatch):
    """Points the real _soql at 127.0.0.1:port, through an opener built as la builds it but with no proxy."""
    def point(port):
        monkeypatch.setattr(la, "_soql", REAL_SOQL)
        monkeypatch.setattr(la, "HOST", f"https://127.0.0.1:{port}/resource")
        monkeypatch.setattr(la, "_OPENER", urllib.request.build_opener(
            urllib.request.ProxyHandler({}), la._DeadlineHTTPSHandler(context=la._SSL), la._SameHostRedirect()))
        monkeypatch.delenv("SODA_APP_TOKEN", raising=False)
    return point


class Silent:
    """A loopback server that accepts every connection and never sends a byte until close()."""

    def __init__(self):
        self.stop = threading.Event()
        self.conns = []
        self.srv = socket.create_server(("127.0.0.1", 0))
        self.srv.settimeout(0.05)
        self.port = self.srv.getsockname()[1]
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while not self.stop.is_set():
            try:
                conn, _ = self.srv.accept()
            except OSError:
                continue
            self.conns.append(conn)

    def close(self):
        self.stop.set()
        self.srv.close()
        for conn in self.conns:
            conn.close()


def test_a_tls_handshake_that_never_answers_ends_at_the_budget(loopback_city):
    server = Silent()
    try:
        loopback_city(server.port)
        took, error = run_soql(0.5)
        accepted = len(server.conns)
    finally:
        server.close()
    assert took is not None and took < 2, f"a silent TLS peer held the lookup for {took}s"
    assert isinstance(error, TimeoutError) and accepted == 1


@pytest.fixture
def full_backlog():
    """The port of a loopback listener whose accept queue is full, so a new connect waits out its timeout."""
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(("127.0.0.1", 0))
    srv.listen(1)
    held = []
    try:
        for _ in range(16):
            c = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            c.settimeout(0.2)
            try:
                c.connect(srv.getsockname())
            except TimeoutError:
                c.close()
                break
            held.append(c)
        else:
            pytest.fail("could not fill a loopback accept queue, so a connect cannot be made to wait")
        yield srv.getsockname()[1]
    finally:
        for c in held:
            c.close()
        srv.close()


def test_a_connect_that_never_completes_ends_at_the_budget(loopback_city, full_backlog):
    loopback_city(full_backlog)
    took, error = run_soql(0.5)
    assert took is not None and took < 2, f"a connect that never completed held the lookup for {took}s"
    assert isinstance(error, TimeoutError)


@pytest.fixture(scope="module")
def city_cert(tmp_path_factory):
    """A throwaway self-signed certificate for the city's host name, trusted only by the client context these tests
    build. The openssl binary makes it, once per module: the one process these tests start, and the only step
    allowed to start one."""
    if shutil.which("openssl") is None:
        pytest.skip("needs the openssl binary to make a self-signed certificate")
    d = tmp_path_factory.mktemp("la-tls")
    cert, key = d / "c.pem", d / "k.pem"
    with subprocesses_allowed(["openssl"]):
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out",
                        str(cert), "-days", "2", "-subj", "/CN=data.lacity.org", "-addext",
                        "subjectAltName=DNS:data.lacity.org"], check=True, capture_output=True, timeout=60)
    return cert, key


def test_the_cert_fixture_allows_only_its_openssl_run(city_cert, no_network):
    assert city_cert[0].exists()
    start = len(no_network)
    with pytest.raises(OSError, match="start a process"):
        subprocess.run([sys.executable, "-c", "pass"])
    del no_network[start:]


def read_head(conn):
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = conn.recv(4096)
        if not chunk:
            break
        buf += chunk
    return buf


class ConnectProxy:
    """A loopback HTTPS proxy. It records the CONNECT request and answers 200 (or never, with answer=False), then
    plays the city's server over TLS with the test certificate, recording the SNI and the request it gets."""

    def __init__(self, cert, key, answer=True, drip_every=None):
        self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.ctx.load_cert_chain(cert, key)
        self.ctx.sni_callback = self._on_sni
        self.answer = answer
        self.drip_every = drip_every
        self.connect_request = b""
        self.sni = None
        self.request = b""
        self.stop = threading.Event()
        self.threads = []
        self.srv = socket.create_server(("127.0.0.1", 0))
        self.srv.settimeout(0.05)
        self.port = self.srv.getsockname()[1]
        threading.Thread(target=self._accept, daemon=True).start()

    def _on_sni(self, ssl_sock, name, ctx):
        self.sni = name

    def _accept(self):
        while not self.stop.is_set():
            try:
                conn, _ = self.srv.accept()
            except OSError:
                continue
            t = threading.Thread(target=self._handle, args=(conn,), daemon=True)
            self.threads.append(t)
            t.start()

    def _handle(self, conn):
        try:
            conn.settimeout(5)
            self.connect_request = read_head(conn)
            if not self.answer:
                self.stop.wait(30)
                return
            reply = b"HTTP/1.1 200 Connection established\r\n\r\n"
            if self.drip_every is None:
                conn.sendall(reply)
            else:
                for byte in reply:
                    if self.stop.wait(self.drip_every):
                        return
                    conn.sendall(bytes([byte]))
            conn = self.ctx.wrap_socket(conn, server_side=True)
            self.request = read_head(conn)
            conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n[]")
        except (OSError, ssl.SSLError):
            pass
        finally:
            conn.close()

    def close(self):
        self.stop.set()
        self.srv.close()
        for t in self.threads:
            t.join(5)


@pytest.fixture
def via_proxy(monkeypatch, city_cert):
    """la's opener, built as la builds it, after https_proxy names a ConnectProxy; the client trusts the test cert."""
    made = []

    def make(answer=True, drip_every=None):
        proxy = ConnectProxy(*city_cert, answer=answer, drip_every=drip_every)
        made.append(proxy)
        for name in ("https_proxy", "HTTPS_PROXY"):
            monkeypatch.setenv(name, f"http://127.0.0.1:{proxy.port}")
        for name in ("no_proxy", "NO_PROXY"):
            monkeypatch.setenv(name, "")
        client = ssl.create_default_context(cafile=str(city_cert[0]))
        monkeypatch.setattr(la, "_soql", REAL_SOQL)
        monkeypatch.setattr(la, "_OPENER", urllib.request.build_opener(
            la._DeadlineHTTPSHandler(context=client), la._SameHostRedirect()))
        monkeypatch.delenv("SODA_APP_TOKEN", raising=False)
        return proxy

    yield make
    for proxy in made:
        proxy.close()


def test_an_https_proxy_gets_a_connect_tunnel_and_tls_names_the_city(via_proxy):
    proxy = via_proxy()
    assert la._soql("2cy6-i7zn", {"$limit": 1}, 3) == []
    assert proxy.connect_request.startswith(b"CONNECT data.lacity.org:443 HTTP/1.1\r\n"), proxy.connect_request[:40]
    assert proxy.sni == "data.lacity.org"
    assert proxy.request.startswith(b"GET /resource/2cy6-i7zn.json?%24limit=1 HTTP/1.1\r\n")
    assert b"\r\nHost: data.lacity.org\r\n" in proxy.request


def test_a_proxy_that_never_answers_the_connect_ends_at_the_budget(via_proxy):
    proxy = via_proxy(answer=False)
    t0 = time.monotonic()
    with pytest.raises(TimeoutError):
        la._soql("2cy6-i7zn", {"$limit": 1}, 0.5)
    assert time.monotonic() - t0 < 2
    assert proxy.connect_request.startswith(b"CONNECT data.lacity.org:443 "), proxy.connect_request[:40]


def test_a_proxy_that_drips_its_connect_reply_ends_at_the_budget(via_proxy):
    proxy = via_proxy(drip_every=0.1)
    t0 = time.monotonic()
    with pytest.raises(TimeoutError):
        la._soql("2cy6-i7zn", {"$limit": 1}, 0.5)
    took = time.monotonic() - t0
    assert took < 2, f"a proxy dripping its CONNECT reply held the lookup for {took:.2f}s"
    assert proxy.connect_request.startswith(b"CONNECT data.lacity.org:443 "), proxy.connect_request[:40]


LAST_NEWEST = "2026-12-31T12:59:54"
DECEMBER = [case("SYN-DEC-NEW", "2026-12-30T10:00:00.000"), case("SYN-DEC-OLD", "2026-12-12T10:00:00.000")]


def last_year(monkeypatch, now, rows, newest=LAST_NEWEST, dataset="2cy6-i7zn"):
    """The context body at `now` with last year's newest record cached and `rows` as every dataset's open cases."""
    calls = []
    at(monkeypatch, now)
    write_cache({la.META_KEY: {"computed": now, "newest": newest, "dataset": dataset}})
    monkeypatch.setattr(la, "_soql", by_dataset(calls, {"2cy6-i7zn": rows, NEXT: rows}))
    return la.ADAPTER.context("graffiti", LAT, LNG), open_checks(calls)


@pytest.mark.parametrize("now, match, asked, checked", [
    ("2026-12-31T23:59:00", True, 1, True), ("2026-12-31T23:59:00", False, 1, True),
    ("2027-01-01T00:01:00", True, 1, True), ("2027-01-01T00:01:00", False, 1, False),
    ("2027-01-13T09:00:00", True, 1, True), ("2027-01-13T09:00:00", False, 1, False),
    ("2027-01-30T23:59:59", True, 1, True), ("2027-01-30T23:59:59", False, 1, False),
    ("2027-01-31T00:00:00", True, 0, False), ("2027-01-31T00:00:00", False, 0, False),
    ("2027-07-01T09:00:00", True, 0, False), ("2028-01-05T09:00:00", True, 0, False),
])
def test_without_this_years_dataset_a_match_in_last_years_is_shown_and_none_is_never_said(monkeypatch, now, match,
                                                                                         asked, checked):
    body, datasets = last_year(monkeypatch, now, DECEMBER if match else [])
    assert datasets == ["2cy6-i7zn"] * asked
    assert body["nearby_checked"] is checked
    ids = [i["service_request_id"] for i in body["nearby_open"]]
    assert ids == (["SYN-DEC-NEW", "SYN-DEC-OLD"] if match and checked else [])
    assert body["data_as_of"] == LAST_NEWEST
    assert body["nearby_open"] or not checked or now < "2027"


def test_a_match_from_last_year_keeps_its_date_and_its_age(monkeypatch):
    body, _ = last_year(monkeypatch, "2027-01-05T10:00:00", DECEMBER)
    assert [(i["requested_at"], i["days_open"]) for i in body["nearby_open"]] == [
        ("2026-12-30T10:00:00", 6.0), ("2026-12-12T10:00:00", 24.0)]


@pytest.mark.parametrize("newest, alive", [
    ("2026-12-30T23:59:59", False), ("2026-12-31T00:00:00", True), ("2026-12-31T23:59:59", True),
    ("2026-11-20T09:00:00", False),
])
def test_last_years_dataset_counts_only_when_its_newest_record_is_from_december_31(monkeypatch, caplog, newest, alive):
    with caplog.at_level(logging.WARNING, logger="snap311"):
        body, datasets = last_year(monkeypatch, "2027-01-05T09:00:00", DECEMBER, newest=newest)
    assert body["nearby_checked"] is alive and bool(datasets) is alive
    assert any(newest in r.getMessage() for r in caplog.records) is not alive


def test_the_missing_dataset_is_logged_once_a_year_and_after_the_window_no_check_starts(monkeypatch, caplog):
    newest = la.datetime.fromisoformat(LAST_NEWEST)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        for now, may_check in [("2027-01-01T00:01:00", True), ("2027-01-30T23:59:59", True),
                               ("2027-01-31T00:00:00", False), ("2027-07-01T09:00:00", False)]:
            at(monkeypatch, now)
            assert la._live_data_ok(None, newest) is may_check, now
    messages = [r.getMessage() for r in caplog.records]
    assert len(messages) == 1 and "for 2027" in messages[0], messages


def test_last_years_dataset_is_not_asked_before_its_newest_record_is_known(monkeypatch):
    calls = []
    at(monkeypatch, "2027-01-05T09:00:00")
    write_cache({})
    monkeypatch.setattr(la, "_soql", by_dataset(calls, {"2cy6-i7zn": DECEMBER}))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is False and calls == []


def refreshed(monkeypatch, spawned, now, created, open_rows=DECEMBER):
    """The body at `now` once the newest record was looked up in a last year's dataset whose records are dated
    `created`, and the open checks that were sent for it."""
    calls = []
    at(monkeypatch, now)
    la.CACHE_PATH.unlink(missing_ok=True)
    by_date = newest_of(calls, created)

    def soql(dataset, params, timeout):
        rows = by_date(dataset, params, timeout)
        return open_rows if "$group" not in params and "max(" not in params["$select"] else rows

    monkeypatch.setattr(la, "_soql", soql)
    la.ADAPTER.context("graffiti", LAT, LNG)
    for run in list(spawned):
        run()
    spawned.clear()
    calls.clear()
    return la.ADAPTER.context("graffiti", LAT, LNG), open_checks(calls)


@pytest.mark.parametrize("late", [["2027-01-03T00:00:00"], ["2027-01-01T00:00:00"],
                                  ["2027-01-01T00:00:01", "2027-01-03T00:00:00", "2027-01-05T08:59:59"]])
def test_records_of_this_year_in_last_years_dataset_never_hide_its_open_cases(monkeypatch, spawned, late):
    body, asked = refreshed(monkeypatch, spawned, "2027-01-05T09:00:00", [LAST_NEWEST, *late])
    assert asked == ["2cy6-i7zn"] and body["nearby_checked"] is True
    assert [i["service_request_id"] for i in body["nearby_open"]] == ["SYN-DEC-NEW", "SYN-DEC-OLD"]
    assert body["data_as_of"] == LAST_NEWEST
    body, asked = refreshed(monkeypatch, spawned, "2027-01-05T09:00:00", [LAST_NEWEST, *late], open_rows=[])
    assert asked == ["2cy6-i7zn"] and body["nearby_checked"] is False and body["data_as_of"] == LAST_NEWEST
    body, asked = refreshed(monkeypatch, spawned, "2027-06-01T09:00:00", [LAST_NEWEST, *late])
    assert asked == [] and body["nearby_checked"] is False and body["data_as_of"] == LAST_NEWEST


def test_records_of_this_year_never_vouch_for_a_last_years_dataset_that_ended_early(monkeypatch, spawned):
    body, asked = refreshed(monkeypatch, spawned, "2027-01-05T09:00:00", ["2026-11-20T09:00:00", "2027-01-05T08:00:00"])
    assert asked == [] and body["nearby_checked"] is False and body["data_as_of"] == "2026-11-20T09:00:00"


def test_a_last_years_dataset_without_a_record_before_january_is_never_asked(monkeypatch, spawned):
    now = "2027-01-05T09:00:00"
    body, asked = refreshed(monkeypatch, spawned, now, ["2027-01-03T00:00:00"])
    assert asked == [] and body["nearby_checked"] is False and body["nearby_open"] == [] and body["data_as_of"] == now


def test_a_cached_record_of_this_year_never_dates_last_years_dataset(monkeypatch):
    body, asked = last_year(monkeypatch, "2027-01-05T09:00:00", DECEMBER, newest="2027-01-03T00:00:00")
    assert asked == [] and body["nearby_checked"] is False
    assert body["data_as_of"] == "2027-01-05T09:00:00" and la.META_KEY in la._inflight


@pytest.mark.parametrize("now, dataset, newest", [
    ("2026-12-31T23:59:59", "2cy6-i7zn", "2026-12-31T23:59:59"), ("2027-01-12T09:00:00", NEXT, "2027-01-12T09:00:00"),
    ("2028-01-05T09:00:00", NEXT, "2027-12-31T23:59:59"), ("2027-01-01T00:00:00", "2cy6-i7zn", "2026-12-31T23:59:59"),
    ("2028-01-05T09:00:00", "2cy6-i7zn", "2028-01-05T09:00:00"),
])
def test_only_last_years_dataset_is_bounded_by_the_end_of_its_year(monkeypatch, now, dataset, newest):
    if dataset == NEXT:
        with_next(monkeypatch)
    at(monkeypatch, now)
    assert la._iso(la._newest_bound(dataset)) == newest


def test_a_failing_last_years_dataset_is_unchecked(monkeypatch):
    body, datasets = last_year(monkeypatch, "2027-01-05T09:00:00", TimeoutError("down"))
    assert datasets == ["2cy6-i7zn"]
    assert body["nearby_checked"] is False and body["nearby_open"] == []


@pytest.mark.parametrize("match", [True, False])
def test_the_2027_id_in_the_pack_brings_the_normal_check_back(monkeypatch, match):
    rows = DECEMBER if match else []
    body, datasets = last_year(monkeypatch, JAN, rows)
    assert datasets == ["2cy6-i7zn"] and body["nearby_checked"] is match
    with_next(monkeypatch)
    body, datasets = last_year(monkeypatch, JAN, rows, newest="2027-01-12T08:40:00", dataset=NEXT)
    assert datasets == [NEXT, "2cy6-i7zn"]
    assert body["nearby_checked"] is True and len(body["nearby_open"]) == len(rows)
    assert body["data_as_of"] == "2027-01-12T08:40:00"
    body, datasets = last_year(monkeypatch, "2027-02-10T09:00:00", rows, newest="2027-02-10T08:40:00", dataset=NEXT)
    assert datasets == [NEXT] and body["nearby_checked"] is True


@pytest.mark.parametrize("match", [True, False])
@pytest.mark.parametrize("now", ["2027-01-01T00:01:00", "2027-01-01T09:00:00"])
def test_a_named_2027_dataset_without_a_case_of_2027_never_says_none(monkeypatch, caplog, now, match):
    """The id is in the pack, but the dataset's newest record is from Dec 31. It is under a day old, so only the year
    keeps the check off."""
    with_next(monkeypatch)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        body, datasets = last_year(monkeypatch, now, DECEMBER if match else [], newest="2026-12-31T23:00:00",
                                   dataset=NEXT)
    assert datasets == [] and body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["data_as_of"] == "2026-12-31T23:00:00"
    assert any(NEXT in r.getMessage() and "2026-12-31T23:00:00" in r.getMessage() for r in caplog.records)


def test_in_january_2028_last_years_dataset_is_the_2027_one(monkeypatch):
    with_next(monkeypatch)
    body, datasets = last_year(monkeypatch, "2028-01-05T09:00:00", [case("SYN-DEC", "2027-12-28T10:00:00.000")],
                               newest="2027-12-31T12:00:00", dataset=NEXT)
    assert datasets == [NEXT] and body["nearby_checked"] is True and body["data_as_of"] == "2027-12-31T12:00:00"


def test_a_newer_pack_dates_and_checks_january_by_its_own_dataset_not_by_its_history(monkeypatch):
    monkeypatch.setattr(la, "_LIVE", {**la._LIVE, "dataset": NEXT, "dataset_year": 2027})
    now = la.datetime.fromisoformat("2028-01-05T09:00:00")
    assert la._LIVE["history_dataset"] == "2cy6-i7zn"
    assert la._meta_dataset(now) == NEXT and la._open_check_datasets(now) == [NEXT]


def test_an_empty_answer_that_lands_after_midnight_is_unchecked(monkeypatch):
    """The year turns while the city answers: the check began on Dec 31 and its empty answer is read on Jan 1."""
    clock = ["2026-12-31T23:59:59"]
    monkeypatch.setattr(la, "_now", lambda: la.datetime.fromisoformat(clock[0]))
    write_cache({la.META_KEY: {"computed": "2026-12-31T23:59:00", "newest": LAST_NEWEST}})
    rows = []

    def soql(dataset, params, timeout):
        clock[0] = "2027-01-01T00:00:01"
        return rows

    monkeypatch.setattr(la, "_soql", soql)
    assert la.ADAPTER.context("graffiti", LAT, LNG)["nearby_checked"] is False
    clock[0] = "2026-12-31T23:59:59"
    rows.append(DECEMBER[0])
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    assert body["nearby_checked"] is True and len(body["nearby_open"]) == 1


@pytest.mark.parametrize("utc, asked_since, empty_is_checked", [
    ("2027-01-01T07:59:00+00:00", "2026-12-01T23:59:00", True),
    ("2027-01-01T08:01:00+00:00", "2026-12-02T00:01:00", False),
    ("2027-01-31T07:59:00+00:00", "2026-12-31T23:59:00", False),
    ("2027-01-31T08:01:00+00:00", None, False),
])
def test_the_year_turns_at_midnight_in_los_angeles_not_in_utc(monkeypatch, utc, asked_since, empty_is_checked):
    instant = la.datetime.fromisoformat(utc)

    class Clock(la.datetime):
        @classmethod
        def now(cls, tz=None):
            assert tz is not None
            return instant.astimezone(tz)

    monkeypatch.setattr(la, "_now", REAL_NOW)
    monkeypatch.setattr(la, "datetime", Clock)
    write_cache({la.META_KEY: {"computed": LAST_NEWEST, "newest": LAST_NEWEST}})
    calls = []
    monkeypatch.setattr(la, "_soql", by_dataset(calls, {"2cy6-i7zn": []}))
    body = la.ADAPTER.context("graffiti", LAT, LNG)
    since = [re.search(r"createddate >= '([^']+)'", p["$where"]).group(1) for _, p, _ in calls]
    assert since == ([asked_since] if asked_since else [])
    assert body["nearby_checked"] is empty_is_checked and body["nearby_open"] == []


def test_january_sends_the_city_what_december_sends_it(monkeypatch, real_soql, spawned):
    """Every request of one check and its refreshes, on Dec 31 and in January: the same address, headers, fields and
    values. Only the times in them follow the clock."""
    seen, replies = real_soql

    def sent(now):
        at(monkeypatch, now)
        write_cache({la.META_KEY: {"computed": LAST_NEWEST, "newest": LAST_NEWEST}})
        seen.clear()
        spawned.clear()
        la._inflight.clear()
        replies[:] = [b"[]"] * 3
        la.ADAPTER.context("graffiti", LAT, LNG)
        for run in list(spawned):
            run()
        requests = [r for r, _ in (s for s in seen if isinstance(s, tuple))]
        return [(r.get_method(), r.data, r.header_items(),
                 re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", "<time>", urllib.parse.unquote_plus(r.full_url)))
                for r in requests]

    december = sent("2026-12-31T23:59:00")
    assert len(december) == 3 and all(url.startswith("https://data.lacity.org/resource/2cy6-i7zn.json?")
                                      for *_, url in december)
    for now in ("2027-01-01T00:01:00", "2027-01-13T09:00:00", "2027-01-30T23:59:59"):
        assert sent(now) == december
    assert len(sent("2027-01-31T00:00:00")) == 2


def test_january_keeps_the_limit_on_checks_in_flight(monkeypatch):
    hung = Hung()
    at(monkeypatch, "2027-01-05T09:00:00")
    write_cache({la.META_KEY: {"computed": "2027-01-05T08:50:00", "newest": LAST_NEWEST}})
    monkeypatch.setattr(la, "_soql", hung)
    monkeypatch.setattr(la, "LIVE_JOIN_S", 0.1)
    try:
        bodies = [la.ADAPTER.context("graffiti", LAT, LNG) for _ in range(la.LIVE_SLOTS + 2)]
    finally:
        hung.release()
    assert len(hung.entered) == la.LIVE_SLOTS == 3
    assert all(b["nearby_checked"] is False and b["nearby_open"] == [] for b in bodies)


@pytest.mark.parametrize("match", [True, False])
def test_in_january_only_los_angeles_answers_from_last_years_records(la_dispatch, monkeypatch, match):
    """Los Angeles, San Diego and places without city data (Long Beach, Los Angeles County), through /context."""
    from fastapi.testclient import TestClient

    from serve import app as appmod
    from serve.tests.test_contracts import validate

    at(monkeypatch, "2027-01-05T09:00:00")
    write_cache({la.META_KEY: {"computed": "2027-01-05T08:50:00", "newest": LAST_NEWEST}})
    calls = []
    q = point("la")
    shift = {"geolocation__latitude__s": f"{q['lat'] + 0.0001:.6f}", "geolocation__longitude__s": f"{q['lng']:.6f}"}
    monkeypatch.setattr(la, "_soql", by_dataset(calls, {"2cy6-i7zn": [{**DECEMBER[0], **shift}] if match else []}))
    client = TestClient(appmod.app)
    bodies = {name: client.get("/context", params=point(name)).json()
              for name in ("la", "sd_first_part", "la_enclave", "la_unincorporated")}
    for body in bodies.values():
        validate(body, "context.response.schema.json")
    assert open_checks(calls) == ["2cy6-i7zn"]
    ours = bodies.pop("la")
    assert ours["nearby_checked"] is match and len(ours["nearby_open"]) == match
    assert ours["data_as_of"] == LAST_NEWEST
    assert [b["jurisdiction"]["id"] for b in bodies.values()] == ["sd", "ca_generic", "ca_generic"]
    for body in bodies.values():
        assert body["nearby_open"] == [] and body["nearby_checked"] is False and body["data_as_of"] != LAST_NEWEST
