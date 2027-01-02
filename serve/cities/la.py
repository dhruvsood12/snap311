"""Los Angeles: MyLA311 open data through SODA, per contracts/jurisdictions/la.json (live_check).

Datasets: MyLA311 publishes one cases dataset per calendar year. The pack names `dataset`, the dataset of
`dataset_year`; `next_year_dataset`, the year after's, null until its id is known; and `history_dataset`, last
year's. The year comes from the clock and the pack, never from the data.

A year without its own dataset, as from January 1 until the city publishes the new one and the pack names it: while
the NEARBY_DAYS window still reaches into last year (Jan 1 to Jan 30), the open check reads last year's dataset
alone. An open case found there is shown. An empty answer is unchecked, never none, because a case of this year would
be missing from it. From Jan 31 the open check asks nothing and is unchecked. The app tells this state by
data_as_of, which is then in last year, while requested_at plus days_open is the server's clock.

Put the new id into the pack only once that dataset goes back to January 1 and its newest record is from the new year
and less than STALE_DATA_DAYS old. Until then last year's dataset does more. From then on it no longer answers alone,
so an empty or older new one turns every open check off, and last year's open cases disappear. Nothing here can see
that a dataset starts late: with a first record from January 10, an empty answer would count although the cases before
it are missing.

Open check: a lat/lng box on the geolocation columns (the point column is empty, so never within_circle), then
haversine within RADIUS_M, last NEARBY_DAYS days, the pack's open statuses. "Reported" counts as open only while
closeddate is null: the city sets closeddate on a case it refers on. It reads this year's dataset, and also
history_dataset while the NEARBY_DAYS window starts before Jan 1 (Jan 1 to Jan 30), merged by case id; either
failing answers unchecked. It runs only when this year's dataset's newest record is known, not after now and less
than STALE_DATA_DAYS old. Last year's dataset alone can never pass that rule, so its age is measured at the end of
its year instead: its newest record before Jan 1 must be from that year's last STALE_DATA_DAYS day(s), Dec 31. A
record in it dated this year is not looked at for that (_newest_bound). The rule shows that the dataset ran to the
end of the year. It doesn't show that the city still updates it.
At most LIVE_SLOTS checks are in flight, and a request waits at most LIVE_JOIN_S for one. The whole lookup, DNS,
connect, TLS and every read of both queries included, ends within TIMEOUT_LIVE_S of wall time, so a slot is free
again by then. Otherwise, or on any failure, the body is unchecked.

Fix time: whole-day histograms of Closed cases from this year's dataset and history_dataset, last 12 months,
computed off the request path and cached in CACHE_PATH. A request only reads the cache. In a year the pack has no
dataset for, history_dataset alone answers, and the scope says so.

SNAP311_LA_API_URL replaces HOST for a test or review server, only with an https URL on a loopback address
(serve/overrides.py); any other value is ignored. The app token goes only to OFFICIAL_HOST.

Every failure, of the open check, a refresh or the warm-up, is logged by serve.logfilter.error_classes only: its
classes and any HTTP status ("HTTPError (HTTP 503)"), never its message, which can carry a SODA URL with the point in
its query.

Known limits:
- data_as_of is the newest record's createddate (LA local time) in this year's dataset or, when the pack has none
  for this year, in the newest dataset it has for an earlier year. On a cold start, until the first newest-record
  lookup lands, the body is unchecked and data_as_of is the server's clock.
- Behind an HTTPS proxy (from the environment, or the macOS system settings, read when this module loads), the
  connection goes through a CONNECT tunnel to the proxy, inside the same deadline.
- Cases without coordinates cannot be found by the open check: 915 of 17,046 graffiti cases (about 5%) in the
  30 days to 2026-12-17, and at most 6 per type for the other live types (docs/evidence/v2/la_mapping_check.json).
- The box is sized at 111,320 m per degree, haversine at R = 6,371 km, so the box reaches about 74.92 m north,
  south, east and west of the point: a case between 74.92 m and 75 m along those lines is missed.
- In January the open check trusts that the city still updates last year's dataset: a December case closed in
  January is only right there if it does. This is not measured. A hint against it, from one day
  (docs/evidence/v2/la_mapping_check.json, 2026-12-17): 94,721 of the 2025 dataset's 1,740,712 cases (5.4%) still
  had a status that reads as open, against 102,207 of 2,280,976 (4.5%) in the 2026 one.
- The 2025 dataset's newest record was from 2025-12-31 12:59:54 and the 2026 one starts on 2026-01-01 00:00:31 (same
  file). If that repeats, cases from the afternoon of Dec 31 are in neither dataset, and until Jan 30 an empty answer
  can miss one.
- A hung DNS lookup cannot be cancelled: its thread runs on, holding one of DNS_SLOTS, and a lookup that finds
  every DNS slot held fails at once. serve/area_name.py's lookups have a pool of their own (dns_pool).
"""
from __future__ import annotations

import contextlib
import functools
import http.client
import io
import json
import logging
import math
import os
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from serve import logfilter, overrides, packs, warmup

log = logging.getLogger("snap311")

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE_PATH = ROOT / "serve" / "cache" / "la_fix_times.json"

OFFICIAL_HOST = "https://data.lacity.org/resource"
HOST = overrides.url("SNAP311_LA_API_URL", OFFICIAL_HOST, "la")
RADIUS_M = 75
NEARBY_DAYS = 30
NEARBY_MAX = 5
FIX_WINDOW_DAYS = 365
CACHE_TTL_S = 24 * 3600
META_TTL_S = 3600
STALE_DATA_DAYS = 1
META_KEY = "_meta"
TIMEOUT_LIVE_S = 4
LIVE_JOIN_S = 4.5
LIVE_SLOTS = 3
DNS_SLOTS = 3
TIMEOUT_STATS_S = 120
MAX_RESPONSE_BYTES = 1_000_000
OPEN_ONLY_WITHOUT_CLOSEDDATE = ("Reported",)
SCOPE = "citywide, last 12 months, whole days"
WARNED_MAX = 256
REFRESH_BACKOFF_S = 30
REFRESH_BACKOFF_MAX_S = 600

_PACK = packs.PACKS["la"]
_LIVE = _PACK["live_check"]
_F = _LIVE["fields"]
_HOSTNAME = urllib.parse.urlsplit(HOST).hostname
_PORT = urllib.parse.urlsplit(HOST).port or 443
_lock = threading.Lock()
_inflight: set[str] = set()
_backoff: dict[str, tuple[int, float]] = {}
_clock = time.monotonic
_live_slots = threading.BoundedSemaphore(LIVE_SLOTS)
_dns_slots = threading.BoundedSemaphore(DNS_SLOTS)
_caller = threading.local()
_warned: set[str] = set()


def _ssl_context():
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


_SSL = _ssl_context()


def _left(deadline: float) -> float:
    """Seconds until deadline (time.monotonic); TimeoutError once it has passed."""
    left = deadline - time.monotonic()
    if left <= 0:
        raise TimeoutError("la: the lookup ran out of time")
    return left


@contextlib.contextmanager
def dns_pool(slots: threading.BoundedSemaphore):
    """Inside the block, a name lookup made by this thread holds one of slots instead of one of DNS_SLOTS, until the
    lookup ends. serve/area_name.py uses it, so that its lookups can't take the slots /context needs."""
    _caller.dns_slots = slots
    try:
        yield
    finally:
        _caller.dns_slots = None


def _resolve(host: str, port: int, deadline: float) -> list[tuple]:
    """getaddrinfo in its own thread, waited on until deadline. A lookup that outlives it keeps its thread and one of
    DNS_SLOTS (or of the caller's own dns_pool) until it ends; a lookup that finds every DNS slot held fails at once."""
    slots = getattr(_caller, "dns_slots", None) or _dns_slots
    if not slots.acquire(blocking=False):
        raise TimeoutError(f"la: every slot of this DNS pool holds a lookup of {host} still in flight")
    done = threading.Event()
    box: list[Any] = []

    def run():
        try:
            box.append(socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM))
        except BaseException as e:
            box.append(e)
        finally:
            slots.release()
            done.set()

    try:
        threading.Thread(target=run, name="la-dns", daemon=True).start()
    except BaseException:
        slots.release()
        raise
    if not done.wait(_left(deadline)):
        raise TimeoutError(f"la: the DNS lookup of {host} ran out of time")
    if isinstance(box[0], BaseException):
        raise box[0]
    return box[0]


def _connect(host: str, port: int, deadline: float) -> socket.socket:
    """A TCP connection to host, its DNS lookup and each connect attempt inside deadline."""
    last: OSError | None = None
    for _, _, _, _, sockaddr in _resolve(host, port, deadline):
        try:
            return socket.create_connection(sockaddr[:2], timeout=_left(deadline))
        except TimeoutError:
            raise
        except OSError as e:
            last = e
    raise last or OSError(f"la: no address for {host}")


class _DeadlineSocket:
    """A connected socket whose every read and write may wait only what is left until deadline."""

    def __init__(self, sock, deadline: float):
        self._sock = sock
        self._deadline = deadline

    def _arm(self) -> None:
        self._sock.settimeout(_left(self._deadline))

    def recv_into(self, buffer, nbytes=0, flags=0):
        self._arm()
        return self._sock.recv_into(buffer, nbytes, flags)

    def recv(self, bufsize, flags=0):
        self._arm()
        return self._sock.recv(bufsize, flags)

    def sendall(self, data, flags=0):
        self._arm()
        return self._sock.sendall(data, flags)

    def makefile(self, mode="rb", buffering=None, **kwargs):
        if mode != "rb":
            raise ValueError(f"la: only binary reads are supported, not {mode!r}")
        self._sock._io_refs += 1
        return io.BufferedReader(socket.SocketIO(self, "rb"), io.DEFAULT_BUFFER_SIZE)

    def close(self):
        self._sock.close()

    def __getattr__(self, name):
        return getattr(self._sock, name)


class _DeadlineHTTPSConnection(http.client.HTTPSConnection):
    """An HTTPS connection whose DNS lookup, connect, proxy CONNECT tunnel, TLS handshake and every read and write
    end by deadline. Through a proxy, self.host is the proxy and _tunnel_host the city's host, which TLS names."""

    def __init__(self, host, *, deadline: float, **kwargs):
        super().__init__(host, **kwargs)
        self._deadline = deadline

    def connect(self):
        sock = _connect(self.host, self.port, self._deadline)
        try:
            if self._tunnel_host:
                self.sock = _DeadlineSocket(sock, self._deadline)
                self._tunnel()
            sock.settimeout(_left(self._deadline))
            tls = self._context.wrap_socket(sock, server_hostname=self._tunnel_host or self.host)
        except BaseException:
            self.sock = None
            sock.close()
            raise
        self.sock = _DeadlineSocket(tls, self._deadline)


class _DeadlineHTTPSHandler(urllib.request.HTTPSHandler):
    """Opens each request with the wall-clock deadline _soql set on it; a request without one is refused."""

    def https_open(self, req):
        deadline = getattr(req, "deadline", None)
        if deadline is None:
            raise ValueError("la: every request to the city carries a deadline")
        return self.do_open(functools.partial(_DeadlineHTTPSConnection, deadline=deadline), req,
                            context=self._context)


class _SameHostRedirect(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to https on the city's own host and port, with no user part (overrides.has_userinfo),
    inside the same deadline; any other is refused, and urllib raises HTTPError. A followed redirect's response is
    closed before urllib would read its body, which it reads whole, without a cap."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        parts = urllib.parse.urlsplit(target)
        try:
            port = parts.port or 443
        except ValueError:
            port = None
        if parts.scheme != "https" or parts.hostname != _HOSTNAME or port != _PORT or overrides.has_userinfo(parts):
            log.warning("la: refused a redirect from %s to %s://%s", _HOSTNAME, parts.scheme, parts.hostname)
            return None
        new = super().redirect_request(req, fp, code, msg, headers, target)
        if new is not None:
            new.deadline = getattr(req, "deadline", None)
            if fp is not None:
                fp.close()
        return new


_OPENER = urllib.request.build_opener(_DeadlineHTTPSHandler(context=_SSL), _SameHostRedirect())


def _urlopen(req: urllib.request.Request, timeout: float):
    return _OPENER.open(req, timeout=timeout)


def _soql(dataset: str, params: dict[str, Any], timeout: float) -> list[dict[str, Any]]:
    """Rows from one SODA query. timeout is wall-clock seconds for the whole call: DNS, connect, TLS and reads. Every
    query leaves its URL, with the point in it, in urllib.parse's cache of split URLs, so that is cleared.
    urllib.parse.clear_cache is undocumented: recheck it when Python is upgraded."""
    deadline = time.monotonic() + timeout
    headers = {"User-Agent": "snap311-la-context"}
    token = os.environ.get("SODA_APP_TOKEN")
    if token and HOST == OFFICIAL_HOST:
        headers["X-App-Token"] = token
    req = urllib.request.Request(f"{HOST}/{dataset}.json?{urllib.parse.urlencode(params)}", headers=headers)
    req.deadline = deadline
    try:
        r = _urlopen(req, timeout)
    except urllib.error.URLError as e:
        if isinstance(e.reason, TimeoutError):
            raise e.reason from None
        raise
    finally:
        urllib.parse.clear_cache()
    with r:
        body = r.read(MAX_RESPONSE_BYTES + 1)
    if len(body) > MAX_RESPONSE_BYTES:
        raise ValueError(f"SODA response is larger than {MAX_RESPONSE_BYTES} bytes")
    rows = json.loads(body)
    if not isinstance(rows, list):
        raise ValueError(f"SODA returned {type(rows).__name__}, not rows")
    return rows


def _now() -> datetime:
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("America/Los_Angeles")).replace(tzinfo=None)
    except Exception:
        return datetime.now()


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


def _parse_ts(s: Any) -> datetime | None:
    if not s or not isinstance(s, str):
        return None
    try:
        return datetime.fromisoformat(s[:19])
    except ValueError:
        return None


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6_371_000.0 * math.asin(math.sqrt(a))


def _sq(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def _type_clause(types: list[str]) -> str:
    if len(types) == 1:
        return f"{_F['type']}={_sq(types[0])}"
    return f"{_F['type']} in (" + ", ".join(_sq(t) for t in types) + ")"


def _spec(label: str) -> dict[str, Any] | None:
    return _PACK["types"].get(label)


def _dataset_of(year: int) -> str | None:
    """The pack's cases dataset for a calendar year, or None when it has none."""
    first = _LIVE["dataset_year"]
    if year == first:
        return _LIVE["dataset"]
    if year == first + 1:
        return _LIVE.get("next_year_dataset")
    return None


def _year_dataset(now: datetime) -> str | None:
    """The pack's cases dataset for now's calendar year, or None when it has none."""
    return _dataset_of(now.year)


def _last_year_dataset(now: datetime) -> str | None:
    """Last year's dataset while the NEARBY_DAYS window starts before Jan 1, else None."""
    return _dataset_of(now.year - 1) if now - timedelta(days=NEARBY_DAYS) < datetime(now.year, 1, 1) else None


def _dataset_name(dataset: str) -> str:
    if dataset == _LIVE["dataset"]:
        return _LIVE["dataset_name"]
    if dataset == _LIVE.get("next_year_dataset"):
        return _LIVE.get("next_year_dataset_name") or dataset
    return dataset


def _open_check_datasets(now: datetime) -> list[str]:
    """This year's dataset, then history_dataset while the NEARBY_DAYS window starts before Jan 1. In a year the pack
    has no dataset for, last year's alone while the window reaches into it."""
    current = _year_dataset(now)
    if not current:
        last_year = _last_year_dataset(now)
        if last_year:
            return [last_year]
        raise LookupError(f"the pack has no MyLA311 cases dataset for {now.year}")
    history = _LIVE.get("history_dataset")
    if history and history != current and now - timedelta(days=NEARBY_DAYS) < datetime(now.year, 1, 1):
        return [current, history]
    return [current]


def _meta_dataset(now: datetime) -> str:
    """The dataset whose newest record dates the body: this year's, else the newest the pack has for an earlier
    year."""
    earlier = _LIVE.get("next_year_dataset") if now.year > _LIVE["dataset_year"] + 1 else None
    return (_year_dataset(now) or _dataset_of(now.year - 1) or earlier or _LIVE.get("history_dataset")
            or _LIVE["dataset"])


def _no_dataset_reason(year: int) -> str:
    first, nxt = _LIVE["dataset_year"], _LIVE.get("next_year_dataset")
    if year == first + 1 and not nxt:
        return f"next_year_dataset is null; {_LIVE['dataset']} is {_LIVE['dataset_name']}, dataset_year {first}"
    covered = f"{first} ({_LIVE['dataset']})" + (f" and {first + 1} ({nxt})" if nxt else "")
    return f"the pack covers {covered} only"


def _status_clause(statuses: list[str]) -> str:
    return f"{_F['status']} in (" + ", ".join(_sq(s) for s in statuses) + ")"


def _open_clause() -> str:
    statuses = _LIVE["open_statuses"]
    plain = [s for s in statuses if s not in OPEN_ONLY_WITHOUT_CLOSEDDATE]
    parts = [_status_clause(plain)] if plain else []
    parts += [f"({_F['status']}={_sq(s)} AND {_F['closed']} IS NULL)"
              for s in statuses if s in OPEN_ONLY_WITHOUT_CLOSEDDATE]
    return "(" + " OR ".join(parts) + ")"


def nearby_open(label: str, lat: float, lng: float, timeout: float | None = None) -> list[dict[str, Any]]:
    """Open cases near the point, newest first. timeout (TIMEOUT_LIVE_S by default) is wall-clock seconds for every
    query together."""
    spec = _spec(label)
    if not spec or not spec.get("live_check"):
        raise LookupError(f"no live check for {label}")
    now = _now()
    deadline = time.monotonic() + (TIMEOUT_LIVE_S if timeout is None else timeout)
    datasets = _open_check_datasets(now)
    since = _iso(now - timedelta(days=NEARBY_DAYS))
    dlat = RADIUS_M / 111_320.0
    dlng = dlat / max(math.cos(math.radians(lat)), 0.01)
    la, ln = _F["lat"], _F["lng"]
    where = (f"{_type_clause(spec['request_type'])} AND {_open_clause()} "
             f"AND {_F['created']} >= '{since}' "
             f"AND {la} between {lat - dlat:.6f} and {lat + dlat:.6f} "
             f"AND {ln} between {lng - dlng:.6f} and {lng + dlng:.6f}")
    params = {"$select": ",".join([_F["case_id"], _F["created"], _F["status"], _F["closed"], la, ln]),
              "$where": where, "$order": f"{_F['created']} DESC", "$limit": 200}
    found: dict[str, dict[str, Any]] = {}
    for dataset in datasets:
        for item in _open_items(_soql(dataset, params, _left(deadline)), lat, lng, now):
            found.setdefault(item["service_request_id"], item)
    items = sorted(found.values(), key=lambda x: x["requested_at"], reverse=True)
    return items[:NEARBY_MAX]


def _open_items(rows: list[Any], lat: float, lng: float, now: datetime) -> list[dict[str, Any]]:
    la, ln = _F["lat"], _F["lng"]
    items = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        if r.get(_F["status"]) in OPEN_ONLY_WITHOUT_CLOSEDDATE and r.get(_F["closed"]):
            continue
        try:
            d = haversine_m(lat, lng, float(r[la]), float(r[ln]))
        except (KeyError, TypeError, ValueError):
            continue
        ts = _parse_ts(r.get(_F["created"]))
        if ts is None or not d <= RADIUS_M or not r.get(_F["case_id"]):
            continue
        items.append({
            "service_request_id": str(r[_F["case_id"]]),
            "distance_m": round(d, 1),
            "requested_at": _iso(ts),
            "days_open": round(max((now - ts).total_seconds() / 86400, 0.0), 2),
            "status": str(r.get(_F["status"]) or "Open"),
            "address": None,
        })
    return items


def _pct(hist: dict[int, int], p: float) -> float:
    s = sorted(hist.items())
    k = (sum(hist.values()) - 1) * p
    lo, hi = math.floor(k), math.ceil(k)

    def at(i: int) -> int:
        c = 0
        for v, cnt in s:
            c += cnt
            if i < c:
                return v
        return s[-1][0]

    a, b = at(lo), at(hi)
    return round(a + (b - a) * (k - lo), 2)


def _add_rows(hist: dict[int, int], rows: list[Any]) -> None:
    for r in rows:
        try:
            days, n = int(float(r["days"])), int(r["n"])
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
        if days >= 0 and n > 0:
            hist[days] = hist.get(days, 0) + n


def compute_fix_time(label: str, timeout: float = TIMEOUT_STATS_S) -> dict[str, Any] | None:
    """This year's dataset must answer, or history_dataset when the pack has none for this year. A failing history
    dataset is logged and skipped. The scope names the one dataset when only one answered."""
    spec = _spec(label)
    if not spec or not spec.get("fix_time"):
        return None
    now = _now()
    history = _LIVE.get("history_dataset")
    primary = _year_dataset(now) or history
    if not primary:
        return None
    since = _iso(now - timedelta(days=FIX_WINDOW_DAYS))
    where = (f"{_type_clause(spec['request_type'])} AND {_status_clause(_LIVE['fix_time_statuses'])} "
             f"AND {_F['closed']} IS NOT NULL AND {_F['created']} >= '{since}'")
    params = {"$select": f"date_diff_d({_F['closed']}, {_F['created']}) as days,count(*) as n",
              "$where": where, "$group": "days", "$limit": 5000}
    hist: dict[int, int] = {}
    _add_rows(hist, _soql(primary, params, timeout))
    scope = f"citywide, {_dataset_name(primary)} only, whole days"
    if history and history != primary:
        try:
            _add_rows(hist, _soql(history, params, timeout))
            scope = SCOPE
        except Exception as e:
            log.warning("la: fix time for %s: history dataset %s failed, using %s only: %s",
                        label, history, primary, logfilter.error_classes(e))
    n = sum(hist.values())
    if not n:
        return None
    return {"computed": _iso(_now()), "median_days": _pct(hist, 0.5), "p75_days": _pct(hist, 0.75), "n": n,
            "scope": scope}


def _load_cache() -> dict[str, Any]:
    try:
        cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return cache if isinstance(cache, dict) else {}


def _save_cache(cache: dict[str, Any]) -> None:
    try:
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(json.dumps(cache, indent=1) + "\n", encoding="utf-8")
    except OSError:
        pass


def _store(entries: dict[str, Any]) -> None:
    with _lock:
        cache = _load_cache()
        cache.update(entries)
        _save_cache(cache)


def _spawn(fn) -> threading.Thread:
    thread = threading.Thread(target=fn, name="la-refresh", daemon=True)
    thread.start()
    return thread


def _refresh_async(key: str, fn) -> None:
    """Starts one background refresh per key. After a refresh that raised, the key waits REFRESH_BACKOFF_S, doubling
    with each failure in a row up to REFRESH_BACKOFF_MAX_S, before it is tried again, and a success clears the
    wait. A refresh that cannot be started counts as failed and never leaves the key in flight."""
    inflight, backoff = _inflight, _backoff
    with _lock:
        if key in inflight or _clock() < backoff.get(key, (0, 0.0))[1]:
            return
        inflight.add(key)

    def settle(ok: bool) -> None:
        with _lock:
            inflight.discard(key)
            if ok:
                backoff.pop(key, None)
            else:
                failures = backoff.get(key, (0, 0.0))[0] + 1
                delay = min(REFRESH_BACKOFF_S * 2 ** min(failures - 1, 16), REFRESH_BACKOFF_MAX_S)
                backoff[key] = (failures, _clock() + delay)

    def run():
        ok = False
        try:
            fn()
            ok = True
        except Exception as e:
            log.warning("la: refresh of %s failed: %s", key, logfilter.error_classes(e))
        finally:
            settle(ok)

    started = False
    try:
        _spawn(run)
        started = True
    finally:
        if not started:
            settle(False)


def _is_fresh(entry: Any, ttl_s: float = CACHE_TTL_S) -> bool:
    computed = _parse_ts(entry.get("computed")) if isinstance(entry, dict) else None
    return computed is not None and (_now() - computed).total_seconds() < ttl_s


def _count(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and x >= 0


def _fix_time_body(entry: Any) -> dict[str, Any] | None:
    """The four contract fields of a whole, sane cache entry, or None."""
    if not isinstance(entry, dict):
        return None
    med, p75, n, scope = (entry.get(k) for k in ("median_days", "p75_days", "n", "scope"))
    if not (_count(med) and _count(p75) and med <= p75):
        return None
    if not (isinstance(n, int) and not isinstance(n, bool) and n > 0 and isinstance(scope, str) and scope):
        return None
    return {"median_days": float(med), "p75_days": float(p75), "n": n, "scope": scope}


def _refresh_label(label: str) -> None:
    entry = compute_fix_time(label)
    if entry:
        _store({label: entry})


def _newest_bound(dataset: str) -> datetime:
    """The latest createddate that may date dataset: now, or the last second of last year for last year's dataset. One
    record in it dated in January would otherwise date the whole body in this year, and hide last year's open cases."""
    now = _now()
    if dataset == _dataset_of(now.year - 1):
        return datetime(now.year, 1, 1) - timedelta(seconds=1)
    return now


def _fetch_newest(dataset: str, timeout: float = TIMEOUT_STATS_S) -> str | None:
    """The newest createddate in dataset that is not after _newest_bound, so a record dated later never counts."""
    rows = _soql(dataset, {"$select": f"max({_F['created']}) as newest",
                           "$where": f"{_F['created']} <= '{_iso(_newest_bound(dataset))}'"}, timeout)
    newest = _parse_ts(rows[0].get("newest")) if rows and isinstance(rows[0], dict) else None
    return _iso(newest) if newest else None


def _meta_entry(dataset: str) -> dict[str, Any] | None:
    newest = _fetch_newest(dataset)
    return {"computed": _iso(_now()), "newest": newest, "dataset": dataset} if newest else None


def _refresh_meta(dataset: str) -> None:
    entry = _meta_entry(dataset)
    if entry:
        _store({META_KEY: entry})


def _newest_record(dataset: str) -> datetime | None:
    """The cached newest record of dataset, refreshed off the request path when it is missing, an hour old, for
    another dataset or after _newest_bound. None until a usable one is cached. An entry without a dataset is the
    pack's `dataset`'s."""
    with _lock:
        meta = _load_cache().get(META_KEY)
    newest = None
    if isinstance(meta, dict) and meta.get("dataset", _LIVE["dataset"]) == dataset:
        newest = _parse_ts(meta.get("newest"))
    if newest is not None and newest > _newest_bound(dataset):
        newest = None
    if newest is None or not _is_fresh(meta, META_TTL_S):
        _refresh_async(META_KEY, lambda: _refresh_meta(dataset))
    return newest


def _cached_fix_time(label: str) -> dict[str, Any] | None:
    spec = _spec(label)
    if not spec or not spec.get("fix_time"):
        return None
    with _lock:
        entry = _load_cache().get(label)
    body = _fix_time_body(entry)
    if body is None or not _is_fresh(entry):
        _refresh_async(label, lambda: _refresh_label(label))
    return body


def _warn_once(key: str, msg: str, *args: Any) -> None:
    with _lock:
        if key in _warned:
            return
        if len(_warned) >= WARNED_MAX:
            _warned.clear()
        _warned.add(key)
    log.warning(msg, *args)


def _live_data_ok(dataset: str | None, newest: datetime | None) -> bool:
    """False until dataset's newest record is known, when that record is not from the dataset's year, or when it is
    more than STALE_DATA_DAYS old. dataset None is a year the pack has no dataset for: the same then holds for
    _last_year_dataset, with its age measured at the end of its year, and False when there is none. All but the
    first are logged once."""
    now = _now()
    year = now.year
    if dataset is None:
        _warn_once(f"no-dataset:{year}",
                   "la: the pack has no MyLA311 cases dataset for %d (%s): until a pack update names it, open checks "
                   "answer unchecked, except for an open case found in last year's dataset, which is asked until "
                   "Jan 30", year, _no_dataset_reason(year))
        dataset = _last_year_dataset(now)
        if dataset is None:
            return False
        now, year = datetime(year, 1, 1), year - 1
    if newest is None:
        return False
    if newest.year != year:
        _warn_once(f"rollover:{_iso(newest)}",
                   "la: newest record in %s (%s) is %s, but the pack gives it the year %d: open checks answer "
                   "unchecked", dataset, _dataset_name(dataset), _iso(newest), year)
        return False
    if now - newest > timedelta(days=STALE_DATA_DAYS):
        _warn_once(f"stale:{dataset}:{_iso(newest)}",
                   "la: newest record in %s is %s, more than %d day(s) before %s: open checks answer unchecked",
                   dataset, _iso(newest), STALE_DATA_DAYS, _iso(now))
        return False
    return True


def _live_check(label: str, lat: float, lng: float) -> list[dict[str, Any]] | None:
    """The open check in its own thread, holding one of LIVE_SLOTS until the lookup ends, which it does within
    TIMEOUT_LIVE_S. None, at once, when every slot is taken; None after LIVE_JOIN_S, or on failure."""
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return None
    slots = _live_slots
    if not slots.acquire(blocking=False):
        log.info("la: %d open checks already in flight, answering %s unchecked", LIVE_SLOTS, label)
        return None
    result: list[list[dict[str, Any]]] = []

    def run():
        try:
            result.append(nearby_open(label, lat, lng))
        except Exception as e:
            log.info("la: open check for %s failed: %s", label, logfilter.error_classes(e))
        finally:
            slots.release()

    try:
        t = threading.Thread(target=run, name="la-open-check", daemon=True)
        t.start()
    except Exception:
        slots.release()
        raise
    t.join(LIVE_JOIN_S)
    return result[0] if result else None


def warm_cache(labels: list[str] | None = None) -> dict[str, Any]:
    """The newest record first, saved at once, then each label's fix time, each saved as it lands. Once warmup.stop is
    set, no further label is asked."""
    stop = warmup.stop
    labels = labels or [l for l, s in _PACK["types"].items() if s.get("fix_time")]
    out: dict[str, Any] = {}
    try:
        meta = _meta_entry(_meta_dataset(_now()))
    except Exception as e:
        log.warning("la: newest record lookup failed: %s", logfilter.error_classes(e))
        meta = None
    if meta:
        out[META_KEY] = meta
        _store({META_KEY: meta})
    for label in labels:
        if stop.is_set():
            break
        try:
            entry = compute_fix_time(label)
        except Exception as e:
            log.warning("la: fix time for %s failed: %s", label, logfilter.error_classes(e))
            continue
        if entry:
            out[label] = entry
            _store({label: entry})
    return out


class LAAdapter:
    id = "la"
    source_name = "MyLA311 open data"

    def context(self, label: str, lat: float, lng: float) -> dict[str, Any]:
        return self._body(label, lat, lng, live=True)

    def unchecked(self, label: str) -> dict[str, Any]:
        """The body without the open check: the cached fix time and the newest record's time, no network."""
        return self._body(label, None, None, live=False)

    def _body(self, label: str, lat: Any, lng: Any, live: bool) -> dict[str, Any]:
        """An empty answer counts only in a year the pack has a dataset for, read from the clock after the answer: a
        check that began before midnight on Dec 31 never says none in January."""
        try:
            ft = _cached_fix_time(label)
        except Exception:
            ft = None
        nearby: list[dict[str, Any]] = []
        checked = False
        newest: datetime | None = None
        try:
            now = _now()
            current = _year_dataset(now)
            newest = _newest_record(_meta_dataset(now))
            spec = _spec(label)
            if live and spec and spec.get("live_check") and _live_data_ok(current, newest):
                found = _live_check(label, float(lat), float(lng))
                if found is not None and (found or _year_dataset(_now())):
                    nearby, checked = found, True
        except Exception:
            nearby, checked = [], False
        return {
            "label": label,
            "address": None,
            "nearby_open": nearby if checked else [],
            "nearby_checked": checked,
            "fix_time": ft,
            "data_as_of": _iso(newest if newest else _now()),
        }

    def warm(self) -> threading.Thread:
        """Starts warm_cache on a thread of its own, so San Diego doesn't wait for it, and returns the thread."""
        return _spawn(warmup.part(warm_cache))


ADAPTER = LAAdapter()
