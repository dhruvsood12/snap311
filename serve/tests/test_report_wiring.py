"""POST /report and the jurisdiction resolver: docs/V2-MUST-LAND.md rows 1 and 2.

- A point with lat and lng is resolved from lat and lng alone, by serve.geo.resolver (the resolver GET /jurisdiction
  uses), and never from /context. San Francisco goes through v1, byte for byte. Any other place, a point outside
  California, and an unresolved point outside the app's v1 San Francisco check answer 503 report_unavailable "not yet
  available for this city" with no Anthropic client built, no city call and no rate-limit budget used, unless
  REPORT_V2_CITIES lists the place's pack id.
- A listed city goes through write_report with the jurisdiction, so its filing comes from the pack and any URL-like
  or phone-like piece of the model's text fails closed (serve.claude_report.contact_tokens).
- Missing lat or lng keeps v1 exactly.
- Defence in depth: an SF report drops any "jurisdiction" a context carries before write_report, so v1 runs with v1's
  bytes; a resolver answer that is not a resolver.Jurisdiction counts as unresolved; a resolver or flag-read failure
  warns once per class, whatever the point.

Every test runs on the synthetic boundary file from test_resolver.py, or with none, so it runs the same with or without
the real file. serve.citydata is a fake and the Anthropic client is a stub: nothing reaches a city or the Claude API."""
import copy
import hashlib
import json
import logging
import math
import operator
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
from serve.tests.test_resolver import SYNTHETIC_POINTS, county, install, place, square, synthetic_collection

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
DALY_CITY_IN_THE_BOX = (37.73, -122.47)
FALLBACK_LINE = ("no boundary file: /jurisdiction is 503, and /context and /report count only points inside the app's v1 "
                 "San Francisco box as San Francisco (scripts/fetch_boundaries.sh)")
RESOLVE_FAILED_LINE = "report could not resolve a point: RuntimeError; the v1 San Francisco box fallback is in effect for it"
RESOLVE_LINE = "report could not resolve a point: {}; the v1 San Francisco box fallback is in effect for it"
FLAG_LINE = "report could not read REPORT_V2_CITIES: RuntimeError"
EVERY_PACK = "la,sd,ca_generic,sf"
REAL_BOUNDARIES = resolver.BOUNDARIES_PATH
LA_JURISDICTION = {"id": "la", "kind": "adapter_city", "name": "Los Angeles", "county": "Los Angeles", "near_boundary": False}
SF_JURISDICTION = {"id": "sf", "kind": "adapter_city", "name": "San Francisco", "county": "San Francisco",
                   "near_boundary": False}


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
    monkeypatch.setattr(appmod, "_fallback_warned", set(), raising=False)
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


def snap311_lines(caplog):
    return [(rec.levelno, rec.getMessage()) for rec in caplog.records if rec.name == "snap311"]


def assert_no_point_logged(caplog, points):
    for lat, lng in points:
        assert str(lat) not in caplog.text and str(lng) not in caplog.text


def daly_city_collection():
    """The synthetic file with a made-up Daly City inside the app's v1 San Francisco box, listed before San Francisco,
    so the resolver answers Daly City there."""
    collection = synthetic_collection()
    ring = square(-122.50, 37.71, -122.45, 37.75)
    collection["features"][:0] = [county("06081", "San Mateo", ring), place("0617918", "Daly City", "06081", [ring])]
    return collection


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


SF_MESSAGES_BYTES_SHA256 = "bea9f2f00a266968b84cdfc9146eff68bef7f94fd1a60036bd9eaba9e97e2512"
SF_SETTINGS = {"model": "claude-opus-5-5", "max_tokens": 4096, "output_config": {"effort": "low"},
               "betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}


@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_the_whole_sf_report_request_is_pinned(api, made, spies, city, monkeypatch, request, boundaries):
    """Everything write_report hands the SDK for a San Francisco point, through POST /report: the messages as bytes,
    key order included, then every other argument, the output schema's class and the client's timeout. The values were
    recorded from main's code at dfd01a6. A new argument fails it too, so nothing under the report writer moves
    unnoticed."""
    request.getfixturevalue(boundaries)
    made.answer = report("pavement_defect", "Copie este reporte en sf311.org.")
    stubs = capture_stubs(monkeypatch, made)
    assert api.post("/report", json=body(*REAL_SF)).status_code == 200
    call = dict(only_call(made, stubs))
    messages = json.dumps(call.pop("messages"), ensure_ascii=False).encode()
    assert hashlib.sha256(messages).hexdigest() == SF_MESSAGES_BYTES_SHA256
    assert call.pop("output_format") is R.Report
    assert call == SF_SETTINGS
    assert made.built == [30.0]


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
def test_a_resolver_that_fails_counts_as_unresolved_and_warns_once_by_class_only(api, synthetic, made, spies, city,
                                                                                monkeypatch, caplog, where):
    def broken(lat, lng):
        raise RuntimeError(f"boundary lookup failed at {lat}, {lng}")

    monkeypatch.setattr(resolver, "resolve", broken)
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    with caplog.at_level(logging.INFO, logger="snap311"):
        replies = [api.post("/report", json=body(*where)) for _ in range(2)]
    assert snap311_lines(caplog) == [(logging.WARNING, RESOLVE_FAILED_LINE)]
    assert_no_point_logged(caplog, [where])
    if where == REAL_SF:
        assert [r.status_code for r in replies] == [200, 200] and len(made.built) == 2
        assert all(stub.calls[0]["messages"] == R.build_messages(body(*where), v1_context("pavement_defect"))
                   for stub in stubs)
    else:
        assert [(r.status_code, r.json()) for r in replies] == [(503, NOT_YET)] * 2
        assert_no_call(made, spies, city)


PRECEDENCE = {
    "loaded_not_sf_inside_the_box": ("daly_city", False, DALY_CITY_IN_THE_BOX, False),
    "loaded_sf_outside_the_box": ("synthetic", False, at("sf"), True),
    "unavailable_inside_the_box": ("absent", False, REAL_SF, True),
    "unavailable_outside_the_box": ("absent", False, UNRESOLVED_OUTSIDE_SF["la_city_hall"], False),
    "raises_inside_the_box": ("synthetic", True, REAL_SF, True),
    "raises_where_the_resolver_would_say_sf_outside_the_box": ("synthetic", True, at("sf"), False),
}


@pytest.mark.parametrize("case", sorted(PRECEDENCE))
def test_the_resolver_decides_whenever_it_answers_and_the_box_only_when_it_cannot(api, made, spies, city, monkeypatch,
                                                                                tmp_path, case):
    import serve.app as appmod

    boundaries, raises, where, v1 = PRECEDENCE[case]
    if boundaries == "absent":
        install(monkeypatch, tmp_path / "missing.geojson")
    else:
        install(monkeypatch, tmp_path / "file.geojson",
                daly_city_collection() if boundaries == "daly_city" else synthetic_collection())
    if raises:
        def broken(lat, lng):
            raise RuntimeError("boundary lookup failed")

        monkeypatch.setattr(resolver, "resolve", broken)
    if boundaries == "daly_city":
        answer = resolver.Boundaries(daly_city_collection()).resolve(*where)
        assert (answer.id, answer.kind, answer.name) == ("ca_generic", "ca_city", "Daly City")
        assert appmod._in_v1_sf(*where)
    if case == "loaded_sf_outside_the_box":
        assert not appmod._in_v1_sf(*where)
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    r = api.post("/report", json=body(*where))
    if v1:
        assert r.status_code == 200, r.text
        assert only_call(made, stubs)["messages"] == R.build_messages(body(*where), v1_context("pavement_defect"))
        assert spies["write"] == [{"context": v1_context("pavement_defect")}]
    else:
        assert r.status_code == 503 and r.json() == NOT_YET
        assert_no_call(made, spies, city)


def test_without_the_boundary_file_report_warns_once_and_logs_no_point(api, absent, made, spies, city, monkeypatch,
                                                                      caplog):
    made.answer = report("pavement_defect", "x")
    capture_stubs(monkeypatch, made)
    points = [REAL_SF, UNRESOLVED_OUTSIDE_SF["la_city_hall"], UNRESOLVED_OUTSIDE_SF["daly_city"], REAL_SF]
    with caplog.at_level(logging.INFO, logger="snap311"):
        codes = [api.post("/report", json=body(*p)).status_code for p in points]
    assert codes == [200, 503, 503, 200]
    assert snap311_lines(caplog) == [(logging.WARNING, FALLBACK_LINE)]
    assert_no_point_logged(caplog, points)


def test_the_startup_warning_is_the_one_warning(api, absent, made, spies, city, monkeypatch, caplog):
    import serve.app as appmod
    import serve.cities

    class Quiet:
        def warm(self):
            pass

    monkeypatch.setattr(serve.cities, "ADAPTERS", {"sf": Quiet()})
    with caplog.at_level(logging.INFO, logger="snap311"):
        appmod._warm_city_cache()
        r = api.post("/report", json=body(*UNRESOLVED_OUTSIDE_SF["la_city_hall"]))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert [line for line in snap311_lines(caplog) if line[0] >= logging.WARNING] == [(logging.WARNING, FALLBACK_LINE)]


@pytest.mark.parametrize("boundaries, version, answering", [("absent", None, ["sf"]),
                                                            ("synthetic", "geo-boundaries-v1",
                                                             ["ca_generic", "la", "sd", "sf"])])
def test_health_says_whether_the_boundary_data_loaded(api, made, spies, city, monkeypatch, request, boundaries,
                                                      version, answering):
    request.getfixturevalue(boundaries)
    made.answer = report("pavement_defect", "x")
    capture_stubs(monkeypatch, made)
    assert api.post("/report", json=body(*REAL_SF)).status_code == 200
    health = api.get("/health").json()
    validate(health, "health.response.schema.json")
    assert health["boundaries_version"] == version and sorted(health["jurisdictions"]) == answering


@pytest.mark.parametrize("missing", ["null", "absent_key"])
@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_no_location_keeps_v1_exactly(api, made, spies, city, monkeypatch, request, missing, boundaries):
    request.getfixturevalue(boundaries)
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(location=None)
    if missing == "absent_key":
        del sent_body["location"]
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    assert only_call(made, stubs)["messages"] == R.build_messages(sent_body, None)
    assert spies["resolve"] == [] and spies["context"] == [] and city == []
    assert spies["write"] == [{"context": None}]
    assert not V2_FIELDS & set(r.json())


@pytest.mark.parametrize("location", [{"lat": 34.0537, "address": None}, {"lng": -118.2428},
                                      {"lat": REAL_SF[0], "address": "3601 Lyon St"}, {"lng": REAL_SF[1], "address": None},
                                      {"address": "200 N Spring St, Los Angeles"}, {"address": "3601 Lyon St"},
                                      {"address": None}, {}],
                         ids=["la_lat_only", "la_lng_only", "sf_lat_only", "sf_lng_only", "la_address_only",
                              "sf_address_only", "null_address", "empty"])
@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_a_location_without_both_lat_and_lng_is_a_bad_request_and_never_reaches_a_writer(api, made, spies, city,
                                                                                        monkeypatch, request,
                                                                                        location, boundaries):
    request.getfixturevalue(boundaries)
    r = api.post("/report", json=body(location=location))
    assert r.status_code == 400
    assert r.json() == {"error": "bad_request", "detail": "location needs both lat and lng, or neither"}
    assert spies["resolve"] == []
    assert_no_call(made, spies, city)
    assert no_budget_used()


def test_the_app_never_sends_a_location_without_lat_and_lng():
    """mobile/src/api/types.ts, read from the file: ReportLocation has lat and lng as required numbers, and a report
    request's location is a ReportLocation or null (null is no location, which keeps v1), so the 400 for a location
    without both can never answer the app."""
    text = (ROOT / "mobile" / "src" / "api" / "types.ts").read_text()
    shape = re.search(r"export type ReportLocation = \{(.*?)\};", text, re.S)
    request_type = re.search(r"export type ReportRequest = \{(.*?)\};", text, re.S)
    assert shape and request_type, "ReportLocation or ReportRequest in mobile/src/api/types.ts changed shape"
    fields = dict(re.findall(r"^\s*(\w+\??)\s*:\s*([^;]+);", shape[1], re.M))
    assert fields.get("lat") == "number" and fields.get("lng") == "number", fields
    assert "lat?" not in fields and "lng?" not in fields
    location = dict(re.findall(r"^\s*(\w+\??)\s*:\s*([^;]+);", request_type[1], re.M))
    assert location.get("location") == "ReportLocation | null", location


@pytest.mark.parametrize("name", ["la", "sd_first_part"])
def test_a_typed_la_or_sd_address_the_app_placed_carries_its_point_and_never_reaches_the_sf_writer(api, synthetic, made,
                                                                                                    spies, city, name):
    """The app geocodes a typed address and keeps it only inside an enabled city (geocodeAddress in
    mobile/src/location.ts), then sends that point as location. A typed Los Angeles or San Diego address is resolved
    from its lat and lng like any other point, so it answers 503 not yet, never the v1 San Francisco writer."""
    lat, lng = at(name)
    r = api.post("/report", json=body(location={"lat": lat, "lng": lng, "address": "200 N Spring St"}))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert spies["resolve"] == [(lat, lng)]
    assert_no_call(made, spies, city)
    assert no_budget_used()


@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_no_location_with_a_typed_address_in_the_note_still_takes_the_v1_sf_writer(api, made, spies, city, monkeypatch,
                                                                                   request, boundaries):
    """Typed text the app could not place has no point, so the app sends location null with "Location: <address>." in
    user_note, and the server writes it as v1 San Francisco without asking the resolver. That is why the app sends such
    text only after the resident confirms it is in San Francisco (confirmText in mobile/src/components/AddressEntry.tsx,
    pinned in mobile/scripts/place.test.mjs). This test pins the server side of that contract."""
    request.getfixturevalue(boundaries)
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(location=None, user_note="Location: 200 N Spring St, Los Angeles.")
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    assert only_call(made, stubs)["messages"] == R.build_messages(sent_body, None)
    assert spies["resolve"] == [] and spies["context"] == [] and city == []
    assert spies["write"] == [{"context": None}]
    assert not V2_FIELDS & set(r.json())
    entry = (ROOT / "mobile" / "src" / "components" / "AddressEntry.tsx").read_text()
    assert entry.count("onUseText(") == 1 and "function confirmText(query: string) {" in entry
    assert "Yes, it's in San Francisco" in entry


def test_a_failed_context_never_decides_the_city(api, synthetic, made, spies, city, monkeypatch):
    import serve.app as appmod

    def empty(label, lat, lng, v2=True):
        spies["context"].append((label, lat, lng, v2))
        return appmod._empty_context(label)

    monkeypatch.setattr(appmod, "_context_or_fallback", empty)
    r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert spies["resolve"] == [at("la")]
    assert made.built == [] and spies["write"] == [] and spies["context"] == []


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
        "phone": LA_PACK["channels"]["phone"][0]["number"], "phone_label": LA_PACK["channels"]["phone"][0]["label"],
        "app": LA_PACK["channels"]["app_ios"]["name"],
        "verified_on": LA_PACK["last_verified"]}
    assert out["request_type"] == packs.request_type("la", "graffiti")
    assert out["agency"] == LA_PACK["types"]["graffiti"]["department"][0] != report().agency
    assert out["pack_version"] == LA_PACK["pack_version"]
    assert spies["contacts"] == [j] * len(R.TEXT_FIELDS)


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


@pytest.mark.parametrize("broken", ["v2_enabled", "v2_pack"])
def test_a_flag_read_that_raises_keeps_the_city_closed(api, synthetic, made, spies, city, monkeypatch, caplog, broken):
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = report()

    def raising(*args):
        raise RuntimeError("the flag could not be read")

    monkeypatch.setattr(R, broken, raising)
    with caplog.at_level(logging.INFO, logger="snap311"):
        replies = [api.post("/report", json=body(*at(name), chosen_label="graffiti"))
                   for name in ("la", "la_enclave", "sd_first_part", "la")]
    assert [(r.status_code, r.json()) for r in replies] == [(503, NOT_YET)] * 4
    assert_no_call(made, spies, city)
    assert snap311_lines(caplog) == [(logging.WARNING, FLAG_LINE)]


def test_a_writer_error_that_subclasses_report_unavailable_is_still_not_yet(api, synthetic, made, spies, city,
                                                                           monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, "la")

    class ClosedForThisCity(R.ReportUnavailable):
        pass

    def closed(request, context=None, **kwargs):
        spies["write"].append(kwargs)
        raise ClosedForThisCity("the report writer is not yet available for this city")

    monkeypatch.setattr(R, "write_report", closed)
    r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert made.built == [] and spies["write"][0]["jurisdiction"]["id"] == "la"


@pytest.mark.parametrize("named", ["ReportUnavailable", "report_unavailable"])
def test_only_the_report_unavailable_type_answers_not_yet(api, synthetic, made, spies, city, monkeypatch, named):
    monkeypatch.setenv(R.V2_FLAG, "la")
    impostor = type(named, (R.ReportError,), {})

    def failing(request, context=None, **kwargs):
        spies["write"].append(kwargs)
        raise impostor("a different failure")

    monkeypatch.setattr(R, "write_report", failing)
    r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == DOWN


def place_ts_rule():
    """inV1SanFranciscoBox as mobile/src/place.ts writes it, read from the file: SF_BOUNDS, MARIN_HEADLANDS, each comparison
    and the Marin Headlands exclusion, as a Python function. No number or operator here is a copy of the app's."""
    text = (ROOT / "mobile" / "src" / "place.ts").read_text()
    number = r"(-?\d+(?:\.\d+)?)"
    bounds = re.search(rf"export const SF_BOUNDS = \{{ south: {number}, north: {number}, west: {number}, east: {number} \}};",
                       text)
    marin = re.search(rf"const MARIN_HEADLANDS = \{{ south: {number}, east: {number} \}};", text)
    rule = re.search(r"export function inV1SanFranciscoBox\(lat: number, lng: number\) \{\s*return \((.*?)\);\s*\}", text, re.S)
    assert bounds and marin and rule, "inV1SanFranciscoBox in mobile/src/place.ts changed shape"
    named = dict(zip(("south", "north", "west", "east"), map(float, bounds.groups())))
    marin_south, marin_east = map(float, marin.groups())
    ops = {">=": operator.ge, "<=": operator.le, ">": operator.gt, "<": operator.lt}
    compare = re.compile(r"(lat|lng) (>=|<=|>|<) SF_BOUNDS\.(south|north|west|east)")
    exclude = re.compile(r"!\(lat (>=|<=|>|<) MARIN_HEADLANDS\.south && lng (>=|<=|>|<) MARIN_HEADLANDS\.east\)")
    clauses = compare.findall(rule[1])
    excluded = exclude.search(rule[1])
    rest = exclude.sub("", compare.sub("", rule[1])).replace("Number.isFinite(lat)", "").replace("Number.isFinite(lng)", "")
    assert excluded and sorted((v, k) for v, _, k in clauses) == [("lat", "north"), ("lat", "south"), ("lng", "east"),
                                                                  ("lng", "west")]
    assert rest.replace("&&", "").split() == [], "inV1SanFranciscoBox has a clause this test does not read"

    def in_sf(lat, lng):
        point = {"lat": lat, "lng": lng}
        return (math.isfinite(lat) and math.isfinite(lng)
                and all(ops[op](point[var], named[key]) for var, op, key in clauses)
                and not (ops[excluded[1]](lat, marin_south) and ops[excluded[2]](lng, marin_east)))

    return in_sf, (named["south"], named["north"], marin_south), (named["west"], named["east"], marin_east)


def test_the_unresolved_sf_check_is_the_apps_v1_check_read_from_place_ts():
    import serve.app as appmod

    in_sf, lats, lngs = place_ts_rule()
    steps = (-1e-6, 0.0, 1e-6)
    grid_lats = sorted({v + d for v in lats for d in steps} | {(lats[0] + lats[1]) / 2, lats[0] - 0.5, lats[1] + 0.5})
    grid_lngs = sorted({v + d for v in lngs for d in steps} | {(lngs[0] + lngs[1]) / 2, lngs[0] - 0.5, lngs[1] + 0.5})
    grid = [(lat, lng) for lat in grid_lats for lng in grid_lngs]
    assert [p for p in grid if appmod._in_v1_sf(*p) != in_sf(*p)] == []
    assert 0 < sum(in_sf(*p) for p in grid) < len(grid)
    assert all(in_sf(*p) for p in UNRESOLVED_IN_SF.values()) and in_sf(*DALY_CITY_IN_THE_BOX)
    assert not any(in_sf(*p) for p in UNRESOLVED_OUTSIDE_SF.values())


@pytest.mark.parametrize("forced", [LA_JURISDICTION, SF_JURISDICTION, {"id": "la"}, "la"],
                         ids=["la", "sf", "partial", "not_an_object"])
@pytest.mark.parametrize("boundaries", ["synthetic", "absent"])
def test_sf_drops_a_jurisdiction_the_context_carries_and_sends_the_v1_bytes(api, made, spies, city, monkeypatch, request,
                                                                          forced, boundaries):
    import serve.app as appmod

    request.getfixturevalue(boundaries)
    monkeypatch.setenv(R.V2_FLAG, EVERY_PACK)

    def carrying(label, lat, lng, v2=True):
        spies["context"].append((label, lat, lng, v2))
        return {**v1_context(label), "jurisdiction": copy.deepcopy(forced)}

    monkeypatch.setattr(appmod, "_context_or_fallback", carrying)
    made.answer = report("pavement_defect", "Copie este reporte en sf311.org.")
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(*REAL_SF)
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    call = only_call(made, stubs)
    assert call["messages"] == R.build_messages(sent_body, v1_context("pavement_defect"))
    assert sha(call["messages"]) == V1_MESSAGES_SHA256
    assert spies["context"] == [("pavement_defect", *REAL_SF, False)]
    assert spies["write"] == [{"context": v1_context("pavement_defect")}] and spies["contacts"] == []
    assert not V2_FIELDS & set(r.json()) and r.json()["agency"] == R.AGENCY["pavement_defect"]
    validate(r.json(), "report.response.schema.json")


class LooksLikeOne:
    """Every attribute and method of a resolver.Jurisdiction, without being one."""

    def __init__(self, pack_id):
        self.id, self.kind, self.name, self.county, self.near_boundary = pack_id, "adapter_city", "X", "X", False
        self.place_geoid, self.county_fips = None, None

    def to_contract(self):
        return {"id": self.id, "kind": self.kind, "name": self.name, "county": self.county,
                "near_boundary": self.near_boundary}


NOT_A_JURISDICTION = {"sf_lookalike": lambda: LooksLikeOne("sf"), "la_lookalike": lambda: LooksLikeOne("la"),
                      "dict": lambda: {"id": "sf"}, "none": lambda: None, "string": lambda: "sf"}


@pytest.mark.parametrize("answer", sorted(NOT_A_JURISDICTION))
@pytest.mark.parametrize("where", ["inside_the_box", "outside_the_box"])
def test_a_resolver_answer_that_is_not_a_jurisdiction_counts_as_unresolved(api, synthetic, made, spies, city,
                                                                           monkeypatch, caplog, answer, where):
    monkeypatch.setenv(R.V2_FLAG, EVERY_PACK)
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: NOT_A_JURISDICTION[answer]())
    made.answer = report("pavement_defect", "x")
    stubs = capture_stubs(monkeypatch, made)
    point = REAL_SF if where == "inside_the_box" else at("sf")
    with caplog.at_level(logging.INFO, logger="snap311"):
        r = api.post("/report", json=body(*point))
    assert snap311_lines(caplog) == [(logging.WARNING, RESOLVE_LINE.format("TypeError"))]
    if where == "inside_the_box":
        assert r.status_code == 200, r.text
        assert only_call(made, stubs)["messages"] == R.build_messages(body(*point), v1_context("pavement_defect"))
        assert spies["write"] == [{"context": v1_context("pavement_defect")}] and not V2_FIELDS & set(r.json())
    else:
        assert r.status_code == 503 and r.json() == NOT_YET
        assert_no_call(made, spies, city)


@pytest.mark.parametrize("kind", [ValueError, OSError, RuntimeError])
def test_a_failing_resolver_warns_once_for_its_class_across_different_points(api, synthetic, made, spies, city,
                                                                             monkeypatch, caplog, kind):
    def broken(lat, lng):
        raise kind(f"boundary lookup failed at {lat}, {lng}")

    monkeypatch.setattr(resolver, "resolve", broken)
    made.answer = report("pavement_defect", "x")
    capture_stubs(monkeypatch, made)
    points = [REAL_SF, UNRESOLVED_IN_SF["city_hall"], UNRESOLVED_OUTSIDE_SF["la_city_hall"], at("la")]
    with caplog.at_level(logging.INFO, logger="snap311"):
        codes = [api.post("/report", json=body(*p)).status_code for p in points]
    assert codes == [200, 200, 503, 503]
    assert snap311_lines(caplog) == [(logging.WARNING, RESOLVE_LINE.format(kind.__name__))]
    assert_no_point_logged(caplog, points)


def test_two_resolver_failure_classes_warn_once_each(api, synthetic, made, spies, city, monkeypatch, caplog):
    kinds = iter([ValueError, OSError, ValueError, OSError])

    def broken(lat, lng):
        raise next(kinds)("boundary lookup failed")

    monkeypatch.setattr(resolver, "resolve", broken)
    with caplog.at_level(logging.INFO, logger="snap311"):
        codes = [api.post("/report", json=body(*UNRESOLVED_OUTSIDE_SF[name])).status_code
                 for name in ("la_city_hall", "oakland", "sd_city_admin", "daly_city")]
    assert codes == [503] * 4
    assert snap311_lines(caplog) == [(logging.WARNING, RESOLVE_LINE.format("ValueError")),
                                     (logging.WARNING, RESOLVE_LINE.format("OSError"))]


ANY_FLAG = ["", "ca_generic", EVERY_PACK, "ca_generic,outside_ca,caltrans", "oakland,Oakland,alameda", "*"]


@pytest.mark.parametrize("flag", ANY_FLAG)
@pytest.mark.parametrize("name", ["fontana", "la_enclave", "san_bernardino_unincorporated", "la_unincorporated",
                                  "fresno_unincorporated"])
def test_no_flag_opens_the_writer_for_a_city_or_county_outside_the_three(api, synthetic, made, spies, city, monkeypatch,
                                                                         flag, name):
    monkeypatch.setenv(R.V2_FLAG, flag)
    lat, lng = at(name)
    r = api.post("/report", json=body(lat, lng, chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert_no_call(made, spies, city)
    assert no_budget_used()
    seen = api.get("/context", params={"label": "graffiti", "lat": lat, "lng": lng}).json()
    assert seen["jurisdiction"]["id"] == "ca_generic" and seen["report_writer_on"] is False
    assert seen["nearby_checked"] is False and seen["nearby_open"] == [] and seen["fix_time"] is None
    assert city == []


@pytest.mark.skipif(not REAL_BOUNDARIES.exists(), reason="the boundary file is not in serve/cache/")
@pytest.mark.parametrize("flag", ANY_FLAG)
@pytest.mark.parametrize("name, point, answer", [
    ("Oakland", (37.8044, -122.2712), ("ca_city", "Oakland")),
    ("Oakland, in the v1 box", (37.825, -122.341), ("ca_city", "Oakland")),
    ("Daly City, in the v1 box", (37.708, -122.45), ("ca_city", "Daly City")),
    ("unincorporated Alameda County", (37.6955, -122.0754), ("ca_unincorporated", "Alameda")),
    ("unincorporated East Los Angeles", (34.0239, -118.172), ("ca_unincorporated", "Los Angeles")),
])
def test_report_for_a_real_point_elsewhere_in_california_makes_no_claude_call_whatever_the_flag_holds(
        api, made, spies, city, monkeypatch, flag, name, point, answer):
    monkeypatch.setenv(R.V2_FLAG, flag)
    assert resolver.available()
    place = resolver.resolve(*point)
    assert (place.kind, place.name) == answer
    r = api.post("/report", json=body(*point, chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert_no_call(made, spies, city)
    assert no_budget_used()


def test_two_flag_read_failure_classes_warn_once_each(api, synthetic, made, spies, city, monkeypatch, caplog):
    monkeypatch.setenv(R.V2_FLAG, "la")
    kinds = iter([RuntimeError, OSError, RuntimeError, OSError])

    def raising(*args):
        raise next(kinds)("the flag could not be read")

    monkeypatch.setattr(R, "v2_enabled", raising)
    with caplog.at_level(logging.INFO, logger="snap311"):
        replies = [api.post("/report", json=body(*at(name), chosen_label="graffiti"))
                   for name in ("la", "la_enclave", "la", "la_enclave")]
    assert [(r.status_code, r.json()) for r in replies] == [(503, NOT_YET)] * 4
    assert_no_call(made, spies, city)
    assert snap311_lines(caplog) == [(logging.WARNING, FLAG_LINE),
                                     (logging.WARNING, "report could not read REPORT_V2_CITIES: OSError")]
