"""serve/tests/api_harness.py: an API that a test or a probe starts reaches only loopback.

- loopback_env takes only an allowlist from the parent: a canary set there reaches neither loopback_env() nor the
  API child, which logs its variables' names. It puts every outbound setting on loopback over https, the Claude
  API's included, refuses an override that is not, and hides its values from repr. assert_loopback refuses an
  environment with a setting missing, a proxy, or a dotenv file serve.app could read, and names variables, never
  values.
- A guarded child with that environment sees only loopback in every module that calls out, and calling each one
  makes the guard refuse nothing. A guarded child without it keeps the real hosts, and the guard refuses its first
  DataSF call: the production defaults are unchanged, and the environment is what keeps a child local.
- The API started with api_process runs on asyncio and h11 with uvloop blocked, answers /health and /context, logs
  each city's loopback override, refuses nothing and writes no cache in the checkout.
- netguard refuses a process that starts the API without a loopback environment, whatever the scan in
  test_api_scan.py sees.
- in_process does the same as loopback_env for a server in this process (test_access_log.py), and main serves until
  stopped and removes its cache directory."""
import json
import operator
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

from serve.tests import api_harness, netguard
from serve.tests.api_harness import NotLoopback
from serve.tests.netguard import guarded_child

ROOT = Path(__file__).resolve().parents[2]
REAL = {"SNAP311_SF_API_URL": "https://data.sf.gov/resource/vw6y-z8j6.json",
        "SNAP311_LA_API_URL": "https://data.lacity.org/resource",
        "SNAP311_SD_FILE_URL": json.loads((ROOT / "contracts" / "jurisdictions" / "sd.json")
                                          .read_text(encoding="utf-8"))["live_check"]["file"],
        "ANTHROPIC_BASE_URL": "https://api.anthropic.com"}
NOT_LOOPBACK = ["https://data.sf.gov/resource/vw6y-z8j6.json", "https://localhost:9/x", "https://0.0.0.0:9/",
                "https://127.0.0.1@evil.example/", "https://evil.example\\@127.0.0.1/",
                "https://127.0.0.1.evil.example/", "https://[::1%25lo]:9/", "https://10.0.0.1/", "https://127.1/",
                "https://12\n7.0.0.1:9/", "https://127.0.0.1:9/\tx", "ftp://127.0.0.1/", "127.0.0.1:9", "",
                "https://127.0.0.1:bad/", "https://[::ffff:10.0.0.1]/"]


def test_loopback_env_moves_every_outbound_setting_to_loopback_and_drops_proxies_keys_and_the_dotenv(tmp_path):
    dotenv = tmp_path / "real.dotenv"
    dotenv.write_text("SNAP311_SF_API_URL=https://data.sf.gov/x\n", encoding="utf-8")
    base = {**REAL, "PATH": "/usr/bin", "HTTPS_PROXY": "http://proxy.example:3128", "all_proxy": "socks5://p:1",
            "SODA_APP_TOKEN": "dummy-token", "ANTHROPIC_API_KEY": "dummy-key", "ANTHROPIC_PROFILE": "work",
            "ANTHROPIC_SOME_NEW_SETTING": "x", "GITHUB_TOKEN": "x", "SOME_API_KEY": "x", "DB_PASSWORD": "x",
            "SNAP311_ENV": str(dotenv)}
    env = api_harness.loopback_env(base)
    for name, value in api_harness.OUTBOUND.items():
        assert env[name] == value, name
    assert env["PATH"] == "/usr/bin" and env["NO_PROXY"] == env["no_proxy"] == "*"
    assert env["SNAP311_ENV"] == api_harness.NO_DOTENV and not Path(api_harness.NO_DOTENV).exists()
    names = set(env)
    assert names == {"PATH", "NO_PROXY", "no_proxy", "SNAP311_ENV", "PYTHONDONTWRITEBYTECODE", *api_harness.OUTBOUND}
    api_harness.assert_loopback(env)
    shown = (repr(env), str(env))
    assert all("values hidden" in text and "/usr/bin" not in text for text in shown)


ADDED_BY_THE_SYSTEM = {"__CF_USER_TEXT_ENCODING", "LC_CTYPE"}


def parent_names_beyond_the_allowlist():
    return {k for k in os.environ if not api_harness._passed(k)} - set(api_harness.OUTBOUND) - set(api_harness.FIXED)


def test_loopback_env_takes_only_the_allowlist_from_the_parent(monkeypatch):
    monkeypatch.setenv("SNAP311_DECOY_VALUE", "canary")
    names = set(api_harness.loopback_env())
    assert "SNAP311_DECOY_VALUE" not in names
    assert not names & parent_names_beyond_the_allowlist()
    assert all(api_harness._passed(k) or k in api_harness.OUTBOUND or k in api_harness.FIXED for k in names)
    named = set(api_harness.loopback_env(SNAP311_DECOY_VALUE="named on purpose"))
    assert "SNAP311_DECOY_VALUE" in named


@pytest.mark.parametrize("name", list(api_harness.OUTBOUND))
@pytest.mark.parametrize("value", NOT_LOOPBACK)
def test_an_override_that_is_not_a_loopback_address_is_refused(name, value):
    with pytest.raises(NotLoopback, match=name) as refused:
        api_harness.loopback_env({}, **{name: value})
    assert not value or value not in str(refused.value)


@pytest.mark.parametrize("name", list(api_harness.OUTBOUND))
def test_every_outbound_override_must_be_https(name):
    with pytest.raises(NotLoopback, match=name):
        api_harness.loopback_env({}, **{name: "http://127.0.0.1:8/x"})
    assert api_harness.loopback_env({}, **{name: "https://127.0.0.1:8/x"})[name] == "https://127.0.0.1:8/x"


def test_the_dead_claude_api_url_is_one_the_report_writer_accepts():
    from serve import overrides

    assert api_harness.OUTBOUND["ANTHROPIC_BASE_URL"] == "https://127.0.0.1:9"
    assert overrides.anthropic_url_allowed(api_harness.OUTBOUND["ANTHROPIC_BASE_URL"])


@pytest.mark.parametrize("value", ["https://127.0.0.1:4443/resource", "https://127.0.0.2:8/x", "https://[::1]:9/f.csv",
                                   "https://[::ffff:127.0.0.1]:9/x"])
def test_an_override_to_a_fake_server_on_loopback_is_kept(value):
    env = api_harness.loopback_env({}, SNAP311_LA_API_URL=value)
    assert env["SNAP311_LA_API_URL"] == value


@pytest.mark.parametrize("change", ["missing", "proxy", "dotenv_exists", "dotenv_unset"])
def test_assert_loopback_refuses_a_missing_setting_a_proxy_or_a_dotenv_it_could_read(change, tmp_path):
    env = api_harness.loopback_env({})
    if change == "missing":
        del env["SNAP311_SD_FILE_URL"]
    elif change == "proxy":
        env["Https_Proxy"] = "http://127.0.0.1:3128"
    elif change == "dotenv_exists":
        (tmp_path / "x.dotenv").write_text("", encoding="utf-8")
        env["SNAP311_ENV"] = str(tmp_path / "x.dotenv")
    else:
        del env["SNAP311_ENV"]
    with pytest.raises(NotLoopback):
        api_harness.assert_loopback(env)


SEES = '''
import json, os, sys
from pathlib import Path
from serve import citydata, claude_report
from serve.cities import la, sd
tmp = Path(sys.argv[1])
citydata.CACHE_PATH, la.CACHE_PATH = tmp / "sf.json", tmp / "la.json"
os.environ["ANTHROPIC_API_KEY"] = "dummy-harness-key"
client = claude_report._client(3)
seen = {"SNAP311_SF_API_URL": citydata.API, "SNAP311_LA_API_URL": la.HOST,
        "SNAP311_SD_FILE_URL": sd._CFG.file_url, "ANTHROPIC_BASE_URL": str(client.base_url).rstrip("/"),
        "redirect_hosts": [citydata._HOSTNAME, la._HOSTNAME]}
calls = {"sf": lambda: citydata._soql({"$limit": 1}, 3), "la": lambda: la._soql(la._LIVE["dataset"], {"$limit": 1}, 3),
         "sd": lambda: sd._download(sd._CFG.file_url, tmp / "sd.part", None, None), "anthropic": client.models.list}
errors = {}
for name in sys.argv[2].split(","):
    try:
        calls[name]()
        errors[name] = None
    except Exception as e:
        errors[name] = type(e).__name__
print(json.dumps({"seen": seen, "errors": errors}))
'''


def run_child(env, tmp_path, calls):
    r = subprocess.run(guarded_child(SEES) + [str(tmp_path), calls], env=env, capture_output=True, text=True,
                       cwd=tmp_path, timeout=120)
    lines = r.stdout.strip().splitlines()
    return r, (json.loads(lines[-1]) if lines else None)


def test_a_child_with_the_loopback_env_calls_every_host_on_loopback_and_the_guard_refuses_nothing(tmp_path,
                                                                                                allow_subprocess):
    allow_subprocess([sys.executable])
    r, out = run_child(api_harness.loopback_env(), tmp_path, "sf,la,sd,anthropic")
    assert r.returncode == 0 and out is not None, (r.stdout + r.stderr)[-3000:]
    assert {k: out["seen"][k] for k in api_harness.OUTBOUND} == api_harness.OUTBOUND
    assert out["seen"]["redirect_hosts"] == ["127.0.0.1", "127.0.0.1"]
    assert all(out["errors"][k] for k in ("sf", "la", "sd", "anthropic")), out["errors"]
    assert "NetworkBlocked" not in json.dumps(out["errors"]) and "guarded child: refused" not in r.stderr


def test_a_child_without_it_keeps_the_real_hosts_and_the_guard_refuses_its_first_datasf_call(tmp_path,
                                                                                           allow_subprocess):
    allow_subprocess([sys.executable])
    env = api_harness.Environment({k: v for k, v in api_harness.loopback_env().items()
                                   if k not in api_harness.OUTBOUND})
    r, out = run_child(env, tmp_path, "sf")
    assert out is not None, r.stderr[-3000:]
    assert {k: out["seen"][k] for k in api_harness.OUTBOUND} == REAL
    assert out["seen"]["redirect_hosts"] == ["data.sf.gov", "data.lacity.org"]
    assert r.returncode == netguard.REFUSED_EXIT, r.stderr[-3000:]
    assert "guarded child: refused" in r.stderr and "data.sf.gov" in r.stderr, r.stderr[-3000:]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def checkout_cache():
    cache = ROOT / "serve" / "cache"
    return sorted((p.name, p.stat().st_mtime_ns) for p in cache.iterdir()) if cache.is_dir() else None


def test_the_api_started_by_api_process_answers_refuses_nothing_and_keeps_its_caches_out_of_the_checkout(
        tmp_path, allow_subprocess, monkeypatch):
    allow_subprocess([sys.executable])
    monkeypatch.setenv("SNAP311_DECOY_VALUE", "canary")
    before, port = checkout_cache(), free_port()
    log = tmp_path / "api.log"
    process = api_harness.api_process(port, tmp_path)
    passed = set(process["env"])
    with open(log, "w", encoding="utf-8") as sink:
        proc = subprocess.Popen(**process, cwd=tmp_path, stdout=sink, stderr=subprocess.STDOUT)
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=10) as http:
            deadline = time.monotonic() + 60
            while True:
                assert proc.poll() is None and time.monotonic() < deadline, "the API child did not start"
                try:
                    health = http.get("/health")
                    break
                except httpx.TransportError:
                    time.sleep(0.1)
            context = http.get("/context", params={"label": "graffiti", "lat": 37.7749, "lng": -122.4194})
    finally:
        proc.terminate()
        try:
            proc.wait(60)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
            raise
    err = log.read_text(encoding="utf-8")
    assert health.status_code == 200 and context.status_code == 200, err[-3000:]
    assert context.json()["nearby_checked"] is False
    assert proc.returncode == 0 and "guarded child: refused" not in err, err[-3000:]
    assert [line.split(":", 1)[0] for line in err.splitlines() if "loopback test override active" in line] == \
        ["sf", "la", "sd"], err[-3000:]
    [listed] = [line.split(": ", 1)[1].split() for line in err.splitlines()
                if line.startswith("api child environment:")]
    child_names = set(listed)
    assert "SNAP311_DECOY_VALUE" not in child_names and "SNAP311_SF_API_URL" in child_names
    assert child_names - passed - ADDED_BY_THE_SYSTEM == set()
    assert checkout_cache() == before


def test_api_process_is_uvicorn_on_loopback_under_the_guard(tmp_path):
    p = api_harness.api_process(8765, tmp_path)
    assert p["args"][:2] == [sys.executable, "-c"]
    code = p["args"][2]
    assert "_netguard.assert_armed()" in code and "assert_in_process_loopback()" in code
    assert f'("{api_harness.APP}", host="127.0.0.1", port=8765, loop="asyncio", http="h11",' in code
    assert 'sys.modules["uvloop"] = None' in code and str(tmp_path.resolve()) in code
    api_harness.assert_loopback(p["env"])
    with pytest.raises(ValueError):
        api_harness.api_process("8765, host='0.0.0.0'", tmp_path)
    with pytest.raises(NotLoopback):
        api_harness.api_process(8765, tmp_path, SNAP311_SF_API_URL=REAL["SNAP311_SF_API_URL"])


def test_the_guard_lets_a_child_that_is_not_the_api_start_with_any_env(allow_subprocess):
    allow_subprocess([sys.executable])
    done = subprocess.run(guarded_child("print('hello')"), env=api_harness.child_env(**REAL), capture_output=True,
                          timeout=60)
    assert done.returncode == 0


class FakeChild:
    def __init__(self, interrupted):
        self.interrupted, self.signals, self.returncode = interrupted, [], None

    def wait(self, timeout=None):
        if self.interrupted:
            self.interrupted = False
            raise KeyboardInterrupt
        self.returncode = 0
        return 0

    def poll(self):
        return self.returncode

    def send_signal(self, sig):
        self.signals.append(sig)

    def terminate(self):
        self.signals.append("terminate")


@pytest.mark.parametrize("interrupted", [False, True])
def test_main_serves_the_guarded_api_with_the_loopback_env_and_removes_its_cache(monkeypatch, interrupted):
    real, caches, started, child = api_harness.api_process, [], [], FakeChild(interrupted)
    handlers = {sig: signal.getsignal(sig) for sig in api_harness.FORWARDED}

    def recording(port, cache_dir, **overrides):
        caches.append(Path(cache_dir))
        assert caches[-1].is_dir()
        return real(port, cache_dir, **overrides)

    def popen(args, env):
        started.append((args, env))
        return child

    monkeypatch.setattr(api_harness, "api_process", recording)
    monkeypatch.setattr(api_harness.subprocess, "Popen", popen)
    assert api_harness.main(["8765"]) == 0
    [(args, env)], [cache] = started, caches
    assert args[:2] == [sys.executable, "-c"] and "port=8765," in args[2] and str(cache.resolve()) in args[2]
    api_harness.assert_loopback(env)
    assert not cache.exists()
    assert child.signals == ([signal.SIGTERM] if interrupted else [])
    assert all(signal.getsignal(sig) == handler for sig, handler in handlers.items())
    for bad in ([], ["0.0.0.0:80"], ["8765", "8766"]):
        with pytest.raises(SystemExit):
            api_harness.main(bad)


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


@pytest.mark.parametrize("sig", [signal.SIGTERM, signal.SIGHUP], ids=["SIGTERM", "SIGHUP"])
def test_a_signal_to_the_harness_stops_its_api_child_and_removes_the_cache(sig, tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    port, log, pid, cache, left = free_port(), tmp_path / "harness.log", None, None, None
    with open(log, "w", encoding="utf-8") as sink:
        parent = subprocess.Popen(**api_harness.cli_process(port), stdout=sink, stderr=subprocess.STDOUT)
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=5) as http:
            deadline = time.monotonic() + 60
            while True:
                assert parent.poll() is None and time.monotonic() < deadline, "the harness did not start the API"
                try:
                    assert http.get("/health").status_code == 200
                    break
                except httpx.TransportError:
                    time.sleep(0.1)
            text = log.read_text(encoding="utf-8")
            pid = int(re.search(r"Started server process \[(\d+)\]", text).group(1))
            cache = Path(re.search(r"caches in (\S+)", text).group(1))
            assert cache.is_dir() and alive(pid)
            parent.send_signal(sig)
            assert parent.wait(60) == 0
            left = cache.exists()
            with pytest.raises(httpx.TransportError):
                http.get("/health")
    finally:
        if parent.poll() is None:
            parent.kill()
            parent.wait()
        if pid is not None and alive(pid):
            os.kill(pid, signal.SIGKILL)
        if cache is not None and cache.name.startswith("snap311-api-harness-") and cache.is_dir():
            shutil.rmtree(cache)
    assert not alive(pid) and left is False


def test_in_process_points_the_modules_and_the_env_at_loopback(monkeypatch):
    from serve import citydata
    from serve.cities import la, sd

    dotenv = os.environ["SNAP311_ENV"]
    with pytest.raises(NotLoopback):
        api_harness.assert_in_process_loopback()
    with monkeypatch.context() as mp:
        api_harness.in_process(mp)
        api_harness.assert_in_process_loopback()
        current = os.environ.get("SNAP311_ENV")
        assert "serve.app" in sys.modules and current == dotenv
        assert (citydata.API, la.HOST, sd._CFG.file_url) == (api_harness.OUTBOUND["SNAP311_SF_API_URL"],
                                                             api_harness.OUTBOUND["SNAP311_LA_API_URL"],
                                                             api_harness.OUTBOUND["SNAP311_SD_FILE_URL"])
        assert (citydata._PORT, la._PORT) == (9, 9)
        mp.setattr(citydata, "_HOSTNAME", "data.sf.gov")
        with pytest.raises(NotLoopback, match="_HOSTNAME"):
            api_harness.assert_in_process_loopback()
    assert citydata.API == REAL["SNAP311_SF_API_URL"] and la.HOST == REAL["SNAP311_LA_API_URL"]


MARKS = {"A": "zz-secret-one", "B": "zz-secret-two"}
THIRD = "zz-secret-three"


def hidden_env():
    return api_harness.Environment(MARKS)


RESULTS = {
    "copy": lambda: hidden_env().copy(),
    "or": lambda: hidden_env() | {"C": THIRD},
    "ror": lambda: {"C": THIRD} | hidden_env(),
    "or-environment": lambda: operator.or_(hidden_env(), api_harness.Environment({"C": THIRD})),
    "items": lambda: hidden_env().items(),
    "values": lambda: hidden_env().values(),
}


def shows_a_value(text):
    return any(value in text for value in [*MARKS.values(), THIRD])


@pytest.mark.parametrize("name", sorted(RESULTS))
def test_every_derived_environment_shows_names_and_never_values(name):
    shown = repr(RESULTS[name]()) + str(RESULTS[name]())
    assert "values hidden" in shown
    assert not shows_a_value(shown)


@pytest.mark.parametrize("name", ["copy", "or", "ror", "or-environment"])
def test_copy_and_union_give_an_environment_with_the_right_content(name):
    result = RESULTS[name]()
    assert type(result) is api_harness.Environment
    assert all(result[k] == v for k, v in MARKS.items())
    assert (name == "copy") == ("C" not in result)
    assert result is not RESULTS[name]()


def test_union_with_a_non_mapping_is_a_type_error_and_a_copy_leaves_the_original_alone():
    built = hidden_env()
    with pytest.raises(TypeError):
        built | 1
    with pytest.raises(TypeError):
        1 | built
    copied = built.copy()
    copied["C"] = "x"
    assert "C" not in built


@pytest.mark.parametrize("name", sorted(RESULTS))
@pytest.mark.parametrize("shape", ["equal", "unequal", "in"])
def test_a_failed_assert_on_a_derived_environment_prints_no_value(name, shape):
    result = RESULTS[name]()
    with pytest.raises(AssertionError) as failed:
        if shape == "equal":
            assert result == {"A": "x"}
        elif shape == "unequal":
            assert result != result
        else:
            assert "Z" in result
    assert not shows_a_value(str(failed.value)), name


def test_the_views_iterate_the_real_values_for_a_caller_that_needs_them():
    built = hidden_env()
    assert sorted(built.items()) == sorted(MARKS.items())
    assert sorted(built.values()) == sorted(MARKS.values())
    assert len(built.items()) == len(built.values()) == 2
    assert ("A", MARKS["A"]) in built.items() and MARKS["B"] in built.values()
    assert dict(built.items()) == MARKS


def test_dict_of_an_environment_is_a_plain_dict_that_shows_its_values():
    assert repr(dict(hidden_env())) == repr(MARKS)
    assert type({**hidden_env()}) is dict


@pytest.mark.parametrize("body", ["dict(e)", "{**e}", "dict(e.items())", "{k: v for k, v in e.items()}"])
def test_the_scan_refuses_what_the_wrapper_cannot_hide(body):
    from serve.tests.test_no_env_in_reports import bare_copies

    source = ("import os\nfrom serve.tests.api_harness import Environment\n"
              f"def f():\n    e = Environment(os.environ)\n    return {body}\n")
    assert bare_copies(source, "x.py")


UNKNOWN_LC = {"LC_FOO": "x", "LC_": "x", "LC_IDENTIFICATION": "x", "LC_ALL_X": "x", "lc_all": "x"}


@pytest.mark.parametrize("make", [api_harness.loopback_env, api_harness.child_env])
def test_the_allowlist_names_the_eight_locale_variables_and_passes_no_other_lc_name(make):
    names = ("LANG", "LC_ALL", "LC_COLLATE", "LC_CTYPE", "LC_MESSAGES", "LC_MONETARY", "LC_NUMERIC", "LC_TIME")
    assert api_harness.LOCALE == names
    passed = set(make({**{name: "C" for name in names}, **UNKNOWN_LC}))
    assert set(names) <= passed
    assert not passed & set(UNKNOWN_LC)


def test_child_env_takes_only_the_allowlist_and_what_the_caller_names(monkeypatch):
    monkeypatch.setenv("SNAP311_DECOY_VALUE", "canary")
    base = {"PATH": "/usr/bin", "HTTPS_PROXY": "http://p:1", "SNAP311_ENV": "/etc/hosts", "GITHUB_TOKEN": "x"}
    built = api_harness.child_env(base, PYTHONPATH="/r")
    assert set(built) == {"PATH", "SNAP311_ENV", "PYTHONDONTWRITEBYTECODE", "PYTHONPATH"}
    assert built["SNAP311_ENV"] == api_harness.NO_DOTENV and built["PYTHONDONTWRITEBYTECODE"] == "1"
    assert "SNAP311_DECOY_VALUE" not in api_harness.child_env()
    assert type(built) is api_harness.Environment


@pytest.mark.parametrize("make", [api_harness.loopback_env, api_harness.child_env])
def test_a_child_is_told_not_to_write_bytecode_whatever_its_parent_set(make):
    assert make({})["PYTHONDONTWRITEBYTECODE"] == "1"
    assert make({"PYTHONDONTWRITEBYTECODE": ""})["PYTHONDONTWRITEBYTECODE"] == "1"


def pyc_files():
    return {p for p in (ROOT / "serve").rglob("*") if p.name == "__pycache__" or p.suffix == ".pyc"}


def test_children_started_by_the_harness_write_no_bytecode_under_serve(tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    before = pyc_files()
    base = {"PATH": os.environ["PATH"]}
    r, out = run_child(api_harness.loopback_env(base), tmp_path, "sf")
    assert r.returncode in (0, netguard.REFUSED_EXIT) and out is not None
    imported = subprocess.run(guarded_child("import serve.app"), env=api_harness.loopback_env(base), cwd=tmp_path,
                              capture_output=True, timeout=120)
    assert imported.returncode == 0
    assert pyc_files() - before == set()


@pytest.mark.parametrize("flag", [True, False])
def test_a_child_without_the_flag_writes_bytecode_so_the_check_above_can_fail(tmp_path, allow_subprocess, flag):
    allow_subprocess([sys.executable])
    (tmp_path / "scratch_mod.py").write_text("X = 1\n")
    base = {"PATH": os.environ["PATH"], "PYTHONPATH": str(tmp_path)}
    env = api_harness.child_env(base) if flag else api_harness.Environment(base)
    done = subprocess.run([sys.executable, "-c", "import scratch_mod"], env=env, cwd=tmp_path,
                          capture_output=True, timeout=60)
    assert done.returncode == 0
    assert (tmp_path / "__pycache__").exists() is (not flag)


def custom_handlers():
    return [signal.getsignal(sig) not in (signal.SIG_DFL, signal.SIG_IGN, signal.default_int_handler)
            for sig in api_harness.FORWARDED]


def run_main(monkeypatch, *, at_directory=None, at_popen=None):
    child, events = FakeChild(False), {}
    real_directory = api_harness.tempfile.TemporaryDirectory

    class Directory(real_directory):
        def __init__(self, *args, **kwargs):
            events["handlers_at_directory"] = custom_handlers()
            super().__init__(*args, **kwargs)
            events["cache"] = Path(self.name)
            if at_directory:
                at_directory()

    def popen(args, env):
        events["handlers_at_popen"] = custom_handlers()
        events["popen"] = True
        if at_popen:
            at_popen()
        return child

    monkeypatch.setattr(api_harness.tempfile, "TemporaryDirectory", Directory)
    monkeypatch.setattr(api_harness.subprocess, "Popen", popen)
    try:
        events["result"] = api_harness.main(["8765"])
    except BaseException as error:
        events["result"] = error
    events["after"] = custom_handlers()
    return child, events


def test_main_has_its_handlers_in_place_before_it_makes_the_cache_directory_and_before_it_starts_the_child(
        monkeypatch):
    child, events = run_main(monkeypatch)
    assert events["handlers_at_directory"] == [True] * 3 and events["handlers_at_popen"] == [True] * 3
    assert events["result"] == 0 and not events["cache"].exists() and events["after"] == [False] * 3


@pytest.mark.parametrize("sig", [signal.SIGINT, signal.SIGTERM, signal.SIGHUP])
def test_a_signal_after_the_cache_directory_exists_removes_it_and_starts_no_child(monkeypatch, sig):
    child, events = run_main(monkeypatch, at_directory=lambda: signal.raise_signal(sig))
    assert events["result"] == 128 + sig
    assert not events["cache"].exists() and "popen" not in events and child.signals == []


@pytest.mark.parametrize("sig", [signal.SIGINT, signal.SIGTERM, signal.SIGHUP])
def test_a_signal_while_the_child_starts_stops_the_child_and_removes_the_cache(monkeypatch, sig):
    child, events = run_main(monkeypatch, at_popen=lambda: signal.raise_signal(sig))
    assert events["result"] == 0
    assert child.signals == [signal.SIGTERM] and not events["cache"].exists()
    assert events["after"] == [False] * 3


def test_no_test_hands_a_child_the_whole_parent_environment():
    import ast

    found = []
    for path in sorted(Path(__file__).parent.glob("test_*.py")):
        if path.name == "test_no_env_in_reports.py":
            continue
        lines = path.read_text(encoding="utf-8").splitlines()
        for node in ast.walk(ast.parse("\n".join(lines))):
            whole = isinstance(node, ast.Call) and getattr(node.func, "attr", getattr(node.func, "id", "")) \
                == "Environment" and any(isinstance(n, ast.Attribute) and n.attr == "environ"
                                         for a in node.args for n in ast.walk(a))
            if whole and "posix_spawn" not in lines[node.lineno - 1]:
                found.append(f"{path.name}:{node.lineno}")
    assert found == []
