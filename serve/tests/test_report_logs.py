"""A failed /report never logs an exception's text or a traceback. write_report's errors can carry Claude's output (its
wrapper keeps up to 200 characters of a validation error, which echoes the model's text) and request data such as the
photo's location, so serve/app.py logs only the exception's class, the classes it was raised from, an API status code
and a fixed reason (_failure_line). Claude and the city data are the fakes test_contracts.py uses."""
import logging
import re
import sys

import pytest
from pydantic import BaseModel, Field, ValidationError

from serve.tests import test_contracts
from serve.tests.test_contracts import ReportError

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
}


def assert_no_leak(caplog):
    text = caplog.text
    for leak in LEAKS:
        assert leak not in text, (leak, text)
    assert "Traceback" not in text and all(r.exc_info is None and r.exc_text is None for r in caplog.records), text


def post_report(client, **over):
    return client.post("/report", json=test_contracts._report_body(client, **over))


def snap311_lines(caplog):
    return [(r.levelno, r.getMessage()) for r in caplog.records if r.name == "snap311"]


@pytest.mark.parametrize("name", FAILURES)
def test_a_report_error_logs_its_classes_and_a_fixed_reason_and_none_of_its_text(client, monkeypatch, caplog, name):
    make, line = FAILURES[name]
    error = make()
    assert "The resident" in str(error)

    def boom(body, context=None):
        raise error

    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    with caplog.at_level(logging.INFO):
        r = post_report(client)
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"
    assert snap311_lines(caplog) == [(logging.WARNING, line)]
    assert_no_leak(caplog)


@pytest.mark.parametrize("raise_it, classes", [(raise_value_error, "ValueError"),
                                               (raise_while_handling, "KeyError from ValueError"),
                                               (raise_validation_error, "ValidationError")],
                         ids=["value_error", "raised_while_handling", "validation_error"])
def test_an_unexpected_error_logs_where_it_was_raised_and_no_traceback(client, monkeypatch, caplog, raise_it, classes):
    def boom(body, context=None):
        raise_it()

    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", boom)
    with caplog.at_level(logging.INFO):
        r = post_report(client)
    assert r.status_code == 503 and r.json()["error"] == "report_unavailable"
    [(level, message)] = snap311_lines(caplog)
    assert level == logging.ERROR
    assert re.fullmatch(rf"report crashed at [\w.]+\.py:\d+ in \S+: {classes}: unexpected error, traceback not logged",
                        message), message
    assert_no_leak(caplog)


def test_a_failed_context_lookup_logs_no_location_or_text(client, monkeypatch, caplog):
    import serve.app as appmod

    def context_fails(label, lat, lng, v2=True):
        raise ValueError(MESSAGE)

    monkeypatch.setattr(appmod, "_context_or_fallback", context_fails)
    with caplog.at_level(logging.INFO):
        r = post_report(client, location={"lat": 37.802316, "lng": -122.448612, "address": None})
    assert r.status_code == 200
    assert snap311_lines(caplog) == [(logging.WARNING,
                                      "context for report failed: ValueError: writing the report without city data")]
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
