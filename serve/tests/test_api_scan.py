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
import re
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
BARE_PATH = re.compile(r"(?:\./)?(?:\S*/)?serve/app\.py")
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
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs \
                and API_START.search(n.value) and not BARE_PATH.fullmatch(n.value):
            return True
        if isinstance(n, (ast.List, ast.Tuple)):
            items = [e.value if isinstance(e, ast.Constant) else
                     e.right.value if isinstance(e, ast.BinOp) and isinstance(e.right, ast.Constant) else None
                     for e in n.elts]
            if any(a in ("-m", "--app-dir") and isinstance(b, str)
                   and (b == "uvicorn" or b.startswith(("uvicorn.", "serve", "fastapi")))
                   for a, b in zip(items, items[1:])):
                return True
            if API_START.search(" ".join(i if isinstance(i, str) else "python" if k == 0 else "?"
                                         for k, i in enumerate(items))):
                return True
            if any(isinstance(a, str) and a.rsplit("/", 1)[-1] == "fastapi" and b in ("run", "dev")
                   for a, b in zip(items, items[1:])):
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


def _env_from_harness(expr, names):
    """As _from_harness, for an environment slot: an item of the harness's process must be its "env"."""
    if isinstance(expr, ast.Subscript) and not (isinstance(expr.slice, ast.Constant) and expr.slice.value == "env"):
        return False
    return _from_harness(expr, names)


def _root(node):
    while isinstance(node, (ast.Attribute, ast.Subscript)):
        node = node.value
    return node.id if isinstance(node, ast.Name) else None


def _harness_names(nodes):
    """Names bound only to api_process(...) or cli_process(...) in this unit. A name that is also bound to anything
    else, passed to a call that does not start a process (it could change the item), rebound by a loop, with, walrus
    or augmented assignment, aliased (q = p), or has an item assigned, deleted
    or updated through any chain (p["env"] = ..., p["env"].update(...), p.update(...), p |= ...), is not one: the
    scan does not follow the order of the statements."""
    good, spoiled = set(), set()
    for n in nodes:
        if isinstance(n, ast.Assign):
            for target, value in _pairs(n):
                if isinstance(target, ast.Name):
                    (good if _from_harness(value, set()) and isinstance(value, ast.Call) else spoiled).add(target.id)
                    parts = value.elts if isinstance(value, (ast.Tuple, ast.List, ast.Set)) else [value]
                    spoiled.update(r for r in map(_root, parts) if r)
                else:
                    spoiled.update(t.id for t in ast.walk(target) if isinstance(t, ast.Name))
            for target in n.targets:
                if isinstance(target, (ast.Subscript, ast.Attribute)):
                    spoiled.update(t.id for t in ast.walk(target.value) if isinstance(t, ast.Name))
        elif isinstance(n, (ast.AugAssign, ast.AnnAssign, ast.NamedExpr, ast.For, ast.AsyncFor, ast.withitem,
                            ast.comprehension, ast.Delete)):
            for field in ("target", "optional_vars", "targets"):
                value = getattr(n, field, None)
                for t in (value if isinstance(value, list) else [value]):
                    if t is not None:
                        spoiled.update(x.id for x in ast.walk(t) if isinstance(x, ast.Name))
        elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) \
                and n.func.attr in ("update", "setdefault", "pop", "clear", "popitem", "__setitem__"):
            root = _root(n.func.value)
            if root:
                spoiled.add(root)
        if isinstance(n, ast.Call) and _called(n) not in SPAWN_NAMES:
            spoiled.update(a.id for a in n.args if isinstance(a, ast.Name))
            spoiled.update(k.value.id for k in n.keywords if k.arg is not None and isinstance(k.value, ast.Name))
    return good - spoiled


SPAWN_NAMES = {p.rsplit(".", 1)[1] for p in PROCESS_STARTS} | {"api_process", "cli_process"}
SWALLOWING = {"suppress", "raises", "warns", "catch_warnings", "ExitStack"}


def _scope(node):
    up = getattr(node, "parent", None)
    while up is not None and not isinstance(up, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
        up = getattr(up, "parent", None)
    return up


def _unconditional_before(unit, call, start):
    """call (a helper) runs on every path to start: it is in the same function as start (not a nested def, a lambda
    or a sibling method), precedes it in the source, none of its enclosing statements is a branch, loop, handler,
    short-circuit, or a with that can swallow an exception (suppress, raises) (an if on a true constant, entered by
    its body, is fine), and no statement before it in any enclosing block returns, raises, breaks or continues."""
    if (call.lineno, call.col_offset) >= (start.lineno, start.col_offset) or _scope(call) is not _scope(start):
        return False
    scope = _scope(call)
    node = call
    while node is not scope and getattr(node, "parent", None) is not None and not isinstance(node.parent, ast.Module):
        parent = node.parent
        if isinstance(parent, ast.If):
            if not (isinstance(parent.test, ast.Constant) and parent.test.value and node in parent.body):
                return False
        elif isinstance(parent, (ast.IfExp, ast.For, ast.AsyncFor, ast.While, ast.Try, ast.BoolOp, ast.Lambda,
                                 ast.ExceptHandler, ast.comprehension, ast.ListComp, ast.SetComp, ast.DictComp,
                                 ast.GeneratorExp, ast.Match, ast.match_case)):
            return False
        elif isinstance(parent, (ast.With, ast.AsyncWith)) and any(
                _called(c.context_expr) in SWALLOWING for c in parent.items if isinstance(c.context_expr, ast.Call)):
            return False
        for field in ("body", "orelse", "finalbody"):
            block = getattr(parent, field, None)
            if isinstance(block, list) and node in block:
                if any(isinstance(b, (ast.Return, ast.Raise, ast.Break, ast.Continue))
                       for b in block[:block.index(node)]):
                    return False
        node = parent
    return True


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
        names = _harness_names(nodes)
        for n in nodes:
            if isinstance(n, (ast.Name, ast.Attribute)) and isinstance(n.ctx, ast.Load) \
                    and not isinstance(getattr(n, "parent", None), ast.Attribute):
                d = _dotted(n, aliases)
                if d and d.split(".")[0] == "uvicorn" and "." in d and d.rsplit(".", 1)[1] in UVICORN_STARTS:
                    starts.append((path, name, "in process"))
                    if not any(_called(c) in IN_PROCESS_HELPERS and _unconditional_before(unit, c, n)
                               for c in nodes if isinstance(c, ast.Call)):
                        violations.append(f"{path}:{n.lineno} {name} reaches {d} without "
                                          f"api_harness.assert_in_process_loopback() before it, on every path")
            if isinstance(n, ast.Call) and _dotted(n.func, aliases) in PROCESS_STARTS:
                values = list(n.args) + [k.value for k in n.keywords]
                harnessed = [k.value for k in n.keywords if k.arg in (None, "env")]
                if _dotted(n.func, aliases).startswith("os."):
                    harnessed += n.args[2:]
                if not (marked or any(_from_harness(v, names) for v in values)):
                    continue
                starts.append((path, name, "child"))
                if not any(_env_from_harness(e, names) for e in harnessed):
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
    "import subprocess\ndef f():\n    subprocess.Popen(['fastapi', 'run', 'serve/app.py'])\n",
    "import subprocess\ndef f(py):\n    subprocess.Popen([py, '-m', 'fastapi', 'dev'])\n",
    "import subprocess as sp\ndef f():\n    sp.run('fastapi dev serve/app.py', shell=True)\n",
    "import subprocess, sys\ndef f():\n    subprocess.Popen([sys.executable, 'serve/app.py'])\n",
    "import subprocess\ndef f(venv):\n    subprocess.run([venv + '/bin/fastapi', 'run', 'x.py'])\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    uvicorn.run(app)\n    api_harness.assert_in_process_loopback()\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app, mp):\n    uvicorn.Server(uvicorn.Config(app)).run()\n    api_harness.in_process(mp)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    if False:\n        api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app, flag):\n    if flag:\n        api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    return 1\n    api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    try:\n        api_harness.assert_in_process_loopback()\n    except Exception:\n        pass\n"
    "    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app, flag):\n    flag and api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    for _ in []:\n        api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import subprocess, os\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    p = {'args': p['args'], 'env': dict(os.environ)}\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess, os\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    p['env'] = dict(os.environ)\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess, os\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    p.update(env=dict(os.environ))\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    subprocess.Popen(p['args'], env=p['args'])\n",
    "import subprocess\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d, other):\n    p = api_harness.api_process(1, d)\n    p = other\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    def inner():\n        api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    g = lambda: api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import contextlib, uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    with contextlib.suppress(Exception):\n        api_harness.assert_in_process_loopback()\n"
    "    uvicorn.run(app)\n",
    "import pytest, uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    with pytest.raises(ValueError):\n        api_harness.assert_in_process_loopback()\n"
    "    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "class T:\n    def a(self):\n        api_harness.assert_in_process_loopback()\n"
    "    def b(self, app):\n        uvicorn.run(app)\n",
    "import subprocess, os\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    q = p\n    q['env'] = dict(os.environ)\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess, os\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    p['env'].update(os.environ)\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess, os\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    p['env']['X'] = 'y'\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d, mutate):\n    p = api_harness.api_process(1, d)\n    mutate(p)\n"
    "    subprocess.Popen(p['args'], env=p['env'])\n",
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
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    with open('x'):\n        api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    if True:\n        api_harness.assert_in_process_loopback()\n    uvicorn.run(app)\n",
    "import subprocess\nfrom serve.tests import api_harness\nNOTE = 'uvicorn'\n"
    "def f(d):\n    p = api_harness.api_process(1, d)\n    subprocess.Popen(p['args'], env=p['env'])\n",
    "import subprocess\ndef f():\n    subprocess.run(['fastapi', '--version'])\n    subprocess.run(['git', 'log'])\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "class T:\n    def a(self, app):\n        api_harness.assert_in_process_loopback()\n        uvicorn.run(app)\n",
    "import uvicorn\nfrom serve.tests import api_harness\n"
    "def f(app):\n    def inner():\n        api_harness.assert_in_process_loopback()\n        uvicorn.run(app)\n"
    "    inner()\n",
    "import subprocess\ndef f():\n    subprocess.run(['python', '-m', 'py_compile', 'serve/app.py'])\n"
    "    subprocess.run(['git', 'diff', 'serve/app.py'])\n",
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
