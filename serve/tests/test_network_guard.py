"""The socket guard in serve/tests/conftest.py: outbound connections are refused and recorded, loopback is not,
and LA is offline unless a test fakes it."""
import socket

import pytest

from serve.cities import la


def _forget(no_network, start):
    del no_network[start:]


@pytest.mark.parametrize("address", [("192.0.2.1", 443), ("data.lacity.org", 443), ("2001:db8::1", 443)])
def test_create_connection_is_refused_before_any_lookup(no_network, address):
    start = len(no_network)
    with pytest.raises(OSError, match="never reach the network"):
        socket.create_connection(address, timeout=0.5)
    assert no_network[start:] == [("create_connection", address)]
    _forget(no_network, start)


@pytest.mark.parametrize("method", ["connect", "connect_ex"])
def test_raw_socket_connect_is_refused(no_network, method):
    start = len(no_network)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        with pytest.raises(OSError, match="never reach the network"):
            getattr(s, method)(("198.51.100.7", 80))
    assert no_network[start:] == [(method, ("198.51.100.7", 80))]
    _forget(no_network, start)


def test_loopback_is_allowed():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as server:
        server.bind(("127.0.0.1", 0))
        server.listen(1)
        with socket.create_connection(server.getsockname(), timeout=2) as client:
            peer, _ = server.accept()
            peer.close()
            assert client.getpeername() == server.getsockname()


def test_la_is_offline_unless_a_test_fakes_it(tmp_path):
    with pytest.raises(OSError, match="stubbed in tests"):
        la._soql("2cy6-i7zn", {"$limit": 1}, 1)
    assert la.CACHE_PATH == tmp_path / "la_fix_times.json"
    ran = []
    la._spawn(lambda: ran.append(1))
    assert ran == []
