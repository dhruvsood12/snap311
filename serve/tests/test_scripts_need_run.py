"""Six scripts ask public sites for something: check_filing_links.py, build_boundaries.py, city_check_la.py,
city_check_sd.py and city_context_stats.py in scripts/, and city_context_window.py in eval/. They do it only when they
get --run (#299).

Each test copies the scripts into a small tree of its own and starts one there, in this process. A script finds the repo
from its own path, so whatever it writes by default lands in the tree, never in this checkout.

- Without --run, or with a command line it doesn't accept: nothing is sent, nothing is written, and the text names the
  flag. `shut` closes the ways out before the script is even imported: each one is a call that notes the attempt and
  fails the test. The guard every test runs under (serve/tests/netguard.py) is still there below it, and refuses
  sockets, lookups and child processes whoever starts them.
- With --run and a place that can't be written: the same, so no request is made whose answer would be lost. These tests
  take the right to write away with chmod, so they need a user who isn't root, whom chmod doesn't stop.
- With --run: the requests, their headers and time limits, the waits, the printed lines and the result are what they
  were before the flag. fixtures/scripts_before_run_flag.json holds those of the scripts at ed160907, recorded by `play`
  below against the same made-up answers. The answers take each script through its retries, its 304s and its fallbacks.
  A time stamp or a timing in a result is recorded by its type only.

build_boundaries.py needs shapely and pyshp, which the API doesn't, so stand-ins take their place, and a run ends where
the first zip would be read, after both downloads. Its result here is the list of its downloads, not the boundary file.
city_context_stats.py takes its address and its classes from scrape_sf311.py, and city_context_window.py takes them from
city_context_stats.py, so a stand-in with three classes takes the place of scrape_sf311.py too.

To record a script again after a wanted change, put this in serve/tests/test_record.py, run only that file with pytest,
delete it, and read the difference in the recording with git diff. It sends nothing, because the answers are made up:

    import json
    from serve.tests.test_scripts_need_run import BEFORE, PLACE, layout, place_for, play, tree

    def test_record(tree, monkeypatch, capsys):
        name = "city_check_la"
        held = json.loads(BEFORE.read_text(encoding="utf-8"))
        held[name] = play(tree, name, ["--run", PLACE[name], place_for(tree, name)], monkeypatch, capsys)
        BEFORE.write_text(layout(held), encoding="utf-8")

Los Angeles's 2027 dataset (#240) needs the addresses recorded for city_check_la.py, with the new dataset's id in place
of 2cy6-i7zn, 2cy6-i7zn in place of 73a2-6ar5, and 2027-01-01 in place of 2026-01-01. They cover the four categories in
LABELS. This prints them from the recording, from the repo root, and sends nothing:

    python3 -c "import json; print(*(a[1] for a in json.load(open('serve/tests/fixtures/scripts_before_run_flag.json'))
    ['city_check_la']['asked'] if a[0] == 'GET'), sep=chr(10))"
"""
import argparse
import ast
import csv
import functools
import importlib.util
import io
import json
import runpy
import shutil
import subprocess
import sys
import threading
import time
import types
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from serve import citydata
from serve.tests.netguard import BLOCKED, assert_armed

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT
BEFORE = Path(__file__).parent / "fixtures" / "scripts_before_run_flag.json"
EVIDENCE = {
    "check_filing_links": "docs/evidence/v2/filing_links_check.json",
    "city_check_la": "docs/evidence/v2/la_mapping_check.json",
    "city_check_sd": "docs/evidence/v2/sd_mapping_check.json",
    "city_context_stats": "docs/evidence/city_context_stats.json",
    "city_context_window": "reports/city_context_stats_2025-11-01.json",
}
NAMES = ("check_filing_links", "build_boundaries", "city_check_la", "city_check_sd", "city_context_stats",
         "city_context_window")
WHERE = {name: f"{'eval' if name == 'city_context_window' else 'scripts'}/{name}.py" for name in NAMES}
COMMITTED = json.dumps({"window": ["2025-06-15", "2025-06-29"], "overall": {"already_open_nearby_pct": 33.3},
                        "per_class": {"graffiti": {"already_open_nearby_pct": 50.0}}}) + "\n"
VOLATILE = {"checked_on", "generated_utc", "fetched_at_utc", "index_build_ms", "lookup_ms", "computed", "checked_at",
            "index_memory_mb_tracemalloc", "peak_rss_mb", "seconds"}
PLACE = {name: "--cache" if name == "build_boundaries" else "--out" for name in NAMES}
LABELS = ("abandoned_vehicle", "garbage_debris", "graffiti", "pavement_defect")
DRAFTS = {
    "one.json": {"web_url": "https://b.example/report", "note": "https://never-asked.example",
                 "pages": [{"found_on": "https://a.example/page"}, {"app_url": "https://d.example/slow"}]},
    "two.json": {"found_on": "https://a.example/page", "csr_url": "https://c.example/gone", "tried_url": "not a link"},
}
WAYS_OUT = ("socket.socket", "socket.create_connection", "socket.getaddrinfo", "urllib.request.urlopen",
            "urllib.request.build_opener", "subprocess.run", "subprocess.Popen", "os.system")
SD_OPEN, SD_2025, SD_2026 = ("get_it_done_requests_open_datasd.csv", "get_it_done_requests_closed_2025_datasd.csv",
                             "get_it_done_requests_closed_2026_datasd.csv")
SD_COLUMNS = ("service_request_id", "service_name", "service_name_detail", "case_record_type", "status",
              "date_requested", "date_closed", "lat", "lng", "street_address")
SF = types.SimpleNamespace(API="https://data.sf.gov/resource/vw6y-z8j6.json", CLASSES={
    "graffiti": "service_name='Graffiti'", "tree_issue": "service_name='Trees'",
    "sewer_flooding": "service_name='Sewer'"})
SF_PAGE = 50000


class GeometryStarts(Exception):
    """Raised where build_boundaries.py would read the first zip."""


@pytest.fixture
def tree(tmp_path, monkeypatch):
    """A repo in small: the six scripts, four of the 17 categories, two drafts with four addresses between them and a
    stand-in for each committed result."""
    root = tmp_path.resolve() / "repo"
    for folder in ("scripts", "eval", "reports"):
        (root / folder).mkdir(parents=True)
    for name in NAMES:
        shutil.copyfile(SOURCE / WHERE[name], root / WHERE[name])
    classes = json.loads((ROOT / "contracts" / "categories.json").read_text(encoding="utf-8"))["classes"]
    (root / "contracts").mkdir()
    (root / "contracts" / "categories.json").write_text(
        json.dumps({"classes": [c for c in classes if c["label"] in LABELS]}), encoding="utf-8")
    drafts = root / "docs" / "evidence" / "v2" / "drafts"
    drafts.mkdir(parents=True)
    for page, content in DRAFTS.items():
        (drafts / page).write_text(json.dumps(content), encoding="utf-8")
    for path in EVIDENCE.values():
        (root / path).write_text(COMMITTED, encoding="utf-8")
    monkeypatch.delenv("SNAP311_SD_CACHE", raising=False)
    monkeypatch.setenv("SSL_CERT_FILE", "")
    monkeypatch.setattr("os.getloadavg", lambda: (0.0, 0.0, 0.0))
    for name, parts in {"shapefile": ("Reader",), "shapely": (), "shapely.geometry": ("mapping", "shape"),
                        "shapely.geometry.polygon": ("orient",)}.items():
        module = types.ModuleType(name)
        for part in parts:
            setattr(module, part, _geometry_starts)
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setitem(sys.modules, "scrape_sf311", SF)
    monkeypatch.setattr(sys, "path", list(sys.path))
    sys.modules.pop("city_context_stats", None)
    yield root
    sys.modules.pop("city_context_stats", None)


def _geometry_starts(*args, **kwargs):
    raise GeometryStarts


@pytest.fixture
def shut(monkeypatch):
    """The list of attempts to leave this process. It must stay empty, and the attempt itself fails the test too."""
    assert_armed()
    tried = []

    def refuse(way):
        def call(*args, **kwargs):
            tried.append((way, args[:1]))
            pytest.fail(f"the script tried to leave through {way}")
        return call

    for way in WAYS_OUT:
        monkeypatch.setattr(way, refuse(way))
    return tried


def everything(root):
    """Every folder and file under root, with a file's bytes, but not Python's own __pycache__."""
    return {str(p.relative_to(root)): p.read_bytes() if p.is_file() else None
            for p in sorted(root.rglob("*")) if "__pycache__" not in p.parts}


def start(root, name, args, monkeypatch):
    """The exit code of the whole file, run as a program in this process."""
    path = root / WHERE[name]
    monkeypatch.setattr(sys, "argv", [str(path), *map(str, args)])
    try:
        runpy.run_path(str(path), run_name="__main__")
    except SystemExit as stop:
        return stop.code or 0
    return 0


def refused(root, name, args, monkeypatch, capsys, shut):
    """The exit code and the text of a start that must send nothing and leave the tree as it was."""
    before, blocked = everything(root), len(BLOCKED)
    code = start(root, name, args, monkeypatch)
    out, err = capsys.readouterr()
    assert shut == [] and len(BLOCKED) == blocked
    assert everything(root) == before
    return code, out, err


SAYS = {
    "check_filing_links": ["each of the 4 addresses", "docs/evidence/v2/drafts"],
    "build_boundaries": ["https://www2.census.gov/geo/tiger/TIGER2026/PLACE/tl_2026_06_place.zip",
                         "https://www2.census.gov/geo/tiger/TIGER2026/COUNTY/tl_2026_us_county.zip",
                         "ca_boundaries.v1.geojson, ca_boundaries.v1.geojson.sha256 and ca_boundaries.v1.build.json"],
    "city_check_la": ["https://data.lacity.org", "2cy6-i7zn", "73a2-6ar5"],
    "city_check_sd": ["3 files", "https://seshat.datasd.org/get_it_done_reports/", SD_OPEN, SD_2025, SD_2026,
                      "serve/cache/sd"],
    "city_context_stats": ["https://data.sf.gov/resource/vw6y-z8j6.json", "3 classes",
                           "filed on or after 2025-06-01 and before 2025-06-29"],
    "city_context_window": ["https://data.sf.gov/resource/vw6y-z8j6.json", "3 classes",
                            "filed on or after 2025-10-18 and before 2025-11-15"],
}


@pytest.mark.parametrize("name", NAMES)
def test_with_no_argument_it_says_what_it_would_do(name, tree, monkeypatch, capsys, shut):
    code, out, err = refused(tree, name, [], monkeypatch, capsys, shut)
    assert code == 0 and err == ""
    assert out.startswith("Nothing was sent. With --run, ")
    for part in [*SAYS[name], f"named with {PLACE[name]}"]:
        assert part in out


@pytest.mark.parametrize("name", NAMES)
def test_without_the_flag_it_names_the_place_it_would_write_to(name, tree, monkeypatch, capsys, shut):
    place = tree / "elsewhere" / "place"
    code, out, err = refused(tree, name, [PLACE[name], place], monkeypatch, capsys, shut)
    assert code == 0 and err == ""
    assert out.startswith("Nothing was sent. With --run, ")
    assert str(place) in out and f"named with {PLACE[name]}" not in out


def test_the_census_year_changes_what_it_says(tree, monkeypatch, capsys, shut):
    code, out, _ = refused(tree, "build_boundaries", ["--year", "2025"], monkeypatch, capsys, shut)
    assert code == 0
    assert "/TIGER2025/PLACE/tl_2025_06_place.zip" in out and "2026" not in out


def test_the_window_changes_what_it_says(tree, monkeypatch, capsys, shut):
    window = ["--start", "2025-12-01", "--end", "2025-12-08", "--lookback-days", "7"]
    code, out, _ = refused(tree, "city_context_window", window, monkeypatch, capsys, shut)
    assert code == 0
    assert "filed on or after 2025-11-24 and before 2025-12-08" in out


@pytest.mark.parametrize("args,metres", [([], 15.0), (["--tolerance-m", "60"], 60.0)])
def test_the_tolerance_keeps_its_name_and_its_default(args, metres, tree, monkeypatch, capsys, shut):
    """A run ends here before the tolerance is used, so this holds what the script reads from its command line."""
    parse, seen = argparse.ArgumentParser.parse_args, []
    monkeypatch.setattr("argparse.ArgumentParser.parse_args", lambda self: seen.append(parse(self)) or seen[-1])
    code, _, _ = refused(tree, "build_boundaries", args, monkeypatch, capsys, shut)
    assert code == 0
    assert [read.tolerance_m for read in seen] == [metres]


@pytest.mark.parametrize("name", NAMES)
@pytest.mark.parametrize("args", [["--help"], ["-h"], ["--run", "--help"]], ids=" ".join)
def test_help_explains_it(name, args, tree, monkeypatch, capsys, shut):
    code, out, err = refused(tree, name, args, monkeypatch, capsys, shut)
    assert code == 0 and err == ""
    explained = ast.get_docstring(ast.parse((tree / WHERE[name]).read_text(encoding="utf-8")))
    assert "Without --run" in explained and f"With --run it needs {PLACE[name]}" in explained
    assert explained in out
    options = " ".join(out.split())
    assert "without it nothing is sent " in options and "; --run needs it" in options


@pytest.mark.parametrize("name", NAMES)
@pytest.mark.parametrize("args", [["--go"], ["run"], ["--ru"], ["--run", "--go"], ["--run=yes"]], ids=" ".join)
def test_an_unknown_argument_is_an_error(name, args, tree, monkeypatch, capsys, shut):
    place = [PLACE[name], tree / "elsewhere"]
    code, out, err = refused(tree, name, [*place, *args], monkeypatch, capsys, shut)
    assert code == 2 and out == ""
    assert "[--run]" in err and "error:" in err


@pytest.mark.parametrize("name", NAMES)
def test_the_flag_alone_is_an_error(name, tree, monkeypatch, capsys, shut):
    code, out, err = refused(tree, name, ["--run"], monkeypatch, capsys, shut)
    assert code == 2 and out == ""
    assert f"--run needs {PLACE[name]}" in err


@pytest.mark.parametrize("name", EVIDENCE)
@pytest.mark.parametrize("folder", ["docs", ""])
def test_a_folder_is_not_a_file_to_write_to(name, folder, tree, monkeypatch, capsys, shut):
    monkeypatch.chdir(tree)
    code, out, err = refused(tree, name, ["--run", "--out", folder], monkeypatch, capsys, shut)
    assert code == 2 and out == ""
    assert f"error: --out {folder or '.'} is a folder, not a file to write the result to" in err


@pytest.fixture
def awkward(tree):
    """Places in the tree that can't be written, and one old file that can, although its folder can't take a new one."""
    kept, closed, tool, link = tree / "kept", tree / "closed", tree / "tool", tree / "link.json"
    kept.mkdir()
    closed.mkdir()
    for path in (kept / "old.json", kept / "mine.json", tool):
        path.write_text("mine\n", encoding="utf-8")
    link.symlink_to(tree / "nowhere.json")
    (kept / "old.json").chmod(0o444)
    tool.chmod(0o755)
    kept.chmod(0o555)
    closed.chmod(0o600)
    yield tree
    kept.chmod(0o755)
    closed.chmod(0o755)


CANT_WRITE = {"a read-only file": "kept/old.json", "a read-only folder": "kept/new.json",
              "a folder to make in a read-only one": "kept/deep/new.json",
              "a folder nobody can enter": "closed/new.json", "a path below a file": "tool/new.json",
              "a link to nowhere": "link.json", "a path below a link to nowhere": "link.json/new.json"}


@pytest.mark.parametrize("name", EVIDENCE)
@pytest.mark.parametrize("place", CANT_WRITE.values(), ids=CANT_WRITE)
def test_a_place_it_cant_write_to_is_refused_before_the_first_request(name, place, awkward, monkeypatch, capsys, shut):
    code, out, err = refused(awkward, name, ["--run", "--out", awkward / place], monkeypatch, capsys, shut)
    assert code == 2 and out == ""
    assert f"error: --out {awkward / place} can't be written, so nothing was sent" in err
    code, out, err = refused(awkward, name, ["--out", awkward / place], monkeypatch, capsys, shut)
    assert code == 0 and out.startswith("Nothing was sent. With --run, ") and err == ""


@pytest.mark.parametrize("name", EVIDENCE)
@pytest.mark.parametrize("place", ["kept/mine.json", "tool", "new.json", "new/deep/new.json"])
def test_a_run_cut_off_at_its_first_request_leaves_the_place_as_it_was(name, place, awkward, monkeypatch, shut):
    before = everything(awkward)
    with pytest.raises(pytest.fail.Exception):
        start(awkward, name, ["--run", "--out", awkward / place], monkeypatch)
    assert shut
    assert {path: held for path, held in everything(awkward).items() if not path.startswith("serve")} == before


BUILT = ("tiger_downloads.json", "ca_boundaries.v1.geojson", "ca_boundaries.v1.geojson.sha256",
         "ca_boundaries.v1.build.json", "tiger/tl_2026_06_place.zip.part", "tiger/tl_2026_us_county.zip.part",
         "tiger/tl_2025_06_place.zip.part")


@pytest.mark.parametrize("kind", ["a read-only file", "a folder"])
@pytest.mark.parametrize("place", BUILT)
def test_the_boundary_build_refuses_a_file_it_cant_write(place, kind, tree, monkeypatch, capsys, shut):
    have_a_copy(tree)
    file = tree / "geo" / place
    if kind == "a folder":
        file.unlink(missing_ok=True)
        file.mkdir()
    else:
        file.write_text("{}", encoding="utf-8")
        file.chmod(0o444)
    args = ["--run", "--cache", tree / "geo", "--year", "2025" if "2025" in place else "2026"]
    code, out, err = refused(tree, "build_boundaries", args, monkeypatch, capsys, shut)
    assert code == 2 and out == ""
    assert f"error: {file} can't be written, so nothing was sent" in err


@pytest.mark.parametrize("cache", ["kept", "kept/deep", "closed", "tool", "tool/deep"])
def test_the_boundary_build_refuses_a_cache_it_cant_write(cache, awkward, monkeypatch, capsys, shut):
    args = ["--run", "--cache", awkward / cache]
    code, out, err = refused(awkward, "build_boundaries", args, monkeypatch, capsys, shut)
    assert code == 2 and out == ""
    assert "can't be written, so nothing was sent" in err


class Answer(io.BytesIO):
    """What urlopen gives back."""

    def __init__(self, url, body, headers):
        super().__init__(body)
        self.url, self.headers, self.status = url, headers, 200

    def geturl(self):
        return self.url


class InOrder:
    """A thread pool that does its work in the order it was given, so the order can be read."""

    log: list

    def __init__(self, workers):
        self.log.append(["pool", workers])

    def __enter__(self):
        return self

    def __exit__(self, *error):
        return False

    def map(self, work, items):
        return [work(item) for item in items]


def curl_answer(command):
    """a answers HEAD, b answers only GET, c neither, and d takes too long."""
    url = command[-1]
    if url.startswith("https://d."):
        raise subprocess.TimeoutExpired(command, 30)
    status = {"a": 200, "b": 405 if "-sI" in command else 200, "c": 404}[url[len("https://")]]
    return subprocess.CompletedProcess(command, 0, stdout=f"{status} {url}", stderr="")


def la_answer(url, tries):
    """MyLA311's answers in small: each dataset's first query fails once, graffiti has no closed cases, and
    garbage_debris has two open reports next to City Hall, one of them without a place."""
    parts = urllib.parse.urlsplit(url)
    query = dict(urllib.parse.parse_qsl(parts.query))
    select, where = query.get("$select", ""), query.get("$where", "")
    if parts.path.startswith("/api/views/"):
        return {"name": "Cases", "columns": [{"fieldName": "type", "dataTypeName": "text"}]}
    if select.startswith("min(createddate)"):
        if tries == 1:
            raise urllib.error.URLError("busy")
        return [{"oldest": "2025-01-01T00:00:00", "newest": "2026-12-27T00:00:00", "n": "9"}]
    if select.startswith("date_diff_d"):
        return [] if "Graffiti Removal" in where and "status='Closed'" in where else [{"days": "2", "n": "3"},
                                                                                      {"days": "-1", "n": "1"}]
    if select.startswith("casenumber"):
        here = {"geolocation__latitude__s": "34.0538", "geolocation__longitude__s": "-118.2428"}
        case = {"casenumber": "1", "createddate": "2026-12-20T00:00:00", "status": "New", "type": "Illegal Dumping"}
        return [case, {**case, **here}] if "Illegal Dumping" in where else []
    if select.startswith("locator_gis"):
        return [{"locator_gis_returned_address": "x", "geolocation__latitude__s": "34.0537",
                 "geolocation__longitude__s": "-118.2429"}]
    return [{select.split(",")[0]: "x", "n": "7", "with_closeddate": "2"}]


def sd_rows(name):
    row = {"service_request_id": name + "1", "service_name": "Pothole", "case_record_type": "TSW", "status": "New",
           "date_requested": "2026-12-10 08:00:00", "lat": "32.7157", "lng": "-117.1611", "street_address": "x"}
    if name == SD_OPEN:
        return [row, {**row, "service_request_id": "2", "service_name": "Encampment", "lat": "", "lng": ""}]
    closed = {**row, "status": "Closed", "date_closed": "2026-12-12 08:00:00"}
    return [closed, closed, {**closed, "service_request_id": name + "3", "date_requested": "2025-02-01"}]


def sd_file(name):
    text = io.StringIO()
    writer = csv.DictWriter(text, SD_COLUMNS)
    writer.writeheader()
    writer.writerows(sd_rows(name))
    return text.getvalue().encode()


@functools.lru_cache
def sf_answer(url):
    """DataSF's answers in small. graffiti fills one page with reports from before the window, so a second is asked for:
    of its two reports there, the later one is next to the earlier one, which was still open. tree_issue has a report
    that is still open and one outside the city, and sewer_flooding has none. The days count from the first one asked
    for, so both windows get the same reports."""
    query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(url).query))
    start_day = datetime.fromisoformat(query["$where"].split("requested_datetime >= '")[1][:10])

    def day(days, hour=8):
        return (start_day + timedelta(days=days, hours=hour)).strftime("%Y-%m-%dT%H:%M:%S.000")

    old = {"service_request_id": "0", "requested_datetime": day(1), "lat": "37.70", "long": "-122.40"}
    first = {**old, "service_request_id": "1", "requested_datetime": day(15), "lat": "37.75", "closed_date": day(19)}
    if "Graffiti" in query["$where"]:
        rows = [old] * SF_PAGE if query["$offset"] == "0" else [
            first, {**first, "requested_datetime": day(16), "closed_date": day(18, 20)}]
    else:
        rows = [{**first, "closed_date": None}, {**first, "lat": "0"}] if "Trees" in query["$where"] else []
    return json.dumps(rows).encode()


def have_a_copy(root):
    """One file from an earlier run for each script that keeps its downloads: the site answers 304 for it."""
    cache = root / "serve" / "cache" / "sd"
    cache.mkdir(parents=True)
    (cache / SD_2025).write_bytes(sd_file(SD_2025))
    (cache / (SD_2025 + ".meta.json")).write_text(json.dumps({"etag": '"sd"', "last_modified": "Tue"}))
    tiger = root / "geo" / "tiger"
    tiger.mkdir(parents=True)
    (tiger / "tl_2026_us_county.zip").write_bytes(b"county")
    (root / "geo" / "tiger_downloads.json").write_text(json.dumps({
        "https://www2.census.gov/geo/tiger/TIGER2026/COUNTY/tl_2026_us_county.zip":
            {"bytes": 6, "etag": '"tiger"', "last_modified": "Mon", "final_url": "https://www2.census.gov/x"}}))


def place_for(root, name):
    return root / "geo" if name == "build_boundaries" else root / "new" / "deep" / "result.json"


def steady(node):
    """A result with the type in place of each time stamp and timing."""
    if isinstance(node, dict):
        return {key: type(value).__name__ if key in VOLATILE else steady(value) for key, value in node.items()}
    return [steady(value) for value in node] if isinstance(node, list) else node


def written(root, name):
    """What the script wrote, and how: the indent and the end of the file."""
    place = place_for(root, name)
    if name == "build_boundaries":
        place = place / "tiger_downloads.json"
    text = (place if place.exists() else root / EVIDENCE[name]).read_text(encoding="utf-8")
    result = json.loads(text)
    form = [[indent, end] for indent in (1, 2) for end in ("", "\n") if text == json.dumps(result, indent=indent) + end]
    return {"form": form, "result": steady(result)}


def layout(held):
    """The text of the recording: a line for each request, wait and printed line, and for each part of a result."""
    def lines(value):
        if isinstance(value, dict):
            return "{\n" + ",\n".join(f"   {json.dumps(k)}: {json.dumps(v)}" for k, v in value.items()) + "\n  }"
        return "[\n" + ",\n".join("   " + json.dumps(v) for v in value) + "\n  ]"

    return "{\n" + ",\n".join(f' "{name}": {{\n' + ",\n".join(f'  "{part}": {lines(value)}' for part, value in
                              script.items()) + "\n }" for name, script in held.items()) + "\n}\n"


def play(root, name, args, monkeypatch, capsys):
    """Run main() with args against the made-up answers. Gives what it asked for and waited for, in order, what it
    printed, with the place it wrote to shown as OUT, and what it wrote."""
    log, tries, loads, real_sleep = [], {}, [20.0, 3.0], time.sleep
    have_a_copy(root)

    def urlopen(request, timeout=None, context=None):
        url, sent = (request, {}) if isinstance(request, str) else (request.full_url, dict(request.header_items()))
        log.append(["GET", url, dict(sorted(sent.items())), timeout])
        tries[url] = tries.get(url, 0) + 1
        headers = {"ETag": '"new"', "Last-Modified": "Wed"}
        if "data.sf.gov" in url:
            return Answer(url, sf_answer(url), headers)
        if "If-none-match" in sent:
            raise urllib.error.HTTPError(url, 304, "Not Modified", {}, None)
        if "lacity" in url:
            return Answer(url, json.dumps(la_answer(url, tries[url])).encode(), headers)
        return Answer(url, b"place" if "census" in url else sd_file(url.rsplit("/", 1)[1]), headers)

    def curl(command, **options):
        log.append(["curl", command, options["timeout"]])
        return curl_answer(command)

    def sleep(seconds):
        if threading.current_thread() is not threading.main_thread():
            return real_sleep(seconds)
        log.append(["wait", seconds])

    monkeypatch.setattr("urllib.request.urlopen", urlopen)
    monkeypatch.setattr("subprocess.run", curl)
    monkeypatch.setattr("time.sleep", sleep)
    monkeypatch.setattr("os.getloadavg", lambda: (loads.pop(0) if len(loads) > 1 else loads[0], 0.0, 0.0))
    monkeypatch.setattr("concurrent.futures.ThreadPoolExecutor", type("Pool", (InOrder,), {"log": log}))
    path = root / WHERE[name]
    spec = importlib.util.spec_from_file_location(f"{name}_played", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "now_la", lambda: datetime(2026, 12, 28, 12, 0, 0), raising=False)
    monkeypatch.setattr(sys, "argv", [str(path), *map(str, args)])
    try:
        module.main()
    except GeometryStarts:
        log.append(["geometry"])
    printed = capsys.readouterr().out
    for place in (place_for(root, name), root / EVIDENCE.get(name, "none"), EVIDENCE.get(name, "none")):
        printed = printed.replace(str(place), "OUT")
    return {"asked": log, "printed": printed.splitlines(), **written(root, name)}


@pytest.mark.parametrize("name", NAMES)
def test_with_the_flag_it_asks_what_it_asked_before(name, tree, monkeypatch, capsys):
    before = json.loads(BEFORE.read_text(encoding="utf-8"))[name]
    played = play(tree, name, ["--run", PLACE[name], place_for(tree, name)], monkeypatch, capsys)
    assert played["asked"] == before["asked"]
    assert played["printed"] == before["printed"]


@pytest.mark.parametrize("name", NAMES)
def test_with_the_flag_it_writes_what_it_wrote_before(name, tree, monkeypatch, capsys):
    before = json.loads(BEFORE.read_text(encoding="utf-8"))[name]
    played = play(tree, name, ["--run", PLACE[name], place_for(tree, name)], monkeypatch, capsys)
    assert json.dumps(played["result"], indent=1) == json.dumps(before["result"], indent=1)
    assert played["form"] == before["form"] and len(before["form"]) == 1


def test_the_recording_is_laid_out_as_the_recipe_writes_it():
    text = BEFORE.read_text(encoding="utf-8")
    assert layout(json.loads(text)) == text


@pytest.mark.parametrize("name", EVIDENCE)
def test_the_committed_result_stays_and_the_new_one_goes_where_it_was_told(name, tree, monkeypatch, capsys):
    result = place_for(tree, name)
    play(tree, name, ["--run", "--out", result], monkeypatch, capsys)
    assert json.loads(result.read_text(encoding="utf-8"))
    for path in EVIDENCE.values():
        assert (tree / path).read_text(encoding="utf-8") == COMMITTED


@pytest.mark.parametrize("name", EVIDENCE)
def test_the_committed_result_can_be_renewed_by_name(name, tree, monkeypatch, capsys):
    play(tree, name, ["--run", "--out", tree / EVIDENCE[name]], monkeypatch, capsys)
    assert json.loads((tree / EVIDENCE[name]).read_text(encoding="utf-8")) != json.loads(COMMITTED)


def test_the_server_can_read_a_new_city_context_file(tree, monkeypatch, capsys):
    """The API falls back on the committed file when it has no fix times of its own, so its place and form stay."""
    assert citydata.EVIDENCE_PATH == ROOT / EVIDENCE["city_context_stats"]
    result = place_for(tree, "city_context_stats")
    play(tree, "city_context_stats", ["--run", "--out", result], monkeypatch, capsys)
    monkeypatch.setattr(citydata, "EVIDENCE_PATH", result)
    fix_time = citydata._evidence_fallback("graffiti")
    assert (fix_time["median_days"], fix_time["p75_days"], fix_time["n"]) == (3.25, 3.62, 2)


def test_the_boundary_build_writes_only_in_its_cache(tree, monkeypatch, capsys):
    before = everything(tree)
    play(tree, "build_boundaries", ["--run", "--cache", tree / "geo"], monkeypatch, capsys)
    after = everything(tree)
    changed = {path for path in after if before.get(path, b"absent") != after[path]}
    assert {path for path in changed if not path.startswith("serve")} == {
        "geo", "geo/tiger", "geo/tiger/tl_2026_06_place.zip", "geo/tiger/tl_2026_us_county.zip",
        "geo/tiger_downloads.json"}
