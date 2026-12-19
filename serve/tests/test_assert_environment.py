"""A failed assert that compares an api_harness.Environment shows the variables' names only, never a value, on
either side of the comparison and whatever the other side is. serve/tests/conftest.py's pytest_assertrepr_compare
does it; each case runs a child pytest under the list-form allowlist and checks the report for a marker value."""
import os
import shutil
import sys
import subprocess
from pathlib import Path

import pytest

from serve.tests.api_harness import Environment

ROOT = Path(__file__).resolve().parents[2]
CONFTEST = Path(__file__).with_name("conftest.py")
MARK = "zz-secret-marker-value"

BODIES = {
    "env-left": "assert Environment({'A': MARK}) == {'A': 'x'}",
    "env-right": "assert {'A': 'x'} == Environment({'A': MARK})",
    "both": "assert Environment({'A': MARK}) == Environment({'A': 'y'})",
    "not-equal": "assert Environment({'A': MARK}) != Environment({'A': MARK})",
    "in": "assert 'B' in Environment({'A': MARK})",
    "plain-other-side": "assert Environment({'A': MARK}) == {'A': MARK + '2', 'B': MARK}",
}


@pytest.mark.parametrize("case", sorted(BODIES))
def test_a_failed_comparison_with_an_environment_shows_names_only(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    shutil.copy(CONFTEST, tmp_path / "conftest.py")
    (tmp_path / "test_x.py").write_text(
        f"from serve.tests.api_harness import Environment\nMARK = {MARK!r}\n\ndef test_x():\n    {BODIES[case]}\n")
    env = Environment({**os.environ, "PYTHONPATH": str(ROOT), "PYTHONDONTWRITEBYTECODE": "1"})
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "test_x.py"], cwd=tmp_path,
                       env=env, capture_output=True, text=True, timeout=120)
    out = r.stdout + r.stderr
    assert r.returncode == 1 and "1 failed" in out, "the child did not fail as built"
    assert MARK not in out and MARK[:8] + "2" not in out
    assert "values hidden" in out
