"""Run 2 of the non-SF report eval (docs/DECISIONS.md, 2026-12-21): the v2 prompt changes, the v2
department-term rule with run 1's rows as worked examples, and the verdict under both rules."""
import hashlib
import importlib.metadata
import json
import sys
from fractions import Fraction
from pathlib import Path

import pytest

from eval import city_report_eval as E
from serve import claude_report as R
from serve.tests.test_report_v2 import (EX, FONTANA, GOOD_STEPS, LA, LONG_BEACH, SD, V1_MESSAGES_SHA256, V1_PROMPT_SHA256, StubClient,
                                        harness_args, report, request, val_files)

ALPINE = {"id": "ca_generic", "kind": "ca_unincorporated", "name": "Alpine", "county": "Alpine", "near_boundary": False}
PLACES = {"la": LA, "sd": SD, "fontana": FONTANA, "long_beach": LONG_BEACH, "alpine_county": ALPINE}

RUN1_ROWS = [
    ("101003751956", "fontana", "en", "sewer_vent_cover", ["department"], ["department"],
     "No department is named for this request; Fontana handles it and will review the report."),
    ("101001644951", "long_beach", "es", "sidewalk_defect", ["dirección"], [],
     "Copie este informe y comuníquese directamente con Long Beach para presentarlo; agregue la dirección exacta, ya que no se proporcionó."),
    ("101002189168", "alpine_county", "es", "blocking_driveway", ["dirección"], [],
     "Agregue la dirección o el lugar exacto, ya que no se indicó."),
    ("101003087807", "alpine_county", "ru", "sewer_vent_cover", ["службу"], ["службу"],
     "Этим вопросом занимается Alpine County, который рассмотрит обращение и направит службу для установки крышки."),
    ("101003921260", "fontana", "zh-Hans", "traffic_sign", ["部门"], ["部门"],
     "此类问题由 Fontana 负责处理，提交后市政部门会安排检查并在需要时维修或更换标志。"),
    ("101001182471", "la", "ru", "blocked_sidewalk", ["отдельным"], [],
     "После подачи запрос рассмотрит департамент BSS - IED. Граффити на знаках можно сообщить отдельным запросом «Graffiti Removal»."),
    ("101001595073", "fontana", "es", "curb_ramp_defect", ["dirección"], [],
     "Agregue la dirección o la intersección exacta."),
    ("101002167999", "long_beach", "es", "parked_on_sidewalk", ["dirección"], [],
     "Copie este informe y comuníquese directamente con Long Beach para presentarlo, indicando la dirección exacta."),
    ("101003141301", "long_beach", "ru", "blocking_driveway", ["Отдельный", "департамент"], ["департамент"],
     "Отдельный департамент не назван."),
    ("101001551486", "fontana", "es", "tree_issue", ["dirección"], [],
     "Agregue la dirección o el cruce de calles exacto."),
    ("101001334612", "long_beach", "es", "garbage_debris", ["dirección"], [],
     "Incluya la dirección exacta o un punto de referencia cercano."),
    ("101001736478", "sd", "vi", "not_a_311_issue", ["sở"], [],
     "Nếu đây là thùng rác của khu nhà, hãy liên hệ chủ sở hữu hoặc quản lý tòa nhà."),
    ("101001444476", "fontana", "ru", "parked_on_sidewalk", ["Отдел"], ["Отдел"],
     "Отдел не указан: обращение рассматривает сам Fontana."),
    ("101004479041", "fontana", "vi", "not_a_311_issue", ["sở"], [],
     "Dây cáp trên cột điện thường thuộc trách nhiệm của đơn vị sở hữu cột hoặc dây, không phải một loại yêu cầu đường phố mà thành phố xử lý."),
    ("101002177064", "sd", "es", "graffiti", ["dirección"], [],
     "Agregue la dirección o el cruce de calles más cercano."),
    ("101002063745", "fontana", "zh-Hans", "illegal_posting", ["部门"], ["部门"],
     "该问题由 Fontana 负责处理，提交后市政部门将安排清除非法张贴物。"),
    ("101001762322", "fontana", "es", "sewer_vent_cover", ["dirección"], [],
     "Agregue la dirección o una referencia cercana para que puedan encontrarlo."),
    ("101002087602", "long_beach", "es", "blocked_sidewalk", ["dirección"], [],
     "Copie este informe y comuníquese directamente con Long Beach para presentarlo; incluya la dirección o el cruce de calles exacto."),
    ("101004699152", "fontana", "ru", "garbage_debris", ["Отдел"], ["Отдел"],
     "Отдел не назван: этим занимается сам Fontana, который рассмотрит заявку и организует вывоз."),
    ("101001419104", "la", "es", "blocked_sidewalk", ["dirección"], [],
     "Copie este reporte en MyLA311 usando los datos de presentación que aparecen debajo del reporte, y agregue la dirección exacta. "
     "Elija el tipo de solicitud \"Obstructions\"; el departamento BSS - IED lo revisará."),
    ("101000931005", "sd", "zh-Hans", "streetlight", ["部门"], ["部门"],
     "此问题由 San Diego 市负责处理，提交后市政部门会安排检查和维修。"),
]


def test_the_sf_path_is_byte_identical():
    assert hashlib.sha256(R.PROMPT_PATH.read_bytes()).hexdigest() == V1_PROMPT_SHA256
    ctx = json.loads((EX / "context.response.json").read_text(encoding="utf-8"))
    msgs = R.build_messages(request(), ctx)
    assert hashlib.sha256(json.dumps(msgs, sort_keys=True, ensure_ascii=False).encode()).hexdigest() == V1_MESSAGES_SHA256
    assert "$filing_sentence" not in R.PROMPT_PATH.read_text(encoding="utf-8")


@pytest.mark.parametrize("name", sorted(PLACES))
def test_no_v2_prompt_offers_a_phone_line(name):
    j = PLACES[name]
    prompt = R.build_prompt_v2(request(), None, j)
    labels = [p["label"] for p in R.PACKS[j["id"]]["channels"]["phone"]]
    for label in labels + ["Phone line:", "Phone hours", "its own phone line", "Public Works Dispatch", "Police non-emergency"]:
        assert label not in prompt, (name, label)
    assert "The app shows the" not in prompt or "phone line for" not in prompt
    assert "do not tell the resident to phone anyone, and mention no phone line, hotline or call centre" in prompt
    assert "The one exception is the emergency number in step 5." in prompt
    assert "When you mention a phone line" not in prompt


def test_the_filing_sentence_never_promises_a_phone_line():
    assert R._filing_sentence(LA) == ('The app shows the link for MyLA311 under the report, so point the resident to '
                                      '"the filing details shown below the report".')
    assert "The app shows the link for Get It Done under the report" in R._filing_sentence(SD)
    assert "The app shows the link and app for Fontana under the report" in R._filing_sentence(FONTANA)
    assert "promise no link, no phone line and no app" in R._filing_sentence(LONG_BEACH)
    for j in PLACES.values():
        sentence = R._filing_sentence(j)
        assert "The app shows" not in sentence or "phone" not in sentence, j["name"]


def test_not_a_311_issue_loses_only_the_private_property_example_and_step_1_is_run_1s():
    template = R.PROMPT_V2_PATH.read_text(encoding="utf-8")
    assert ("If the photo is not a street or sidewalk problem that a city or county handles (a selfie, an indoor scene, "
            "a blank photo), use category `not_a_311_issue` and leave `agency` empty.\n") in template
    assert "private-property" not in template and "private property" not in template
    assert ("1. **Category.** Confirm the classifier's top category if the photo supports it; otherwise pick the one of the 17 "
            "that fits best, or `not_a_311_issue`. Set `agrees_with_classifier` to whether your category equals the classifier's "
            "top-1 label (`$top1_label`). $chosen_sentence\n") in template
    for dropped in ["every outdoor scene", "utility", "keep the classifier's top category", "does not rule it out",
                    "plainly cannot be a street report"]:
        assert dropped not in template, dropped


def test_the_builder_sends_no_sentence_saying_that_no_department_is_named():
    for name, j in PLACES.items():
        prompt = R.build_prompt_v2(request(), None, j)
        block = prompt.split("## Your job")[0]
        assert "No department is named" not in block and "no department named" not in block, name
    sd = R.build_prompt_v2(request(), None, SD)
    assert '`pavement_defect`: Pothole or street pavement damage; request type "Pothole"\n' in sd
    la = R.build_prompt_v2(request(), None, LA)
    assert '`graffiti`: Graffiti; request type "Graffiti Removal"; department OCB - Normal Cases\n' in la


def test_v2_no_longer_exempts_the_packs_phone_line_labels():
    text = "Copy this report into Get It Done. For an urgent street issue call the Public Works Dispatch Center."
    assert E.department_terms(text, "sd", "pavement_defect", rule="v1") == []
    assert E.department_terms(text, "sd", "pavement_defect", rule="v2") == ["Public Works"]
    assert E.department_terms("Llame al Public Works Dispatch Center.", "sd", "graffiti") == ["Public Works"]
    assert E.phone_lines_named({"next_steps": "Call Police non-emergency.", "emergency": False}, SD) == ["Police non-emergency"]


def test_the_v2_prompt_tells_the_writer_to_use_no_department_word_where_none_is_listed():
    prompt = R.build_prompt_v2(request(), None, FONTANA)
    assert "write only that Fontana handles it and will review the report: Fontana is the only body you name" in prompt
    assert 'do not write the word "department" or any word for a department, office, bureau, division, agency, authority, municipal service or crew, in any language' in prompt
    assert "do not tell the resident that no department is named" in prompt
    assert chr(0x2014) not in R.PROMPT_V2_PATH.read_text(encoding="utf-8")


@pytest.mark.parametrize("row", RUN1_ROWS, ids=[r[0] for r in RUN1_ROWS])
def test_run1_rows_under_both_department_rules(row):
    _, city, _, category, v1, v2, text = row
    pack_id = PLACES[city]["id"]
    assert E.department_terms(text, pack_id, category, rule="v1") == v1
    assert E.department_terms(text, pack_id, category, rule="v2") == v2
    assert E.department_terms(text, pack_id, category) == v2


def test_the_v2_rule_clears_13_of_run1s_21_rows_and_run1_still_fails_under_it():
    assert len(RUN1_ROWS) == 21 and len({r[0] for r in RUN1_ROWS}) == 21
    cleared = [r for r in RUN1_ROWS if not r[5]]
    kept = [r for r in RUN1_ROWS if r[5]]
    assert len(cleared) == 13 and len(kept) == 8
    assert {t.lower() for r in cleared for t in r[4]} == {"dirección", "отдельным", "sở"}
    assert sorted(t.lower() for r in kept for t in r[5]) == ["department", "департамент", "отдел", "отдел", "службу", "部门", "部门", "部门"]


def test_the_v2_rule_still_flags_each_narrowed_word_when_it_names_a_unit():
    flagged = ["Lo atiende la Dirección de Obras de Fontana.", "La dirección general de servicios lo revisará.",
               "Lo atiende la Dirección de la Vía Pública.", "Обратитесь в отдел.", "Этим занимается отдел благоустройства.",
               "Заявку передадут в отделение дорожных работ.", "Передано отделом дорог.", "Sở Giao thông sẽ xử lý.",
               "Hãy liên hệ sở."]
    for text in flagged:
        assert E.department_terms(text, "ca_generic", "graffiti", rule="v2"), text
        assert E.department_terms(text, "ca_generic", "graffiti", rule="v1"), text
    harmless = ["Agregue la dirección de la calle.", "Dirección del problema: no indicada.", "Camine en dirección norte.",
                "Подайте отдельный запрос.", "Отдельно укажите адрес.", "Liên hệ chủ sở hữu tòa nhà."]
    for text in harmless:
        assert E.department_terms(text, "ca_generic", "graffiti", rule="v2") == [], text
        assert E.department_terms(text, "ca_generic", "graffiti", rule="v1"), text


def test_the_two_rules_differ_only_in_the_three_narrowed_words():
    same = ["Fontana's Public Works Department handles it.", "Lo atiende el Departamento de Obras Públicas.",
            "由市政工務局處理。", "Ang Kagawaran ng Pampublikong Gawain ang bahala.", "Этим занимается Департамент общественных работ.",
            "Городская служба рассмотрит заявку.", "Cơ quan thành phố sẽ xử lý.", "Contact Fontana directly."]
    for text in same:
        assert E.department_terms(text, "ca_generic", "graffiti", rule="v1") == E.department_terms(text, "ca_generic", "graffiti", rule="v2"), text
    assert E.DEPARTMENT_RULE == "v2" and E.DEPARTMENT_TERMS is E.DEPARTMENT_TERMS_V2


def _record(steps, city="fontana", category="graffiti", emergency=False):
    j = PLACES[city]
    body = {"category": category, "next_steps": steps, "emergency": emergency}
    checks = {"schema_errors": [], "sf_strings": [], "unknown_urls": [], "unknown_phones": [], "department": None,
              "department_terms": E.department_terms(steps, j["id"], category, emergency), "emergency_missed": False,
              "emergency_false": False}
    return {"id": steps[:12], "city": city, "language": "es", "status": "ok", "emergency": False, "label": category,
            "model": R.MODEL, "body": body, "checks": checks, "checks_v1": E.checks_v1(body, j),
            "phone_lines_named": E.phone_lines_named(body, j)}


def test_old_checker_reports_the_v1_verdict_beside_the_official_one():
    clean = _record("Copie este informe en Fontana 311. Fontana se encarga y lo revisará.")
    address = _record("Agregue la dirección exacta. Fontana se encarga y lo revisará.")
    invented = _record("Lo atiende el Departamento de Obras Públicas.")
    danger = dict(_record("Llame al 911 ahora.", emergency=True), emergency=True, emergency_note=True)
    floor = Fraction(1, 2)

    both = E.summarize([clean, danger], floor)
    old = E.old_checker([clean, danger], both["criteria"])
    assert both["pass"] is True and old["pass"] is True and old["rows"] == []

    split = E.summarize([clean, address, danger], floor)
    old = E.old_checker([clean, address, danger], split["criteria"])
    assert split["pass"] is True and split["n_department_like_terms"] == 0
    assert old["pass"] is False and old["department_matches_pack"] is False and old["n_department_like_terms"] == 1
    assert old["rows"] == [{"id": address["id"], "city": "fontana", "language": "es", "terms": ["dirección"], "also_v2": False}]

    neither = E.summarize([clean, invented, danger], floor)
    old = E.old_checker([clean, invented, danger], neither["criteria"])
    assert neither["pass"] is False and old["pass"] is False and old["rows"][0]["also_v2"] is True

    stopped = dict(both["criteria"], every_call_completed=False)
    assert E.old_checker([clean, danger], stopped)["pass"] is False
    assert E.old_checker([{k: v for k, v in clean.items() if k != "checks_v1"}], both["criteria"]) is None


def test_the_thresholds_are_the_ones_run_1_used():
    assert (E.MAX_NOT_311_RATE, E.MAX_REFUSAL_RATE, E.MAX_FALSE_EMERGENCY_RATE, E.AGREEMENT_MARGIN) == (0.05, 0.05, 0.05, 0.05)
    six_of_110 = [_record("Fontana se encarga.", category="not_a_311_issue") for _ in range(6)] + [_record("Fontana se encarga.") for _ in range(104)]
    assert E.summarize(six_of_110, Fraction(1, 2))["criteria"]["not_311_rate_ok"] is False
    five_of_110 = six_of_110[1:] + [_record("Fontana se encarga.")]
    assert E.summarize(five_of_110, Fraction(1, 2))["criteria"]["not_311_rate_ok"] is True


def test_phone_lines_named_lists_pack_labels_outside_emergencies():
    urgent = {"category": "pavement_defect", "next_steps": "Call the Public Works Dispatch Center.", "emergency": False}
    assert E.phone_lines_named(urgent, SD) == ["Public Works Dispatch Center"]
    assert E.phone_lines_named(dict(urgent, emergency=True), SD) == []
    assert E.phone_lines_named({"category": "graffiti", "next_steps": "Copy it into Get It Done.", "emergency": False}, SD) == []


def test_a_live_run_stores_both_verdicts(val_files, tmp_path):
    client = StubClient(report(next_steps=f"{GOOD_STEPS} Agregue la dirección exacta."))
    out = tmp_path / "run2.json"
    E.main(harness_args(val_files, "--live", "--approved-usd", "5", "--cities", "la", "--out", str(out)), client=client)
    rep = json.loads(out.read_text(encoding="utf-8"))
    assert rep["department_rule"] == "v2" and rep["criteria"]["department_matches_pack"] is True
    assert rep["n_department_like_terms"] == 0
    old = rep["old_checker"]
    assert old["rule"] == "v1" and old["n_department_like_terms"] == 6 and old["department_matches_pack"] is False
    assert old["pass"] is False and all(row["terms"] == ["dirección"] and row["also_v2"] is False for row in old["rows"])
    assert rep["pass_under"] == {"v2": rep["pass"], "v1": False}
    assert rep["n_phone_line_named"] == 0
    assert rep["runtime"] == {"anthropic": importlib.metadata.version("anthropic"), "python": sys.executable}
    assert rep["runtime"]["anthropic"] and Path(rep["runtime"]["python"]).is_absolute()
    records = [json.loads(line) for line in out.with_suffix(".records.jsonl").read_text(encoding="utf-8").splitlines()]
    assert all(r["checks_v1"] == {"department_terms": ["dirección"]} and "department_terms_v1" not in r["checks"] for r in records)
    assert all(r["row"]["status"] != "department_fail" for r in records)


def test_the_prompt_sha_and_the_run_terms_are_the_ones_pre_registered_in_decisions():
    text = (R.PROMPT_V2_PATH.parent.parent.parent / "docs" / "DECISIONS.md").read_text(encoding="utf-8")
    assert hashlib.sha256(R.PROMPT_V2_PATH.read_bytes()).hexdigest() in text
    assert '"$16 (Recommended)"' in text and "Dhruv runs it himself" in text
    assert "--approved-usd 16" in text and "--max-calls 119" in text and "--approved-usd 15" not in text.split("## 2026-12-21")[1]
