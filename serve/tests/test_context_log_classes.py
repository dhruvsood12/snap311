"""The /context path, and the city data work behind it, log only an exception's class, never its message or repr.

An adapter's or a city API's exception text can carry a city URL with its query, the resident's coordinates or an
address. Each failure branch is driven with an exception whose message is a sentinel holding all three, and no log
record on any logger, its message, args or exception info, may contain any part of it:
- serve/app.py's _context_or_fallback and _busy_context, with stand-in adapters;
- the real adapters the request path calls: SFAdapter.context (serve/cities/sf.py), la._live_check and
  SDAdapter.context, whose own except clauses catch first;
- off the request path: the LA refreshes and warm-up, the SD refresh, warm-up and cache checks, and app.py's startup
  warm-up (_warm_city_cache);
- the same rule elsewhere: the boundary file load (serve/geo/resolver.py) and /classify, both for an unreadable
  image and for an unexpected classifier error, which logs where it was raised and never a traceback."""
import logging
import sys
import types
import urllib.error

import pytest
from fastapi.testclient import TestClient

import serve.app as appmod
import serve.classifier
from serve import citydata
from serve.cities import la, sd
from serve.cities.sf import SFAdapter
from serve.geo import resolver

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


def said(caplog):
    return [r.getMessage() for r in caplog.records]


@pytest.fixture()
def logs(caplog):
    caplog.set_level(logging.DEBUG)
    return caplog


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
def test_a_context_failure_logs_the_class_and_never_the_message(case, monkeypatch, logs):
    body = run_case(case, monkeypatch)
    assert body["nearby_checked"] is False
    assert leaked(logs) == []
    assert CASES[case] in said(logs)


def test_a_v1_context_failure_logs_the_class_and_never_the_message(monkeypatch, logs):
    monkeypatch.setattr(citydata, "get_context", raising())
    body = appmod._context_or_fallback("graffiti", 37.7749, -122.4194, v2=False)
    assert body["nearby_checked"] is False and leaked(logs) == []
    assert "/context failed for graffiti: Boom" in said(logs)


def test_the_real_sf_adapter_logs_the_class_and_never_the_message(monkeypatch, logs):
    monkeypatch.setattr(citydata, "nearby_open", raising(urllib.error.URLError))
    monkeypatch.setattr(citydata, "nearest_address", raising(urllib.error.URLError))
    monkeypatch.setattr(citydata, "fix_time", raising())
    body = SFAdapter().context("graffiti", 37.7749, -122.4194)
    assert body["nearby_checked"] is False and leaked(logs) == []
    assert "sf context failed for graffiti: Boom" in said(logs)


def test_the_real_la_open_check_logs_the_class_and_never_the_message(monkeypatch, logs):
    monkeypatch.setattr(la, "nearby_open", raising(urllib.error.URLError))
    assert la._live_check("graffiti", 34.05, -118.25) is None
    assert leaked(logs) == []
    assert "la: open check for graffiti failed: URLError" in said(logs)


def sd_adapter(tmp_path):
    if sd._CFG is None:
        pytest.skip("the sd pack has no usable live_check")
    a = sd.SDAdapter(cache_dir=tmp_path)
    a._retry_at = 0.0
    return a


def test_the_real_sd_context_logs_nothing_from_an_exception(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    label = next(iter(sd._CFG.rules))
    monkeypatch.setattr(a, "_maybe_refresh", lambda: None)
    monkeypatch.setattr(sd, "_pacific_now", raising())
    a._index, a._data_as_of, a._as_of_dt = {}, "2026-12-01T00:00:00", sd._parse_ts("2026-12-01T00:00:00")
    assert a.context(label, 32.72, -117.16)["nearby_checked"] is False
    assert leaked(logs) == []


def test_the_real_sd_context_logs_only_the_class_when_its_refresh_cannot_start(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    monkeypatch.setattr(sd, "threading", types.SimpleNamespace(Thread=raising()))
    assert a.context("graffiti", 32.72, -117.16)["nearby_checked"] is False
    assert leaked(logs) == []
    assert "sd could not start a background refresh: Boom" in said(logs)


def test_the_sd_background_refresh_logs_only_the_class(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    monkeypatch.setattr(a, "_warm", raising())
    a._refresh_in_background()
    assert leaked(logs) == [] and "sd background refresh failed: Boom" in said(logs)


def test_an_sd_download_failure_logs_and_keeps_only_the_class(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    monkeypatch.setattr(sd, "_download", raising(urllib.error.URLError))
    with pytest.raises(RuntimeError) as failed:
        a.warm()
    assert leaked(logs) == [] and not any(p in str(failed.value) for p in PIECES)
    assert not any(p in (a.health_status()["last_error"] or "") for p in PIECES)
    assert "sd open-requests download failed: URLError; no SD data loaded" in said(logs)


def test_an_sd_refresh_that_raises_logs_only_the_class(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    monkeypatch.setattr(a, "_refresh", raising())
    assert a._warm() is False
    assert leaked(logs) == [] and "sd open-requests refresh failed: Boom; no SD data loaded" in said(logs)


def test_an_sd_file_rejected_by_its_checks_logs_only_the_class(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)

    def download(url, dest, etag, last_modified):
        dest.write_text("x\n", encoding="utf-8")
        return {"etag": None, "last_modified": None}

    monkeypatch.setattr(sd, "_download", download)
    monkeypatch.setattr(sd, "build_index", raising(ValueError))
    assert a._warm() is False
    assert leaked(logs) == []
    assert "sd open-requests new file rejected (ValueError); kept the previous file; no SD data loaded" in said(logs)


@pytest.mark.parametrize("kind,line", [
    (lambda m: sd._Schema(m),
     "sd cached open-requests file does not fit the pack (_Schema); kept it, answering unchecked"),
    (ValueError, "sd cached open-requests file rejected (ValueError); removed it and its ETag")],
    ids=["schema", "other"])
def test_an_sd_cached_file_that_fails_its_checks_logs_only_the_class(kind, line, tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    a.csv_path.write_text("x\n", encoding="utf-8")
    monkeypatch.setattr(sd, "build_index", raising(kind))
    assert a._load_cached({}) is False
    assert leaked(logs) == [] and line in said(logs)


def test_an_sd_etag_that_cannot_be_saved_logs_only_the_class(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    monkeypatch.setattr(a, "_temp", raising(OSError))
    a._write_meta({"etag": "x"})
    assert leaked(logs) == []
    assert "sd could not save the ETag (OSError); the next refresh is a full download" in said(logs)


def test_an_la_background_refresh_logs_only_the_class(monkeypatch, logs):
    monkeypatch.setattr(la, "_spawn", lambda fn: fn())
    monkeypatch.setattr(la, "_inflight", set())
    monkeypatch.setattr(la, "_backoff", {})
    la._refresh_async("graffiti", raising())
    assert leaked(logs) == [] and "la: refresh of graffiti failed: Boom" in said(logs)


def test_the_la_warm_up_logs_only_the_class(monkeypatch, logs):
    monkeypatch.setattr(la, "_meta_entry", raising())
    monkeypatch.setattr(la, "compute_fix_time", raising(urllib.error.URLError))
    assert la.warm_cache(["graffiti"]) == {}
    assert leaked(logs) == []
    assert {"la: newest record lookup failed: Boom", "la: fix time for graffiti failed: URLError"} <= set(said(logs))


def test_a_failing_la_history_dataset_logs_only_the_class(monkeypatch, logs):
    label = next(lb for lb, spec in la._PACK["types"].items() if spec.get("fix_time"))
    history = la._LIVE.get("history_dataset")
    if not history:
        pytest.skip("the la pack names no history dataset")
    monkeypatch.setattr(la, "_year_dataset", lambda now: "this-year-ds")

    def soql(dataset, params, timeout):
        if dataset == history:
            raise urllib.error.URLError(SECRET)
        return [{"days": "3", "n": "5"}]

    monkeypatch.setattr(la, "_soql", soql)
    assert la.compute_fix_time(label) is not None
    assert leaked(logs) == []
    assert any(m.startswith(f"la: fix time for {label}: history dataset ") and m.endswith(": URLError")
               for m in said(logs))


class BrokenCities(types.ModuleType):
    def __getattr__(self, name):
        raise Boom(SECRET)


def test_the_startup_warm_up_logs_only_the_class(monkeypatch, logs):
    import serve.cities

    monkeypatch.setitem(sys.modules, "serve.cities", BrokenCities("serve.cities"))
    appmod._warm_city_cache()
    assert leaked(logs) == [] and "city cache warm-up skipped: Boom" in said(logs)
    monkeypatch.setitem(sys.modules, "serve.cities", serve.cities)
    monkeypatch.setattr(serve.cities, "ADAPTERS", {"sf": types.SimpleNamespace(warm=raising())})
    appmod._warm_city_cache()
    assert leaked(logs) == [] and "sf city cache warm-up skipped: Boom" in said(logs)


def test_the_sentinel_check_would_see_a_message_that_was_logged(logs):
    logging.getLogger("snap311").warning("/context failed for %s: %s", "graffiti", Boom(SECRET))
    assert leaked(logs) == list(PIECES)


def test_a_boundary_file_that_fails_to_load_logs_only_the_class(tmp_path, monkeypatch, logs):
    path = tmp_path / "ca_boundaries.v1.geojson"
    path.write_text("{}", encoding="utf-8")
    monkeypatch.setattr(resolver, "BOUNDARIES_PATH", path)
    monkeypatch.setattr(resolver, "_index", None)
    monkeypatch.setattr(resolver, "_refused", None)
    monkeypatch.setattr(resolver.Boundaries, "from_file", classmethod(lambda cls, p, sha: raising(ValueError)()))
    assert resolver.available() is False
    assert leaked(logs) == []
    assert f"boundary file {path.name} not used: ValueError" in said(logs)


def classify(image=b"not an image"):
    return TestClient(appmod.app).post("/classify", files={"image": ("p.jpg", image, "image/jpeg")})


def test_an_unreadable_image_logs_only_the_class(monkeypatch, logs):
    monkeypatch.setattr(serve.classifier.Image, "open", raising(OSError))
    r = classify()
    assert r.status_code == 400 and "SENTINEL" not in r.text
    assert leaked(logs) == [] and "classify: unreadable image: BadImage" in said(logs)


def test_an_unexpected_classifier_error_logs_the_class_and_where_never_a_traceback(monkeypatch, logs):
    monkeypatch.setattr(appmod.classifier, "classify", raising())
    r = classify()
    assert r.status_code == 500 and "SENTINEL" not in r.text
    assert leaked(logs) == []
    [line] = [m for m in said(logs) if m.startswith("classify failed")]
    assert line.startswith("classify failed at test_context_log_classes.py:") and line.endswith(": Boom")
    assert all(r.exc_info is None for r in logs.records if r.name == "snap311")


class RaisingPack(dict):
    def __getitem__(self, key):
        raise ValueError(SECRET)


def test_an_unusable_sd_pack_logs_only_the_class(logs):
    assert sd._parse_pack(RaisingPack()) is None
    assert leaked(logs) == []
    assert "sd pack has no usable live_check (ValueError); the SD adapter answers unchecked" in said(logs)


def test_unusable_sd_fix_times_log_only_the_class(tmp_path, monkeypatch, logs):
    path = tmp_path / "fix_times.json"
    path.write_text('{"graffiti": {"median_days": "%s", "p75_days": 1, "n": 1, "scope": "x"}}' % SECRET,
                    encoding="utf-8")
    monkeypatch.setattr(sd, "FIX_TIMES_PATH", path)
    assert sd._load_fix_times() == {}
    assert leaked(logs) == []
    assert "sd fix times unusable (ValueError); answering without fix times" in said(logs)


class StatusError(Exception):
    def __init__(self, message, status_code):
        super().__init__(message)
        self.status_code = status_code


def http_error(code):
    return urllib.error.HTTPError(f"https://data.lacity.org/resource/x.json?lat=37.7749&lng=-122.4194&q={SECRET}",
                                  code, SECRET, {}, None)


def chained(outer, inner):
    try:
        raise inner
    except Exception as cause:
        try:
            raise outer from cause
        except Exception as e:
            return e


def throwing(make):
    def fn(*args, **kwargs):
        raise make()
    return fn


def test_error_classes_names_the_chain_and_an_http_status_and_nothing_else():
    from serve import logfilter

    assert logfilter.error_classes(Boom(SECRET)) == "Boom"
    assert logfilter.error_classes(http_error(503)) == "HTTPError (HTTP 503)"
    assert logfilter.error_classes(StatusError(SECRET, 529)) == "StatusError (HTTP 529)"
    assert logfilter.error_classes(chained(TimeoutError(SECRET), http_error(504))) == "TimeoutError from HTTPError (HTTP 504)"
    assert logfilter.error_classes(chained(StatusError(SECRET, 502), http_error(504))) == "StatusError from HTTPError (HTTP 502)"
    assert logfilter.error_classes(StatusError(SECRET, True)) == "StatusError"
    assert logfilter.error_classes(StatusError(SECRET, "503")) == "StatusError"
    a, b = KeyError(SECRET), ValueError(SECRET)
    a.__context__, b.__context__ = b, a
    assert logfilter.error_classes(a) == "KeyError from ValueError"
    link = top = TypeError(SECRET)
    for kind in (ValueError, KeyError, OSError, LookupError):
        link.__cause__ = kind(SECRET)
        link = link.__cause__
    assert logfilter.error_classes(top) == "TypeError from ValueError from KeyError from OSError"
    for out_of_range in (-1, 0, 99, 600, 10 ** 40, 10 ** 5000):
        assert logfilter.error_classes(StatusError(SECRET, out_of_range)) == "StatusError", out_of_range
    assert logfilter.error_classes(StatusError(SECRET, 100)) == "StatusError (HTTP 100)"
    assert logfilter.error_classes(StatusError(SECRET, 599)) == "StatusError (HTTP 599)"


def test_the_la_failures_log_the_http_status_and_never_the_message(monkeypatch, logs):
    monkeypatch.setattr(la, "nearby_open", throwing(lambda: http_error(500)))
    assert la._live_check("graffiti", 34.05, -118.25) is None
    monkeypatch.setattr(la, "_spawn", lambda fn: fn())
    monkeypatch.setattr(la, "_inflight", set())
    monkeypatch.setattr(la, "_backoff", {})
    la._refresh_async("graffiti", throwing(lambda: http_error(429)))
    monkeypatch.setattr(la, "_meta_entry", throwing(lambda: http_error(403)))
    monkeypatch.setattr(la, "compute_fix_time", throwing(lambda: chained(TimeoutError(SECRET), http_error(504))))
    assert la.warm_cache(["graffiti"]) == {}
    assert leaked(logs) == []
    assert {"la: open check for graffiti failed: HTTPError (HTTP 500)",
            "la: refresh of graffiti failed: HTTPError (HTTP 429)",
            "la: newest record lookup failed: HTTPError (HTTP 403)",
            "la: fix time for graffiti failed: TimeoutError from HTTPError (HTTP 504)"} <= set(said(logs))


def test_a_failing_la_history_dataset_logs_the_http_status(monkeypatch, logs):
    label = next(lb for lb, spec in la._PACK["types"].items() if spec.get("fix_time"))
    history = la._LIVE.get("history_dataset")
    if not history:
        pytest.skip("the la pack names no history dataset")
    monkeypatch.setattr(la, "_year_dataset", lambda now: "this-year-ds")

    def soql(dataset, params, timeout):
        if dataset == history:
            raise http_error(502)
        return [{"days": "3", "n": "5"}]

    monkeypatch.setattr(la, "_soql", soql)
    assert la.compute_fix_time(label) is not None
    assert leaked(logs) == []
    assert any(m.startswith(f"la: fix time for {label}: history dataset ") and m.endswith(": HTTPError (HTTP 502)")
               for m in said(logs))


def test_the_sd_failures_log_and_keep_the_http_status_and_never_the_message(tmp_path, monkeypatch, logs):
    a = sd_adapter(tmp_path)
    monkeypatch.setattr(sd, "_download", throwing(lambda: http_error(404)))
    with pytest.raises(RuntimeError) as failed:
        a.warm()
    assert "sd open-requests download failed: HTTPError (HTTP 404); no SD data loaded" in said(logs)
    assert a.health_status()["last_error"] == "download failed: HTTPError (HTTP 404); no SD data loaded"
    assert not any(p in str(failed.value) for p in PIECES)
    monkeypatch.setattr(a, "_refresh", throwing(lambda: StatusError(SECRET, 502)))
    assert a._warm() is False
    assert a.health_status()["last_error"] == "refresh failed: StatusError (HTTP 502); no SD data loaded"
    b = sd_adapter(tmp_path / "b")

    def download(url, dest, etag, last_modified):
        dest.write_text("x\n", encoding="utf-8")
        return {"etag": None, "last_modified": None}

    monkeypatch.setattr(sd, "_download", download)
    monkeypatch.setattr(sd, "build_index", throwing(lambda: chained(ValueError(SECRET), http_error(410))))
    assert b._warm() is False
    assert ("sd open-requests new file rejected (ValueError from HTTPError (HTTP 410)); kept the previous file; "
            "no SD data loaded") in said(logs)
    assert leaked(logs) == []
    assert not any(p in (b.health_status()["last_error"] or "") for p in PIECES)


def test_the_app_context_and_warm_up_failures_log_the_http_status(monkeypatch, logs):
    import serve.cities
    import serve.context

    resolved_to(monkeypatch, adapter(False, context=throwing(lambda: http_error(503))))
    assert appmod._context_or_fallback("graffiti", 34.05, -118.25)["nearby_checked"] is False
    resolved_to(monkeypatch, adapter(True, context=throwing(lambda: StatusError(SECRET, 500))))
    appmod._context_or_fallback("graffiti", 34.05, -118.25)
    resolved_to(monkeypatch, adapter(False, unchecked=throwing(lambda: http_error(502))))
    monkeypatch.setattr(appmod, "_lane", lambda lane_id: BusyLane())
    appmod._context_or_fallback("graffiti", 34.05, -118.25)
    monkeypatch.setattr(serve.context, "adapter_for", throwing(lambda: chained(Boom(SECRET), http_error(504))))
    appmod._context_or_fallback("graffiti", 34.05, -118.25)
    monkeypatch.setattr(serve.cities, "ADAPTERS",
                        {"sf": types.SimpleNamespace(warm=throwing(lambda: chained(RuntimeError(SECRET), http_error(503))))})
    appmod._warm_city_cache()
    assert leaked(logs) == []
    assert {"/context failed for graffiti: HTTPError (HTTP 503)", "/context failed for graffiti: StatusError (HTTP 500)",
            "/context: no offline body for graffiti: HTTPError (HTTP 502)",
            "/context could not resolve graffiti: Boom from HTTPError (HTTP 504)",
            "sf city cache warm-up skipped: RuntimeError from HTTPError (HTTP 503)"} <= set(said(logs))
