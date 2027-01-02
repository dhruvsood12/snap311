"""S1 of the v2 release polish: a filing offers a phone only on a line the pack marks as taking reports of that
kind of problem, and always with the pack's label for that line. San Diego's Public Works Dispatch line is an
urgent line, marked for nothing, so no San Diego filing offers a phone. Los Angeles and San Francisco keep their
filings, and Los Angeles' "311" now carries its label."""
import copy
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from jsonschema import Draft202012Validator

from serve import packs
from serve.tests import test_contracts
from serve.tests.test_context_v2 import fresh_resolver, point, synthetic

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "contracts"
LABELS = [c["label"] for c in json.loads((CONTRACTS / "categories.json").read_text())["classes"]]
PACK_SCHEMA = json.loads((CONTRACTS / "jurisdiction.schema.json").read_text())
DISPATCH = "619-527-7500"


def pack(pack_id):
    return json.loads((CONTRACTS / "jurisdictions" / f"{pack_id}.json").read_text())


def city(pack_id):
    return SimpleNamespace(id=pack_id, kind="adapter_city", name=pack(pack_id)["name"], county=None, county_fips=None)


def test_the_sd_dispatch_line_is_in_the_pack_and_labelled_urgent():
    lines = {p["number"]: p for p in pack("sd")["channels"]["phone"]}
    assert lines[DISPATCH]["label"] == "Public Works Dispatch Center, urgent street issues"
    assert "reports_for" not in lines[DISPATCH]


@pytest.mark.parametrize("label", LABELS + [None])
def test_no_san_diego_filing_offers_a_phone(label):
    out = packs.filing(city("sd"), label)
    assert out["phone"] is None and "phone_label" not in out, (label, out)
    assert DISPATCH not in json.dumps(out)
    assert out["name"] == "Get It Done" and out["url"] == "https://www.sandiego.gov/get-it-done"


@pytest.mark.parametrize("label", LABELS + [None])
def test_every_los_angeles_filing_offers_311_with_its_label(label):
    out = packs.filing(city("la"), label)
    assert (out["phone"], out["phone_label"]) == ("311", "Inside Los Angeles"), (label, out)
    assert list(out) == ["name", "url", "phone", "phone_label", "app", "verified_on"]


@pytest.mark.parametrize("label", LABELS + [None])
def test_san_francisco_filing_is_unchanged(label):
    sf = pack("sf")
    assert packs.filing(city("sf"), label) == {"name": "SF311", "url": "https://sf311.org", "phone": None, "app": None,
                                               "verified_on": sf["last_verified"]}


def test_generic_places_keep_their_filing_and_get_no_label():
    pasadena = next(p for p in pack("ca_generic")["places"] if p["name"] == "Pasadena")
    j = SimpleNamespace(id="ca_generic", kind="ca_city", name="Pasadena", county="Los Angeles", county_fips=None)
    out = packs.filing(j, "graffiti")
    assert pasadena["phone"] and pasadena["phone_line"]
    assert out == {"name": "Pasadena", "url": pasadena["web"], "phone": pasadena["phone"], "app": pasadena["app"],
                   "verified_on": pasadena["verified_on"]}


def test_a_generic_filing_carries_takes_exactly_when_the_pack_has_them():
    listed = pack("ca_generic")["places"]
    assert sum(1 for p in listed if p.get("takes")) == 12
    for p in listed:
        city_kind = p["kind"] == "city"
        j = SimpleNamespace(id="ca_generic", kind="ca_city" if city_kind else "ca_unincorporated", name=p["name"], county=p["name"],
                            county_fips=p["fips"])
        out = packs.filing(j, "graffiti")
        assert out["name"] == (p["name"] if city_kind else f"{p['name']} County")
        assert out["url"] == p["web"] and out.get("takes") == p.get("takes"), p["name"]
        assert "phone_label" not in out


def test_every_offered_phone_is_a_pack_line_marked_for_the_label():
    for pack_id, doc in packs.PACKS.items():
        if doc["kind"] != "adapter_city":
            continue
        lines = {p["number"]: p for p in doc["channels"]["phone"]}
        for label in LABELS:
            out = packs.filing(city(pack_id), label)
            if out["phone"] is None:
                assert "phone_label" not in out
                continue
            line = lines[out["phone"]]
            assert out["phone_label"] == line["label"]
            marked = line.get("reports_for")
            assert marked == "all" or label in (marked or []), (pack_id, label)


def test_the_rule_follows_the_pack_field_not_the_city(monkeypatch):
    doc = copy.deepcopy(pack("sd"))
    doc["channels"]["phone"] = [
        {"label": "Urgent", "number": "619-000-0001"},
        {"label": "Trees only", "number": "619-000-0002", "reports_for": ["tree_issue"]},
        {"label": "Vent covers", "number": "619-000-0005", "reports_for": ["sewer_vent_cover"]},
        {"label": "Everything", "number": "619-000-0003", "reports_for": "all"},
        {"label": "Also everything", "number": "619-000-0004", "reports_for": "all"},
    ]
    doc["not_handled"]["sewer_flooding"]["redirect"]["phone"] = "619-000-0001"
    doc["not_handled"]["illegal_posting"]["redirect"]["phone"] = "619-000-0009"
    doc["not_handled"]["blocked_sidewalk"]["redirect"]["phone"] = "619-000-0002"
    doc["not_handled"]["sewer_vent_cover"]["redirect"]["phone"] = "619-000-0005"
    assert not list(Draft202012Validator(PACK_SCHEMA).iter_errors(doc))
    monkeypatch.setitem(packs.PACKS, "sd", doc)
    sd = city("sd")
    tree = packs.filing(sd, "tree_issue")
    assert (tree["phone"], tree["phone_label"]) == ("619-000-0002", "Trees only")
    graffiti = packs.filing(sd, "graffiti")
    assert (graffiti["phone"], graffiti["phone_label"]) == ("619-000-0003", "Everything")
    for label in ("sewer_flooding", "illegal_posting", "blocked_sidewalk"):
        out = packs.filing(sd, label)
        assert out["phone"] is None and "phone_label" not in out, (label, out)
        assert out["name"] == "Get It Done" and out["url"] == "https://www.sandiego.gov/get-it-done", label
    vent = packs.filing(sd, "sewer_vent_cover")
    assert (vent["phone"], vent["phone_label"]) == ("619-000-0005", "Vent covers")
    doc["not_handled"]["sewer_flooding"]["redirect"]["phone"] = "619-000-0003"
    sewer = packs.filing(sd, "sewer_flooding")
    assert (sewer["phone"], sewer["phone_label"]) == ("619-000-0003", "Everything")
    doc["channels"]["phone"] = doc["channels"]["phone"][:3]
    assert packs.filing(sd, "graffiti")["phone"] is None
    assert packs.filing(sd, "tree_issue")["phone"] == "619-000-0002"


def test_a_redirect_to_the_sd_urgent_line_is_never_offered(monkeypatch):
    doc = copy.deepcopy(pack("sd"))
    for entry in doc["not_handled"].values():
        entry["redirect"]["phone"] = DISPATCH
    assert not list(Draft202012Validator(PACK_SCHEMA).iter_errors(doc))
    monkeypatch.setitem(packs.PACKS, "sd", doc)
    for label in doc["not_handled"]:
        out = packs.filing(city("sd"), label)
        assert out["phone"] is None and "phone_label" not in out, label
        assert DISPATCH not in json.dumps(out), label


@pytest.mark.parametrize("bad", ["some", [], ["Tree"], ["tree_issue", "tree_issue"], True])
def test_reports_for_is_all_or_a_list_of_labels(bad):
    doc = copy.deepcopy(pack("la"))
    doc["channels"]["phone"][0]["reports_for"] = bad
    assert list(Draft202012Validator(PACK_SCHEMA).iter_errors(doc)), bad


def test_every_pack_still_follows_the_pack_schema():
    for pack_id, doc in packs.PACKS.items():
        assert not [e.message for e in Draft202012Validator(PACK_SCHEMA).iter_errors(doc)], pack_id


@pytest.mark.parametrize("schema", ["context.response.schema.json", "report.response.schema.json"])
def test_phone_label_is_optional_and_never_empty(schema):
    filing = test_contracts.SCHEMAS[schema]["properties"]["filing"]
    assert "phone_label" in filing["properties"] and "phone_label" not in filing["required"]
    check = Draft202012Validator(filing)
    base = {"name": "MyLA311", "url": "https://myla311.lacity.gov", "phone": "311", "app": None, "verified_on": None}
    assert not list(check.iter_errors(base))
    assert not list(check.iter_errors({**base, "phone_label": "Inside Los Angeles"}))
    assert list(check.iter_errors({**base, "phone_label": ""}))
    assert list(check.iter_errors({**base, "phone_label": None}))


def v2_body(label, name):
    from serve.context import adapter_for

    _, fields = adapter_for(label, *point(name))
    return {**json.loads((CONTRACTS / "examples" / "context.response.json").read_text()), "label": label, **fields}


@pytest.mark.parametrize("name", ["sd_first_part", "sd_second_part"])
@pytest.mark.parametrize("label", ["graffiti", "abandoned_vehicle", "tree_issue", "pavement_defect", "sewer_flooding"])
def test_sd_context_fields_have_no_phone(synthetic, name, label):
    body = v2_body(label, name)
    assert body["jurisdiction"]["id"] == "sd"
    assert body["filing"]["phone"] is None and "phone_label" not in body["filing"]
    test_contracts.validate(body, "context.response.schema.json")


def test_la_context_fields_carry_the_label(synthetic):
    body = v2_body("graffiti", "la")
    assert (body["filing"]["phone"], body["filing"]["phone_label"]) == ("311", "Inside Los Angeles")
    test_contracts.validate(body, "context.response.schema.json")
