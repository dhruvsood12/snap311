"""Background refreshes back off after a failure, in serve/citydata.py (SF fix times) and serve/cities/la.py (LA fix
times and the newest record): REFRESH_BACKOFF_S, doubling with each failure in a row up to REFRESH_BACKOFF_MAX_S,
and a success clears the wait. A refresh whose thread cannot start never leaves its key in flight. Requests come
once a second on a fake clock; each refresh runs at once on the caller's thread."""
import threading

import pytest

from serve import citydata as C
from serve.cities import la

LA_LAT, LA_LNG = 34.0, -118.0
EXPECTED_GAPS = [30, 60, 120, 240, 480, 600, 600, 600]


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(C, "_clock", c)
    monkeypatch.setattr(la, "_clock", c)
    return c


def gaps(times):
    return [b - a for a, b in zip(times, times[1:])]


def test_the_backoff_constants():
    assert (C.REFRESH_BACKOFF_S, C.REFRESH_BACKOFF_MAX_S) == (30, 600)
    assert (la.REFRESH_BACKOFF_S, la.REFRESH_BACKOFF_MAX_S) == (30, 600)


@pytest.fixture
def sf_refresh(monkeypatch, tmp_path, clock):
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "fix_times.json")
    monkeypatch.setattr(C, "_spawn", lambda fn, name: fn())
    attempts = []
    outcome = {"ok": False}

    def refresh(label):
        attempts.append(clock.t)
        return {"computed": C._iso(C._now())} if outcome["ok"] else None

    monkeypatch.setattr(C, "_refresh", refresh)
    return attempts, outcome


def test_sf_a_failing_refresh_is_retried_at_growing_intervals_not_on_every_request(sf_refresh, clock):
    attempts, _ = sf_refresh
    for _ in range(3000):
        assert "cached evidence" in C.fix_time("graffiti")["scope"]
        clock.t += 1
    assert gaps(attempts) == EXPECTED_GAPS
    assert C._inflight == set()


def test_sf_a_success_clears_the_backoff(sf_refresh, clock):
    attempts, outcome = sf_refresh
    C.fix_time("graffiti")
    clock.t += 30
    C.fix_time("graffiti")
    outcome["ok"] = True
    clock.t += 60
    C.fix_time("graffiti")
    outcome["ok"] = False
    clock.t += 1
    C.fix_time("graffiti")
    clock.t += 29
    C.fix_time("graffiti")
    clock.t += 1
    C.fix_time("graffiti")
    assert attempts == [1000, 1030, 1090, 1091, 1121]


def test_sf_labels_back_off_apart(sf_refresh, clock):
    attempts, _ = sf_refresh
    C.fix_time("graffiti")
    clock.t += 1
    C.fix_time("graffiti")
    C.fix_time("streetlight")
    assert attempts == [1000, 1001]


def test_sf_a_refresh_whose_thread_cannot_start_is_not_left_in_flight(monkeypatch, tmp_path, clock):
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "fix_times.json")

    def no_threads(fn, name):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(C, "_spawn", no_threads)
    with pytest.raises(RuntimeError):
        C._refresh_async("graffiti")
    assert C._inflight == set()
    started = []
    monkeypatch.setattr(C, "_spawn", lambda fn, name: started.append(name))
    C._refresh_async("graffiti")
    assert started == []
    clock.t += C.REFRESH_BACKOFF_S
    C._refresh_async("graffiti")
    assert started == ["fixtime-graffiti"] and C._inflight == {"graffiti"}


def test_sf_the_refresh_thread_still_starts_and_releases_its_label(monkeypatch, tmp_path):
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "fix_times.json")
    done = threading.Event()
    monkeypatch.setattr(C, "_refresh", lambda label: done.set() or None)
    C._refresh_async("graffiti")
    assert done.wait(5)
    for t in threading.enumerate():
        if t.name == "fixtime-graffiti":
            t.join(5)
    assert C._inflight == set() and C._backoff["graffiti"][0] == 1


@pytest.fixture
def la_refresh(monkeypatch, clock):
    monkeypatch.setattr(la, "_spawn", lambda fn: fn())
    attempts = {"fix": [], "meta": []}
    outcome = {"ok": False}

    def attempt(key):
        attempts[key].append(clock.t)
        if not outcome["ok"]:
            raise OSError("MyLA311 is down in this test")

    monkeypatch.setattr(la, "_refresh_label", lambda label: attempt("fix"))
    monkeypatch.setattr(la, "_refresh_meta", lambda dataset: attempt("meta"))
    return attempts, outcome


def test_la_failing_refreshes_are_retried_at_growing_intervals_not_on_every_request(la_refresh, clock):
    attempts, _ = la_refresh
    for _ in range(3000):
        body = la.ADAPTER.context("graffiti", LA_LAT, LA_LNG)
        assert body["nearby_checked"] is False and body["fix_time"] is None
        clock.t += 1
    assert gaps(attempts["fix"]) == EXPECTED_GAPS
    assert gaps(attempts["meta"]) == EXPECTED_GAPS
    assert la._inflight == set()


def test_la_a_success_clears_the_backoff(la_refresh, clock):
    attempts, outcome = la_refresh
    la._cached_fix_time("graffiti")
    clock.t += 30
    la._cached_fix_time("graffiti")
    outcome["ok"] = True
    clock.t += 60
    la._cached_fix_time("graffiti")
    outcome["ok"] = False
    clock.t += 1
    la._cached_fix_time("graffiti")
    clock.t += 29
    la._cached_fix_time("graffiti")
    clock.t += 1
    la._cached_fix_time("graffiti")
    assert attempts["fix"] == [1000, 1030, 1090, 1091, 1121]


def test_la_a_refresh_whose_thread_cannot_start_is_not_left_in_flight(monkeypatch, clock):
    def no_threads(fn):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(la, "_spawn", no_threads)
    with pytest.raises(RuntimeError):
        la._refresh_async("graffiti", lambda: None)
    assert la._inflight == set()
    body = la.ADAPTER.context("graffiti", LA_LAT, LA_LNG)
    assert body["nearby_checked"] is False and la._inflight == set()
    started = []
    monkeypatch.setattr(la, "_spawn", started.append)
    la._refresh_async("graffiti", lambda: None)
    assert started == []
    clock.t += la.REFRESH_BACKOFF_S
    la._refresh_async("graffiti", lambda: None)
    assert len(started) == 1 and la._inflight == {"graffiti"}
