"""Live-map writes for the app (#251): POST /map/save and POST /map/confirm. Convex takes a map write only from its
keyed HTTP action (convex/functions/http.ts), and only this module holds the key, so the Convex URL that ships in the
app bundle can no longer write on its own.

make_router(client_of, load_env, area_of, reportable) builds the routes. serve/app.py mounts them with client_of set to
the /report budget's caller key, _client_key(_client_ip(request)): the socket peer, or cf-connecting-ip when
TRUST_CF_CONNECTING_IP=1, so callers behind a tunnel are told apart the same way as for /report. Each caller has its
own limits a minute, an hour and a day (LIMITS), counted before the body is read. Each is at most a quarter of the
global window Convex keeps for everyone together (convex/functions/writeLimits.ts) and of the API's own hourly and
daily cap for all callers together (GLOBAL_LIMITS), so one caller cannot use either up. GLOBAL_LIMITS holds even if
caller keys can be forged, as /report's global caps do. Many callers together can still fill Convex's window.

A save forwards only what the map stores: the shape is checked, the point is rounded to 3 decimals as Convex stores
it, and the address and title are dropped. Every write carries the app's request_id, so a repeat after a timeout
returns the same pin or +1 count; nothing here retries. An encampment is refused here with the 422 Convex gives
(OFF_MAP, NOT_MAPPED in convex/functions/reports.ts), and so is a save that claims the demo seed's model version
(RESERVED_MODEL_VERSIONS, SEED_MODEL_VERSION in convex/functions/seed.ts), which the map would show as a demo; a body
that carries "area" is a 400: only the server names the area. Once the save has passed the limits and the body checks
and the map is set up, area_of names the area near the rounded point (with_area). MAP_AREA_CITIES turns that on for the
cities it lists that AREA_LOOKUP_DESCRIBED also holds, the ones the privacy text describes (area_cities); it is off by
default, and any city but sf, la and sd in it turns it off for all.

A save is taken only where /report would write a report (#354): once it has passed the limits and the body checks and
the map is set up, reportable(rounded_lat, rounded_lng) decides, which serve/app.py answers with /report's own place
rule. A refused place is a 422 NOT_HERE that Convex never sees, and it has counted for the limits. A check that raises
sends nothing either. A +1 carries no place and is never asked about one, so an entry that is on the map keeps its +1
wherever it is.

MAP_CONVEX_URL is the deployment's https://<name>.convex.cloud address (the HTTP action answers on the matching
.convex.site address) and MAP_WRITE_KEY its write key, 32 to 256 characters, read at request time. Without both, or
with either malformed, the routes answer 503 map_unavailable and send nothing. A request reads them once, before the
place is asked, and settings that arrive later are for the next one, so no save goes out unchecked. The call has no
proxy, no redirect, a TIMEOUT_S (8 s) timeout and an answer cap of RESPONSE_MAX bytes. The limits live in memory, so a
restart resets them. Nothing about a request is logged but a short reason."""
import json
import logging
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import OrderedDict, deque

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

log = logging.getLogger("snap311")

CONVEX_URL_RE = re.compile(r"https://([a-z]+(?:-[a-z]+)+-\d+)\.convex\.cloud")
KEY_MIN = 32
KEY_MAX = 256
TIMEOUT_S = 8
RESPONSE_MAX = 64 * 1024
BODY_MAX = 16 * 1024
ID_RE = re.compile(r"[a-z0-9]{16,64}")
REQUEST_ID_RE = re.compile(r"[0-9a-f]{32}")

WINDOWS_S = (60, 3600, 86400)
LIMITS = {"save": (5, 30, 100), "confirm": (15, 60, 200)}
GLOBAL_WINDOWS_S = (3600, 86400)
GLOBAL_LIMITS = {"save": (300, 1000), "confirm": (600, 2000)}
CALLERS_MAX = 4096
IDLE_S = WINDOWS_S[-1]
SWEEP_EVERY_S = 10.0
INT_MAX = 2 ** 53
ROUND_HALF = 0.0005

TEXT_FIELDS = {"category": 32, "display_name": 80, "agency": 80, "language": 35, "model_label": 32,
               "model_version": 128}
OPTIONAL_TEXT = {"submitted_label": 32, "jurisdiction": 16}
CHOICES = {"location_source": {"photo", "gps", "typed"}, "chosen_by": {"model", "resident"}}
AUTHORITY_GROUPS = {"streets", "traffic", "water_sewer", "cleanliness", "other"}
DROPPED = {"address", "title_en"}
SERVER_ONLY = {"area"}
KNOWN = set(TEXT_FIELDS) | set(OPTIONAL_TEXT) | set(CHOICES) | DROPPED | {
    "request_id", "lat", "lng", "confidence", "agrees_with_classifier", "city_open_nearby", "authority_group"}
OFF_MAP = frozenset({"encampment"})
RESERVED_MODEL_VERSIONS = frozenset({"demo-seed"})
AREA_CITIES = frozenset({"sf", "la", "sd"})
AREA_LOOKUP_DESCRIBED = frozenset({"sd"})

UNAVAILABLE = {"error": "map_unavailable", "detail": "the live map is unavailable right now"}
BUSY = {"error": "rate_limited", "detail": "the map is busy, try again in a minute"}
NOT_MAPPED = {"error": "encampment_not_mapped", "detail": "encampment reports are not put on the map"}
REJECTED = {"error": "map_rejected", "detail": "the map did not accept this report"}
NOT_HERE = {"error": "map_rejected", "detail": "the map only takes places where Fixline writes reports"}
NOT_FOUND = {"error": "not_found", "detail": "that report is not on the map"}
TOO_LARGE = {"error": "too_large", "detail": "request body is larger than 16 KB"}
NOT_JSON = {"error": "unsupported_media_type", "detail": "send the body as application/json"}

_hits = OrderedDict()
_hits_lock = threading.Lock()
_clock = time.monotonic
_swept_at = float("-inf")
_global = {"save": deque(), "confirm": deque()}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _build_opener():
    """An opener with no proxy, whatever the environment says, and no redirect handling."""
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


_opener = _build_opener()


def config():
    """(HTTP action base URL, key) when MAP_CONVEX_URL and MAP_WRITE_KEY are both set and well formed, else None."""
    url = (os.environ.get("MAP_CONVEX_URL") or "").strip().rstrip("/")
    key = os.environ.get("MAP_WRITE_KEY") or ""
    match = CONVEX_URL_RE.fullmatch(url)
    if not match or not KEY_MIN <= len(key) <= KEY_MAX:
        return None
    return f"https://{match.group(1)}.convex.site", key


def _area_setting():
    """(the cities MAP_AREA_CITIES names, whether every one of them is sf, la or sd)."""
    named = {part.strip() for part in (os.environ.get("MAP_AREA_CITIES") or "").split(",")} - {""}
    return named, named <= AREA_CITIES


def area_cities():
    """The cities whose saves get an area name, read at call time: those MAP_AREA_CITIES names that
    AREA_LOOKUP_DESCRIBED also holds. Empty when the setting is unset or empty, and empty when it names anything but
    sf, la and sd."""
    named, known = _area_setting()
    return frozenset(named & AREA_LOOKUP_DESCRIBED) if known else frozenset()


def area_cities_line():
    """The startup line: which cities get an area name, or none. It names no point and no name."""
    named, known = _area_setting()
    if not known:
        return "map area names are on for: none, since MAP_AREA_CITIES names a city other than sf, la and sd"
    on = ", ".join(sorted(named & AREA_LOOKUP_DESCRIBED)) or "none"
    held = ", ".join(sorted(named - AREA_LOOKUP_DESCRIBED))
    return f"map area names are on for: {on}" + (f"; held back until the privacy text describes them: {held}"
                                                   if held else "")


def _wait_in(hits, now, windows, limits):
    """Seconds until each of windows has room for one more of hits again, or 0 when all have room now."""
    wait = 0.0
    for window, limit in zip(windows, limits):
        recent = [t for t in hits if now - t < window]
        if len(recent) >= limit:
            wait = max(wait, recent[-limit] + window - now)
    return wait


def take(op, caller):
    """(None, 0.0) after counting one write by caller for op. ("caller", seconds) when the caller is over one of its
    own LIMITS. ("map", seconds) when all callers together are over the API's own cap for op (GLOBAL_LIMITS, an hour
    and a day), which holds even if caller keys can be forged, as /report's global caps do. A refused write counts
    against neither.

    Callers are kept least recently used first. Past CALLERS_MAX the oldest is dropped, and at most once every
    SWEEP_EVERY_S the ones unused for IDLE_S (a day, the longest window) are dropped from the old end, as /report's
    per-IP counters are, so an address is forgotten about a day after its last map write. The global counts hold
    times only."""
    global _swept_at
    with _hits_lock:
        now = _clock()
        if now - _swept_at >= SWEEP_EVERY_S:
            _swept_at = now
            while _hits and now - next(iter(_hits.values()))[1] >= IDLE_S:
                _hits.popitem(last=False)
        key = (op, caller)
        hits = (_hits.pop(key, None) or (deque(), now))[0]
        while hits and now - hits[0] >= WINDOWS_S[-1]:
            hits.popleft()
        everyone = _global[op]
        while everyone and now - everyone[0] >= GLOBAL_WINDOWS_S[-1]:
            everyone.popleft()
        caller_wait = _wait_in(hits, now, WINDOWS_S, LIMITS[op])
        map_wait = 0.0 if caller_wait else _wait_in(everyone, now, GLOBAL_WINDOWS_S, GLOBAL_LIMITS[op])
        if not caller_wait and not map_wait:
            hits.append(now)
            everyone.append(now)
        _hits[key] = (hits, now)
        while len(_hits) > CALLERS_MAX:
            _hits.popitem(last=False)
        if caller_wait:
            return "caller", caller_wait
        if map_wait:
            return "map", map_wait
        return None, 0.0


def _how_long(seconds):
    minutes = math.ceil(seconds / 60)
    if minutes < 2:
        return "a minute"
    if minutes < 90:
        return f"{minutes} minutes"
    hours = math.ceil(seconds / 3600)
    return f"{hours} hours"


def map_busy(seconds):
    return {"error": "rate_limited", "detail": f"the map is busy, try again in {_how_long(seconds)}"}


def caller_limited(seconds):
    return {"error": "caller_limited",
            "detail": f"you have added to the map as often as this allows for now, try again in {_how_long(seconds)}"}


def _bad(detail):
    return 400, {"error": "bad_request", "detail": detail}


def _number(value):
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return abs(value) <= INT_MAX
    return isinstance(value, float) and math.isfinite(value)


def _choice(value, allowed):
    return isinstance(value, str) and value in allowed


def _round(value):
    return (math.floor(value * 1000 + 0.5) / 1000) or 0.0


def unrounded(lat, lng):
    """The rounded point, then the corners and the side middles of the square of points that round to it, without any
    that is off the map. A written report's exact point is somewhere in that square. A city's line that runs straight
    through it leaves a corner on either side, so a city that reaches into the square holds one of these points, unless
    only a tip or a sliver of it does."""
    yield lat, lng
    for up in (-ROUND_HALF, 0, ROUND_HALF):
        for right in (-ROUND_HALF, 0, ROUND_HALF):
            if (up or right) and abs(lat + up) <= 90 and abs(lng + right) <= 180:
                yield lat + up, lng + right


def _request_id(body):
    value = body.get("request_id")
    return value if isinstance(value, str) and REQUEST_ID_RE.fullmatch(value) else None


def save_args(body):
    """(None, args to forward) for a well-formed save, else ((status, content), None). Shape only: Convex checks the
    category, the work group and the rest again."""
    if not isinstance(body, dict):
        return _bad("send a JSON object"), None
    if SERVER_ONLY & set(body):
        return _bad("area is set by the server, not the app"), None
    unknown = sorted(set(body) - KNOWN)
    if unknown:
        return _bad(f"unknown field {unknown[0][:32]!r}"), None
    request_id = _request_id(body)
    if request_id is None:
        return _bad("request_id must be 32 lower-case hex digits"), None
    args = {"request_id": request_id}
    for name, cap in TEXT_FIELDS.items():
        value = body.get(name)
        if not isinstance(value, str) or not value or len(value) > cap:
            return _bad(f"{name} must be text of 1 to {cap} characters"), None
        args[name] = value
    for name, cap in OPTIONAL_TEXT.items():
        if name in body:
            value = body[name]
            if not isinstance(value, str) or not value or len(value) > cap:
                return _bad(f"{name} must be text of 1 to {cap} characters"), None
            args[name] = value
    for name, allowed in CHOICES.items():
        if not _choice(body.get(name), allowed):
            return _bad(f"{name} must be one of {', '.join(sorted(allowed))}"), None
        args[name] = body[name]
    lat, lng = body.get("lat"), body.get("lng")
    if not (_number(lat) and _number(lng) and abs(lat) <= 90 and abs(lng) <= 180):
        return _bad("lat and lng must be numbers in range"), None
    args["lat"], args["lng"] = _round(lat), _round(lng)
    confidence = body.get("confidence")
    if not (_number(confidence) and 0 <= confidence <= 1):
        return _bad("confidence must be a number from 0 to 1"), None
    args["confidence"] = float(confidence)
    if not isinstance(body.get("agrees_with_classifier"), bool):
        return _bad("agrees_with_classifier must be true or false"), None
    args["agrees_with_classifier"] = body["agrees_with_classifier"]
    if "city_open_nearby" in body:
        nearby = body["city_open_nearby"]
        if not (_number(nearby) and nearby >= 0):
            return _bad("city_open_nearby must be a number, not negative"), None
        args["city_open_nearby"] = float(nearby)
    if "authority_group" in body:
        if not _choice(body["authority_group"], AUTHORITY_GROUPS):
            return _bad("authority_group is not a work group"), None
        args["authority_group"] = body["authority_group"]
    if args["category"] in OFF_MAP:
        return (422, NOT_MAPPED), None
    if args["model_version"] in RESERVED_MODEL_VERSIONS:
        return (422, REJECTED), None
    return None, args


def with_area(area_of, args):
    """args with "area" when area_of(lat, lng), called with the rounded point, gives text. None, anything else or a
    raise leaves the area out and the save goes on. A raise logs its class only, never the point or a name."""
    try:
        name = area_of(args["lat"], args["lng"])
    except Exception as e:
        log.warning("map area name skipped: %s", type(e).__name__)
        return args
    return {**args, "area": name} if isinstance(name, str) else args


def confirm_args(body):
    if not isinstance(body, dict) or set(body) != {"id", "request_id"}:
        return _bad("send {\"id\": ..., \"request_id\": ...} and nothing else"), None
    if not isinstance(body["id"], str) or not ID_RE.fullmatch(body["id"]):
        return _bad("id is not a map report id"), None
    request_id = _request_id(body)
    if request_id is None:
        return _bad("request_id must be 32 lower-case hex digits"), None
    return None, {"id": body["id"], "request_id": request_id}


def _call(path, args, settings):
    """(status, answer dict) from one call to the keyed HTTP action, or the error to answer the app with. settings is
    what config() gave for this request."""
    base, key = settings
    request = urllib.request.Request(f"{base}{path}", data=json.dumps(args).encode(), method="POST",
                                     headers={"content-type": "application/json", "accept": "application/json",
                                              "authorization": f"Bearer {key}"})
    try:
        with _opener.open(request, timeout=TIMEOUT_S) as response:
            status, raw = response.status, response.read(RESPONSE_MAX + 1)
    except urllib.error.HTTPError as e:
        status = e.code
        try:
            raw = e.read(RESPONSE_MAX + 1) if 400 <= status < 500 else b""
        except Exception:
            raw = b""
        finally:
            e.close()
    except Exception as e:
        log.warning("map write failed: %s", type(e).__name__)
        return 503, UNAVAILABLE
    if len(raw) > RESPONSE_MAX:
        log.warning("map write failed: answer too large")
        return 503, UNAVAILABLE
    try:
        answer = json.loads(raw) if raw else None
    except (ValueError, RecursionError):
        answer = None
    error = answer.get("error") if isinstance(answer, dict) else None
    if status == 200 and isinstance(answer, dict):
        return 200, answer
    if status == 403 and error == "map_writes_closed":
        log.warning("map write failed: the deployment refused the write key")
        return 503, UNAVAILABLE
    if status == 429:
        return 429, BUSY
    if status == 404 and error == "not_found":
        return 404, NOT_FOUND
    if status == 422 and error == "encampment_not_mapped":
        return 422, NOT_MAPPED
    if status in (400, 409, 422):
        return 422, REJECTED
    log.warning("map write failed: HTTP %s", status)
    return 503, UNAVAILABLE


def save(args, settings):
    status, answer = _call("/map/save", args, settings)
    if status != 200:
        return status, answer
    value = answer.get("id")
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        log.warning("map write failed: unexpected answer")
        return 503, UNAVAILABLE
    return 200, {"id": value}


def confirm(args, settings):
    status, answer = _call("/map/confirm", args, settings)
    if status != 200:
        return status, answer
    value = answer.get("confirmations")
    if not _number(value) or value < 1 or isinstance(value, float) and not value.is_integer():
        log.warning("map write failed: unexpected answer")
        return 503, UNAVAILABLE
    return 200, {"confirmations": int(value)}


def _declared_json(request):
    """True only for a body declared as application/json, parameters such as charset allowed. Another site's page can
    make a browser POST text/plain or a form with no preflight, so anything else is refused before the limits, the
    body or Convex are touched, and takes no token: a page can't use up a visitor's limit."""
    media = (request.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
    return media == "application/json"


def make_router(client_of, load_env, area_of, reportable):
    """The two routes. client_of(request) names the caller for the limits; load_env() rereads the API's settings file
    when the map is not set up yet, so the two lines can be added while the server runs. area_of(rounded_lat,
    rounded_lng) names the area near a save's point or is None (with_area). reportable(rounded_lat, rounded_lng) says
    whether a report can be written for a save's point; a save elsewhere is a 422 NOT_HERE. Both run only once the save
    has passed the limits and the body checks and the map is set up, reportable first."""
    router = APIRouter()

    async def handle(request, op, shape, send, area_of=None, reportable=None):
        if not _declared_json(request):
            return JSONResponse(status_code=415, content=NOT_JSON)
        scope, wait = take(op, client_of(request))
        if scope:
            return JSONResponse(status_code=429, content=caller_limited(wait) if scope == "caller" else map_busy(wait),
                                headers={"retry-after": str(max(1, math.ceil(wait)))})
        declared = request.headers.get("content-length", "")
        if declared.isdigit() and (len(declared) > 9 or int(declared) > BODY_MAX):
            return JSONResponse(status_code=413, content=TOO_LARGE)
        raw = await request.body()
        if len(raw) > BODY_MAX:
            return JSONResponse(status_code=413, content=TOO_LARGE)
        try:
            body = json.loads(raw)
        except (ValueError, RecursionError):
            body = None
        problem, args = shape(body)
        if problem:
            return JSONResponse(status_code=problem[0], content=problem[1])
        settings = config()
        if settings is None:
            load_env()
            settings = config()
        if settings is None:
            return JSONResponse(status_code=503, content=UNAVAILABLE)
        if reportable is not None and not await run_in_threadpool(reportable, args["lat"], args["lng"]):
            return JSONResponse(status_code=422, content=NOT_HERE)
        if area_of is not None:
            args = await run_in_threadpool(with_area, area_of, args)
        status, content = await run_in_threadpool(send, args, settings)
        return JSONResponse(status_code=status, content=content)

    @router.post("/map/save")
    async def map_save(request: Request):
        """A live-map save: 200 {"id"}, 400 for a malformed body, 413 over BODY_MAX, 422 when the map refuses it or no
        report can be written for its place, 429 when this caller or the map is busy, 503 when the map is not set up or
        did not answer."""
        return await handle(request, "save", save_args, save, area_of, reportable)

    @router.post("/map/confirm")
    async def map_confirm(request: Request):
        """A +1 on a live-map report: 200 {"confirmations"}, 404 when the report is not on the map, otherwise as
        /map/save, but with no place to check. A repeat with the same request_id answers the same count."""
        return await handle(request, "confirm", confirm_args, confirm)

    return router
