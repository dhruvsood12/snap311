"""A failed /report never logs an exception's text or a traceback. write_report's errors can carry Claude's output (its
wrapper keeps up to 200 characters of a validation error, which echoes the model's text) and request data such as the
photo's location, so serve/app.py logs only the exception's class, the classes it was raised from, an API status code
and a fixed reason (_failure_line). Claude and the city data are the fakes test_contracts.py uses."""
import logging
import re
import sys
from pathlib import Path

import pytest
from pydantic import BaseModel, Field, ValidationError

from serve.tests import test_contracts
from serve.tests.test_contracts import ROOT, ReportError
from serve.tests.test_resolver import install

client = test_contracts.client

COORDS = "37.802316, -122.448612"
URL = "https://reports.example.org/case/88412?lat=37.802316&lng=-122.448612"
PHONE = "(415) 555-0134"
EMAIL = "resident@example.org"
CLAUDE_TEXT = ("The resident reports a large pothole in the northbound lane outside 3601 Lyon St, about two feet across "
               "and deep enough to damage a tire; cars swerve into the bike lane to avoid it after dark. ") * 3
MESSAGE = f"{CLAUDE_TEXT}Location {COORDS}, see {URL} or call {PHONE} or write to {EMAIL}."
LEAKS = (COORDS, "37.802316", "122.448612", "37.80", "122.44", "reports.example.org", "88412", "lat=", PHONE,
         "555-0134", EMAIL, "example.org", "pothole", "Lyon St", "resident reports", "bike lane")


class ReportRefused(ReportError):
    pass


class ReportApiError(ReportError):
    pass


class APIStatusError(Exception):
    def __init__(self, message, status_code):
        super().__init__(message)
        self.status_code = status_code


class FalsyError(Exception):
    def __len__(self):
        return 0


class BoolRaisesError(Exception):
    def __bool__(self):
        raise RuntimeError(MESSAGE)


def raising(self):
    raise RuntimeError(MESSAGE)


class DictRaisesError(ReportError):
    __dict__ = property(raising)


class NameRaisesMeta(type):
    __name__ = property(raising)


class NameRaisesError(ReportError, metaclass=NameRaisesMeta):
    pass


class TracebackRaisesError(Exception):
    __traceback__ = property(raising)


class Report(BaseModel):
    title: str = Field(max_length=80)


def validation_error():
    try:
        Report(title=MESSAGE)
    except ValidationError as e:
        return e


def wrapped_validation_error():
    e = validation_error()
    try:
        raise ReportError(f"{type(e).__name__}: {str(e)[:200]}") from e
    except ReportError as wrapped:
        return wrapped


def api_error():
    try:
        raise ReportApiError(f"claude api error 529: {MESSAGE}") from APIStatusError(MESSAGE, 529)
    except ReportApiError as e:
        return e


def raised_from_none():
    try:
        raise ValueError(MESSAGE)
    except ValueError:
        try:
            raise ReportError(MESSAGE) from None
        except ReportError as e:
            return e


def caused_by(cause, kind=ReportError):
    try:
        raise kind(MESSAGE) from cause
    except kind as e:
        return e


def raise_value_error():
    raise ValueError(MESSAGE)


def raise_while_handling():
    try:
        raise ValueError(MESSAGE)
    except ValueError:
        raise KeyError(MESSAGE)


def raise_validation_error():
    Report(title=MESSAGE)


FAILURES = {
    "report_error": (lambda: ReportError(MESSAGE), "report failed: ReportError: the report writer failed"),
    "wrapped_validation_error": (wrapped_validation_error,
                                 "report failed: ReportError from ValidationError: the report writer failed"),
    "refused": (lambda: ReportRefused(MESSAGE), "report failed: ReportRefused: Claude declined to write it"),
    "api_status": (api_error, "report failed: ReportApiError from APIStatusError (HTTP 529): the Claude API call failed"),
    "raised_from_none": (raised_from_none, "report failed: ReportError: the report writer failed"),
    "falsy_cause": (lambda: caused_by(FalsyError(MESSAGE)),
                    "report failed: ReportError from FalsyError: the report writer failed"),
    "cause_whose_bool_raises": (lambda: caused_by(BoolRaisesError(MESSAGE)),
                                "report failed: ReportError from BoolRaisesError: the report writer failed"),
    "status_code_out_of_range": (lambda: caused_by(APIStatusError(MESSAGE, 10 ** 5000), ReportApiError),
                                 "report failed: ReportApiError from APIStatusError: the Claude API call failed"),
}
UNPRINTABLE = {
    "dict_property_raises": (lambda: DictRaisesError(MESSAGE), "report failed: <unprintable error>"),
    "class_name_raises": (lambda: NameRaisesError(MESSAGE), "report failed: <unprintable error>"),
}


def assert_no_leak(caplog):
    text = caplog.text
    for leak in LEAKS:
        assert leak not in text, (leak, text)
    assert "Traceback (most recent call last)" not in text and "The above exception" not in text
    assert all(r.exc_info is None and r.exc_text is None for r in caplog.records), text


def post_report(client, **over):
    return client.post("/report", json=test_contracts._report_body(client, **over))


def snap311_lines(caplog):
    return [(r.levelno, r.getMessage()) for r in caplog.records if r.name == "snap311"]


def failed_report_lines(client, monkeypatch, caplog, make):
    """The snap311 log lines of a /report whose write_report raises make(). It takes the factory, not the exception, so
    no frame of a failure report has an argument pytest can't print."""
    def boom(body, context=None):
        raise make()

    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    with caplog.at_level(logging.INFO):
        try:
            r = post_report(client)
        except Exception:
            r = None
    assert r is not None, "/report raised instead of answering 503"
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"
    assert_no_leak(caplog)
    return snap311_lines(caplog)


@pytest.mark.parametrize("name", FAILURES)
def test_a_report_error_logs_its_classes_and_a_fixed_reason_and_none_of_its_text(client, monkeypatch, caplog, name):
    make, line = FAILURES[name]
    assert "The resident" in str(make())
    assert failed_report_lines(client, monkeypatch, caplog, make) == [(logging.WARNING, line)]


@pytest.mark.parametrize("name", UNPRINTABLE)
def test_an_error_that_cannot_be_described_is_still_a_503_with_a_fixed_line(client, monkeypatch, caplog, name):
    make, line = UNPRINTABLE[name]
    assert failed_report_lines(client, monkeypatch, caplog, make) == [(logging.WARNING, line)]


def test_an_unexpected_error_whose_traceback_cannot_be_read_is_still_a_503(client, monkeypatch, caplog):
    lines = failed_report_lines(client, monkeypatch, caplog, lambda: TracebackRaisesError(MESSAGE))
    assert lines == [(logging.ERROR, "report crashed at <unprintable error>: TracebackRaisesError: unexpected error, "
                                     "traceback not logged")]


@pytest.mark.parametrize("raise_it, where, classes", [
    (raise_value_error, r"test_report_logs\.py:\d+ in raise_value_error", "ValueError"),
    (raise_while_handling, r"test_report_logs\.py:\d+ in raise_while_handling", "KeyError from ValueError"),
    (raise_validation_error, r"(?!app\.py:)(?!test_report_logs\.py:)[\w.]+\.py:\d+ in \w+", "ValidationError"),
], ids=["value_error", "raised_while_handling", "validation_error"])
def test_an_unexpected_error_logs_where_it_was_raised_and_no_traceback(client, monkeypatch, caplog, raise_it, where,
                                                                       classes):
    def boom(body, context=None):
        raise_it()

    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    with caplog.at_level(logging.INFO):
        r = post_report(client)
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"
    [(level, message)] = snap311_lines(caplog)
    assert level == logging.ERROR
    assert re.fullmatch(rf"report crashed at {where}: {classes}: unexpected error, traceback not logged", message), message
    assert_no_leak(caplog)


def test_a_failed_context_lookup_logs_no_location_or_text(client, monkeypatch, caplog, tmp_path):
    import serve.app as appmod

    def context_fails(label, lat, lng, v2=True):
        raise ValueError(MESSAGE)

    install(monkeypatch, tmp_path / "missing.geojson")
    monkeypatch.setattr(appmod, "_fallback_warned", set())
    monkeypatch.setattr(appmod, "_context_or_fallback", context_fails)
    with caplog.at_level(logging.INFO):
        r = post_report(client, location={"lat": 37.802316, "lng": -122.448612, "address": None})
    assert r.status_code == 200
    assert snap311_lines(caplog) == [
        (logging.WARNING, "no boundary file: /context answers as v1, /jurisdiction is 503 and /report counts only points "
                          "inside the app's v1 San Francisco box as San Francisco (scripts/fetch_boundaries.sh)"),
        (logging.WARNING, "context for report failed: ValueError: writing the report without city data"),
    ]
    assert_no_leak(caplog)


def test_the_failure_line_stops_on_a_cycle_and_after_a_few_classes():
    import serve.app as appmod

    a, b = KeyError(MESSAGE), ValueError(MESSAGE)
    a.__context__, b.__context__ = b, a
    assert appmod._failure_line(a, "fixed") == "KeyError from ValueError: fixed"
    chain = TypeError(MESSAGE)
    link = chain
    for kind in (ValueError, KeyError, OSError, LookupError, ArithmeticError):
        link.__cause__ = kind(MESSAGE)
        link = link.__cause__
    assert appmod._failure_line(chain, "fixed") == "TypeError from ValueError from KeyError from OSError: fixed"
    assert appmod._failure_line(APIStatusError(MESSAGE, True), "fixed") == "APIStatusError: fixed"
    assert appmod._raised_at(ValueError(MESSAGE)) == "an unknown line"


def test_the_body_limit_check_follows_a_falsy_or_bool_raising_exception_chain():
    import serve.app as appmod

    for middle in (FalsyError(MESSAGE), BoolRaisesError(MESSAGE)):
        outer = RuntimeError(MESSAGE)
        outer.__cause__ = middle
        middle.__cause__ = appmod._BodyTooLarge()
        assert appmod._from_body_limit(outer) is True


def test_every_failure_reason_names_a_report_error_of_the_real_claude_report_module():
    """test_contracts.py's client swaps serve.claude_report for a fake, so the tests above can't see a class renamed
    in the real module. Each REPORT_FAILURE_REASONS key must name a ReportError subclass there, and each subclass
    must have a reason, or its failures would log the generic one."""
    import importlib

    import serve.app as appmod

    real = importlib.import_module("serve.claude_report")
    assert Path(real.__file__).resolve() == ROOT / "serve" / "claude_report.py"
    subclasses = {name for name, value in vars(real).items()
                  if isinstance(value, type) and issubclass(value, real.ReportError) and value is not real.ReportError}
    assert set(appmod.REPORT_FAILURE_REASONS) == subclasses


@pytest.fixture
def real_report(monkeypatch):
    """The real app over the real report writer, its API call answered by test_report_v2's stub."""
    import importlib

    from fastapi.testclient import TestClient

    from serve.tests import test_report_v2 as v2

    monkeypatch.setenv("CLASSIFIER", "stub")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    real = importlib.import_module("serve.claude_report")
    monkeypatch.setitem(sys.modules, "serve.claude_report", real)
    import serve.app as appmod

    monkeypatch.setattr(appmod, "ENV_PATH", Path("/nonexistent/snap311-none"))
    monkeypatch.setattr(appmod, "_fallback_warned", set())
    appmod._report_hits.clear()

    def post(stop_reason="end_turn", content=None):
        write = real.write_report
        stub = v2.StubClient(v2.report(), stop_reason=stop_reason)
        stub.content = stub.content if content is None else content
        with monkeypatch.context() as m:
            m.setattr(real, "write_report", lambda body, context=None: write(body, context=context, client=stub))
            return TestClient(appmod.app).post("/report", json=dict(v2.request("en"), location=None))

    return appmod, real, post, lambda: TestClient(appmod.app).get("/health").json()


@pytest.mark.parametrize("stop_reason, line", [
    ("max_tokens", "ReportMaxTokens: Claude stopped at max_tokens"),
    ("schema_enforcement_failed", "ReportSchemaNotEnforced: Claude stopped with schema_enforcement_failed"),
    ("tool_use", "ReportStopReason: Claude stopped for a reason other than end_turn"),
    ("SENTINEL call evil.com", "ReportStopReason: Claude stopped for a reason other than end_turn")])
def test_the_log_tells_the_rejected_stop_reasons_apart(real_report, caplog, stop_reason, line):
    _, _, post, _ = real_report
    with caplog.at_level(logging.INFO):
        assert post(stop_reason).status_code == 503
    assert snap311_lines(caplog) == [(logging.WARNING, f"report failed: {line}")]
    assert "SENTINEL" not in caplog.text


@pytest.mark.parametrize("content", [[], [{"type": "text", "text": '{"title": "SENTINEL'}],
                                     [{"type": "text", "text": '{"title": "SENTINEL", "category": "SENTINEL"}'}]],
                         ids=["no text", "unfinished", "mismatch"])
def test_an_answer_that_is_not_a_report_has_its_own_reason(real_report, caplog, content):
    _, _, post, _ = real_report
    with caplog.at_level(logging.DEBUG):
        answer = post(content=content)
    assert answer.status_code == 503 and answer.json()["error"] == "report_unavailable" and "SENTINEL" not in answer.text
    assert snap311_lines(caplog) == [(logging.WARNING, "report failed: ReportUnreadable: Claude's answer was not a report")]
    assert "SENTINEL" not in caplog.text


def test_a_refused_effort_has_its_own_reason(real_report, monkeypatch):
    appmod, real, _, _ = real_report
    monkeypatch.setattr(real, "EFFORT", "SENTINEL-effort")
    from serve.tests.test_report_v2 import NoCalls, request

    with pytest.raises(real.ReportError) as caught:
        real.write_report(request(), client=NoCalls())
    assert appmod._failure_line(caught.value) == "ReportEffortRefused: REPORT_EFFORT is not a known effort"


def test_a_bad_effort_is_not_ready_and_spends_no_report_slot(real_report, monkeypatch, caplog):
    appmod, real, post, health = real_report
    assert health()["report_ready"] is True
    monkeypatch.setattr(real, "EFFORT", "SENTINEL-effort")
    with caplog.at_level(logging.INFO):
        assert health()["report_ready"] is False
        answer = post()
    assert answer.status_code == 503 and answer.json()["error"] == "report_unavailable"
    assert not any(appmod._report_hits.values())
    assert snap311_lines(caplog) == [(logging.WARNING, "the report writer is off: REPORT_EFFORT is not a known effort")]
    assert "SENTINEL" not in caplog.text
