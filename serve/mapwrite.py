"""Live-map writes for the app (#251). POST /map/save and POST /map/confirm reach Convex only through here, and only
with MAP_WRITE_KEY, a key the app never holds. So the Convex URL that ships in the app bundle can no longer write on
its own: Convex's public apiSave and apiConfirm refuse any call without the key (convex/functions/reports.ts). The
API's per-client token buckets (ClientRateLimit in serve/app.py) run before these handlers, and Convex keeps its one
global window as a backstop.

MAP_CONVEX_URL is the deployment's https://<name>.convex.cloud address and MAP_WRITE_KEY its write key, 32 to 256
characters. Both are read at request time. Without both, or with either malformed, the routes answer 503
map_unavailable and nothing is sent. A save forwards only the fields Convex stores: no address and no title, even if
the app sends them. The call goes to <MAP_CONVEX_URL>/api/mutation with no proxy and no redirect, and its answer is
read up to RESPONSE_MAX bytes. Convex answers a function error with HTTP 560 and {"status": "error", "errorData"}
(convex/browser http_client STATUS_CODE_UDF_FAILED). Nothing about a request is logged but an error's class."""
import json
import logging
import math
import os
import re
import urllib.error
import urllib.request

log = logging.getLogger("snap311")

CONVEX_URL_RE = re.compile(r"https://[a-z]+(?:-[a-z]+)+-\d+\.convex\.cloud")
KEY_MIN = 32
KEY_MAX = 256
TIMEOUT_S = 10
RESPONSE_MAX = 64 * 1024
UDF_FAILED = 560
ID_RE = re.compile(r"[a-z0-9]{16,64}")

TEXT_FIELDS = {"category": 32, "display_name": 80, "agency": 80, "language": 35, "model_label": 32,
               "model_version": 128}
OPTIONAL_TEXT = {"submitted_label": 32, "jurisdiction": 16}
CHOICES = {"location_source": {"photo", "gps", "typed"}, "chosen_by": {"model", "resident"}}
AUTHORITY_GROUPS = {"streets", "traffic", "water_sewer", "cleanliness", "other"}
DROPPED = {"address", "title_en"}
KNOWN = set(TEXT_FIELDS) | set(OPTIONAL_TEXT) | set(CHOICES) | DROPPED | {
    "lat", "lng", "confidence", "agrees_with_classifier", "city_open_nearby", "authority_group"}

UNAVAILABLE = {"error": "map_unavailable", "detail": "the live map is unavailable"}
BUSY = {"error": "rate_limited", "detail": "the map is busy, try again in a minute"}
NOT_MAPPED = {"error": "encampment_not_mapped", "detail": "encampment reports are not put on the map"}
REJECTED = {"error": "map_rejected", "detail": "the map did not accept this report"}
NOT_FOUND = {"error": "not_found", "detail": "that report is not on the map"}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def config():
    """(url, key) when both are set and well formed, else None."""
    url = (os.environ.get("MAP_CONVEX_URL") or "").strip().rstrip("/")
    key = os.environ.get("MAP_WRITE_KEY") or ""
    if not CONVEX_URL_RE.fullmatch(url) or not KEY_MIN <= len(key) <= KEY_MAX:
        return None
    return url, key


def ready():
    return config() is not None


def _bad(detail):
    return 400, {"error": "bad_request", "detail": detail}


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def save_args(body):
    """(None, args to forward) for a well-formed save, else ((status, content), None). Shape only: Convex checks
    the category, the work group and the rest again."""
    if not isinstance(body, dict):
        return _bad("send a JSON object"), None
    unknown = sorted(set(body) - KNOWN)
    if unknown:
        return _bad(f"unknown field {unknown[0][:32]!r}"), None
    args = {}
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
        if body.get(name) not in allowed:
            return _bad(f"{name} must be one of {', '.join(sorted(allowed))}"), None
        args[name] = body[name]
    lat, lng = body.get("lat"), body.get("lng")
    if not (_number(lat) and _number(lng) and abs(lat) <= 90 and abs(lng) <= 180):
        return _bad("lat and lng must be numbers in range"), None
    args["lat"], args["lng"] = float(lat), float(lng)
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
        if body["authority_group"] not in AUTHORITY_GROUPS:
            return _bad("authority_group is not a work group"), None
        args["authority_group"] = body["authority_group"]
    return None, args


def _call(path, args):
    """(status, content) for one Convex mutation call with the write key added, or the error to answer."""
    settings = config()
    if settings is None:
        return 503, UNAVAILABLE
    url, key = settings
    payload = json.dumps({"path": path, "args": {**args, "key": key}, "format": "json"}).encode()
    request = urllib.request.Request(f"{url}/api/mutation", data=payload, method="POST",
                                     headers={"content-type": "application/json", "accept": "application/json"})
    try:
        with _opener.open(request, timeout=TIMEOUT_S) as response:
            status, raw = response.status, response.read(RESPONSE_MAX + 1)
    except urllib.error.HTTPError as e:
        status = e.code
        try:
            raw = e.read(RESPONSE_MAX + 1) if status == UDF_FAILED else b""
        except Exception:
            raw = b""
        finally:
            e.close()
    except Exception as e:
        log.warning("map write failed: %s", type(e).__name__)
        return 503, UNAVAILABLE
    if status not in (200, UDF_FAILED) or len(raw) > RESPONSE_MAX:
        log.warning("map write failed: HTTP %s", status if status not in (200, UDF_FAILED) else "body too large")
        return 503, UNAVAILABLE
    try:
        answer = json.loads(raw)
    except ValueError:
        log.warning("map write failed: unreadable answer")
        return 503, UNAVAILABLE
    if not isinstance(answer, dict):
        log.warning("map write failed: unreadable answer")
        return 503, UNAVAILABLE
    if answer.get("status") == "success":
        return 200, {"value": answer.get("value")}
    data = answer.get("errorData")
    if data == "rate_limited":
        return 429, BUSY
    if data == "encampment_not_mapped":
        return 422, NOT_MAPPED
    if data == "report not found":
        return 404, NOT_FOUND
    if data == "map_writes_closed":
        log.warning("map write failed: the deployment refused the write key")
        return 503, UNAVAILABLE
    return 422, REJECTED


def save(body):
    problem, args = save_args(body)
    if problem:
        return problem
    status, content = _call("reports:apiSave", args)
    if status != 200:
        return status, content
    value = content["value"]
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        log.warning("map write failed: unexpected answer")
        return 503, UNAVAILABLE
    return 200, {"id": value}


def confirm(body):
    if not isinstance(body, dict) or set(body) != {"id"}:
        return _bad("send {\"id\": ...} and nothing else")
    report_id = body["id"]
    if not isinstance(report_id, str) or not ID_RE.fullmatch(report_id):
        return _bad("id is not a map report id")
    status, content = _call("reports:apiConfirm", {"id": report_id})
    if status != 200:
        return status, content
    value = content["value"]
    if not _number(value) or value < 1:
        log.warning("map write failed: unexpected answer")
        return 503, UNAVAILABLE
    return 200, {"confirmations": int(value)}
