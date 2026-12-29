"""B3b: city context behind GET /context?label=&lat=&lng= (A's serve/app.py calls `get_context`).

    from serve.citydata import get_context
    body = get_context("pavement_defect", 37.8012, -122.4477)   # contracts/context.response.schema.json

- **Already reported?** one live SoQL query to DataSF (vw6y-z8j6): the class's `sf311_filter`,
  within_circle(point, lat, lng, 75 m), status Open, filed in the last 30 days. distance_m is
  computed here; the 5 newest are returned. 5 s for the whole query; on any failure or timeout nearby_open = []
  and nearby_checked = false, so an empty list is never read as "none nearby".
- **Fix time:** median and p75 days-to-close per class over the last 12 months citywide, plus a
  per-supervisor-district version where n >= 30, cached in serve/cache/fix_times.json (gitignored,
  24 h TTL). **Requests never query for it:** `get_context` reads the cache (stale is fine), falls
  back to docs/evidence/city_context_stats.json, and refreshes a missing/stale class in a background
  thread. `warm_cache()` (A's app calls it at startup) or `--warm` fills all 17 classes in ~10 s. A failed
  background refresh of a class waits REFRESH_BACKOFF_S before the next, doubling with each failure in a row up
  to REFRESH_BACKOFF_MAX_S; a success clears the wait.
- Times: DataSF timestamps are naive Pacific; all "now" comparisons use America/Los_Angeles.
- **Address:** the nearest city-record address within 40 m, any category.
- **Requests:** a redirect is followed only to https on DataSF's own host, with no user part, so the app token
  never goes anywhere else, and the redirect's own body is never read. An answer over MAX_RESPONSE_BYTES
  (MAX_STATS_RESPONSE_BYTES for the fix-time page) is refused unread. Each query's timeout is wall-clock time for
  all of it: the name lookup, connect, TLS handshake, redirects and every read. A watchdog shuts its sockets down at
  the deadline, so a DataSF that trickles or stalls at any stage cannot hold a thread or a socket past it.
- Read-only. Never calls any SF 311 write endpoint.
- SNAP311_SF_API_URL replaces API for a test or review server, only with an https URL on a loopback address
  (serve/overrides.py); any other value is ignored. The app token goes only to OFFICIAL_API.

Warm the cache at startup:  python -m serve.citydata --warm
Try one point:              python -m serve.citydata --label pavement_defect --lat 37.8012 --lng -122.4477
"""
from __future__ import annotations

import argparse
import contextlib
import functools
import http.client
import json
import logging
import math
import os
import queue
import socket
import sys
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from serve import overrides, warmup

ROOT = Path(__file__).resolve().parent.parent
OFFICIAL_API = "https://data.sf.gov/resource/vw6y-z8j6.json"
API = overrides.url("SNAP311_SF_API_URL", OFFICIAL_API, "sf")
CATEGORIES_PATH = ROOT / "contracts" / "categories.json"
EVIDENCE_PATH = ROOT / "docs" / "evidence" / "city_context_stats.json"
CACHE_PATH = Path(__file__).resolve().parent / "cache" / "fix_times.json"

RADIUS_M = 75
NEARBY_DAYS = 30
NEARBY_MAX = 5
ADDRESS_RADIUS_M = 40
FIX_WINDOW_DAYS = 365
FIX_PAGE = 50000
DISTRICT_MIN_N = 30
CACHE_TTL_S = 24 * 3600
TIMEOUT_LIVE_S = 5
TIMEOUT_STATS_S = 120
DNS_SLOTS = 16
REFRESH_BACKOFF_S = 30
REFRESH_BACKOFF_MAX_S = 600
MAX_RESPONSE_BYTES = 1_000_000
MAX_STATS_RESPONSE_BYTES = 16_000_000
NO_ADDRESS = "Not associated with a specific address"

CATEGORIES = json.loads(CATEGORIES_PATH.read_text(encoding="utf-8"))["classes"]
FILTER = {c["label"]: c["sf311_filter"] for c in CATEGORIES}
_HOSTNAME = urllib.parse.urlsplit(API).hostname
_PORT = urllib.parse.urlsplit(API).port or 443
_lock = threading.Lock()
_dns_slots = threading.BoundedSemaphore(DNS_SLOTS)
_caller = threading.local()
_getaddrinfo = socket.getaddrinfo
_new_socket = socket.socket
_clock = time.monotonic
log = logging.getLogger("snap311")


# ----------------------------------------------------------------------------
# SoQL
# ----------------------------------------------------------------------------
def _ssl_context():
    """Default TLS context, with certifi's CA bundle when the system store is missing one
    (stock Windows Python; the Linux GPU box is fine either way)."""
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


_SSL = _ssl_context()


class _Watchdog:
    """One per _soql call. At the deadline it shuts down every socket the call opened, so a connect, TLS handshake
    or read blocked in another thread returns at once, whatever DataSF is doing."""

    def __init__(self, seconds: float):
        self.seconds = seconds
        self.end = time.monotonic() + seconds
        self.expired = threading.Event()
        self._lock = threading.Lock()
        self._socks: list[socket.socket] = []
        self._timer = threading.Timer(max(seconds, 0), self._fire)
        self._timer.daemon = True
        self._timer.name = "sf-watchdog"
        self._timer.start()

    def left(self) -> float:
        return self.end - time.monotonic()

    def budget(self) -> float:
        """Seconds left before the deadline; TimeoutError once it has passed."""
        left = self.left()
        if left <= 0 or self.expired.is_set():
            raise TimeoutError(f"sf: DataSF took longer than {self.seconds} s")
        return left

    @staticmethod
    def _kill(sock: socket.socket) -> None:
        try:
            socket.socket.shutdown(sock, socket.SHUT_RDWR)
        except (OSError, ValueError):
            pass

    def track(self, sock: socket.socket) -> None:
        with self._lock:
            self._socks.append(sock)
            late = self.expired.is_set()
        if late:
            self._kill(sock)

    def untrack(self, sock: socket.socket) -> None:
        with self._lock:
            if sock in self._socks:
                self._socks.remove(sock)

    def _fire(self) -> None:
        with self._lock:
            self.expired.set()
            socks = list(self._socks)
        for sock in socks:
            self._kill(sock)

    def close(self) -> None:
        self._timer.cancel()
        self._timer.join()


@contextlib.contextmanager
def dns_pool(slots: threading.BoundedSemaphore):
    """Inside the block, a name lookup made by this thread holds one of slots instead of one of DNS_SLOTS, until the
    lookup ends. serve/area_name.py uses it, so that its lookups can't take the slots /context needs."""
    _caller.dns_slots = slots
    try:
        yield
    finally:
        _caller.dns_slots = None


def _resolve(host: str, port: int, dog: _Watchdog) -> list:
    """getaddrinfo in a helper thread, waited on until the deadline. A lookup cannot be cancelled: one that outlives
    the deadline keeps its helper and one of DNS_SLOTS (or of the caller's own dns_pool) until it ends, and a lookup
    that finds every slot held fails at once."""
    slots = getattr(_caller, "dns_slots", None) or _dns_slots
    budget = dog.budget()
    if not slots.acquire(blocking=False):
        raise socket.gaierror(socket.EAI_AGAIN,
                              f"sf: every slot of this DNS pool holds a name lookup of {host} still in flight")
    done = threading.Event()
    box: dict[str, Any] = {}

    def run() -> None:
        try:
            box["infos"] = _getaddrinfo(host, port, 0, socket.SOCK_STREAM)
        except BaseException as e:
            box["error"] = e
        finally:
            slots.release()
            done.set()

    try:
        threading.Thread(target=run, name="sf-dns", daemon=True).start()
    except BaseException:
        slots.release()
        raise
    if not done.wait(budget):
        raise TimeoutError(f"sf: the name lookup of {host} took longer than {dog.seconds} s")
    if "error" in box:
        raise box["error"]
    return box["infos"]


def _connect(host: str, port: int, dog: _Watchdog) -> socket.socket:
    """A TCP connection to host, its name lookup and every connect attempt inside the deadline. The socket stays
    tracked, so the watchdog can shut it down."""
    last: OSError | None = None
    for family, kind, proto, _, addr in _resolve(host, port, dog):
        budget = dog.budget()
        sock = _new_socket(family, kind, proto)
        dog.track(sock)
        try:
            sock.settimeout(budget)
            sock.connect(addr)
        except OSError as e:
            dog.untrack(sock)
            sock.close()
            last = e
            continue
        except BaseException:
            dog.untrack(sock)
            sock.close()
            raise
        return sock
    raise last or OSError(f"sf: no address for {host}")


class _TrackedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, host, *, dog: _Watchdog, **kwargs):
        super().__init__(host, **kwargs)
        self._dog = dog

    def connect(self) -> None:
        self.sock = _connect(self.host, self.port, self._dog)
        if self._tunnel_host:
            self._tunnel()


class _TrackedHTTPSConnection(http.client.HTTPSConnection):
    """Connect, proxy tunnel and TLS handshake on a socket the watchdog tracks, the handshake after the TLS socket
    is tracked in place of the plain one."""

    def __init__(self, host, *, dog: _Watchdog, **kwargs):
        super().__init__(host, **kwargs)
        self._dog = dog

    def connect(self) -> None:
        dog = self._dog
        sock = _connect(self.host, self.port, dog)
        try:
            if self._tunnel_host:
                self.sock = sock
                self._tunnel()
            tls = self._context.wrap_socket(sock, server_hostname=self._tunnel_host or self.host,
                                            do_handshake_on_connect=False)
        except BaseException:
            self.sock = None
            dog.untrack(sock)
            sock.close()
            raise
        dog.track(tls)
        dog.untrack(sock)
        self.sock = tls
        tls.settimeout(dog.budget())
        tls.do_handshake()


def _watchdog_of(req) -> _Watchdog:
    dog = getattr(req, "watchdog", None)
    if dog is None:
        raise ValueError("sf: every request to DataSF carries a watchdog")
    return dog


class _TrackedHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(functools.partial(_TrackedHTTPConnection, dog=_watchdog_of(req)), req)


class _TrackedHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(functools.partial(_TrackedHTTPSConnection, dog=_watchdog_of(req)), req,
                            context=self._context)


class _SameHostRedirect(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to https on DataSF's own host and port, with no user part (overrides.has_userinfo),
    under the same watchdog. Any other is refused before a request is made, so the app token is never sent there,
    and urllib raises HTTPError. A followed redirect's response is closed before urllib would read its body, which
    it reads whole, without a cap."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        parts = urllib.parse.urlsplit(target)
        try:
            port = parts.port or 443
        except ValueError:
            port = None
        if parts.scheme != "https" or parts.hostname != _HOSTNAME or port != _PORT or overrides.has_userinfo(parts):
            log.warning("sf: refused a redirect from %s to %s://%s", _HOSTNAME, parts.scheme, parts.hostname)
            return None
        new = super().redirect_request(req, fp, code, msg, headers, target)
        if new is not None:
            new.watchdog = getattr(req, "watchdog", None)
            if fp is not None:
                fp.close()
        return new


def _build_opener(context) -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(_TrackedHTTPHandler(), _TrackedHTTPSHandler(context=context),
                                       _SameHostRedirect())


_OPENER = _build_opener(_SSL)


def _urlopen(req: urllib.request.Request, timeout: float):
    return _OPENER.open(req, timeout=timeout)


def _soql(params: dict[str, Any], timeout: float) -> list[dict[str, Any]]:
    """GET one page from DataSF, at most MAX_RESPONSE_BYTES, or MAX_STATS_RESPONSE_BYTES for the fix-time page.
    timeout is wall-clock seconds for the whole call; an answer that lands after the watchdog fired is refused.
    Every query leaves its URL, with the point in it, in urllib.parse's cache of split URLs, so that is cleared.
    urllib.parse.clear_cache is undocumented: recheck it when Python is upgraded.
    Separated so tests can monkeypatch it."""
    headers = {"User-Agent": "calhacks-snap311-context"}
    token = os.environ.get("SODA_APP_TOKEN")
    if token and API == OFFICIAL_API:
        headers["X-App-Token"] = token
    cap = MAX_STATS_RESPONSE_BYTES if params.get("$limit") == FIX_PAGE else MAX_RESPONSE_BYTES
    dog = _Watchdog(timeout)
    try:
        req = urllib.request.Request(f"{API}?{urllib.parse.urlencode(params)}", headers=headers)
        req.watchdog = dog
        with _urlopen(req, timeout) as r:
            body = r.read(cap + 1)
        if dog.expired.is_set():
            raise TimeoutError(f"sf: DataSF took longer than {timeout} s")
    except Exception as e:
        late = dog.expired.is_set() or dog.left() <= 0 or isinstance(getattr(e, "reason", None), TimeoutError)
        if late and not isinstance(e, TimeoutError):
            raise TimeoutError(f"sf: DataSF took longer than {timeout} s") from e
        raise
    finally:
        dog.close()
        urllib.parse.clear_cache()
    if len(body) > cap:
        raise ValueError(f"DataSF answer is larger than {cap} bytes")
    rows = json.loads(body)
    if not isinstance(rows, list):
        raise ValueError(f"DataSF returned {type(rows).__name__}, not rows")
    return rows


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


def _parse_ts(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s[:19])
    except ValueError:
        return None


def _now() -> datetime:
    """DataSF timestamps are naive Pacific local times; compare in the same frame whatever the box's TZ."""
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("America/Los_Angeles")).replace(tzinfo=None)
    except Exception:  # no tz database (rare): fall back to system local time
        return datetime.now()


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _check_label(label: str) -> None:
    if label not in FILTER:
        raise ValueError(f"unknown label {label!r}; see contracts/categories.json")


# ----------------------------------------------------------------------------
# already reported?
# ----------------------------------------------------------------------------
def nearby_open(label: str, lat: float, lng: float, radius_m: int = RADIUS_M, days: int = NEARBY_DAYS,
                timeout: float = TIMEOUT_LIVE_S) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(contract items newest-first, max 5; raw rows). Raises on network failure (caller catches)."""
    _check_label(label)
    since = _iso(_now() - timedelta(days=days))
    where = (f"({FILTER[label]}) AND within_circle(point, {lat:.6f}, {lng:.6f}, {radius_m}) "
             f"AND status_description='Open' AND requested_datetime >= '{since}'")
    rows = _soql({"$select": "service_request_id,requested_datetime,status_description,address,lat,long,"
                             "supervisor_district,data_as_of",
                  "$where": where, "$order": "requested_datetime DESC", "$limit": 50}, timeout)
    now = _now()
    items = []
    for r in rows:
        try:
            rlat, rlng = float(r["lat"]), float(r["long"])
        except (KeyError, TypeError, ValueError):
            continue
        ts = _parse_ts(r.get("requested_datetime"))
        if ts is None:
            continue
        d = haversine_m(lat, lng, rlat, rlng)
        if d > radius_m + 1:  # DataSF already filtered; guard against point/lat-long drift
            continue
        addr = r.get("address")
        items.append({
            "service_request_id": str(r["service_request_id"]),
            "distance_m": round(d, 1),
            "requested_at": _iso(ts),
            "days_open": round(max((now - ts).total_seconds() / 86400, 0.0), 2),
            "status": str(r.get("status_description") or "Open"),
            "address": None if not addr or addr == NO_ADDRESS else addr,
        })
    items.sort(key=lambda x: x["requested_at"], reverse=True)
    return items[:NEARBY_MAX], rows


def nearest_address(lat: float, lng: float, radius_m: int = ADDRESS_RADIUS_M,
                    timeout: float = TIMEOUT_LIVE_S) -> tuple[str | None, str | None, list[dict[str, Any]]]:
    """(address, supervisor_district, raw rows) of the nearest city record with a street address."""
    where = (f"within_circle(point, {lat:.6f}, {lng:.6f}, {radius_m}) AND address IS NOT NULL "
             f"AND address != '{NO_ADDRESS}'")
    rows = _soql({"$select": "address,lat,long,supervisor_district,data_as_of", "$where": where,
                  "$order": "requested_datetime DESC", "$limit": 25}, timeout)
    best, best_d, district = None, float("inf"), None
    for r in rows:
        try:
            d = haversine_m(lat, lng, float(r["lat"]), float(r["long"]))
        except (KeyError, TypeError, ValueError):
            continue
        if d < best_d and r.get("address"):
            best, best_d, district = r["address"], d, r.get("supervisor_district")
    return best, (str(int(float(district))) if district not in (None, "") else None), rows


# ----------------------------------------------------------------------------
# fix times
# ----------------------------------------------------------------------------
def _percentiles(days: list[float]) -> tuple[float, float]:
    s = sorted(days)
    n = len(s)

    def q(p: float) -> float:
        if n == 1:
            return s[0]
        k = (n - 1) * p
        lo, hi = math.floor(k), math.ceil(k)
        return s[lo] + (s[hi] - s[lo]) * (k - lo)

    return round(q(0.5), 2), round(q(0.75), 2)


def compute_fix_times(label: str, timeout: float = TIMEOUT_STATS_S) -> dict[str, Any]:
    """Days to close for cases of this class filed in the last 12 months (one page of up to
    50k most-recent closed cases), citywide and per supervisor district (n >= 30)."""
    _check_label(label)
    since = _iso(_now() - timedelta(days=FIX_WINDOW_DAYS))
    rows = _soql({"$select": "requested_datetime,closed_date,supervisor_district",
                  "$where": f"({FILTER[label]}) AND requested_datetime >= '{since}' AND closed_date IS NOT NULL",
                  "$order": "requested_datetime DESC", "$limit": FIX_PAGE}, timeout)
    city: list[float] = []
    by_d: dict[str, list[float]] = {}
    for r in rows:
        a, b = _parse_ts(r.get("requested_datetime")), _parse_ts(r.get("closed_date"))
        if a is None or b is None or b < a:
            continue
        d = (b - a).total_seconds() / 86400
        city.append(d)
        dist = r.get("supervisor_district")
        if dist not in (None, ""):
            by_d.setdefault(str(int(float(dist))), []).append(d)
    capped = len(rows) >= FIX_PAGE
    scope = "citywide, last 12 months" + (f" (most recent {FIX_PAGE:,} cases)" if capped else "")
    out: dict[str, Any] = {"computed": _iso(_now()), "window_start": since, "capped": capped}
    if city:
        med, p75 = _percentiles(city)
        out["citywide"] = {"median_days": med, "p75_days": p75, "n": len(city), "scope": scope}
    out["districts"] = {}
    for dist, v in by_d.items():
        if len(v) >= DISTRICT_MIN_N:
            med, p75 = _percentiles(v)
            out["districts"][dist] = {"median_days": med, "p75_days": p75, "n": len(v),
                                      "scope": f"District {dist}, last 12 months"}
    return out


def _load_cache() -> dict[str, Any]:
    try:
        return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save_cache(cache: dict[str, Any]) -> None:
    try:
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(json.dumps(cache, indent=1) + "\n", encoding="utf-8")
    except OSError:
        pass


def _evidence_fallback(label: str) -> dict[str, Any] | None:
    try:
        ev = json.loads(EVIDENCE_PATH.read_text(encoding="utf-8"))["per_class"][label]
    except (OSError, ValueError, KeyError):
        return None
    if ev.get("median_days_to_close") is None:
        return None
    return {"median_days": float(ev["median_days_to_close"]), "p75_days": float(ev["p75_days_to_close"]),
            "n": int(ev["new_reports"]), "scope": "citywide, 2025-06 sample (cached evidence)"}


_inflight: set[str] = set()
_backoff: dict[str, tuple[int, float]] = {}


def _refresh(label: str) -> dict[str, Any] | None:
    """Compute and cache the fix times for one label (network). Returns the entry or None."""
    try:
        entry = compute_fix_times(label)
    except Exception:
        return None
    with _lock:
        cache = _load_cache()
        cache[label] = entry
        _save_cache(cache)
    return entry


def _spawn(fn, name: str) -> None:
    threading.Thread(target=fn, name=name, daemon=True).start()


def _refresh_async(label: str) -> None:
    """Kick off one background refresh per label; never blocks the caller. After a failed refresh the label waits
    REFRESH_BACKOFF_S, doubling with each failure in a row up to REFRESH_BACKOFF_MAX_S, before it is tried again,
    and a success clears the wait. A refresh that cannot be started counts as failed and never leaves the label
    in flight."""
    inflight, backoff = _inflight, _backoff
    with _lock:
        if label in inflight or _clock() < backoff.get(label, (0, 0.0))[1]:
            return
        inflight.add(label)

    def settle(ok: bool) -> None:
        with _lock:
            inflight.discard(label)
            if ok:
                backoff.pop(label, None)
            else:
                failures = backoff.get(label, (0, 0.0))[0] + 1
                delay = min(REFRESH_BACKOFF_S * 2 ** min(failures - 1, 16), REFRESH_BACKOFF_MAX_S)
                backoff[label] = (failures, _clock() + delay)

    def run():
        ok = False
        try:
            ok = _refresh(label) is not None
        finally:
            settle(ok)

    started = False
    try:
        _spawn(run, f"fixtime-{label}")
        started = True
    finally:
        if not started:
            settle(False)


def fix_time(label: str, district: str | None = None, allow_network: bool = False) -> dict[str, Any] | None:
    """Contract `fix_time` object for the label (district version when available), or None.

    Never touches the network unless allow_network=True (only warm_cache / the CLI do). On a cold or
    stale cache it returns the stale entry or the evidence fallback immediately and refreshes in the
    background, so a request is never stuck behind a 50k-row DataSF query."""
    _check_label(label)
    with _lock:
        cache = _load_cache()
    entry = cache.get(label)
    computed = _parse_ts(entry.get("computed")) if entry else None
    fresh = bool(computed) and (_now() - computed).total_seconds() < CACHE_TTL_S
    if not fresh:
        if allow_network:
            entry = _refresh(label) or entry  # keep a stale entry over nothing
        else:
            _refresh_async(label)
    if not entry:
        return _evidence_fallback(label)
    if district and district in entry.get("districts", {}):
        return dict(entry["districts"][district])
    return dict(entry["citywide"]) if entry.get("citywide") else _evidence_fallback(label)


def warm_cache(labels: list[str] | None = None, workers: int = 4) -> dict[str, Any]:
    """Every label's fix times, workers at a time, saved together. A label that fails fails the whole warm-up. After it,
    or once warmup.stop is set, no further label is asked, and nothing is saved.

    The threads are plain daemons and not a ThreadPoolExecutor's, because Python waits at exit for every thread of a
    pool, and for every label still in its queue. With a DataSF that didn't answer, a server that had been told to stop
    stayed for minutes, up to TIMEOUT_STATS_S for each label (issue #369)."""
    labels = labels or list(FILTER)
    stop = warmup.stop
    waiting: queue.SimpleQueue[str] = queue.SimpleQueue()
    for label in labels:
        waiting.put(label)
    done: dict[str, dict[str, Any]] = {}
    failed: dict[str, Exception] = {}

    def work() -> None:
        while not failed and not stop.is_set():
            try:
                label = waiting.get_nowait()
            except queue.Empty:
                return
            try:
                done[label] = compute_fix_times(label)
            except Exception as e:
                failed[label] = e

    threads = [threading.Thread(target=warmup.part(work), name="sf-warm-up", daemon=True) for _ in range(workers)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    if failed:
        raise next(failed[label] for label in labels if label in failed)
    if stop.is_set():
        return {}
    results = {label: done[label] for label in labels}
    with _lock:
        cache = _load_cache()
        cache.update(results)
        _save_cache(cache)
    return results


# ----------------------------------------------------------------------------
# the endpoint body
# ----------------------------------------------------------------------------
def get_context(label: str, lat: float, lng: float) -> dict[str, Any]:
    """Body of GET /context. Never raises for network trouble: nearby_open=[] with nearby_checked=False,
    fix_time from cache or evidence."""
    _check_label(label)
    lat, lng = float(lat), float(lng)
    rows_seen: list[dict[str, Any]] = []
    nearby: list[dict[str, Any]] = []
    checked = threading.Event()
    address, district = None, None

    def _nearby():
        nonlocal nearby
        try:
            nearby, raw = nearby_open(label, lat, lng, timeout=TIMEOUT_LIVE_S)
            rows_seen.extend(raw)
            checked.set()
        except Exception:
            nearby = []

    def _addr():
        nonlocal address, district
        try:
            address, district, raw = nearest_address(lat, lng, timeout=TIMEOUT_LIVE_S)
            rows_seen.extend(raw)
        except Exception:
            address, district = None, None

    t1 = threading.Thread(target=_nearby, name="sf-nearby", daemon=True)
    t2 = threading.Thread(target=_addr, name="sf-address", daemon=True)
    t1.start(); t2.start(); t1.join(TIMEOUT_LIVE_S + 1); t2.join(TIMEOUT_LIVE_S + 1)
    nearby_checked = checked.is_set()
    ft = fix_time(label, district, allow_network=False)  # cache / evidence only; never a 50k-row query in a request
    data_as_of = max((r.get("data_as_of") or "" for r in list(rows_seen)), default="") or _iso(_now())
    return {
        "label": label,
        "address": address,
        "nearby_open": nearby if nearby_checked else [],
        "nearby_checked": nearby_checked,
        "fix_time": ft,
        "data_as_of": data_as_of[:19],
    }


def unchecked_context(label: str) -> dict[str, Any]:
    """get_context's body when neither DataSF query answers, without making them: nearby_checked False, the cached
    fix time and the time now. serve/app.py answers it when every SF slot is taken."""
    _check_label(label)
    return {
        "label": label,
        "address": None,
        "nearby_open": [],
        "nearby_checked": False,
        "fix_time": fix_time(label, None, allow_network=False),
        "data_as_of": _iso(_now()),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--warm", action="store_true", help="precompute fix times for all 17 classes")
    ap.add_argument("--label")
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lng", type=float)
    args = ap.parse_args()
    if args.warm:
        t0 = time.time()
        res = warm_cache()
        for l, v in res.items():
            c = v.get("citywide", {})
            print(f"{l:20s} n={c.get('n', 0):6d} median={c.get('median_days')}d p75={c.get('p75_days')}d "
                  f"districts(n>=30)={len(v.get('districts', {}))}")
        print(f"cached to {CACHE_PATH} in {time.time() - t0:.0f}s")
    if args.label:
        t0 = time.time()
        body = get_context(args.label, args.lat, args.lng)
        print(json.dumps(body, indent=2))
        print(f"({(time.time() - t0) * 1000:.0f} ms)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
