"""What the API shows a browser: no cross-origin access (issue #253), and no interactive documentation pages unless
API_DOCS=1 (issue #254)."""
import importlib.util
import json

import pytest
from fastapi.testclient import TestClient

from serve.tests import test_contracts

client = test_contracts.client
EXAMPLES = test_contracts.EXAMPLES
ORIGIN = "https://another-site.example"
SF = {"lat": 37.7793, "lng": -122.4193}
DOCS_PAGES = ("/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect")


def cors_headers(r):
    return sorted(name for name in r.headers if name.startswith("access-control-"))


def report_body():
    return {"image_b64": "AAAA", "media_type": "image/jpeg", "language": "en", "location": {**SF, "address": None},
            "classification": json.loads((EXAMPLES / "classify.response.json").read_text())}


@pytest.mark.parametrize("method, path", [("POST", "/report"), ("POST", "/classify"), ("GET", "/context"),
                                          ("GET", "/jurisdiction"), ("GET", "/health")])
def test_a_preflight_from_another_site_is_refused(client, method, path):
    r = client.options(path, headers={"Origin": ORIGIN, "Access-Control-Request-Method": method,
                                      "Access-Control-Request-Headers": "content-type"})
    assert r.status_code == 403 and cors_headers(r) == []


def test_no_answer_lets_another_site_read_it(client, monkeypatch):
    """The refusal, and every kind of answer our own page gets."""
    origin = {"Origin": "http://testserver"}
    answers = [client.get("/health", headers=origin), client.get("/context", params={"label": "graffiti", **SF}, headers=origin),
               client.get("/context", params={"label": "nope", **SF}, headers=origin),
               client.post("/report", json=report_body(), headers=origin)]
    monkeypatch.setenv("RATE_LIMIT_JURISDICTION", "1")
    answers += [client.get("/jurisdiction", params={"lat": 91, "lng": 0}, headers=origin) for _ in range(2)]
    answers.append(client.get("/health", headers={"Origin": ORIGIN}))
    assert [r.status_code for r in answers] == [200, 200, 400, 200, 400, 429, 403]
    assert [cors_headers(r) for r in answers] == [[]] * len(answers)


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded", None])
def test_a_report_a_browser_can_send_without_a_preflight_never_reaches_the_writer(client, monkeypatch, content_type):
    """A page on another site can send these types with no preflight. serve/hostcheck.py refuses it by its Origin
    (test_other_site.py). This is the layer behind that, for a request that doesn't say where it comes from: /report takes
    JSON only when it is declared as JSON, which a browser preflights first. Each try takes a token from the caller's
    /report bucket."""
    import sys

    wrote = []
    monkeypatch.setattr(sys.modules["serve.claude_report"], "write_report", lambda body, context=None: wrote.append(1) or {})
    monkeypatch.setenv("RATE_LIMIT_REPORT", "1")
    headers = {"content-type": content_type} if content_type else {}
    codes = [client.post("/report", content=json.dumps(report_body()).encode(), headers=headers).status_code for _ in range(2)]
    assert codes == [400, 429] and wrote == []


def fresh_app(monkeypatch, value):
    """A second copy of serve.app, loaded with API_DOCS set to value, since it reads the variable at import."""
    import serve.app as appmod

    monkeypatch.setenv("CLASSIFIER", "stub")
    monkeypatch.setenv("API_DOCS", value or "")
    if value is None:
        monkeypatch.delenv("API_DOCS")
    spec = importlib.util.spec_from_file_location("serve_app_fresh", appmod.__file__)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("value", [None, "", "0", "true", "yes", " 1"])
def test_the_documentation_pages_are_off_unless_api_docs_is_1(monkeypatch, value):
    api = TestClient(fresh_app(monkeypatch, value).app)
    assert {path: api.get(path).status_code for path in DOCS_PAGES} == dict.fromkeys(DOCS_PAGES, 404)
    assert api.get("/health").status_code == 200


def test_api_docs_1_turns_the_documentation_pages_on(monkeypatch):
    api = TestClient(fresh_app(monkeypatch, "1").app)
    assert {path: api.get(path).status_code for path in DOCS_PAGES} == dict.fromkeys(DOCS_PAGES, 200)
    assert {"/classify", "/context", "/jurisdiction", "/report", "/health"} <= set(api.get("/openapi.json").json()["paths"])


def test_api_docs_can_come_from_the_env_file(monkeypatch, tmp_path):
    settings = tmp_path / "settings"
    settings.write_text("API_DOCS=1\n")
    monkeypatch.setenv("SNAP311_ENV", str(settings))
    assert TestClient(fresh_app(monkeypatch, None).app).get("/docs").status_code == 200
