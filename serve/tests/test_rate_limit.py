"""The per-client rate limit on /classify, /context and /jurisdiction: a token bucket per endpoint and socket peer
address, refused with 429 before the request is read. conftest.py lifts the limits for every other test; these tests
set them, or use the defaults."""
import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from serve.tests import test_contracts
from serve.tests.test_contracts import EXAMPLES, jpeg

client = test_contracts.client
LIMIT_ENV = {"/classify": "RATE_LIMIT_CLASSIFY", "/context": "RATE_LIMIT_CONTEXT", "/jurisdiction": "RATE_LIMIT_JURISDICTION"}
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
    for name in LIMIT_ENV.values():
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
    used = {path: sum(1 for p, _ in codes if p == path) for path in LIMIT_ENV}
    assert all(used[path] < appmod._per_minute(path) for path in LIMIT_ENV), used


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


def test_preflights_and_other_paths_are_not_counted(client, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "1")
    preflight = {"Origin": "http://localhost:8081", "Access-Control-Request-Method": "GET"}
    assert all(client.options("/context", headers=preflight).status_code == 200 for _ in range(3))
    assert all(client.get("/health").status_code == 200 for _ in range(3))
    assert call(client, "/context").status_code == 200
    r = client.get("/context", params={"label": "graffiti", **SF}, headers={"Origin": "http://localhost:8081"})
    assert r.status_code == 429 and r.headers["access-control-allow-origin"] == "*"


def test_idle_client_buckets_are_dropped(client, monkeypatch):
    import serve.app as appmod

    now = [5000.0]
    monkeypatch.setattr(appmod, "_clock", lambda: now[0])
    for i in range(300):
        appmod._rate_buckets[("/context", f"10.9.{i // 256}.{i % 256}")] = (0.0, now[0] - 61.0)
    assert call(client, "/context").status_code == 200
    assert not any(host.startswith("10.9.") for _, host in appmod._rate_buckets)


def test_report_keeps_its_own_limits(client, monkeypatch):
    for name in LIMIT_ENV.values():
        monkeypatch.setenv(name, "1")
    body = json.loads((EXAMPLES / "classify.response.json").read_text())
    report = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": body, "language": "en"}
    assert [client.post("/report", json=report).status_code for _ in range(3)] == [200, 200, 200]
