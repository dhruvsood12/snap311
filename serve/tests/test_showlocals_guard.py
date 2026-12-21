"""pytest's showlocals option is refused however it is turned on. The hooks live in serve/tests/netguard.py
(pytest_configure, pytest_runtest_setup, pytest_runtest_makereport, pytest_make_collect_report) and the
conftest.py of the repo root, serve/tests and eval/tests import them, so the guard is on wherever pytest starts:
- at start (pytest_configure): -l, -vl, --showlocals, an ini or toml file, PYTEST_ADDOPTS;
- after start (the other hooks): a root conftest or a plugin that sets config.option.showlocals later, in its own
  pytest_configure, whichever order it runs in, or in pytest_sessionstart. Every test then fails with the guard's
  message and no frame's locals are printed.
Each case runs a child pytest in a scratch directory under the list-form allowlist, with its environment taken from
this process minus PYTEST_ADDOPTS and PYTEST_PLUGINS (a case sets what it needs), with the cache provider off, and
checks the return code and the guard's message, not pytest's summary text."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

from serve.tests.api_harness import child_env as api_harness_child_env

ROOT = Path(__file__).resolve().parents[2]
MESSAGE = "showlocals is on"
LOCAL = "local-value-that-must-not-print"
HOOKS = ("from serve.tests.netguard import (pytest_configure, pytest_make_collect_report, pytest_runtest_makereport,\n"
         "                                  pytest_runtest_setup)\n")
FAILING = f"def test_x():\n    local = {LOCAL!r}\n    assert local == 'other'\n"
LATE = {
    "configure-trylast": "import pytest\n@pytest.hookimpl(trylast=True)\ndef pytest_configure(config):\n"
                         "    config.option.showlocals = True\n",
    "sessionstart": "def pytest_sessionstart(session):\n    session.config.option.showlocals = True\n",
    "collection": "def pytest_collection_modifyitems(config, items):\n    config.option.showlocals = True\n",
    "runtest-setup": "import pytest\n@pytest.hookimpl(trylast=True)\ndef pytest_runtest_setup(item):\n"
                     "    item.config.option.showlocals = True\n",
}
AT_START = {
    "flag-l": (["-l"], {}, {}),
    "flag-vl": (["-vl"], {}, {}),
    "flag-long": (["--showlocals"], {}, {}),
    "ini": ([], {"pytest.ini": "[pytest]\naddopts = -l\n"}, {}),
    "toml": ([], {"pytest.toml": "[pytest]\naddopts = ['-l']\n"}, {}),
    "dot-toml": ([], {".pytest.toml": "[pytest]\naddopts = ['--showlocals']\n"}, {}),
    "tox": ([], {"tox.ini": "[pytest]\naddopts = -vl\n"}, {}),
    "addopts-env": ([], {}, {"PYTEST_ADDOPTS": "-l"}),
    "addopts-env-long": ([], {}, {"PYTEST_ADDOPTS": "--showlocals"}),
}


def child_env(extra):
    return api_harness_child_env(**{"PYTHONPATH": str(ROOT), **extra})


CHILD_FAILED = "the child pytest did not end as expected; its output is withheld, since it could carry what the guard hides"


def check(ok: bool, message: str) -> None:
    """Asserts a boolean the caller computed from the child's output, so a failure shows the message and never the
    output: pytest prints the operands of an assert on the output itself."""
    assert ok, message


def pytest_child(cwd, args, extra=None):
    r = subprocess.run([sys.executable, "-m", "pytest", "-p", "no:cacheprovider", *args], cwd=cwd,
                       env=child_env(extra or {}), capture_output=True, text=True, timeout=120)
    return r.returncode, r.stdout + r.stderr


def scratch(tmp_path, conftest, files=None, test=FAILING):
    (tmp_path / "conftest.py").write_text(conftest)
    (tmp_path / "test_x.py").write_text(test)
    for name, text in (files or {}).items():
        (tmp_path / name).write_text(text)


@pytest.mark.parametrize("case", sorted(AT_START))
def test_a_run_with_showlocals_on_at_start_is_refused(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    args, files, extra = AT_START[case]
    scratch(tmp_path, HOOKS, files, "def test_x():\n    pass\n")
    code, out = pytest_child(tmp_path, [*args, "test_x.py"], extra)
    check(code != 0 and MESSAGE in out and LOCAL not in out, CHILD_FAILED)


@pytest.mark.parametrize("case", sorted(LATE))
def test_a_conftest_that_turns_showlocals_on_later_is_caught(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS + LATE[case])
    code, out = pytest_child(tmp_path, ["test_x.py"])
    check(code != 0 and MESSAGE in out and LOCAL not in out, CHILD_FAILED)


@pytest.mark.parametrize("case", sorted(LATE))
def test_without_the_guard_a_late_enable_prints_the_locals(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, LATE[case])
    code, out = pytest_child(tmp_path, ["test_x.py"])
    check(code != 0 and LOCAL in out, "the scratch test no longer shows locals when showlocals is on")


def test_a_run_without_showlocals_passes(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS, {"pytest.ini": "[pytest]\naddopts = --tb=short\n"}, "def test_x():\n    pass\n")
    code, out = pytest_child(tmp_path, ["test_x.py"])
    check(code == 0 and MESSAGE not in out, CHILD_FAILED)


@pytest.mark.parametrize("tests", ["tests/test_root_guard.py", "serve/tests/test_rate_limit.py",
                                   "eval/tests/test_network_guard.py"])
def test_the_real_conftests_refuse_showlocals_wherever_pytest_starts(tests, allow_subprocess):
    allow_subprocess([sys.executable])
    top, _, rest = tests.partition("/")
    starts = [(ROOT, tests)] + ([] if top == "tests" else [(ROOT / top, rest)])
    for start, path in starts:
        code, out = pytest_child(start, ["-l", path])
        check(code != 0 and MESSAGE in out, f"{start}: {CHILD_FAILED}")


@pytest.mark.parametrize("tests", ["tests/test_root_guard.py", "eval/tests/test_network_guard.py",
                                   "serve/tests/test_rate_limit.py"])
def test_a_plugin_that_turns_showlocals_on_late_is_caught_in_the_real_suites(tests, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    (tmp_path / "late_plugin.py").write_text("import pytest\n@pytest.hookimpl(trylast=True)\n"
                                             "def pytest_configure(config):\n    config.option.showlocals = True\n")
    code, out = pytest_child(ROOT, ["-p", "late_plugin", tests], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    check(code != 0 and MESSAGE in out, CHILD_FAILED)


GLOBAL = "global-value-that-must-not-print"
BYPASSES = {
    "inner-wrapper-on-then-off": "import pytest\n@pytest.hookimpl(hookwrapper=True)\n"
                                 "def pytest_runtest_makereport(item, call):\n    if call.when == 'call':\n"
                                 "        item.config.option.showlocals = True\n    yield\n"
                                 "    item.config.option.showlocals = False\n",
    "plain-makereport": "def pytest_runtest_makereport(item, call):\n    if call.when == 'call':\n"
                        "        item.config.option.showlocals = True\n",
    "inner-wrapper": "import pytest\n@pytest.hookimpl(hookwrapper=True)\ndef pytest_runtest_makereport(item, call):\n"
                     "    if call.when == 'call':\n        item.config.option.showlocals = True\n    yield\n",
    "inner-wrapper-trylast": "import pytest\n@pytest.hookimpl(hookwrapper=True, trylast=True)\n"
                             "def pytest_runtest_makereport(item, call):\n    if call.when == 'call':\n"
                             "        item.config.option.showlocals = True\n    yield\n",
}


@pytest.mark.parametrize("case", sorted(BYPASSES))
def test_a_hook_that_turns_showlocals_on_while_a_report_is_built_prints_no_locals(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS)
    (tmp_path / "bypass.py").write_text(BYPASSES[case])
    code, out = pytest_child(tmp_path, ["-p", "bypass", "test_x.py"], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    check(code != 0 and MESSAGE in out and LOCAL not in out, CHILD_FAILED)


def test_the_bypass_plugins_print_locals_without_the_guard(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    for case in ("plain-makereport", "inner-wrapper"):
        scratch(tmp_path, "")
        (tmp_path / "bypass.py").write_text(BYPASSES[case])
        code, out = pytest_child(tmp_path, ["-p", "bypass", "test_x.py"],
                                 {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
        check(code != 0 and LOCAL in out, f"{case}: {CHILD_FAILED}")


COLLECT_FAILING = f"GLOBAL = {GLOBAL!r}\nraise RuntimeError('boom')\n\n\ndef test_x():\n    pass\n"
COLLECTSTART = "def pytest_collectstart(collector):\n    collector.config.option.showlocals = True\n"


def test_a_collection_error_after_a_late_enable_prints_no_globals(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS, test=COLLECT_FAILING)
    (tmp_path / "bypass.py").write_text(COLLECTSTART)
    code, out = pytest_child(tmp_path, ["-p", "bypass", "test_x.py"], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    check(code != 0 and MESSAGE in out and GLOBAL not in out, CHILD_FAILED)


def test_without_the_guard_that_collection_error_prints_the_globals(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, "", test=COLLECT_FAILING)
    (tmp_path / "bypass.py").write_text(COLLECTSTART)
    code, out = pytest_child(tmp_path, ["-p", "bypass", "test_x.py"], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    check(code != 0 and GLOBAL in out, "the scratch collection error no longer shows globals when showlocals is on")


@pytest.mark.parametrize("case", ["flag-l", "flag-long", "ini", "addopts-env"])
def test_the_start_check_refuses_the_run_as_a_usage_error_before_collection(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    args, files, extra = AT_START[case]
    marker = tmp_path / "imported"
    scratch(tmp_path, HOOKS, files, f"open({str(marker)!r}, 'w').close()\n\n\ndef test_x():\n    pass\n")
    code, out = pytest_child(tmp_path, [*args, "test_x.py"], extra)
    check(code == 4 and MESSAGE in out and not marker.exists(), "the start check did not refuse the run")


def test_without_the_start_check_the_later_hooks_stop_the_run_with_another_exit_code(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, "from serve.tests.netguard import pytest_runtest_setup, pytest_runtest_makereport, "
                      "pytest_make_collect_report\n", {}, "def test_x():\n    pass\n")
    code, out = pytest_child(tmp_path, ["-l", "test_x.py"])
    check(code not in (0, 4) and MESSAGE in out, CHILD_FAILED)


COLLECT_ON_THEN_OFF = ("import pytest\n@pytest.hookimpl(hookwrapper=True)\ndef pytest_make_collect_report(collector):\n"
                       "    collector.config.option.showlocals = True\n    yield\n"
                       "    collector.config.option.showlocals = False\n")


def test_a_wrapper_that_turns_showlocals_on_only_around_the_collect_report_prints_no_globals(allow_subprocess,
                                                                                             tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS, test=COLLECT_FAILING)
    (tmp_path / "bypass.py").write_text(COLLECT_ON_THEN_OFF)
    code, out = pytest_child(tmp_path, ["-p", "bypass", "test_x.py"], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    check(code != 0 and MESSAGE in out and GLOBAL not in out, CHILD_FAILED)


def test_without_the_guard_that_wrapper_prints_the_globals(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, "", test=COLLECT_FAILING)
    (tmp_path / "bypass.py").write_text(COLLECT_ON_THEN_OFF)
    code, out = pytest_child(tmp_path, ["-p", "bypass", "test_x.py"], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    check(code != 0 and GLOBAL in out, CHILD_FAILED)


def test_a_failed_check_shows_the_fixed_message_and_none_of_the_child_output():
    out = f"{MESSAGE} {LOCAL}"
    with pytest.raises(AssertionError) as failed:
        check(1 == 1 and MESSAGE in out and LOCAL not in out, CHILD_FAILED)
    assert CHILD_FAILED in str(failed.value) and LOCAL not in str(failed.value)


def test_an_assert_on_the_output_itself_would_print_it():
    out = f"{MESSAGE} {LOCAL}"
    with pytest.raises(AssertionError) as failed:
        assert 1 == 1 and MESSAGE in out and LOCAL not in out, CHILD_FAILED
    assert LOCAL in str(failed.value)


OWN = {"test_a_failed_check_shows_the_fixed_message_and_none_of_the_child_output",
       "test_an_assert_on_the_output_itself_would_print_it"}


def child_output_asserts(source, path, functions=None):
    """Asserts that name a child's output: a variable bound from a .stdout or .stderr attribute, from the text half
    of a pytest_child or run_child result, or called out, or a .stdout or .stderr attribute itself."""
    import ast

    tree = ast.parse(source)
    if functions is not None:
        tree = ast.Module([f for f in ast.walk(tree) if isinstance(f, ast.FunctionDef) and f.name in functions], [])
    named = {"out"}
    for n in ast.walk(tree):
        if isinstance(n, ast.Assign):
            reads = any(isinstance(x, ast.Attribute) and x.attr in ("stdout", "stderr") for x in ast.walk(n.value))
            call = n.value if isinstance(n.value, ast.Call) else None
            func = getattr(call, "attr", None) or getattr(getattr(call, "func", None), "attr", None) \
                or getattr(getattr(call, "func", None), "id", None)
            for t in n.targets:
                if isinstance(t, ast.Name) and reads:
                    named.add(t.id)
                if isinstance(t, ast.Tuple) and func in ("pytest_child", "run_child") and len(t.elts) == 2 \
                        and isinstance(t.elts[1], ast.Name):
                    named.add(t.elts[1].id)
    skipped = {id(x) for f in ast.walk(tree) if isinstance(f, ast.FunctionDef) and f.name in OWN for x in ast.walk(f)}
    return [f"{path}:{a.lineno}" for a in ast.walk(tree) if isinstance(a, ast.Assert) and id(a) not in skipped
            and any((isinstance(n, ast.Name) and n.id in named)
                    or (isinstance(n, ast.Attribute) and n.attr in ("stdout", "stderr")) for n in ast.walk(a))]


@pytest.mark.parametrize("body", [
    "assert 'x' in out", "assert r.stdout == ''", "assert 'x' in r.stderr, 'm'",
    "text = r.stdout + r.stderr\n    assert 'x' in text", "code, got = pytest_child(1, 2)\n    assert 'x' in got, 'm'",
    "assert code == 0, out", "assert 'x' in (r.stdout + r.stderr)[-3000:]"])
def test_the_output_scan_flags_each_way_to_assert_on_a_childs_output(body):
    assert child_output_asserts(f"def f(r, out, code):\n    {body}\n", "x.py")


def test_the_output_scan_passes_a_boolean_and_a_return_code():
    source = "def f(r, out):\n    ok = 'x' in out\n    assert ok, 'fixed'\n    assert r.returncode == 0\n"
    assert child_output_asserts(source, "x.py") == []


def test_no_assert_in_the_child_pytest_tests_mentions_the_child_output():
    shown = []
    for name, functions in (("test_showlocals_guard.py", None), ("test_assert_environment.py", None),
                            ("test_network_guard.py", {"test_the_old_form_is_a_hard_error"})):
        shown += child_output_asserts(Path(__file__).with_name(name).read_text(encoding="utf-8"), name, functions)
    assert shown == []
