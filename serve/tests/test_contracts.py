"""Every API response validates against contracts/*.schema.json. Runs on the stub classifier;
B's modules are replaced by fakes here so this file tests A's server, not Claude or DataSF."""
import io
import json
import os
import sys
import types
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from PIL import Image
from referencing import Registry, Resource

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
SCHEMAS = {p.name: json.loads(p.read_text()) for p in (ROOT / "contracts").glob("*.schema.json")}
REGISTRY = Registry().with_resources((n, Resource.from_contents(s)) for n, s in SCHEMAS.items())
EXAMPLES = ROOT / "contracts" / "examples"


def validate(doc, schema):
    errors = [e.message for e in Draft202012Validator(SCHEMAS[schema], registry=REGISTRY).iter_errors(doc)]
    assert not errors, errors


def jpeg(color=(120, 90, 60)):
    buf = io.BytesIO()
    Image.new("RGB", (576, 768), color).save(buf, "JPEG")
    return buf.getvalue()


class ReportError(RuntimeError):
    pass


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("CLASSIFIER", "stub")
    fake_city = types.ModuleType("serve.citydata")
    fake_city.get_context = lambda label, lat, lng: {**json.loads((EXAMPLES / "context.response.json").read_text()),
                                                       "label": label}
    fake_report = types.ModuleType("serve.claude_report")
    fake_report.ReportError = ReportError
    fake_report.ReportUnavailable = type("ReportUnavailable", (ReportError,), {})
    fake_report.write_report = lambda body, context=None: json.loads((EXAMPLES / "report.response.json").read_text())
    fake_report.effort_ok = lambda: True
    monkeypatch.setitem(sys.modules, "serve.citydata", fake_city)
    monkeypatch.setitem(sys.modules, "serve.claude_report", fake_report)
    for name in ("REPORT_LIMIT_PER_IP", "REPORT_LIMIT_GLOBAL", "REPORT_LIMIT_DAILY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    import serve.app as appmod
    monkeypatch.setattr(appmod, "ENV_PATH", Path("/nonexistent/snap311-tests-never-read-the-real.env"))
    appmod._report_hits.clear()
    return TestClient(appmod.app)


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["num_classes"] == 17


@pytest.mark.parametrize("form", [{}, {"lat": "37.8023", "lng": "-122.4486"}])
def test_classify(client, form):
    r = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}, data=form)
    assert r.status_code == 200, r.text
    validate(r.json(), "classify.response.schema.json")
    probs = [k["prob"] for k in r.json()["top_k"]]
    assert probs == sorted(probs, reverse=True)


@pytest.mark.parametrize("form", [{"lat": "91", "lng": "-122.4"}, {"lat": "-91", "lng": "-122.4"}, {"lat": "37.8", "lng": "181"},
                                  {"lat": "37.8", "lng": "-181"}, {"lat": "nan", "lng": "-122.4"}, {"lat": "37.8", "lng": "nan"},
                                  {"lat": "inf", "lng": "-122.4"}, {"lat": "37.8", "lng": "-inf"}, {"lat": "999"}, {"lng": "nan"}])
def test_classify_refuses_a_point_off_the_map_before_the_classifier(client, monkeypatch, form):
    import serve.app as appmod
    reached = []
    monkeypatch.setattr(appmod.classifier, "classify", lambda data, latlng=None: reached.append(latlng))
    r = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}, data=form)
    assert r.status_code == 400
    assert r.json() == {"error": "bad_request", "detail": "lat and lng must be a point on the map"}
    assert reached == []


@pytest.mark.parametrize("form, point", [({"lat": "90", "lng": "180"}, (90.0, 180.0)), ({"lat": "-90", "lng": "-180"}, (-90.0, -180.0)),
                                         ({"lat": "0", "lng": "0"}, (0.0, 0.0)), ({"lat": "37.8"}, None), ({"lng": "-122.4"}, None)])
def test_classify_passes_on_a_whole_point_and_ignores_half_of_one(client, monkeypatch, form, point):
    import serve.app as appmod
    passed = []
    classify = appmod.classifier.classify
    monkeypatch.setattr(appmod.classifier, "classify", lambda data, latlng=None: passed.append(latlng) or classify(data, latlng))
    r = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}, data=form)
    assert r.status_code == 200, r.text
    assert passed == [point]
    validate(r.json(), "classify.response.schema.json")


def test_classify_is_deterministic(client):
    a = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    b = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    assert a["top_k"] == b["top_k"]


def test_classify_rejects_non_image(client):
    r = client.post("/classify", files={"image": ("x.jpg", b"not an image", "image/jpeg")})
    assert r.status_code == 400
    assert r.json()["detail"] == "could not read the image (send JPEG, PNG or WebP)"


def test_context(client):
    r = client.get("/context", params={"label": "pavement_defect", "lat": 37.8023, "lng": -122.4486})
    assert r.status_code == 200
    validate(r.json(), "context.response.schema.json")
    assert r.json()["nearby_checked"] is True
    unchecked = {k: v for k, v in r.json().items() if k != "nearby_checked"}
    with pytest.raises(AssertionError):
        validate(unchecked, "context.response.schema.json")
    assert client.get("/context", params={"label": "nope", "lat": 1, "lng": 1}).status_code == 400


def test_report(client):
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    body = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls, "language": "es",
            "location": {"lat": 37.8023, "lng": -122.4486, "address": None}}
    r = client.post("/report", json=body)
    assert r.status_code == 200
    validate(r.json(), "report.response.schema.json")


def test_report_failure_is_503(client, monkeypatch):
    def boom(body, context=None):
        raise ReportError("upstream down")
    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    r = client.post("/report", json={"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls,
                                     "language": "en"})
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"


def test_context_times_out_to_valid_empty(client, monkeypatch):
    import threading
    import serve.app as appmod
    release, finished = threading.Event(), threading.Event()

    def stuck(label, lat, lng):
        release.wait(30)
        finished.set()

    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 0.2)
    monkeypatch.setattr(sys.modules["serve.citydata"], "get_context", stuck)
    try:
        r = client.get("/context", params={"label": "graffiti", "lat": 37.8, "lng": -122.4})
        assert r.status_code == 200 and not finished.is_set()
    finally:
        release.set()
    validate(r.json(), "context.response.schema.json")
    assert r.json()["nearby_open"] == [] and r.json()["nearby_checked"] is False


def test_report_unexpected_error_is_503(client, monkeypatch):
    def boom(body, context=None):
        raise KeyError("prob")
    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    r = client.post("/report", json={"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls,
                                     "language": "en"})
    assert r.status_code == 503


def test_report_rate_limit(client, monkeypatch):
    import serve.app as appmod
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "2")
    appmod._report_hits.clear()
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    body = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls, "language": "en"}
    codes = [client.post("/report", json=body, headers={"cf-connecting-ip": "1.2.3.4"}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    assert client.post("/report", json=body, headers={"cf-connecting-ip": "5.6.7.8"}).status_code == 200
    appmod._report_hits.clear()


def test_env_loader_never_overrides(tmp_path, monkeypatch):
    import serve.app as appmod
    env = tmp_path / ".env"
    env.write_text("# comment\nSNAP311_TEST_A='from file'\nSNAP311_TEST_B=file\n")
    monkeypatch.setattr(appmod, "ENV_PATH", env)
    monkeypatch.setenv("SNAP311_TEST_B", "from env")
    monkeypatch.delenv("SNAP311_TEST_A", raising=False)
    appmod.load_env()
    import os
    a, b = os.environ["SNAP311_TEST_A"], os.environ["SNAP311_TEST_B"]
    assert (a, b) == ("from file", "from env")


def test_classify_does_not_block_other_requests(client, monkeypatch):
    """Decided by order, not by a stopwatch: the classifier holds its photo until /health has answered, or for 10 s. A
    /health stuck behind /classify can only answer once the classifier has let go."""
    import threading
    import serve.app as appmod

    stub = appmod.classifier
    entered, release, let_go = threading.Event(), threading.Event(), threading.Event()

    class Slow:
        model_version = stub.model_version

        def classify(self, image_bytes, latlng=None):
            entered.set()
            release.wait(10)
            let_go.set()
            return stub.classify(image_bytes, latlng)

    monkeypatch.setattr(appmod, "classifier", Slow())
    monkeypatch.setattr(appmod, "_warm_city_cache", lambda: None)
    with TestClient(appmod.app) as c:
        slow = threading.Thread(target=lambda: c.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}))
        slow.start()
        try:
            assert entered.wait(10), "/classify never reached the classifier"
            r = c.get("/health")
            stuck = let_go.is_set()
        finally:
            release.set()
            slow.join(15)
    assert r.status_code == 200 and not stuck, "/health answered only after /classify's classifier had let go"


def test_classify_server_failure_is_500_not_400(client, monkeypatch):
    import serve.app as appmod

    class Broken:
        model_version = "broken"

        def classify(self, image_bytes, latlng=None):
            raise RuntimeError("MPS backend out of memory")

    monkeypatch.setattr(appmod, "classifier", Broken())
    r = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")})
    assert r.status_code == 500 and r.json()["detail"] == "classifier failed"


def test_report_rate_limit_ignores_a_spoofed_header_by_default(client, monkeypatch):
    import serve.app as appmod
    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "2")
    appmod._report_hits.clear()
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    body = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls, "language": "en"}
    codes = [client.post("/report", json=body, headers={"cf-connecting-ip": f"10.0.0.{i}"}).status_code
             for i in range(3)]
    assert codes == [200, 200, 429]
    appmod._report_hits.clear()


def _report_body(client, **over):
    cls = client.post("/classify", files={"image": ("p.jpg", jpeg(), "image/jpeg")}).json()
    body = {"image_b64": "AAAA", "media_type": "image/jpeg", "classification": cls, "language": "en"}
    body.update(over)
    return body


def _claude_calls(monkeypatch):
    calls = []

    def fake(body, context=None):
        calls.append(body)
        return json.loads((EXAMPLES / "report.response.json").read_text())

    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", fake)
    return calls


@pytest.mark.parametrize("over", [
    {"user_note": "x" * 501},
    {"image_b64": "A" * 7_000_004},
    {"language": "en" * 5000},
    {"location": {"lat": 37.8, "lng": -122.4, "address": "x" * 9000}},
    {"chosen_label": "not_a_category"},
    {"extra": "field"},
    {"media_type": "image/gif"},
], ids=["note", "image", "language", "address", "label", "extra", "media_type"])
def test_report_outside_the_contract_never_reaches_claude(client, monkeypatch, over):
    calls = _claude_calls(monkeypatch)
    r = client.post("/report", json=_report_body(client, **over))
    assert r.status_code in (400, 413) and calls == []
    assert len(r.text) < 1000


def test_rejected_reports_do_not_use_the_rate_limit(client, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "2")
    calls = _claude_calls(monkeypatch)
    bad = _report_body(client, user_note="x" * 501)
    assert [client.post("/report", json=bad).status_code for _ in range(3)] == [400, 400, 400]
    good = _report_body(client)
    assert [client.post("/report", json=good).status_code for _ in range(3)] == [200, 200, 429]
    assert len(calls) == 2


def test_report_has_a_daily_cap(client, monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    monkeypatch.setenv("REPORT_LIMIT_DAILY", "2")
    _claude_calls(monkeypatch)
    good = _report_body(client)
    codes = [client.post("/report", json=good, headers={"cf-connecting-ip": f"10.0.0.{i}"}).status_code
             for i in range(3)]
    assert codes == [200, 200, 429]


def test_report_limits_default_low_and_follow_the_environment(client, monkeypatch):
    import serve.app as appmod
    assert appmod._report_limits() == ((5, 600), (30, 3600), (100, 86400))
    monkeypatch.setenv("REPORT_LIMIT_GLOBAL", "7")
    assert appmod._report_limits()[1] == (7, 3600)


def test_an_oversized_body_is_refused_before_it_is_parsed(client):
    r = client.post("/report", content=b"x" * (12 * 1024 * 1024), headers={"content-type": "application/json"})
    assert r.status_code == 413 and len(r.text) < 1000


def _stream_post(path, content_type, chunks, headers=()):
    """POST through the ASGI app with a chunked body, one receive per chunk, as uvicorn delivers it.
    The sizes it returns are those read before the answer. TestClient reads a generator body in full before the app sees it, so it can't show when reading stops."""
    import anyio
    import serve.app as appmod

    pulled, sent, before_the_answer = [], [], []
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
             "headers": [(b"host", b"testserver"), (b"content-type", content_type.encode()),
                         (b"transfer-encoding", b"chunked"), *headers],
             "client": ("127.0.0.1", 50000), "server": ("testserver", 80)}
    chunks = iter(chunks)

    async def receive():
        chunk = next(chunks, None)
        if chunk is None:
            return {"type": "http.request", "body": b"", "more_body": False}
        pulled.append(len(chunk))
        return {"type": "http.request", "body": chunk, "more_body": True}

    async def send(message):
        if message["type"] == "http.response.start":
            before_the_answer.extend(pulled)
        sent.append(message)

    anyio.run(appmod.app, scope, receive, send)
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], json.loads(body), before_the_answer, dict(start["headers"])


def test_a_chunked_body_over_the_limit_is_refused_while_it_streams(client):
    status, body, pulled, headers = _stream_post("/report", "application/json",
                                                 (b"x" * 1024 * 1024 for _ in range(20)))
    assert status == 413 and body["error"] == "too_large"
    assert len(pulled) == 12 and sum(pulled) == 12 * 1024 * 1024
    assert headers[b"connection"] == b"close"


def test_a_chunked_body_of_exactly_the_limit_is_read_and_parsed(client):
    status, body, pulled, _ = _stream_post("/report", "application/json", (b"x" * 1024 * 1024 for _ in range(11)))
    assert status == 400 and body["error"] == "bad_request"
    assert sum(pulled) == 11 * 1024 * 1024


def test_a_declared_length_over_the_limit_is_refused_before_any_body_is_read(client):
    status, body, pulled, _ = _stream_post("/report", "application/json", (b"x" * 1024 * 1024 for _ in range(20)),
                                           headers=[(b"content-length", str(12 * 1024 * 1024).encode())])
    assert status == 413 and body["error"] == "too_large"
    assert pulled == []


def test_a_chunked_upload_to_classify_over_the_limit_is_refused_while_it_streams(client):
    boundary = "snap311boundary"
    head = (f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="p.jpg"\r\n'
            "Content-Type: image/jpeg\r\n\r\n").encode()
    chunks = [head, *(b"x" * 1024 * 1024 for _ in range(20)), f"\r\n--{boundary}--\r\n".encode()]
    status, body, pulled, _ = _stream_post("/classify", f"multipart/form-data; boundary={boundary}", chunks)
    assert status == 413 and body["error"] == "too_large"
    assert len(pulled) <= 13 and sum(pulled) <= 12 * 1024 * 1024 + len(head)


def _run_limited(inner, chunks, limit=10, headers=()):
    import anyio
    from serve.app import BodySizeLimit

    sent = []
    chunks = iter(chunks)

    async def receive():
        chunk = next(chunks, None)
        return {"type": "http.request", "body": chunk or b"", "more_body": chunk is not None}

    async def send(message):
        sent.append(message)

    anyio.run(BodySizeLimit(inner, limit=limit), {"type": "http", "headers": list(headers)}, receive, send)
    return [m["status"] for m in sent if m["type"] == "http.response.start"]


def test_the_limit_answers_413_when_the_app_lets_the_error_through():
    async def reads_everything(scope, receive, send):
        while (await receive()).get("more_body"):
            pass
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    assert _run_limited(reads_everything, [b"x" * 6, b"x" * 6]) == [413]


def test_a_content_length_too_long_to_parse_is_refused_not_a_crash():
    async def never_called(scope, receive, send):
        raise AssertionError("the app should not run")

    assert _run_limited(never_called, [], headers=[(b"content-length", b"9" * 5000)]) == [413]


def test_an_unrelated_error_after_the_limit_is_not_swallowed():
    async def fails_for_another_reason(scope, receive, send):
        try:
            while (await receive()).get("more_body"):
                pass
        except Exception:
            raise RuntimeError("unrelated") from None

    with pytest.raises(RuntimeError, match="unrelated"):
        _run_limited(fails_for_another_reason, [b"x" * 6, b"x" * 6])


def test_the_limit_check_ends_on_an_exception_chain_that_loops():
    import threading
    from serve.app import _from_body_limit

    looped = RuntimeError("caused by itself")
    looped.__cause__ = looped
    answer = []
    walker = threading.Thread(target=lambda: answer.append(_from_body_limit(looped)), daemon=True)
    walker.start()
    walker.join(2)
    assert answer == [False]


def test_the_limit_check_looks_inside_an_exception_group():
    from serve.app import _BodyTooLarge, _from_body_limit

    assert _from_body_limit(ExceptionGroup("read", [ValueError("other"), _BodyTooLarge()]))
    assert not _from_body_limit(ExceptionGroup("read", [ValueError("other")]))


def test_the_limit_never_starts_a_second_response_after_the_app_has_answered():
    async def answers_then_reads(scope, receive, send):
        await send({"type": "http.response.start", "status": 202, "headers": []})
        await send({"type": "http.response.body", "body": b"early"})
        while (await receive()).get("more_body"):
            pass

    assert _run_limited(answers_then_reads, [b"x" * 6, b"x" * 6]) == [202]


def test_a_chunked_body_under_the_limit_is_served_as_before(client, monkeypatch):
    calls = _claude_calls(monkeypatch)
    payload = json.dumps(_report_body(client)).encode()
    r = client.post("/report", content=iter([payload[:1000], payload[1000:]]),
                    headers={"content-type": "application/json"})
    assert r.status_code == 200 and len(calls) == 1


def test_classify_reads_at_most_one_byte_past_the_image_cap(client, monkeypatch):
    import serve.app as appmod
    from starlette.datastructures import UploadFile

    sizes = []
    real_read = UploadFile.read

    async def read(self, size=-1):
        sizes.append(size)
        return await real_read(self, size)

    monkeypatch.setattr(UploadFile, "read", read)
    r = client.post("/classify", files={"image": ("p.jpg", b"x" * (appmod.MAX_IMAGE_BYTES + 5), "image/jpeg")})
    assert r.status_code == 413
    assert sizes and all(0 <= s <= appmod.MAX_IMAGE_BYTES + 1 for s in sizes)


def test_a_malformed_body_gets_a_short_400_that_does_not_echo_it(client):
    r = client.post("/report", json=["x" * 100_000])
    assert r.status_code == 400 and len(r.text) < 1000


def test_report_errors_never_echo_upstream_text(client, monkeypatch):
    def boom(body, context=None):
        raise ReportError("claude api error 401: invalid x-api-key sk-ant-api03-XXXXXXXX")
    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    r = client.post("/report", json=_report_body(client))
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"
    assert "sk-ant" not in r.text and "x-api-key" not in r.text


@pytest.mark.parametrize("loc", [{"lat": 999, "lng": -122.4}, {"lat": 37.8, "lng": float("nan")},
                                 {"lat": 10 ** 400, "lng": -122.4}], ids=["range", "nan", "huge_int"])
def test_report_location_must_be_a_real_point(client, monkeypatch, loc):
    calls = _claude_calls(monkeypatch)
    r = client.post("/report", content=json.dumps(_report_body(client, location={**loc, "address": None})),
                    headers={"content-type": "application/json"})
    assert r.status_code == 400 and calls == []


def test_idle_client_counters_are_dropped(client, monkeypatch):
    import serve.app as appmod
    _claude_calls(monkeypatch)
    for i in range(300):
        appmod._report_hits[f"ip:10.9.{i // 256}.{i % 256}"].append(appmod._clock() - appmod.REPORT_PER_IP_KEEP_S - 1)
    assert client.post("/report", json=_report_body(client)).status_code == 200
    assert not any(k.startswith("ip:10.9.") for k in appmod._report_hits)


def test_context_errors_do_not_echo_the_label(client):
    r = client.get("/context", params={"label": "x" * 5000, "lat": 37.8, "lng": -122.4})
    assert r.status_code == 400 and "xxxx" not in r.text and len(r.text) < 300


OTHER_ANTHROPIC_CREDENTIALS = {
    "ANTHROPIC_AUTH_TOKEN": "dummy-auth-token",
    "ANTHROPIC_PROFILE": "snap311-no-such-profile",
    "ANTHROPIC_IDENTITY_TOKEN": "dummy-identity-token",
    "ANTHROPIC_FEDERATION_RULE_ID": "dummy-rule",
    "ANTHROPIC_ORGANIZATION_ID": "dummy-org",
}


def test_report_without_an_api_key_never_reaches_the_writer(client, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    for name, value in OTHER_ANTHROPIC_CREDENTIALS.items():
        monkeypatch.setenv(name, value)
    calls = _claude_calls(monkeypatch)
    assert client.get("/health").json()["report_ready"] is False
    r = client.post("/report", json=_report_body(client))
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"
    assert calls == []


def test_keyless_report_is_503_and_never_uses_the_report_budget(client, monkeypatch):
    import serve.app as appmod
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    calls = _claude_calls(monkeypatch)
    body = _report_body(client)
    replies = [client.post("/report", json=body) for _ in range(8)]
    assert [r.status_code for r in replies] == [503] * 8
    assert all(r.json() == {"error": "report_unavailable", "detail": "the report writer is unavailable"}
               for r in replies)
    assert calls == []
    assert not any(appmod._report_hits.values())


def test_keyless_report_at_the_defaults_is_503_ten_times_a_minute_then_the_bucket_429(client, monkeypatch):
    """The key check runs after the per-client /report bucket (RATE_LIMIT_REPORT, 10 a minute), so a keyless server
    answers a client's first 10 calls in a minute with 503 and the next with the bucket's 429 and Retry-After. Neither
    reaches the writer or the report budget."""
    import serve.app as appmod
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("RATE_LIMIT_REPORT", raising=False)
    monkeypatch.setattr(appmod, "_clock", lambda: 4000.0)
    calls = _claude_calls(monkeypatch)
    body = _report_body(client)
    replies = [client.post("/report", json=body) for _ in range(12)]
    assert [r.status_code for r in replies] == [503] * 10 + [429] * 2
    assert all(r.json() == {"error": "report_unavailable", "detail": "the report writer is unavailable"}
               for r in replies[:10])
    assert all(r.json() == {"error": "rate_limited", "detail": "too many requests, try again shortly"}
               and r.headers["retry-after"] == "6" for r in replies[10:])
    assert calls == []
    assert not any(appmod._report_hits.values())


def test_the_app_under_test_never_loads_a_developer_key(monkeypatch):
    monkeypatch.setenv("CLASSIFIER", "stub")
    import serve.app as appmod
    env_name = os.environ.get("SNAP311_ENV")
    assert env_name, "SNAP311_ENV is unset: serve/tests/conftest.py did not run before serve.app was imported"
    env_path = Path(env_name)
    assert appmod.ENV_PATH == env_path and not env_path.exists(), "serve.app read a dotenv path that exists"
    appmod.load_env()
    has_key = "ANTHROPIC_API_KEY" in os.environ
    assert has_key is False, "an Anthropic key reached the test process"
    assert TestClient(appmod.app).get("/health").json()["report_ready"] is False


def test_report_client_uses_only_the_api_key(monkeypatch):
    monkeypatch.delitem(sys.modules, "serve.claude_report", raising=False)
    import serve.claude_report as cr
    for name, value in OTHER_ANTHROPIC_CREDENTIALS.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(cr.ReportError):
        cr._client(5.0)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    made = cr._client(5.0)
    assert made.api_key == "dummy-api-key"
    assert made.auth_token is None and made.credentials is None
    assert made.max_retries == 0
