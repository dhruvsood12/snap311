"""No test can print an environment's values in pytest's report.

A failed assert is explained with the repr of each value in it, a call's arguments included, and a traceback shows
each failed frame's arguments. So a whole environment in an assert prints every value, a credential included: a
fake Popen that took env as an argument once printed the parent's environment this way. A scan of serve/tests,
eval/tests and tests fails on:
- os.environ (or environ, environb) anywhere in an assert;
- a whole environment in an assert: a name that is env or environ or ends in _env or _environ, an ["env"] item, or
  a call to loopback_env or api_process. It may appear only indexed by a name (env["PATH"], env[name]), which pytest
  shows as that one value, or as the source a comprehension iterates over, whose result holds keys. Inside any other
  comprehension, dict, list, set or tuple, or as a call's argument, it is refused. Compare key sets or single named
  values, worked out before the assert.
The harness's environments are api_harness.Environment, whose repr hides the values, for the frames a traceback
shows. pytest's -l (showlocals) is not turned on by any config file or conftest."""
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


def test_no_assert_in_the_tests_can_print_an_environment():
    found = []
    for top in SCANNED:
        for path in sorted((ROOT / top).rglob("*.py")):
            found += leaks(path.read_text(encoding="utf-8"), path.relative_to(ROOT).as_posix())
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
