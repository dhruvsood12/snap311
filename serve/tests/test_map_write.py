"""POST /map/save and POST /map/confirm (serve/mapwrite.py, #251): live-map writes reach Convex only through the API,
with a write key the app never holds, under per-caller limits keyed like the /report budget. The routes are mounted on
a test app here, with client_of set as serve/app.py will set it. Convex is faked at serve.mapwrite._opener, so no
test leaves the machine."""
import ast
import io
import json
import logging
import re
import sys
import types
import urllib.error
import urllib.request
from collections import deque
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from serve import area_name as area_names
from serve import mapwrite
from serve.geo import resolver
from serve.tests import test_contracts

contract_client = test_contracts.client

ROOT = Path(__file__).resolve().parents[2]
URL = "https://happy-otter-123.convex.cloud"
SITE = "https://happy-otter-123.convex.site"
KEY = "Kq7vZ2pL9xW4mN8rT3yB6hJ1cF5sD0gA"
ID = "j57a1b2c3d4e5f6g7h8i9j0k1l2m3n4"
REQUEST = "0123456789abcdef0123456789abcdef"
SAVE = {
    "request_id": REQUEST,
    "category": "pavement_defect",
    "display_name": "Pothole or street pavement damage",
    "agency": "PW - Street and Sewer Repair",
    "lat": 37.7651234,
    "lng": -122.4194567,
    "address": None,
    "title_en": "",
    "location_source": "gps",
    "language": "en",
    "model_label": "pavement_defect",
    "submitted_label": "pavement_defect",
    "confidence": 0.93,
    "chosen_by": "model",
    "agrees_with_classifier": True,
    "model_version": "ens2-siglip2-dinov2-s13",
    "city_open_nearby": 2,
    "jurisdiction": "sf",
}
CONFIRM = {"id": ID, "request_id": REQUEST}


class Answer:
    def __init__(self, status, body):
        self.status = status
        self._body = body if isinstance(body, bytes) else json.dumps(body).encode()

    def read(self, n=-1):
        return self._body if n < 0 else self._body[:n]

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeConvex:
    def __init__(self):
        self.answer = Answer(200, {"id": ID, "repeated": False})
        self.error = None
        self.calls = []

    def open(self, request, timeout=None):
        self.calls.append({"url": request.full_url, "method": request.get_method(), "timeout": timeout,
                           "headers": {k.lower(): v for k, v in request.header_items()},
                           "body": json.loads(request.data)})
        if self.error is not None:
            raise self.error
        if self.answer.status != 200:
            raise urllib.error.HTTPError(request.full_url, self.answer.status, "error", {}, io.BytesIO(self.answer.read()))
        return self.answer


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture()
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(mapwrite, "_clock", c)
    return c


@pytest.fixture()
def convex(monkeypatch, clock):
    fake = FakeConvex()
    monkeypatch.setattr(mapwrite, "_opener", fake)
    monkeypatch.setenv("MAP_CONVEX_URL", URL)
    monkeypatch.setenv("MAP_WRITE_KEY", KEY)
    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    monkeypatch.delenv("MAP_AREA_CITIES", raising=False)
    mapwrite._hits.clear()
    monkeypatch.setattr(mapwrite, "_swept_at", float("-inf"))
    monkeypatch.setattr(mapwrite, "_global", {"save": deque(), "confirm": deque()})
    return fake


@pytest.fixture()
def lifted(monkeypatch):
    monkeypatch.setattr(mapwrite, "LIMITS", {"save": (10**6,) * 3, "confirm": (10**6,) * 3})
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (10**6,) * 2, "confirm": (10**6,) * 2})


def no_area(lat, lng):
    return None


def anywhere(lat, lng):
    return True


def make_client(load_env=lambda: None, area_of=no_area, reportable=anywhere):
    import serve.app as appmod

    app = FastAPI()
    app.include_router(mapwrite.make_router(lambda request: appmod._client_key(appmod._client_ip(request)), load_env,
                                            area_of, reportable))
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture()
def client(convex):
    return make_client()


def udf(status, error):
    return Answer(status, {"error": error})


def test_save_forwards_only_stored_fields_to_the_keyed_action(client, convex, lifted):
    r = client.post("/map/save", json=SAVE)
    assert r.status_code == 200
    assert r.json() == {"id": ID}
    [call] = convex.calls
    assert call["url"] == f"{SITE}/map/save"
    assert call["method"] == "POST"
    assert call["timeout"] == mapwrite.TIMEOUT_S
    assert call["headers"]["authorization"] == f"Bearer {KEY}"
    assert call["headers"]["content-type"] == "application/json"
    sent = call["body"]
    assert sent["lat"] == 37.765 and sent["lng"] == -122.419
    assert "address" not in sent and "title_en" not in sent and "key" not in sent
    expected = {k: v for k, v in SAVE.items() if k not in mapwrite.DROPPED}
    expected.update(lat=37.765, lng=-122.419, city_open_nearby=2.0)
    assert sent == expected
    assert KEY not in r.text


def test_confirm_forwards_the_id_and_request_id(client, convex, lifted):
    convex.answer = Answer(200, {"confirmations": 2, "repeated": False})
    r = client.post("/map/confirm", json=CONFIRM)
    assert (r.status_code, r.json()) == (200, {"confirmations": 2})
    [call] = convex.calls
    assert call["url"] == f"{SITE}/map/confirm"
    assert call["body"] == CONFIRM


def test_a_repeat_is_sent_with_the_same_request_id_and_answers_the_same_pin(client, convex, lifted):
    first = client.post("/map/save", json=SAVE)
    convex.answer = Answer(200, {"id": ID, "repeated": True})
    again = client.post("/map/save", json=SAVE)
    assert first.json() == again.json() == {"id": ID}
    assert [c["body"]["request_id"] for c in convex.calls] == [REQUEST, REQUEST]


@pytest.mark.parametrize("path, body", [("/map/save", SAVE), ("/map/confirm", CONFIRM)])
def test_a_timeout_is_one_call_and_a_503_never_a_retry(client, convex, lifted, path, body):
    convex.error = TimeoutError()
    r = client.post(path, json=body)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    assert len(convex.calls) == 1


@pytest.mark.parametrize("env", [
    {},
    {"MAP_CONVEX_URL": URL},
    {"MAP_WRITE_KEY": KEY},
    {"MAP_CONVEX_URL": URL, "MAP_WRITE_KEY": "k" * (mapwrite.KEY_MIN - 1)},
    {"MAP_CONVEX_URL": URL, "MAP_WRITE_KEY": "k" * (mapwrite.KEY_MAX + 1)},
    {"MAP_CONVEX_URL": "http://happy-otter-123.convex.cloud", "MAP_WRITE_KEY": KEY},
    {"MAP_CONVEX_URL": "https://happy-otter-123.convex.cloud.example.com", "MAP_WRITE_KEY": KEY},
    {"MAP_CONVEX_URL": "https://example.com", "MAP_WRITE_KEY": KEY},
    {"MAP_CONVEX_URL": "https://happy-otter-123.convex.site", "MAP_WRITE_KEY": KEY},
    {"MAP_CONVEX_URL": "https://user@happy-otter-123.convex.cloud", "MAP_WRITE_KEY": KEY},
    {"MAP_CONVEX_URL": "https://happy-otter-123.convex.cloud/path", "MAP_WRITE_KEY": KEY},
])
def test_unset_or_malformed_settings_answer_503_and_send_nothing(client, convex, lifted, monkeypatch, env):
    monkeypatch.delenv("MAP_CONVEX_URL", raising=False)
    monkeypatch.delenv("MAP_WRITE_KEY", raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    for path, body in (("/map/save", SAVE), ("/map/confirm", CONFIRM)):
        r = client.post(path, json=body)
        assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    assert convex.calls == []


def test_the_settings_file_is_reread_only_while_the_map_is_not_set_up(convex, lifted, monkeypatch):
    reads = []
    c = make_client(lambda: reads.append(1))
    c.post("/map/save", json=SAVE)
    assert reads == []
    monkeypatch.delenv("MAP_WRITE_KEY")
    c.post("/map/save", json=SAVE)
    assert reads == [1]


def test_a_trailing_slash_on_the_url_is_allowed(client, convex, lifted, monkeypatch):
    monkeypatch.setenv("MAP_CONVEX_URL", URL + "/")
    assert client.post("/map/save", json=SAVE).status_code == 200
    assert convex.calls[0]["url"] == f"{SITE}/map/save"


@pytest.mark.parametrize("change", [
    {"category": ""},
    {"category": 3},
    {"display_name": "x" * 81},
    {"lat": 91},
    {"lng": "-122.4"},
    {"lat": float("nan")},
    {"lat": True},
    {"confidence": 1.5},
    {"location_source": "satellite"},
    {"chosen_by": "admin"},
    {"agrees_with_classifier": "yes"},
    {"city_open_nearby": -1},
    {"jurisdiction": ""},
    {"authority_group": "everything"},
    {"request_id": REQUEST[1:]},
    {"request_id": REQUEST + "0"},
    {"request_id": REQUEST.upper()},
    {"request_id": REQUEST[:-1] + "-"},
    {"request_id": 12345678901234567890},
    {"key": KEY},
    {"_id": "j57"},
    {"confirmations": 99},
])
def test_a_malformed_save_is_400_and_sends_nothing(client, convex, lifted, change):
    body = {**SAVE, **change}
    r = client.post("/map/save", content=json.dumps(body, allow_nan=True), headers={"content-type": "application/json"})
    assert r.status_code == 400
    assert convex.calls == []
    assert KEY not in r.text


def test_a_save_that_claims_the_demo_seed_model_version_is_refused_and_sends_nothing(client, convex, lifted):
    """Convex shows every row with SEED_MODEL_VERSION as a demo (#333), so a save may not claim it. The API refuses it
    with the answer Convex's own reserved_model_version refusal reaches the app as, before any call to Convex."""
    seed = (ROOT / "convex/functions/seed.ts").read_text(encoding="utf-8")
    assert "export const SEED_MODEL_VERSION = 'demo-seed';" in seed
    r = client.post("/map/save", json={**SAVE, "model_version": "demo-seed"})
    assert (r.status_code, r.json()) == (422, mapwrite.REJECTED)
    assert convex.calls == []
    assert client.post("/map/save", json={**SAVE, "model_version": "demo-seed-2"}).status_code == 200
    assert [call["body"]["model_version"] for call in convex.calls] == ["demo-seed-2"]


@pytest.mark.parametrize("field", ["request_id", "category", "display_name", "lat", "confidence", "chosen_by",
                                   "model_version"])
def test_a_save_missing_a_required_field_is_400(client, convex, lifted, field):
    body = {k: v for k, v in SAVE.items() if k != field}
    assert client.post("/map/save", json=body).status_code == 400
    assert convex.calls == []


@pytest.mark.parametrize("raw", [b"not json", b"[]", b"null", b'"text"', b"[" * 16000, b'{"a":' * 3000])
def test_a_body_that_is_not_an_object_is_400(client, convex, lifted, raw):
    r = client.post("/map/save", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 400
    assert convex.calls == []


def test_a_body_over_the_cap_is_413_and_sends_nothing(client, convex, lifted):
    body = {**SAVE, "display_name": "x" * mapwrite.BODY_MAX}
    r = client.post("/map/save", json=body)
    assert (r.status_code, r.json()) == (413, mapwrite.TOO_LARGE)
    assert convex.calls == []


@pytest.mark.parametrize("body", [{}, {"id": ID}, {"id": 3, "request_id": REQUEST}, {"id": "short", "request_id": REQUEST},
                                  {"id": "UPPER" * 5, "request_id": REQUEST}, {**CONFIRM, "key": KEY},
                                  {"id": ID, "request_id": REQUEST[1:]}, {"id": "../" * 10, "request_id": REQUEST}])
def test_a_malformed_confirm_is_400_and_sends_nothing(client, convex, lifted, body):
    assert client.post("/map/confirm", json=body).status_code == 400
    assert convex.calls == []


@pytest.mark.parametrize("answer, status, content", [
    (udf(403, "map_writes_closed"), 503, mapwrite.UNAVAILABLE),
    (udf(429, "rate_limited"), 429, mapwrite.BUSY),
    (udf(422, "encampment_not_mapped"), 422, mapwrite.NOT_MAPPED),
    (udf(422, "map_rejected"), 422, mapwrite.REJECTED),
    (udf(409, "request_reused"), 422, mapwrite.REJECTED),
    (udf(400, "bad_request"), 422, mapwrite.REJECTED),
    (udf(403, "something else"), 503, mapwrite.UNAVAILABLE),
    (Answer(500, b"oops"), 503, mapwrite.UNAVAILABLE),
    (Answer(302, b""), 503, mapwrite.UNAVAILABLE),
    (Answer(401, b""), 503, mapwrite.UNAVAILABLE),
    (Answer(200, b"not json"), 503, mapwrite.UNAVAILABLE),
    (Answer(200, b"[1]"), 503, mapwrite.UNAVAILABLE),
    (Answer(200, {"id": None}), 503, mapwrite.UNAVAILABLE),
    (Answer(200, {"id": "UPPER-CASE-ID"}), 503, mapwrite.UNAVAILABLE),
    (Answer(200, b" " * (mapwrite.RESPONSE_MAX + 1)), 503, mapwrite.UNAVAILABLE),
    (Answer(200, b"[" * 60000), 503, mapwrite.UNAVAILABLE),
    (Answer(422, b'{"error":' * 6000), 422, mapwrite.REJECTED),
])
def test_convex_answers_map_to_short_answers(client, convex, lifted, answer, status, content):
    convex.answer = answer
    r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (status, content)


def test_a_report_that_is_gone_is_404_on_confirm(client, convex, lifted):
    convex.answer = udf(404, "not_found")
    r = client.post("/map/confirm", json=CONFIRM)
    assert (r.status_code, r.json()) == (404, mapwrite.NOT_FOUND)


@pytest.mark.parametrize("value", [0, -1, "2", None, True, 1.5])
def test_an_unexpected_confirm_count_is_503(client, convex, lifted, value):
    convex.answer = Answer(200, {"confirmations": value})
    assert client.post("/map/confirm", json=CONFIRM).status_code == 503


@pytest.mark.parametrize("error", [urllib.error.URLError("refused"), TimeoutError(), OSError("reset")])
def test_a_failed_call_is_503_and_logs_only_its_class(client, convex, lifted, caplog, error):
    convex.error = error
    with caplog.at_level(logging.DEBUG):
        r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    assert type(error).__name__ in caplog.text
    for secret in (KEY, KEY[:8], KEY[-8:], "happy-otter", "refused", "reset", "37.76", "-122.41", REQUEST):
        assert secret not in caplog.text


def test_no_answer_or_log_ever_carries_the_key_the_url_or_the_point(client, convex, lifted, caplog):
    answers = [Answer(200, {"id": ID}), udf(403, "map_writes_closed"), udf(422, "map_rejected"), Answer(500, b""),
               udf(429, "rate_limited")]
    texts = []
    with caplog.at_level(logging.DEBUG):
        for answer in answers:
            convex.answer = answer
            texts.append(client.post("/map/save", json=SAVE).text)
            texts.append(client.post("/map/confirm", json=CONFIRM).text)
    for text in texts + [caplog.text]:
        for secret in (KEY, KEY[:8], KEY[-8:], KEY[12:20], "happy-otter", "convex", "37.765", "-122.419"):
            assert secret not in text


def test_health_does_not_carry_the_key(contract_client, monkeypatch):
    monkeypatch.setenv("MAP_CONVEX_URL", URL)
    monkeypatch.setenv("MAP_WRITE_KEY", KEY)
    text = contract_client.get("/health").text
    assert KEY not in text and "happy-otter" not in text


def test_the_opener_follows_no_redirect_and_uses_no_proxy():
    handlers = mapwrite._opener.handlers
    assert any(isinstance(h, mapwrite._NoRedirect) for h in handlers)
    assert not any(type(h) is urllib.request.HTTPRedirectHandler for h in handlers)
    assert not any(isinstance(h, urllib.request.ProxyHandler) and h.proxies for h in handlers)
    assert mapwrite._NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://example.com/") is None


def test_a_caller_gets_five_saves_a_minute_then_429_before_convex(client, convex, clock):
    codes = [client.post("/map/save", json=SAVE).status_code for _ in range(7)]
    assert codes == [200] * 5 + [429] * 2
    assert len(convex.calls) == 5
    r = client.post("/map/save", json=SAVE)
    assert r.json()["error"] == "caller_limited"
    assert r.json() != mapwrite.BUSY
    assert 1 <= int(r.headers["retry-after"]) <= 60
    clock.now += 60
    assert client.post("/map/save", json=SAVE).status_code == 200


@pytest.mark.parametrize("op, path, body", [("save", "/map/save", SAVE), ("confirm", "/map/confirm", CONFIRM)])
def test_the_hourly_and_daily_limits_hold_when_each_minute_has_room(convex, clock, op, path, body):
    if op == "confirm":
        convex.answer = Answer(200, {"confirmations": 1})
    client = make_client()
    per_minute, per_hour, per_day = mapwrite.LIMITS[op]
    sent = 0
    while sent < per_hour:
        assert client.post(path, json=body).status_code == 200
        sent += 1
        if sent % per_minute == 0:
            clock.now += 61
    r = client.post(path, json=body)
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) > 60
    while sent < per_day:
        clock.now += 3601
        for _ in range(min(per_hour, per_day - sent)):
            assert client.post(path, json=body).status_code == 200
            sent += 1
            if sent % per_minute == 0:
                clock.now += 61
    clock.now += 3601
    r = client.post(path, json=body)
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) > 3600
    assert len(convex.calls) == per_day


def test_each_caller_limit_is_at_most_a_quarter_of_the_global_window():
    text = (ROOT / "convex/functions/writeLimits.ts").read_text()
    window_ms = int(re.search(r"WINDOW_MS = ([\d_]+);", text).group(1).replace("_", ""))
    limits = dict(re.findall(r"(\w+): (\d+)", re.search(r"LIMITS = \{([^}]*)\}", text).group(1)))
    assert window_ms == 60_000
    for op in ("save", "confirm"):
        per_window = int(limits[op])
        for window, limit in zip(mapwrite.WINDOWS_S, mapwrite.LIMITS[op]):
            assert limit * 4 <= per_window * window // 60, (op, window, limit)


def test_with_the_cloudflare_header_trusted_two_callers_get_separate_limits(client, convex, monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    first = [client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": "1.2.3.4"}).status_code for _ in range(6)]
    second = [client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": "5.6.7.8"}).status_code for _ in range(6)]
    assert first == second == [200] * 5 + [429]


def test_without_trust_the_header_is_ignored_and_callers_share_the_socket_limit(client, convex):
    codes = [client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": f"10.0.0.{i}"}).status_code
             for i in range(6)]
    assert codes == [200] * 5 + [429]


def test_save_and_confirm_have_separate_limits(client, convex):
    convex.answer = Answer(200, {"id": ID})
    assert [client.post("/map/save", json=SAVE).status_code for _ in range(5)] == [200] * 5
    convex.answer = Answer(200, {"confirmations": 1})
    assert client.post("/map/confirm", json=CONFIRM).status_code == 200


def test_the_caller_table_is_bounded(convex, monkeypatch, clock):
    monkeypatch.setattr(mapwrite, "CALLERS_MAX", 3)
    for i in range(10):
        assert mapwrite.take("save", f"caller-{i}") == (None, 0.0)
    assert len(mapwrite._hits) == 3


def test_the_opener_ignores_proxies_set_in_the_environment(monkeypatch):
    for name in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "ALL_PROXY"):
        monkeypatch.setenv(name, "http://127.0.0.1:9")
    handlers = mapwrite._build_opener().handlers
    assert not any(isinstance(h, urllib.request.ProxyHandler) and h.proxies for h in handlers)
    assert any(isinstance(h, mapwrite._NoRedirect) for h in handlers)


def test_the_timeout_is_short():
    assert mapwrite.TIMEOUT_S == 8


def test_with_the_root_logger_at_info_no_log_line_names_the_address_or_the_key(client, convex, lifted):
    root = logging.getLogger()
    records = []

    class Keep(logging.Handler):
        def emit(self, record):
            records.append(record.getMessage())

    keep = Keep(level=logging.INFO)
    old = root.level
    root.addHandler(keep)
    root.setLevel(logging.INFO)
    try:
        for answer in (Answer(200, {"id": ID}), udf(403, "map_writes_closed"), Answer(500, b"")):
            convex.answer = answer
            client.post("/map/save", json=SAVE)
        convex.error = urllib.error.URLError(f"cannot reach {SITE}")
        client.post("/map/save", json=SAVE)
    finally:
        root.removeHandler(keep)
        root.setLevel(old)
    joined = "\n".join(records)
    assert records, "expected at least the failure lines"
    for secret in (KEY, KEY[:8], "happy-otter", "convex.site", "convex.cloud", "37.765"):
        assert secret not in joined


def test_save_and_confirm_keep_separate_counts(client, convex):
    convex.answer = Answer(200, {"confirmations": 1})
    assert [client.post("/map/confirm", json=CONFIRM).status_code for _ in range(15)] == [200] * 15
    convex.answer = Answer(200, {"id": ID})
    assert client.post("/map/save", json=SAVE).status_code == 200


def test_retry_after_counts_from_the_oldest_save_in_the_minute(client, convex, clock):
    for _ in range(5):
        assert client.post("/map/save", json=SAVE).status_code == 200
        clock.now += 10
    r = client.post("/map/save", json=SAVE)
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) == 10


@pytest.mark.parametrize("field, value", [
    ("location_source", []), ("location_source", {}), ("chosen_by", {}), ("chosen_by", ["model"]),
    ("authority_group", []), ("authority_group", {"streets": 1}),
])
def test_an_unhashable_choice_is_400_and_sends_nothing(client, convex, lifted, field, value):
    r = client.post("/map/save", json={**SAVE, field: value})
    assert r.status_code == 400
    assert convex.calls == []


@pytest.mark.parametrize("field", ["lat", "lng", "confidence", "city_open_nearby"])
def test_a_huge_whole_number_is_400_and_sends_nothing(client, convex, lifted, field):
    raw = json.dumps({**SAVE, field: 0}).replace(f'"{field}": 0', f'"{field}": {"9" * 400}')
    r = client.post("/map/save", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 400
    assert convex.calls == []


def test_a_huge_whole_number_from_convex_is_503(client, convex, lifted):
    convex.answer = Answer(200, ('{"confirmations": ' + "9" * 400 + "}").encode())
    assert client.post("/map/confirm", json=CONFIRM).status_code == 503


def test_an_idle_caller_is_forgotten_after_a_day(convex, clock):
    assert mapwrite.take("save", "1.2.3.4") == (None, 0.0)
    assert ("save", "1.2.3.4") in mapwrite._hits
    clock.now += mapwrite.IDLE_S - 1
    assert mapwrite.take("save", "5.6.7.8") == (None, 0.0)
    assert ("save", "1.2.3.4") in mapwrite._hits
    clock.now += mapwrite.SWEEP_EVERY_S + 1
    assert mapwrite.take("save", "5.6.7.8") == (None, 0.0)
    assert ("save", "1.2.3.4") not in mapwrite._hits
    clock.now += 10 * 86400
    assert mapwrite.take("confirm", "9.9.9.9") == (None, 0.0)
    assert set(mapwrite._hits) == {("confirm", "9.9.9.9")}


def test_a_refused_caller_still_counts_as_recently_seen(convex, clock):
    for _ in range(5):
        mapwrite.take("save", "1.2.3.4")
    clock.now += 30
    assert mapwrite.take("save", "1.2.3.4")[0] == "caller"
    clock.now += mapwrite.IDLE_S - 10
    mapwrite.take("save", "5.6.7.8")
    assert ("save", "1.2.3.4") in mapwrite._hits


def test_over_the_hourly_limit_the_caller_is_told_their_own_limit_with_a_long_retry(client, convex, clock):
    per_minute, per_hour, _ = mapwrite.LIMITS["save"]
    for i in range(per_hour):
        assert client.post("/map/save", json=SAVE).status_code == 200
        if (i + 1) % per_minute == 0:
            clock.now += 61
    r = client.post("/map/save", json=SAVE)
    assert r.status_code == 429
    assert r.json()["error"] == "caller_limited"
    assert "minutes" in r.json()["detail"] or "hours" in r.json()["detail"]
    assert int(r.headers["retry-after"]) > 60


def test_a_busy_map_is_told_apart_from_a_limited_caller(client, convex, lifted):
    convex.answer = udf(429, "rate_limited")
    r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (429, mapwrite.BUSY)


def test_a_passing_fault_in_convex_is_503(client, convex, lifted):
    convex.answer = udf(503, "map_unavailable")
    assert (client.post("/map/save", json=SAVE).json()) == mapwrite.UNAVAILABLE


def test_all_callers_together_meet_the_api_cap_even_with_forged_addresses(client, convex, clock, monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (7, 9), "confirm": (600, 2000)})
    codes = [client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": f"203.0.113.{i}"}).status_code
             for i in range(10)]
    assert codes == [200] * 7 + [429] * 3
    r = client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": "198.51.100.1"})
    assert (r.status_code, r.json()["error"]) == (429, "rate_limited")
    assert int(r.headers["retry-after"]) > 60
    assert r.json()["detail"] == f"the map is busy, try again in {mapwrite._how_long(int(r.headers['retry-after']))}"
    assert "a minute" not in r.json()["detail"]
    assert len(convex.calls) == 7
    clock.now += 3601
    assert [client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": f"192.0.2.{i}"}).status_code
            for i in range(3)] == [200, 200, 429]
    clock.now += 86400
    assert client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": "192.0.2.99"}).status_code == 200


def test_a_refused_caller_does_not_use_up_the_api_cap(client, convex, monkeypatch):
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (6, 1000), "confirm": (600, 2000)})
    assert [client.post("/map/save", json=SAVE).status_code for _ in range(8)] == [200] * 5 + [429] * 3
    assert len(mapwrite._global["save"]) == 5


def test_each_caller_limit_is_at_most_a_quarter_of_the_api_cap():
    for op in ("save", "confirm"):
        per_caller = dict(zip(mapwrite.WINDOWS_S, mapwrite.LIMITS[op]))
        for window, cap in zip(mapwrite.GLOBAL_WINDOWS_S, mapwrite.GLOBAL_LIMITS[op]):
            assert per_caller[window] * 4 <= cap, (op, window)


def test_the_api_cap_holds_only_times(client, convex, lifted):
    client.post("/map/save", json=SAVE)
    assert mapwrite._global["save"] and all(isinstance(t, float) for t in mapwrite._global["save"])


def test_every_write_that_passes_the_limits_counts_even_if_it_then_fails(client, convex, monkeypatch):
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (3, 1000), "confirm": (600, 2000)})
    monkeypatch.setattr(mapwrite, "LIMITS", {"save": (10**6,) * 3, "confirm": (10**6,) * 3})
    convex.error = TimeoutError()
    assert client.post("/map/save", json=SAVE).status_code == 503
    convex.error = None
    convex.answer = udf(422, "map_rejected")
    assert client.post("/map/save", json=SAVE).status_code == 422
    assert client.post("/map/save", json={**SAVE, "lat": "north"}).status_code == 400
    convex.answer = Answer(200, {"id": ID})
    r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()["error"]) == (429, "rate_limited")
    assert r.json()["detail"].startswith("the map is busy, try again in ")
    assert len(convex.calls) == 2


def test_the_api_cap_values_are_the_ones_the_runbook_promises():
    assert mapwrite.GLOBAL_WINDOWS_S == (3600, 86400)
    assert mapwrite.GLOBAL_LIMITS == {"save": (300, 1000), "confirm": (600, 2000)}
    assert mapwrite.LIMITS == {"save": (5, 30, 100), "confirm": (15, 60, 200)}


def test_the_api_cap_never_holds_more_than_a_day_of_writes(convex, clock, monkeypatch):
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (10**6, 50), "confirm": (600, 2000)})
    for day in range(4):
        for i in range(80):
            mapwrite.take("save", f"caller-{day}-{i}")
            clock.now += 60
        clock.now += 86400
        assert len(mapwrite._global["save"]) <= 50
    mapwrite.take("save", "late")
    assert len(mapwrite._global["save"]) <= 1


def test_a_caller_over_its_own_limit_is_told_so_even_when_the_api_cap_is_also_full(client, convex, monkeypatch):
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (5, 1000), "confirm": (600, 2000)})
    assert [client.post("/map/save", json=SAVE).status_code for _ in range(5)] == [200] * 5
    r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()["error"]) == (429, "caller_limited")


@pytest.mark.parametrize("seconds, words", [(30, "a minute"), (60, "a minute"), (61, "2 minutes"), (3000, "50 minutes"),
                                            (5340, "89 minutes"), (5400, "2 hours"), (80000, "23 hours")])
def test_the_wait_is_put_in_words(seconds, words):
    assert mapwrite._how_long(seconds) == words
    assert mapwrite.map_busy(seconds)["detail"] == f"the map is busy, try again in {words}"


def test_convex_busy_still_says_a_minute(client, convex, lifted):
    convex.answer = udf(429, "rate_limited")
    assert client.post("/map/save", json=SAVE).json()["detail"] == "the map is busy, try again in a minute"


NOT_JSON_TYPES = ["text/plain", "text/plain;charset=UTF-8", "application/x-www-form-urlencoded",
                  "multipart/form-data; boundary=x", None, "", "application/jsonp", "text/json",
                  "application/json-patch+json", "application/x-json"]


@pytest.mark.parametrize("path, body", [("/map/save", SAVE), ("/map/confirm", CONFIRM)])
@pytest.mark.parametrize("ctype", NOT_JSON_TYPES)
def test_a_body_not_declared_as_json_is_refused_before_anything_else(client, convex, lifted, path, body, ctype):
    headers = {} if ctype is None else {"content-type": ctype}
    r = client.post(path, content=json.dumps(body).encode(), headers=headers)
    assert (r.status_code, r.json()) == (415, mapwrite.NOT_JSON)
    assert convex.calls == []


@pytest.mark.parametrize("path, body, answer", [
    ("/map/save", SAVE, {"id": ID}),
    ("/map/confirm", CONFIRM, {"confirmations": 1}),
])
@pytest.mark.parametrize("ctype", ["application/json", "application/json; charset=utf-8", "Application/JSON",
                                   "application/json ;charset=UTF-8"])
def test_json_with_or_without_parameters_is_accepted(client, convex, lifted, path, body, answer, ctype):
    convex.answer = Answer(200, answer)
    r = client.post(path, content=json.dumps(body).encode(), headers={"content-type": ctype})
    assert (r.status_code, r.json()) == (200, answer)


def test_a_refused_content_type_takes_no_token_from_the_caller_or_the_cap(client, convex):
    for _ in range(20):
        r = client.post("/map/save", content=json.dumps(SAVE).encode(), headers={"content-type": "text/plain"})
        assert r.status_code == 415
    assert mapwrite._hits == {} and not mapwrite._global["save"]
    assert [client.post("/map/save", json=SAVE).status_code for _ in range(5)] == [200] * 5


def test_the_real_api_serves_both_map_routes(contract_client, convex, lifted):
    assert contract_client.post("/map/save", json=SAVE).json() == {"id": ID}
    convex.answer = Answer(200, {"confirmations": 1})
    assert contract_client.post("/map/confirm", json=CONFIRM).json() == {"confirmations": 1}
    assert [c["url"] for c in convex.calls] == [f"{SITE}/map/save", f"{SITE}/map/confirm"]


def test_the_real_api_keys_map_callers_like_the_report_budget(contract_client, convex, monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    a = [contract_client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": "1.2.3.4"}).status_code
         for _ in range(6)]
    b = [contract_client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": "5.6.7.8"}).status_code
         for _ in range(6)]
    assert a == b == [200] * 5 + [429]
    monkeypatch.delenv("TRUST_CF_CONNECTING_IP")
    mapwrite._hits.clear()
    c = [contract_client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": f"9.9.9.{i}"}).status_code
         for i in range(6)]
    assert c == [200] * 5 + [429]


def test_the_real_api_refuses_a_map_write_not_declared_as_json(contract_client, convex, lifted):
    r = contract_client.post("/map/save", content=json.dumps(SAVE).encode(), headers={"content-type": "text/plain"})
    assert (r.status_code, r.json()) == (415, mapwrite.NOT_JSON)
    assert convex.calls == []


def test_the_map_routes_are_not_in_the_shared_socket_peer_limiter():
    import serve.app as appmod

    assert not [path for path in appmod.RATE_LIMIT_DEFAULTS if path.startswith("/map")]


APP_FIXTURES = ROOT / "mobile" / "scripts" / "fixtures"


@pytest.mark.parametrize("value, rounded", json.loads((APP_FIXTURES / "roundCoord.json").read_text())["cases"])
def test_the_server_rounds_every_point_in_the_shared_table_as_the_app_does(value, rounded):
    assert mapwrite._round(value) == rounded


def test_the_apps_own_save_body_is_taken_by_the_real_routes_as_it_is(contract_client, convex, lifted):
    raw = (APP_FIXTURES / "mapSaveBody.json").read_bytes()
    body = json.loads(raw)
    assert "address" not in body and "title_en" not in body
    assert (body["lat"], body["lng"]) == (37.765, -122.419)
    r = contract_client.post("/map/save", content=raw, headers={"content-type": "application/json"})
    assert (r.status_code, r.json()) == (200, {"id": ID})
    [call] = convex.calls
    assert call["body"] == body


@pytest.mark.parametrize("path", ["/map/save", "/map/confirm"])
def test_a_body_not_declared_as_json_is_answered_without_reading_it(contract_client, convex, lifted, path):
    import asyncio

    sent = []
    reads = []

    async def receive():
        reads.append(path)
        pytest.fail("the body was read before the content type was checked")

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
             "headers": [(b"host", b"testserver"), (b"content-type", b"text/plain"), (b"content-length", b"2")],
             "client": ("127.0.0.1", 50000), "server": ("testserver", 80)}
    asyncio.run(contract_client.app(scope, receive, send))
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    assert reads == []
    assert start["status"] == 415
    assert json.loads(body) == mapwrite.NOT_JSON
    assert convex.calls == [] and mapwrite._hits == {}


def _answered(r):
    return {"status": r.status_code, "body": r.json(), "retry_after": r.headers.get("retry-after")}


def test_the_real_routes_answer_as_the_app_replays_them(contract_client, convex, monkeypatch):
    answers = {}
    for _ in range(mapwrite.LIMITS["save"][0]):
        assert contract_client.post("/map/save", json=SAVE).status_code == 200
    answers["save_caller_limited"] = _answered(contract_client.post("/map/save", json=SAVE))
    convex.answer = Answer(200, {"confirmations": 1})
    for _ in range(mapwrite.LIMITS["confirm"][0]):
        assert contract_client.post("/map/confirm", json=CONFIRM).status_code == 200
    answers["confirm_caller_limited"] = _answered(contract_client.post("/map/confirm", json=CONFIRM))
    monkeypatch.setattr(mapwrite, "LIMITS", {"save": (10**6,) * 3, "confirm": (10**6,) * 3})
    convex.answer = udf(429, "rate_limited")
    answers["save_rate_limited"] = _answered(contract_client.post("/map/save", json=SAVE))
    answers["confirm_rate_limited"] = _answered(contract_client.post("/map/confirm", json=CONFIRM))
    convex.answer = udf(404, "not_found")
    answers["confirm_not_found"] = _answered(contract_client.post("/map/confirm", json=CONFIRM))
    convex.answer = udf(422, "map_rejected")
    answers["save_rejected"] = _answered(contract_client.post("/map/save", json=SAVE))
    convex.error = TimeoutError()
    answers["save_unavailable"] = _answered(contract_client.post("/map/save", json=SAVE))
    convex.error = None
    convex.answer = Answer(200, {"id": ID})
    monkeypatch.setattr(mapwrite, "_global", {"save": deque(), "confirm": deque()})
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (1, 1000), "confirm": (600, 2000)})
    assert contract_client.post("/map/save", json=SAVE).status_code == 200
    answers["save_map_busy"] = _answered(contract_client.post("/map/save", json=SAVE))
    pinned = json.loads((APP_FIXTURES / "mapAnswers.json").read_text())
    assert answers == pinned, json.dumps(answers, indent=2)


class AreaOf:
    """A stand-in for area_of that records each point it is asked about, with what the limits and Convex had seen."""

    def __init__(self, convex, answer="Mission"):
        self.convex = convex
        self.answer = answer
        self.calls = []

    def __call__(self, lat, lng):
        self.calls.append({"point": (lat, lng), "taken": len(mapwrite._global["save"]), "sent": len(self.convex.calls)})
        if isinstance(self.answer, BaseException):
            raise self.answer
        return self.answer


def sent_body(convex):
    [call] = convex.calls
    return call["body"]


@pytest.mark.parametrize("area", ["Mission", None, "", 5, ["Mission"]])
def test_a_body_that_carries_an_area_is_400_and_sends_nothing(convex, lifted, area):
    area_of = AreaOf(convex)
    r = make_client(area_of=area_of).post("/map/save", json={**SAVE, "area": area})
    assert (r.status_code, r.json()) == (400, {"error": "bad_request", "detail": "area is set by the server, not the app"})
    assert convex.calls == [] and area_of.calls == []


def test_area_of_gets_exactly_the_rounded_point_once_the_limits_and_body_checks_pass(convex, lifted):
    area_of = AreaOf(convex)
    r = make_client(area_of=area_of).post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (200, {"id": ID})
    assert area_of.calls == [{"point": (37.765, -122.419), "taken": 1, "sent": 0}]


def test_a_name_goes_to_convex_as_area(convex, lifted):
    make_client(area_of=AreaOf(convex, "Castro and Upper Market")).post("/map/save", json=SAVE)
    expected = {k: v for k, v in SAVE.items() if k not in mapwrite.DROPPED}
    expected.update(lat=37.765, lng=-122.419, city_open_nearby=2.0, area="Castro and Upper Market")
    assert sent_body(convex) == expected


@pytest.mark.parametrize("answer", [None, 5, b"Mission", ["Mission"], ValueError("37.765 -122.419 Mission"),
                                    RuntimeError("boom"), TimeoutError()])
def test_no_name_or_a_raise_means_no_area_and_the_save_still_succeeds(convex, lifted, caplog, answer):
    with caplog.at_level(logging.DEBUG):
        r = make_client(area_of=AreaOf(convex, answer)).post("/map/save", json=SAVE)
    assert r.status_code == 200
    assert r.json() == {"id": ID}
    assert "area" not in sent_body(convex)
    if isinstance(answer, BaseException):
        assert f"map area name skipped: {type(answer).__name__}" in caplog.text
    for secret in ("37.765", "-122.419", "Mission", "boom"):
        assert secret not in caplog.text


@pytest.mark.parametrize("change", [{"lat": 91}, {"category": ""}, {"request_id": "x"}, {"unknown": 1}, {"area": "Mission"}])
def test_a_malformed_save_never_asks_for_a_name(convex, lifted, change):
    area_of = AreaOf(convex)
    assert make_client(area_of=area_of).post("/map/save", json={**SAVE, **change}).status_code == 400
    assert area_of.calls == [] and convex.calls == []


def test_a_save_refused_before_its_body_is_read_never_asks_for_a_name(convex, lifted):
    area_of = AreaOf(convex)
    client = make_client(area_of=area_of)
    assert client.post("/map/save", content=json.dumps(SAVE).encode(), headers={"content-type": "text/plain"}).status_code == 415
    assert client.post("/map/save", json={**SAVE, "display_name": "x" * mapwrite.BODY_MAX}).status_code == 413
    assert area_of.calls == [] and convex.calls == []


def test_a_save_over_the_limits_never_asks_for_a_name(convex):
    area_of = AreaOf(convex)
    client = make_client(area_of=area_of)
    codes = [client.post("/map/save", json=SAVE).status_code for _ in range(7)]
    assert codes == [200] * 5 + [429] * 2
    assert len(area_of.calls) == 5


def test_a_save_over_the_api_cap_never_asks_for_a_name(convex, monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (2, 1000), "confirm": (600, 2000)})
    area_of = AreaOf(convex)
    client = make_client(area_of=area_of)
    codes = [client.post("/map/save", json=SAVE, headers={"cf-connecting-ip": f"203.0.113.{i}"}).status_code
             for i in range(4)]
    assert codes == [200, 200, 429, 429]
    assert len(area_of.calls) == 2


@pytest.mark.parametrize("unset", ["MAP_CONVEX_URL", "MAP_WRITE_KEY"])
def test_a_map_that_is_not_set_up_never_asks_for_a_name(convex, lifted, monkeypatch, unset):
    monkeypatch.delenv(unset)
    area_of = AreaOf(convex)
    r = make_client(area_of=area_of).post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    assert area_of.calls == [] and convex.calls == []


def test_a_map_set_up_by_the_settings_file_asks_for_a_name_after_it_is_read(convex, lifted, monkeypatch):
    monkeypatch.delenv("MAP_WRITE_KEY")
    area_of = AreaOf(convex)
    r = make_client(load_env=lambda: monkeypatch.setenv("MAP_WRITE_KEY", KEY), area_of=area_of).post("/map/save", json=SAVE)
    assert r.status_code == 200 and len(area_of.calls) == 1
    assert sent_body(convex).get("area") == "Mission"


def test_an_encampment_is_refused_here_as_convex_refuses_it_and_never_asks_for_a_name(convex, lifted):
    area_of = AreaOf(convex)
    body = {**SAVE, "category": "encampment", "model_label": "encampment", "submitted_label": "encampment"}
    r = make_client(area_of=area_of).post("/map/save", json=body)
    assert (r.status_code, r.json()) == (422, mapwrite.NOT_MAPPED)
    assert area_of.calls == [] and convex.calls == []


@pytest.mark.parametrize("category", ["Encampment", " encampment", "encampments"])
def test_only_the_exact_label_is_refused_here_as_in_convex(convex, lifted, category):
    make_client().post("/map/save", json={**SAVE, "category": category})
    assert len(convex.calls) == 1


def test_the_api_refuses_the_categories_convex_keeps_off_the_map():
    text = (ROOT / "convex/functions/reports.ts").read_text()
    listed = re.search(r"export const NOT_MAPPED = new Set\(\[([^\]]*)\]\);", text)
    assert listed, "convex/functions/reports.ts lists NOT_MAPPED"
    assert mapwrite.OFF_MAP == set(re.findall(r"'([a-z_]+)'", listed.group(1)))
    assert re.search(r"if \(NOT_MAPPED\.has\(args\.category\)\) \{\s*throw new ConvexError\('encampment_not_mapped'\);",
                     text), "Convex compares the category as it is sent, with no change of case or spaces"


def test_a_repeat_with_a_new_name_goes_with_the_same_request_id(convex, lifted):
    area_of = AreaOf(convex)
    client = make_client(area_of=area_of)
    first = client.post("/map/save", json=SAVE)
    area_of.answer = "Noe Valley"
    convex.answer = Answer(200, {"id": ID, "repeated": True})
    again = client.post("/map/save", json=SAVE)
    assert first.json() == again.json() == {"id": ID}
    assert [(c["body"]["request_id"], c["body"].get("area")) for c in convex.calls] == [(REQUEST, "Mission"),
                                                                                  (REQUEST, "Noe Valley")]


def place(jurisdiction_id):
    return resolver.Jurisdiction(id=jurisdiction_id, kind="adapter_city", name=jurisdiction_id, county=None,
                                 near_boundary=False, place_geoid=None, county_fips=None)


@pytest.fixture()
def lookups(monkeypatch):
    """Patches the resolver and area_name for serve.app._map_area. resolved maps a point to the resolver's id; asked
    records every area_name call and every resolve."""
    record = types.SimpleNamespace(asked=[], resolved={}, available=True, resolves=[])

    def fake_area_name(lat, lng, jurisdiction_id):
        record.asked.append((lat, lng, jurisdiction_id))
        return {"sf": "Mission", "la": "Venice", "sd": "Pacific Beach"}[jurisdiction_id]

    def fake_resolve(lat, lng):
        record.resolves.append((lat, lng))
        return place(record.resolved[(lat, lng)])

    monkeypatch.setattr(area_names, "area_name", fake_area_name)
    monkeypatch.setattr(resolver, "available", lambda: record.available)
    monkeypatch.setattr(resolver, "resolve", fake_resolve)
    return record


SD_SAVE = {**SAVE, "lat": 32.7971234, "lng": -117.2541234, "jurisdiction": "sd"}


def reports_on_in_san_diego(monkeypatch):
    """The real API takes a San Diego save only while its reports are on (#354, test_map_place.py)."""
    fake_report = sys.modules["serve.claude_report"]
    monkeypatch.setattr(fake_report, "v2_enabled", lambda: {"sd"}, raising=False)
    monkeypatch.setattr(fake_report, "v2_pack", lambda pack_id: {"kind": "adapter_city"}, raising=False)


def app_area_client():
    import serve.app as appmod

    return make_client(area_of=appmod._map_area)


@pytest.mark.parametrize("setting", [None, "", " ", ",", " , ,"])
def test_with_the_setting_unset_or_empty_there_is_no_lookup_at_all(convex, lifted, lookups, monkeypatch, setting):
    if setting is not None:
        monkeypatch.setenv("MAP_AREA_CITIES", setting)
    lookups.resolved = {(37.765, -122.419): "sf", (32.797, -117.254): "sd"}
    client = app_area_client()
    for body in (SAVE, SD_SAVE):
        assert client.post("/map/save", json=body).status_code == 200
    assert lookups.asked == [] and lookups.resolves == []
    assert ["area" in c["body"] for c in convex.calls] == [False, False]


@pytest.mark.parametrize("setting", ["sd", " sd ", "sd,", "sd,sd", "sf,la,sd", " la , sd , sf "])
def test_sd_is_looked_up_only_for_sd(convex, lifted, lookups, monkeypatch, setting):
    monkeypatch.setenv("MAP_AREA_CITIES", setting)
    lookups.resolved = {(37.765, -122.419): "sf", (32.797, -117.254): "sd", (34.05, -118.25): "la"}
    client = app_area_client()
    for body in (SAVE, SD_SAVE, {**SAVE, "lat": 34.05, "lng": -118.25, "jurisdiction": "la"}):
        assert client.post("/map/save", json=body).status_code == 200
    assert lookups.asked == [(32.797, -117.254, "sd")]
    assert [c["body"].get("area") for c in convex.calls] == [None, "Pacific Beach", None]


@pytest.mark.parametrize("setting", ["sf", "la", "sf,la"])
def test_a_city_the_privacy_text_does_not_describe_gets_no_lookup(convex, lifted, lookups, monkeypatch, setting):
    monkeypatch.setenv("MAP_AREA_CITIES", setting)
    lookups.resolved = {(37.765, -122.419): "sf", (34.05, -118.25): "la"}
    client = app_area_client()
    for body in (SAVE, {**SAVE, "lat": 34.05, "lng": -118.25, "jurisdiction": "la"}):
        assert client.post("/map/save", json=body).status_code == 200
    assert lookups.asked == []


@pytest.mark.parametrize("setting", ["sd,oakland", "sd,SD", "sd;sf", "sd,ca_generic", "sd,outside_ca", "*", "all",
                                     "sd,s d"])
def test_any_city_but_sf_la_and_sd_in_the_setting_turns_every_lookup_off(convex, lifted, lookups, monkeypatch, setting):
    monkeypatch.setenv("MAP_AREA_CITIES", setting)
    lookups.resolved = {(32.797, -117.254): "sd"}
    assert app_area_client().post("/map/save", json=SD_SAVE).status_code == 200
    assert lookups.asked == [] and lookups.resolves == []
    assert mapwrite.area_cities() == frozenset()


def test_the_resolver_names_the_city_never_the_body(convex, lifted, lookups, monkeypatch):
    monkeypatch.setenv("MAP_AREA_CITIES", "sd")
    lookups.resolved = {(37.765, -122.419): "sf", (32.797, -117.254): "sd"}
    client = app_area_client()
    assert client.post("/map/save", json={**SAVE, "jurisdiction": "sd"}).status_code == 200
    assert client.post("/map/save", json={**SD_SAVE, "jurisdiction": "la"}).status_code == 200
    assert client.post("/map/save", json={k: v for k, v in SD_SAVE.items() if k != "jurisdiction"}).status_code == 200
    assert lookups.asked == [(32.797, -117.254, "sd")] * 2
    assert [c["body"].get("area") for c in convex.calls] == [None, "Pacific Beach", "Pacific Beach"]


def test_a_body_saying_la_at_an_sf_point_looks_up_sf(convex, lifted, lookups, monkeypatch):
    monkeypatch.setattr(mapwrite, "AREA_LOOKUP_DESCRIBED", mapwrite.AREA_CITIES)
    monkeypatch.setenv("MAP_AREA_CITIES", "sf,la")
    lookups.resolved = {(37.765, -122.419): "sf"}
    assert app_area_client().post("/map/save", json={**SAVE, "jurisdiction": "la"}).status_code == 200
    assert lookups.asked == [(37.765, -122.419, "sf")]
    assert sent_body(convex).get("area") == "Mission"


def test_without_the_boundary_file_there_is_no_name_and_no_v1_box(convex, lifted, lookups, monkeypatch):
    import serve.app as appmod

    monkeypatch.setattr(mapwrite, "AREA_LOOKUP_DESCRIBED", mapwrite.AREA_CITIES)
    monkeypatch.setenv("MAP_AREA_CITIES", "sf,la,sd")
    lookups.available = False
    assert appmod._in_v1_sf(37.765, -122.419)
    assert app_area_client().post("/map/save", json=SAVE).status_code == 200
    assert lookups.asked == [] and lookups.resolves == []
    assert "area" not in sent_body(convex)


def test_a_resolver_that_raises_or_answers_no_jurisdiction_gives_no_name(convex, lifted, lookups, monkeypatch, caplog):
    monkeypatch.setenv("MAP_AREA_CITIES", "sd")
    client = app_area_client()
    with caplog.at_level(logging.DEBUG):
        assert client.post("/map/save", json=SD_SAVE).status_code == 200
    assert "map area name skipped: KeyError" in caplog.text and "32.797" not in caplog.text
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: {"id": "sd"})
    assert client.post("/map/save", json=SD_SAVE).status_code == 200
    assert lookups.asked == []
    assert ["area" in c["body"] for c in convex.calls] == [False, False]


def test_a_name_area_name_gives_that_is_not_clean_is_left_out(convex, lifted, lookups, monkeypatch):
    monkeypatch.setenv("MAP_AREA_CITIES", "sd")
    lookups.resolved = {(32.797, -117.254): "sd"}
    for given, sent in (("Mission\u200bBay", None), ("Fisherman\u2019s   Wharf", "Fisherman's Wharf"), ("", None)):
        monkeypatch.setattr(area_names, "area_name", lambda lat, lng, jurisdiction_id, given=given: given)
        convex.calls.clear()
        assert app_area_client().post("/map/save", json=SD_SAVE).status_code == 200
        assert sent_body(convex).get("area") == sent


def test_the_real_api_names_the_area_through_the_resolver(contract_client, convex, lifted, lookups, monkeypatch):
    reports_on_in_san_diego(monkeypatch)
    monkeypatch.setenv("MAP_AREA_CITIES", "sd")
    lookups.resolved = {(32.797, -117.254): "sd"}
    assert contract_client.post("/map/save", json=SD_SAVE).json() == {"id": ID}
    assert sent_body(convex).get("area") == "Pacific Beach"


def test_the_real_api_asks_for_no_name_by_default(contract_client, convex, lifted, lookups, monkeypatch):
    reports_on_in_san_diego(monkeypatch)
    lookups.resolved = {(32.797, -117.254): "sd"}
    assert contract_client.post("/map/save", json=SD_SAVE).json() == {"id": ID}
    assert lookups.asked == [] and "area" not in sent_body(convex)


POLICY_SENTENCES = {
    "sf": "When you tap Add to map for a report in San Francisco, our server also sends DataSF the location rounded to "
          "about 100 meters, to find the name of the area near it.",
    "la": "When you tap Add to map for a report in Los Angeles, our server also sends the city's open-data service a "
          "small area around the location rounded to about 100 meters, to find the name of the area near it.",
}


def plain(text):
    return re.sub(r"\s+", " ", text.replace("\u2019", "'"))


def published_policy():
    """docs/PRIVACY.md down to its one "---" line: the policy itself. The maintainer notes below it quote sentences,
    and a quote there must not pass for the policy."""
    lines = (ROOT / "docs/PRIVACY.md").read_text(encoding="utf-8").split("\n")
    assert lines.count("---") == 1, "docs/PRIVACY.md has one --- line, between the policy and the maintainer notes"
    cut = lines.index("---")
    assert any(line.startswith("## Notes for maintainers") for line in lines[cut:]), "the notes come after the --- line"
    return plain("\n".join(lines[:cut]))


def test_every_city_that_gets_a_lookup_but_sd_has_its_sentence_in_the_privacy_text():
    """San Diego sends nothing, so it needs no sentence. A city whose lookup asks a city service is allowed only once
    docs/PRIVACY.md says so, in design's words."""
    assert "sd" in mapwrite.AREA_LOOKUP_DESCRIBED and mapwrite.AREA_LOOKUP_DESCRIBED <= mapwrite.AREA_CITIES
    privacy = published_policy()
    for city in sorted(mapwrite.AREA_LOOKUP_DESCRIBED - {"sd"}):
        assert city in POLICY_SENTENCES, f"{city} has no privacy sentence to look for"
        assert plain(POLICY_SENTENCES[city]) in privacy, f"docs/PRIVACY.md does not describe {city}'s area lookup"


SD_POLICY_SENTENCES = (
    "the name of the area near that location, such as a neighborhood, if one was found",
    "Anyone can see the map. The map service gives out only the kind of problem, the kind of city work it belongs to, "
    "the rounded location, the day it was added, the +1 count and, if one was found, the name of the area near it.",
)


def test_san_diego_gets_area_names_only_while_the_privacy_text_says_the_map_stores_and_shows_them():
    """sd is in AREA_LOOKUP_DESCRIBED, so docs/PRIVACY.md has to hold design's two area sentences: what the map
    stores, and what anyone can see."""
    assert "sd" in mapwrite.AREA_LOOKUP_DESCRIBED
    privacy = published_policy()
    for sentence in SD_POLICY_SENTENCES:
        assert plain(sentence) in privacy, f"docs/PRIVACY.md lacks: {sentence}"


def test_the_real_map_area_names_a_san_diego_save_from_a_small_made_up_file(convex, lifted, monkeypatch, tmp_path):
    """The real _map_area and the real area_name, with the resolver faked and a made-up San Diego file in place of
    the adapter's. San Diego's lookup reads that file only, so nothing leaves the machine, and nothing is written
    outside tmp_path."""
    from serve.cities import ADAPTERS, sd

    rows = ["service_request_id,lat,lng,comm_plan_name"]
    rows += [f"10{i},32.797{i},-117.254{i},PACIFIC BEACH" for i in range(5)]
    rows.append("200,32.801,-117.25,MISSION BAY PARK")
    (tmp_path / sd.CSV_NAME).write_text("\n".join(rows) + "\n", encoding="utf-8")
    monkeypatch.setattr(ADAPTERS["sd"], "cache_dir", tmp_path)
    monkeypatch.setattr(area_names, "_sd_index", None)
    monkeypatch.setattr(area_names, "_sd_build", None)
    monkeypatch.setattr(resolver, "available", lambda: True)
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: place("sd"))
    monkeypatch.setenv("MAP_AREA_CITIES", "sd")
    assert app_area_client().post("/map/save", json=SD_SAVE).status_code == 200
    assert sent_body(convex).get("area") == "Pacific Beach"
    assert ADAPTERS["sd"].csv_path == tmp_path / sd.CSV_NAME


@pytest.mark.parametrize("setting, line", [
    (None, "map area names are on for: none"),
    ("", "map area names are on for: none"),
    ("sd", "map area names are on for: sd"),
    (" sd , sd ", "map area names are on for: sd"),
    ("sf", "map area names are on for: none; held back until the privacy text describes them: sf"),
    ("sd,la,sf", "map area names are on for: sd; held back until the privacy text describes them: la, sf"),
    ("sd,oakland", "map area names are on for: none, since MAP_AREA_CITIES names a city other than sf, la and sd"),
])
def test_the_startup_line_says_which_cities_are_on(monkeypatch, setting, line):
    monkeypatch.delenv("MAP_AREA_CITIES", raising=False)
    if setting is not None:
        monkeypatch.setenv("MAP_AREA_CITIES", setting)
    assert mapwrite.area_cities_line() == line
    assert "oakland" not in line


def test_the_api_says_it_once_at_startup(monkeypatch, caplog):
    import serve.app as appmod

    monkeypatch.setenv("MAP_AREA_CITIES", "sd")
    monkeypatch.setattr(appmod, "_warm_city_cache", lambda: None)
    with caplog.at_level(logging.DEBUG):
        appmod._startup()
    lines = [r.getMessage() for r in caplog.records if r.name == "snap311" and "map area names" in r.getMessage()]
    assert lines == ["map area names are on for: sd"]


def _source_constant(path, name):
    tree = ast.parse((ROOT / path).read_text())
    [value] = [node.value for node in tree.body if isinstance(node, ast.Assign)
               and [getattr(t, "id", None) for t in node.targets] == [name]]
    return ast.literal_eval(value)


def test_the_name_lookup_and_the_map_call_together_normally_take_ten_seconds_or_less():
    """Normally, not at most: urllib's timeout is for each socket step of the map call, and the first save after a
    restart can wait for the boundary file."""
    lookup = _source_constant("serve/area_name.py", "TIMEOUT_S")
    call = _source_constant("serve/mapwrite.py", "TIMEOUT_S")
    assert (lookup, call) == (area_names.TIMEOUT_S, mapwrite.TIMEOUT_S)
    assert lookup + call <= 10
