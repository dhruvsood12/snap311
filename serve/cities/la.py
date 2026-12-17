from __future__ import annotations

import json
import math
import os
import threading
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent.parent
PACK_PATH = ROOT / "contracts" / "jurisdictions" / "la.json"
CACHE_PATH = ROOT / "serve" / "cache" / "la_fix_times.json"

HOST = "https://data.lacity.org/resource"
RADIUS_M = 75
NEARBY_DAYS = 30
NEARBY_MAX = 5
FIX_WINDOW_DAYS = 365
CACHE_TTL_S = 24 * 3600
STALE_DATA_DAYS = 3
META_KEY = "_meta"
TIMEOUT_LIVE_S = 5
TIMEOUT_STATS_S = 120

_PACK = json.loads(PACK_PATH.read_text(encoding="utf-8"))
_LIVE = _PACK["live_check"]
_F = _LIVE["fields"]
_lock = threading.Lock()
_inflight: set[str] = set()


def _ssl_context():
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


_SSL = _ssl_context()


def _soql(dataset: str, params: dict[str, Any], timeout: float) -> list[dict[str, Any]]:
    headers = {"User-Agent": "snap311-la-context"}
    token = os.environ.get("SODA_APP_TOKEN")
    if token:
        headers["X-App-Token"] = token
    req = urllib.request.Request(f"{HOST}/{dataset}.json?{urllib.parse.urlencode(params)}", headers=headers)
    with urllib.request.urlopen(req, timeout=timeout, context=_SSL) as r:
        rows = json.load(r)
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


def _parse_ts(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s)[:19])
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


def nearby_open(label: str, lat: float, lng: float, timeout: float = TIMEOUT_LIVE_S) -> list[dict[str, Any]]:
    spec = _spec(label)
    if not spec or not spec.get("live_check"):
        raise LookupError(f"no live check for {label}")
    now = _now()
    since = _iso(now - timedelta(days=NEARBY_DAYS))
    dlat = RADIUS_M / 111_320.0
    dlng = dlat / max(math.cos(math.radians(lat)), 0.01)
    la, ln = _F["lat"], _F["lng"]
    where = (f"{_type_clause(spec['request_type'])} AND {_status_clause(_LIVE['open_statuses'])} "
             f"AND {_F['created']} >= '{since}' "
             f"AND {la} between {lat - dlat:.6f} and {lat + dlat:.6f} "
             f"AND {ln} between {lng - dlng:.6f} and {lng + dlng:.6f}")
    rows = _soql(_LIVE["dataset"], {
        "$select": ",".join([_F["case_id"], _F["created"], _F["status"], la, ln]),
        "$where": where, "$order": f"{_F['created']} DESC", "$limit": 200}, timeout)
    items = []
    for r in rows:
        try:
            d = haversine_m(lat, lng, float(r[la]), float(r[ln]))
        except (KeyError, TypeError, ValueError):
            continue
        ts = _parse_ts(r.get(_F["created"]))
        if ts is None or d > RADIUS_M or not r.get(_F["case_id"]):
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


def compute_fix_time(label: str, timeout: float = TIMEOUT_STATS_S) -> dict[str, Any] | None:
    spec = _spec(label)
    if not spec or not spec.get("fix_time"):
        return None
    since = _iso(_now() - timedelta(days=FIX_WINDOW_DAYS))
    datasets = [_LIVE["dataset"]] + ([_LIVE["history_dataset"]] if _LIVE.get("history_dataset") else [])
    where = (f"{_type_clause(spec['request_type'])} AND {_status_clause(_LIVE['fix_time_statuses'])} "
             f"AND {_F['closed']} IS NOT NULL AND {_F['created']} >= '{since}'")
    hist: dict[int, int] = {}
    for ds in datasets:
        rows = _soql(ds, {"$select": f"date_diff_d({_F['closed']}, {_F['created']}) as days,count(*) as n",
                          "$where": where, "$group": "days", "$limit": 5000}, timeout)
        for r in rows:
            v = int(float(r["days"]))
            if v >= 0:
                hist[v] = hist.get(v, 0) + int(r["n"])
    n = sum(hist.values())
    if not n:
        return None
    return {"computed": _iso(_now()), "median_days": _pct(hist, 0.5), "p75_days": _pct(hist, 0.75), "n": n,
            "scope": "citywide, last 12 months, whole days"}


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
        except Exception:
            pass
        finally:
            with _lock:
                _inflight.discard(key)

    _spawn(run)


def _is_fresh(entry: dict[str, Any] | None) -> bool:
    computed = _parse_ts(entry.get("computed")) if entry else None
    return bool(computed) and (_now() - computed).total_seconds() < CACHE_TTL_S


def _refresh_label(label: str) -> None:
    entry = compute_fix_time(label)
    if entry:
        with _lock:
            cache = _load_cache()
            cache[label] = entry
            _save_cache(cache)


def _fetch_newest(timeout: float = TIMEOUT_STATS_S) -> str | None:
    rows = _soql(_LIVE["dataset"], {"$select": f"max({_F['created']}) as newest"}, timeout)
    return str(rows[0]["newest"])[:19] if rows and rows[0].get("newest") else None


def _refresh_meta() -> None:
    newest = _fetch_newest()
    if newest:
        with _lock:
            cache = _load_cache()
            cache[META_KEY] = {"computed": _iso(_now()), "newest": newest}
            _save_cache(cache)


def _newest_record() -> datetime | None:
    with _lock:
        meta = _load_cache().get(META_KEY)
    if not _is_fresh(meta):
        _refresh_async(META_KEY, _refresh_meta)
    return _parse_ts(meta.get("newest")) if meta else None


def _cached_fix_time(label: str) -> dict[str, Any] | None:
    spec = _spec(label)
    if not spec or not spec.get("fix_time"):
        return None
    with _lock:
        entry = _load_cache().get(label)
    if not _is_fresh(entry):
        _refresh_async(label, lambda: _refresh_label(label))
    if not entry or "median_days" not in entry:
        return None
    return {k: entry[k] for k in ("median_days", "p75_days", "n", "scope") if k in entry}


def warm_cache(labels: list[str] | None = None) -> dict[str, Any]:
    labels = labels or [l for l, s in _PACK["types"].items() if s.get("fix_time")]
    out: dict[str, Any] = {}
    try:
        newest = _fetch_newest()
    except Exception:
        newest = None
    if newest:
        out[META_KEY] = {"computed": _iso(_now()), "newest": newest}
    for label in labels:
        try:
            entry = compute_fix_time(label)
        except Exception:
            continue
        if entry:
            out[label] = entry
    if out:
        with _lock:
            cache = _load_cache()
            cache.update(out)
            _save_cache(cache)
    return out


class LAAdapter:
    id = "la"
    source_name = "MyLA311 open data"

    def context(self, label: str, lat: float, lng: float) -> dict[str, Any]:
        nearby: list[dict[str, Any]] = []
        checked = False
        newest: datetime | None = None
        try:
            lat, lng = float(lat), float(lng)
            newest = _newest_record()
            stale = newest is not None and (_now() - newest) > timedelta(days=STALE_DATA_DAYS)
            if not stale:
                result: list[list[dict[str, Any]]] = []

                def run():
                    try:
                        result.append(nearby_open(label, lat, lng))
                    except Exception:
                        pass

                t = threading.Thread(target=run, daemon=True)
                t.start()
                t.join(TIMEOUT_LIVE_S + 1)
                if result:
                    nearby, checked = result[0], True
        except Exception:
            nearby, checked = [], False
        try:
            ft = _cached_fix_time(label)
        except Exception:
            ft = None
        return {
            "label": label,
            "address": None,
            "nearby_open": nearby if checked else [],
            "nearby_checked": checked,
            "fix_time": ft,
            "data_as_of": _iso(newest if newest else _now()),
        }

    def warm(self) -> None:
        threading.Thread(target=warm_cache, name="la-fixtime-warm", daemon=True).start()


ADAPTER = LAAdapter()
