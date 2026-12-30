"""serve.app reads SNAP311_ENV (default: the repo's .env) when it is imported. Point it at a file that does
not exist, and drop any Anthropic key from the shell, before any test imports serve.app, so the API under
test never loads a developer's secrets or spends their credit. The host overrides (ANTHROPIC_BASE_URL and the
SNAP311_*_URL settings of serve/overrides.py) are dropped too, so every test starts from the real hosts, which the
guard refuses. API_HOSTS is testserver, the host name starlette's TestClient sends, so the app under test answers it
(serve/hostcheck.py). The app itself never knows that name. CLASSIFIER is stub, since the app doesn't start without a
name there (serve/classifier.py). A test that wants the real model builds it itself.

No test reaches the network or starts a process: the audit-hook guard in serve/tests/netguard.py, registered
here, refuses both and fails the test that tried. A test that starts the API, in this process or as a child, does it
through serve/tests/api_harness.py, which puts every host the API calls on loopback. City adapters are offline by
default: a test that wants a fake city API monkeypatches the adapter's own network function itself. The session-scoped
stubs stay in place underneath the per-test ones, so a background thread that outlives its test still finds them:
LA's (_la_offline_session) and serve.citydata's cache path (_citydata_cache_session, here and in
eval/tests/conftest.py). serve.citydata's network has no session stub: sf_isolated (serve/tests/sf_isolation.py),
registered here and in eval/tests/conftest.py, joins every SF thread a test starts before its stubs are undone.

Tests call /classify, /context, /jurisdiction and /report far more often a minute than a phone does, so the
per-client rate limit is lifted for every test; serve/tests/test_rate_limit.py sets the limits it tests."""
import os
import sys
import threading

import pytest

from serve.tests.netguard import (allow_subprocess, no_network, pytest_configure, pytest_make_collect_report,
                                  pytest_runtest_makereport, pytest_runtest_setup)
from serve.tests.sf_isolation import sf_isolated

os.environ["SNAP311_ENV"] = "/nonexistent/snap311-tests-never-read-a-real.env"
os.environ["API_HOSTS"] = "testserver"
os.environ["CLASSIFIER"] = "stub"
for _name in ("ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "SNAP311_SF_API_URL", "SNAP311_LA_API_URL",
              "SNAP311_SD_FILE_URL"):
    os.environ.pop(_name, None)


def _names(side):
    return ", ".join(sorted(map(str, side))) if isinstance(side, dict) else type(side).__name__


def pytest_assertrepr_compare(config, op, left, right):
    from serve.tests.api_harness import Environment

    if isinstance(left, Environment) or isinstance(right, Environment):
        return [f"environment comparison ({op}), values hidden",
                f"left: <{type(left).__name__}: {_names(left)}>",
                f"right: <{type(right).__name__}: {_names(right)}>"]


class CityAPIStubbed(OSError):
    pass


def _offline_city_api(*args, **kwargs):
    raise CityAPIStubbed("city API calls are stubbed in tests; monkeypatch the adapter's own to fake one")


def _stub_la(mp: pytest.MonkeyPatch, cache_path) -> None:
    from serve.cities import la

    mp.setattr(la, "_soql", _offline_city_api)
    mp.setattr(la, "_spawn", lambda fn: None)
    mp.setattr(la, "CACHE_PATH", cache_path)
    mp.setattr(la, "_inflight", set())
    mp.setattr(la, "_backoff", {})


@pytest.fixture(scope="session", autouse=True)
def _la_offline_session(tmp_path_factory):
    with pytest.MonkeyPatch.context() as mp:
        _stub_la(mp, tmp_path_factory.mktemp("la-session") / "la_fix_times.json")
        yield


@pytest.fixture(autouse=True)
def la_offline(_la_offline_session, monkeypatch, tmp_path):
    _stub_la(monkeypatch, tmp_path / "la_fix_times.json")


@pytest.fixture(autouse=True)
def api_rate_limits_lifted(monkeypatch):
    for name in ("RATE_LIMIT_CLASSIFY", "RATE_LIMIT_CONTEXT", "RATE_LIMIT_JURISDICTION", "RATE_LIMIT_REPORT"):
        monkeypatch.setenv(name, "1000000")
    app = sys.modules.get("serve.app")
    if app is not None:
        app._rate_buckets.clear()
        app._rate_swept_at = app._report_swept_at = float("-inf")


@pytest.fixture(autouse=True)
def warm_up_not_stopped(monkeypatch):
    """A test that shuts the app down sets the warm-up's stop signal, and nothing takes it back. Every test gets its
    own, so a later warm-up isn't told to stop."""
    from serve import warmup

    monkeypatch.setattr(warmup, "stop", threading.Event())


@pytest.fixture(autouse=True)
def citydata_cache_in_tmp(monkeypatch, tmp_path):
    """serve.citydata caches fix times under serve/cache/ in the checkout. A test writes them to tmp_path."""
    from serve import citydata

    monkeypatch.setattr(citydata, "CACHE_PATH", tmp_path / "citydata_fix_times.json")


@pytest.fixture(scope="session", autouse=True)
def _citydata_cache_session(tmp_path_factory):
    """Underneath the per-test one, so a background thread that outlives its test never reaches serve/cache/."""
    from serve import citydata

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(citydata, "CACHE_PATH", tmp_path_factory.mktemp("citydata-session") / "fix_times.json")
        yield
