"""REPORT_V2_CITIES around the report-writer eval (docs/DECISIONS.md, Open and 2026-12-23): v2.0 ships with it empty,
the code default. Run 1 failed on 2026-12-21. Run 2, later that day with a changed prompt and new photos, passed under
the rules fixed before it ran and fails under run 1's word check. It isn't final, because those rules also ask a person
to read every answer and nobody has. So the value stays empty, and Los Angeles and San Diego written reports stay off.
Only a final pass would allow both to be turned on together, as `la,sd`, when and if Dhruv chooses (not a tag gate).
The value reaches the code only through the process environment, so these tests set it with monkeypatch and never read
an env file.

With that value each city goes through write_report for its own pack. On a keyless server a listed city
answers the writer-down 503, not "not yet available", with no client built, which is why the docs say only a keyed
server gets the value. The /report fixtures are test_report_wiring's: a synthetic boundary file, a fake
serve.citydata and a stubbed Anthropic client, so nothing reaches a city or the Claude API."""
import json
from pathlib import Path

import pytest

from serve import claude_report as R
from serve import packs
from serve.geo import resolver
from serve.tests.test_contracts import validate
from serve.tests.test_report_v2 import report
from serve.tests.test_report_wiring import (DOWN, api, assert_no_call, at, body, capture_stubs, city, fresh_resolver,
                                            made, no_budget_used, only_call, spies, synthetic)
from serve.tests.test_resolver import synthetic_collection

ROOT = Path(__file__).resolve().parents[2]
README = ROOT / "serve" / "README.md"
POST_PASS = "la,sd"
POST_PASS_IDS = {"la", "sd"}
POINTS = {"la": "la", "sd": "sd_first_part"}
NEXT_STEPS = {"la": "Copy this report into MyLA311. Graffiti Removal requests go to OCB - Normal Cases.",
              "sd": "Copy this report into Get It Done and file it as Graffiti - Public."}


def pack(pack_id):
    return json.loads((ROOT / "contracts" / "jurisdictions" / f"{pack_id}.json").read_text(encoding="utf-8"))


def test_the_code_default_stays_empty(monkeypatch):
    monkeypatch.delenv(R.V2_FLAG, raising=False)
    assert R.v2_enabled() == set()
    monkeypatch.setenv(R.V2_FLAG, "")
    assert R.v2_enabled() == set()


def test_the_post_pass_value_lists_exactly_los_angeles_and_san_diego_as_v2_packs(monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, POST_PASS)
    assert R.v2_enabled() == POST_PASS_IDS
    assert all(R.v2_pack(pack_id) is not None for pack_id in POST_PASS_IDS)


def test_the_readme_says_v2_ships_empty_and_names_the_post_pass_value():
    text = README.read_text(encoding="utf-8")
    assert "v2.0 ships with `REPORT_V2_CITIES` empty" in text
    assert f"`REPORT_V2_CITIES={POST_PASS}`" in text


@pytest.mark.parametrize("pack_id", sorted(POINTS))
def test_with_the_post_pass_value_each_city_goes_through_write_report_for_its_own_pack(api, synthetic, made, spies,
                                                                                       city, monkeypatch, pack_id):
    monkeypatch.setenv(R.V2_FLAG, POST_PASS)
    made.answer = report(next_steps=NEXT_STEPS[pack_id])
    stubs = capture_stubs(monkeypatch, made)
    sent_body = body(*at(POINTS[pack_id]), chosen_label="graffiti")
    r = api.post("/report", json=sent_body)
    assert r.status_code == 200, r.text
    out = r.json()
    validate(out, "report.response.schema.json")
    place = resolver.Boundaries(synthetic_collection()).resolve(*at(POINTS[pack_id]))
    assert place.id == pack_id
    [write] = spies["write"]
    j = write["jurisdiction"]
    assert {k: j[k] for k in R.JURISDICTION_KEYS} == place.to_contract()
    assert only_call(made, stubs)["messages"] == R.build_messages_v2(sent_body, write["context"], j)
    assert out["jurisdiction"] == place.to_contract()
    assert out["filing"] == packs.filing(place, "graffiti")
    assert out["request_type"] == packs.request_type(pack_id, "graffiti")
    assert out["pack_version"] == pack(pack_id)["pack_version"]
    assert spies["contacts"] == [j] * len(R.TEXT_FIELDS)


@pytest.mark.parametrize("pack_id", sorted(POINTS))
def test_on_a_keyless_server_a_listed_city_answers_the_writer_down_503_with_no_client(api, synthetic, made, spies,
                                                                                     city, monkeypatch, pack_id):
    monkeypatch.setenv(R.V2_FLAG, POST_PASS)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    r = api.post("/report", json=body(*at(POINTS[pack_id]), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == DOWN
    assert_no_call(made, spies, city)
    assert no_budget_used()
