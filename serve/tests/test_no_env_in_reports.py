"""Keeps an environment's values out of pytest's report, for the two ways it can show them. It cannot prove that
no test prints one (a test can still print a value it reads, or pass a plain dict built by hand), but it closes the
ways that printed a parent environment before.

pytest explains a failed assert with the repr of each value in it, call arguments included, and a traceback shows
each failed frame's arguments, the frames of subprocess and netguard among them. So a scan of serve/tests,
eval/tests and tests fails on:
- os.environ (or environ, environb) anywhere in an assert;
- a whole environment in an assert: a name that is env or environ or ends in _env or _environ, an ["env"] item, or
  a call to loopback_env or api_process. It may appear only indexed by a name (env["PATH"], env[name]), which pytest
  shows as that one value, or as the source a comprehension iterates over, whose result holds keys. Inside any other
  comprehension, dict, list, set or tuple, or as a call's argument, it is refused. Compare key sets or single named
  values, worked out before the assert;
- a copy of os.environ ({**os.environ, ...}, dict(os.environ), os.environ.copy(), or a dict comprehension over it)
  that is not wrapped in api_harness.Environment, whose repr hides the values, and os.environ itself passed to a
  process start (env=os.environ, or os.posix_spawn's or os.execve's env argument). A frame that holds the wrapped
  copy shows only the variables' names.
netguard's _audit and _refuse hide their own frames from tracebacks, since they hold the audit event's arguments.
A runtime guard (serve/tests/conftest.py pytest_configure, tested in test_showlocals_guard.py) fails a run with
showlocals on, and pytest_assertrepr_compare there shows an Environment in an assert's diff by names only (tested
in test_assert_environment.py). The names an assert may not hold are found through aliases: a name bound to
os.environ, to an unwrapped copy of it or to a whole environment, through chains of assignments in the same file."""
import ast
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCANNED = ("serve/tests", "eval/tests", "tests")
ENV_NAME = re.compile(r"(^|_)(env|environ)$")
WHOLE_ENV_CALLS = {"loopback_env", "api_process"}
CONTAINERS = (ast.ListComp, ast.SetComp, ast.GeneratorExp, ast.DictComp, ast.Dict, ast.List, ast.Set, ast.Tuple)


def _called(node):
    f = node.func
    return f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else None


def _is_environ(node):
    return (isinstance(node, ast.Attribute) and node.attr in ("environ", "environb")) or \
        (isinstance(node, ast.Name) and node.id in ("environ", "environb"))


def _environ_like(node, aliases):
    return _is_environ(node) or (isinstance(node, ast.Name) and node.id in aliases)


def _mentions_environ(node, aliases):
    return any(_environ_like(n, aliases) for n in ast.walk(node))


def _reads_values(node, aliases):
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \
        and node.func.attr in ("items", "values") and _environ_like(node.func.value, aliases)


def _whole_env(node, aliases=frozenset()):
    if isinstance(node, ast.Name):
        return bool(ENV_NAME.search(node.id)) or node.id in aliases
    if isinstance(node, ast.Attribute):
        return bool(ENV_NAME.search(node.attr))
    if isinstance(node, ast.Subscript):
        return isinstance(node.slice, ast.Constant) and node.slice.value in ("env", "environ")
    if isinstance(node, ast.Call):
        if _called(node) in WHOLE_ENV_CALLS:
            return True
        f = node.func
        if isinstance(f, ast.Attribute) and f.attr == "copy":
            return _whole_env(f.value, aliases)
        if isinstance(f, ast.Attribute) and f.attr in ("get", "pop", "setdefault") and node.args:
            first = node.args[0]
            return isinstance(first, ast.Constant) and first.value in ("env", "environ")
    return False


def _shown_safely(node, parents, top):
    """Inside a comprehension or a display, only as the source a comprehension iterates over (its keys). Elsewhere,
    only indexed by a name other than "env", which pytest shows as that one value."""
    parent, ancestors = parents.get(id(node)), []
    up = parent
    while up is not None and up is not top:
        ancestors.append(up)
        up = parents.get(id(up))
    if any(isinstance(a, CONTAINERS) for a in ancestors):
        return isinstance(parent, ast.comprehension) and parent.iter is node
    return isinstance(parent, ast.Subscript) and parent.value is node \
        and not (isinstance(parent.slice, ast.Constant) and parent.slice.value == "env")


def _callee(node, parents):
    parent = parents.get(id(node))
    return isinstance(parent, ast.Call) and parent.func is node


def leaks(source, path):
    tree = ast.parse(source)
    parents = {id(child): node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    aliases = _environment_aliases(tree)
    found = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assert):
            continue
        for n in ast.walk(node):
            if _is_environ(n):
                found.append(f"{path}:{node.lineno} os.environ in an assert")
            elif _whole_env(n, aliases) and not _shown_safely(n, parents, node) and not _callee(n, parents):
                found.append(f"{path}:{node.lineno} a whole environment in an assert")
    return found


SPAWNS = {"Popen", "run", "call", "check_call", "check_output", "posix_spawn", "posix_spawnp", "execve", "execvpe",
          "spawnve", "spawnvpe", "create_subprocess_exec", "create_subprocess_shell"}


COPIERS = {"copy", "deepcopy", "dict"}


def _copies_environ(node, aliases=frozenset()):
    """A new mapping that holds os.environ's (or an alias's) values: {**x}, dict(x) and dict(x.items()), x.copy(),
    copy.copy(x), copy.deepcopy(x), a comprehension over x, and x | {...} or {...} | x."""
    if isinstance(node, ast.Dict):
        return any(k is None and _mentions_environ(v, aliases) for k, v in zip(node.keys, node.values))
    if isinstance(node, ast.DictComp):
        return any(_mentions_environ(g.iter, aliases) for g in node.generators)
    if isinstance(node, (ast.ListComp, ast.SetComp, ast.GeneratorExp)):
        return any(_reads_values(g.iter, aliases) for g in node.generators)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return _mentions_environ(node.left, aliases) or _mentions_environ(node.right, aliases)
    if isinstance(node, ast.Call):
        if _called(node) in COPIERS and (any(_mentions_environ(a, aliases) for a in node.args)
                                         or any(k.arg is None and _mentions_environ(k.value, aliases)
                                                for k in node.keywords)):
            return True
        f = node.func
        return isinstance(f, ast.Attribute) and f.attr == "copy" and _environ_like(f.value, aliases)
    return False


def _environment_aliases(tree, direct=False):
    """Names bound anywhere in the file to os.environ, to a copy of it that is not wrapped in Environment, or to a
    whole environment, followed through chains (env = os.environ; snap = env; snap = dict(snap)). With direct,
    only names bound to os.environ itself, through chains of plain assignments."""
    aliases = set()
    for _ in range(5):
        before = len(aliases)
        for n in ast.walk(tree):
            if isinstance(n, ast.Assign):
                pairs = [(t, n.value) for t in n.targets]
            elif isinstance(n, (ast.AnnAssign, ast.NamedExpr)) and n.value is not None:
                pairs = [(n.target, n.value)]
            else:
                continue
            for target, value in pairs:
                if not isinstance(target, ast.Name):
                    continue
                if _environ_like(value, aliases) or (not direct and (_copies_environ(value, aliases)
                                                                     or _whole_env(value, aliases))):
                    aliases.add(target.id)
        if len(aliases) == before:
            break
    return aliases


def _passed_to_a_spawn(node, parents):
    parent = parents.get(id(node))
    if isinstance(parent, ast.keyword):
        return parent.arg == "env"
    return isinstance(parent, ast.Call) and node in parent.args and _called(parent) in SPAWNS


def bare_copies(source, path):
    """Copies of os.environ (or of an alias of it), and os.environ or an alias passed to a process start, outside
    api_harness.Environment(...)."""
    tree = ast.parse(source)
    parents = {id(child): node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    aliases, direct = _environment_aliases(tree), _environment_aliases(tree, direct=True)
    found = []
    for n in ast.walk(tree):
        if not (_copies_environ(n, aliases) or (_environ_like(n, direct) and _passed_to_a_spawn(n, parents))):
            continue
        parent = parents.get(id(n))
        if not (isinstance(parent, ast.Call) and _called(parent) == "Environment"):
            found.append(f"{path}:{n.lineno} a copy of os.environ outside api_harness.Environment")
    return found


def scanned():
    for top in SCANNED:
        for path in sorted((ROOT / top).rglob("*.py")):
            yield path.read_text(encoding="utf-8"), path.relative_to(ROOT).as_posix()


def test_every_copy_of_os_environ_in_the_tests_hides_its_values():
    found = []
    for source, path in scanned():
        found += bare_copies(source, path)
    assert found == []


BARE = [
    "import os, subprocess\ndef f():\n    env = {**os.environ, 'PATH': '/x'}\n    subprocess.run(['x'], env=env)\n",
    "import os, subprocess\ndef f():\n    subprocess.run(['x'], env={**os.environ, 'PYTHONPATH': '/r'})\n",
    "import os\ndef f():\n    return dict(os.environ)\n",
    "import os\ndef f():\n    return os.environ.copy()\n",
    "import os\ndef f():\n    return {k: v for k, v in os.environ.items() if k != 'no_proxy'}\n",
    "import os, sys\ndef f():\n    os.posix_spawn(sys.executable, [sys.executable], os.environ)\n",
    "import os, subprocess\ndef f():\n    subprocess.run(['x'], env=os.environ)\n",
    "import os\ndef f():\n    return dict(os.environ.items())\n",
    "import os\ndef f():\n    e = os.environ\n    return dict(e)\n",
    "import os\ndef f():\n    e = os.environ\n    return {**e, 'A': 'b'}\n",
    "import os\ndef f():\n    a = os.environ\n    b = a\n    return dict(b)\n",
    "import os\ndef f():\n    a = os.environ\n    return a.copy()\n",
    "import os\ndef f():\n    a = os.environ\n    return {k: v for k, v in a.items()}\n",
    "import copy, os\ndef f():\n    return copy.copy(os.environ)\n",
    "import copy, os\ndef f():\n    return copy.deepcopy(os.environ)\n",
    "import os\nfrom copy import deepcopy\ndef f():\n    return deepcopy(os.environ)\n",
    "import os\ndef f():\n    return os.environ | {'A': 'b'}\n",
    "import os\ndef f():\n    return {'A': 'b'} | os.environ\n",
    "import os, subprocess\ndef f():\n    e = os.environ\n    subprocess.run(['x'], env=e)\n",
    "import os\ndef f():\n    return dict(**os.environ)\n",
]
WRAPPED = [
    "import os, subprocess\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    env = Environment({**os.environ, 'PATH': '/x'})\n    subprocess.run(['x'], env=env)\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(dict(os.environ))\n",
    "import os, sys\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    os.posix_spawn(sys.executable, [sys.executable], Environment(os.environ))\n",
    "import os\ndef f():\n    return os.environ['PATH'], sorted(k for k in os.environ if k.endswith('_proxy'))\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(os.environ | {'A': 'b'})\n",
    "import copy, os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    return Environment(copy.deepcopy(os.environ))\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = os.environ\n    return Environment(dict(e.items()))\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = os.environ\n    return Environment({**e, 'A': 'b'})\n",
    "import os\ndef f():\n    e = os.environ\n    return e['PATH'], sorted(k for k in e)\n",
    "def f(a, b):\n    return dict(a) | b\n",
]


@pytest.mark.parametrize("source", BARE)
def test_the_scan_flags_a_copy_of_os_environ_that_shows_its_values(source):
    assert len(bare_copies(source, "x.py")) == 1


@pytest.mark.parametrize("source", WRAPPED)
def test_the_scan_passes_a_wrapped_copy_and_single_values(source):
    assert bare_copies(source, "x.py") == []


def test_no_assert_in_the_tests_can_print_an_environment():
    found = []
    for source, path in scanned():
        found += leaks(source, path)
    assert found == []


LEAKY = [
    "import os\ndef f():\n    assert os.environ['X'] == 'y'\n",
    "import os\ndef f():\n    assert 'X' not in os.environ\n",
    "from os import environ\ndef f():\n    assert environ.get('X') is None\n",
    "def f(env):\n    assert env == {'A': 'b'}\n",
    "def f(p):\n    assert p['env'] == {}\n",
    "def f():\n    assert 'X' not in loopback_env()\n",
    "def f(child_env):\n    assert set(child_env) == {'A'}\n",
    "def f(env):\n    assert {k: env[k] for k in ('A',)} == {'A': 'b'}\n",
    "def f(x, env):\n    assert x, env\n",
    "def f(env):\n    assert 'hidden' in repr(env)\n",
    "def f(env):\n    assert [env[k] for k in ('A',)] == ['b']\n",
    "def f(self):\n    assert self.env == {}\n",
    "def f(p):\n    assert p.env.get('A') == 'b'\n",
    "def f(p):\n    assert p['environ'] == {}\n",
    "def f(p):\n    assert p.get('env') == {}\n",
    "def f(p):\n    assert dict(p.env) == {}\n",
    "def f(p):\n    assert p.env.copy() == {}\n",
    "import os\ndef f():\n    e = os.environ\n    assert e == {}\n",
    "import os\ndef f():\n    snap = dict(os.environ)\n    assert snap == {}\n",
    "import os\ndef f():\n    a = os.environ\n    b = a\n    assert b.get('X') is None\n",
    "import os\ndef f():\n    snap = {**os.environ}\n    assert snap['A'] == 'b' and snap\n",
    "import os\ndef f():\n    snap = os.environ | {'A': 'b'}\n    assert list(snap.items())\n",
    "def f(p):\n    assert {'A': 'b'} == p['env']\n",
    "def f(p):\n    assert p.env.items()\n",
]
SAFE = [
    "def f(env):\n    assert env['PATH'] == '/usr/bin'\n",
    "def f(env):\n    assert [k for k in env if k.startswith('A')] == []\n",
    "def f(env):\n    names = set(env)\n    assert 'X' not in names\n",
    "def f(env_name):\n    assert env_name\n",
    "def f():\n    assert loopback_env()['ANTHROPIC_BASE_URL']\n",
    "def f(env, name):\n    assert env[name] == 'b', name\n",
    "def f(p):\n    assert p.env['A'] == 'b'\n",
    "def f(settings):\n    assert settings.environment == 'test'\n",
    "import os\ndef f():\n    e = os.environ\n    assert e['A'] == 'b'\n",
    "import os\ndef f():\n    snap = dict(os.environ)\n    names = set(snap)\n    assert 'X' not in names\n",
]


@pytest.mark.parametrize("source", LEAKY)
def test_the_scan_flags_an_assert_that_could_print_an_environment(source):
    assert len(leaks(source, "x.py")) >= 1


@pytest.mark.parametrize("source", SAFE)
def test_the_scan_passes_single_values_and_key_sets(source):
    assert leaks(source, "x.py") == []

