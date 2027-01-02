"""Body of GET /context for V2.

Without the boundary file (serve.geo.resolver.available() is False) this is serve.citydata.get_context,
unchanged: v1. serve/app.py uses that only for a point inside the app's v1 San Francisco box and makes no city call
for any other. With the file, the point is resolved to a jurisdiction, that city's adapter writes the v1 body fields,
and the pack adds jurisdiction, request_type, filing and pack_version. For San Francisco the body is v1's body
plus those four keys.

adapter_for() does the offline part (resolve the point, pick the adapter, read the pack) and returns the adapter,
so serve/app.py can run an offline adapter on the request thread, time-box only a city data call in that city's own
slots, and keep the four fields on a timeout. prepare() returns the body function instead.
"""
from __future__ import annotations

from typing import Callable

from serve import packs
from serve.cities import ADAPTERS
from serve.cities.base import CityAdapter
from serve.geo import resolver
from serve.geo.resolver import Jurisdiction


def answer_filing(j: Jurisdiction, label: str) -> dict:
    """The filing /context sends. San Francisco, Los Angeles and San Diego send their pack's. Any other place sends its
    name, and its link only with takes, the record of what its page named when someone read it. The generic pack's
    other links and its apps have no such record. Its phone numbers have one, phone_line, but the app shows a number
    only for the three cities. So none of them leaves the server (#313).
    packs.filing still reads them, because the report writer's evaluation builds two of its places' prompts from them."""
    filing = packs.filing(j, label)
    if j.kind == "adapter_city":
        return filing
    if filing.get("takes"):
        return {**filing, "phone": None, "app": None}
    return {"name": filing["name"], "url": None, "phone": None, "app": None, "verified_on": None}


def jurisdiction_fields(j: Jurisdiction, label: str) -> dict:
    return {"jurisdiction": j.to_contract(), "request_type": packs.request_type(j.id, label),
            "filing": answer_filing(j, label), "pack_version": packs.pack_version(j.id)}


def adapter_for(label: str, lat: float, lng: float) -> tuple[CityAdapter | None, dict]:
    """(the adapter that answers the point, V2 fields). Without the boundary file: (None, {}), and serve/app.py answers
    v1's body for a point inside the app's v1 San Francisco box and the empty one, with no city call, for any other."""
    if not resolver.available():
        return None, {}
    if label not in packs.WORK_GROUPS:
        raise ValueError("unknown label; see contracts/categories.json")
    j = resolver.resolve(lat, lng)
    return ADAPTERS.get(j.id, ADAPTERS["ca_generic"]), jurisdiction_fields(j, label)


def prepare(label: str, lat: float, lng: float) -> tuple[Callable[[str, float, float], dict], dict]:
    """(body function, V2 fields). Without the boundary file: (serve.citydata.get_context, {})."""
    adapter, fields = adapter_for(label, lat, lng)
    if adapter is None:
        from serve.citydata import get_context as v1_context

        return v1_context, {}
    return adapter.context, fields


def get_context(label: str, lat: float, lng: float) -> dict:
    body, fields = prepare(label, lat, lng)
    return {**body(label, lat, lng), **fields}
