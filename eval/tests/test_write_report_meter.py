"""write_report's `meter` and `fallbacks`, which eval/sf_report_eval.py passes on the San Francisco path. With
neither passed, the request is the one the live path has always sent."""
import inspect
import json

import pytest

from eval.tests.test_claude_report import FakeClient, api_message, good_report, request, sdk_client
from serve import claude_report as R
from serve.tests.test_report_v2 import LA, SF
from serve.tests.test_report_v2 import report as la_report

LIVE_BETA = "server-side-fallback-2026-07-01"


def answer(stop_reason="end_turn", text=None, **usage):
    message = api_message(stop_reason, good_report().model_dump_json() if text is None else text)
    return dict(message, model="claude-opus-5-6", usage={"input_tokens": 11, "output_tokens": 7, **usage})


def test_the_new_arguments_are_optional_and_default_to_the_live_behaviour():
    names = list(inspect.signature(R.write_report).parameters)
    assert names == ["request", "context", "client", "timeout", "jurisdiction", "meter", "fallbacks"]
    parameters = inspect.signature(R.write_report).parameters
    assert parameters["meter"].default is None and parameters["fallbacks"].default is True


@pytest.mark.parametrize("kwargs", [{}, {"jurisdiction": SF}])
def test_with_neither_passed_the_request_is_the_live_one(kwargs):
    client = FakeClient(good_report())
    R.write_report(request(), client=client, **kwargs)
    (kind, sent), = client.calls
    assert kind == "beta" and sent.pop("messages") == R.build_messages(request())
    assert sent == {"model": R.MODEL, "max_tokens": R.MAX_TOKENS, "output_format": R.Report,
                    "output_config": {"effort": R.EFFORT}, "betas": [LIVE_BETA], "fallbacks": "default"}


def test_a_meter_alone_changes_nothing_on_the_wire():
    plain, metered, meter = [], [], []
    R.write_report(request(), client=sdk_client(answer(), plain))
    R.write_report(request(), client=sdk_client(answer(), metered), meter=meter)
    assert plain[-1].content == metered[-1].content and plain[-1].url == metered[-1].url
    assert plain[-1].headers["anthropic-beta"] == metered[-1].headers["anthropic-beta"]
    assert meter == [{"usage": {"input_tokens": 11, "output_tokens": 7}, "model": "claude-opus-5-6"}]


def test_fallbacks_off_sends_the_same_request_without_the_fallback_fields():
    live, bare = [], []
    R.write_report(request(), client=sdk_client(answer(), live))
    R.write_report(request(), client=sdk_client(answer(), bare), fallbacks=False)
    with_, without = json.loads(live[-1].content), json.loads(bare[-1].content)
    assert with_.pop("fallbacks") == "default" and with_ == without
    assert LIVE_BETA in live[-1].headers["anthropic-beta"]
    assert LIVE_BETA not in bare[-1].headers.get("anthropic-beta", "")


@pytest.mark.parametrize("stop_reason, error", [("refusal", R.ReportRefused), ("max_tokens", R.ReportError)])
def test_a_rejected_answer_is_metered_too(stop_reason, error):
    meter = []
    with pytest.raises(error):
        R.write_report(request(), client=sdk_client(answer(stop_reason)), meter=meter, fallbacks=False)
    assert [m["model"] for m in meter] == ["claude-opus-5-6"] and meter[0]["usage"]["output_tokens"] == 7


def test_another_city_gets_both_arguments_as_well(monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, "la")
    seen, meter = [], []
    text = la_report().model_dump_json()
    R.write_report(request("en"), client=sdk_client(answer(text=text), seen), jurisdiction=LA, meter=meter, fallbacks=False)
    assert "fallbacks" not in json.loads(seen[-1].content) and len(meter) == 1
