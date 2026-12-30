"""Starting the API for a test or a reviewer's probe so that it cannot reach a real host.

serve/tests/netguard.py guards the test process and any child started with guarded_child. A uvicorn started any
other way runs outside both, and the API calls four hosts on its own: its startup warm-up, /context and the
background refreshes call the three city APIs, and /report calls the Claude API. OUTBOUND names the setting for each:
- SNAP311_SF_API_URL, SNAP311_LA_API_URL, SNAP311_SD_FILE_URL: DataSF, MyLA311 and San Diego's open-requests file,
  read at import through serve/overrides.py, which takes only an https URL on a loopback IP literal.
- ANTHROPIC_BASE_URL: the Claude API, read through serve/overrides.py when serve/claude_report.py makes a client;
  it takes only an https URL on api.anthropic.com or on loopback, and any other value turns the report writer off.
Unset, each is the real host.

loopback_env(base) is the environment for an API child, built from an allowlist rather than by copying base
(default os.environ): only PATH, HOME, TMPDIR, LANG, LC_*, TZ, PYTHONDONTWRITEBYTECODE and PYTHONPYCACHEPREFIX come
from base. To them it adds every OUTBOUND setting as an https URL on 127.0.0.1 port 9, where nothing listens, so a
call fails at once; NO_PROXY=*; CLASSIFIER=stub; and SNAP311_ENV at a file that does not exist,
so serve.app reads no dotenv file. Keyword overrides can set anything else the caller names, and point an OUTBOUND
setting at a fake server, on loopback only. The result is an Environment, whose repr hides its values. It ends with
assert_loopback, which raises NotLoopback, naming variables and never their values, for a proxy variable, for a
SNAP311_ENV that is unset or exists, and for an OUTBOUND setting that is missing or is not an https URL on a
loopback IP literal.

api_process(port, cache_dir) gives subprocess.Popen(**api_process(port, cache_dir)) both halves: loopback_env(),
and a child that runs under the network guard (guarded_child), so a host OUTBOUND misses is refused as well. The
child checks assert_in_process_loopback() and refuses to start if it fails, keeps the city caches in cache_dir
rather than serve/cache/ in the checkout, prints the names (never the values) of its environment variables to its
log, and serves serve.app with uvicorn on 127.0.0.1:port on the asyncio loop and h11. uvloop is blocked, because
the guard cannot see its sockets. SIGINT and SIGTERM end uvicorn and then the child, so the guard's exit status
(netguard.REFUSED_EXIT if anything was refused) is the child's. List sys.executable in allow_subprocess to start it.

A server in the test process, as in test_access_log.py, gets in_process(monkeypatch): the same values in os.environ
and in the module attributes read at import, redirect hosts and ports included. Call assert_in_process_loopback()
just before it starts.

serve/tests/test_api_scan.py scans the tests and scripts and fails for any start of the API that does not go through
these, and netguard refuses a process whose command line starts the API without a loopback environment.

For a probe outside pytest:  python -m serve.tests.api_harness PORT
It serves until Ctrl-C, SIGTERM or SIGHUP, which it passes on to the API child; it never leaves the child running,
and it removes its cache directory. cli_process(port) starts that command line for a test.

The API child turns on Python's faulthandler, so an abort or a crash writes what every thread was doing to the log
(issue #369). log_end(path, env) is the end of such a log for a failed test's message, with nothing in it that a
report must not show.
"""
import collections.abc
import importlib
import os
import re
import signal
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

from serve.overrides import loopback_host, loopback_url
from serve.tests.netguard import guarded_child, subprocesses_allowed

DEAD = "127.0.0.1:9"
OUTBOUND = {
    "SNAP311_SF_API_URL": f"https://{DEAD}/resource/vw6y-z8j6.json",
    "SNAP311_LA_API_URL": f"https://{DEAD}/resource",
    "SNAP311_SD_FILE_URL": f"https://{DEAD}/get_it_done_requests_open_datasd.csv",
    "ANTHROPIC_BASE_URL": f"https://{DEAD}",
}
NO_DOTENV = "/nonexistent/snap311-api-harness-reads-no-dotenv"
FIXED = {"SNAP311_ENV": NO_DOTENV, "NO_PROXY": "*", "no_proxy": "*", "CLASSIFIER": "stub"}
APP = "serve.app:app"


LOCALE = ("LANG", "LC_ALL", "LC_COLLATE", "LC_CTYPE", "LC_MESSAGES", "LC_MONETARY", "LC_NUMERIC", "LC_TIME")
PASSED = ("PATH", "HOME", "TMPDIR", "TZ", "PYTHONDONTWRITEBYTECODE", "PYTHONPYCACHEPREFIX", *LOCALE)


class NotLoopback(ValueError):
    pass


class _HiddenView:
    """items() or values() of an Environment. A plain iterable on purpose: a Set or a Mapping view would make pytest
    diff two of them element by element and print the values, while this one has a repr that names the variables and
    an equality that is identity, so a failed comparison shows the repr alone."""

    def __init__(self, env: "Environment", kind: str) -> None:
        self._env, self._kind = env, kind

    def _real(self):
        return dict.items(self._env) if self._kind == "items" else dict.values(self._env)

    def __iter__(self):
        return iter(self._real())

    def __len__(self) -> int:
        return len(self._env)

    def __contains__(self, item) -> bool:
        return item in self._real()

    def __repr__(self) -> str:
        return f"<environment {self._kind}: {', '.join(sorted(self._env))}; values hidden>"

    __str__ = __repr__


class Environment(dict):
    """A child's environment. Its repr names the variables and hides their values, so an assertion or a traceback
    that shows it never prints a value. copy(), env | x and x | env give an Environment, and items() and values()
    give views with the same repr. dict(env) and {**env} cannot be intercepted: CPython builds the plain dict
    itself, and a plain dict prints its values. They are not made safe here; test_no_env_in_reports.py fails any
    test that builds one from a name bound to an Environment, and iterating items() or values() hands the values to
    the caller, who must not put them in an assertion."""

    def __repr__(self) -> str:
        return f"<environment: {', '.join(sorted(self))}; values hidden>"

    __str__ = __repr__

    def copy(self) -> "Environment":
        return Environment(self)

    def __or__(self, other):
        if not isinstance(other, collections.abc.Mapping):
            return NotImplemented
        merged = Environment(self)
        merged.update(other)
        return merged

    def __ror__(self, other):
        if not isinstance(other, collections.abc.Mapping):
            return NotImplemented
        merged = Environment(other)
        merged.update(self)
        return merged

    def items(self):
        return _HiddenView(self, "items")

    def values(self):
        return _HiddenView(self, "values")


def _proxy(name: str) -> bool:
    return name.lower().endswith("_proxy") and name.lower() != "no_proxy"


def _passed(name: str) -> bool:
    """The only variables loopback_env takes from its base: what any process needs (PATH, HOME, TMPDIR, TZ and the
    eight locale variables LANG, LC_ALL, LC_COLLATE, LC_CTYPE, LC_MESSAGES, LC_MONETARY, LC_NUMERIC and LC_TIME,
    by name, so no other LC_* passes) and the bytecode settings, so a child that imports the checkout's modules
    writes no __pycache__ there when its parent writes none."""
    return name in PASSED


def _dropped(name: str) -> bool:
    """For in_process: the SODA app token and every ANTHROPIC_* setting but ANTHROPIC_BASE_URL."""
    return name == "SODA_APP_TOKEN" or (name.startswith("ANTHROPIC_") and name != "ANTHROPIC_BASE_URL")


def assert_loopback(env) -> None:
    """NotLoopback unless env keeps the API on loopback. The message names variables, never their values."""
    bad = [f"{name} is missing or not an https URL on a loopback IP literal" for name in OUTBOUND
           if not loopback_url(env.get(name))]
    bad += [f"{name} is set" for name in env if _proxy(name)]
    dotenv = env.get("SNAP311_ENV")
    if not dotenv or Path(dotenv).exists():
        bad.append("SNAP311_ENV is unset or names a file that exists, so serve.app could read hosts and keys from it")
    if bad:
        raise NotLoopback("the API would be able to reach a host that is not loopback: " + "; ".join(bad))


def child_env(base=None, **extra) -> Environment:
    """The environment for a child that is not the API (a child pytest, a shell script under test): the PASSED
    variables of base (default os.environ), SNAP311_ENV at a file that does not exist, PYTHONDONTWRITEBYTECODE=1
    and the extra variables the caller names. Nothing else of the parent's reaches it."""
    env = Environment({k: v for k, v in (os.environ if base is None else base).items() if _passed(k)})
    env["SNAP311_ENV"] = NO_DOTENV
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env.update(extra)
    return env


def loopback_env(base=None, **overrides) -> Environment:
    """Built from an allowlist: only the PASSED variables of base (default os.environ), then OUTBOUND, FIXED and
    the overrides the caller names. PYTHONDONTWRITEBYTECODE is always 1."""
    env = Environment({k: v for k, v in (os.environ if base is None else base).items() if _passed(k)})
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env.update(OUTBOUND)
    env.update(FIXED)
    env.update(overrides)
    assert_loopback(env)
    return env


_CHILD = """import faulthandler
import os
import signal
import sys
from pathlib import Path

faulthandler.enable()
sys.modules["uvloop"] = None
import uvicorn
from serve import citydata
from serve.cities import ADAPTERS, la, sd
from serve.tests.api_harness import assert_in_process_loopback

assert_in_process_loopback()
print("api child environment: " + " ".join(sorted(os.environ)), file=sys.stderr, flush=True)
for sig in (signal.SIGINT, signal.SIGTERM):
    signal.signal(sig, lambda signum, frame: None)
cache = Path({cache!r})
citydata.CACHE_PATH = cache / "fix_times.json"
la.CACHE_PATH = cache / "la_fix_times.json"
sd.CACHE_DIR = cache
ADAPTERS["sd"] = sd.SDAdapter(cache_dir=cache)
uvicorn.run("{app}", host="127.0.0.1", port={port}, loop="asyncio", http="h11", access_log=False)
"""


def api_process(port, cache_dir, **overrides) -> dict:
    """args and env for subprocess.Popen: serve.app on 127.0.0.1:port under the network guard, caches in cache_dir."""
    code = _CHILD.format(cache=str(Path(cache_dir).resolve()), port=int(port), app=APP)
    return {"args": guarded_child(code), "env": loopback_env(**overrides)}


def _in_process_hosts() -> dict:
    from serve import citydata
    from serve.cities import la, sd

    hosts = {"serve.citydata.API": urllib.parse.urlsplit(citydata.API).hostname,
             "serve.citydata._HOSTNAME": citydata._HOSTNAME,
             "serve.cities.la.HOST": urllib.parse.urlsplit(la.HOST).hostname,
             "serve.cities.la._HOSTNAME": la._HOSTNAME}
    if sd._CFG is not None:
        hosts["serve.cities.sd file_url"] = urllib.parse.urlsplit(sd._CFG.file_url).hostname
    return hosts


def assert_in_process_loopback() -> None:
    """NotLoopback unless os.environ passes assert_loopback and every host the imported modules call or follow a
    redirect to is a loopback address."""
    assert_loopback(os.environ)
    bad = [f"{name}={host!r}" for name, host in _in_process_hosts().items() if not loopback_host(host)]
    app = sys.modules.get("serve.app")
    if app is not None and Path(app.ENV_PATH).exists():
        bad.append("serve.app.ENV_PATH names a file that exists")
    if bad:
        raise NotLoopback("the API in this process would be able to reach a host that is not loopback: "
                          + "; ".join(bad))


def in_process(monkeypatch) -> None:
    """Points this process's API at loopback for one test: the environment, and the module attributes that were
    read from it at import. serve.app and the city modules are imported first, so none reads the test's values at
    import and keeps them for the rest of the session, and a SNAP311_ENV that already names no file is kept."""
    importlib.import_module("serve.app")
    from serve import citydata
    from serve.cities import la, sd

    for name in [k for k in os.environ if _proxy(k) or _dropped(k)]:
        monkeypatch.delenv(name, raising=False)
    fixed = dict(FIXED)
    if os.environ.get("SNAP311_ENV") and not Path(os.environ["SNAP311_ENV"]).exists():
        del fixed["SNAP311_ENV"]
    for name, value in {**OUTBOUND, **fixed}.items():
        monkeypatch.setenv(name, value)
    sf_url, la_url = OUTBOUND["SNAP311_SF_API_URL"], OUTBOUND["SNAP311_LA_API_URL"]
    monkeypatch.setattr(citydata, "API", sf_url)
    monkeypatch.setattr(citydata, "_HOSTNAME", urllib.parse.urlsplit(sf_url).hostname)
    monkeypatch.setattr(citydata, "_PORT", urllib.parse.urlsplit(sf_url).port)
    monkeypatch.setattr(la, "HOST", la_url)
    monkeypatch.setattr(la, "_HOSTNAME", urllib.parse.urlsplit(la_url).hostname)
    monkeypatch.setattr(la, "_PORT", urllib.parse.urlsplit(la_url).port or 443)
    if sd._CFG is not None:
        monkeypatch.setattr(sd, "_CFG", sd._CFG._replace(file_url=OUTBOUND["SNAP311_SD_FILE_URL"]))
        monkeypatch.setattr(sd, "FILE_URL", OUTBOUND["SNAP311_SD_FILE_URL"])
    assert_in_process_loopback()


FORWARDED = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)


def _stop(child) -> None:
    """Ends the API child, gracefully first, and reaps it."""
    if child.poll() is None:
        child.terminate()
        try:
            child.wait(30)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def main(argv=None) -> int:
    """Serves the API on 127.0.0.1:PORT until it is stopped, then removes its cache directory. Ctrl-C, SIGTERM and
    SIGHUP to this process are passed on to the API child as SIGTERM, which ends uvicorn gracefully, and the child is
    stopped and reaped whatever ends the wait, so it never outlives this process. The handlers are installed before
    the cache directory is made and before the child is started: a signal in that window only records itself, the
    directory is removed on the way out, and the child is either never started or is stopped at once."""
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1 or not args[0].isdigit():
        raise SystemExit("usage: python -m serve.tests.api_harness PORT")
    port = int(args[0])
    state = {"child": None, "signal": None}

    def on_signal(signum, frame):
        state["signal"] = signum
        if state["child"] is not None:
            state["child"].send_signal(signal.SIGTERM)

    previous = {sig: signal.signal(sig, on_signal) for sig in FORWARDED}
    try:
        with tempfile.TemporaryDirectory(prefix="snap311-api-harness-") as cache:
            process = api_process(port, cache)
            print(f"serving on http://127.0.0.1:{port}, every outbound host {DEAD}, caches in {cache}",
                  file=sys.stderr)
            if state["signal"] is not None:
                return 128 + state["signal"]
            with subprocesses_allowed([sys.executable]):
                child = subprocess.Popen(**process)
            state["child"] = child
            try:
                if state["signal"] is not None:
                    child.send_signal(signal.SIGTERM)
                while True:
                    try:
                        return child.wait()
                    except KeyboardInterrupt:
                        child.send_signal(signal.SIGTERM)
            finally:
                _stop(child)
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)


LOG_END_LINES = 120
LOG_LINE_MAX = 200
LOG_VALUE_MIN = 6
LOG_CUTS = ((re.compile(r"\b[A-Za-z][A-Za-z0-9+.-]*://\S+"), "<address>"),
            (re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b"), "<address>"),
            (re.compile(r"(?<![\w:.])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?![\w:])"), "<address>"),
            (re.compile(r"-?\b\d{1,3}\.\d{3,}\b"), "<number>"),
            (re.compile(r"\b(?:[\w-]+\.)+(?:com|org|net|gov|us|cloud|site|dev)\b"), "<address>"),
            (re.compile(r"(?:<\w+>)?/(?:[^\s/\"':;,()<>]+/)+"), ""),
            (re.compile(r"\bsk-[\w-]+|\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{24,}\b"), "<cut>"))


def log_end(path, env) -> str:
    """The last LOG_END_LINES lines of the log of a child started with env, for the message of a failed test. CI keeps
    that message, so nothing in it may be private. What can stand in the log: uvicorn's and serve.app's own lines
    (error classes, never a message), the names of the child's variables, the loopback addresses, the cache directory,
    what the network guard refused, and, when the child crashes, a traceback, a library's last words and
    faulthandler's list of threads, whose text nobody can know beforehand. So every line is cut by shape: a value of
    env of at least LOG_VALUE_MIN characters becomes its variable's name, a web address, an IP address and a host name
    become <address>, a number with three decimals or more, such as a point on the map, becomes <number>, a path keeps
    only its last part, anything that looks like a key becomes <cut>, and a line ends after LOG_LINE_MAX characters.

    The cut doesn't catch a street address, a person's name, the last folder of a path (/Users/name), the part of an
    e-mail address before the @, or a key of only letters or only digits. Nothing private of that kind can be in the
    harness's own log today: the test asks only for /health, the environment is an allowlist and the access log is
    off."""
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    values = sorted(((v, k) for k, v in env.items() if len(v) >= LOG_VALUE_MIN), key=lambda pair: -len(pair[0]))
    lines = []
    for line in text.splitlines()[-LOG_END_LINES:]:
        for value, name in values:
            line = line.replace(value, f"<{name}>")
        for shape, instead in LOG_CUTS:
            line = shape.sub(instead, line)
        lines.append(line[:LOG_LINE_MAX])
    return "\n".join(["the end of the child's log, cut (api_harness.log_end):", *lines])


def cli_process(port, **overrides) -> dict:
    """args, env and cwd for subprocess.Popen: python -m serve.tests.api_harness PORT, as a reviewer would start it,
    with the loopback environment."""
    return {"args": [sys.executable, "-m", "serve.tests.api_harness", str(int(port))], "env": loopback_env(**overrides),
            "cwd": str(Path(__file__).resolve().parents[2])}


if __name__ == "__main__":
    sys.exit(main())
