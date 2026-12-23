"""serve.context, serve.packs, serve.cities and the V2 wiring in serve/app.py: /context, /jurisdiction and /health.
Every test runs on the synthetic boundary file from test_resolver.py, or with none; serve.citydata is a fake, so
nothing reaches DataSF."""
import json
import sys
import threading
import types
from pathlib import Path

import pytest

from serve import packs
from serve.cities.base import unchecked
from serve.geo import resolver
from serve.tests import test_contracts
from serve.tests.test_resolver import (FAR_POINTS, REAL, REAL_POINTS, SYNTHETIC_POINTS, install, needs_real_file,
                                       synthetic_collection, timed)

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "contracts"
EXAMPLES = CONTRACTS / "examples"
V2_FIELDS = ("jurisdiction", "request_type", "filing", "pack_version")
LABELS = [c["label"] for c in json.loads((CONTRACTS / "categories.json").read_text())["classes"]]
PACK_TEXT = {p.stem: p.read_text() for p in (CONTRACTS / "jurisdictions").glob("*.json")}
client = test_contracts.client
validate = test_contracts.validate


def pack(pack_id):
    return json.loads(PACK_TEXT[pack_id])


def v1_body(label):
    return {**json.loads((EXAMPLES / "context.response.json").read_text()), "label": label}


@pytest.fixture(autouse=True)
def fresh_resolver():
    resolver.reset()
    yield
    resolver.reset()


@pytest.fixture()
def fake_v1(monkeypatch):
    calls = {"context": [], "warm": 0}
    module = types.ModuleType("serve.citydata")

    def get_context(label, lat, lng):
        calls["context"].append((label, lat, lng))
        return v1_body(label)

    def warm_cache():
        calls["warm"] += 1

    module.get_context = get_context
    module.warm_cache = warm_cache
    monkeypatch.setitem(sys.modules, "serve.citydata", module)
    return calls


@pytest.fixture()
def synthetic(monkeypatch, tmp_path):
    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    assert resolver.available()


@pytest.fixture()
def absent(monkeypatch, tmp_path):
    install(monkeypatch, tmp_path / "missing.geojson")
    assert not resolver.available()


def point(name):
    lat, lng, _ = SYNTHETIC_POINTS[name]
    return lat, lng


def get_context(label, name):
    from serve.context import get_context as v2_context

    return v2_context(label, *point(name))


def sf_fields(label):
    sf = pack("sf")
    entry = sf["types"][label]
    groups = json.loads((CONTRACTS / "work_groups.json").read_text())["labels"]
    return {
        "jurisdiction": {"id": "sf", "kind": "adapter_city", "name": "San Francisco", "county": "San Francisco",
                         "near_boundary": False},
        "request_type": {"name": entry["request_type"][0], "department": entry["department"][0],
                         "authority_group": groups[label], "live_check": entry["live_check"]},
        "filing": {"name": "SF311", "url": "https://sf311.org", "phone": None, "app": None,
                   "verified_on": sf["last_verified"]},
        "pack_version": sf["pack_version"],
    }


@pytest.mark.parametrize("name", ["la", "sf", "fontana", "open_ocean"])
def test_without_the_boundary_file_context_is_v1_unchanged(absent, fake_v1, name):
    body = get_context("graffiti", name)
    assert body == v1_body("graffiti")
    assert not set(V2_FIELDS) & set(body)
    assert fake_v1["context"] == [("graffiti", *point(name))]


def test_a_boundary_file_with_another_sha256_also_means_v1(monkeypatch, tmp_path, fake_v1):
    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection(), sha256="e" * 64)
    assert get_context("graffiti", "la") == v1_body("graffiti")


@pytest.mark.parametrize("label", LABELS)
def test_sf_golden_context_is_v1_plus_the_four_fields(synthetic, fake_v1, label):
    body = get_context(label, "sf")
    assert body == {**v1_body(label), **sf_fields(label)}
    assert list(body)[:len(v1_body(label))] == list(v1_body(label))
    validate(body, "context.response.schema.json")


def test_sf_county_points_outside_the_place_are_still_sf(synthetic, fake_v1):
    for name in ("sf_county_outside_the_place", "offshore_sf_within_the_buffer"):
        body = get_context("pavement_defect", name)
        assert body["jurisdiction"]["id"] == "sf" and {k: body[k] for k in v1_body("x")} == v1_body("pavement_defect")


@needs_real_file
def test_sf_golden_context_on_the_real_file(fake_v1):
    from serve.context import get_context as v2_context

    for lat, lng in ((37.7793, -122.4193), (37.8023, -122.4486), (37.8100, -122.3640)):
        assert v2_context("graffiti", lat, lng) == {**v1_body("graffiti"), **sf_fields("graffiti")}


def test_la_without_its_adapter_is_unchecked_with_the_la_pack(synthetic, fake_v1, monkeypatch):
    from serve.cities import ADAPTERS

    monkeypatch.delitem(ADAPTERS, "la", raising=False)
    body = get_context("graffiti", "la")
    validate(body, "context.response.schema.json")
    assert (body["nearby_checked"], body["nearby_open"], body["fix_time"], body["address"]) == (False, [], None, None)
    example = json.loads((EXAMPLES / "context.response.la.json").read_text())
    for field in ("jurisdiction", "request_type", "filing", "pack_version"):
        assert body[field] == example[field], field
    assert fake_v1["context"] == []


def test_context_goes_to_the_adapter_registered_for_the_pack(synthetic, fake_v1, monkeypatch):
    from serve.cities import ADAPTERS

    seen = []

    class FakeLA:
        id = "la"
        source_name = "MyLA311 open data"

        def context(self, label, lat, lng):
            seen.append((label, lat, lng))
            return {**v1_body(label), "address": "200 N Spring St"}

        def warm(self):
            return None

    monkeypatch.setitem(ADAPTERS, "la", FakeLA())
    body = get_context("graffiti", "la")
    assert seen == [("graffiti", *point("la"))] and body["address"] == "200 N Spring St"
    assert body["jurisdiction"]["id"] == "la" and body["pack_version"] == pack("la")["pack_version"]
    assert fake_v1["context"] == []


def test_the_generic_example_is_what_fontana_gets(synthetic, fake_v1):
    body = get_context("pavement_defect", "fontana")
    example = json.loads((EXAMPLES / "context.response.ca_generic.json").read_text())
    assert {k: v for k, v in body.items() if k != "data_as_of"} == {k: v for k, v in example.items()
                                                                    if k not in ("data_as_of", "report_writer_on")}
    assert fake_v1["context"] == []


@pytest.mark.parametrize("name", sorted(SYNTHETIC_POINTS))
@pytest.mark.parametrize("label", ["pavement_defect", "graffiti", "abandoned_vehicle", "sewer_flooding"])
def test_every_v2_body_follows_the_contract_and_never_invents_a_link(synthetic, fake_v1, name, label):
    body = get_context(label, name)
    validate(body, "context.response.schema.json")
    j = body["jurisdiction"]
    assert body["pack_version"] == pack(j["id"] if j["id"] in PACK_TEXT else "ca_generic")["pack_version"]
    url = body["filing"]["url"]
    assert url is None or f'"{url}"' in PACK_TEXT.get(j["id"], PACK_TEXT["ca_generic"])
    for value in (body["filing"]["phone"], body["filing"]["app"]):
        assert value is None or json.dumps(value) in PACK_TEXT.get(j["id"], PACK_TEXT["ca_generic"])


def test_filing_for_generic_places(synthetic):
    name_only = {"url": None, "phone": None, "app": None, "verified_on": None}
    places = {(p["kind"], p["name"]): p for p in pack("ca_generic")["places"]}
    fontana, sb = places[("city", "Fontana")], places[("county", "San Bernardino")]
    cases = {
        "fontana": {"name": "Fontana", "url": fontana["web"], "phone": fontana["phone"], "app": fontana["app"],
                    "verified_on": fontana["verified_on"]},
        "la_enclave": {"name": "Long Beach", **name_only},
        "unlisted_city": {"name": "Smallville", **name_only},
        "san_bernardino_unincorporated": {"name": "San Bernardino County", "url": sb["web"], "phone": sb["phone"],
                                          "app": sb["app"], "verified_on": sb["verified_on"]},
        "fresno_unincorporated": {"name": "Fresno County", **name_only},
        "open_ocean": {"name": "Outside California", **name_only},
    }
    assert places[("city", "Long Beach")]["web"] is None and places[("city", "Fresno")]["web"]
    for name, want in cases.items():
        assert packs.filing(resolver.resolve(*point(name)), "graffiti") == want, name


def test_a_city_resident_is_never_sent_to_the_county_page(synthetic):
    j = resolver.resolve(*point("unlisted_city"))
    assert j.county == "San Bernardino" and packs.filing(j, "graffiti")["url"] is None


def test_request_type_follows_the_pack_and_the_work_groups():
    assert packs.request_type("la", "graffiti") == json.loads((EXAMPLES / "context.response.la.json").read_text())["request_type"]
    assert packs.request_type("la", "abandoned_vehicle") is None
    assert packs.request_type("sd", "pavement_defect") == {"name": "Pothole", "department": None,
                                                           "authority_group": "streets", "live_check": True}
    for pack_id in ("ca_generic", "caltrans", "outside_ca"):
        assert packs.request_type(pack_id, "graffiti") is None


def test_a_label_the_city_does_not_handle_files_with_its_redirect_only(synthetic, monkeypatch):
    la = pack("la")
    redirect = la["not_handled"]["abandoned_vehicle"]["redirect"]
    j = resolver.resolve(*point("la"))
    assert packs.filing(j, "abandoned_vehicle") == {"name": redirect["name"], "url": redirect["url"],
                                                    "phone": redirect["phone"], "phone_label": "Inside Los Angeles",
                                                    "app": None, "verified_on": la["last_verified"]}
    no_link = json.loads(PACK_TEXT["la"])
    no_link["not_handled"]["abandoned_vehicle"]["redirect"] = {"name": "Call 311", "url": None, "phone": "311"}
    monkeypatch.setitem(packs.PACKS, "la", no_link)
    assert packs.filing(j, "abandoned_vehicle") == {"name": "Call 311", "url": None, "phone": "311",
                                                    "phone_label": "Inside Los Angeles", "app": None,
                                                    "verified_on": None}
    assert packs.filing(j, "graffiti")["app"] == la["channels"]["app_ios"]["name"]


def test_packs_load_every_pack_and_work_group():
    assert set(packs.PACKS) == set(PACK_TEXT)
    assert packs.WORK_GROUPS == json.loads((CONTRACTS / "work_groups.json").read_text())["labels"]
    for pack_id in PACK_TEXT:
        assert packs.pack_version(pack_id) == pack(pack_id)["pack_version"]
    assert packs.pack_version("outside_ca") == pack("ca_generic")["pack_version"]


def test_the_registry_holds_sf_and_generic_under_their_own_ids():
    from serve.cities import ADAPTERS

    assert {"sf", "la", "sd", "ca_generic"} <= set(ADAPTERS)
    for pack_id, adapter in ADAPTERS.items():
        assert adapter.id == pack_id and pack_id in packs.PACKS
        assert callable(adapter.context) and callable(adapter.warm) and isinstance(adapter.source_name, str)
    assert (ADAPTERS["sf"].source_name, ADAPTERS["ca_generic"].source_name) == ("DataSF", "")
    assert ADAPTERS["la"].source_name == "MyLA311 open data"


def test_the_sf_adapter_never_raises(monkeypatch):
    from serve.cities import ADAPTERS

    module = types.ModuleType("serve.citydata")

    def boom(label, lat, lng):
        raise RuntimeError("DataSF down")

    module.get_context = boom
    monkeypatch.setitem(sys.modules, "serve.citydata", module)
    body = ADAPTERS["sf"].context("graffiti", 37.78, -122.42)
    validate(body, "context.response.schema.json")
    assert (body["label"], body["nearby_checked"], body["nearby_open"], body["fix_time"]) == ("graffiti", False, [], None)


def test_an_unknown_label_or_point_off_the_map_is_a_value_error(synthetic, fake_v1):
    from serve.context import get_context as v2_context

    with pytest.raises(ValueError):
        v2_context("nope", 37.5, -122.5)
    with pytest.raises(ValueError):
        v2_context("graffiti", float("nan"), -122.5)


def test_app_context_sf_golden(client, synthetic):
    lat, lng = point("sf")
    r = client.get("/context", params={"label": "pavement_defect", "lat": lat, "lng": lng})
    assert r.status_code == 200
    assert r.json() == {**v1_body("pavement_defect"), **sf_fields("pavement_defect")}


@pytest.mark.parametrize("lat,lng,in_sf", [(37.7793, -122.4193, True), (34.05, -118.24, False)])
def test_app_context_without_the_file_is_v1_in_san_francisco_and_empty_elsewhere(client, absent, lat, lng, in_sf):
    r = client.get("/context", params={"label": "pavement_defect", "lat": lat, "lng": lng})
    assert r.status_code == 200
    expected = v1_body("pavement_defect") if in_sf else {**unchecked("pavement_defect"), "data_as_of": r.json()["data_as_of"]}
    assert r.json() == {**expected, "report_writer_on": in_sf}


def test_app_context_keeps_its_limits(client, synthetic, monkeypatch):
    import serve.app as appmod
    from serve.cities import ADAPTERS

    assert client.get("/context", params={"label": "nope", "lat": 37.5, "lng": -122.5}).status_code == 400
    assert client.get("/context", params={"label": "graffiti", "lat": "nan", "lng": -122.5}).status_code == 400
    release = threading.Event()

    class Stuck:
        id = "sf"
        source_name = "DataSF"

        def context(self, label, lat, lng):
            release.wait(30)
            return v1_body(label)

        def warm(self):
            return None

    monkeypatch.setitem(ADAPTERS, "sf", Stuck())
    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 0.2)
    try:
        r = client.get("/context", params={"label": "graffiti", "lat": 37.5, "lng": -122.5})
    finally:
        release.set()
    assert r.status_code == 200 and r.json()["nearby_checked"] is False and r.json()["nearby_open"] == []
    validate(r.json(), "context.response.schema.json")
    assert {k: r.json()[k] for k in V2_FIELDS} == sf_fields("graffiti")


def test_a_failing_adapter_still_returns_the_four_fields(client, synthetic, monkeypatch):
    from serve.cities import ADAPTERS

    class Broken:
        id = "sf"
        source_name = "DataSF"

        def context(self, label, lat, lng):
            raise RuntimeError("a bug, not a network error")

        def warm(self):
            return None

    monkeypatch.setitem(ADAPTERS, "sf", Broken())
    r = client.get("/context", params={"label": "graffiti", "lat": 37.5, "lng": -122.5})
    assert r.status_code == 200 and r.json()["nearby_checked"] is False
    assert {k: r.json()[k] for k in V2_FIELDS} == sf_fields("graffiti")


def test_an_adapter_value_error_keeps_the_four_fields_and_is_not_a_400(client, synthetic, monkeypatch):
    from serve.cities import ADAPTERS

    class HTMLInsteadOfJSON:
        id = "sf"
        source_name = "DataSF"

        def context(self, label, lat, lng):
            return json.loads("<html>")

        def warm(self):
            return None

    monkeypatch.setitem(ADAPTERS, "sf", HTMLInsteadOfJSON())
    r = client.get("/context", params={"label": "graffiti", "lat": 37.5, "lng": -122.5})
    assert r.status_code == 200 and r.json()["nearby_checked"] is False and r.json()["nearby_open"] == []
    validate(r.json(), "context.response.schema.json")
    assert {k: r.json()[k] for k in V2_FIELDS} == sf_fields("graffiti")


def test_without_the_file_a_v1_value_error_is_still_a_400(client, absent, monkeypatch):
    def bad(label, lat, lng):
        raise ValueError("unknown label")

    monkeypatch.setattr(sys.modules["serve.citydata"], "get_context", bad)
    r = client.get("/context", params={"label": "graffiti", "lat": 37.7793, "lng": -122.4193})
    assert r.status_code == 400


@pytest.mark.parametrize("lat,lng", FAR_POINTS)
def test_app_answers_far_and_polar_points_quickly(client, synthetic, lat, lng):
    r, seconds = timed(lambda: client.get("/jurisdiction", params={"lat": lat, "lng": lng}))
    assert seconds < 1.0 and r.status_code == 200 and r.json()["id"] == "outside_ca"
    r, seconds = timed(lambda: client.get("/context", params={"label": "graffiti", "lat": lat, "lng": lng}))
    assert seconds < 1.0 and r.status_code == 200
    assert r.json()["jurisdiction"]["id"] == "outside_ca" and r.json()["filing"]["url"] is None


def test_app_jurisdiction(client, synthetic):
    for name, (lat, lng, (pack_id, kind, label, county_name, near)) in SYNTHETIC_POINTS.items():
        r = client.get("/jurisdiction", params={"lat": lat, "lng": lng})
        assert r.status_code == 200, name
        assert r.json() == {"id": pack_id, "kind": kind, "name": label, "county": county_name, "near_boundary": near,
                            "boundaries_version": "geo-boundaries-v1"}, name


def test_app_jurisdiction_is_503_without_the_file(client, absent):
    r = client.get("/jurisdiction", params={"lat": 37.5, "lng": -122.5})
    assert r.status_code == 503
    assert r.json() == {"error": "jurisdiction_unavailable", "detail": "the boundary file is not loaded"}


OFF_THE_MAP = [{"lat": 91, "lng": -122.5}, {"lat": "nan", "lng": -122.5}, {"lat": 37.5, "lng": 181},
               {"lat": 37.5, "lng": "inf"}, {"lat": -91, "lng": -122.5}, {"lat": 37.5, "lng": -181}]
NOT_A_NUMBER = [{"lat": "abc", "lng": -122.5}, {"lat": 37.5, "lng": "abc"}, {"lat": 37.5}, {}]
CONTRACT_400 = {"error": "bad_request", "detail": "request does not match the API contract"}


@pytest.mark.parametrize("loaded", [True, False])
@pytest.mark.parametrize("params", OFF_THE_MAP)
def test_app_jurisdiction_off_the_map_is_the_bad_request_example(client, monkeypatch, tmp_path, loaded, params):
    install(monkeypatch, tmp_path / ("synthetic.geojson" if loaded else "missing.geojson"),
            synthetic_collection() if loaded else None)
    r = client.get("/jurisdiction", params=params)
    assert r.status_code == 400
    assert r.json() == json.loads((EXAMPLES / "jurisdiction.response.bad_request.json").read_text())
    validate(r.json(), JURISDICTION_SCHEMA)


@pytest.mark.parametrize("params", NOT_A_NUMBER)
def test_app_jurisdiction_without_numbers_is_the_contract_400(client, synthetic, params):
    r = client.get("/jurisdiction", params=params)
    assert r.status_code == 400 and r.json() == CONTRACT_400
    validate(r.json(), JURISDICTION_SCHEMA)


@pytest.mark.parametrize("params", OFF_THE_MAP)
def test_context_off_the_map_keeps_its_v1_400_shape(client, synthetic, params):
    r = client.get("/context", params={"label": "graffiti", **params})
    assert r.status_code == 400 and r.json() == {"detail": "bad context request"}
    r = client.get("/context", params={"label": "graffiti", "lat": "abc", "lng": -122.5})
    assert r.status_code == 400 and r.json() == CONTRACT_400


@needs_real_file
@pytest.mark.parametrize("lat,lng", FAR_POINTS)
def test_app_answers_far_and_polar_points_quickly_on_the_real_file(client, lat, lng):
    assert resolver.available()
    for path, params in (("/jurisdiction", {}), ("/context", {"label": "graffiti"})):
        r, seconds = timed(lambda: client.get(path, params={**params, "lat": lat, "lng": lng}))
        assert seconds < 1.0 and r.status_code == 200, path
        assert (r.json().get("jurisdiction") or r.json())["id"] == "outside_ca", path


def test_app_health_names_the_packs_that_answer_and_the_boundary_file(client, synthetic):
    body = client.get("/health").json()
    validate(body, "health.response.schema.json")
    assert sorted(body["jurisdictions"]) == ["ca_generic", "la", "sd", "sf"]
    assert body["boundaries_version"] == "geo-boundaries-v1"


def test_app_health_without_the_file_has_only_sf(client, absent):
    body = client.get("/health").json()
    validate(body, "health.response.schema.json")
    assert body["boundaries_version"] is None and body["jurisdictions"] == ["sf"]


def test_report_in_sf_still_gets_the_v1_context_and_la_never_reaches_the_writer(client, synthetic, monkeypatch):
    seen = []
    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report",
                        lambda body, context=None: seen.append(context) or json.loads((EXAMPLES / "report.response.json").read_text()))
    for name, status in (("sf", 200), ("la", 503)):
        lat, lng = point(name)
        body = test_contracts._report_body(client, chosen_label="graffiti",
                                           location={"lat": lat, "lng": lng, "address": None})
        r = client.post("/report", json=body)
        assert r.status_code == status, r.text
    assert seen == [v1_body("graffiti")]


@pytest.mark.parametrize("loaded", [True, False])
def test_startup_warms_sf_and_only_with_the_file_the_other_adapters(monkeypatch, tmp_path, fake_v1, loaded):
    import serve.app as appmod
    from serve.cities import ADAPTERS

    if loaded:
        install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    else:
        install(monkeypatch, tmp_path / "missing.geojson")
    warmed = []

    class Other:
        id = "la"
        source_name = "MyLA311 open data"

        def context(self, label, lat, lng):
            return v1_body(label)

        def warm(self):
            warmed.append("la")

    class Broken(Other):
        id = "sd"

        def warm(self):
            raise OSError("no network")

    monkeypatch.setitem(ADAPTERS, "la", Other())
    monkeypatch.setitem(ADAPTERS, "sd", Broken())
    appmod._warm_city_cache()
    assert fake_v1["warm"] == 1
    assert warmed == (["la"] if loaded else [])
    assert resolver.loaded_version() == ("geo-boundaries-v1" if loaded else None)


@needs_real_file
def test_real_file_context_for_every_kind(fake_v1):
    from serve.context import get_context as v2_context

    kinds = {}
    for lat, lng in ((34.0537, -118.2428), (34.0239, -118.1720), (36.7378, -119.7871), (32.5149, -117.0382)):
        body = v2_context("graffiti", lat, lng)
        validate(body, "context.response.schema.json")
        kinds[body["jurisdiction"]["kind"]] = body["jurisdiction"]["id"]
    assert kinds == {"adapter_city": "la", "ca_unincorporated": "ca_generic", "ca_city": "ca_generic",
                     "outside_ca": "outside_ca"}
    assert REAL.exists()


JURISDICTION_SCHEMA = "jurisdiction.response.schema.json"
JURISDICTION_KEYS = ["id", "kind", "name", "county", "near_boundary", "boundaries_version"]


def schema_for(example):
    """The schema an example follows, by its name: context.response.la.json -> context.response.schema.json."""
    stem = example.name.split(".response")[0] + ".response" if ".response" in example.name else example.stem
    return f"{stem}.schema.json"


@pytest.mark.parametrize("example", sorted(p.name for p in EXAMPLES.glob("*.json")))
def test_every_example_follows_its_schema(example):
    name = schema_for(EXAMPLES / example)
    assert (CONTRACTS / name).exists(), f"no schema {name} for contracts/examples/{example}"
    validate(json.loads((EXAMPLES / example).read_text()), name)


def test_the_jurisdiction_response_schema_is_valid_and_quotes_the_context_fields():
    from jsonschema import Draft202012Validator

    schema = json.loads((CONTRACTS / JURISDICTION_SCHEMA).read_text())
    Draft202012Validator.check_schema(schema)
    resolved = schema["$defs"]["resolved"]
    assert resolved["required"] == JURISDICTION_KEYS and resolved["additionalProperties"] is False
    context = json.loads((CONTRACTS / "context.response.schema.json").read_text())["properties"]["jurisdiction"]
    for key in context["required"]:
        assert resolved["properties"][key] == context["properties"][key], key
    assert resolved["properties"]["boundaries_version"]["type"] == "string"
    assert schema["$defs"]["unavailable"]["additionalProperties"] is False
    ok = json.loads((EXAMPLES / "jurisdiction.response.json").read_text())
    for bad in ({**ok, "boundaries_version": None}, {**ok, "extra": 1}, {k: v for k, v in ok.items() if k != "county"},
                {"error": "jurisdiction_unavailable"}, {"error": "other", "detail": "x"}, {"detail": "x"},
                {"error": "bad_request"}, {"error": "bad_request", "detail": "x", "extra": 1},
                {**ok, "error": "jurisdiction_unavailable", "detail": "x"}):
        with pytest.raises(AssertionError):
            validate(bad, JURISDICTION_SCHEMA)


def test_jurisdiction_responses_follow_the_schema(client, synthetic):
    for lat, lng, _ in [*SYNTHETIC_POINTS.values(), *((lat, lng, None) for lat, lng in FAR_POINTS)]:
        r = client.get("/jurisdiction", params={"lat": lat, "lng": lng})
        assert r.status_code == 200 and list(r.json()) == JURISDICTION_KEYS
        validate(r.json(), JURISDICTION_SCHEMA)


def test_the_jurisdiction_503_follows_the_schema_and_its_example(client, absent):
    r = client.get("/jurisdiction", params={"lat": 34.0537, "lng": -118.2428})
    assert r.status_code == 503
    validate(r.json(), JURISDICTION_SCHEMA)
    assert r.json() == json.loads((EXAMPLES / "jurisdiction.response.unavailable.json").read_text())


@needs_real_file
def test_real_jurisdiction_responses_follow_the_schema_and_the_example(client):
    for name, (lat, lng, (pack_id, kind, label, county_name, near)) in REAL_POINTS.items():
        r = client.get("/jurisdiction", params={"lat": lat, "lng": lng})
        assert r.status_code == 200, name
        validate(r.json(), JURISDICTION_SCHEMA)
        assert r.json() == {"id": pack_id, "kind": kind, "name": label, "county": county_name, "near_boundary": near,
                            "boundaries_version": resolver.BOUNDARIES_VERSION}, name
    la = REAL_POINTS["la_city_hall"]
    r = client.get("/jurisdiction", params={"lat": la[0], "lng": la[1]})
    assert r.json() == json.loads((EXAMPLES / "jurisdiction.response.json").read_text())


def test_the_app_types_spell_the_schema_literals():
    import re

    types_ts = (ROOT / "mobile" / "src" / "api" / "types.ts").read_text()
    schema = json.loads((CONTRACTS / JURISDICTION_SCHEMA).read_text())["$defs"]
    kinds = re.search(r"^export type JurisdictionKind = (.+);$", types_ts, flags=re.M).group(1)
    assert re.findall(r"'([a-z_]+)'", kinds) == schema["resolved"]["properties"]["kind"]["enum"]
    for name, branch in (("JurisdictionUnavailable", "unavailable"), ("JurisdictionBadRequest", "bad_request")):
        body = re.search(rf"^export type {name} = \{{(.+?)\}};$", types_ts, flags=re.M | re.S).group(1)
        assert re.search(r"error: '([a-z_]+)';", body).group(1) == schema[branch]["properties"]["error"]["const"]
    resolved = re.search(r"^export type JurisdictionResolved = \{(.+?)\};$", types_ts, flags=re.M | re.S).group(1)
    assert re.findall(r"^\s+([a-z_]+):", resolved, flags=re.M) == schema["resolved"]["required"]
