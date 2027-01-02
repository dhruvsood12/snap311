"""San Diego: Get It Done open requests (seshat.datasd.org daily file), read from a local cache.

warm() downloads the file with a conditional GET into memory, checks the whole file and builds the index from it
before it replaces the cached copy in serve/cache/ or its ETag, so a cut-off or malformed download never becomes the
cache, nor does one with under half the rows of the kept file while that file is still fresh enough to serve.
The cached copy has only the columns in _Pack.kept(). The city's file also has text that residents typed: this module
never writes that to disk, and warm() cuts down or removes what an earlier version left of it. Only a broken pack, which
names no columns, leaves an earlier full copy as it is.
One DEADLINE_S budget covers the whole download: a watchdog shuts down its sockets at the deadline, so a peer
that trickles or stalls at any stage cannot hold it. warm() installs a valid cached file before it tries the
network. A file with under half the rows of the kept one is rejected, but the same shrink seen on
ACCEPT_SHRINK_PUBLICATIONS distinct publications in a row is accepted. health_status() reports when SD is dark.
context() reads only the in-memory index; a day of wall-clock time after the last success it starts one background refresh and answers from the current
index meanwhile. A failed refresh is retried after an hour of monotonic time; while an index is loaded and new
files keep being rejected, the wait doubles up to a day. A broken SD pack turns this adapter off (every answer
unchecked) without touching the other cities.
SNAP311_SD_FILE_URL replaces the pack's live_check.file for a test or review server, only with an https URL on a
loopback address (serve/overrides.py); any other value is ignored.
Every failure is logged by its exception's class only, never its message. A refresh's failure, which health_status
reports as last_error, is logged and kept by serve.logfilter.error_classes: its classes and any HTTP status
("HTTPError (HTTP 404)").
"""
from __future__ import annotations

import contextlib
import csv
import hashlib
import http.client
import io
import json
import logging
import math
import os
import re
import socket
import ssl
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone, tzinfo
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, BinaryIO, Iterable, NamedTuple

from serve import logfilter, overrides, packs

log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
FIX_TIMES_PATH = Path(__file__).resolve().parent / "data" / "sd_fix_times.json"
CACHE_DIR = ROOT / "serve" / "cache"
CSV_NAME = "sd_open_requests.csv"
META_NAME = "sd_open_requests.meta.json"
LOCK_NAME = "sd_open_requests.lock"
PART_SUFFIX = ".kept.part"

RADIUS_M = 75
NEARBY_DAYS = 30
NEARBY_MAX = 5
CELL_M = 100
REF_LAT = 32.7157
TIMEOUT_S = 120
DEADLINE_S = 600
MAX_BYTES = 128 * 1024 * 1024
CHUNK = 1 << 20
USER_AGENT = "snap311-city-context"
STALE_DAYS = 3
REFRESH_S = 24 * 3600
RETRY_S = 3600
MAX_BACKOFF_S = 24 * 3600
PART_MAX_AGE_S = 24 * 3600
CLOCK_BACK_SLACK_S = 300
MIN_ROWS_PER_LINE = 0.5
MIN_ROWS_VS_LAST = 0.5
ACCEPT_SHRINK_PUBLICATIONS = 2
SHRINK_SAME_TOL = 0.1
MIN_PUBLICATION_GAP_S = 12 * 3600
MAX_MISSHAPEN = 0.01
TZ_NAME = "America/Los_Angeles"
_ID = re.compile(r"[0-9]{1,32}")
_NEEDED_FIELDS = ("id", "requested", "type", "detail", "status", "lat", "lng")
AREA_COLUMN = "comm_plan_name"
_OK, _FAILED, _REJECTED = "ok", "failed", "rejected"

_monotonic = time.monotonic
_wall = time.time

Entry = tuple[str, float, float, datetime, str]


class _Pack(NamedTuple):
    file_url: str
    fields: dict[str, str]
    open_statuses: frozenset[str]
    rules: dict[str, list[dict[str, Any]]]
    by_service: dict[str, list[tuple[str, str | None, str | None]]]

    def kept(self) -> list[str]:
        """The columns the cached copy has: the index's, and the one serve/area_name.py reads."""
        return [*(self.fields[k] for k in _NEEDED_FIELDS), AREA_COLUMN]


def _parse_pack(pack: Any) -> _Pack | None:
    try:
        live = pack["live_check"]
        file_url = live["file"]
        if not isinstance(file_url, str) or urllib.parse.urlsplit(file_url).scheme != "https":
            raise ValueError("live_check.file is not an https URL")
        fields = {str(k): str(v) for k, v in live["fields"].items()}
        missing = [k for k in _NEEDED_FIELDS if k not in fields]
        if missing:
            raise KeyError(f"live_check.fields lacks {missing}")
        open_statuses = frozenset(str(s) for s in live["open_statuses"])
        rules = {label: list(entry["match"]) for label, entry in pack["types"].items() if entry.get("live_check")}
        by_service: dict[str, list[tuple[str, str | None, str | None]]] = defaultdict(list)
        for label, matches in rules.items():
            for m in matches:
                by_service[m["service_name"]].append((label, m["detail"], m["detail_prefix"]))
        return _Pack(file_url, fields, open_statuses, rules, dict(by_service))
    except Exception as e:
        log.warning("sd pack has no usable live_check (%s); the SD adapter answers unchecked", type(e).__name__)
        return None


_PACK = packs.PACKS.get("sd")
_CFG = _parse_pack(_PACK)
if _CFG is not None:
    _CFG = _CFG._replace(file_url=overrides.url("SNAP311_SD_FILE_URL", _CFG.file_url, "sd"))
FILE_URL = _CFG.file_url if _CFG else None

_DLAT = CELL_M / 111320.0
_DLNG = CELL_M / (111320.0 * math.cos(math.radians(REF_LAT)))


def _fix_entry(ft: Any) -> dict[str, Any]:
    entry = {"median_days": float(ft["median_days"]), "p75_days": float(ft["p75_days"]), "n": int(ft["n"]),
             "scope": str(ft["scope"])}
    if not (math.isfinite(entry["median_days"]) and math.isfinite(entry["p75_days"])):
        raise ValueError("a fix time is not a finite number")
    return entry


def _load_fix_times() -> dict[str, dict[str, Any]]:
    """The committed per-label fix times. A missing or malformed file means no fix times, logged once."""
    try:
        raw = json.loads(FIX_TIMES_PATH.read_text(encoding="utf-8"))
        return {str(label): _fix_entry(ft) for label, ft in raw.items()}
    except Exception as e:
        log.warning("sd fix times unusable (%s); answering without fix times", type(e).__name__)
        return {}


FIX_TIMES = _load_fix_times()


def _nth_sunday(year: int, month: int, n: int) -> datetime:
    first = datetime(year, month, 1)
    return first + timedelta(days=(6 - first.weekday()) % 7 + 7 * (n - 1))


class _UsPacific(tzinfo):
    """US Pacific from the 2007 DST rule, for a host without a tz database. Honours fold like zoneinfo: in the
    repeated November hour fold=0 is PDT and fold=1 is PST; in the skipped March hour fold=0 is PST."""

    _HOUR = timedelta(hours=1)

    @staticmethod
    def _wall_bounds(year: int) -> tuple[datetime, datetime]:
        return _nth_sunday(year, 3, 2) + timedelta(hours=2), _nth_sunday(year, 11, 1) + timedelta(hours=2)

    def _in_dst_utc(self, utc: datetime) -> bool:
        start = _nth_sunday(utc.year, 3, 2) + timedelta(hours=10)
        end = _nth_sunday(utc.year, 11, 1) + timedelta(hours=9)
        return start <= utc < end

    def fromutc(self, dt: datetime) -> datetime:
        naive = dt.replace(tzinfo=None, fold=0)
        if self._in_dst_utc(naive):
            return (naive - timedelta(hours=7)).replace(tzinfo=self, fold=0)
        wall = naive - timedelta(hours=8)
        end = self._wall_bounds(wall.year)[1]
        return wall.replace(tzinfo=self, fold=1 if end - self._HOUR <= wall < end else 0)

    def utcoffset(self, dt: datetime | None) -> timedelta:
        return timedelta(hours=-8) + self.dst(dt)

    def dst(self, dt: datetime | None) -> timedelta:
        if dt is None:
            return timedelta(0)
        wall = dt.replace(tzinfo=None, fold=0)
        start, end = self._wall_bounds(wall.year)
        if dt.fold:
            on = start <= wall < end - self._HOUR
        else:
            on = start + self._HOUR <= wall < end
        return self._HOUR if on else timedelta(0)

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


def _origin(parts: urllib.parse.SplitResult) -> tuple[str, str, int]:
    return parts.scheme, (parts.hostname or "").lower(), parts.port or 443


class _SameHostRedirect(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only from https to https on the same host and port, with no user part
    (overrides.has_userinfo); refuses every other one that parses as a URL, one whose port can't be read included,
    and closes that one's response. A Location with a malformed bracketed host raises ValueError before this check.
    A relative Location is joined to the request's URL before the check. A followed redirect's response is closed
    before urllib would read its body, which it reads whole, without a cap."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        old, new = urllib.parse.urlsplit(req.full_url), urllib.parse.urlsplit(target)
        try:
            same = _origin(new) == _origin(old)
        except ValueError:
            same = False
            if fp is not None:
                fp.close()
        if old.scheme != "https" or not same or overrides.has_userinfo(new):
            raise urllib.error.HTTPError(newurl, code, f"redirect refused ({msg})", headers, fp)
        follow = super().redirect_request(req, fp, code, msg, headers, target)
        if follow is not None and fp is not None:
            fp.close()
        return follow


_getaddrinfo = socket.getaddrinfo
_new_socket = socket.socket
_ambient = threading.local()


class _Watchdog:
    """One per _download. At DEADLINE_S it shuts down every socket the download opened, so a read, a connect
    or a TLS handshake blocked in another call returns at once whatever the peer is doing."""

    def __init__(self, seconds: float):
        self.end = _monotonic() + seconds
        self.expired = threading.Event()
        self._lock = threading.Lock()
        self._socks: list[socket.socket] = []
        self._timer = threading.Timer(seconds, self._fire)
        self._timer.daemon = True
        self._timer.name = "sd-watchdog"
        self._timer.start()

    def left(self) -> float:
        return self.end - _monotonic()

    def budget(self) -> float:
        return max(min(TIMEOUT_S, self.left()), 0.001)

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


_dns_lock = threading.Lock()
_dns_helper: threading.Thread | None = None


def _resolve(host: str, port: int, dog: _Watchdog) -> list:
    """Looks the host up in one daemon helper. A lookup cannot be cancelled, so while an earlier helper is
    still stuck a new attempt starts no second one and fails at once as a name lookup failure."""
    global _dns_helper
    box: dict[str, Any] = {}
    done = threading.Event()

    def run() -> None:
        try:
            box["infos"] = _getaddrinfo(host, port, 0, socket.SOCK_STREAM)
        except BaseException as e:
            box["error"] = e
        finally:
            done.set()

    with _dns_lock:
        if _dns_helper is not None and _dns_helper.is_alive():
            raise socket.gaierror(socket.EAI_AGAIN, "an earlier name lookup is still stuck")
        helper = _dns_helper = threading.Thread(target=run, name="sd-dns", daemon=True)
        helper.start()
    if not done.wait(max(min(TIMEOUT_S, dog.left()), 0)):
        raise TimeoutError(f"looking up {host} took too long")
    if "error" in box:
        raise box["error"]
    return box["infos"]


def _connect(host: str, port: int, dog: _Watchdog) -> socket.socket:
    last: OSError | None = None
    for family, kind, proto, _, addr in _resolve(host, port, dog):
        if dog.left() <= 0:
            raise TimeoutError(f"connecting to {host} took longer than {DEADLINE_S} s")
        sock = _new_socket(family, kind, proto)
        dog.track(sock)
        try:
            sock.settimeout(dog.budget())
            sock.connect(addr)
        except OSError as e:
            dog.untrack(sock)
            sock.close()
            last = e
            continue
        dog.untrack(sock)
        return sock
    raise last or OSError(f"no address for {host}")


class _TrackedHTTPS(http.client.HTTPSConnection):
    def __init__(self, *args, dog: _Watchdog, **kwargs):
        super().__init__(*args, **kwargs)
        self._dog = dog

    def connect(self) -> None:
        dog = self._dog
        sock = _connect(self.host, self.port, dog)
        dog.track(sock)
        try:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass
        try:
            if self._tunnel_host:
                self.sock = sock
                self._tunnel()
            tls = self._context.wrap_socket(sock, server_hostname=self._tunnel_host or self.host,
                                            do_handshake_on_connect=False)
        except BaseException:
            dog.untrack(sock)
            sock.close()
            raise
        dog.track(tls)
        dog.untrack(sock)
        self.sock = tls
        tls.settimeout(dog.budget())
        tls.do_handshake()


class _TrackedHTTPSHandler(urllib.request.HTTPSHandler):
    def __init__(self, context, dog: _Watchdog):
        super().__init__(context=context)
        self._dog = dog

    def https_open(self, req):
        dog = self._dog
        return self.do_open(lambda host, **kw: _TrackedHTTPS(host, dog=dog, **kw), req, context=self._context)


def _opener() -> urllib.request.OpenerDirector:
    dog = getattr(_ambient, "dog", None)
    context = _ssl_context()
    https = _TrackedHTTPSHandler(context, dog) if dog is not None else urllib.request.HTTPSHandler(context=context)
    return urllib.request.build_opener(https, _SameHostRedirect())


def _open(req: urllib.request.Request, timeout: float):
    return _opener().open(req, timeout=timeout)


def _unlink(path: Path) -> None:
    try:
        Path(path).unlink()
    except OSError:
        pass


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
    cfg = _CFG
    if cfg is None:
        return []
    out = []
    for label, want, prefix in cfg.by_service.get(service, ()):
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


def _content_length(headers) -> int | None:
    raw = headers.get("Content-Length")
    if raw is None:
        return None
    try:
        n = int(raw)
    except ValueError:
        raise ValueError(f"bad Content-Length {raw!r}") from None
    if n < 0:
        raise ValueError(f"bad Content-Length {raw!r}")
    return n


def _set_read_timeout(r, seconds: float) -> None:
    sock = getattr(getattr(getattr(r, "fp", None), "raw", None), "_sock", None)
    if sock is not None:
        sock.settimeout(seconds)


def _save(r, dest: BinaryIO, deadline: float | None = None) -> dict[str, Any]:
    """Reads the body with read1 and, before each call, caps the socket timeout at the time left before the
    deadline (DEADLINE_S from now unless _download passes the time its watchdog ends). A body sent with a
    Content-Length or to EOF therefore ends by the deadline however it trickles or stalls. _download's
    watchdog shuts the socket down at the deadline, which also ends the cases a per-read timeout cannot:
    a trickled chunk-size line or trailer, the status line and headers, redirects and the TLS handshake."""
    status = getattr(r, "status", 200)
    if status != 200:
        raise ValueError(f"unexpected HTTP status {status}")
    expected = _content_length(r.headers)
    if expected is not None and expected > MAX_BYTES:
        raise ValueError(f"Content-Length {expected} is over the {MAX_BYTES} byte cap")
    if deadline is None:
        deadline = _monotonic() + DEADLINE_S
    read = getattr(r, "read1", r.read)
    got = 0
    while True:
        left = deadline - _monotonic()
        if left <= 0:
            raise TimeoutError(f"download took longer than {DEADLINE_S} s")
        _set_read_timeout(r, min(TIMEOUT_S, left))
        block = read(CHUNK)
        if not block:
            break
        got += len(block)
        if got > MAX_BYTES:
            raise ValueError(f"download is over the {MAX_BYTES} byte cap")
        dest.write(block)
    if expected is not None and got != expected:
        raise ValueError(f"short read: {got} of {expected} bytes" if got < expected
                         else f"read {got} bytes, Content-Length {expected}")
    return {"etag": r.headers.get("ETag"), "last_modified": r.headers.get("Last-Modified")}


def _download(url: str, dest: BinaryIO, etag: str | None, last_modified: str | None) -> dict[str, Any] | None:
    """Writes the body to dest, which _fetch keeps in memory, and returns its ETag and Last-Modified, or None on 304.
    A URL that is not https, or has a user part, is refused before any request."""
    if urllib.parse.urlsplit(url).scheme != "https":
        raise ValueError("refusing a URL that is not https")
    if overrides.has_userinfo(url):
        raise ValueError("refusing a URL with a user part")
    headers = {"User-Agent": USER_AGENT}
    if etag:
        headers["If-None-Match"] = etag
    if last_modified:
        headers["If-Modified-Since"] = last_modified
    req = urllib.request.Request(url, headers=headers)
    dog = _Watchdog(DEADLINE_S)
    _ambient.dog = dog
    try:
        try:
            r = _open(req, TIMEOUT_S)
        except urllib.error.HTTPError as e:
            e.close()
            if e.code == 304:
                return None
            raise
        with r:
            result = _save(r, dest, dog.end)
        if dog.expired.is_set():
            raise TimeoutError(f"download took longer than {DEADLINE_S} s")
        return result
    except BaseException as e:
        if isinstance(e, Exception) and (dog.expired.is_set() or dog.left() <= 0) \
                and not isinstance(e, TimeoutError):
            raise TimeoutError(f"download took longer than {DEADLINE_S} s") from e
        raise
    finally:
        _ambient.dog = None
        dog.close()


@contextlib.contextmanager
def _locked(path: Path):
    try:
        import fcntl
    except ImportError:
        yield
        return
    with open(path, "a") as f:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f.fileno(), fcntl.LOCK_UN)


def _newlines(f: BinaryIO) -> tuple[int, bool]:
    count, last = 0, b""
    f.seek(0)
    while True:
        block = f.read(CHUNK)
        if not block:
            break
        count += block.count(b"\n")
        last = block[-1:]
    return count, last == b"\n"


@contextlib.contextmanager
def _text(f: BinaryIO):
    """f from its start as text for the csv module. f stays open."""
    f.seek(0)
    text = io.TextIOWrapper(f, newline="", encoding="utf-8", errors="replace")
    try:
        yield text
    finally:
        text.detach()


def _cut(f: BinaryIO, dest: Path, columns: Iterable[str]) -> None:
    """Writes the rows of f to dest with these columns alone. A row with the wrong number of columns is left out: its
    values may stand under the wrong names."""
    with _text(f) as text, open(dest, "w", newline="", encoding="utf-8") as out:
        reader = csv.reader(text)
        header = next(reader, [])
        at = sorted(header.index(c) for c in columns if c in header)
        if not at:
            raise _Schema("none of the kept columns")
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow([header[i] for i in at])
        writer.writerows([row[i] for i in at] for row in reader if len(row) == len(header))


def build_index(f: BinaryIO, keys: Iterable[str] | None = None) -> tuple[dict[tuple[int, int], list[Entry]], int]:
    """Index of open, mapped rows by 100 m cell, and the number of data rows. Raises ValueError when the file is
    not a whole, well-formed open-requests file: missing columns, no rows, cut off, a csv error, or far fewer
    rows than lines. keys are the pack's fields the file must have: by default all of them, as the city's file does."""
    cfg = _CFG
    if cfg is None:
        raise ValueError("the sd pack has no usable live_check")
    lines, whole = _newlines(f)
    if not whole:
        raise _CutOff("the file is empty or does not end with a newline, so it was cut off")
    grid: dict[tuple[int, int], list[Entry]] = defaultdict(list)
    records = misshapen = 0
    try:
        with _text(f) as text:
            reader = csv.reader(text)
            header = next(reader, None)
            if not header or not {cfg.fields[k] for k in keys or cfg.fields} <= set(header):
                raise _Schema("missing columns")
            col = {k: header.index(cfg.fields[k]) for k in _NEEDED_FIELDS}
            width = len(header)
            for row in reader:
                records += 1
                if len(row) != width:
                    misshapen += 1
                    continue
                if row[col["status"]] not in cfg.open_statuses:
                    continue
                labels = labels_for(row[col["type"]], row[col["detail"]] or None)
                if not labels:
                    continue
                rid = row[col["id"]]
                if not _ID.fullmatch(rid):
                    continue
                when = _parse_ts(row[col["requested"]])
                if when is None:
                    continue
                try:
                    lat, lng = float(row[col["lat"]]), float(row[col["lng"]])
                except ValueError:
                    continue
                if not (math.isfinite(lat) and math.isfinite(lng)):
                    continue
                key = _cell(lat, lng)
                for label in labels:
                    grid[key].append((label, lat, lng, when, rid))
    except csv.Error as e:
        raise ValueError(f"unreadable csv: {e}") from e
    if records == 0:
        raise ValueError("no data rows")
    if misshapen > records * MAX_MISSHAPEN:
        raise ValueError(f"{misshapen} of {records} rows have the wrong number of columns")
    if records < (lines - 1) * MIN_ROWS_PER_LINE:
        raise ValueError(f"only {records} rows parsed from {lines - 1} lines")
    return dict(grid), records


class _Shrunk(ValueError):
    pass


class _CutOff(ValueError):
    """The file is empty or does not end with a newline: a download cut off. Its own class, since failures are logged
    by class only."""


class _Schema(ValueError):
    """The file parses but lacks a column the pack names: a config mismatch, not a corrupt file."""


class SDAdapter:
    id = "sd"
    source_name = "Get It Done open data"
    offline = True

    def __init__(self, cache_dir: Path | None = None):
        self.cache_dir = Path(cache_dir) if cache_dir else CACHE_DIR
        self._lock = threading.Lock()
        self._warm_lock = threading.Lock()
        self._as_of_dt: datetime | None = None
        self._index: dict[tuple[int, int], list[Entry]] | None = None
        self._data_as_of: str | None = None
        self._rows: int | None = None
        self._ok_wall: float | None = None
        self._retry_at: float | None = None
        self._rejections = 0
        self._shrunk: list[tuple[int, str, float]] = []
        self._refreshing = False
        self._refresher: threading.Thread | None = None
        self._last_error: str | None = None

    @property
    def csv_path(self) -> Path:
        return self.cache_dir / CSV_NAME

    @property
    def meta_path(self) -> Path:
        return self.cache_dir / META_NAME

    @property
    def lock_path(self) -> Path:
        return self.cache_dir / LOCK_NAME

    def _temp(self, suffix: str) -> tuple[int, Path]:
        fd, name = tempfile.mkstemp(dir=self.cache_dir, prefix="sd.", suffix=suffix)
        return fd, Path(name)

    def _read_meta(self) -> dict[str, Any]:
        try:
            meta = json.loads(self.meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return meta if isinstance(meta, dict) else {}

    def _write_meta(self, meta: dict[str, Any]) -> None:
        tmp = None
        try:
            fd, tmp = self._temp(".meta.tmp")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(json.dumps(meta))
            os.replace(tmp, self.meta_path)
        except OSError as e:
            if tmp is not None:
                _unlink(tmp)
            _unlink(self.meta_path)
            log.warning("sd could not save the ETag (%s); the next refresh is a full download", type(e).__name__)

    def _data_as_of_from(self, meta: dict[str, Any]) -> str:
        when = _to_pacific_naive(meta["last_modified"]) if meta.get("last_modified") else None
        if when is None:
            try:
                when = datetime.fromtimestamp(self.csv_path.stat().st_mtime, _tz()).replace(tzinfo=None)
            except OSError:
                when = _pacific_now()
        return _iso(when)

    def _install(self, index: dict[tuple[int, int], list[Entry]], meta: dict[str, Any], rows: int) -> None:
        as_of = self._data_as_of_from(meta)
        with self._lock:
            self._index = index
            self._rows = rows
            self._data_as_of = as_of
            self._as_of_dt = _parse_ts(as_of)

    def _tidy(self) -> None:
        self._sweep()
        self._load_cached(self._read_meta() if self.csv_path.exists() else {})

    def tidy(self) -> None:
        """What warm() does before it downloads: loads the cached copy, and clears what an earlier version left of the
        city's whole file. For a start that doesn't warm San Diego, because the boundary file is missing."""
        with self._warm_lock:
            self._tidy()

    def warm(self) -> None:
        """Refreshes the cache and index. Raises RuntimeError, after logging why, when no fresh file was
        confirmed; the adapter keeps answering from a cached file it could load."""
        with self._warm_lock:
            self._tidy()
            ok = self._warm()
            reason = self._last_error
        if not ok:
            raise RuntimeError(reason or "sd open-requests file not refreshed")

    def _warm(self) -> bool:
        try:
            outcome = self._refresh()
        except Exception as e:
            outcome = self._fail(f"refresh failed: {logfilter.error_classes(e)}")
        with self._lock:
            if outcome == _OK:
                self._ok_wall, self._retry_at, self._rejections = _wall(), None, 0
                self._shrunk = []
            elif outcome == _REJECTED and self._index is not None:
                self._rejections += 1
                self._retry_at = _monotonic() + min(RETRY_S * 2 ** (self._rejections - 1), MAX_BACKOFF_S)
            else:
                self._retry_at = _monotonic() + RETRY_S
        return outcome == _OK

    def _due(self) -> bool:
        if self._retry_at is not None:
            return _monotonic() >= self._retry_at
        if self._ok_wall is None:
            return False
        elapsed = _wall() - self._ok_wall
        return elapsed < -CLOCK_BACK_SLACK_S or elapsed >= REFRESH_S

    def _fail(self, reason: str, outcome: str = _FAILED) -> str:
        with self._lock:
            as_of = self._data_as_of if self._index is not None else None
        self._last_error = f"{reason}; " + (f"serving the cached file as of {as_of}" if as_of else "no SD data loaded")
        log.warning("sd open-requests %s", self._last_error)
        return outcome

    def _load_cached(self, meta: dict[str, Any]) -> bool:
        if self._index is not None:
            return True
        if _CFG is None:
            return False
        if not self.csv_path.exists():
            return False
        try:
            with open(self.csv_path, "rb") as f:
                index, rows = build_index(f, _NEEDED_FIELDS)
        except _Schema as e:
            log.warning("sd cached open-requests file does not fit the pack (%s); kept it, answering unchecked",
                        type(e).__name__)
            self._cut_down()
            return False
        except Exception as e:
            log.warning("sd cached open-requests file rejected (%s); removed it and its ETag", type(e).__name__)
            _unlink(self.csv_path)
            _unlink(self.meta_path)
            return False
        self._install(index, meta, rows)
        self._cut_down()
        return True

    def _holds_more(self) -> bool:
        with open(self.csv_path, "rb") as f, _text(f) as text:
            return not set(next(csv.reader(text), [])) <= set(_CFG.kept())

    def _replace(self, f: BinaryIO, mtime_ns: int | None = None) -> None:
        """Puts the kept columns of f in the cached copy's place. On an error the cached copy stays as it was."""
        fd, part = self._temp(PART_SUFFIX)
        os.close(fd)
        try:
            _cut(f, part, _CFG.kept())
            if mtime_ns is not None:
                os.utime(part, ns=(mtime_ns, mtime_ns))
            os.replace(part, self.csv_path)
        finally:
            _unlink(part)

    def _cut_down(self) -> None:
        """Cuts a full copy of the city's file, which an earlier version kept, down to the kept columns. Its time and
        its ETag stay. When that fails, the copy and its ETag are removed."""
        try:
            if not self._holds_more():
                return
            with _locked(self.lock_path):
                if self._holds_more():
                    with open(self.csv_path, "rb") as f:
                        self._replace(f, os.fstat(f.fileno()).st_mtime_ns)
        except Exception as e:
            _unlink(self.csv_path)
            _unlink(self.meta_path)
            log.warning("sd could not cut an earlier version's full copy down (%s); %s", type(e).__name__,
                        "it is still there" if self.csv_path.exists() else "removed it and its ETag")

    def _last_rows(self, meta: dict[str, Any]) -> int | None:
        rows = meta.get("rows")
        if isinstance(rows, int) and rows > 0:
            return rows
        with self._lock:
            return self._rows

    def _floor_applies(self, meta: dict[str, Any]) -> bool:
        if not self.csv_path.exists():
            return False
        kept = _parse_ts(self._data_as_of_from(meta))
        return kept is not None and _pacific_now() - kept <= timedelta(days=STALE_DAYS)

    def _shrink_persists(self, rows: int, digest: str) -> bool:
        """Records a file rejected only for its row count. True when it is the ACCEPT_SHRINK_PUBLICATIONS-th
        publication in a row whose row counts are within SHRINK_SAME_TOL of the first and which arrives at least
        MIN_PUBLICATION_GAP_S of monotonic time after it. A publication is a body with a sha256 not seen in the
        run, whatever its ETag or Last-Modified say: the same bytes served again count once. A different body
        that arrives sooner is ignored, so a file regenerated on every request cannot count itself twice."""
        if any(digest == d for _, d, _ in self._shrunk):
            return False
        now = _monotonic()
        if self._shrunk:
            first_rows, _, first_at = self._shrunk[0]
            if abs(rows - first_rows) > SHRINK_SAME_TOL * first_rows:
                self._shrunk = []
            elif now - first_at < MIN_PUBLICATION_GAP_S:
                return False
        self._shrunk.append((rows, digest, now))
        if len(self._shrunk) >= ACCEPT_SHRINK_PUBLICATIONS:
            self._shrunk = []
            return True
        return False

    def health_status(self) -> dict[str, Any]:
        """For /health. dark is True when SD's live checks answer unchecked: no usable pack or index, or the
        loaded file is past STALE_DAYS, which is what a refresh failing for that long leaves behind."""
        with self._lock:
            index, as_of, as_of_dt = self._index, self._data_as_of, self._as_of_dt
        reason = None
        if _CFG is None:
            reason = "no usable live_check in the sd pack"
        elif index is None:
            reason = "no SD data loaded"
        elif as_of_dt is None or _pacific_now() - as_of_dt > timedelta(days=STALE_DAYS):
            reason = f"the loaded file is over {STALE_DAYS} days old"
        return {"id": self.id, "dark": reason is not None, "reason": reason, "data_as_of": as_of,
                "last_error": self._last_error}

    def _sweep(self) -> None:
        """Removes the part files a crash left: this version's after PART_MAX_AGE_S, and an earlier version's, which
        can hold the city's whole file, at once."""
        cutoff = _wall() - PART_MAX_AGE_S
        for p in self.cache_dir.glob("sd.*.part"):
            try:
                if not p.name.endswith(PART_SUFFIX) or p.stat().st_mtime < cutoff:
                    p.unlink()
            except OSError:
                pass

    def _refresh(self) -> str:
        cfg = _CFG
        if cfg is None:
            return self._fail("refresh skipped: the sd pack has no usable live_check")
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._sweep()
        return self._fetch(cfg, self._read_meta() if self.csv_path.exists() else {})

    def _fetch(self, cfg: _Pack, meta: dict[str, Any]) -> str:
        hint = meta if self._index is not None else {}
        body = io.BytesIO()
        try:
            fresh = _download(cfg.file_url, body, hint.get("etag"), hint.get("last_modified"))
        except Exception as e:
            self._load_cached(meta)
            return self._fail(f"download failed: {logfilter.error_classes(e)}")
        if fresh is None:
            if self._load_cached(meta):
                self._last_error = None
                return _OK
            return self._fail("not modified, but the cached file is missing or invalid")
        last = self._last_rows(meta) if self._floor_applies(meta) else None
        try:
            index, rows = build_index(body)
            if last is not None and rows < last * MIN_ROWS_VS_LAST:
                if not self._shrink_persists(rows, hashlib.sha256(body.getbuffer()).hexdigest()):
                    raise _Shrunk(f"{rows} rows, under {MIN_ROWS_VS_LAST:.0%} of the {last} in the last good "
                                  f"file; the same shrink in a second, different publication is accepted, or "
                                  f"once the kept file is over {STALE_DAYS} days old, or after {CSV_NAME} and "
                                  f"{META_NAME} are deleted from the cache")
                log.warning("sd accepts a file of %d rows, under %.0f%% of the %d before, as the %dth "
                            "agreeing publication", rows, MIN_ROWS_VS_LAST * 100, last, ACCEPT_SHRINK_PUBLICATIONS)
            else:
                self._shrunk = []
        except Exception as e:
            if not isinstance(e, _Shrunk):
                self._shrunk = []
            self._load_cached(meta)
            return self._fail(f"new file rejected ({logfilter.error_classes(e)}); kept the previous file", _REJECTED)
        meta = {"etag": fresh.get("etag"), "last_modified": fresh.get("last_modified"), "rows": rows}
        with _locked(self.lock_path):
            self._replace(body)
            self._write_meta(meta)
        self._install(index, meta, rows)
        self._last_error = None
        return _OK

    def _maybe_refresh(self) -> None:
        if _CFG is None:
            return
        with self._lock:
            if self._refreshing or not self._due():
                return
            self._refreshing = True
        try:
            t = threading.Thread(target=self._refresh_in_background, name="sd-refresh", daemon=True)
            self._refresher = t
            t.start()
        except Exception as e:
            log.warning("sd could not start a background refresh: %s", type(e).__name__)
            with self._lock:
                self._refreshing = False

    def _refresh_in_background(self) -> None:
        try:
            with self._warm_lock:
                with self._lock:
                    due = self._due()
                if due:
                    self._warm()
        except Exception as e:
            log.warning("sd background refresh failed: %s", type(e).__name__)
        finally:
            with self._lock:
                self._refreshing = False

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
        return dict(ft) if ft else None

    def context(self, label: str, lat: float, lng: float) -> dict[str, Any]:
        try:
            with self._lock:
                index, as_of, as_of_dt = self._index, self._data_as_of, self._as_of_dt
            self._maybe_refresh()
            cfg = _CFG
            if cfg is None or label not in cfg.rules or index is None:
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
