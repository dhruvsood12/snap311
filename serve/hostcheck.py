"""Answers only a request whose Host is this server's, so DNS rebinding can't reach the API (serve/README.md, issue #324),
and none that a browser sent from another website (issue #322).

A page can point its own domain name at a server on localhost or a home network. The visitor's browser then treats the
two as one site, but it still sends that name as the Host. HostCheck is the outermost middleware, so such a request is
refused before a limit, a route or a call, on every path and for a WebSocket handshake. This is no login: any program
that can reach the port can send "Host: localhost".

The app reads no byte of a refused body, but the server receives the rest and discards it. The answer doesn't close the
connection, since a client that is still uploading a photo would then report a lost connection and never show it.

Host has to be localhost, an IP address (rebinding needs a name) or a name in API_HOSTS, with any port. Letter case and
one trailing dot of a name don't matter, and an IPv6 address is in brackets. Any other name is a 421, Misdirected
Request: nothing else here answers 421, so it says what is wrong wherever only the status is shown, as in the app. A
missing, repeated or malformed Host is a 400, as RFC 9112 asks. X-Forwarded-Host is never read.

A request for a name of ours that another website had a browser send is a 403 (_from_another_site). Such a page can't
read an answer, but a form upload and a plain GET need no preflight, so it could have a visitor's browser run /classify,
or have /context ask a city. The check is here and not in those routes so that every route has it, a new one too.

Starlette's TrustedHostMiddleware isn't enough: it can't allow every IP address, takes the first of two Hosts, compares
a trailing dot, and answers in plain text."""
import ipaddress
import logging
import re

from fastapi.responses import JSONResponse

log = logging.getLogger("snap311")
UNKNOWN_HOST = {"error": "unknown_host", "detail": "this server does not answer to that host name"}
BAD_HOST = {"error": "bad_request", "detail": "the request needs one valid Host header"}
OTHER_SITE = {"error": "other_site", "detail": "this server does not answer a request from another website"}
HOST_MAX = 300
_NAME = re.compile(r"[a-z0-9_-]+(?:\.[a-z0-9_-]+)*")
_HOST = re.compile(r"(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::([0-9]{1,5}))?")


def allowed_names(setting):
    """The names in API_HOSTS, which is comma-separated: an exact name, or a leading dot for any name under one, such as
    ".tunnel.example". What follows a leading dot needs a dot of its own and can't end in a number, so ".com" opens
    nothing. A "*", a scheme, a port or a path is no part of a name either. Such an entry is dropped with a warning that
    gives its place in the list and not its text."""
    names = set()
    for place, text in enumerate((setting or "").split(","), 1):
        if not text.strip():
            continue
        entry = text.strip().lower().removesuffix(".")
        name = entry.removeprefix(".")
        too_wide = entry != name and ("." not in name or name.rpartition(".")[2].isdigit())
        if _NAME.fullmatch(name) and not too_wide:
            names.add(entry)
        else:
            log.warning("entry %d of API_HOSTS is ignored: it is not a plain host name, or a leading dot and one "
                        "(serve/README.md)", place)
    return frozenset(names)


def _host(headers):
    """The request's Host without its port: an address object, or a name in lower case without a trailing dot. None when
    it is missing, repeated or malformed."""
    values = [value for name, value in headers if name.lower() == b"host"]
    if len(values) != 1 or len(values[0]) > HOST_MAX:
        return None
    match = _HOST.fullmatch(values[0].decode("latin-1").lower())
    if match is None or int(match[2] or 0) > 65535:
        return None
    host = match[1]
    bracketed = host.startswith("[")
    try:
        address = ipaddress.ip_address(host.strip("[]"))
        return address if (address.version == 6) is bracketed else None
    except ValueError:
        name = host.removesuffix(".")
        return name if _NAME.fullmatch(name) else None


def _from_another_site(headers):
    """Whether a browser says that another website sent the request. Sec-Fetch-Site, which no page can set, decides when
    it is there: only "same-origin" and "none" (the person opened the address) pass. Without it, an Origin has to be the
    address in Host, so "null" doesn't pass. The app and curl send neither, and pass. So does a plain GET to an http
    address that isn't this computer's own, where a browser sends neither (serve/README.md)."""
    def sent(header):
        return {value for name, value in headers if name.lower() == header}

    if site := sent(b"sec-fetch-site"):
        return not site <= {b"same-origin", b"none"}
    ours = {scheme + host for host in sent(b"host") for scheme in (b"http://", b"https://")}
    return not sent(b"origin") <= ours


class HostCheck:
    """The check. It says once, when the server starts, which names it answers to, and once, at the first refused name,
    which setting to change. Neither that line nor an answer repeats what a request sent."""

    def __init__(self, app, names=frozenset()):
        self.app = app
        self.names = frozenset(names) | {"localhost"}
        self.under = tuple(name for name in names if name.startswith("."))
        self.said = False

    def _ours(self, host):
        return not isinstance(host, str) or host in self.names or host.endswith(self.under)

    def _say_names(self):
        listed = ", ".join(sorted(self.names - {"localhost"}))
        if listed:
            log.warning("the API answers to localhost, any IP address and these names from API_HOSTS: %s. It refuses any "
                        "other host name (serve/README.md)", listed)
        else:
            log.warning("the API answers to localhost and any IP address. It refuses any host name, a tunnel's included, "
                        "that isn't in API_HOSTS, which is empty (serve/README.md)")

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            self._say_names()
            return await self.app(scope, receive, send)
        headers = scope.get("headers") or []
        host = _host(headers)
        ours = host is not None and self._ours(host)
        if ours and not _from_another_site(headers):
            return await self.app(scope, receive, send)
        if host is not None and not ours and not self.said:
            self.said = True
            log.warning("refused a host name this server doesn't answer to. If it is yours, such as a tunnel's, put it "
                        "in API_HOSTS and start the server again (serve/README.md). This is said once.")
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 1008, "reason": ""})
        status, error = (403, OTHER_SITE) if ours else (400, BAD_HOST) if host is None else (421, UNKNOWN_HOST)
        await JSONResponse(error, status_code=status)(scope, receive, send)
