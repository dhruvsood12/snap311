"""POST /map/save and POST /map/confirm (serve/mapwrite.py, #251): live-map writes reach Convex only through the API,
with a write key the app never holds, under per-caller limits keyed like the /report budget. The routes are mounted on
a test app here, with client_of set as serve/app.py will set it. Convex is faked at serve.mapwrite._opener, so no
test leaves the machine."""
import io
import json
import logging
import re
import urllib.error
import urllib.request
from collections import deque
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from serve import mapwrite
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
    mapwrite._hits.clear()
    monkeypatch.setattr(mapwrite, "_swept_at", float("-inf"))
    monkeypatch.setattr(mapwrite, "_global", {"save": deque(), "confirm": deque()})
    return fake


@pytest.fixture()
def lifted(monkeypatch):
    monkeypatch.setattr(mapwrite, "LIMITS", {"save": (10**6,) * 3, "confirm": (10**6,) * 3})
    monkeypatch.setattr(mapwrite, "GLOBAL_LIMITS", {"save": (10**6,) * 2, "confirm": (10**6,) * 2})


def make_client(load_env=lambda: None):
    import serve.app as appmod

    app = FastAPI()
    app.include_router(mapwrite.make_router(lambda request: appmod._client_key(appmod._client_ip(request)), load_env))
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
