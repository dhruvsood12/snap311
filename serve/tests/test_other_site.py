"""serve/hostcheck.py also refuses a request that a browser sent from another website (issue #322), on every path and
before any limit, body, route or call. The app and curl send neither header it reads, so they aren't affected.

Requests go in as in test_host_check.py, whose copy of the app, fakes and helpers these tests use."""
import pytest

from serve.tests import api_harness, test_contracts, test_host_check
from serve.tests.test_access_log import HTTP, served
from serve.tests.test_host_check import ask, map_untouched, reached, report_body, untouched, upload

client, calls, api = test_host_check.client, test_host_check.calls, test_host_check.api
clock, convex = test_host_check.clock, test_host_check.convex
OTHER = {"error": "other_site", "detail": "this server does not answer a request from another website"}
HOST = "127.0.0.1:8000"
OURS = b"http://127.0.0.1:8000"
SITE, ORIGIN = b"sec-fetch-site", b"origin"

FROM_ANOTHER_SITE = {
    "another site": [(SITE, b"cross-site")], "a sibling name or port": [(SITE, b"same-site")],
    "a word browsers don't use": [(SITE, b"elsewhere")], "an empty word": [(SITE, b"")],
    "our origin doesn't outweigh it": [(SITE, b"cross-site"), (ORIGIN, OURS)],
    "said twice": [(SITE, b"same-origin"), (SITE, b"cross-site")],
    "only an origin": [(ORIGIN, b"https://another-site.example")], "a hidden origin": [(ORIGIN, b"null")],
    "our name in theirs": [(ORIGIN, b"http://127.0.0.1:8000.evil.example")], "another port": [(ORIGIN, b"http://127.0.0.1:3000")],
    "no port": [(ORIGIN, b"http://127.0.0.1")], "another scheme": [(ORIGIN, b"file://127.0.0.1:8000")],
    "no scheme": [(ORIGIN, b"127.0.0.1:8000")], "an empty origin": [(ORIGIN, b"")],
    "two origins": [(ORIGIN, OURS), (ORIGIN, b"https://another-site.example")],
    "capitals in the header": [(b"Sec-Fetch-Site", b"cross-site")]}
FROM_HERE = {
    "the app and curl": [], "our own page": [(SITE, b"same-origin"), (ORIGIN, OURS)],
    "our own page, origin hidden": [(SITE, b"same-origin"), (ORIGIN, b"null")],
    "an address the person opened": [(SITE, b"none")], "our own page, older browser": [(ORIGIN, OURS)],
    "our own page behind https": [(ORIGIN, b"https://127.0.0.1:8000")]}
REQUESTS = [("/classify", "POST"), ("/context", "GET"), ("/jurisdiction", "GET"), ("/report", "POST"), ("/map/save", "POST"),
            ("/map/confirm", "POST"), ("/health", "GET"), ("/report", "OPTIONS"), ("/nothing/here", "GET")]


@pytest.mark.parametrize("sent", FROM_ANOTHER_SITE.values(), ids=list(FROM_ANOTHER_SITE))
def test_a_request_from_another_site_is_refused_before_a_token_a_body_or_a_call(api, calls, convex, sent):
    for path, method in REQUESTS:
        answer = ask(api.app, [HOST], path, method, report_body(), headers=sent)
        assert (answer.status, answer.json(), answer.taken) == (403, OTHER, 0), (path, method)
        assert b"connection" not in answer.headers, "the server would close while a photo is still uploading"
    assert untouched(api, calls) and map_untouched(convex)


@pytest.mark.parametrize("sent", FROM_HERE.values(), ids=list(FROM_HERE))
def test_the_app_curl_and_our_own_page_are_answered(api, calls, sent):
    assert ask(api.app, [HOST], headers=sent).status == 200
    assert ask(api.app, [HOST], "/report", "POST", report_body(), headers=sent).status == 200
    assert "writer" in calls


@pytest.mark.parametrize("headers, status", [({}, 200), ({"Origin": "http://testserver"}, 200), ({"Origin": "null"}, 403),
                                             ({"Origin": "https://another-site.example"}, 403)])
def test_a_photo_a_context_and_a_place_are_answered_or_refused_together(client, headers, status):
    where = {"lat": 37.7793, "lng": -122.4193}
    photo = client.post("/classify", files={"image": ("p.jpg", test_contracts.jpeg(), "image/jpeg")}, headers=headers)
    context = client.get("/context", params={"label": "graffiti", **where}, headers=headers)
    place = client.get("/jurisdiction", params=where, headers=headers)
    assert (photo.status_code, context.status_code) == (status, status)
    assert (place.status_code == 403) is (status == 403)


def test_the_name_is_checked_first_and_only_a_refused_name_is_logged(api, caplog):
    """A page that points its own name at this server says "same-origin", so the site check alone would let it in. The
    log line for a refused name says to change API_HOSTS, which wouldn't help here."""
    assert ask(api.app, [HOST], headers=[(SITE, b"cross-site")]).status == 403
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"] == []
    rebound = [(SITE, b"same-origin"), (ORIGIN, b"http://evil.example")]
    assert ask(api.app, ["evil.example"], headers=rebound).status == 421
    assert ask(api.app, ["evil.example"], headers=[(SITE, b"cross-site")]).status == 421


@pytest.mark.parametrize("origin, through", [(OURS, True), (b"https://another-site.example", False)])
def test_a_websocket_handshake_from_another_site_is_refused_too(origin, through):
    scope = {"type": "websocket", "path": "/context", "headers": [(b"host", HOST.encode()), (ORIGIN, origin)]}
    let_in, sent = reached(frozenset(), scope)
    assert let_in is through and [m["type"] for m in sent] == ([] if through else ["websocket.close"])


@pytest.mark.parametrize("http", HTTP)
def test_a_real_server_refuses_a_photo_another_site_uploads(client, monkeypatch, http):
    """Over both of uvicorn's parsers. The connection stays usable, as after a refused name."""
    api_harness.in_process(monkeypatch)
    with served(http) as http_client:
        assert upload(http_client.base_url.port, "127.0.0.1\r\nOrigin: https://another-site.example") == [403, 200]
