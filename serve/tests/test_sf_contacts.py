"""San Francisco reports lose every web address and phone number before a resident reads them (#252,
serve.claude_report.filter_sf_report). In an ordinary report a contact is cut and never a reason to refuse, and a sentence
keeps all its words or goes as a whole. In an emergency nothing is cut: a text is whole or it is fixed words. Every answer
here is made up. Stub client only; no network, no data/."""
import hashlib
import json
import logging
import random
import itertools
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
    """What the gate still finds once San Francisco's own address, the case number, the PW of a full agency name and a
    311 or 911 beside a short number are out of the way. Whether an address is that one as a whole is the evaluation's own
    rule, which this filter doesn't share. After a Chinese full stop, sf311.org is still an address of San Francisco's, and
    one letter is no ending."""
    text = re.sub(r"\u3002(?=sf311|[oy](?![a-z]))", "\u3002 ", text)
    text = re.sub(r"(?:(?<!\d)|(?<=SF311))" + CASE + r"(?!\d)", "\u00a6", text)
    whole = [m.span() for m in re.finditer(r"(?:https?://)?(?:www\.)?sf311\.org/?", text, re.IGNORECASE) if C._whole_host(text, *m.span())]
    for a, b in reversed(whole):
        text = text[:a] + "\u00a6" + text[b:]
    text = re.sub(r"(?<=\. )PW - (?=Street)", "Public Works - ", text)
    found = R.contact_tokens(text, SF, address)
    return found["urls"] + [p for p in found["phones"] if sum(len(d) for d in re.findall(r"\d+", p) if d not in ("311", "911")) >= 7
                            or not re.search(r"\d", p)]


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
    body = filtered(language, description=text)["description"]
    around = STICKER[language].format(note(language))
    assert body in (around, note(language) + around[-1], around.replace("[", "1-[")) and still_found(body) == []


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
    ("Go to https://evil.co/pay?x=1#top now.", "Go to {} now."), ("Go to http://localhost/x now.", "Go to {} now."), ("Go to 203.0.113.7:8080/x now.", "Go to {} now."),
    ("Mail help@evil.com, or call +1 (415) 555-0199.", "Mail {}, or call {}."), ("Call (415) 555-0199 (day or night).", "Call {} (day or night)."),
    ("See evil.com.", "See {}."), ("See **evil.com**!", "See **{}**!"), ("See (evil.com).", "See ({})."), ("Go to https://evil.co/pay． Wait.", "Go to {}． Wait."), ("Go to www.evil.biz.", "Go to {}."),
    ("Go to https://www.evil.no/x now.", "Go to {} now."), ("请访问evil.com提交。", "请访问{}提交。"), ("Зайдите на evil.рф сейчас.", "Зайдите на {} сейчас."),
    ("Try evil.com 415-555-0199 today", "Try {} today"), ("Two of them: evil.com and evil.biz.", "Two of them: {} and {}."),
    ("SFMTA.Roads?evil.com", "SFMTA. {}"), ("evil.com/4155550199/pay now", "{} now"), ("Call 5550199\u00bd now", "Call {} now"), ("evil.Com now", "{} now"),
    ("Call 1-800-FIX-POLE now.", "Call {} now."), ("Call 415-555-O199 now.", "Call {} now."), ("evil.com.Keep away from it.", "{}. Keep away from it."),
])
def test_a_contact_that_can_be_nothing_else_is_cut_by_itself_and_whole(before, after):
    assert filtered(description=before)["description"] == after.replace("{}", note("en"))


@pytest.mark.parametrize("before, after", [
    ("The light is out. Visit evil dot com/pay today. Stay back.", "The light is out. {}. Stay back."), ("The light is out. Go to evil.no for help! Stay back.", "The light is out. {}! Stay back."),
    ("Scan it or go to bit.ly/abc to pay. Stay back.", "{}. Stay back."), ("Is it at pay.evil.com now? Stay back.", "{}? Stay back."),
    ("Call four one five, five five five, zero one nine nine once. Do not touch it.", "{}. Do not touch it."), ("路灯不亮。请拨打四一五五五五零一九九一次。不要触碰。", "路灯不亮。{}。不要触碰。"),
    ("At 16th St. evil.no is on a sign. Stay back.", "{}. Stay back."), ("Stay back.\nGo to evil.no for help\nIt is dark.", "Stay back.\n{}\nIt is dark."), ("Do not go\nto evil.no for help. It is dark.", "{}. It is dark."),
    ("Step 1. evil.no is on it. Wait.", "{}. Wait."), ("Do not cross at 16th St. Evil.no is on a sign. Wait.", "{}. Wait."), ("Do step 1. Evil.no is on it. Wait.", "{}. Wait."),
    ("Not in lot B. Evil.no is on it. Wait.", "{}. Wait."), ("Is it 3.5 m from evil.no now? Wait.", "{}? Wait."), ("Sign at 888 KEEP OUT of here. Wait.", "{}. Wait."), ("5 o 6 5550199 lights. Wait.", "{}. Wait."),
    ("Call 911.415-555-0199 now. Wait.", "{}. Wait."), ("Call 415-555-0199.911 is free. Wait.", "{}. Wait."), ("Call 1-800.Got-Junk now. Wait.", "{}. Wait."),
    ("Pay:evil.com now. Wait.", "{}. Wait."), ("Mail pat.lee@evil.co now. Wait.", "{}. Wait."), ("evil.\u0e44\u0e17\u0e22 is it. Wait.", "{}. Wait."), ("请访问evil.\u6211\u7231\u4f60提交。等一下。", "{}。等一下。"),
    ("Go to https://evil.co/pay.html now. Wait.", "{}. Wait."), ("a.b/c.Public works. Wait.", "{}. Wait."),
    ("Unit A1.B2 has evil.no on it. Wait.", "{}. Wait."), ("You can touch it.no. Wait.", "{}. Wait."), ("See (evil.help). Wait.", "{}. Wait."), ("Go to www.evil.no. Wait.", "{}. Wait."),
    ("Mail help@evil.co now. Wait.", "{}. Wait."), ("See evi\u200bl.c\u0301om\u200b now. Wait.", "{}. Wait."), ("Is it evil.com?No one knows. Wait.", "{}. Wait."),
    ("A sticker says 1-800-GOT-JUNK\u2014never call it. Wait.", "{}. Wait."), ("The sign says 1-800-555\u2014stop here. Wait.", "{}. Wait."), ("Call 1-800-CONTACTS now. Wait.", "{}. Wait."), ("Call (800) FLOWERS now. Wait.", "{}. Wait."),
])
def test_where_a_word_could_be_part_of_it_the_whole_sentence_goes(before, after):
    assert filtered(description=before)["description"] == after.replace("{}", note("en"))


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
        assert "Fixline" in words["advice"]
        for name in ("title", "steps"):
            assert C.NINE_ONE_ONE_RE.search(words[name]), (language, name)
    assert R.SF_WORDS["en"]["note"] == "[number or link removed]"
    assert R.SF_WORDS["en"]["advice"] == (
        "Fixline removed one or more numbers or links from this report, in case they were scams. If one belongs in the report, "
        "such as the number on a light pole, add it back when you file.")


def result_screen():
    return (R.ROOT / "mobile" / "src" / "app" / "result.tsx").read_text(encoding="utf-8")


def test_the_sentence_about_the_cut_stands_only_where_the_app_never_copies_it():
    """mobile/src/app/result.tsx copies title_en and description_en to the clipboard, and shows next_steps."""
    copied = result_screen().split("function reportText(")[1].split("\n}\n")[0]
    assert "report.title_en" in copied and "report.description_en" in copied and "next_steps" not in copied
    assert "{report.next_steps}" in result_screen()
    body = filtered("es", description="Llame al 415-555-0199.", description_en="Call 415-555-0199.")
    for field in R.TEXT_FIELDS:
        for words in R.SF_WORDS.values():
            assert (words["advice"] in body[field]) == (field == "next_steps" and words is R.SF_WORDS["es"])


def test_the_fixed_description_says_what_the_emergency_card_leaves_out():
    """The card shows the report's description and nothing else of it. Its own title and button are in English, so in the
    other languages the fixed description has to say by itself that it is dangerous, to call 911 and to stay away."""
    card = result_screen().split("  if (report.emergency) {\n")[1].split("\n  }\n")[0]
    assert "body={report.description}" in card and 'title="This looks dangerous. Call 911."' in card
    assert 'label="Call 911"' in card and set(re.findall(r"report\.(\w+)", card)) == {"description", "language"}
    words = {language: w["description"] for language, w in R.SF_WORDS.items()}
    assert words["en"] == "Stay away from the danger. The details of this report aren't shown."
    for language in LANGUAGES[1:]:
        assert C.NINE_ONE_ONE_RE.search(words[language]) and len(re.findall(r"[.\u3002]", words[language])) == 4


# ---------------------------------------------------------------- San Francisco's own contacts


@pytest.mark.parametrize("text", [
    "Use sf311.org.", "Have you tried sf311.org?", "Go to sf311.org...", "**sf311.org**", "[sf311.org](https://sf311.org)",
    "SF311.org: paste it there.", "https://sf311.org", "Open https://sf311.org/ now.", "HTTPS://SF311.ORG", "(sf311.org)", "\"sf311.org\"",
    "www.sf311.org", "http://sf311.org", "Go to https://www.sf311.org/ now.", "WWW.SF311.ORG.", "http://www.sf311.org/", "911 911 911", "311 / 911 / 311.",
    "请使用sf311.org或SF311应用。", "请访问https://sf311.org。", "Откройте sf311.org, пожалуйста.", "sf311.org, or the SF311 app",
    "Call 311.", "Call 311 24 hours a day.", "Call 911 now.", "拨打３１１。", "Call 9-1-1.", "SF311 takes calls 24 hours a day, 7 days a week.",
])
def test_the_citys_own_address_and_short_numbers_stay_as_written(text):
    body = filtered(description=text)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=text)


@pytest.mark.parametrize("text, left", [
    ("sf311.org.evil.com", "{}"), ("Go to sf311.org.example.com now. Wait.", "{}. Wait."), ("sf311.org@example.com", "{}"), ("me@sf311.org", "{}"),
    ("evil.com/sf311.org", "{}"), ("https://evil.com/?next=https://sf311.org", "{}"), ("Use sf311.org/pay now", "Use {} now"),
    ("sf311.org/redirect?to=evil.com", "{}"), ("Use https://sf311.org/SF311 now", "Use {} now"), ("Use sf311.org// now", "Use {} now"), ("Use sf311.org:8080 now", "Use {} now"),
    ("Use sf311.org?next=evil now", "Use {} now"), ("Use sf311.org#pay now", "Use {} now"), ("sf311.org-help.com", "{}"), ("Use mysf311.org now", "Use {} now"), ("help.sf311.org", "{}"),
    ("Use www.sf311.org/pay now", "Use {} now"), ("https://www.sf311.org.evil.com", "{}"), ("ww.sf311.org", "{}"), ("www.www.sf311.org", "{}"), ("http:/sf311.org", "{}"),
    ("Use ftp://sf311.org now", "Use {} now"), ("Use sf311.com now", "Use {} now"), ("sf311.org.If you can", "sf311.org. If you can"), ("sf311.org.Call now", "{}"),
    ("\u0455f311.org", "{}"), ("\u017ff311.org", "{}"), ("Use sf3l1.org now", "Use {} now"), ("sf311.\u043erg", "{}"), ("sf311\uff0eorg", "{}"),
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
    ("Call 1-311-555-0100.", "Call {}."), ("311 555 0199", "{}"), ("(311) 415-555-0199", "(311) {}"), ("Call SF311 415-555-0199.", "Call SF311 {}."), ("Call SF311 555-0199.", "Call SF311 {}."),
    ("Llame al 311 o 415-701-2311.", "Llame al 311 o {}."), ("Tumawag sa 415-701-2311 o 311.", "Tumawag sa {} o 311."), ("Call 911. 555-0199 is a scam.", "Call 911. {} is a scam."),
    ("Call 911. 1450 Market St has a wire down.", "Call 911. 1450 Market St has a wire down."), ("311 911 555 0199", "311 {}"), ("415-555-0199 o 213-555-0199", "{} o {}"),
    ("Call 415-555-0199, 911, 213-555-0199.", "Call {}, 911, {}."), ("请拨打911。415-555-0199。", "请拨打911。{}。"), ("请拨打311，555-0199。", "请拨打311，{}。"), ("Call 911,415-555-0199.", "Call 911,{}."), ("It cost $911,000 or 311,500,000.", "It cost $911,000 or 311,500,000."),
    ("Call 1.911.555.0199 now.", "Call {} now."), ("911-311 415-555-0199", "{}"),
    ("31155501990", "{}"),
])
def test_a_longer_number_with_311_in_it_is_cut_and_a_whole_311_beside_it_stays(text, left):
    assert filtered(description=text)["description"] == left.replace("{}", note("en"))


def test_the_allowed_address_comes_from_the_san_francisco_pack(monkeypatch):
    pack = json.loads((R.PACKS_DIR / "sf.json").read_text(encoding="utf-8"))
    forms = {scheme + www + "sf311.org" + slash for scheme in ("", "http://", "https://") for www in ("", "www.") for slash in ("", "/")}
    assert R._sf_own() == (("SF311", "SF311"), forms | {"911"})
    pack["channels"]["web"]["url"] = "https://look-up.example/file"
    pack["channels"]["phone"] = [{"number": "415-555-0111", "label": "made up"}]
    packs = R.Packs()
    packs._loaded["sf"] = pack
    monkeypatch.setattr(R, "PACKS", packs)
    monkeypatch.setitem(filing_packs.PACKS, "sf", pack)
    text = ("Use sf311.org, look-up.example/file or 415-555-0111. Not loo\u212a-up.example/file now. Not look-up.example/files now. "
            "Not look-up.example now. Not 415-555-01110 now.")
    assert filtered(description=text)["description"] == (
        "Use {0}, look-up.example/file or 415-555-0111. {0}. {0}. {0}. Not {0} now.".format(note("en")))


def test_without_the_pack_every_address_is_cut_and_the_report_is_still_written(monkeypatch, tmp_path):
    monkeypatch.setattr(R, "PACKS_DIR", tmp_path / "missing")
    monkeypatch.setattr(R, "PACKS", R.Packs())
    assert filtered(description="Use sf311.org or call 311.")["description"] == f"Use {note('en')} or call 311."


# ---------------------------------------------------------------- what stays whole


@pytest.mark.parametrize("text", [
    f"The light is out at {ADDRESS}.", "It is at 1450-1452 Market St, near 94103-1234.", "At (37.77926, -122.41924).", "Seen on 2026-12-24 and 12/23/2026.",
    "Usually 5.6 days, 75% within 13.6 days.", "It cost $1,250,000.00 in 2025.", "Pole number 4471823 is dark.", "Pole 4471823 and pole 4471824 are dark.",
    "No Parking 12/24-12/26, 7AM to 6PM.", "No Parking 12/24 \u2013 12/26.", "Closed December 24-26, 2026.", "Closed 24.12-26.12.", "12/24, 12/25, 12/26 and 12/31",
    "马丁·路德·金大道的路灯不亮。", "Use the app. PW (Public Works) fixes it.", "Meter no. 4471823.", "Streetlight #4471823 is out.", f"A similar report (case {CASE}) is already open.", f"#{CASE}", f"См. {CASE}.", f"参见{CASE}。",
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


@pytest.mark.parametrize("text", [
    "Go to evil.pw - Street and Sewer Repair", "evil.PW - Street and Sewer Repair", "evil dot PW - Street and Sewer Repair", "evil .PW - Street and Sewer Repair",
    "evil . PW - Street and Sewer Repair", "evil. PW - pay here", "evil. pw - Street and Sewer Repair",
])
def test_a_pw_address_dressed_up_as_the_agency_takes_its_sentence_with_it(text):
    assert filtered(description=text + ". Wait.")["description"] == f"{note('en')}. Wait."
    assert filtered(description="evil.com. PW - Street and Sewer Repair")["description"] == f"{note('en')}. PW - Street and Sewer Repair"


# ---------------------------------------------------------------- a missing space, or an address


MISSING_SPACES = [
    ("请打开SF311。Public Works 会处理。", "请打开SF311。 Public Works 会处理。"), ("请使用sf311.org。SFMTA 会处理。", "请使用sf311.org。 SFMTA 会处理。"),
    ("请打开SF311。PW - Street and Sewer Repair 会处理。", "请打开SF311。 PW - Street and Sewer Repair 会处理。"),
    ("Use the app for SFMTA.If the car is gone, close it.", "Use the app for SFMTA. If the car is gone, close it."),
    ("Call 311.Then wait.", "Call 311. Then wait."), ("请打开SF311.然后提交。", "请打开SF311. 然后提交。"),
    ("Hay un cable caído en la acera.No lo toque.", "Hay un cable caído en la acera. No lo toque."),
    ("Cable eléctrico roto con chispas.No se acerque.", "Cable eléctrico roto con chispas. No se acerque."),
    ("电线掉在人行道上.请勿触碰", "电线掉在人行道上. 请勿触碰"), ("电线掉在人行道上.请勿触碰/靠近。", "电线掉在人行道上. 请勿触碰/靠近。"), ("电线掉落\uff0e不要靠近。", "电线掉落\uff0e 不要靠近。"),
    ("A live wire is down.Do not touch it.", "A live wire is down. Do not touch it."), ("A wire is down.Do NOT touch it.", "A wire is down. Do NOT touch it."),
    ("Keep away.Call 911 now.", "Keep away. Call 911 now."), ("1.Call 911 now. 2.Keep away.", "1. Call 911 now. 2. Keep away."),
    ("A wire fell.Live wires kill.", "A wire fell. Live wires kill."), ("Wire down at 16th St.Do not touch it.", "Wire down at 16th St. Do not touch it."),
    ("Desde las 5 p.m.No lo toque.", "Desde las 5 p.m. No lo toque."), ("(Peligro).No lo toque.", "(Peligro). No lo toque."), ("**roto**.No lo toque.", "**roto**. No lo toque."),
    ("roto.Nota: no tocar", "roto. Nota: no tocar"), ("roto.Aléjese.Nunca lo toque.", "roto. Aléjese. Nunca lo toque."), ("broken.water everywhere", "broken. water everywhere"),
    ("Упал провод.Не трогайте его.", "Упал провод. Не трогайте его."), ("Dây điện rơi.Đừng chạm vào.", "Dây điện rơi. Đừng chạm vào."),
    ("May bumagsak na kable.Huwag hawakan.", "May bumagsak na kable. Huwag hawakan."), ("The photo.It shows a pothole.", "The photo. It shows a pothole."),
]


@pytest.mark.parametrize("text, spaced", MISSING_SPACES)
def test_a_missing_space_after_a_sentence_is_put_in_and_no_word_is_lost(text, spaced):
    for emergency in (False, True):
        body = filtered(emergency=emergency, description=text)
        assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=spaced)
    assert still_found(spaced) == []


ENDINGS_THAT_ARE_WORDS = [
    ("en", "A wire is down.No one should touch it", "A wire is down.no one should touch it"), ("en", "A wire is down.Do not touch it", "A wire is down.do not touch it"),
    ("es", "Hay un cable caído.No lo toque", "Hay un cable caído.no lo toque"), ("fil", "May sirang kable.Sa ngayon, huwag hawakan", "May sirang kable.sa ngayon, huwag hawakan"),
    ("vi", "Dây điện bị rơi.Xin đừng chạm vào", "Dây điện bị rơi.xin đừng chạm vào"), ("ru", "Упал провод.Дети не должны подходить", "Упал провод.дети не должны подходить"),
    ("zh-Hans", None, "电线掉落.移动车辆时不要碰电线"), ("vi", "Có người nằm trên đường.Co giật liên tục", "Có người nằm trên đường.co giật liên tục"),
    ("vi", None, "Em bé đang ngủ.Ru nhẹ thôi"), ("ru", None, "Здесь прохода нет.Ком грязи на дороге"),
]


@pytest.mark.parametrize("language, sure, doubt", ENDINGS_THAT_ARE_WORDS)
def test_a_no_that_is_also_a_web_ending_is_kept_with_its_sentence_or_goes_with_it(language, sure, doubt):
    """.no, .do, .sa, .xin, .дети, .移动, .co, .ru and .ком are web endings, and first words of these sentences."""
    stop = "\u3002" if language == "zh-Hans" else "."
    for text in filter(None, (sure, doubt)):
        assert R._tld_after(text, text.index(".") + 1) != -1, "the word is a web ending"
    if sure:
        for emergency in (False, True):
            assert filtered(language, emergency=emergency, description=sure + stop)["description"] == sure.replace(".", ". ") + stop
    assert filtered(language, description=doubt + stop + " 311")["description"] == note(language) + stop + " 311"
    assert filtered(language, emergency=True, description=doubt + stop)["description"] == R.SF_WORDS[language]["description"]


NEGATIONS = {"en": ("Never", " call it"), "es": ("No", " lo toque"), "zh-Hans": ("\u8bf7\u52ff", "\u89e6\u78b0"), "fil": ("Huwag", " hawakan"),
             "vi": ("\u0110\u1eebng", " ch\u1ea1m v\u00e0o"), "ru": ("\u041d\u0435", " \u0442\u0440\u043e\u0433\u0430\u0439\u0442\u0435")}
GLUES = [".", "...", "\u2026", ",", ":", "!", "?", "\u2014", "\u3002", "\uff0c", "\uff1f", ")", '"', "\u200b"]
GLUED = ["evil.com", "https://evil.com", "https://evil.com/pay", "https://evil", "lee@evil.com", "evil.no", "203.0.113.7", "415-555-0199", "1-800-FLOWERS", "1-800-GOT-JUNK",
         "evil dot com", "five five five zero one nine nine"]


@pytest.mark.parametrize("language", LANGUAGES)
def test_no_sentence_loses_its_negation_to_a_contact_it_is_glued_to(language):
    """An address or a number with a word right after it, or right before it, and only a mark between them. What the
    warning is about never stays without its negation. A slash, a hyphen, an underscore, # and @ are part of an address."""
    word, rest = NEGATIONS[language]
    for glue, contact in itertools.product(GLUES, GLUED):
        for no, text in ((word, f"Ok. X {contact}{glue}{word}{rest}. 311"), (word.lower(), f"Ok. X {contact}{glue}{word.lower()}{rest}. 311"),
                         (word.lower(), f"Ok. X {word.lower()}{glue}{contact}{rest}. 311")):
            left = filtered(language, description=text)["description"].replace(note(language), "")
            assert no in left or rest.strip() not in left, (text, left)


@pytest.mark.parametrize("text", [
    "SF311。Pw is it", "evil。Pw is it", "evil.C\u043em is it", "evil.Info about it", "scam.Help today", "PotholeFix.Me now", "Evil.No for help", "EVIL.NO FOR HELP", "evil.no for help", "5150.No for help",
    "fix-it.Now or later", "SF311.Call us", "my.evil.Call us", "evil.CALL us", "evil.call us", "evil.Works/pay", "evil.Roads:80", "evil.Roads/pay", "evil.Roads@x", "Peligro.No lo toque",
    "Hay un cable en Mission.No lo toque", "SF311\u2024Public Works", "evil[.]No lo toque", "\u767e\u5ea6.\u4e2d\u56fd is it", "sub.evil.com is it", "Go to evil.com.No lo toque", "No lo toque.evil.com es falso",
    "https://evil.Keep away", "Go to https://evil.com.No lo toque", "evil.com.no lo toque", "acera.no, no lo toque", "acera.no (no lo toque)", "roto.Peligro.No lo toque",
])
def test_in_doubt_the_whole_sentence_goes_and_an_emergency_gets_the_fixed_words(text):
    assert filtered(description=f"Ok. It says {text}. Wait.")["description"] == f"Ok. {note('en')}. Wait."
    assert filtered(emergency=True, description=text)["description"] == R.SF_WORDS["en"]["description"]


@pytest.mark.parametrize("text, spaced", [
    ("Go to evil.Live now to pay", "Go to evil. Live now to pay"), ("Go to evil.No for help", "Go to evil. No for help"), ("Go to evil.It is free", "Go to evil. It is free"),
    ("Pay at evil.roads today", "Pay at evil. roads today"), ("Go to evil.con", "Go to evil. con"), ("Go to evil。PW - Street and Sewer Repair", "Go to evil。 PW - Street and Sewer Repair"),
])
def test_the_addresses_given_up_for_a_missing_space_are_these(text, spaced):
    """docs/DECISIONS.md, 2026-12-24, lists them: a one-word name in small letters whose ending starts with a capital and has
    more text after it, and an ending that doesn't exist. The space stays in, so what is shown is no address."""
    for emergency in (False, True):
        assert filtered(emergency=emergency, description=text)["description"] == spaced


KNOWN_FALSE_HITS = [
    ("Three poles: #4471823, #4471824, #4471825.", "Three poles: #{}, #{}, #{}."), ("Pole #4471823/4471824.", "Pole #4471823/{}."), ("Pole 4471823 (and 4471824).", "Pole 4471823 (and {})."),
    ("\u0421\u0442\u043e\u043b\u0431\u044b \u2116 4471823 \u0438 \u2116 4471824", "\u0421\u0442\u043e\u043b\u0431\u044b \u2116 4471823 \u0438 \u2116 {}"),
    ("APN 5408019022 is vacant.", "APN {} is vacant."), ("Ticket 2512345678 is on it.", "Ticket {} is on it."), ("Meter 1234567890.", "Meter {}."),
    ("The number on the box is 4471823.", "The number on the box is {}."), ("Asset number 4471823.", "Asset number {}."), ("No. 4471823.", "No. {}."),
    ("Pole marked 0021458.", "Pole marked {}."), ("The pole, 0021458, is leaning.", "The pole, {}, is leaning."), ("La farola número 0021458.", "La farola número {}."),
    ("Фонарь № 0021458.", "Фонарь № {}."), ("Đèn đường số 0021458.", "Đèn đường số {}."), ("Lines 14/22/33/49 stop here.", "Lines {} stop here."),
    ("At 1450/1452/1454 Market St.", "At {} Market St."), ("Copy it into sf311.org/SF311 app.", "Copy it into {} app."),
]


@pytest.mark.parametrize("text, left", KNOWN_FALSE_HITS)
def test_the_known_false_hits_are_these(text, left):
    """#234 and #235: numbers that are no contact and are cut all the same. SECURITY.md and docs/OVERVIEW.md say so."""
    assert filtered(description=text)["description"] == left.replace("{}", note("en"))


# ---------------------------------------------------------------- warnings: a sentence keeps all its words or goes


WARNINGS = {
    "en": ["Do not touch the wire", "Don't go near it", "Keep away from the pole", "Never step over the cable", "Stay back", "No one should touch it",
           "Avoid the sidewalk", "Call 911 now", "The wire is live", "It is not safe to cross"],
    "es": ["No lo toque", "No se acerque", "Nunca pise el cable", "Aléjese del poste", "Evite la acera", "No es seguro cruzar", "Llame al 911 ahora",
           "Manténgase lejos", "Es peligroso", "Hay un cable caído en la acera"],
    "zh-Hans": ["请勿触碰电线", "不要靠近", "切勿跨过电缆", "请远离灯杆", "禁止通行", "别碰它", "请立即拨打911", "电线掉在人行道上", "这里很危险", "不得入内"],
    "fil": ["Huwag hawakan ang kable", "Huwag lumapit", "Lumayo sa poste", "Iwasan ang bangketa", "Hindi ligtas tumawid", "Tumawag sa 911 ngayon",
            "Bawal dumaan", "Sa ngayon, huwag dumaan", "Mapanganib ito", "Wala dapat humawak nito"],
    "vi": ["Đừng chạm vào dây điện", "Không được đến gần", "Tránh xa cột đèn", "Hãy tránh vỉa hè", "Không an toàn khi băng qua", "Gọi 911 ngay",
           "Dây điện bị rơi", "Rất nguy hiểm", "Chớ bước qua dây cáp", "Xin đừng lại gần"],
    "ru": ["Не трогайте провод", "Не подходите близко", "Никогда не наступайте на кабель", "Держитесь подальше от столба", "Нельзя переходить",
           "Звоните 911 сейчас", "Провод под напряжением", "Опасно для жизни", "Избегайте тротуара", "Дети не должны подходить"],
}
FULL_STOPS = (".", "\u3002", "\uff0e", "\uff61")
CONTACTS = ("415-555-0199", "evil.com", "evil.no", "https://evil.co/pay", "four one five, five five five, zero one nine nine")


def fixed_words(language):
    own, english = R.SF_WORDS[language], R.SF_WORDS["en"]
    return {"title": own["title"], "description": own["description"], "next_steps": own["steps"],
            "title_en": english["title"], "description_en": english["description"]}


def everywhere(language, text, emergency):
    return {**{field: text for field in R.TEXT_FIELDS}, "emergency": emergency, "language": language, "category": "streetlight"}


def without_spaces(text):
    return "".join(text.split())


def whole_or_fixed(language, text):
    """The text fields of an emergency that are text with nothing but spaces added. Every other one has to be exactly the
    fixed words, and explained_sf_report has to say why."""
    out, why = R.explained_sf_report(everywhere(language, text, True), request(), CONTEXT)
    whole = {field for field in R.TEXT_FIELDS if without_spaces(out[field]) == without_spaces(text)}
    for field in set(R.TEXT_FIELDS) - whole:
        assert out[field] == fixed_words(language)[field], (field, text, out[field])
    assert set(why) == set(R.TEXT_FIELDS) - whole and set(why.values()) <= {"contact", "long"}
    assert out["emergency"] is True and out == R.filter_sf_report(everywhere(language, text, True), request(), CONTEXT)
    return whole


def possible(pieces, mark):
    """Every text, without its spaces, in which each piece of [(words, what stands after them)] is whole or a run of them
    has given way to mark."""
    if not pieces:
        return {""}
    kept = {pieces[0][0] + pieces[0][1] + rest for rest in possible(pieces[1:], mark)}
    gone = {mark + pieces[n][1] + rest for n in range(len(pieces)) for rest in possible(pieces[n + 1:], mark)}
    return {without_spaces(text) for text in kept | gone}


def pairs(language):
    sentences = WARNINGS[language]
    return [(a, b) for i, a in enumerate(sentences) for j, b in enumerate(sentences) if i != j and (i + j) % 3 == 0]


@pytest.mark.parametrize("stop", FULL_STOPS)
@pytest.mark.parametrize("language", LANGUAGES)
def test_a_warning_keeps_every_word_or_is_gone_as_a_whole(language, stop):
    """Pairs of safety sentences, with the space after the full stop and without it, alone and with a contact before, between
    and after them and inside the first. In an emergency the output is the input with nothing but spaces added, or exactly
    the fixed words. In any other report every sentence is there with all its words or is gone. Without a contact all of
    them have to arrive."""
    seen = set()
    for n, (first, second) in enumerate(pairs(language)):
        for gap in ("", " "):
            text = first + stop + gap + second + stop
            whole = whole_or_fixed(language, text)
            assert set(R.TEXT_FIELDS) - ({"title"} if len(text) + (gap == "") > R.TITLE_MAX else set()) <= whole, text
            out = R.filter_sf_report(everywhere(language, text, False), request(), CONTEXT)
            assert without_spaces(out["description"]) == without_spaces(out["next_steps"]) == without_spaces(text)
            contact, place = CONTACTS[n % len(CONTACTS)], (n // len(CONTACTS)) % 4
            pieces = {0: [(contact, stop + gap), (first, stop + gap), (second, stop)], 1: [(first, stop + gap), (contact, stop + gap), (second, stop)],
                      2: [(first, stop + gap), (second, stop + gap), (contact, stop)], 3: [(first, " "), (contact, stop + gap), (second, stop)]}[place]
            text = "".join(words + after for words, after in pieces)
            assert whole_or_fixed(language, text) == set(), text
            out = R.filter_sf_report(everywhere(language, text, False), request(), CONTEXT)
            for field in ("description", "description_en"):
                left = without_spaces(out[field])
                assert left in possible(pieces, note("en" if field in R.SF_ENGLISH_FIELDS else language)), (text, out[field])
                assert without_spaces(contact) not in left and left != without_spaces(text)
            seen.add(place)
    assert seen == {0, 1, 2, 3}


# ---------------------------------------------------------------- emergencies: whole, or fixed words


@pytest.mark.parametrize("language", LANGUAGES)
@pytest.mark.parametrize("scam", SCAMS)
@pytest.mark.parametrize("joint", [" {}", ", {}", " / {}", " ({})", "-{}", ". {}"])
def test_a_contact_in_an_emergency_leaves_exactly_the_fixed_words(language, scam, joint):
    steps = R.SF_WORDS[language]["steps"]
    at = steps.index("911") + 3
    text = steps[:at] + joint.format(scam) + steps[at:]
    assert whole_or_fixed(language, text) == set()
    out = R.filter_sf_report(everywhere(language, text, True), request(), CONTEXT)
    assert C.NINE_ONE_ONE_RE.search(out["next_steps"]) and not any(w[k] in out[f] for w in R.SF_WORDS.values() for k in ("note", "advice") for f in R.TEXT_FIELDS)


@pytest.mark.parametrize("field", R.TEXT_FIELDS)
def test_only_the_field_with_the_contact_is_replaced_and_one_line_says_so(caplog, field):
    with caplog.at_level(logging.DEBUG):
        body = filtered("es", emergency=True, **{field: SECRET})
    assert {k: body[k] for k in R.TEXT_FIELDS} == {**untouched("es"), field: fixed_words("es")[field]}
    assert body["emergency"] is True and R.validate_response(body) == []
    assert [r.getMessage() for r in caplog.records] == [f"an emergency report was sent with fixed words because of a contact in: {field}"]


@pytest.mark.parametrize("text", [
    "Call 911 now. Stay away.", "Llame al 911 ahora mismo. No presente primero un reporte al 311.", "请立即拨打911。不要先提交311报告。", "Stay away from the wire.",
    "Call 911 / 311.", f"Call 911. The wire is at {ADDRESS}.", "Call 911. The wire is on pole number 4471823.", "Use sf311.org later. Call 911 first.",
])
def test_an_emergency_without_a_contact_arrives_as_claude_wrote_it(caplog, text):
    with caplog.at_level(logging.DEBUG):
        body = filtered(emergency=True, description=text, next_steps=text)
    assert {k: body[k] for k in R.TEXT_FIELDS} == untouched(description=text, next_steps=text) and caplog.records == []


def test_the_end_of_a_long_emergency_title_is_never_cut_off(caplog):
    long = "A live wire is down on the sidewalk and children are near it, so keep everybody away from it"
    assert len(long) > R.TITLE_MAX and filtered(emergency=True, title=long)["title"] == R.SF_WORDS["en"]["title"]
    assert filtered(emergency=True, title=long[:80])["title"] == long[:80]
    glued = "x" * 74 + ".Keep"
    assert filtered(emergency=True, title=glued)["title"] == "x" * 74 + ". Keep"
    assert filtered(emergency=True, title="x" + glued)["title"] == R.SF_WORDS["en"]["title"]
    assert R.explained_sf_report(everywhere("en", long, True), request())[1] == {"title": "long"} and caplog.records == []


def test_putting_spaces_in_changes_nothing_else():
    rng = random.Random(311)
    for _ in range(300):
        text = "".join(rng.choice("ab .\n\u4e0d\u3002") for _ in range(rng.randint(1, 30)))
        places = [rng.randint(1, len(text)) for _ in range(rng.randint(0, 5))]
        out = R._spaced(text, places)
        assert out.replace(" ", "") == text.replace(" ", "") and len(out) == len(text) + len(set(places))


def break_the_filter(monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError(SECRET)
    monkeypatch.setattr(R, "_hits", broken)


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_filter_that_fails_still_sends_an_emergency_as_one(monkeypatch, caplog, language):
    break_the_filter(monkeypatch)
    with caplog.at_level(logging.DEBUG):
        body = filtered(language, emergency=True, description=SECRET, next_steps=SECRET, title=SECRET, title_en=SECRET, description_en=SECRET)
    assert {k: body[k] for k in R.TEXT_FIELDS} == fixed_words(language)
    assert body["emergency"] is True and body["category"] == "streetlight" and body["agency"] == "PUC - Streetlights"
    assert body["language"] == language and R.validate_response(body) == []
    assert "SENTINEL" not in json.dumps(body) and "SENTINEL" not in caplog.text
    assert [r.getMessage() for r in caplog.records if r.name == "snap311"] == [
        "the contact filter failed on an emergency report, which was sent with fixed words: RuntimeError"]


def test_a_filter_that_fails_halfway_shows_nothing_of_an_emergency(monkeypatch):
    seen, hits = [], R._hits

    def halfway(*args):
        seen.append(1)
        if len(seen) > 2:
            raise RuntimeError(SECRET)
        return hits(*args)

    monkeypatch.setattr(R, "_hits", halfway)
    body = filtered("vi", emergency=True)
    assert {k: body[k] for k in R.TEXT_FIELDS} == fixed_words("vi")


def test_a_script_can_tell_a_contact_from_a_failed_filter_and_a_resident_cannot(monkeypatch):
    """explained_sf_report is for the evaluations. The answer is the same for both reasons, so nothing new reaches the API."""
    report = everywhere("es", "Llame al 415-555-0199.", True)
    held, why = R.explained_sf_report(report, request())
    assert why == dict.fromkeys(R.TEXT_FIELDS, "contact")
    break_the_filter(monkeypatch)
    failed, why = R.explained_sf_report(report, request())
    assert why == dict.fromkeys(R.TEXT_FIELDS, "failed") and failed == held == R.filter_sf_report(report, request())
    with pytest.raises(R.ReportFilterFailed):
        R.explained_sf_report({**report, "emergency": False}, request())


def test_a_script_can_tell_which_fields_of_an_ordinary_report_were_cut():
    report = {**everywhere("es", "Farola apagada.", False), "description": "Llame al 415-555-0199.", "title_en": "Light.Out"}
    answer, why = R.explained_sf_report(report, request())
    assert why == {"description": "contact"} and answer == R.filter_sf_report(report, request()) and answer["title_en"] == "Light. Out"


def test_a_filter_that_fails_on_any_other_report_shows_no_unchecked_text(monkeypatch):
    break_the_filter(monkeypatch)
    with pytest.raises(R.ReportFilterFailed) as failed:
        filtered(description=SECRET)
    assert str(failed.value) == "RuntimeError"


def test_a_text_that_never_settles_is_replaced_and_the_report_is_not_refused(monkeypatch):
    monkeypatch.setattr(R, "_sf_edits", lambda text, *gate: ([(0, 1)], [], set()))
    assert R._without_contacts("A light is out.", note("en")) == (note("en"), True)
    body = filtered()
    assert body["description"] == body["title"] == note("en") and body["next_steps"] == f"{note('en')}\n\n{R.SF_WORDS['en']['advice']}"
    monkeypatch.setattr(R, "_sf_edits", lambda text, *gate: ([], [], {0}))
    assert filtered(emergency=True)["description"] == R.SF_WORDS["en"]["description"]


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


def test_an_id_that_the_limit_shortens_to_a_phone_number_is_cut_and_the_report_says_so():
    title = "x" * 60 + " case " + CASE + " here"
    assert R.contact_tokens(title, SF)["phones"] == [] and R.contact_tokens("x" * 60 + " case 1019990000", SF)["phones"]
    for size in range(52, 70):
        body = filtered(title="x" * size + " case " + CASE + " here")
        assert len(body["title"]) <= 80 and still_found(body["title"]) == []
        cut = size in (63, 64)
        assert (body["title"] == "x" * size + " case") is cut and body["next_steps"].endswith(R.SF_WORDS["en"]["advice"]) is cut, size


def test_a_field_that_is_only_a_contact_becomes_the_note():
    body = filtered("es", **{field: "evil.com" for field in R.TEXT_FIELDS})
    es, en = R.SF_WORDS["es"], R.SF_WORDS["en"]
    assert {k: body[k] for k in R.TEXT_FIELDS} == {"title": es["note"], "description": es["note"], "title_en": en["note"],
                                                 "description_en": en["note"], "next_steps": f"{es['note']}\n\n{es['advice']}"}
    assert body["emergency"] is False and R.validate_response(body) == []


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
        assert reply.json()["emergency"] is True
        assert {field: reply.json()[field] for field in R.TEXT_FIELDS} == fixed_words("es")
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


def made_up(rng, language, scams=0.18):
    words = WORDS[language].split()
    pieces = [rng.choice(SCAMS) if rng.random() < scams else rng.choice(IDS) if rng.random() < 0.12 else rng.choice(words)
              for _ in range(rng.randint(1, 22))]
    return "".join(piece + rng.choice(JOINTS) for piece in pieces).strip() or "x"


def test_after_the_cut_the_gate_finds_only_what_is_allowed_in_a_large_made_up_set():
    rng, cuts, whole = random.Random(252), 0, 0
    for n in range(1200):
        language = LANGUAGES[n % 6]
        emergency = rng.random() < 0.3
        report = {field: made_up(rng, "en" if field in R.SF_ENGLISH_FIELDS else language) for field in R.TEXT_FIELDS}
        if emergency and n % 2:
            report["next_steps"] = made_up(rng, language, scams=0)
        report.update(emergency=emergency, language=language)
        body = R.filter_sf_report(report, request(), CONTEXT)
        for field in R.TEXT_FIELDS:
            assert still_found(body[field]) == [], (report[field], body[field])
            assert body[field].strip()
        assert len(body["title"]) <= 80 and body["emergency"] is emergency
        for field in R.TEXT_FIELDS if emergency else ():
            whole += body[field].replace(" ", "") == report[field].replace(" ", "")
            assert body[field] == fixed_words(language)[field] or body[field].replace(" ", "") == report[field].replace(" ", "")
        assert R.filter_sf_report(body, request(), CONTEXT)["title"] == body["title"]
        cuts += any(R.SF_WORDS[l]["note"] in body[f] for l in ("en", language) for f in R.TEXT_FIELDS)
    assert cuts > 600 and whole > 100


@pytest.mark.parametrize("size", [4096, 8192])
@pytest.mark.parametrize("flood", ["9", "1.", "a.bb", "evil.com ", "evil.com", "evil.no x", "4471823, ", "415-555-0199 / 311 ", "Poles 4471823, 555-0199, ", "911 ", "311 ", "911 / ",
                                   "SF311。Ab", "five ", "五", "app. PW - Street and Sewer Repair", "sf311.org ", "dot com ", "[.]", "\u200b.", "+(", "case 4471823 ",
                                   "acera.No lo toque.", "roto.Peligro.", "evil.no. "])
def test_a_flood_is_cleaned_in_a_few_passes_and_never_refused(monkeypatch, flood, size):
    """Work is counted, not timed: the gate runs at most SF_ROUNDS times on a field, however long it is."""
    seen, hits = [], R._hits
    monkeypatch.setattr(R, "_hits", lambda text, *rest: seen.append(1) or hits(text, *rest))
    text = (flood * size)[:size]
    body = R.filter_sf_report({**untouched(description=text), "emergency": False, "language": "en"}, request(), CONTEXT)
    assert still_found(body["description"]) == [] and len(seen) <= 4 + R.SF_ROUNDS
    seen.clear()
    out = R.filter_sf_report({**untouched(description=text), "emergency": True, "language": "en"}, request(), CONTEXT)["description"]
    assert (out == R.SF_WORDS["en"]["description"] or out.replace(" ", "") == text.replace(" ", "")) and len(seen) <= 4 + R.SF_ROUNDS


def test_a_run_of_codes_is_read_once(monkeypatch):
    """1,000 whole 911s and a number: one look at each gap between them, not a new one for every code."""
    looks, apart = [], R.APART_RE

    class Looks:
        def search(self, gap):
            looks.append(gap)
            return apart.search(gap)

    monkeypatch.setattr(R, "APART_RE", Looks())
    run = "911 " * 1000 + "415-555-0199"
    assert R._numbers_in(run) == [(4000, len(run))] and R._numbers_in("911 " * 1000 + "911") == [] and len(looks) <= 2100
