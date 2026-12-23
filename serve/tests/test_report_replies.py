"""How serve/claude_report.py reads Claude's reply and what it sends, on the San Francisco (v1) path, the v2 path and the
call eval/city_report_eval.py makes. The real anthropic SDK runs over a mock transport, so nothing touches the network."""
import json

import pytest
from jsonschema import Draft202012Validator

from eval import city_report_eval as E
from serve import claude_report as R
from serve.tests.test_report_v2 import (LA, ROOT, harness_args, jsonl, message_payload, mock_sdk_client, report, request,
                                        transport_module, val_files)

GOOD = report().model_dump_json()
DRAFT = report().model_copy(update={"title": "An earlier draft"}).model_dump_json()
UNFINISHED = GOOD[:60]
THINKING = {"type": "thinking", "thinking": "", "signature": "c2ln"}
NOT_TEXT = {"type": "another_kind", "text": "SENTINEL"}
NO_TEXT = "no structured output (no text block)"
NOT_A_REPORT = "no structured output (the last text block is not a report)"
CALLS = {"v1": lambda client: R.write_report(request(), client=client),
         "v2": lambda client: R.write_report(request(), client=client, jurisdiction=LA),
         "evaluation": lambda client: R.draft_report_v2(request(), None, LA, client=client, fallbacks=False)}
COMMITTED_RUNS = ("city_report_eval.records.jsonl", "city_report_eval_run2.records.jsonl")


@pytest.fixture(autouse=True)
def la_is_on(monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, "la")


def text(value):
    return {"type": "text", "text": value}


def message(*content, stop_reason="end_turn", **over):
    return {**message_payload(stop_reason, ""), "content": list(content), **over}


def answering(payload, seen=None):
    """A real SDK client that gets payload for every request."""
    seen = [] if seen is None else seen
    return mock_sdk_client(lambda req: seen.append(req) or transport_module().Response(200, json=payload))


def errors_in(error):
    """error and every error attached to it."""
    found, queue = [], [error]
    while queue:
        e = queue.pop()
        if e is not None and e not in found:
            found.append(e)
            queue += [e.__cause__, e.__context__]
    return found


@pytest.mark.parametrize("path", list(CALLS))
@pytest.mark.parametrize("content", [
    [text(UNFINISHED), text(GOOD)], [text(DRAFT), text(GOOD)], [text("Here is the report."), text(GOOD)],
    [THINKING, text(GOOD)], [text(UNFINISHED), THINKING, text(DRAFT), text(GOOD)], [text(DRAFT), text(GOOD), THINKING],
    [text(GOOD), NOT_TEXT]],
    ids=["unfinished first", "draft first", "prose first", "thinking first", "all of them", "thinking last",
         "another kind with a text key last"])
def test_the_report_is_the_last_text_block(path, content):
    body = CALLS[path](answering(message(*content)))
    assert body["title"] == "Graffiti on a wall" and body == CALLS[path](answering(message(text(GOOD))))


@pytest.mark.parametrize("path", list(CALLS))
@pytest.mark.parametrize("content, reason", [
    ([], NO_TEXT), (None, NO_TEXT), ([THINKING], NO_TEXT), (["SENTINEL"], NO_TEXT),
    ([{"type": "text"}], NO_TEXT), ([text(GOOD), text(None)], NO_TEXT),
    ([text("")], NOT_A_REPORT), ([text(GOOD), text("")], NOT_A_REPORT), ([text("SENTINEL")], NOT_A_REPORT),
    ([text(GOOD), text('{"title": "SENTINEL')], NOT_A_REPORT), ([text('["SENTINEL"]')], NOT_A_REPORT),
    ([text(GOOD), text('{"title": "SENTINEL"}')], NOT_A_REPORT),
    ([text(GOOD.replace('"graffiti"', '"SENTINEL"'))], NOT_A_REPORT)],
    ids=["no blocks", "null content", "only thinking", "not a block", "no text key", "null text", "empty", "empty last",
         "prose", "unfinished last", "a list", "missing fields", "unknown category"])
def test_an_answer_without_a_report_last_fails_with_a_fixed_reason(path, content, reason):
    with pytest.raises(R.ReportUnreadable) as caught:
        CALLS[path](answering(dict(message(), content=content)))
    assert [str(e) for e in errors_in(caught.value)] == [reason]


@pytest.mark.parametrize("path", list(CALLS))
def test_a_report_names_the_model_that_answered_and_needs_one(path):
    assert CALLS[path](answering(message(text(GOOD), model="claude-opus-5")))["claude_model"] == "claude-opus-5"
    unnamed = {k: v for k, v in message(text(GOOD)).items() if k != "model"}
    with pytest.raises(R.ReportError, match="^report does not match contract: "):
        CALLS[path](answering(unnamed))


@pytest.mark.parametrize("payload, expected", [
    (message(text("a"), THINKING, text("b"), THINKING), "b"), (message(text("")), ""), (message(THINKING), None),
    (message(text("a"), stop_reason="max_tokens"), None), (message(text("a"), stop_reason="refusal"), None),
    (message(text("a"), stop_reason=None), None), ({}, None)])
def test_answer_text_is_the_last_text_block_of_an_end_turn_answer(payload, expected):
    assert R.answer_text(payload) == expected


def first_reply_fails(monkeypatch, failure):
    """Puts a mock transport under the client the module builds itself. The first reply is failure and says to retry at
    once, and every later one is a good report. Returns the requests."""
    transport, seen = transport_module(), []

    def answer(req):
        seen.append(req)
        if len(seen) > 1:
            return transport.Response(200, json=message(text(GOOD)))
        if failure == "schema_enforcement_failed":
            return transport.Response(200, json=message(text(GOOD), stop_reason=failure))
        return transport.Response(failure, headers={"retry-after": "0", "x-should-retry": "true"},
                                  json={"type": "error", "error": {"type": "x", "message": "x"}})

    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    monkeypatch.delenv("ANTHROPIC_BASE_URL", raising=False)
    monkeypatch.setattr(R, "_transport", lambda sdk: transport.MockTransport(answer))
    return seen


@pytest.mark.parametrize("path", list(CALLS))
@pytest.mark.parametrize("failure", ["schema_enforcement_failed", 429, 529])
def test_one_report_is_one_request(monkeypatch, path, failure):
    seen = first_reply_fails(monkeypatch, failure)
    with pytest.raises(R.ReportError) as caught:
        CALLS[path](None)
    assert len(seen) == 1
    assert type(caught.value) is (R.ReportSchemaNotEnforced if failure == "schema_enforcement_failed" else R.ReportApiError)


@pytest.mark.parametrize("failure, statuses", [("schema_enforcement_failed", ["invalid"] + ["ok"] * 5),
                                               (429, ["api_error"]), (529, ["api_error"])])
def test_the_city_evaluation_sends_one_request_per_row(monkeypatch, val_files, tmp_path, failure, statuses):
    seen = first_reply_fails(monkeypatch, failure)
    E.main(harness_args(val_files, "--live", "--approved-usd", "5", "--out", str(tmp_path / "x.json")))
    assert [r["status"] for r in jsonl(tmp_path / "x.records.jsonl")] == statuses and len(seen) == len(statuses)


@pytest.mark.parametrize("path, fallbacks", [("v1", "default"), ("v2", "default"), ("evaluation", None)])
def test_the_request_has_only_known_fields_and_replays_nothing(path, fallbacks):
    seen = []
    client = answering(message(THINKING, text(GOOD)), seen)
    CALLS[path](client)
    CALLS[path](client)
    sent = json.loads(seen[0].content)
    assert set(sent) == {"model", "max_tokens", "messages", "output_config"} | ({"fallbacks"} if fallbacks else set())
    assert sent.get("fallbacks") == fallbacks and set(sent["output_config"]) == {"effort", "format"}
    assert [m["role"] for m in sent["messages"]] == ["user"]
    assert [b["type"] for b in sent["messages"][0]["content"]] == ["image", "text"]
    assert seen[0].content == seen[1].content


@pytest.mark.parametrize("path", list(CALLS))
def test_every_required_field_has_a_value_when_the_photo_shows_nothing(path):
    nothing = {"category": R.NOT_311, "agrees_with_classifier": False, "agency": "", "title": "", "description": "",
               "title_en": "", "description_en": "", "next_steps": "", "emergency": False, "language": "en"}
    seen = []
    body = CALLS[path](answering(message(text(json.dumps(nothing))), seen))
    schema = json.loads(seen[0].content)["output_config"]["format"]["schema"]
    assert set(schema["required"]) == set(nothing) and not list(Draft202012Validator(schema).iter_errors(nothing))
    assert body["category"] == R.NOT_311 and body["agency"] == ""


KEY_HEADERS = {"authorization", "x-api-key"}
VARYING_HEADERS = {"accept-encoding", "content-length", "x-stainless-os", "x-stainless-arch", "x-stainless-runtime",
                   "x-stainless-runtime-version"}


@pytest.mark.parametrize("path, beta", [("v1", {"anthropic-beta": "server-side-fallback-2026-07-01"}),
                                        ("v2", {"anthropic-beta": "server-side-fallback-2026-07-01"}), ("evaluation", {})])
def test_max_tokens_and_the_request_headers_have_these_values(monkeypatch, path, beta):
    """Every header the module's own client sends, except the one with the key and those that vary with the machine or
    the body. An SDK upgrade changes some of them, so it has to change them here too."""
    seen = first_reply_fails(monkeypatch, 429)
    with pytest.raises(R.ReportApiError):
        CALLS[path](None)
    [sent] = seen
    assert R.MAX_TOKENS == 4096 and json.loads(sent.content)["max_tokens"] == 4096
    assert {k: v for k, v in sent.headers.items() if k not in KEY_HEADERS | VARYING_HEADERS} == {
        "host": "api.anthropic.com", "connection": "keep-alive", "accept": "application/json",
        "content-type": "application/json", "user-agent": "Anthropic/Python 2.3.0", "anthropic-version": "2026-10-21",
        "x-stainless-lang": "python", "x-stainless-package-version": "2.3.0", "x-stainless-async": "false",
        "x-stainless-timeout": "NOT_GIVEN", "x-stainless-read-timeout": "30.0", "x-stainless-retry-count": "0",
        "x-stainless-helper": "beta.messages.parse", "x-stainless-raw-response": "raw", **beta}


def test_max_tokens_is_at_least_twice_the_largest_committed_answer():
    used = [r["usage"]["output_tokens"] for name in COMMITTED_RUNS for r in jsonl(ROOT / "reports" / name)]
    assert R.MAX_TOKENS >= 2 * max(used)


@pytest.mark.parametrize("path", list(CALLS))
@pytest.mark.parametrize("details, category", [
    ({"type": "refusal", "category": "bio", "explanation": "SENTINEL"}, "bio"),
    ({"type": "refusal", "category": None, "explanation": None}, "None"), (None, "None")])
def test_a_refusal_names_its_category_and_nothing_else(path, details, category):
    with pytest.raises(R.ReportRefused) as caught:
        CALLS[path](answering(message(stop_reason="refusal", stop_details=details)))
    assert str(caught.value) == f"claude refused ({category})"
