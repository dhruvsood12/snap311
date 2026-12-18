"""Starting the API for a test or a reviewer's probe so that it cannot reach a real host.

serve/tests/netguard.py guards the test process and any child started with guarded_child. A uvicorn started any
other way runs outside both, and the API calls four hosts on its own: its startup warm-up, /context and the
background refreshes call the three city APIs, and /report calls the Claude API. OUTBOUND names the setting for each:
- SNAP311_SF_API_URL, SNAP311_LA_API_URL, SNAP311_SD_FILE_URL: DataSF, MyLA311 and San Diego's open-requests file,
  read at import through serve/overrides.py, which takes only an https URL on a loopback IP literal.
- ANTHROPIC_BASE_URL: the Claude API, read by the anthropic SDK when serve/claude_report.py makes a client.
Unset, each is the real host.

loopback_env(base) is the environment for an API child, built from an allowlist rather than by copying base
(default os.environ): only PATH, HOME, TMPDIR, LANG, LC_*, TZ, PYTHONDONTWRITEBYTECODE and PYTHONPYCACHEPREFIX come
from base. To them it adds every OUTBOUND setting on 127.0.0.1 port 9, where nothing listens, so a call fails at once
(https for the three cities, http for ANTHROPIC_BASE_URL); NO_PROXY=*; and SNAP311_ENV at a file that does not exist,
so serve.app reads no dotenv file. Keyword overrides can set anything else the caller names, and point an OUTBOUND
setting at a fake server, on loopback only. The result is an Environment, whose repr hides its values. It ends with
assert_loopback, which raises NotLoopback, naming variables and never their values, for a proxy variable, for a
SNAP311_ENV that is unset or exists, and for an OUTBOUND setting that is missing or is not a URL on a loopback IP
literal.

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
"""
import importlib
import os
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
    "ANTHROPIC_BASE_URL": f"http://{DEAD}",
}
NO_DOTENV = "/nonexistent/snap311-api-harness-reads-no-dotenv"
FIXED = {"SNAP311_ENV": NO_DOTENV, "NO_PROXY": "*", "no_proxy": "*"}
APP = "serve.app:app"


PASSED = ("PATH", "HOME", "TMPDIR", "LANG", "TZ", "PYTHONDONTWRITEBYTECODE", "PYTHONPYCACHEPREFIX")
PASSED_PREFIXES = ("LC_",)


class NotLoopback(ValueError):
    pass


class Environment(dict):
    """A child's environment. Its repr names the variables and hides their values, so an assertion or a traceback
    that shows it never prints a value."""

    def __repr__(self) -> str:
        return f"<environment: {', '.join(sorted(self))}; values hidden>"

    __str__ = __repr__


def _proxy(name: str) -> bool:
    return name.lower().endswith("_proxy") and name.lower() != "no_proxy"


def _passed(name: str) -> bool:
    """The only variables loopback_env takes from its base: what any process needs (PATH, HOME, TMPDIR, the locale
    and TZ) and the bytecode settings, so a child that imports the checkout's modules writes no __pycache__ there
    when its parent writes none."""
    return name in PASSED or name.startswith(PASSED_PREFIXES)


def _dropped(name: str) -> bool:
    """For in_process: the SODA app token and every ANTHROPIC_* setting but ANTHROPIC_BASE_URL."""
    return name == "SODA_APP_TOKEN" or (name.startswith("ANTHROPIC_") and name != "ANTHROPIC_BASE_URL")


def _schemes(name: str) -> tuple:
    return ("http", "https") if name == "ANTHROPIC_BASE_URL" else ("https",)


def assert_loopback(env) -> None:
    """NotLoopback unless env keeps the API on loopback. The message names variables, never their values."""
    bad = [f"{name} is missing or not a URL on a loopback IP literal" for name in OUTBOUND
           if not loopback_url(env.get(name), _schemes(name))]
    bad += [f"{name} is set" for name in env if _proxy(name)]
    dotenv = env.get("SNAP311_ENV")
    if not dotenv or Path(dotenv).exists():
        bad.append("SNAP311_ENV is unset or names a file that exists, so serve.app could read hosts and keys from it")
    if bad:
        raise NotLoopback("the API would be able to reach a host that is not loopback: " + "; ".join(bad))


def loopback_env(base=None, **overrides) -> Environment:
    """Built from an allowlist: only the PASSED variables of base (default os.environ), then OUTBOUND, FIXED and
    the overrides the caller names."""
    env = Environment({k: v for k, v in (os.environ if base is None else base).items() if _passed(k)})
    env.update(OUTBOUND)
    env.update(FIXED)
    env.update(overrides)
    assert_loopback(env)
    return env


_CHILD = """import os
import signal
import sys
from pathlib import Path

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


FORWARDED = (signal.SIGTERM, signal.SIGHUP)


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
    stopped and reaped whatever ends the wait, so it never outlives this process."""
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1 or not args[0].isdigit():
        raise SystemExit("usage: python -m serve.tests.api_harness PORT")
    port = int(args[0])
    with tempfile.TemporaryDirectory(prefix="snap311-api-harness-") as cache:
        process = api_process(port, cache)
        print(f"serving on http://127.0.0.1:{port}, every outbound host {DEAD}, caches in {cache}", file=sys.stderr)
        with subprocesses_allowed([sys.executable]):
            child = subprocess.Popen(**process)
        previous = {sig: signal.signal(sig, lambda signum, frame: child.send_signal(signal.SIGTERM))
                    for sig in FORWARDED}
        try:
            while True:
                try:
                    return child.wait()
                except KeyboardInterrupt:
                    child.send_signal(signal.SIGTERM)
        finally:
            for sig, handler in previous.items():
                signal.signal(sig, handler)
            _stop(child)


def cli_process(port, **overrides) -> dict:
    """args, env and cwd for subprocess.Popen: python -m serve.tests.api_harness PORT, as a reviewer would start it,
    with the loopback environment."""
    return {"args": [sys.executable, "-m", "serve.tests.api_harness", str(int(port))], "env": loopback_env(**overrides),
            "cwd": str(Path(__file__).resolve().parents[2])}


if __name__ == "__main__":
    sys.exit(main())
