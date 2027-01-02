import csv
import http.client
import io
import json
import logging
import math
import os
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import types
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from serve.cities import sd
from serve.tests.netguard import subprocesses_allowed
from serve.tests.netguard import guarded_child

pytestmark = pytest.mark.filterwarnings("error::pytest.PytestUnhandledThreadExceptionWarning")

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = Path(__file__).parent / "fixtures" / "sd" / "open_requests.csv"
NOW = datetime(2026, 12, 17, 12, 0, 0)
POINT = (32.7157, -117.1611)
LAST_MODIFIED = "Thu, 17 Dec 2026 10:00:00 GMT"
GOOD = FIXTURE.read_bytes()
HEADER = GOOD.splitlines(keepends=True)[0]
NEWER = GOOD + b"4100013,Pothole,,Street,New,2026-12-16 09:30:00,,32.715750,-117.161100,100 Synthetic St\n"
NEWER_IDS = ["4100013", "4100002", "4100001"]


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW)


REAL_OPEN = sd._open


@pytest.fixture
def real_open(monkeypatch):
    monkeypatch.setattr(sd, "_open", REAL_OPEN)


@pytest.fixture(autouse=True)
def sd_offline(monkeypatch):
    def refuse(*a, **k):
        raise AssertionError("an SD test reached the network")

    monkeypatch.setattr(sd, "_open", refuse)


class Clock:
    def __init__(self):
        self.t = 1000.0
        self.slept = 0.0
        self.base = time.time()

    def __call__(self):
        return self.t

    def wall(self):
        return self.base + self.t - 1000.0 + self.slept


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(sd, "_monotonic", c)
    monkeypatch.setattr(sd, "_wall", c.wall)
    return c


def kept(body):
    """body as the cached copy has it: its rows with the columns that are used."""
    rows = list(csv.reader(io.StringIO(body.decode())))
    used = ("service_request_id", "service_name", "service_name_detail", "status", "date_requested", "lat", "lng")
    at = [i for i, name in enumerate(rows[0]) if name in used]
    return "".join(",".join(row[i] for i in at) + "\n" for row in rows).encode()


def fake_download(calls=None, status=200, body=GOOD, etag='"abc"'):
    def _dl(url, dest, etag_in, last_modified):
        if calls is not None:
            calls.append((url, etag_in, last_modified))
        if status == 304:
            return None
        dest.write(body)
        return {"etag": etag, "last_modified": LAST_MODIFIED}

    return _dl


def join_refresh(a):
    t = a._refresher
    if t is not None:
        t.join(5)
        assert not t.is_alive()


@pytest.fixture
def adapter(tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    return a


def ids(a):
    return [i["service_request_id"] for i in a.context("pavement_defect", *POINT)["nearby_open"]]


def test_identity():
    a = sd.SDAdapter()
    assert a.id == "sd"
    assert a.source_name == "Get It Done open data"


def test_cold_context_is_unchecked(tmp_path):
    a = sd.SDAdapter(cache_dir=tmp_path)
    body = a.context("pavement_defect", *POINT)
    assert body["nearby_checked"] is False
    assert body["nearby_open"] == []
    assert body["address"] is None
    assert body["fix_time"]["median_days"] == 3.48


def test_failed_download_without_cache_stays_unchecked(tmp_path, monkeypatch):
    def boom(*a):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False


def test_failed_download_uses_existing_cache(tmp_path, monkeypatch):
    shutil.copy(FIXTURE, tmp_path / sd.CSV_NAME)

    def boom(*a):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError, match="cached file"):
        a.warm()
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is True


def test_nearby_within_radius_and_window(adapter):
    body = adapter.context("pavement_defect", *POINT)
    assert body["nearby_checked"] is True
    assert [i["requested_at"] for i in body["nearby_open"]] == ["2026-12-15T09:30:00", "2026-12-10T08:00:00"]
    first = body["nearby_open"][0]
    assert 20 < first["distance_m"] < 25
    assert first["days_open"] == pytest.approx(2.1, abs=0.01)
    assert first["status"] == "Open"
    assert set(first) == {"service_request_id", "distance_m", "requested_at", "days_open", "status", "address"}


def test_excludes_far_old_referred_and_other_labels(adapter):
    body = adapter.context("pavement_defect", *POINT)
    assert all(i["distance_m"] <= 75 for i in body["nearby_open"])
    assert len(body["nearby_open"]) == 2
    graffiti = adapter.context("graffiti", *POINT)
    assert len(graffiti["nearby_open"]) == 1


def test_detail_and_prefix_matching(adapter):
    assert len(adapter.context("traffic_sign", *POINT)["nearby_open"]) == 1
    assert len(adapter.context("parked_on_sidewalk", *POINT)["nearby_open"]) == 1
    assert len(adapter.context("blocking_driveway", *POINT)["nearby_open"]) == 1


def test_no_hits_far_away(adapter):
    body = adapter.context("pavement_defect", 32.8, -117.2)
    assert body["nearby_checked"] is True
    assert body["nearby_open"] == []


def test_max_five(tmp_path, monkeypatch):
    rows = [f"{4200000 + i},Pothole,,Street,New,2026-12-{10 + i:02d} 08:00:00,,32.7157,-117.1611,a\n" for i in range(7)]
    monkeypatch.setattr(sd, "_download", fake_download(body=HEADER + "".join(rows).encode()))
    a = sd.SDAdapter(cache_dir=tmp_path / "c")
    a.warm()
    items = a.context("pavement_defect", *POINT)["nearby_open"]
    assert len(items) == 5
    assert items[0]["requested_at"] > items[-1]["requested_at"]


def test_data_as_of_from_last_modified(adapter):
    assert adapter.context("pavement_defect", *POINT)["data_as_of"] == "2026-12-17T02:00:00"


def test_conditional_get_headers(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    assert calls[0][1:] == (None, None)
    monkeypatch.setattr(sd, "_download", fake_download(calls, status=304))
    b = sd.SDAdapter(cache_dir=tmp_path)
    b.warm()
    assert calls[1] == (sd.FILE_URL, '"abc"', LAST_MODIFIED)
    assert b.context("pavement_defect", *POINT)["nearby_checked"] is True


def test_not_modified_keeps_index(adapter, monkeypatch):
    monkeypatch.setattr(sd, "_download", fake_download(status=304))
    adapter.warm()
    assert adapter.context("pavement_defect", *POINT)["nearby_checked"] is True


def test_index_holds_only_five_fields(adapter):
    for entries in adapter._index.values():
        for entry in entries:
            assert len(entry) == 5
            assert isinstance(entry[0], str) and isinstance(entry[3], datetime) and isinstance(entry[4], str)


def test_unmapped_label_is_unchecked(adapter):
    body = adapter.context("sewer_flooding", *POINT)
    assert body["nearby_checked"] is False
    assert body["fix_time"] is None
    assert body["nearby_open"] == []


def test_never_raises(adapter):
    body = adapter.context("pavement_defect", "x", None)
    assert body["nearby_checked"] is False


def test_response_matches_contract(adapter):
    jsonschema = pytest.importorskip("jsonschema")
    schema = json.loads((ROOT / "contracts" / "context.response.schema.json").read_text())
    jsonschema.validate(adapter.context("pavement_defect", *POINT), schema)


def test_fix_times_file_has_aggregates_only():
    data = json.loads(sd.FIX_TIMES_PATH.read_text())
    assert data["pavement_defect"] == {"median_days": 3.48, "p75_days": 9.54, "n": 13026,
                                       "scope": "citywide, closed cases requested in the 12 months to December 2026"}
    for entry in data.values():
        assert set(entry) == {"median_days", "p75_days", "n", "scope"}
    for label in ("blocked_sidewalk", "illegal_posting", "sewer_flooding", "sewer_vent_cover"):
        assert label not in data


def test_fix_time_script_matches_committed_file():
    import importlib.util

    path = ROOT / "scripts" / "gen_sd_fix_times.py"
    spec = importlib.util.spec_from_file_location("gen_sd_fix_times", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    evidence = json.loads(mod.SRC.read_text())
    assert mod.build(evidence) == json.loads(sd.FIX_TIMES_PATH.read_text())


def test_items_carry_public_id_and_no_address(adapter):
    items = adapter.context("pavement_defect", *POINT)["nearby_open"]
    assert [i["service_request_id"] for i in items] == ["4100002", "4100001"]
    assert all(i["address"] is None for i in items)


@pytest.mark.parametrize("bad_id", ["ABC123", "", "1" * 33, "12 34", "S1", "<b>1</b>", "-1", "1.0", "１２"])
def test_rows_with_a_malformed_id_are_dropped(bad_id, tmp_path, monkeypatch):
    rows = [f'"{bad_id}",Pothole,,Street,New,2026-12-15 08:00:00,,32.7157,-117.1611,a\n',
            f"{'9' * 32},Pothole,,Street,New,2026-12-14 08:00:00,,32.7157,-117.1611,a\n"]
    monkeypatch.setattr(sd, "_download", fake_download(body=HEADER + "".join(rows).encode()))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    assert ids(a) == ["9" * 32]


def test_stale_file_is_unchecked(tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    monkeypatch.setattr(sd, "_pacific_now", lambda: datetime(2026, 12, 21, 12, 0, 0))
    body = a.context("pavement_defect", *POINT)
    assert body["nearby_checked"] is False
    assert body["nearby_open"] == []
    monkeypatch.setattr(sd, "_pacific_now", lambda: datetime(2026, 12, 19, 12, 0, 0))
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is True


def test_context_rewarms_in_the_background_after_a_day(tmp_path, monkeypatch, clock):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls, etag='"e1"'))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    clock.t += sd.REFRESH_S - 60
    a.context("pavement_defect", *POINT)
    join_refresh(a)
    assert len(calls) == 1

    gate, started, ran_on = threading.Event(), threading.Event(), []

    def slow(url, dest, etag, last_modified):
        ran_on.append((threading.current_thread(), etag))
        started.set()
        gate.wait(5)
        dest.write(NEWER)
        return {"etag": '"e2"', "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", slow)
    clock.t += 120
    t0 = time.perf_counter()
    body = a.context("pavement_defect", *POINT)
    waited = time.perf_counter() - t0
    assert waited < 2, f"a request waited {waited:.2f}s for the refresh it started"
    assert body["nearby_checked"] is True and len(body["nearby_open"]) == 2
    assert started.wait(5)
    for _ in range(5):
        assert len(a.context("pavement_defect", *POINT)["nearby_open"]) == 2
    gate.set()
    join_refresh(a)
    assert len(ran_on) == 1
    assert ran_on[0][0] is not threading.current_thread() and ran_on[0][1] == '"e1"'
    assert ids(a) == NEWER_IDS
    assert json.loads(a.meta_path.read_text())["etag"] == '"e2"'


def test_a_failed_background_refresh_keeps_the_index_and_retries_after_an_hour(tmp_path, monkeypatch, clock):
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    calls = []

    def boom(url, dest, etag, last_modified):
        calls.append(etag)
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    clock.t += sd.REFRESH_S + 1
    a.context("pavement_defect", *POINT)
    join_refresh(a)
    assert len(calls) == 1
    clock.t += sd.RETRY_S - 60
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is True
    join_refresh(a)
    assert len(calls) == 1
    clock.t += 120
    a.context("pavement_defect", *POINT)
    join_refresh(a)
    assert len(calls) == 2


def test_a_never_warmed_adapter_does_not_download_from_context(tmp_path, monkeypatch, clock):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    a = sd.SDAdapter(cache_dir=tmp_path)
    clock.t += 10 * sd.REFRESH_S
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False
    assert a._refresher is None and calls == []


def test_a_failed_startup_warm_is_retried_from_context(tmp_path, monkeypatch, clock):
    def boom(*a):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    monkeypatch.setattr(sd, "_download", fake_download())
    clock.t += sd.RETRY_S + 1
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False
    join_refresh(a)
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is True


class FakeResponse:
    def __init__(self, body, headers=None, status=200, fail_after=None, on_read=None):
        self._io = io.BytesIO(body)
        self.headers = http.client.HTTPMessage()
        for k, v in (headers or {}).items():
            self.headers[k] = v
        self.status = status
        self._reads = 0
        self._fail_after = fail_after
        self._on_read = on_read

    def read(self, n=-1):
        self._reads += 1
        if self._fail_after is not None and self._reads > self._fail_after:
            raise OSError("connection reset")
        if self._on_read:
            self._on_read()
        return self._io.read(n)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def full(body, etag='"e1"'):
    return FakeResponse(body, {"ETag": etag, "Last-Modified": LAST_MODIFIED, "Content-Length": str(len(body))})


def not_modified():
    return urllib.error.HTTPError(sd.FILE_URL, 304, "Not Modified", http.client.HTTPMessage(), None)


def patch_open(monkeypatch, *responses, seen=None):
    queue = list(responses)

    def fake(req, timeout=None):
        if seen is not None:
            seen.append((req, timeout))
        nxt = queue.pop(0)
        if callable(nxt) and not isinstance(nxt, (FakeResponse, BaseException)):
            nxt = nxt(req)
        if isinstance(nxt, BaseException):
            raise nxt
        return nxt

    monkeypatch.setattr(sd, "_open", fake)


def test_download_sends_conditional_headers(tmp_path, monkeypatch):
    seen = []
    patch_open(monkeypatch, full(GOOD), seen=seen)
    dest = io.BytesIO()
    info = sd._download("https://example.invalid/f", dest, '"old"', "Wed, 16 Dec 2026 10:00:00 GMT")
    req, timeout = seen[0]
    assert req.get_header("If-none-match") == '"old"'
    assert req.get_header("If-modified-since") == "Wed, 16 Dec 2026 10:00:00 GMT"
    assert timeout == sd.TIMEOUT_S
    assert info == {"etag": '"e1"', "last_modified": LAST_MODIFIED}
    assert dest.getvalue() == GOOD


def test_download_no_headers_when_unknown(tmp_path, monkeypatch):
    seen = []
    patch_open(monkeypatch, FakeResponse(GOOD), seen=seen)
    sd._download("https://example.invalid/f", io.BytesIO(), None, None)
    assert seen[0][0].get_header("If-none-match") is None
    assert seen[0][0].get_header("If-modified-since") is None


def test_download_304_returns_none_and_writes_nothing(tmp_path, monkeypatch):
    patch_open(monkeypatch, not_modified())
    dest = io.BytesIO()
    assert sd._download("https://example.invalid/f", dest, '"e"', None) is None
    assert list(tmp_path.iterdir()) == []


def test_download_other_http_error_raises(tmp_path, monkeypatch):
    err = urllib.error.HTTPError("https://example.invalid/f", 500, "boom", http.client.HTTPMessage(), None)
    patch_open(monkeypatch, err)
    with pytest.raises(urllib.error.HTTPError):
        sd._download("https://example.invalid/f", io.BytesIO(), None, None)


def test_download_refuses_plain_http(tmp_path, monkeypatch):
    seen = []
    patch_open(monkeypatch, full(GOOD), seen=seen)
    with pytest.raises(ValueError):
        sd._download("http://example.invalid/f", io.BytesIO(), None, None)
    assert seen == []


def test_download_rejects_a_status_other_than_200(tmp_path, monkeypatch):
    patch_open(monkeypatch, FakeResponse(GOOD, {"Content-Length": str(len(GOOD))}, status=206))
    dest = io.BytesIO()
    with pytest.raises(ValueError):
        sd._download("https://example.invalid/f", dest, None, None)
    assert list(tmp_path.iterdir()) == []


def test_download_rejects_a_body_shorter_than_its_content_length(tmp_path, monkeypatch):
    patch_open(monkeypatch, FakeResponse(GOOD[:-40], {"Content-Length": str(len(GOOD))}))
    dest = io.BytesIO()
    with pytest.raises(ValueError, match="short"):
        sd._download("https://example.invalid/f", dest, None, None)
    assert list(tmp_path.iterdir()) == []


def test_download_rejects_a_content_length_over_the_cap(tmp_path, monkeypatch):
    patch_open(monkeypatch, FakeResponse(GOOD, {"Content-Length": str(sd.MAX_BYTES + 1)}))
    dest = io.BytesIO()
    with pytest.raises(ValueError):
        sd._download("https://example.invalid/f", dest, None, None)
    assert list(tmp_path.iterdir()) == []


def test_download_stops_at_the_cap_without_a_content_length(tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "MAX_BYTES", 100)
    monkeypatch.setattr(sd, "CHUNK", 64)
    patch_open(monkeypatch, FakeResponse(GOOD))
    dest = io.BytesIO()
    with pytest.raises(ValueError):
        sd._download("https://example.invalid/f", dest, None, None)
    assert list(tmp_path.iterdir()) == []


def test_the_cap_is_128_mb_and_the_deadline_is_set():
    assert sd.MAX_BYTES == 128 * 1024 * 1024
    assert 0 < sd.DEADLINE_S <= 900


def test_download_has_a_wall_clock_deadline(tmp_path, monkeypatch, clock):
    monkeypatch.setattr(sd, "CHUNK", 64)
    monkeypatch.setattr(sd, "DEADLINE_S", 250)

    def tick():
        clock.t += 100

    patch_open(monkeypatch, FakeResponse(GOOD, on_read=tick))
    dest = io.BytesIO()
    with pytest.raises(TimeoutError):
        sd._download("https://example.invalid/f", dest, None, None)
    assert list(tmp_path.iterdir()) == []


def test_download_deletes_the_part_on_a_read_error(tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "CHUNK", 64)
    patch_open(monkeypatch, FakeResponse(GOOD, fail_after=1))
    dest = io.BytesIO()
    with pytest.raises(OSError):
        sd._download("https://example.invalid/f", dest, None, None)
    assert list(tmp_path.iterdir()) == []


def test_redirects_only_to_the_same_https_host():
    handler = sd._SameHostRedirect()
    req = urllib.request.Request("https://seshat.datasd.org/a/open.csv")
    ok = handler.redirect_request(req, io.BytesIO(), 302, "Found", http.client.HTTPMessage(),
                                  "https://seshat.datasd.org/b/open.csv")
    assert ok.full_url == "https://seshat.datasd.org/b/open.csv"
    for bad in ("http://seshat.datasd.org/b/open.csv", "https://evil.example/open.csv",
                "https://seshat.datasd.org:8443/open.csv", "ftp://seshat.datasd.org/open.csv",
                "https://seshat.datasd.org.evil.example/open.csv"):
        with pytest.raises(urllib.error.HTTPError):
            handler.redirect_request(req, io.BytesIO(), 302, "Found", http.client.HTTPMessage(), bad)


@pytest.mark.parametrize("location,followed", [
    ("/b/open.csv", "https://seshat.datasd.org/b/open.csv"),
    ("open2.csv", "https://seshat.datasd.org/a/open2.csv"),
    ("//seshat.datasd.org/c/open.csv", "https://seshat.datasd.org/c/open.csv"),
    ("//seshat.datasd.org:443/c/open.csv", "https://seshat.datasd.org:443/c/open.csv")])
def test_a_relative_redirect_is_joined_to_the_request_url_and_followed(location, followed):
    req = urllib.request.Request("https://seshat.datasd.org/a/open.csv")
    new = sd._SameHostRedirect().redirect_request(req, None, 302, "Found", http.client.HTTPMessage(), location)
    assert new.full_url == followed


@pytest.mark.parametrize("location", ["//evil.example/open.csv", "//seshat.datasd.org:8443/open.csv",
                                      "//x@seshat.datasd.org/open.csv", "//seshat.datasd.org.evil.example/open.csv"])
def test_a_relative_redirect_off_the_host_is_still_refused(location):
    req = urllib.request.Request("https://seshat.datasd.org/a/open.csv")
    with pytest.raises(urllib.error.HTTPError) as refused:
        sd._SameHostRedirect().redirect_request(req, None, 302, "Found", http.client.HTTPMessage(), location)
    assert refused.value.code == 302


class CityReply(io.BytesIO):
    def __init__(self, status, body, headers=()):
        super().__init__(body)
        self.status = self.code = status
        self.msg = http.client.responses[status]
        self.headers = http.client.HTTPMessage()
        for k, v in headers:
            self.headers[k] = v
        self.read_open = 0

    def info(self):
        return self.headers

    def read(self, n=-1):
        if self.closed:
            return b""
        data = super().read(n)
        self.read_open += len(data)
        return data


class FollowRecorder:
    def __init__(self):
        self.opened = []

    def open(self, req, timeout=None):
        self.opened.append(req.full_url)
        return "followed"


@pytest.mark.parametrize("code", [301, 302, 303, 307, 308])
def test_a_followed_redirect_is_closed_before_urllib_reads_its_body(code):
    handler = sd._SameHostRedirect()
    handler.parent = FollowRecorder()
    req = urllib.request.Request("https://seshat.datasd.org/a/open.csv")
    req.timeout = 5
    reply = CityReply(code, bytes(sd.CHUNK), [("Location", "https://seshat.datasd.org/b/open.csv")])
    assert getattr(handler, f"http_error_{code}")(req, reply, code, reply.msg, reply.headers) == "followed"
    assert handler.parent.opened == ["https://seshat.datasd.org/b/open.csv"]
    assert reply.closed and reply.read_open == 0


def test_a_refused_redirect_body_is_not_read_either():
    handler = sd._SameHostRedirect()
    handler.parent = FollowRecorder()
    req = urllib.request.Request("https://seshat.datasd.org/a/open.csv")
    req.timeout = 5
    reply = CityReply(302, bytes(sd.CHUNK), [("Location", "https://evil.example/open.csv")])
    with pytest.raises(urllib.error.HTTPError):
        handler.http_error_302(req, reply, 302, reply.msg, reply.headers)
    assert handler.parent.opened == [] and reply.read_open == 0


BAD_PORTS = ["https://seshat.datasd.org:99999/b.csv", "https://seshat.datasd.org:abc/b.csv",
             "//seshat.datasd.org:-1/b.csv"]


@pytest.mark.parametrize("location", BAD_PORTS)
def test_a_redirect_with_an_invalid_port_is_refused_and_closed(location):
    req = urllib.request.Request("https://seshat.datasd.org/a/open.csv")
    reply = CityReply(302, bytes(sd.CHUNK))
    with pytest.raises(urllib.error.HTTPError) as refused:
        sd._SameHostRedirect().redirect_request(req, reply, 302, "Found", reply.headers, location)
    assert refused.value.code == 302
    assert reply.closed and reply.read_open == 0


class CountedStream(io.RawIOBase):
    def __init__(self, data):
        self.data = io.BytesIO(data)
        self.taken = 0

    def readable(self):
        return True

    def readinto(self, buffer):
        n = self.data.readinto(buffer)
        self.taken += n
        return n


class WireSocket:
    def __init__(self, wire):
        self.stream = CountedStream(wire)

    def makefile(self, mode):
        return io.BufferedReader(self.stream)


def real_redirect(location):
    head = f"HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: {sd.CHUNK}\r\n\r\n"
    wire = WireSocket(head.encode() + bytes(sd.CHUNK))
    reply = http.client.HTTPResponse(wire)
    reply.begin()
    reply.msg = reply.reason
    return reply, wire.stream


def serve_redirects(monkeypatch, location_for):
    seen, replies = [], []

    class FakeCityHTTPS(urllib.request.HTTPSHandler):
        def https_open(self, req):
            seen.append(req.full_url)
            assert len(seen) <= 20
            replies.append(real_redirect(location_for(len(seen))))
            return replies[-1][0]

    monkeypatch.setattr(sd, "_TrackedHTTPSHandler", lambda context, dog: FakeCityHTTPS(context=context))
    return seen, replies


@pytest.mark.parametrize("location,requests", [
    (lambda n: "https://seshat.datasd.org:99999/b.csv", 1),
    (lambda n: "https://seshat.datasd.org:abc/b.csv", 1),
    (lambda n: "https://evil.example/b.csv", 1),
    (lambda n: "/a/open.csv", 5),
    (lambda n: f"/hop{n}.csv", 11),
], ids=["port-too-big", "port-not-a-number", "other-host", "loop", "too-many"])
def test_a_real_redirect_response_ends_in_a_refusal_with_every_reply_closed(location, requests, tmp_path,
                                                                            monkeypatch, real_open):
    seen, replies = serve_redirects(monkeypatch, location)
    dest = io.BytesIO()
    with pytest.raises(urllib.error.HTTPError) as refused:
        sd._download("https://seshat.datasd.org/a/open.csv", dest, None, None)
    assert refused.value.code == 302
    assert len(seen) == requests
    assert all(reply.isclosed() for reply, _ in replies)
    assert all(stream.taken <= io.DEFAULT_BUFFER_SIZE for _, stream in replies)
    assert list(tmp_path.iterdir()) == []


def test_download_follows_a_same_host_redirect_without_reading_its_body(tmp_path, monkeypatch, real_open):
    redirect = CityReply(302, bytes(sd.CHUNK), [("Location", "/b/open.csv")])
    final = CityReply(200, GOOD, [("ETag", '"e1"'), ("Last-Modified", LAST_MODIFIED),
                                  ("Content-Length", str(len(GOOD)))])
    replies, seen = [redirect, final], []

    class FakeCityHTTPS(urllib.request.HTTPSHandler):
        def https_open(self, req):
            seen.append(req.full_url)
            return replies.pop(0)

    monkeypatch.setattr(sd, "_TrackedHTTPSHandler", lambda context, dog: FakeCityHTTPS(context=context))
    dest = io.BytesIO()
    info = sd._download("https://seshat.datasd.org/a/open.csv", dest, None, None)
    assert seen == ["https://seshat.datasd.org/a/open.csv", "https://seshat.datasd.org/b/open.csv"]
    assert info == {"etag": '"e1"', "last_modified": LAST_MODIFIED}
    assert dest.getvalue() == GOOD
    assert redirect.closed and redirect.read_open == 0


def test_the_opener_verifies_tls_and_uses_the_redirect_guard(monkeypatch):
    import ssl

    ctx = sd._ssl_context()
    assert ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname is True
    monkeypatch.setattr(sd, "_ssl_context", lambda: ctx)
    opener = sd._opener()
    https = [h for h in opener.handlers if isinstance(h, urllib.request.HTTPSHandler)]
    redirects = [h for h in opener.handlers if isinstance(h, urllib.request.HTTPRedirectHandler)]
    assert len(https) == 1 and https[0]._context is ctx
    assert len(redirects) == 1 and isinstance(redirects[0], sd._SameHostRedirect)


def stray_quote_rows():
    rows = []
    for i in range(8):
        address = '"a' if i == 2 else "a"
        rows.append(f"{4300000 + i},Pothole,,Street,New,2026-12-1{i} 08:00:00,,32.7157,-117.1611,{address}\n")
    return HEADER + "".join(rows).encode()


BAD_BODIES = {
    "html": b"<html><body>maintenance</body></html>\n",
    "empty": b"",
    "renamed_column": GOOD.replace(b"date_requested", b"requested_on", 1),
    "header_only": HEADER,
    "cut_mid_row": GOOD[:-30],
    "field_over_the_csv_limit": GOOD + b'4100099,Pothole,,Street,New,2026-12-16 09:30:00,,32.7157,-117.1611,"'
                                + b"x" * 140000 + b'"\n',
    "unbalanced_quote": stray_quote_rows(),
    "misshapen_rows": HEADER + b"".join(f"{4300000 + i},Pothole,New\n".encode() for i in range(8)),
}


@pytest.mark.parametrize("name", sorted(BAD_BODIES))
def test_invalid_download_keeps_old_file_meta_and_index(name, tmp_path, monkeypatch):
    patch_open(monkeypatch, full(GOOD, '"e1"'), full(BAD_BODIES[name], '"new"'))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    before, meta_before = a.csv_path.read_bytes(), a.meta_path.read_bytes()
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.csv_path.read_bytes() == before
    assert a.meta_path.read_bytes() == meta_before
    assert sorted(p.name for p in tmp_path.iterdir() if p.name != sd.LOCK_NAME) == sorted([sd.CSV_NAME, sd.META_NAME])
    assert ids(a) == ["4100002", "4100001"]


def test_a_truncated_download_is_rejected_and_a_later_304_cannot_pin_it(tmp_path, monkeypatch):
    seen = []
    cut = NEWER[:len(GOOD) - len(GOOD.splitlines(keepends=True)[-1])]
    truncated = FakeResponse(cut, {"ETag": '"e2"', "Last-Modified": LAST_MODIFIED, "Content-Length": str(len(NEWER))})

    def server(req):
        return not_modified() if req.get_header("If-none-match") == '"e2"' else full(NEWER, '"e2"')

    patch_open(monkeypatch, full(GOOD, '"e1"'), truncated, server, seen=seen)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    assert json.loads(a.meta_path.read_text())["etag"] == '"e1"'
    assert ids(a) == ["4100002", "4100001"]
    a.warm()
    assert seen[2][0].get_header("If-none-match") == '"e1"'
    assert a.csv_path.read_bytes() == kept(NEWER)
    assert json.loads(a.meta_path.read_text())["etag"] == '"e2"'
    assert ids(a) == NEWER_IDS


def test_a_truncated_first_download_leaves_no_cache(tmp_path, monkeypatch):
    patch_open(monkeypatch, FakeResponse(GOOD[:300], {"ETag": '"e1"', "Content-Length": str(len(GOOD))}))
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert list(tmp_path.iterdir()) == []
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False


@pytest.mark.parametrize("body", [HEADER, GOOD[:-10], b""])
def test_a_corrupt_cached_file_and_its_meta_are_removed(body, tmp_path, monkeypatch):
    (tmp_path / sd.CSV_NAME).write_bytes(body)
    (tmp_path / sd.META_NAME).write_text(json.dumps({"etag": '"bad"', "last_modified": LAST_MODIFIED}))

    def down(url, dest, etag, last_modified):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", down)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert not (tmp_path / sd.CSV_NAME).exists() and not (tmp_path / sd.META_NAME).exists()


def test_a_bad_cached_file_is_dropped_so_a_304_cannot_pin_it(tmp_path, monkeypatch):
    (tmp_path / sd.CSV_NAME).write_bytes(HEADER)
    (tmp_path / sd.META_NAME).write_text(json.dumps({"etag": '"bad"', "last_modified": LAST_MODIFIED}))
    seen = []

    def server(req):
        return not_modified() if req.get_header("If-none-match") == '"bad"' else full(GOOD, '"e1"')

    patch_open(monkeypatch, server, server, seen=seen)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    assert len(seen) == 1 and seen[0][0].get_header("If-none-match") is None
    assert ids(a) == ["4100002", "4100001"]


def test_concurrent_warm_is_serialized(tmp_path, monkeypatch):
    active = []
    peak = []

    def slow(url, dest, etag, lm):
        active.append(1)
        peak.append(len(active))
        time.sleep(0.05)
        dest.write(FIXTURE.read_bytes())
        active.pop()
        return {"etag": None, "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", slow)
    a = sd.SDAdapter(cache_dir=tmp_path)
    threads = [threading.Thread(target=a.warm) for _ in range(3)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert max(peak) == 1


def test_two_adapters_warming_one_cache_at_once_never_mix_files(tmp_path, monkeypatch):
    a_wrote_half, b_done = threading.Event(), threading.Event()
    parts, results = [], {}

    def download(url, dest, etag, last_modified):
        who = threading.current_thread().name
        if who == "A":
            dest.write(GOOD[:len(GOOD) // 2])
            a_wrote_half.set()
            b_done.wait(5)
            dest.write(GOOD[len(GOOD) // 2:])
            return {"etag": '"a"', "last_modified": LAST_MODIFIED}
        assert a_wrote_half.wait(5)
        dest.write(NEWER)
        return {"etag": '"b"', "last_modified": LAST_MODIFIED}

    def warm(name, adapter):
        try:
            adapter.warm()
            results[name] = "ok"
        except RuntimeError as e:
            results[name] = str(e)

    replace = os.replace
    monkeypatch.setattr(sd.os, "replace", lambda src, dst: (parts.append(Path(src)), replace(src, dst)))
    monkeypatch.setattr(sd, "_download", download)
    first, second = sd.SDAdapter(cache_dir=tmp_path), sd.SDAdapter(cache_dir=tmp_path)
    ta = threading.Thread(target=warm, args=("A", first), name="A")
    tb = threading.Thread(target=lambda: (warm("B", second), b_done.set()), name="B")
    ta.start()
    tb.start()
    tb.join(10)
    ta.join(10)
    assert results == {"A": "ok", "B": "ok"}
    parts = [p for p in parts if p.name.endswith(sd.PART_SUFFIX)]
    assert len(set(parts)) == 2
    for p in parts:
        assert p.parent == tmp_path and p.name.startswith("sd.") and not p.exists()
    data, etag = first.csv_path.read_bytes(), json.loads(first.meta_path.read_text())["etag"]
    assert (data, etag) in ((kept(GOOD), '"a"'), (kept(NEWER), '"b"'))
    assert [p.name for p in tmp_path.iterdir() if p.name.endswith((".part", ".tmp"))] == []


def test_warm_logs_failures_and_succeeds_quietly(tmp_path, monkeypatch, caplog):
    def boom(*a):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with caplog.at_level(logging.WARNING, logger="serve.cities.sd"):
        with pytest.raises(RuntimeError):
            a.warm()
    assert any("download failed" in r.getMessage() for r in caplog.records)
    caplog.clear()
    monkeypatch.setattr(sd, "_download", fake_download())
    with caplog.at_level(logging.WARNING, logger="serve.cities.sd"):
        a.warm()
    assert caplog.records == []


REAL_PACIFIC_NOW = sd._pacific_now


def test_registry_holds_the_sd_adapter_under_its_id():
    from serve.cities import ADAPTERS

    assert isinstance(ADAPTERS["sd"], sd.SDAdapter)
    assert ADAPTERS["sd"].id == "sd" and "sd" in sd.packs.PACKS


def test_the_pack_comes_from_serve_packs():
    assert sd._PACK is sd.packs.PACKS["sd"]


def test_an_unusable_pack_fails_closed(adapter, monkeypatch):
    calls = []
    monkeypatch.setattr(sd, "_CFG", None)
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    body = adapter.context("pavement_defect", *POINT)
    assert body["nearby_checked"] is False and body["nearby_open"] == [] and body["address"] is None
    with pytest.raises(RuntimeError, match="pack"):
        adapter.warm()
    assert calls == []


BROKEN_PACK = """
import sys, types
from serve import packs
{breakage}
fake = types.ModuleType("serve.citydata")
fake.get_context = lambda label, lat, lng: {{"label": label, "from": "v1"}}
sys.modules["serve.citydata"] = fake
import serve.context
from pathlib import Path
from serve.cities import ADAPTERS, sd
ADAPTERS["sd"].cache_dir = Path(sys.argv[1])

def refuse(*a, **k):
    raise AssertionError("network")

sd._open = refuse
sd._download = refuse
assert sd._CFG is None
body = ADAPTERS["sd"].context("pavement_defect", 32.7157, -117.1611)
assert body["nearby_checked"] is False and body["nearby_open"] == [] and body["address"] is None, body
try:
    ADAPTERS["sd"].warm()
except RuntimeError:
    pass
else:
    raise AssertionError("warm did not fail")
assert ADAPTERS["sf"].context("graffiti", 37.77, -122.42) == {{"label": "graffiti", "from": "v1"}}
assert callable(serve.context.prepare)
print("ok")
"""


@pytest.mark.parametrize("breakage", [
    "del packs.PACKS['sd']['live_check']",
    "packs.PACKS.pop('sd')",
    "packs.PACKS['sd']['live_check']['fields'] = None",
    "packs.PACKS['sd']['types'] = []",
    "packs.PACKS['sd']['live_check']['file'] = 'http://seshat.datasd.org/open.csv'",
])
def test_a_broken_sd_pack_fails_closed_and_leaves_sf_alone(breakage, tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    r = subprocess.run(guarded_child(BROKEN_PACK.format(breakage=breakage)) + [str(tmp_path)], cwd=ROOT,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip() == "ok"


def test_missing_tz_database_falls_back_to_the_us_pacific_rule(monkeypatch, tmp_path):
    import zoneinfo

    def missing(name):
        raise zoneinfo.ZoneInfoNotFoundError(name)

    monkeypatch.setattr(zoneinfo, "ZoneInfo", missing)
    monkeypatch.setattr(sd, "_pacific_now", REAL_PACIFIC_NOW)
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    body = a.context("pavement_defect", *POINT)
    assert body["label"] == "pavement_defect"
    assert set(body) == {"label", "address", "nearby_open", "nearby_checked", "fix_time", "data_as_of"}
    assert isinstance(sd._tz(), sd._UsPacific)


@pytest.mark.parametrize("utc,wall", [
    ("2026-12-17 10:00", "2026-12-17T02:00:00"),
    ("2026-07-01 10:00", "2026-07-01T03:00:00"),
    ("2026-03-08 09:59", "2026-03-08T01:59:00"),
    ("2026-03-08 10:00", "2026-03-08T03:00:00"),
    ("2026-11-01 08:59", "2026-11-01T01:59:00"),
    ("2026-11-01 09:00", "2026-11-01T01:00:00"),
    ("2026-11-01 10:00", "2026-11-01T02:00:00"),
])
def test_us_pacific_fallback_matches_the_dst_rule(utc, wall):
    dt = datetime.strptime(utc, "%Y-%m-%d %H:%M").replace(tzinfo=timezone.utc)
    got = dt.astimezone(sd._UsPacific()).replace(tzinfo=None)
    assert got.strftime("%Y-%m-%dT%H:%M:%S") == wall


def real_pacific():
    zoneinfo = pytest.importorskip("zoneinfo")
    try:
        return zoneinfo.ZoneInfo(sd.TZ_NAME)
    except zoneinfo.ZoneInfoNotFoundError:
        pytest.skip("no tz database")


def test_us_pacific_fallback_agrees_with_zoneinfo_through_the_year():
    real = real_pacific()
    fallback = sd._UsPacific()
    step = timedelta(hours=7)
    t = datetime(2024, 1, 1, tzinfo=timezone.utc)
    while t < datetime(2028, 1, 1, tzinfo=timezone.utc):
        assert t.astimezone(fallback).utcoffset() == t.astimezone(real).utcoffset()
        t += step


TRANSITION_DAYS = ["2024-03-10", "2024-11-03", "2025-03-09", "2025-11-02",
                   "2026-03-08", "2026-11-01", "2027-03-14", "2027-11-07"]


@pytest.mark.parametrize("day", TRANSITION_DAYS)
def test_us_pacific_fallback_matches_zoneinfo_per_minute_and_fold_around_each_transition(day):
    real = real_pacific()
    fallback = sd._UsPacific()
    midnight = datetime.strptime(day, "%Y-%m-%d")
    for minute in range(5 * 60):
        wall = midnight + timedelta(minutes=minute)
        for fold in (0, 1):
            a, b = wall.replace(tzinfo=fallback, fold=fold), wall.replace(tzinfo=real, fold=fold)
            assert (a.utcoffset(), a.dst(), a.tzname()) == (b.utcoffset(), b.dst(), b.tzname()), (wall, fold)
    for minute in range(6 * 60):
        t = (midnight + timedelta(hours=6, minutes=minute)).replace(tzinfo=timezone.utc)
        a, b = t.astimezone(fallback), t.astimezone(real)
        assert (a.replace(tzinfo=None), a.fold, a.utcoffset()) == (b.replace(tzinfo=None), b.fold, b.utcoffset()), t
        assert a.astimezone(timezone.utc) == t


def test_tls_context_uses_certifi_when_importable(monkeypatch):
    import types

    seen = {}
    fake = types.ModuleType("certifi")
    fake.where = lambda: "/certifi/cacert.pem"
    monkeypatch.setitem(sys.modules, "certifi", fake)
    monkeypatch.setattr(sd.ssl, "create_default_context", lambda **kw: seen.update(kw) or "ctx")
    assert sd._ssl_context() == "ctx"
    assert seen == {"cafile": "/certifi/cacert.pem"}


def test_tls_context_falls_back_to_the_default_without_certifi(monkeypatch):
    seen = []
    monkeypatch.setitem(sys.modules, "certifi", None)
    monkeypatch.setattr(sd.ssl, "create_default_context", lambda **kw: seen.append(kw) or "default")
    assert sd._ssl_context() == "default"
    assert seen == [{}]


def poll(a):
    a.context("pavement_defect", *POINT)
    join_refresh(a)


def test_the_daily_refresh_runs_on_wall_clock_time_and_backoff_on_the_monotonic_clock(tmp_path, monkeypatch, clock):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    clock.slept += sd.REFRESH_S - 120
    clock.t += 60
    poll(a)
    assert len(calls) == 1
    clock.slept += 3 * 86400
    poll(a)
    assert len(calls) == 2

    def boom(url, dest, etag, last_modified):
        calls.append(etag)
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    clock.slept += sd.REFRESH_S
    poll(a)
    assert len(calls) == 3
    clock.slept += 10 * sd.REFRESH_S
    poll(a)
    assert len(calls) == 3
    clock.t += sd.RETRY_S
    poll(a)
    assert len(calls) == 4


def test_a_wall_clock_set_back_after_a_success_makes_the_refresh_due_once(tmp_path, monkeypatch, clock):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    clock.slept -= 3600
    poll(a)
    assert len(calls) == 2
    clock.t += 60
    poll(a)
    assert len(calls) == 2


class FakeSocket:
    def __init__(self):
        self.timeout = sd.TIMEOUT_S
        self.set = []

    def settimeout(self, seconds):
        self.timeout = seconds
        self.set.append(seconds)


class Trickle:
    def __init__(self, clock, gaps, stall):
        self.clock, self.gaps, self.stall = clock, list(gaps), stall
        self.headers = http.client.HTTPMessage()
        self.status = 200
        self.sock = FakeSocket()
        self.fp = types.SimpleNamespace(raw=types.SimpleNamespace(_sock=self.sock))

    def read1(self, n=-1):
        if not self.gaps and not self.stall:
            return b""
        gap = self.gaps[0] if self.gaps else math.inf
        if gap > self.sock.timeout:
            self.clock.t += self.sock.timeout
            raise TimeoutError("timed out")
        self.gaps.pop(0)
        self.clock.t += gap
        return b"x"

    def read(self, n=-1):
        out = b""
        while n < 0 or len(out) < n:
            block = self.read1(1)
            if not block:
                break
            out += block
        return out

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.mark.parametrize("stall", [False, True])
def test_a_slow_stream_is_cut_at_the_deadline(stall, tmp_path, monkeypatch, clock):
    monkeypatch.setattr(sd, "DEADLINE_S", 600)
    r = Trickle(clock, [59] * 10 if stall else [1] * 2000, stall)
    patch_open(monkeypatch, r)
    dest = io.BytesIO()
    start = clock.t
    with pytest.raises(TimeoutError):
        sd._download("https://example.invalid/f", dest, None, None)
    assert clock.t - start <= sd.DEADLINE_S + 1
    assert r.sock.set and max(r.sock.set) <= sd.TIMEOUT_S
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("trickle", [True, False])
def test_a_real_socket_that_trickles_or_stalls_is_cut_at_the_deadline(trickle, tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "DEADLINE_S", 0.5)
    srv = socket.create_server(("127.0.0.1", 0))
    done = threading.Event()

    def serve():
        conn, _ = srv.accept()
        with conn:
            conn.recv(65536)
            conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 100000\r\n\r\n")
            stop = time.monotonic() + 3
            while trickle and time.monotonic() < stop and not done.wait(0.02):
                try:
                    conn.sendall(b"x")
                except OSError:
                    return
            done.wait(3)

    server = threading.Thread(target=serve, daemon=True)
    server.start()
    conn = http.client.HTTPConnection("127.0.0.1", srv.getsockname()[1], timeout=5)
    try:
        conn.request("GET", "/")
        r = conn.getresponse()
        t0 = time.monotonic()
        with pytest.raises(TimeoutError):
            sd._save(r, io.BytesIO())
        took = time.monotonic() - t0
    finally:
        done.set()
        conn.close()
        srv.close()
        server.join(5)
    assert took < 2


def test_a_file_far_shorter_than_the_last_good_one_is_rejected_and_the_cache_kept(tmp_path, monkeypatch):
    lines = GOOD.splitlines(keepends=True)
    assert len(lines) == 13
    small, half = b"".join(lines[:6]), b"".join(lines[:7])
    patch_open(monkeypatch, full(GOOD, '"e1"'), FakeResponse(small, {"ETag": '"e2"'}),
               FakeResponse(half, {"ETag": '"e3"'}))
    sd.SDAdapter(cache_dir=tmp_path).warm()
    before, meta_before = (tmp_path / sd.CSV_NAME).read_bytes(), (tmp_path / sd.META_NAME).read_bytes()
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    assert a.csv_path.read_bytes() == before and a.meta_path.read_bytes() == meta_before
    assert ids(a) == ["4100002", "4100001"]
    a.warm()
    assert a.csv_path.read_bytes() == kept(half)
    assert json.loads(a.meta_path.read_text())["etag"] == '"e3"'


def test_the_last_good_row_count_survives_a_lost_meta_file(tmp_path, monkeypatch):
    small = b"".join(GOOD.splitlines(keepends=True)[:6])
    patch_open(monkeypatch, full(GOOD, '"e1"'), FakeResponse(small, {"ETag": '"e2"'}))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    a.meta_path.unlink()
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    assert ids(a) == ["4100002", "4100001"]


def test_warm_sweeps_part_files_older_than_a_day(tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "_download", fake_download())
    old, fresh, other = (tmp_path / n for n in ("sd.abc.part", "sd.def.kept.part", "la.abc.part"))
    for p in (old, fresh, other):
        p.write_bytes(b"x")
    day_ago = time.time() - 86400 - 600
    for p in (old, other):
        os.utime(p, (day_ago, day_ago))
    sd.SDAdapter(cache_dir=tmp_path).warm()
    assert not old.exists()
    assert fresh.exists() and other.exists()


def test_a_rejected_file_backs_off_exponentially_up_to_a_day(tmp_path, monkeypatch, clock):
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    calls = []
    bad = fake_download(calls, body=BAD_BODIES["html"])
    monkeypatch.setattr(sd, "_download", bad)
    clock.t += sd.REFRESH_S
    poll(a)
    assert len(calls) == 1
    for hours in (1, 2, 4, 8, 16, 24, 24):
        n = len(calls)
        clock.t += hours * 3600 - 60
        poll(a)
        assert len(calls) == n, hours
        clock.t += 60
        poll(a)
        assert len(calls) == n + 1, hours

    def boom(url, dest, etag, last_modified):
        calls.append(etag)
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    clock.t += 24 * 3600
    poll(a)
    n = len(calls)
    clock.t += sd.RETRY_S
    poll(a)
    assert len(calls) == n + 1
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    clock.t += sd.RETRY_S
    poll(a)
    assert a._last_error is None
    monkeypatch.setattr(sd, "_download", bad)
    clock.t += sd.REFRESH_S
    poll(a)
    n = len(calls)
    clock.t += sd.RETRY_S
    poll(a)
    assert len(calls) == n + 1


def test_context_starts_no_second_background_refresh_while_one_runs(tmp_path, monkeypatch, clock):
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    gate, started, calls = threading.Event(), threading.Event(), []

    def slow(url, dest, etag, last_modified):
        calls.append(etag)
        started.set()
        gate.wait(5)
        dest.write(GOOD)
        return {"etag": '"e2"', "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", slow)
    clock.t += sd.REFRESH_S + 1
    a.context("pavement_defect", *POINT)
    first = a._refresher
    assert first is not None and started.wait(5)
    for _ in range(5):
        a.context("pavement_defect", *POINT)
        assert a._refresher is first
    gate.set()
    join_refresh(a)
    assert len(calls) == 1


def test_a_first_download_cut_inside_its_last_field_is_rejected(tmp_path, monkeypatch):
    cut = GOOD[:-4]
    assert cut.endswith(b"100 Synthetic")
    patch_open(monkeypatch, FakeResponse(cut, {"ETag": '"e1"'}))
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError, match="_CutOff"):
        a.warm()
    assert list(tmp_path.iterdir()) == []
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False


@pytest.mark.parametrize("code", [304, 500])
def test_download_closes_an_http_error_response(code, tmp_path, monkeypatch):
    body = io.BytesIO(b"error page")
    patch_open(monkeypatch, urllib.error.HTTPError(sd.FILE_URL, code, "x", http.client.HTTPMessage(), body))
    if code == 304:
        assert sd._download("https://example.invalid/f", io.BytesIO(), '"e"', None) is None
    else:
        with pytest.raises(urllib.error.HTTPError):
            sd._download("https://example.invalid/f", io.BytesIO(), None, None)
    assert body.closed


FIX_REST = '"p75_days": 1, "n": 1, "scope": "s"'


@pytest.mark.parametrize("text", [
    None,
    "{",
    "[]",
    '"pavement_defect"',
    '{"pavement_defect": null}',
    '{"pavement_defect": {"median_days": 1}}',
    '{"pavement_defect": {"median_days": "x", ' + FIX_REST + "}}",
    '{"pavement_defect": {"median_days": NaN, ' + FIX_REST + "}}",
])
def test_a_missing_or_malformed_fix_times_file_means_no_fix_times_and_is_logged(text, adapter, tmp_path,
                                                                                 monkeypatch, caplog):
    path = tmp_path / "fix" / "sd_fix_times.json"
    if text is not None:
        path.parent.mkdir()
        path.write_text(text)
    monkeypatch.setattr(sd, "FIX_TIMES_PATH", path)
    with caplog.at_level(logging.WARNING, logger="serve.cities.sd"):
        monkeypatch.setattr(sd, "FIX_TIMES", sd._load_fix_times())
    assert any("fix times" in r.getMessage() for r in caplog.records)
    body = adapter.context("pavement_defect", *POINT)
    assert body["fix_time"] is None and body["nearby_checked"] is True
    assert adapter.context("graffiti", *POINT)["fix_time"] is None


SMALL = b"".join(GOOD.splitlines(keepends=True)[:6])


def test_deleting_the_kept_files_lets_the_next_download_through_without_a_restart(tmp_path, monkeypatch):
    patch_open(monkeypatch, full(GOOD, '"e1"'), FakeResponse(SMALL, {"ETag": '"e2"'}),
               FakeResponse(SMALL, {"ETag": '"e2"'}))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    a.csv_path.unlink()
    a.meta_path.unlink()
    a.warm()
    assert a.csv_path.read_bytes() == kept(SMALL)
    assert json.loads(a.meta_path.read_text())["rows"] == 5


def http_date(pacific_naive):
    from email.utils import format_datetime

    return format_datetime((pacific_naive + timedelta(hours=8)).replace(tzinfo=timezone.utc), usegmt=True)


def test_a_real_shrink_is_accepted_once_the_kept_file_is_too_old_to_serve(tmp_path, monkeypatch, clock):
    monkeypatch.setattr(sd, "ACCEPT_SHRINK_PUBLICATIONS", 10 ** 6)
    now, body = [NOW], [GOOD]
    monkeypatch.setattr(sd, "_pacific_now", lambda: now[0])

    def download(url, dest, etag, last_modified):
        dest.write(body[0])
        return {"etag": None, "last_modified": http_date(now[0])}

    monkeypatch.setattr(sd, "_download", download)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    body[0] = SMALL
    accepted = None
    for hour in range(1, 24 * 10 + 1):
        clock.t += 3600
        now[0] += timedelta(hours=1)
        poll(a)
        if accepted is None and a.csv_path.read_bytes() == kept(SMALL):
            accepted = hour
    assert accepted is not None
    assert 24 * sd.STALE_DAYS < accepted <= 24 * (sd.STALE_DAYS + 1)
    assert a._rejections == 0
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is True


def test_a_corrupt_huge_row_count_stops_blocking_once_the_kept_file_is_stale(tmp_path, monkeypatch):
    (tmp_path / sd.CSV_NAME).write_bytes(GOOD)
    meta = {"etag": '"x"', "last_modified": LAST_MODIFIED, "rows": 10 ** 12}
    (tmp_path / sd.META_NAME).write_text(json.dumps(meta))
    monkeypatch.setattr(sd, "_download", fake_download(etag='"e2"'))
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError, match="_Shrunk"):
        a.warm()
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW + timedelta(days=sd.STALE_DAYS, hours=1))
    a.warm()
    assert json.loads(a.meta_path.read_text())["rows"] == 12
    assert a._rejections == 0


def test_with_nothing_cached_a_rejected_file_is_retried_hourly(tmp_path, monkeypatch, clock):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls, body=BAD_BODIES["html"]))
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    for n in range(2, 7):
        clock.t += sd.RETRY_S
        poll(a)
        assert len(calls) == n
    assert a._index is None


def test_a_wall_clock_stepped_back_under_five_minutes_is_ignored(tmp_path, monkeypatch, clock):
    calls = []
    monkeypatch.setattr(sd, "_download", fake_download(calls))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    for back in (0.05, 299):
        clock.slept -= back
        poll(a)
        assert len(calls) == 1, back
        clock.slept += back


@pytest.fixture
def tls_cert(tmp_path_factory):
    if shutil.which("openssl") is None:
        pytest.skip("needs the openssl binary to make a self-signed certificate")
    d = tmp_path_factory.mktemp("tls")
    cert, key = d / "c.pem", d / "k.pem"
    with subprocesses_allowed(["openssl"]):
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out",
                        str(cert), "-days", "2", "-subj", "/CN=127.0.0.1", "-addext",
                        "subjectAltName=IP:127.0.0.1,DNS:fake-sd.test"], check=True, capture_output=True, timeout=60)
    return cert, key


class TlsServer:
    def __init__(self, tls_cert, behaviour):
        cert, key = tls_cert
        self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.ctx.load_cert_chain(cert, key)
        self.sni = None
        self.ctx.sni_callback = self._on_sni
        self.client_ctx = ssl.create_default_context(cafile=str(cert))
        self.behaviour = behaviour
        self.stop = threading.Event()
        self.srv = socket.create_server(("127.0.0.1", 0))
        self.srv.settimeout(0.1)
        self.port = self.srv.getsockname()[1]
        self.hits = 0
        self.threads = [threading.Thread(target=self._accept, name="fake-sd-accept", daemon=True)]
        self.threads[0].start()

    def _on_sni(self, ssl_sock, name, ctx):
        self.sni = name

    @property
    def url(self):
        return f"https://127.0.0.1:{self.port}/open.csv"

    def _accept(self):
        while not self.stop.is_set():
            try:
                conn, _ = self.srv.accept()
            except OSError:
                continue
            self.hits += 1
            t = threading.Thread(target=self._handle, args=(conn, self.hits), name="fake-sd-conn", daemon=True)
            self.threads.append(t)
            t.start()

    def _drip(self, conn, data):
        for b in data:
            if self.stop.wait(0.25):
                return
            conn.sendall(bytes([b]))

    def _handle(self, conn, hit):
        try:
            if self.behaviour == "handshake":
                self.stop.wait(30)
                return
            if self.behaviour == "handshake_drip":
                self._drip(conn, b"\x16\x03\x03\x40\x00" + b"\x00" * 200)
                return
            if self.behaviour == "proxy_ok":
                self.seen = conn.recv(65536)
                conn.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
            conn = self.ctx.wrap_socket(conn, server_side=True)
            conn.recv(65536)
            if self.behaviour == "headers":
                self._drip(conn, b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\nX-Pad: " + b"a" * 50)
            elif self.behaviour == "body":
                conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 100000\r\n\r\n")
                self._drip(conn, b"x" * 100)
            elif self.behaviour == "chunked":
                conn.sendall(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n")
                self._drip(conn, b"5;" + b"e" * 100)
            elif self.behaviour == "redirect":
                conn.sendall(b"HTTP/1.1 302 Found\r\nLocation: /open.csv\r\nContent-Length: 0\r\n\r\n")
                self.stop.wait(0.3)
            elif self.behaviour == "redirect_then_trickle":
                if hit == 1:
                    conn.sendall(b"HTTP/1.1 302 Found\r\nLocation: /b.csv\r\nContent-Length: 0\r\n\r\n")
                    self.stop.wait(5)
                else:
                    self._drip(conn, b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n" + b"x" * 10)
            elif self.behaviour in ("ok", "proxy_ok"):
                conn.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: %d\r\nETag: "w"\r\n\r\n' % len(GOOD) + GOOD)
        except (OSError, ssl.SSLError):
            pass
        finally:
            conn.close()

    def close(self):
        self.stop.set()
        self.srv.close()
        for t in self.threads:
            t.join(5)
            assert not t.is_alive()


@pytest.fixture
def tls_server(tls_cert, monkeypatch, real_open):
    made = []

    def make(behaviour):
        server = TlsServer(tls_cert, behaviour)
        monkeypatch.setattr(sd, "_ssl_context", lambda: server.client_ctx)
        made.append(server)
        return server

    yield make
    for server in made:
        server.close()


def lingering():
    return sorted(t.name for t in threading.enumerate() if t.name in ("sd-watchdog", "sd-dns"))


@pytest.mark.parametrize("behaviour", ["headers", "body", "chunked", "handshake", "handshake_drip", "redirect_then_trickle"])
def test_a_stalled_or_trickling_peer_cannot_hold_the_download_past_the_deadline(behaviour, tls_server, tmp_path,
                                                                                monkeypatch):
    monkeypatch.setattr(sd, "DEADLINE_S", 1.0)
    server = tls_server(behaviour)
    dest = io.BytesIO()
    t0 = time.monotonic()
    with pytest.raises(TimeoutError):
        sd._download(server.url, dest, None, None)
    took = time.monotonic() - t0
    assert 0.9 <= took < 1.0 + 1.5
    assert list(tmp_path.iterdir()) == []
    assert lingering() == []


def test_a_redirect_loop_ends_at_the_deadline(tls_server, tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "DEADLINE_S", 1.0)
    server = tls_server("redirect")
    t0 = time.monotonic()
    with pytest.raises(OSError):
        sd._download(server.url, io.BytesIO(), None, None)
    assert time.monotonic() - t0 < 1.0 + 1.5
    assert lingering() == []


def test_a_download_that_finishes_after_the_watchdog_fired_is_not_accepted(tmp_path, monkeypatch):
    def late(r, dest, end):
        sd._ambient.dog.expired.set()
        return {"etag": None, "last_modified": None}

    patch_open(monkeypatch, full(GOOD))
    monkeypatch.setattr(sd, "_save", late)
    with pytest.raises(TimeoutError):
        sd._download("https://example.invalid/f", io.BytesIO(), None, None)


def test_the_watchdog_download_still_succeeds_over_tls(tls_server, tmp_path):
    server = tls_server("ok")
    dest = io.BytesIO()
    out = sd._download(server.url, dest, None, None)
    assert dest.getvalue() == GOOD and out["etag"] == '"w"'
    assert lingering() == []


def test_an_https_proxy_tunnel_is_kept(tls_server, tmp_path, monkeypatch):
    server = tls_server("proxy_ok")
    monkeypatch.setenv("https_proxy", f"http://127.0.0.1:{server.port}")
    monkeypatch.setenv("no_proxy", "")
    dest = io.BytesIO()
    out = sd._download(f"https://fake-sd.test:{server.port}/open.csv", dest, None, None)
    assert out["etag"] == '"w"' and dest.getvalue() == GOOD
    assert server.seen.startswith(b"CONNECT fake-sd.test:")
    assert server.sni == "fake-sd.test"


@pytest.mark.parametrize("exc", [KeyboardInterrupt, SystemExit])
def test_an_interrupt_after_the_deadline_is_not_turned_into_a_timeout(exc, tmp_path, monkeypatch):
    def interrupted(r, dest, end):
        sd._ambient.dog.expired.set()
        raise exc()

    patch_open(monkeypatch, full(GOOD))
    monkeypatch.setattr(sd, "_save", interrupted)
    with pytest.raises(exc):
        sd._download("https://example.invalid/f", io.BytesIO(), None, None)


def test_stuck_name_lookups_leave_at_most_one_helper_thread(tmp_path, monkeypatch, real_open):
    release = threading.Event()
    monkeypatch.setattr(sd, "DEADLINE_S", 0.2)
    monkeypatch.setattr(sd, "_getaddrinfo", lambda *a: release.wait(30) and [])
    try:
        errors = []
        for _ in range(6):
            with pytest.raises(OSError) as e:
                sd._download("https://dns.invalid/f", io.BytesIO(), None, None)
            errors.append(getattr(e.value, "reason", e.value))
        assert sum(t.name == "sd-dns" for t in threading.enumerate()) == 1
        assert all(isinstance(e, (TimeoutError, socket.gaierror)) for e in errors)
        assert any(isinstance(e, socket.gaierror) for e in errors[1:])
    finally:
        release.set()
        for t in threading.enumerate():
            if t.name == "sd-dns":
                t.join(5)
    assert lingering() == []


def test_a_name_lookup_that_never_returns_is_cut_at_the_deadline(tmp_path, monkeypatch, real_open):
    release = threading.Event()
    monkeypatch.setattr(sd, "DEADLINE_S", 0.5)
    monkeypatch.setattr(sd, "_getaddrinfo", lambda *a: release.wait(30) and [])
    t0 = time.monotonic()
    try:
        with pytest.raises(TimeoutError):
            sd._download("https://dns.invalid/f", io.BytesIO(), None, None)
        assert time.monotonic() - t0 < 0.5 + 1.5
    finally:
        release.set()
        for t in threading.enumerate():
            if t.name == "sd-dns":
                t.join(5)
    assert lingering() == []


class StuckSocket(socket.socket):
    """A connect that never finishes on its own: it waits on one end of a socket pair that nothing writes to, so it
    ends at its timeout, or at once when the watchdog shuts the socket down. It is a real socket.socket, because the
    watchdog calls socket.socket.shutdown(sock, how) on it; a stand-in that was not one made that call raise
    TypeError in the sd-watchdog thread whenever the deadline passed during a connect."""

    def __init__(self, *a):
        near, self.far = socket.socketpair()
        super().__init__(fileno=near.detach())

    def connect(self, addr):
        if self.recv(1) == b"":
            raise ConnectionAbortedError("the watchdog shut the socket down")
        raise AssertionError("nothing writes to the far end")

    def close(self):
        self.far.close()
        super().close()


def test_the_watchdog_wakes_the_stuck_connect_at_once_and_its_thread_raises_nothing():
    sock = StuckSocket()
    dog = sd._Watchdog(0.05)
    try:
        dog.track(sock)
        sock.settimeout(10)
        with pytest.raises(ConnectionAbortedError):
            sock.connect(("127.0.0.1", 9))
        assert dog.expired.is_set()
    finally:
        dog.close()
        sock.close()


def test_each_connect_is_capped_by_the_time_left_and_the_addresses_share_one_deadline(tmp_path, monkeypatch, real_open,
                                                                                       clock):
    """On the test's clock, so the machine's speed doesn't count: each connect uses up its whole timeout there and none
    of the real time. The watchdog runs on the real clock, so it never fires here; the test above shows it wakes a
    stuck connect."""
    waits = []

    class Stuck(socket.socket):
        def connect(self, addr):
            waits.append(self.gettimeout())
            clock.t += waits[-1]
            raise TimeoutError("timed out")

    monkeypatch.setattr(sd, "TIMEOUT_S", 120)
    monkeypatch.setattr(sd, "DEADLINE_S", 300)
    monkeypatch.setattr(sd, "_getaddrinfo",
                        lambda *a: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 9))] * 4)
    monkeypatch.setattr(sd, "_new_socket", Stuck)
    start = clock.t
    with pytest.raises(TimeoutError):
        sd._download("https://stuck.invalid/f", io.BytesIO(), None, None)
    assert waits == [120, 120, 60] and clock.t - start == 300
    assert lingering() == []


def test_startup_serves_the_cached_file_before_the_network_is_tried(tmp_path, monkeypatch):
    shutil.copy(FIXTURE, tmp_path / sd.CSV_NAME)
    entered, release = threading.Event(), threading.Event()

    def hang(url, dest, etag, last_modified):
        entered.set()
        release.wait(30)
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", hang)
    a = sd.SDAdapter(cache_dir=tmp_path)

    def warm():
        with pytest.raises(RuntimeError):
            a.warm()

    t = threading.Thread(target=warm, daemon=True)
    t.start()
    try:
        assert entered.wait(5)
        assert a.context("pavement_defect", *POINT)["nearby_checked"] is True
        assert ids(a) == ["4100002", "4100001"]
    finally:
        release.set()
        t.join(5)
    assert not t.is_alive()


def test_startup_with_a_bad_cached_file_still_reaches_the_network(tmp_path, monkeypatch):
    (tmp_path / sd.CSV_NAME).write_bytes(BAD_BODIES["html"])
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    assert ids(a) == ["4100002", "4100001"]


def test_health_status_is_dark_without_data_and_clear_with_fresh_data(tmp_path, monkeypatch):
    a = sd.SDAdapter(cache_dir=tmp_path)
    cold = a.health_status()
    assert cold["id"] == "sd" and cold["dark"] is True and "no SD data" in cold["reason"]
    monkeypatch.setattr(sd, "_download", fake_download())
    a.warm()
    ok = a.health_status()
    assert ok["dark"] is False and ok["reason"] is None and ok["data_as_of"] == a._data_as_of


def test_health_status_is_dark_once_the_loaded_file_is_past_the_staleness_bound(adapter, monkeypatch):
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW + timedelta(days=sd.STALE_DAYS, hours=1))
    stale = adapter.health_status()
    assert stale["dark"] is True and "days old" in stale["reason"]
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW + timedelta(days=sd.STALE_DAYS) - timedelta(hours=12))
    assert adapter.health_status()["dark"] is False


def test_health_status_is_dark_and_says_why_with_a_broken_pack(adapter, monkeypatch):
    monkeypatch.setattr(sd, "_CFG", None)
    out = adapter.health_status()
    assert out["dark"] is True and "live_check" in out["reason"]


def test_health_status_carries_the_last_refresh_error(tmp_path, monkeypatch):
    def boom(*a):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert "URLError" in a.health_status()["last_error"]


def test_health_status_is_reachable_through_the_registry():
    from serve.cities import ADAPTERS

    assert callable(ADAPTERS["sd"].health_status)


def shrink_adapter(tmp_path, monkeypatch, bodies, clock=None):
    """bodies: a list of (body, etag, last_modified) served in order, the last one repeating."""
    queue = list(bodies)

    def dl(url, dest, etag, last_modified):
        body, tag, lm = queue.pop(0) if len(queue) > 1 else queue[0]
        dest.write(body)
        return {"etag": tag, "last_modified": lm}

    monkeypatch.setattr(sd, "_download", dl)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    return a


def pub(body, n):
    return (body, f'"p{n}"', LAST_MODIFIED)


def shrunk_variant(extra):
    lines = GOOD.splitlines(keepends=True)
    return b"".join(lines[:5]) + extra


NEARLY = shrunk_variant(b"4100009,Pothole,,Street,New,2026-12-16 09:30:00,,32.7,-117.1,x\n")


def test_the_variants_are_under_the_floor():
    for body in (SMALL, NEARLY):
        assert sd.build_index(io.BytesIO(body))[1] == 5 < 12 * sd.MIN_ROWS_VS_LAST


HEADER_FLIPS = {
    "etag regenerated each response": [('"a"', LAST_MODIFIED), ('"b"', LAST_MODIFIED), ('"c"', LAST_MODIFIED)],
    "last modified going backwards": [('"a"', "Fri, 18 Dec 2026 10:00:00 GMT"), ('"a"', LAST_MODIFIED),
                                      ('"a"', "Thu, 10 Dec 2026 10:00:00 GMT")],
    "etag dropped, last modified kept": [('"a"', LAST_MODIFIED), (None, LAST_MODIFIED), (None, LAST_MODIFIED)],
    "weak against strong": [('W/"b"', LAST_MODIFIED), ('"b"', LAST_MODIFIED), ('W/"b"', LAST_MODIFIED)],
    "no validators at all": [(None, None), (None, None), (None, None)],
}


@pytest.mark.parametrize("flips", list(HEADER_FLIPS.values()), ids=list(HEADER_FLIPS))
def test_the_same_bytes_under_any_headers_are_one_publication_and_never_installed(flips, tmp_path, monkeypatch,
                                                                                  clock):
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0)] + [(SMALL, e, lm) for e, lm in flips])
    for hour in (1, 3, 9):
        clock.t += 3600 * hour
        clock.slept += 3600 * hour
        with pytest.raises(RuntimeError, match="12"):
            a.warm()
        assert a.csv_path.read_bytes() == kept(GOOD), hour
    assert len(a._shrunk) == 1


@pytest.mark.parametrize("jump", [-25 * 3600, 23 * 3600, 25 * 3600, 400 * 24 * 3600])
def test_a_wall_clock_jump_does_not_make_the_same_bytes_a_new_publication(jump, tmp_path, monkeypatch, clock):
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), (SMALL, None, None)])
    with pytest.raises(RuntimeError):
        a.warm()
    clock.slept += jump
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)


def test_the_same_shrunken_file_served_again_and_again_is_never_installed(tmp_path, monkeypatch, clock):
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(SMALL, 1)])
    for hours in (1, 2, 4, 8, 16, 24):
        clock.t += 3600 * hours
        clock.slept += 3600 * hours
        with pytest.raises(RuntimeError, match="12"):
            a.warm()
        assert a.csv_path.read_bytes() == kept(GOOD), hours
        assert ids(a) == ["4100002", "4100001"]
    assert len(a._shrunk) == 1


def test_two_distinct_agreeing_publications_are_installed_on_the_second(tmp_path, monkeypatch, clock):
    assert sd.ACCEPT_SHRINK_PUBLICATIONS == 2
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(SMALL, 1), pub(NEARLY, 2)])
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    clock.t += sd.MIN_PUBLICATION_GAP_S
    a.warm()
    assert a.csv_path.read_bytes() == kept(NEARLY)
    assert json.loads(a.meta_path.read_text())["rows"] == 5
    assert a._rejections == 0 and a._shrunk == []


def test_distinct_bytes_count_even_when_the_headers_never_change(tmp_path, monkeypatch, clock):
    same = '"same"'
    a = shrink_adapter(tmp_path, monkeypatch, [(GOOD, same, LAST_MODIFIED), (SMALL, same, LAST_MODIFIED),
                                               (NEARLY, same, LAST_MODIFIED)])
    with pytest.raises(RuntimeError):
        a.warm()
    clock.t += sd.MIN_PUBLICATION_GAP_S
    a.warm()
    assert a.csv_path.read_bytes() == kept(NEARLY)


def test_a_body_regenerated_on_every_request_is_not_installed_before_the_gap(tmp_path, monkeypatch, clock):
    served = []

    def dl(url, dest, etag, last_modified):
        n = len(served)
        body = GOOD if n == 0 else SMALL.replace(b"Synthetic", f"Synth{n:04d}".encode(), 1)
        assert n == 0 or body != SMALL
        served.append(body)
        dest.write(body)
        return {"etag": f'"g{n}"', "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", dl)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    for _ in range(3):
        clock.t += 3600
        clock.slept += 3600
        with pytest.raises(RuntimeError):
            a.warm()
        assert a.csv_path.read_bytes() == kept(GOOD)
    clock.slept += 13 * 3600
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    clock.t += sd.MIN_PUBLICATION_GAP_S - 3 * 3600
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    clock.t += 3600
    a.warm()
    assert a.csv_path.read_bytes() == kept(served[-1])
    assert json.loads(a.meta_path.read_text())["rows"] == 5


def test_a_second_publication_after_the_gap_is_installed_only_if_it_agrees(tmp_path, monkeypatch, clock):
    lines = GOOD.splitlines(keepends=True)
    two = b"".join(lines[:3])
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(SMALL, 1), pub(two, 2)])
    with pytest.raises(RuntimeError):
        a.warm()
    clock.t += 2 * sd.MIN_PUBLICATION_GAP_S
    with pytest.raises(RuntimeError):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    assert [r for r, _, _ in a._shrunk] == [2]


def test_a_good_file_that_fails_to_install_still_ends_the_shrink_streak(tmp_path, monkeypatch, clock):
    healthy = GOOD + b"4100020,Pothole,,Street,New,2026-12-16 09:30:00,,32.7,-117.1,x\n"
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(SMALL, 1), pub(healthy, 2), pub(NEARLY, 3)])
    with pytest.raises(RuntimeError):
        a.warm()
    assert len(a._shrunk) == 1
    real = os.replace
    refused = []

    def failing(src, dst, *args, **kwargs):
        if Path(dst) == a.csv_path:
            refused.append(dst)
            raise OSError("disk full")
        return real(src, dst, *args, **kwargs)

    monkeypatch.setattr(sd.os, "replace", failing)
    with pytest.raises(RuntimeError, match="OSError"):
        a.warm()
    assert [Path(d) for d in refused] == [a.csv_path]
    monkeypatch.setattr(sd.os, "replace", real)
    assert a.csv_path.read_bytes() == kept(GOOD) and a._shrunk == []
    clock.t += sd.MIN_PUBLICATION_GAP_S
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    assert len(a._shrunk) == 1


def test_a_304_between_two_bad_files_makes_the_second_a_new_streak(tmp_path, monkeypatch, clock):
    a_body = SMALL
    b_body = NEARLY
    plan = [(GOOD, '"g"'), (a_body, '"a"'), None, None, None, (b_body, '"b"')]
    step = [0]

    def dl(url, dest, etag, last_modified):
        item = plan[min(step[0], len(plan) - 1)]
        step[0] += 1
        if item is None:
            return None
        dest.write(item[0])
        return {"etag": item[1], "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", dl)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    assert len(a._shrunk) == 1
    for _ in range(3):
        clock.t += 3600
        a.warm()
        assert a._shrunk == []
    clock.t += sd.MIN_PUBLICATION_GAP_S
    with pytest.raises(RuntimeError, match="12"):
        a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)
    assert len(a._shrunk) == 1


def test_a_restart_between_the_two_publications_starts_again_from_the_first(tmp_path, monkeypatch, clock):
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(SMALL, 1), pub(NEARLY, 2)])
    with pytest.raises(RuntimeError):
        a.warm()
    clock.t += sd.MIN_PUBLICATION_GAP_S
    b = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        b.warm()
    assert b.csv_path.read_bytes() == kept(GOOD)
    assert len(b._shrunk) == 1


def test_two_distinct_publications_more_than_ten_percent_apart_are_not_installed(tmp_path, monkeypatch):
    lines = GOOD.splitlines(keepends=True)
    two, four = b"".join(lines[:3]), b"".join(lines[:5])
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(two, 1), pub(four, 2), pub(two, 3)])
    for _ in range(3):
        with pytest.raises(RuntimeError):
            a.warm()
        assert a.csv_path.read_bytes() == kept(GOOD)
    assert [r for r, _, _ in a._shrunk] == [2]


def test_a_parse_failure_in_between_restarts_the_count(tmp_path, monkeypatch, clock):
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0), pub(SMALL, 1), pub(BAD_BODIES["html"], 2),
                                               pub(NEARLY, 3)])
    for _ in range(3):
        with pytest.raises(RuntimeError):
            a.warm()
        clock.t += sd.MIN_PUBLICATION_GAP_S
    assert a.csv_path.read_bytes() == kept(GOOD)
    assert [r for r, _, _ in a._shrunk] == [5]


def test_the_accept_rule_does_not_apply_to_a_file_that_fails_to_parse(tmp_path, monkeypatch):
    a = shrink_adapter(tmp_path, monkeypatch, [pub(GOOD, 0)] + [pub(BAD_BODIES["html"], n) for n in range(1, 8)])
    for _ in range(6):
        with pytest.raises(RuntimeError):
            a.warm()
    assert a.csv_path.read_bytes() == kept(GOOD)


def test_a_valid_cache_survives_a_broken_pack(tmp_path, monkeypatch):
    shutil.copy(FIXTURE, tmp_path / sd.CSV_NAME)
    (tmp_path / sd.META_NAME).write_text(json.dumps({"etag": '"k"', "last_modified": LAST_MODIFIED, "rows": 12}))
    monkeypatch.setattr(sd, "_CFG", None)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert (tmp_path / sd.CSV_NAME).read_bytes() == GOOD
    assert json.loads((tmp_path / sd.META_NAME).read_text())["etag"] == '"k"'


def test_a_cache_that_does_not_fit_the_pack_is_kept_and_a_download_replaces_it(tmp_path, monkeypatch):
    renamed = GOOD.replace(b"lat,", b"latitude,", 1)
    assert renamed != GOOD
    (tmp_path / sd.CSV_NAME).write_bytes(renamed)
    (tmp_path / sd.META_NAME).write_text(json.dumps({"etag": '"k"', "last_modified": LAST_MODIFIED, "rows": 12}))
    calls = []

    def down(url, dest, etag, last_modified):
        calls.append((etag, last_modified))
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", down)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert (tmp_path / sd.CSV_NAME).read_bytes() == kept(renamed)
    assert json.loads((tmp_path / sd.META_NAME).read_text())["etag"] == '"k"'
    assert calls == [(None, None)]
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False
    monkeypatch.setattr(sd, "_download", fake_download())
    a.warm()
    assert ids(a) == ["4100002", "4100001"]
