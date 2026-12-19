"""A failed assert that compares an api_harness.Environment, or an instance of a subclass of it, shows the variables'
names only, never a value, on either side of the comparison and whatever the other side is.
serve/tests/conftest.py's pytest_assertrepr_compare does it. Each case runs a child pytest (see
test_showlocals_guard.py: no PYTEST_ADDOPTS or PYTEST_PLUGINS, cache provider off, assertion rewriting pinned on)
and checks the return code and that a marker value never reaches the report."""
import shutil
import sys
from pathlib import Path

import pytest

from serve.tests.test_showlocals_guard import pytest_child

CONFTEST = Path(__file__).with_name("conftest.py")
MARK = "zz-secret-marker-value"

BODIES = {
    "env-left": "assert Environment({'A': MARK}) == {'A': 'x'}",
    "env-right": "assert {'A': 'x'} == Environment({'A': MARK})",
    "both": "assert Environment({'A': MARK}) == Environment({'A': 'y'})",
    "not-equal": "assert Environment({'A': MARK}) != Environment({'A': MARK})",
    "in": "assert 'B' in Environment({'A': MARK})",
    "plain-other-side": "assert Environment({'A': MARK}) == {'A': MARK + '2', 'B': MARK}",
    "subclass-left": "assert Sub({'A': MARK}) == {'A': 'x'}",
    "subclass-right": "assert {'A': 'x'} == Sub({'A': MARK})",
    "subclass-in": "assert 'B' in Sub({'A': MARK})",
}


@pytest.mark.parametrize("case", sorted(BODIES))
def test_a_failed_comparison_with_an_environment_shows_names_only(case, allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    shutil.copy(CONFTEST, tmp_path / "conftest.py")
    (tmp_path / "test_x.py").write_text(
        "from serve.tests.api_harness import Environment\n\n\nclass Sub(Environment):\n    pass\n\n\n"
        f"MARK = {MARK!r}\n\n\ndef test_x():\n    {BODIES[case]}\n")
    code, out = pytest_child(tmp_path, ["--assert=rewrite", "test_x.py"])
    assert code == 1, "the child did not fail as built"
    assert "values hidden" in out
    assert MARK not in out
