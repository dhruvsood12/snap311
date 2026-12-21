"""The v2.0 release value of REPORT_V2_CITIES, as .env.example and serve/README.md document it: Los Angeles only,
PENDING the report-writer eval (docs/DECISIONS.md, Open). The code default stays empty. San Diego, San Francisco and
the generic pack are not listed. The value reaches the code only through the process environment, so these tests set
it with monkeypatch and never read a .env file.

On a keyless API a listed city answers the writer-down 503, not "not yet available", which is why the docs say to set
the value only beside the key. The /report fixtures are test_report_wiring's: a synthetic boundary file, a fake
serve.citydata and a stubbed Anthropic client, so nothing reaches a city or the Claude API."""
from pathlib import Path

from serve import claude_report as R
from serve.tests.test_report_wiring import (DOWN, NOT_YET, api, assert_no_call, at, body, city, fresh_resolver, made,
                                            no_budget_used, spies, synthetic)

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE = ROOT / ".env.example"
README = ROOT / "serve" / "README.md"
RELEASE = {"la"}
NOT_IN_THE_RELEASE = {"sd", "sf", "ca_generic", "outside_ca", "caltrans"}


def template_value(name):
    lines = [line for line in TEMPLATE.read_text(encoding="utf-8").splitlines() if line.startswith(f"{name}=")]
    assert len(lines) == 1, f"{TEMPLATE.name} names {name} {len(lines)} times"
    return lines[0].split("=", 1)[1]


def test_the_template_carries_the_release_value_and_the_code_default_stays_empty(monkeypatch):
    monkeypatch.delenv(R.V2_FLAG, raising=False)
    assert R.v2_enabled() == set()
    monkeypatch.setenv(R.V2_FLAG, template_value(R.V2_FLAG))
    assert R.v2_enabled() == RELEASE


def test_the_release_lists_only_v2_packs_and_never_san_diego():
    assert all(R.v2_pack(pack_id) is not None for pack_id in RELEASE)
    assert not RELEASE & NOT_IN_THE_RELEASE


def test_the_readme_names_the_same_release_value():
    text = README.read_text(encoding="utf-8")
    assert "`REPORT_V2_CITIES=la`" in text
    assert "San Diego is not listed unless the coordinator rules it in" in text


def test_with_the_release_value_san_diego_stays_not_yet(api, synthetic, made, spies, city, monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, template_value(R.V2_FLAG))
    r = api.post("/report", json=body(*at("sd_first_part"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == NOT_YET
    assert_no_call(made, spies, city)


def test_on_a_keyless_api_the_release_city_answers_the_writer_down_503(api, synthetic, made, spies, city, monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, template_value(R.V2_FLAG))
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    r = api.post("/report", json=body(*at("la"), chosen_label="graffiti"))
    assert r.status_code == 503 and r.json() == DOWN
    assert_no_call(made, spies, city)
    assert no_budget_used()
