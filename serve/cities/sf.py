"""San Francisco: serve.citydata (DataSF vw6y-z8j6), unchanged. The body is exactly v1's. A failure is logged by
its exception's class only, never its message, which can carry a DataSF URL with the point in its query."""
from __future__ import annotations

import logging

from serve.cities.base import unchecked

log = logging.getLogger("snap311")


class SFAdapter:
    id = "sf"
    source_name = "DataSF"

    def context(self, label: str, lat: float, lng: float) -> dict:
        try:
            from serve.citydata import get_context

            return get_context(label, lat, lng)
        except Exception as e:
            log.warning("sf context failed for %s: %s", label, type(e).__name__)
            return unchecked(label)

    def unchecked(self, label: str) -> dict:
        from serve.citydata import unchecked_context

        return unchecked_context(label)

    def warm(self) -> None:
        from serve.citydata import warm_cache

        warm_cache()
