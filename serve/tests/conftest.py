"""serve.app reads SNAP311_ENV (default: the repo's .env) when it is imported. Point it at a file that does
not exist, and drop any Anthropic key from the shell, before any test imports serve.app, so the API under
test never loads a developer's secrets or spends their credit.

No test reaches the network. A socket guard refuses every connection that is not to loopback or a local
socket, and fails the test that tried. City adapters are offline by default: a test that wants a fake city API
monkeypatches the adapter's own network function itself. The session-scoped stubs stay in place underneath
the per-test ones, so a background thread that outlives its test still finds them.

Tests call /classify, /context and /jurisdiction far more often a minute than a phone does, so the per-client rate
limit is lifted for every test; serve/tests/test_rate_limit.py sets the limits it tests."""
import ipaddress
import os
import socket
import sys

import pytest

os.environ["SNAP311_ENV"] = "/nonexistent/snap311-tests-never-read-a-real.env"
os.environ.pop("ANTHROPIC_API_KEY", None)

BLOCKED: list[tuple[str, object]] = []


class NetworkBlocked(OSError):
    pass


def _is_local(address) -> bool:
    if not isinstance(address, tuple):
        return True
    host = address[0]
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(str(host).split("%")[0]).is_loopback
    except ValueError:
        return False


def _refuse(how: str, address):
    BLOCKED.append((how, address))
    raise NetworkBlocked(f"tests never reach the network: {how} to {address!r}")


def _guard_method(how: str, original):
    def guarded(self, address, *args, **kwargs):
        if not _is_local(address):
            _refuse(how, address)
        return original(self, address, *args, **kwargs)
    return guarded


def _guard_function(how: str, original):
    def guarded(address, *args, **kwargs):
        if not _is_local(address):
            _refuse(how, address)
        return original(address, *args, **kwargs)
    return guarded


@pytest.fixture(scope="session", autouse=True)
def _socket_guard():
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(socket.socket, "connect", _guard_method("connect", socket.socket.connect))
        mp.setattr(socket.socket, "connect_ex", _guard_method("connect_ex", socket.socket.connect_ex))
        mp.setattr(socket, "create_connection", _guard_function("create_connection", socket.create_connection))
        yield


@pytest.fixture(autouse=True)
def no_network(_socket_guard):
    """Fails the test if anything tried to connect out while it ran. Yields the list of refused attempts."""
    start = len(BLOCKED)
    yield BLOCKED
    tried = BLOCKED[start:]
    del BLOCKED[start:]
    if tried:
        pytest.fail(f"the test tried to reach the network {len(tried)} time(s): {tried[:3]}")


def _offline_city_api(*args, **kwargs):
    raise NetworkBlocked("city API calls are stubbed in tests; monkeypatch the adapter's own to fake one")


def _stub_la(mp: pytest.MonkeyPatch, cache_path) -> None:
    from serve.cities import la

    mp.setattr(la, "_soql", _offline_city_api)
    mp.setattr(la, "_spawn", lambda fn: None)
    mp.setattr(la, "CACHE_PATH", cache_path)
    mp.setattr(la, "_inflight", set())


@pytest.fixture(scope="session", autouse=True)
def _la_offline_session(tmp_path_factory):
    with pytest.MonkeyPatch.context() as mp:
        _stub_la(mp, tmp_path_factory.mktemp("la-session") / "la_fix_times.json")
        yield


@pytest.fixture(autouse=True)
def la_offline(_la_offline_session, monkeypatch, tmp_path):
    _stub_la(monkeypatch, tmp_path / "la_fix_times.json")


@pytest.fixture(autouse=True)
def api_rate_limits_lifted(monkeypatch):
    for name in ("RATE_LIMIT_CLASSIFY", "RATE_LIMIT_CONTEXT", "RATE_LIMIT_JURISDICTION"):
        monkeypatch.setenv(name, "1000000")
    app = sys.modules.get("serve.app")
    if app is not None:
        app._rate_buckets.clear()
        app._rate_swept_at = app._report_swept_at = float("-inf")
