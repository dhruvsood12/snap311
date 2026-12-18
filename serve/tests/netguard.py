"""The network and process guard every test runs under. The repo-root conftest.py, serve/tests/conftest.py and
eval/tests/conftest.py all register it, so it is on however pytest is started: from the repo root, from serve/
or from eval/. Importing this module adds the hook, and Python imports a module once, so it is added once.

An audit hook (sys.addaudithook) sees these events in every thread, whether they come through socket, _socket,
urllib, http.client or a C extension that audits them, and refuses each one that would leave this machine:
- socket.connect (connect and connect_ex), socket.sendto, socket.sendmsg: refused unless the address is
  loopback or a local socket.
- socket.getaddrinfo, socket.gethostbyname (also raised by gethostbyname_ex), socket.gethostbyaddr,
  socket.getnameinfo: refused unless the name or address is loopback, so no DNS query is sent.
- subprocess.Popen, os.system, os.posix_spawn, os.exec, os.spawn: refused, because a child process is outside
  the hook, unless the test asks for the allow_subprocess fixture.
A refusal raises NetworkBlocked in the caller and is recorded in BLOCKED, and no_network fails the test that was
running. Audit hooks cannot be removed.

A child Python that a test starts runs under the same guard when it is started with guarded_child(code): the
hook is installed and checked before code runs, and the child exits non-zero if anything was refused.

Known gaps: the hook does not see a call made through ctypes, or a multiprocessing child started with spawn or
forkserver (multiprocessing starts it without subprocess.Popen). A child that is not Python, such as the
boundary-fetch tests' bash, is outside the hook; those tests give it a fake gh.
"""
import contextlib
import ipaddress
import os
import socket
import sys
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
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


def assert_armed() -> None:
    """AssertionError unless the hook refuses a lookup. The lookup is of a numeric address, so nothing is sent
    either way."""
    start = len(BLOCKED)
    try:
        socket.getaddrinfo("192.0.2.1", 443)
    except NetworkBlocked:
        del BLOCKED[start:]
        return
    raise AssertionError("the network guard is not armed")


def exit_if_blocked() -> None:
    """In a guarded child: exit 3 if anything was refused, even if the code swallowed the error."""
    if BLOCKED:
        print(f"guarded child: refused {BLOCKED[:3]}", file=sys.stderr)
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(3)


_CHILD = """import sys
sys.path.insert(0, {root!r})
import serve.tests.netguard as _netguard
_netguard.assert_armed()
try:
    exec(compile({code!r}, "<guarded child>", "exec"), {{"__name__": "__main__"}})
finally:
    _netguard.exit_if_blocked()
"""


def guarded_child(code: str) -> list[str]:
    """argv for a child Python that runs code under this guard, from any working directory."""
    return [sys.executable, "-c", _CHILD.format(root=str(ROOT), code=code)]


@pytest.fixture(autouse=True)
def no_network():
    """Fails the test if anything tried to leave the machine while it ran. Yields the list of refused attempts."""
    start = len(BLOCKED)
    yield BLOCKED
    tried = BLOCKED[start:]
    del BLOCKED[start:]
    if tried:
        pytest.fail(f"the test tried to reach the network or start a process {len(tried)} time(s): {tried[:3]}")


@contextlib.contextmanager
def subprocesses_allowed():
    """Lets the code inside the with block start processes, so a fixture can allow one step rather than a whole
    test. The rules are those of allow_subprocess."""
    with _lock:
        _allowances[0] += 1
    try:
        yield
    finally:
        with _lock:
            _allowances[0] -= 1


@pytest.fixture
def allow_subprocess():
    """Lets this test start processes. Start a Python child with guarded_child so it runs under this guard; give
    any other child fakes for what it would reach, as the boundary-fetch tests give their script a fake gh."""
    with subprocesses_allowed():
        yield
