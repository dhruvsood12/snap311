"""Make `eval` and `serve` importable from the repo root when pytest runs from anywhere, and register the test
guard (serve/tests/netguard.py), so eval/tests never reach the network or start a process, wherever pytest starts.

Every eval test also gets sf_isolated (serve/tests/sf_isolation.py) from here, as every serve test does from
serve/tests/conftest.py, so an SF thread a test starts ends before its stubs are undone, whether or not the test
file imports it. eval/tests/test_sf_isolation.py does not import it, so it fails if this registration goes."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from serve.tests.netguard import allow_subprocess, no_network
from serve.tests.sf_isolation import sf_isolated
