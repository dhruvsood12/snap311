"""The photo-marking page (eval/mark_photos.py), driven over HTTP on 127.0.0.1 with stand-in pictures. No real photo is
opened or marked here."""
import ast
import csv
import http.client
import json
import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest

from eval import city_report_eval as E
from eval import mark_photos as M

NAME = "A Person"
LABELS = ["graffiti", "pavement_defect", "encampment", "streetlight", "tree_issue"]
HEAD = "service_request_id,label,path,split"
OPENED: list[str] = []
WATCH = {"on": False}


def _hook(event, args):
    if WATCH["on"] and event == "open" and isinstance(args[0], (str, bytes, os.PathLike)):
        OPENED.append(os.path.realpath(os.fsdecode(args[0])))


sys.addaudithook(_hook)


@pytest.fixture
def folder(tmp_path, monkeypatch):
    rows = [f"{i},{label},images/{i}.jpg,val" for i, label in enumerate(LABELS, start=1)]
    text = "\n".join([HEAD, *rows]) + "\n"
    (tmp_path / "images").mkdir()
    for i in range(1, len(LABELS) + 1):
        (tmp_path / "images" / f"{i}.jpg").write_bytes(b"\xff\xd8\xff" + f"picture {i}".encode())
    (tmp_path / "ids.csv").write_text(text, encoding="utf-8")
    (tmp_path / "val.csv").write_text(text + "6,graffiti,images/6.jpg,val\n", encoding="utf-8")
    monkeypatch.setattr(M, "VAL_CSV", tmp_path / "val.csv")
    return SimpleNamespace(dir=tmp_path, ids=tmp_path / "ids.csv", out=tmp_path / "marks.csv", text=text)


def marking(folder, name=NAME):
    return M.Marking(M.read_rows(folder.ids), M.category_names(), folder.dir, folder.out, name)


class Page:
    """The page's side of the conversation."""

    def __init__(self, folder, name=NAME):
        self.marking = marking(folder, name)
        self.server = M.make_server(self.marking)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        self.thread.start()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(5)

    def key(self, n):
        return self.server.marking.keys[self.server.marking.order[n - 1]]

    def photo(self, n):
        return self.ask(f"/photo/{self.key(n)}", raw=True)

    def ask(self, path, body=None, headers=None, raw=False):
        """An answer gets its photo's own key, as the page would send it, unless the body has one."""
        if path == "/mark" and isinstance(body, dict) and body.get("n") in range(1, len(LABELS) + 1):
            body = {"photo": self.key(body["n"]), **body}
        link = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        sent = {"X-Marking": self.server.token} if headers is None else headers
        link.request("GET" if body is None else "POST", path, body if body is None or isinstance(body, bytes) else json.dumps(body), sent)
        reply = link.getresponse()
        data = reply.read()
        link.close()
        return (reply.status, data, dict(reply.getheaders())) if raw else (reply.status, json.loads(data))


def saved(folder):
    with open(folder.out, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def test_the_page_asks_one_question_with_two_answers(folder):
    with Page(folder) as page:
        status, html, headers = page.ask("/", raw=True)
    html = html.decode()
    assert status == 200 and "{{" not in html and headers["Cache-Control"] == "no-store"
    assert '<p id="question">Can you see this problem, or any other problem to report, in this photo?</p>' in html
    assert ('<p id="help">Count it on private property too, but not indoors. If you\'re not sure, choose Yes. '
            "Every answer is saved, so you can stop at any time.</p>") in html
    buttons = re.findall(r'data-mark="(\w+)"[^>]*aria-keyshortcuts="(\d)"><kbd>\d</kbd>([^<]+)</button>', html)
    assert buttons == [("yes", "1", "Yes, I can see a problem"), ("no", "2", "No, I can't see one")]
    shown = re.sub(r"<(style|script).*?</\1>", "", html, flags=re.S)
    for word in ("shuffl", "order", "hostile", "danger", "language", "model", "Claude", "driveway", "street"):
        assert word not in shown, word


def test_the_page_runs_only_its_own_script_and_style(folder):
    """The policy names one nonce, and nothing in the page is inline without it."""
    with Page(folder) as page:
        _, html, headers = page.ask("/", raw=True)
        nonce = page.server.nonce
    html = html.decode()
    assert headers["Content-Security-Policy"] == (
        f"default-src 'none'; img-src 'self' data:; connect-src 'self'; style-src 'nonce-{nonce}'; script-src 'nonce-{nonce}'; "
        "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    assert re.findall(r"<(script|style)([^>]*)>", html) == [("style", f' nonce="{nonce}"'), ("script", f' nonce="{nonce}"')]
    body = html[html.index("<body>"):html.index("<script")]
    assert not re.search(r"\sstyle=|\son\w+=|https?:", body) and "innerHTML" not in html


def test_the_page_ignores_a_second_press_right_after_a_new_photo():
    """This pins the rule: every press goes through guarded(), and each new photo and the last page start the pause. What
    a browser does with it was tried by hand, with drawn pictures."""
    assert "const PAUSE_MS = 500;" in M.PAGE
    assert "if (busy || performance.now() < quietUntil) return;" in M.PAGE
    assert "seen = true;\n  quietUntil = performance.now() + PAUSE_MS;" in M.PAGE
    assert 'only("end");\n  quietUntil = performance.now() + PAUSE_MS;' in M.PAGE
    assert "const mark = (name) => seen && guarded(" in M.PAGE
    clicks = re.findall(r'addEventListener\("click", (.*)', M.PAGE)
    assert len(clicks) == 4 and all("guarded(" in c or "mark(" in c for c in clicks)


def test_a_photo_that_does_not_load_says_so_and_not_that_an_answer_is_lost(folder):
    assert "This photo didn't load. Your earlier answers are saved." in M.PAGE
    assert '$("photo").decode().catch(() => { throw new Error("photo"); })' in M.PAGE
    with Page(folder) as page:
        (folder.dir / "images" / f"{page.marking.order[2]}.jpg").unlink()
        try:
            gone = page.photo(3)[:2]
        except http.client.HTTPException as e:
            pytest.fail(f"no reply for a photo that isn't there ({type(e).__name__})")
        assert gone == (404, b'{"error": 404}') and page.photo(2)[0] == 200


def test_a_photo_comes_with_its_category_name_and_nothing_else(folder):
    names = {c["label"]: c["display_name"] for c in json.loads(M.CATEGORIES.read_text(encoding="utf-8"))["classes"]}
    order = M.shown_order([str(i) for i in range(1, 6)])
    with Page(folder) as page:
        for n, photo in enumerate(order, start=1):
            assert page.ask(f"/item/{n}") == (200, {"n": n, "name": names[LABELS[int(photo) - 1]], "mark": None, "photo": page.key(n),
                                                    "next": page.key(n + 1) if n < 5 else None})
            status, data, headers = page.photo(n)
            assert status == 200 and data.endswith(f"picture {photo}".encode()) and headers["Content-Type"] == "image/jpeg"


def test_a_photos_key_is_random_and_not_its_id(folder):
    one, two = marking(folder), marking(folder)
    assert set(one.keys) == set(one.ids) and len(set(one.keys.values())) == 5 and not set(one.keys.values()) & set(two.keys.values())
    assert all(re.fullmatch(r"[\w-]{16}", key) for key in one.keys.values())


def test_an_answer_for_another_photo_than_the_one_on_screen_is_refused(folder):
    with Page(folder) as page:
        for n, shown in ((1, 2), (2, 1), (5, 4)):
            assert page.ask("/mark", {"n": n, "photo": page.key(shown), "mark": "yes"}) == (422, {"error": 422})
        for other in ("", "1", None, page.marking.order[0]):
            assert page.ask("/mark", {"n": 1, "photo": other, "mark": "yes"})[0] == 422
        link = http.client.HTTPConnection("127.0.0.1", page.port, timeout=5)
        link.request("POST", "/mark", json.dumps({"n": 1, "mark": "yes"}), {"X-Marking": page.server.token})
        assert link.getresponse().status == 400
        link.close()
        assert not folder.out.exists() and page.ask("/state")[1]["marked"] == 0
    assert 'e.message === "422"' in M.PAGE and "don't agree on which photo it is for" in M.PAGE


@pytest.mark.skipif(not shutil.which("node"), reason="node runs the page's own script")
@pytest.mark.parametrize("plan", [["yes", "no", "yes", "yes", "no"], ["yes", "no", "back", "yes", "back", "back", "no", "yes", "no", "no", "yes"],
                                  ["no", "yes", "yes", "back", "back", "back", "yes"]])
def test_the_page_marks_the_picture_it_is_showing(folder, plan, allow_subprocess):
    """The page's own script, going back and forth. The picture on screen at each answer decides which photo is marked."""
    allow_subprocess(["node"])
    with Page(folder) as page:
        told = subprocess.run(["node", str(Path(__file__).with_name("mark_page.mjs")), f"http://127.0.0.1:{page.port}/", json.dumps(plan)],
                              capture_output=True, text=True, timeout=60)
    assert told.returncode == 0, told.stderr
    told = json.loads(told.stdout)
    expected = {re.search(r"picture (\d)$", s["picture"]).group(1): s["mark"] for s in told["seen"]}
    assert told["said"] == "" and len(told["seen"]) == sum(step != "back" for step in plan)
    assert folder.out.exists() and {r["service_request_id"]: r["mark"] for r in saved(folder)} == expected
    assert told["ended"] is (len(expected) == 5)
    at, shown = 0, []
    for step in plan:
        if step != "back":
            shown.append(f"picture {page.marking.order[at]}")
        at += -1 if step == "back" else 1
    assert [s["picture"][-9:] for s in told["seen"]] == shown


def test_the_order_comes_from_the_fixed_seed_and_the_file_from_the_ids(folder):
    import random
    ids = [str(i) for i in range(1, 6)]
    expected = list(ids)
    random.Random(20261223).shuffle(expected)
    assert M.ORDER_SEED == 20261223 and M.shown_order(ids) == expected != ids
    with Page(folder) as page:
        for n, mark in enumerate(["yes", "no", "no", "yes", "yes"], start=1):
            assert page.ask("/mark", {"n": n, "mark": mark})[0] == 200
            assert [r["service_request_id"] for r in saved(folder)] == sorted(expected[:n])
    rows = saved(folder)
    assert {r["service_request_id"]: r["mark"] for r in rows} == dict(zip(expected, ["yes", "no", "no", "yes", "yes"]))
    assert {r["marked_by"] for r in rows} == {NAME} and all(M.TIME_RE.fullmatch(r["marked_at"]) for r in rows)
    assert M.read_marks(folder.out, ids) == rows


def test_every_answer_is_on_disk_before_the_page_hears_back(folder, monkeypatch):
    swaps = []
    real = os.replace

    def replace(src, dst):
        swaps.append((Path(src).read_text(encoding="utf-8").count("\n") - 1, Path(dst).exists()))
        return real(src, dst)

    monkeypatch.setattr(M.os, "replace", replace)
    with Page(folder) as page:
        for n in range(1, 4):
            status, state = page.ask("/mark", {"n": n, "mark": "no"})
            assert status == 200 and state["marked"] == n == len(saved(folder)) and state["next"] == n + 1
    assert swaps == [(1, False), (2, True), (3, True)] and sorted(p.name for p in folder.dir.glob("marks.csv*")) == ["marks.csv"]


def test_a_save_that_fails_changes_nothing_and_says_so(folder, monkeypatch):
    with Page(folder) as page:
        page.ask("/mark", {"n": 1, "mark": "yes"})
        before = folder.out.read_bytes()
        monkeypatch.setattr(M.os, "replace", lambda *a: (_ for _ in ()).throw(OSError("disk full")))
        assert page.ask("/mark", {"n": 2, "mark": "yes"})[0] == 500
        assert folder.out.read_bytes() == before and page.ask("/state")[1]["marked"] == 1
    assert sorted(p.name for p in folder.dir.glob("marks.csv*")) == ["marks.csv"]


def test_it_picks_up_where_it_stopped_and_an_answer_can_be_changed(folder):
    with Page(folder) as page:
        page.ask("/mark", {"n": 1, "mark": "yes"})
        page.ask("/mark", {"n": 2, "mark": "no"})
    with Page(folder) as page:
        assert page.ask("/state")[1]["next"] == 3 and page.ask("/item/2")[1]["mark"] == "no"
        page.ask("/mark", {"n": 2, "mark": "yes"})
        assert page.ask("/item/2")[1]["mark"] == "yes" and page.ask("/state")[1]["marked"] == 2
    with pytest.raises(SystemExit, match="started by A Person; one person marks the whole set"):
        marking(folder, "Someone Else")


def test_it_opens_only_the_ids_the_val_list_the_names_the_photos_and_its_own_output(folder):
    """An audit hook sees every file this process opens, in every thread, for one whole session."""
    marking(folder)
    OPENED.clear()
    WATCH["on"] = True
    try:
        with Page(folder) as page:
            page.ask("/", raw=True)
            for n in range(1, 6):
                page.ask("/state"), page.ask(f"/item/{n}"), page.photo(n), page.ask("/mark", {"n": n, "mark": "yes"})
            M.summary(page.marking)
    finally:
        WATCH["on"] = False
    root, tmp = os.path.realpath(M.ROOT), os.path.realpath(folder.dir)
    seen = {p for p in OPENED if p.startswith((root, tmp)) and not p.endswith(".pyc")}
    allowed = {os.path.realpath(p) for p in (folder.ids, folder.dir / "val.csv", M.CATEGORIES, folder.out)}
    allowed |= {os.path.join(tmp, "images", f"{i}.jpg") for i in range(1, 6)}
    fresh = {p for p in seen if re.fullmatch(re.escape(os.path.join(tmp, "marks.csv.")) + r"\w+\.new", p)}
    assert seen - fresh <= allowed and len(fresh) == 5 and allowed - {os.path.realpath(folder.out)} <= seen


def test_the_script_names_no_result_file_and_imports_only_the_standard_library():
    source = Path(M.__file__).read_text(encoding="utf-8")
    tree = ast.parse(source)
    imported = {a.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for a in node.names}
    imported |= {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert imported <= set(sys.stdlib_module_names)
    strings = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str) and "\n" not in n.value]
    assert [s for s in strings if re.search(r"records|report_eval|zeroshot|predictions|\.jsonl", s)] == []


@pytest.mark.parametrize("change, why", [
    (lambda t: t.replace("images/2.jpg,val", "images/2.jpg,train"), "every row must be val"),
    (lambda t: t + "9,graffiti,images/9.jpg,val\n", "not in the val list"),
    (lambda t: t.replace("1,graffiti", "1,encampment"), "not in the val list"),
    (lambda t: t.replace("images/3.jpg", "../3.jpg"), "not in the val list"),
    (lambda t: t + "1,graffiti,images/1.jpg,val\n", "lists a photo twice"),
    (lambda t: t.replace(",split", ",part"), "needs the columns"),
    (lambda t: "", "needs the columns"),
])
def test_rows_that_are_not_val_or_not_as_listed_are_refused(folder, change, why):
    folder.ids.write_text(change(folder.text), encoding="utf-8")
    with pytest.raises(SystemExit, match=why):
        M.read_rows(folder.ids)


def test_a_sealed_name_is_refused_before_it_is_opened(folder, monkeypatch):
    assert M.SEALED_NAME.pattern == E.SEALED_NAME.pattern
    sealed = folder.dir / ("claude_" + "baseline_ids.csv")
    link = folder.dir / "harmless.csv"
    link.symlink_to(sealed)
    monkeypatch.setattr("builtins.open", lambda *a, **k: pytest.fail("a file was opened"))
    for path in (sealed, link, folder.dir / "my-test-ids.csv"):
        with pytest.raises(SystemExit, match="sealed"):
            M.read_rows(path)


def test_a_photo_outside_the_folder_or_missing_is_refused(folder):
    rows = M.read_rows(folder.ids)
    with pytest.raises(SystemExit, match="leaves the data folder"):
        M.Marking([dict(rows[0], path="../ids.csv")], M.category_names(), folder.dir / "images", folder.out, NAME)
    (folder.dir / "images" / "4.jpg").unlink()
    with pytest.raises(SystemExit, match="1 photo"):
        marking(folder)
    with pytest.raises(SystemExit, match="needs a name"):
        M.Marking([], {}, folder.dir, folder.out, "  ")


@pytest.mark.parametrize("path", ["/photo/0", "/photo/1", "/photo/", "/photo/6", "/photo/-1", "/photo/1.jpg", "/photo/../ids.csv", "/ids.csv", "/item/99", "/photo/01", "/marks.csv"])
def test_only_the_listed_photos_are_served(folder, path):
    with Page(folder) as page:
        assert page.ask(path)[0] == 404


def test_another_page_in_the_browser_can_neither_read_nor_mark(folder):
    with Page(folder) as page:
        host = {"Host": f"evil.example:{page.port}", "X-Marking": page.server.token}
        assert page.ask("/photo/1", headers=host)[0] == 403 and page.ask("/mark", {"n": 1, "mark": "no"}, headers=host)[0] == 403
        assert page.ask("/mark", {"n": 1, "mark": "no"}, headers={})[0] == 403
        assert page.ask("/finish", {"done": True}, headers={"X-Marking": "guess"})[0] == 403
        for body in ({"n": 1, "mark": "maybe"}, {"n": 0, "mark": "no"}, {"n": 6, "mark": "no"}, {"mark": "no"}, [1], b"{", b"x" * 2000):
            assert page.ask("/mark", body)[0] == 400, body
        assert page.ask("/state")[1]["marked"] == 0 and not folder.out.exists()


def test_the_server_is_local_and_keeps_off_the_ports_in_use(folder, monkeypatch):
    assert M.KEPT_PORTS == {8000, 8001, 8002, 8020, 8081, 8091}
    first = M.make_server(marking(folder))
    assert first.server_address[0] == "127.0.0.1" and first.server_address[1] not in M.KEPT_PORTS
    first.server_close()
    made = []

    class Fake:
        def __init__(self, address, handler):
            assert address == ("127.0.0.1", 0)
            self.server_address, self.closed = ("127.0.0.1", [8000, 8091, 50123][len(made)]), False
            made.append(self)

        def server_close(self):
            self.closed = True

    monkeypatch.setattr(M, "Server", Fake)
    assert M.make_server(None).server_address[1] == 50123 and [s.closed for s in made] == [True, True, False]


@pytest.mark.parametrize("finish", [True, False])
def test_the_script_runs_to_its_end_and_says_whether_the_file_is_complete(folder, capsys, monkeypatch, finish):
    real, servers = M.make_server, []
    monkeypatch.setattr(M, "make_server", lambda m: servers.append(real(m)) or servers[-1])

    def browse(url):
        assert re.fullmatch(r"http://127\.0\.0\.1:\d+/", url)

        def person():
            page = object.__new__(Page)
            page.port, page.server = servers[0].server_address[1], servers[0]
            for n in range(1, 6 if finish else 3):
                page.ask("/mark", {"n": n, "mark": "yes" if n % 2 else "no"})
            if finish:
                page.ask("/finish", {"done": True})
            else:
                servers[0].shutdown()
        threading.Thread(target=person, daemon=True).start()

    code = M.main(["--ids", str(folder.ids), "--data-dir", str(folder.dir), "--out", str(folder.out), "--marked-by", NAME], open_browser=browse)
    out = capsys.readouterr().out
    assert code == (0 if finish else 1)
    if finish:
        assert "The file is complete: 5 of 5 photos marked by A Person." in out and M.marks_sha256(folder.out) in out
        assert "  Yes, I can see a problem: 3\n  No, I can't see one: 2\n" in out
    else:
        assert "Stopped with 2 of 5 photos marked." in out and "complete" not in out


def test_a_keyboard_stop_is_clean(folder, capsys, monkeypatch):
    monkeypatch.setattr(M.Server, "serve_forever", lambda self, poll_interval: (_ for _ in ()).throw(KeyboardInterrupt))
    assert M.main(["--ids", str(folder.ids), "--data-dir", str(folder.dir), "--out", str(folder.out), "--marked-by", NAME], open_browser=lambda u: None) == 1
    assert "Stopped with 0 of 5 photos marked." in capsys.readouterr().out


def test_who_marked_is_required(folder):
    with pytest.raises(SystemExit):
        M.main(["--ids", str(folder.ids)], open_browser=lambda u: pytest.fail("opened"))


@pytest.mark.parametrize("change, why", [
    (lambda t: t.replace("service_request_id", "id"), "exactly the columns"),
    (lambda t: t + "3,no,A Person,2026-12-22T10:00:00Z\n", "twice"),
    (lambda t: "\n".join([t.splitlines()[0], *reversed(t.splitlines()[1:])]) + "\n", "order of the ids file"),
    (lambda t: t.replace("A Person", "", 1), "one and the same person"),
    (lambda t: t.replace("2026-12-22T10:00:00Z", "yesterday", 1), "the time it was marked"),
    (lambda t: t.replace("1,yes,A Person,2026-12-22T10:00:00Z", "1,yes"), "exactly the columns"),
])
def test_a_marks_file_that_was_changed_by_hand_is_refused(folder, change, why):
    ids = ["1", "2", "3"]
    good = "\n".join([",".join(M.FIELDS), *(f"{i},yes,A Person,2026-12-22T10:00:00Z" for i in ids)]) + "\n"
    folder.out.write_text(good, encoding="utf-8")
    assert len(M.read_marks(folder.out, ids)) == 3
    folder.out.write_text(change(good), encoding="utf-8")
    with pytest.raises(ValueError, match=why):
        M.read_marks(folder.out, ids)


@pytest.mark.parametrize("old", ["street", "private", "none", "unsure"])
def test_a_file_with_an_answer_from_the_four_answer_page_is_refused(folder, old):
    ids = [str(i) for i in range(1, 6)]
    good = "\n".join([",".join(M.FIELDS), *(f"{i},yes,A Person,2026-12-22T10:00:00Z" for i in ids)]) + "\n"
    folder.out.write_text(good.replace(",yes,", f",{old},", 1), encoding="utf-8")
    with pytest.raises(ValueError, match="a mark must be one of yes, no"):
        M.read_marks(folder.out, ids)
    with pytest.raises(SystemExit, match="can't be continued: a mark must be one of yes, no"):
        marking(folder)


def test_the_last_page_counts_the_answers_as_the_file_does(folder):
    with Page(folder) as page:
        for n, mark in enumerate(["no", "yes", "yes", "no", "yes"], start=1):
            state = page.ask("/mark", {"n": n, "mark": mark})[1]
        assert state["next"] is None and state["counts"] == {"Yes, I can see a problem": 3, "No, I can't see one": 2}
        state = page.ask("/mark", {"n": 1, "mark": "yes"})[1]
        assert state["counts"] == {"Yes, I can see a problem": 4, "No, I can't see one": 1} == page.ask("/state")[1]["counts"]
    assert [r["mark"] for r in saved(folder)].count("yes") == 4


def test_a_second_copy_of_the_script_cannot_erase_the_first_ones_marks(folder):
    with Page(folder) as first:
        first.ask("/mark", {"n": 1, "mark": "yes"})
        with Page(folder) as second:
            for n in (2, 3):
                assert second.ask("/mark", {"n": n, "mark": "no"})[0] == 200
            kept = folder.out.read_bytes()
            assert first.ask("/mark", {"n": 2, "mark": "yes"}) == (409, {"error": 409})
            assert folder.out.read_bytes() == kept and len(saved(folder)) == 3 and first.ask("/state")[1]["marked"] == 1
            assert second.ask("/mark", {"n": 4, "mark": "no"})[0] == 200 and len(saved(folder)) == 4
    assert sorted(p.name for p in folder.dir.glob("marks.csv*")) == ["marks.csv"]
    assert "This answer wasn't saved." in M.PAGE and 'e.message === "409"' in M.PAGE


def test_a_marks_file_that_appears_or_goes_while_the_page_is_open_stops_the_saving(folder):
    with Page(folder) as page:
        folder.out.write_text("someone else's", encoding="utf-8")
        assert page.ask("/mark", {"n": 1, "mark": "yes"})[0] == 409 and folder.out.read_text(encoding="utf-8") == "someone else's"
        folder.out.unlink()
        assert page.ask("/mark", {"n": 1, "mark": "yes"})[0] == 200
        folder.out.unlink()
        assert page.ask("/mark", {"n": 2, "mark": "yes"})[0] == 409 and not folder.out.exists()


def test_two_tabs_on_one_copy_both_save(folder):
    with Page(folder) as page:
        for n, mark in ((1, "yes"), (1, "no"), (2, "yes"), (1, "yes"), (3, "no")):
            assert page.ask("/mark", {"n": n, "mark": mark})[0] == 200
        assert page.ask("/state")[1]["marked"] == 3 == len(saved(folder)) and page.ask("/item/1")[1]["mark"] == "yes"


def test_the_registered_rows_can_be_marked():
    rows = M.read_rows(M.IDS)
    assert [(r["id"], r["label"]) for r in rows] == [(r["id"], r["label"]) for r in E.load_val_rows(M.IDS)] and len(rows) == 119
    assert {r["label"] for r in rows} <= set(M.category_names())
