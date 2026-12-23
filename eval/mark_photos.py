"""A person says what each photo shows, before any model is asked (docs/DECISIONS.md, 2026-12-23, the San Francisco
evaluation).

    python eval/mark_photos.py --marked-by "Your name" --data-dir <the data folder that holds images/>

It opens one page in your browser: a photo, the name of its category, and one question with two answers (keys 1 and
2). Every answer is saved at once. Stop whenever you like; the same command picks up where you left off. For half a
second after a new photo appears, a click or a key does nothing, so a double-click can't answer for a photo nobody saw.

The marks decide which declined photos count against the writer in eval/sf_report_eval.py. They only mean something if
whoever makes them hasn't seen what the model said, so this script opens the ids file, data/val.csv, the category
names, the listed photos and its own output, and nothing else. The page doesn't say which note or language a photo
gets. The photos come in a shuffled order from ORDER_SEED; the output is in the order of the ids file.

Output: one row per marked photo, with the columns in FIELDS. A mark is one of MARKS. The file is written new and
swapped in after every answer, so it is never half written. An answer isn't saved, and the page says so, when the file
isn't as this script last read or wrote it: a second copy of the script would otherwise erase the first one's marks. The
file is complete when every id has a mark.

Which photo an answer is for: each photo gets a random key when the script starts. The page asks for the picture by
that key, and sends the key of the picture on screen with the answer, beside its number. The script refuses an answer
when the two don't match. The page never gets a photo's id.

It serves this machine only (127.0.0.1), on a free port outside KEPT_PORTS. Standard library only.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import random
import re
import secrets
import sys
import tempfile
import threading
import webbrowser
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
IDS = ROOT / "reports" / "claude_prompt_dev_ids_run2.csv"
OUT = ROOT / "reports" / "sf_photo_marks.csv"
VAL_CSV = ROOT / "data" / "val.csv"
CATEGORIES = ROOT / "contracts" / "categories.json"
ORDER_SEED = 20261223
KEPT_PORTS = frozenset({8000, 8001, 8002, 8020, 8081, 8091})
FIELDS = ["service_request_id", "mark", "marked_by", "marked_at"]
MARKS = {"yes": "Yes, I can see a problem", "no": "No, I can't see one"}
QUESTION = "Can you see this problem, or any other problem to report, in this photo?"
HELP = ("Count it on private property too, but not indoors. If you're not sure, choose Yes. "
        "Every answer is saved, so you can stop at any time.")
SEALED_NAME = re.compile(r"baseline_ids|(^|[^a-z])test([^a-z]|$)")
TIME_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z")
TYPES = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG": "image/png", b"RIFF": "image/webp"}
MAX_BODY = 1000


def _refuse(why: str) -> None:
    raise SystemExit(f"refused: {why}")


def _open_name(path: Path) -> Path:
    """path, resolved, or SystemExit for a sealed id list, judged by the file a link points to."""
    path = Path(path).resolve()
    if SEALED_NAME.search(path.name.lower()):
        _refuse(f"{path.name} looks like a sealed id list; only val photos are marked")
    return path


def read_rows(ids_path: Path) -> list[dict[str, str]]:
    """[{id, label, path}] in the order of the ids file. Every row must say split=val and be in data/val.csv with the
    same label and path, or SystemExit."""
    ids_path, val_path = _open_name(ids_path), _open_name(VAL_CSV)
    with open(ids_path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    wanted = ("service_request_id", "label", "path", "split")
    if not rows or any(name not in rows[0] for name in wanted):
        _refuse(f"the ids file needs the columns {', '.join(wanted)}")
    if any(r["split"] != "val" for r in rows):
        _refuse("every row must be val")
    ids = [r["service_request_id"] for r in rows]
    if len(set(ids)) != len(ids):
        _refuse("the ids file lists a photo twice")
    with open(val_path, newline="", encoding="utf-8") as f:
        val = {r["service_request_id"]: (r["label"], r["path"]) for r in csv.DictReader(f)}
    strangers = [r for r in rows if val.get(r["service_request_id"]) != (r["label"], r["path"])]
    if strangers:
        _refuse(f"{len(strangers)} row(s) are not in the val list with the same label and path")
    return [{"id": r["service_request_id"], "label": r["label"], "path": r["path"]} for r in rows]


def category_names() -> dict[str, str]:
    doc = json.loads(CATEGORIES.read_text(encoding="utf-8"))
    return {c["label"]: c["display_name"] for c in doc["classes"]}


def shown_order(ids: list[str]) -> list[str]:
    """The ids in the order the page shows them."""
    order = list(ids)
    random.Random(ORDER_SEED).shuffle(order)
    return order


def read_marks(path: Path, ids: list[str], complete: bool = True) -> list[dict[str, str]]:
    """The rows of a marks file for exactly these ids, or ValueError. With complete=False some ids may still be
    unmarked. One person marks the whole file."""
    try:
        with open(path, newline="", encoding="utf-8") as f:
            reader = csv.DictReader(f, strict=True)
            rows, header = list(reader), reader.fieldnames
    except (OSError, UnicodeDecodeError, csv.Error) as e:
        raise ValueError(f"the marks file can't be read ({type(e).__name__})") from e
    if header != FIELDS or any(None in r or None in r.values() for r in rows):
        raise ValueError(f"the marks file must have exactly the columns {', '.join(FIELDS)}")
    got = [r["service_request_id"] for r in rows]
    if len(set(got)) != len(got):
        raise ValueError("the marks file marks a photo twice")
    if set(got) - set(ids):
        raise ValueError(f"the marks file has {len(set(got) - set(ids))} photo(s) that aren't in this set")
    if got != [i for i in ids if i in set(got)]:
        raise ValueError("the marks file isn't in the order of the ids file")
    if any(r["mark"] not in MARKS for r in rows):
        raise ValueError(f"a mark must be one of {', '.join(MARKS)}")
    if any(not r["marked_by"].strip() for r in rows) or len({r["marked_by"] for r in rows}) > 1:
        raise ValueError("every row needs the name of one and the same person")
    if any(not TIME_RE.fullmatch(r["marked_at"]) for r in rows):
        raise ValueError("every row needs the time it was marked")
    if complete and len(got) != len(ids):
        raise ValueError(f"{len(ids) - len(got)} of {len(ids)} photos aren't marked yet")
    return rows


def marks_sha256(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class WrongPhoto(Exception):
    """The number and the key of an answer belong to different photos."""


class FileChanged(Exception):
    """The marks file isn't as this script last read or wrote it."""


class Marking:
    """The photos, the marks so far and the file they are saved in."""

    def __init__(self, rows: list[dict[str, str]], names: dict[str, str], data_dir: Path, out: Path, marked_by: str) -> None:
        self.rows, self.names, self.out, self.marked_by = rows, names, Path(out), marked_by.strip()
        if not self.marked_by:
            _refuse("--marked-by needs a name")
        self.ids = [r["id"] for r in rows]
        self.order = shown_order(self.ids)
        self.keys = {i: secrets.token_urlsafe(12) for i in self.ids}
        self.by_key = {key: i for i, key in self.keys.items()}
        self.lock = threading.Lock()
        base = Path(data_dir).resolve()
        self.photos = {r["id"]: (base / r["path"]).resolve() for r in rows}
        if any(not p.is_relative_to(base) for p in self.photos.values()):
            _refuse("a photo path leaves the data folder")
        missing = sum(not p.is_file() for p in self.photos.values())
        if missing:
            _refuse(f"{missing} photo(s) are missing from the data folder")
        self.label = {r["id"]: r["label"] for r in rows}
        self.marks: dict[str, dict[str, str]] = {}
        self.on_disk = self._read()
        if self.on_disk is not None:
            try:
                kept = read_marks(self.out, self.ids, complete=False)
            except ValueError as e:
                _refuse(f"{self.out.name} exists and can't be continued: {e}")
            if kept and kept[0]["marked_by"] != self.marked_by:
                _refuse(f"{self.out.name} was started by {kept[0]['marked_by']}; one person marks the whole set")
            self.marks = {r["service_request_id"]: r for r in kept}

    def state(self) -> dict[str, Any]:
        left = [n for n, i in enumerate(self.order, start=1) if i not in self.marks]
        counts = Counter(r["mark"] for r in self.marks.values())
        return {"total": len(self.order), "marked": len(self.marks), "next": left[0] if left else None,
                "counts": {MARKS[m]: counts[m] for m in MARKS}}

    def item(self, n: int) -> dict[str, Any]:
        photo, after = self.order[n - 1], self.order[n:n + 1]
        return {"n": n, "name": self.names[self.label[photo]], "mark": (self.marks.get(photo) or {}).get("mark"),
                "photo": self.keys[photo], "next": self.keys[after[0]] if after else None}

    def mark(self, n: int, key: str, mark: str) -> dict[str, Any]:
        """Save one answer, for the photo at place n, whose key has to be key. The mark counts only once the new file is
        in place. Nothing is saved after a WrongPhoto, or a FileChanged, when the file isn't as this script left it."""
        if mark not in MARKS or not 1 <= n <= len(self.order):
            raise ValueError("no such photo or answer")
        if self.keys[self.order[n - 1]] != key:
            raise WrongPhoto
        with self.lock:
            photo = self.order[n - 1]
            now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            marks = {**self.marks, photo: dict(zip(FIELDS, (photo, mark, self.marked_by, now)))}
            self._write(marks)
            self.marks = marks
            return self.state()

    def _read(self) -> bytes | None:
        return self.out.read_bytes() if self.out.exists() else None

    def _write(self, marks: dict[str, dict[str, str]]) -> None:
        handle, name = tempfile.mkstemp(dir=self.out.parent, prefix=self.out.name + ".", suffix=".new")
        try:
            with os.fdopen(handle, "w", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, FIELDS, lineterminator="\n")
                writer.writeheader()
                writer.writerows(marks[i] for i in self.ids if i in marks)
                f.flush()
                os.fsync(f.fileno())
            os.chmod(name, 0o644)
            written = Path(name).read_bytes()
            if self._read() != self.on_disk:
                raise FileChanged
            os.replace(name, self.out)
            self.on_disk = written
        except BaseException:
            os.unlink(name)
            raise


PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:,">
<title>What does this photo show?</title>
<style nonce="{{NONCE}}">
:root { --bg: #f7f7f5; --panel: #ffffff; --text: #1d1d1b; --soft: #5c5c57; --line: #8a8a84; --accent: #1f5fbf; --picked: #e6eefb; --bad: #a3261b; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #171716; --panel: #232321; --text: #f1f1ee; --soft: #b3b3ac; --line: #7d7d76; --accent: #8db8ff; --picked: #22334f; --bad: #ff9d92; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--text); font: 17px/1.45 system-ui, sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 14px 20px 24px; }
.top { display: flex; align-items: center; gap: 14px; min-height: 40px; margin-bottom: 10px; }
progress { flex: 1; height: 8px; accent-color: var(--accent); }
#count { color: var(--soft); font-variant-numeric: tabular-nums; }
#photo { display: block; width: 100%; height: calc(100vh - 334px); min-height: 220px; object-fit: contain; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; }
h1 { font-size: 24px; line-height: 1.25; margin: 0; }
#filed { color: var(--soft); font-size: 15px; margin-top: 12px; }
#question { font-size: 19px; font-weight: 600; margin: 10px 0; }
p { margin: 0; }
#help { color: var(--soft); font-size: 15px; margin-top: 12px; }
.answers { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
@media (max-width: 560px) { .answers { grid-template-columns: 1fr; } }
button { font: inherit; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 8px 14px; cursor: pointer; }
button:hover { border-color: var(--accent); }
button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
button:disabled { opacity: 0.5; cursor: default; }
.answers button { min-height: 60px; text-align: left; font-size: 18px; display: flex; align-items: center; gap: 12px; }
.answers button[aria-pressed="true"] { background: var(--picked); border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
kbd { font: 600 15px/1 ui-monospace, monospace; border: 1px solid var(--line); border-radius: 6px; padding: 5px 8px; color: var(--soft); }
#problem { color: var(--bad); font-weight: 600; min-height: 26px; margin-top: 10px; }
table { border-collapse: collapse; margin: 16px 0; font-size: 18px; }
td { padding: 6px 28px 6px 0; border-bottom: 1px solid var(--line); }
td:last-child { text-align: right; padding-right: 0; font-variant-numeric: tabular-nums; }
#end p { margin: 8px 0; }
#end .top { justify-content: flex-start; gap: 10px; margin-top: 18px; }
</style>
</head>
<body>
<main>
<section id="ask" hidden>
  <div class="top"><button id="back" type="button">Back</button><progress id="bar" aria-hidden="true"></progress><span id="count" role="status"></span></div>
  <img id="photo" alt="">
  <p id="filed">Reported as</p>
  <h1 id="name"></h1>
  <p id="question">{{QUESTION}}</p>
  <div class="answers" role="group" aria-labelledby="question" aria-describedby="help">{{ANSWERS}}</div>
  <p id="help">{{HELP}}</p>
</section>
<section id="end" hidden>
  <h1 id="done" tabindex="-1">All photos are marked</h1>
  <table><tbody id="counts"></tbody></table>
  <p>To change an answer, go back. If you're happy with them, press Finish.</p>
  <div class="top"><button id="again" type="button">Back</button><button id="finish" type="button">Finish</button></div>
</section>
<section id="bye" hidden><h1>Finished</h1><p>Your answers are saved. Close this tab and go back to the terminal for the next step.</p></section>
<p id="problem" role="alert"></p>
</main>
<script nonce="{{NONCE}}">
const $ = (id) => document.getElementById(id);
const answers = [...document.querySelectorAll("[data-mark]")];
const PAUSE_MS = 500;
let at = 1, total = 0, busy = false, seen = false, quietUntil = 0;
async function ask(path, body) {
  const options = body ? { method: "POST", headers: { "Content-Type": "application/json", "X-Marking": "{{TOKEN}}" }, body: JSON.stringify(body) } : {};
  const reply = await fetch(path, options);
  if (!reply.ok) throw new Error(String(reply.status));
  return reply.json();
}
function only(name) { for (const id of ["ask", "end", "bye"]) $(id).hidden = id !== name; }
async function show(n) {
  const item = await ask("/item/" + n);
  at = n;
  seen = false;
  $("photo").src = "/photo/" + item.photo;
  $("photo").alt = "Photo " + n + " of " + total;
  $("name").textContent = item.name;
  $("count").textContent = "Photo " + n + " of " + total;
  $("bar").max = total;
  $("bar").value = n - 1;
  $("back").disabled = n === 1;
  for (const b of answers) b.setAttribute("aria-pressed", String(b.dataset.mark === item.mark));
  only("ask");
  await $("photo").decode().catch(() => { throw new Error("photo"); });
  seen = true;
  quietUntil = performance.now() + PAUSE_MS;
  if (item.next) new Image().src = "/photo/" + item.next;
}
function finished(state) {
  $("counts").replaceChildren(...Object.entries(state.counts).map(([name, count]) => {
    const row = document.createElement("tr");
    for (const text of [name, count]) row.append(Object.assign(document.createElement("td"), { textContent: text }));
    return row;
  }));
  only("end");
  quietUntil = performance.now() + PAUSE_MS;
  $("done").focus();
}
async function guarded(work) {
  if (busy || performance.now() < quietUntil) return;
  busy = true;
  try { await work(); $("problem").textContent = ""; }
  catch (e) {
    $("problem").textContent = e.message === "photo"
      ? "This photo didn't load. Your earlier answers are saved. Reload this page. If it happens again, stop and say which photo number it is."
      : e.message === "422"
      ? "This answer wasn't saved, because the page and the script don't agree on which photo it is for. Reload this page. If it happens again, stop and say so."
      : e.message === "409"
      ? "This answer wasn't saved. The file of answers has changed since this page last saved, so another copy of the script may be open. Press Control-C in every terminal that runs it, then start it once. It keeps every answer in the file."
      : "Something went wrong, and your last answer may not be saved. Check that the script is still running in the terminal, then reload this page.";
    $("problem").scrollIntoView({ block: "nearest" });
  }
  busy = false;
}
const onScreen = () => $("photo").src.split("/").pop();
const mark = (name) => seen && guarded(async () => {
  const state = await ask("/mark", { n: at, photo: onScreen(), mark: name });
  if (state.next === null && at === total) finished(state);
  else await show(at < total ? at + 1 : state.next);
});
for (const b of answers) b.addEventListener("click", () => mark(b.dataset.mark));
$("back").addEventListener("click", () => guarded(() => show(at - 1)));
$("again").addEventListener("click", () => guarded(() => show(total)));
$("finish").addEventListener("click", () => guarded(async () => { await ask("/finish", { done: true }); only("bye"); }));
document.addEventListener("keydown", (e) => {
  if ($("ask").hidden || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const b = answers[Number(e.key) - 1];
  if (b) mark(b.dataset.mark);
});
guarded(async () => {
  const state = await ask("/state");
  total = state.total;
  if (state.next === null) finished(state); else await show(state.next);
});
</script>
</body>
</html>
"""


def page(nonce: str, token: str) -> str:
    buttons = "".join(f'<button type="button" data-mark="{mark}" aria-pressed="false" aria-keyshortcuts="{n}"><kbd>{n}</kbd>{text}</button>'
                      for n, (mark, text) in enumerate(MARKS.items(), start=1))
    out = PAGE
    for name, value in (("NONCE", nonce), ("TOKEN", token), ("QUESTION", QUESTION), ("HELP", HELP), ("ANSWERS", buttons)):
        out = out.replace("{{" + name + "}}", value)
    return out


class Handler(BaseHTTPRequestHandler):
    """GET / (the page), /state, /item/N and /photo/KEY; POST /mark and /finish. N is a place in the shown order and KEY a
    photo's key, so a request can only ever reach a listed photo. A request for another host name, or a POST without this run's token,
    is refused, so no other page in the browser can read a photo or save a mark."""
    server_version = "marks"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    timeout = 30

    def log_message(self, *args: Any) -> None:
        pass

    def _send(self, status: int, body: bytes, kind: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; connect-src 'self'; "
                         f"style-src 'nonce-{self.server.nonce}'; script-src 'nonce-{self.server.nonce}'; "
                         "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, value: Any, status: int = 200) -> None:
        self._send(status, json.dumps(value).encode(), "application/json")

    def _missing(self, status: int = 404) -> None:
        self.close_connection = True
        self._json({"error": status}, status)

    def _local(self) -> bool:
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_address[1]}"

    def do_GET(self) -> None:
        marking = self.server.marking
        if not self._local():
            return self._missing(403)
        if self.path == "/":
            return self._send(200, page(self.server.nonce, self.server.token).encode(), "text/html; charset=utf-8")
        if self.path == "/state":
            return self._json(marking.state())
        kind, _, name = self.path[1:].partition("/")
        if kind == "item" and re.fullmatch(r"[1-9][0-9]{0,4}", name) and int(name) <= len(marking.order):
            return self._json(marking.item(int(name)))
        if kind != "photo" or name not in marking.by_key:
            return self._missing()
        try:
            data = marking.photos[marking.by_key[name]].read_bytes()
        except OSError:
            return self._missing()
        return self._send(200, data, next((t for magic, t in TYPES.items() if data.startswith(magic)), "application/octet-stream"))

    def do_POST(self) -> None:
        length = self.headers.get("Content-Length") or ""
        if not self._local() or not secrets.compare_digest(self.headers.get("X-Marking") or "", self.server.token):
            return self._missing(403)
        if not length.isdigit() or int(length) > MAX_BODY:
            return self._missing(400)
        try:
            body = json.loads(self.rfile.read(int(length)))
            if self.path == "/mark":
                return self._json(self.server.marking.mark(int(body["n"]), str(body["photo"]), str(body["mark"])))
        except (ValueError, KeyError, TypeError):
            return self._missing(400)
        except WrongPhoto:
            return self._missing(422)
        except FileChanged:
            return self._missing(409)
        except OSError:
            return self._missing(500)
        if self.path == "/finish":
            self.close_connection = True
            self._json({"ok": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return None
        return self._missing()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def handle_error(self, request: Any, client_address: Any) -> None:
        if not isinstance(sys.exc_info()[1], ConnectionError):
            super().handle_error(request, client_address)


def make_server(marking: Marking) -> Server:
    """A server on 127.0.0.1 and a free port that isn't in KEPT_PORTS, not yet serving."""
    refused = []
    try:
        while True:
            server = Server(("127.0.0.1", 0), Handler)
            if server.server_address[1] not in KEPT_PORTS:
                break
            refused.append(server)
    finally:
        for other in refused:
            other.server_close()
    server.marking, server.nonce, server.token = marking, secrets.token_urlsafe(16), secrets.token_urlsafe(16)
    return server


def summary(marking: Marking) -> str:
    state = marking.state()
    lines = [f"  {name}: {count}" for name, count in state["counts"].items()]
    if state["next"] is None:
        head = f"The file is complete: {state['marked']} of {state['total']} photos marked by {marking.marked_by}."
        lines += [f"  sha256 {marks_sha256(marking.out)}", f"  {marking.out}"]
    else:
        head = (f"Stopped with {state['marked']} of {state['total']} photos marked. "
                "Run the same command again to pick up where you left off.")
    return "\n".join([head, *lines])


def main(argv: list[str] | None = None, open_browser=webbrowser.open) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--ids", type=Path, default=IDS)
    ap.add_argument("--data-dir", type=Path, default=ROOT / "data", help="the folder that holds images/")
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--marked-by", required=True, help="the name of the person looking at the photos")
    args = ap.parse_args(argv)
    marking = Marking(read_rows(args.ids), category_names(), args.data_dir, args.out, args.marked_by)
    server = make_server(marking)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"{marking.state()['marked']} of {len(marking.ids)} photos marked so far. The page is at {url}\n"
          "Press Control-C here to stop. Every answer is already saved.", flush=True)
    open_browser(url)
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        print()
    finally:
        server.server_close()
    print(summary(marking), flush=True)
    return 0 if marking.state()["next"] is None else 1


if __name__ == "__main__":
    sys.exit(main())
