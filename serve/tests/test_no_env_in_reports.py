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
pytest's -l (showlocals) is not turned on by any config file or conftest."""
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


def _whole_env(node):
    if isinstance(node, ast.Name):
        return bool(ENV_NAME.search(node.id))
    if isinstance(node, ast.Subscript):
        return isinstance(node.slice, ast.Constant) and node.slice.value == "env"
    if isinstance(node, ast.Call):
        return _called(node) in WHOLE_ENV_CALLS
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
    found = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assert):
            continue
        for n in ast.walk(node):
            if _is_environ(n):
                found.append(f"{path}:{node.lineno} os.environ in an assert")
            elif _whole_env(n) and not _shown_safely(n, parents, node) and not _callee(n, parents):
                found.append(f"{path}:{node.lineno} a whole environment in an assert")
    return found


SPAWNS = {"Popen", "run", "call", "check_call", "check_output", "posix_spawn", "posix_spawnp", "execve", "execvpe",
          "spawnve", "spawnvpe", "create_subprocess_exec", "create_subprocess_shell"}


def _copies_environ(node):
    if isinstance(node, ast.Dict):
        return any(k is None and _is_environ(v) for k, v in zip(node.keys, node.values))
    if isinstance(node, ast.DictComp):
        return any(_is_environ(n) for g in node.generators for n in ast.walk(g.iter))
    if isinstance(node, ast.Call):
        if _called(node) == "dict" and node.args and _is_environ(node.args[0]):
            return True
        return isinstance(node.func, ast.Attribute) and node.func.attr == "copy" and _is_environ(node.func.value)
    return False


def _passed_to_a_spawn(node, parents):
    parent = parents.get(id(node))
    if isinstance(parent, ast.keyword):
        return parent.arg == "env"
    return isinstance(parent, ast.Call) and node in parent.args and _called(parent) in SPAWNS


def bare_copies(source, path):
    """Copies of os.environ, and os.environ passed to a process start, outside api_harness.Environment(...)."""
    tree = ast.parse(source)
    parents = {id(child): node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    found = []
    for n in ast.walk(tree):
        if not (_copies_environ(n) or (_is_environ(n) and _passed_to_a_spawn(n, parents))):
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
]
WRAPPED = [
    "import os, subprocess\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    env = Environment({**os.environ, 'PATH': '/x'})\n    subprocess.run(['x'], env=env)\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(dict(os.environ))\n",
    "import os, sys\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    os.posix_spawn(sys.executable, [sys.executable], Environment(os.environ))\n",
    "import os\ndef f():\n    return os.environ['PATH'], sorted(k for k in os.environ if k.endswith('_proxy'))\n",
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
]
SAFE = [
    "def f(env):\n    assert env['PATH'] == '/usr/bin'\n",
    "def f(env):\n    assert [k for k in env if k.startswith('A')] == []\n",
    "def f(env):\n    names = set(env)\n    assert 'X' not in names\n",
    "def f(env_name):\n    assert env_name\n",
    "def f():\n    assert loopback_env()['ANTHROPIC_BASE_URL']\n",
    "def f(env, name):\n    assert env[name] == 'b', name\n",
]


@pytest.mark.parametrize("source", LEAKY)
def test_the_scan_flags_an_assert_that_could_print_an_environment(source):
    assert len(leaks(source, "x.py")) >= 1


@pytest.mark.parametrize("source", SAFE)
def test_the_scan_passes_single_values_and_key_sets(source):
    assert leaks(source, "x.py") == []


def test_no_config_turns_on_showlocals():
    configs = [ROOT / name for name in ("pytest.ini", "setup.cfg", "tox.ini", "pyproject.toml")]
    configs += [ROOT / top / name for top in ("serve", "eval") for name in ("pytest.ini", "setup.cfg", "tox.ini")]
    configs += [ROOT / "conftest.py", ROOT / "serve" / "tests" / "conftest.py", ROOT / "eval" / "tests" / "conftest.py"]
    turned_on = re.compile(r"showlocals|addopts[^\n]*(\s|=)-l\b|(\s|^)-l(\s|$)")
    found = [str(p.relative_to(ROOT)) for p in configs
             if p.is_file() and turned_on.search(p.read_text(encoding="utf-8"))]
    assert found == []
