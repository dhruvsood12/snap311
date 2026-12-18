"""Body of GET /context for V2.

Without the boundary file (serve.geo.resolver.available() is False) this is serve.citydata.get_context,
unchanged: v1. With it, the point is resolved to a jurisdiction, that city's adapter writes the v1 body fields,
and the pack adds jurisdiction, request_type, filing and pack_version. For San Francisco the body is v1's body
plus those four keys.
"""
from __future__ import annotations

from serve import packs
from serve.cities import ADAPTERS
from serve.geo import resolver
from serve.geo.resolver import Jurisdiction


def jurisdiction_fields(j: Jurisdiction, label: str) -> dict:
    return {"jurisdiction": j.to_contract(), "request_type": packs.request_type(j.id, label),
            "filing": packs.filing(j, label), "pack_version": packs.pack_version(j.id)}


def get_context(label: str, lat: float, lng: float) -> dict:
    if not resolver.available():
        from serve.citydata import get_context as v1_context

        return v1_context(label, lat, lng)
    if label not in packs.WORK_GROUPS:
        raise ValueError("unknown label; see contracts/categories.json")
    j = resolver.resolve(lat, lng)
    adapter = ADAPTERS.get(j.id, ADAPTERS["ca_generic"])
    return {**adapter.context(label, lat, lng), **jurisdiction_fields(j, label)}
