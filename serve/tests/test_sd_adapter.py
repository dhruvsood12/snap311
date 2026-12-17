import json
import shutil
import urllib.error
from datetime import datetime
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


def test_index_holds_only_four_fields(adapter):
    for entries in adapter._index.values():
        for entry in entries:
            assert len(entry) == 4
            assert isinstance(entry[0], str) and isinstance(entry[3], datetime)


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
                                       "scope": "citywide, last 12 months, closed cases"}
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
