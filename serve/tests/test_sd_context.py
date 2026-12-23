"""/context for San Diego through serve.context and serve/app.py, on the recorded Get It Done fixture: no network."""
import logging
import shutil
import urllib.error

import pytest

from serve.cities import ADAPTERS, sd
from serve.geo import resolver
from serve.tests.test_context_v2 import (V2_FIELDS, client, fake_v1, fresh_resolver, pack, sf_fields, synthetic,
                                         v1_body, validate)
from serve.tests.test_sd_adapter import FIXTURE, LAST_MODIFIED, NOW, POINT

__all__ = ["client", "fake_v1", "fresh_resolver", "synthetic"]


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW)


@pytest.fixture(autouse=True)
def sd_offline(monkeypatch):
    def refuse(*a, **k):
        raise AssertionError("an SD test reached the network")

    monkeypatch.setattr(sd, "_open", refuse)


@pytest.fixture()
def sd_city_hall(synthetic, monkeypatch, tmp_path):
    def download(url, dest, etag, last_modified):
        shutil.copy(FIXTURE, dest)
        return {"etag": None, "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", download)
    adapter = sd.SDAdapter(cache_dir=tmp_path)
    adapter.warm()
    monkeypatch.setitem(ADAPTERS, "sd", adapter)
    j = resolver.Jurisdiction("sd", "adapter_city", "San Diego", "San Diego", False, None, None)
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: j)
    return adapter


def test_context_dispatches_to_sd_and_adds_the_four_fields(sd_city_hall, fake_v1):
    from serve.context import get_context

    body = get_context("pavement_defect", *POINT)
    validate(body, "context.response.schema.json")
    assert fake_v1["context"] == []
    assert body["nearby_checked"] is True and len(body["nearby_open"]) == 2
    assert body["jurisdiction"] == {"id": "sd", "kind": "adapter_city", "name": "San Diego", "county": "San Diego",
                                    "near_boundary": False}
    assert body["request_type"]["live_check"] is True
    assert body["filing"]["name"] and body["pack_version"] == pack("sd")["pack_version"]


def test_app_context_for_san_diego_city_hall(client, sd_city_hall, fake_v1):
    r = client.get("/context", params={"label": "pavement_defect", "lat": POINT[0], "lng": POINT[1]})
    assert r.status_code == 200
    body = r.json()
    assert body["jurisdiction"]["id"] == "sd" and body["nearby_checked"] is True
    assert set(V2_FIELDS) <= set(body)
    assert fake_v1["context"] == []


def test_app_context_names_the_san_diego_curb_ramp_request_type(client, sd_city_hall, fake_v1):
    r = client.get("/context", params={"label": "curb_ramp_defect", "lat": POINT[0], "lng": POINT[1]})
    assert r.status_code == 200
    body = r.json()
    assert body["jurisdiction"]["id"] == "sd"
    assert body["request_type"]["name"] == "Pavement Maintenance / DAMAGED CURB"


def test_an_sd_failure_keeps_the_four_fields(client, sd_city_hall, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("sd is down")

    monkeypatch.setattr(sd_city_hall, "context", boom)
    r = client.get("/context", params={"label": "pavement_defect", "lat": POINT[0], "lng": POINT[1]})
    assert r.status_code == 200
    body = r.json()
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["jurisdiction"]["id"] == "sd"
    assert all(body[k] is not None for k in ("jurisdiction", "request_type", "filing", "pack_version"))


def test_an_sd_value_error_keeps_the_four_fields_and_is_not_a_400(client, sd_city_hall, monkeypatch):
    def bad(*a, **k):
        raise ValueError("not json")

    monkeypatch.setattr(sd_city_hall, "context", bad)
    r = client.get("/context", params={"label": "pavement_defect", "lat": POINT[0], "lng": POINT[1]})
    assert r.status_code == 200
    body = r.json()
    validate(body, "context.response.schema.json")
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["jurisdiction"]["id"] == "sd" and body["pack_version"] == pack("sd")["pack_version"]
    assert all(body[k] is not None for k in V2_FIELDS)


def test_a_failing_sd_answer_keeps_the_four_fields(client, sd_city_hall, monkeypatch):
    def broken(*a, **k):
        raise RuntimeError("a bug in the index")

    monkeypatch.setattr(sd_city_hall, "context", broken)
    r = client.get("/context", params={"label": "pavement_defect", "lat": POINT[0], "lng": POINT[1]})
    assert r.status_code == 200
    body = r.json()
    validate(body, "context.response.schema.json")
    assert body["nearby_checked"] is False and body["nearby_open"] == []
    assert body["jurisdiction"]["id"] == "sd" and body["pack_version"] == pack("sd")["pack_version"]
    assert all(body[k] is not None for k in V2_FIELDS)


def test_a_cold_sd_adapter_is_unchecked_with_the_four_fields(synthetic, fake_v1, monkeypatch, tmp_path):
    from serve.context import get_context

    monkeypatch.setitem(ADAPTERS, "sd", sd.SDAdapter(cache_dir=tmp_path))
    j = resolver.Jurisdiction("sd", "adapter_city", "San Diego", "San Diego", False, None, None)
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: j)
    body = get_context("pavement_defect", *POINT)
    assert body["nearby_checked"] is False
    assert body["jurisdiction"]["id"] == "sd" and body["pack_version"] == pack("sd")["pack_version"]


def test_sf_is_unchanged(client, synthetic):
    r = client.get("/context", params={"label": "pavement_defect", "lat": 37.5, "lng": -122.5})
    assert r.status_code == 200
    body = r.json()
    assert {k: body[k] for k in V2_FIELDS} == sf_fields("pavement_defect")
    assert body["label"] == "pavement_defect"


@pytest.mark.parametrize("works", [True, False])
def test_startup_logs_sd_warmed_only_when_the_warm_works(synthetic, fake_v1, monkeypatch, tmp_path, caplog, works):
    import serve.app as appmod
    import serve.cities as cities

    def download(url, dest, etag, last_modified):
        if not works:
            raise urllib.error.URLError("down")
        shutil.copy(FIXTURE, dest)
        return {"etag": None, "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", download)
    monkeypatch.setattr(cities, "ADAPTERS", {"sd": sd.SDAdapter(cache_dir=tmp_path)})
    with caplog.at_level(logging.INFO, logger="snap311"):
        appmod._warm_city_cache()
    said = [r.getMessage() for r in caplog.records if r.name == "snap311"]
    assert ("sd city cache warmed" in said) is works
    assert any(m.startswith("sd city cache warm-up skipped") for m in said) is (not works)
