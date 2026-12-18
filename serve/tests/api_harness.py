"""Starting the API for a test or a reviewer's probe so that it cannot reach a real host.

serve/tests/netguard.py guards the test process and any child started with guarded_child. A uvicorn started any
other way runs outside both, and the API calls four hosts on its own: its startup warm-up, /context and the
background refreshes call the three city APIs, and /report calls the Claude API. OUTBOUND names the setting for each:
- SNAP311_SF_API_URL: DataSF (serve/citydata.py API), read at import.
- SNAP311_LA_API_URL: MyLA311's SODA host (serve/cities/la.py HOST), read at import.
- SNAP311_SD_FILE_URL: San Diego's open-requests file (serve/cities/sd.py, in place of the pack's live_check.file),
  read at import.
- ANTHROPIC_BASE_URL: the Claude API, read by the anthropic SDK when serve/claude_report.py makes a client.
Unset, each is the real host.

loopback_env(base) is the environment for an API child: base (default os.environ) with every OUTBOUND setting on
127.0.0.1 port 9, where nothing listens, so a call fails at once; no proxy variable, and NO_PROXY=*; no SODA app
token or Anthropic credential; and SNAP311_ENV at a file that does not exist, so serve.app reads no .env. Keyword
overrides can point a setting at a fake server, on loopback only. It ends with assert_loopback, which raises
NotLoopback for an OUTBOUND setting that is missing or names any host but a 127.0.0.0/8 or ::1 address, for a proxy
variable, and for a SNAP311_ENV that is unset or exists.

api_process(port, cache_dir) gives subprocess.Popen(**api_process(port, cache_dir)) both halves: loopback_env(),
and a child that runs under the network guard (guarded_child), so a host OUTBOUND misses is refused as well, checks
assert_in_process_loopback() and refuses to start if it fails, keeps the city caches in cache_dir rather than
serve/cache/ in the checkout, and serves serve.app with uvicorn on 127.0.0.1:port. SIGINT and SIGTERM end uvicorn and
then the child, so the guard's exit status (3 if anything was refused) is the child's. List sys.executable in
allow_subprocess to start it.

A server in the test process, as in test_access_log.py, gets in_process(monkeypatch): the same values in os.environ
and in the module attributes read at import, redirect hosts included. Call assert_in_process_loopback() just before
it starts.

serve/tests/test_api_harness.py scans the tests and scripts and fails for any start of the API that uses none of
these.

For a probe outside pytest:  python -m serve.tests.api_harness PORT
"""
import importlib
import ipaddress
import os
import sys
import tempfile
import urllib.parse
from pathlib import Path

from serve.tests.netguard import guarded_child, subprocesses_allowed

DEAD = "127.0.0.1:9"
OUTBOUND = {
    "SNAP311_SF_API_URL": f"https://{DEAD}/resource/vw6y-z8j6.json",
    "SNAP311_LA_API_URL": f"https://{DEAD}/resource",
    "SNAP311_SD_FILE_URL": f"https://{DEAD}/get_it_done_requests_open_datasd.csv",
    "ANTHROPIC_BASE_URL": f"http://{DEAD}",
}
DROPPED = ("SODA_APP_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE",
           "ANTHROPIC_IDENTITY_TOKEN", "ANTHROPIC_IDENTITY_TOKEN_FILE", "ANTHROPIC_FEDERATION_RULE_ID")
NO_DOTENV = "/nonexistent/snap311-api-harness-reads-no.env"
FIXED = {"SNAP311_ENV": NO_DOTENV, "NO_PROXY": "*", "no_proxy": "*"}


class NotLoopback(ValueError):
    pass


def _proxy(name: str) -> bool:
    return name.lower().endswith("_proxy") and name.lower() != "no_proxy"


def loopback_host(host) -> bool:
    """True for a 127.0.0.0/8 or ::1 address literal. A name, even localhost, is never loopback here."""
    if not isinstance(host, str) or "%" in host:
        return False
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def loopback_url(value) -> bool:
    """True for an http or https URL whose host is a loopback address, with nothing that urllib and http.client
    could read as another host: no user part, whitespace or control character (urlsplit drops a tab or newline
    that urllib keeps)."""
    if not isinstance(value, str) or any(c.isspace() or ord(c) < 32 for c in value):
        return False
    try:
        parts = urllib.parse.urlsplit(value)
        parts.port
    except ValueError:
        return False
    return parts.scheme in ("http", "https") and "@" not in parts.netloc and loopback_host(parts.hostname)


def assert_loopback(env) -> None:
    bad = [f"{name}={env.get(name)!r}" for name in OUTBOUND if not loopback_url(env.get(name))]
    bad += [f"{name} is set" for name in env if _proxy(name)]
    dotenv = env.get("SNAP311_ENV")
    if not dotenv or Path(dotenv).exists():
        bad.append(f"SNAP311_ENV={dotenv!r} is unset or exists, so serve.app could read hosts and keys from it")
    if bad:
        raise NotLoopback("the API would be able to reach a host that is not loopback: " + "; ".join(bad))


def loopback_env(base=None, **overrides) -> dict:
    env = {k: v for k, v in (os.environ if base is None else base).items() if not _proxy(k) and k not in DROPPED}
    env.update(OUTBOUND)
    env.update(FIXED)
    env.update(overrides)
    assert_loopback(env)
    return env


_CHILD = """import signal
from pathlib import Path

import uvicorn
from serve import citydata
from serve.cities import ADAPTERS, la, sd
from serve.tests.api_harness import assert_in_process_loopback

assert_in_process_loopback()
for sig in (signal.SIGINT, signal.SIGTERM):
    signal.signal(sig, lambda signum, frame: None)
cache = Path({cache!r})
citydata.CACHE_PATH = cache / "fix_times.json"
la.CACHE_PATH = cache / "la_fix_times.json"
sd.CACHE_DIR = cache
ADAPTERS["sd"] = sd.SDAdapter(cache_dir=cache)
uvicorn.run("serve.app:app", host="127.0.0.1", port={port}, access_log=False)
"""


def api_process(port, cache_dir, **overrides) -> dict:
    """args and env for subprocess.Popen: serve.app on 127.0.0.1:port under the network guard, caches in cache_dir."""
    code = _CHILD.format(cache=str(Path(cache_dir).resolve()), port=int(port))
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
        bad.append(f"serve.app.ENV_PATH={str(app.ENV_PATH)!r} exists")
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

    for name in [k for k in os.environ if _proxy(k)] + list(DROPPED):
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
    if sd._CFG is not None:
        monkeypatch.setattr(sd, "_CFG", sd._CFG._replace(file_url=OUTBOUND["SNAP311_SD_FILE_URL"]))
        monkeypatch.setattr(sd, "FILE_URL", OUTBOUND["SNAP311_SD_FILE_URL"])
    assert_in_process_loopback()


def main(argv=None) -> None:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1 or not args[0].isdigit():
        raise SystemExit("usage: python -m serve.tests.api_harness PORT")
    cache = tempfile.mkdtemp(prefix="snap311-api-harness-")
    process = api_process(int(args[0]), cache)
    print(f"serving on http://127.0.0.1:{int(args[0])}, every outbound host {DEAD}, caches in {cache}",
          file=sys.stderr)
    with subprocesses_allowed([sys.executable]):
        os.execve(sys.executable, process["args"], process["env"])


if __name__ == "__main__":
    main()
