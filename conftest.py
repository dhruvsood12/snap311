"""Registers the test guard in serve/tests/netguard.py for a pytest run started at the repo root. serve/tests and
eval/tests register it in their own conftest.py as well, so it is also on when pytest starts inside serve/ or
eval/. tests/test_root_guard.py has only this file above it, so it fails if this registration goes. This file
imports nothing else. The hooks imported with it refuse a run in which pytest prints locals.
The serve/tests suite runs the root and eval/tests from here to show it."""
from serve.tests.netguard import (allow_subprocess, no_network, pytest_configure, pytest_make_collect_report,
                                  pytest_runtest_makereport, pytest_runtest_setup)
