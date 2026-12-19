"""serve/tests/conftest.py fails a run in which pytest's showlocals option is on, however it was turned on: -l,
--showlocals, -vl, addopts in an ini or toml file (at any level) or PYTEST_ADDOPTS. Each case runs a child pytest in
a scratch directory under the list-form allowlist, with a copy of the guard's conftest, and checks the run is
refused before any test runs. The child's output never holds a local: the test it would run fails nothing."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from serve.tests.api_harness import Environment

ROOT = Path(__file__).resolve().parents[2]
CONFTEST = Path(__file__).with_name("conftest.py")

CASES = {
    "flag-l": (["-l"], {}, {}),
    "flag-vl": (["-vl"], {}, {}),
    "flag-long": (["--showlocals"], {}, {}),
    "ini": ([], {"pytest.ini": "[pytest]\naddopts = -l\n"}, {}),
    "ini-showlocals": ([], {"pytest.ini": "[pytest]\naddopts = --showlocals\n"}, {}),
    "toml": ([], {"pytest.toml": "[pytest]\naddopts = ['-l']\n"}, {}),
    "dot-toml": ([], {".pytest.toml": "[pytest]\naddopts = ['--showlocals']\n"}, {}),
    "tox": ([], {"tox.ini": "[pytest]\naddopts = -vl\n"}, {}),
    "addopts-env": ([], {}, {"PYTEST_ADDOPTS": "-l"}),
    "addopts-env-long": ([], {}, {"PYTEST_ADDOPTS": "--showlocals"}),
}


def run_child(tmp_path, args, files, extra):
    shutil.copy(CONFTEST, tmp_path / "conftest.py")
    (tmp_path / "test_x.py").write_text("def test_x():\n    pass\n")
    for name, text in files.items():
        (tmp_path / name).write_text(text)
    env = Environment({**os.environ, "PYTHONPATH": str(ROOT), "PYTHONDONTWRITEBYTECODE": "1", **extra})
    return subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", *args, "test_x.py"],
                          cwd=tmp_path, env=env, capture_output=True, text=True, timeout=120)


@pytest.mark.parametrize("case", sorted(CASES))
def test_a_run_with_showlocals_on_is_refused(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    args, files, extra = CASES[case]
    r = run_child(tmp_path, args, files, extra)
    out = r.stdout + r.stderr
    assert r.returncode != 0 and "showlocals is on" in out and "1 passed" not in out, out


def test_a_run_without_showlocals_passes(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    r = run_child(tmp_path, [], {"pytest.ini": "[pytest]\naddopts = --tb=short\n"}, {})
    assert r.returncode == 0 and "1 passed" in r.stdout, r.stdout + r.stderr
