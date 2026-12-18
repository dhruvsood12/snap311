"""Each network city has its own slots for /context, so a slow or flooded city never holds up another city, the
offline answers (ca_generic, outside_ca) or /jurisdiction, and no city call starts once its caller has gone. Every
city API is a fake here."""
import json
import sys
import threading
import time
import types
from concurrent.futures import ThreadPoolExecutor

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
FAST_S = 0.1


def params(name, label="graffiti"):
    lat, lng, _ = SYNTHETIC_POINTS[name]
    return {"label": label, "lat": lat, "lng": lng}


class SlowSF:
    """serve.citydata with a get_context that waits for release(); records when each call started and ended."""

    def __init__(self, monkeypatch):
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
            self.gate.wait(10)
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
    def __init__(self, pack_id):
        self.id = pack_id
        self.source_name = pack_id

    def context(self, label, lat, lng):
        return {**v1_body(label), "address": f"{self.id} answered"}

    def warm(self):
        return None


def test_a_burst_of_slow_sf_calls_leaves_other_cities_and_jurisdiction_fast(client, synthetic, monkeypatch):
    import serve.app as appmod
    from serve.cities import ADAPTERS

    sf = SlowSF(monkeypatch)
    monkeypatch.setitem(ADAPTERS, "la", QuickCity("la"))
    monkeypatch.setitem(ADAPTERS, "sd", QuickCity("sd"))
    monkeypatch.setattr(appmod, "CONTEXT_TIMEOUT_S", 1.0)
    monkeypatch.setattr(appmod, "_warm_city_cache", lambda: None)
    checks = [("jurisdiction", "/jurisdiction", {k: v for k, v in params("fresno_city").items() if k != "label"}),
              ("fresno", "/context", params("fresno_city")), ("outside_ca", "/context", params("open_ocean")),
              ("la", "/context", params("la")), ("sd", "/context", params("sd_first_part"))]
    with TestClient(appmod.app) as c:
        burst = [threading.Thread(target=c.get, args=("/context",), kwargs={"params": params("sf")})
                 for _ in range(BURST)]
        try:
            for t in burst:
                t.start()
            time.sleep(0.5)
            answers = {name: timed(lambda: c.get(path, params=p)) for name, path, p in checks}
        finally:
            sf.release_and_drain()
            for t in burst:
                t.join(15)
    slow = {name: round(s, 3) for name, (_, s) in answers.items() if s >= FAST_S}
    assert not slow, f"answered slower than {FAST_S}s behind {BURST} slow SF calls: {slow}"
    for name, (r, _) in answers.items():
        assert r.status_code == 200, name
    body = {name: r.json() for name, (r, _) in answers.items()}
    assert body["fresno"]["jurisdiction"]["id"] == "ca_generic" and body["fresno"]["filing"]["name"]
    assert body["jurisdiction"]["id"] == "ca_generic"
    assert body["outside_ca"]["jurisdiction"]["id"] == "outside_ca"
    for city in ("la", "sd"):
        assert body[city]["address"] == f"{city} answered" and body[city]["nearby_checked"] is True, city
        assert body[city]["jurisdiction"]["id"] == city


def test_sf_calls_past_its_slots_answer_unchecked_at_once(client, synthetic, monkeypatch):
    import serve.app as appmod

    sf = SlowSF(monkeypatch)
    slots = appmod.CITY_SLOTS["sf"]
    held = [threading.Thread(target=client.get, args=("/context",), kwargs={"params": params("sf")})
            for _ in range(slots)]
    try:
        for t in held:
            t.start()
        assert sf.wait_for(slots) == slots
        r, seconds = timed(lambda: client.get("/context", params=params("sf")))
        entered = len(sf.started)
    finally:
        sf.release_and_drain()
        for t in held:
            t.join(15)
    assert seconds < FAST_S and entered == slots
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
    bodies = []
    callers = [threading.Thread(target=lambda: bodies.append(client.get("/context", params=params("sf")).json()))
               for _ in range(20)]
    for t in callers:
        t.start()
    for t in callers:
        t.join(10)
    gone = time.monotonic()
    try:
        assert len(bodies) == 20 and all(b["nearby_checked"] is False for b in bodies)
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

    assert set(appmod.CITY_SLOTS) == {"sf", "la", "sd"} and all(n > 0 for n in appmod.CITY_SLOTS.values())
    assert getattr(ADAPTERS["ca_generic"], "offline", False) is True
    assert not any(getattr(ADAPTERS[p], "offline", False) for p in appmod.CITY_SLOTS)
    assert len({id(appmod._lanes[p]) for p in appmod.CITY_SLOTS}) == len(appmod.CITY_SLOTS)
    assert not hasattr(appmod, "_pool")


def _rendered(body):
    return json.dumps(body, ensure_ascii=False, allow_nan=False, indent=None, separators=(",", ":")).encode("utf-8")


@pytest.mark.parametrize("label", ["pavement_defect", "graffiti"])
def test_sf_v1_output_is_byte_identical_without_the_boundary_file(client, absent, label):
    r = client.get("/context", params=params("sf", label))
    assert r.status_code == 200 and r.content == _rendered(v1_body(label))


@pytest.mark.parametrize("label", ["pavement_defect", "graffiti"])
def test_sf_v2_output_is_byte_identical_v1_plus_the_four_fields(client, synthetic, label):
    r = client.get("/context", params=params("sf", label))
    assert r.status_code == 200 and r.content == _rendered({**v1_body(label), **sf_fields(label)})
