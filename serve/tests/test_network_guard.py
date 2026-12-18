"""The guard in serve/tests/netguard.py: every connect, sendto, sendmsg and name lookup that leaves loopback is
refused and recorded, through socket and _socket alike and from any thread, and a name is refused before it is
resolved. Proxies are stripped, so urllib and httpx never route through one. A subprocess is refused unless the
test lists its executable in allow_subprocess. It is on however pytest is started, from the repo root or from
serve/ or eval/. Loopback and local sockets stay open, and LA is offline unless a test fakes it."""
import _socket
import contextlib
import os
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.request
import warnings
from pathlib import Path

import pytest

from serve.cities import la
from serve.tests.netguard import guarded_child, subprocesses_allowed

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


UNENCODABLE = "bücher..example"


@pytest.mark.parametrize("kind, call, event", [
    (socket.SOCK_STREAM, lambda s, address: s.connect(address), "socket.connect"),
    (socket.SOCK_STREAM, lambda s, address: s.connect_ex(address), "socket.connect"),
    (socket.SOCK_DGRAM, lambda s, address: s.sendto(b"x", address), "socket.sendto"),
    (socket.SOCK_DGRAM, lambda s, address: s.sendto(b"x", 0, address), "socket.sendto"),
    (socket.SOCK_DGRAM, lambda s, address: s.sendmsg([b"x"], [], 0, address), "socket.sendmsg"),
], ids=["connect", "connect_ex", "sendto", "sendto-flags", "sendmsg"])
def test_a_name_is_refused_before_it_is_resolved(no_network, monkeypatch, kind, call, event):
    """C resolves a name before it raises its audit event, and it calls libc, not socket.getaddrinfo. UNENCODABLE
    shows the order without a lookup: C cannot encode it and raises TypeError or UnicodeError if the call reaches
    it, so a NetworkBlocked here means C never saw the name. A real name is tried only after that holds."""
    lookups = []
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: lookups.append(a))
    with socket.socket(socket.AF_INET, kind) as s:
        assert refused(no_network, lambda: call(s, (UNENCODABLE, 443))) == [(event, (UNENCODABLE, 443))]
        got = refused(no_network, lambda: call(s, ("api.anthropic.com", 443)))
    assert got == [(event, ("api.anthropic.com", 443))]
    assert lookups == []


SCOPED_UNENCODABLE = "127.0.0.1%b\u00fccher..example"
SCOPED_LONG = b"127.0.0.1%" + b"a" * 300
SCOPED_V6 = "::1%lo0"


def scoped_connect(host, family=socket.AF_INET):
    with socket.socket(family, socket.SOCK_STREAM) as s:
        s.connect((host, 443))


def scoped_sendto(host, family=socket.AF_INET):
    with socket.socket(family, socket.SOCK_DGRAM) as s:
        s.sendto(b"x", (host, 443))


@pytest.mark.parametrize("attempt, expected", [
    (lambda: scoped_connect(SCOPED_UNENCODABLE), ("socket.connect", (SCOPED_UNENCODABLE, 443))),
    (lambda: scoped_sendto(SCOPED_UNENCODABLE), ("socket.sendto", (SCOPED_UNENCODABLE, 443))),
    (lambda: socket.getaddrinfo(SCOPED_LONG, 443), ("socket.getaddrinfo", (SCOPED_LONG, 443))),
    (lambda: socket.create_connection((SCOPED_LONG, 443), timeout=0.5), ("socket.getaddrinfo", (SCOPED_LONG, 443))),
    (lambda: scoped_connect(SCOPED_V6, socket.AF_INET6), ("socket.connect", (SCOPED_V6, 443))),
    (lambda: scoped_sendto(SCOPED_V6, socket.AF_INET6), ("socket.sendto", (SCOPED_V6, 443))),
    (lambda: socket.getaddrinfo(SCOPED_V6, 443), ("socket.getaddrinfo", (SCOPED_V6, 443))),
    (lambda: socket.create_connection((SCOPED_V6, 443), timeout=0.5), ("socket.getaddrinfo", (SCOPED_V6, 443))),
], ids=["connect", "sendto", "getaddrinfo", "create_connection",
        "v6-connect", "v6-sendto", "v6-getaddrinfo", "v6-create_connection"])
def test_a_scope_id_never_makes_a_name_loopback(no_network, attempt, expected):
    """libc would resolve the part after the "%". If the guard let these through, nothing would leave the machine:
    C cannot encode SCOPED_UNENCODABLE, SCOPED_LONG's 300-byte label cannot be put in a DNS query, and SCOPED_V6 is
    numeric ::1 with a scope, which libc parses without a lookup or fails on."""
    assert refused(no_network, attempt) == [expected]


@pytest.mark.skipif(not hasattr(socket, "AF_UNIX"), reason="needs AF_UNIX")
def test_a_unix_socket_path_is_local_whatever_its_type(no_network):
    start = len(no_network)
    with tempfile.TemporaryDirectory() as d, socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as server:
        path = Path(d) / "s"
        server.bind(str(path))
        server.listen(3)
        for address in (str(path), os.fsencode(path), path):
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
                try:
                    client.connect(address)
                except TypeError:
                    assert isinstance(address, Path)
                else:
                    server.accept()[0].close()
    assert no_network[start:] == []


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
    allow_subprocess([sys.executable])
    assert subprocess.run([sys.executable, "-c", "pass"]).returncode == 0


def test_only_the_listed_executables_start(allow_subprocess, no_network):
    allow_subprocess([sys.executable, "true"])
    assert subprocess.run([sys.executable, "-c", "pass"]).returncode == 0
    assert subprocess.run(["true"]).returncode == 0
    for spawn, event in [
        (lambda: subprocess.run(["/bin/sh", "-c", "true"]), "subprocess.Popen"),
        (lambda: subprocess.run("true", shell=True), "subprocess.Popen"),
        (lambda: os.system("true"), "os.system"),
        (lambda: os.posix_spawn("/bin/sh", ["/bin/sh", "-c", "true"], os.environ), "os.posix_spawn"),
    ]:
        assert [e for e, _ in refused(no_network, spawn)] == [event]


def test_an_empty_list_allows_nothing_and_a_string_is_not_a_list(allow_subprocess, no_network):
    with pytest.raises(TypeError, match="list of executables"):
        allow_subprocess("bash")
    allow_subprocess([])
    got = refused(no_network, lambda: subprocess.run([sys.executable, "-c", "pass"]))
    assert [e for e, _ in got] == ["subprocess.Popen"]


def test_subprocesses_allowed_lets_its_block_start_only_what_it_lists(no_network):
    with subprocesses_allowed(["true"]):
        assert subprocess.run(["true"]).returncode == 0
        got = refused(no_network, lambda: subprocess.run(["/bin/sh", "-c", "true"]))
        assert [e for e, _ in got] == ["subprocess.Popen"]
    assert [e for e, _ in refused(no_network, lambda: subprocess.run(["true"]))] == ["subprocess.Popen"]
    with pytest.raises(TypeError, match="list of executables"):
        with subprocesses_allowed("true"):
            pass


OLD_AND_NEW_FORMS = '''import subprocess
import warnings

import pytest


@pytest.mark.usefixtures("allow_subprocess")
def test_old_form_spawns():
    assert subprocess.run(["/bin/sh", "-c", "true"]).returncode == 0


@pytest.mark.usefixtures("allow_subprocess")
def test_old_form_idle():
    pass


def test_old_form_caught_by_deprecated_call_then_listed(allow_subprocess):
    with pytest.deprecated_call():
        assert subprocess.run(["/bin/sh", "-c", "true"]).returncode == 0
    allow_subprocess(["sh"])


@pytest.mark.usefixtures("allow_subprocess")
def test_old_form_caught_by_catch_warnings_ignore():
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        assert subprocess.run(["/bin/sh", "-c", "true"]).returncode == 0


def test_new_form(allow_subprocess):
    allow_subprocess(["sh"])
    assert subprocess.run(["/bin/sh", "-c", "true"]).returncode == 0
'''


def test_the_old_form_still_allows_any_executable_and_warns(allow_subprocess, tmp_path):
    """Deprecated until #176 lists openssl (docs/V2-MUST-LAND.md row 16). Then this test goes with the alias."""
    allow_subprocess([sys.executable])
    (tmp_path / "conftest.py").write_text("from serve.tests.netguard import allow_subprocess, no_network\n")
    (tmp_path / "test_forms.py").write_text(OLD_AND_NEW_FORMS)
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "test_forms.py"],
                       cwd=tmp_path, env={**os.environ, "PYTHONPATH": str(ROOT)}, capture_output=True, text=True,
                       timeout=120)
    out = r.stdout + r.stderr
    assert r.returncode == 0 and "5 passed" in r.stdout, out
    summary = r.stdout.split("warnings summary", 1)[1]
    for name in ("spawns", "idle", "caught_by_deprecated_call_then_listed", "caught_by_catch_warnings_ignore"):
        assert f"::test_old_form_{name}" in summary, out
    assert "::test_new_form" not in summary, out
    assert "DeprecationWarning: allow_subprocess without a list of executables" in summary, out


@pytest.mark.filterwarnings("ignore:allow_subprocess without a list")
def test_a_spawn_before_the_list_warns_and_the_list_does_not_clear_it(allow_subprocess):
    with pytest.warns(DeprecationWarning, match="allow_subprocess without a list"):
        assert subprocess.run([sys.executable, "-c", "pass"]).returncode == 0
    allow_subprocess([sys.executable])
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert subprocess.run([sys.executable, "-c", "pass"]).returncode == 0


@pytest.mark.filterwarnings("ignore:allow_subprocess without a list")
def test_under_w_error_a_spawn_before_the_list_never_starts(allow_subprocess, tmp_path):
    ran = tmp_path / "ran"
    with warnings.catch_warnings():
        warnings.simplefilter("error", DeprecationWarning)
        with pytest.raises(DeprecationWarning, match="allow_subprocess without a list"):
            subprocess.run([sys.executable, "-c", f"open({str(ran)!r}, 'w').close()"])
    assert not ran.exists()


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
    allow_subprocess([sys.executable])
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
    allow_subprocess([sys.executable])
    r = subprocess.run(guarded_child(code), cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert r.returncode != 0 and event in r.stderr, r.stdout + r.stderr


def test_a_guarded_child_runs_clean_code(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    r = subprocess.run(guarded_child("import socket\nprint(socket.getaddrinfo('127.0.0.1', 80)[0][0].name)"),
                       cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and r.stdout.strip() in ("AF_INET", "AF_INET6"), r.stdout + r.stderr


def test_the_root_conftest_guards_a_test_outside_serve_and_eval(allow_subprocess):
    """tests/test_root_guard.py has only the repo-root conftest.py above it."""
    allow_subprocess([sys.executable])
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_root_guard.py"],
                       cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0 and "2 passed" in r.stdout, r.stdout + r.stderr


PROXY_NAMES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]


@contextlib.contextmanager
def fake_proxy():
    """A proxy on loopback that records the first line of each request and answers 502."""
    seen, stop = [], threading.Event()
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.bind(("127.0.0.1", 0))
    server.listen(4)
    server.settimeout(0.1)

    def serve():
        while not stop.is_set():
            try:
                conn, _ = server.accept()
            except TimeoutError:
                continue
            with conn:
                conn.settimeout(2)
                with contextlib.suppress(OSError):
                    seen.append(conn.recv(200).split(b"\r\n")[0])
                    conn.sendall(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")

    t = threading.Thread(target=serve, daemon=True)
    t.start()
    try:
        yield f"http://127.0.0.1:{server.getsockname()[1]}", seen
    finally:
        stop.set()
        t.join(5)
        server.close()


def attempted(no_network, attempt):
    """Runs attempt, swallowing any error, and returns what the guard recorded for it."""
    start = len(no_network)
    with contextlib.suppress(Exception):
        attempt()
    got = no_network[start:]
    del no_network[start:]
    return got


def urllib_get(url):
    return urllib.request.build_opener().open(url, timeout=2)


def httpx_get(url):
    httpx = pytest.importorskip("httpx")
    with httpx.Client(timeout=2) as client:
        return client.get(url)


def test_proxies_are_stripped_when_the_guard_loads():
    assert sorted(k for k in os.environ if k.lower().endswith("_proxy")) == ["NO_PROXY", "no_proxy"]
    assert os.environ["NO_PROXY"] == os.environ["no_proxy"] == "*"
    assert urllib.request.getproxies() == {"no": "*"}


@pytest.mark.parametrize("get", [urllib_get, httpx_get], ids=["urllib", "httpx"])
def test_a_proxy_set_later_is_bypassed_and_the_direct_lookup_refused(no_network, monkeypatch, get):
    with fake_proxy() as (url, seen):
        for name in PROXY_NAMES:
            monkeypatch.setenv(name, url)
        got = attempted(no_network, lambda: get("https://api.anthropic.com/v1/models"))
    assert seen == []
    assert got == [("socket.getaddrinfo", ("api.anthropic.com", 443))]


def test_a_child_started_with_proxies_has_them_stripped(allow_subprocess, tmp_path):
    allow_subprocess([sys.executable])
    code = ("import os, urllib.request\n"
            "print(sorted(k for k in os.environ if k.lower().endswith('_proxy')), urllib.request.getproxies())\n"
            "urllib.request.urlopen('https://api.anthropic.com/v1/models', timeout=2)")
    with fake_proxy() as (url, seen):
        env = {k: v for k, v in os.environ.items() if k.lower() != "no_proxy"}
        env.update({name: url for name in PROXY_NAMES})
        r = subprocess.run(guarded_child(code), cwd=tmp_path, env=env, capture_output=True, text=True, timeout=60)
    assert seen == [], r.stdout + r.stderr
    assert r.stdout.splitlines() == ["['NO_PROXY', 'no_proxy'] {'no': '*'}"], r.stdout + r.stderr
    assert r.returncode == 3 and "('socket.getaddrinfo', ('api.anthropic.com', 443))" in r.stderr, r.stderr


def test_la_is_offline_unless_a_test_fakes_it(tmp_path):
    with pytest.raises(OSError, match="stubbed in tests"):
        la._soql("2cy6-i7zn", {"$limit": 1}, 1)
    assert la.CACHE_PATH == tmp_path / "la_fix_times.json"
    ran = []
    la._spawn(lambda: ran.append(1))
    assert ran == []
