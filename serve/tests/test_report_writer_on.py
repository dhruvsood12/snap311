"""GET /context's report_writer_on: whether the report writer is turned on for the point's city (issue #241).

- Outside San Francisco it is serve.app._report_v2_open, the check POST /report makes before it answers "not yet
  available for this city", so the two never disagree. In San Francisco it is always true.
- It says nothing about the API key: a keyless server gives the same answers, and its /report stays the writer-down 503.
- It is on every /context body, a failed or timed-out city call included, and never in the context /report hands to
  write_report.

The fixtures are test_report_wiring's: a synthetic boundary file or none, a fake serve.citydata and a stubbed Anthropic
client, so nothing reaches a city or the Claude API."""
import json
import sys
from pathlib import Path

import pytest

from serve import claude_report as R
from serve.tests.test_contracts import SCHEMAS, validate
from serve.tests.test_report_v2 import report
from serve.tests.test_report_wiring import (DOWN, NOT_YET, REAL_SF, UNRESOLVED_IN_SF, UNRESOLVED_OUTSIDE_SF, absent, api,
                                            at, body, city, fresh_resolver, made, spies, synthetic)

EXAMPLES = Path(__file__).resolve().parents[2] / "contracts" / "examples"
FIELD = "report_writer_on"
FLAGS = {"": set(), "la": {"la"}, "la,sd": {"la", "sd"}, "la,ca_generic,outside_ca": {"la"}, "ca_generic": set()}
PLACES = {"la": "la", "la_near_its_west_line": "la", "sd_first_part": "sd", "sd_second_part": "sd",
          "fontana": "ca_generic", "fresno_unincorporated": "ca_generic", "la_enclave": "ca_generic",
          "open_ocean": "outside_ca", "sf": "sf", "sf_county_outside_the_place": "sf"}
SCHEMA = SCHEMAS["context.response.schema.json"]


@pytest.fixture(autouse=True)
def city_body_without_the_field(city, monkeypatch):
    """The fake DataSF body as serve.citydata really gives it: without the field, so only serve/app.py can add it."""
    module = sys.modules["serve.citydata"]
    with_example = module.get_context
    monkeypatch.setattr(module, "get_context",
                        lambda *args: {k: v for k, v in with_example(*args).items() if k != FIELD})


def context(api, lat, lng, label="graffiti"):
    r = api.get("/context", params={"label": label, "lat": lat, "lng": lng})
    assert r.status_code == 200, r.text
    validate(r.json(), "context.response.schema.json")
    return r.json()


def said_not_yet(api, lat, lng):
    r = api.post("/report", json=body(lat, lng, chosen_label="graffiti"))
    return r.status_code == 503 and r.json() == NOT_YET


@pytest.mark.parametrize("name", sorted(PLACES))
@pytest.mark.parametrize("flag", sorted(FLAGS))
def test_context_says_yes_exactly_where_report_would_not_answer_not_yet(api, synthetic, made, monkeypatch, flag, name):
    monkeypatch.setenv(R.V2_FLAG, flag)
    made.answer = report(next_steps="x")
    expected = PLACES[name] == "sf" or PLACES[name] in FLAGS[flag]
    got = context(api, *at(name))
    assert got[FIELD] is expected
    assert got["jurisdiction"]["id"] == PLACES[name]
    assert said_not_yet(api, *at(name)) is not expected


@pytest.mark.parametrize("name", ["la", "sd_first_part", "fontana", "sf"])
@pytest.mark.parametrize("flag", sorted(FLAGS))
def test_a_keyless_server_gives_the_same_answer(api, synthetic, made, monkeypatch, flag, name):
    monkeypatch.setenv(R.V2_FLAG, flag)
    with_key = context(api, *at(name))[FIELD]
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    assert api.get("/health").json()["report_ready"] is False
    assert context(api, *at(name))[FIELD] is with_key is (PLACES[name] == "sf" or PLACES[name] in FLAGS[flag])
    if with_key:
        r = api.post("/report", json=body(*at(name), chosen_label="graffiti"))
        assert r.status_code == 503 and r.json() == DOWN, "a missing key keeps today's 503, never not yet"
    assert made.built == []


@pytest.mark.parametrize("refused", ["base url", "effort"])
def test_a_writer_that_is_not_ready_changes_nothing(api, synthetic, monkeypatch, refused):
    monkeypatch.setenv(R.V2_FLAG, "la")
    if refused == "effort":
        monkeypatch.setattr(R, "EFFORT", "nonsense")
    else:
        monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://proxy.example")
    assert api.get("/health").json()["report_ready"] is False
    assert [context(api, *at(name))[FIELD] for name in ("sf", "la", "sd_first_part")] == [True, True, False]


@pytest.mark.parametrize("open_", [True, False])
def test_context_and_report_ask_the_same_function_with_the_same_place(api, synthetic, made, monkeypatch, open_):
    import serve.app as appmod

    asked = []
    monkeypatch.setenv(R.V2_FLAG, "ca_generic" if open_ else "")
    monkeypatch.setattr(appmod, "_report_v2_open", lambda place: asked.append(place) or open_)
    made.answer = report(next_steps="x")
    assert context(api, *at("fontana"))[FIELD] is open_
    r = api.post("/report", json=body(*at("fontana"), chosen_label="graffiti"))
    assert (r.json() == NOT_YET) is not open_
    assert len(asked) == 2 and asked[0] == asked[1] and asked[0].name == "Fontana"


def test_san_francisco_never_asks_the_city_setting(api, synthetic, monkeypatch):
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_report_v2_open", lambda place: pytest.fail("San Francisco is always on"))
    assert context(api, *at("sf"))[FIELD] is True


def test_a_setting_that_cannot_be_read_is_no_and_the_context_still_answers(api, synthetic, monkeypatch):
    def broken():
        raise RuntimeError("unreadable")

    monkeypatch.setattr(R, "v2_enabled", broken)
    got = context(api, *at("la"))
    assert got[FIELD] is False and got["jurisdiction"]["id"] == "la"
    assert context(api, *at("sf"))[FIELD] is True


@pytest.mark.parametrize("flag,name", [("", "la"), ("la", "la"), ("", "sf")])
def test_a_failed_city_call_still_carries_the_answer(api, synthetic, monkeypatch, flag, name):
    from serve.cities import ADAPTERS

    class Broken:
        id = PLACES[name]
        offline = False

        def context(self, label, lat, lng):
            raise RuntimeError("the city is down")

    monkeypatch.setenv(R.V2_FLAG, flag)
    monkeypatch.setitem(ADAPTERS, PLACES[name], Broken())
    got = context(api, *at(name))
    assert got["nearby_checked"] is False
    assert got[FIELD] is (name == "sf" or flag == "la")


@pytest.mark.parametrize("name", sorted(UNRESOLVED_IN_SF))
def test_without_the_boundary_file_a_point_in_the_v1_box_is_yes(api, absent, name):
    got = context(api, *UNRESOLVED_IN_SF[name])
    assert got[FIELD] is True and "jurisdiction" not in got


@pytest.mark.parametrize("name", sorted(UNRESOLVED_OUTSIDE_SF))
def test_without_the_boundary_file_any_other_point_is_no_even_with_every_city_on(api, absent, monkeypatch, name):
    monkeypatch.setenv(R.V2_FLAG, "la,sd")
    assert context(api, *UNRESOLVED_OUTSIDE_SF[name])[FIELD] is False
    assert said_not_yet(api, *UNRESOLVED_OUTSIDE_SF[name])


def test_a_bad_request_is_still_a_400(api, synthetic):
    r = api.get("/context", params={"label": "graffiti", "lat": "nan", "lng": -122.5})
    assert r.status_code == 400 and r.json() == {"detail": "bad context request"}


@pytest.mark.parametrize("lat,lng", [at("la"), REAL_SF])
def test_the_context_report_hands_to_the_writer_never_carries_it(api, synthetic, made, spies, monkeypatch, lat, lng):
    monkeypatch.setenv(R.V2_FLAG, "la")
    made.answer = report(next_steps="x")
    api.post("/report", json=body(lat, lng, chosen_label="graffiti"))
    [write] = spies["write"]
    assert write["context"] and FIELD not in write["context"]


def test_the_schema_says_what_the_field_means():
    field = SCHEMA["properties"][FIELD]
    assert field["type"] == "boolean" and FIELD not in SCHEMA["required"]
    for part in ("the report writer is turned on for this point's city", "San Francisco", "always true", "API key",
                 "POST /report", "missing"):
        assert part in field["description"], part
    assert FIELD not in SCHEMAS["report.response.schema.json"]["properties"]


def test_the_field_is_optional_and_only_ever_a_boolean():
    example = json.loads((EXAMPLES / "context.response.la.json").read_text())
    validate({k: v for k, v in example.items() if k != FIELD}, "context.response.schema.json")
    for bad in (None, "true", 1):
        with pytest.raises(AssertionError):
            validate({**example, FIELD: bad}, "context.response.schema.json")


@pytest.mark.parametrize("example,expected", [("context.response.json", True), ("context.response.la.json", False),
                                              ("context.response.ca_generic.json", False)])
def test_every_context_example_carries_what_v2_ships(example, expected):
    assert json.loads((EXAMPLES / example).read_text())[FIELD] is expected
