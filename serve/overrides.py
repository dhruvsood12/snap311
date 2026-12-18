"""Test and review overrides for the city hosts the API calls (serve/README.md).

SNAP311_SF_API_URL, SNAP311_LA_API_URL and SNAP311_SD_FILE_URL each replace one city's URL, so a test or a review
probe can point the API at a fake server (serve/tests/api_harness.py). Each module reads its variable once, at
import, through url(). A value takes effect only if it is an https URL whose host is a loopback IP literal:
127.0.0.0/8, or ::1 (in brackets), or an IPv4-mapped 127.0.0.0/8 address. It may not carry a user part, a scope ID,
whitespace or a control character. Any other value is ignored, http and localhost included (a name needs a resolver
to mean loopback). The real host stays, and a warning names the variable but not its value. An override that takes
effect logs a warning naming the city and "loopback test override active", with no path or query, so a stray value
shows in the server log. The city modules send the SODA app token only to their real host, never to an override.
"""
from __future__ import annotations

import ipaddress
import logging
import os
import urllib.parse

log = logging.getLogger("snap311")


def loopback_host(host) -> bool:
    """True for a 127.0.0.0/8 or ::1 address literal, or an IPv4-mapped 127.0.0.0/8 one. A name is never loopback
    here, and neither is an address with a scope ID."""
    if not isinstance(host, str) or "%" in host:
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    mapped = getattr(ip, "ipv4_mapped", None)
    return ip.is_loopback or (mapped is not None and mapped.is_loopback)


def loopback_url(value, schemes=("https",)) -> bool:
    """True for a URL in schemes whose host is a loopback address, with nothing that urllib and http.client could
    read as another host: no user part, whitespace or control character (urlsplit drops a tab or newline that
    urllib keeps)."""
    if not isinstance(value, str) or any(c.isspace() or ord(c) < 32 for c in value):
        return False
    try:
        parts = urllib.parse.urlsplit(value)
        parts.port
    except ValueError:
        return False
    return parts.scheme in schemes and "@" not in parts.netloc and loopback_host(parts.hostname)


def url(name: str, real: str, city: str) -> str:
    """The value of the environment variable name when it is an https URL on a loopback address, else real."""
    value = os.environ.get(name)
    if not value:
        return real
    if not loopback_url(value):
        log.warning("%s is ignored: an override must be an https URL on a loopback IP address; %s uses its real host",
                    name, city)
        return real
    log.warning("%s: loopback test override active (%s, https://%s)", city, name, urllib.parse.urlsplit(value).netloc)
    return value
