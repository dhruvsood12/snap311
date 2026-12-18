"""Snap311 API (contracts/README.md). Run: uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log

POST /classify      multipart `image` (+ optional `lat`, `lng`)  -> classify.response.schema.json
GET  /context       ?label=&lat=&lng=                            -> context.response.schema.json  (serve/context.py)
GET  /jurisdiction  ?lat=&lng=                                   -> the jurisdiction plus boundaries_version, or 503
POST /report        report.request.schema.json                   -> report.response.schema.json   (B: serve/claude_report.py)
GET  /health                                                     -> health.response.schema.json

B's modules are imported on first use, so the stub API runs before they exist.
Never files anything to SF 311.
"""
import json
import logging
import math
import os
import threading
import time
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from datetime import datetime, timezone

from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from serve import packs
from serve.classifier import LABELS, BadImage, make_classifier
from serve.geo import resolver

log = logging.getLogger("snap311")
ENV_PATH = Path(os.environ.get("SNAP311_ENV", Path(__file__).resolve().parent.parent / ".env"))
REPORT_LIMIT_DEFAULTS = (("REPORT_LIMIT_PER_IP", 5, 600), ("REPORT_LIMIT_GLOBAL", 30, 3600), ("REPORT_LIMIT_DAILY", 100, 86400))
REPORT_IMAGE_B64_MAX = 7_000_000
REPORT_FIELDS_MAX = 8_000
MAX_BODY_BYTES = 11 * 1024 * 1024
IDLE_CLIENTS_SWEEP_AT = 256
CONTRACTS = Path(__file__).resolve().parent.parent / "contracts"
_report_hits = defaultdict(deque)
_report_lock = threading.Lock()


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
    can send the header, so otherwise the socket peer."""
    if os.environ.get("TRUST_CF_CONNECTING_IP") == "1" and request.headers.get("cf-connecting-ip"):
        return request.headers["cf-connecting-ip"]
    return request.client.host if request.client else "?"


def _report_limits():
    """(limit, window seconds) per IP, overall per hour and overall per day, read at request time so .env applies."""
    out = []
    for name, default, window in REPORT_LIMIT_DEFAULTS:
        try:
            out.append((int(os.environ.get(name) or default), window))
        except ValueError:
            out.append((default, window))
    return tuple(out)


def _rate_limited(request):
    """/report spends the host's Anthropic credit, so it is capped per IP, per hour and per day."""
    now = time.time()
    ip = _client_ip(request)
    keys = (f"ip:{ip}", "hour", "day")
    limits = _report_limits()
    with _report_lock:
        if len(_report_hits) > IDLE_CLIENTS_SWEEP_AT:
            window = limits[0][1]
            for key in [k for k, hits in _report_hits.items() if k.startswith("ip:") and (not hits or now - hits[-1] > window)]:
                del _report_hits[key]
        for key, (limit, window) in zip(keys, limits):
            hits = _report_hits[key]
            while hits and now - hits[0] > window:
                hits.popleft()
            if len(hits) >= limit:
                return True
        for key in keys:
            _report_hits[key].append(now)
    return False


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
    return None


load_env()
app = FastAPI(title="Snap311 API")


class _BodyTooLarge(Exception):
    pass


def _from_body_limit(error):
    seen = set()
    while error is not None and id(error) not in seen:
        seen.add(id(error))
        if isinstance(error, _BodyTooLarge):
            return True
        if isinstance(error, BaseExceptionGroup) and error.subgroup(_BodyTooLarge) is not None:
            return True
        error = error.__cause__ or (None if error.__suppress_context__ else error.__context__)
    return False


class BodySizeLimit:
    """Answers 413 to a body over MAX_BODY_BYTES, by its Content-Length or, for a chunked upload, as it streams."""

    def __init__(self, app, limit=MAX_BODY_BYTES):
        self.app = app
        self.limit = limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        declared = dict(scope.get("headers") or []).get(b"content-length", b"")
        if declared.isdigit() and (len(declared) > 20 or int(declared) > self.limit):
            return await self._refuse(scope, send)
        received = 0
        over = False
        started = False

        async def counted_receive():
            nonlocal received, over
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.limit:
                    over = True
                    raise _BodyTooLarge()
            return message

        async def guarded_send(message):
            nonlocal started
            if over and not started:
                return
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, counted_receive, guarded_send)
        except Exception as error:
            if not (over and _from_body_limit(error)):
                raise
        if over and not started:
            await self._refuse(scope, send)

    @staticmethod
    async def _refuse(scope, send):
        response = JSONResponse(status_code=413, content={"error": "too_large", "detail": "request body is larger than 11 MB"},
                                headers={"connection": "close"})
        await response(scope, None, send)


app.add_middleware(BodySizeLimit)

RATE_LIMIT_DEFAULTS = {"/classify": ("RATE_LIMIT_CLASSIFY", 30), "/context": ("RATE_LIMIT_CONTEXT", 30),
                       "/jurisdiction": ("RATE_LIMIT_JURISDICTION", 60)}
RATE_LIMITED = {"error": "rate_limited", "detail": "too many requests, try again shortly"}
_rate_buckets = {}
_rate_lock = threading.Lock()
_clock = time.monotonic


def _per_minute(path):
    """The per-client limit a minute for path, from its RATE_LIMIT_* variable at request time; a missing, non-integer
    or non-positive value is the default."""
    name, default = RATE_LIMIT_DEFAULTS[path]
    try:
        value = int(os.environ.get(name) or "")
    except ValueError:
        return default
    return value if value > 0 else default


def _rate_wait(path, host):
    """0 after taking a token from host's bucket for path, else the seconds until one is back. A bucket holds the
    per-minute limit and refills at that rate, so a client can spend a minute's budget at once and then one call
    every 60/limit seconds. A bucket idle for a minute is full, so it is dropped once there are many."""
    per_minute = _per_minute(path)
    rate = per_minute / 60.0
    now = _clock()
    key = (path, host)
    with _rate_lock:
        if len(_rate_buckets) > IDLE_CLIENTS_SWEEP_AT:
            for idle in [k for k, (_, last) in _rate_buckets.items() if now - last >= 60]:
                del _rate_buckets[idle]
        tokens, last = _rate_buckets.get(key, (float(per_minute), now))
        tokens = min(float(per_minute), tokens + (now - last) * rate)
        if tokens < 1:
            _rate_buckets[key] = (tokens, now)
            return (1 - tokens) / rate
        _rate_buckets[key] = (tokens - 1, now)
        return 0.0


class ClientRateLimit:
    """Answers 429 when a client has used up its budget for /classify, /context or /jurisdiction, before the request
    body is read or the endpoint runs. The client is request.client.host, the address uvicorn reports for the
    socket peer; no request header is read here. Each endpoint has its own token bucket per client."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path")
        if scope["type"] == "http" and path in RATE_LIMIT_DEFAULTS and scope.get("method") != "OPTIONS":
            client = Request(scope).client
            wait = _rate_wait(path, client.host if client else "?")
            if wait:
                response = JSONResponse(status_code=429, content=RATE_LIMITED,
                                        headers={"retry-after": str(max(1, math.ceil(wait)))})
                return await response(scope, receive, send)
        return await self.app(scope, receive, send)


app.add_middleware(ClientRateLimit)


@app.exception_handler(RequestValidationError)
async def _short_validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=400, content={"error": "bad_request", "detail": "request does not match the API contract"})

app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
MAX_IMAGE_BYTES = 10 * 1024 * 1024
CONTEXT_TIMEOUT_S = 6.0  # /context must never stall the app, whatever the city API does
classifier = make_classifier()
_pool = ThreadPoolExecutor(max_workers=8)


def _warm_city_cache():
    """Loads the boundary file, then warms each city adapter. Without the file only sf answers, as in v1."""
    if not resolver.available():
        log.warning("no boundary file: /context answers as v1 and /jurisdiction is 503 (scripts/fetch_boundaries.sh)")
    try:
        from serve.cities import ADAPTERS
    except Exception as e:
        log.warning("city cache warm-up skipped: %s", e)
        return
    for pack_id, adapter in ADAPTERS.items():
        if pack_id != "sf" and resolver.loaded_version() is None:
            continue
        try:
            adapter.warm()
            log.info("%s city cache warmed", pack_id)
        except Exception as e:
            log.warning("%s city cache warm-up skipped: %s", pack_id, e)


@app.on_event("startup")
def _startup():
    threading.Thread(target=_warm_city_cache, daemon=True).start()


def _empty_context(label):
    return {"label": label, "address": None, "nearby_open": [], "nearby_checked": False, "fix_time": None,
            "data_as_of": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def _context_or_fallback(label, lat, lng, v2=True):
    """The city data call, time-boxed. v2 resolves the point offline first (serve.context.prepare): its
    ValueError is a bad request, and any failure of the city data call after it, a ValueError included, keeps
    the jurisdiction fields. v2=False, or no boundary file, is serve.citydata's get_context, as v1. On timeout
    or error the app still gets a valid, empty context."""
    fields = {}
    try:
        if v2:
            from serve.context import prepare

            get_context, fields = prepare(label, lat, lng)
        else:
            from serve.citydata import get_context
    except ValueError:
        raise
    except Exception as e:
        log.warning("/context could not resolve %s: %s", label, e)
        return _empty_context(label)
    try:
        return {**_pool.submit(get_context, label, lat, lng).result(timeout=CONTEXT_TIMEOUT_S), **fields}
    except ValueError as e:
        if not fields:
            raise
        log.warning("/context failed for %s: %s", label, e)
    except FutureTimeout:
        log.warning("/context timed out after %.0fs for %s", CONTEXT_TIMEOUT_S, label)
    except Exception as e:
        log.warning("/context failed for %s: %s", label, e)
    return {**_empty_context(label), **fields}


@app.get("/health")
def health():
    boundaries = resolver.loaded_version()
    return {"status": "ok", "model_version": classifier.model_version, "num_classes": len(LABELS),
            "report_ready": bool(os.environ.get("ANTHROPIC_API_KEY")),
            "jurisdictions": packs.answering(boundaries is not None), "boundaries_version": boundaries}


@app.post("/classify")
async def classify(image: UploadFile = File(...), lat: float | None = Form(None), lng: float | None = Form(None)):
    data = await image.read(MAX_IMAGE_BYTES + 1)
    if not data or len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413 if data else 400, "image missing or larger than 10 MB")
    latlng = (lat, lng) if lat is not None and lng is not None else None
    try:
        return await run_in_threadpool(classifier.classify, data, latlng)
    except BadImage as e:
        log.warning("classify: unreadable image: %s", e)
        raise HTTPException(400, "could not read the image (send JPEG, PNG or WebP)")
    except Exception:
        log.exception("classify failed")
        raise HTTPException(500, "classifier failed")


@app.get("/context")
def context(label: str = Query(...), lat: float = Query(...), lng: float = Query(...)):
    if label not in LABELS:
        raise HTTPException(400, "unknown label; see contracts/categories.json")
    try:
        return _context_or_fallback(label, lat, lng)
    except ValueError:
        raise HTTPException(400, "bad context request")


@app.get("/jurisdiction")
def jurisdiction(lat: float = Query(...), lng: float = Query(...)):
    if not (math.isfinite(lat) and math.isfinite(lng)) or abs(lat) > 90 or abs(lng) > 180:
        return JSONResponse(status_code=400, content={"error": "bad_request",
                                                      "detail": "lat and lng must be a point on the map"})
    if not resolver.available():
        return JSONResponse(status_code=503, content={"error": "jurisdiction_unavailable",
                                                      "detail": "the boundary file is not loaded"})
    return {**resolver.resolve(lat, lng).to_contract(), "boundaries_version": resolver.BOUNDARIES_VERSION}


@app.post("/report")
def report(body: dict, request: Request):
    problem = _report_request_problem(body)
    if problem:
        return JSONResponse(status_code=problem[0], content={"error": "bad_request", "detail": problem[1]})
    if not os.environ.get("ANTHROPIC_API_KEY"):
        load_env()  # the key can be added to .env while the server runs
    if not os.environ.get("ANTHROPIC_API_KEY"):
        return JSONResponse(status_code=503, content={"error": "report_unavailable", "detail": "the report writer is unavailable"})
    if _rate_limited(request):
        return JSONResponse(status_code=429, content={"error": "rate_limited", "detail": "too many reports, try again shortly"})
    from serve.claude_report import ReportError, write_report  # B

    ctx = None
    loc = body.get("location") or {}
    label = body.get("chosen_label") or ((body.get("classification") or {}).get("top_k") or [{}])[0].get("label")
    if loc.get("lat") is not None and loc.get("lng") is not None and label in LABELS:
        try:
            ctx = _context_or_fallback(label, loc["lat"], loc["lng"], v2=False)
        except Exception as e:  # context is a nice-to-have for the report text
            log.warning("context for report failed: %s", e)
    try:
        return write_report(body, context=ctx)
    except ReportError as e:
        log.warning("report failed: %s", e)
        return JSONResponse(status_code=503, content={"error": "report_unavailable", "detail": "the report writer is unavailable"})
    except Exception as e:  # e.g. a structured-output validation error: still a clean 503, never a 500
        log.exception("report crashed")
        return JSONResponse(status_code=503, content={"error": "report_unavailable", "detail": "the report writer is unavailable"})
