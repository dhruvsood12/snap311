"""One network and process guard for every pytest run in this repo (serve/tests and eval/tests), installed when
pytest loads this file and on until the run ends.

An audit hook (sys.addaudithook) sees these events in every thread, whether they come through socket, _socket,
urllib, http.client or a C extension that audits them, and refuses each one that would leave this machine:
- socket.connect (connect and connect_ex), socket.sendto, socket.sendmsg: refused unless the address is
  loopback or a local socket.
- socket.getaddrinfo, socket.gethostbyname (also raised by gethostbyname_ex), socket.gethostbyaddr,
  socket.getnameinfo: refused unless the name or address is loopback, so no DNS query is sent.
- subprocess.Popen, os.system, os.posix_spawn, os.exec, os.spawn: refused, because a child process is outside
  the hook, unless the test asks for the allow_subprocess fixture.
A refusal raises NetworkBlocked in the caller and is recorded in BLOCKED, and no_network fails the test that was
running. Audit hooks cannot be removed, so the hook is added once, here.
"""
import ipaddress
import sys
import threading

import pytest

BLOCKED: list[tuple[str, object]] = []

_SOCKET_EVENTS = {"socket.connect", "socket.sendto", "socket.sendmsg"}
_NAME_EVENTS = {"socket.gethostbyname", "socket.gethostbyaddr"}
_PROCESS_ARG = {"subprocess.Popen": 1, "os.system": 0, "os.posix_spawn": 1, "os.exec": 1, "os.spawn": 2}
_WATCHED = _SOCKET_EVENTS | _NAME_EVENTS | {"socket.getaddrinfo", "socket.getnameinfo"} | set(_PROCESS_ARG)
_lock = threading.Lock()
_allowances = [0]


class NetworkBlocked(OSError):
    pass


def _local_host(host) -> bool:
    if isinstance(host, (bytes, bytearray)):
        host = bytes(host).decode("ascii", "replace")
    if host is None or host in ("", "localhost"):
        return True
    try:
        return ipaddress.ip_address(str(host).split("%")[0]).is_loopback
    except ValueError:
        return False


def _local_address(address) -> bool:
    if address is None or isinstance(address, (str, bytes, bytearray)):
        return True
    return isinstance(address, tuple) and len(address) > 0 and _local_host(address[0])


def _verdict(event: str, args: tuple) -> tuple[bool, object]:
    if event in _SOCKET_EVENTS:
        return _local_address(args[1]), args[1]
    if event == "socket.getaddrinfo":
        return _local_host(args[0]), (args[0], args[1])
    if event == "socket.getnameinfo":
        return _local_address(args[0]), args[0]
    if event in _NAME_EVENTS:
        return _local_host(args[0]), args[0]
    return _allowances[0] > 0, args[_PROCESS_ARG[event]]


def _audit(event: str, args: tuple) -> None:
    if event not in _WATCHED:
        return
    try:
        allowed, what = _verdict(event, args)
    except Exception:
        allowed, what = False, args
    if not allowed:
        BLOCKED.append((event, what))
        raise NetworkBlocked(f"tests never reach the network or start a process: {event} {what!r}")


sys.addaudithook(_audit)


@pytest.fixture(autouse=True)
def no_network():
    """Fails the test if anything tried to leave the machine while it ran. Yields the list of refused attempts."""
    start = len(BLOCKED)
    yield BLOCKED
    tried = BLOCKED[start:]
    del BLOCKED[start:]
    if tried:
        pytest.fail(f"the test tried to reach the network or start a process {len(tried)} time(s): {tried[:3]}")


@pytest.fixture
def allow_subprocess():
    """Lets this test start processes. A child is outside the audit hook, so give it fakes for anything it would
    reach, as the boundary-fetch tests give their script a fake gh."""
    with _lock:
        _allowances[0] += 1
    yield
    with _lock:
        _allowances[0] -= 1
