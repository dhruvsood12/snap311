"""The audit-hook guard in serve/tests/netguard.py: every connect, sendto, sendmsg and name lookup that leaves
loopback is refused and recorded, through socket and _socket alike and from any thread, and so is every
subprocess unless the test asks for allow_subprocess. It is on however pytest is started, from the repo root or
from serve/ or eval/. Loopback and local sockets stay open, and LA is offline unless a test fakes it."""
import _socket
import contextlib
import os
import socket
import subprocess
import sys
import threading
from pathlib import Path

import pytest

from serve.cities import la
from serve.tests.netguard import guarded_child

ROOT = Path(__file__).resolve().parents[2]

OUTSIDE = [("192.0.2.1", 443), ("2001:db8::1", 443), ("data.lacity.org", 443)]
OUTSIDE_IPS = [("192.0.2.1", 443), ("2001:db8::1", 443)]


def refused(no_network, attempt):
    """Runs attempt, which must be refused, and returns what the guard recorded for it."""
    start = len(no_network)
    with pytest.raises(OSError, match="never reach the network or start a process"):
        attempt()
    got = no_network[start:]
    del no_network[start:]
    return got


def family(address):
    return socket.AF_INET6 if ":" in address[0] else socket.AF_INET


@pytest.mark.parametrize("address", OUTSIDE)
def test_create_connection_is_refused_before_any_lookup(no_network, address):
    got = refused(no_network, lambda: socket.create_connection(address, timeout=0.5))
    assert got == [("socket.getaddrinfo", address)]


@pytest.mark.parametrize("address", OUTSIDE_IPS)
@pytest.mark.parametrize("module", [socket, _socket], ids=["socket", "_socket"])
@pytest.mark.parametrize("method", ["connect", "connect_ex"])
def test_connect_is_refused_through_socket_and_underscore_socket(no_network, module, method, address):
    with contextlib.closing(module.socket(family(address), socket.SOCK_STREAM)) as s:
        got = refused(no_network, lambda: getattr(s, method)(address))
    assert got == [("socket.connect", address)]


@pytest.mark.parametrize("lookup", [
    lambda: socket.getaddrinfo("data.lacity.org", 443),
    lambda: _socket.getaddrinfo("data.lacity.org", 443),
    lambda: socket.gethostbyname("data.lacity.org"),
    lambda: socket.gethostbyname_ex("data.lacity.org"),
    lambda: _socket.gethostbyname("data.lacity.org"),
], ids=["getaddrinfo", "_socket.getaddrinfo", "gethostbyname", "gethostbyname_ex", "_socket.gethostbyname"])
def test_dns_lookups_are_refused(no_network, lookup):
    got = refused(no_network, lookup)
    assert len(got) == 1 and got[0][0] in ("socket.getaddrinfo", "socket.gethostbyname")
    assert "data.lacity.org" in repr(got[0][1])


def test_reverse_lookups_are_refused(no_network):
    assert refused(no_network, lambda: socket.gethostbyaddr("192.0.2.1")) == [("socket.gethostbyaddr", "192.0.2.1")]
    got = refused(no_network, lambda: socket.getnameinfo(("192.0.2.1", 443), 0))
    assert got == [("socket.getnameinfo", ("192.0.2.1", 443))]


@pytest.mark.parametrize("address", OUTSIDE_IPS)
@pytest.mark.parametrize("module", [socket, _socket], ids=["socket", "_socket"])
def test_sendto_is_refused(no_network, module, address):
    with contextlib.closing(module.socket(family(address), socket.SOCK_DGRAM)) as s:
        got = refused(no_network, lambda: s.sendto(b"x", address))
    assert got == [("socket.sendto", address)]


def test_sendmsg_is_refused(no_network):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        got = refused(no_network, lambda: s.sendmsg([b"x"], [], 0, ("192.0.2.1", 53)))
    assert got == [("socket.sendmsg", ("192.0.2.1", 53))]


def test_a_background_thread_is_refused_too(no_network):
    errors = []

    def reach_out():
        try:
            socket.create_connection(("192.0.2.1", 443), timeout=0.5)
        except OSError as e:
            errors.append(e)

    start = len(no_network)
    t = threading.Thread(target=reach_out)
    t.start()
    t.join(5)
    got = no_network[start:]
    del no_network[start:]
    assert got == [("socket.getaddrinfo", ("192.0.2.1", 443))]
    assert errors and "never reach the network" in str(errors[0])


@pytest.mark.parametrize("spawn, event", [
    (lambda: subprocess.run([sys.executable, "-c", "pass"]), "subprocess.Popen"),
    (lambda: subprocess.Popen([sys.executable, "-c", "pass"]), "subprocess.Popen"),
    (lambda: os.system("true"), "os.system"),
    (lambda: os.posix_spawn(sys.executable, [sys.executable, "-c", "pass"], os.environ), "os.posix_spawn"),
], ids=["subprocess.run", "subprocess.Popen", "os.system", "os.posix_spawn"])
def test_subprocesses_are_refused(no_network, spawn, event):
    got = refused(no_network, spawn)
    assert [e for e, _ in got] == [event]


def test_a_test_can_ask_for_subprocesses(allow_subprocess):
    assert subprocess.run([sys.executable, "-c", "pass"]).returncode == 0


def test_loopback_and_local_sockets_are_allowed():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as server:
        server.bind(("127.0.0.1", 0))
        server.listen(1)
        with socket.create_connection(server.getsockname(), timeout=2) as client:
            peer, _ = server.accept()
            peer.close()
            assert client.getpeername() == server.getsockname()
        with contextlib.closing(_socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as raw:
            raw.settimeout(2)
            raw.connect(server.getsockname())
            server.accept()[0].close()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as rx, socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as tx:
        rx.bind(("127.0.0.1", 0))
        tx.sendto(b"ok", rx.getsockname())
        assert rx.recv(2) == b"ok"
    assert socket.getaddrinfo("127.0.0.1", 80) and socket.getaddrinfo("localhost", 80)
    a, b = socket.socketpair()
    with a, b:
        a.sendall(b"ok")
        assert b.recv(2) == b"ok"


def test_the_guard_is_armed(no_network):
    got = refused(no_network, lambda: socket.getaddrinfo("192.0.2.1", 443))
    assert got == [("socket.getaddrinfo", ("192.0.2.1", 443))]


@pytest.mark.parametrize("start, tests", [
    (".", "serve/tests/test_network_guard.py"),
    (".", "eval/tests/test_network_guard.py"),
    ("serve", "tests/test_network_guard.py"),
    ("eval", "tests/test_network_guard.py"),
])
def test_the_guard_is_on_however_pytest_is_started(allow_subprocess, start, tests):
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", tests,
                        "-k", "test_the_guard_is_armed"], cwd=ROOT / start, capture_output=True, text=True,
                       timeout=120)
    assert r.returncode == 0 and "1 passed" in r.stdout, r.stdout + r.stderr


@pytest.mark.parametrize("code, event", [
    ("import socket\nsocket.getaddrinfo('192.0.2.1', 443)", "socket.getaddrinfo"),
    ("import socket\ntry:\n    socket.getaddrinfo('192.0.2.1', 443)\nexcept OSError:\n    pass\nprint('ok')",
     "socket.getaddrinfo"),
    ("import subprocess, sys\nsubprocess.run([sys.executable, '-c', 'pass'])", "subprocess.Popen"),
], ids=["lookup", "swallowed-lookup", "grandchild"])
def test_a_guarded_child_is_refused_too(allow_subprocess, tmp_path, code, event):
    r = subprocess.run(guarded_child(code), cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert r.returncode != 0 and event in r.stderr, r.stdout + r.stderr


def test_a_guarded_child_runs_clean_code(allow_subprocess, tmp_path):
    r = subprocess.run(guarded_child("import socket\nprint(socket.getaddrinfo('127.0.0.1', 80)[0][0].name)"),
                       cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and r.stdout.strip() in ("AF_INET", "AF_INET6"), r.stdout + r.stderr


def test_la_is_offline_unless_a_test_fakes_it(tmp_path):
    with pytest.raises(OSError, match="stubbed in tests"):
        la._soql("2cy6-i7zn", {"$limit": 1}, 1)
    assert la.CACHE_PATH == tmp_path / "la_fix_times.json"
    ran = []
    la._spawn(lambda: ran.append(1))
    assert ran == []
