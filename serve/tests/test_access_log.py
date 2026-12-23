"""uvicorn's access log, and the WebSocket handshake lines it writes to uvicorn.error, never carry a resident's
location (serve/logfilter.py). The app is served by a real uvicorn on 127.0.0.1, in a thread of this process, over each
HTTP and WebSocket implementation uvicorn has that is installed, and each test reads the records its requests produced,
access records formatted with uvicorn's own default access format. The city data and the boundary file are the fakes
test_contracts.py and test_context_v2.py use, so nothing leaves this machine, and every outbound host is on loopback
(serve/tests/api_harness.py in_process) before uvicorn starts."""
import contextlib
import importlib
import importlib.util
import logging
import socket
import threading
import time

import httpx
import pytest
import uvicorn
from uvicorn.config import LOGGING_CONFIG
from uvicorn.logging import AccessFormatter

from serve import logfilter
from serve.tests import api_harness, test_contracts, test_context_v2

client = test_contracts.client
synthetic = test_context_v2.synthetic
fresh_resolver = test_context_v2.fresh_resolver

LAT, LNG = "37.7749", "-122.4194"
COORDS = f"lat={LAT}&lng={LNG}"
FORMAT = LOGGING_CONFIG["formatters"]["access"]["fmt"]


def installed(name, module):
    return pytest.param(name, marks=pytest.mark.skipif(not importlib.util.find_spec(module),
                                                       reason=f"{module} is not installed"))


HTTP = ["h11", installed("httptools", "httptools")]
WS = [pytest.param("websockets", marks=[pytest.mark.skipif(not importlib.util.find_spec("websockets"),
                                                            reason="websockets is not installed"),
                                         pytest.mark.filterwarnings("ignore:The `websockets` implementation"),
                                         pytest.mark.filterwarnings("ignore::DeprecationWarning")]),
      installed("websockets-sansio", "websockets"), installed("wsproto", "wsproto")]


class Records(logging.Handler):
    def __init__(self):
        super().__init__(logging.INFO)
        self.records = []

    def emit(self, record):
        self.records.append(record)


def captured(logger_name):
    logger = logging.getLogger(logger_name)
    handler, level = Records(), logger.level
    logger.setLevel(logging.INFO)
    logger.addHandler(handler)
    yield handler
    logger.removeHandler(handler)
    logger.setLevel(level)


@pytest.fixture(autouse=True)
def api_on_loopback(monkeypatch):
    api_harness.in_process(monkeypatch)


@pytest.fixture()
def access():
    yield from captured(logfilter.ACCESS_LOGGER)


@pytest.fixture()
def errors():
    yield from captured(logfilter.ERROR_LOGGER)


@contextlib.contextmanager
def served(http, ws="auto"):
    """The app on a real uvicorn. Idle connections stay open for 60 s, not uvicorn's 5, so a client that a busy machine
    stalls in the middle of an upload isn't hung up on."""
    import serve.app as appmod

    api_harness.assert_in_process_loopback()
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    server = uvicorn.Server(uvicorn.Config(appmod.app, loop="asyncio", http=http, ws=ws, lifespan="off",
                                          log_config=None, timeout_keep_alive=60))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started:
        assert thread.is_alive() and time.monotonic() < deadline, "uvicorn did not start"
        time.sleep(0.01)
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{sock.getsockname()[1]}", trust_env=False, timeout=10) as http_client:
            yield http_client
    finally:
        server.should_exit = True
        thread.join(10)
        sock.close()


def line(record):
    return AccessFormatter(FORMAT, use_colors=False).format(record)


def only_line(access):
    assert len(access.records) == 1, [r.getMessage() for r in access.records]
    return line(access.records[0])


def assert_no_location(record):
    text = line(record)
    assert LAT not in text and LNG not in text and "lat=" not in text and "lng=" not in text, text
    request_line = " ".join(str(a) for a in record.args[1:4])
    assert "7749" not in request_line and "4194" not in request_line, request_line


@pytest.mark.parametrize("http", HTTP)
def test_a_real_context_request_logs_its_path_and_status_but_not_the_location(client, synthetic, access, http):
    with served(http) as http_client:
        r = http_client.get(f"/context?label=pavement_defect&{COORDS}")
    assert r.status_code == 200
    text = only_line(access)
    assert '"GET /context?<redacted> HTTP/1.1" 200' in text, text
    assert text.startswith("INFO:") and "127.0.0.1:" in text
    assert_no_location(access.records[0])


@pytest.mark.parametrize("http", HTTP)
@pytest.mark.parametrize("method, target, status", [
    ("GET", f"/jurisdiction?{COORDS}", 200),
    ("POST", f"/classify?{COORDS}", 200),
    ("GET", f"/context/?label=graffiti&{COORDS}", 307),
    ("GET", f"/jurisdiction?lat=999&lng={LNG}", 400),
])
def test_jurisdiction_classify_and_their_redirects_and_errors_are_redacted(client, synthetic, access, http, method,
                                                                          target, status):
    files = {"image": ("p.jpg", test_contracts.jpeg(), "image/jpeg")} if method == "POST" else None
    with served(http) as http_client:
        r = http_client.request(method, target, files=files)
    assert r.status_code == status
    path = target.partition("?")[0]
    assert f'"{method} {path}?<redacted> HTTP/1.1" {status}' in only_line(access)
    assert_no_location(access.records[0])


@pytest.mark.parametrize("http", HTTP)
def test_an_unrelated_path_keeps_its_query_string(client, synthetic, access, http):
    with served(http) as http_client:
        assert http_client.get(f"/health?{COORDS}").status_code == 200
        assert http_client.get(f"/nowhere?{COORDS}").status_code == 404
    assert [line(r).split(" - ", 1)[1] for r in access.records] == [
        f'"GET /health?{COORDS} HTTP/1.1" 200 OK', f'"GET /nowhere?{COORDS} HTTP/1.1" 404 Not Found']


def test_without_the_filter_the_same_request_logs_the_location_and_the_body_is_unchanged(client, synthetic, access):
    logger = logging.getLogger(logfilter.ACCESS_LOGGER)
    filters = [f for f in logger.filters if isinstance(f, logfilter.AccessLogRedaction)]
    assert len(filters) == 1
    target = f"/context?label=pavement_defect&{COORDS}"
    with served("h11") as http_client:
        redacted = http_client.get(target)
        for f in filters:
            logger.removeFilter(f)
        try:
            leaked = http_client.get(target)
        finally:
            for f in filters:
                logger.addFilter(f)
    assert (redacted.status_code, leaked.status_code) == (200, 200)
    assert redacted.content == leaked.content
    assert redacted.headers.get("content-length") == leaked.headers.get("content-length")
    assert "<redacted>" in line(access.records[0]) and COORDS not in line(access.records[0])
    assert f'"GET {target} HTTP/1.1" 200' in line(access.records[1])


@pytest.mark.parametrize("path_with_query, expected", [
    (f"/context?{COORDS}", "/context?<redacted>"),
    (f"/jurisdiction?{COORDS}", "/jurisdiction?<redacted>"),
    (f"/classify?{COORDS}", "/classify?<redacted>"),
    (f"/context//?{COORDS}", "/context//?<redacted>"),
    (f"/Context?{COORDS}", "/Context?<redacted>"),
    (f"/api/context?{COORDS}", "/api/context?<redacted>"),
    (f"/context?a=1?{COORDS}", "/context?<redacted>"),
    ("/context", "/context"),
    (f"/contextual?{COORDS}", f"/contextual?{COORDS}"),
    (f"/context.json?{COORDS}", f"/context.json?{COORDS}"),
    (f"/health?{COORDS}", f"/health?{COORDS}"),
    (f"/report?{COORDS}", f"/report?{COORDS}"),
])
def test_redact_path(path_with_query, expected):
    assert logfilter.redact_path(path_with_query) == expected


class RaisesOnCompare:
    def __eq__(self, other):
        raise RuntimeError("no")

    __hash__ = None


def record(msg, args):
    rec = logging.LogRecord(logfilter.ACCESS_LOGGER, logging.INFO, __file__, 1, "%s", None, None)
    rec.msg, rec.args = msg, args
    return rec


@pytest.mark.parametrize("msg, args", [
    (logfilter.ACCESS_FORMAT, None),
    (logfilter.ACCESS_FORMAT, ()),
    (logfilter.ACCESS_FORMAT, {"path": f"/context?{COORDS}"}),
    (logfilter.ACCESS_FORMAT, ("127.0.0.1:5", "GET", f"/context?{COORDS}", "1.1")),
    (logfilter.ACCESS_FORMAT, ("127.0.0.1:5", "GET", f"/context?{COORDS}", "1.1", 200, "x")),
    (logfilter.ACCESS_FORMAT, ("127.0.0.1:5", "GET", f"/context?{COORDS}".encode(), "1.1", 200)),
    (logfilter.ACCESS_FORMAT, ["127.0.0.1:5", "GET", f"/context?{COORDS}", "1.1", 200]),
    ('%s - "%s %s" %s HTTP/%d', ("127.0.0.1:5", f"/context?{COORDS}", "GET", "1.1", 200)),
    (RaisesOnCompare(), ("127.0.0.1:5", "GET", f"/context?{COORDS}", "1.1", 200)),
])
def test_a_record_of_any_other_shape_loses_its_whole_request_line_and_the_filter_never_raises(msg, args):
    rec = record(msg, args)
    assert logfilter.AccessLogRedaction().filter(rec) is True
    assert (rec.msg, rec.args) == (logfilter.ACCESS_FORMAT, logfilter.UNREADABLE_LINE)
    text = line(rec)
    assert '"- <redacted> HTTP/-" 0' in text and LAT not in text and "7749" not in text


def test_the_expected_shape_keeps_everything_but_the_query():
    rec = record(logfilter.ACCESS_FORMAT, ("203.0.113.7:5", "GET", f"/context?{COORDS}", "1.1", 200))
    assert logfilter.AccessLogRedaction().filter(rec) is True
    assert rec.args == ("203.0.113.7:5", "GET", "/context?<redacted>", "1.1", 200)


def test_the_app_attaches_one_filter_each_and_attach_is_idempotent():
    importlib.import_module("serve.app")
    logfilter.attach()
    logfilter.attach()
    for name, kind in (("uvicorn.access", logfilter.AccessLogRedaction), ("uvicorn.error", logfilter.ErrorLogRedaction)):
        assert sum(isinstance(f, kind) for f in logging.getLogger(name).filters) == 1, name


def ws_upgrade(http_client, target):
    """Sends a WebSocket upgrade for target over a raw socket and returns the response's status line."""
    url = http_client.base_url
    with socket.create_connection((url.host, url.port), timeout=10) as sock:
        sock.sendall((f"GET {target} HTTP/1.1\r\nHost: {url.host}:{url.port}\r\nUpgrade: websocket\r\n"
                      "Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
                      "Sec-WebSocket-Version: 13\r\n\r\n").encode())
        return sock.recv(4096).split(b"\r\n", 1)[0].decode()


def ws_lines(errors):
    return [r.getMessage() for r in errors.records if "WebSocket" in str(r.msg)]


@pytest.mark.parametrize("http", HTTP)
@pytest.mark.parametrize("ws", WS)
def test_a_websocket_upgrade_with_a_location_is_refused_and_logged_without_it(client, synthetic, errors, http, ws):
    with served(http, ws) as http_client:
        status = ws_upgrade(http_client, f"/context?label=graffiti&{COORDS}")
        kept = ws_upgrade(http_client, f"/health?{COORDS}")
    assert status.startswith("HTTP/1.1 403") and kept.startswith("HTTP/1.1 403"), (status, kept)
    lines = ws_lines(errors)
    assert len(lines) == 2, lines
    assert lines[0].endswith(' - "WebSocket /context?<redacted>" 403') and "127.0.0.1:" in lines[0]
    assert LAT not in lines[0] and LNG not in lines[0] and "lat=" not in lines[0]
    assert lines[1].endswith(f' - "WebSocket /health?{COORDS}" 403')


def test_without_the_error_filter_the_websocket_line_logs_the_location(client, synthetic, errors):
    logger = logging.getLogger(logfilter.ERROR_LOGGER)
    filters = [f for f in logger.filters if isinstance(f, logfilter.ErrorLogRedaction)]
    assert len(filters) == 1
    with served("h11", "websockets-sansio") as http_client:
        ws_upgrade(http_client, f"/jurisdiction?{COORDS}")
        for f in filters:
            logger.removeFilter(f)
        try:
            ws_upgrade(http_client, f"/jurisdiction?{COORDS}")
        finally:
            for f in filters:
                logger.addFilter(f)
    lines = ws_lines(errors)
    assert lines[0].endswith('"WebSocket /jurisdiction?<redacted>" 403')
    assert lines[1].endswith(f'"WebSocket /jurisdiction?{COORDS}" 403')


class Unreadable(str):
    def partition(self, sep):
        raise RuntimeError("no")


@pytest.mark.parametrize("msg, args, expected", [
    ('%s - "WebSocket %s" 403', ("127.0.0.1:5", f"/context?{COORDS}"), '127.0.0.1:5 - "WebSocket /context?<redacted>" 403'),
    ('%s - "WebSocket %s" [accepted]', ("127.0.0.1:5", f"/classify/?{COORDS}"),
     '127.0.0.1:5 - "WebSocket /classify/?<redacted>" [accepted]'),
    ('%s - "WebSocket %s" %d', ("127.0.0.1:5", f"/api/jurisdiction?{COORDS}", 500),
     '127.0.0.1:5 - "WebSocket /api/jurisdiction?<redacted>" 500'),
    ("%(path)s", {"path": f"/context?{COORDS}"}, "/context?<redacted>"),
    ("Uvicorn running on %s://%s:%d", ("http", "127.0.0.1", 8000), "Uvicorn running on http://127.0.0.1:8000"),
    ('%s - "WebSocket %s" 403', ("127.0.0.1:5", f"/health?{COORDS}"), f'127.0.0.1:5 - "WebSocket /health?{COORDS}" 403'),
    ("Started server process [%d]", (42,), "Started server process [42]"),
    ("no args", None, "no args"),
    ('%s - "WebSocket %s" 403', ("127.0.0.1:5", Unreadable(f"/context?{COORDS}")), "<redacted>"),
])
def test_the_error_filter_redacts_any_string_argument_and_never_raises(msg, args, expected):
    rec = record(msg, args)
    assert logfilter.ErrorLogRedaction().filter(rec) is True
    assert rec.getMessage() == expected
