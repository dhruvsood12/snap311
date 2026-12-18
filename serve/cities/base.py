"""The interface every city adapter in serve/cities/ follows, and the unchecked /context body they fall back to."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Protocol


class CityAdapter(Protocol):
    """context() returns the v1 /context body fields for this city (the keys serve.citydata.get_context returns).
    Parts the city does not support are null, with nearby_checked False. It never raises: on any failure it
    returns unchecked(label). warm() fills the adapter's caches at startup and may use the network."""

    id: str
    source_name: str

    def context(self, label: str, lat: float, lng: float) -> dict: ...

    def warm(self) -> None: ...


def unchecked(label: str) -> dict:
    return {"label": label, "address": None, "nearby_open": [], "nearby_checked": False, "fix_time": None,
            "data_as_of": datetime.now(timezone.utc).isoformat(timespec="seconds")}
