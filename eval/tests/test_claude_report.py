"""Offline tests for serve/claude_report.py: the SDK is replaced by a fake client. Checks the
prompt, the Pydantic mirror of the contract, agency overriding, refusal handling, and that the
returned body validates against contracts/report.response.schema.json."""
import base64
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from jsonschema import Draft202012Validator

from serve import claude_report as R

ROOT = Path(__file__).resolve().parents[2]
EX = ROOT / "contracts" / "examples"
SCHEMA = json.loads((ROOT / "contracts" / "report.response.schema.json").read_text(encoding="utf-8"))
TINY_JPEG = base64.standard_b64encode(bytes.fromhex(
    "ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffda0008010100003f00d2cf20ffd9")).decode()


def request(lang="es", abstain=False, chosen=None):
    cls = json.loads((EX / ("classify.response.abstain.json" if abstain else "classify.response.json")).read_text(encoding="utf-8"))
    return {"image_b64": TINY_JPEG, "media_type": "image/jpeg", "classification": cls, "language": lang,
            "chosen_label": chosen, "location": {"lat": 37.80124, "lng": -122.4477, "address": "3601 Lyon St"},
            "user_note": "Cars swerve around it"}


class FakeRaw:
    """Mimics the SDK's raw response: JSON readable first, then .parse() for the parsed message."""

    def __init__(self, resp):
        self._resp = resp
        details = {"category": resp.stop_details.category} if resp.stop_details else None
        self.http_response = SimpleNamespace(json=lambda: {"stop_reason": resp.stop_reason, "stop_details": details})

    def parse(self):
        return self._resp


class FakeClient:
    """Mimics anthropic.Anthropic().beta.messages.with_raw_response.parse, with and without fallbacks."""

    def __init__(self, parsed, stop_reason="end_turn", model="claude-opus-5-5", reject_beta=False):
        self.calls = []
        self._resp = SimpleNamespace(parsed_output=parsed, stop_reason=stop_reason, model=model,
                                     stop_details=SimpleNamespace(category="cyber") if stop_reason == "refusal" else None)
        self.reject_beta = reject_beta
        self.beta = SimpleNamespace(messages=SimpleNamespace(with_raw_response=SimpleNamespace(parse=self._raw_parse)))

    def _raw_parse(self, **kw):
        if "fallbacks" in kw:
            return self._beta_parse(**kw)
        return self._parse(**kw)

    def _beta_parse(self, **kw):
        self.calls.append(("beta", kw))
        if self.reject_beta:
            raise TypeError("unexpected keyword argument 'fallbacks'")
        return FakeRaw(self._resp)

    def _parse(self, **kw):
        self.calls.append(("plain", kw))
        return FakeRaw(self._resp)


def good_report(category="pavement_defect"):
    return R.Report(category=category, agrees_with_classifier=True, agency="wrong on purpose",
                    title="Bache grande en la calle", description="Hay un bache profundo frente al 3601 de Lyon St.",
                    title_en="Large pothole", description_en="Deep pothole in front of 3601 Lyon St.",
                    next_steps="Copie este reporte en sf311.org.", emergency=False, language="es")


def test_pydantic_mirror_matches_contract_fields():
    fields = set(R.Report.model_fields)
    assert fields | {"claude_model"} == set(SCHEMA["required"])
    server_filled = {"jurisdiction", "request_type", "filing", "pack_version"}
    assert not server_filled & fields
    assert set(SCHEMA["properties"]) == set(SCHEMA["required"]) | server_filled
    schema = R.Report.model_json_schema()
    cat = schema["$defs"]["Category"]["enum"] if "$defs" in schema else None
    assert cat is not None and len(cat) == 18 and "not_a_311_issue" in cat and "garbage_debris" in cat


def test_prompt_contains_inputs_and_image_first():
    ctx = json.loads((EX / "context.response.json").read_text(encoding="utf-8"))
    msgs = R.build_messages(request(), context=ctx)
    assert len(msgs) == 1 and msgs[0]["role"] == "user"
    assert msgs[0]["content"][0]["type"] == "image" and msgs[0]["content"][1]["type"] == "text"
    txt = msgs[0]["content"][1]["text"]
    for needle in ["pavement_defect", "p = 0.81", "Spanish", "3601 Lyon St", "Cars swerve around it",
                   "Already reported", "38 m away", "median 5.6 days", "PW - Street and Sewer Repair",
                   "not_a_311_issue", "Call 911" if False else "911"]:
        assert needle in txt, needle
    assert "$" not in txt.replace("$ ", "")  # every Template placeholder substituted
    # abstain + chosen label change the instructions
    txt2 = R.build_messages(request(abstain=True, chosen="graffiti"))[0]["content"][1]["text"]
    assert "NOT confident" in txt2 and "picked `graffiti`" in txt2
    assert "City context" not in txt2


def test_write_report_happy_path_validates_and_overrides_agency():
    client = FakeClient(good_report())
    body = R.write_report(request(), context=None, client=client)
    errs = [e.message for e in Draft202012Validator(SCHEMA).iter_errors(body)]
    assert not errs, errs
    assert body["agency"] == "PW - Street and Sewer Repair"  # from categories.json, not the model
    assert body["agrees_with_classifier"] is True and body["language"] == "es"
    assert body["claude_model"] == "claude-opus-5-5"
    kind, kw = client.calls[0]
    assert kind == "beta" and kw["model"] == "claude-opus-5-5" and kw["output_format"] is R.Report
    assert kw["output_config"] == {"effort": "low"} and kw["fallbacks"] == "default"
    assert "temperature" not in kw and "top_p" not in kw and "thinking" not in kw


def test_disagreement_and_not_311():
    body = R.write_report(request(), client=FakeClient(good_report("graffiti")))
    assert body["category"] == "graffiti" and body["agrees_with_classifier"] is False
    assert body["agency"] == "PW - Street and Environmental Services"
    body = R.write_report(request(), client=FakeClient(good_report("not_a_311_issue")))
    assert body["category"] == "not_a_311_issue" and body["agency"] == "" and body["agrees_with_classifier"] is False


def test_falls_back_to_plain_parse_when_sdk_lacks_fallbacks():
    client = FakeClient(good_report(), reject_beta=True)
    R.write_report(request(), client=client)
    assert [k for k, _ in client.calls] == ["beta", "plain"]


def test_refusal_raises_report_error():
    with pytest.raises(R.ReportRefused):
        R.write_report(request(), client=FakeClient(good_report(), stop_reason="refusal"))
    with pytest.raises(R.ReportError):
        R.write_report(request(), client=FakeClient(None))


def test_bad_request_rejected_before_any_call():
    client = FakeClient(good_report())
    with pytest.raises(R.ReportError):
        R.write_report({"image_b64": "x", "media_type": "image/gif", "classification": {}, "language": "en"}, client=client)
    assert client.calls == []
    # top_k items without prob (A's stub could regress) -> ReportError, not KeyError
    req = request()
    req["classification"]["top_k"][0] = {"label": "graffiti"}
    with pytest.raises(R.ReportError):
        R.write_report(req, client=client)
    assert client.calls == []


def test_every_unexpected_failure_is_a_report_error(monkeypatch):
    """pydantic.ValidationError raised inside messages.parse, or any other exception, must surface
    as ReportError so A's app answers 503, never 500."""
    import pydantic

    class Raising(FakeClient):
        def __init__(self, exc):
            super().__init__(good_report())
            self.exc = exc

        def _beta_parse(self, **kw):
            raise self.exc

    try:
        R.Report(category="pavement_defect")  # missing fields -> a ValidationError instance to replay
    except pydantic.ValidationError as e:
        verr = e
    for exc in (verr, TypeError("boom"), RuntimeError("weird")):
        with pytest.raises(R.ReportError):
            R.write_report(request(), client=Raising(exc))
    # the SDK client is built with no retries so the worst case stays ~timeout
    import anthropic
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy-api-key")
    c = R._client(30.0)
    assert isinstance(c, anthropic.Anthropic) and c.max_retries == 0


def sdk_client(payload, seen=None):
    """A real anthropic client whose HTTP calls are answered by a mock transport (no network, no key)."""
    import anthropic
    try:
        import httpx2 as transport
    except ImportError:
        import httpx as transport

    def answer(req):
        if seen is not None:
            seen.append(req)
        return transport.Response(200, json=payload)

    return anthropic.Anthropic(api_key="mock-transport", max_retries=0,
                               http_client=transport.Client(transport=transport.MockTransport(answer)))


def api_message(stop_reason, text):
    return {"id": "msg_test", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
            "content": [{"type": "text", "text": text}], "stop_reason": stop_reason, "stop_sequence": None,
            "stop_details": {"type": "refusal", "category": "cyber", "explanation": None} if stop_reason == "refusal" else None,
            "usage": {"input_tokens": 1, "output_tokens": 1}}


def test_refusal_with_text_is_report_refused_through_the_real_sdk():
    """messages.parse validates every text block, so a refusal that carries prose raises inside
    parse; it must still surface as ReportRefused, not a generic ReportError."""
    with pytest.raises(R.ReportRefused):
        R.write_report(request(), client=sdk_client(api_message("refusal", "I can't help with that.")))


def test_report_through_the_real_sdk():
    seen = []
    client = sdk_client(api_message("end_turn", good_report().model_dump_json()), seen)
    body = R.write_report(request(), client=client)
    assert not [e.message for e in Draft202012Validator(SCHEMA).iter_errors(body)]
    assert body["agency"] == "PW - Street and Sewer Repair"
    sent = json.loads(seen[-1].content)
    assert sent["model"] == "claude-opus-5-5" and sent["output_config"]["effort"] == "low"
    assert not {"temperature", "top_p", "top_k", "thinking"} & set(sent)
    import inspect
    if "fallbacks" in inspect.signature(client.beta.messages.parse).parameters:
        assert sent["fallbacks"] == "default"
        assert "server-side-fallback-2026-07-01" in seen[-1].headers["anthropic-beta"]


@pytest.mark.parametrize("stop_reason", ["schema_enforcement_failed", "max_tokens"])
@pytest.mark.parametrize("parses", [True, False])
def test_an_unfinished_answer_is_refused_by_name_through_the_real_sdk(stop_reason, parses):
    text = good_report().model_dump_json() if parses else '{"category": "pavement_'
    with pytest.raises(R.ReportError, match=f"stop_reason={stop_reason}") as caught:
        R.write_report(request(), client=sdk_client(api_message(stop_reason, text)))
    assert not isinstance(caught.value, R.ReportRefused)


JSON_SCHEMA_2020_12 = frozenset(
    "$schema $vocabulary $id $ref $anchor $dynamicRef $dynamicAnchor $defs $comment "
    "allOf anyOf oneOf not if then else dependentSchemas prefixItems items contains properties patternProperties "
    "additionalProperties propertyNames unevaluatedItems unevaluatedProperties "
    "type enum const multipleOf maximum exclusiveMaximum minimum exclusiveMinimum maxLength minLength pattern "
    "maxItems minItems uniqueItems maxContains minContains maxProperties minProperties required dependentRequired "
    "title description default deprecated readOnly writeOnly examples format "
    "contentEncoding contentMediaType contentSchema".split())
SCHEMA_MAPS = ("$defs", "properties", "patternProperties", "dependentSchemas")
SCHEMA_LISTS = ("allOf", "anyOf", "oneOf", "prefixItems")
SCHEMA_VALUES = ("not", "if", "then", "else", "items", "contains", "additionalProperties", "propertyNames",
                 "unevaluatedItems", "unevaluatedProperties", "contentSchema")


def foreign_keywords(schema, at="#"):
    """The path of every keyword of schema, at any depth, that JSON Schema 2020-12 does not define."""
    if isinstance(schema, bool):
        return []
    found = [f"{at}/{key}" for key in schema if key not in JSON_SCHEMA_2020_12]
    for key, value in schema.items():
        if key in SCHEMA_MAPS:
            for name, child in value.items():
                found += foreign_keywords(child, f"{at}/{key}/{name}")
        elif key in SCHEMA_LISTS:
            for n, child in enumerate(value):
                found += foreign_keywords(child, f"{at}/{key}/{n}")
        elif key in SCHEMA_VALUES:
            found += foreign_keywords(value, f"{at}/{key}")
    return found


def test_the_schema_the_sdk_sends_for_a_report_uses_only_json_schema_keywords():
    seen = []
    R.write_report(request(), client=sdk_client(api_message("end_turn", good_report().model_dump_json()), seen))
    sent = json.loads(seen[-1].content)["output_config"]["format"]
    assert sent["type"] == "json_schema" and set(sent["schema"]["properties"]) == set(R.Report.model_fields)
    Draft202012Validator.check_schema(sent["schema"])
    assert foreign_keywords(sent["schema"]) == []


def test_the_keyword_walk_reaches_every_depth_and_skips_property_names():
    schema = {"type": "object", "properties": {"nullable": {"type": "string", "nullable": True}},
              "$defs": {"X": {"anyOf": [{"type": "array", "items": {"discriminator": {}}}]}},
              "additionalProperties": False, "enum": [{"nullable": 1}]}
    assert foreign_keywords(schema) == ["#/properties/nullable/nullable", "#/$defs/X/anyOf/0/items/discriminator"]
