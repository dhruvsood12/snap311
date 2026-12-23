"""serve/hostcheck.py: the API answers only to localhost, an IP address and the names in API_HOSTS (issue #324), so a page
that points its own domain name at this server (DNS rebinding) is refused before any limit, body, route or call.

The app here is a second copy of serve.app, loaded with API_HOSTS set to SETTING. Its city data and report writer are
test_contracts' fakes. Requests go in as raw ASGI, since TestClient can't send a missing or a repeated Host."""
import asyncio
import http.client
import importlib.util
import json
import logging
import select
import socket
import sys

import pytest

from serve import mapwrite
from serve.tests import api_harness, test_contracts
from serve.tests import test_map_write as map_tests
from serve.tests.test_access_log import HTTP, served

client = test_contracts.client
clock, convex = map_tests.clock, map_tests.convex
SETTING = "api.example.org, .tunnel.example"
EVIL = "evil.example"
UNKNOWN = {"error": "unknown_host", "detail": "this server does not answer to that host name"}
BAD = {"error": "bad_request", "detail": "the request needs one valid Host header"}
SF = {"lat": 37.7793, "lng": -122.4193}

OURS = ["localhost", "localhost:8000", "LocalHost:8000", "localhost.", "127.0.0.1", "127.0.0.1:8000", "192.168.1.20:8001",
        "10.0.2.2:8000", "203.0.113.9", "8.8.8.8:8000", "[::1]", "[::1]:8000", "[FE80::1]:8001",
        "[::ffff:192.168.1.20]:8001", "[2606:4700::1111]:8000",
        "api.example.org", "API.Example.org.:443", "brave-green-words.tunnel.example", "a.b.tunnel.example:443"]
NOT_OURS = [EVIL, "evil.example:8000", "api.example.org.evil.example", "evilapi.example.org", "x.api.example.org",
            "tunnel.example", "eviltunnel.example", "localhost.evil.example", "evil.localhost", "127.0.0.1.evil.example",
            "127.1", "2130706433", "0x7f.0.0.1", "someones-mac.local", "testserver"]
MALFORMED = {"missing": [], "empty": [""], "blank": [" "], "twice the same": ["localhost", "localhost"],
             "ours then theirs": ["localhost", EVIL], "theirs then ours": [EVIL, "localhost"],
             "a list": ["localhost, evil.example"], "bare ipv6": ["::1"], "open bracket": ["[::1"],
             "text after the bracket": ["[::1]x"], "ipv4 in brackets": ["[127.0.0.1]"], "a zone": ["[fe80::1%25en0]"],
             "no port": ["localhost:"], "a word as port": ["localhost:http"], "port too high": ["localhost:65536"],
             "two ports": ["localhost:80:80"], "a user": ["evil@localhost"], "a path": ["localhost/"],
             "a scheme": ["http://localhost"], "a space": ["local host"], "leading dot": [".tunnel.example"],
             "two dots": ["a..tunnel.example"], "two trailing dots": ["localhost.."], "a star": ["*"], "not ascii": ["\u00e9vil.tunnel.example"],
             "a null": ["localhost\x00"], "very long": ["a" * 5000]}


def load(monkeypatch, setting):
    """A second copy of serve.app with API_HOSTS set to setting, or unset for None."""
    import serve.app as appmod

    monkeypatch.setenv("CLASSIFIER", "stub")
    monkeypatch.setenv("API_HOSTS", setting or "")
    if setting is None:
        monkeypatch.delenv("API_HOSTS")
    spec = importlib.util.spec_from_file_location("serve_app_host_check", appmod.__file__)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def calls(client, monkeypatch):
    """What the app called: the city data and the report writer."""
    seen = []
    city, writer = sys.modules["serve.citydata"], sys.modules["serve.claude_report"]
    get_context, write_report = city.get_context, writer.write_report
    monkeypatch.setattr(city, "get_context", lambda *where: seen.append("city") or get_context(*where))
    monkeypatch.setattr(writer, "write_report", lambda body, context=None: seen.append("writer") or write_report(body, context=context))
    return seen


@pytest.fixture()
def api(calls, monkeypatch):
    return load(monkeypatch, SETTING)


def report_body():
    return {"image_b64": "AAAA", "media_type": "image/jpeg", "language": "en", "location": {**SF, "address": None},
            "classification": json.loads((test_contracts.EXAMPLES / "classify.response.json").read_text())}


class Answer:
    def __init__(self, sent, taken):
        self.status, self.taken = sent[0]["status"], taken
        self.headers = dict(sent[0]["headers"])
        self.raw = b"".join(m.get("body", b"") for m in sent[1:])

    def json(self):
        return json.loads(self.raw)


def ask(app, hosts, path="/health", method="GET", body=None, headers=()):
    """One request, with each of hosts as a Host header. taken is how many bytes of the body the app asked for."""
    data, sent, taken = b"" if body is None else json.dumps(body).encode(), [], []

    async def receive():
        if taken:
            return {"type": "http.disconnect"}
        taken.append(len(data))
        return {"type": "http.request", "body": data, "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http",
             "path": path, "raw_path": path.encode(), "root_path": "", "query_string": b"",
             "headers": [*((b"host", h.encode("latin-1")) for h in hosts), (b"content-type", b"application/json"), *headers],
             "client": ("192.0.2.7", 4321), "server": ("127.0.0.1", 8000)}
    asyncio.run(app(scope, receive, send))
    return Answer(sent, sum(taken))


def ask_for_a_report(app, hosts, **more):
    return ask(app, hosts, "/report", "POST", report_body(), **more)


def untouched(api, calls):
    return calls == [] and not any(api._rate_buckets.values()) and not any(api._report_hits.values())


@pytest.mark.parametrize("host", OURS)
def test_a_host_that_is_ours_is_answered_on_a_cheap_route_and_a_costly_one(api, calls, host):
    assert ask(api.app, [host]).status == 200
    assert ask_for_a_report(api.app, [host]).status == 200
    assert "writer" in calls


def assert_refused(api, calls, hosts, status, error):
    for answer in (ask(api.app, hosts), ask_for_a_report(api.app, hosts)):
        assert (answer.status, answer.json(), answer.taken) == (status, error, 0)
        assert b"connection" not in answer.headers, "the server would close while a photo is still uploading"
    assert untouched(api, calls)


@pytest.mark.parametrize("host", NOT_OURS)
def test_another_name_is_refused_before_a_token_a_body_or_a_call(api, calls, host):
    assert_refused(api, calls, [host], 421, UNKNOWN)


@pytest.mark.parametrize("form", list(MALFORMED))
def test_a_missing_repeated_or_malformed_host_is_refused_before_a_token_a_body_or_a_call(api, calls, form):
    assert_refused(api, calls, MALFORMED[form], 400, BAD)


def map_untouched(convex):
    return convex.calls == [] and not mapwrite._hits and not any(mapwrite._global.values())


def test_a_rebound_page_with_real_json_reaches_neither_a_map_route_nor_the_report_writer(api, calls, convex):
    """What a page at evil.example sends once its name points here: same-origin JSON, which needs no preflight. The map
    routes are the real ones, with map_tests' stand-in for Convex."""
    rebound = {"headers": [(b"origin", b"http://evil.example:8000"), (b"sec-fetch-site", b"same-origin")]}
    for path, body in (("/map/save", map_tests.SAVE), ("/map/confirm", map_tests.CONFIRM)):
        assert ask(api.app, ["evil.example:8000"], path, "POST", body, **rebound).json() == UNKNOWN
    assert ask_for_a_report(api.app, ["evil.example:8000"], **rebound).json() == UNKNOWN
    assert map_untouched(convex) and untouched(api, calls)
    saved = ask(api.app, ["127.0.0.1:8000"], "/map/save", "POST", map_tests.SAVE)
    assert (saved.status, saved.json()) == (200, {"id": map_tests.ID}) and len(convex.calls) == 1
    assert ask_for_a_report(api.app, ["127.0.0.1:8000"]).status == 200 and "writer" in calls


def paths_of(routes, prefix=""):
    for route in routes:
        inner = getattr(route, "original_router", None)
        if inner is None:
            yield prefix + route.path
        else:
            yield from paths_of(inner.routes, prefix + route.include_context.prefix)


@pytest.mark.parametrize("method", ["GET", "POST", "OPTIONS", "HEAD"])
def test_every_path_is_covered_and_so_is_one_that_does_not_exist(api, calls, convex, method):
    paths = set(paths_of(api.app.routes)) | {"/nothing/here", "/docs", "/"}
    assert {"/health", "/classify", "/context", "/jurisdiction", "/report", "/map/save", "/map/confirm"} <= paths
    assert {path: ask(api.app, [EVIL], path, method).status for path in paths} == dict.fromkeys(paths, 421)
    assert untouched(api, calls) and map_untouched(convex)


def test_the_check_is_outside_every_other_middleware(api):
    from serve.hostcheck import HostCheck

    assert api.app.user_middleware[0].cls is HostCheck


def test_a_forwarded_host_is_never_read(api):
    assert ask(api.app, [EVIL], headers=[(b"x-forwarded-host", b"localhost"), (b"forwarded", b"host=localhost")]).status == 421
    assert ask(api.app, ["localhost"], headers=[(b"x-forwarded-host", b"evil.example")]).status == 200


def reached(names, scope):
    """(whether HostCheck let scope through, what it sent)."""
    from serve.hostcheck import HostCheck

    inside, sent = [], []

    async def inner(scope, receive, send):
        inside.append(scope["type"])

    async def send(message):
        sent.append(message)

    asyncio.run(HostCheck(inner, names)(scope, None, send))
    return bool(inside), sent


@pytest.mark.parametrize("host, through", [("127.0.0.1:8000", True), (EVIL, False), ("", False)])
def test_a_websocket_handshake_is_checked_too(host, through):
    let_in, sent = reached(frozenset(), {"type": "websocket", "path": "/context", "headers": [(b"host", host.encode())]})
    assert let_in is through and [m["type"] for m in sent] == ([] if through else ["websocket.close"])


def said(caplog):
    return [(r.levelno, r.getMessage()) for r in caplog.records if r.name == "snap311"]


def the_one_line(caplog):
    lines = said(caplog)
    assert len(lines) == 1, lines
    return lines[0]


def test_a_refused_name_is_logged_once_with_the_setting_and_without_the_name(api, caplog):
    with caplog.at_level(logging.DEBUG):
        ask(api.app, []), ask(api.app, ["localhost, x"])
        assert said(caplog) == [], "no setting would fix a malformed Host"
        for host in (EVIL, "other.example", EVIL):
            ask(api.app, [host])
    level, line = the_one_line(caplog)
    assert level == logging.WARNING and "API_HOSTS" in line and "serve/README.md" in line
    assert EVIL not in caplog.text and "other.example" not in caplog.text


@pytest.mark.parametrize("names, parts", [
    (frozenset(), ["localhost", "any IP address", "a tunnel's included", "API_HOSTS, which is empty"]),
    (frozenset({"api.example.org", ".tunnel.example"}), ["localhost", "any IP address", "API_HOSTS", ".tunnel.example, api.example.org"])])
def test_the_server_says_at_startup_which_names_it_answers_to(caplog, names, parts):
    with caplog.at_level(logging.DEBUG):
        assert reached(names, {"type": "lifespan"}) == (True, [])
    level, line = the_one_line(caplog)
    assert level == logging.WARNING and all(part in line for part in parts), line


@pytest.mark.parametrize("setting, names", [
    (None, set()), ("", set()), (" , ,", set()), ("api.example.org", {"api.example.org"}),
    (" API.Example.org. ,.Tunnel.Example.,my_mac.local", {"api.example.org", ".tunnel.example", "my_mac.local"})])
def test_the_setting_takes_exact_names_and_a_leading_dot(caplog, setting, names):
    from serve.hostcheck import allowed_names

    assert allowed_names(setting) == names and said(caplog) == []


@pytest.mark.parametrize("entry", ["*", "*.example.org", ".*", ".", "..", ".com", "..example.org", "example..org", ".0.0.1",
                                   "https://api.example.org", "api.example.org:443", "api.example.org/", "two words",
                                   "[::1]", "\u00e9.example.org", "api.example.org;evil.example"])
def test_an_entry_that_is_no_host_name_is_dropped_with_a_warning_and_opens_nothing(monkeypatch, client, caplog, entry):
    from serve.hostcheck import allowed_names

    assert allowed_names(f"good.example.org,{entry}") == {"good.example.org"}
    level, line = the_one_line(caplog)
    assert level == logging.WARNING and "API_HOSTS" in line and "entry 2" in line and "good.example.org" not in line
    app = load(monkeypatch, entry).app
    assert [ask(app, [host]).status for host in (EVIL, "evil.com", "x.evil.com", "localhost")] == [421, 421, 421, 200]


def test_the_setting_can_come_from_the_settings_file(monkeypatch, client, tmp_path):
    settings = tmp_path / "settings"
    settings.write_text("API_HOSTS=api.example.org\n")
    monkeypatch.setenv("SNAP311_ENV", str(settings))
    app = load(monkeypatch, None).app
    assert [ask(app, [host]).status for host in ("api.example.org", "localhost", EVIL)] == [200, 200, 421]


REQUESTS = {"HTTP/1.0 with no Host": ("GET /health HTTP/1.0\r\n\r\n", 400),
            "no Host": ("GET /health HTTP/1.1\r\nConnection: close\r\n\r\n", 400),
            "two Hosts": ("GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n", 400),
            "another name": ("GET /health HTTP/1.1\r\nHost: evil.example:8000\r\nConnection: close\r\n\r\n", 421),
            "an address": ("GET /health HTTP/1.1\r\nHost: 127.0.0.1:8000\r\nConnection: close\r\n\r\n", 200)}


@pytest.mark.parametrize("http", HTTP)
def test_a_real_uvicorn_refuses_the_same_requests(client, monkeypatch, http):
    """Over both of uvicorn's HTTP parsers. h11 refuses a missing or a repeated Host itself, in plain text; httptools
    passes both on, so there the refusal is ours."""
    api_harness.in_process(monkeypatch)
    got = {}
    with served(http) as http_client:
        for name, (request, _) in REQUESTS.items():
            with socket.create_connection(("127.0.0.1", http_client.base_url.port), timeout=10) as link:
                link.sendall(request.encode())
                answer = b""
                while piece := link.recv(65536):
                    answer += piece
            got[name] = int(answer.split(b" ", 2)[1])
    assert got == {name: status for name, (_, status) in REQUESTS.items()}


PHOTO = 1_000_000


def upload(port, host):
    """The statuses seen by a client that sends a whole photo before it reads the answer, as Apple's URLSession does, and
    then asks for /health on the same connection. When the server hangs up on it, the name of the error instead."""
    def status():
        answer = http.client.HTTPResponse(link)
        answer.begin()
        answer.read()
        return answer.status

    with socket.create_connection(("127.0.0.1", port), timeout=10) as link:
        link.sendall(f"POST /classify HTTP/1.1\r\nHost: {host}\r\nContent-Type: multipart/form-data; boundary=x\r\n"
                     f"Content-Length: {PHOTO}\r\n\r\n".encode())
        assert select.select([link], [], [], 10)[0], "no answer within 10 s of the headers"
        try:
            for _ in range(20):
                link.sendall(b"x" * (PHOTO // 20))
            seen = [status()]
            link.sendall(b"GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            return seen + [status()]
        except OSError as lost:
            return type(lost).__name__


@pytest.mark.parametrize("http", HTTP)
def test_a_client_that_uploads_a_photo_to_a_wrong_name_still_sees_the_421(client, monkeypatch, http):
    """The answer comes after the headers. The server receives the rest and discards it: with "connection: close" it would
    hang up instead, and the client would report a lost connection and never show the 421."""
    api_harness.in_process(monkeypatch)
    with served(http) as http_client:
        assert upload(http_client.base_url.port, EVIL) == [421, 200]
