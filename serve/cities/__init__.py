"""City adapters by pack id. serve.context sends a point to ADAPTERS.get(jurisdiction.id, ADAPTERS["ca_generic"]).

An adapter PR registers itself with one line in ADAPTERS: "<id>": _adapter("<module>", "<class>").
"""
from __future__ import annotations

import importlib

from serve.cities.base import CityAdapter


def _adapter(module: str, name: str) -> CityAdapter:
    return getattr(importlib.import_module(f"serve.cities.{module}"), name)()


ADAPTERS: dict[str, CityAdapter] = {
    "sf": _adapter("sf", "SFAdapter"),
    "la": _adapter("la", "LAAdapter"),
    "sd": _adapter("sd", "SDAdapter"),
    "ca_generic": _adapter("generic", "GenericAdapter"),
}
