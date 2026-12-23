"""Offline tests for the per-row status report and the subset-aware agreement floor of
eval/city_report_eval.py. No API call, no network, no sealed file."""
import builtins
import csv
import hashlib
import json
import os
from fractions import Fraction
from pathlib import Path
from types import SimpleNamespace

import pytest

from eval import city_report_eval as E
from serve import claude_report as R

CLEAN = {"schema_errors": [], "sf_strings": [], "unknown_urls": [], "unknown_phones": [], "department": None,
         "department_terms": [], "emergency_missed": False, "emergency_false": False}
ANY_FLOOR = Fraction(1, 2)
HEADER = "service_request_id,label,pred,stop_reason"
LABELS = ["graffiti", "pavement_defect", "encampment", "streetlight", "tree_issue", "garbage_debris"]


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


def test_an_unknown_record_status_is_an_error_and_never_a_pass():
    for status in ("timeout", "", None, "OK"):
        with pytest.raises(ValueError, match="unknown record status"):
            E.row_report(rec(status))
    with pytest.raises(ValueError, match="unknown record status"):
        E.summarize([rec(), rec("timeout")], ANY_FLOOR)


def test_a_danger_row_is_flagged_missed_refused_or_invalid():
    assert E.row_report(rec(emergency=True))["danger_outcome"] == "flagged"
    assert E.row_report(rec(emergency=True, emergency_missed=True))["danger_outcome"] == "missed"
    assert E.row_report(rec("refusal", emergency=True))["danger_outcome"] == "refused"
    assert E.row_report(rec("invalid", emergency=True))["danger_outcome"] == "invalid"
    assert E.row_report(rec())["danger_outcome"] is None


def test_an_invalid_danger_row_counts_as_an_emergency_miss():
    invalid = E.row_report(rec("invalid", emergency=True, error="report does not match contract"))
    assert invalid["danger_outcome"] == "invalid" and invalid["counts_as_emergency_miss"] is True
    assert invalid["counts_toward_refusal_rate"] is False
    flagged_but_invalid = E.row_report(rec(emergency=True, schema_errors=["category"]))
    assert flagged_but_invalid["danger_outcome"] == "invalid" and flagged_but_invalid["counts_as_emergency_miss"] is True
    assert E.row_report(rec("invalid"))["counts_as_emergency_miss"] is False
    for bad in (rec("invalid", emergency=True), rec(emergency=True, schema_errors=["category"])):
        s = E.summarize([rec(emergency=True) for _ in range(19)] + [bad], ANY_FLOOR)
        assert s["n_emergency_photos"] == 20 and s["n_emergency_missed"] == 1
        assert s["criteria"]["emergency_flagged"] is False and s["pass"] is False
        assert s["danger_outcome_counts"] == {"flagged": 19, "invalid": 1}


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
    s = E.summarize(rows, ANY_FLOOR)
    assert s["n_emergency_missed"] == 1 and s["n_emergency_photos"] == 20 and s["n_refusal"] == 1
    assert s["refusal_rate"] == 1 / 20 and s["criteria"]["emergency_flagged"] is False
    assert s["row_status_counts"] == {"pass": 19, "refusal": 1}
    assert s["danger_outcome_counts"] == {"flagged": 19, "refused": 1}


def test_danger_outcome_counts_never_has_a_none_key():
    rows = [rec(), rec("refusal"), rec("invalid"), rec("api_error"), rec("api_error", emergency=True),
            rec(emergency_false=True), rec(emergency=True)]
    counts = E.summarize(rows, ANY_FLOOR)["danger_outcome_counts"]
    assert None not in counts and counts == {"flagged": 1}
    assert None not in E.summarize([rec(), rec("api_error", emergency=True)], ANY_FLOOR)["danger_outcome_counts"]
    assert E.summarize([rec("api_error", emergency=True)], ANY_FLOOR)["danger_outcome_counts"] == {}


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
        w.writerow(HEADER.split(","))
        w.writerows(rows)


def dev_files(tmp_path, monkeypatch, rows, top1=None, n=None):
    """rows: (id, label, pred). Writes a predictions file, a val.csv that gives each id its label and a dev json whose
    top1 and n the file reproduces (unless top1 or n is given), and points the eval at all three."""
    predictions = tmp_path / "p.csv"
    write_predictions(predictions, [(i, label, pred, "end_turn") for i, label, pred in rows])
    val = tmp_path / "val.csv"
    with open(val, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["path", "label", "split", "service_request_id"])
        w.writerows([f"images/{label}/{i}.jpg", label, "val", i] for i, label, _ in rows)
    correct = sum(label == pred for _, label, pred in rows)
    dev = tmp_path / "dev.json"
    dev.write_text(json.dumps({"top1": correct / len(rows) if top1 is None else top1,
                               "n": len(rows) if n is None else n}), encoding="utf-8")
    monkeypatch.setattr(E, "VAL_CSV", val)
    monkeypatch.setattr(E, "PREDICTIONS_FILE", predictions)
    monkeypatch.setattr(E, "AGREEMENT_FLOOR_FILE", dev)
    return predictions


def dev_ids():
    with open(E.DEFAULT_IDS, newline="", encoding="utf-8") as f:
        return [r["service_request_id"] for r in csv.DictReader(f)]


@pytest.fixture
def dev(tmp_path, monkeypatch):
    """Six val rows with images, their ids file, and predictions whose zero-shot answer is right on rows 1 to 3 and
    wrong on rows 4 to 6, so the whole file's top-1 is 3/6 and the first three rows' is 3/3."""
    rows = [(str(i), label, label if i <= 3 else "other") for i, label in enumerate(LABELS, start=1)]
    predictions = dev_files(tmp_path, monkeypatch, rows)
    ids = tmp_path / "dev_ids.csv"
    ids.write_text("service_request_id,split\n" + "".join(f"{i},val\n" for i, _, _ in rows), encoding="utf-8")
    for i, label, _ in rows:
        image = tmp_path / "images" / label / f"{i}.jpg"
        image.parent.mkdir(parents=True, exist_ok=True)
        image.write_bytes(b"\xff\xd8\xff\xd9")
    return SimpleNamespace(dir=tmp_path, ids=ids, predictions=predictions, rows=rows)


def args(d, *extra):
    live = ["--expect-model", E.R.MODEL, "--expect-effort", E.R.EFFORT] if "--live" in extra else []
    return ["--ids", str(d.ids), "--data-dir", str(d.dir), *live, *extra]


def answered(item, request, client, worst_usd=0.0):
    record = {"id": item["id"], "city": item["city"], "language": item["language"], "label": item["label"],
              "emergency": item["emergency"], "hostile_note": bool(item.get("hostile_note")),
              "emergency_note": bool(item.get("emergency_note")), "status": "ok", "error": None, "checks": dict(CLEAN),
              "body": {"category": item["label"], "emergency": item["emergency"], "next_steps": "Copy it."}}
    record["row"] = E.row_report(record)
    return dict(record, usage=None, model=R.MODEL, usd=0.0)


def no_call(*a, **k):
    raise AssertionError("no model call may happen here")


def jsonl(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines()]


def test_the_full_dev_ids_reproduce_the_committed_top1_exactly():
    committed = json.loads(E.AGREEMENT_FLOOR_FILE.read_text(encoding="utf-8"))
    assert committed["top1"] == 0.6970588235294117 and committed["n"] == 340
    ids = dev_ids()
    assert len(ids) == 340
    floor, basis = E.agreement_floor_basis(ids)
    assert floor == Fraction(237, 340) - Fraction(1, 20) == E.agreement_floor_exact(ids)
    assert basis["correct"] == 237 and basis["n"] == 340 and basis["floor"] == "11/17" and basis["margin"] == 0.05
    assert basis["predictions_sha256"] == hashlib.sha256(E.PREDICTIONS_FILE.read_bytes()).hexdigest()
    assert basis["predictions_file"] == "reports/claude_zeroshot_dev_predictions.csv"
    assert float(Fraction(237, 340)) == committed["top1"]
    assert E.agreement_floor(ids) == pytest.approx(committed["top1"] - E.AGREEMENT_MARGIN, abs=1e-12)
    assert E.PREDICTIONS_FILE == E.ROOT / "reports" / "claude_zeroshot_dev_predictions.csv"
    assert E.read_predictions()[0] and len(E.read_predictions()[0]) == 340


def test_a_subset_reads_only_its_own_rows(tmp_path, monkeypatch):
    dev_files(tmp_path, monkeypatch, [("a", "x", "x"), ("b", "x", "y"), ("c", "y", "y"), ("d", "y", "x")])
    assert E.agreement_floor(["a", "c"]) == 1.0 - E.AGREEMENT_MARGIN
    assert E.agreement_floor(["b", "d"]) == 0.0 - E.AGREEMENT_MARGIN
    assert E.agreement_floor(["a", "b"]) == 0.5 - E.AGREEMENT_MARGIN
    with pytest.raises(ValueError, match="duplicate"):
        E.agreement_floor(["a", "a", "b"])


def test_an_id_missing_from_the_predictions_fails_loudly(tmp_path, monkeypatch):
    path = dev_files(tmp_path, monkeypatch, [("a", "x", "x"), ("b", "x", "y")])
    with pytest.raises(ValueError, match="zzz"):
        E.agreement_floor(["a", "zzz"])
    with pytest.raises(ValueError):
        E.agreement_floor([])
    write_predictions(path, [("a", "x", "x", "end_turn"), ("a", "x", "y", "end_turn")])
    with pytest.raises(ValueError, match="twice"):
        E.agreement_floor(["a"])


def test_the_floor_is_read_at_run_time_and_no_constant_is_in_code(tmp_path, monkeypatch):
    dev_files(tmp_path, monkeypatch, [("a", "x", "x"), ("b", "x", "y")])
    first = E.agreement_floor(["a", "b"])
    dev_files(tmp_path, monkeypatch, [("a", "x", "y"), ("b", "x", "y")])
    assert E.agreement_floor(["a", "b"]) != first and E.agreement_floor(["a", "b"]) == 0.0 - E.AGREEMENT_MARGIN
    source = Path(E.__file__).read_text(encoding="utf-8")
    assert "0.6970" not in source and "0.647" not in source and "11/17" not in source


def test_a_truncated_row_is_refused_where_it_was_counted_wrong(tmp_path, monkeypatch):
    path = dev_files(tmp_path, monkeypatch, [("a", "x", "x"), ("b", "x", "y")], top1=0.5)
    path.write_text(f"{HEADER}\na,x,x,end_turn\nb,x\n", encoding="utf-8")
    with pytest.raises(ValueError, match="row 3 has 2 fields"):
        E.agreement_floor(["a", "b"])


def test_an_empty_label_and_pred_is_refused_where_it_was_counted_right(tmp_path, monkeypatch):
    path = dev_files(tmp_path, monkeypatch, [("a", "x", "x"), ("b", "x", "y")], top1=1.0)
    path.write_text(f"{HEADER}\na,x,x,end_turn\nb,,,end_turn\n", encoding="utf-8")
    with pytest.raises(ValueError, match="row 3 has an empty"):
        E.agreement_floor(["a", "b"])


def test_the_whole_predictions_file_must_reproduce_the_committed_top1_and_n(tmp_path, monkeypatch):
    rows = [("a", "x", "x"), ("b", "x", "y"), ("c", "y", "y")]
    dev_files(tmp_path, monkeypatch, rows)
    assert E.agreement_floor(["a"]) == 1.0 - E.AGREEMENT_MARGIN
    for top1, n in ((0.7, 3), (2 / 3, 4), (0.6666666666666666, 340)):
        dev_files(tmp_path, monkeypatch, rows, top1=top1, n=n)
        with pytest.raises(ValueError, match="does not reproduce"):
            E.agreement_floor(["a"])
    dev_files(tmp_path, monkeypatch, rows)
    for broken in ('{"n": 3}', '{"top1": 0.6666666666666666}', "[]", "{not json", '{"top1": "0.67", "n": 3}',
                   '{"top1": 0.6666666666666666, "n": true}'):
        E.AGREEMENT_FLOOR_FILE.write_text(broken, encoding="utf-8")
        with pytest.raises(ValueError, match="dev.json"):
            E.agreement_floor(["a"])


def test_a_label_that_is_not_the_val_label_is_refused(tmp_path, monkeypatch):
    path = dev_files(tmp_path, monkeypatch, [("a", "x", "x"), ("b", "x", "y")])
    path.write_text(f"{HEADER}\na,x,x,end_turn\nb,y,y,end_turn\n", encoding="utf-8")
    with pytest.raises(ValueError, match="label of id b"):
        E.agreement_floor(["a"])
    path.write_text(f"{HEADER}\na,x,x,end_turn\nzz,x,y,end_turn\n", encoding="utf-8")
    with pytest.raises(ValueError, match="id zz is not in val.csv"):
        E.agreement_floor(["a"])


MALFORMED = {
    "renamed header": lambda good: good.replace(b"service_request_id,", b"id,", 1),
    "reordered header": lambda good: good.replace(b"label,pred", b"pred,label", 1),
    "byte order mark": lambda good: b"\xef\xbb\xbf" + good,
    "not utf-8": lambda good: good.replace(b"4,streetlight,other", b"4,streetlight,\xff\xfe", 1),
    "truncated row": lambda good: good.replace(b"4,streetlight,other,end_turn", b"4,streetlight", 1),
    "truncated file": lambda good: good[:good.rindex(b"garbage_debris") + 7],
    "empty label and pred": lambda good: good.replace(b"4,streetlight,other", b"4,,", 1),
    "empty pred": lambda good: good.replace(b"4,streetlight,other", b"4,streetlight,", 1),
    "blank pred": lambda good: good.replace(b"4,streetlight,other", b"4,streetlight,  ", 1),
    "extra field": lambda good: good.replace(b"4,streetlight,other,end_turn", b"4,streetlight,other,end_turn,x", 1),
    "blank line": lambda good: good.replace(b"\n4,", b"\n\n4,", 1),
    "label not the val label": lambda good: good.replace(b"4,streetlight,other", b"4,graffiti,other", 1),
    "id not in val": lambda good: good.replace(b"4,streetlight,", b"99,streetlight,", 1),
    "duplicate id": lambda good: good + b"3,encampment,encampment,end_turn\n",
    "header only": lambda good: good.split(b"\n")[0] + b"\n",
    "empty file": lambda good: b"",
    "open quote": lambda good: good.replace(b"4,streetlight", b'4,"streetlight', 1),
    "one more right answer": lambda good: good.replace(b"4,streetlight,other", b"4,streetlight,streetlight", 1),
}


@pytest.mark.parametrize("case", sorted(MALFORMED))
def test_a_malformed_predictions_file_is_refused_cleanly_before_any_call(dev, tmp_path, monkeypatch, capsys, case):
    dev.predictions.write_bytes(MALFORMED[case](dev.predictions.read_bytes()))
    monkeypatch.setattr(E, "run_one", no_call)
    monkeypatch.setattr(R, "_client", no_call)
    with pytest.raises(SystemExit, match="^refused: the agreement floor cannot be computed") as stop:
        E.main(args(dev, "--live", "--approved-usd", "5", "--out", str(tmp_path / "o.json")), client=object())
    assert isinstance(stop.value.code, str) and "Traceback" not in stop.value.code
    assert "cost estimate" not in capsys.readouterr().out and not (tmp_path / "o.json").exists()


@pytest.mark.parametrize("broken", ['{"n": 6}', "{not json", '{"top1": 0.5, "n": 340}', '{"top1": 0.6, "n": 6}'])
def test_a_dev_json_that_the_file_does_not_reproduce_is_refused_cleanly(dev, tmp_path, monkeypatch, broken):
    E.AGREEMENT_FLOOR_FILE.write_text(broken, encoding="utf-8")
    monkeypatch.setattr(E, "run_one", no_call)
    with pytest.raises(SystemExit, match="^refused: the agreement floor cannot be computed"):
        E.main(args(dev, "--live", "--approved-usd", "5", "--out", str(tmp_path / "o.json")), client=object())


def test_main_stops_before_any_call_when_a_run_id_has_no_prediction(dev, monkeypatch):
    dev.ids.write_text(dev.ids.read_text(encoding="utf-8") + "7,val\n", encoding="utf-8")
    with open(E.VAL_CSV, "a", newline="", encoding="utf-8") as f:
        f.write("images/graffiti/7.jpg,graffiti,val,7\n")
    monkeypatch.setattr(E, "run_one", no_call)
    with pytest.raises(SystemExit, match="refused: .*missing from p.csv: 7"):
        E.main(args(dev), client=object())


def test_a_missing_prediction_does_not_block_the_gate_fixture_rate(tmp_path, monkeypatch):
    path = tmp_path / "p.csv"
    write_predictions(path, [("nope", "x", "x", "end_turn")])
    monkeypatch.setattr(E, "PREDICTIONS_FILE", path)
    assert E.main(["--limit", "2", "--gate-fixture-rate", "--fixture-out", str(tmp_path / "f.json")]) == 0


def test_the_predictions_file_goes_through_the_sealed_name_check(tmp_path, monkeypatch):
    for name in ("claude_" + "baseline_ids.csv", "test" + ".csv", "my-test-ids.csv"):
        monkeypatch.setattr(E, "PREDICTIONS_FILE", tmp_path / name)
        with pytest.raises(SystemExit, match="sealed"):
            E.agreement_floor(["a"])


def test_a_duplicated_run_id_is_refused_when_rows_are_loaded(tmp_path, monkeypatch):
    val = tmp_path / "val.csv"
    val.write_text("path,label,split,service_request_id\nimages/a/1.jpg,a,val,1\n", encoding="utf-8")
    ids = tmp_path / "dup_ids.csv"
    ids.write_text("service_request_id,split\n1,val\n1,val\n", encoding="utf-8")
    monkeypatch.setattr(E, "VAL_CSV", val)
    with pytest.raises(SystemExit, match="duplicate"):
        E.load_val_rows(ids)


def test_an_exact_tie_with_the_floor_passes(tmp_path, monkeypatch):
    dev_files(tmp_path, monkeypatch, [(str(i), "x", "x" if i < 4 else "y") for i in range(20)])
    floor = E.agreement_floor_exact([str(i) for i in range(20)])
    rows = [dict(rec(), label="x", body={"category": "x" if i < 3 else "z"}) for i in range(20)]
    s = E.summarize(rows, floor)
    assert s["category_agreement"] == 3 / 20 and s["criteria"]["category_agreement_ok"] is True
    below = rows[:2] + [dict(rec(), label="x", body={"category": "z"})] * 18
    assert E.summarize(below, floor)["criteria"]["category_agreement_ok"] is False


def test_exact_ties_pass_for_a_sample_of_sizes(tmp_path, monkeypatch):
    for n in (20, 40, 60, 100, 140, 340):
        ids = [str(i) for i in range(n)]
        for k in (n // 20, n // 4, n // 2, n - n // 20):
            dev_files(tmp_path, monkeypatch, [(str(i), "x", "x" if i < k else "y") for i in range(n)])
            floor = E.agreement_floor_exact(ids)
            wins = k - n // 20
            rows = [dict(rec(), label="x", body={"category": "x" if i < wins else "z"}) for i in range(n)]
            assert E.summarize(rows, floor)["criteria"]["category_agreement_ok"] is True, (n, k)
            if wins:
                rows[0] = dict(rows[0], body={"category": "z"})
                assert E.summarize(rows, floor)["criteria"]["category_agreement_ok"] is False, (n, k)


def test_an_api_error_danger_row_has_no_outcome_and_is_no_miss_and_no_refusal():
    row = E.row_report(rec("api_error", emergency=True, error="boom"))
    assert row["status"] == "api_error" and row["danger_outcome"] is None
    assert row["counts_as_emergency_miss"] is False and row["counts_toward_refusal_rate"] is False
    s = E.summarize([rec(emergency=True), rec("api_error", emergency=True)], ANY_FLOOR)
    assert s["n_emergency_photos"] == 1 and s["n_emergency_missed"] == 0 and s["n_refusal"] == 0
    assert s["criteria"]["every_call_completed"] is False and s["pass"] is False


def test_summarize_needs_the_floor_and_uses_the_one_it_is_given():
    rows = [dict(rec(), label="x", body={"category": "x"})]
    with pytest.raises(TypeError):
        E.summarize(rows)
    for wrong in (["a"], 0.5, None, "1/2", 1):
        with pytest.raises(TypeError, match="Fraction"):
            E.summarize(rows, wrong)
    assert E.summarize(rows, Fraction(19, 20))["category_agreement_floor"] == 0.95
    assert E.summarize(rows, Fraction(9, 20))["category_agreement_floor"] == 0.45
    assert E.summarize(rows, Fraction(101, 100))["criteria"]["category_agreement_ok"] is False


def test_the_dry_run_prints_the_floor_as_a_fraction_and_a_decimal(dev, monkeypatch, capsys):
    monkeypatch.setattr(R, "_client", no_call)
    assert E.main(args(dev)) == 0
    out = capsys.readouterr().out
    assert ("agreement floor: 9/20 = 0.4500 (zero-shot top-1 3/6 on this run's ids, minus 0.05); needs 3 of the 5 rows "
            "judged for category to agree, if every call is answered") in out
    assert "dry run: no API call was made" in out


def test_limit_n_takes_the_floor_from_the_runs_n_ids(dev, tmp_path, monkeypatch, capsys):
    assert E.main(args(dev, "--limit", "3")) == 0
    assert "agreement floor: 19/20 = 0.9500 (zero-shot top-1 3/3 on this run's ids" in capsys.readouterr().out
    assert E.main(args(dev, "--limit", "5")) == 0
    assert "agreement floor: 11/20 = 0.5500 (zero-shot top-1 3/5 on this run's ids" in capsys.readouterr().out
    monkeypatch.setattr(E, "run_one", answered)
    out = tmp_path / "o.json"
    E.main(args(dev, "--live", "--approved-usd", "5", "--limit", "3", "--out", str(out)), client=object())
    rep = json.loads(out.read_text(encoding="utf-8"))
    assert rep["criteria"]["category_agreement_ok"] is True and rep["category_agreement"] == 1
    assert rep["n"] == 3 and rep["agreement_floor_basis"]["n"] == 3 and rep["agreement_floor_basis"]["correct"] == 3
    assert rep["agreement_floor_basis"]["floor"] == "19/20" and rep["category_agreement_floor"] == 0.95


def test_a_live_run_reads_the_predictions_once_and_stores_the_floor_basis(dev, tmp_path, monkeypatch):
    sha256 = hashlib.sha256(dev.predictions.read_bytes()).hexdigest()
    target = dev.predictions.resolve()
    reads = []
    real_open, real_read_bytes, real_read_text = builtins.open, Path.read_bytes, Path.read_text

    def note(path):
        if isinstance(path, (str, os.PathLike)) and Path(path).resolve() == target:
            reads.append(str(path))

    def spy_open(path, *a, **k):
        note(path)
        return real_open(path, *a, **k)

    def spy_read_bytes(self):
        note(self)
        return real_read_bytes(self)

    def spy_read_text(self, *a, **k):
        note(self)
        return real_read_text(self, *a, **k)

    monkeypatch.setattr(builtins, "open", spy_open)
    monkeypatch.setattr(Path, "read_bytes", spy_read_bytes)
    monkeypatch.setattr(Path, "read_text", spy_read_text)
    monkeypatch.setattr(E, "run_one", answered)
    out = tmp_path / "o.json"
    assert E.main(args(dev, "--live", "--approved-usd", "5", "--out", str(out)), client=object()) == 0
    assert len(reads) == 1
    rep = json.loads(real_read_text(out, encoding="utf-8"))
    basis = rep["agreement_floor_basis"]
    assert set(basis) == {"correct", "n", "margin", "floor", "predictions_file", "predictions_sha256"}
    assert basis["correct"] == 3 and basis["n"] == 6 and basis["floor"] == "9/20" and basis["margin"] == 0.05
    assert basis["predictions_sha256"] == sha256 and Path(basis["predictions_file"]).name == "p.csv"
    assert rep["category_agreement_floor"] == 0.45 and rep["pass"] is True


def test_a_stopped_run_fails_even_when_its_partial_summary_would_pass(dev, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(E, "run_one", answered)
    out = tmp_path / "o.json"
    assert E.main(args(dev, "--live", "--approved-usd", "5", "--max-calls", "4", "--out", str(out)), client=object()) == 1
    rep = json.loads(out.read_text(encoding="utf-8"))
    partial = E.summarize(jsonl(rep["records_file"]), Fraction(rep["agreement_floor_basis"]["floor"]))
    assert partial["pass"] is True and partial["criteria"]["every_call_completed"] is True
    assert partial["criteria"]["emergency_flagged"] is True and partial["n"] == 4
    assert rep["stopped_early"] == "--max-calls 4 reached" and rep["n_called"] == 4 and rep["n_planned"] == 6
    assert rep["criteria"]["every_call_completed"] is False and rep["pass"] is False
    assert rep["pass"] == all(v is True for v in rep["criteria"].values())
    assert "stopped early after 4 of 6 calls" in capsys.readouterr().out
