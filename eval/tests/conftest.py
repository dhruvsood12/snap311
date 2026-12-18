"""Make `eval` and `serve` importable from the repo root when pytest runs from anywhere, and register the test
guard (serve/tests/netguard.py), so eval/tests never reach the network or start a process, wherever pytest starts."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from serve.tests.netguard import allow_subprocess, no_network


import pytest


@pytest.fixture(scope="session", autouse=True)
def _citydata_cache_session(tmp_path_factory):
    """serve.citydata caches fix times under serve/cache/ in the checkout. A background thread that outlives its
    test would write there once the per-test patch is undone, so this one stays underneath for the session."""
    from serve import citydata

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(citydata, "CACHE_PATH", tmp_path_factory.mktemp("citydata-session") / "fix_times.json")
        yield
