"""Keeps a resident's location out of uvicorn's access log.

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

attach() adds the filter to the "uvicorn.access" logger once; serve/app.py calls it when it is imported, which is after
uvicorn has applied its logging config and before the first request. It is a logger filter, so it runs before every
handler of that logger, uvicorn's own and any a log config adds."""
import logging

ACCESS_LOGGER = "uvicorn.access"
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


def attach(logger_name=ACCESS_LOGGER):
    """Adds an AccessLogRedaction to the logger unless it already has one, and returns the logger."""
    logger = logging.getLogger(logger_name)
    if not any(isinstance(f, AccessLogRedaction) for f in logger.filters):
        logger.addFilter(AccessLogRedaction())
    return logger
