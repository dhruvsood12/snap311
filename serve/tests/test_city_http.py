"""The city clients against loopback servers that misbehave. serve/citydata.py gives each DataSF query one wall-clock
deadline and a watchdog that shuts its sockets down there, so a DataSF that trickles or stalls at any stage cannot
hold a thread or a socket past it. The SF and LA redirect handlers never read a redirect's body. Every server is
on 127.0.0.1 under the network guard."""
import io
import json
import socket
import threading
import time
import urllib.request

import pytest

from serve import citydata as C
from serve.cities import la
from serve.tests.loopback import HUGE, Server, open_fds, threads_but_loopback, threads_named, tls_cert

LAT, LNG = 37.80124, -122.44770
REAL_LA_SOQL = la._soql
BUDGET_S = 0.5
SLACK_S = 0.6
REQUESTS = 6


@pytest.fixture
def sf_server(monkeypatch, request):
    made = []

    def make(behaviour, tls=True):
        server = Server(behaviour, request.getfixturevalue("tls_cert") if tls else None)
        made.append(server)
        monkeypatch.setattr(C, "API", f"{server.origin}/resource/vw6y-z8j6.json")
        monkeypatch.setattr(C, "_HOSTNAME", "127.0.0.1")
        monkeypatch.setattr(C, "_PORT", server.port)
        if tls:
            monkeypatch.setattr(C, "_OPENER", C._build_opener(server.client_ctx))
        return server

    yield make
    for server in made:
        server.close()
    assert threads_named("sf-") == []


def fresh_fix_time(monkeypatch, tmp_path, label):
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "fix_times.json")
    entry = {"computed": C._iso(C._now()), "window_start": "x", "capped": False, "districts": {},
             "citywide": {"median_days": 3.0, "p75_days": 9.0, "n": 500, "scope": "citywide, last 12 months"}}
    C.CACHE_PATH.write_text(json.dumps({label: entry}), encoding="utf-8")


@pytest.mark.parametrize("tls", [True, False], ids=["https", "http"])
def test_a_trickling_datasf_leaves_no_thread_or_socket_behind_across_requests(sf_server, monkeypatch, tmp_path, tls):
    server = sf_server("body_drip", tls)
    monkeypatch.setattr(C, "TIMEOUT_LIVE_S", BUDGET_S)
    fresh_fix_time(monkeypatch, tmp_path, "graffiti")
    C.get_context("graffiti", LAT, LNG)
    server.settle()
    threads, fds, took = [threads_but_loopback()], [open_fds()], []
    for _ in range(REQUESTS):
        t0 = time.monotonic()
        body = C.get_context("graffiti", LAT, LNG)
        took.append(round(time.monotonic() - t0, 2))
        assert body["nearby_checked"] is False and body["address"] is None and body["fix_time"]["n"] == 500
        assert threads_named("sf-") == []
        server.settle()
        threads.append(threads_but_loopback())
        fds.append(open_fds())
    assert server.hits == 2 * (REQUESTS + 1)
    assert max(took) < BUDGET_S + SLACK_S, took
    assert max(threads) == threads[0] and max(fds) <= fds[0], (threads, fds)


@pytest.mark.parametrize("behaviour,tls", [
    ("headers_drip", True), ("body_drip", True), ("chunked_drip", True), ("silent", True),
    ("handshake_stall", True), ("handshake_drip", True), ("redirect_then_drip", True),
    ("headers_drip", False), ("body_drip", False), ("chunked_drip", False),
])
def test_a_stalled_or_trickling_datasf_cannot_hold_a_query_past_its_deadline(sf_server, behaviour, tls):
    server = sf_server(behaviour, tls)
    t0 = time.monotonic()
    with pytest.raises(TimeoutError):
        C._soql({"$limit": 1}, BUDGET_S)
    took = time.monotonic() - t0
    assert BUDGET_S - 0.05 <= took < BUDGET_S + SLACK_S
    assert threads_named("sf-") == []
    if behaviour == "redirect_then_drip":
        assert [p.split("?")[0] for p in server.paths] == ["/resource/vw6y-z8j6.json", "/next"]


def test_a_query_still_succeeds_under_the_watchdog_over_tls(sf_server, monkeypatch):
    sf_server("ok")
    monkeypatch.setenv("SODA_APP_TOKEN", "dummy-test-token")
    assert C._soql({"$limit": 1}, 5) == [{"service_request_id": "1"}]
    assert threads_named("sf-") == []


def test_an_https_proxy_tunnel_is_kept_under_the_watchdog(monkeypatch, tls_cert):
    server = Server("proxy_ok", tls_cert)
    try:
        monkeypatch.setenv("https_proxy", f"http://127.0.0.1:{server.port}")
        monkeypatch.setenv("no_proxy", "")
        monkeypatch.setattr(C, "API", f"https://fake-city.test:{server.port}/resource/vw6y-z8j6.json")
        monkeypatch.setattr(C, "_OPENER", C._build_opener(server.client_ctx))
        assert C._soql({"$limit": 1}, 5) == [{"service_request_id": "1"}]
        assert server.connect_request.startswith(f"CONNECT fake-city.test:{server.port} ".encode())
        assert server.sni == "fake-city.test" and server.paths[0].startswith("/resource/vw6y-z8j6.json?")
    finally:
        server.close()
    assert threads_named("sf-") == []


def test_an_answer_that_lands_after_the_watchdog_fired_is_refused(monkeypatch):
    class Answer(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    def late(req, timeout):
        req.watchdog._fire()
        return Answer(b"[]")

    monkeypatch.setattr(C, "_urlopen", late)
    with pytest.raises(TimeoutError):
        C._soql({"$limit": 1}, 5)


def test_a_request_without_a_watchdog_is_refused():
    with pytest.raises(ValueError, match="watchdog"):
        C._OPENER.open(urllib.request.Request("https://127.0.0.1:9/x"), timeout=1)


def test_a_hung_name_lookup_ends_the_query_at_its_deadline_and_holds_at_most_dns_slots_helpers(monkeypatch):
    release = threading.Event()
    calls = []

    def stuck(*args):
        calls.append(args[0])
        release.wait(30)
        raise socket.gaierror(socket.EAI_NONAME, "released by the test")

    monkeypatch.setattr(C, "_getaddrinfo", stuck)
    monkeypatch.setattr(C, "DNS_SLOTS", 2)
    monkeypatch.setattr(C, "_dns_slots", threading.BoundedSemaphore(2))
    try:
        for _ in range(2):
            t0 = time.monotonic()
            with pytest.raises(TimeoutError):
                C._soql({"$limit": 1}, BUDGET_S)
            assert BUDGET_S - 0.05 <= time.monotonic() - t0 < BUDGET_S + SLACK_S
        t0 = time.monotonic()
        with pytest.raises(OSError) as full:
            C._soql({"$limit": 1}, 5)
        assert time.monotonic() - t0 < 2, "a query that found every DNS slot held waited for one"
        assert isinstance(getattr(full.value, "reason", full.value), socket.gaierror)
        assert threads_named("sf-dns") == ["sf-dns", "sf-dns"] and calls == ["data.sf.gov", "data.sf.gov"]
    finally:
        release.set()
        for t in threading.enumerate():
            if t.name == "sf-dns":
                t.join(5)
    assert threads_named("sf-") == []


def test_sf_never_reads_the_body_of_a_redirect_it_follows(sf_server):
    server = sf_server("redirect_huge")
    t0 = time.monotonic()
    assert C._soql({"$limit": 1}, 3) == []
    assert time.monotonic() - t0 < 3
    server.settle()
    assert [p.split("?")[0] for p in server.paths] == ["/resource/vw6y-z8j6.json", "/next"]
    assert server.redirect_body_sent < HUGE // 4, server.redirect_body_sent


def test_la_never_reads_the_body_of_a_redirect_it_follows(monkeypatch, tls_cert):
    server = Server("redirect_huge", tls_cert)
    try:
        monkeypatch.setattr(la, "_soql", REAL_LA_SOQL)
        monkeypatch.setattr(la, "HOST", f"{server.origin}/resource")
        monkeypatch.setattr(la, "_HOSTNAME", "127.0.0.1")
        monkeypatch.setattr(la, "_PORT", server.port)
        monkeypatch.setattr(la, "_OPENER", urllib.request.build_opener(
            la._DeadlineHTTPSHandler(context=server.client_ctx), la._SameHostRedirect()))
        assert la._soql("2cy6-i7zn", {"$limit": 1}, 3) == []
        server.settle()
        assert [p.split("?")[0] for p in server.paths] == ["/resource/2cy6-i7zn.json", "/next"]
        assert server.redirect_body_sent < HUGE // 4, server.redirect_body_sent
    finally:
        server.close()
