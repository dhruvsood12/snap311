"""Only the repo-root conftest.py sits above this file, so these tests pass only if it registers the guard in
serve/tests/netguard.py. serve/tests/test_network_guard.py runs this file in a child pytest from the repo root,
so the serve suite in CI exercises it too."""
import socket
import subprocess
import sys

import pytest


def test_the_guard_is_armed(no_network):
    start = len(no_network)
    with pytest.raises(OSError, match="never reach the network"):
        socket.getaddrinfo("192.0.2.1", 443)
    assert no_network[start:] == [("socket.getaddrinfo", ("192.0.2.1", 443))]
    del no_network[start:]


def test_only_the_listed_executables_start(allow_subprocess, no_network):
    allow_subprocess([sys.executable])
    assert subprocess.run([sys.executable, "-c", "pass"]).returncode == 0
    start = len(no_network)
    with pytest.raises(OSError, match="start a process"):
        subprocess.run(["/bin/sh", "-c", "true"])
    assert [e for e, _ in no_network[start:]] == ["subprocess.Popen"]
    del no_network[start:]
