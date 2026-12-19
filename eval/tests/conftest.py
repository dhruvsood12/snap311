"""Make `eval` and `serve` importable from the repo root when pytest runs from anywhere, and register the test
guard (serve/tests/netguard.py), so eval/tests never reach the network or start a process, wherever pytest starts.

Every eval test also gets sf_isolated (serve/tests/sf_isolation.py) from here, as every serve test does from
serve/tests/conftest.py, so an SF thread a test starts ends before its stubs are undone, whether or not the test
file imports it. eval/tests/test_sf_isolation.py does not import it, so it fails if this registration goes.
The host overrides (ANTHROPIC_BASE_URL and serve/overrides.py's SNAP311_*_URL settings) are dropped from the shell's
environment, as serve/tests/conftest.py drops them, so every test starts from the real hosts."""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from serve.tests.netguard import (allow_subprocess, no_network, pytest_configure, pytest_make_collect_report,
                                  pytest_runtest_makereport, pytest_runtest_setup)
from serve.tests.sf_isolation import sf_isolated

for _name in ("ANTHROPIC_BASE_URL", "SNAP311_SF_API_URL", "SNAP311_LA_API_URL", "SNAP311_SD_FILE_URL"):
    os.environ.pop(_name, None)


import pytest


@pytest.fixture(scope="session", autouse=True)
def _citydata_cache_session(tmp_path_factory):
    """serve.citydata caches fix times under serve/cache/ in the checkout. A background thread that outlives its
    test would write there once the per-test patch is undone, so this one stays underneath for the session."""
    from serve import citydata

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(citydata, "CACHE_PATH", tmp_path_factory.mktemp("citydata-session") / "fix_times.json")
        yield
