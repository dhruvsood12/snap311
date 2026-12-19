"""The network and process guard every test runs under. The repo-root conftest.py, serve/tests/conftest.py and
eval/tests/conftest.py all register it, so it is on however pytest is started: from the repo root, from serve/
or from eval/. tests/test_root_guard.py has only the root conftest above it, and serve/tests/test_network_guard.py
runs it in a child pytest, so the root registration is proven as well. Importing this module installs the guard,
and Python imports a module once, so it is installed once.

Proxies: every *_PROXY variable in the environment (HTTP_PROXY, HTTPS_PROXY, ALL_PROXY and the rest, in either
case) is removed, and NO_PROXY and no_proxy are set to *. A proxy on loopback would otherwise carry urllib and
httpx requests off the machine, because the hook sees only the connect to loopback. With NO_PROXY=* a proxy set
later is bypassed too, and urllib on macOS does not fall back to the system proxy settings.

Names: socket.socket.connect, connect_ex, sendto and sendmsg are wrapped, and an address whose host is not
loopback (127.0.0.0/8, ::1 or "localhost") is refused before the call reaches C. The C methods resolve a name
before they raise their audit event, so without the wrappers a name would be looked up in DNS and only then
refused. A host with a scope ID ("%") is never loopback here, even "127.0.0.1%name": libc would resolve the
part after the "%".

An audit hook (sys.addaudithook) sees these events in every thread, whether they come through socket, _socket,
urllib, http.client or a C extension that audits them, and refuses each one that would leave this machine:
- socket.connect (connect and connect_ex), socket.sendto, socket.sendmsg: refused unless the address is
  loopback or a local socket. This is the backstop for _socket.socket and C extensions, which skip the wrappers.
- socket.getaddrinfo, socket.gethostbyname (also raised by gethostbyname_ex), socket.gethostbyaddr,
  socket.getnameinfo: refused unless the name or address is loopback, so no DNS query is sent.
- subprocess.Popen, os.system, os.posix_spawn, os.exec, os.spawn: refused, because a child process is outside
  the hook, unless the test asks for the allow_subprocess fixture and lists the child's executable, as in
  allow_subprocess(["bash"]), or the code is inside with subprocesses_allowed(["openssl"]) (for one step, or a
  module-scoped fixture). Basenames are compared, so a full path such as sys.executable may be listed.
  os.system and shell=True start sh, so they need "sh". A listed process whose command line starts the API
  (API_START: it names uvicorn, serve.app: or --app-dir serve, runs -m serve, -m uvicorn or -m fastapi, with or
  without a space after -m, runs fastapi run or fastapi dev, or has serve/app.py as the script of a python
  command or as the executable itself, which leaves py_compile serve/app.py and git diff serve/app.py alone) is
  refused as well unless its environment, or this process's
  for os.system and a child given none, passes serve/tests/api_harness.py assert_loopback: every outbound host on
  loopback. Start one with api_harness.api_process.
A refusal raises NetworkBlocked in the caller and is recorded in BLOCKED, and no_network fails the test that was
running. Audit hooks cannot be removed.

A child Python that a test starts runs under the same guard when it is started with guarded_child(code): the
hook is installed and checked before code runs, and the child exits with REFUSED_EXIT if anything was refused.
REFUSED_EXIT is not 3, which uvicorn uses for a failed startup.

A grant with no executable list, the old allow_subprocess form, is an error: a test that requests allow_subprocess
and starts a process before calling it with a list is refused, and one that never calls it with a list fails at
teardown with OldFormError.

Known limits:
- The hook does not see a call made through ctypes, or a multiprocessing child started with spawn or forkserver
  (multiprocessing starts it without subprocess.Popen).
- uvloop raises no audit events: its sockets and lookups run in libuv, so neither the wrappers nor the hook see
  them. No test uses it: test_access_log.py serves on the asyncio loop, and api_harness's child blocks uvloop.
- The API check reads the command line as text. A child that is told to start the API some other way, such as a
  script file whose name does not say so, or python -c code that builds the module name at run time
  (runpy.run_module("uvi" + "corn")), is checked only by the allowlist and, for a guarded child, the hook.
- The wrappers sit on socket.socket only. A name that reaches _socket.socket's own connect, connect_ex, sendto or
  sendmsg is resolved before the hook refuses it: a raw _socket.socket, a class that subclasses _socket.socket
  directly, a call such as super(socket.socket, s).connect(address), or a C extension's own socket. bind is not
  watched, so binding to a name resolves it.
- _posixsubprocess.fork_exec called directly is not refused. subprocess raises subprocess.Popen before it calls
  fork_exec, and that event is the check.
- os._exit in a guarded child skips exit_if_blocked, so a child that swallows a refusal and calls os._exit(0)
  exits 0.
- A child that is not Python, such as the boundary-fetch tests' bash, is outside the hook, and so is everything
  it starts; those tests give it a fake gh.
- A Python child is guarded only when guarded_child starts it. A plain [sys.executable, ...] child that the
  allowlist lets start runs without the hook.
- An explicit proxy set in code still reaches a loopback proxy: httpx Client(proxy=...), HTTPTransport(proxy=...),
  or a urllib ProxyHandler after a test deletes NO_PROXY.
- A listed executable name allows any file with that basename. This is intended, for fakes.
- The guard is state in the test's own process: a test can monkeypatch _verdict, _grants or the wrappers and
  turn it off. It catches accidents, not a test written to get around it.
"""
import contextlib
import ipaddress
import os
import re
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
_PROCESS_EXECUTABLE = {"subprocess.Popen": 0, "os.posix_spawn": 0, "os.exec": 0, "os.spawn": 1}
_PROCESS_ENV = {"subprocess.Popen": 3, "os.posix_spawn": 2, "os.exec": 2, "os.spawn": 3}
_WATCHED = _SOCKET_EVENTS | _NAME_EVENTS | {"socket.getaddrinfo", "socket.getnameinfo"} | set(_PROCESS_ARG)
API_START = re.compile(r"uvicorn\b|serve\.app\s*:|-m\s*(?:uvicorn|serve|fastapi)\b|--app-dir[\s=]+serve\b"
                       r"|\bfastapi\s+(?:run|dev)\b"
                       r"|(?:(?:^|[\s/])(?i:python)[\d.]*(?:\s+-[\w.=-]+)*\s+|^)(?:\./)?(?:[^\s]*/)?serve/app\.py\b")
REFUSED_EXIT = 86
_lock = threading.Lock()
_OLD_FORM = ("allow_subprocess without a list of executables is no longer allowed: "
             "call allow_subprocess([...]) with the executables the test starts")


SHOWLOCALS_MESSAGE = ("showlocals is on (-l, --showlocals, an ini or toml file, PYTEST_ADDOPTS or a plugin): a "
                      "failing frame would print its locals, environment values among them. Turn it off.")


def pytest_configure(config):
    """Fails the run at start, before any collection, when showlocals is on. The conftest.py of the repo root,
    serve/tests and eval/tests import it from here, with the three hooks below, which catch what turns it on later."""
    if config.getoption("showlocals"):
        raise pytest.UsageError(SHOWLOCALS_MESSAGE)


@pytest.hookimpl(tryfirst=True)
def pytest_runtest_setup(item):
    if item.config.getoption("showlocals"):
        pytest.fail(SHOWLOCALS_MESSAGE, pytrace=False)


def _has_locals(longrepr):
    """A built report's traceback carries a frame's locals (a reprlocals entry), whatever state the option is in now."""
    chain = getattr(longrepr, "chain", None) or ([(longrepr.reprtraceback, None, None)]
                                                  if hasattr(longrepr, "reprtraceback") else [])
    return any(getattr(entry, "reprlocals", None) is not None
               for traceback, _, _ in chain for entry in getattr(traceback, "reprentries", ()))


def _report_without_locals(config):
    """For a hookwrapper around a hook that builds a report: showlocals is turned off while it runs, and a report
    that was built while it was on, before the hook or by something inside it (a plain hook, a wrapper nested
    inside this one), or whose traceback holds locals however they got there (an inner wrapper that turns the option
    on before its yield and off after it), is replaced by a failure that carries only the guard's message."""
    option = config.option
    was_on = bool(option.showlocals)
    if was_on:
        option.showlocals = False
    outcome = yield
    report = outcome.get_result()
    if was_on or option.showlocals or _has_locals(report.longrepr):
        option.showlocals = was_on or option.showlocals
        report.outcome = "failed"
        report.longrepr = SHOWLOCALS_MESSAGE


@pytest.hookimpl(hookwrapper=True, tryfirst=True)
def pytest_runtest_makereport(item, call):
    """Every test report (setup, call and teardown) is built without locals, or replaced, whoever turned showlocals
    on and when. A frame's locals reach the output only through a report, a collect report or an internal error;
    the first two are covered here and below, an internal error (pytest's own crash report) is not."""
    yield from _report_without_locals(item.config)


@pytest.hookimpl(hookwrapper=True, tryfirst=True)
def pytest_make_collect_report(collector):
    """The same for a collect report, so a collection error never prints the module's globals."""
    yield from _report_without_locals(collector.config)


class NetworkBlocked(OSError):
    pass


class OldFormError(RuntimeError):
    pass


class _Grant:
    """What one allow_subprocess fixture lets its test start. names is None until the test lists executables,
    and a grant with no names allows nothing."""

    def __init__(self) -> None:
        self.names: frozenset[str] | None = None

    def __call__(self, executables) -> None:
        if isinstance(executables, (str, bytes, os.PathLike)):
            raise TypeError("allow_subprocess takes a list of executables, such as allow_subprocess(['bash'])")
        names = frozenset(os.path.basename(os.fsdecode(e)) for e in executables)
        with _lock:
            self.names = names | (self.names or frozenset())


_grants: list[_Grant] = []


def _refuse(event: str, what) -> None:
    __tracebackhide__ = True
    BLOCKED.append((event, what))
    raise NetworkBlocked(f"tests never reach the network or start a process: {event} {what!r}")


def _local_host(host) -> bool:
    if isinstance(host, (bytes, bytearray)):
        host = bytes(host).decode("ascii", "replace")
    if host is None or host in ("", "localhost"):
        return True
    try:
        return "%" not in str(host) and ipaddress.ip_address(str(host)).is_loopback
    except ValueError:
        return False


def _local_address(address) -> bool:
    if address is None or isinstance(address, (str, bytes, bytearray, os.PathLike)):
        return True
    return isinstance(address, tuple) and len(address) > 0 and _local_host(address[0])


def _executable(event: str, args: tuple) -> str:
    if event == "os.system":
        return "sh"
    return os.path.basename(os.fsdecode(args[_PROCESS_EXECUTABLE[event]]))


def _listed(executable: str) -> bool:
    return any(grant.names is not None and executable in grant.names for grant in _grants)


def _may_start(executable: str) -> bool:
    with _lock:
        return _listed(executable)


def _command_line(arg) -> str:
    if isinstance(arg, (str, bytes, os.PathLike)):
        return os.fsdecode(arg)
    return " ".join(os.fsdecode(a) if isinstance(a, (str, bytes, os.PathLike)) else str(a) for a in arg)


def _api_env_ok(event: str, args: tuple) -> bool:
    """False for a process whose command line starts the API without an environment that
    serve/tests/api_harness.py assert_loopback accepts."""
    if not API_START.search(_command_line(args[_PROCESS_ARG[event]])):
        return True
    env = args[_PROCESS_ENV[event]] if event in _PROCESS_ENV else None
    from serve.tests.api_harness import NotLoopback, assert_loopback

    try:
        assert_loopback(os.environ if env is None else env)
    except NotLoopback:
        return False
    return True


def _verdict(event: str, args: tuple) -> tuple[bool, object]:
    if event in _SOCKET_EVENTS:
        return _local_address(args[1]), args[1]
    if event == "socket.getaddrinfo":
        return _local_host(args[0]), (args[0], args[1])
    if event == "socket.getnameinfo":
        return _local_address(args[0]), args[0]
    if event in _NAME_EVENTS:
        return _local_host(args[0]), args[0]
    return _may_start(_executable(event, args)) and _api_env_ok(event, args), args[_PROCESS_ARG[event]]


def _audit(event: str, args: tuple) -> None:
    __tracebackhide__ = True
    if event not in _WATCHED:
        return
    try:
        allowed, what = _verdict(event, args)
    except Exception:
        allowed, what = False, args[_PROCESS_ARG[event]] if event in _PROCESS_ARG else args
    if not allowed:
        _refuse(event, what)


def _before_c(event: str, address) -> None:
    try:
        allowed = _local_address(address)
    except Exception:
        allowed = False
    if not allowed:
        _refuse(event, address)


_C_SOCKET = {name: getattr(socket.socket, name) for name in ("connect", "connect_ex", "sendto", "sendmsg")}


def _connect(self, address):
    _before_c("socket.connect", address)
    return _C_SOCKET["connect"](self, address)


def _connect_ex(self, address):
    _before_c("socket.connect", address)
    return _C_SOCKET["connect_ex"](self, address)


def _sendto(self, data, *rest):
    if rest:
        _before_c("socket.sendto", rest[-1])
    return _C_SOCKET["sendto"](self, data, *rest)


def _sendmsg(self, buffers, *rest):
    if len(rest) > 2:
        _before_c("socket.sendmsg", rest[2])
    return _C_SOCKET["sendmsg"](self, buffers, *rest)


def _strip_proxies() -> None:
    for name in [k for k in os.environ if k.lower().endswith("_proxy") and k.lower() != "no_proxy"]:
        del os.environ[name]
    os.environ["NO_PROXY"] = os.environ["no_proxy"] = "*"


_strip_proxies()
socket.socket.connect = _connect
socket.socket.connect_ex = _connect_ex
socket.socket.sendto = _sendto
socket.socket.sendmsg = _sendmsg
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
    """In a guarded child: exit REFUSED_EXIT if anything was refused, even if the code swallowed the error."""
    if BLOCKED:
        print(f"guarded child: refused {BLOCKED[:3]}", file=sys.stderr)
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(REFUSED_EXIT)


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
    """argv for a child Python that runs code under this guard, from any working directory. List sys.executable
    in allow_subprocess to start it."""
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
def _active(grant: _Grant):
    with _lock:
        _grants.append(grant)
    try:
        yield grant
    finally:
        with _lock:
            _grants.remove(grant)


@contextlib.contextmanager
def _granted():
    grant = _Grant()
    try:
        with _active(grant):
            yield grant
    finally:
        if grant.names is None:
            raise OldFormError(_OLD_FORM)


@contextlib.contextmanager
def subprocesses_allowed(executables):
    """Lets the code inside the with block start the executables listed, so a fixture can allow one step rather
    than a whole test, including a module-scoped fixture that cannot use allow_subprocess:
    with subprocesses_allowed(["openssl"]). The rules are those of allow_subprocess([...]), with no old form."""
    grant = _Grant()
    grant(executables)
    with _active(grant):
        yield


@pytest.fixture
def allow_subprocess():
    """Lets this test start the executables it lists: allow_subprocess(["bash", "git"]). Start a Python child
    with guarded_child and list sys.executable, so it runs under this guard; give any other child fakes for what
    it would reach, as the boundary-fetch tests give their script a fake gh. A test that requests it and
    never calls it with a list fails with OldFormError."""
    with _granted() as grant:
        yield grant
