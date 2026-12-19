"""The /context path in serve/app.py logs only an exception's class, never its message or repr.

An adapter's or DataSF's exception text can carry a city URL with its query, the resident's coordinates or an
address. Each failure branch of _context_or_fallback and _busy_context is driven with an exception whose message is a
sentinel holding all three, and no log record, its message, args or exception info, may contain any part of it."""
import logging
import types

import pytest

import serve.app as appmod

SECRET = "SENTINEL-7f3a https://data.sf.gov/resource/x.json?lat=37.7749&lng=-122.4194 1 Main St"
PIECES = ("SENTINEL-7f3a", "data.sf.gov", "37.7749", "-122.4194", "Main St")
FIELDS = {"jurisdiction": {"id": "la"}, "request_type": None, "filing": None, "pack_version": "x"}


class Boom(RuntimeError):
    pass


class BadValue(ValueError):
    pass


def raising(kind=Boom):
    def fn(*args, **kwargs):
        raise kind(SECRET)
    return fn


def adapter(offline, context=None, unchecked=None):
    return types.SimpleNamespace(id="la", offline=offline, context=context or raising(),
                                 unchecked=unchecked or raising())


def leaked(caplog):
    found = []
    for r in caplog.records:
        text = " ".join([r.getMessage(), repr(r.args), str(r.exc_info), str(r.exc_text), str(r.stack_info)])
        found += [p for p in PIECES if p in text]
    return found


def resolved_to(monkeypatch, made):
    import serve.context

    monkeypatch.setattr(serve.context, "adapter_for", lambda label, lat, lng: (made, dict(FIELDS)))


class BusyLane:
    def submit(self, *args):
        return None


def run_case(case, monkeypatch):
    import serve.context

    if case == "resolve":
        monkeypatch.setattr(serve.context, "adapter_for", raising())
        return appmod._context_or_fallback("graffiti", 34.05, -118.25)
    if case == "offline":
        resolved_to(monkeypatch, adapter(True))
        return appmod._context_or_fallback("graffiti", 34.05, -118.25)
    if case == "lane_value_error":
        resolved_to(monkeypatch, adapter(False, context=raising(BadValue)))
        return appmod._context_or_fallback("graffiti", 34.05, -118.25)
    if case == "lane_error":
        resolved_to(monkeypatch, adapter(False))
        return appmod._context_or_fallback("graffiti", 34.05, -118.25)
    if case == "busy_offline_body":
        resolved_to(monkeypatch, adapter(False))
        monkeypatch.setattr(appmod, "_lane", lambda lane_id: BusyLane())
        return appmod._context_or_fallback("graffiti", 34.05, -118.25)
    raise AssertionError(case)


CASES = {"resolve": "/context could not resolve graffiti: Boom",
         "offline": "/context failed for graffiti: Boom",
         "lane_value_error": "/context failed for graffiti: BadValue",
         "lane_error": "/context failed for graffiti: Boom",
         "busy_offline_body": "/context: no offline body for graffiti: Boom"}


@pytest.mark.parametrize("case", list(CASES))
def test_a_context_failure_logs_the_class_and_never_the_message(case, monkeypatch, caplog):
    with caplog.at_level(logging.DEBUG, logger="snap311"):
        body = run_case(case, monkeypatch)
    assert body["nearby_checked"] is False
    assert leaked(caplog) == []
    assert CASES[case] in [r.getMessage() for r in caplog.records if r.name == "snap311"]


def test_a_v1_context_failure_logs_the_class_and_never_the_message(monkeypatch, caplog):
    import serve.citydata

    monkeypatch.setattr(serve.citydata, "get_context", raising())
    with caplog.at_level(logging.DEBUG, logger="snap311"):
        body = appmod._context_or_fallback("graffiti", 37.7749, -122.4194, v2=False)
    assert body["nearby_checked"] is False and leaked(caplog) == []
    assert "/context failed for graffiti: Boom" in [r.getMessage() for r in caplog.records if r.name == "snap311"]


def test_the_sentinel_check_would_see_a_message_that_was_logged(caplog):
    with caplog.at_level(logging.WARNING, logger="snap311"):
        logging.getLogger("snap311").warning("/context failed for %s: %s", "graffiti", Boom(SECRET))
    assert leaked(caplog) == list(PIECES)
