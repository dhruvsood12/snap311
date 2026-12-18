import io
import json
import shutil
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from serve.cities import sd

FIXTURE = Path(__file__).parent / "fixtures" / "sd" / "open_requests.csv"
NOW = datetime(2026, 12, 17, 12, 0, 0)
POINT = (32.7157, -117.1611)
LAST_MODIFIED = "Thu, 17 Dec 2026 10:00:00 GMT"


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW)


def fake_download(calls=None, status=200):
    def _dl(url, dest, etag, last_modified):
        if calls is not None:
            calls.append((url, etag, last_modified))
        if status == 304:
            return None
        shutil.copy(FIXTURE, dest)
        return {"etag": '"abc"', "last_modified": LAST_MODIFIED}

    return _dl


@pytest.fixture
def adapter(tmp_path, monkeypatch):
    monkeypatch.setattr(sd, "_download", fake_download())
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    return a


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
    a.warm()
    assert a.context("pavement_defect", *POINT)["nearby_checked"] is False


def test_failed_download_uses_existing_cache(tmp_path, monkeypatch):
    shutil.copy(FIXTURE, tmp_path / sd.CSV_NAME)

    def boom(*a):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(sd, "_download", boom)
    a = sd.SDAdapter(cache_dir=tmp_path)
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
    header = FIXTURE.read_text().splitlines()[0]
    rows = [f"X{i},Pothole,,Street,New,2026-12-{10 + i:02d} 08:00:00,,32.7157,-117.1611,a" for i in range(7)]
    src = tmp_path / "many_rows.txt"
    src.write_text("\n".join([header] + rows) + "\n")

    def dl(url, dest, etag, lm):
        shutil.copy(src, dest)
        return {"etag": None, "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", dl)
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
    schema = json.loads((Path(__file__).parents[2] / "contracts" / "context.response.schema.json").read_text())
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

    path = Path(__file__).parents[2] / "scripts" / "gen_sd_fix_times.py"
    spec = importlib.util.spec_from_file_location("gen_sd_fix_times", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    evidence = json.loads(mod.SRC.read_text())
    assert mod.build(evidence) == json.loads(sd.FIX_TIMES_PATH.read_text())


def test_items_carry_public_id_and_no_address(adapter):
    items = adapter.context("pavement_defect", *POINT)["nearby_open"]
    assert [i["service_request_id"] for i in items] == ["S2", "S1"]
    assert all(i["address"] is None for i in items)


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


class FakeResponse:
    def __init__(self, body, headers=None, status=200):
        self._io = io.BytesIO(body)
        self.headers = headers or {}
        self.status = status

    def read(self, n=-1):
        return self._io.read(n)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


GOOD = FIXTURE.read_bytes()


def patch_urlopen(monkeypatch, response=None, error=None, seen=None):
    def fake(req, timeout=None, context=None):
        if seen is not None:
            seen.append((req, timeout, context))
        if error:
            raise error
        return response

    monkeypatch.setattr(sd.urllib.request, "urlopen", fake)


def test_download_sends_conditional_headers(tmp_path, monkeypatch):
    seen = []
    patch_urlopen(monkeypatch, FakeResponse(GOOD, {"ETag": '"e1"', "Last-Modified": LAST_MODIFIED}), seen=seen)
    dest = tmp_path / "f.dat"
    info = sd._download("https://example.invalid/f", dest, '"old"', "Wed, 16 Dec 2026 10:00:00 GMT")
    req = seen[0][0]
    assert req.get_header("If-none-match") == '"old"'
    assert req.get_header("If-modified-since") == "Wed, 16 Dec 2026 10:00:00 GMT"
    assert seen[0][2] is not None
    assert info == {"etag": '"e1"', "last_modified": LAST_MODIFIED}
    assert dest.read_bytes() == GOOD
    assert not dest.with_suffix(".part").exists()


def test_download_no_headers_when_unknown(tmp_path, monkeypatch):
    seen = []
    patch_urlopen(monkeypatch, FakeResponse(GOOD), seen=seen)
    sd._download("https://example.invalid/f", tmp_path / "f.dat", None, None)
    assert seen[0][0].get_header("If-none-match") is None
    assert seen[0][0].get_header("If-modified-since") is None


def test_download_304_returns_none_and_keeps_file(tmp_path, monkeypatch):
    dest = tmp_path / "f.dat"
    dest.write_bytes(GOOD)
    err = urllib.error.HTTPError("https://example.invalid/f", 304, "Not Modified", {}, None)
    patch_urlopen(monkeypatch, error=err)
    assert sd._download("https://example.invalid/f", dest, '"e"', None) is None
    assert dest.read_bytes() == GOOD


def test_download_other_http_error_raises(tmp_path, monkeypatch):
    err = urllib.error.HTTPError("https://example.invalid/f", 500, "boom", {}, None)
    patch_urlopen(monkeypatch, error=err)
    with pytest.raises(urllib.error.HTTPError):
        sd._download("https://example.invalid/f", tmp_path / "f.dat", None, None)


BAD_BODIES = {
    "html": b"<html><body>maintenance</body></html>",
    "empty": b"",
    "renamed_column": GOOD.replace(b"date_requested", b"requested_on", 1),
    "header_only": GOOD.splitlines(keepends=True)[0],
}


@pytest.mark.parametrize("name", sorted(BAD_BODIES))
def test_invalid_download_keeps_old_file_and_index(name, adapter, monkeypatch):
    before = adapter.csv_path.read_bytes()
    monkeypatch.undo()
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW)
    patch_urlopen(monkeypatch, FakeResponse(BAD_BODIES[name], {"ETag": '"new"'}))
    adapter.warm()
    assert adapter.csv_path.read_bytes() == before
    assert not adapter.csv_path.with_suffix(".part").exists()
    assert adapter.context("pavement_defect", *POINT)["nearby_checked"] is True


def test_concurrent_warm_is_serialized(tmp_path, monkeypatch):
    import threading
    import time

    active = []
    peak = []

    def slow(url, dest, etag, lm):
        active.append(1)
        peak.append(len(active))
        time.sleep(0.05)
        shutil.copy(FIXTURE, dest)
        active.pop()
        return {"etag": None, "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", slow)
    a = sd.SDAdapter(cache_dir=tmp_path)
    threads = [threading.Thread(target=a.warm) for _ in range(3)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert max(peak) == 1


REAL_PACIFIC_NOW = sd._pacific_now


def test_registry_holds_the_sd_adapter_under_its_id():
    from serve.cities import ADAPTERS

    assert isinstance(ADAPTERS["sd"], sd.SDAdapter)
    assert ADAPTERS["sd"].id == "sd" and "sd" in sd.packs.PACKS


def test_the_pack_comes_from_serve_packs():
    assert sd._PACK is sd.packs.PACKS["sd"]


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


def test_us_pacific_fallback_agrees_with_zoneinfo_through_the_year():
    zoneinfo = pytest.importorskip("zoneinfo")
    try:
        real = zoneinfo.ZoneInfo(sd.TZ_NAME)
    except zoneinfo.ZoneInfoNotFoundError:
        pytest.skip("no tz database")
    fallback = sd._UsPacific()
    step = timedelta(hours=7)
    t = datetime(2024, 1, 1, tzinfo=timezone.utc)
    while t < datetime(2028, 1, 1, tzinfo=timezone.utc):
        assert t.astimezone(fallback).utcoffset() == t.astimezone(real).utcoffset()
        t += step


def test_tls_context_uses_certifi_when_importable(monkeypatch):
    import sys
    import types

    seen = {}
    fake = types.ModuleType("certifi")
    fake.where = lambda: "/certifi/cacert.pem"
    monkeypatch.setitem(sys.modules, "certifi", fake)
    monkeypatch.setattr(sd.ssl, "create_default_context", lambda **kw: seen.update(kw) or "ctx")
    assert sd._ssl_context() == "ctx"
    assert seen == {"cafile": "/certifi/cacert.pem"}


def test_tls_context_falls_back_to_the_default_without_certifi(monkeypatch):
    import sys

    seen = []
    monkeypatch.setitem(sys.modules, "certifi", None)
    monkeypatch.setattr(sd.ssl, "create_default_context", lambda **kw: seen.append(kw) or "default")
    assert sd._ssl_context() == "default"
    assert seen == [{}]
