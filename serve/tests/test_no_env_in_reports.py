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


def _constant_in(node, names):
    return isinstance(node, ast.Constant) and node.value in names


def _is_environ(node):
    """os.environ however it is reached: the attribute, a name imported from os, getattr(os, "environ"),
    vars(os)["environ"] and os.__dict__["environ"]."""
    if isinstance(node, ast.Call):
        return _called(node) == "getattr" and len(node.args) >= 2 and _constant_in(node.args[1], ("environ", "environb"))
    if isinstance(node, ast.Subscript):
        base = node.value
        return _constant_in(node.slice, ("environ", "environb")) and (
            (isinstance(base, ast.Attribute) and base.attr == "__dict__")
            or (isinstance(base, ast.Call) and _called(base) == "vars"))
    return (isinstance(node, ast.Attribute) and node.attr in ("environ", "environb")) or \
        (isinstance(node, ast.Name) and node.id in ("environ", "environb"))


def _environ_like(node, aliases):
    return _is_environ(node) or (isinstance(node, ast.Name) and node.id in aliases)


def _mentions_environ(node, aliases):
    return any(_holds_values(n, aliases) for n in ast.walk(node))


def _mapping_of(node, aliases):
    """node is os.environ (or an alias), its items() or values(), or a copy of it: an expression whose value holds
    the variables' values. Its keys alone (set(os.environ), a single get) are not. An Environment built from one
    is not wrapped here either, since dict(env), {**env} and env.copy() are plain dicts that print their values."""
    if _environ_like(node, aliases) or _copies_environ(node, aliases):
        return True
    if isinstance(node, ast.Name) and f"\0{node.id}" in aliases:
        return True
    if isinstance(node, ast.Call) and _called(node) == "Environment":
        return True
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \
        and node.func.attr in ("items", "values", "copy") and _holds_values(node.func.value, aliases)


def _holds_values(node, aliases):
    """node is os.environ, an alias of it, or a name bound to an Environment: Environment hides its values in a
    repr, but iterating its items() or values() hands them to the caller."""
    return _environ_like(node, aliases) or (isinstance(node, ast.Name) and f"\0{node.id}" in aliases)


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


SCOPES = (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)
COPIERS = {"copy", "deepcopy", "dict", "ChainMap", "OrderedDict", "defaultdict", "MappingProxyType", "UserDict",
           "Counter"}
SPAWNS = {"Popen", "run", "call", "check_call", "check_output", "posix_spawn", "posix_spawnp", "execve", "execvpe",
          "spawnve", "spawnvpe", "create_subprocess_exec", "create_subprocess_shell"}


def _copies_environ(node, aliases=frozenset()):
    """A new mapping that holds os.environ's (or an alias's) values: {**x}, dict(x) and dict(x.items()), x.copy(),
    copy.copy(x), copy.deepcopy(x), ChainMap(x) and the other mapping wrappers, a dict comprehension over x, a
    comprehension over x.items() or x.values(), and x | {...} or {...} | x."""
    if isinstance(node, ast.Dict):
        return any(k is None and _mapping_of(v, aliases) for k, v in zip(node.keys, node.values))
    if isinstance(node, ast.DictComp):
        return any(_mentions_environ(g.iter, aliases) for g in node.generators)
    if isinstance(node, (ast.ListComp, ast.SetComp, ast.GeneratorExp)):
        return any(_reads_values(g.iter, aliases) for g in node.generators)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return _mapping_of(node.left, aliases) or _mapping_of(node.right, aliases)
    if isinstance(node, ast.Call):
        if _called(node) in COPIERS and (any(_mapping_of(a, aliases) for a in node.args)
                                         or any(k.arg is None and _mapping_of(k.value, aliases)
                                                for k in node.keywords)):
            return True
        f = node.func
        return isinstance(f, ast.Attribute) and f.attr == "copy" and _mapping_of(f.value, aliases)
    return False


def _reads_values(node, aliases):
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \
        and node.func.attr in ("items", "values") and _holds_values(node.func.value, aliases)


def _own_nodes(scope):
    """The nodes of a scope, not those of the functions and classes nested in it."""
    todo = list(ast.iter_child_nodes(scope))
    while todo:
        n = todo.pop()
        yield n
        if not isinstance(n, SCOPES):
            todo.extend(ast.iter_child_nodes(n))


def _bindings(n):
    """(target name, value) for each name a statement binds, tuple targets and loops followed: a, b = x, y binds a to
    x and b to y; for e in [x] binds e to x; a = b = x binds both."""
    if isinstance(n, ast.Assign):
        for t in n.targets:
            yield from _unpack(t, n.value)
    elif isinstance(n, (ast.AnnAssign, ast.NamedExpr)) and n.value is not None:
        yield from _unpack(n.target, n.value)
    elif isinstance(n, (ast.For, ast.AsyncFor, ast.comprehension)):
        if isinstance(n.iter, (ast.List, ast.Tuple, ast.Set)):
            for e in n.iter.elts:
                yield from _unpack(n.target, e)


def _unpack(target, value):
    if isinstance(target, ast.Name):
        yield target.id, value
    elif isinstance(target, (ast.Tuple, ast.List)):
        if isinstance(value, (ast.Tuple, ast.List)) and len(value.elts) == len(target.elts) \
                and not any(isinstance(e, ast.Starred) for e in value.elts + target.elts):
            for t, v in zip(target.elts, value.elts):
                yield from _unpack(t, v)
        else:
            for t in target.elts:
                yield from _unpack(t.value if isinstance(t, ast.Starred) else t, value)


def _parameters(scope):
    """(name, default) for each parameter of a function that has a default."""
    if not isinstance(scope, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
        return
    args = scope.args
    positional = args.posonlyargs + args.args
    for a, d in zip(positional[len(positional) - len(args.defaults):], args.defaults):
        yield a.arg, d
    for a, d in zip(args.kwonlyargs, args.kw_defaults):
        if d is not None:
            yield a.arg, d


def _scope_names(scope, inherited, direct, imported):
    """Names this scope binds to os.environ, to a copy of it that is not wrapped in Environment, or to a whole
    environment (direct: to os.environ itself only), through chains, plus those it inherits from the scopes around
    it. A name bound to Environment(...) is never one, and a name that gets x.update(os.environ) or |= os.environ
    is, unless it is such a wrapped one."""
    names = {n for n in inherited if not n.startswith("\0")} | imported
    wrapped = {n[1:] for n in inherited if n.startswith("\0")}
    nodes = list(_own_nodes(scope))
    for n in nodes:
        for name, value in _bindings(n):
            if isinstance(value, ast.Call) and _called(value) == "Environment":
                wrapped.add(name)
    for _ in range(6):
        before = len(names)
        pairs = list(_parameters(scope))
        for n in nodes:
            pairs.extend(_bindings(n))
        for name, value in pairs:
            if name in wrapped:
                continue
            if _environ_like(value, names) or (not direct and (_copies_environ(value, names)
                                                               or _whole_env(value, names))):
                names.add(name)
        for n in nodes:
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "update" \
                    and isinstance(n.func.value, ast.Name) and n.func.value.id not in wrapped \
                    and any(_mapping_of(a, names) for a in n.args + [k.value for k in n.keywords]):
                names.add(n.func.value.id)
            if isinstance(n, ast.AugAssign) and isinstance(n.op, ast.BitOr) and isinstance(n.target, ast.Name) \
                    and n.target.id not in wrapped and _mapping_of(n.value, names):
                names.add(n.target.id)
        if len(names) == before:
            break
    return (names - wrapped) | {f"\0{w}" for w in wrapped}


class Scopes:
    """The aliases of os.environ visible at a node: those its function binds and those of the functions and module
    around it, never those of a sibling function."""

    def __init__(self, tree, parents):
        self.parents = parents
        imported = {a.asname or a.name for n in ast.walk(tree) if isinstance(n, ast.ImportFrom) and n.module == "os"
                    for a in n.names if a.name in ("environ", "environb") and a.asname}
        for fn in ast.walk(tree):
            if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                declared = {name for n in _own_nodes(fn) if isinstance(n, ast.Global) for name in n.names}
                imported |= {name for n in _own_nodes(fn) for name, value in _bindings(n)
                             if name in declared and (_is_environ(value) or isinstance(value, ast.Dict)
                                                      and _copies_environ(value))}
        self.all, self.direct = {}, {}
        for scope in ast.walk(tree):
            if isinstance(scope, SCOPES):
                outer = self._scope_of(scope)
                self.all[id(scope)] = frozenset(_scope_names(scope, self.all.get(id(outer), ()), False, imported))
                self.direct[id(scope)] = frozenset(_scope_names(scope, self.direct.get(id(outer), ()), True, imported))
        self.tree = tree

    def _scope_of(self, node):
        up = self.parents.get(id(node))
        while up is not None and not isinstance(up, SCOPES):
            up = self.parents.get(id(up))
        return up

    def at(self, node, direct=False):
        scope = self._scope_of(node) or self.tree
        return (self.direct if direct else self.all).get(id(scope), frozenset())


def _passed_to_a_spawn(node, parents):
    parent = parents.get(id(node))
    if isinstance(parent, ast.keyword):
        return parent.arg == "env"
    if isinstance(parent, ast.Dict) and node in parent.values:
        key = parent.keys[parent.values.index(node)]
        grand = parents.get(id(parent))
        return isinstance(key, ast.Constant) and key.value == "env" and isinstance(grand, ast.keyword) \
            and grand.arg is None and _called(parents.get(id(grand))) in SPAWNS
    return isinstance(parent, ast.Call) and node in parent.args and _called(parent) in SPAWNS


def _parents(tree):
    return {id(child): node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}


def leaks(source, path):
    tree = ast.parse(source)
    parents = _parents(tree)
    scopes = Scopes(tree, parents)
    found = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assert):
            continue
        aliases = scopes.at(node)
        for n in ast.walk(node):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr in ("items", "values") \
                    and _holds_values(n.func.value, aliases):
                found.append(f"{path}:{node.lineno} the values of an environment in an assert")
            if _is_environ(n):
                found.append(f"{path}:{node.lineno} os.environ in an assert")
            elif _whole_env(n, aliases) and not _shown_safely(n, parents, node) and not _callee(n, parents):
                found.append(f"{path}:{node.lineno} a whole environment in an assert")
    return found


def _one_value(node, parents):
    """node is indexed or asked for one name (os.environ["A"], os.environ.get("A")), not read whole."""
    up = parents.get(id(node))
    if isinstance(up, ast.Subscript) and up.value is node:
        return True
    return isinstance(up, ast.Attribute) and up.attr in ("get", "pop", "setdefault")


def whole_parent_environments(source, path):
    """Environment(...) built from all of os.environ (or an alias of it): Environment(os.environ), Environment(
    **os.environ), Environment(environ) after from os import environ, an alias, os.environ inside a larger
    expression. Exempt only when the call is itself an argument of os.posix_spawn or os.posix_spawnp, which the
    network guard refuses before it spawns. Known limit: a child started with env omitted inherits the parent's
    environment, and this scan does not look for that."""
    tree = ast.parse(source)
    parents = _parents(tree)
    scopes = Scopes(tree, parents)
    found = []
    for n in ast.walk(tree):
        if not (isinstance(n, ast.Call) and _called(n) == "Environment"):
            continue
        aliases = scopes.at(n, direct=True) | scopes.at(n)
        given = n.args + [k.value for k in n.keywords]
        if not any(_environ_like(x, aliases) and not _one_value(x, parents) for g in given for x in ast.walk(g)):
            continue
        up = parents.get(id(n))
        if isinstance(up, ast.Call) and _called(up) in ("posix_spawn", "posix_spawnp") and n in up.args:
            continue
        found.append(f"{path}:{n.lineno} an Environment of the whole parent environment")
    return found


def bare_copies(source, path):
    """Copies of os.environ (or of an alias of it), and os.environ or an alias passed to a process start, outside
    api_harness.Environment(...)."""
    tree = ast.parse(source)
    parents = _parents(tree)
    scopes = Scopes(tree, parents)
    found = []
    for n in ast.walk(tree):
        aliases, direct = scopes.at(n), scopes.at(n, direct=True)
        updated = isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "update" \
            and isinstance(n.func.value, ast.Name) and n.func.value.id in aliases \
            and any(_mapping_of(a, aliases) for a in n.args + [k.value for k in n.keywords])
        merged = isinstance(n, ast.AugAssign) and isinstance(n.op, ast.BitOr) and isinstance(n.target, ast.Name) \
            and n.target.id in aliases and _mapping_of(n.value, aliases)
        if not (_copies_environ(n, aliases) or updated or merged
                or (_environ_like(n, direct) and _passed_to_a_spawn(n, parents))):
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
    "from os import environ as E\ndef f():\n    return dict(E)\n",
    "from os import environ as E\nimport subprocess\ndef f():\n    subprocess.run(['x'], env=E)\n",
    "import os\ndef f():\n    e = {}\n    e.update(os.environ)\n    return e\n",
    "import os\ndef f():\n    e = {}\n    e |= os.environ\n    return e\n",
    "import collections, os\ndef f():\n    return collections.ChainMap(os.environ)\n",
    "import os\nfrom collections import ChainMap\ndef f():\n    return ChainMap({'A': 'b'}, os.environ)\n",
    "import os, subprocess\ndef f():\n    subprocess.run(['x'], **{'env': os.environ})\n",
    "import os\ndef f(e=os.environ):\n    return dict(e)\n",
    "import os\ndef f(*, e=os.environ):\n    return {**e}\n",
    "import os\ndef f():\n    a, b = os.environ, 1\n    return dict(a)\n",
    "import os\ndef f():\n    for e in [os.environ]:\n        return dict(e)\n",
    "import os\ndef f():\n    x = y = os.environ\n    return dict(y)\n",
    "import os\nE = os.environ\ndef f():\n    return dict(E)\n",
    "import os\ndef f():\n    return {k: v for k, v in os.environ.items()}\n",
    "import os\ndef f():\n    return [v for v in os.environ.values()]\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return dict(Environment(os.environ))\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return {**Environment(os.environ)}\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = Environment(os.environ)\n    return dict(e)\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = Environment(os.environ)\n    return e.copy()\n",
    "import os, subprocess\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = Environment(os.environ)\n    subprocess.run(['x'], env={**e})\n",
    "import os\nE = None\ndef f():\n    global E\n    E = os.environ\ndef g():\n    return dict(E)\n",
    "import os\ndef f():\n    return dict(getattr(os, 'environ'))\n",
    "import os\ndef f():\n    return dict(vars(os)['environ'])\n",
    "import os\ndef f():\n    return dict(os.__dict__['environ'])\n",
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
    "import os\ndef f():\n    return set(os.environ) | {'A'}\n",
    "import os\ndef f(v):\n    return bool(os.environ.get('X')) | v\n",
    "import os\ndef f(v):\n    return os.environ.get('X', '').strip() | v\n",
    "import os\ndef f():\n    e = os.environ\n    return e['A']\ndef g(e):\n    return dict(e)\n",
    "import os\ndef f():\n    for e in os.environ:\n        print(e)\ndef g(e):\n    return dict(e)\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = Environment()\n    e.update(os.environ)\n    e |= os.environ\n    return sorted(e)\n",
    "import os\ndef f():\n    return list(os.environ), sorted(os.environ), tuple(os.environ)\n",
    "import copy, os\ndef f():\n    return copy.copy(os.environ['X'])\n",
    "import os\ndef f():\n    a, b = os.environ['A'], 1\n    return dict(a)\n",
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
    "from os import environ as E\ndef f():\n    assert 'A' in E\n",
    "import os\ndef f(e=os.environ):\n    assert e == {}\n",
    "import os\ndef f():\n    a, b = os.environ, 1\n    assert a == {}\n",
    "import os\ndef f():\n    e = {}\n    e.update(os.environ)\n    assert e == {}\n",
    "import os\ndef f():\n    for e in [os.environ]:\n        assert e == {}\n",
    "import os\nE = os.environ\ndef f():\n    assert E == {}\n",
    "import os\ndef f():\n    assert getattr(os, 'environ') == {}\n",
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
    "import os\ndef f():\n    e = os.environ\n    return e['A']\ndef g(e):\n    assert e == 1\n",
    "import os\ndef f():\n    for e in os.environ:\n        pass\ndef g(e):\n    assert e == 1\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    e = Environment(os.environ)\n    assert e == {}\n",
]


@pytest.mark.parametrize("source", LEAKY)
def test_the_scan_flags_an_assert_that_could_print_an_environment(source):
    assert len(leaks(source, "x.py")) >= 1


@pytest.mark.parametrize("source", SAFE)
def test_the_scan_passes_single_values_and_key_sets(source):
    assert leaks(source, "x.py") == []


def test_no_config_turns_on_showlocals():
    names = ("pytest.ini", ".pytest.ini", "pytest.toml", ".pytest.toml", "setup.cfg", "tox.ini", "pyproject.toml")
    configs = [ROOT / name for name in names]
    configs += [ROOT / top / name for top in ("serve", "eval", "tests") for name in names]
    configs += [ROOT / "conftest.py", ROOT / "serve" / "tests" / "conftest.py", ROOT / "eval" / "tests" / "conftest.py",
                ROOT / "tests" / "conftest.py"]
    turned_on = re.compile(r"showlocals|addopts[^\n]*(\s|=|')-l\b|(\s|^)-l(\s|$)")
    found = [str(p.relative_to(ROOT)) for p in configs
             if p.is_file() and turned_on.search(p.read_text(encoding="utf-8"))]
    assert found == []


def test_no_child_in_the_tests_is_given_the_whole_parent_environment():
    found = []
    for source, path in scanned():
        if path != "serve/tests/api_harness.py":
            found += whole_parent_environments(source, path)
    assert found == []


WHOLE = [
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(os.environ)\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(**os.environ)\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment({**os.environ})\n",
    "from os import environ\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(environ)\n",
    "from os import environ as E\nfrom serve.tests.api_harness import Environment\ndef f():\n    return Environment(E)\n",
    "import os\nfrom serve.tests.api_harness import Environment\ndef f():\n    e = os.environ\n    return Environment(e)\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    return Environment({k: v for k, v in os.environ.items()})\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    return os.posix_spawn('x', ['x'], Environment(os.environ))  # posix_spawn\n"
    "def g():\n    return Environment(os.environ)  # posix_spawn\n",
    "import os\nfrom serve.tests.api_harness import Environment\n"
    "def f():\n    s = 'posix_spawn'; return Environment(os.environ)\n",
]


@pytest.mark.parametrize("source", WHOLE)
def test_the_scan_flags_an_environment_of_the_whole_parent_environment(source):
    assert whole_parent_environments(source, "x.py")


def test_the_scan_exempts_only_an_environment_passed_to_posix_spawn():
    ok = ("import os\nfrom serve.tests.api_harness import Environment\n"
          "def f():\n    os.posix_spawn('x', ['x'], Environment(os.environ))\n"
          "def g():\n    return Environment({'A': os.environ['A']}), Environment()\n")
    assert whole_parent_environments(ok, "x.py") == []


ENV_VALUES = [
    "from serve.tests.api_harness import Environment\ndef f():\n    e = Environment()\n    assert sorted(e.items()) == []\n",
    "from serve.tests.api_harness import Environment\ndef f():\n    e = Environment()\n    assert list(e.values()) == []\n",
    "import os\ndef f():\n    assert list(os.environ.items()) == []\n",
    "from serve.tests.api_harness import Environment\ndef f():\n    e = Environment()\n    assert 'A' in dict(e.items())\n",
]


@pytest.mark.parametrize("source", ENV_VALUES)
def test_an_assert_on_the_items_or_values_of_an_environment_is_flagged(source):
    assert leaks(source, "x.py")
