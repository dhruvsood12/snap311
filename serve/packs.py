"""Jurisdiction packs (contracts/jurisdictions/*.json) and work groups (contracts/work_groups.json), read once.

    from serve import packs
    packs.request_type("la", "graffiti")   # {"name": "Graffiti Removal", "department": ..., ...}
    packs.filing(jurisdiction, "graffiti")  # {"name": "MyLA311", "url": "https://myla311.lacity.gov", ...}

Every value is copied from a pack; nothing here writes a name, link or phone number of its own. A ca_generic
city is looked up by name among the pack's cities and an unincorporated point by its county. A place that is
not listed, or is listed without a link, gets its name only, with url None: a city resident is never sent to
the county's page, and a county is never matched to a city of the same name.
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
    return {"name": name, "url": place["web"], "phone": place.get("phone"), "app": place.get("app"),
            "verified_on": place.get("verified_on")}


def _adapter_filing(pack: dict, label: str) -> dict:
    channels = pack["channels"]
    web = channels.get("web") or {}
    app = channels.get("app_ios") or channels.get("app_android") or {}
    phones = channels.get("phone") or []
    out = {"name": web.get("name") or pack["name"], "url": web.get("url"),
           "phone": phones[0]["number"] if phones else None, "app": app.get("name"),
           "verified_on": pack.get("last_verified")}
    redirect = (pack.get("not_handled") or {}).get(label, {}).get("redirect")
    if redirect:
        return {"name": redirect["name"], "url": redirect["url"], "phone": redirect["phone"], "app": None,
                "verified_on": pack.get("last_verified") if redirect["url"] else None}
    return out


def filing(j, label: str) -> dict:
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
