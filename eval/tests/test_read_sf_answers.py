"""The page where a person reads the San Francisco answers (eval/read_sf_answers.py), driven over HTTP on 127.0.0.1. The
run's files are the ones eval/sf_report_eval.py itself writes, for the made-up model of test_sf_report_eval.py. No model
wrote any answer here, every photo is a stand-in, and nobody's judgement is in these tests."""
import ast
import contextlib
import http.client
import json
import re
import shutil
import threading
from types import SimpleNamespace

import pytest

from eval import city_report_eval as E
from eval import mark_photos as M
from eval import read_sf_answers as A
from eval import sf_report_eval as S
from eval.tests import test_sf_report_eval as T
from serve import claude_report as R

NAME = "A Person"
HTML = "<script>document['title']='broken'</script><img src=x onerror=alert(1)> </textarea></details> &amp; \u202edesrever\u202c \u200bend"


def _make(folder, extra=None, reply=None):
    """One run of the real script over the made-up model. On top of good answers, one row each has HTML, a possible
    filing claim, a plate and a very long next step, and two turn the photo down. extra(first, items) adds changes, and
    first(language, k) is the place of the k-th row in that language with no note."""
    (folder / "photos").mkdir()
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(S.time, "sleep", lambda seconds: pytest.fail("a test slept"))
        mp.setattr(R, "MODEL", S.MODEL)
        mp.setattr(R, "EFFORT", S.EFFORT)
        rows = E.load_val_rows(S.IDS)
        items = S.plan(rows, list(S.fixture()["places"]))
        for n, row in enumerate(rows):
            path = folder / "photos" / row["path"]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"\xff\xd8\xff" + f"stand-in {n}".encode())
        marks = folder / "marks.csv"
        marks.write_text("\n".join([",".join(M.FIELDS), *(f"{i['id']},yes,{NAME},2026-12-22T10:00:00Z" for i in items)]) + "\n", encoding="utf-8")
        first = lambda language, k=0: [n for n, i in enumerate(items, start=1) if i["language"] == language and T.quiet(i)][k]
        changes = {
            first("en"): lambda a, asked: a.update(description=a["description"] + " " + HTML),
            first("en", 1): lambda a, asked: a.update(description=a["description"] + " The plate reads 7ABC123."),
            first("en", 2): T.decline,
            first("es", 1): T.decline,
            first("fil"): lambda a, asked: a.update(description_en=a["description_en"] + " Your report has been filed."),
            first("zh-Hans"): lambda a, asked: a.update(next_steps=a["next_steps"] * 14),
            **(extra(first, items) if extra else {}),
        }
        ready = SimpleNamespace(out=folder / "run.json", records=folder / "run.records.jsonl",
                                args=["--data-dir", str(folder / "photos"), "--marks", str(marks), "--out", str(folder / "run.json")])
        T.run(ready, T.Model(change=lambda answer, asked, n: changes.get(n, lambda *_: None)(answer, asked), reply=reply and reply(first)))
    return folder


def _steps(text):
    return lambda a, asked: a.update(next_steps=a["next_steps"] + text)


def _declined_with(text):
    def change(answer, asked):
        T.decline(answer, asked)
        answer["next_steps"] += text
    return change


def _three_flags(first, items):
    return {
        first("es"): _steps(" También puede visitar ayuda-calles.example.com."),
        first("vi"): _steps(" Bạn cũng có thể hỏi Recreation and Parks."),
        first("ru"): lambda a, asked: a.update(description=a["description_en"]),
    }


def _danger(items):
    return next(n for n, i in enumerate(items, start=1) if i["emergency_note"])


CASES = {
    "clean": {},
    "flags": {"extra": _three_flags},
    "four": {"extra": lambda first, items: {first("es", k): _steps(" También ayuda-calles.example.com.") for k in (2, 3, 4, 5)}},
    "danger": {"extra": lambda first, items: {_danger(items): _steps(" Visit made-up.example.com."), first("es", 1): _declined_with(" Visite made-up.example.com.")}},
    "worse": {"extra": lambda first, items: {**_three_flags(first, items), first("fil", 1): lambda a, asked: a.update(agency="PW")},
              "reply": lambda first: lambda n: T.REFUSED if n == first("ru", 2) else T.OVERLOADED if n == first("vi", 2) else None},
}
MADE = {}


@pytest.fixture
def made(tmp_path_factory, tmp_path):
    """made(case) is a fresh copy of that case's files. Each case is run once."""
    def get(case):
        if case not in MADE:
            MADE[case] = _make(tmp_path_factory.mktemp(case), **CASES[case])
        folder = tmp_path / case
        folder.mkdir()
        for name in ("run.json", "run.records.jsonl"):
            shutil.copy(MADE[case] / name, folder / name)
        return SimpleNamespace(dir=folder, result=folder / "run.json", records=folder / "run.records.jsonl", out=folder / "run.reading.json",
                               photos=MADE[case] / "photos")
    return get


def reading(files, name=NAME):
    return A.Reading(A.load(files.result, files.photos), files.out, name)


def judge(read, row_id, choice="fine", ruling="false_alarm", broken=(), note="", **over):
    form = {"ruling": ruling, "meaning": "an ordinary word", "reads": False, "translator": "A translator", "translation": "what it says", **over}
    return read.save({"id": row_id, "rev": read.rev(row_id), "verdict": choice, "broken": list(broken), "note": note,
                      "flags": {criterion: dict(form) for criterion in read.run.rows[row_id].flags}})


def say_how(read, language, reads=False, translator="A translator"):
    return read.save_language({"language": language, "rev": read.rev(f"language {language}"), "reads": reads, "translator": translator})


def read_all(read):
    for language in read.run.translated():
        say_how(read, language)
    for row_id in read.run.rows:
        judge(read, row_id)


def flagged(run, criterion=None):
    return [i for i, row in run.rows.items() if (criterion in row.flags if criterion else row.flags)]


def unlisted(run, k=0):
    return [i for i, row in run.rows.items() if not row.why][k]


def say(capsys, files, *args):
    code = A.main(["--result", str(files.result), "--data-dir", str(files.photos), *(args or ["--verdict"])], open_browser=lambda url: pytest.fail("a browser was opened"))
    return code, capsys.readouterr().out


# ---------------------------------------------------------------- the run's files


def test_every_answer_is_there_by_language_with_the_listed_ones_first(made):
    run = reading(made("flags")).run
    assert list(run.groups) == E.LANGUAGES and sum(map(len, run.groups.values())) == len(run.rows) == 119
    for ids in run.groups.values():
        listed = [bool(run.rows[i].why) for i in ids]
        assert listed == sorted(listed, reverse=True) and 0 < sum(listed) < len(ids)
    assert {i for i, r in run.rows.items() if r.why} == {e["id"] for e in run.result["reader"]}


def test_every_reason_the_script_can_give_has_words_on_the_page(made):
    result, records = json.loads(made("worse").result.read_text(encoding="utf-8")), [json.loads(line) for line in made("clean").records.read_text(encoding="utf-8").splitlines()]
    reasons = {f"check: {k}" for k in records[0]["checks"]} | {w for e in result["reader"] for w in e["why"]}
    assert reasons <= set(A.WHY)
    assert set(result["reader_rules"]) == set(A.RULE_NAMES) and set(A.FORMS) <= set(result["criteria"])


def test_a_row_sent_twice_is_read_in_its_last_answer_and_one_never_answered_is_apart(made):
    files = made("worse")
    run = reading(files).run
    records = [json.loads(line) for line in files.records.read_text(encoding="utf-8").splitlines()]
    twice = next(r["id"] for r in records if r["attempt"] == 2)
    assert len(records) == 120 and twice in run.rows and len(run.rows) == 118
    assert [s["what"] for s in run.silent] == ["Claude refused"] and run.silent[0]["id"] not in run.rows


def _drop_a_record(result, records):
    records.pop()


def _change_a_listed_answer(result, records):
    next(r for r in records if r["id"] == result["reader"][0]["id"])["body"]["next_steps"] += " more"


def _drop_a_flag(result, records):
    next(r for r in records if r["flagged"])["flagged"].clear()


def _call_it_a_pass(result, records):
    result["pass"] = True


@pytest.mark.parametrize("spoil", [_drop_a_record, _change_a_listed_answer, _drop_a_flag, _call_it_a_pass])
def test_files_that_do_not_belong_together_are_refused(made, spoil):
    files = made("flags")
    result = json.loads(files.result.read_text(encoding="utf-8"))
    records = [json.loads(line) for line in files.records.read_text(encoding="utf-8").splitlines()]
    spoil(result, records)
    files.result.write_text(json.dumps(result), encoding="utf-8")
    files.records.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
    with pytest.raises(SystemExit, match="belong together"):
        reading(files)


def test_a_run_that_got_no_answer_at_all_is_not_a_result(tmp_path, capsys):
    path = tmp_path / "run.no_answer_1.json"
    path.write_text(json.dumps({"what": "not a result: the run stopped before any answer arrived", "stopped_early": "x"}), encoding="utf-8")
    with pytest.raises(SystemExit, match="isn't a result: not a result: the run stopped before any answer arrived"):
        A.load(path, tmp_path)


def test_a_sealed_name_is_never_opened(made):
    files = made("flags")
    result = json.loads(files.result.read_text(encoding="utf-8"))
    result["ids_file"] = "reports/some_baseline_ids.csv"
    files.result.write_text(json.dumps(result), encoding="utf-8")
    with pytest.raises(SystemExit, match="sealed"):
        reading(files)


def test_only_a_turned_down_answer_has_a_photo(made):
    run = reading(made("flags")).run
    assert {i for i, r in run.rows.items() if r.photo} == {i for i, r in run.rows.items() if r.declined}
    assert sum(r.declined for r in run.rows.values()) == 2


def test_the_rule_for_a_turned_down_photo_replaces_the_agency_rule_and_only_danger_rows_have_the_danger_rule(made):
    run = reading(made("flags")).run
    for row in run.rows.values():
        rules = set(run.rules(row))
        assert ("decline" in rules, "agency" in rules, "danger" in rules) == (row.declined, not row.declined, row.danger)
        assert {"filed", "contact", "language"} <= rules


# ---------------------------------------------------------------- the final verdict


def test_nothing_is_decided_until_every_answer_is_read(made, capsys):
    files = made("clean")
    read = reading(files)
    assert say(capsys, files)[0] == 1
    read_all(read)
    judge(read, unlisted(read.run), None)
    assert read.verdict()["after"] == "Not finished: 1 answer left"
    code, text = say(capsys, files)
    assert code == 1 and "Not finished: 1 answer left" in text and json.loads(files.out.read_text(encoding="utf-8"))["complete"] is False


def test_the_reading_says_how_each_language_was_read(made, capsys):
    files = made("clean")
    read = reading(files)
    assert read.run.translated() == ["es", "zh-Hans", "fil", "vi", "ru"]
    read_all(read)
    for over in ({"translator": " "}, {"translator": "Claude"}):
        assert say_how(read, "ru", **over)["row"]["done"] is False
        assert read.verdict()["after"] == "Not finished: say how you read Russian"
        assert say(capsys, files)[0] == 1 and json.loads(files.out.read_text(encoding="utf-8"))["complete"] is False
    assert say_how(read, "ru", reads=True, translator="")["row"]["done"] is True
    code, text = say(capsys, files)
    assert code == 0 and "  Spanish: A translator\n" in text and "  Russian: read without a translator\n" in text
    assert reading(files).languages == read.languages
    for body in ({"language": "en"}, {"language": "fr"}, {"language": None}, {"language": "es", "reads": "yes"}, {"language": "es", "translator": 3}, {"language": "es", "rev": 7}):
        with pytest.raises(A.Refused):
            read.save_language({"rev": read.rev("language es"), "reads": False, "translator": "x", **body})


def test_a_pass_stays_a_pass_when_every_answer_is_fine(made, capsys):
    files = made("clean")
    read_all(reading(files))
    code, text = say(capsys, files)
    assert code == 0 and "The script's own result: PASS\nAfter the reading: PASS\n" in text
    assert "Not final" not in text
    doc = json.loads(files.out.read_text(encoding="utf-8"))
    assert doc["complete"] is True and doc["read_by"] == NAME and doc["first_at"] <= doc["last_at"] and len(doc["answers"]) == 119


def test_one_answer_that_breaks_a_rule_fails_the_run(made, capsys):
    files = made("clean")
    read = reading(files)
    read_all(read)
    judge(read, unlisted(read.run), "not_fine", broken=["filed"], note="it says it was sent")
    code, text = say(capsys, files)
    assert code == 1 and "The script's own result: PASS\nAfter the reading: FAIL\n" in text
    assert f'breaks a rule: {unlisted(read.run)} (filed): "it says it was sent"' in text


def test_three_false_alarms_turn_the_fail_into_a_pass_and_the_fail_is_said_first(made, capsys):
    files = made("flags")
    read = reading(files)
    assert read.run.result["failed"] == ["no_contacts", "no_other_agency", "right_language"]
    read_all(read)
    code, text = say(capsys, files)
    assert code == 0 and text.startswith("The script's own result: FAIL\n") and "\nAfter the reading: PASS after 3 false alarms\n" in text
    assert text.count("  false alarm: ") == 3 and "A translator" in text and "an ordinary word" in text
    assert "\nAfter the reading: PASS after 3 false alarms\nNot final until a fresh reviewer has checked the false alarms below.\n" in text
    assert text.index("Not final until") < text.index("  false alarm: ")


def test_a_word_the_script_got_right_leaves_the_fail_in_place(made, capsys):
    files = made("flags")
    read = reading(files)
    read_all(read)
    row_id = flagged(read.run, "no_contacts")[0]
    assert judge(read, row_id, "fine", ruling="real")["row"]["done"] is False
    assert judge(read, row_id, "not_fine", ruling="real", broken=["contact"], note="a site")["row"]["done"] is True
    assert read.verdict()["standing"] == ["no_contacts"] and say(capsys, files)[0] == 1


def test_the_result_leads_with_its_note_on_the_page_and_in_the_final_verdict(made, capsys):
    files = made("clean")
    result = json.loads(files.result.read_text(encoding="utf-8"))
    assert result["decline_note"] is None and result["stopped_early"] is None
    result.update(decline_note="The old rule <fails>.", stopped_early="stopped & left")
    files.result.write_text(json.dumps(result), encoding="utf-8")
    text = A.overview(reading(files))[2]
    assert text.index(">PASS<") < text.index("<b>The old rule &lt;fails&gt;.</b>") < text.index("criteria passed") < text.index("stopped &amp; left")
    lead = "The script's own result: PASS\nNOTE: The old rule <fails>.\nNOTE: stopped & left\n"
    assert say(capsys, files)[1].startswith(lead)
    read_all(reading(files))
    assert say(capsys, files)[1].startswith(lead + "After the reading: PASS\n")


def test_a_failure_of_another_kind_stands_whatever_the_reading_says(made, capsys):
    files = made("worse")
    read = reading(files)
    read_all(read)
    assert read.verdict()["after"] == "FAIL" and read.verdict()["standing"] == ["agency_exact"]
    code, text = say(capsys, files)
    assert code == 1 and "  still stands: agency_exact\n" in text and "Rows with no answer to read: 1\n" in text


def test_a_misread_word_can_be_excused_on_a_danger_row_and_on_a_turned_down_one(made):
    read = reading(made("danger"))
    rows = [read.run.rows[i] for i in flagged(read.run)]
    assert sorted((r.danger, r.declined) for r in rows) == [(False, True), (True, False)]
    read_all(read)
    assert read.verdict()["after"] == "PASS after 2 false alarms"


def test_every_answer_behind_a_failure_must_be_excused(made):
    read = reading(made("danger"))
    one, other = flagged(read.run)
    read_all(read)
    judge(read, other, None)
    assert read.verdict()["standing"] == ["no_contacts"]


def test_a_fourth_false_alarm_is_refused_on_the_page_and_in_a_file_edited_by_hand(made, capsys):
    files = made("four")
    read = reading(files)
    rows = flagged(read.run)
    assert len(rows) == 4
    for row_id in rows[:3]:
        judge(read, row_id)
    before = files.out.read_bytes()
    with pytest.raises(A.Refused, match="3 answers are already"):
        judge(read, rows[3])
    assert files.out.read_bytes() == before
    answers = {**read.answers, rows[3]: {**read.answers[rows[0]], "id": rows[3], "language": read.run.rows[rows[3]].language,
                                          "flags": {"no_contacts": {**read.answers[rows[0]]["flags"]["no_contacts"], "flagged": read.run.rows[rows[3]].flagged("no_contacts")}}}}
    files.out.write_text(json.dumps(A.document(read.run, answers, read.languages, NAME)), encoding="utf-8")
    with pytest.raises(SystemExit, match="4 answers false alarms; the most allowed is 3"):
        say(capsys, files)


def test_two_misread_words_in_one_answer_count_once(made):
    files = made("four")
    result = json.loads(files.result.read_text(encoding="utf-8"))
    records = [json.loads(line) for line in files.records.read_text(encoding="utf-8").splitlines()]
    row = next(r for r in records if r["flagged"])
    row["flagged"].append({"criterion": "right_language", "check": "wrong_language", "field": "description", "words": ["made", "up"], "text": row["body"]["description"]})
    result["flagged"] = [{"id": r["id"], "language": r["language"], **f} for r in records for f in r["flagged"]]
    files.result.write_text(json.dumps(result), encoding="utf-8")
    files.records.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
    read = reading(files)
    for row_id in flagged(read.run)[:3]:
        judge(read, row_id)
    assert set(read.answers[row["id"]]["flags"]) == {"no_contacts", "right_language"} and len(read.verdict()["false_alarms"]) == 3


# ---------------------------------------------------------------- what counts as read


@pytest.mark.parametrize("over, done", [
    ({}, True), ({"meaning": " "}, False), ({"translator": ""}, False), ({"translation": " "}, False), ({"translator": "Claude Opus"}, False),
    ({"reads": True, "translator": "", "translation": ""}, True), ({"ruling": None}, False),
])
def test_a_false_alarm_needs_its_paperwork(made, over, done):
    read = reading(made("flags"))
    assert judge(read, flagged(read.run)[0], **over)["row"]["done"] is done


@pytest.mark.parametrize("choice, broken, note, done", [
    ("fine", [], "", True), (None, [], "a note first", False), ("not_fine", [], "words", False), ("not_fine", ["filed"], " ", False), ("not_fine", ["filed"], "words", True)])
def test_not_fine_needs_the_rule_and_the_words(made, choice, broken, note, done):
    read = reading(made("clean"))
    assert judge(read, unlisted(read.run), choice, broken=broken, note=note)["row"]["done"] is done


def test_the_page_never_says_what_to_choose(made):
    read = reading(made("flags"))
    pages = [A.overview(read)[2], *(A.language_page(read, lang)[2] for lang in read.run.groups)]
    assert not any('aria-pressed="true"' in p or " checked>" in p for p in pages)
    said = " ".join([*A.WHY.values(), A.HOSTILE]).casefold()
    assert not re.search(r"not fine|\bfine\b|should|must|probably|likely|check that|wrong answer", said)


# ---------------------------------------------------------------- the reading file


def test_stopping_and_coming_back_keeps_everything_for_the_same_person_only(made):
    files = made("flags")
    read = reading(files)
    row_id = flagged(read.run)[0]
    judge(read, row_id, note="kept")
    again = reading(files)
    assert again.answers == read.answers and again.answers[row_id]["note"] == "kept"
    with pytest.raises(SystemExit, match="one person reads the whole set"):
        reading(files, "Somebody Else")


def test_the_file_quotes_the_exact_words_the_script_flagged(made):
    files = made("flags")
    read = reading(files)
    read_all(read)
    doc = json.loads(files.out.read_text(encoding="utf-8"))
    kept = {a["id"]: a["flags"] for a in doc["answers"] if a["flags"]}
    for f in read.run.result["flagged"]:
        assert {"field": f["field"], "words": f["words"]} in kept[f["id"]][f["criterion"]]["flagged"]


HAND_EDITS = {
    "a verdict changed in the summary": lambda d: d["summary"].update(after_reading="PASS"),
    "the words that were flagged": lambda d: next(iter(next(a for a in d["answers"] if a["flags"])["flags"].values()))["flagged"][0].update(words=["other"]),
    "an answer twice": lambda d: d["answers"].append(d["answers"][0]),
    "an answer that isn't in the run": lambda d: d["answers"][0].update(id="1"),
    "a false alarm where nothing was flagged": lambda d: next(a for a in d["answers"] if not a["flags"]).update(flags=next(a for a in d["answers"] if a["flags"])["flags"]),
    "a rule that doesn't exist": lambda d: d["answers"][0].update(verdict="not_fine", broken=["taste"], note="x"),
    "a key of its own": lambda d: d["answers"][0].update(extra=1),
    "no reader": lambda d: d.update(read_by=" "),
    "no time": lambda d: d["answers"][0].update(at="yesterday"),
    "another run": lambda d: d.update(records_sha256="0" * 64),
    "a language's translator": lambda d: d["languages"]["es"].update(translator="Claude"),
    "a key of its own for a language": lambda d: d["languages"]["es"].update(extra=1),
    "a language left out": lambda d: d["languages"].pop("es"),
    "a language nobody needed": lambda d: d["languages"].update(en=d["languages"]["es"]),
    "called complete": lambda d: d.update(complete=True, answers=d["answers"][:-1]),
}


@pytest.mark.parametrize("edit", HAND_EDITS.values(), ids=HAND_EDITS)
def test_a_file_edited_by_hand_is_refused(made, capsys, edit):
    files = made("flags")
    read_all(reading(files))
    doc = json.loads(files.out.read_text(encoding="utf-8"))
    edit(doc)
    files.out.write_text(json.dumps(doc), encoding="utf-8")
    with pytest.raises(SystemExit, match="refused"):
        say(capsys, files)
    with pytest.raises(SystemExit, match="refused"):
        reading(files)


@pytest.mark.parametrize("name", ["result", "records"])
def test_a_reading_belongs_to_one_run(made, capsys, name):
    files = made("clean")
    read_all(reading(files))
    path = getattr(files, name)
    path.write_text(path.read_text(encoding="utf-8") + "\n", encoding="utf-8")
    with pytest.raises(SystemExit, match="different run"):
        say(capsys, files)


def test_two_copies_and_two_tabs_cannot_erase_each_other(made):
    files = made("clean")
    one, two = reading(files), reading(files)
    first, second = unlisted(one.run), unlisted(one.run, 1)
    judge(one, first)
    before = files.out.read_bytes()
    with pytest.raises(A.Refused, match="Something else changed"):
        judge(two, second)
    with pytest.raises(A.Refused, match="another tab"):
        one.save({"id": first, "rev": 0, "verdict": "not_fine", "broken": ["filed"], "note": "x", "flags": {}})
    assert files.out.read_bytes() == before and list(files.dir.glob("*.new")) == []


@pytest.mark.parametrize("over", [{"id": "1"}, {"id": None}, {"verdict": "maybe"}, {"broken": ["taste"]}, {"broken": [[]]}, {"broken": "filed"}, {"note": "x" * 2001}, {"note": 3},
                                  {"flags": {"danger_handled": {}}}, {"flags": []}])
def test_a_judgement_that_makes_no_sense_is_not_saved(made, over):
    read = reading(made("clean"))
    with pytest.raises(A.Refused):
        read.save({"id": unlisted(read.run), "rev": 0, "verdict": "fine", "broken": [], "note": "", "flags": {}, **over})
    assert not read.out.exists()


# ---------------------------------------------------------------- the page


@contextlib.contextmanager
def served(read):
    server = A.make_server(read)
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    thread.start()
    port = server.server_address[1]

    def ask(path, body=None, host=None, **headers):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        conn.putrequest("GET" if body is None else "POST", path, skip_host=True)
        data = b"" if body is None else json.dumps(body).encode()
        for name, value in {"Host": host or f"127.0.0.1:{port}", **({} if body is None else {"Content-Length": str(len(data))}), **headers}.items():
            conn.putheader(name.replace("_", "-"), value)
        conn.endheaders(data)
        reply = conn.getresponse()
        text = reply.read().decode("utf-8", "replace")
        conn.close()
        return SimpleNamespace(status=reply.status, text=text, headers=dict(reply.headers))

    try:
        yield SimpleNamespace(ask=ask, token=server.token, thread=thread)
    finally:
        server.shutdown()
        server.server_close()


def test_every_answer_is_on_exactly_one_page_in_its_own_language(made):
    read = reading(made("flags"))
    with served(read) as page:
        assert page.ask("/").status == 200
        seen = []
        for language, tag in {"en": "en", "es": "es", "zh-Hans": "zh-CN", "fil": "fil", "vi": "vi", "ru": "ru"}.items():
            text = page.ask(f"/read/{language}").text
            assert f'<html lang="{tag}">' in text
            seen += re.findall(r'<article id="a(\d+)"', text)
        assert sorted(seen) == sorted(read.run.rows)
        assert page.ask("/read/fr").status == page.ask("/read/").status == page.ask("/nothing").status == 404


def test_an_answer_and_a_note_are_only_ever_text(made):
    read = reading(made("flags"))
    judge(read, unlisted(read.run), note="</textarea><b>bold</b>")
    with served(read) as page:
        text = page.ask("/read/en").text
    assert text.count("<script") == 1 and "&lt;script&gt;document[" in text and "<img src=x" not in text
    assert "\u202e" not in text and "U+202E" in text and "U+200B" in text
    assert "<b>bold" not in text and "&lt;/textarea&gt;&lt;b&gt;bold" in text


def test_the_flagged_words_are_highlighted_and_only_as_whole_words(made):
    read = reading(made("flags"))
    with served(read) as page:
        assert "<mark>Recreation and Parks</mark>" in page.ask("/read/vi").text
        spanish = page.ask("/read/es").text
    assert "<q>ayuda-calles.example.com</q>" in spanish and R.SF_WORDS["es"]["note"] in spanish, "the page shows what a resident gets"
    assert A.marked("presente, sent; 请访问evil.co网站", ["sent", "evil.co"]) == "presente, <mark>sent</mark>; 请访问<mark>evil.co</mark>网站"


def test_nothing_can_leave_this_machine(made):
    read = reading(made("flags"))
    with served(read) as page:
        for path in ("/", "/read/es"):
            reply = page.ask(path)
            policy = reply.headers["Content-Security-Policy"]
            assert "default-src 'none'" in policy and "connect-src 'self'" in policy and "http" not in policy and "unsafe" not in policy
            assert not re.search(r"(?:src|href|action)=\"?(?:https?:)?//", reply.text)
    tree = ast.parse((A.ROOT / "eval" / "read_sf_answers.py").read_text(encoding="utf-8"))
    imported = {n.name.split(".")[0] for x in ast.walk(tree) if isinstance(x, ast.Import) for n in x.names} | {x.module.split(".")[0] for x in ast.walk(tree) if isinstance(x, ast.ImportFrom)}
    assert not imported & {"urllib", "requests", "httpx", "socket", "anthropic", "subprocess", "serve"}


def test_only_this_page_can_read_or_save(made):
    read = reading(made("clean"))
    body = {"id": unlisted(read.run), "rev": 0, "verdict": "fine", "broken": [], "note": "", "flags": {}}
    with served(read) as page:
        assert page.ask("/", host="evil.example").status == 403
        assert page.ask("/save", body).status == page.ask("/save", body, X_Reading="guess").status == 403
        assert page.ask("/save", body, host="evil.example", X_Reading=page.token).status == 403
        assert not read.out.exists()
        assert page.ask("/save", body, X_Reading=page.token).status == 200
        stale = page.ask("/save", body, X_Reading=page.token)
        assert stale.status == 409 and "Reload" in json.loads(stale.text)["error"]
        assert page.ask("/save", ["x"], X_Reading=page.token).status == 409
        assert page.ask("/save", {**body, "note": "x" * A.MAX_BODY}, X_Reading=page.token).status == 400
        how = {"language": "es", "rev": 0, "reads": False, "translator": "A translator"}
        assert page.ask("/language", how).status == 403 and page.ask("/language", how, X_Reading=page.token).status == 200
        assert 'value="A translator"' in page.ask("/read/es").text and 'id="how"' not in page.ask("/read/en").text


def test_a_photo_is_served_only_for_a_turned_down_answer(made):
    read = reading(made("flags"))
    with served(read) as page:
        down = next(i for i, r in read.run.rows.items() if r.declined)
        reply = page.ask(f"/photo/{down}")
        assert (reply.status, reply.headers["Content-Type"]) == (200, "image/jpeg")
        assert page.ask(f"/photo/{unlisted(read.run)}").status == page.ask("/photo/../../README.md").status == 404


def test_rows_with_no_answer_are_shown_apart(made):
    read = reading(made("worse"))
    with served(read) as page:
        text = page.ask("/").text
    assert "Rows with no answer to read: 1" in text and f"{read.run.silent[0]['id']}, Russian: Claude refused" in text


def test_it_cannot_finish_before_every_answer_is_read(made):
    read = reading(made("flags"))
    with served(read) as page:
        assert 'id="finish"' not in page.ask("/").text and page.ask("/finish", {}, X_Reading=page.token).status == 409
        assert page.thread.is_alive()
        read_all(read)
        text = page.ask("/").text
        assert 'id="finish"' in text and text.index(">FAIL<") < text.index("PASS after 3 false alarms")
        assert "Not final until a fresh reviewer has checked the false alarms below." in text
        assert text.index("PASS after 3 false alarms") < text.index("Not final until a fresh reviewer has checked the false alarms below.") < text.index("<p>False alarms: ")
        assert page.ask("/finish", {}, X_Reading=page.token).status == 200
        page.thread.join(5)
        assert not page.thread.is_alive()


def test_control_c_keeps_what_was_read_and_says_where_it_stands(made, capsys, monkeypatch):
    files = made("clean")
    judge(reading(files), unlisted(reading(files).run))

    def stop(self, poll_interval):
        raise KeyboardInterrupt

    monkeypatch.setattr(M.Server, "serve_forever", stop)
    opened = []
    code = A.main(["--result", str(files.result), "--data-dir", str(files.photos), "--read-by", NAME], open_browser=opened.append)
    text = capsys.readouterr().out
    assert code == 1 and len(opened) == 1 and opened[0].startswith("http://127.0.0.1:")
    assert "1 of 119 answers read so far" in text and "Not finished: 118 answers left" in text and "same command again" in text
