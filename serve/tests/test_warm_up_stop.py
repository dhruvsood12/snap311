"""The startup warm-up ends before the process does (issue #369). It runs on threads of its own, and a thread that is
still running, and still logging, while Python shuts down can end the process with an abort. That is the likely cause
of #369, not a proven one.

- When the app has shut down, the warm-up's thread is over, also when the stop came in the middle of a city, and no
  further city is asked. The same holds for the thread Los Angeles's warm-up starts for itself.
- A city that doesn't answer never holds the stop up for longer than WARM_STOP_S, and the log then says so.
- A second start warms the cities again."""
import importlib.util
import logging
import threading
import time

import pytest
from fastapi.testclient import TestClient

import serve.app as appmod
import serve.cities
from serve.cities import la

WAIT_S = 10
LET_GO_S = 0.3


class City:
    """A city whose warm-up notes its thread, then waits until the test lets it go. started is what warm() returns."""

    def __init__(self, let_go=None, started=None):
        self.asked, self.let_go, self.started, self.thread = threading.Event(), let_go, started, None

    def warm(self):
        self.thread = threading.current_thread()
        self.asked.set()
        if self.let_go is not None:
            self.let_go.wait(60)
        return self.started


@pytest.fixture
def let_go():
    event = threading.Event()
    yield event
    event.set()


@pytest.fixture
def cities(monkeypatch):
    def use(**adapters):
        monkeypatch.setattr(appmod.resolver, "available", lambda: True)
        monkeypatch.setattr(appmod.resolver, "loaded_version", lambda: "geo-boundaries-test")
        monkeypatch.setattr(serve.cities, "ADAPTERS", adapters)

    return use


def test_a_stop_in_the_middle_of_a_city_ends_the_warm_up_and_asks_no_further_city(cities, let_go):
    first, second = City(let_go), City()
    cities(sf=first, la=second)
    with TestClient(appmod.app):
        assert first.asked.wait(WAIT_S)
        threading.Timer(LET_GO_S, let_go.set).start()
    over = not first.thread.is_alive()
    first.thread.join(WAIT_S)
    assert over, "the warm-up was still running when the app had shut down"
    assert not second.asked.is_set()


def test_a_stop_while_the_boundary_file_loads_asks_no_city(cities, let_go, monkeypatch):
    loading, city = City(let_go), City()
    cities(sf=city)
    monkeypatch.setattr(appmod.resolver, "available", loading.warm)
    with TestClient(appmod.app):
        assert loading.asked.wait(WAIT_S)
        threading.Timer(LET_GO_S, let_go.set).start()
    over = not loading.thread.is_alive()
    loading.thread.join(WAIT_S)
    assert over and not city.asked.is_set()


def test_without_a_stop_every_city_is_warmed_and_each_start_does_it_again(cities, caplog):
    for _ in range(2):
        first, second = City(), City()
        cities(sf=first, la=second)
        with caplog.at_level(logging.INFO, logger="snap311"), TestClient(appmod.app):
            assert first.asked.wait(WAIT_S) and second.asked.wait(WAIT_S)
            second.thread.join(WAIT_S)
        assert not first.thread.is_alive() and first.thread is second.thread
    said = [r.getMessage() for r in caplog.records if r.name == "snap311"]
    assert said.count("sf city cache warmed") == said.count("la city cache warmed") == 2
    assert not [line for line in said if "still" in line]


def test_a_city_that_does_not_answer_never_holds_the_stop_up_and_the_log_says_so(cities, let_go, monkeypatch, caplog):
    monkeypatch.setattr(appmod, "WARM_STOP_S", 0.5)
    slow = City(let_go)
    cities(sf=slow)
    with caplog.at_level(logging.INFO, logger="snap311"), TestClient(appmod.app):
        assert slow.asked.wait(WAIT_S)
        asked_to_stop = time.monotonic()
    took = time.monotonic() - asked_to_stop
    running = slow.thread.is_alive()
    let_go.set()
    slow.thread.join(WAIT_S)
    said = [r.getMessage() for r in caplog.records if r.name == "snap311"]
    assert running and 0.5 <= took < 5
    assert "the city warm-up was still running 0.5 s after the stop; stopping without it" in said
    assert "sf city cache warmed" not in said


def test_a_shutdown_without_a_startup_does_nothing(monkeypatch):
    monkeypatch.setattr(appmod, "_warm_up", None)
    appmod._shutdown()


def test_the_stop_is_short_and_outlasts_the_boundary_file():
    assert 2 <= appmod.WARM_STOP_S <= 5


def test_the_thread_a_city_starts_for_its_warm_up_is_waited_for_too(cities, let_go):
    own = threading.Thread(target=let_go.wait, args=(60,), daemon=True)
    own.start()
    cities(la=City(started=own))
    with TestClient(appmod.app):
        threading.Timer(LET_GO_S, let_go.set).start()
    over = not own.is_alive()
    own.join(WAIT_S)
    assert over


@pytest.fixture
def la_with_its_threads(monkeypatch):
    """serve/tests/conftest.py stubs la._spawn for every test, so this one takes it from a second copy of the module."""
    spec = importlib.util.spec_from_file_location("la_second_copy", la.__file__)
    copy = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(copy)
    monkeypatch.setattr(la, "_spawn", copy._spawn)


def test_los_angeles_asks_for_no_further_label_after_the_stop_and_its_thread_is_over(cities, let_go, monkeypatch,
                                                                                    la_with_its_threads):
    first, labels = City(let_go), []

    def fix_time(label):
        labels.append(label)
        first.warm()

    monkeypatch.setattr(la, "_meta_entry", lambda dataset: None)
    monkeypatch.setattr(la, "compute_fix_time", fix_time)
    cities(la=la.LAAdapter())
    with TestClient(appmod.app):
        assert first.asked.wait(WAIT_S)
        threading.Timer(LET_GO_S, let_go.set).start()
    over = not first.thread.is_alive()
    first.thread.join(WAIT_S)
    assert over, "Los Angeles's warm-up was still running when the app had shut down"
    assert len(labels) == 1 and first.thread.daemon
