"""The interface every city adapter in serve/cities/ follows, and the unchecked /context body they fall back to."""
from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Protocol


class CityAdapter(Protocol):
    """context() returns the v1 /context body fields for this city (the keys serve.citydata.get_context returns).
    Parts the city does not support are null, with nearby_checked False. It never raises: on any failure it
    returns unchecked(label). warm() fills the adapter's caches at startup and may use the network. When it goes on in a
    thread of its own, it returns that thread, which looks at serve.warmup.stop between two calls to the city. An
    adapter may also have a tidy(), which never uses the network: serve/app.py calls it at a start that doesn't warm it.

    An adapter whose context() never uses the network sets offline = True, and serve/app.py answers it on the request
    thread. Every other adapter runs in its own slots there (serve.app.CITY_SLOTS), apart from the other cities, and
    has unchecked(label): its body without the network, nearby_checked False with its cached fix time and that
    data's data_as_of. serve/app.py answers that when every slot of the city is taken."""

    id: str
    source_name: str

    def context(self, label: str, lat: float, lng: float) -> dict: ...

    def warm(self) -> threading.Thread | None: ...


def unchecked(label: str) -> dict:
    return {"label": label, "address": None, "nearby_open": [], "nearby_checked": False, "fix_time": None,
            "data_as_of": datetime.now(timezone.utc).isoformat(timespec="seconds")}
