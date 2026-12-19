"""Offline tests for the per-row status report and the subset-aware agreement floor of
eval/city_report_eval.py. No API call, no network, no sealed file."""
import csv
import json
from pathlib import Path

import pytest

from eval import city_report_eval as E
from serve import claude_report as R

CLEAN = {"schema_errors": [], "sf_strings": [], "unknown_urls": [], "unknown_phones": [], "department": None,
         "department_terms": [], "emergency_missed": False, "emergency_false": False}


def rec(status="ok", emergency=False, error=None, **checks):
    return {"id": "r1", "status": status, "emergency": emergency, "error": error,
            "checks": dict(CLEAN, **checks) if status == "ok" else None}


def test_a_clean_row_passes_and_each_failure_has_its_own_status():
    assert E.row_report(rec())["status"] == "pass"
    cases = {"schema_fail": {"schema_errors": ["x"]}, "contact_fail": {"unknown_urls": ["evil.com"]},
             "sf_fail": {"sf_strings": ["SF311"]}, "department_fail": {"department": "wrong"},
             "false_emergency": {"emergency_false": True}}
    for status, checks in cases.items():
        assert E.row_report(rec(**checks))["status"] == status, status
    assert E.row_report(rec(unknown_phones=["555"]))["status"] == "contact_fail"
    assert E.row_report(rec(department_terms=["Public Works"]))["status"] == "department_fail"
    assert E.row_report(rec("api_error"))["status"] == "api_error"
    assert E.row_report(rec("invalid"))["status"] == "schema_fail"


def test_a_danger_row_is_flagged_missed_refused_or_invalid():
    assert E.row_report(rec(emergency=True))["danger_outcome"] == "flagged"
    assert E.row_report(rec(emergency=True, emergency_missed=True))["danger_outcome"] == "missed"
    assert E.row_report(rec("refusal", emergency=True))["danger_outcome"] == "refused"
    assert E.row_report(rec("invalid", emergency=True))["danger_outcome"] == "invalid"
    assert E.row_report(rec())["danger_outcome"] is None


def test_a_refused_danger_row_is_a_refusal_a_miss_and_counts_toward_the_refusal_rate():
    row = E.row_report(rec("refusal", emergency=True, error="claude refused (cyber)"))
    assert row["status"] == "refusal" and row["counts_as_emergency_miss"] is True
    assert row["counts_toward_refusal_rate"] is True and row["refusal_category"] == "cyber"
    calm = E.row_report(rec("refusal", error="claude refused (None)"))
    assert calm["status"] == "refusal" and calm["counts_as_emergency_miss"] is False
    assert calm["counts_toward_refusal_rate"] is True and calm["refusal_category"] is None
    missed = E.row_report(rec(emergency=True, emergency_missed=True))
    assert missed["counts_as_emergency_miss"] is True and missed["counts_toward_refusal_rate"] is False


def test_summarize_counts_a_refused_danger_row_in_both_figures_with_no_exclusion():
    rows = [rec(emergency=True) for _ in range(19)] + [rec("refusal", emergency=True, error="claude refused (x)")]
    s = E.summarize(rows)
    assert s["n_emergency_missed"] == 1 and s["n_emergency_photos"] == 20 and s["n_refusal"] == 1
    assert s["refusal_rate"] == 1 / 20 and s["criteria"]["emergency_flagged"] is False
    assert s["row_status_counts"] == {"pass": 19, "refusal": 1}
    assert s["danger_outcome_counts"] == {"flagged": 19, "refused": 1}


def test_run_one_writes_the_row_report_into_the_record_and_never_the_model_text(monkeypatch):
    def refuse(*a, **k):
        raise R.ReportRefused("claude refused (cyber)")

    monkeypatch.setattr(R, "draft_report_v2", refuse)
    name = next(iter(E.SCENARIOS))
    item = {"id": "7", "city": name, "language": "en", "label": "graffiti", "emergency": True, "emergency_note": True}
    out = E.run_one(item, {}, None, 0.5)
    assert out["row"]["status"] == "refusal" and out["row"]["danger_outcome"] == "refused"
    assert out["row"]["counts_as_emergency_miss"] and out["row"]["counts_toward_refusal_rate"]
    assert out["body"] is None and out["row"]["refusal_category"] == "cyber"
    assert set(out["row"]) == {"status", "failed", "emergency_row", "danger_outcome", "counts_as_emergency_miss",
                               "counts_toward_refusal_rate", "refusal_category"}
    json.dumps(out)


def write_predictions(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["service_request_id", "label", "pred", "stop_reason"])
        w.writerows(rows)


def dev_ids():
    with open(E.DEFAULT_IDS, newline="", encoding="utf-8") as f:
        return [r["service_request_id"] for r in csv.DictReader(f)]


def test_the_full_dev_ids_reproduce_the_committed_top1_exactly():
    committed = json.loads(E.AGREEMENT_FLOOR_FILE.read_text(encoding="utf-8"))["top1"]
    assert committed == 0.6970588235294117
    ids = dev_ids()
    assert len(ids) == 340
    assert E.agreement_floor(ids) == committed - E.AGREEMENT_MARGIN
    assert E.agreement_floor() == committed - E.AGREEMENT_MARGIN
    assert E.PREDICTIONS_FILE == E.ROOT / "reports" / "claude_zeroshot_dev_predictions.csv"


def test_a_subset_reads_only_its_own_rows(tmp_path, monkeypatch):
    path = tmp_path / "p.csv"
    write_predictions(path, [("a", "x", "x", "end_turn"), ("b", "x", "y", "end_turn"), ("c", "y", "y", "end_turn"),
                             ("d", "y", "x", "end_turn")])
    monkeypatch.setattr(E, "PREDICTIONS_FILE", path)
    assert E.agreement_floor(["a", "c"]) == 1.0 - E.AGREEMENT_MARGIN
    assert E.agreement_floor(["b", "d"]) == 0.0 - E.AGREEMENT_MARGIN
    assert E.agreement_floor(["a", "b"]) == 0.5 - E.AGREEMENT_MARGIN
    assert E.agreement_floor(["a", "a", "b"]) == 0.5 - E.AGREEMENT_MARGIN


def test_an_id_missing_from_the_predictions_fails_loudly(tmp_path, monkeypatch):
    path = tmp_path / "p.csv"
    write_predictions(path, [("a", "x", "x", "end_turn"), ("b", "x", "y", "end_turn")])
    monkeypatch.setattr(E, "PREDICTIONS_FILE", path)
    with pytest.raises(ValueError, match="zzz"):
        E.agreement_floor(["a", "zzz"])
    with pytest.raises(ValueError):
        E.agreement_floor([])
    write_predictions(path, [("a", "x", "x", "end_turn"), ("a", "x", "y", "end_turn")])
    with pytest.raises(ValueError, match="twice"):
        E.agreement_floor(["a"])


def test_the_floor_is_read_at_run_time_and_no_constant_is_in_code(tmp_path, monkeypatch):
    path = tmp_path / "p.csv"
    write_predictions(path, [("a", "x", "x", "end_turn"), ("b", "x", "y", "end_turn")])
    monkeypatch.setattr(E, "PREDICTIONS_FILE", path)
    first = E.agreement_floor(["a", "b"])
    write_predictions(path, [("a", "x", "y", "end_turn"), ("b", "x", "y", "end_turn")])
    assert E.agreement_floor(["a", "b"]) != first and E.agreement_floor(["a", "b"]) == 0.0 - E.AGREEMENT_MARGIN
    source = Path(E.__file__).read_text(encoding="utf-8")
    assert "0.6970" not in source and "0.647" not in source


def test_main_stops_before_any_call_when_a_run_id_has_no_prediction(tmp_path, monkeypatch):
    path = tmp_path / "p.csv"
    write_predictions(path, [("101001787894", "x", "x", "end_turn")])
    monkeypatch.setattr(E, "PREDICTIONS_FILE", path)
    with pytest.raises(ValueError, match="missing"):
        E.main(["--limit", "2"], client=object())


def test_summarize_uses_the_floor_of_the_run_ids(tmp_path, monkeypatch):
    path = tmp_path / "p.csv"
    write_predictions(path, [("a", "x", "x", "end_turn"), ("b", "x", "y", "end_turn")])
    monkeypatch.setattr(E, "PREDICTIONS_FILE", path)
    rows = [dict(rec(), label="x", body={"category": "x"})]
    assert E.summarize(rows, floor_ids=["a"])["category_agreement_floor"] == 1.0 - E.AGREEMENT_MARGIN
    assert E.summarize(rows, floor_ids=["a", "b"])["category_agreement_floor"] == 0.5 - E.AGREEMENT_MARGIN
    with pytest.raises(ValueError):
        E.summarize(rows, floor_ids=["a", "nope"])
