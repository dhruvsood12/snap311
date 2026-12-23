"""POST /map/save and POST /map/confirm (serve/mapwrite.py, #251): live-map writes reach Convex only through the API,
with a write key the app never holds. Convex is faked at serve.mapwrite._opener, so no test leaves the machine."""
import io
import json
import logging
import urllib.error
import urllib.request

import pytest

from serve import mapwrite
from serve.tests import test_contracts

client = test_contracts.client

URL = "https://happy-otter-123.convex.cloud"
KEY = "k" * 40
ID = "j57a1b2c3d4e5f6g7h8i9j0k1l2m3n4"
SAVE = {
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
    def __init__(self, answer=None, error=None):
        self.answer = answer if answer is not None else Answer(200, {"status": "success", "value": ID})
        self.error = error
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


@pytest.fixture()
def convex(monkeypatch):
    fake = FakeConvex()
    monkeypatch.setattr(mapwrite, "_opener", fake)
    monkeypatch.setenv("MAP_CONVEX_URL", URL)
    monkeypatch.setenv("MAP_WRITE_KEY", KEY)
    monkeypatch.setenv("RATE_LIMIT_MAP_SAVE", "1000000")
    monkeypatch.setenv("RATE_LIMIT_MAP_CONFIRM", "1000000")
    return fake


def udf_error(data):
    return Answer(560, {"status": "error", "errorMessage": "Uncaught ConvexError", "errorData": data, "logLines": []})


def test_save_forwards_only_stored_fields_with_the_key(client, convex):
    r = client.post("/map/save", json=SAVE)
    assert r.status_code == 200
    assert r.json() == {"id": ID}
    [call] = convex.calls
    assert call["url"] == f"{URL}/api/mutation"
    assert call["method"] == "POST"
    assert call["timeout"] == mapwrite.TIMEOUT_S
    assert call["headers"]["content-type"] == "application/json"
    assert call["body"]["path"] == "reports:apiSave"
    assert call["body"]["format"] == "json"
    args = call["body"]["args"]
    assert args["key"] == KEY
    assert "address" not in args and "title_en" not in args
    assert {k: v for k, v in args.items() if k != "key"} == {k: v for k, v in SAVE.items() if k not in mapwrite.DROPPED}
    assert KEY not in r.text


def test_confirm_forwards_the_id_with_the_key(client, convex):
    convex.answer = Answer(200, {"status": "success", "value": 2})
    r = client.post("/map/confirm", json={"id": ID})
    assert r.status_code == 200
    assert r.json() == {"confirmations": 2}
    [call] = convex.calls
    assert call["body"] == {"path": "reports:apiConfirm", "args": {"id": ID, "key": KEY}, "format": "json"}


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
])
def test_unset_or_malformed_settings_answer_503_and_send_nothing(client, convex, monkeypatch, env):
    monkeypatch.delenv("MAP_CONVEX_URL", raising=False)
    monkeypatch.delenv("MAP_WRITE_KEY", raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    for path, body in (("/map/save", SAVE), ("/map/confirm", {"id": ID})):
        r = client.post(path, json=body)
        assert r.status_code == 503
        assert r.json() == mapwrite.UNAVAILABLE
    assert convex.calls == []


def test_a_trailing_slash_on_the_url_is_allowed(client, convex, monkeypatch):
    monkeypatch.setenv("MAP_CONVEX_URL", URL + "/")
    assert client.post("/map/save", json=SAVE).status_code == 200
    assert convex.calls[0]["url"] == f"{URL}/api/mutation"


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
    {"key": "anything"},
    {"_id": "j57"},
    {"confirmations": 99},
])
def test_a_malformed_save_is_400_and_sends_nothing(client, convex, change):
    body = {**SAVE, **change}
    r = client.post("/map/save", content=json.dumps(body, allow_nan=True), headers={"content-type": "application/json"})
    assert r.status_code in (400, 422)
    assert convex.calls == []


@pytest.mark.parametrize("field", ["category", "display_name", "lat", "confidence", "chosen_by", "model_version"])
def test_a_save_missing_a_required_field_is_400(client, convex, field):
    body = {k: v for k, v in SAVE.items() if k != field}
    assert client.post("/map/save", json=body).status_code == 400
    assert convex.calls == []


@pytest.mark.parametrize("body", [{}, {"id": 3}, {"id": "short"}, {"id": "UPPER" * 5}, {"id": ID, "key": KEY},
                                  {"id": "../" * 10}])
def test_a_malformed_confirm_is_400_and_sends_nothing(client, convex, body):
    assert client.post("/map/confirm", json=body).status_code == 400
    assert convex.calls == []


@pytest.mark.parametrize("data, status, content", [
    ("rate_limited", 429, mapwrite.BUSY),
    ("encampment_not_mapped", 422, mapwrite.NOT_MAPPED),
    ("map_writes_closed", 503, mapwrite.UNAVAILABLE),
    ("unknown category", 422, mapwrite.REJECTED),
    (None, 422, mapwrite.REJECTED),
])
def test_convex_errors_map_to_short_answers(client, convex, data, status, content):
    convex.answer = udf_error(data)
    r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (status, content)


def test_a_report_that_is_gone_is_404_on_confirm(client, convex):
    convex.answer = udf_error("report not found")
    r = client.post("/map/confirm", json={"id": ID})
    assert (r.status_code, r.json()) == (404, mapwrite.NOT_FOUND)


@pytest.mark.parametrize("answer", [
    Answer(500, b"oops"),
    Answer(302, b""),
    Answer(401, {"status": "error"}),
    Answer(200, b"not json"),
    Answer(200, b"[1]"),
    Answer(200, {"status": "success", "value": None}),
    Answer(200, {"status": "success", "value": "UPPER-CASE-ID"}),
    Answer(200, b" " * (mapwrite.RESPONSE_MAX + 1)),
])
def test_an_unexpected_answer_is_503(client, convex, answer):
    convex.answer = answer
    r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)


@pytest.mark.parametrize("value", [0, -1, "2", None, True])
def test_an_unexpected_confirm_count_is_503(client, convex, value):
    convex.answer = Answer(200, {"status": "success", "value": value})
    assert client.post("/map/confirm", json={"id": ID}).status_code == 503


@pytest.mark.parametrize("error", [urllib.error.URLError("refused"), TimeoutError(), OSError("reset")])
def test_a_failed_call_is_503_and_logs_only_its_class(client, convex, caplog, error):
    convex.error = error
    with caplog.at_level(logging.WARNING, logger="snap311"):
        r = client.post("/map/save", json=SAVE)
    assert (r.status_code, r.json()) == (503, mapwrite.UNAVAILABLE)
    logged = caplog.text
    assert type(error).__name__ in logged
    for secret in (KEY, URL, "happy-otter", "refused", "reset", "37.76", "-122.41"):
        assert secret not in logged


def test_no_answer_or_log_ever_carries_the_key_or_the_url(client, convex, caplog):
    with caplog.at_level(logging.DEBUG):
        texts = []
        for answer in (Answer(200, {"status": "success", "value": ID}), udf_error("map_writes_closed"), Answer(500, b"")):
            convex.answer = answer
            texts.append(client.post("/map/save", json=SAVE).text)
    for text in texts + [caplog.text]:
        assert KEY not in text
        assert "happy-otter" not in text


def test_the_opener_follows_no_redirect_and_uses_no_proxy():
    handlers = mapwrite._opener.handlers
    assert any(isinstance(h, mapwrite._NoRedirect) for h in handlers)
    assert not any(type(h) is urllib.request.HTTPRedirectHandler for h in handlers)
    assert not any(isinstance(h, urllib.request.ProxyHandler) and h.proxies for h in handlers)
    assert mapwrite._NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://example.com/") is None


def test_the_per_client_limit_runs_before_convex(client, convex, monkeypatch):
    import serve.app as appmod

    monkeypatch.setenv("RATE_LIMIT_MAP_SAVE", "3")
    appmod._rate_buckets.clear()
    codes = [client.post("/map/save", json=SAVE).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    assert len(convex.calls) == 3


def test_the_default_limits_are_six_saves_and_twenty_confirms_a_minute(monkeypatch):
    import serve.app as appmod

    monkeypatch.delenv("RATE_LIMIT_MAP_SAVE", raising=False)
    monkeypatch.delenv("RATE_LIMIT_MAP_CONFIRM", raising=False)
    assert appmod._per_minute("/map/save") == 6
    assert appmod._per_minute("/map/confirm") == 20
