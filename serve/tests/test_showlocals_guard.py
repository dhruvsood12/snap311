"""pytest's showlocals option is refused however it is turned on. The hooks live in serve/tests/netguard.py
(pytest_configure, pytest_runtest_setup, pytest_runtest_makereport) and the conftest.py of the repo root, serve/tests
and eval/tests import them, so the guard is on wherever pytest starts:
- at start (pytest_configure): -l, -vl, --showlocals, an ini or toml file, PYTEST_ADDOPTS;
- after start (the other two): a root conftest or a plugin that sets config.option.showlocals later, in its own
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

from serve.tests.api_harness import Environment

ROOT = Path(__file__).resolve().parents[2]
MESSAGE = "showlocals is on"
LOCAL = "local-value-that-must-not-print"
HOOKS = "from serve.tests.netguard import pytest_configure, pytest_runtest_makereport, pytest_runtest_setup\n"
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
    env = Environment(os.environ)
    for name in ("PYTEST_ADDOPTS", "PYTEST_PLUGINS"):
        env.pop(name, None)
    env.update({"PYTHONPATH": str(ROOT), "PYTHONDONTWRITEBYTECODE": "1", **extra})
    return env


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
    assert code != 0 and MESSAGE in out and LOCAL not in out


@pytest.mark.parametrize("case", sorted(LATE))
def test_a_conftest_that_turns_showlocals_on_later_is_caught(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS + LATE[case])
    code, out = pytest_child(tmp_path, ["test_x.py"])
    assert code != 0 and MESSAGE in out and LOCAL not in out


@pytest.mark.parametrize("case", sorted(LATE))
def test_without_the_guard_a_late_enable_prints_the_locals(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, LATE[case])
    code, out = pytest_child(tmp_path, ["test_x.py"])
    assert code != 0 and LOCAL in out, "the scratch test no longer shows locals when showlocals is on"


def test_a_run_without_showlocals_passes(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    scratch(tmp_path, HOOKS, {"pytest.ini": "[pytest]\naddopts = --tb=short\n"}, "def test_x():\n    pass\n")
    code, out = pytest_child(tmp_path, ["test_x.py"])
    assert code == 0 and MESSAGE not in out


@pytest.mark.parametrize("tests", ["tests/test_root_guard.py", "serve/tests/test_rate_limit.py",
                                   "eval/tests/test_network_guard.py"])
def test_the_real_conftests_refuse_showlocals_wherever_pytest_starts(tests, allow_subprocess):
    allow_subprocess([sys.executable])
    top, _, rest = tests.partition("/")
    starts = [(ROOT, tests)] + ([] if top == "tests" else [(ROOT / top, rest)])
    for start, path in starts:
        code, out = pytest_child(start, ["-l", path])
        assert code != 0 and MESSAGE in out, start


@pytest.mark.parametrize("tests", ["tests/test_root_guard.py", "eval/tests/test_network_guard.py",
                                   "serve/tests/test_rate_limit.py"])
def test_a_plugin_that_turns_showlocals_on_late_is_caught_in_the_real_suites(tests, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    (tmp_path / "late_plugin.py").write_text("import pytest\n@pytest.hookimpl(trylast=True)\n"
                                             "def pytest_configure(config):\n    config.option.showlocals = True\n")
    code, out = pytest_child(ROOT, ["-p", "late_plugin", tests], {"PYTHONPATH": f"{ROOT}{os.pathsep}{tmp_path}"})
    assert code != 0 and MESSAGE in out
