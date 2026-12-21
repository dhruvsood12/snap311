"""ANTHROPIC_BASE_URL is gated as the city host overrides are (serve/overrides.py), because the API key, the photo and
the resident's text go wherever it points.

- Only an https URL on api.anthropic.com (port 443) or on loopback (exactly 127.0.0.1 or ::1, never a name such as
  localhost) is taken, with no user part, whitespace or control character, an empty or "/" path, and no query or
  fragment. Unset or empty, it is the official URL.
- A loopback value that is taken is warned about once per value, naming the setting, so a stray one shows in the log.
- Any other value is refused before a client is built or the key is read: serve.claude_report._client raises a
  ReportError, and the API treats the report writer as not configured, exactly as without a key: /health says
  report_ready false, and /report answers the same 503 before the rate limit, so it uses no budget.
- The refusal is logged once per value, by the setting's name, never the value.
- The allowed value is handed to the SDK explicitly, so the SDK never picks a base URL of its own.
- The client never follows a redirect, so a 307 or 308 can't send the request body to another origin, or another
  path: a live loopback https server that redirects gets one request, and the target none.
- A client the writer builds is closed once its call returns; one the caller passes is left open.
- No exception's text reaches a ReportError: the writer's wrappers and the API error branches carry the class, or
  fixed text and a status code, so a sentinel in the exception message never shows in the error.
- The client ignores the environment's network settings: a proxy (HTTPS_PROXY, ALL_PROXY or the macOS system proxy)
  never sees the request, and SSL_CERT_FILE or SSL_CERT_DIR never decides which certificate is trusted
  (docs/OVERVIEW.md). Its OpenTelemetry spans are off when the installed SDK takes open_telemetry, and the anthropic,
  httpx and httpx2 loggers are held at WARNING, so ANTHROPIC_LOG=debug can't log a request body."""
import contextlib
import functools
import http.server
import inspect
import logging
import os
import socketserver
import ssl
import threading
import types

import anthropic
import httpx2
import pytest

from serve import claude_report, overrides
from serve.tests.loopback import tls_cert
from serve.tests.test_contracts import _claude_calls, _report_body, client

REFUSED = ["http://127.0.0.1:9", "http://api.anthropic.com", "https://evil.example",
           "https://api.anthropic.com.evil.example", "https://api.anthropic.com:8443", "https://x@api.anthropic.com",
           "https://:@api.anthropic.com", "https://api.anthropic.com@evil.example",
           "https://evil.example\\@api.anthropic.com", "https://10.0.0.1", "https://0.0.0.0:9", "https://[::1%25lo]:9",
           "https://api.anthropic.com/\tx", "https://api.anthropic.com.", "ftp://127.0.0.1", "api.anthropic.com",
           "https://127.0.0.1:bad", "https://localhost:9", "https://LOCALHOST:9", "https://localhost.evil.example",
           "https://x@localhost:9", "https://x@127.0.0.1:9", "https://127.0.0.2:8443/v", "https://[::ffff:127.0.0.1]:9",
           "https://[::ffff:10.0.0.1]", "https://127.1", "https://127.0.0.1:8443/v", "https://api.anthropic.com/v1",
           "https://api.anthropic.com/v1/messages", "https://api.anthropic.com//", "https://api.anthropic.com/;x",
           "https://api.anthropic.com/?x=1", "https://api.anthropic.com?x=1", "https://api.anthropic.com?",
           "https://api.anthropic.com/#x", "https://api.anthropic.com#", "https://127.0.0.1:9/?beta=1",
           "https://127.0.0.1:9#x", "https://[::1]:9/proxy", "https://api.anthropic.com/%2e%2e"]
ALLOWED = ["https://api.anthropic.com", "https://api.anthropic.com/", "https://api.anthropic.com:443",
           "https://127.0.0.1:9", "https://127.0.0.1:9/", "https://[::1]:9", "https://[::1]:9/",
           "https://[0:0:0:0:0:0:0:1]:9"]
REFUSED_LINE = ("ANTHROPIC_BASE_URL is refused: it must be an https URL on api.anthropic.com or on 127.0.0.1 or ::1; "
                "the report writer is off")
LOOPBACK_LINE = ("ANTHROPIC_BASE_URL is a loopback test override ({}): the report writer sends the API key, the photo "
                 "and the resident's text there")
REQUEST = {"image_b64": "AAAA", "media_type": "image/jpeg", "language": "en",
           "classification": {"top_k": [{"label": "graffiti", "prob": 0.9}]}}
V2_REQUEST = {**REQUEST, "chosen_label": None, "user_note": "Cars swerve around it",
              "location": {"lat": 34.0537, "lng": -118.2428, "address": "200 N Spring St"}}
LA = {"id": "la", "kind": "adapter_city", "name": "Los Angeles", "county": "Los Angeles", "near_boundary": False}
SECRET = "SENTINEL-7f3a https://api.anthropic.com/v1/messages?lat=37.7749&lng=-122.4194 1 Main St"
PIECES = ("SENTINEL-7f3a", "37.7749", "-122.4194", "Main St")


class Recorder:
    def __init__(self):
        self.calls = []

    def __call__(self, **kwargs):
        self.calls.append(kwargs)
        return object()


def snap311_messages(caplog):
    return [r.getMessage() for r in caplog.records if r.name == "snap311"]


@pytest.fixture(autouse=True)
def fresh_warnings(monkeypatch):
    monkeypatch.setattr(overrides, "_anthropic_refused", set(), raising=False)
    monkeypatch.setattr(overrides, "_anthropic_loopback_warned", set(), raising=False)


def loopback(value):
    return "anthropic.com" not in value


@pytest.mark.parametrize("value", REFUSED)
def test_a_refused_base_url_builds_no_client_and_logs_the_name_not_the_value(value, monkeypatch, caplog):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", value)
    made = Recorder()
    monkeypatch.setattr(anthropic, "Anthropic", made)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        with pytest.raises(claude_report.ReportError, match="ANTHROPIC_BASE_URL") as refused:
            claude_report._client(3)
    assert made.calls == []
    assert str(refused.value) == "ANTHROPIC_BASE_URL is refused"
    assert [(r.name, r.getMessage()) for r in caplog.records] == [("snap311", REFUSED_LINE)]


def test_the_refusal_is_read_before_the_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://evil.example")
    with pytest.raises(claude_report.ReportError, match="ANTHROPIC_BASE_URL"):
        claude_report._client(3)


def test_a_refused_value_is_warned_about_once(monkeypatch, caplog):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://evil.example")
    with caplog.at_level(logging.WARNING, logger="snap311"):
        for _ in range(3):
            with pytest.raises(claude_report.ReportError):
                claude_report._client(3)
    assert len(snap311_messages(caplog)) == 1


@pytest.mark.parametrize("value", ALLOWED)
def test_an_allowed_base_url_is_handed_to_the_sdk_explicitly(value, monkeypatch, caplog):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", value)
    made = Recorder()
    monkeypatch.setattr(anthropic, "Anthropic", made)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        claude_report._client(3)
    [kwargs] = made.calls
    assert kwargs["base_url"] == value and kwargs["api_key"] == "dummy-api-key" and kwargs["max_retries"] == 0
    assert kwargs["http_client"].follow_redirects is False
    origin = value.rstrip("/")
    assert snap311_messages(caplog) == ([LOOPBACK_LINE.format(origin)] if loopback(value) else [])


@pytest.mark.parametrize("value", ALLOWED)
def test_a_loopback_base_url_is_warned_about_once_by_name_and_the_official_host_never(value, monkeypatch, caplog):
    import serve.app as appmod

    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", value)
    monkeypatch.setattr(anthropic, "Anthropic", Recorder())
    with caplog.at_level(logging.INFO):
        for _ in range(3):
            assert appmod._report_ready() is True
            claude_report._client(3)
    lines = [(r.name, r.levelno, r.getMessage()) for r in caplog.records]
    expected = [("snap311", logging.WARNING, LOOPBACK_LINE.format(value.rstrip("/")))] if loopback(value) else []
    assert lines == expected


@pytest.mark.parametrize("value", [None, ""])
def test_unset_or_empty_is_the_official_host(value, monkeypatch, caplog):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    if value is None:
        monkeypatch.delenv("ANTHROPIC_BASE_URL", raising=False)
    else:
        monkeypatch.setenv("ANTHROPIC_BASE_URL", value)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        made = claude_report._client(3)
    assert str(made.base_url).rstrip("/") == "https://api.anthropic.com"
    assert snap311_messages(caplog) == []
    made.close()


def test_a_real_client_on_loopback_points_where_the_setting_says(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://127.0.0.1:9")
    made = claude_report._client(3)
    assert str(made.base_url).rstrip("/") == "https://127.0.0.1:9"
    made.close()


class Redirecting(http.server.BaseHTTPRequestHandler):
    """Reads each request whole and records its path. A /v1/ path gets the server's status and Location when it has
    one; anything else gets a 500, so a client that follows a redirect stops at its first hop."""

    def do_POST(self):
        self.rfile.read(int(self.headers.get("content-length") or 0))
        self.server.hits.append(self.path)
        if self.server.location and self.path.startswith("/v1/"):
            self.send_response(self.server.status)
            self.send_header("Location", self.server.location)
        else:
            self.send_response(500)
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_GET = do_POST

    def log_message(self, *args):
        pass


@contextlib.contextmanager
def https_server(cert, status=500):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Redirecting)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(*cert)
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    srv.status, srv.location, srv.hits = status, None, []
    t = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, name="loopback-anthropic",
                         daemon=True)
    t.start()
    try:
        yield srv
    finally:
        srv.shutdown()
        srv.server_close()
        t.join(5)


def trusting(monkeypatch, cert):
    """The report client's transport trusting the loopback test certificate, after checking that _client asked for
    exactly the settings it documents: a DefaultHttpxClient with follow_redirects and trust_env off and its own
    transport, and that transport with trust_env off."""
    real_client, real_transport = anthropic.DefaultHttpxClient, httpx2.HTTPTransport

    def transport(**kwargs):
        assert kwargs == {"trust_env": False}, kwargs
        return real_transport(verify=ssl.create_default_context(cafile=str(cert)), **kwargs)

    class Checked(real_client):
        def __init__(self, **kwargs):
            assert sorted(kwargs) == ["follow_redirects", "transport", "trust_env"], sorted(kwargs)
            assert kwargs["follow_redirects"] is False and kwargs["trust_env"] is False
            super().__init__(**kwargs)

    monkeypatch.setattr(httpx2, "HTTPTransport", transport)
    monkeypatch.setattr(anthropic, "DefaultHttpxClient", Checked)


@pytest.mark.parametrize("status", [302, 307, 308])
@pytest.mark.parametrize("where", ["another origin", "the same origin"])
def test_the_report_writer_never_follows_a_redirect(status, where, tls_cert, monkeypatch):
    for name in [k for k in os.environ if k.lower().endswith("_proxy")]:
        monkeypatch.delenv(name)
    trusting(monkeypatch, tls_cert[0])
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    with https_server(tls_cert) as target, https_server(tls_cert, status) as first:
        first.location = (f"https://127.0.0.1:{target.server_address[1]}/v1/messages" if where == "another origin"
                          else "/elsewhere")
        monkeypatch.setenv("ANTHROPIC_BASE_URL", f"https://127.0.0.1:{first.server_address[1]}")
        with pytest.raises(claude_report.ReportError):
            claude_report.write_report(dict(REQUEST), timeout=5)
    assert len(first.hits) == 1 and first.hits[0].startswith("/v1/messages"), first.hits
    assert target.hits == []


def test_a_refused_base_url_makes_report_behave_as_without_a_key(client, monkeypatch, caplog):
    import serve.app as appmod

    calls = _claude_calls(monkeypatch)
    body = _report_body(client)
    assert client.get("/health").json()["report_ready"] is True
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://evil.example")
    with caplog.at_level(logging.WARNING, logger="snap311"):
        assert client.get("/health").json()["report_ready"] is False
        replies = [client.post("/report", json=body) for _ in range(8)]
    assert [r.status_code for r in replies] == [503] * 8
    assert all(r.json() == {"error": "report_unavailable", "detail": "the report writer is unavailable"}
               for r in replies)
    assert calls == [] and not any(appmod._report_hits.values())
    assert all("evil" not in r.getMessage() for r in caplog.records)
    monkeypatch.delenv("ANTHROPIC_BASE_URL")
    assert client.post("/report", json=body).status_code == 200 and len(calls) == 1


def test_report_ready_needs_the_key_and_an_allowed_base_url(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://evil.example")
    import serve.app as appmod

    assert appmod._report_ready() is False
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://api.anthropic.com")
    assert appmod._report_ready() is True
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://localhost:9")
    assert appmod._report_ready() is False
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://api.anthropic.com")
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    assert appmod._report_ready() is False


def no_proxies(monkeypatch):
    for name in [k for k in os.environ if k.lower().endswith("_proxy")]:
        monkeypatch.delenv(name)


@pytest.mark.parametrize("path", ["v1", "v2"])
def test_a_client_the_writer_builds_is_closed_after_its_call(path, monkeypatch):
    no_proxies(monkeypatch)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://127.0.0.1:9")
    real, made = claude_report._client, []
    monkeypatch.setattr(claude_report, "_client", lambda timeout: made.append(real(timeout)) or made[-1])
    with pytest.raises(claude_report.ReportApiError):
        if path == "v1":
            claude_report.write_report(dict(REQUEST), timeout=3)
        else:
            claude_report.draft_report_v2(dict(V2_REQUEST), None, LA, timeout=3)
    [built] = made
    assert built.is_closed()


def test_a_client_the_caller_passes_is_left_open(monkeypatch):
    no_proxies(monkeypatch)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://127.0.0.1:9")
    passed = claude_report._client(3)
    with pytest.raises(claude_report.ReportApiError):
        claude_report.write_report(dict(REQUEST), client=passed, timeout=3)
    assert not passed.is_closed()
    passed.close()


class Failing:
    """A client whose call raises error, as the SDK would."""

    def __init__(self, error):
        self.error = error
        raw = types.SimpleNamespace(parse=self.parse)
        self.beta = types.SimpleNamespace(messages=types.SimpleNamespace(with_raw_response=raw))

    def parse(self, **kwargs):
        raise self.error


def api_request():
    return httpx2.Request("POST", "https://127.0.0.1:9/v1/messages")


def write_v1(client):
    return claude_report.write_report(dict(REQUEST), client=client)


def draft_v2(client):
    return claude_report.draft_report_v2(dict(V2_REQUEST), None, LA, client=client)


TEXT_CASES = {
    "write_report wrapper": (lambda: RuntimeError(SECRET), write_v1, "RuntimeError"),
    "draft_report_v2 wrapper": (lambda: RuntimeError(SECRET), draft_v2, "RuntimeError"),
    "connection error": (lambda: anthropic.APIConnectionError(message=SECRET, request=api_request()), write_v1,
                         "claude connection error"),
    "status error": (lambda: anthropic.APIStatusError(SECRET, response=httpx2.Response(500, request=api_request()),
                                                      body={"error": {"message": SECRET}}), draft_v2,
                     "claude api error 500"),
}


@pytest.mark.parametrize("case", list(TEXT_CASES))
def test_no_exception_text_reaches_the_report_error(case):
    make, call, expected = TEXT_CASES[case]
    with pytest.raises(claude_report.ReportError) as failed:
        call(Failing(make()))
    shown = str(failed.value) + repr(failed.value)
    assert [p for p in PIECES if p in shown] == []
    assert str(failed.value) == expected


class Counting(socketserver.BaseRequestHandler):
    def handle(self):
        self.server.hits.append(self.client_address)


@contextlib.contextmanager
def proxy_server():
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Counting)
    srv.daemon_threads, srv.hits = True, []
    t = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, name="loopback-proxy", daemon=True)
    t.start()
    try:
        yield srv
    finally:
        srv.shutdown()
        srv.server_close()
        t.join(5)


def test_a_proxy_from_the_environment_never_sees_the_report_request(tls_cert, monkeypatch):
    no_proxies(monkeypatch)
    trusting(monkeypatch, tls_cert[0])
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    with proxy_server() as proxy, https_server(tls_cert) as api:
        for name in ("HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"):
            monkeypatch.setenv(name, f"http://127.0.0.1:{proxy.server_address[1]}")
        monkeypatch.setenv("ANTHROPIC_BASE_URL", f"https://127.0.0.1:{api.server_address[1]}")
        with pytest.raises(claude_report.ReportError):
            claude_report.write_report(dict(REQUEST), timeout=5)
    assert proxy.hits == [] and len(api.hits) == 1 and api.hits[0].startswith("/v1/messages"), (proxy.hits, api.hits)


@pytest.mark.parametrize("names", [("ALL_PROXY",), ("all_proxy",), ("HTTPS_PROXY",), ("https_proxy",)])
def test_each_proxy_variable_alone_never_sees_the_report_request(tls_cert, monkeypatch, names):
    no_proxies(monkeypatch)
    trusting(monkeypatch, tls_cert[0])
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    with proxy_server() as proxy, https_server(tls_cert) as api:
        for name in names:
            monkeypatch.setenv(name, f"http://127.0.0.1:{proxy.server_address[1]}")
        monkeypatch.setenv("ANTHROPIC_BASE_URL", f"https://127.0.0.1:{api.server_address[1]}")
        with pytest.raises(claude_report.ReportError):
            claude_report.write_report(dict(REQUEST), timeout=5)
    assert proxy.hits == [] and len(api.hits) == 1, (proxy.hits, api.hits)


@pytest.mark.parametrize("value", ["socks5://127.0.0.1:1", "ftp://127.0.0.1:1", "not a url", "http://[::1"])
def test_a_proxy_setting_the_http_library_cannot_parse_never_breaks_the_report_client(tls_cert, monkeypatch, value):
    no_proxies(monkeypatch)
    trusting(monkeypatch, tls_cert[0])
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    for name in ("HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.setenv(name, value)
    with https_server(tls_cert) as api:
        monkeypatch.setenv("ANTHROPIC_BASE_URL", f"https://127.0.0.1:{api.server_address[1]}")
        claude_report._client(3).close()
        with pytest.raises(claude_report.ReportApiError):
            claude_report.write_report(dict(REQUEST), timeout=5)
    assert len(api.hits) == 1 and api.hits[0].startswith("/v1/messages"), api.hits


def test_ssl_cert_file_never_decides_which_certificate_the_report_client_trusts(tls_cert, monkeypatch):
    no_proxies(monkeypatch)
    monkeypatch.setenv("SSL_CERT_FILE", str(tls_cert[0]))
    monkeypatch.setenv("SSL_CERT_DIR", str(tls_cert[0].parent))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    with https_server(tls_cert) as api:
        monkeypatch.setenv("ANTHROPIC_BASE_URL", f"https://127.0.0.1:{api.server_address[1]}")
        with pytest.raises(claude_report.ReportApiError):
            claude_report.write_report(dict(REQUEST), timeout=5)
    assert api.hits == []


class Recording(anthropic.Anthropic):
    seen: list = []

    @functools.wraps(anthropic.Anthropic.__init__)
    def __init__(self, *args, **kwargs):
        Recording.seen.append(kwargs)
        super().__init__(*args, **kwargs)


def test_open_telemetry_is_off_whenever_the_installed_sdk_takes_the_option(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setattr(Recording, "seen", [])
    monkeypatch.setattr(anthropic, "Anthropic", Recording)
    claude_report._client(3).close()
    [kwargs] = Recording.seen
    takes = "open_telemetry" in inspect.signature(Recording).parameters
    assert takes == ("open_telemetry" in inspect.signature(anthropic.Client).parameters)
    assert kwargs.get("open_telemetry", "not passed") is (False if takes else "not passed")


class Takes:
    def __init__(self, *, api_key, base_url, timeout, max_retries, http_client, open_telemetry=None):
        self.kwargs = dict(api_key=api_key, base_url=base_url, timeout=timeout, max_retries=max_retries,
                           http_client=http_client, open_telemetry=open_telemetry)


class Lacks:
    def __init__(self, *, api_key, base_url, timeout, max_retries, http_client):
        self.kwargs = dict(api_key=api_key, base_url=base_url, timeout=timeout, max_retries=max_retries,
                           http_client=http_client)


@pytest.mark.parametrize("sdk", [Takes, Lacks])
def test_open_telemetry_is_passed_only_to_an_sdk_that_takes_it(sdk, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setattr(anthropic, "Anthropic", sdk)
    made = claude_report._client(3)
    assert made.kwargs.get("open_telemetry", "not passed") is (False if sdk is Takes else "not passed")
    made.kwargs["http_client"].close()


def test_the_sdk_and_http_loggers_are_held_at_warning(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    names = ("anthropic", "httpx", "httpx2")
    for name in names:
        monkeypatch.setattr(logging.getLogger(name), "level", logging.DEBUG)
    claude_report._client(3).close()
    assert [logging.getLogger(name).level for name in names] == [logging.WARNING] * 3
