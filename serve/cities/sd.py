from __future__ import annotations

import csv
import json
import logging
import math
import ssl
import threading
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone, tzinfo
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

from serve import packs

log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
FIX_TIMES_PATH = Path(__file__).resolve().parent / "data" / "sd_fix_times.json"
CACHE_DIR = ROOT / "serve" / "cache"
CSV_NAME = "sd_open_requests.csv"
META_NAME = "sd_open_requests.meta.json"

RADIUS_M = 75
NEARBY_DAYS = 30
NEARBY_MAX = 5
CELL_M = 100
REF_LAT = 32.7157
TIMEOUT_S = 120
USER_AGENT = "snap311-city-context"
STALE_DAYS = 3
TZ_NAME = "America/Los_Angeles"

_PACK = packs.PACKS["sd"]
_LIVE = _PACK["live_check"]
FILE_URL = _LIVE["file"]
FIELDS = _LIVE["fields"]
OPEN_STATUSES = frozenset(_LIVE["open_statuses"])
_RULES = {
    label: entry["match"]
    for label, entry in _PACK["types"].items()
    if entry.get("live_check")
}
_BY_SERVICE: dict[str, list[tuple[str, str | None, str | None]]] = defaultdict(list)
for _label, _matches in _RULES.items():
    for _m in _matches:
        _BY_SERVICE[_m["service_name"]].append((_label, _m["detail"], _m["detail_prefix"]))

_DLAT = CELL_M / 111320.0
_DLNG = CELL_M / (111320.0 * math.cos(math.radians(REF_LAT)))


def _load_fix_times() -> dict[str, Any]:
    try:
        return json.loads(FIX_TIMES_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


FIX_TIMES = _load_fix_times()


def _nth_sunday(year: int, month: int, n: int) -> datetime:
    first = datetime(year, month, 1)
    return first + timedelta(days=(6 - first.weekday()) % 7 + 7 * (n - 1))


class _UsPacific(tzinfo):
    def _in_dst_utc(self, utc: datetime) -> bool:
        start = _nth_sunday(utc.year, 3, 2) + timedelta(hours=10)
        end = _nth_sunday(utc.year, 11, 1) + timedelta(hours=9)
        return start <= utc < end

    def fromutc(self, dt: datetime) -> datetime:
        naive = dt.replace(tzinfo=None)
        return (naive + timedelta(hours=-7 if self._in_dst_utc(naive) else -8)).replace(tzinfo=self)

    def utcoffset(self, dt: datetime | None) -> timedelta:
        return timedelta(hours=-7) if self.dst(dt) else timedelta(hours=-8)

    def dst(self, dt: datetime | None) -> timedelta:
        if dt is None:
            return timedelta(0)
        wall = dt.replace(tzinfo=None)
        start = _nth_sunday(wall.year, 3, 2) + timedelta(hours=2)
        end = _nth_sunday(wall.year, 11, 1) + timedelta(hours=2)
        return timedelta(hours=1) if start <= wall < end else timedelta(0)

    def tzname(self, dt: datetime | None) -> str:
        return "PDT" if self.dst(dt) else "PST"


def _tz():
    try:
        from zoneinfo import ZoneInfo

        return ZoneInfo(TZ_NAME)
    except Exception:
        return _UsPacific()


def _pacific_now() -> datetime:
    return datetime.now(_tz()).replace(tzinfo=None)


def _ssl_context():
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


def _parse_ts(s: str | None) -> datetime | None:
    if not s:
        return None
    for text, fmt in ((s[:19], "%Y-%m-%d %H:%M:%S"), (s[:19], "%Y-%m-%dT%H:%M:%S"), (s[:10], "%Y-%m-%d")):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def _haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6371000.0 * math.asin(math.sqrt(a))


def _cell(lat: float, lng: float) -> tuple[int, int]:
    return int(math.floor(lat / _DLAT)), int(math.floor(lng / _DLNG))


def labels_for(service: str, detail: str | None) -> list[str]:
    out = []
    for label, want, prefix in _BY_SERVICE.get(service, ()):
        if prefix is not None:
            ok = (detail or "").startswith(prefix)
        else:
            ok = want is None or want == detail
        if ok and label not in out:
            out.append(label)
    return out


def _to_pacific_naive(http_date: str) -> datetime | None:
    try:
        dt = parsedate_to_datetime(http_date)
    except (TypeError, ValueError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(_tz()).replace(tzinfo=None)


def _validate(path: Path) -> None:
    try:
        with open(path, newline="", encoding="utf-8", errors="replace") as f:
            reader = csv.reader(f)
            header = next(reader, None)
            first = next(reader, None)
    except OSError:
        header = first = None
    if not header or not set(FIELDS.values()) <= set(header) or not first:
        try:
            path.unlink()
        except OSError:
            pass
        log.warning("sd open file rejected: missing columns or no data rows; keeping the previous file")
        raise ValueError("invalid open-requests file")


def _download(url: str, dest: Path, etag: str | None, last_modified: str | None) -> dict[str, Any] | None:
    headers = {"User-Agent": USER_AGENT}
    if etag:
        headers["If-None-Match"] = etag
    if last_modified:
        headers["If-Modified-Since"] = last_modified
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S, context=_ssl_context()) as r:
            tmp = dest.with_suffix(".part")
            with open(tmp, "wb") as f:
                while True:
                    block = r.read(1 << 20)
                    if not block:
                        break
                    f.write(block)
            _validate(tmp)
            tmp.replace(dest)
            return {"etag": r.headers.get("ETag"), "last_modified": r.headers.get("Last-Modified")}
    except urllib.error.HTTPError as e:
        if e.code == 304:
            return None
        raise


def build_index(path: Path) -> dict[tuple[int, int], list[tuple[str, float, float, datetime, str]]]:
    grid: dict[tuple[int, int], list[tuple[str, float, float, datetime, str]]] = defaultdict(list)
    with open(path, newline="", encoding="utf-8", errors="replace") as f:
        for row in csv.DictReader(f):
            if row.get(FIELDS["status"]) not in OPEN_STATUSES:
                continue
            labels = labels_for(row.get(FIELDS["type"]) or "", row.get(FIELDS["detail"]) or None)
            if not labels:
                continue
            when = _parse_ts(row.get(FIELDS["requested"]))
            if when is None:
                continue
            try:
                lat, lng = float(row[FIELDS["lat"]]), float(row[FIELDS["lng"]])
            except (KeyError, TypeError, ValueError):
                continue
            if not (math.isfinite(lat) and math.isfinite(lng)):
                continue
            key = _cell(lat, lng)
            for label in labels:
                grid[key].append((label, lat, lng, when, str(row.get(FIELDS["id"]) or "")))
    return dict(grid)


class SDAdapter:
    id = "sd"
    source_name = "Get It Done open data"

    def __init__(self, cache_dir: Path | None = None):
        self.cache_dir = Path(cache_dir) if cache_dir else CACHE_DIR
        self._lock = threading.Lock()
        self._warm_lock = threading.Lock()
        self._as_of_dt: datetime | None = None
        self._index: dict[tuple[int, int], list[tuple[str, float, float, datetime, str]]] | None = None
        self._data_as_of: str | None = None

    @property
    def csv_path(self) -> Path:
        return self.cache_dir / CSV_NAME

    @property
    def meta_path(self) -> Path:
        return self.cache_dir / META_NAME

    def _read_meta(self) -> dict[str, Any]:
        try:
            return json.loads(self.meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def _data_as_of_from(self, meta: dict[str, Any]) -> str:
        when = _to_pacific_naive(meta["last_modified"]) if meta.get("last_modified") else None
        if when is None:
            try:
                when = datetime.fromtimestamp(self.csv_path.stat().st_mtime, _tz()).replace(tzinfo=None)
            except OSError:
                when = _pacific_now()
        return _iso(when)

    def warm(self) -> None:
        with self._warm_lock:
            self._warm()

    def _warm(self) -> None:
        try:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            meta = self._read_meta() if self.csv_path.exists() else {}
            try:
                fresh = _download(FILE_URL, self.csv_path, meta.get("etag"), meta.get("last_modified"))
            except Exception:
                fresh = None
                if not self.csv_path.exists():
                    return
            if fresh is not None:
                meta = {"etag": fresh.get("etag"), "last_modified": fresh.get("last_modified")}
                try:
                    self.meta_path.write_text(json.dumps(meta), encoding="utf-8")
                except OSError:
                    pass
            elif self._index is not None:
                return
            if not self.csv_path.exists():
                return
            index = build_index(self.csv_path)
            as_of = self._data_as_of_from(meta)
            with self._lock:
                self._index = index
                self._data_as_of = as_of
                self._as_of_dt = _parse_ts(as_of)
        except Exception:
            return

    def _unchecked(self, label: str) -> dict[str, Any]:
        return {
            "label": label,
            "address": None,
            "nearby_open": [],
            "nearby_checked": False,
            "fix_time": self._fix_time(label),
            "data_as_of": self._data_as_of or _iso(_pacific_now()),
        }

    @staticmethod
    def _fix_time(label: str) -> dict[str, Any] | None:
        ft = FIX_TIMES.get(label)
        if not ft:
            return None
        return {"median_days": float(ft["median_days"]), "p75_days": float(ft["p75_days"]),
                "n": int(ft["n"]), "scope": str(ft["scope"])}

    def context(self, label: str, lat: float, lng: float) -> dict[str, Any]:
        try:
            with self._lock:
                index, as_of, as_of_dt = self._index, self._data_as_of, self._as_of_dt
            if label not in _RULES:
                return self._unchecked(label)
            if index is None:
                return self._unchecked(label)
            now = _pacific_now()
            if as_of_dt is None or now - as_of_dt > timedelta(days=STALE_DAYS):
                return self._unchecked(label)
            lat, lng = float(lat), float(lng)
            since = now - timedelta(days=NEARBY_DAYS)
            gi, gj = _cell(lat, lng)
            hits = []
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    for lb, rlat, rlng, when, rid in index.get((gi + di, gj + dj), ()):
                        if lb != label or when < since:
                            continue
                        d = _haversine_m(lat, lng, rlat, rlng)
                        if d <= RADIUS_M:
                            hits.append((when, d, rid))
            hits.sort(key=lambda h: h[0], reverse=True)
            items = [{
                "service_request_id": rid,
                "distance_m": round(d, 1),
                "requested_at": _iso(when),
                "days_open": round(max((now - when).total_seconds() / 86400, 0.0), 2),
                "status": "Open",
                "address": None,
            } for when, d, rid in hits[:NEARBY_MAX]]
            return {
                "label": label,
                "address": None,
                "nearby_open": items,
                "nearby_checked": True,
                "fix_time": self._fix_time(label),
                "data_as_of": as_of or _iso(now),
            }
        except Exception:
            return self._unchecked(label)
