"""ANTHROPIC_BASE_URL is gated as the city host overrides are (serve/overrides.py), because the API key goes wherever it
points.

- Only an https URL on api.anthropic.com (port 443) or on loopback (a loopback IP literal or localhost) is taken, with
  no user part, whitespace or control character. Unset or empty, it is the official URL.
- Any other value is refused before a client is built or the key is read: serve.claude_report._client raises a
  ReportError, and the API treats the report writer as not configured, exactly as without a key: /health says
  report_ready false, and /report answers the same 503 before the rate limit, so it uses no budget.
- The refusal is logged once per value, by the setting's name, never the value.
- The allowed value is handed to the SDK explicitly, so the SDK never picks a base URL of its own."""
import logging

import anthropic
import pytest

from serve import claude_report, overrides
from serve.tests.test_contracts import _claude_calls, _report_body, client

REFUSED = ["http://127.0.0.1:9", "http://api.anthropic.com", "https://evil.example",
           "https://api.anthropic.com.evil.example", "https://api.anthropic.com:8443", "https://x@api.anthropic.com", "https://:@api.anthropic.com",
           "https://api.anthropic.com@evil.example", "https://evil.example\\@api.anthropic.com", "https://10.0.0.1",
           "https://0.0.0.0:9", "https://[::1%25lo]:9", "https://api.anthropic.com/\tx", "https://api.anthropic.com.",
           "ftp://127.0.0.1", "api.anthropic.com", "https://127.0.0.1:bad", "https://localhost.evil.example",
           "https://x@localhost:9", "https://x@127.0.0.1:9", "https://[::ffff:10.0.0.1]", "https://127.1"]
ALLOWED = ["https://api.anthropic.com", "https://api.anthropic.com/", "https://api.anthropic.com:443",
           "https://127.0.0.1:9", "https://127.0.0.2:8443/v", "https://[::1]:9", "https://localhost:9",
           "https://[::ffff:127.0.0.1]:9"]
REFUSED_LINE = ("ANTHROPIC_BASE_URL is refused: it must be an https URL on api.anthropic.com or on loopback; "
                "the report writer is off")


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
    assert snap311_messages(caplog) == []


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


def test_a_real_client_on_loopback_points_where_the_setting_says(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://127.0.0.1:9")
    assert str(claude_report._client(3).base_url).rstrip("/") == "https://127.0.0.1:9"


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
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    assert appmod._report_ready() is False
