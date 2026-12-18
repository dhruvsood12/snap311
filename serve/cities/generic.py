"""The rest of California, and points outside it: no live data, so the unchecked body. Filing comes from the pack."""
from __future__ import annotations

from serve.cities.base import unchecked


class GenericAdapter:
    id = "ca_generic"
    source_name = ""
    offline = True

    def context(self, label: str, lat: float, lng: float) -> dict:
        return unchecked(label)

    def warm(self) -> None:
        return None
