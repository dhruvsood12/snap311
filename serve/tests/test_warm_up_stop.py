"""The startup warm-up ends before the process does (issue #369). It runs on threads of its own, and a thread that is
still running, and still logging, while Python shuts down can end the process with an abort. That is the likely cause
of #369, not a proven one.

- When the app has shut down, the warm-up's thread is over, also when the stop came in the middle of a city, and no
  further city is asked. The same holds for the thread Los Angeles's warm-up starts for itself.
- A city that doesn't answer never holds the stop up for longer than WARM_STOP_S, and the log then says so.
- A second start warms the cities again. A start waits for no city, and San Diego doesn't wait for Los Angeles.
- A thread that was left behind writes nothing any more, whatever its city still answers: no log line of any city and
  no traceback. A thread that logs while Python shuts down is the best-known way to an abort like the one in #369.
- San Francisco's warm-up asks for no further label after the stop, and its threads are ones that Python doesn't wait
  for at exit. A real API whose DataSF never answers shows it: it used to say "Application shutdown complete" and then
  stay for minutes."""
import ast
import importlib.util
import json
import logging
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import serve.app as appmod
import serve.cities
from serve import citydata, warmup
from serve.cities import la, sd, sf
from serve.tests import api_harness
from serve.tests.test_api_harness import free_port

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


def test_the_start_does_not_wait_for_the_warm_up(cities, let_go):
    """A start that waited would come back only once the timer has let the city go."""
    city, timer = City(let_go), threading.Timer(3, let_go.set)
    cities(sf=city)
    timer.start()
    with TestClient(appmod.app) as client:
        healthy = client.get("/health").status_code == 200
        still_waiting = city.asked.wait(WAIT_S) and city.thread.is_alive() and not let_go.is_set()
        timer.cancel()
        let_go.set()
    assert healthy and still_waiting, "the start waited for the warm-up"


def test_san_diego_does_not_wait_for_los_angeles(cities, let_go, monkeypatch, la_with_its_threads):
    """If it did, it would be asked only once the timer has let Los Angeles go."""
    los_angeles, san_diego, timer = City(let_go), City(), threading.Timer(3, let_go.set)
    monkeypatch.setattr(la, "_meta_entry", lambda dataset: los_angeles.warm())
    monkeypatch.setattr(la, "compute_fix_time", lambda label: None)
    cities(la=la.LAAdapter(), sd=san_diego)
    timer.start()
    with TestClient(appmod.app):
        assert los_angeles.asked.wait(WAIT_S) and san_diego.asked.wait(WAIT_S)
        waited = let_go.is_set()
        timer.cancel()
        let_go.set()
    assert not waited, "San Diego was asked only after Los Angeles had answered"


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
    with caplog.at_level(logging.INFO, logger="snap311"):
        with TestClient(appmod.app):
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


def test_a_city_that_returns_no_thread_is_done_when_its_warm_up_returns(cities):
    city = City()
    cities(sf=city)
    appmod._warm_city_cache()
    assert city.asked.is_set() and city.thread is threading.current_thread()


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


@pytest.mark.parametrize("city", ["sf", "la", "sd"])
def test_a_request_that_fails_after_the_stop_writes_no_line(city, cities, let_go, monkeypatch, tmp_path, caplog, capfd,
                                                            la_with_its_threads):
    """The city's own code runs, down to the request. That waits until the app has shut down, writes a line, as a
    refused redirect does, and then fails."""
    waiting, module = City(let_go), {"sf": citydata, "la": la, "sd": sd}[city]

    def request(*args, **kwargs):
        waiting.warm()
        module.log.warning("a line from inside the request")
        raise ConnectionResetError("the city hung up")

    monkeypatch.setattr(appmod, "WARM_STOP_S", 0.2)
    monkeypatch.setattr(citydata, "_soql", request)
    monkeypatch.setattr(la, "_soql", request)
    monkeypatch.setattr(sd, "_download", request)
    adapter = {"sf": sf.SFAdapter, "la": la.LAAdapter, "sd": lambda: sd.SDAdapter(cache_dir=tmp_path)}[city]()
    before = set(threading.enumerate())
    cities(**{city: adapter})
    caplog.set_level(logging.DEBUG)
    caplog.set_level(logging.DEBUG, logger="snap311")
    with TestClient(appmod.app):
        assert waiting.asked.wait(WAIT_S)
    left = [t for t in threading.enumerate() if t not in before and t.is_alive()]
    said, _ = len(caplog.records), capfd.readouterr()
    let_go.set()
    for thread in left:
        thread.join(WAIT_S)
    written = capfd.readouterr()
    assert waiting.thread in left and not waiting.thread.is_alive()
    assert [r.getMessage() for r in caplog.records[said:]] == []
    assert written.out + written.err == ""


def test_a_part_of_the_warm_up_writes_no_traceback_after_the_stop_and_everything_before_it(monkeypatch, caplog):
    raised = []
    monkeypatch.setattr(threading, "excepthook", lambda args: raised.append(args.exc_type))

    def breaks():
        logging.getLogger("snap311").warning("a line")
        raise RuntimeError("nobody expected this")

    part = warmup.part(breaks)
    for stopped, lines, errors in ((False, 1, [RuntimeError]), (True, 1, [RuntimeError])):
        if stopped:
            warmup.stop.set()
        thread = threading.Thread(target=part)
        thread.start()
        thread.join(WAIT_S)
        assert [r.getMessage() for r in caplog.records].count("a line") == lines and raised == errors
    warmup.part(lambda: None)()
    logging.getLogger("snap311").warning("a line")
    assert [r.getMessage() for r in caplog.records].count("a line") == 2, "a thread that isn't part of it fell silent"


def test_every_logger_the_warm_up_could_write_to_is_one_that_falls_silent():
    """A logger is named in the source. One with a new name has to be added to warmup.LOGGERS."""
    root, names = Path(appmod.__file__).resolve().parent, set()
    for path in [*root.glob("*.py"), *root.glob("cities/*.py"), *root.glob("geo/*.py")]:
        module = ".".join(("serve", *path.relative_to(root).with_suffix("").parts))
        for node in ast.parse(path.read_text(encoding="utf-8")).body:
            call = getattr(node, "value", None)
            if isinstance(call, ast.Call) and ast.unparse(call.func) == "logging.getLogger":
                names.add(module if ast.unparse(call.args[0]) == "__name__" else ast.literal_eval(call.args[0]))
    assert names == set(warmup.LOGGERS) == {"snap311", "serve.cities.sd"}
    assert all(warmup._heard in logging.getLogger(name).filters for name in names)


def test_san_francisco_saves_every_label_in_order_and_asks_a_few_at_a_time(monkeypatch):
    lock, running, most, labels = threading.Lock(), [], [], [f"label {i}" for i in range(9)]

    def fix_times(label):
        with lock:
            running.append(label)
            most.append(len(running))
        time.sleep(0.05)
        with lock:
            running.remove(label)
        return {"of": label}

    monkeypatch.setattr(citydata, "compute_fix_times", fix_times)
    out = citydata.warm_cache(labels)
    assert list(out.items()) == [(label, {"of": label}) for label in labels] and max(most) == 4
    assert list(json.loads(citydata.CACHE_PATH.read_text()).items()) == list(out.items())


def test_a_failed_label_fails_san_franciscos_warm_up_and_ends_it(monkeypatch):
    """Two labels fail at the same moment. The first one in the list is the one that is raised."""
    asked, both = [], threading.Barrier(2, timeout=WAIT_S)

    def fix_times(label):
        asked.append(label)
        both.wait()
        raise TimeoutError(label)

    monkeypatch.setattr(citydata, "compute_fix_times", fix_times)
    with pytest.raises(TimeoutError, match="label 0"):
        citydata.warm_cache([f"label {i}" for i in range(40)], workers=2)
    assert len(asked) == 2 and not citydata.CACHE_PATH.exists()


def test_san_francisco_asks_for_no_further_label_after_the_stop_and_saves_nothing(let_go, monkeypatch):
    asked, busy, before = [], threading.Event(), set(threading.enumerate())

    def fix_times(label):
        asked.append(label)
        if len(asked) == 4:
            busy.set()
        let_go.wait(60)
        return {}

    monkeypatch.setattr(citydata, "compute_fix_times", fix_times)
    out = []
    warming = threading.Thread(target=lambda: out.append(citydata.warm_cache()), daemon=True)
    warming.start()
    assert busy.wait(WAIT_S)
    workers = [t for t in threading.enumerate() if t not in before and t is not warming]
    warmup.stop.set()
    let_go.set()
    warming.join(WAIT_S)
    assert not warming.is_alive() and not [t for t in workers if t.is_alive()]
    assert len(workers) == 4 and all(t.daemon and t.name == "sf-warm-up" for t in workers)
    assert len(asked) == 4 and out == [{}] and not citydata.CACHE_PATH.exists()


def test_an_api_whose_datasf_never_answers_still_stops_within_seconds(tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    log = tmp_path / "api.log"
    with socket.create_server(("127.0.0.1", 0), backlog=16) as silent:
        silent.settimeout(60)
        url = f"https://127.0.0.1:{silent.getsockname()[1]}/x"
        process = api_harness.api_process(free_port(), tmp_path, SNAP311_SF_API_URL=url)
        with open(log, "w", encoding="utf-8") as sink:
            proc = subprocess.Popen(**process, stdout=sink, stderr=subprocess.STDOUT)
        try:
            held, _ = silent.accept()
            with held:
                asked_to_stop = time.monotonic()
                proc.terminate()
                proc.wait(30)
                took = time.monotonic() - asked_to_stop
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
    said = log.read_text(encoding="utf-8")
    assert proc.returncode == 0 and appmod.WARM_STOP_S <= took < 30
    assert "the city warm-up was still running 3 s after the stop" in said
