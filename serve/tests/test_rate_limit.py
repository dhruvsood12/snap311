"""The per-client rate limit on /classify, /context, /jurisdiction and /report: a token bucket per endpoint and socket
peer address, refused with 429 before the request is read. conftest.py lifts the limits for every other test; these
tests set them, or use the defaults."""
import asyncio
import json
import sys
import threading
import time
import types
from collections import OrderedDict

import pytest
from fastapi.testclient import TestClient

from serve.tests import test_contracts
from serve.tests.test_contracts import EXAMPLES, jpeg

client = test_contracts.client
LIMIT_ENV = {"/classify": "RATE_LIMIT_CLASSIFY", "/context": "RATE_LIMIT_CONTEXT", "/jurisdiction": "RATE_LIMIT_JURISDICTION"}
REPORT_ENV = "RATE_LIMIT_REPORT"
RATE_LIMITED = {"error": "rate_limited", "detail": "too many requests, try again shortly"}
SF = {"lat": 37.8023, "lng": -122.4486}


@pytest.fixture(autouse=True)
def boundaries(monkeypatch, tmp_path):
    from serve.geo import resolver
    from serve.tests.test_resolver import install, synthetic_collection

    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    yield
    resolver.reset()


@pytest.fixture()
def defaults(monkeypatch):
    for name in (*LIMIT_ENV.values(), REPORT_ENV):
        monkeypatch.delenv(name, raising=False)


def call(c, path):
    if path == "/classify":
        return c.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}, data={k: str(v) for k, v in SF.items()})
    if path == "/context":
        return c.get("/context", params={"label": "graffiti", **SF})
    return c.get("/jurisdiction", params=SF)


def phone_run(c):
    """One capture, result, map and report run, call for call as the app makes it. Capture: POST /classify
    (mobile/src/app/result.tsx) and GET /jurisdiction (mobile/src/jurisdiction.ts). Result: GET /context for the
    top label, once more for each of the other two top-3 labels the person opens, and one retry. Map: Convex only,
    no call to this API. Report: POST /report."""
    codes = []
    r = c.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}, data={k: str(v) for k, v in SF.items()})
    codes.append(("/classify", r.status_code))
    classification = r.json()
    codes.append(("/jurisdiction", c.get("/jurisdiction", params=SF).status_code))
    labels = [k["label"] for k in classification["top_k"]]
    for label in labels + labels[:1]:
        codes.append(("/context", c.get("/context", params={"label": label, **SF}).status_code))
    body = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": classification, "language": "en",
            "chosen_label": labels[0], "location": {**SF, "address": None}}
    codes.append(("/report", c.post("/report", json=body).status_code))
    return codes


def test_three_full_phone_runs_in_a_minute_never_see_a_429_with_the_defaults(client, defaults):
    import serve.app as appmod

    codes = [code for _ in range(3) for code in phone_run(client)]
    assert [path for path, status in codes if status == 429] == []
    assert {path for path, _ in codes} == {"/classify", "/jurisdiction", "/context", "/report"}
    used = {path: sum(1 for p, _ in codes if p == path) for path in (*LIMIT_ENV, "/report")}
    assert all(used[path] < appmod._per_minute(path) for path in used), used
    assert used["/report"] * 3 <= appmod._per_minute("/report"), used


def test_the_defaults_are_generous_and_follow_the_environment(defaults, monkeypatch):
    import serve.app as appmod

    assert {path: appmod._per_minute(path) for path in LIMIT_ENV} == {"/classify": 30, "/context": 30,
                                                                     "/jurisdiction": 60}
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "7")
    assert appmod._per_minute("/context") == 7
    for bad in ("", "abc", "0", "-3", "1.5"):
        monkeypatch.setenv("RATE_LIMIT_CONTEXT", bad)
        assert appmod._per_minute("/context") == 30, bad


@pytest.mark.parametrize("path", sorted(LIMIT_ENV))
def test_each_endpoint_answers_429_past_its_limit_with_the_error_shape(client, monkeypatch, path):
    monkeypatch.setenv(LIMIT_ENV[path], "3")
    codes = [call(client, path).status_code for _ in range(3)]
    assert codes == [200, 200, 200]
    r = call(client, path)
    assert r.status_code == 429 and r.json() == RATE_LIMITED
    assert int(r.headers["retry-after"]) >= 1
    others = [p for p in LIMIT_ENV if p != path]
    assert all(call(client, p).status_code == 200 for p in others)
    assert client.get("/health").status_code == 200


def test_the_limit_is_keyed_on_the_socket_peer_and_never_on_a_header(client, monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "2")
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    spoofed = [{"X-Forwarded-For": "10.0.0.1"}, {"cf-connecting-ip": "10.0.0.2"}, {"X-Real-IP": "10.0.0.3"},
               {"Forwarded": "for=10.0.0.4"}]
    codes = [client.get("/jurisdiction", params=SF, headers=h).status_code for h in spoofed]
    assert codes == [200, 200, 429, 429]
    other = TestClient(appmod.app, client=("198.51.100.7", 50000))
    assert other.get("/jurisdiction", params=SF).status_code == 200
    assert client.get("/jurisdiction", params=SF).status_code == 429


def jurisdiction_from(host, c=None):
    import serve.app as appmod

    return (c or TestClient(appmod.app, client=(host, 50000))).get("/jurisdiction", params=SF).status_code


def test_ipv6_addresses_rotated_within_one_64_share_a_bucket(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "2")
    rotated = [jurisdiction_from(f"2001:db8:1:2::{i:x}") for i in range(1, 9)]
    assert rotated == [200, 200] + [429] * 6
    assert jurisdiction_from("2001:db8:1:2:ffff:ffff:ffff:ffff") == 429


def test_one_address_spelled_any_way_shares_a_bucket(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "2")
    assert [jurisdiction_from(h) for h in ("203.0.113.7", "::ffff:203.0.113.7", "::ffff:cb00:7107")] == [200, 200, 429]
    spellings = ("2001:db8::7", "2001:DB8::7", "2001:db8:0:0:0:0:0:7", "2001:0db8::0007")
    assert [jurisdiction_from(h) for h in spellings] == [200, 200, 429, 429]


def test_different_64s_and_different_ipv4_addresses_do_not_share(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "1")
    hosts = ("2001:db8:1:2::1", "2001:db8:1:3::1", "2001:db8:2:2::1", "203.0.113.7", "203.0.113.8")
    assert [jurisdiction_from(h) for h in hosts] == [200] * len(hosts)
    assert [jurisdiction_from(h) for h in hosts] == [429] * len(hosts)


@pytest.mark.parametrize("host", ["not-an-ip", "", "[2001:db8::7]:443", "203.0.113.7:443", "999.1.1.1", "testclient"])
def test_a_peer_that_is_not_an_ip_address_is_keyed_on_the_string_as_given(monkeypatch, host):
    import serve.app as appmod

    assert appmod._client_key(host) == host
    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "2")
    c = TestClient(appmod.app, client=(host, 50000))
    assert [jurisdiction_from(host, c) for _ in range(3)] == [200, 200, 429]
    assert jurisdiction_from("203.0.113.200") == 200


def test_a_server_behind_a_root_path_is_still_limited(client, monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "2")
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "1")
    c = TestClient(appmod.app, root_path="/api")
    assert [c.get("/api/jurisdiction", params=SF).status_code for _ in range(3)] == [200, 200, 429]
    assert [c.get("/api/context", params={"label": "graffiti", **SF}).status_code for _ in range(2)] == [200, 429]
    assert appmod._route_path({"path": "/apix/context", "root_path": "/api"}) == "/apix/context"
    assert appmod._route_path({"path": "/context", "root_path": "/api"}) == "/context"


@pytest.mark.parametrize("digits", [309, 400, 4000])
def test_a_huge_limit_in_the_environment_falls_back_to_the_default_with_a_warning(client, monkeypatch, caplog, digits):
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_rate_env_warned", set())
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "9" * digits)
    with caplog.at_level("WARNING", logger="snap311"):
        assert appmod._per_minute("/context") == 30
        assert [call(client, "/context").status_code for _ in range(3)] == [200] * 3
    warned = [r for r in caplog.records if "RATE_LIMIT_CONTEXT" in r.getMessage()]
    assert len(warned) == 1 and "using 30" in warned[0].getMessage()
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", str(appmod.RATE_LIMIT_MAX + 1))
    assert appmod._per_minute("/context") == 30
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", str(appmod.RATE_LIMIT_MAX))
    assert appmod._per_minute("/context") == appmod.RATE_LIMIT_MAX


def test_the_bucket_refills_at_the_per_minute_rate(client, monkeypatch):
    import serve.app as appmod

    now = [1000.0]
    monkeypatch.setattr(appmod, "_clock", lambda: now[0])
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "6")
    assert [call(client, "/context").status_code for _ in range(7)] == [200] * 6 + [429]
    now[0] += 9.0
    assert call(client, "/context").status_code == 429
    now[0] += 1.1
    assert call(client, "/context").status_code == 200
    assert call(client, "/context").status_code == 429
    now[0] += 120.0
    assert [call(client, "/context").status_code for _ in range(7)] == [200] * 6 + [429]


def test_a_limited_request_is_refused_before_its_body_is_read_or_the_app_runs(monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_CLASSIFY", "1")
    reached, received, sent = [], [], []

    async def inner(scope, receive, send):
        reached.append(scope["path"])
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"{}"})

    async def receive():
        received.append(1)
        return {"type": "http.request", "body": b"x" * 1024, "more_body": False}

    async def send(message):
        sent.append(message)

    limiter = appmod.ClientRateLimit(inner)
    scope = {"type": "http", "method": "POST", "path": "/classify", "client": ("203.0.113.9", 4321),
             "headers": [(b"content-type", b"multipart/form-data; boundary=x")], "query_string": b""}
    asyncio.run(limiter(dict(scope), receive, send))
    asyncio.run(limiter(dict(scope), receive, send))
    assert reached == ["/classify"] and received == []
    assert sent[2]["status"] == 429 and json.loads(sent[3]["body"]) == RATE_LIMITED


def test_the_limiter_runs_before_the_body_cap_so_a_limited_client_is_refused_unread(monkeypatch):
    import serve.app as appmod

    order = [m.cls for m in appmod.app.user_middleware]
    assert order.index(appmod.ClientRateLimit) < order.index(appmod.BodySizeLimit)
    monkeypatch.setenv("RATE_LIMIT_CLASSIFY", "1")
    host = "203.0.113.11"
    appmod._rate_buckets["/classify"][host] = (0.0, appmod._clock())
    sent = []

    async def receive():
        raise AssertionError("a limited request's body was read")

    async def send(message):
        sent.append(message)

    too_big = str(appmod.MAX_BODY_BYTES + 1).encode()
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
             "path": "/classify", "raw_path": b"/classify", "root_path": "", "query_string": b"",
             "headers": [(b"host", b"localhost"), (b"content-length", too_big),
                         (b"content-type", b"multipart/form-data; boundary=x")],
             "client": (host, 4321), "server": ("t", 80)}
    asyncio.run(appmod.app(scope, receive, send))
    assert sent[0]["status"] == 429 and json.loads(sent[1]["body"]) == RATE_LIMITED


@pytest.mark.parametrize("per_minute, retry_after", [(120, "1"), (600, "1"), (40, "2"), (30, "2"), (7, "9")])
def test_retry_after_is_the_wait_rounded_up_to_whole_seconds(client, monkeypatch, per_minute, retry_after):
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_clock", lambda: 3000.0)
    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", str(per_minute))
    appmod._rate_buckets["/jurisdiction"]["testclient"] = (0.0, 3000.0)
    r = call(client, "/jurisdiction")
    assert r.status_code == 429 and r.headers["retry-after"] == retry_after


def test_a_rate_limited_context_call_never_takes_a_city_slot(client, monkeypatch):
    """The limiter answers before /context resolves the point, so a client past its budget never asks for its city's
    lane or holds one of its slots, and those slots stay free for everyone else."""
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "2")
    gate, started = threading.Event(), []

    def held(label, lat, lng):
        started.append(label)
        gate.wait(10)
        return {**json.loads((EXAMPLES / "context.response.json").read_text()), "label": label}

    citydata = types.ModuleType("serve.citydata")
    citydata.get_context = held
    citydata.warm_cache = lambda: None
    monkeypatch.setitem(sys.modules, "serve.citydata", citydata)
    asked, lane = [], appmod._lane
    monkeypatch.setattr(appmod, "_lane", lambda pack_id: asked.append(pack_id) or lane(pack_id))
    slots = appmod._lanes["sf"]._slots
    free = slots._value
    codes = []
    burst = [threading.Thread(target=lambda: codes.append(call(client, "/context").status_code)) for _ in range(8)]
    try:
        for t in burst:
            t.start()
        deadline = time.monotonic() + 5
        while (len(started) < 2 or len(codes) < 6) and time.monotonic() < deadline:
            time.sleep(0.01)
        refused, in_use = sorted(codes), free - slots._value
    finally:
        gate.set()
        for t in burst:
            t.join(15)
    assert refused == [429] * 6 and in_use == 2 and len(started) == 2
    assert asked == ["sf", "sf"]
    assert sorted(codes) == [200, 200] + [429] * 6 and slots._value == free


def test_preflights_and_other_paths_are_not_counted(client, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "1")
    preflight = {"Origin": "http://localhost:8081", "Access-Control-Request-Method": "GET"}
    assert all(client.options("/context", headers=preflight).status_code == 405 for _ in range(3))
    assert all(client.get("/health").status_code == 200 for _ in range(3))
    assert [call(client, "/context").status_code for _ in range(2)] == [200, 429]


def test_idle_client_buckets_are_dropped(client, monkeypatch):
    import serve.app as appmod

    now = [5000.0]
    monkeypatch.setattr(appmod, "_clock", lambda: now[0])
    for i in range(300):
        for path in ("/context", "/report"):
            appmod._rate_buckets[path][f"10.9.{i // 256}.{i % 256}"] = (0.0, now[0] - 61.0)
    assert call(client, "/context").status_code == 200
    assert list(appmod._rate_buckets["/context"]) == ["testclient"] and not appmod._rate_buckets["/report"]


def test_report_keeps_its_own_limits(client, monkeypatch):
    for name in LIMIT_ENV.values():
        monkeypatch.setenv(name, "1")
    body = json.loads((EXAMPLES / "classify.response.json").read_text())
    report = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": body, "language": "en"}
    assert [client.post("/report", json=report).status_code for _ in range(3)] == [200, 200, 200]


LA_POINT = {"lat": 37.2, "lng": -121.2}


def report_body(location):
    classification = json.loads((EXAMPLES / "classify.response.json").read_text())
    return {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": classification, "language": "en",
            "location": {**location, "address": None}}


def test_the_report_bucket_default_is_generous_and_follows_the_environment(defaults, monkeypatch):
    import serve.app as appmod

    per_ip_10_minutes = {name: default for name, default, _ in appmod.REPORT_LIMIT_DEFAULTS}["REPORT_LIMIT_PER_IP"]
    assert appmod._per_minute("/report") == 10 > per_ip_10_minutes
    assert {path: appmod._per_minute(path) for path in LIMIT_ENV} == {"/classify": 30, "/context": 30,
                                                                     "/jurisdiction": 60}
    monkeypatch.setenv(REPORT_ENV, "4")
    assert appmod._per_minute("/report") == 4
    for bad in ("", "abc", "0", "-3", "1.5"):
        monkeypatch.setenv(REPORT_ENV, bad)
        assert appmod._per_minute("/report") == 10, bad


def test_report_answers_429_past_its_bucket_and_the_refusal_spends_no_report_budget(client, monkeypatch):
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_clock", lambda: 7000.0)
    monkeypatch.setenv(REPORT_ENV, "3")
    assert [client.post("/report", json=report_body(SF)).status_code for _ in range(3)] == [200, 200, 200]
    assert len(appmod._report_hits["ip:testclient"]) == 3
    r = client.post("/report", json=report_body(SF))
    assert r.status_code == 429 and r.json() == RATE_LIMITED and r.headers["retry-after"] == "20"
    assert len(appmod._report_hits["ip:testclient"]) == 3
    assert all(call(client, path).status_code == 200 for path in LIMIT_ENV)


@pytest.mark.parametrize("kind, answer", [("invalid body", 400), ("city not open yet", 503)])
def test_the_issue_250_probe_meets_429_after_the_default_bucket(client, defaults, monkeypatch, kind, answer):
    """Issue #250's probe, 30 calls in place of 60: an invalid body (400) and a point in a city /report has not opened
    (503) used to answer every call, with no count. Now the 11th in a minute is a 429."""
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_clock", lambda: 8000.0)
    monkeypatch.delenv("REPORT_V2_CITIES", raising=False)
    body = {} if kind == "invalid body" else report_body(LA_POINT)
    codes = [client.post("/report", json=body).status_code for _ in range(30)]
    assert codes == [answer] * 10 + [429] * 20


def test_a_report_past_its_bucket_is_refused_before_its_body_is_read_or_parsed(client, monkeypatch):
    """A client past its /report bucket streams a 10 MB JSON body of five million values, which the server would
    read, parse and check. The 429 comes before the server asks for its first byte, so none of it is read or parsed
    and the endpoint never runs."""
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_clock", lambda: 9000.0)
    monkeypatch.setenv(REPORT_ENV, "1")
    appmod._rate_buckets["/report"]["testclient"] = (0.0, 9000.0)
    checked, pulled = [], []
    monkeypatch.setattr(appmod, "_report_request_problem", lambda body: checked.append(1) or (400, "checked"))
    pieces = [b'{"pad": [', *[b"0," * (1 << 19)] * 10, b"0]}"]
    assert sum(map(len, pieces)) < appmod.MAX_BODY_BYTES

    def expensive():
        for piece in pieces:
            pulled.append(len(piece))
            yield piece

    r = client.post("/report", content=expensive(), headers={"content-type": "application/json"})
    assert r.status_code == 429 and r.json() == RATE_LIMITED
    assert pulled == [] and checked == []


def report_from(client_ip, c, body=None):
    return c.post("/report", json=body or {}, headers={"cf-connecting-ip": client_ip}).status_code


def test_behind_the_tunnel_without_proxy_headers_each_client_has_its_own_report_bucket(client, monkeypatch):
    """Issue #276: with TRUST_CF_CONNECTING_IP=1 and uvicorn's --no-proxy-headers, every request has the tunnel's
    socket peer. One client's cheap invalid calls used to empty the one /report bucket for everybody."""
    monkeypatch.setenv(REPORT_ENV, "2")
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    assert [report_from("203.0.113.7", client) for _ in range(4)] == [400, 400, 429, 429]
    assert report_from("198.51.100.9", client, report_body(SF)) == 200
    assert [report_from(f"2001:db8:1:2::{i}", client) for i in range(1, 4)] == [400, 400, 429]
    assert [report_from(junk, client) for junk in ("junk-1", "junk-2", "junk-3", "")] == [400, 400, 429, 429]


def test_without_trust_cf_connecting_ip_the_report_bucket_reads_no_header(client, monkeypatch):
    monkeypatch.setenv(REPORT_ENV, "2")
    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    assert [report_from(f"203.0.113.{i}", client) for i in range(1, 5)] == [400, 400, 429, 429]


def through_the_limiter(scopes):
    """Runs each scope through ClientRateLimit on its own, with no app behind it: True where it was let through."""
    import serve.app as appmod

    reached, out = [], []

    async def inner(scope, receive, send):
        reached.append(scope)

    async def send(message):
        pass

    async def run():
        for scope in scopes:
            before = len(reached)
            await appmod.ClientRateLimit(inner)(scope, None, send)
            out.append(len(reached) > before)

    asyncio.run(run())
    return out


def limiter_scope(path, client, cf=None):
    return {"type": "http", "method": "POST" if path in ("/report", "/classify") else "GET", "path": path, "client": client,
            "headers": [(b"cf-connecting-ip", cf.encode())] if cf else [], "query_string": b""}


def test_forged_report_addresses_never_reset_another_endpoints_limit(client, monkeypatch):
    """With TRUST_CF_CONNECTING_IP=1 on a server that can be reached directly, one peer can forge more addresses on
    /report than a store holds. They may push each other out, but never a client's bucket on another endpoint."""
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_clock", lambda: 6000.0)
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    for name in LIMIT_ENV.values():
        monkeypatch.setenv(name, "1")
    assert {path: call(client, path).status_code for path in LIMIT_ENV} == dict.fromkeys(LIMIT_ENV, 200)
    forged = [limiter_scope("/report", ("198.51.100.66", 1), in_own_64(i)) for i in range(CAP + 5)]
    assert all(through_the_limiter(forged))
    assert {path: call(client, path).status_code for path in LIMIT_ENV} == dict.fromkeys(LIMIT_ENV, 429)
    assert len(appmod._rate_buckets["/report"]) == CAP


@pytest.mark.parametrize("trusted", ["1", "0"])
def test_requests_with_no_client_address_share_one_bucket_on_each_endpoint(monkeypatch, trusted):
    import serve.app as appmod

    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", trusted)
    for path in (*LIMIT_ENV, "/report"):
        monkeypatch.setenv({**LIMIT_ENV, "/report": REPORT_ENV}[path], "2")
        assert through_the_limiter([limiter_scope(path, None)] * 4) == [True, True, False, False], path
        assert list(appmod._rate_buckets[path]) == ["?"], path


def test_a_report_past_its_bucket_makes_no_city_call_and_no_write_report_call(client, monkeypatch):
    city, wrote = [], []
    get_context, write_report = sys.modules["serve.citydata"].get_context, sys.modules["serve.claude_report"].write_report
    monkeypatch.setattr(sys.modules["serve.citydata"], "get_context",
                        lambda *where: city.append(where) or get_context(*where))
    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report",
                        lambda body, context=None: wrote.append(1) or write_report(body, context=context))
    monkeypatch.setenv(REPORT_ENV, "1")
    assert client.post("/report", json=report_body(SF)).status_code == 200
    assert (len(city), len(wrote)) == (1, 1)
    assert [client.post("/report", json=report_body(SF)).status_code for _ in range(3)] == [429] * 3
    assert (len(city), len(wrote)) == (1, 1)


def test_a_report_past_its_bucket_has_none_of_its_bytes_read_by_the_app(client, monkeypatch):
    """Raw ASGI, since TestClient reads a streamed body whole: receive hands the app one piece at a time and counts
    what it took. The first report is read to its end, and the second, past the bucket, gives up no byte."""
    import serve.app as appmod

    monkeypatch.setenv(REPORT_ENV, "1")
    data = json.dumps(report_body(SF)).encode()
    pieces = [data[i:i + 64] for i in range(0, len(data), 64)]

    def post():
        left, taken, sent = list(pieces), [], []

        async def receive():
            if not left:
                return {"type": "http.disconnect"}
            piece = left.pop(0)
            taken.append(len(piece))
            return {"type": "http.request", "body": piece, "more_body": bool(left)}

        async def send(message):
            sent.append(message)

        scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
                 "path": "/report", "raw_path": b"/report", "root_path": "", "query_string": b"",
                 "headers": [(b"host", b"localhost"), (b"content-type", b"application/json")],
                 "client": ("203.0.113.21", 4321), "server": ("t", 80)}
        asyncio.run(appmod.app(scope, receive, send))
        return sent[0]["status"], sum(taken)

    assert len(pieces) > 1
    assert [post(), post()] == [(200, len(data)), (429, 0)]


CAP = 4096
MANY = 20_000


def in_own_64(i):
    """The i-th of many IPv6 addresses, each in a /64 of its own, so each is a client of its own."""
    return f"2001:db8:{i >> 16:x}:{i & 0xffff:x}::1"


def _many_addresses(fn, budget_s=20.0):
    """Calls fn(address) for MANY IPv6 addresses, nearly five times CAP, each in its own /64; the number of calls made.
    budget_s only stops a loop that has run away. How much of the map a call touches is counted below, not timed."""
    deadline = time.monotonic() + budget_s
    for i in range(MANY):
        fn(in_own_64(i))
        if time.monotonic() > deadline:
            return i + 1
    return MANY


def _report_request(host):
    return types.SimpleNamespace(client=types.SimpleNamespace(host=host), headers={})


@pytest.fixture()
def reports_unlimited_overall(monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("REPORT_LIMIT_GLOBAL", str(10 ** 9))
    monkeypatch.setenv("REPORT_LIMIT_DAILY", str(10 ** 9))
    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "1")
    appmod._report_hits.clear()
    yield
    appmod._report_hits.clear()


def test_many_addresses_keep_the_rate_buckets_at_the_cap():
    import serve.app as appmod

    calls = _many_addresses(lambda host: appmod._rate_wait("/context", host))
    assert calls == MANY and len(appmod._rate_buckets["/context"]) <= CAP


def test_many_addresses_keep_the_report_counters_at_the_cap(reports_unlimited_overall):
    import serve.app as appmod

    calls = _many_addresses(lambda host: appmod._rate_limited(_report_request(host)))
    clients = [k for k in appmod._report_hits if k.startswith("ip:")]
    assert calls == MANY and len(clients) <= CAP
    assert {"hour", "day"} <= set(appmod._report_hits)


TOUCH_BOUND = 32


class _Touches:
    """Mixed in ahead of a map of clients: counts in touched every entry a call reads or writes, each key, value or
    item an iterator yields and each lookup, store, delete, pop or move by key. The count depends on the code path
    alone, never on how fast the machine is, and any scan of the map adds one for each entry it passes.

    It counts the map only. Work on a structure beside it, such as a list of clients scanned on each call, is not
    counted. No wall-clock check is added for that: measured on this Mac, with 4,096 clients a C-speed side-list
    scan made a report check about 2.1 times as slow and a Python loop about 3.1 times, while an unchanged check
    varied from 0.94 to 1.04 times. A bound loose enough for shared CI runners would catch neither."""

    touched = 0

    def _iterate(self, entries):
        for entry in entries:
            self.touched += 1
            yield entry

    def __iter__(self):
        return self._iterate(super().__iter__())

    def __reversed__(self):
        return self._iterate(super().__reversed__())

    def keys(self):
        return self._iterate(super().keys())

    def values(self):
        return self._iterate(super().values())

    def items(self):
        return self._iterate(super().items())

    def __getitem__(self, key):
        self.touched += 1
        return super().__getitem__(key)

    def __setitem__(self, key, value):
        self.touched += 1
        super().__setitem__(key, value)

    def __delitem__(self, key):
        self.touched += 1
        super().__delitem__(key)

    def __contains__(self, key):
        self.touched += 1
        return super().__contains__(key)

    def get(self, key, default=None):
        self.touched += 1
        return super().get(key, default)

    def pop(self, key, *default):
        self.touched += 1
        return super().pop(key, *default)

    def popitem(self, last=True):
        self.touched += 1
        return super().popitem(last=last)

    def move_to_end(self, key, last=True):
        self.touched += 1
        super().move_to_end(key, last=last)

    def setdefault(self, key, default=None):
        self.touched += 1
        return super().setdefault(key, default)


def touching(base):
    return type(f"Touching{base.__name__}", (_Touches, base), {})()


def _touches(clients, fn, hosts):
    """Entries of clients that fn(host) touched, one count per host."""
    out = []
    for host in hosts:
        clients.touched = 0
        fn(host)
        out.append(clients.touched)
    return out


def _few_then_full(clients, fn):
    """(touches a call with a few hundred clients, with CAP clients), each for 200 new clients."""
    few = _touches(clients, fn, [f"198.19.0.{i}" for i in range(200)])
    for i in range(CAP):
        fn(f"198.18.{i // 256}.{i % 256}")
    full = _touches(clients, fn, [in_own_64(i) for i in range(200)])
    return few, full


def test_a_request_touches_the_same_few_buckets_with_the_buckets_full(monkeypatch):
    """Counted, not timed: a request touches the same few entries of the bucket map with 200 buckets kept or CAP
    kept, never more than TOUCH_BOUND. A request that scanned the map would touch thousands (_Touches has the
    limits)."""
    import serve.app as appmod

    buckets = touching(OrderedDict)
    monkeypatch.setattr(appmod, "_rate_buckets", {"/context": buckets})
    monkeypatch.setattr(appmod, "_clock", lambda: 10_000.0)
    few, full = _few_then_full(buckets, lambda host: appmod._rate_wait("/context", host))
    assert len(buckets) == CAP
    assert 0 < max(few) <= TOUCH_BOUND and 0 < max(full) <= TOUCH_BOUND, (max(few), max(full))


def test_a_report_check_touches_the_same_few_counters_with_the_counters_full(reports_unlimited_overall, monkeypatch):
    """Counted, not timed: a report check touches the same few entries of the counter map with 200 clients kept or
    CAP kept, never more than TOUCH_BOUND. A check that scanned the map would touch thousands (_Touches has the
    limits)."""
    import serve.app as appmod

    counters = touching(appmod._Counters)
    monkeypatch.setattr(appmod, "_report_hits", counters)
    few, full = _few_then_full(counters, lambda host: appmod._rate_limited(_report_request(host)))
    assert len([k for k in dict.keys(counters) if k.startswith("ip:")]) == CAP
    assert 0 < max(few) <= TOUCH_BOUND and 0 < max(full) <= TOUCH_BOUND, (max(few), max(full))


def test_an_evicted_address_simply_gets_a_fresh_bucket(monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "1")
    assert appmod._rate_wait("/context", "203.0.113.5") == 0
    assert appmod._rate_wait("/context", "203.0.113.5") > 0
    for i in range(CAP):
        appmod._rate_wait("/context", in_own_64(i))
    assert "203.0.113.5" not in appmod._rate_buckets["/context"]
    assert appmod._rate_wait("/context", "203.0.113.5") == 0
    assert appmod._rate_wait("/context", "203.0.113.5") > 0


def test_an_evicted_report_client_simply_gets_a_fresh_counter(reports_unlimited_overall):
    import serve.app as appmod

    assert appmod._rate_limited(_report_request("203.0.113.5")) is False
    assert appmod._rate_limited(_report_request("203.0.113.5")) is True
    for i in range(CAP):
        appmod._rate_limited(_report_request(in_own_64(i)))
    assert "ip:203.0.113.5" not in appmod._report_hits
    assert appmod._rate_limited(_report_request("203.0.113.5")) is False
    assert appmod._rate_limited(_report_request("203.0.113.5")) is True


def test_the_idle_sweep_runs_at_most_once_every_few_seconds(monkeypatch):
    import serve.app as appmod

    now = [10_000.0]
    monkeypatch.setattr(appmod, "_clock", lambda: now[0])

    def idle(prefix):
        for i in range(50):
            appmod._rate_buckets["/context"][f"{prefix}.{i}"] = (0.0, now[0] - 61.0)

    def left(prefix):
        return sum(1 for host in appmod._rate_buckets["/context"] if host.startswith(prefix))

    appmod._rate_buckets.clear()
    idle("10.1")
    appmod._rate_wait("/context", "203.0.113.1")
    assert left("10.1") == 0
    idle("10.2")
    appmod._rate_buckets["/context"].move_to_end("203.0.113.1")
    now[0] += appmod.IDLE_SWEEP_EVERY_S / 2
    appmod._rate_wait("/context", "203.0.113.1")
    assert left("10.2") == 50
    now[0] += appmod.IDLE_SWEEP_EVERY_S
    appmod._rate_wait("/context", "203.0.113.1")
    assert left("10.2") == 0


def test_the_report_idle_sweep_runs_at_most_once_every_few_seconds(reports_unlimited_overall, monkeypatch):
    import serve.app as appmod

    now = [20_000.0]
    monkeypatch.setattr(appmod, "_clock", lambda: now[0])
    window = appmod.REPORT_PER_IP_KEEP_S

    def idle(prefix):
        for i in range(50):
            appmod._report_hits[f"ip:{prefix}.{i}"] = appmod.deque([now[0] - window - 1])
        appmod._report_hits.move_to_end("ip:203.0.113.1", last=False)
        for key in (f"ip:{prefix}.{i}" for i in reversed(range(50))):
            appmod._report_hits.move_to_end(key, last=False)

    def left(prefix):
        return sum(1 for key in appmod._report_hits if key.startswith(f"ip:{prefix}."))

    appmod._rate_limited(_report_request("203.0.113.1"))
    idle("10.1")
    now[0] += appmod.IDLE_SWEEP_EVERY_S
    appmod._rate_limited(_report_request("203.0.113.1"))
    assert left("10.1") == 0
    idle("10.2")
    now[0] += appmod.IDLE_SWEEP_EVERY_S / 2
    appmod._rate_limited(_report_request("203.0.113.1"))
    assert left("10.2") == 50
    now[0] += appmod.IDLE_SWEEP_EVERY_S
    appmod._rate_limited(_report_request("203.0.113.1"))
    assert left("10.2") == 0 and {"hour", "day", "ip:203.0.113.1"} <= set(appmod._report_hits)


def test_past_the_cap_the_hourly_and_daily_counts_stay_whole_and_enforced(reports_unlimited_overall, monkeypatch):
    import serve.app as appmod

    total = CAP + 50
    monkeypatch.setenv("REPORT_LIMIT_GLOBAL", str(total))
    monkeypatch.setenv("REPORT_LIMIT_DAILY", str(total + 5))
    assert not any(appmod._rate_limited(_report_request(in_own_64(i))) for i in range(total))
    assert sum(1 for key in appmod._report_hits if key.startswith("ip:")) == CAP
    assert len(appmod._report_hits["hour"]) == total and len(appmod._report_hits["day"]) == total
    assert appmod._rate_limited(_report_request("203.0.113.99")) is True
    monkeypatch.setenv("REPORT_LIMIT_GLOBAL", str(10 ** 9))
    allowed = [appmod._rate_limited(_report_request(f"198.51.100.{i}")) for i in range(6)]
    assert allowed == [False] * 5 + [True] and len(appmod._report_hits["day"]) == total + 5


def test_the_trim_drops_only_per_ip_counters_even_with_the_caps_at_the_old_end(reports_unlimited_overall):
    import serve.app as appmod

    hits = appmod._report_hits
    hits["hour"].extend([1.0, 2.0, 3.0])
    hits["day"].extend([1.0, 2.0, 3.0, 4.0])
    for i in range(CAP + 10):
        hits[f"ip:2001:db8::{i:x}"].append(5.0)
    appmod._trim_report_hits()
    assert "hour" in hits and "day" in hits and len(hits) == CAP + 2
    assert list(hits["hour"]) == [1.0, 2.0, 3.0] and list(hits["day"]) == [1.0, 2.0, 3.0, 4.0]
    assert not any(f"ip:2001:db8::{i:x}" in hits for i in range(10)) and f"ip:2001:db8::{CAP + 9:x}" in hits


def test_an_options_request_never_spends_a_token(client, monkeypatch):
    """OPTIONS runs no endpoint and reads no body: every one, a browser's CORS preflight included, is the router's 405.
    Counting it would only take real calls out of the client's budget, so the limiter lets OPTIONS through uncounted."""
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "1")
    assert [client.options("/context").status_code for _ in range(3)] == [405] * 3
    assert "testclient" not in appmod._rate_buckets["/context"]
    reached = []

    async def inner(scope, receive, send):
        reached.append(scope["method"])

    preflight = {"type": "http", "method": "OPTIONS", "path": "/context", "client": ("203.0.113.12", 1),
                 "headers": [(b"origin", b"http://localhost:8081"), (b"access-control-request-method", b"GET")],
                 "query_string": b""}
    for _ in range(3):
        asyncio.run(appmod.ClientRateLimit(inner)(dict(preflight), None, None))
    assert reached == ["OPTIONS"] * 3 and "203.0.113.12" not in appmod._rate_buckets["/context"]
    assert [call(client, "/context").status_code for _ in range(2)] == [200, 429]


def test_report_addresses_rotated_within_one_64_share_one_per_ip_budget(reports_unlimited_overall, monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "2")
    rotated = [appmod._rate_limited(_report_request(f"2001:db8:5:6::{i:x}")) for i in range(1, 9)]
    assert rotated == [False, False] + [True] * 6
    assert appmod._rate_limited(_report_request("2001:db8:5:7::1")) is False
    assert [appmod._rate_limited(_report_request(h)) for h in ("203.0.113.70", "::ffff:203.0.113.70")] == [False, False]
    assert appmod._rate_limited(_report_request("::ffff:cb00:7146")) is True
    assert [k for k in appmod._report_hits if k.startswith("ip:")] == ["ip:2001:db8:5:6::/64", "ip:2001:db8:5:7::/64",
                                                                       "ip:203.0.113.70"]


@pytest.fixture()
def report_clock(monkeypatch):
    """/report's limits at their defaults, empty counters, and a clock the test moves."""
    import serve.app as appmod

    for name in ("REPORT_LIMIT_PER_IP", "REPORT_LIMIT_GLOBAL", "REPORT_LIMIT_DAILY", "REPORT_LIMIT_PER_IP_HOURLY",
                 "REPORT_LIMIT_PER_IP_DAILY"):
        monkeypatch.delenv(name, raising=False)
    now = [50_000.0]
    monkeypatch.setattr(appmod, "_clock", lambda: now[0])
    monkeypatch.setattr(appmod, "_report_swept_at", float("-inf"))
    appmod._report_hits.clear()
    yield now
    appmod._report_hits.clear()


def _an_hour_of_bursts(now, hosts_in_burst, bursts=6):
    """bursts bursts 601 s apart, so all within one hour and each in a fresh 10-minute window. In each, every host
    that hosts_in_burst(burst) lists asks for one report. Returns how many reports were allowed."""
    import serve.app as appmod

    allowed = 0
    for burst in range(bursts):
        if burst:
            now[0] += 601
        allowed += sum(not appmod._rate_limited(_report_request(host)) for host in hosts_in_burst(burst))
    return allowed


def test_one_client_alone_cannot_use_up_the_hourly_report_cap(report_clock):
    import serve.app as appmod

    assert appmod._report_limits()[1] == (30, 3600) and appmod._report_per_ip_hourly(30) == 10
    assert _an_hour_of_bursts(report_clock, lambda burst: ["203.0.113.10"] * 5) == 10
    assert len(appmod._report_hits["hour"]) == 10
    assert appmod._rate_limited(_report_request("198.51.100.1")) is False


def test_three_clients_together_can_use_up_the_hourly_report_cap(report_clock):
    import serve.app as appmod

    hosts = ["203.0.113.11", "203.0.113.12", "2001:db8:9:9::1"]
    assert _an_hour_of_bursts(report_clock, lambda burst: hosts * 5) == 30
    keys = ("ip:203.0.113.11", "ip:203.0.113.12", "ip:2001:db8:9:9::/64")
    assert [len(appmod._report_hits[k]) for k in keys] == [10] * 3
    assert len(appmod._report_hits["hour"]) == 30
    assert appmod._rate_limited(_report_request("198.51.100.2")) is True


def test_addresses_rotated_within_one_64_share_one_hourly_report_budget(report_clock):
    import serve.app as appmod

    rotated = _an_hour_of_bursts(report_clock, lambda burst: [f"2001:db8:7:8::{burst:x}{i:x}" for i in range(5)])
    assert rotated == 10 and [k for k in appmod._report_hits if k.startswith("ip:")] == ["ip:2001:db8:7:8::/64"]
    mapped = _an_hour_of_bursts(report_clock, lambda burst: ["203.0.113.80", "::ffff:203.0.113.80"] * 3)
    assert mapped == 10 and "ip:::ffff:203.0.113.80" not in appmod._report_hits
    assert appmod._rate_limited(_report_request("2001:db8:7:9::1")) is False


def test_a_client_at_its_hourly_report_cap_waits_out_the_hour_even_when_idle(report_clock, monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", "2")
    start = report_clock[0]
    assert [appmod._rate_limited(_report_request("203.0.113.20")) for _ in range(3)] == [False, False, True]
    for at in (601, 1800, 3600):
        report_clock[0] = start + at
        assert appmod._rate_limited(_report_request("203.0.113.20")) is True, at
    report_clock[0] = start + 3601
    assert appmod._rate_limited(_report_request("203.0.113.20")) is False


@pytest.mark.parametrize("global_hourly, expected", [(30, 10), (31, 10), (7, 2), (3, 1), (2, 1), (1, 1), (0, 1)])
def test_the_per_client_hourly_report_cap_is_a_third_of_the_global_one(monkeypatch, global_hourly, expected):
    import serve.app as appmod

    monkeypatch.delenv("REPORT_LIMIT_PER_IP_HOURLY", raising=False)
    assert appmod._report_per_ip_hourly(global_hourly) == expected


def test_the_per_client_hourly_report_cap_follows_the_environment(monkeypatch, caplog):
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_rate_env_warned", set())
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", "4")
    assert appmod._report_per_ip_hourly(30) == 4
    bad = ("0", "-3", "ten", "2.5", str(appmod.RATE_LIMIT_MAX + 1), "9" * 400)
    with caplog.at_level("WARNING", logger="snap311"):
        for raw in bad:
            monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", raw)
            assert [appmod._report_per_ip_hourly(30) for _ in range(2)] == [10, 10]
    warned = [r.getMessage() for r in caplog.records if "REPORT_LIMIT_PER_IP_HOURLY" in r.getMessage()]
    assert len(warned) == len(bad) and all("using 10" in m for m in warned)
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", str(appmod.RATE_LIMIT_MAX))
    assert appmod._report_per_ip_hourly(30) == appmod.RATE_LIMIT_MAX


def _wait(host):
    import serve.app as appmod

    return appmod._report_retry_after(_report_request(host))


def test_retry_after_is_when_the_per_ip_10_minute_cap_frees(report_clock, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", "100")
    start = report_clock[0]
    assert [_wait("203.0.113.30") for _ in range(5)] == [0] * 5
    report_clock[0] = start + 100.25
    assert _wait("203.0.113.30") == 500
    report_clock[0] = start + 600
    assert _wait("203.0.113.30") == 1
    report_clock[0] = start + 601
    assert [_wait("203.0.113.30") for _ in range(5)] == [0] * 5
    report_clock[0] = start + 700
    assert _wait("203.0.113.30") == 502


def test_retry_after_is_when_the_per_ip_hourly_cap_frees(report_clock, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", "2")
    start = report_clock[0]
    assert [_wait("2001:db8:3:4::1"), _wait("2001:db8:3:4::2")] == [0, 0]
    report_clock[0] = start + 100
    assert _wait("2001:db8:3:4::3") == 3501
    report_clock[0] = start + 3600
    assert _wait("2001:db8:3:4::4") == 1
    report_clock[0] = start + 3601
    assert _wait("2001:db8:3:4::5") == 0


def test_retry_after_is_when_the_global_hourly_cap_frees(report_clock, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_GLOBAL", "3")
    start = report_clock[0]
    for i in range(3):
        report_clock[0] = start + 10 * i
        assert _wait(f"198.51.100.{i}") == 0
    report_clock[0] = start + 30
    assert _wait("198.51.100.9") == 3571
    report_clock[0] = start + 3601
    assert _wait("198.51.100.9") == 0


def test_retry_after_is_when_the_daily_cap_frees(report_clock, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_DAILY", "2")
    start = report_clock[0]
    assert [_wait("198.51.100.20"), _wait("198.51.100.21")] == [0, 0]
    report_clock[0] = start + 3700
    assert _wait("198.51.100.22") == 82701


def test_retry_after_waits_for_the_last_of_several_caps_to_free(report_clock, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_HOURLY", "1")
    monkeypatch.setenv("REPORT_LIMIT_DAILY", "1")
    start = report_clock[0]
    assert _wait("203.0.113.40") == 0
    report_clock[0] = start + 10
    assert _wait("203.0.113.40") == 86391


@pytest.mark.parametrize("seconds, words", [(1, "1 second"), (2, "2 seconds"), (119, "119 seconds"),
                                            (120, "2 minutes"), (601, "11 minutes"), (3601, "61 minutes"),
                                            (7199, "120 minutes"), (7200, "2 hours"), (86401, "25 hours")])
def test_how_long(seconds, words):
    import serve.app as appmod

    assert appmod._how_long(seconds) == words


@pytest.mark.parametrize("name, retry_after, words", [("REPORT_LIMIT_PER_IP", "601", "11 minutes"),
                                                      ("REPORT_LIMIT_PER_IP_HOURLY", "3601", "61 minutes"),
                                                      ("REPORT_LIMIT_GLOBAL", "3601", "61 minutes"),
                                                      ("REPORT_LIMIT_DAILY", "86401", "25 hours"),
                                                      ("REPORT_LIMIT_PER_IP_DAILY", "86401", "25 hours")])
def test_report_429_says_how_long_and_sends_retry_after(client, report_clock, monkeypatch, name, retry_after, words):
    monkeypatch.setenv(name, "1")
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    body = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls, "language": "en"}
    first, second = (client.post("/report", json=body) for _ in range(2))
    assert first.status_code == 200 and "retry-after" not in first.headers
    assert second.status_code == 429 and second.headers["retry-after"] == retry_after
    assert second.json() == {"error": "rate_limited", "detail": f"too many reports, try again in {words}"}


def _spaced(clock, hosts, every=361.0):
    """hosts[i] asks for a report every seconds after hosts[i - 1], from the clock's time now; the Retry-After of each,
    0 when it was allowed. At one report every 361 s a client stays under its 10-minute and hourly caps (at most 2 and
    9 earlier reports in their windows), so only a daily limit can refuse it."""
    start = clock[0]
    waits = []
    for i, host in enumerate(hosts):
        clock[0] = start + i * every
        waits.append(_wait(host))
    return waits


def test_one_client_alone_cannot_use_up_the_daily_report_budget(report_clock):
    import serve.app as appmod

    assert appmod._report_limits()[2] == (100, 86400) and appmod._report_per_ip_daily(100) == 33
    waits = _spaced(report_clock, ["203.0.113.50"] * 34)
    assert waits[:33] == [0] * 33 and waits[33] == 74488
    assert len(appmod._report_hits["day"]) == 33 and len(appmod._report_hits["ip:203.0.113.50"]) == 33
    assert _wait("198.51.100.50") == 0 and len(appmod._report_hits["day"]) == 34


def test_retry_after_is_when_the_per_client_daily_share_frees(report_clock, monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("REPORT_LIMIT_DAILY", "6")
    assert appmod._report_per_ip_daily(6) == 2
    start = report_clock[0]
    assert _wait("203.0.113.60") == 0
    report_clock[0] = start + 100.25
    assert _wait("203.0.113.60") == 0
    report_clock[0] = start + 3700
    assert _wait("203.0.113.60") == 82701
    assert _wait("198.51.100.60") == 0
    report_clock[0] = start + 3700 + 82701 - 1
    assert _wait("203.0.113.60") == 1
    report_clock[0] = start + 3700 + 82701
    assert _wait("203.0.113.60") == 0
    assert _wait("203.0.113.60") == 100


def test_addresses_rotated_within_one_64_share_one_daily_report_share(report_clock):
    import serve.app as appmod

    waits = _spaced(report_clock, [f"2001:db8:a:b:{i:x}::1" for i in range(34)])
    assert waits[:33] == [0] * 33 and waits[33] == 74488
    assert [k for k in appmod._report_hits if k.startswith("ip:")] == ["ip:2001:db8:a:b::/64"]
    assert _wait("2001:db8:a:c::1") == 0


def test_an_ipv4_mapped_address_shares_its_ipv4_daily_report_share(report_clock):
    import serve.app as appmod

    spellings = ["203.0.113.90", "::ffff:203.0.113.90", "::ffff:cb00:715a", "0:0:0:0:0:ffff:cb00:715a"]
    waits = _spaced(report_clock, [spellings[i % 4] for i in range(34)])
    assert waits[:33] == [0] * 33 and waits[33] == 74488
    assert [_wait(s) for s in spellings] == [74488] * 4
    assert [k for k in appmod._report_hits if k.startswith("ip:")] == ["ip:203.0.113.90"]


def test_the_daily_report_share_is_keyed_on_the_peer_and_never_on_a_header(report_clock, monkeypatch):
    import serve.app as appmod

    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    monkeypatch.setenv("REPORT_LIMIT_DAILY", "6")

    def from_peer(i):
        headers = {"cf-connecting-ip": f"10.9.0.{i}", "x-forwarded-for": f"10.8.0.{i}", "x-real-ip": f"10.7.0.{i}",
                   "forwarded": f"for=10.6.0.{i}"}
        return types.SimpleNamespace(client=types.SimpleNamespace(host="203.0.113.70"), headers=headers)

    assert [appmod._report_retry_after(from_peer(i)) for i in range(3)] == [0, 0, 86401]
    assert [k for k in appmod._report_hits if k.startswith("ip:")] == ["ip:203.0.113.70"]


def test_the_global_daily_cap_still_holds_across_clients(report_clock):
    """Three clients take their 33 each, round robin one request every 121 s (under the global hourly cap), and each
    is refused its 34th. A fourth client takes the 100th report, and a fifth, which has used nothing, is refused by
    the global daily cap until the first report of the day is more than a day old."""
    import serve.app as appmod

    hosts = ["203.0.113.81", "2001:db8:81::1", "198.51.100.81"] * 34 + ["192.0.2.81", "192.0.2.82"]
    waits = _spaced(report_clock, hosts, every=121.0)
    assert waits == [0] * 99 + [74422] * 3 + [0, 73938]
    assert len(appmod._report_hits["day"]) == 100


@pytest.mark.parametrize("global_daily, expected", [(100, 33), (101, 33), (99, 33), (10, 3), (3, 1), (2, 1), (1, 1),
                                                    (0, 1)])
def test_the_per_client_daily_report_share_is_a_third_of_the_global_daily_cap(monkeypatch, global_daily, expected):
    import serve.app as appmod

    monkeypatch.delenv("REPORT_LIMIT_PER_IP_DAILY", raising=False)
    assert appmod._report_per_ip_daily(global_daily) == expected


def test_the_per_client_daily_report_share_follows_the_environment(monkeypatch, caplog):
    import serve.app as appmod

    monkeypatch.setattr(appmod, "_rate_env_warned", set())
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_DAILY", "50")
    assert appmod._report_per_ip_daily(100) == 50
    bad = ("0", "-3", "ten", "2.5", str(appmod.RATE_LIMIT_MAX + 1), "9" * 400)
    with caplog.at_level("WARNING", logger="snap311"):
        for raw in bad:
            monkeypatch.setenv("REPORT_LIMIT_PER_IP_DAILY", raw)
            assert [appmod._report_per_ip_daily(100) for _ in range(2)] == [33, 33]
    warned = [r.getMessage() for r in caplog.records if "REPORT_LIMIT_PER_IP_DAILY" in r.getMessage()]
    assert len(warned) == len(bad) and all("using 33" in m for m in warned)


def test_a_client_counter_keeps_only_its_last_day(report_clock):
    """A client that keeps asking, one request every 361 s for three days, so the idle sweep never drops its counter:
    the counter holds exactly its reports of the last day, never more than its share. One that comes back after a
    day idle starts from one."""
    import serve.app as appmod

    start, allowed = report_clock[0], []
    for i in range(3 * 240):
        report_clock[0] = start + i * 361
        if _wait("203.0.113.95") == 0:
            allowed.append(report_clock[0])
        hits = appmod._report_hits["ip:203.0.113.95"]
        assert list(hits) == [t for t in allowed if report_clock[0] - t <= 86400], i
        assert len(hits) <= 33
    assert len(allowed) > 66
    report_clock[0] = allowed[-1] + 86401
    assert _wait("203.0.113.95") == 0
    assert len(appmod._report_hits["ip:203.0.113.95"]) == 1


def _until_refused(clock, host, allowed):
    """host asks for reports, waiting out each Retry-After, until it has had allowed of them; the seconds that took."""
    start, had = clock[0], 0
    while had < allowed:
        wait = _wait(host)
        if wait:
            clock[0] += wait
        else:
            had += 1
    return clock[0] - start


def test_without_the_daily_share_one_client_takes_the_whole_day_in_about_9_2_hours(report_clock, monkeypatch):
    """serve/README.md's figure: at the defaults a client that waits out each Retry-After gets 10 reports an hour,
    5 at a time, so its 100th comes 9 x 3601 + 601 s (9.17 h) after its first. With the share it stops at its 33rd,
    3 x 3601 s after its first."""
    import serve.app as appmod

    monkeypatch.setenv("REPORT_LIMIT_PER_IP_DAILY", str(10 ** 6))
    assert _until_refused(report_clock, "203.0.113.96", 100) == 9 * 3601 + 601
    assert _wait("198.51.100.96") > 0
    monkeypatch.delenv("REPORT_LIMIT_PER_IP_DAILY")
    appmod._report_hits.clear()
    assert _until_refused(report_clock, "203.0.113.97", 33) == 3 * 3601
    assert _wait("203.0.113.97") > 0 and _wait("198.51.100.97") == 0


def test_concurrent_requests_at_the_last_slot_of_a_share_let_exactly_one_through(report_clock, monkeypatch):
    """The check and the count are one step under _report_lock. Eight threads ask at once for the 33rd report of one
    client, with the lock's work slowed down, and exactly one gets it."""
    import serve.app as appmod

    for name in ("REPORT_LIMIT_PER_IP", "REPORT_LIMIT_PER_IP_HOURLY", "REPORT_LIMIT_GLOBAL"):
        monkeypatch.setenv(name, str(10 ** 6))
    assert [_wait("203.0.113.98") for _ in range(32)] == [0] * 32
    hits_since = appmod._hits_since

    def slow_hits_since(*args):
        time.sleep(0.02)
        return hits_since(*args)

    monkeypatch.setattr(appmod, "_hits_since", slow_hits_since)
    threads_n = 8
    barrier = threading.Barrier(threads_n)
    results, errors = [], []

    def ask():
        try:
            barrier.wait(5)
            results.append(_wait("203.0.113.98"))
        except Exception as e:
            errors.append(e)

    threads = [threading.Thread(target=ask) for _ in range(threads_n)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(10)
    assert not errors and len(results) == threads_n
    assert sorted(results) == [0] + [86401] * (threads_n - 1)
    assert len(appmod._report_hits["ip:203.0.113.98"]) == 33 and len(appmod._report_hits["day"]) == 33
