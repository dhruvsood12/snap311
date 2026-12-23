"""The name of the area near a point on the live map, for people who can't see the map (#306).

    from serve.area_name import area_name
    area_name(37.765, -122.419, "sf")   # "Mission", or None

area_name(rounded_lat, rounded_lng, jurisdiction_id) answers for San Francisco (sf), Los Angeles (la) and San Diego
(sd), and None for any other place. It takes the point the map stores, and rounds it again as the map does (roundCoord
in convex/functions/reports.ts), so an exact point never leaves this module. It blocks for at most TIMEOUT_S, never
raises, and every failure is None. Nothing about a point or its name is kept once the call returns, though after a
failed name lookup the discarded exception can hold it until Python's next garbage collection. Nothing is logged here.
The adapters log one warning when they refuse a redirect, with the host only.

- **How.** Of the city's reports within 300 m that carry an area name, whatever their type, status or date, the
  NEAREST nearest vote, and the name most of them have wins. A tie goes to the nearest report.
- **Names.** serve/cities/data/area_names.json has one table per city, from the city's own value to the name we show,
  chosen by hand. A value that isn't in its table gives no name, so no text a city sends can reach the map. It still
  votes, so a point among reports we have no name for isn't given a neighbour's.
- **San Francisco.** DataSF's analysis_neighborhood, through serve.citydata._soql: within_circle on the rounded point.
- **Los Angeles.** MyLA311's locator_sr_neigborhood_council_1 (the city's spelling), through serve.cities.la._soql: a
  box around the rounded point, since the point column is empty. It reads the pack's dataset, and history_dataset when
  that has no name near the point, as in January, when a new year's dataset is almost empty.
- **San Diego.** comm_plan_name in the open-requests file serve/cities/sd.py keeps, with no request. The first call
  starts one thread that indexes the file. Every call made before that index is ready waits for it within TIMEOUT_S,
  and is None if it takes longer. When the adapter replaces the file, the names on hand answer while the new one is
  read.
- **Requests.** Both network cities are asked for the 75 m around the point first, and for 300 m only when that holds
  fewer than NEAREST named reports: one or two queries a call in San Francisco, and up to four in Los Angeles once
  history_dataset names another dataset. TIMEOUT_S covers all of them together. Each query names the area and nothing
  about the problem. Hosts, redirects, headers, the app token and the size cap are the adapters' own.
- **Calls at once.** At most AT_ONCE calls for each network city; one more is None at once. A name lookup can't be
  cancelled and can outlive its call, so these calls also have a DNS pool of their own, AT_ONCE for each city (dns_pool
  in the adapters). Stuck lookups fill that pool and never the one /context needs.

clean_area_name is the rule for any name on the public map, and AREA_NAME_CHARS its character set. Every shown name is
checked against it when this module is imported. The map's own check should use the same rule. In JavaScript, put
AREA_NAME_CHARS into a regex literal, /^[...]{1,60}$/, or build the pattern with String.raw: a quoted string can end at
the apostrophe, and it drops the backslash in front of the hyphen. Use no flag, or u alone: with v the pattern is a
syntax error, and with i or iu it takes letters from outside the set. Replace every curly apostrophe and every run of
spaces, not only the first (the g flag). serve/tests/fixtures/area_name_examples.json has what the rule accepts and
refuses.

Known limits:
- A query returns at most ROWS_MAX rows, newest first, at 75 m and at 300 m. More reports than that around a point is
  ordinary in San Francisco. The five nearest are then the nearest of the newest ROWS_MAX, so many new reports 290 m
  away can win over older ones 80 m away.
- Near the edge of an area the nearest reports can be on the other side of it, so the name is of an area near the
  point, not always the one it is in.
"""
from __future__ import annotations

import csv
import functools
import json
import math
import re
import sys
import threading
import time
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path
from typing import Any

from serve import citydata
from serve.cities import ADAPTERS, la, sd

TABLES_PATH = Path(__file__).resolve().parent / "cities" / "data" / "area_names.json"
TIMEOUT_S = 2.0
NEAREST = 5
RADII_M = (75, 300)
ROWS_MAX = 1000
AT_ONCE = 2
SF_MARGIN_M = 1
BOX_M_PER_DEG = 111_000.0
SD_REACH = math.ceil(RADII_M[-1] / sd.CELL_M) + 1
SF_NAME = "analysis_neighborhood"
LA_NAME = "locator_sr_neigborhood_council_1"
SD_NAME = "comm_plan_name"

NAME_MAX = 60
AREA_NAME_LETTERS = r"A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF"
AREA_NAME_CHARS = AREA_NAME_LETTERS + r" .,'&()/:\-"
_NAME = re.compile(rf"(?! )(?=.*[{AREA_NAME_LETTERS}])[{AREA_NAME_CHARS}]{{1,{NAME_MAX}}}(?<! )")

Named = tuple[float, float, str]
Near = list[tuple[float, str]]

_clock = time.monotonic
_lock = threading.Lock()
_calls = {city: threading.BoundedSemaphore(AT_ONCE) for city in ("sf", "la")}
_lookups = {city: threading.BoundedSemaphore(AT_ONCE) for city in ("sf", "la")}
_sd_index: tuple[tuple, dict[tuple[int, int], list[Named]]] | None = None
_sd_build: threading.Event | None = None


def clean_area_name(text: Any) -> str | None:
    """text as it may go on the public map, or None. NFC, a curly apostrophe made straight, runs of spaces made one;
    then 1 to NAME_MAX characters of AREA_NAME_CHARS with a letter among them and no space at either end. Anything
    else is refused, never cut or repaired. The letters are A to Z and the accented ones of Latin-1, which is all the
    tables need: their only other letter is ñ."""
    if not isinstance(text, str):
        return None
    text = re.sub(" +", " ", unicodedata.normalize("NFC", text).replace("\u2019", "'"))
    return text if _NAME.fullmatch(text) else None


def _load_tables() -> dict[str, dict[str, str]]:
    """The committed tables. ValueError for a shown name that clean_area_name refuses or would change."""
    tables = json.loads(TABLES_PATH.read_text(encoding="utf-8"))
    for city, table in tables.items():
        for raw, shown in table.items():
            if shown is None or clean_area_name(shown) != shown:
                raise ValueError(f"{TABLES_PATH.name}: {city} shows {shown!r} for {raw!r}, which is not a clean name")
    return tables


TABLES = _load_tables()


def _rounded(value: float) -> float:
    """roundCoord in convex/functions/reports.ts: to 3 decimals, a half up as Math.round does it, never minus zero (a
    whole number over 1000 can't be)."""
    scaled = value * 1000
    whole = math.floor(scaled)
    return (whole + (scaled - whole >= 0.5)) / 1000


def _left(deadline: float) -> float:
    left = deadline - _clock()
    if left <= 0:
        raise TimeoutError("area name: out of time")
    return left


def _on_the_map(lat: float, lng: float) -> bool:
    return abs(lat) <= 90 and abs(lng) <= 180


def _named(rows: Iterable[Any], name: Any, lat: Any, lng: Any) -> Iterator[Named]:
    for row in rows:
        try:
            rlat, rlng, raw = float(row[lat]), float(row[lng]), row[name]
        except (LookupError, TypeError, ValueError, OverflowError):
            continue
        if isinstance(raw, str) and raw.strip() and _on_the_map(rlat, rlng):
            yield rlat, rlng, raw


def _search(fetch: Callable[[int, float], Iterable[Named]], lat: float, lng: float, deadline: float) -> Near:
    """(metres, raw name) of the named reports out to the first of RADII_M that holds NEAREST of them. fetch gets a
    radius and the seconds left. A wider radius returns the inner reports again, so only those past it are added."""
    found: Near = []
    inner = -1.0
    for radius_m in RADII_M:
        reports = fetch(radius_m, _left(deadline))
        _left(deadline)
        for rlat, rlng, raw in reports:
            metres = citydata.haversine_m(lat, lng, rlat, rlng)
            if inner < metres <= radius_m:
                found.append((metres, raw))
        if len(found) >= NEAREST:
            break
        inner = radius_m
    return found


def _sf_fetch(lat: float, lng: float, radius_m: int, timeout: float) -> Iterator[Named]:
    """DataSF may measure on a slightly larger Earth than haversine_m, so it is asked for SF_MARGIN_M more. _search
    keeps our own radius, so a report near the edge is never lost between the two."""
    rows = citydata._soql({"$select": f"{SF_NAME},lat,long",
                           "$where": f"within_circle(point, {lat:.3f}, {lng:.3f}, {radius_m + SF_MARGIN_M}) "
                                     f"AND {SF_NAME} IS NOT NULL",
                           "$order": "requested_datetime DESC", "$limit": ROWS_MAX}, timeout)
    return _named(rows, SF_NAME, "lat", "long")


def _sf_near(lat: float, lng: float, deadline: float) -> Near:
    return _search(functools.partial(_sf_fetch, lat, lng), lat, lng, deadline)


def _la_fetch(dataset: str, lat: float, lng: float, radius_m: int, timeout: float) -> Iterator[Named]:
    at_lat, at_lng = la._F["lat"], la._F["lng"]
    dlat = radius_m / BOX_M_PER_DEG
    dlng = dlat / math.cos(math.radians(lat))
    rows = la._soql(dataset, {"$select": f"{LA_NAME},{at_lat},{at_lng}",
                              "$where": f"{LA_NAME} IS NOT NULL "
                                        f"AND {at_lat} between {lat - dlat:.6f} and {lat + dlat:.6f} "
                                        f"AND {at_lng} between {lng - dlng:.6f} and {lng + dlng:.6f}",
                              "$order": f"{la._F['created']} DESC", "$limit": ROWS_MAX}, timeout)
    return _named(rows, LA_NAME, at_lat, at_lng)


def _la_near(lat: float, lng: float, deadline: float) -> Near:
    found: Near = []
    for dataset in dict.fromkeys(filter(None, (la._LIVE["dataset"], la._LIVE.get("history_dataset")))):
        found = _search(functools.partial(_la_fetch, dataset, lat, lng), lat, lng, deadline)
        if found:
            break
    return found


def _read_sd(path: Path) -> dict[tuple[int, int], list[Named]]:
    """Every report in the file with a point and an area name, by the adapter's 100 m cells."""
    grid: dict[tuple[int, int], list[Named]] = defaultdict(list)
    with open(path, newline="", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f)
        header = next(reader, None) or []
        columns = [header.index(c) for c in (SD_NAME, sd._CFG.fields["lat"], sd._CFG.fields["lng"])]
        for lat, lng, raw in _named(reader, *columns):
            grid[sd._cell(lat, lng)].append((lat, lng, sys.intern(raw)))
    return dict(grid)


def _build_sd(path: Path, stamp: tuple, done: threading.Event) -> None:
    global _sd_index, _sd_build
    index = None
    try:
        index = stamp, _read_sd(path)
    except Exception:
        pass
    finally:
        with _lock:
            _sd_index, _sd_build = index or _sd_index, None
        done.set()


def _sd_grid(deadline: float) -> dict[tuple[int, int], list[Named]]:
    """The index of the file the adapter keeps, read again when that file changes, in one thread at a time. While a
    new file is read the last index answers; with none yet, waits for it until deadline. Raises with no file."""
    global _sd_build
    path = ADAPTERS["sd"].csv_path
    st = path.stat()
    stamp = st.st_ino, st.st_mtime_ns, st.st_size
    with _lock:
        index, build = _sd_index, _sd_build
        if index is not None and index[0] == stamp:
            return index[1]
        if build is None:
            build = threading.Event()
            threading.Thread(target=_build_sd, args=(path, stamp, build), name="sd-area-index", daemon=True).start()
            _sd_build = build
    if index is None:
        build.wait(_left(deadline))
        index = _sd_index
    if index is None:
        raise LookupError("no San Diego area names yet")
    return index[1]


def _sd_within(grid: dict[tuple[int, int], list[Named]], lat: float, lng: float) -> Near:
    row, col = sd._cell(lat, lng)
    reach = range(-SD_REACH, SD_REACH + 1)
    near = ((citydata.haversine_m(lat, lng, rlat, rlng), raw) for i in reach for j in reach
            for rlat, rlng, raw in grid.get((row + i, col + j), ()))
    return [(metres, raw) for metres, raw in near if metres <= RADII_M[-1]]


def _sd_near(lat: float, lng: float, deadline: float) -> Near:
    return _sd_within(_sd_grid(deadline), lat, lng)


def _limited(city: str, adapter: Any, near: Callable[[float, float, float], Near], lat: float, lng: float,
             deadline: float) -> Near:
    """near, unless AT_ONCE calls for the city are running already. Its name lookups come from the city's own pool."""
    if not _calls[city].acquire(blocking=False):
        raise BlockingIOError("area name: enough calls for this city already")
    try:
        with adapter.dns_pool(_lookups[city]):
            return near(lat, lng, deadline)
    finally:
        _calls[city].release()


_NEAR = {"sf": functools.partial(_limited, "sf", citydata, _sf_near),
         "la": functools.partial(_limited, "la", la, _la_near), "sd": _sd_near}


def _winner(near: Near, table: dict[str, str]) -> str | None:
    """The name most of the NEAREST nearest reports have, the nearest report's on a tie. The values the table lacks
    count together as None."""
    names = [table.get(raw) for _, raw in sorted(near)[:NEAREST]]
    votes = Counter(names)
    return max(names, key=votes.__getitem__, default=None)


def area_name(rounded_lat: float, rounded_lng: float, jurisdiction_id: str) -> str | None:
    """The name we show for the area near the point the map stores, or None. jurisdiction_id is the resolver's id for
    that point. Blocks for at most TIMEOUT_S and never raises."""
    try:
        deadline = _clock() + TIMEOUT_S
        near = _NEAR[jurisdiction_id]
        lat, lng = _rounded(rounded_lat), _rounded(rounded_lng)
        if not _on_the_map(lat, lng):
            return None
        return _winner(near(lat, lng, deadline), TABLES[jurisdiction_id])
    except Exception:
        return None
