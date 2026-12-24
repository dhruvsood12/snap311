"""serve/citydata.py's requests to DataSF: a redirect is followed only to https on DataSF itself, so the app token
never leaves it, and an oversize answer is refused. Every server here is on loopback."""
import json
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from serve import citydata as C

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = json.loads((ROOT / "contracts" / "context.response.schema.json").read_text(encoding="utf-8"))
LAT, LNG = 37.80124, -122.44770


def _validate(body):
    errs = [e.message for e in Draft202012Validator(SCHEMA).iter_errors(body)]
    assert not errs, errs


@pytest.fixture
def local_server():
    """Starts loopback HTTP servers that answer with reply(path) -> (status, headers, body) and record each request's
    path and X-App-Token."""
    servers = []

    def start(reply):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append((self.path, self.headers.get("X-App-Token")))
                status, headers, body = reply(self.path)
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return f"http://127.0.0.1:{server.server_address[1]}", seen

    yield start
    for server in servers:
        server.shutdown()
        server.server_close()


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1"])
def test_a_redirect_off_datasf_is_refused_and_never_sends_the_app_token(monkeypatch, local_server, host):
    monkeypatch.setenv("SODA_APP_TOKEN", "dummy-test-token")
    sink, sink_seen = local_server(lambda path: (200, {}, b"[]"))
    target = sink.replace("127.0.0.1", host) + "/elsewhere"
    redirector, redirector_seen = local_server(lambda path: (302, {"Location": target}, b""))
    monkeypatch.setattr(C, "API", f"{redirector}/resource/vw6y-z8j6.json")
    with pytest.raises(urllib.error.HTTPError) as refused:
        C._soql({"$limit": 1}, 2)
    assert refused.value.code == 302
    assert [token for _, token in redirector_seen] == [None]
    assert sink_seen == []


def test_the_redirect_guard_follows_only_https_on_datasf_itself():
    handler = C._SameHostRedirect()
    req = urllib.request.Request(f"{C.API}?%24limit=1", headers={"X-App-Token": "dummy-test-token"})
    for target in ("https://evil.example/resource/vw6y-z8j6.json", "http://data.sf.gov/resource/vw6y-z8j6.json",
                   "https://data.sf.gov.evil.example/x", "//evil.example/x", "https://data.sf.gov:8443/x",
                   "https://data.sf.gov:bad/x", "ftp://data.sf.gov/x"):
        assert handler.redirect_request(req, None, 302, "Found", {}, target) is None, target
    same = handler.redirect_request(req, None, 302, "Found", {}, "/resource/vw6y-z8j6.json?%24limit=2")
    assert same is not None and urllib.parse.urlsplit(same.full_url).hostname == "data.sf.gov"
    assert same.get_header("X-app-token") == "dummy-test-token"
    assert any(isinstance(h, C._SameHostRedirect) for h in C._OPENER.handlers)
    assert not any(type(h) is urllib.request.HTTPRedirectHandler for h in C._OPENER.handlers)


def test_a_query_whose_watchdog_cannot_start_leaves_its_url_in_no_cache(monkeypatch):
    """Every request leaves its URL, with the point in it, in urllib.parse's cache of split URLs, and _soql clears that
    cache when the query ends. A query that can't start its watchdog's thread has no such end, so it must not have
    built its request yet. The first count shows that a request still reaches the cache this test looks at."""
    def boom(self):
        raise RuntimeError("can't start new thread")

    cached = urllib.parse.urlsplit.cache_info
    urllib.parse.clear_cache()
    urllib.request.Request(C.API)
    assert cached().currsize == 1, "a request's URL is no longer kept in this cache: find where Python keeps it"
    urllib.parse.clear_cache()
    with monkeypatch.context() as mp:
        mp.setattr(threading.Thread, "start", boom)
        with pytest.raises(RuntimeError, match="can't start new thread"):
            C._soql({"$where": f"within_circle(point, {LAT}, {LNG}, 75)", "$limit": 1}, 2)
    assert cached().currsize == 0, "the URL of a query that never started, with its point, is still in the cache"


def _rows_of_size(n_bytes):
    return b"[" + b",".join([b"{}"] * (n_bytes // 3 + 1)) + b"]"


def test_an_oversize_datasf_answer_is_refused_and_the_context_is_unchecked(monkeypatch, local_server, tmp_path):
    big = _rows_of_size(C.MAX_RESPONSE_BYTES + 10)
    assert len(big) > C.MAX_RESPONSE_BYTES
    base, _ = local_server(lambda path: (200, {"Content-Type": "application/json"}, big))
    monkeypatch.setattr(C, "API", f"{base}/resource/vw6y-z8j6.json")
    with pytest.raises(ValueError, match="larger than"):
        C._soql({"$limit": 50}, 2)
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "none.json")
    monkeypatch.setattr(C, "_refresh_async", lambda label: None)
    body = C.get_context("graffiti", LAT, LNG)
    _validate(body)
    assert body["nearby_checked"] is False and body["nearby_open"] == [] and body["address"] is None


def test_the_fix_time_page_may_be_larger_than_a_live_answer_but_is_capped_too(monkeypatch, local_server):
    size = {"bytes": C.MAX_RESPONSE_BYTES + 10}
    base, _ = local_server(lambda path: (200, {}, _rows_of_size(size["bytes"])))
    monkeypatch.setattr(C, "API", f"{base}/resource/vw6y-z8j6.json")
    assert len(C._soql({"$limit": C.FIX_PAGE}, 5)) == size["bytes"] // 3 + 1
    size["bytes"] = C.MAX_STATS_RESPONSE_BYTES + 10
    with pytest.raises(ValueError, match="larger than"):
        C._soql({"$limit": C.FIX_PAGE}, 5)


@pytest.mark.parametrize("limit,cap", [(50, "MAX_RESPONSE_BYTES"), ("FIX_PAGE", "MAX_STATS_RESPONSE_BYTES")])
def test_the_read_itself_stops_at_the_cap(monkeypatch, limit, cap):
    import io

    cap = getattr(C, cap)
    limit = getattr(C, limit) if isinstance(limit, str) else limit
    reads = []

    class Answer(io.BytesIO):
        def read(self, size=-1):
            reads.append(size)
            return super().read(size)

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    monkeypatch.setattr(C, "_urlopen", lambda req, timeout: Answer(b"[" + b"0," * (cap // 2 + 1) + b"0]"))
    with pytest.raises(ValueError, match="larger than"):
        C._soql({"$limit": limit}, 2)
    assert reads and all(size is not None and 0 <= size <= cap + 1 for size in reads), reads
