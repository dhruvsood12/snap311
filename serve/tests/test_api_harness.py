"""serve/tests/api_harness.py: an API that a test or a probe starts reaches only loopback.

- loopback_env puts every outbound setting on loopback and refuses an override that is not; assert_loopback refuses
  an environment with a setting missing, a proxy, or a .env that serve.app could read.
- A guarded child with that environment sees only loopback in every module that calls out, and calling each one
  makes the guard refuse nothing. A guarded child without it keeps the real hosts, and the guard refuses its first
  DataSF call: the production defaults are unchanged, and the environment is what keeps a child local.
- The API started with api_process answers /health and /context, refuses nothing and writes no cache in the checkout.
- in_process does the same for a server in this process (test_access_log.py).
- A scan of serve/tests, eval/tests, tests and scripts finds every start of the API, in this process (uvicorn.run,
  uvicorn.Server, uvicorn.Config) or as a child (a process start in a function that names uvicorn, serve.app: or
  python -m serve, or calls api_process), and fails for one that does not use the harness."""
import ast
import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

from serve.tests import api_harness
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
                "https://127.0.0.1:bad/"]


def test_loopback_env_moves_every_outbound_setting_to_loopback_and_drops_proxies_keys_and_the_dotenv(tmp_path):
    dotenv = tmp_path / "real.env"
    dotenv.write_text("SNAP311_SF_API_URL=https://data.sf.gov/x\n", encoding="utf-8")
    base = {**REAL, "PATH": "/usr/bin", "HTTPS_PROXY": "http://proxy.example:3128", "all_proxy": "socks5://p:1",
            "SODA_APP_TOKEN": "dummy-token", "ANTHROPIC_API_KEY": "dummy-key", "SNAP311_ENV": str(dotenv)}
    env = api_harness.loopback_env(base)
    assert {k: env[k] for k in api_harness.OUTBOUND} == api_harness.OUTBOUND
    assert env["PATH"] == "/usr/bin" and env["NO_PROXY"] == env["no_proxy"] == "*"
    assert not [k for k in env if k.lower() in ("https_proxy", "all_proxy")]
    assert "SODA_APP_TOKEN" not in env and "ANTHROPIC_API_KEY" not in env
    assert env["SNAP311_ENV"] == api_harness.NO_DOTENV and not Path(env["SNAP311_ENV"]).exists()
    api_harness.assert_loopback(env)


@pytest.mark.parametrize("name", list(api_harness.OUTBOUND))
@pytest.mark.parametrize("value", NOT_LOOPBACK)
def test_an_override_that_is_not_a_loopback_address_is_refused(name, value):
    with pytest.raises(NotLoopback, match=name):
        api_harness.loopback_env({}, **{name: value})


@pytest.mark.parametrize("value", ["https://127.0.0.1:4443/resource", "http://127.0.0.2:8/x", "https://[::1]:9/f.csv"])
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
        (tmp_path / "x.env").write_text("", encoding="utf-8")
        env["SNAP311_ENV"] = str(tmp_path / "x.env")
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
    env = {k: v for k, v in api_harness.loopback_env().items() if k not in api_harness.OUTBOUND}
    r, out = run_child(env, tmp_path, "sf")
    assert out is not None, r.stderr[-3000:]
    assert {k: out["seen"][k] for k in api_harness.OUTBOUND} == REAL
    assert out["seen"]["redirect_hosts"] == ["data.sf.gov", "data.lacity.org"]
    assert r.returncode == 3 and "guarded child: refused" in r.stderr and "data.sf.gov" in r.stderr, r.stderr[-3000:]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def checkout_cache():
    cache = ROOT / "serve" / "cache"
    return sorted((p.name, p.stat().st_mtime_ns) for p in cache.iterdir()) if cache.is_dir() else None


def test_the_api_started_by_api_process_answers_refuses_nothing_and_keeps_its_caches_out_of_the_checkout(
        tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    before, port = checkout_cache(), free_port()
    log = tmp_path / "api.log"
    with open(log, "w", encoding="utf-8") as sink:
        proc = subprocess.Popen(**api_harness.api_process(port, tmp_path), cwd=tmp_path, stdout=sink,
                                stderr=subprocess.STDOUT)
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
    assert checkout_cache() == before


def test_api_process_is_uvicorn_on_loopback_under_the_guard(tmp_path):
    p = api_harness.api_process(8765, tmp_path)
    assert p["args"][:2] == [sys.executable, "-c"]
    code = p["args"][2]
    assert "_netguard.assert_armed()" in code and "assert_in_process_loopback()" in code
    assert 'uvicorn.run("serve.app:app", host="127.0.0.1", port=8765,' in code and str(tmp_path.resolve()) in code
    api_harness.assert_loopback(p["env"])
    with pytest.raises(ValueError):
        api_harness.api_process("8765, host='0.0.0.0'", tmp_path)
    with pytest.raises(NotLoopback):
        api_harness.api_process(8765, tmp_path, SNAP311_SF_API_URL=REAL["SNAP311_SF_API_URL"])


def test_main_execs_the_guarded_api_with_the_loopback_env(monkeypatch, tmp_path):
    seen = []
    monkeypatch.setattr(api_harness.tempfile, "mkdtemp", lambda prefix: str(tmp_path))
    monkeypatch.setattr(api_harness.os, "execve", lambda path, args, env: seen.append((path, args, env)))
    api_harness.main(["8765"])
    [(path, args, env)] = seen
    assert path == sys.executable and args[:2] == [sys.executable, "-c"] and "port=8765," in args[2]
    api_harness.assert_loopback(env)
    for bad in ([], ["0.0.0.0:80"], ["8765", "8766"]):
        with pytest.raises(SystemExit):
            api_harness.main(bad)


def test_in_process_points_the_modules_and_the_env_at_loopback(monkeypatch):
    from serve import citydata
    from serve.cities import la, sd

    dotenv = os.environ["SNAP311_ENV"]
    with pytest.raises(NotLoopback):
        api_harness.assert_in_process_loopback()
    with monkeypatch.context() as mp:
        api_harness.in_process(mp)
        api_harness.assert_in_process_loopback()
        assert "serve.app" in sys.modules and os.environ["SNAP311_ENV"] == dotenv
        assert (citydata.API, la.HOST, sd._CFG.file_url) == (api_harness.OUTBOUND["SNAP311_SF_API_URL"],
                                                             api_harness.OUTBOUND["SNAP311_LA_API_URL"],
                                                             api_harness.OUTBOUND["SNAP311_SD_FILE_URL"])
        mp.setattr(citydata, "_HOSTNAME", "data.sf.gov")
        with pytest.raises(NotLoopback, match="_HOSTNAME"):
            api_harness.assert_in_process_loopback()
    assert citydata.API == REAL["SNAP311_SF_API_URL"] and la.HOST == REAL["SNAP311_LA_API_URL"]


SCANNED = ("serve/tests", "eval/tests", "tests", "scripts")
HARNESS_FILE = "serve/tests/api_harness.py"
MARKER = re.compile(r"\buvicorn\b|serve\.app\s*:|(?:^|\s)-m\s+serve\b")
UVICORN_STARTS = {"run", "Server", "Config"}
PROCESS_STARTS = ({("subprocess", n) for n in ("run", "Popen", "call", "check_call", "check_output")}
                  | {("os", n) for n in ("system", "popen", "execv", "execve", "execl", "execle", "execlp", "execlpe",
                                         "execvp", "execvpe", "spawnv", "spawnve", "spawnl", "spawnle", "spawnlp",
                                         "spawnlpe", "spawnvp", "spawnvpe", "posix_spawn", "posix_spawnp")}
                  | {("asyncio", "create_subprocess_exec"), ("asyncio", "create_subprocess_shell"), ("pty", "spawn")})
IN_PROCESS_HELPERS = {"assert_in_process_loopback", "in_process"}
CHILD_HELPERS = {"loopback_env", "api_process"}


def _called_name(call):
    f = call.func
    return f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else None


def _marked(node, marked_names):
    for n in ast.walk(node):
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and MARKER.search(n.value):
            return True
        if isinstance(n, ast.Name) and n.id in marked_names:
            return True
        if isinstance(n, ast.Call) and _called_name(n) == "api_process":
            return True
        if isinstance(n, (ast.List, ast.Tuple)):
            items = [e.value if isinstance(e, ast.Constant) else None for e in n.elts]
            if any(a == "-m" and isinstance(b, str) and (b == "uvicorn" or b.startswith("serve"))
                   for a, b in zip(items, items[1:])):
                return True
    return False


def _from_harness(expr, names):
    if isinstance(expr, ast.Call):
        return _called_name(expr) in CHILD_HELPERS
    if isinstance(expr, ast.Name):
        return expr.id in names
    if isinstance(expr, ast.Subscript):
        return _from_harness(expr.value, names)
    return False


def scan_source(source, path):
    """(starts, violations) of one Python file. A start is (path, unit, kind); a unit is a top-level function or
    class, or <module>."""
    tree = ast.parse(source)
    modules, imported = {}, {}
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            for a in n.names:
                modules[a.asname or a.name] = a.name
        elif isinstance(n, ast.ImportFrom) and n.module:
            for a in n.names:
                imported[a.asname or a.name] = (n.module, a.name)
    marked_names = {t.id for n in tree.body if isinstance(n, ast.Assign) and _marked(n.value, set())
                    for t in n.targets if isinstance(t, ast.Name)}

    def qualname(call):
        f = call.func
        if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name):
            return modules.get(f.value.id, f.value.id), f.attr
        if isinstance(f, ast.Name):
            return imported.get(f.id)
        return None

    defs = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))]
    rest = ast.Module(body=[n for n in tree.body if n not in defs], type_ignores=[])
    starts, violations = [], []
    for unit, name in [(d, d.name) for d in defs] + [(rest, "<module>")]:
        calls = [n for n in ast.walk(unit) if isinstance(n, ast.Call)]
        helpers = {_called_name(c) for c in calls}
        names = {t.id for n in ast.walk(unit) if isinstance(n, ast.Assign) and _from_harness(n.value, set())
                 for t in n.targets if isinstance(t, ast.Name)}
        marked = _marked(unit, marked_names)
        for c in calls:
            q = qualname(c)
            if q is not None and q[0] == "uvicorn" and q[1] in UVICORN_STARTS:
                starts.append((path, name, "in process"))
                if not helpers & IN_PROCESS_HELPERS:
                    violations.append(f"{path}:{c.lineno} {name} starts uvicorn without "
                                      f"api_harness.assert_in_process_loopback()")
            elif q in PROCESS_STARTS and marked:
                starts.append((path, name, "child"))
                env = [k.value for k in c.keywords if k.arg in (None, "env")]
                if q[0] == "os":
                    env += c.args[2:]
                if not any(_from_harness(e, names) for e in env):
                    violations.append(f"{path}:{c.lineno} {name} starts the API without an env from "
                                      f"api_harness.loopback_env() or api_process()")
    return starts, violations


def scan_shell(text, path):
    return [f"{path}:{i} a shell script starts the API; start it from Python with api_harness.api_process()"
            for i, line in enumerate(text.splitlines(), 1)
            if not line.lstrip().startswith("#") and MARKER.search(line)]


def scan_repo():
    starts, violations = [], []
    for top in SCANNED:
        for path in sorted((ROOT / top).rglob("*")):
            rel = path.relative_to(ROOT).as_posix()
            if rel == HARNESS_FILE or "__pycache__" in path.parts or not path.is_file():
                continue
            if path.suffix == ".py":
                s, v = scan_source(path.read_text(encoding="utf-8"), rel)
                starts += s
                violations += v
            elif path.suffix == ".sh":
                violations += scan_shell(path.read_text(encoding="utf-8"), rel)
    return starts, violations


def test_every_start_of_the_api_in_the_tests_and_scripts_uses_the_harness():
    starts, violations = scan_repo()
    assert violations == []
    assert ("serve/tests/test_access_log.py", "served", "in process") in starts
    assert ("serve/tests/test_api_harness.py", "test_the_api_started_by_api_process_answers_refuses_nothing_and_"
            "keeps_its_caches_out_of_the_checkout", "child") in starts


UNGUARDED = [
    "import uvicorn\ndef f(app):\n    uvicorn.Server(uvicorn.Config(app)).run()\n",
    "from uvicorn import run\ndef f():\n    run('serve.app:app', port=1)\n",
    "import subprocess, sys\ndef f():\n    subprocess.Popen([sys.executable, '-m', 'uvicorn', 'serve.app:app'])\n",
    "import subprocess as sp\nCMD = 'python -m serve.citydata --warm'\ndef f():\n    sp.run(CMD, shell=True)\n",
    "import subprocess\nfrom serve.tests.api_harness import api_process\n"
    "def f(d):\n    subprocess.Popen(api_process(1, d)['args'])\n",
    "import os, sys\ndef f():\n"
    "    os.execve(sys.executable, [sys.executable, '-m', 'serve.citydata'], dict(os.environ))\n",
    "import subprocess, os\ndef f():\n    subprocess.run(['uvicorn', 'serve.app:app'], env=dict(os.environ))\n",
]
GUARDED = [
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    api_harness.assert_in_process_loopback()\n    uvicorn.Server(uvicorn.Config(app)).run()\n",
    "import subprocess\nfrom serve.tests.api_harness import api_process\n"
    "def f(d):\n    subprocess.Popen(**api_process(1, d))\n",
    "import subprocess, sys\nfrom serve.tests.api_harness import loopback_env\n"
    "def f():\n    env = loopback_env()\n"
    "    subprocess.run([sys.executable, '-m', 'uvicorn', 'serve.app:app'], env=env)\n",
    "import os, sys\nfrom serve.tests import api_harness\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    os.execve(sys.executable, p['args'], p['env'])\n",
    "import subprocess, sys\ndef f():\n    subprocess.run([sys.executable, '-c', 'import serve.citydata'])\n",
]


@pytest.mark.parametrize("source", UNGUARDED)
def test_the_scan_flags_a_start_of_the_api_without_the_harness(source):
    starts, violations = scan_source(source, "x.py")
    assert starts and len(violations) == len(starts), (starts, violations)


@pytest.mark.parametrize("source", GUARDED)
def test_the_scan_passes_a_start_through_the_harness_and_a_child_that_is_not_the_api(source):
    assert scan_source(source, "x.py")[1] == []


def test_the_scan_flags_a_shell_script_that_starts_the_api():
    assert len(scan_shell("#!/bin/bash\n# uvicorn is never started here\n.venv/bin/python -m uvicorn serve.app:app\n",
                          "x.sh")) == 1
    assert scan_shell("#!/bin/bash\npython3 scripts/verify_data.py\n", "x.sh") == []
