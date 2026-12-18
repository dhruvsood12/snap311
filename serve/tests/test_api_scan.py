"""A scan of serve/tests, eval/tests, tests and scripts for every start of the API, which must go through
serve/tests/api_harness.py.

- In this process: any reference to uvicorn's run, Server, Config or main, through uvicorn or a uvicorn.*
  submodule, an alias, an imported name or a dotted chain, called or not (Thread(target=uvicorn.run) counts). The
  top-level function or class that holds it must call api_harness.assert_in_process_loopback or in_process.
- As a child: a process start (subprocess, os.exec*, os.spawn*, os.posix_spawn*, os.system, os.popen, asyncio
  subprocesses, pty.spawn) in a file that names the API anywhere outside a docstring (uvicorn, serve.app: or python
  -m serve, in any string, or an argv list with -m uvicorn or -m serve...), or one whose arguments come from
  api_process. Its environment must come from api_harness.api_process (or cli_process, the harness's own command
  line, which starts its child through api_process): loopback_env alone is not enough, since the child must also run
  under the guard. A shell script in those directories may not start the API at all.
- DELIBERATE lists the starts that skip the harness on purpose, in test_api_guard.py, to show netguard refusing them
  at run time.

netguard's own check (API_START on the command line of every process it lets start) backs this up at run time for
anything the scan cannot see, such as getattr."""
import ast
from pathlib import Path

import pytest

from serve.tests.netguard import API_START

ROOT = Path(__file__).resolve().parents[2]
SCANNED = ("serve/tests", "eval/tests", "tests", "scripts")
UVICORN_STARTS = {"run", "Server", "Config", "main"}
PROCESS_STARTS = ({f"subprocess.{n}" for n in ("run", "Popen", "call", "check_call", "check_output")}
                  | {f"os.{n}" for n in ("system", "popen", "execv", "execve", "execl", "execle", "execlp", "execlpe",
                                         "execvp", "execvpe", "spawnv", "spawnve", "spawnl", "spawnle", "spawnlp",
                                         "spawnlpe", "spawnvp", "spawnvpe", "posix_spawn", "posix_spawnp")}
                  | {"asyncio.create_subprocess_exec", "asyncio.create_subprocess_shell", "pty.spawn"})
IN_PROCESS_HELPERS = {"assert_in_process_loopback", "in_process"}
CHILD_HELPERS = {"api_process", "cli_process"}
DELIBERATE = {("serve/tests/test_api_guard.py", name) for name in (
    "test_the_guard_refuses_each_spelling_of_an_api_start_without_a_loopback_env",
    "test_the_guard_refuses_a_process_that_starts_the_api_without_a_loopback_env")}


def _aliases(tree):
    names = {}
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            for a in n.names:
                names[a.asname or a.name.split(".")[0]] = a.name if a.asname else a.name.split(".")[0]
        elif isinstance(n, ast.ImportFrom) and n.module:
            for a in n.names:
                names[a.asname or a.name] = f"{n.module}.{a.name}"
    return names


def _dotted(node, aliases):
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if not isinstance(node, ast.Name) or node.id not in aliases:
        return None
    return ".".join([aliases[node.id]] + parts[::-1])


def _docstrings(tree):
    out = set()
    for n in ast.walk(tree):
        if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.body:
            first = n.body[0]
            value = first.value if isinstance(first, ast.Expr) else None
            if isinstance(value, ast.Constant) and isinstance(value.value, str):
                out.add(id(value))
    return out


def _names_the_api(tree):
    docs = _docstrings(tree)
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs and API_START.search(n.value):
            return True
        if isinstance(n, (ast.List, ast.Tuple)):
            items = [e.value if isinstance(e, ast.Constant) else None for e in n.elts]
            if any(a in ("-m", "--app-dir") and isinstance(b, str)
                   and (b == "uvicorn" or b.startswith(("uvicorn.", "serve"))) for a, b in zip(items, items[1:])):
                return True
    return False


def _called(call):
    f = call.func
    return f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else None


def _from_harness(expr, names):
    if isinstance(expr, ast.Call):
        return _called(expr) in CHILD_HELPERS
    if isinstance(expr, ast.Name):
        return expr.id in names
    if isinstance(expr, ast.Subscript):
        return _from_harness(expr.value, names)
    return False


def _pairs(assign):
    """(target, value) for each name an assignment binds, a, b = x, y included."""
    for target in assign.targets:
        if isinstance(target, ast.Tuple) and isinstance(assign.value, ast.Tuple) \
                and len(target.elts) == len(assign.value.elts):
            yield from zip(target.elts, assign.value.elts)
        else:
            yield target, assign.value


def scan_source(source, path):
    """(starts, violations) of one Python file. A start is (path, unit, kind); a unit is a top-level function or
    class, or <module>."""
    tree = ast.parse(source)
    aliases = _aliases(tree)
    for n in ast.walk(tree):
        for child in ast.iter_child_nodes(n):
            child.parent = n
    marked = _names_the_api(tree)
    defs = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))]
    rest = ast.Module(body=[n for n in tree.body if n not in defs], type_ignores=[])
    starts, violations = [], []
    for unit, name in [(d, d.name) for d in defs] + [(rest, "<module>")]:
        nodes = list(ast.walk(unit))
        helpers = {_called(c) for c in nodes if isinstance(c, ast.Call)}
        names = {target.id for n in nodes if isinstance(n, ast.Assign) for target, value in _pairs(n)
                 if isinstance(target, ast.Name) and _from_harness(value, set())}
        for n in nodes:
            if isinstance(n, (ast.Name, ast.Attribute)) and isinstance(n.ctx, ast.Load) \
                    and not isinstance(getattr(n, "parent", None), ast.Attribute):
                d = _dotted(n, aliases)
                if d and d.split(".")[0] == "uvicorn" and "." in d and d.rsplit(".", 1)[1] in UVICORN_STARTS:
                    starts.append((path, name, "in process"))
                    if not helpers & IN_PROCESS_HELPERS:
                        violations.append(f"{path}:{n.lineno} {name} reaches {d} without "
                                          f"api_harness.assert_in_process_loopback()")
            if isinstance(n, ast.Call) and _dotted(n.func, aliases) in PROCESS_STARTS:
                values = list(n.args) + [k.value for k in n.keywords]
                harnessed = [k.value for k in n.keywords if k.arg in (None, "env")]
                if _dotted(n.func, aliases).startswith("os."):
                    harnessed += n.args[2:]
                if not (marked or any(_from_harness(v, names) for v in values)):
                    continue
                starts.append((path, name, "child"))
                if not any(_from_harness(e, names) for e in harnessed):
                    violations.append(f"{path}:{n.lineno} {name} starts a process in a file that names the API, "
                                      f"without its environment from api_harness.api_process()")
    return starts, violations


def scan_shell(text, path):
    return [f"{path}:{i} a shell script starts the API; start it from Python with api_harness.api_process()"
            for i, line in enumerate(text.splitlines(), 1)
            if not line.lstrip().startswith("#") and API_START.search(line)]


def scan_repo():
    starts, violations = [], []
    for top in SCANNED:
        for path in sorted((ROOT / top).rglob("*")):
            rel = path.relative_to(ROOT).as_posix()
            if "__pycache__" in path.parts or not path.is_file():
                continue
            if path.suffix == ".py":
                s, v = scan_source(path.read_text(encoding="utf-8"), rel)
                starts += s
                violations += v
            elif path.suffix == ".sh":
                violations += scan_shell(path.read_text(encoding="utf-8"), rel)
    return starts, violations


def test_every_start_of_the_api_in_the_tests_and_scripts_goes_through_the_harness():
    starts, violations = scan_repo()
    deliberate = [v for v in violations if (v.split(":")[0], v.split(" ")[1]) in DELIBERATE]
    assert [v for v in violations if v not in deliberate] == []
    assert {(v.split(":")[0], v.split(" ")[1]) for v in deliberate} == DELIBERATE, "drop an entry that is gone"
    assert ("serve/tests/test_access_log.py", "served", "in process") in starts
    assert ("serve/tests/api_harness.py", "main", "child") in starts
    assert ("serve/tests/test_api_harness.py", "test_the_api_started_by_api_process_answers_refuses_nothing_and_"
            "keeps_its_caches_out_of_the_checkout", "child") in starts


UNGUARDED = [
    "import uvicorn\ndef f(app):\n    uvicorn.Server(uvicorn.Config(app)).run()\n",
    "from uvicorn import run\ndef f():\n    run('serve.app:app', port=1)\n",
    "import threading, uvicorn\ndef f(app):\n    threading.Thread(target=uvicorn.run, args=(app,)).start()\n",
    "import uvicorn.main as um\ndef f(app):\n    um.run(app)\n",
    "import uvicorn.server\ndef f(cfg):\n    uvicorn.server.Server(cfg).run()\n",
    "from uvicorn.main import main as cli\ndef f():\n    cli(['serve.app:app'])\n",
    "import uvicorn\nserve_it = uvicorn.run\n",
    "import subprocess, sys\ndef f():\n    subprocess.Popen([sys.executable, '-m', 'uvicorn', 'serve.app:app'])\n",
    "import subprocess as sp\nCMD = 'python -m serve.citydata --warm'\ndef f():\n    sp.run(CMD, shell=True)\n",
    "import subprocess, sys\ndef argv():\n    return [sys.executable, '-m', 'uvicorn']\n"
    "def f():\n    subprocess.Popen(argv())\n",
    "from subprocess import Popen\ndef f():\n    Popen(['python', '-m', 'serve.citydata'])\n",
    "import os\ndef f():\n    os.system('python -m uvicorn serve.app:app')\n",
    "import subprocess\nfrom serve.tests.api_harness import api_process\n"
    "def f(d):\n    subprocess.Popen(api_process(1, d)['args'])\n",
    "import os, sys\ndef f():\n"
    "    os.execve(sys.executable, [sys.executable, '-m', 'serve.citydata'], dict(os.environ))\n",
    "import subprocess, os\ndef f():\n    subprocess.run(['uvicorn', 'serve.app:app'], env=dict(os.environ))\n",
    "import subprocess, sys\nfrom serve.tests.api_harness import loopback_env\n"
    "def f():\n    subprocess.run([sys.executable, '-m', 'uvicorn', 'serve.app:app'], env=loopback_env())\n",
    "import subprocess, sys\ndef f():\n"
    "    subprocess.Popen([sys.executable, '-muvicorn', '--app-dir', 'serve', 'app:app'])\n",
    "import subprocess, sys\ndef f():\n    subprocess.run([sys.executable, '-mserve.citydata', '--warm'])\n",
    "import subprocess\ndef f(py):\n    subprocess.run([py, '-m', 'x', '--app-dir', 'serve', 'app:app'])\n",
]
GUARDED = [
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    api_harness.assert_in_process_loopback()\n    uvicorn.Server(uvicorn.Config(app)).run()\n",
    "import threading, uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app, mp):\n    api_harness.in_process(mp)\n    threading.Thread(target=uvicorn.run, args=(app,)).start()\n",
    "import subprocess\nfrom serve.tests.api_harness import api_process\nNOTE = 'uvicorn'\n"
    "def f(d):\n    subprocess.Popen(**api_process(1, d))\n",
    "import os, sys\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    os.execve(sys.executable, p['args'], p['env'])\n",
    "import subprocess\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    log, p = d / 'log', api_harness.api_process(1, d)\n    subprocess.Popen(**p)\n",
    "import subprocess, sys\ndef f():\n    subprocess.run([sys.executable, '-c', 'import serve.citydata'])\n",
    '"""Starts nothing, though this docstring says uvicorn and serve.app:app."""\nimport subprocess\n'
    "def f():\n    subprocess.run(['git', 'status'])\n",
    "from uvicorn.config import LOGGING_CONFIG\nfrom uvicorn.logging import AccessFormatter\n"
    "def f():\n    return AccessFormatter(LOGGING_CONFIG['formatters']['access']['fmt'])\n",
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
