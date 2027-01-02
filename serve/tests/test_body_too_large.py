"""A body over 11 MB gets its 413 also when the client sends everything before it reads the answer, as Apple's URLSession
does (BodySizeLimit in serve/app.py, issue #326). The answer goes out at once, and then the server reads the rest and
throws it away, for at most BODY_STALL_S and at most BODY_DISCARD_BYTES, before it closes the connection."""
import asyncio
import http.client
import json
import select
import socket

import pytest

import serve.app as appmod
from serve.app import BODY_DISCARD_BYTES, BODY_STALL_S, MAX_BODY_BYTES, BodySizeLimit
from serve.tests import api_harness
from serve.tests.test_access_log import served
from serve.tests.test_body_stall import GONE, answer, map_limits_start_empty, on_the_clock, part, upload

__all__ = ["map_limits_start_empty"]

MB = 1024 * 1024
TOO_LARGE = {"error": "too_large", "detail": "request body is larger than 11 MB"}
HEAD = ("POST /classify HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: multipart/form-data; boundary=snap311boundary\r\n"
        "{framing}\r\n\r\n")
START = upload(b"|").partition(b"|")[0]
PARSERS = ["h11", "httptools"]
DECLARED = [(b"content-length", str(40 * MB).encode())]


@pytest.fixture()
def api(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_CLASSIFY", "1000")
    api_harness.in_process(monkeypatch)


def connected(api_client):
    return socket.create_connection(("127.0.0.1", api_client.base_url.port), timeout=20)


def read_answer(link):
    got = http.client.HTTPResponse(link)
    got.begin()
    return got.status, got.getheader("connection"), got.read()


def chunk(data):
    return f"{len(data):x}\r\n".encode() + data + b"\r\n"


def begun(framing):
    return HEAD.format(framing=framing).encode() + (chunk(START) if "chunked" in framing else START)


@pytest.mark.parametrize("parser", PARSERS)
@pytest.mark.parametrize("chunked", [False, True], ids=["with a length", "chunked"])
def test_a_client_that_sends_everything_before_it_reads_still_gets_the_413(api, parser, chunked):
    size = 20 * MB
    framing = "Transfer-Encoding: chunked" if chunked else f"Content-Length: {len(START) + size}"
    with served(parser) as api_client, connected(api_client) as link:
        link.sendall(begun(framing))
        answered_after = None
        for i in range(size // MB):
            link.sendall(chunk(b"x" * MB) if chunked else b"x" * MB)
            if answered_after is None and select.select([link], [], [], 0.05)[0]:
                answered_after = i + 1
        if chunked:
            link.sendall(b"0\r\n\r\n")
        status, connection, body = read_answer(link)
        assert status == 413 and json.loads(body) == TOO_LARGE and connection == "close"
        assert answered_after is not None and answered_after <= (13 if chunked else 1)
        assert link.recv(1) == b""


@pytest.mark.parametrize("parser", PARSERS)
@pytest.mark.parametrize("chunked", [False, True], ids=["with a length", "chunked"])
def test_a_client_that_never_stops_sending_is_cut_off(api, parser, chunked):
    framing = "Transfer-Encoding: chunked" if chunked else f"Content-Length: {1000 * MB}"
    most = MAX_BODY_BYTES + BODY_DISCARD_BYTES
    taken = 0
    with served(parser) as api_client, connected(api_client) as link:
        link.sendall(begun(framing))
        with pytest.raises(OSError) as cut:
            while taken < 4 * most:
                link.sendall(chunk(b"x" * MB) if chunked else b"x" * MB)
                taken += MB
    assert not isinstance(cut.value, TimeoutError)
    assert BODY_DISCARD_BYTES <= taken <= most + 16 * MB


@pytest.mark.parametrize("parser", PARSERS)
def test_a_photo_under_the_limit_is_answered_as_before_and_the_connection_stays_open(api, parser):
    photo = upload()
    with served(parser) as api_client, connected(api_client) as link:
        for _ in range(2):
            link.sendall(HEAD.format(framing=f"Content-Length: {len(photo)}").encode() + photo)
            status, connection, body = read_answer(link)
            assert status == 200 and connection is None and len(json.loads(body)["top_k"]) == 3


def test_a_body_that_trickles_after_its_413_is_dropped_when_the_time_is_up():
    steps = [(7, part(b"x")) for _ in range(1000)]
    statuses, headers, body, took = on_the_clock(answer(appmod.app, steps, headers=DECLARED))
    assert statuses == [413] and json.loads(body) == TOO_LARGE and headers[b"connection"] == b"close"
    assert BODY_STALL_S <= took <= BODY_STALL_S + 2


def test_a_body_that_stops_after_its_413_is_dropped_when_the_time_is_up():
    statuses, _, body, took = on_the_clock(answer(appmod.app, [(0, part(b"x"))], headers=DECLARED))
    assert statuses == [413] and json.loads(body) == TOO_LARGE
    assert BODY_STALL_S <= took <= BODY_STALL_S + 2


@pytest.mark.parametrize("end", [GONE, part(b"x", more=False)], ids=["the client goes away", "the body ends"])
def test_the_wait_is_over_when_the_body_is(end):
    statuses, _, _, took = on_the_clock(answer(appmod.app, [(1, part(b"x")), (2, end)], headers=DECLARED))
    assert statuses == [413] and took == pytest.approx(3)


def test_a_last_part_that_goes_over_the_limit_is_refused_without_a_wait():
    async def reads(scope, receive, send):
        while (await receive())["more_body"]:
            pass

    steps = [(0, part(b"x" * 6)), (0, part(b"x" * 6, more=False))]
    statuses, _, _, took = on_the_clock(answer(BodySizeLimit(reads, limit=10), steps))
    assert statuses == [413] and took == pytest.approx(0)


def test_the_answer_is_out_before_the_rest_is_read():
    async def main():
        sent, order = asyncio.Queue(), []

        async def receive():
            order.append("read")
            return part(b"x" * MB, more=order.count("read") < 3)

        async def send(message):
            order.append((message["type"], message.get("more_body")))
            await sent.put(message)

        scope = {"type": "http", "headers": DECLARED}
        await BodySizeLimit(None)(scope, receive, send)
        return order

    assert on_the_clock(main()) == [("http.response.start", None), ("http.response.body", True), "read", "read", "read",
                                    ("http.response.body", False)]
