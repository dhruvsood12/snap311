"""Test and review overrides for the city hosts the API calls (serve/README.md).

SNAP311_SF_API_URL, SNAP311_LA_API_URL and SNAP311_SD_FILE_URL each replace one city's URL, so a test or a review
probe can point the API at a fake server (serve/tests/api_harness.py). Each module reads its variable once, at
import, through url(). A value takes effect only if it is an https URL whose host is a loopback IP literal:
127.0.0.0/8, or ::1 (in brackets), or an IPv4-mapped 127.0.0.0/8 address. It may not carry a user part, a scope ID,
whitespace or a control character. Any other value is ignored, http and localhost included (a name needs a resolver
to mean loopback). The real host stays, and a warning names the variable but not its value. An override that takes
effect logs a warning naming the city and "loopback test override active", with no path or query, so a stray value
shows in the server log. The city modules send the SODA app token only to their real host, never to an override.

ANTHROPIC_BASE_URL, read by serve/claude_report.py and serve/app.py through anthropic_base_url(), is gated the same
way, since the API key goes wherever it points: it takes effect only as an https URL on the official host
(api.anthropic.com, port 443) or on exactly 127.0.0.1 or ::1, never a name such as localhost, with no user part,
whitespace or control character, an empty or "/" path, and no query or fragment (no "?" or "#" at all), so the SDK's
request paths are never joined onto another path. Unset or empty, it is the official URL. Any other value turns the
report writer off, as a missing key does, with one warning per value that names the setting but not its value. A
loopback value that takes effect is warned about once per value too, naming the setting and the loopback origin, as a
city override is, so a stray one shows in the server log.

has_userinfo() is the one check every redirect guard uses (serve/citydata.py, serve/cities/la.py, serve/cities/sd.py):
urlsplit().hostname drops a user part, so a guard that compares hostnames alone would follow
https://x@<its own host>/.
"""
from __future__ import annotations

import ipaddress
import logging
import os
import urllib.parse

log = logging.getLogger("snap311")
ANTHROPIC_SETTING = "ANTHROPIC_BASE_URL"
ANTHROPIC_HOST = "api.anthropic.com"
ANTHROPIC_URL = f"https://{ANTHROPIC_HOST}"
ANTHROPIC_LOOPBACK = (ipaddress.ip_address("127.0.0.1"), ipaddress.ip_address("::1"))
_anthropic_refused: set = set()
_anthropic_loopback_warned: set = set()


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


def has_userinfo(value) -> bool:
    """True when a URL, or a urlsplit() result, carries a user part: a username or a password, even an empty one, or
    an "@" anywhere in its netloc."""
    parts = urllib.parse.urlsplit(value) if isinstance(value, str) else value
    return parts.username is not None or parts.password is not None or "@" in parts.netloc


def _clean_parts(value):
    """urlsplit(value) when value is a string with no whitespace or control character (urlsplit drops a tab or
    newline that urllib keeps), no user part and a port that parses, else None."""
    if not isinstance(value, str) or any(c.isspace() or ord(c) < 32 for c in value):
        return None
    try:
        parts = urllib.parse.urlsplit(value)
        parts.port
    except ValueError:
        return None
    return None if has_userinfo(parts) else parts


def loopback_url(value, schemes=("https",)) -> bool:
    """True for a URL in schemes whose host is a loopback address, with nothing that urllib and http.client could
    read as another host: no user part, whitespace or control character."""
    parts = _clean_parts(value)
    return parts is not None and parts.scheme in schemes and loopback_host(parts.hostname)


def _anthropic_loopback(host) -> bool:
    """True for an address literal equal to 127.0.0.1 or ::1, with no scope ID. Never a name."""
    if not isinstance(host, str) or "%" in host:
        return False
    try:
        return ipaddress.ip_address(host) in ANTHROPIC_LOOPBACK
    except ValueError:
        return False


def anthropic_url_allowed(value) -> bool:
    """True for an https URL on ANTHROPIC_HOST at port 443, or on 127.0.0.1 or ::1 at any port, whose path is empty or
    "/" and which has no "?" or "#". No user part, whitespace or control character, as for loopback_url."""
    parts = _clean_parts(value)
    if parts is None or parts.scheme != "https" or parts.path not in ("", "/") or "?" in value or "#" in value:
        return False
    if parts.hostname == ANTHROPIC_HOST:
        return parts.port in (None, 443)
    return _anthropic_loopback(parts.hostname)


def anthropic_base_url():
    """The base URL the Claude API client may use: ANTHROPIC_BASE_URL when anthropic_url_allowed takes it, ANTHROPIC_URL
    when it is unset or empty, else None, which callers treat as a report writer that is not configured. A refused
    value is warned about once, by the setting's name and never its value. A loopback value that is taken is warned
    about once, by the setting's name and its origin (https://127.0.0.1:port or https://[::1]:port)."""
    value = os.environ.get(ANTHROPIC_SETTING)
    if not value:
        return ANTHROPIC_URL
    if anthropic_url_allowed(value):
        parts = urllib.parse.urlsplit(value)
        if parts.hostname != ANTHROPIC_HOST and value not in _anthropic_loopback_warned:
            _anthropic_loopback_warned.add(value)
            log.warning("%s is a loopback test override (https://%s): the report writer sends the API key, the photo "
                        "and the resident's text there", ANTHROPIC_SETTING, parts.netloc)
        return value
    if value not in _anthropic_refused:
        _anthropic_refused.add(value)
        log.warning("%s is refused: it must be an https URL on %s or on 127.0.0.1 or ::1; the report writer is off",
                    ANTHROPIC_SETTING, ANTHROPIC_HOST)
    return None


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
