"""netguard's run-time check: a process the allowlist lets start is still refused when its command line starts the
API (netguard.API_START) and its environment fails api_harness.assert_loopback. Each test here starts the API on
purpose without the harness's environment, so test_api_scan.py lists them in DELIBERATE."""
import shutil
import subprocess
import sys

import pytest

from serve.tests import api_harness
from serve.tests.netguard import NetworkBlocked
from serve.tests.test_api_harness import REAL

TRUE = shutil.which("true") or "/usr/bin/true"
GLUED = [["-muvicorn", "--app-dir", "serve", "app:app"], ["-mserve.citydata", "--warm"],
         ["-m", "x", "--app-dir=serve", "app:app"], ["-m", "serve.citydata", "--warm"]]


@pytest.mark.parametrize("tail", GLUED, ids=["-muvicorn", "-mserve", "--app-dir=serve", "-m serve"])
def test_the_guard_refuses_each_spelling_of_an_api_start_without_a_loopback_env(tail, allow_subprocess, no_network):
    """The executable is true, which ignores its arguments, so a guard that failed to refuse would start nothing
    that reaches a host: the check reads the command line, whatever the executable."""
    allow_subprocess(["true"])
    start = len(no_network)
    with pytest.raises(NetworkBlocked):
        subprocess.Popen([TRUE, *tail], env=api_harness.Environment({**api_harness.FIXED, **REAL}))
    assert [event for event, _ in no_network[start:]] == ["subprocess.Popen"]
    del no_network[start:]


@pytest.mark.parametrize("env", ["real", "none"])
def test_the_guard_refuses_a_process_that_starts_the_api_without_a_loopback_env(env, allow_subprocess, no_network):
    allow_subprocess([sys.executable])
    argv = api_harness.api_process(8765, "/nonexistent/snap311-none")["args"]
    start = len(no_network)
    with pytest.raises(NetworkBlocked):
        if env == "real":
            subprocess.Popen(argv, env=api_harness.Environment({**api_harness.FIXED, **REAL}))
        else:
            subprocess.Popen(argv)
    assert [event for event, _ in no_network[start:]] == ["subprocess.Popen"]
    del no_network[start:]
