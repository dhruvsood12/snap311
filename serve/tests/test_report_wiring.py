"""POST /report and the jurisdiction resolver: docs/V2-MUST-LAND.md rows 1 and 2.

- A point with lat and lng is resolved from lat and lng alone, by serve.geo.resolver (the resolver GET /jurisdiction
  uses), and never from /context. San Francisco goes through v1, byte for byte. Any other place, a point outside
  California, and an unresolved point outside the app's v1 San Francisco check answer 503 report_unavailable "not yet
  available for this city" with no Anthropic client built, no city call and no rate-limit budget used, unless
  REPORT_V2_CITIES lists the place's pack id.
- A listed city goes through write_report with the jurisdiction, so its filing comes from the pack and any URL-like
  or phone-like piece of the model's text fails closed (serve.claude_report.contact_tokens).
- Missing lat or lng keeps v1 exactly.

Every test runs on the synthetic boundary file from test_resolver.py, or with none, so it runs the same with or without
the real file. serve.citydata is a fake and the Anthropic client is a stub: nothing reaches a city or the Claude API."""
import copy
import hashlib
import json
import logging
import re
import sys
import threading
import types
from pathlib import Path

import anthropic
import pytest
from fastapi.testclient import TestClient

from serve import claude_report as R
from serve import packs
from serve.geo import resolver
from serve.tests.test_contracts import validate
from serve.tests.test_report_v2 import V1_MESSAGES_SHA256, StubClient, report
from serve.tests.test_resolver import SYNTHETIC_POINTS, install, synthetic_collection

ROOT = Path(__file__).resolve().parents[2]
EXAMPLES = ROOT / "contracts" / "examples"
LA_PACK = json.loads((ROOT / "contracts" / "jurisdictions" / "la.json").read_text())
NOT_YET = {"error": "report_unavailable", "detail": "the report writer is not yet available for this city"}
DOWN = {"error": "report_unavailable", "detail": "the report writer is unavailable"}
V2_FIELDS = {"jurisdiction", "request_type", "filing", "pack_version"}
REAL_SF = (37.80124, -122.4477)
NOT_SF = ["la", "la_enclave", "la_unincorporated", "la_near_its_west_line", "sd_first_part", "sd_second_part",
          "fontana", "unlisted_city", "san_bernardino_unincorporated", "fresno_city", "fresno_unincorporated",
          "offshore_sd_county_within_the_buffer"]
OUTSIDE_CA = ["open_ocean", "just_over_the_land_border", "past_the_land_border", "no_county_at_all",
              "never_snapped_across_a_land_border"]
FAR = {"null_island": (0.0, 0.0), "sydney": (-33.0, 151.0), "north_pole": (90.0, 0.0)}
UNRESOLVED_OUTSIDE_SF = {"la_city_hall": (34.0537, -118.2428), "sd_city_admin": (32.7157, -117.1611),
                         "daly_city": (37.6879, -122.4702), "oakland": (37.8044, -122.2712),
                         "marin_headlands": (37.8270, -122.4990), "synthetic_sf": (37.5, -122.5),
                         "null_island": (0.0, 0.0)}
UNRESOLVED_IN_SF = {"lyon_st": REAL_SF, "city_hall": (37.7793, -122.4193), "county_line": (37.7081, -122.4489),
                    "yerba_buena": (37.8100, -122.3640)}


class Stub(StubClient):
    def __init__(self, parsed):
        super().__init__(parsed)
        self.closed = False

    def close(self):
        self.closed = True


class Made:
    """Every Anthropic client /report asks for: serve.claude_report._client calls, and the SDK class itself. With no
    answer set, none may be built."""

    def __init__(self, monkeypatch):
        self.answer = None
        self.built = []
        self.sdk = []
        monkeypatch.setattr(R, "_client", self._client)
        monkeypatch.setattr(anthropic, "Anthropic", self._sdk)

    def _client(self, timeout):
        self.built.append(timeout)
        if self.answer is None:
            raise AssertionError("no Anthropic client may be built")
        return Stub(self.answer)

    def _sdk(self, *args, **kwargs):
        self.sdk.append(sorted(kwargs))
        raise AssertionError("the SDK client is never built in these tests")


@pytest.fixture(autouse=True)
def fresh_resolver():
    resolver.reset()
    yield
    resolver.reset()


@pytest.fixture()
def synthetic(monkeypatch, tmp_path):
    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    assert resolver.available()


@pytest.fixture()
def absent(monkeypatch, tmp_path):
    install(monkeypatch, tmp_path / "missing.geojson")
    assert not resolver.available()


@pytest.fixture()
def city(monkeypatch):
    """serve.citydata as a fake: v1's example body for any label, each call recorded."""
    calls = []
    module = types.ModuleType("serve.citydata")

    def get_context(label, lat, lng):
        calls.append((label, lat, lng))
        return v1_context(label)

    module.get_context = get_context
    module.warm_cache = lambda: None
    monkeypatch.setitem(sys.modules, "serve.citydata", module)
    return calls


@pytest.fixture()
def made(monkeypatch):
    return Made(monkeypatch)


@pytest.fixture()
def api(monkeypatch, city, made):
    monkeypatch.setenv("CLASSIFIER", "stub")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.delenv(R.V2_FLAG, raising=False)
    for name in ("REPORT_LIMIT_PER_IP", "REPORT_LIMIT_GLOBAL", "REPORT_LIMIT_DAILY", "REPORT_LIMIT_PER_IP_HOURLY",
                 "REPORT_LIMIT_PER_IP_DAILY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setitem(sys.modules, "serve.claude_report", R)
    import serve.app as appmod

    monkeypatch.setattr(appmod, "ENV_PATH", Path("/nonexistent/snap311-tests-never-read-the-real.env"))
    appmod._report_hits.clear()
    yield TestClient(appmod.app)
    appmod._report_hits.clear()


@pytest.fixture()
def spies(monkeypatch):
    """The resolver's lookups, the /context calls /report makes, and write_report's arguments."""
    import serve.app as appmod

    seen = {"resolve": [], "context": [], "write": [], "contacts": []}
    resolve, context, write, contacts = resolver.resolve, appmod._context_or_fallback, R.write_report, R.contact_tokens

    def spy_resolve(lat, lng):
        seen["resolve"].append((lat, lng))
        return resolve(lat, lng)

    def spy_context(label, lat, lng, v2=True):
        seen["context"].append((label, lat, lng, v2))
        return context(label, lat, lng, v2=v2)

    def spy_write(request, context=None, **kwargs):
        seen["write"].append({"context": copy.deepcopy(context), **copy.deepcopy(kwargs)})
        return write(request, context=context, **kwargs)

    def spy_contacts(text, jurisdiction=None, address=None):
        seen["contacts"].append(jurisdiction)
        return contacts(text, jurisdiction, address)

    monkeypatch.setattr(resolver, "resolve", spy_resolve)
    monkeypatch.setattr(appmod, "_context_or_fallback", spy_context)
    monkeypatch.setattr(R, "write_report", spy_write)
    monkeypatch.setattr(R, "contact_tokens", spy_contacts)
    return seen


def v1_context(label):
    return {**json.loads((EXAMPLES / "context.response.json").read_text()), "label": label}


def body(lat=None, lng=None, **over):
    """test_report_v2's request, which V1_MESSAGES_SHA256 pins, at lat and lng."""
    cls = json.loads((EXAMPLES / "classify.response.json").read_text())
    out = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls, "language": "es",
           "chosen_label": None, "location": {"lat": lat, "lng": lng, "address": "3601 Lyon St"},
           "user_note": "Cars swerve around it"}
    out.update(over)
    return out


def at(name):
    lat, lng, _ = SYNTHETIC_POINTS[name]
    return lat, lng


def sha(messages):
    return hashlib.sha256(json.dumps(messages, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def only_call(made, stubs):
    assert len(made.built) == 1 and made.sdk == []
    [stub] = stubs
    assert stub.closed
    [call] = stub.calls
    return call


def capture_stubs(monkeypatch, made):
    stubs = []
    original = made._client

    def recording(timeout):
        stub = original(timeout)
        stubs.append(stub)
        return stub

    monkeypatch.setattr(R, "_client", recording)
    return stubs


def assert_no_call(made, spies, city):
    assert made.built == [] and made.sdk == []
    assert spies["context"] == [] and spies["write"] == [] and city == []


def no_budget_used():
    import serve.app as appmod

    return not any(appmod._report_hits.values())


@pytest.mark.parametrize("flag", ["", "la,sd,ca_generic,sf"])
@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_sf_sends_exactly_the_v1_messages_and_answers_the_v1_body(api, made, spies, city, monkeypatch, request, flag,
                                                                  boundaries):
    request.getfixturevalue(boundaries)
    monkeypatch.setenv(R.V2_FLAG, flag)
    made.answer = report("pavement_defect", "Copie este reporte en sf311.org.")
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(*REAL_SF)
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    call = only_call(made, stubs)
    assert call["messages"] == R.build_messages(sent_body, v1_context("pavement_defect"))
    assert sha(call["messages"]) == V1_MESSAGES_SHA256
    assert spies["context"] == [("pavement_defect", *REAL_SF, False)]
    assert city == [("pavement_defect", *REAL_SF)]
    assert spies["write"] == [{"context": v1_context("pavement_defect")}]
    assert spies["contacts"] == []
    assert not V2_FIELDS & set(r.json())
    assert r.json()["agency"] == R.AGENCY["pavement_defect"]
    validate(r.json(), "report.response.schema.json")
    assert spies["resolve"] == ([REAL_SF] if boundaries == "synthetic" else [])


@pytest.mark.parametrize("name", ["sf", "sf_county_outside_the_place", "offshore_sf_within_the_buffer"])
def test_every_point_the_resolver_calls_sf_takes_the_v1_path(api, synthetic, made, spies, city, monkeypatch, name):
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    lat, lng = at(name)
    sent_body = body(lat, lng)
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    assert only_call(made, stubs)["messages"] == R.build_messages(sent_body, v1_context("pavement_defect"))
    assert spies["resolve"] == [(lat, lng)] and spies["write"] == [{"context": v1_context("pavement_defect")}]
    assert not V2_FIELDS & set(r.json())


@pytest.mark.parametrize("key", [True, False], ids=["with_key", "without_key"])
@pytest.mark.parametrize("name", NOT_SF + OUTSIDE_CA)
def test_a_point_outside_sf_is_503_with_no_client_no_city_call_and_no_budget(api, synthetic, made, spies, city,
                                                                            monkeypatch, name, key):
    if not key:
        monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    lat, lng = at(name)
    r = api.post("/report", json=body(lat, lng, chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert spies["resolve"] == [(lat, lng)]
    assert_no_call(made, spies, city)
    assert no_budget_used()


@pytest.mark.parametrize("name", sorted(FAR))
def test_a_point_far_from_california_is_503_with_no_call(api, synthetic, made, spies, city, name):
    r = api.post("/report", json=body(*FAR[name]))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert_no_call(made, spies, city)


@pytest.mark.parametrize("name", sorted(UNRESOLVED_OUTSIDE_SF))
def test_without_the_boundary_file_a_point_outside_sf_is_503_with_no_call(api, absent, made, spies, city, name):
    r = api.post("/report", json=body(*UNRESOLVED_OUTSIDE_SF[name]))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert spies["resolve"] == []
    assert_no_call(made, spies, city)
    assert no_budget_used()


@pytest.mark.parametrize("name", sorted(UNRESOLVED_IN_SF))
def test_without_the_boundary_file_a_point_in_sf_keeps_v1(api, absent, made, spies, city, monkeypatch, name):
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    lat, lng = UNRESOLVED_IN_SF[name]
    sent_body = body(lat, lng)
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    assert only_call(made, stubs)["messages"] == R.build_messages(sent_body, v1_context("pavement_defect"))
    assert spies["write"] == [{"context": v1_context("pavement_defect")}]
    assert not V2_FIELDS & set(r.json())


@pytest.mark.parametrize("where", [REAL_SF, UNRESOLVED_OUTSIDE_SF["la_city_hall"], at("la")],
                         ids=["sf", "la", "synthetic_la"])
def test_a_resolver_that_fails_counts_as_unresolved_and_is_logged_by_class_only(api, synthetic, made, spies, city,
                                                                               monkeypatch, caplog, where):
    def broken(lat, lng):
        raise RuntimeError(f"boundary lookup failed at {lat}, {lng}")

    monkeypatch.setattr(resolver, "resolve", broken)
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    with caplog.at_level(logging.INFO, logger="snap311"):
        r = api.post("/report", json=body(*where))
    lines = [rec.getMessage() for rec in caplog.records if rec.name == "snap311"]
    assert "report could not resolve the point: RuntimeError" in lines
    assert not any(str(where[0]) in line or str(where[1]) in line for line in lines)
    if where == REAL_SF:
        assert r.status_code == 200 and only_call(made, stubs)["messages"] == R.build_messages(
            body(*where), v1_context("pavement_defect"))
    else:
        assert r.status_code == 503 and r.json() == NOT_YET
        assert_no_call(made, spies, city)


@pytest.mark.parametrize("location", [None, {"address": "3601 Lyon St"}, {"lat": 34.0537, "address": None},
                                      {"lng": -118.2428}, {}], ids=["null", "address_only", "lat_only", "lng_only",
                                                                    "empty"])
@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_missing_lat_or_lng_keeps_v1_exactly(api, made, spies, city, monkeypatch, request, location, boundaries):
    request.getfixturevalue(boundaries)
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(location=location)
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    assert only_call(made, stubs)["messages"] == R.build_messages(sent_body, None)
    assert spies["resolve"] == [] and spies["context"] == [] and city == []
    assert spies["write"] == [{"context": None}]
    assert not V2_FIELDS & set(r.json())


def test_a_body_without_location_keeps_v1_exactly(api, synthetic, made, spies, city, monkeypatch):
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body()
    del sent_body["location"]
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    assert only_call(made, stubs)["messages"] == R.build_messages(sent_body, None)
    assert spies["resolve"] == [] and spies["write"] == [{"context": None}]


def test_a_failed_context_never_decides_the_city(api, synthetic, made, spies, city, monkeypatch):
    import serve.app as appmod

    def empty(label, lat, lng, v2=True):
        spies["context"].append((label, lat, lng, v2))
        return appmod._empty_context(label)

    monkeypatch.setattr(appmod, "_context_or_fallback", empty)
    r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert spies["resolve"] == [at("la")]
    assert made.built == [] and spies["write"] == []


@pytest.mark.parametrize("ctx", ["empty", "claims_sf"])
def test_a_listed_city_keeps_its_jurisdiction_when_the_context_is_empty_or_wrong(api, synthetic, made, spies, city,
                                                                                 monkeypatch, ctx):
    import serve.app as appmod

    sf = {"id": "sf", "kind": "adapter_city", "name": "San Francisco", "county": "San Francisco",
          "near_boundary": False}

    def failed(label, lat, lng, v2=True):
        spies["context"].append((label, lat, lng, v2))
        out = appmod._empty_context(label)
        return {**out, "jurisdiction": sf} if ctx == "claims_sf" else out

    monkeypatch.setattr(appmod, "_context_or_fallback", failed)
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = report()
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(*at("la"), chosen_label="graffiti")
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    [write] = spies["write"]
    j = write["jurisdiction"]
    assert {k: j[k] for k in R.JURISDICTION_KEYS} == {"id": "la", "kind": "adapter_city", "name": "Los Angeles",
                                                       "county": "Los Angeles", "near_boundary": False}
    assert write["context"]["nearby_open"] == [] and (write["context"].get("jurisdiction") == sf) == (ctx == "claims_sf")
    assert only_call(made, stubs)["messages"] == R.build_messages_v2(sent_body, write["context"], j)
    assert r.json()["jurisdiction"]["id"] == "la" and spies["resolve"] == [at("la")]


def test_a_context_that_times_out_still_resolves_from_lat_and_lng(api, synthetic, made, spies, city, monkeypatch):
    import serve.app as appmod
    from serve.cities import ADAPTERS

    release, finished = threading.Event(), threading.Event()

    def stuck(label, lat, lng):
        release.wait(30)
        finished.set()
        return {}

    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 0.2)
    monkeypatch.setattr(ADAPTERS["la"], "context", stuck)
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = report()
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(*at("la"), chosen_label="graffiti")
    try:
        r = api.post("/report", json=sent_body)
        assert r.status_code == 200, r.text
        assert not finished.is_set()
    finally:
        release.set()
    [write] = spies["write"]
    assert write["context"]["nearby_checked"] is False and write["context"]["nearby_open"] == []
    assert write["jurisdiction"]["id"] == "la"
    assert only_call(made, stubs)["messages"] == R.build_messages_v2(sent_body, write["context"],
                                                                     write["jurisdiction"])
    assert spies["resolve"][0] == at("la")


def test_a_listed_city_runs_the_v2_writer_with_the_resolved_jurisdiction_and_the_pack_filing(api, synthetic, made,
                                                                                            spies, city,
                                                                                            monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = report()
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(*at("la"), chosen_label="graffiti")
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    out = r.json()
    validate(out, "report.response.schema.json")
    [write] = spies["write"]
    j = write["jurisdiction"]
    place = resolver.Boundaries(synthetic_collection()).resolve(*at("la"))
    assert {k: j[k] for k in R.JURISDICTION_KEYS} == place.to_contract()
    call = only_call(made, stubs)
    assert call["messages"] == R.build_messages_v2(sent_body, write["context"], j)
    prompt = call["messages"][0]["content"][1]["text"]
    assert "://" not in prompt and "213-473-3231" not in prompt
    assert spies["context"] == [("graffiti", *at("la"), True)] and city == []
    assert out["jurisdiction"] == place.to_contract()
    assert out["filing"] == packs.filing(place, "graffiti") == {
        "name": LA_PACK["channels"]["web"]["name"], "url": LA_PACK["channels"]["web"]["url"],
        "phone": LA_PACK["channels"]["phone"][0]["number"], "app": LA_PACK["channels"]["app_ios"]["name"],
        "verified_on": LA_PACK["last_verified"]}
    assert out["request_type"] == packs.request_type("la", "graffiti")
    assert out["agency"] == LA_PACK["types"]["graffiti"]["department"][0] != report().agency
    assert out["pack_version"] == LA_PACK["pack_version"]
    assert spies["contacts"] and all(c is j for c in spies["contacts"])


@pytest.mark.parametrize("leak", ["Visit www.evil-example.com today.", "Go to https://myla311.lacity.gov now.",
                                  "Call 213-555-0199 now.", f"Call {LA_PACK['channels']['phone'][1]['number']}.",
                                  "Write to help@evil-example.com."], ids=["www", "pack_url", "phone", "pack_phone",
                                                                            "email"])
@pytest.mark.parametrize("field", ["description", "next_steps"])
def test_a_listed_city_fails_closed_on_a_url_or_phone_in_the_model_text(api, synthetic, made, spies, city,
                                                                       monkeypatch, caplog, leak, field):
    monkeypatch.setenv(R.V2_FLAG, "la")
    answer = report()
    setattr(answer, field, f"{getattr(answer, field)} {leak}")
    made.answer = answer
    stubs = capture_stubs(monkeypatch, made)
    with caplog.at_level(logging.INFO, logger="snap311"):
        r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == DOWN
    only_call(made, stubs)
    assert "report failed: ReportContactMismatch: the text carried something URL-like or phone-like" in [
        rec.getMessage() for rec in caplog.records if rec.name == "snap311"]
    assert leak not in r.text and leak not in caplog.text


@pytest.mark.parametrize("flag, name", [("la", "sd_first_part"), ("la", "fontana"), ("la", "la_enclave"),
                                        ("sd", "la"), ("outside_ca", "open_ocean"), ("caltrans", "fontana"),
                                        ("sf", "la"), (" LA ", "la")])
def test_the_flag_opens_only_the_pack_it_lists(api, synthetic, made, spies, city, monkeypatch, flag, name):
    monkeypatch.setenv(R.V2_FLAG, flag)
    r = api.post("/report", json=body(*at(name), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert_no_call(made, spies, city)


def test_a_writer_that_says_unavailable_after_the_flag_check_is_still_not_yet(api, synthetic, made, spies, city,
                                                                             monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, "la")

    def closed(request, context=None, **kwargs):
        spies["write"].append(kwargs)
        raise R.ReportUnavailable("the report writer is not yet available for this city")

    monkeypatch.setattr(R, "write_report", closed)
    r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert made.built == [] and spies["write"][0]["jurisdiction"]["id"] == "la"


def test_the_unresolved_sf_check_is_the_apps_v1_check():
    import serve.app as appmod

    text = (ROOT / "mobile" / "src" / "place.ts").read_text()
    number = r"(-?\d+(?:\.\d+)?)"
    bounds = re.search(rf"SF_BOUNDS = \{{ south: {number}, north: {number}, west: {number}, east: {number} \}}", text)
    marin = re.search(rf"MARIN_HEADLANDS = \{{ south: {number}, east: {number} \}}", text)
    assert bounds and marin
    assert appmod.V1_SF_BOUNDS == tuple(float(x) for x in bounds.groups())
    assert appmod.V1_SF_MARIN_HEADLANDS == tuple(float(x) for x in marin.groups())
    assert "lat > MARIN_HEADLANDS.south && lng < MARIN_HEADLANDS.east" in text
    assert all(appmod._in_v1_sf(*p) for p in UNRESOLVED_IN_SF.values())
    assert not any(appmod._in_v1_sf(*p) for p in UNRESOLVED_OUTSIDE_SF.values())
