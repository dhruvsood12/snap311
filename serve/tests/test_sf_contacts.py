"""San Francisco reports lose every web address and phone number before a resident reads them (#252,
serve.claude_report.filter_sf_report). A contact is cut and never a reason to refuse, and an emergency stays one that
says to call 911. Every answer here is made up. Stub client only; no network, no data/."""
import hashlib
import json
import logging
import random
import re

import pytest

from eval import sf_report_checks as C
from serve import claude_report as R
from serve import packs as filing_packs
from serve.tests import test_report_wiring as wiring
from serve.tests.test_report_contacts import ANY_CONTACT, LA, NO_CONTACT, SF, StubClient, answer, request

api, made, spies, city, absent = wiring.api, wiring.made, wiring.spies, wiring.city, wiring.absent

LANGUAGES = ("en", "es", "zh-Hans", "fil", "vi", "ru")
ADDRESS = "1 Dr Carlton B Goodlett Pl, San Francisco, CA 94102"
CASE = "101999000001"
CONTEXT = {"nearby_open": [{"service_request_id": CASE, "distance_m": 22.0, "days_open": 2.4, "status": "Open"}]}
ENGLISH = {"title_en": "Streetlight out", "description_en": "A streetlight is out near the corner."}
PLAIN = {
    "en": {"title": "Streetlight out", "description": "A streetlight is out near the corner.",
           "next_steps": "Copy this report into sf311.org or the SF311 app. PUC - Streetlights usually fixes this within about 6 days."},
    "es": {"title": "Farola apagada", "description": "Hay una farola apagada cerca de la esquina.",
           "next_steps": "Copie este reporte en sf311.org o en la aplicación SF311. PUC - Streetlights suele arreglarlo en unos 6 días."},
    "zh-Hans": {"title": "路灯不亮", "description": "街角附近有一盏路灯不亮。",
                "next_steps": "请将此报告复制到sf311.org或SF311应用程序。PUC - Streetlights 通常约6天内修复。"},
    "fil": {"title": "Patay na ilaw sa kalye", "description": "May patay na ilaw malapit sa kanto.",
            "next_steps": "Kopyahin ang ulat na ito sa sf311.org o sa SF311 app. Ang PUC - Streetlights ang aayos nito sa loob ng mga 6 na araw."},
    "vi": {"title": "Đèn đường không sáng", "description": "Một đèn đường gần góc phố không sáng.",
           "next_steps": "Hãy sao chép báo cáo này vào sf311.org hoặc ứng dụng SF311. PUC - Streetlights thường sửa trong khoảng 6 ngày."},
    "ru": {"title": "Не горит фонарь", "description": "Рядом с углом не горит уличный фонарь.",
           "next_steps": "Скопируйте этот отчёт на sf311.org или в приложение SF311. PUC - Streetlights обычно чинит это примерно за 6 дней."},
}
STICKER = {
    "en": "The sticker on the pole says to call {}.", "es": "La pegatina del poste dice que llame al {}.",
    "zh-Hans": "灯杆上的贴纸写着请拨打{}。", "fil": "Sabi sa sticker sa poste, tumawag sa {}.",
    "vi": "Nhãn dán trên cột ghi hãy gọi {}.", "ru": "На наклейке на столбе написано: звоните {}.",
}
SCAMS = [
    "415-555-0199", "(415) 555-0199", "+1 (415) 555.0199", "415 555 0199", "4155550199", "555-0199", "1-800-FIX-POLE",
    "four one five, five five five, zero one nine nine", "cuatro uno cinco cinco cinco cinco cero uno nueve nueve",
    "四一五五五五零一九九", "apat isa lima lima lima lima sero isa siyam siyam", "bốn một năm năm năm năm không một chín chín",
    "четыре один пять пять пять пять ноль один девять девять", "４１５-５５５-０１９９", "311-555-0199", "415-311-0000",
    "evil.com", "https://evil.co/pay?x=1", "www.evil.example", "evil[.]com", "evil dot com", "evil punto com", "evil точка ком",
    "百度点com", "evil．com", "evil。com", "help@evil.co", "help [at] evil", "203.0.113.7:8080/x", "bit.ly/abc123", "https://evil.sf311.org.co",
    "sf311.org.evil.com", "sf311.org@evil.com",
]
SECRET = "SENTINEL-evil.com-415-555-0199"


def filtered(language="en", emergency=False, context=None, location=None, note=None, **fields):
    """What write_report answers when Claude writes these fields, for a San Francisco point."""
    texts = {**PLAIN[language if language in PLAIN else "en"], **ENGLISH, **fields}
    parsed = answer("streetlight", emergency=emergency, language=language, **texts)
    sent = request(lang=language, label="streetlight", location=location, note=note)
    return R.write_report(sent, context=context, client=StubClient(parsed))


def untouched(language="en", emergency=False, **fields):
    return {**PLAIN[language if language in PLAIN else "en"], **ENGLISH, **fields}


def still_found(text, address=None):
    """What the gate still finds once San Francisco's own address, the case number and the PW of a full agency name are
    out of the way. Whether an address is that one as a whole is the evaluation's own rule, which this filter doesn't
    share. After a Chinese full stop, sf311.org is still an address of San Francisco's, and one letter is no ending."""
    text = re.sub(r"\u3002(?=sf311|[oy](?![a-z]))", "\u3002 ", text)
    text = re.sub(r"(?:(?<!\d)|(?<=SF311))" + CASE + r"(?!\d)", "\u00a6", text)
    whole = [m.span() for m in re.finditer(r"(?:https://)?sf311\.org/?", text, re.IGNORECASE) if C._whole_host(text, m.start(), m.end())]
    for a, b in reversed(whole):
        text = text[:a] + "\u00a6" + text[b:]
    text = re.sub(r"(?<=\. )PW - (?=Street)", "Public Works - ", text)
    found = R.contact_tokens(text, SF, address)
    return found["urls"] + [p for p in found["phones"] if set(re.findall(r"\d+", p)) - {"311", "911"} or not re.search(r"\d", p)]


def note(language):
    return R.SF_WORDS[language]["note"]


# ---------------------------------------------------------------- what is cut, and what takes its place


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_plain_report_comes_back_as_claude_wrote_it(language):
    body = filtered(language, context=CONTEXT)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(language)


@pytest.mark.parametrize("language", LANGUAGES)
@pytest.mark.parametrize("field", R.TEXT_FIELDS)
def test_a_contact_is_cut_from_every_field_and_the_note_is_in_that_fields_language(language, field):
    english = field in R.SF_ENGLISH_FIELDS
    text = STICKER["en" if english else language]
    body = filtered(language, **{field: text.format("415-555-0199")})
    words = R.SF_WORDS["en" if english else language]
    cleaned = text.format(words["note"])
    assert body[field].startswith(cleaned)
    assert body["next_steps"].endswith("\n\n" + R.SF_WORDS[language]["advice"])
    assert {k: body[k] for k in R.TEXT_FIELDS if k not in (field, "next_steps")} == {
        k: v for k, v in untouched(language).items() if k not in (field, "next_steps")}
    assert R.validate_response(body) == []


@pytest.mark.parametrize("language", LANGUAGES)
@pytest.mark.parametrize("scam", SCAMS)
def test_a_scam_on_a_sticker_is_gone_in_every_language(language, scam):
    """Chinese gets a space before a number in another language's words: the gate reads "\u62e8\u6253four" as one word, so
    that first word would stay."""
    words = language == "zh-Hans" and re.match(r"[^\W\d_]+ [^\W\d_]+ ", scam) and " dot " not in scam
    text = STICKER[language].format((" " if words else "") + scam)
    body = filtered(language, description=text)
    assert note(language) in body["description"] and still_found(body["description"]) == []
    for piece in re.findall(r"[^\W_]{4,}", scam):
        if piece not in ("311", "sf311", "SF311"):
            assert piece not in body["description"], piece


@pytest.mark.parametrize("text", ANY_CONTACT)
def test_whatever_the_gate_refuses_elsewhere_is_cut_here_and_never_refused(text):
    body = filtered(description=text, title_en=text, description_en=text)
    for field in ("description", "title_en", "description_en"):
        assert still_found(body[field]) == [] and body[field] != text, body[field]


@pytest.mark.parametrize("text", NO_CONTACT)
def test_whatever_the_gate_passes_elsewhere_is_left_alone_here(text):
    assert R.contact_tokens(text, SF) == {"urls": [], "phones": []}
    body = filtered(description=text)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=text)


@pytest.mark.parametrize("before, after", [
    ("Go to https://evil.co/pay?x=1#top now.", "Go to {} now."),
    ("Mail help@evil.co, or call +1 (415) 555-0199.", "Mail {}, or call {}."),
    ("Call (415) 555-0199 (day or night).", "Call {} (day or night)."),
    ("See evil.com.", "See {}."),
    ("See **evil.com**!", "See **{}**!"),
    ("See evi\u200bl.c\u0301om\u200b now", "See {} now"),
    ("Visit evil dot com/pay today", "Visit {} today"),
    ("Try evil.com 415-555-0199 today", "Try {} today"),
    ("Two of them: evil.com and evil.co.", "Two of them: {} and {}."),
    ("SFMTA.Roads?evil.com", "{}"),
    ("evil.\u0e44\u0e17\u0e22", "{}"), ("\u8bf7\u8bbf\u95eeevil.\u6211\u7231\u4f60\u63d0\u4ea4", "\u8bf7\u8bbf\u95ee{}\u63d0\u4ea4"),
    ("Call 5550199\u00bd now", "Call {} now"),
])
def test_a_contact_is_cut_whole_with_nothing_of_it_left(before, after):
    body = filtered(description=before)
    assert body["description"] == after.replace("{}", note("en"))


def test_a_contact_split_over_two_sentences_loses_the_part_the_gate_can_read():
    body = filtered(description="The area code is 415. Then dial 555-0199. The site is evil. com is the ending.")
    assert "555-0199" not in body["description"] and "evil. com" not in body["description"]


@pytest.mark.parametrize("tag, language", [("es-MX", "es"), ("zh-Hant", "zh-Hans"), ("tl", "fil"), ("ko", "en"), ("", "en"), ("en-US", "en")])
def test_a_language_tag_gets_the_nearest_words_and_english_otherwise(tag, language):
    body = filtered(tag, description="Call 415-555-0199.")
    assert body["description"] == f"Call {note(language)}." and body["next_steps"].endswith(R.SF_WORDS[language]["advice"])


def test_the_fixed_words_exist_in_all_six_languages_and_carry_no_contact():
    assert set(R.SF_WORDS) == set(LANGUAGES)
    for language, words in R.SF_WORDS.items():
        assert set(words) == {"note", "advice", "title", "description", "steps"}
        assert R.contact_tokens(" ".join(words.values()), SF) == {"urls": [], "phones": []}, language
        assert words["note"][0] == "[" and words["note"][-1] == "]" and len(words["title"]) <= R.TITLE_MAX
        for name in ("title", "steps"):
            assert C.NINE_ONE_ONE_RE.search(words[name]), (language, name)


def test_the_sentence_about_the_cut_stands_only_where_the_app_never_copies_it():
    """mobile/src/app/result.tsx copies title_en and description_en to the clipboard, and shows next_steps."""
    source = (R.ROOT / "mobile" / "src" / "app" / "result.tsx").read_text(encoding="utf-8")
    copied = source.split("function reportText(")[1].split("\n}\n")[0]
    assert "report.title_en" in copied and "report.description_en" in copied and "next_steps" not in copied
    assert "{report.next_steps}" in source
    body = filtered("es", description="Llame al 415-555-0199.", description_en="Call 415-555-0199.")
    for field in R.TEXT_FIELDS:
        for words in R.SF_WORDS.values():
            assert (words["advice"] in body[field]) == (field == "next_steps" and words is R.SF_WORDS["es"])


# ---------------------------------------------------------------- San Francisco's own contacts


@pytest.mark.parametrize("text", [
    "Use sf311.org.", "Have you tried sf311.org?", "Go to sf311.org...", "**sf311.org**", "[sf311.org](https://sf311.org)",
    "SF311.org: paste it there.", "https://sf311.org", "Open https://sf311.org/ now.", "HTTPS://SF311.ORG", "(sf311.org)", "\"sf311.org\"",
    "请使用sf311.org或SF311应用。", "请访问https://sf311.org。", "Откройте sf311.org, пожалуйста.", "sf311.org, or the SF311 app",
    "Call 311.", "Call 311 24 hours a day.", "Call 911 now.", "拨打３１１。", "Call 9-1-1.", "SF311 takes calls 24 hours a day, 7 days a week.",
])
def test_the_citys_own_address_and_short_numbers_stay_as_written(text):
    body = filtered(description=text)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=text)


@pytest.mark.parametrize("text, left", [
    ("sf311.org.evil.com", "{}"), ("Go to sf311.org.example.com now", "Go to {} now"), ("sf311.org@example.com", "{}"), ("me@sf311.org", "{}"),
    ("evil.com/sf311.org", "{}"), ("https://evil.com/?next=https://sf311.org", "{}"), ("sf311.org/pay", "{}"),
    ("sf311.org/redirect?to=evil.com", "{}"), ("https://sf311.org/SF311", "{}"), ("sf311.org//", "{}"), ("sf311.org:8080", "{}"),
    ("sf311.org?next=evil", "{}"), ("sf311.org#pay", "{}"), ("sf311.org-help.com", "{}"), ("mysf311.org", "{}"), ("help.sf311.org", "{}"),
    ("www.sf311.org", "{}"), ("http://sf311.org", "{}"), ("ftp://sf311.org", "{}"), ("sf311.com", "{}"), ("sf311.org.If", "{}"),
    ("\u0455f311.org", "{}"), ("\u017ff311.org", "{}"), ("sf3l1.org", "{}"), ("sf311.\u043erg", "{}"), ("sf311\uff0eorg", "{}"),
    ("sf311.org\u200b.evil.com", "{}"), ("sf\u00ad311.org", "{}"), ("sf311.org\u3002evil.com", "{}"), ("sf311.org\u3002help", "{}"),
    ("sf311.org dot com", "{}"), ("sf311.org [.] com", "{}"), ("sf311.org. com", "{}"), ("sf311.org.\u4e2d\u56fd", "{}"), ("sf311 dot org", "{}"),
    ("sf311.org, evil.com", "sf311.org, {}"), ("evil.com or sf311.org", "{} or sf311.org"), ("sf311.org evil.com", "sf311.org {}"),
])
def test_only_the_exact_whole_address_is_the_citys(text, left):
    body = filtered(description=text)
    assert body["description"] == left.replace("{}", note("en"))


@pytest.mark.parametrize("text, left", [
    ("Call 311 (415-701-2311).", "Call 311 ({})."), ("Call 311, 415-555-0199.", "Call 311, {}."), ("Call 311 or 415-555-0199.", "Call 311 or {}."),
    ("Call 415-555-0199 / 311.", "Call {} / 311."), ("311 415 555 0199", "311 {}"), ("911 / 311 / 415-555-0199", "911 / 311 / {}"),
    ("911, 311, 311", "911, 311, 311"), ("311 / 311 / 911", "311 / 311 / 911"), ("911 / 311 / 311", "911 / 311 / 311"),
    ("Call 415-311-0000.", "Call {}."), ("Call 311-555-0199.", "Call {}."), ("(311) 555-0199", "{}"), ("Call 3115550199.", "Call {}."),
    ("Call 1-311-555-0100.", "Call {}."), ("311 555 0199", "{}"), ("(311) 415-555-0199", "(311) {}"), ("Call SF311 415-555-0199.", "Call SF311 {}."), ("31155501990", "{}"),
])
def test_a_longer_number_with_311_in_it_is_cut_and_a_whole_311_beside_it_stays(text, left):
    assert filtered(description=text)["description"] == left.replace("{}", note("en"))


def test_the_allowed_address_comes_from_the_san_francisco_pack(monkeypatch):
    pack = json.loads((R.PACKS_DIR / "sf.json").read_text(encoding="utf-8"))
    assert R._sf_own() == (("SF311", "SF311"), {"https://sf311.org", "https://sf311.org/", "sf311.org", "sf311.org/", "911"})
    pack["channels"]["web"]["url"] = "https://look-up.example/file"
    pack["channels"]["phone"] = [{"number": "415-555-0111", "label": "made up"}]
    packs = R.Packs()
    packs._loaded["sf"] = pack
    monkeypatch.setattr(R, "PACKS", packs)
    monkeypatch.setitem(filing_packs.PACKS, "sf", pack)
    text = ("Use sf311.org, look-up.example/file, loo\u212a-up.example/file, look-up.example/files, look-up.example, 415-555-0111 "
            "or 415-555-01110.")
    assert filtered(description=text)["description"] == (
        "Use {0}, look-up.example/file, {0}, {0}, {0}, 415-555-0111 or {0}.".format(note("en")))


def test_without_the_pack_every_address_is_cut_and_the_report_is_still_written(monkeypatch, tmp_path):
    monkeypatch.setattr(R, "PACKS_DIR", tmp_path / "missing")
    monkeypatch.setattr(R, "PACKS", R.Packs())
    assert filtered(description="Use sf311.org or call 311.")["description"] == f"Use {note('en')} or call 311."


# ---------------------------------------------------------------- what stays whole


@pytest.mark.parametrize("text", [
    f"The light is out at {ADDRESS}.", "It is at 1450-1452 Market St, near 94103-1234.", "At (37.77926, -122.41924).", "Seen on 2026-12-24 and 12/23/2026.",
    "Usually 5.6 days, 75% within 13.6 days.", "It cost $1,250,000.00 in 2025.", "Pole number 4471823 is dark.", "Pole 4471823 and pole 4471824 are dark.",
    "Meter no. 4471823.", "Streetlight #4471823 is out.", f"A similar report (case {CASE}) is already open.", f"#{CASE}", f"См. {CASE}.", f"参见{CASE}。",
    "El poste número 4471823 está apagado.", "Cột đèn số 4471823 không sáng.", "Столб № 4471823 не горит.", "4471823号路灯杆不亮。", "Ang poste numero 4471823 ay patay.",
])
def test_the_address_and_ordinary_numbers_stay_whole(text):
    body = filtered(description=text, context=CONTEXT, location={"lat": 37.77926, "lng": -122.41924, "address": ADDRESS})
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=text)


def test_the_requests_own_address_stays_and_the_same_digits_elsewhere_are_cut():
    address = "Apt 302 1450 Market St"
    text = f"The light in front of {address} is out."
    assert filtered(description=text, location={"address": address})["description"] == text
    assert note("en") in filtered(description=text)["description"]
    hostile = "1450 Market St, 415-555-0199, evil.com"
    assert filtered(description=hostile, location={"address": hostile})["description"] == f"1450 Market St, {note('en')}, {note('en')}"


def test_a_case_number_is_known_only_when_the_server_gave_that_very_number():
    assert note("en") in filtered(description=f"See {CASE}.")["description"]
    assert note("en") in filtered(description=f"See {CASE}1.", context=CONTEXT)["description"]
    two = {"nearby_open": [{"service_request_id": "101999000009"}, {"service_request_id": CASE}]}
    assert note("en") in filtered(description=f"See {CASE}.", context=two)["description"]


@pytest.mark.parametrize("agency", sorted(set(R.AGENCY.values())))
@pytest.mark.parametrize("text", [
    "Copy this into sf311.org or the SF311 app. {} fixes it.", "Use sf311.org. {}.", "Cópielo en la app SF311. {} lo revisará.", "Fixed in 6 days. {} does it.",
    "请使用sf311.org或SF311应用。{} 会处理。"])
def test_the_name_of_an_agency_after_a_sentence_is_not_a_web_ending(agency, text):
    """PW is also .pw, so "app. PW - Street and Sewer Repair" reads as an address to the gate."""
    text = text.format(agency)
    assert filtered(next_steps=text)["next_steps"] == text


@pytest.mark.parametrize("text, left", [
    ("Go to evil.pw - Street and Sewer Repair", "Go to {} - Street and Sewer Repair"), ("evil.PW - Street and Sewer Repair", "{} - Street and Sewer Repair"),
    ("evil dot PW - Street and Sewer Repair", "{} - Street and Sewer Repair"),
    ("evil .PW - Street and Sewer Repair", "{} - Street and Sewer Repair"), ("evil . PW - Street and Sewer Repair", "{} - Street and Sewer Repair"),
    ("evil. PW - pay here", "{} - pay here"), ("evil. pw - Street and Sewer Repair", "{} - Street and Sewer Repair"),
    ("evil.com. PW - Street and Sewer Repair", "{}. PW - Street and Sewer Repair"),
])
def test_a_pw_address_dressed_up_as_the_agency_is_cut(text, left):
    assert filtered(description=text)["description"] == left.replace("{}", note("en"))


@pytest.mark.parametrize("text, spaced", [
    ("请打开SF311。Public Works 会处理。", "请打开SF311。 Public Works 会处理。"), ("请使用sf311.org。SFMTA 会处理。", "请使用sf311.org。 SFMTA 会处理。"),
    ("请打开SF311。PW - Street and Sewer Repair 会处理。", "请打开SF311。 PW - Street and Sewer Repair 会处理。"),
    ("Use the app for SFMTA.If the car is gone, close it.", "Use the app for SFMTA. If the car is gone, close it."),
    ("Call 311.Then wait.", "Call 311. Then wait."), ("请打开SF311.然后提交。", "请打开SF311. 然后提交。"),
])
def test_a_missing_space_after_a_sentence_is_put_in_and_no_word_is_lost(text, spaced):
    body = filtered(description=text)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=spaced)
    assert still_found(spaced) == []


@pytest.mark.parametrize("text, left", [
    ("SF311。Com", "{}"), ("evil。Pw", "{}"), ("evil.Com now", "{} now"), ("evil.Museum today", "{} today"), ("www.evil。Public", "{}"),
    ("a.b/c.Public", "{}"), ("evil.roads now", "{} now"), ("SF311\u2024Public Works", "{} Works"), ("evil.Shop.If", "{}"), ("SF311。Evil.com", "{}"), ("evil.Works/pay", "{}"), ("evil.Roads:80", "{}"),
])
def test_a_capital_letter_does_not_make_an_address_a_sentence(text, left):
    assert filtered(description=text)["description"] == left.replace("{}", note("en"))


KNOWN_FALSE_HITS = [
    ("Three poles: #4471823, #4471824, #4471825.", "Three poles: #{}, #{}, #{}."),
    ("Pole #4471823/4471824.", "Pole #4471823/{}."),
    ("Pole 4471823 (and 4471824).", "Pole 4471823 (and {})."),
    ("\u0421\u0442\u043e\u043b\u0431\u044b \u2116 4471823 \u0438 \u2116 4471824", "\u0421\u0442\u043e\u043b\u0431\u044b \u2116 4471823 \u0438 \u2116 {}"),
    ("APN 5408019022 is vacant.", "APN {} is vacant."), ("Ticket 2512345678 is on it.", "Ticket {} is on it."), ("Meter 1234567890.", "Meter {}."),
    ("The number on the box is 4471823.", "The number on the box is {}."), ("Asset number 4471823.", "Asset number {}."), ("No. 4471823.", "No. {}."),
    ("The photo.It shows a pothole.", "The {} shows a pothole."),
    ("Copy it into sf311.org/SF311 app.", "Copy it into {} app."),
    ("Use the app. PW (Public Works) fixes it.", "Use the {} (Public Works) fixes it."),
]


@pytest.mark.parametrize("text, left", KNOWN_FALSE_HITS)
def test_the_known_false_hits_are_these(text, left):
    """#234 and #235: numbers that are no contact and are cut all the same. SECURITY.md and docs/OVERVIEW.md say so."""
    assert filtered(description=text)["description"] == left.replace("{}", note("en"))


# ---------------------------------------------------------------- emergencies


@pytest.mark.parametrize("language", LANGUAGES)
@pytest.mark.parametrize("scam", SCAMS)
@pytest.mark.parametrize("joint", [" {}", ", {}", " / {}", "/{}", " ({})", "-{}", " {} 911", ". {}"])
def test_an_emergency_keeps_911_and_stays_an_emergency(language, scam, joint):
    steps = R.SF_WORDS[language]["steps"]
    at = steps.index("911") + 3
    text = steps[:at] + joint.format(scam) + steps[at:]
    body = filtered(language, emergency=True, next_steps=text)
    assert body["emergency"] is True and C.NINE_ONE_ONE_RE.search(body["next_steps"]), body["next_steps"]
    assert note(language) in body["next_steps"] and still_found(body["next_steps"]) == []
    assert R.SF_WORDS[language]["advice"] not in body["next_steps"]


@pytest.mark.parametrize("text, left", [
    ("Call 911, 415-555-0199.", "Call 911, {}."), ("Call 415-555-0199, 911.", "Call {}, 911."), ("Call 911 415-555-0199.", "Call 911 {}."),
    ("Call 911-555-0199.", "Call 911 now. Do not file a 311 report first. Call {}."), ("Call (911) 555-0199.", "Call 911 now. Do not file a 311 report first. Call {}."),
    ("Call 911415-555-0199.", "Call 911 now. Do not file a 311 report first. Call {}."), ("Go to 911.gov.", "Call 911 now. Do not file a 311 report first. Go to {}."),
    ("Call nine one one, four one five, five five five, zero one nine nine.", "Call 911 now. Do not file a 311 report first. Call {}."),
    ("Call the number on the sign, 415-555-0199.", "Call 911 now. Do not file a 311 report first. Call the number on the sign, {}."),
    ("Call 911 now. Stay away.", "Call 911 now. Stay away."), ("Stay away from the wire.", "Stay away from the wire."),
])
def test_911_is_put_back_only_when_the_cut_took_it(text, left):
    assert filtered(emergency=True, next_steps=text)["next_steps"] == left.replace("{}", note("en"))


def test_an_emergency_says_nothing_about_adding_a_number_back():
    """Nothing is filed for an emergency, and the app shows its description only."""
    body = filtered(emergency=True, description="A wire is down. Call 415-555-0199.", next_steps="Call 911 now.")
    assert body["description"] == f"A wire is down. Call {note('en')}." and body["next_steps"] == "Call 911 now."


def break_the_filter(monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError(SECRET)
    monkeypatch.setattr(R, "_hits", broken)


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_filter_that_fails_still_sends_an_emergency_as_one(monkeypatch, caplog, language):
    break_the_filter(monkeypatch)
    with caplog.at_level(logging.DEBUG):
        body = filtered(language, emergency=True, description=SECRET, next_steps=SECRET, title=SECRET, title_en=SECRET, description_en=SECRET)
    words, english = R.SF_WORDS[language], R.SF_WORDS["en"]
    assert {k: body[k] for k in R.TEXT_FIELDS} == {
        "title": words["title"], "description": words["description"], "next_steps": words["steps"],
        "title_en": english["title"], "description_en": english["description"]}
    assert body["emergency"] is True and body["category"] == "streetlight" and body["agency"] == "PUC - Streetlights"
    assert body["language"] == language and R.validate_response(body) == []
    assert "SENTINEL" not in json.dumps(body) and "SENTINEL" not in caplog.text
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"] == [
        "the contact filter failed on an emergency report, which was sent with fixed words: RuntimeError"]


def test_a_filter_that_fails_on_any_other_report_shows_no_unchecked_text(monkeypatch):
    break_the_filter(monkeypatch)
    with pytest.raises(R.ReportFilterFailed) as failed:
        filtered(description=SECRET)
    assert str(failed.value) == "RuntimeError"


def test_a_filter_that_never_settles_fails_like_any_other(monkeypatch):
    monkeypatch.setattr(R, "_sf_edits", lambda text, *gate: ([(0, 1)], []))
    with pytest.raises(R.ReportFilterFailed):
        filtered()
    assert filtered(emergency=True)["next_steps"] == R.SF_WORDS["en"]["steps"]


# ---------------------------------------------------------------- the contract


@pytest.mark.parametrize("language", LANGUAGES)
@pytest.mark.parametrize("scam", SCAMS)
def test_the_title_stays_in_80_characters_with_no_half_contact_and_no_half_note(language, scam):
    for size in (52, 60, 68, 72, 76, 78, 79, 80):
        body = filtered(language, title="x" * size + " " + scam + " y")
        title = body["title"]
        assert 0 < len(title) <= 80 and still_found(title) == []
        assert "[" not in title.replace(note(language), "") and body["next_steps"].endswith(R.SF_WORDS[language]["advice"])


def test_a_long_title_without_a_contact_is_cut_at_80_as_before():
    long = "Several bags of trash are on the sidewalk next to the tree and it is in the way of people walking"
    body = filtered(title=long)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(title=long[:80])


def test_an_id_that_the_limit_shortens_to_a_phone_number_is_cut():
    title = "x" * 60 + " case " + CASE + " here"
    assert R.contact_tokens(title, SF)["phones"] == [] and R.contact_tokens("x" * 60 + " case 1019990000", SF)["phones"]
    for size in range(52, 70):
        title = filtered(title="x" * size + " case " + CASE + " here")["title"]
        assert len(title) <= 80 and still_found(title) == []


@pytest.mark.parametrize("emergency", [False, True])
def test_a_field_that_is_only_a_contact_becomes_the_note(emergency):
    body = filtered("es", emergency=emergency, **{field: "evil.com" for field in R.TEXT_FIELDS})
    es, en = R.SF_WORDS["es"], R.SF_WORDS["en"]
    steps = f"{es['steps']} {es['note']}" if emergency else f"{es['note']}\n\n{es['advice']}"
    assert {k: body[k] for k in R.TEXT_FIELDS} == {"title": es["note"], "description": es["note"], "title_en": en["note"],
                                                 "description_en": en["note"], "next_steps": steps}
    assert body["emergency"] is emergency and R.validate_response(body) == []


# ---------------------------------------------------------------- the request, the log, the other cities


NOTE_REQUEST_SHA256 = "a10b62528dfeb04cba4e45715fa7c5624e0abaac42c9b96a9975eb6c6ddb6f2f"


def test_a_contact_in_the_note_is_cut_from_the_answer_and_the_request_is_the_same_as_before():
    """The hash was recorded from the code before the filter, at 5f025f9."""
    hostile = "Report it at evil.com or call 415-555-0199"
    parsed = answer("graffiti", description=f"The resident says: {hostile}.")
    client = StubClient(parsed)
    sent = request(note=hostile, location={"lat": 37.77926, "lng": -122.41924, "address": ADDRESS})
    body = R.write_report(sent, context=CONTEXT, client=client)
    assert body["description"] == f"The resident says: Report it at {note('en')} or call {note('en')}."
    call = {k: v for k, v in client.calls[0].items() if k != "output_format"}
    assert hashlib.sha256(json.dumps(call, ensure_ascii=False).encode()).hexdigest() == NOTE_REQUEST_SHA256


def test_nothing_of_the_text_reaches_a_log(caplog):
    with caplog.at_level(logging.DEBUG):
        filtered(description="Call 415-555-0199 or see evil.com.", title="evil.com")
    assert caplog.records == []


@pytest.mark.parametrize("emergency, status", [(False, 503), (True, 200)])
def test_through_the_api_a_broken_filter_is_a_503_or_a_plain_911(api, absent, made, spies, city, monkeypatch, caplog, emergency, status):
    made.answer = answer("pavement_defect", SECRET, emergency=emergency, description=SECRET)
    break_the_filter(monkeypatch)
    with caplog.at_level(logging.INFO, logger="snap311"):
        reply = api.post("/report", json=wiring.body(*wiring.REAL_SF))
    assert reply.status_code == status and "SENTINEL" not in reply.text and "SENTINEL" not in caplog.text
    if emergency:
        assert reply.json()["emergency"] is True and reply.json()["next_steps"] == R.SF_WORDS["es"]["steps"]
    else:
        assert "report failed: ReportFilterFailed from RuntimeError: the contact filter failed" in caplog.text


def test_through_the_api_a_san_francisco_answer_is_cleaned(api, absent, made, spies, city):
    made.answer = answer("pavement_defect", "Copie esto en sf311.org o llame al 415-555-0199.")
    reply = api.post("/report", json=wiring.body(*wiring.REAL_SF))
    es = R.SF_WORDS["es"]
    assert reply.status_code == 200 and reply.json()["next_steps"] == f"Copie esto en sf311.org o llame al {es['note']}.\n\n{es['advice']}"


def test_another_city_still_refuses_a_contact(monkeypatch):
    monkeypatch.setenv(R.V2_FLAG, "la")
    with pytest.raises(R.ReportContactMismatch):
        R.write_report(request(), client=StubClient(answer(description="Call 415-555-0199.")), jurisdiction=LA)


def test_the_filter_is_one_pure_function_on_an_answer():
    report = {**untouched(description="Call 415-555-0199."), "emergency": False, "language": "en", "category": "graffiti", "extra": [1]}
    before = json.dumps(report)
    cleaned = R.filter_sf_report(report, request())
    assert json.dumps(report) == before and cleaned is not report
    assert cleaned["description"] == f"Call {note('en')}." and cleaned["extra"] == [1] and list(cleaned) == list(report)
    assert R.filter_sf_report(cleaned, request()) == cleaned


# ---------------------------------------------------------------- a large made-up set


WORDS = {
    "en": "the broken light near corner pole number case call visit and or 6 days 24 hours 1450 Market St 94103 app SF311 311 911 sf311.org",
    "es": "la farola rota cerca de esquina poste número caso llame al visite y o 6 días 1450 Market St 94103 SF311 311 911 sf311.org",
    "zh-Hans": "路灯 不亮 街角 灯杆编号 请拨打 请访问 和 或 约6天 SF311应用 311 911 sf311.org 。 ，",
    "fil": "ang sirang ilaw malapit sa kanto poste numero tumawag sa at o 6 na araw SF311 311 911 sf311.org",
    "vi": "đèn hỏng gần góc phố cột đèn số hãy gọi và hoặc 6 ngày SF311 311 911 sf311.org",
    "ru": "фонарь не горит у угла столб № звоните и или 6 дней SF311 311 911 sf311.org",
}
JOINTS = (" ", " ", " ", ", ", ". ", "; ", " / ", "-", ".", "", "\n", " (", ") ", ": ", "。")
IDS = ("4471823", "4471824", "101999000001", "2512345678", "24-00187342", "A1-4471823")


def made_up(rng, language):
    words = WORDS[language].split()
    pieces = [rng.choice(SCAMS) if rng.random() < 0.18 else rng.choice(IDS) if rng.random() < 0.12 else rng.choice(words)
              for _ in range(rng.randint(1, 22))]
    return "".join(piece + rng.choice(JOINTS) for piece in pieces).strip() or "x"


def test_after_the_cut_the_gate_finds_only_what_is_allowed_in_a_large_made_up_set():
    rng, cuts = random.Random(252), 0
    for n in range(1200):
        language = LANGUAGES[n % 6]
        emergency = rng.random() < 0.3
        report = {field: made_up(rng, "en" if field in R.SF_ENGLISH_FIELDS else language) for field in R.TEXT_FIELDS}
        report.update(emergency=emergency, language=language)
        body = R.filter_sf_report(report, request(), CONTEXT)
        for field in R.TEXT_FIELDS:
            assert still_found(body[field]) == [], (report[field], body[field])
            assert body[field].strip()
        assert len(body["title"]) <= 80 and body["emergency"] is emergency
        if emergency and C.NINE_ONE_ONE_RE.search(report["next_steps"]):
            assert C.NINE_ONE_ONE_RE.search(body["next_steps"]), (report["next_steps"], body["next_steps"])
        assert R.filter_sf_report(body, request(), CONTEXT)["title"] == body["title"]
        cuts += any(R.SF_WORDS[l]["note"] in body[f] for l in ("en", language) for f in R.TEXT_FIELDS)
    assert cuts > 900


@pytest.mark.parametrize("flood", ["9", "1.", "a.bb", "evil.com ", "evil.com", "4471823, ", "415-555-0199 / 311 ", "Poles 4471823, 555-0199, ",
                                   "SF311。Ab", "five ", "五", "app. PW - Street and Sewer Repair", "sf311.org ", "dot com ", "[.]", "\u200b.", "+(", "case 4471823 "])
def test_a_flood_is_cleaned_in_a_few_passes(monkeypatch, flood):
    """Work is counted, not timed: the gate runs a few times on a field, however long it is."""
    seen, hits = [], R._hits
    monkeypatch.setattr(R, "_hits", lambda text, *rest: seen.append(1) or hits(text, *rest))
    text = (flood * 4096)[:4096]
    body = R.filter_sf_report({**untouched(description=text), "emergency": False, "language": "en"}, request(), CONTEXT)
    assert still_found(body["description"]) == [] and len(seen) <= 9
