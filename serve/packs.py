"""Jurisdiction packs (contracts/jurisdictions/*.json) and work groups (contracts/work_groups.json), read once.

    from serve import packs
    packs.request_type("la", "graffiti")   # {"name": "Graffiti Removal", "department": ..., ...}
    packs.filing(jurisdiction, "graffiti")  # {"name": "MyLA311", "url": "https://myla311.lacity.gov", ...}

Every value is copied from a pack; nothing here writes a name, link or phone number of its own. A ca_generic
city is looked up by name among the pack's cities and an unincorporated point by its county. A place that is
not listed, or is listed without a link, gets its name only, with url None: a city resident is never sent to
the county's page, and a county is never matched to a city of the same name. A link goes out with takes, the kinds
of problem its page named, only when someone read that page; the app opens no other.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACK_DIR = ROOT / "contracts" / "jurisdictions"
GENERIC = "ca_generic"

PACKS: dict[str, dict] = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(PACK_DIR.glob("*.json"))}
WORK_GROUPS: dict[str, str] = json.loads((ROOT / "contracts" / "work_groups.json").read_text(encoding="utf-8"))["labels"]

_PLACES = {(p["kind"], p["name"]): p for p in PACKS[GENERIC]["places"]}
_COUNTIES_BY_FIPS = {p["fips"]: p for p in PACKS[GENERIC]["places"] if p["kind"] == "county"}


def request_type(pack_id: str, label: str) -> dict | None:
    entry = (PACKS.get(pack_id) or {}).get("types", {}).get(label)
    if entry is None:
        return None
    return {"name": entry["request_type"][0], "department": (entry["department"] or [None])[0],
            "authority_group": WORK_GROUPS[label], "live_check": bool(entry["live_check"])}


def _name_only(name: str) -> dict:
    return {"name": name, "url": None, "phone": None, "app": None, "verified_on": None}


def _from_place(place: dict | None, name: str) -> dict:
    if place is None or not place.get("web"):
        return _name_only(name)
    takes = {"takes": list(place["takes"])} if place.get("takes") else {}
    return {"name": name, "url": place["web"], **takes, "phone": place.get("phone"), "app": place.get("app"),
            "verified_on": place.get("verified_on")}


def _marked_for(line: dict, label: str | None) -> bool:
    marked = line.get("reports_for")
    return marked == "all" or (isinstance(marked, list) and label in marked)


def _filing_with(name: str, url: str | None, line: dict | None, app: str | None, verified_on: str | None) -> dict:
    """A filing whose phone, if any, is one pack line: its number, and its label right after it."""
    phone = {"phone": line["number"], "phone_label": line["label"]} if line else {"phone": None}
    return {"name": name, "url": url, **phone, "app": app, "verified_on": verified_on}


def _adapter_filing(pack: dict, label: str | None) -> dict:
    """A city's own filing. A phone is offered only on a line the pack marks (`reports_for`) as taking reports
    of this label, and always with that line's label. For a not-handled label it is the redirect's line, and
    only if that line is marked for the label too. An urgent, police or relay line the pack does not mark is
    never offered, through the redirect either."""
    channels = pack["channels"]
    web = channels.get("web") or {}
    app = channels.get("app_ios") or channels.get("app_android") or {}
    phones = channels.get("phone") or []
    redirect = (pack.get("not_handled") or {}).get(label, {}).get("redirect")
    if redirect:
        line = next((p for p in phones if p["number"] == redirect["phone"] and _marked_for(p, label)), None)
        return _filing_with(redirect["name"], redirect["url"], line, None,
                            pack.get("last_verified") if redirect["url"] else None)
    line = next((p for p in phones if _marked_for(p, label)), None)
    return _filing_with(web.get("name") or pack["name"], web.get("url"), line, app.get("name"), pack.get("last_verified"))


def filing(j, label: str | None) -> dict:
    pack = PACKS.get(j.id)
    if pack is not None and pack.get("kind") == "adapter_city":
        return _adapter_filing(pack, label)
    if j.kind == "ca_city":
        return _from_place(_PLACES.get(("city", j.name)), j.name)
    if j.kind == "ca_unincorporated":
        county = _COUNTIES_BY_FIPS.get(j.county_fips) or _PLACES.get(("county", j.county or j.name))
        return _from_place(county, f"{j.county or j.name} County")
    return _name_only(j.name)


def pack_version(pack_id: str) -> str:
    return (PACKS.get(pack_id) or PACKS[GENERIC])["pack_version"]


def answering(boundaries_loaded: bool) -> list[str]:
    """Pack ids that can answer a /context: every city and generic pack once the boundary file is loaded,
    else only sf, through v1. caltrans never answers; it is a filing overlay."""
    if not boundaries_loaded:
        return ["sf"]
    return [pack_id for pack_id, doc in PACKS.items() if doc["kind"] in ("adapter_city", "generic")]
