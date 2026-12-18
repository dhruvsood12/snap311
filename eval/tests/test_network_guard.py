"""eval/tests run under the same audit-hook guard as serve/tests (serve/tests/netguard.py, registered by
eval/tests/conftest.py): a real connect, a name lookup or a subprocess is refused before it leaves the machine,
and the attempt is recorded."""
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


def test_a_real_connect_is_refused(no_network):
    start = len(no_network)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        with pytest.raises(OSError, match="never reach the network"):
            s.connect(("192.0.2.1", 443))
    assert no_network[start:] == [("socket.connect", ("192.0.2.1", 443))]
    del no_network[start:]


def test_a_name_lookup_is_refused(no_network):
    start = len(no_network)
    with pytest.raises(OSError, match="never reach the network"):
        socket.getaddrinfo("api.anthropic.com", 443)
    assert no_network[start:] == [("socket.getaddrinfo", ("api.anthropic.com", 443))]
    del no_network[start:]


def test_a_subprocess_is_refused(no_network):
    start = len(no_network)
    with pytest.raises(OSError, match="start a process"):
        subprocess.run([sys.executable, "-c", "pass"])
    assert [e for e, _ in no_network[start:]] == ["subprocess.Popen"]
    del no_network[start:]
