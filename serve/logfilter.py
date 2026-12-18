"""Keeps a resident's location out of uvicorn's access log and its WebSocket handshake lines.

/context and /jurisdiction are GETs, so the app sends the photo's exact lat and lng in the query string, and
uvicorn's access log would write them to the terminal and to any log a proxy or supervisor keeps. AccessLogRedaction
replaces the query string of a request to /context, /jurisdiction or /classify with "?<redacted>" and leaves the rest
of the line (client, method, path, HTTP version, status) as uvicorn wrote it. Any other path keeps its query string.

uvicorn 0.54 logs each response on the "uvicorn.access" logger as
    access_logger.info('%s - "%s %s HTTP/%s" %d', client_addr, method, path_with_query, http_version, status)
(uvicorn/protocols/http/h11_impl.py and httptools_impl.py), where path_with_query is urllib.parse.quote(path),
then "?" and the raw query string when there is one. The filter rewrites only that third argument, and only when the
record has exactly that message and a five-item args tuple whose third item is a string. A record of any other shape
has its whole request line replaced (UNREADABLE_LINE), so a future uvicorn that changes the call can't leak a
location, and the filter never raises.

The path is matched without trailing slashes, ignoring case, and by its end, so "/context/" (which the router answers
with a redirect that carries the same query string) and a path behind uvicorn's --root-path ("/api/context") are
redacted too.

uvicorn logs a WebSocket handshake on the "uvicorn.error" logger instead, as '%s - "WebSocket %s" 403' (also
"[accepted]" and "%d"), with the same path and query string as its second argument
(uvicorn/protocols/websockets/websockets_impl.py, websockets_sansio_impl.py and wsproto_impl.py). The app has no
WebSocket route, so an upgrade to /context?lat=..&lng=.. is refused with that 403 line. ErrorLogRedaction passes every
string argument of a "uvicorn.error" record through the same redact_path, so it needs no exact message, and leaves
every other record as it is. A record it can't read becomes "<redacted>", and it never raises either.

attach() adds each filter to its logger once; serve/app.py calls it when it is imported, which is after uvicorn has
applied its logging config and before the first request. They are logger filters, so they run before every handler of
those loggers, uvicorn's own and any a log config adds.

Known limits: with --log-level trace, uvicorn's "uvicorn.asgi" logger writes every ASGI scope, query string included,
by design (uvicorn/middleware/message_logger.py), and no filter here touches it; never run the API at trace level with
real users. Logs kept by a proxy or tunnel in front of the API are out of reach too."""
import logging

ACCESS_LOGGER = "uvicorn.access"
ERROR_LOGGER = "uvicorn.error"
ACCESS_FORMAT = '%s - "%s %s HTTP/%s" %d'
REDACTED_PATHS = ("/context", "/jurisdiction", "/classify")
REDACTED_QUERY = "?<redacted>"
UNREADABLE_LINE = ("-", "-", "<redacted>", "-", 0)


def redact_path(path_with_query):
    """path_with_query with the query string of a redacted path replaced by REDACTED_QUERY; any other unchanged."""
    path, mark, _ = path_with_query.partition("?")
    if mark and path.rstrip("/").lower().endswith(REDACTED_PATHS):
        return path + REDACTED_QUERY
    return path_with_query


class AccessLogRedaction(logging.Filter):
    """Redacts the query string of /context, /jurisdiction and /classify in uvicorn's access records."""

    def filter(self, record):
        try:
            args = record.args
            if record.msg == ACCESS_FORMAT and type(args) is tuple and len(args) == 5 and type(args[2]) is str:
                record.args = (args[0], args[1], redact_path(args[2]), args[3], args[4])
            else:
                record.msg, record.args = ACCESS_FORMAT, UNREADABLE_LINE
        except Exception:
            record.msg, record.args = ACCESS_FORMAT, UNREADABLE_LINE
        return True


def _redacted_arg(value):
    return redact_path(value) if isinstance(value, str) else value


class ErrorLogRedaction(logging.Filter):
    """Redacts the query string of /context, /jurisdiction and /classify in any string argument of a uvicorn.error
    record, such as the path of a WebSocket handshake line."""

    def filter(self, record):
        try:
            args = record.args
            if type(args) is tuple:
                record.args = tuple(_redacted_arg(a) for a in args)
            elif isinstance(args, dict):
                record.args = {k: _redacted_arg(v) for k, v in args.items()}
        except Exception:
            record.msg, record.args = "<redacted>", ()
        return True


def attach():
    """Adds an AccessLogRedaction to "uvicorn.access" and an ErrorLogRedaction to "uvicorn.error", each unless the
    logger already has one."""
    for name, kind in ((ACCESS_LOGGER, AccessLogRedaction), (ERROR_LOGGER, ErrorLogRedaction)):
        logger = logging.getLogger(name)
        if not any(isinstance(f, kind) for f in logger.filters):
            logger.addFilter(kind())
