"""A lone surrogate, half of a character that UTF-8 can't encode, in Claude's reply or in a request. The API can't put one
in an answer, so POST /report gives its usual 503 and never a 500 (issue #302). No answer here is an emergency: one of
those arrives all the same (issue #339, test_report_emergency.py). The real SDK runs over a mock transport that sends the
reply as a server would, with the surrogate as a JSON escape."""
import json

import pytest
from anthropic import Anthropic
from fastapi.testclient import TestClient

from serve import claude_report as R
from serve.tests.test_report_replies import message, text
from serve.tests.test_report_v2 import report, transport_module
from serve.tests.test_report_wiring import api, at, body, city, fresh_resolver, made, synthetic

LONE = "\ud800"
TEXTS = ("title", "description", "title_en", "description_en", "next_steps")
UNAVAILABLE = {"error": "report_unavailable", "detail": "the report writer is unavailable"}
STEPS = "Graffiti Removal requests go to OCB - Normal Cases."


@pytest.fixture(params=["sf", "la"])
def ask(request, api, synthetic, monkeypatch, caplog):
    """POST /report at a San Francisco or Los Angeles point, with reply as Claude's: (status, body, log)."""
    monkeypatch.setenv(R.V2_FLAG, "la")
    transport = transport_module()

    def post(reply, **over):
        answer = transport.MockTransport(lambda req: transport.Response(200, content=json.dumps(reply).encode()))
        monkeypatch.setattr(R, "_client", lambda timeout: Anthropic(api_key="mock-transport", max_retries=0,
                                                                    http_client=transport.Client(transport=answer)))
        r = TestClient(api.app, raise_server_exceptions=False).post(
            "/report", content=json.dumps(body(*at(request.param), **over)), headers={"content-type": "application/json"})
        return r.status_code, r.json() if "json" in r.headers["content-type"] else r.text, caplog.text
    return post


def reply(**over):
    return message(text(report(next_steps=STEPS).model_dump_json()), **over)


def test_the_same_reply_without_one_is_a_report(ask):
    status, answer, _ = ask(reply(model="claude-é"))
    assert (status, answer["claude_model"]) == (200, "claude-é")


@pytest.mark.parametrize("name", [LONE, "claude-opus-5-5" + LONE, "\udc00", LONE + "x\udfff"])
def test_a_malformed_model_name_is_the_usual_503(ask, name):
    status, answer, log = ask(reply(model=name))
    assert (status, answer) == (503, UNAVAILABLE)
    assert "report failed: ReportError" in log and "Traceback" not in log and "surrogate" not in log


@pytest.mark.parametrize("escaped", [True, False], ids=["escaped in the report", "raw in the text block"])
@pytest.mark.parametrize("field", [*TEXTS, "agency", "language"])
def test_one_in_a_text_field_is_the_usual_503(ask, field, escaped):
    fields = {**json.loads(report(next_steps=STEPS).model_dump_json()), field: STEPS + LONE}
    status, answer, _ = ask(message(text(json.dumps(fields, ensure_ascii=escaped))))
    assert (status, answer) == (503, UNAVAILABLE)


@pytest.mark.parametrize("over", [{"language": "es" + LONE}, {"user_note": LONE},
                                  {"location": {"lat": 0, "lng": 0, "address": LONE}}], ids=["language", "note", "address"])
def test_one_in_the_request_is_never_a_500(ask, over, request):
    if "location" in over:
        lat, lng = at(request.node.callspec.params["ask"])
        over = {"location": {"lat": lat, "lng": lng, "address": LONE}}
    status, answer, _ = ask(reply(), **over)
    assert (status, answer) == (503, UNAVAILABLE)


@pytest.mark.parametrize("field", [*TEXTS, "agency", "language", "claude_model"])
def test_the_check_covers_every_text_of_the_answer(field):
    """Whatever let one through: the reply's own validation refuses one in a field before this check sees it."""
    good = {"category": "graffiti", "agrees_with_classifier": True, "emergency": False,
            **{k: "x" for k in (*TEXTS, "agency", "language", "claude_model")}}
    assert R._checked(dict(good)) == good
    with pytest.raises(R.ReportError) as refused:
        R._checked({**good, field: LONE})
    assert refused.value.__context__ is None and LONE not in str(refused.value)
