"""Make `eval` and `serve` importable from the repo root when pytest runs from anywhere, and register the test
guard (serve/tests/netguard.py), so eval/tests never reach the network or start a process, wherever pytest starts."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from serve.tests.netguard import allow_subprocess, no_network
