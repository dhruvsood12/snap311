"""GET /context when no city can be named for the point: without the boundary file (issue #222), or when a lookup fails.
Without the file, serve/app.py asks San Francisco's data service only about a point inside the app's v1 San Francisco
box. Any other point answers as a place Fixline has no city data for, and nothing is sent to any city. After a failed
lookup, no city is asked at all. serve.citydata and the adapters are the real ones here: only the function each one
sends its requests through is a recorder, so a request from any of them is seen."""
import urllib.parse

import pytest
from fastapi.testclient import TestClient

from serve import citydata
from serve.cities import ADAPTERS, la, sd
from serve.geo import resolver
from serve.tests.test_contracts import validate
from serve.tests.test_resolver import install, synthetic_collection

LA_SOQL = la._soql
CITY_HALL_SF = (37.7793, -122.4193)
OUTSIDE_THE_BOX = {"los_angeles": (34.0537, -118.2428), "san_diego": (32.7157, -117.1611), "oakland": (37.8044, -122.2712),
                   "daly_city": (37.6879, -122.4702), "marin_headlands": (37.8270, -122.4990), "null_island": (0.0, 0.0)}
OFF_THE_MAP = [(91, 0), (-91, -122.42), (37.78, 181), (37.78, -181), ("nan", -122.42), (37.78, "nan"), ("inf", -122.42),
               (37.78, "-inf")]


@pytest.fixture()
def recorded(monkeypatch):
    """Every request a city module tries to send, as its decoded URL. None is sent."""
    urls = []

    def record(req, timeout):
        urls.append(urllib.parse.unquote_plus(req.full_url))
        raise OSError("recorded, not sent")

    monkeypatch.setattr(citydata, "_urlopen", record)
    monkeypatch.setattr(citydata, "_refresh_async", lambda label: urls.append(f"{citydata.API} fix times for {label}"))
    monkeypatch.setattr(la, "_soql", LA_SOQL)
    monkeypatch.setattr(la, "_urlopen", record)
    monkeypatch.setattr(sd, "_open", record)
    yield urls
    resolver.reset()


@pytest.fixture()
def sent(recorded, monkeypatch, tmp_path):
    """recorded, on a server with no boundary file."""
    install(monkeypatch, tmp_path / "missing.geojson")
    assert not resolver.available()
    return recorded


@pytest.fixture()
def api():
    import serve.app as appmod

    return TestClient(appmod.app)


def ask(api, lat, lng):
    return api.get("/context", params={"label": "graffiti", "lat": lat, "lng": lng})


@pytest.mark.parametrize("place", sorted(OUTSIDE_THE_BOX))
def test_without_the_file_a_point_outside_san_francisco_is_sent_to_no_city(sent, api, place):
    r = ask(api, *OUTSIDE_THE_BOX[place])
    assert sent == []
    assert r.status_code == 200
    body, unsupported = r.json(), ADAPTERS["ca_generic"].context("graffiti", 0.0, 0.0)
    validate(body, "context.response.schema.json")
    assert {k: body[k] for k in unsupported if k != "data_as_of"} == {k: v for k, v in unsupported.items()
                                                                     if k != "data_as_of"}
    assert "jurisdiction" not in body and "filing" not in body


def test_without_the_file_a_san_francisco_point_still_asks_datasf(sent, api):
    r = ask(api, *CITY_HALL_SF)
    assert r.status_code == 200
    assert len([url for url in sent if url.startswith(citydata.API) and "37.7793" in url and "-122.4193" in url]) == 2


@pytest.mark.parametrize("lat,lng", OFF_THE_MAP)
def test_without_the_file_a_point_off_the_map_is_a_400_and_sent_to_no_city(sent, api, lat, lng):
    r = ask(api, lat, lng)
    assert sent == []
    assert r.status_code == 400 and r.json() == {"detail": "bad context request"}


@pytest.mark.parametrize("where", [CITY_HALL_SF, OUTSIDE_THE_BOX["los_angeles"], OUTSIDE_THE_BOX["san_diego"]],
                         ids=["san_francisco", "los_angeles", "san_diego"])
def test_a_lookup_that_fails_with_the_file_loaded_asks_no_city(recorded, api, monkeypatch, tmp_path, where):
    def broken(lat, lng):
        raise RuntimeError("boundary lookup failed")

    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    assert resolver.available()
    monkeypatch.setattr(resolver, "resolve", broken)
    r = ask(api, *where)
    assert recorded == []
    assert r.status_code == 200 and r.json()["nearby_checked"] is False and r.json()["fix_time"] is None
