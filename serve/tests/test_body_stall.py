"""A request body that stops arriving is answered 408 and its connection closed (BodySizeLimit in serve/app.py, issue
#371). Someone on a bad connection may be sending a photo of something dangerous, so what counts is the time without a
new byte, never the time of the whole upload.

- Nothing for BODY_STALL_S is a 408, on /classify, /report, /map/save and /map/confirm, with a Content-Length and
  without one, before the first byte and in the middle.
- An upload that keeps moving is read to its end, however long it takes. A client that goes away is not a stall.
- The limit counts only while the body isn't complete, so neither a report that takes long to write nor a wait for the
  client to go away is a stall. Nor is a server that is busy itself while the bytes are already there.
- BODY_STALL_S is longer than every time limit in the app, read from its files, so an app that is open gives up first.

No test waits for real. ClockLoop is an event loop whose clock stands still while there is something to do, and then
jumps to the next timer. The last tests run a real uvicorn and a real socket on it."""
import asyncio
import json
import re
import selectors
import socket
from pathlib import Path

import anyio.to_thread
import pytest
import uvicorn
from starlette.responses import JSONResponse, StreamingResponse

import serve.app as appmod
from serve import mapwrite
from serve.app import BODY_STALL_S, BodySizeLimit
from serve.tests import api_harness, test_contracts

ROOT = Path(__file__).resolve().parents[2]
STALLED = {"error": "request_timeout", "detail": "no more of the request body arrived for 60 seconds"}
BOUNDARY = "snap311boundary"
MULTIPART = f"multipart/form-data; boundary={BOUNDARY}"


class Clock(selectors.DefaultSelector):
    """now moves only by what the loop would have waited for, when no socket has anything. While a worker thread is
    busy (working, counted below), it stands still and the loop waits for the thread."""
    now = 1000.0
    working = 0

    def select(self, timeout=None):
        found = super().select(0)
        if found or timeout == 0:
            return found
        if timeout is None or Clock.working:
            return super().select(10)
        self.now += timeout
        return found


class ClockLoop(asyncio.SelectorEventLoop):
    def __init__(self):
        self.clock = Clock()
        super().__init__(self.clock)

    def time(self):
        return self.clock.now


def on_the_clock(main):
    with asyncio.Runner(loop_factory=ClockLoop) as runner:
        return runner.run(main)


def part(body, more=True):
    return {"type": "http.request", "body": body, "more_body": more}


GONE = {"type": "http.disconnect"}
LONG = 10 * BODY_STALL_S
FOREVER = 100 * LONG


async def answer(app, steps, path="/classify", content_type=MULTIPART, headers=()):
    """app's answer to a request whose body comes in steps, (seconds after the one before, message) each, and then
    never goes on. As with uvicorn, the seconds of a step pass whether anybody is waiting for it or not. Returns the
    statuses it started with, its headers, its body and the seconds it took."""
    loop, arrived, sent = asyncio.get_running_loop(), asyncio.Queue(), []
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
             "headers": [(b"host", b"testserver"), (b"content-type", content_type.encode()), *headers],
             "client": ("127.0.0.1", 50000), "server": ("testserver", 80)}

    async def sender():
        for seconds, message in steps:
            await asyncio.sleep(seconds)
            arrived.put_nowait(message)

    async def send(message):
        sent.append(message)

    started, sending = loop.time(), asyncio.ensure_future(sender())
    try:
        await asyncio.wait_for(app(scope, arrived.get, send), FOREVER)
    finally:
        sending.cancel()
    took = loop.time() - started
    starts = [m for m in sent if m["type"] == "http.response.start"]
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return [m["status"] for m in starts], dict(starts[-1]["headers"]) if starts else {}, body, took


def upload(photo=None):
    """The multipart body of a /classify request."""
    head = (f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="image"; filename="p.jpg"\r\n'
            "Content-Type: image/jpeg\r\n\r\n").encode()
    return head + (photo or test_contracts.jpeg()) + f"\r\n--{BOUNDARY}--\r\n".encode()


@pytest.fixture(autouse=True)
def map_limits_start_empty(monkeypatch):
    monkeypatch.setattr(mapwrite, "take", lambda op, client: (None, 0))


@pytest.fixture(autouse=True)
def worker_threads_are_counted(monkeypatch):
    """The stub classifier runs on a worker thread, in real time."""
    run_sync = anyio.to_thread.run_sync

    async def counted(*args, **kwargs):
        Clock.working += 1
        try:
            return await run_sync(*args, **kwargs)
        finally:
            Clock.working -= 1

    monkeypatch.setattr(anyio.to_thread, "run_sync", counted)


ROUTES = [("/classify", MULTIPART), ("/report", "application/json"), ("/map/save", "application/json"),
          ("/map/confirm", "application/json")]
FRAMED = {"with a length": [(b"content-length", b"9000")], "chunked": [(b"transfer-encoding", b"chunked")]}


@pytest.mark.parametrize("framing", FRAMED)
@pytest.mark.parametrize("before", [[], [(0, part(upload()[:1]))], [(40, part(upload()[:40])), (50, part(upload()[40:540]))]],
                         ids=["no byte at all", "one byte", "two parts"])
@pytest.mark.parametrize("path, content_type", ROUTES)
def test_a_body_that_stops_arriving_is_a_408_that_closes_the_connection(path, content_type, before, framing):
    statuses, headers, body, took = on_the_clock(
        answer(appmod.app, before, path, content_type, FRAMED[framing]))
    assert statuses == [408] and json.loads(body) == STALLED
    assert headers[b"connection"] == b"close"
    assert BODY_STALL_S <= took - sum(seconds for seconds, _ in before) <= BODY_STALL_S + 2


def test_an_upload_that_keeps_moving_is_read_to_its_end_however_slow_it_is():
    whole = upload()
    size = len(whole) // 30 + 1
    pieces = [whole[i:i + size] for i in range(0, len(whole), size)]
    steps = [(BODY_STALL_S - 1, part(piece, more=i < len(pieces) - 1)) for i, piece in enumerate(pieces)]
    statuses, _, body, took = on_the_clock(answer(appmod.app, steps))
    assert statuses == [200] and len(json.loads(body)["top_k"]) == 3
    assert took > 25 * 60


def test_a_client_that_goes_away_is_not_a_stall():
    statuses, _, _, took = on_the_clock(answer(appmod.app, [(0, part(b"--")), (5, GONE)]))
    assert 408 not in statuses and took == pytest.approx(5)


async def read_all(receive):
    got = b""
    while True:
        message = await receive()
        got += message["body"]
        if not message["more_body"]:
            return got


def test_an_answer_that_takes_longer_than_the_limit_after_the_whole_body_is_no_stall():
    async def slow_report(scope, receive, send):
        got = await read_all(receive)
        await asyncio.sleep(LONG)
        await JSONResponse({"got": len(got)})(scope, receive, send)

    statuses, _, body, took = on_the_clock(answer(BodySizeLimit(slow_report), [(0, part(b"1234", more=False))]))
    assert statuses == [200] and json.loads(body) == {"got": 4} and took == pytest.approx(LONG)


def test_a_wait_for_the_client_to_go_away_after_the_whole_body_is_no_stall():
    async def watches_the_client(scope, receive, send):
        await read_all(receive)
        gone = asyncio.ensure_future(receive())
        await asyncio.wait({gone}, timeout=LONG)
        still_here = not gone.done()
        await asyncio.wait({gone})
        await JSONResponse({"still_here": still_here, "then": gone.result()["type"]})(scope, receive, send)

    steps = [(0, part(b"12")), (1, part(b"34", more=False)), (2 * LONG, GONE)]
    statuses, _, body, _ = on_the_clock(answer(BodySizeLimit(watches_the_client), steps))
    assert statuses == [200] and json.loads(body) == {"still_here": True, "then": "http.disconnect"}


def test_an_answer_the_framework_streams_for_longer_than_the_limit_is_not_cut():
    """starlette's StreamingResponse calls receive() while it sends, to see the client go away."""
    async def slowly():
        for word in (b"a", b"b", b"c"):
            await asyncio.sleep(LONG)
            yield word

    async def streams(scope, receive, send):
        await read_all(receive)
        await StreamingResponse(slowly())({**scope, "asgi": {"spec_version": "2.0"}}, receive, send)

    statuses, _, body, took = on_the_clock(answer(BodySizeLimit(streams), [(0, part(b"1", more=False))]))
    assert statuses == [200] and body == b"abc" and took == pytest.approx(3 * LONG)


def test_a_server_that_is_busy_between_two_reads_does_not_blame_the_sender():
    async def busy(scope, receive, send):
        got = 0
        while True:
            message = await receive()
            got += len(message["body"])
            await asyncio.sleep(LONG)
            if not message["more_body"]:
                break
        await JSONResponse({"got": got})(scope, receive, send)

    steps = [(0, part(b"12")), (0, part(b"34")), (0, part(b"56", more=False))]
    statuses, _, body, _ = on_the_clock(answer(BodySizeLimit(busy), steps))
    assert statuses == [200] and json.loads(body) == {"got": 6}


@pytest.mark.parametrize("bytes_first", [True, False], ids=["the bytes are seen first", "the timer is seen first"])
def test_a_server_whose_event_loop_was_stuck_looks_for_the_bytes_before_it_gives_up(bytes_first):
    """The loop stands still past the limit and the bytes arrive meanwhile. Which of the two a loop then handles first
    depends on the loop: asyncio's sockets come before its timers, and a timer can come first on another."""
    async def main():
        loop, arrived = asyncio.get_running_loop(), asyncio.Queue()

        async def receive():
            return await arrived.get()

        def comes():
            arrived.put_nowait(part(b"1234", more=False))

        def stuck():
            loop.clock.now += LONG
            if bytes_first:
                loop.call_soon(comes)
            else:
                loop.call_later(0.001, comes)

        async def reads(scope, receive, send):
            await JSONResponse({"got": len(await read_all(receive))})(scope, receive, send)

        sent = []

        async def send(message):
            sent.append(message)

        loop.call_later(1, stuck)
        await BodySizeLimit(reads)({"type": "http", "headers": []}, receive, send)
        return [m.get("status") for m in sent][:1]

    assert on_the_clock(main()) == [200]


def test_a_stall_after_the_answer_has_begun_starts_no_second_answer():
    async def answers_then_reads(scope, receive, send):
        await JSONResponse({"early": True}, status_code=202)(scope, receive, send)
        await read_all(receive)

    statuses, _, body, _ = on_the_clock(answer(BodySizeLimit(answers_then_reads), [(0, part(b"1"))]))
    assert statuses == [202] and json.loads(body) == {"early": True}


def test_another_error_after_a_stall_is_not_swallowed():
    async def fails_for_another_reason(scope, receive, send):
        try:
            await read_all(receive)
        except Exception:
            raise RuntimeError("unrelated") from None

    with pytest.raises(RuntimeError, match="unrelated"):
        on_the_clock(answer(BodySizeLimit(fails_for_another_reason), []))


def test_an_error_of_receive_itself_is_passed_on_and_no_task_is_left():
    async def main():
        async def receive():
            raise OSError("the socket broke")

        async def reads(scope, receive, send):
            await read_all(receive)

        with pytest.raises(OSError, match="the socket broke"):
            await BodySizeLimit(reads)({"type": "http", "headers": []}, receive, None)
        await asyncio.sleep(0)
        return len(asyncio.all_tasks())

    assert on_the_clock(main()) == 1


def test_a_stalled_read_leaves_no_task_behind():
    async def main():
        await answer(appmod.app, [(0, part(b"--"))])
        await asyncio.sleep(0)
        return len(asyncio.all_tasks())

    assert on_the_clock(main()) == 1


def app_time_limits():
    """Every time limit of a request in the app, in seconds, by name, from the files that hold them."""
    found = {}
    for name in ("mobile/src/api/http.ts", "mobile/src/mapWrite.ts"):
        text = (ROOT / name).read_text(encoding="utf-8")
        found.update({k: int(ms.replace("_", "")) / 1000
                      for k, ms in re.findall(r"^(?:export )?const (\w+_TIMEOUT_MS) = ([\d_]+);$", text, re.M)})
    return found


def test_the_server_waits_longer_than_the_app_waits_for_anything():
    limits = app_time_limits()
    assert {"CLASSIFY_TIMEOUT_MS", "REPORT_TIMEOUT_MS", "MAP_WRITE_TIMEOUT_MS"} <= set(limits)
    assert limits["CLASSIFY_TIMEOUT_MS"] == 10 and limits["REPORT_TIMEOUT_MS"] == 45
    assert BODY_STALL_S >= max(limits.values()) + 10


@pytest.fixture
def api_on_loopback(monkeypatch):
    api_harness.in_process(monkeypatch)


async def over_a_socket(http, sent):
    """What a real uvicorn on this loop's clock answers a connection that sends sent and then nothing, until the
    server closes it, and the seconds from the last byte sent to the close."""
    api_harness.assert_in_process_loopback()
    loop, sock = asyncio.get_running_loop(), socket.create_server(("127.0.0.1", 0))
    server = uvicorn.Server(uvicorn.Config(appmod.app, loop="asyncio", http=http, lifespan="off", log_config=None))
    serving = asyncio.ensure_future(server.serve(sockets=[sock]))
    try:
        while not server.started:
            await asyncio.sleep(0.01)
        reader, writer = await asyncio.open_connection(*sock.getsockname())
        try:
            writer.write(sent)
            await writer.drain()
            started = loop.time()
            got = await asyncio.wait_for(reader.read(), LONG)
            took = loop.time() - started
        finally:
            writer.close()
    finally:
        server.should_exit = True
        await serving
    return got, took


HEAD = "POST {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: {kind}\r\n{framing}\r\n\r\n"


@pytest.mark.parametrize("http", ["h11", "httptools"])
@pytest.mark.parametrize("framing, first", [("Content-Length: 9000", b"-"), ("Transfer-Encoding: chunked", b"1\r\n-\r\n"),
                                            ("Content-Length: 9000\r\nExpect: 100-continue", b"")],
                         ids=["with a length", "chunked", "asks before it sends"])
@pytest.mark.parametrize("path, kind", ROUTES[:3])
def test_a_real_server_answers_408_over_the_socket_and_closes_it(api_on_loopback, http, path, kind, framing, first):
    head = HEAD.format(path=path, kind=kind, framing=framing).encode()
    got, took = on_the_clock(over_a_socket(http, head + first))
    got = got.removeprefix(b"HTTP/1.1 100 Continue\r\n\r\n")
    status, _, rest = got.partition(b"\r\n")
    headers, _, body = rest.partition(b"\r\n\r\n")
    assert status == b"HTTP/1.1 408 Request Timeout" and json.loads(body) == STALLED
    assert b"connection: close" in headers.lower().split(b"\r\n")
    assert BODY_STALL_S <= took <= BODY_STALL_S + 3


def test_a_stall_inside_an_exception_group_is_recognised():
    assert appmod._from_body_limit(ExceptionGroup("read", [ValueError("other"), appmod._BodyStalled()]))
