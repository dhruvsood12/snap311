"""Each network city has its own slots for /context, so a slow or flooded city never holds up another city, the
offline answers (ca_generic, outside_ca, sd) or /jurisdiction, and no city call starts once its caller has gone. A
call that finds its city's slots taken answers with the city's own offline body, cached fix time included. Every
city API is a fake here."""
import json
import sys
import threading
import time
import types
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from serve.tests import test_context_v2 as v2
from serve.tests.test_resolver import SYNTHETIC_POINTS, timed

client = v2.client
synthetic = v2.synthetic
absent = v2.absent
fresh_resolver = v2.fresh_resolver
v1_body = v2.v1_body
sf_fields = v2.sf_fields

BURST = 60
GIVE_UP_S = 20.0
HOLD_S = 150.0


SF_WITH_OR_WITHOUT_THE_FILE = {"lat": 37.7793, "lng": -122.4193}


def params(name, label="graffiti"):
    lat, lng, _ = SYNTHETIC_POINTS[name]
    return {"label": label, "lat": lat, "lng": lng}


class SlowSF:
    """serve.citydata with a get_context that waits for release(), or hold_s; records when each call started and
    ended."""

    def __init__(self, monkeypatch, hold_s=10.0):
        self.hold_s = hold_s
        self.gate = threading.Event()
        self.started, self.finished = [], []
        self._lock = threading.Lock()
        module = types.ModuleType("serve.citydata")
        module.get_context = self.get_context
        module.warm_cache = lambda: None
        monkeypatch.setitem(sys.modules, "serve.citydata", module)

    def get_context(self, label, lat, lng):
        with self._lock:
            self.started.append(time.monotonic())
        try:
            self.gate.wait(self.hold_s)
            return v1_body(label)
        finally:
            with self._lock:
                self.finished.append(time.monotonic())

    def wait_for(self, count, within_s=3.0):
        deadline = time.monotonic() + within_s
        while len(self.started) < count and time.monotonic() < deadline:
            time.sleep(0.01)
        return len(self.started)

    def release_and_drain(self, within_s=5.0):
        self.gate.set()
        deadline = time.monotonic() + within_s
        while len(self.finished) < len(self.started) and time.monotonic() < deadline:
            time.sleep(0.01)
        time.sleep(0.05)


class QuickCity:
    def __init__(self, pack_id, offline=False):
        self.id = pack_id
        self.source_name = pack_id
        self.offline = offline

    def context(self, label, lat, lng):
        return {**v1_body(label), "address": f"{self.id} answered"}

    def warm(self):
        return None


class CountingSlots:
    """Stands in for a lane's semaphore: records every acquire with its arguments and passes each call through."""

    def __init__(self, slots):
        self.slots, self.acquires = slots, []

    def acquire(self, *args, **kwargs):
        self.acquires.append((args, kwargs))
        return self.slots.acquire(*args, **kwargs)

    def release(self, *args):
        return self.slots.release(*args)


class CountingPool:
    """Stands in for a lane's thread pool: records every submit and passes each call through."""

    def __init__(self, pool):
        self.pool, self.submits = pool, []

    def submit(self, fn, *args, **kwargs):
        self.submits.append(getattr(fn, "__name__", repr(fn)))
        return self.pool.submit(fn, *args, **kwargs)

    def shutdown(self, *args, **kwargs):
        return self.pool.shutdown(*args, **kwargs)


def watch_sf_lane(monkeypatch, appmod):
    """(slots, pool) of SF's lane, each now counting what asks it for anything."""
    lane = appmod._lanes["sf"]
    slots, pool = CountingSlots(lane._slots), CountingPool(lane._pool)
    monkeypatch.setattr(lane, "_slots", slots)
    monkeypatch.setattr(lane, "_pool", pool)
    return slots, pool


def wait_until(done, within_s):
    deadline = time.monotonic() + within_s
    while not done() and time.monotonic() < deadline:
        time.sleep(0.01)
    return done()


def test_a_burst_of_slow_sf_calls_leaves_other_cities_and_jurisdiction_fast(client, synthetic, monkeypatch):
    """Decided by order, not by a stopwatch. Every SF slot is taken by a call that returns only when the test
    releases it (or after HOLD_S), and the rest of the burst has had SF's busy answer. Then each other city and
    /jurisdiction must answer with its own body while no SF call has returned, without asking SF's lane for a slot
    and without putting any work on SF's threads. An answer that goes through SF's lane gets SF's busy body or shows
    in the counts; one that waits for SF, even for a bounded time, shows in the counts, or cannot come before the
    release, and GIVE_UP_S turns that wait into a failure. HOLD_S is over the most the test can wait (2 + 5 checks,
    GIVE_UP_S each). A loaded machine makes the answers slower, not wrong."""
    import serve.app as appmod
    from serve.cities import ADAPTERS

    sf = SlowSF(monkeypatch, hold_s=HOLD_S)
    slots = appmod.CITY_SLOTS["sf"]
    monkeypatch.setitem(ADAPTERS, "la", QuickCity("la"))
    monkeypatch.setitem(ADAPTERS, "sd", QuickCity("sd", offline=True))
    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 2 * HOLD_S)
    monkeypatch.setattr(appmod, "_warm_city_cache", lambda: None)
    checks = [("jurisdiction", "/jurisdiction", {k: v for k, v in params("fresno_city").items() if k != "label"}),
              ("fresno", "/context", params("fresno_city")), ("outside_ca", "/context", params("open_ocean")),
              ("la", "/context", params("la")), ("sd", "/context", params("sd_first_part"))]
    busy, lock = [], threading.Lock()
    with TestClient(appmod.app) as c:
        def one():
            r = c.get("/context", params=params("sf"))
            with lock:
                busy.append(r)

        burst = [threading.Thread(target=one, daemon=True) for _ in range(BURST)]
        try:
            for t in burst:
                t.start()
            assert sf.wait_for(slots, within_s=GIVE_UP_S) == slots
            assert wait_until(lambda: len(busy) == BURST - slots, GIVE_UP_S), f"{len(busy)} busy answers"
            early = list(busy)
            lane, pool = watch_sf_lane(monkeypatch, appmod)
            answers = {name: timed(lambda path=path, p=p: c.get(path, params=p), give_up_s=GIVE_UP_S)[0]
                       for name, path, p in checks}
            held = (len(sf.started), len(sf.finished), sf.gate.is_set())
            asked_sf, sent_to_sf = list(lane.acquires), list(pool.submits)
        finally:
            sf.release_and_drain()
            for t in burst:
                t.join(15)
    assert held == (slots, 0, False), f"(SF calls started, returned, released) when the others had answered: {held}"
    assert asked_sf == [], f"the other cities and /jurisdiction asked SF's lane for a slot: {asked_sf}"
    assert sent_to_sf == [], f"the other cities and /jurisdiction put work on SF's threads: {sent_to_sf}"
    assert len(early) == BURST - slots and all(r.status_code == 200 and r.json()["nearby_checked"] is False
                                               and r.json()["jurisdiction"]["id"] == "sf" for r in early)
    for name, r in answers.items():
        assert r.status_code == 200, name
    body = {name: r.json() for name, r in answers.items()}
    assert body["fresno"]["jurisdiction"]["id"] == "ca_generic" and body["fresno"]["filing"]["name"]
    assert body["jurisdiction"]["id"] == "ca_generic"
    assert body["outside_ca"]["jurisdiction"]["id"] == "outside_ca"
    for city in ("la", "sd"):
        assert body[city]["address"] == f"{city} answered" and body[city]["nearby_checked"] is True, city
        assert body[city]["jurisdiction"]["id"] == city


def test_sf_calls_past_its_slots_answer_unchecked_at_once(client, synthetic, monkeypatch):
    """By order: with every SF slot held until the test releases it, one more SF call asks for a slot once without
    waiting, is refused, and answers SF's busy body while no held call has returned."""
    import serve.app as appmod

    sf = SlowSF(monkeypatch, hold_s=HOLD_S)
    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 2 * HOLD_S)
    slots = appmod.CITY_SLOTS["sf"]
    held = [threading.Thread(target=client.get, args=("/context",), kwargs={"params": params("sf")}, daemon=True)
            for _ in range(slots)]
    try:
        for t in held:
            t.start()
        assert sf.wait_for(slots, within_s=GIVE_UP_S) == slots
        lane, pool = watch_sf_lane(monkeypatch, appmod)
        r, _ = timed(lambda: client.get("/context", params=params("sf")), give_up_s=GIVE_UP_S)
        entered, returned, asked, sent = len(sf.started), len(sf.finished), list(lane.acquires), list(pool.submits)
    finally:
        sf.release_and_drain()
        for t in held:
            t.join(15)
    assert (entered, returned) == (slots, 0)
    assert asked == [((), {"blocking": False})] and sent == [], (asked, sent)
    assert r.status_code == 200
    v2.validate(r.json(), "context.response.schema.json")
    assert r.json()["nearby_checked"] is False and r.json()["nearby_open"] == []
    assert {k: r.json()[k] for k in v2.V2_FIELDS} == sf_fields("graffiti")


@pytest.mark.parametrize("loaded", [True, False])
def test_no_city_call_starts_after_its_caller_has_gone(client, monkeypatch, tmp_path, loaded):
    import serve.app as appmod
    from serve.tests.test_resolver import install, synthetic_collection

    install(monkeypatch, tmp_path / ("synthetic.geojson" if loaded else "missing.geojson"),
            synthetic_collection() if loaded else None)
    sf = SlowSF(monkeypatch)
    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 0.3)
    bodies, where = [], {"label": "graffiti", **SF_WITH_OR_WITHOUT_THE_FILE}
    callers = [threading.Thread(target=lambda: bodies.append(client.get("/context", params=where).json()))
               for _ in range(20)]
    for t in callers:
        t.start()
    for t in callers:
        t.join(10)
    gone = time.monotonic()
    try:
        assert len(bodies) == 20 and all(b["nearby_checked"] is False for b in bodies)
        assert sf.started
    finally:
        sf.release_and_drain()
        time.sleep(0.3)
    late = [t for t in sf.started if t > gone]
    assert late == [], f"{len(late)} SF calls started after every caller had timed out and gone"


def test_a_queued_call_whose_caller_timed_out_never_runs(client, monkeypatch):
    import serve.app as appmod

    sf = SlowSF(monkeypatch)
    lane = appmod._CityLane("sf", 2)
    lane._pool = ThreadPoolExecutor(max_workers=1)
    monkeypatch.setitem(appmod._lanes, "sf", lane)
    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 0.2)
    first = threading.Thread(target=appmod._context_or_fallback, args=("graffiti", 37.5, -122.5), kwargs={"v2": False})
    first.start()
    assert sf.wait_for(1) == 1
    body = appmod._context_or_fallback("graffiti", 37.5, -122.5, v2=False)
    assert body["nearby_checked"] is False
    first.join(5)
    sf.release_and_drain()
    time.sleep(0.2)
    assert len(sf.started) == 1, "the queued call ran after its caller had timed out"
    assert lane.submit(lambda: "a") is not None and lane.submit(lambda: "b") is not None
    lane._pool.shutdown(wait=True)


def test_each_network_city_has_its_own_slots_and_the_offline_answers_none():
    import serve.app as appmod
    from serve.cities import ADAPTERS
    from serve.cities.sd import SDAdapter

    assert set(appmod.CITY_SLOTS) == {"sf", "la"} and all(n > 0 for n in appmod.CITY_SLOTS.values())
    assert getattr(ADAPTERS["ca_generic"], "offline", False) is True
    assert getattr(ADAPTERS["sd"], "offline", False) is True and SDAdapter.offline is True
    assert not any(getattr(ADAPTERS[p], "offline", False) for p in appmod.CITY_SLOTS)
    assert len({id(appmod._lanes[p]) for p in appmod.CITY_SLOTS}) == len(appmod.CITY_SLOTS)
    assert not hasattr(appmod, "_pool")


def _rendered(body):
    return json.dumps(body, ensure_ascii=False, allow_nan=False, indent=None, separators=(",", ":")).encode("utf-8")


@pytest.mark.parametrize("label", ["pavement_defect", "graffiti"])
def test_sf_v1_output_is_byte_identical_v1_plus_the_writer_answer_without_the_boundary_file(client, absent, label):
    r = client.get("/context", params={"label": label, **SF_WITH_OR_WITHOUT_THE_FILE})
    assert r.status_code == 200 and r.content == _rendered({**v1_body(label), "report_writer_on": True})


@pytest.mark.parametrize("label", ["pavement_defect", "graffiti"])
def test_sf_v2_output_is_byte_identical_v1_plus_the_four_fields(client, synthetic, label):
    r = client.get("/context", params=params("sf", label))
    assert r.status_code == 200 and r.content == _rendered({**v1_body(label), **sf_fields(label)})


@contextmanager
def lane_full(pack_id):
    """Takes every free slot of a city's lane, as a burst would, and gives them back afterwards."""
    import serve.app as appmod

    slots = appmod._lanes[pack_id]._slots
    taken = 0
    while slots.acquire(blocking=False):
        taken += 1
    try:
        yield
    finally:
        for _ in range(taken):
            slots.release()


def test_offline_adapters_never_touch_a_lane(client, synthetic, monkeypatch):
    import serve.app as appmod

    asked = []

    def no_lane(pack_id):
        asked.append(pack_id)
        raise AssertionError(f"an offline answer asked for the {pack_id} lane")

    monkeypatch.setattr(appmod, "_lane", no_lane)
    for name in ("fontana", "open_ocean", "sd_first_part", "la_unincorporated"):
        r = client.get("/context", params=params(name))
        assert r.status_code == 200, name
        assert r.json()["jurisdiction"]["id"] in ("ca_generic", "outside_ca", "sd"), name
    assert asked == []


def test_a_burst_on_san_diego_is_answered_from_memory_every_time(client, monkeypatch, tmp_path):
    import serve.app as appmod
    from serve.cities import ADAPTERS, sd
    from serve.geo import resolver
    from serve.tests.test_resolver import install, synthetic_collection
    from serve.tests.test_sd_adapter import FIXTURE, LAST_MODIFIED, NOW, POINT

    install(monkeypatch, tmp_path / "synthetic.geojson", synthetic_collection())
    monkeypatch.setattr(sd, "_pacific_now", lambda: NOW)

    def download(url, dest, etag, last_modified):
        import shutil

        shutil.copy(FIXTURE, dest)
        return {"etag": None, "last_modified": LAST_MODIFIED}

    monkeypatch.setattr(sd, "_download", download)
    adapter = sd.SDAdapter(cache_dir=tmp_path)
    adapter.warm()
    monkeypatch.setitem(ADAPTERS, "sd", adapter)
    j = resolver.Jurisdiction("sd", "adapter_city", "San Diego", "San Diego", False, None, None)
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: j)
    monkeypatch.setitem(appmod._lanes, "sd", appmod._CityLane("sd", 1))
    n = 16
    barrier = threading.Barrier(n)
    bodies, lock = [], threading.Lock()

    def one():
        barrier.wait()
        body = appmod._context_or_fallback("pavement_defect", *POINT)
        with lock:
            bodies.append(body)

    threads = [threading.Thread(target=one) for _ in range(n)]
    with lane_full("sd"):
        for t in threads:
            t.start()
        for t in threads:
            t.join(10)
    assert len(bodies) == n
    assert sum(b["nearby_checked"] for b in bodies) == n
    assert sum(b["fix_time"] is not None for b in bodies) == n


FROZEN = datetime(2026, 12, 18, 12, 0, 0)
CACHED_FIX = {"median_days": 3.0, "p75_days": 9.0, "n": 500, "scope": "citywide, last 12 months"}


@pytest.fixture()
def real_sf_offline(monkeypatch, tmp_path):
    """The real serve.citydata with DataSF unreachable, a frozen clock and a fresh fix-time cache."""
    import serve.citydata as C

    monkeypatch.setitem(sys.modules, "serve.citydata", C)
    monkeypatch.setattr(C, "_now", lambda: FROZEN)
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "fix_times.json")
    C.CACHE_PATH.write_text(json.dumps({"graffiti": {"computed": C._iso(FROZEN), "window_start": "x",
                                                     "capped": False, "citywide": CACHED_FIX, "districts": {}}}))

    def unreachable(params, timeout):
        raise OSError("DataSF unreachable in this test")

    monkeypatch.setattr(C, "_soql", unreachable)
    monkeypatch.setattr(C, "_refresh_async", lambda label: None)
    return C


@pytest.mark.parametrize("loaded", [True, False])
def test_a_busy_sf_answer_is_sfs_own_fallback_with_the_cached_fix_time(real_sf_offline, monkeypatch, tmp_path,
                                                                        loaded):
    import serve.app as appmod
    from serve.tests.test_resolver import install, synthetic_collection

    install(monkeypatch, tmp_path / ("synthetic.geojson" if loaded else "missing.geojson"),
            synthetic_collection() if loaded else None)
    lat, lng = SF_WITH_OR_WITHOUT_THE_FILE.values()
    own = real_sf_offline.get_context("graffiti", lat, lng)
    assert own["nearby_checked"] is False and own["fix_time"] == CACHED_FIX
    expected = {**own, **sf_fields("graffiti")} if loaded else own
    with lane_full("sf"):
        busy = appmod._context_or_fallback("graffiti", lat, lng)
    assert list(busy.items()) == list(expected.items())
    assert _rendered(busy) == _rendered(expected)


def test_a_busy_la_answer_keeps_the_cached_fix_time_and_its_data_as_of(client, synthetic, monkeypatch):
    import serve.app as appmod
    from serve.cities import la
    from serve.tests.test_la_adapter import FRESH_META, GOOD, GOOD_BODY, NOW, at, write_cache

    at(monkeypatch, NOW)
    write_cache({"graffiti": GOOD, la.META_KEY: FRESH_META})
    with lane_full("la"):
        r = client.get("/context", params=params("la"))
    assert r.status_code == 200
    body = r.json()
    v2.validate(body, "context.response.schema.json")
    assert body["nearby_checked"] is False and body["nearby_open"] == [] and body["address"] is None
    assert body["fix_time"] == GOOD_BODY and body["data_as_of"] == FRESH_META["newest"]
    assert body["jurisdiction"]["id"] == "la" and body["pack_version"] == v2.pack("la")["pack_version"]


@pytest.mark.parametrize("loaded", [True, False])
def test_a_city_lane_that_cannot_take_work_answers_the_empty_context_not_a_500(client, monkeypatch, tmp_path,
                                                                                loaded):
    import serve.app as appmod
    from serve.tests.test_resolver import install, synthetic_collection

    install(monkeypatch, tmp_path / ("synthetic.geojson" if loaded else "missing.geojson"),
            synthetic_collection() if loaded else None)
    lane = appmod._CityLane("sf", 2)
    lane._pool.shutdown()
    monkeypatch.setitem(appmod._lanes, "sf", lane)
    r = client.get("/context", params={"label": "graffiti", **SF_WITH_OR_WITHOUT_THE_FILE})
    assert r.status_code == 200
    body = r.json()
    v2.validate(body, "context.response.schema.json")
    assert body["nearby_checked"] is False and body["fix_time"] is None and body["address"] is None
    if loaded:
        assert {k: body[k] for k in v2.V2_FIELDS} == sf_fields("graffiti")
    else:
        assert not set(v2.V2_FIELDS) & set(body)
    assert lane._slots.acquire(blocking=False) and lane._slots.acquire(blocking=False)


class Untouchable:
    """Stands in for LA's live-check slots: any attempt to take one fails the test."""

    def acquire(self, *a, **k):
        raise AssertionError("the busy answer reached for LA's live-check slots")

    def release(self):
        raise AssertionError("the busy answer released LA's live-check slots")


@pytest.mark.parametrize("next_year", [None, "t3st-2027"])
def test_a_busy_la_lane_in_the_january_rollover_window_keeps_the_cached_fix_time(client, synthetic, monkeypatch,
                                                                                 next_year):
    from serve.cities import la
    from serve.tests.test_la_adapter import at, write_cache

    at(monkeypatch, "2027-01-10T09:00:00")
    if next_year:
        monkeypatch.setattr(la, "_LIVE", {**la._LIVE, "next_year_dataset": next_year,
                                          "next_year_dataset_name": "MyLA311 Cases 2027"})
    meta_dataset = next_year or la._LIVE["history_dataset"]
    newest = "2027-01-10T08:40:00" if next_year else "2026-12-31T23:50:00"
    fix = {"computed": "2027-01-10T08:00:00", "median_days": 4.0, "p75_days": 11.0, "n": 77,
           "scope": "citywide, last 12 months, whole days"}
    write_cache({"graffiti": fix, la.META_KEY: {"computed": "2027-01-10T08:50:00", "newest": newest,
                                                "dataset": meta_dataset}})
    network, spawned, gated = [], [], []

    def no_soql(dataset, params, timeout):
        network.append(dataset)
        raise AssertionError("the busy answer reached MyLA311")

    def no_live_check(dataset, newest):
        gated.append(dataset)
        return False

    monkeypatch.setattr(la, "_soql", no_soql)
    monkeypatch.setattr(la, "_spawn", spawned.append)
    monkeypatch.setattr(la, "_live_slots", Untouchable())
    monkeypatch.setattr(la, "_live_data_ok", no_live_check)
    with lane_full("la"):
        r = client.get("/context", params=params("la"))
    assert r.status_code == 200
    body = r.json()
    v2.validate(body, "context.response.schema.json")
    assert body["fix_time"] == {k: fix[k] for k in ("median_days", "p75_days", "n", "scope")}
    assert body["data_as_of"] == newest
    assert body["nearby_checked"] is False and body["nearby_open"] == [] and body["address"] is None
    assert body["jurisdiction"]["id"] == "la"
    assert network == [] and spawned == [] and gated == []
