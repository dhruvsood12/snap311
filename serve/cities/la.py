"""Los Angeles: MyLA311 open data through SODA, per contracts/jurisdictions/la.json (live_check).

Open check: a lat/lng box on the geolocation columns (the point column is empty, so never within_circle), then
haversine within RADIUS_M, last NEARBY_DAYS days, the pack's open statuses. "Reported" counts as open only while
closeddate is null: the city sets closeddate on a case it refers on. It runs only when the dataset's newest record
is known, from this calendar year and less than STALE_DATA_DAYS old; at most LIVE_SLOTS checks are in flight, and
a request waits at most LIVE_JOIN_S for one. Otherwise, or on any failure, the body is unchecked.

Fix time: whole-day histograms of Closed cases from the live and history datasets, last 12 months, computed off
the request path and cached in CACHE_PATH. A request only reads the cache.

Known limits:
- data_as_of is the newest record's createddate (LA local time). On a cold start, until the first newest-record
  lookup lands, the body is unchecked and data_as_of is the server's clock.
- Cases without coordinates cannot be found by the open check: 915 of 17,046 graffiti cases (about 5%) in the
  30 days to 2026-12-17, and at most 6 per type for the other live types (docs/evidence/v2/la_mapping_check.json).
- The box is sized at 111,320 m per degree, haversine at R = 6,371 km, so the box reaches about 74.92 m north,
  south, east and west of the point: a case between 74.92 m and 75 m along those lines is missed.
- The pack's live dataset is year-scoped (MyLA311 Cases 2026). From Jan 1 its newest record is from last year,
  and the open check answers unchecked, with a warning in the log, until the pack points at the new year's dataset.
"""
from __future__ import annotations

import json
import logging
import math
import os
import threading
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from serve import packs

log = logging.getLogger("snap311")

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE_PATH = ROOT / "serve" / "cache" / "la_fix_times.json"

HOST = "https://data.lacity.org/resource"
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
TIMEOUT_STATS_S = 120
MAX_RESPONSE_BYTES = 1_000_000
OPEN_ONLY_WITHOUT_CLOSEDDATE = ("Reported",)
SCOPE = "citywide, last 12 months, whole days"
WARNED_MAX = 256

_PACK = packs.PACKS["la"]
_LIVE = _PACK["live_check"]
_F = _LIVE["fields"]
_HOSTNAME = urllib.parse.urlsplit(HOST).hostname
_lock = threading.Lock()
_inflight: set[str] = set()
_live_slots = threading.BoundedSemaphore(LIVE_SLOTS)
_warned: set[str] = set()


def _ssl_context():
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


_SSL = _ssl_context()


class _SameHostRedirect(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to https on the city's own host; any other is refused, and urllib raises HTTPError."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        parts = urllib.parse.urlsplit(target)
        if parts.scheme != "https" or parts.hostname != _HOSTNAME:
            log.warning("la: refused a redirect from %s to %s://%s", _HOSTNAME, parts.scheme, parts.hostname)
            return None
        return super().redirect_request(req, fp, code, msg, headers, target)


_OPENER = urllib.request.build_opener(urllib.request.HTTPSHandler(context=_SSL), _SameHostRedirect())


def _urlopen(req: urllib.request.Request, timeout: float):
    return _OPENER.open(req, timeout=timeout)


def _soql(dataset: str, params: dict[str, Any], timeout: float) -> list[dict[str, Any]]:
    headers = {"User-Agent": "snap311-la-context"}
    token = os.environ.get("SODA_APP_TOKEN")
    if token:
        headers["X-App-Token"] = token
    req = urllib.request.Request(f"{HOST}/{dataset}.json?{urllib.parse.urlencode(params)}", headers=headers)
    with _urlopen(req, timeout) as r:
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
    spec = _spec(label)
    if not spec or not spec.get("live_check"):
        raise LookupError(f"no live check for {label}")
    now = _now()
    since = _iso(now - timedelta(days=NEARBY_DAYS))
    dlat = RADIUS_M / 111_320.0
    dlng = dlat / max(math.cos(math.radians(lat)), 0.01)
    la, ln = _F["lat"], _F["lng"]
    where = (f"{_type_clause(spec['request_type'])} AND {_open_clause()} "
             f"AND {_F['created']} >= '{since}' "
             f"AND {la} between {lat - dlat:.6f} and {lat + dlat:.6f} "
             f"AND {ln} between {lng - dlng:.6f} and {lng + dlng:.6f}")
    rows = _soql(_LIVE["dataset"], {
        "$select": ",".join([_F["case_id"], _F["created"], _F["status"], _F["closed"], la, ln]),
        "$where": where, "$order": f"{_F['created']} DESC", "$limit": 200},
        TIMEOUT_LIVE_S if timeout is None else timeout)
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
    items.sort(key=lambda x: x["requested_at"], reverse=True)
    return items[:NEARBY_MAX]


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
    """The live dataset must answer. A failing history dataset is logged and skipped, and the scope says so."""
    spec = _spec(label)
    if not spec or not spec.get("fix_time"):
        return None
    since = _iso(_now() - timedelta(days=FIX_WINDOW_DAYS))
    where = (f"{_type_clause(spec['request_type'])} AND {_status_clause(_LIVE['fix_time_statuses'])} "
             f"AND {_F['closed']} IS NOT NULL AND {_F['created']} >= '{since}'")
    params = {"$select": f"date_diff_d({_F['closed']}, {_F['created']}) as days,count(*) as n",
              "$where": where, "$group": "days", "$limit": 5000}
    hist: dict[int, int] = {}
    _add_rows(hist, _soql(_LIVE["dataset"], params, timeout))
    scope = SCOPE
    history = _LIVE.get("history_dataset")
    if history:
        try:
            _add_rows(hist, _soql(history, params, timeout))
        except Exception as e:
            log.warning("la: fix time for %s: history dataset %s failed, using %s only: %s",
                        label, history, _LIVE["dataset"], e)
            scope = f"citywide, {_LIVE['dataset_name']} only, whole days"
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


def _spawn(fn) -> None:
    threading.Thread(target=fn, name="la-refresh", daemon=True).start()


def _refresh_async(key: str, fn) -> None:
    with _lock:
        if key in _inflight:
            return
        _inflight.add(key)

    def run():
        try:
            fn()
        except Exception as e:
            log.warning("la: refresh of %s failed: %s", key, e)
        finally:
            with _lock:
                _inflight.discard(key)

    _spawn(run)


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


def _fetch_newest(timeout: float = TIMEOUT_STATS_S) -> str | None:
    rows = _soql(_LIVE["dataset"], {"$select": f"max({_F['created']}) as newest"}, timeout)
    newest = _parse_ts(rows[0].get("newest")) if rows and isinstance(rows[0], dict) else None
    return _iso(newest) if newest else None


def _refresh_meta() -> None:
    newest = _fetch_newest()
    if newest:
        _store({META_KEY: {"computed": _iso(_now()), "newest": newest}})


def _newest_record() -> datetime | None:
    with _lock:
        meta = _load_cache().get(META_KEY)
    newest = _parse_ts(meta.get("newest")) if isinstance(meta, dict) else None
    if newest is None or not _is_fresh(meta, META_TTL_S):
        _refresh_async(META_KEY, _refresh_meta)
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


def _live_data_ok(newest: datetime | None) -> bool:
    """False until the newest record is known, when it is from an earlier year (the dataset is year-scoped and has
    rolled over), or when it is more than STALE_DATA_DAYS old. The last two are logged once per newest record."""
    if newest is None:
        return False
    now = _now()
    if newest.year < now.year:
        _warn_once(f"rollover:{_iso(newest)}",
                   "la: newest record in %s (%s) is %s, but it is %d now: the dataset has rolled over, so open "
                   "checks answer unchecked until the pack points at the %d cases dataset",
                   _LIVE["dataset"], _LIVE["dataset_name"], _iso(newest), now.year, now.year)
        return False
    if now - newest > timedelta(days=STALE_DATA_DAYS):
        _warn_once(f"stale:{_iso(newest)}",
                   "la: newest record in %s is %s, more than %d day(s) old: open checks answer unchecked",
                   _LIVE["dataset"], _iso(newest), STALE_DATA_DAYS)
        return False
    return True


def _live_check(label: str, lat: float, lng: float) -> list[dict[str, Any]] | None:
    """The open check in its own thread, holding one of LIVE_SLOTS until the query ends. None, at once, when every
    slot is taken; None after LIVE_JOIN_S, or on failure."""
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
            log.info("la: open check for %s failed: %s", label, e)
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
    """The newest record first, saved at once, then each label's fix time, each saved as it lands."""
    labels = labels or [l for l, s in _PACK["types"].items() if s.get("fix_time")]
    out: dict[str, Any] = {}
    try:
        newest = _fetch_newest()
    except Exception as e:
        log.warning("la: newest record lookup failed: %s", e)
        newest = None
    if newest:
        out[META_KEY] = {"computed": _iso(_now()), "newest": newest}
        _store({META_KEY: out[META_KEY]})
    for label in labels:
        try:
            entry = compute_fix_time(label)
        except Exception as e:
            log.warning("la: fix time for %s failed: %s", label, e)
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
        try:
            ft = _cached_fix_time(label)
        except Exception:
            ft = None
        nearby: list[dict[str, Any]] = []
        checked = False
        newest: datetime | None = None
        try:
            newest = _newest_record()
            spec = _spec(label)
            if live and spec and spec.get("live_check") and _live_data_ok(newest):
                found = _live_check(label, float(lat), float(lng))
                if found is not None:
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

    def warm(self) -> None:
        _spawn(warm_cache)


ADAPTER = LAAdapter()
