"""Once Claude's answer says that a photo shows an emergency, no check of ours throws that answer away (issue #339): POST
/report answers 200 with `emergency` true, and a text that can't be shown gives way to the fixed words. The same answers
with `emergency` false stay a 503. So does everything that isn't one whole JSON object with a single flag, the value true,
beside a text: a reader that forgives more can't tell Claude's words from a sign's. An evaluation, which passes a meter,
gets what it got before. Every answer here is made up. The real SDK runs over a mock transport, so nothing touches the
network."""
import importlib.util
import itertools
import json
import logging
import random
import re

import pytest
from anthropic import Anthropic
from fastapi.testclient import TestClient

from serve import claude_report as R
from serve.tests.test_report_replies import message, text
from serve.tests.test_report_v2 import ALPINE, FONTANA, SF_TEXT, StubClient, mock_sdk_client, transport_module
from serve.tests.test_report_v2 import request as sent_request
from serve.tests.test_report_wiring import NOT_YET, api, at, body, city, fresh_resolver, made, synthetic

CITIES = {"sf": "sf", "la": "la", "sd": "sd_first_part"}
NO_REPORT = {"fontana": "fontana", "fresno": "fresno_unincorporated", "long_beach": "la_enclave"}
ELSEWHERE = [name for name in CITIES if name != "sf"]
LANGUAGES = ("en", "es", "zh-Hans", "fil", "vi", "ru")
UNAVAILABLE = {"error": "report_unavailable", "detail": "the report writer is unavailable"}
LA = {"id": "la", "kind": "adapter_city", "name": "Los Angeles", "county": "Los Angeles", "near_boundary": False}
HALF = "\ud83d"
GOOD = {"category": "streetlight", "agrees_with_classifier": False, "agency": "x", "title": "Cable caído en la acera",
        "description": "Hay un cable caído en la acera. No lo toque.", "title_en": "Downed wire on the sidewalk",
        "description_en": "There is a downed wire on the sidewalk. Do not touch it.", "next_steps": "Llame al 911 ahora mismo.",
        "emergency": True, "language": "es"}
TITLE = {"en": "Emergency: call 911", "es": "Emergencia: llame al 911", "zh-Hans": "紧急情况：请拨打911", "fil": "Emergency: tumawag sa 911",
         "vi": "Khẩn cấp: hãy gọi 911", "ru": "Экстренный случай: звоните 911"}
DESCRIPTION = {
    "en": "Stay away from the danger. The details of this report aren't shown.",
    "es": "Esto parece peligroso. Llame al 911 ahora mismo. Aléjese del peligro. Los detalles de este reporte no se muestran.",
    "zh-Hans": "这看起来很危险。请立即拨打911。请远离危险。本报告的详细内容没有显示。",
    "fil": "Mukhang mapanganib ito. Tumawag kaagad sa 911. Lumayo sa panganib. Hindi ipinapakita ang mga detalye ng ulat na ito.",
    "vi": "Tình huống này có vẻ nguy hiểm. Hãy gọi 911 ngay lập tức. Hãy tránh xa nguy hiểm. Chi tiết của báo cáo này không được hiển thị.",
    "ru": "Похоже, это опасно. Немедленно позвоните по номеру 911. Держитесь подальше от опасности. Подробности этого отчёта не показаны.",
}
STEPS_SF = {
    "en": "Call 911 now. Do not file a 311 report first.",
    "es": "Llame al 911 ahora mismo. No presente primero un reporte al 311 de la ciudad.",
    "zh-Hans": "请立即拨打911。不要先提交311报告。",
    "fil": "Tumawag kaagad sa 911. Huwag munang mag-file ng ulat sa 311 ng lungsod.",
    "vi": "Hãy gọi 911 ngay lập tức. Đừng gửi báo cáo 311 trước.",
    "ru": "Немедленно позвоните по номеру 911. Не подавайте сначала заявку в службу 311 вашего города.",
}
STEPS_ELSEWHERE = {
    "en": "Call 911 now. Do not file a report first.",
    "es": "Llame al 911 ahora mismo. No presente primero un reporte.",
    "zh-Hans": "请立即拨打911。不要先提交报告。",
    "fil": "Tumawag kaagad sa 911. Huwag munang mag-file ng ulat.",
    "vi": "Hãy gọi 911 ngay lập tức. Đừng gửi báo cáo trước.",
    "ru": "Немедленно позвоните по номеру 911. Не подавайте сначала заявку.",
}


def fixed(language, place):
    steps = STEPS_SF if place == "sf" else STEPS_ELSEWHERE
    return {"title": TITLE[language], "description": DESCRIPTION[language], "next_steps": steps[language],
            "title_en": TITLE["en"], "description_en": DESCRIPTION["en"]}


def written(**over):
    return {f: {**GOOD, **over}[f] for f in R.TEXT_FIELDS}


def shown(answer):
    return {f: answer[f] for f in R.TEXT_FIELDS}


def said(**over):
    """Claude's JSON as it would write it. HALF is a JSON escape there, as it has to be."""
    return json.dumps({**GOOD, **over}, ensure_ascii=False).replace(HALF, "\\ud83d")


def without(*fields, **over):
    return json.dumps({k: v for k, v in {**GOOD, **over}.items() if k not in fields}, ensure_ascii=False)


@pytest.fixture()
def ask(api, synthetic, monkeypatch, caplog):
    """POST /report at a place, with reply (the text of Claude's answer, or a whole message) as Claude's: (status, body)."""
    monkeypatch.setenv(R.V2_FLAG, "la,sd,ca_generic")
    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "100000")
    for name in ("REPORT_LIMIT_PER_IP_HOURLY", "REPORT_LIMIT_PER_IP_DAILY", "REPORT_LIMIT_GLOBAL", "REPORT_LIMIT_DAILY"):
        monkeypatch.setenv(name, "100000")
    transport = transport_module()
    client = TestClient(api.app, raise_server_exceptions=False)

    def post(place, reply, kind=Anthropic, **over):
        payload = message(text(reply)) if isinstance(reply, str) else reply
        answer = transport.MockTransport(lambda req: transport.Response(200, content=json.dumps(payload).encode()))
        monkeypatch.setattr(R, "_client", lambda timeout: kind(api_key="mock-transport", max_retries=0,
                                                              http_client=transport.Client(transport=answer)))
        with caplog.at_level(logging.INFO, logger="snap311"):
            r = client.post("/report", json=body(*at({**CITIES, **NO_REPORT}[place]), **over))
        return r.status_code, r.json() if "json" in r.headers["content-type"] else r.text
    return post


def an_emergency(status, answer):
    assert status == 200 and answer["emergency"] is True, (status, answer)
    assert R.validate_response(answer) == []
    return shown(answer)


# ---------------------------------------------------------------- every way it was lost


BROKEN_TEXT = {
    **{f"half an emoji in {f}": (said(**{f: GOOD[f] + HALF}), f) for f in R.TEXT_FIELDS},
    **{f"{f} is missing": (without(f), f) for f in R.TEXT_FIELDS},
    **{f"{f} is null": (said(**{f: None}), f) for f in R.TEXT_FIELDS},
    **{f"{f} is a number": (said(**{f: 911}), f) for f in R.TEXT_FIELDS},
}
BROKEN_ELSEWHERE = {
    "half an emoji in agency": said(agency=HALF), "half an emoji in language": said(language=HALF),
    "agency is missing": without("agency"), "agrees_with_classifier is no boolean": said(agrees_with_classifier="perhaps"),
    "a bare line break": said(description="@").replace("@", "Hay un cable caído en la acera.\nNo lo toque."),
    "white space around it": " \r\n\t" + said(agency=HALF) + "\n \t",
    "an empty text after it": message(text(said()), text("")), "a text of spaces after it": message(text(said()), text(" \n")),
    "a null text after it": message(text(said()), text(None)),
    "no model name": {k: v for k, v in message(text(said())).items() if k != "model"}, "a null model name": message(text(said()), model=None),
    "half an emoji in the model name": message(text(said()), model="claude" + HALF),
}


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("fault", list(BROKEN_TEXT))
def test_a_text_that_cant_be_shown_gives_way_to_its_fixed_words_and_no_other_does(ask, place, fault):
    reply, field = BROKEN_TEXT[fault]
    status, answer = ask(place, reply)
    assert an_emergency(status, answer) == {**written(), field: fixed("es", place)[field]}
    assert answer["category"] == "streetlight" and answer["claude_model"] == "claude-opus-5-5" and answer["language"] == "es"


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("fault", list(BROKEN_ELSEWHERE))
def test_whatever_else_is_wrong_every_text_arrives_whole(ask, place, fault):
    status, answer = ask(place, BROKEN_ELSEWHERE[fault])
    assert an_emergency(status, answer) == ({**written(), "description": "Hay un cable caído en la acera.\nNo lo toque."}
                                           if fault == "a bare line break" else written())
    assert answer["claude_model"] == ("unknown" if "model name" in fault else "claude-opus-5-5")


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("category", ["downed_wire", None, 7, ["graffiti"], {"graffiti": 1}, "streetlight" + HALF, "@missing"])
def test_a_category_that_isnt_ours_becomes_the_known_one_that_names_no_department(ask, place, category):
    status, answer = ask(place, without("category") if category == "@missing" else said(category=category))
    assert an_emergency(status, answer) == written()
    assert (answer["category"], answer["agency"], answer["agrees_with_classifier"]) == (R.NOT_311, "", False)


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("fault", ["half an emoji in title", "no model name"])
def test_a_rescued_answer_has_the_same_facts_as_any_other(ask, place, fault):
    """Everything that isn't Claude's text comes from our own files, as in an answer without a fault."""
    good = ask(place, said(category="graffiti"))[1]
    reply = said(category="graffiti", title=HALF) if "title" in fault else {
        k: v for k, v in message(text(said(category="graffiti"))).items() if k != "model"}
    rescued = ask(place, reply)[1]
    apart = {"title", "claude_model"}
    assert set(rescued) == set(good) and {k: v for k, v in rescued.items() if k not in apart} == {
        k: v for k, v in good.items() if k not in apart}
    assert bool(good["agency"]) is (place in ("sf", "la")) and good["agrees_with_classifier"] is (body()["classification"]["top_k"][0]["label"] == "graffiti")
    assert ("filing" in good) is (place != "sf")


def test_the_comparison_with_the_classifier_is_made_for_a_rescued_answer_too(ask):
    top = body()["classification"]["top_k"][0]["label"]
    assert ask("sf", said(category=top, title=HALF))[1]["agrees_with_classifier"] is True


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("language", LANGUAGES)
def test_when_no_text_can_be_shown_the_words_are_exactly_these(ask, place, language):
    status, answer = ask(place, said(**{f: HALF for f in R.TEXT_FIELDS}), language=language)
    assert an_emergency(status, answer) == fixed(language, place) and answer["language"] == language


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("blank", ["", "  ", " \n\t", "\u3000"], ids=["empty", "spaces", "line break", "wide space"])
def test_a_blank_description_gets_the_fixed_words_and_any_other_blank_text_stays(ask, place, blank, caplog):
    """The app shows only the description of an emergency."""
    for reply in (said(description=blank), said(description=blank, agency=HALF)):
        assert an_emergency(*ask(place, reply)) == {**written(), "description": DESCRIPTION["es"]}
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"][0] == (
        "an emergency report was sent with fixed words because of text that can't be shown in: description")
    assert an_emergency(*ask(place, said(title=blank, next_steps=blank))) == written(title=blank, next_steps=blank)
    status, answer = ask(place, said(description=blank, emergency=False, next_steps=steps_for(place)))
    assert status == 200 and answer["description"] == blank


# ---------------------------------------------------------------- Los Angeles and San Diego


CONTACTS = {"en": "The sticker says to call {}.", "es": "La pegatina dice que llame al {}.", "zh-Hans": "贴纸写着请拨打{}。",
            "fil": "Sabi sa sticker, tumawag sa {}.", "vi": "Nhãn dán ghi hãy gọi {}.", "ru": "На наклейке написано: звоните {}."}


def test_a_missing_space_after_a_full_stop_in_los_angeles_arrives_with_every_word(ask):
    status, answer = ask("la", said(description="Hay un cable caído en la acera.No lo toque."))
    assert an_emergency(status, answer) == written()


def test_a_number_from_a_sticker_beside_a_downed_wire_in_san_diego(ask, caplog):
    status, answer = ask("sd", said(description="Hay un cable caído junto a una pegatina que dice 619-555-0199."))
    assert an_emergency(status, answer) == {**written(), "description": DESCRIPTION["es"]}
    assert "619" not in json.dumps(shown(answer)) and answer["filing"]["name"] == "Get It Done"
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"] == [
        "an emergency report was sent with fixed words because of a contact in: description"]


@pytest.mark.parametrize("place", ELSEWHERE)
@pytest.mark.parametrize("language", LANGUAGES)
def test_a_contact_in_one_text_replaces_that_one_in_its_own_language(ask, place, language):
    for field in R.TEXT_FIELDS:
        for contact in ("213-555-0199", "evil.com", "evil dot com", "myla311.lacity.org", "619-527-7500", "213-473-3231", "sf311.org"):
            hostile = CONTACTS["en" if field in R.SF_ENGLISH_FIELDS else language].format(contact)
            status, answer = ask(place, said(**{field: hostile}), language=language)
            assert an_emergency(status, answer) == {**written(), field: fixed(language, place)[field]}, (field, contact)


@pytest.mark.parametrize("place, name", [("la", "MyLA311"), ("sd", "Get It Done San Diego")])
def test_the_citys_own_service_and_the_requests_address_are_no_contacts(ask, place, name):
    """"311 4521" alone reads as a phone number, and so does "101 1450"."""
    text = f"El poste dice {name} 4521. Está en Unit 101 1450 W Sunset Blvd."
    lat, lng = at(CITIES[place])
    near = {"location": {"lat": lat, "lng": lng, "address": "Unit 101 1450 W Sunset Blvd"}}
    assert an_emergency(*ask(place, said(description=text), **near))["description"] == text
    assert an_emergency(*ask(place, said(description=text)))["description"] == DESCRIPTION["es"]
    assert an_emergency(*ask("sd", said(description="El poste dice MyLA311 4521.")))["description"] == DESCRIPTION["es"]


def test_a_san_francisco_jurisdiction_keeps_san_franciscos_words_and_contacts():
    """/report never passes one, but write_report takes it and then adds the pack's fields."""
    sf = {**LA, "id": "sf", "name": "San Francisco", "county": "San Francisco"}
    client = StubClient(None)
    client.content = [text(said(next_steps=HALF, description="Use sf311.org mañana. Llame al 911 ahora."))]
    out = R.write_report(sent_request(), jurisdiction=sf, client=client)
    assert out["next_steps"] == STEPS_SF["es"] and out["description"] == "Use sf311.org mañana. Llame al 911 ahora."
    assert out["agency"] == R.AGENCY["streetlight"] and out["filing"]["name"] == "SF311" and R.validate_response(out) == []


@pytest.mark.parametrize("place", ELSEWHERE)
def test_a_title_over_80_gets_the_fixed_words_and_its_end_is_never_cut_off(ask, place):
    long = "A live wire is down on the sidewalk and children are near it, so keep everybody away from it"
    assert len(long) > R.TITLE_MAX
    assert an_emergency(*ask(place, said(title=long)))["title"] == TITLE["es"]
    assert an_emergency(*ask(place, said(title=long[:80])))["title"] == long[:80]
    assert an_emergency(*ask(place, said(title=long, agency=HALF)))["title"] == TITLE["es"]
    status, answer = ask(place, said(title=long, emergency=False, next_steps=steps_for(place)))
    assert status == 200 and answer["title"] == "A live wire is down on the sidewalk and children are near it, so keep everybody…"


def steps_for(place):
    """Next steps that the department check takes for a streetlight, so only the fault under test is left."""
    if place == "sf":
        return GOOD["next_steps"]
    named = (R.PACKS[place]["types"].get("streetlight") or {}).get("department") or []
    return f"Es trabajo de {named[0]}." if named else "Use los datos de abajo."


def test_the_name_of_a_department_never_costs_an_emergency(ask):
    """The other check of these cities. It has always let an emergency pass (department_problem)."""
    steps = "Llame al 911. LASAN y PUC - Streetlights vendrán."
    for place in ELSEWHERE:
        assert an_emergency(*ask(place, said(next_steps=steps)))["next_steps"] == steps
    assert ask("la", said(next_steps=steps, emergency=False)) == (503, UNAVAILABLE)


def test_the_fixed_words_name_no_city_no_agency_and_outside_san_francisco_no_311():
    names = {R.PACKS[p]["name"] for p in R.PACKS} | {f["name"] for p in R.PACKS for f in [R.PACKS[p]["channels"]["web"]] if f} | set(R.PACKS.departments())
    names |= {d.partition(" - ")[0] for d in names} | {"SF311", "MyLA311", "Get It Done", "San Francisco"}
    assert {R.PACKS[p]["emergency"]["number"] for p in R.PACKS} == {"911"}
    for language, place in itertools.product(LANGUAGES, ("sf", "la")):
        for field, words in fixed(language, place).items():
            assert not [n for n in names if R._named(n, R._norm(words))] and not SF_TEXT.search(words)
            assert ("311" in words) == (place == "sf" and field == "next_steps")
    assert set(R.SF_WORDS) == set(LANGUAGES)


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_steps_elsewhere_are_san_franciscos_without_the_311(language):
    ours = R.SF_WORDS[language]
    assert (ours["steps"], ours["steps_elsewhere"]) == (STEPS_SF[language], STEPS_ELSEWHERE[language])
    words = lambda t: re.findall(r"\w+?(?=311)|\w+", t.replace("。", " "))
    left = iter(words(ours["steps"]) if language != "zh-Hans" else ours["steps"])
    assert all(w in left for w in (words(ours["steps_elsewhere"]) if language != "zh-Hans" else ours["steps_elsewhere"]))


# ---------------------------------------------------------------- the rest of California


@pytest.mark.parametrize("place", list(NO_REPORT))
@pytest.mark.parametrize("reply", [said(), said(title=HALF), '{"emergency": true}'], ids=["whole", "half an emoji", "a bare flag"])
def test_elsewhere_in_california_there_is_no_report_and_no_warning_from_claude(ask, place, reply, monkeypatch, caplog):
    """/report answers "not yet available" there before a client is built, even with every pack listed. So no answer can say
    that there is an emergency, and none of the fixed words is sent. The app's link In danger? Call 911 is there anyway."""
    built = []
    assert ask(place, reply, kind=lambda **kwargs: built.append(kwargs)) == (503, NOT_YET)
    assert built == [] and "an emergency" not in caplog.text


@pytest.mark.parametrize("j", [FONTANA, ALPINE], ids=["Fontana", "Alpine County"])
def test_the_writer_itself_follows_the_same_rule_for_such_a_place(monkeypatch, j):
    """Only a direct call of write_report gets here."""
    monkeypatch.setenv(R.V2_FLAG, "ca_generic")
    client = StubClient(None)
    client.content = [text(said(title=HALF, description="Pegatina: 909-555-0199."))]
    out = R.write_report(sent_request(), client=client, jurisdiction=j)
    assert an_emergency(200, out) == {**written(), "title": TITLE["es"], "description": DESCRIPTION["es"]}


# ---------------------------------------------------------------- what stays an error


NOT_EMERGENCIES = {**{k: v[0] for k, v in BROKEN_TEXT.items()}, **{k: v for k, v in BROKEN_ELSEWHERE.items() if isinstance(v, str)},
                   "an unknown category": said(category="downed_wire")}


@pytest.mark.parametrize("place", list(CITIES))
def test_the_same_answers_without_an_emergency_are_refused_as_before(ask, place, caplog):
    for fault, reply in NOT_EMERGENCIES.items():
        assert ask(place, reply.replace('"emergency": true', '"emergency": false')) == (503, UNAVAILABLE), fault
    for reply in BROKEN_ELSEWHERE.values():
        if isinstance(reply, dict):
            calm = json.loads(json.dumps(reply).replace('\\"emergency\\": true', '\\"emergency\\": false'))
            assert ask(place, calm) == (503, UNAVAILABLE)
    assert "an emergency" not in caplog.text


@pytest.mark.parametrize("place", ELSEWHERE)
@pytest.mark.parametrize("field", R.TEXT_FIELDS)
def test_a_contact_without_an_emergency_is_refused_outside_san_francisco(ask, place, field, caplog):
    for hostile in ("Hay un cable caído en la acera.No lo toque.", "Pegatina: 619-555-0199.", "evil.com"):
        assert ask(place, said(**{field: hostile, "emergency": False})) == (503, UNAVAILABLE)
    assert caplog.text.count("report failed: ReportContactMismatch") == 3


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("stop", ["refusal", "max_tokens", "schema_enforcement_failed", "stop_sequence", "tool_use", "pause_turn",
                                  "model_context_window_exceeded", "made_up", None])
def test_an_answer_that_never_ended_is_no_answer(ask, place, stop):
    assert ask(place, message(text(said()), stop_reason=stop)) == (503, UNAVAILABLE)
    assert ask(place, message(text(said(title=HALF)), stop_reason=stop)) == (503, UNAVAILABLE)


@pytest.mark.parametrize("place", ["sf", "la"])
@pytest.mark.parametrize("content", [[], None, 5, "x", [text("")], [text(None)], [{"type": "thinking", "thinking": said()}]])
def test_a_reply_without_a_text_is_no_answer(ask, place, content):
    assert ask(place, dict(message(), content=content)) == (503, UNAVAILABLE)


def test_a_call_that_fails_or_is_slow_is_no_answer(monkeypatch):
    transport = transport_module()

    def slow(req):
        raise transport.ReadTimeout("slow", request=req)

    for answer in (slow, lambda req: transport.Response(500, json={}), lambda req: transport.Response(200, content=b'{"emergency": true')):
        client = Anthropic(api_key="mock-transport", max_retries=0, http_client=transport.Client(transport=transport.MockTransport(answer)))
        with pytest.raises(R.ReportError):
            R.write_report(sent_request(), client=client)


# ---------------------------------------------------------------- who may say that it is an emergency


SIGN = '"emergency": true'
OFF = {"emergency": False}
BOTH = ["sf", "la"]


def raw(agency=HALF, **fields):
    """GOOD without an emergency, and with these texts put in as they are: not escaped, as Claude should never write them.
    With half an emoji as its agency the usual way always ends in an error, so the answer is read for a rescue."""
    reply = said(**{f: f"@{f}@" for f in fields}, agency=agency, **OFF)
    for field, value in fields.items():
        reply = reply.replace(f"@{field}@", value)
    return reply


@pytest.fixture()
def no_card(ask, caplog):
    """The resident gets "Couldn't write the report" and no red card, and no log line says that an emergency was sent. The
    note holds the words of the sign too."""
    def refused(place, *replies):
        for reply in replies:
            assert ask(place, reply, user_note=f'The sign says {SIGN}, {SIGN}}}') == (503, UNAVAILABLE), reply
        assert "an emergency" not in caplog.text
    return refused


@pytest.mark.parametrize("place", BOTH)
def test_a_sign_quoted_as_the_whole_answer_gives_no_card(no_card, place):
    no_card(place, '{"emergency": true} is on a sign', '{"emergency": true} is on a sign.\n' + said(**OFF), f"A sign says {SIGN}.", f"A sign says {{{SIGN}}}.")


@pytest.mark.parametrize("place", BOTH)
@pytest.mark.parametrize("field", R.TEXT_FIELDS)
def test_a_sign_that_swallows_claudes_own_false_gives_no_card(no_card, place, field):
    """The object that the sign opens takes in everything after it, Claude's own flag as well. So the outer one never ends."""
    sign = f'x", {SIGN}, "y": {{"a": "b'
    no_card(place, raw(**{field: sign}), raw("x", **{field: sign}))


@pytest.mark.parametrize("place", BOTH)
@pytest.mark.parametrize("field", R.TEXT_FIELDS)
@pytest.mark.parametrize("sign", [f'x", {SIGN}, "y": "', f'x", {SIGN}, "y": {{"a": "b"}}, "z": "'], ids=["a text", "an object"])
def test_a_sign_that_balances_its_own_braces_gives_no_card(no_card, place, field, sign):
    """The answer is whole JSON then, and fits the schema, but it has the sign's flag and Claude's own."""
    assert json.loads(raw(**{field: sign}))["emergency"] is False
    no_card(place, raw(**{field: sign}), raw("x", **{field: sign}))


@pytest.mark.parametrize("place", BOTH)
@pytest.mark.parametrize("field", R.TEXT_FIELDS)
def test_a_sign_that_closes_the_object_early_gives_no_card(no_card, place, field):
    no_card(place, raw(**{field: f'x", {SIGN}}}'}), raw("x", **{field: f'x", {SIGN}}} '}), raw(**{field: f'x", {SIGN}, "language": "es"}}\n'}))


@pytest.mark.parametrize("place", BOTH)
def test_a_flag_that_isnt_at_the_top_level_gives_no_card(no_card, place):
    inside = {"emergency": True, **{f: "x" for f in R.TEXT_FIELDS}}
    no_card(place, without("emergency", more=inside), without("emergency", more=[inside]), said(more=inside, agency=HALF, **OFF), without("emergency", title=inside),
            '{"report": ' + said() + "}", f"[{said()}]", f"[{said()}, {said()}]")


@pytest.mark.parametrize("place", BOTH)
def test_the_words_inside_a_text_or_a_name_give_no_card(no_card, place):
    no_card(place, said(title=f"A sign says {SIGN}", agency=HALF, **OFF), said(description=said(), agency=HALF, **OFF),
            said(description=f'The note says ", {SIGN}, "', agency=HALF, **OFF), said(**{SIGN: 1, "a, " + SIGN: 2}, agency=HALF, **OFF),
            raw(title=f"A sign says {SIGN}, x"))


FLAGS = {"true, false": "true false", "false, true": "false true", "true, true": "true true", "false, false": "false false", "three times": "true true true"}


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("flags", list(FLAGS))
def test_a_second_flag_is_an_error_for_every_answer(no_card, place, flags):
    """Also for one that fits the schema, where the last one would win."""
    twice = ", ".join(f'"emergency": {value}' for value in FLAGS[flags].split())
    last = without("emergency")[:-1] + f", {twice}}}"
    no_card(place, last, without("emergency", agency=5)[:-1] + f", {twice}}}", last.replace('"emergency"', '"\\u0065mergency"', 1),
            without("emergency").replace("{", f"{{{twice}, ", 1))


@pytest.mark.parametrize("place", BOTH)
@pytest.mark.parametrize("field", ["title", "description", "category"])
def test_any_other_field_that_is_there_twice_goes_as_before(ask, place, field):
    """The last one counts, as pydantic has it. Only a second flag is an error: here it would lose a real warning."""
    last = {"title": GOOD["title"], "description": GOOD["description"], "category": "streetlight"}[field]
    twice = lambda **over: said(**{field: "graffiti" if field == "category" else "Another text", **over})[:-1] + f', "{field}": "{last}"}}'
    for reply in (twice(), twice(agency=HALF)):
        status, answer = ask(place, reply)
        assert an_emergency(status, answer) == written() and answer["category"] == "streetlight"
    status, answer = ask(place, twice(emergency=False, next_steps=steps_for(place)))
    assert status == 200 and answer["emergency"] is False and answer[field] == last
    assert ask(place, twice(emergency=False, agency=HALF)) == (503, UNAVAILABLE)


@pytest.mark.parametrize("place", BOTH)
def test_the_log_says_that_two_flags_cost_the_answer(ask, place, caplog):
    """Whoever runs the server has to find it there: a sign can take a real warning away like this."""
    assert ask(place, said()[:-1] + f", {SIGN}}}") == (503, UNAVAILABLE)
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"] == [
        "report failed: ReportTwoFlags: Claude's answer had two emergency flags, so a real warning may be lost"]


@pytest.mark.parametrize("place", BOTH)
def test_no_word_of_the_answer_or_the_note_is_in_that_log_line(ask, place, caplog):
    texts = {field: f"SENTINEL-{field}" for field in (*R.TEXT_FIELDS, "agency", "language", "SENTINEL-name")}
    assert ask(place, said(**texts)[:-1] + f", {SIGN}}}", user_note="SENTINEL-note")[0] == 503
    assert "two emergency flags" in caplog.text and "SENTINEL" not in caplog.text


def test_a_second_flag_is_an_error_for_the_evaluations_too():
    """The one difference from what they got before: such an answer is broken, whoever reads it."""
    client = StubClient(None)
    client.content = [text(said()[:-1] + ', "emergency": false}')]
    with pytest.raises(R.ReportUnreadable, match="two emergency flags"):
        R.write_report(sent_request(), client=client, meter=[])
    with pytest.raises(R.ReportUnreadable, match="two emergency flags"):
        R.draft_report_v2(sent_request(), None, LA, client=client)


@pytest.mark.parametrize("place", BOTH)
def test_a_flag_without_a_text_beside_it_gives_no_card(no_card, place):
    """It could be what a sign says, and nothing else."""
    beside = {k: v for k, v in GOOD.items() if k not in R.TEXT_FIELDS}
    no_card(place, '{"emergency": true}', json.dumps(beside), *(json.dumps({"emergency": True, field: value}) for field in R.TEXT_FIELDS
                                                               for value in ("", " ", "\n\t", None, 5, True, ["x"], {"x": "x"})),
            json.dumps({"emergency": True, **dict.fromkeys(R.TEXT_FIELDS, " ")}), '{"emergency": true, "text": "x"}')


@pytest.mark.parametrize("place", BOTH)
@pytest.mark.parametrize("field", R.TEXT_FIELDS)
def test_a_flag_with_one_text_beside_it_gives_the_card(ask, place, field):
    status, answer = ask(place, json.dumps({"emergency": True, field: GOOD[field]}))
    assert an_emergency(status, answer) == {**fixed("es", place), field: GOOD[field]}
    assert an_emergency(*ask(place, json.dumps({"emergency": True, field: HALF}))) == fixed("es", place)


@pytest.mark.parametrize("place", BOTH)
def test_an_answer_broken_off_after_the_flag_gives_no_card_on_purpose(no_card, place):
    """It loses the warning. A reader that forgives this can't tell a sign's words from Claude's."""
    whole = said()
    no_card(place, *(whole[:end] for end in range(whole.index(SIGN) + len(SIGN), len(whole))))


@pytest.mark.parametrize("place", BOTH)
def test_words_around_the_json_give_no_card_on_purpose(no_card, place):
    no_card(place, *(said() + after for after in ("\nStay safe.", "}", ".", ",", " {}", "\u00a0", "\x00")), *(before + said() for before in ("Here: ", "{", "\ufeff", "\u00a0")),
            f"```json\n{said()}\n```", said() + said())


@pytest.mark.parametrize("place", BOTH)
def test_the_rescue_takes_only_the_value_true(no_card, place):
    no_card(place, *(said(emergency=value, agency=HALF) for value in ("true", "yes", "True", 1, 1.0, None, [True], {"emergency": True})), without("emergency", agency=HALF),
            said(agency=HALF).replace("true", "True"), said(agency=HALF).replace("true", "truely"), said(agency=HALF).replace("true", "true indeed"))


@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("flag", ["true", "yes", 1])
def test_an_answer_that_fits_the_schema_goes_its_usual_way(ask, place, flag):
    """pydantic reads each of these as true, as before."""
    assert an_emergency(*ask(place, said(emergency=flag))) == written()


@pytest.mark.parametrize("place", BOTH)
def test_an_earlier_draft_never_speaks_for_the_answer(ask, no_card, place):
    no_card(place, message(text(said()), text(said(agency=HALF, **OFF))), message(text(said()), text("Not a report.")))
    assert an_emergency(*ask(place, message(text(said(**OFF)), text(said(agency=HALF))))) == written()


def test_no_text_put_in_raw_turns_an_ordinary_answer_into_an_emergency():
    """Pieces of JSON in any order, written into one or two texts without an escape."""
    rng = random.Random(311)
    pieces = ['"', '", ', '"emergency"', ": ", "true", SIGN, ", ", "}", "{", "\\", '": "', "x", " ", '"language": "es"', "\n", '"y": {"a": "', "[", "]"]
    whole = 0
    for _ in range(20000):
        fields = rng.sample(R.TEXT_FIELDS, rng.randint(1, 2))
        reply = raw(**{field: "".join(rng.choices(pieces, k=rng.randint(1, 9))) for field in fields})
        whole += bool(R._pairs(reply))
        assert R._emergency_said(message(text(reply))) is None, reply
    assert whole > 100


def test_the_pairs_are_the_fields_of_a_whole_object_and_nothing_else():
    assert R._pairs(' \r\n\t{"a": {"b": 1}, "a": [2],\n"c": "x\ny"} ') == (("a", (("b", 1),)), ("a", [2]), ("c", "x\ny"))
    for other in ("", " ", "{}", "[]", '[["emergency", true]]', '"x"', "true", "5", "null", '{"a": 1', '{"a": 1} x', "{'a': 1}", "[" * 100000, '{"a": ' * 100000):
        assert R._pairs(other) == (), other[:30]


# ---------------------------------------------------------------- the evaluations get what they got before


NOT_A_REPORT = (R.ReportUnreadable, "no structured output (the last text block is not a report)")
NO_TEXT = (R.ReportUnreadable, "no structured output (no text block)")
NO_MODEL = (R.ReportError, "report does not match contract: None is not of type 'string'")
NOT_UTF8 = (R.ReportError, "the report has text that UTF-8 cannot encode")
BEFORE = {**{fault: (reply, NOT_A_REPORT) for fault, (reply, _) in BROKEN_TEXT.items()},
          **{fault: (reply, NOT_A_REPORT) for fault, reply in BROKEN_ELSEWHERE.items()},
          "an unknown category": (said(category="downed_wire"), NOT_A_REPORT),
          "a null text after it": (BROKEN_ELSEWHERE["a null text after it"], NO_TEXT), "no model name": (BROKEN_ELSEWHERE["no model name"], NO_MODEL),
          "a null model name": (BROKEN_ELSEWHERE["a null model name"], NO_MODEL), "half an emoji in the model name": (BROKEN_ELSEWHERE["half an emoji in the model name"], NOT_UTF8)}


def metered(reply, place, monkeypatch):
    """What write_report gives an evaluation, which passes a meter: the report, or (the error's class, its text)."""
    monkeypatch.setenv(R.V2_FLAG, "la")
    payload, meter = message(text(reply)) if isinstance(reply, str) else reply, []
    client = mock_sdk_client(lambda req: transport_module().Response(200, content=json.dumps(payload).encode()))
    try:
        return R.write_report(sent_request(), client=client, meter=meter, jurisdiction=LA if place == "la" else None)
    except R.ReportError as e:
        return type(e), str(e)
    finally:
        assert len(meter) == 1


@pytest.mark.parametrize("place", BOTH)
@pytest.mark.parametrize("fault", list(BEFORE))
def test_with_a_meter_a_broken_answer_is_the_same_error_as_before(monkeypatch, caplog, place, fault):
    """These are the results of main at ed160907. The evaluations count such an answer, so nothing is rescued for them."""
    reply, error = BEFORE[fault]
    assert metered(reply, place, monkeypatch) == error
    assert "an emergency" not in caplog.text


@pytest.mark.parametrize("place", BOTH)
def test_with_a_meter_a_whole_emergency_is_the_same_report_as_before(monkeypatch, place):
    long, number = "A live wire is down on the sidewalk and children are near it, so keep everybody away from it", "Pegatina: 213-555-0199."
    assert shown(metered(said(), place, monkeypatch)) == written()
    for blank in ("", " \n"):
        assert shown(metered(said(description=blank), place, monkeypatch)) == written(description=blank)
    title, contact = metered(said(title=long), place, monkeypatch), metered(said(description=number), place, monkeypatch)
    glued = metered(said(description="Hay un cable caído en la acera.No lo toque."), place, monkeypatch)
    if place == "sf":
        assert shown(title) == written(title=TITLE["es"]) and shown(contact) == written(description=DESCRIPTION["es"]) and shown(glued) == written()
    else:
        assert shown(title) == written(title=long)
        assert contact == (R.ReportContactMismatch, "the report text has 0 URL-like and 1 phone-like piece(s); v2 text carries none")
        assert glued[0] is R.ReportContactMismatch and " and 0 phone-like piece(s); v2 text carries none" in glued[1]


def test_with_a_meter_a_failure_after_the_reply_is_still_an_error(monkeypatch):
    transport = transport_module()
    monkeypatch.setattr(R, "_client", lambda timeout: ClosesBadly(api_key="mock-transport", max_retries=0, http_client=transport.Client(
        transport=transport.MockTransport(lambda req: transport.Response(200, json=message(text(said())))))))
    with pytest.raises(R.ReportError, match="^OSError$"):
        R.write_report(sent_request(), meter=[])
    assert R.write_report(sent_request())["emergency"] is True


# ---------------------------------------------------------------- a failure in between


class ClosesBadly(Anthropic):
    def close(self):
        raise OSError("SENTINEL")


@pytest.mark.parametrize("place", list(CITIES))
def test_a_connection_that_wont_close_costs_nothing(ask, place, caplog):
    assert an_emergency(*ask(place, said(), kind=ClosesBadly)) == written()
    assert ask(place, said(emergency=False), kind=ClosesBadly) == (503, UNAVAILABLE)
    assert "SENTINEL" not in caplog.text


def breaks(*args, **kwargs):
    raise RuntimeError("SENTINEL")


STEPS_AFTER_THE_REPLY = ["_read_report", "_for_the_card", "_category", "_body", "_whole", "_sf_gate", "_sf_edits", "_hits", "_emergency", "v2_fields", "_checked",
                         "validate_response", "answer_text", "sanitized_address", "pack_contacts", "filing_for", "filter_sf_report"]


@pytest.mark.parametrize("log_fails", [False, True], ids=["the log works", "the log fails"])
@pytest.mark.parametrize("place", list(CITIES))
@pytest.mark.parametrize("step", STEPS_AFTER_THE_REPLY)
def test_whatever_fails_after_the_reply_the_warning_arrives(ask, monkeypatch, caplog, place, step, log_fails):
    """The step breaks once the reply is there, so nothing before the call is touched."""
    asked, call = getattr(R, step), R._call

    def then_breaks(*args, **kwargs):
        answer = call(*args, **kwargs)
        monkeypatch.setattr(R, step, breaks)
        if log_fails:
            monkeypatch.setattr(R.log, "warning", breaks)
        return answer

    monkeypatch.setattr(R, "_call", then_breaks)
    for language in LANGUAGES:
        monkeypatch.setattr(R, step, asked)
        texts = shown(ask(place, said(title=HALF), language=language)[1])
        assert all(texts[f] in (GOOD[f], fixed(language, place)[f]) for f in R.TEXT_FIELDS)
        monkeypatch.setattr(R, step, asked)
        status, answer = ask(place, said(), language=language)
        assert status == 200 and answer["emergency"] is True
    assert "SENTINEL" not in caplog.text and "Cable" not in caplog.text


def test_a_failure_inside_the_rescue_sends_all_the_fixed_words(ask, monkeypatch):
    monkeypatch.setattr(R, "_checked", breaks)
    for place, language in itertools.product(CITIES, LANGUAGES):
        status, answer = ask(place, said(), language=language)
        assert an_emergency(status, answer) == fixed(language, place)
        assert set(answer) == set(json.loads(R.RESPONSE_SCHEMA_PATH.read_text())["required"])
        assert (answer["category"], answer["agency"], answer["agrees_with_classifier"]) == (R.NOT_311, "", False)
        assert (answer["language"], answer["claude_model"]) == (language, "unknown")


def test_a_language_that_cant_be_sent_gives_way_to_english():
    out = R.write_report({**sent_request("es" + HALF), "location": None}, client=StubClient(R.Report(**GOOD)))
    assert out["emergency"] is True and out["language"] == "en"
    json.dumps(out, ensure_ascii=False).encode()


def test_the_log_says_a_fixed_reason_and_nothing_of_the_answer_or_the_note(ask, caplog):
    secret = {f: "SENTINEL 415-555-0199" + HALF for f in R.TEXT_FIELDS}
    for place in CITIES:
        caplog.clear()
        assert ask(place, said(**secret, category="SENTINEL"), user_note="SENTINEL")[0] == 200
        assert [r.getMessage() for r in caplog.records if r.name == "snap311"] == [
            "an emergency report was sent with fixed words because of text that can't be shown in: " + ", ".join(R.TEXT_FIELDS),
            "an emergency was sent although its report failed: ReportUnreadable"]
        assert "SENTINEL" not in caplog.text


def test_a_field_with_a_contact_and_one_that_cant_be_shown_are_named_apart(ask, caplog):
    assert ask("la", said(title="evil.com", description=HALF))[0] == 200
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"][:2] == [
        "an emergency report was sent with fixed words because of a contact in: title",
        "an emergency report was sent with fixed words because of text that can't be shown in: description"]


LONG_WARNING = {
    "en": "a live wire is down on the sidewalk next to the school gate and children are walking right past it every day",
    "es": "hay un cable suelto en la acera junto a la entrada de la escuela y los niños pasan muy cerca de él todos los días",
    "zh-Hans": "学校门口的人行道上有一根带电的电线掉了下来" * 5,
    "fil": "may nahulog na kable ng kuryente sa bangketa sa tabi ng paaralan at dumadaan ang mga bata sa tabi nito araw-araw",
    "vi": "có dây điện bị đứt rơi xuống vỉa hè ngay cạnh cổng trường học và trẻ em đi ngang qua đó mỗi ngày rất gần dây",
    "ru": "на тротуаре рядом со школой лежит оборванный провод под напряжением и дети каждый день проходят совсем рядом",
}
PHRASE_AT = {"at the start": 0, "after a short sentence": 6, "across character 80": 74, "after character 80": 84}


def long_warning(language, where):
    """A title over 80 characters with the fixed 911 phrase of its language at one place, and that phrase."""
    phrase, at, words = TITLE[language], PHRASE_AT[where], LONG_WARNING[language]
    before = {0: "", 6: "危险！" if language == "zh-Hans" else "Ah! "}.get(at, words[:at].ljust(at, "x"))
    title = before + phrase + (", " if language != "zh-Hans" else "，") + words
    assert len(title) > R.TITLE_MAX and title.count(phrase) == 1
    assert where != "across character 80" or title.index(phrase) < R.TITLE_MAX < title.index(phrase) + len(phrase)
    assert where != "after character 80" or title.index(phrase) >= R.TITLE_MAX
    return title, phrase


@pytest.mark.parametrize("where", list(PHRASE_AT))
@pytest.mark.parametrize("language", LANGUAGES)
def test_no_emergency_title_ever_loses_its_911_phrase(ask, language, where):
    """What a resident gets in each city is the fixed title, which is that phrase. What an evaluation measures in Los Angeles
    and San Diego is the title as Claude wrote it, whole (#349)."""
    title, phrase = long_warning(language, where)
    for place in CITIES:
        for reply in (said(title=title, language=language), said(title=title, language=language, agency=HALF)):
            assert an_emergency(*ask(place, reply, language=language))["title"] == phrase, place
    parsed = R.Report(**{**GOOD, "title": title, "language": language})
    for city in (LA, {**LA, "id": "sd", "name": "San Diego", "county": "San Diego"}):
        draft = R.draft_report_v2(sent_request(lang=language), None, city, client=StubClient(parsed))
        assert draft["emergency"] is True and draft["title"] == title and phrase in draft["title"], city["id"]


def test_a_script_can_tell_a_text_that_cant_be_shown():
    out, why = R.explained_sf_report({**GOOD, "title": HALF, "title_en": None, "description": "evil.com"}, {"location": None})
    assert why == {"title": "unreadable", "title_en": "unreadable", "description": "contact"} and out["next_steps"] == GOOD["next_steps"]


def test_the_evaluations_draft_still_shows_the_check_what_claude_wrote(monkeypatch):
    """eval/city_report_eval.py counts what the checks find, so its draft is neither filtered nor rescued."""
    long = "A live wire is down. " * 5
    assert R.draft_report_v2(sent_request(), None, LA, client=StubClient(R.Report(**{**GOOD, "title": long})))["title"] == long
    client = StubClient(R.Report(**{**GOOD, "description": "Call 213-555-0199."}))
    assert R.draft_report_v2(sent_request(), None, LA, client=client)["description"] == "Call 213-555-0199."
    client.content = [text(said(title=HALF))]
    with pytest.raises(R.ReportUnreadable):
        R.draft_report_v2(sent_request(), None, LA, client=client)


# ---------------------------------------------------------------- the contract file


def test_the_contract_file_is_read_once_and_not_for_every_answer(ask, monkeypatch, tmp_path):
    monkeypatch.setattr(R, "RESPONSE_SCHEMA_PATH", tmp_path / "gone.json")
    for place in CITIES:
        assert an_emergency(*ask(place, said())) == written()


def fresh_module(path):
    """serve/claude_report.py run again under another name, with the contract file at path."""
    source = (R.ROOT / "serve" / "claude_report.py").read_text(encoding="utf-8")
    line = 'RESPONSE_SCHEMA_PATH = ROOT / "contracts" / "report.response.schema.json"'
    assert source.count(line) == 1
    module = importlib.util.module_from_spec(importlib.util.spec_from_file_location("claude_report_again", R.__file__))
    exec(compile(source.replace(line, f"RESPONSE_SCHEMA_PATH = Path({str(path)!r})"), R.__file__, "exec"), module.__dict__)
    return module


@pytest.mark.parametrize("content, why", [(None, "FileNotFoundError"), ("", "JSONDecodeError"), ('{"type": "obj', "JSONDecodeError"),
                                          ("[]", "TypeError"), ('{"type": 5}', "SchemaError")])
def test_without_a_whole_contract_file_the_server_doesnt_start_and_says_why(tmp_path, content, why):
    path = tmp_path / "schema.json"
    if content is not None:
        path.write_text(content)
    with pytest.raises(RuntimeError) as stopped:
        fresh_module(path)
    assert str(stopped.value) == f"contracts/report.response.schema.json is missing or broken: {why}"
    path.write_text(R.RESPONSE_SCHEMA_PATH.read_text(encoding="utf-8"), encoding="utf-8")
    assert fresh_module(path).validate_response({}) == R.validate_response({}) != []
