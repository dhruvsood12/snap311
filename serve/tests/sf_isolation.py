"""sf_isolated, the autouse fixture that keeps each test's serve.citydata work inside the test. serve/tests/conftest.py
and eval/tests/conftest.py both register it, so every serve and eval test gets it without importing it.

A test stubs citydata with monkeypatch: its _soql, _urlopen or _refresh. get_context starts threads that look
those names up when they run: the fix-time refresh, and the two workers it joins only for TIMEOUT_LIVE_S + 1 s. A
thread that runs after monkeypatch has undone the stubs reaches the real DataSF code and asks for data.sf.gov,
which the network guard refuses and blames on whichever test is running then. So this fixture joins every SF
thread the test started before monkeypatch undoes anything: it asks for monkeypatch, so its teardown runs first.
A thread still running after LATE_JOIN_S fails the test that started it."""
import threading
import time

import pytest

LATE_JOIN_S = 10.0
SF_THREADS = ("fixtime-", "sf-")


def started_since(before: set) -> list[threading.Thread]:
    return [t for t in threading.enumerate() if t not in before and t.is_alive() and t.name.startswith(SF_THREADS)]


def join_sf_threads(before: set, seconds: float = LATE_JOIN_S) -> list[str]:
    """Joins the SF threads started since before, and any they start meanwhile, for up to seconds in all. Returns
    the names of those still running."""
    end = time.monotonic() + seconds
    late = started_since(before)
    while late and time.monotonic() < end:
        for t in late:
            t.join(max(end - time.monotonic(), 0))
        late = started_since(before)
    return sorted(t.name for t in late)


@pytest.fixture(autouse=True)
def sf_isolated(monkeypatch):
    """No fix-time refresh is in flight or backing off when the test starts, and every SF thread it started has
    ended, with the test's stubs still in place, before it ends."""
    from serve import citydata

    monkeypatch.setattr(citydata, "_inflight", set())
    monkeypatch.setattr(citydata, "_backoff", {})
    before = set(threading.enumerate())
    yield
    alive = join_sf_threads(before)
    if alive:
        pytest.fail(f"SF threads started by this test still run after {LATE_JOIN_S} s: {alive}")
