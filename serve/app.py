"""Snap311 API (contracts/README.md). Run: CLASSIFIER=model uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers

POST /classify      multipart `image` (+ optional `lat`, `lng`)  -> classify.response.schema.json
GET  /context       ?label=&lat=&lng=                            -> context.response.schema.json  (serve/context.py)
GET  /jurisdiction  ?lat=&lng=                                   -> the jurisdiction plus boundaries_version, or 503
POST /report        report.request.schema.json                   -> report.response.schema.json   (serve/claude_report.py)
GET  /health                                                     -> health.response.schema.json

serve/claude_report.py is imported at startup, so a broken TLD list stops the API there (_startup).
Never files anything to SF 311.
"""
import asyncio
import ipaddress
import json
import logging
import math
import os
import threading
import time
from collections import OrderedDict, defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from datetime import datetime, timezone

from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from serve import logfilter, mapwrite, overrides, packs, warmup
from serve.classifier import (LABELS, MAX_ASPECT_RATIO, MAX_IMAGE_PIXELS, BadImage, StubClassifier, TooElongated,
                              TooManyPixels, make_classifier)
from serve.geo import resolver
from serve.hostcheck import HostCheck, allowed_names

log = logging.getLogger("snap311")
ENV_PATH = Path(os.environ.get("SNAP311_ENV", Path(__file__).resolve().parent.parent / ".env"))
REPORT_DAY_S = 86400
REPORT_LIMIT_DEFAULTS = (("REPORT_LIMIT_PER_IP", 5, 600), ("REPORT_LIMIT_GLOBAL", 30, 3600),
                         ("REPORT_LIMIT_DAILY", 100, REPORT_DAY_S))
REPORT_LIMIT_PER_IP_HOURLY = "REPORT_LIMIT_PER_IP_HOURLY"
REPORT_LIMIT_PER_IP_DAILY = "REPORT_LIMIT_PER_IP_DAILY"
REPORT_PER_IP_SHARE_OF_HOUR = 3
REPORT_PER_IP_SHARE_OF_DAY = 3
REPORT_PER_IP_KEEP_S = REPORT_DAY_S
REPORT_FAILURE_REASONS = {
    "ReportRefused": "Claude declined to write it",
    "ReportApiError": "the Claude API call failed",
    "ReportUnavailable": "the report writer is not enabled for this city",
    "ReportDepartmentMismatch": "next_steps named another department",
    "ReportContactMismatch": "the text carried something URL-like or phone-like",
    "ReportFilterFailed": "the contact filter failed",
    "ReportEffortRefused": "REPORT_EFFORT is not a known effort",
    "ReportMaxTokens": "Claude stopped at max_tokens",
    "ReportSchemaNotEnforced": "Claude stopped with schema_enforcement_failed",
    "ReportStopReason": "Claude stopped for a reason other than end_turn",
    "ReportUnreadable": "Claude's answer was not a report",
    "ReportTwoFlags": "Claude's answer had two emergency flags, so a real warning may be lost",
}
REPORT_FAILURE_DEFAULT = "the report writer failed"
REPORT_FAILURE_UNPRINTABLE = logfilter.UNPRINTABLE
REPORT_FAILURE_CHAIN_MAX = logfilter.CHAIN_MAX
REPORT_NOT_YET = {"error": "report_unavailable", "detail": "the report writer is not yet available for this city"}
SF_PACK = "sf"
V1_SF_BOUNDS = (37.708, 37.84, -122.53, -122.34)
V1_SF_MARIN_HEADLANDS = (37.812, -122.44)
REPORT_IMAGE_B64_MAX = 7_000_000
REPORT_FIELDS_MAX = 8_000
MAX_BODY_BYTES = 11 * 1024 * 1024
BODY_STALL_S = 60.0
BODY_LAST_LOOK_S = 1.0
BODY_DISCARD_BYTES = 4 * MAX_BODY_BYTES
CLIENTS_MAX = 4096
IP_TEXT_MAX = 45
IDLE_SWEEP_EVERY_S = 10.0
CONTRACTS = Path(__file__).resolve().parent.parent / "contracts"


class _Counters(OrderedDict):
    """A deque of hit times per key, least recently used first."""

    def __missing__(self, key):
        self[key] = hits = deque()
        return hits


_report_hits = _Counters()
_report_lock = threading.Lock()
_report_swept_at = float("-inf")
_clock = time.monotonic


def load_env():
    """KEY=VALUE lines from the gitignored .env into os.environ (never overrides, never logs values)."""
    if not ENV_PATH.exists():
        return
    for line in ENV_PATH.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = (part.strip() for part in line.split("=", 1))
        value = value.strip('"').strip("'")
        if key and value and key not in os.environ:
            os.environ[key] = value


def _client_ip(request):
    """cf-connecting-ip only when TRUST_CF_CONNECTING_IP=1 (behind Cloudflare, which sets it); any client
    can send the header, so otherwise the socket peer. The header counts only when, stripped, it is at most
    IP_TEXT_MAX characters and an IP address the ipaddress module accepts; garbage, an empty value or a comma list
    falls back to the socket peer, which the caller keys as it keys any peer (_client_key)."""
    if os.environ.get("TRUST_CF_CONNECTING_IP") == "1":
        value = (request.headers.get("cf-connecting-ip") or "").strip()
        if value and len(value) <= IP_TEXT_MAX:
            try:
                return str(ipaddress.ip_address(value))
            except ValueError:
                pass
    return request.client.host if request.client else "?"


def _report_ready():
    """True when the report writer is configured: ANTHROPIC_API_KEY is set, ANTHROPIC_BASE_URL is unset or one
    serve/overrides.py allows, and the writer takes its REPORT_EFFORT. /health reports it as report_ready, and
    /report answers 503 without it, before the report budget. A refused effort is warned about once, without its
    value."""
    if not os.environ.get("ANTHROPIC_API_KEY") or overrides.anthropic_base_url() is None:
        return False
    from serve.claude_report import effort_ok

    if effort_ok():
        return True
    _warn_once("report effort", "the report writer is off: %s", REPORT_FAILURE_REASONS["ReportEffortRefused"])
    return False


def _report_limits():
    """(limit, window seconds) per IP, overall per hour and overall per day, read at request time so .env applies."""
    out = []
    for name, default, window in REPORT_LIMIT_DEFAULTS:
        try:
            out.append((int(os.environ.get(name) or default), window))
        except ValueError:
            out.append((default, window))
    return tuple(out)


def _report_per_ip_hourly(global_hourly):
    """The most reports one client may have in an hour: REPORT_LIMIT_PER_IP_HOURLY when it is a whole number from 1
    to RATE_LIMIT_MAX, else a third of the global hourly cap, rounded down and at least 1, so no one client can use
    up the hour's budget for everyone. An invalid value is the default, with a warning logged once, as for the
    RATE_LIMIT_* variables."""
    return _env_limit(REPORT_LIMIT_PER_IP_HOURLY, max(1, global_hourly // REPORT_PER_IP_SHARE_OF_HOUR))


def _report_per_ip_daily(global_daily):
    """The most reports one client may have in a day: REPORT_LIMIT_PER_IP_DAILY when it is a whole number from 1 to
    RATE_LIMIT_MAX, else a third of the global daily cap, rounded down and at least 1 (33 of the default 100), so no
    one client can use up the day's budget for everyone. An invalid value is the default, with a warning logged once,
    as for the RATE_LIMIT_* variables."""
    return _env_limit(REPORT_LIMIT_PER_IP_DAILY, max(1, global_daily // REPORT_PER_IP_SHARE_OF_DAY))


def _hits_since(hits, since, enough):
    """How many of hits (oldest first) are at or after since, counted from the newest and stopping at enough."""
    count = 0
    for hit in reversed(hits):
        if hit < since or count >= enough:
            break
        count += 1
    return count


def _until_free(hits, limit, window, now):
    """Seconds until fewer than limit of hits (oldest first) are within window, which is when hits[-limit] leaves it.
    A limit below 1 never frees, so a whole window."""
    if limit < 1:
        return float(window)
    return hits[-limit] + window - now


def _how_long(seconds):
    """A whole number of seconds in words, rounded up to the unit: "1 second", "90 seconds", "11 minutes", "24 hours"."""
    if seconds < 120:
        return f"{seconds} second{'' if seconds == 1 else 's'}"
    if seconds < 7200:
        return f"{math.ceil(seconds / 60)} minutes"
    return f"{math.ceil(seconds / 3600)} hours"


def _trim_report_hits():
    """Drops the least recently used per-IP counters until at most CLIENTS_MAX are left. Only "ip:" keys are ever
    dropped: the hourly and daily caps stay, wherever they sit in the order."""
    while len(_report_hits) > CLIENTS_MAX + 2:
        oldest = next(iter(_report_hits))
        if oldest.startswith("ip:"):
            del _report_hits[oldest]
        else:
            _report_hits.move_to_end(oldest)


def _report_retry_after(request):
    """0 after counting the report, or, when a cap refuses it, the seconds until every cap that refused it has room
    again: the longest wait, rounded up to the next whole second, since a report leaves a window only once it is more
    than the window old.

    /report spends the host's Anthropic credit, so it is capped per IP per 10 minutes, per IP per hour
    (_report_per_ip_hourly), per IP per day (_report_per_ip_daily), overall per hour and overall per day. Every
    window rolls: a report counts against it until it is more than the window old, as the overall daily cap has
    always counted. Each IP's counter holds its last day of reports (REPORT_PER_IP_KEEP_S) and serves its three
    limits. The per-IP counters are kept least recently used first: past CLIENTS_MAX the oldest is dropped, and at
    most once every IDLE_SWEEP_EVERY_S the ones idle for a day at the old end are, so no request scans them all. A
    dropped IP starts again from zero; the hourly and daily caps are never dropped. The IP is keyed as the other
    limits key it (_client_key), so an IPv6 client counts once for its whole /64. Every window is a duration, timed
    on the monotonic clock (_clock), so setting the wall clock forward or back neither resets nor stretches one."""
    global _report_swept_at
    ip_key = f"ip:{_client_key(_client_ip(request))}"
    keys = (ip_key, "hour", "day")
    (per_ip, per_ip_window), hour, day = _report_limits()
    per_ip_hourly = _report_per_ip_hourly(hour[0])
    per_ip_daily = _report_per_ip_daily(day[0])
    with _report_lock:
        now = _clock()
        if now - _report_swept_at >= IDLE_SWEEP_EVERY_S:
            _report_swept_at = now
            while _report_hits:
                key, hits = next(iter(_report_hits.items()))
                if not key.startswith("ip:") or (hits and now - hits[-1] <= REPORT_PER_IP_KEEP_S):
                    break
                del _report_hits[key]
        for key in keys:
            _report_hits[key] = _report_hits.pop(key, None) or deque()
        _trim_report_hits()
        waits = []
        for key, (limit, window) in zip(keys, ((per_ip_daily, day[1]), hour, day)):
            hits = _report_hits[key]
            while hits and now - hits[0] > window:
                hits.popleft()
            if len(hits) >= limit:
                waits.append(_until_free(hits, limit, window, now))
        ip_hits = _report_hits[ip_key]
        for limit, window in ((per_ip, per_ip_window), (per_ip_hourly, hour[1])):
            if _hits_since(ip_hits, now - window, limit) >= limit:
                waits.append(_until_free(ip_hits, limit, window, now))
        if waits:
            return math.floor(max(waits)) + 1
        for key in keys:
            _report_hits[key].append(now)
    return 0


def _rate_limited(request):
    """True when a cap refuses the report (_report_retry_after), False after counting it."""
    return _report_retry_after(request) > 0


_report_validator = None


def _report_request_problem(body):
    """(status, detail) when a /report body is outside contracts/report.request.schema.json or the size caps, else None."""
    global _report_validator
    image = body.get("image_b64")
    if isinstance(image, str) and len(image) > REPORT_IMAGE_B64_MAX:
        return 413, "image is larger than 5 MB"
    try:
        fields = len(json.dumps({k: v for k, v in body.items() if k != "image_b64"}))
    except (TypeError, ValueError, RecursionError):
        return 400, "request fields are not plain JSON"
    if fields > REPORT_FIELDS_MAX:
        return 413, "request fields are too long"
    if _report_validator is None:
        from jsonschema import Draft202012Validator
        from referencing import Registry, Resource

        schemas = {p.name: json.loads(p.read_text()) for p in CONTRACTS.glob("*.schema.json")}
        registry = Registry().with_resources((n, Resource.from_contents(s)) for n, s in schemas.items())
        _report_validator = Draft202012Validator(schemas["report.request.schema.json"], registry=registry)
    error = next(_report_validator.iter_errors(body), None)
    if error is not None:
        where = "/".join(str(x) for x in error.absolute_path) or "body"
        return 400, f"{where} does not match contracts/report.request.schema.json ({error.validator})"
    if body.get("chosen_label") not in (None, *LABELS):
        return 400, "chosen_label is not a category in contracts/categories.json"
    loc = body.get("location") or {}
    for name, bound in (("lat", 90), ("lng", 180)):
        value = loc.get(name)
        if value is None:
            continue
        try:
            on_map = math.isfinite(float(value)) and abs(value) <= bound
        except (OverflowError, TypeError, ValueError):
            on_map = False
        if not on_map:
            return 400, f"location.{name} is not a point on the map"
    if body.get("location") is not None and (loc.get("lat") is None or loc.get("lng") is None):
        return 400, "location needs both lat and lng, or neither"
    return None


load_env()
logfilter.attach()
warmup.attach()
app = FastAPI(title="Snap311 API", openapi_url="/openapi.json" if os.environ.get("API_DOCS") == "1" else None)


class _BodyTooLarge(Exception):
    pass


class _BodyStalled(Exception):
    pass


_BODY_ERRORS = (_BodyTooLarge, _BodyStalled)
_BODY_TOO_LARGE = (413, {"error": "too_large", "detail": "request body is larger than 11 MB"})
_BODY_STALLED = (408, {"error": "request_timeout",
                       "detail": f"no more of the request body arrived for {BODY_STALL_S:g} seconds"})


_raised_from = logfilter.raised_from


def _from_body_limit(error):
    seen = set()
    while error is not None and id(error) not in seen:
        seen.add(id(error))
        if isinstance(error, _BODY_ERRORS):
            return True
        if isinstance(error, BaseExceptionGroup) and error.subgroup(_BODY_ERRORS) is not None:
            return True
        error = _raised_from(error)
    return False


async def _unless_stalled(receive, seconds):
    """The next message of receive(), or _BodyStalled when none has come for seconds. The wait begins when the app asks
    for more, so time the server itself spends between two reads never counts, and a message that is already there
    comes back at once. When the time is up it looks once more, for BODY_LAST_LOOK_S: if the event loop was stuck
    meanwhile, bytes may have arrived that it hasn't read yet."""
    message = asyncio.ensure_future(receive())
    try:
        for wait in (seconds, BODY_LAST_LOOK_S):
            await asyncio.wait({message}, timeout=wait)
            if message.done():
                return message.result()
    finally:
        message.cancel()
    raise _BodyStalled()


class BodySizeLimit:
    """Answers 413 to a body over MAX_BODY_BYTES, by its Content-Length or, for a chunked upload, as it streams, and 408
    to a body of which nothing more has arrived for BODY_STALL_S. Either answer closes the connection.

    The 413 goes out at once, but the connection closes only when the rest of the body has been read and thrown away
    (_discard). A client that sends everything before it reads, as Apple's URLSession does, would otherwise find the
    connection gone and never see the answer (#326).

    The stall limit is about people on bad connections, who may be sending a photo of something dangerous. It is the
    time without any new byte, so an upload that keeps moving is never cut, however long it takes. It is longer than
    every time limit in the app (45 s for a report is the longest, mobile/src/api/http.ts), so an app that is open has
    given up by itself before the server does; one in the background can still meet the 408. And it counts only until
    the body is complete: a report that takes long to write, or a wait for the client to go away, goes through the same
    receive() and is no stall."""

    def __init__(self, app, limit=MAX_BODY_BYTES, stall=BODY_STALL_S):
        self.app = app
        self.limit = limit
        self.stall = stall

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        declared = dict(scope.get("headers") or []).get(b"content-length", b"")
        if declared.isdigit() and (len(declared) > 20 or int(declared) > self.limit):
            return await self._refuse(receive, send, _BODY_TOO_LARGE, rest=True)
        received = 0
        complete = False
        refusal = None
        started = False

        async def checked_receive():
            nonlocal received, complete, refusal
            if complete:
                return await receive()
            try:
                message = await _unless_stalled(receive, self.stall)
            except _BodyStalled:
                refusal = _BODY_STALLED
                raise
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                complete = not message.get("more_body", False)
                if received > self.limit:
                    refusal = _BODY_TOO_LARGE
                    raise _BodyTooLarge()
            return message

        async def guarded_send(message):
            nonlocal started
            if refusal and not started:
                return
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, checked_receive, guarded_send)
        except Exception as error:
            if not (refusal and _from_body_limit(error)):
                raise
        if refusal and not started:
            await self._refuse(receive, send, refusal, rest=refusal is _BODY_TOO_LARGE and not complete)

    async def _refuse(self, receive, send, refusal, rest):
        status, content = refusal
        answer = JSONResponse(status_code=status, content=content, headers={"connection": "close"})
        await send({"type": "http.response.start", "status": status, "headers": answer.raw_headers})
        await send({"type": "http.response.body", "body": answer.body, "more_body": rest})
        if rest:
            await self._discard(receive)
            await send({"type": "http.response.body", "body": b"", "more_body": False})

    async def _discard(self, receive):
        """Reads what is left of the body and keeps none of it, for at most the stall limit in all and at most
        BODY_DISCARD_BYTES, so a client that never stops sending is still cut off."""
        clock = asyncio.get_running_loop().time
        end, left = clock() + self.stall, BODY_DISCARD_BYTES
        try:
            while left > 0 and clock() < end:
                message = await _unless_stalled(receive, end - clock())
                if not message.get("more_body", False):
                    return
                left -= len(message.get("body", b""))
        except _BodyStalled:
            return


app.add_middleware(BodySizeLimit)

RATE_LIMIT_DEFAULTS = {"/classify": ("RATE_LIMIT_CLASSIFY", 30), "/context": ("RATE_LIMIT_CONTEXT", 30),
                       "/jurisdiction": ("RATE_LIMIT_JURISDICTION", 60), "/report": ("RATE_LIMIT_REPORT", 10)}
RATE_LIMITED = {"error": "rate_limited", "detail": "too many requests, try again shortly"}
RATE_LIMIT_MAX = 1_000_000
_rate_buckets = defaultdict(OrderedDict)
_rate_env_warned = set()
_rate_lock = threading.Lock()
_rate_swept_at = float("-inf")


def _per_minute(path):
    """The per-client limit a minute for path, from its RATE_LIMIT_* variable at request time (_env_limit)."""
    name, default = RATE_LIMIT_DEFAULTS[path]
    return _env_limit(name, default)


def _env_limit(name, default):
    """The environment variable name as a limit, read at request time. A missing value is the default, and so is one
    that is not a whole number from 1 to RATE_LIMIT_MAX, with a warning logged once for it."""
    raw = os.environ.get(name) or ""
    try:
        value = int(raw)
    except ValueError:
        value = 0
    if 0 < value <= RATE_LIMIT_MAX:
        return value
    if raw and (name, raw) not in _rate_env_warned:
        _rate_env_warned.add((name, raw))
        log.warning("%s=%.24r is not a whole number from 1 to %d; using %d", name, raw, RATE_LIMIT_MAX, default)
    return default


def _client_key(host):
    """The bucket key for a socket peer address: an IPv4 address as itself, an IPv4-mapped IPv6 address as its IPv4,
    and any other IPv6 address as its /64, so a client can't get a fresh bucket by rotating through its /64 or by
    spelling its address another way. A peer that isn't an IP address is keyed on the string as given."""
    try:
        ip = ipaddress.ip_address(host.split("%", 1)[0])
    except (AttributeError, ValueError):
        return str(host)
    if ip.version == 6:
        if ip.ipv4_mapped:
            return str(ip.ipv4_mapped)
        return str(ipaddress.IPv6Network((ip, 64), strict=False))
    return str(ip)


def _route_path(scope):
    """The path the router matches: scope's path without root_path when the server put it in front, as uvicorn's
    --root-path does, so a server behind a path prefix is still limited."""
    path, root = scope.get("path") or "", scope.get("root_path") or ""
    if root and path.startswith(root) and path[len(root):len(root) + 1] == "/":
        return path[len(root):]
    return path


def _rate_wait(path, host):
    """0 after taking a token from host's bucket for path, else the seconds until one is back. A bucket holds the
    per-minute limit and refills at that rate, so a client can spend a minute's budget at once and then one call
    every 60/limit seconds. Each path has a store of its own, so a flood of addresses on one never drops a bucket of
    another. A store is kept least recently used first, which is also oldest last use first: past CLIENTS_MAX its oldest
    is dropped, and at most once every IDLE_SWEEP_EVERY_S the ones idle for a minute (full again) are dropped from the
    old end of each store, so a request never scans them all. A dropped client gets a fresh bucket."""
    global _rate_swept_at
    per_minute = _per_minute(path)
    rate = per_minute / 60.0
    with _rate_lock:
        now = _clock()
        if now - _rate_swept_at >= IDLE_SWEEP_EVERY_S:
            _rate_swept_at = now
            for store in _rate_buckets.values():
                while store and now - next(iter(store.values()))[1] >= 60:
                    store.popitem(last=False)
        buckets = _rate_buckets[path]
        tokens, last = buckets.pop(host, (float(per_minute), now))
        tokens = min(float(per_minute), tokens + (now - last) * rate)
        wait = (1 - tokens) / rate if tokens < 1 else 0.0
        buckets[host] = (tokens if wait else tokens - 1, now)
        while len(buckets) > CLIENTS_MAX:
            buckets.popitem(last=False)
        return wait


class ClientRateLimit:
    """Answers 429 when a client has used up its budget for /classify, /context, /jurisdiction or /report, before the
    request body is read or the endpoint runs. The client is request.client.host, the address uvicorn reports for the
    socket peer, keyed by _client_key (an IPv6 peer on its /64). /report's client is _client_ip, as its report budget
    counts it, so behind Cloudflare with uvicorn's proxy headers off one client can't empty the bucket for everyone;
    the other endpoints read no request header. Each endpoint has its own token bucket per client. /report's bucket is
    separate from its report budget (_report_retry_after), which still counts only the valid reports that go on to
    Claude."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = _route_path(scope)
        if scope["type"] == "http" and path in RATE_LIMIT_DEFAULTS and scope.get("method") != "OPTIONS":
            request = Request(scope)
            peer = request.client.host if request.client else "?"
            wait = _rate_wait(path, _client_key(_client_ip(request)) if path == "/report" else _client_key(peer))
            if wait:
                response = JSONResponse(status_code=429, content=RATE_LIMITED,
                                        headers={"retry-after": str(max(1, math.ceil(wait)))})
                return await response(scope, receive, send)
        return await self.app(scope, receive, send)


app.add_middleware(ClientRateLimit)


def _map_area(lat, lng):
    """The area name for a map save at the rounded point, or None. Only for a city mapwrite.area_cities() turns on, and
    only by the resolver's own answer for the point: never the body's jurisdiction, and with no boundary file no name,
    never the v1 San Francisco box. The name is one clean_area_name accepts, as it cleans it."""
    cities = mapwrite.area_cities()
    if not cities or not resolver.available():
        return None
    place = resolver.resolve(lat, lng)
    if not isinstance(place, resolver.Jurisdiction) or place.id not in cities:
        return None
    from serve.area_name import area_name, clean_area_name

    return clean_area_name(area_name(lat, lng, place.id))


def _map_reportable(lat, lng):
    """Whether POST /map/save takes a save at the rounded point: only where /report would write a report
    (_report_decision, #354). /report is asked about the exact point, and rounding can carry that point across a city's
    line, so the save is taken when the answer is yes for any of mapwrite.unrounded(lat, lng). A missing boundary file
    or a failed lookup leaves the v1 San Francisco box, as for /report."""
    return any(_report_writer_on(*point) for point in mapwrite.unrounded(lat, lng))


app.include_router(mapwrite.make_router(lambda request: _client_key(_client_ip(request)), load_env, _map_area,
                                        _map_reportable))


@app.exception_handler(RequestValidationError)
async def _short_validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=400, content={"error": "bad_request", "detail": "request does not match the API contract"})


app.add_middleware(HostCheck, names=allowed_names(os.environ.get("API_HOSTS")))

MAX_IMAGE_BYTES = 10 * 1024 * 1024
CONTEXT_TIMEOUT_S = 6.0  # /context must never stall the app, whatever the city API does
CITY_SLOTS = {"sf": 6, "la": 4}
DEFAULT_CITY_SLOTS = 2
classifier = make_classifier()


class _CityLane:
    """One city's live data calls, on the city's own threads, so a slow or flooded city never holds up another. At
    most `slots` calls run at once. A call that finds every slot taken is not queued: submit returns None and the
    caller answers with the city's offline body at once. A slot frees when its call ends or is cancelled."""

    def __init__(self, pack_id, slots):
        self.pack_id = pack_id
        self._slots = threading.BoundedSemaphore(slots)
        self._pool = ThreadPoolExecutor(max_workers=slots, thread_name_prefix=f"context-{pack_id}")

    def submit(self, fn, *args):
        if not self._slots.acquire(blocking=False):
            return None
        try:
            future = self._pool.submit(fn, *args)
        except BaseException:
            self._slots.release()
            raise
        future.add_done_callback(self._release)
        return future

    def _release(self, _future):
        self._slots.release()


_lanes = {pack_id: _CityLane(pack_id, slots) for pack_id, slots in CITY_SLOTS.items()}
_lanes_lock = threading.Lock()


def _lane(pack_id):
    """The lane of a network adapter; one registered without an entry in CITY_SLOTS gets DEFAULT_CITY_SLOTS."""
    with _lanes_lock:
        if pack_id not in _lanes:
            _lanes[pack_id] = _CityLane(pack_id, DEFAULT_CITY_SLOTS)
        return _lanes[pack_id]


STUB_LINE = "CLASSIFIER=stub: /classify answers are made up. For the real model set CLASSIFIER=model (serve/README.md)."
NO_BOUNDARIES_LINE = ("no boundary file: /jurisdiction is 503, and /context and /report count only points inside the app's "
                      "v1 San Francisco box as San Francisco (scripts/fetch_boundaries.sh)")
WARM_STOP_S = 3.0
_warm_up = None
_fallback_warned = set()
_fallback_lock = threading.Lock()


def _warn_once(key, message, *args):
    """Logs a warning the first time key is seen in this process, and never again. It carries no point."""
    with _fallback_lock:
        if key in _fallback_warned:
            return
        _fallback_warned.add(key)
    log.warning(message, *args)


def _warm_city_cache():
    """Loads the boundary file, then warms each city adapter. Without the file only sf answers, as in v1, and the one
    NO_BOUNDARIES_LINE warning is logged here (or at the first /report, without a startup). A failed warm-up is logged
    by logfilter.error_classes only: its classes and any HTTP status. Once warmup.stop is set no further city is asked.
    An adapter that isn't warmed still clears its cache folder, if it has a tidy(). A thread that an adapter's warm()
    returns is waited for, so when this one is over, the whole warm-up is."""
    stop = warmup.stop
    if not resolver.available():
        _warn_once("no boundaries", NO_BOUNDARIES_LINE)
    try:
        from serve.cities import ADAPTERS
    except Exception as e:
        log.warning("city cache warm-up skipped: %s", logfilter.error_classes(e))
        return
    started = []
    for pack_id, adapter in ADAPTERS.items():
        if stop.is_set():
            break
        try:
            if pack_id != "sf" and resolver.loaded_version() is None:
                getattr(adapter, "tidy", lambda: None)()
                continue
            started.append(adapter.warm())
            log.info("%s city cache warmed", pack_id)
        except Exception as e:
            log.warning("%s city cache warm-up skipped: %s", pack_id, logfilter.error_classes(e))
    for thread in started:
        if thread is not None:
            thread.join()


@app.on_event("startup")
def _startup():
    """Imports serve.claude_report, which checks the committed TLD list, so a broken list stops the API
    here and not at its first /report. Then says so if the classifier is the stub (issue #315), and which cities' map
    saves get an area name, and warms the city cache on a thread of its own, which _shutdown ends."""
    global _warm_up
    import serve.claude_report
    if isinstance(classifier, StubClassifier):
        log.warning(STUB_LINE)
    log.warning("%s", mapwrite.area_cities_line())
    warmup.stop = threading.Event()
    _warm_up = threading.Thread(target=warmup.part(_warm_city_cache), name="city-warm-up", daemon=True)
    _warm_up.start()


@app.on_event("shutdown")
def _shutdown():
    """Ends the warm-up, so that it isn't still running and logging while Python shuts down. That is the likely cause of
    issue #369, not a proven one. The stop never waits for a slow city: after WARM_STOP_S the warm-up is left behind,
    with a line in the log. WARM_STOP_S is long enough for the boundary file, which nothing can interrupt and which
    took 1.1 s to load on the Mac.

    So if a city doesn't answer, threads are left behind after WARM_STOP_S, and with them the abort stays possible. They
    write nothing any more (serve/warmup.py), because writing while Python shuts down is the best-known way to it."""
    warmup.stop.set()
    if _warm_up is None:
        return
    _warm_up.join(WARM_STOP_S)
    if _warm_up.is_alive():
        log.warning("the city warm-up was still running %g s after the stop; stopping without it", WARM_STOP_S)


def _empty_context(label):
    return {"label": label, "address": None, "nearby_open": [], "nearby_checked": False, "fix_time": None,
            "data_as_of": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def _busy_context(adapter, label):
    """The answer when every slot of the city is taken: the city's own body without the network (nearby_checked
    False, with its cached fix time and that data's data_as_of), or the empty context when the city has none."""
    try:
        if adapter is None:
            from serve.citydata import unchecked_context as offline
        else:
            offline = adapter.unchecked
        return offline(label)
    except Exception as e:
        log.info("/context: no offline body for %s: %s", label, logfilter.error_classes(e))
        return _empty_context(label)


def _context_or_fallback(label, lat, lng, v2=True):
    """The city data call, time-boxed in the city's own lane. v2 resolves the point offline first
    (serve.context.adapter_for): its ValueError is a bad request, and any failure of the city data call after it,
    a ValueError included, keeps the jurisdiction fields. An offline adapter (ca_generic, which also answers
    outside_ca, and sd) runs here, on no lane. v2=False is serve.citydata's get_context in the sf lane, as v1, and so
    is a point inside _in_v1_sf without the boundary file. Without the file, any other point is the empty context with
    no city call, since no city can be named for it, and a point off the map is a ValueError, as with the file. When
    every slot of the lane is taken the answer is the city's offline body (_busy_context). On timeout or error, the
    lane included, the app still gets a valid, empty context. A call still queued when its caller times out is
    cancelled, so it never reaches the city. Every failure is logged by logfilter.error_classes only (its classes and
    any HTTP status), never its message, which can carry a city URL and its query, the point or an address."""
    fields = {}
    adapter = None
    try:
        if v2:
            from serve.context import adapter_for

            adapter, fields = adapter_for(label, lat, lng)
            if adapter is None and not _on_map(lat, lng):
                raise ValueError("lat and lng must be a point on the map")
            if adapter is None and not _in_v1_sf(lat, lng):
                return _empty_context(label)
        if adapter is None:
            from serve.citydata import get_context
        else:
            get_context = adapter.context
    except ValueError:
        raise
    except Exception as e:
        log.warning("/context could not resolve %s: %s", label, logfilter.error_classes(e))
        return _empty_context(label)
    if getattr(adapter, "offline", False):
        try:
            return {**get_context(label, lat, lng), **fields}
        except Exception as e:
            log.warning("/context failed for %s: %s", label, logfilter.error_classes(e))
            return {**_empty_context(label), **fields}
    lane_id = adapter.id if adapter is not None else "sf"
    try:
        future = _lane(lane_id).submit(get_context, label, lat, lng)
        if future is None:
            log.info("/context: every %s slot is busy, answering %s unchecked", lane_id, label)
            return {**_busy_context(adapter, label), **fields}
        return {**future.result(timeout=CONTEXT_TIMEOUT_S), **fields}
    except ValueError as e:
        if not fields:
            raise
        log.warning("/context failed for %s: %s", label, logfilter.error_classes(e))
    except FutureTimeout:
        future.cancel()
        log.warning("/context timed out after %.0fs for %s", CONTEXT_TIMEOUT_S, label)
    except Exception as e:
        log.warning("/context failed for %s: %s", label, logfilter.error_classes(e))
    return {**_empty_context(label), **fields}


@app.get("/health")
def health():
    boundaries = resolver.loaded_version()
    return {"status": "ok", "model_version": classifier.model_version, "num_classes": len(LABELS),
            "report_ready": _report_ready(),
            "jurisdictions": packs.answering(boundaries is not None), "boundaries_version": boundaries}


@app.post("/classify")
async def classify(image: UploadFile = File(...), lat: float | None = Form(None), lng: float | None = Form(None)):
    if not _on_map(lat or 0, lng or 0):
        return _off_the_map()
    data = await image.read(MAX_IMAGE_BYTES + 1)
    if not data or len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413 if data else 400, "image missing or larger than 10 MB")
    latlng = (lat, lng) if lat is not None and lng is not None else None
    try:
        return await run_in_threadpool(classifier.classify, data, latlng)
    except TooManyPixels as e:
        log.warning("classify: image over the pixel cap: %s", type(e).__name__)
        raise HTTPException(413, f"image has more than {MAX_IMAGE_PIXELS // 1_000_000} megapixels")
    except TooElongated as e:
        log.warning("classify: image over the shape cap: %s", type(e).__name__)
        raise HTTPException(400, f"image's long side is more than {MAX_ASPECT_RATIO} times its short side")
    except BadImage as e:
        log.warning("classify: unreadable image: %s", type(e).__name__)
        raise HTTPException(400, "could not read the image (send JPEG, PNG or WebP)")
    except Exception as e:
        log.error("classify failed at %s: %s", _raised_at(e), type(e).__name__)
        raise HTTPException(500, "classifier failed")


@app.get("/context")
def context(label: str = Query(...), lat: float = Query(...), lng: float = Query(...)):
    if label not in LABELS:
        raise HTTPException(400, "unknown label; see contracts/categories.json")
    try:
        body = _context_or_fallback(label, lat, lng)
    except ValueError:
        raise HTTPException(400, "bad context request")
    return {**body, "report_writer_on": _report_writer_on(lat, lng)}


def _on_map(lat, lng):
    """Whether the point is on the map. NaN and infinity fail the bounds too."""
    return abs(lat) <= 90 and abs(lng) <= 180


def _off_the_map():
    return JSONResponse(status_code=400, content={"error": "bad_request", "detail": "lat and lng must be a point on the map"})


@app.get("/jurisdiction")
def jurisdiction(lat: float = Query(...), lng: float = Query(...)):
    if not _on_map(lat, lng):
        return _off_the_map()
    if not resolver.available():
        return JSONResponse(status_code=503, content={"error": "jurisdiction_unavailable",
                                                      "detail": "the boundary file is not loaded"})
    return {**resolver.resolve(lat, lng).to_contract(), "boundaries_version": resolver.BOUNDARIES_VERSION}


def _failure_line(error, reason=None):
    """What a /report failure log line says about error: logfilter.error_classes (its class, the classes it was raised
    from and an HTTP status when one of them holds one, such as an Anthropic API status error), then reason, which by
    default is the class's entry in REPORT_FAILURE_REASONS. Never a message or a traceback: write_report's errors can
    carry Claude's output (a validation error echoes the model's text, up to 200 characters of it) and request data, so
    their text is not logged at all. An error that can't be described this way is REPORT_FAILURE_UNPRINTABLE alone:
    this runs in the handler's except clauses, and raising there would turn the 503 into a 500 whose traceback uvicorn
    logs."""
    try:
        if reason is None:
            reason = REPORT_FAILURE_REASONS.get(type(error).__name__, REPORT_FAILURE_DEFAULT)
    except Exception:
        return REPORT_FAILURE_UNPRINTABLE
    classes = logfilter.error_classes(error, REPORT_FAILURE_CHAIN_MAX)
    return classes if classes == REPORT_FAILURE_UNPRINTABLE else f"{classes}: {reason}"


def _raised_at(error):
    """Where error was raised, as file name, line and function, from its traceback's last frame, or
    REPORT_FAILURE_UNPRINTABLE when that can't be read."""
    try:
        tb = error.__traceback__
        if tb is None:
            return "an unknown line"
        while tb.tb_next is not None:
            tb = tb.tb_next
        code = tb.tb_frame.f_code
        return f"{Path(code.co_filename).name}:{tb.tb_lineno} in {code.co_name}"
    except Exception:
        return REPORT_FAILURE_UNPRINTABLE


def _in_v1_sf(lat, lng):
    """The app's v1 San Francisco check (inV1SanFranciscoBox in mobile/src/place.ts): the county's box without the Marin
    Headlands. /report uses it only for a point the resolver cannot answer, and /context only without the boundary
    file."""
    south, north, west, east = V1_SF_BOUNDS
    marin_south, marin_east = V1_SF_MARIN_HEADLANDS
    return south <= lat <= north and west <= lng <= east and not (lat > marin_south and lng < marin_east)


def _report_place(lat, lng):
    """(whether a /report point is San Francisco, its Jurisdiction or None), from lat and lng alone and never from
    /context, resolved as GET /jurisdiction resolves it. Whenever the resolver answers, its answer decides, inside the
    v1 box too. Only a point it cannot answer, without the boundary file, when the lookup raises or when it answers
    anything but a resolver.Jurisdiction (counted as a TypeError), has no Jurisdiction and is San Francisco only inside
    _in_v1_sf: the box narrows v1 and never grants a jurisdiction. Each of those cases is warned about once per class,
    whatever the point, with no point."""
    try:
        if resolver.available():
            place = resolver.resolve(lat, lng)
            if not isinstance(place, resolver.Jurisdiction):
                raise TypeError("the resolver did not answer a Jurisdiction")
            return place.id == SF_PACK, place
        _warn_once("no boundaries", NO_BOUNDARIES_LINE)
    except Exception as e:
        _warn_once(("resolve", type(e).__name__),
                   "report could not resolve a point: %s; the v1 San Francisco box fallback is in effect for it",
                   type(e).__name__)
    return _in_v1_sf(lat, lng), None


def _report_v2_open(place):
    """True only when serve.claude_report would write a report for place: the place is one of the adapter cities,
    REPORT_V2_CITIES lists its pack id and v2_pack knows it (v2_enabled, v2_pack). Any other California city or county
    is False whatever the variable holds, ca_generic included, since the app offers no report there. write_report checks
    the list again before it builds a client; this check keeps a closed city from a city data call and the report budget.
    An unresolved point, or any failure, is False; a failure is warned about once per class."""
    if place is None or place.kind != "adapter_city":
        return False
    try:
        from serve.claude_report import v2_enabled, v2_pack

        return v2_pack(place.id) is not None and place.id in v2_enabled()
    except Exception as e:
        _warn_once(("v2 flag", type(e).__name__), "report could not read REPORT_V2_CITIES: %s", type(e).__name__)
        return False


def _report_decision(lat, lng):
    """(whether a report is written for the point, whether it is San Francisco, its Jurisdiction or None), from lat and
    lng alone: yes in San Francisco, else _report_v2_open, with the point resolved by _report_place. This is the one
    place rule: POST /report, GET /context (_report_writer_on) and POST /map/save (_map_reportable) all ask it. It says
    nothing about the API key (_report_ready), whose 503 stays /report's own."""
    in_sf, place = _report_place(lat, lng)
    return in_sf or _report_v2_open(place), in_sf, place


def _report_writer_on(lat, lng):
    """Whether the report writer is turned on for the point's city (_report_decision), for GET /context, so the app
    never offers a report that /report would answer REPORT_NOT_YET, and for the live map."""
    return _report_decision(lat, lng)[0]


@app.post("/report")
def report(body: dict, request: Request):
    """v1 for San Francisco and for a body with no location (a location without both lat and lng is a 400, in
    _report_request_problem): write_report(body, context=...) as before, so the messages and the answer are v1's. Any
    other point answers REPORT_NOT_YET before the key check, the report budget, a city data call or a client, unless
    _report_v2_open; then write_report gets the jurisdiction, so its pack fields, its contact gate and its department
    check run. San Francisco's context loses any "jurisdiction" key before write_report sees it, since write_report
    would route on it: v1 runs with v1's messages and answer whatever the context holds. write_report cuts the contacts
    from a San Francisco answer (filter_sf_report). Once Claude's answer says that the photo shows an emergency,
    write_report returns a report whatever fails after that (issue #339). What counts as saying so is in _emergency_said."""
    problem = _report_request_problem(body)
    if problem:
        return JSONResponse(status_code=problem[0], content={"error": "bad_request", "detail": problem[1]})
    if not os.environ.get("ANTHROPIC_API_KEY"):
        load_env()  # the key can be added to .env while the server runs
    loc = body.get("location") or {}
    point = (loc["lat"], loc["lng"]) if loc.get("lat") is not None and loc.get("lng") is not None else None
    writes, in_sf, place = _report_decision(*point) if point else (True, True, None)
    if not writes:
        return JSONResponse(status_code=503, content=REPORT_NOT_YET)
    if not _report_ready():
        return JSONResponse(status_code=503, content={"error": "report_unavailable", "detail": "the report writer is unavailable"})
    retry_after = _report_retry_after(request)
    if retry_after:
        return JSONResponse(status_code=429, headers={"retry-after": str(retry_after)},
                            content={"error": "rate_limited", "detail": f"too many reports, try again in {_how_long(retry_after)}"})
    from serve.claude_report import ReportError, ReportUnavailable, write_report

    ctx = None
    label = body.get("chosen_label") or ((body.get("classification") or {}).get("top_k") or [{}])[0].get("label")
    if point and label in LABELS:
        try:
            ctx = _context_or_fallback(label, *point, v2=not in_sf)
        except Exception as e:  # context is a nice-to-have for the report text
            log.warning("context for report failed: %s", _failure_line(e, "writing the report without city data"))
    if in_sf and isinstance(ctx, dict) and "jurisdiction" in ctx:
        ctx = {k: v for k, v in ctx.items() if k != "jurisdiction"}
    try:
        if in_sf:
            return write_report(body, context=ctx)
        return write_report(body, context=ctx, jurisdiction={**place.to_contract(), "county_fips": place.county_fips})
    except ReportError as e:
        log.warning("report failed: %s", _failure_line(e))
        if not in_sf and isinstance(e, ReportUnavailable):
            return JSONResponse(status_code=503, content=REPORT_NOT_YET)
        return JSONResponse(status_code=503, content={"error": "report_unavailable", "detail": "the report writer is unavailable"})
    except Exception as e:  # e.g. a structured-output validation error: still a clean 503, never a 500
        log.error("report crashed at %s: %s", _raised_at(e), _failure_line(e, "unexpected error, traceback not logged"))
        return JSONResponse(status_code=503, content={"error": "report_unavailable", "detail": "the report writer is unavailable"})
