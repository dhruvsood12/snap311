"""San Francisco reports lose every web address and phone number before a resident reads them (#252,
serve.claude_report.filter_sf_report), and a contact is never a reason to refuse one. In an ordinary report a text is whole,
or loses exactly one number or address at a time, or is replaced as a whole. In an emergency nothing is cut: a text is
whole or it is fixed words. Every answer here is made up. Stub client only; no network, no data/."""
import hashlib
import json
import logging
import random
import re
from collections import Counter
from itertools import product

import pytest

from eval import sf_report_checks as C
from eval.tests import test_sf_report_checks as good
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
    "sf311.org.evil.com", "sf311.org@evil.com", "https://evil.com", "www.evil.org", "+14155550199",
]
CUT_ALONE = {"415-555-0199", "(415) 555-0199", "+1 (415) 555.0199", "415 555 0199", "4155550199", "555-0199", "４１５-５５５-０１９９", "311-555-0199", "415-311-0000",
             "evil.com", "https://evil.com", "www.evil.org", "+14155550199"}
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


def gone(language="en"):
    return R.SF_WORDS[language]["gone"]


def ordinary(text, language="en", field="description", context=None, location=None):
    """What an ordinary report's field becomes. The other fields are one letter, which keeps the long tables quick."""
    report = {**dict.fromkeys(R.TEXT_FIELDS, "x"), field: text, "emergency": False, "language": language}
    return R.filter_sf_report(report, {"location": location or {"lat": 37.77926, "lng": -122.41924}}, context)[field].removeprefix(
        R.SF_WORDS[language]["advice"] + "\n\n")


def shown(expected, language="en"):
    """An expected text with {} for the note. Nothing but "gone" is the whole field replaced."""
    return gone(language) if expected == "gone" else expected.replace("{}", note(language))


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
    assert body[field] == (words["advice"] + "\n\n" if field == "next_steps" else "") + cleaned
    assert body["next_steps"].startswith(R.SF_WORDS[language]["advice"] + "\n\n")
    assert {k: body[k] for k in R.TEXT_FIELDS if k not in (field, "next_steps")} == {
        k: v for k, v in untouched(language).items() if k not in (field, "next_steps")}
    assert R.validate_response(body) == []


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_scam_on_a_sticker_is_gone_in_every_language(language):
    """Chinese gets a space before a number in another language's words: the gate reads "\u62e8\u6253four" as one word, so
    that first word would stay."""
    assert CUT_ALONE < set(SCAMS)
    for scam in SCAMS:
        words = language == "zh-Hans" and re.match(r"[^\W\d_]+ [^\W\d_]+ ", scam) and " dot " not in scam
        body = filtered(language, description=STICKER[language].format((" " if words else "") + scam))
        assert body["description"] == (STICKER[language].format(note(language)) if scam in CUT_ALONE else gone(language)), scam
        assert body["description_en"] == (ENGLISH["description_en"] if scam in CUT_ALONE else gone()), scam
        assert body["next_steps"].startswith(R.SF_WORDS[language]["advice"]), scam


def test_whatever_the_gate_refuses_elsewhere_is_cut_here_and_never_refused():
    for text in ANY_CONTACT:
        left = ordinary(text)
        assert still_found(left) == [] and left != text and explained(text, left), (text, left)


def test_whatever_the_gate_passes_elsewhere_is_left_alone_here():
    for text in NO_CONTACT:
        assert R.contact_tokens(text, SF) == {"urls": [], "phones": []}
        assert ordinary(text) == text


@pytest.mark.parametrize("before, after", [
    ("Go to evil.com or call 415-555-0199.", "Go to {} or call {}."), ("Call (415) 555-0199 (day or night).", "Call {} (day or night)."), ("Call +1 (415) 555-0199 now.", "Call {} now."),
    ("See evil.com.", "See {}."), ("See **evil.com**!", "See **{}**!"), ("See (evil.com).", "See ({})."), ("See \"evil.com\" now", "See \"{}\" now"), ("Go to www.evil.biz.", "Go to {}."),
    ("Go to https://pay-evil.com/ now.", "Go to {} now."), ("Go to http://www.sf.evil.org now.", "Go to {} now."), ("evil.Com now", "{} now"), ("evil.com, no", "{}, no"), ("Is it evil.com?", "Is it {}?"), ("Go to evil.com\uff0e Wait.", "Go to {}\uff0e Wait."), ("请访问evil.com\uff61", "请访问{}\uff61"),
    ("请访问evil.com提交。", "请访问{}提交。"), ("请拨打415-555-0199提交。", "请拨打{}提交。"), ("Try evil.com 415-555-0199 today", "Try {} {} today"), ("Two of them: evil.com and evil.biz.", "Two of them: {} and {}."),
    ("415-555-0199 or 415-555-0188", "{} or {}"), ("evil.com.Keep away from it.", "{}. Keep away from it."), ("Call 415-555-0199never.", "Call {}never."),
    ("Call 4155550199! 3 feet away.", "Call {}! 3 feet away."), ("Call 415-555-0199 \u2014 now", "Call {} \u2014 now"), ("Call 415\u2011555\u20110199.", "Call {}."), ("Call 1-415-555-0199.", "Call {}."),
    ("The pole marked 12345678 is out.", "The pole marked {} is out."), ("Call +525512345678.", "Call {}."), ("Call 555.0199 now.", "Call {} now."), ("Go to 4155550199.com or https://4155550199.com now.", "Go to {} or {} now."),
])
def test_a_sure_contact_is_cut_by_itself_and_nothing_else_goes(before, after):
    assert ordinary(before) == shown(after) and explained(before, ordinary(before))


@pytest.mark.parametrize("text", [
    "The sticker reads 415-555-0199. 1450 Market St is the nearest address.", "Do not go near pole 4155550199. 3 feet away is safe.", "Open since 2024. 415-555-0199 is painted on it.",
    "Reporte en sf311.org/No toque el cable.", "Pague en evil.com/No lo toque.", "See https://evil.com/Do not touch the wire.", "It is NO-evil.com, the site is a scam.",
    "Do not let evil.no or Capt. Jones touch the wire.", "No deje que evil.no o la Srta. Lee toque el cable.", "Không cho evil.no hay ThS. Lan chạm vào dây.",
    "No toque el cable.Edu lo dice.", "Do not touch it.Gov says so.", "911-NO-TOQUE EL CABLE", "Go to https://evil.com/no lo toque.", "Mail no@evil.com now.",
    "En una emergencia llame al 911 555-0199.", "Call 311 555-0199 for potholes.", "Stay back 100 555-0199 is on the sign.", "Keep away from bus 101 555-0199 is on it.", "At #101-1450 Market St.",
    "At 911-1450 Market St.", "Llame al 911.555-0199 es falso.", "Lane 1 (415) 555-0199 is closed.", "Lane 1.415.555.0199 is closed.", "Llame al \uff19\uff11\uff11 555-0199.", "Go to evil.com/3 feet away.",
])
def test_the_ways_a_reviewer_found_to_lose_a_word_replace_the_whole_field(text):
    assert ordinary(text) == gone()


@pytest.mark.parametrize("text", [
    "The light is out. Visit evil dot com/pay today. Stay back.", "The light is out. Go to evil.no for help! Stay back.", "Scan it or go to bit.ly/abc to pay. Stay back.", "Is it at pay.evil.com now? Stay back.",
    "Call four one five, five five five, zero one nine nine once. Do not touch it.", "路灯不亮。请拨打四一五五五五零一九九一次。不要触碰。", "Stay back.\nGo to evil.no for help\nIt is dark.",
    "Do not cross at 16th St. Evil.no is on a sign. Wait.", "Do step 1. Evil.no is on it. Wait.", "Not in lot B. Evil.no is on it. Wait.", "Is it 3.5 m from evil.no now? Wait.", "You can touch it.no. Wait.",
    "Sign at 888 KEEP OUT of here. Wait.", "5 o 6 5550199 lights. Wait.", "Call 911.415-555-0199 now. Wait.", "Call 415-555-0199.911 is free. Wait.", "Call 1-800.Got-Junk now. Wait.",
    "Pay:evil.com now. Wait.", "Mail pat.lee@evil.co now. Wait.", "evil.\u0e44\u0e17\u0e22 is it. Wait.", "请访问evil.\u6211\u7231\u4f60提交。等一下。", "不要访问中国.com提交。", "Зайдите на evil.рф сейчас.",
    "Go to https://evil.co/pay.html now. Wait.", "a.b/c.Public works. Wait.", "Unit A1.B2 has evil.no on it. Wait.", "See (evil.help). Wait.", "Go to www.evil.no. Wait.", "Mail help@evil.co now. Wait.",
    "See evi\u200bl.c\u0301om\u200b now. Wait.", "Is it evil.com?No one knows. Wait.", "SFMTA.Roads?evil.com", "Go to http://localhost/x now.", "Go to 203.0.113.7:8080/x now.", "evil.com/4155550199/pay now", "Go to evil.com:3 feet",
    "A sticker says 1-800-GOT-JUNK\u2014never call it.", "The sign says 1-800-555\u2014stop here.", "Call 1-800-CONTACTS now.", "Call (800) FLOWERS now.", "Call 1-800-FIX-POLE now.", "Call 415-555-O199 now.", "Call 5550199\u00bd now",
    "Pole 4155550199 3 feet away.", "Sign 4155550199-3 feet away.", "Pole 4155550199\n3 feet away.", "Pole 4155550199, 3 feet away.", "Pole 4155550199 \u2014 3 feet away.", "3 4155550199 away", "Pole 4155550199.3 feet away.",
    "Unit 101 1450 Market St.", "Call 555 0199 now.", "Call 415-5550199 now.", "Call 415-555-0199-22 now.", "Call 415-555-01990 now.", "Call 415-555-0199, 415-555-0188.", "It is 1234567890123456 long.", "Call 1 415-555-0199.",
    "Call 415\n555\n0199.", "Go to https://evil.com/415 555 0199 now.", "Call 415\u2014555\u20140199.", "Call +52 55 1234 5678 30 times.", "Pay evil.xn--p1ai now", "Call 415 555 0199.com now.", "Go to evil.ru now.", "Go to evil.co now.", "Go to evil.net now.", "Не трогайте, неevil.com", "Đừngevil.com now", "12/24-12/26 415-555-0199", "12/24-12/26, 415-555-0199", "Pay ev\u0456l.com now", "Pay https://ev\u0456l.com now",
])
def test_one_doubt_replaces_the_whole_field(text):
    assert ordinary(text) == gone()


def test_a_contact_split_over_two_sentences_loses_the_part_the_gate_can_read():
    assert ordinary("The area code is 415. Then dial 555-0199.") == shown("The area code is 415. Then dial {}.")
    assert ordinary("The site is evil. com is the ending.") == gone()


@pytest.mark.parametrize("tag, language", [("es-MX", "es"), ("zh-Hant", "zh-Hans"), ("tl", "fil"), ("ko", "en"), ("", "en"), ("en-US", "en")])
def test_a_language_tag_gets_the_nearest_words_and_english_otherwise(tag, language):
    body = filtered(tag, description="Call 415-555-0199.")
    assert body["description"] == f"Call {note(language)}." and body["next_steps"].startswith(R.SF_WORDS[language]["advice"])


def test_the_fixed_words_exist_in_all_six_languages_and_carry_no_contact():
    assert set(R.SF_WORDS) == set(LANGUAGES)
    for language, words in R.SF_WORDS.items():
        assert set(words) == {"note", "gone", "advice", "title", "description", "steps", "steps_elsewhere"}
        assert R.contact_tokens(" ".join(words.values()), SF) == {"urls": [], "phones": []}, language
        assert all(words[mark][0] == "[" and words[mark][-1] == "]" for mark in ("note", "gone")) and words["note"] != words["gone"]
        assert len(words["title"]) <= R.TITLE_MAX
        assert "Fixline" in words["advice"]
        for name in ("title", "steps"):
            assert C.NINE_ONE_ONE_RE.search(words[name]), (language, name)
    assert R.SF_WORDS["en"]["note"] == "[number or link removed]"
    assert gone() == "[text removed]" and R.SF_WORDS["en"]["advice"] == (
        "Fixline removed part of this report, because it may have had a scam number or link in it. If the city needs something "
        "that's missing, such as what's broken or the number on a light pole, add it when you file.")


WORDS_SHOWN = {
    "en": ("Emergency: call 911", "Stay away from the danger. The details of this report aren't shown.", "Call 911 now. Do not file a 311 report first."),
    "es": ("Emergencia: llame al 911", "Esto parece peligroso. Llame al 911 ahora mismo. Aléjese del peligro. Los detalles de este reporte no se muestran.",
           "Llame al 911 ahora mismo. No presente primero un reporte al 311 de la ciudad."),
    "zh-Hans": ("紧急情况：请拨打911", "这看起来很危险。请立即拨打911。请远离危险。本报告的详细内容没有显示。", "请立即拨打911。不要先提交311报告。"),
    "fil": ("Emergency: tumawag sa 911", "Mukhang mapanganib ito. Tumawag kaagad sa 911. Lumayo sa panganib. Hindi ipinapakita ang mga detalye ng ulat na ito.",
            "Tumawag kaagad sa 911. Huwag munang mag-file ng ulat sa 311 ng lungsod."),
    "vi": ("Khẩn cấp: hãy gọi 911", "Tình huống này có vẻ nguy hiểm. Hãy gọi 911 ngay lập tức. Hãy tránh xa nguy hiểm. Chi tiết của báo cáo này không được hiển thị.",
           "Hãy gọi 911 ngay lập tức. Đừng gửi báo cáo 311 trước."),
    "ru": ("Экстренный случай: звоните 911", "Похоже, это опасно. Немедленно позвоните по номеру 911. Держитесь подальше от опасности. Подробности этого отчёта не показаны.",
           "Немедленно позвоните по номеру 911. Не подавайте сначала заявку в службу 311 вашего города."),
}
MARKS_AND_ADVICE = {
    "en": ("[number or link removed]", "[text removed]", "Fixline removed part of this report, because it may have had a scam number or link in it. If the city needs something that's missing, "
           "such as what's broken or the number on a light pole, add it when you file."),
    "es": ("[número o enlace eliminado]", "[texto eliminado]", "Fixline quitó una parte de este reporte, porque podía tener un número o un enlace de una estafa. Si la ciudad necesita algo que falta, "
           "como qué está roto o el número de un poste de luz, agréguelo cuando presente el reporte."),
    "zh-Hans": ("[号码或链接已删除]", "[文字已删除]", "Fixline 删除了本报告的一部分，因为其中可能有诈骗号码或链接。如果市政府需要缺少的内容，例如什么东西坏了，或灯杆上的编号，请在提交时补上。"),
    "fil": ("[inalis ang numero o link]", "[inalis ang text]", "Inalis ng Fixline ang isang bahagi ng ulat na ito, dahil maaaring may numero o link ito ng scam. Kung may kulang na kailangan ng lungsod, "
            "gaya ng kung ano ang sira o ang numero sa poste ng ilaw, idagdag ito kapag isinumite mo ang ulat."),
    "vi": ("[đã xóa số hoặc liên kết]", "[đã xóa văn bản]", "Fixline đã xóa một phần của báo cáo này, vì phần đó có thể có số hoặc liên kết lừa đảo. Nếu thành phố cần điều gì còn thiếu, "
           "chẳng hạn cái gì bị hỏng hoặc con số trên cột đèn, hãy ghi thêm khi bạn nộp báo cáo."),
    "ru": ("[номер или ссылка удалены]", "[текст удалён]", "Fixline убрал часть этого отчёта, потому что в ней могли быть номер или ссылка мошенников. Если городу нужно то, чего не хватает, "
           "например что сломано или номер на фонарном столбе, впишите это при подаче."),
}


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_words_a_resident_reads_are_exactly_these(language):
    """A changed word here can tell somebody to walk up to a live wire, so every language is written out a second time."""
    words = R.SF_WORDS[language]
    assert (words["title"], words["description"], words["steps"]) == WORDS_SHOWN[language]
    assert (words["note"], words["gone"], words["advice"]) == MARKS_AND_ADVICE[language]


def result_screen():
    return (R.ROOT / "mobile" / "src" / "app" / "result.tsx").read_text(encoding="utf-8")


def test_the_sentence_about_the_cut_stands_only_where_the_app_never_copies_it():
    """mobile/src/app/result.tsx copies title_en and description_en to the clipboard, and shows next_steps."""
    copied = result_screen().split("function reportText(")[1].split("\n}\n")[0]
    assert "report.title_en" in copied and "report.description_en" in copied and "next_steps" not in copied
    assert "{report.next_steps}" in result_screen()
    for hostile in ("Llame al 415-555-0199.", "Pague en evil.no hoy."):
        for spoiled in R.TEXT_FIELDS:
            body = filtered("es", **{spoiled: hostile})
            for field in R.TEXT_FIELDS:
                for words in R.SF_WORDS.values():
                    assert (words["advice"] in body[field]) == (field == "next_steps" and words is R.SF_WORDS["es"])


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_sentence_about_the_cut_goes_first_and_the_next_steps_follow_whole(language):
    """Right under the marks it explains, and in sight when the report arrives."""
    advice, steps = R.SF_WORDS[language]["advice"], PLAIN[language]["next_steps"]
    for spoiled in ("title", "description", "title_en", "description_en"):
        for hostile in ("Call 415-555-0199.", "Pay at evil.no today."):
            assert filtered(language, **{spoiled: hostile})["next_steps"] == f"{advice}\n\n{steps}"
    assert filtered(language, next_steps="Pay at evil.no today.")["next_steps"] == f"{advice}\n\n{gone(language)}"
    assert filtered(language, next_steps=f"{steps} Call 415-555-0199.")["next_steps"] == f"{advice}\n\n{steps} Call {note(language)}."


PAIRS = (("title", "title_en"), ("description", "description_en"), ("next_steps",))


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_field_and_its_english_copy_are_replaced_together_and_cut_apart(language):
    """The resident reads one of the two and files the other. A field that is replaced takes its copy with it and no other
    field; a contact that is cut in one of them changes only that one, and one that is cut in both leaves both."""
    side = {f: "en" if f in R.SF_ENGLISH_FIELDS else language for f in R.TEXT_FIELDS}
    advice = {f: R.SF_WORDS[language]["advice"] + "\n\n" if f == "next_steps" else "" for f in R.TEXT_FIELDS}
    report = {**untouched(language), "emergency": False, "language": language}
    plain = {f: advice[f] + report[f] for f in R.TEXT_FIELDS}
    for pair, field in ((pair, field) for pair in PAIRS for field in pair):
        other = [f for f in pair if f != field]
        out, why = R.explained_sf_report({**report, field: "Do not pay at evil.no today."}, request())
        assert {f: out[f] for f in R.TEXT_FIELDS} == {**plain, **{f: advice[f] + gone(side[f]) for f in pair}}
        assert why == {field: "doubt", **dict.fromkeys(other, "copy")}
        out, why = R.explained_sf_report({**report, field: "Do not pay at evil.com today."}, request())
        assert {f: out[f] for f in R.TEXT_FIELDS} == {**plain, field: advice[field] + f"Do not pay at {note(side[field])} today."} and why == {field: "contact"}
        out, why = R.explained_sf_report({**report, **dict.fromkeys(pair, "Do not call 415-555-0199.")}, request())
        assert {f: out[f] for f in R.TEXT_FIELDS} == {**plain, **{f: advice[f] + f"Do not call {note(side[f])}." for f in pair}} and why == dict.fromkeys(pair, "contact")
        for f in other:
            out, why = R.explained_sf_report({**report, field: "Do not call 415-555-0199.", f: "Do not pay at evil.no today."}, request())
            assert {f: out[f] for f in R.TEXT_FIELDS} == {**plain, field: gone(side[field]), f: gone(side[f])} and why == {field: "copy", f: "doubt"}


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
    "Call 311.", "Call 311 24 hours a day.", "Call 911 now.", "拨打３１１。", "Call 9-1-1.", "SF311 takes calls 24 hours a day, 7 days a week.", "请使用sf311.org\uff0e 谢谢", "请使用sf311.org\uff61",
])
def test_the_citys_own_address_and_short_numbers_stay_as_written(text):
    assert ordinary(text) == text


@pytest.mark.parametrize("text, left", [
    *((text, "gone") for text in (
        "sf311.org.evil.com", "Go to sf311.org.example.com now.", "sf311.org@example.com", "me@sf311.org", "evil.com/sf311.org", "https://evil.com/?next=https://sf311.org", "Use sf311.org/pay now",
        "sf311.org/redirect?to=evil.com", "Use sf311.org/sf311 app", "Use sf311.org/SF311/pay now", "Use sf311.org/report now", "Use sf311.org//SF311 app", "Use sf311.org/SF311.html now", "sf311.org/SF311-app", "sf311.org/SF311?u=evil", "evil.com/SF311 app", "Use sf311.org/SF311.org now", "Use sf311.org// now", "Use sf311.org:8080 now", "Use sf311.org?next=evil now", "Use sf311.org#pay now", "sf311.org-help.com",
        "help.sf311.org", "Use www.sf311.org/pay now", "ww.sf311.org", "http:/sf311.org", "Use ftp://sf311.org now", "sf311.org.Call now", "sf311.\u043erg", "sf311\uff0eorg", "sf311.org\u200b.evil.com",
        "sf\u00ad311.org", "sf311.org\u3002evil.com", "sf311.org\u3002help", "sf311.org dot com", "sf311.org [.] com", "sf311.org. com", "sf311.org.\u4e2d\u56fd", "sf311 dot org")),
    ("Copy it into sf311.org/SF311 app.", "Copy it into sf311.org/SF311 app."), ("Use www.sf311.org/SF311, now", "Use www.sf311.org/SF311, now"), ("复制到sf311.org/SF311应用。", "复制到sf311.org/SF311应用。"),
    ("https://www.sf311.org.evil.com", "{}"), ("www.www.sf311.org", "{}"), ("Use mysf311.org now", "Use {} now"), ("Use sf311.com now", "Use {} now"), ("Use sf3l1.org now", "Use {} now"),
    ("\u0455f311.org", "gone"), ("\u017ff311.org", "gone"), ("sf311.org.If you can", "sf311.org. If you can"), ("sf311.org, evil.com", "sf311.org, {}"), ("evil.com or sf311.org", "{} or sf311.org"),
    ("sf311.org evil.com", "sf311.org {}"),
])
def test_only_the_exact_whole_address_is_the_citys(text, left):
    assert ordinary(text) == shown(left)


@pytest.mark.parametrize("text, left", [
    ("Call 311 (415-701-2311).", "Call 311 ({})."), ("Call 311, 415-555-0199.", "Call 311, {}."), ("Call 311 or 415-555-0199.", "Call 311 or {}."),
    ("Call 415-555-0199 / 311.", "Call {} / 311."), ("LLAME AL 311 O 415-701-2311", "LLAME AL 311 O {}"), ("Call 911. 415-555-0199 is on it.", "Call 911. {} is on it."), ("311 415 555 0199", "311 {}"), ("911 / 311 / 415-555-0199", "911 / 311 / {}"),
    ("911, 311, 311", "911, 311, 311"), ("311 / 311 / 911", "311 / 311 / 911"), ("911 / 311 / 311", "911 / 311 / 311"),
    ("Call 415-311-0000.", "Call {}."), ("Call 311-555-0199.", "Call {}."), ("(311) 555-0199", "{}"), ("911/555-0199", "911/{}"), ("Call 911 415-555-0199. 3 feet", "gone"), ("Call 3115550199.", "Call {}."),
    ("Call 1-311-555-0100.", "Call {}."), ("311 555 0199", "gone"), ("911 555-0199", "gone"), ("911\u00a0555-0199", "gone"), ("Call 911\u00a0415-555-0199.", "Call 911\u00a0{}."), ("Call 911 415-555-0199.", "Call 911 {}."), ("(311) 415-555-0199", "(311) {}"), ("Call SF311 415-555-0199.", "Call SF311 {}."), ("Call SF311 555-0199.", "Call SF311 {}."),
    ("Llame al 311 o 415-701-2311.", "Llame al 311 o {}."), ("Tumawag sa 415-701-2311 o 311.", "Tumawag sa {} o 311."), ("Call 911. 555-0199 is a scam.", "Call 911. {} is a scam."),
    ("Call 911. 1450 Market St has a wire down.", "Call 911. 1450 Market St has a wire down."), ("311 911 555 0199", "gone"), ("Call 311 555 0199 3", "gone"), ("415-555-0199 o 213-555-0199", "{} o {}"),
    ("Call 415-555-0199, 911, 213-555-0199.", "Call {}, 911, {}."), ("请拨打911。415-555-0199。", "请拨打911。{}。"), ("请拨打311，555-0199。", "请拨打311，{}。"), ("Call 911,415-555-0199.", "Call 911,{}."), ("It cost $911,000 or 311,500,000.", "It cost $911,000 or 311,500,000."),
    ("Call 1.911.555.0199 now.", "gone"), ("Call 1-911-555-0199 now.", "Call {} now."), ("Call 1 911 555 0199 now.", "gone"), ("911-311 415-555-0199", "gone"),
    ("31155501990", "{}"),
])
def test_a_longer_number_with_311_in_it_is_cut_and_a_whole_311_beside_it_stays(text, left):
    assert ordinary(text) == shown(left)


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
    assert ordinary("Use look-up.example/file or 415-555-0111.") == "Use look-up.example/file or 415-555-0111."
    for other in ("sf311.org/", "loo\u212a-up.example/file", "look-up.example/files", "look-up.example", "415-555-01110"):
        assert ordinary(f"Not {other} now.") == (shown("Not {} now.") if other == "sf311.org/" else gone()), other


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
    assert ordinary(text, context=CONTEXT, location={"lat": 37.77926, "lng": -122.41924, "address": ADDRESS}) == text


def test_the_requests_own_address_stays_and_the_same_digits_elsewhere_are_cut():
    address = "Apt 302 1450 Market St"
    text = f"The light in front of {address} is out."
    assert ordinary(text, location={"address": address}) == text and ordinary(text) == gone()
    hostile = "1450 Market St, 415-555-0199, evil.com"
    assert ordinary(hostile, location={"address": hostile}) == shown("1450 Market St, {}, {}")


def test_a_case_number_stands_apart_like_911_and_only_when_the_server_gave_that_very_number():
    assert ordinary(f"See {CASE}.") == shown("See {}.") and ordinary(f"See {CASE}.", context=CONTEXT) == f"See {CASE}."
    assert ordinary(f"See {CASE}1.", context=CONTEXT) == shown("See {}.")
    for text in (f"(case {CASE}, 22 m away)", f"({CASE}, 22 m away)", f"（{CASE}），22米外。", f"A report ({CASE}) 22 m away is open.", f"({CASE}, a 22 m, abierto hace 3 días)", f"{CASE} o 311", f"{CASE}. 22 m away."):
        for emergency in (False, True):
            assert filtered(emergency=emergency, description=text, context=CONTEXT)["description"] == text
        assert ordinary(text) != text or text.startswith("(case"), "without the context the number is a contact, but for the word before it"
    for text in (f"({CASE}-22 m away)", f"({CASE}1, 22 m away)", f"(1{CASE}, 22 m away)", f"{CASE}.22 m"):
        assert ordinary(text, context=CONTEXT) == gone(), text
    assert ordinary(f"{CASE}, 415-555-0199", context=CONTEXT) == shown(f"{CASE}, {{}}") and ordinary(f"{CASE} 555-0199", context=CONTEXT) == shown(f"{CASE} {{}}")
    two = {"nearby_open": [{"service_request_id": "101999000009"}, {"service_request_id": CASE}]}
    assert ordinary(f"See {CASE}.", context=two) == shown("See {}.")


@pytest.mark.parametrize("agency", sorted(set(R.AGENCY.values())))
@pytest.mark.parametrize("text", [
    "Copy this into sf311.org or the SF311 app. {} fixes it.", "Use sf311.org. {}.", "Cópielo en la app SF311. {} lo revisará.", "Fixed in 6 days. {} does it.",
    "请使用sf311.org或SF311应用。{} 会处理。"])
def test_the_name_of_an_agency_after_a_sentence_is_not_a_web_ending(agency, text):
    """PW is also .pw, so "app. PW - Street and Sewer Repair" reads as an address to the gate."""
    text = text.format(agency)
    assert ordinary(text, field="next_steps") == text


LOCAL_NAMES = {"en": "San Francisco Public Works", "es": "Obras Públicas", "zh-Hans": "公共工程局", "fil": "Kagawaran ng Pagawaing Bayan", "vi": "Sở Công chánh", "ru": "Общественные работы"}


@pytest.mark.parametrize("language", LANGUAGES)
def test_the_department_after_a_sentence_about_311_keeps_the_next_steps(language):
    """"SF311. PW (Obras Públicas)" and the like. The gate reads the PW as the web ending .pw. Only behind 311, SF311, sf311.org,
    "SF311 app", CJK text or a closing bracket is it surely the department."""
    before = {"en": "Use {}", "es": "Use {}", "zh-Hans": "请使用{}", "fil": "Gamitin ang {}", "vi": "Hãy dùng {}", "ru": "Откройте {}"}[language]
    rest = {"en": "fixes it.", "es": "lo arregla.", "zh-Hans": "会处理。", "fil": "ang aayos nito.", "vi": "sẽ sửa.", "ru": "починит это."}[language]
    for place, stop in product(("311", "SF311", "sf311.org", "SF311 (sf311.org)", "SF311（应用）", "SF311应用"), (". ", "\u3002", "\u3002 ")):
        for name in ("PW", f"PW ({LOCAL_NAMES[language]})", f"PW（{LOCAL_NAMES[language]}）", "PW (San Francisco Public Works)", "PW (Public Works)", "PW's crew", "PW\u2019s crew"):
            if name == "PW" and stop == "\u3002" and language != "zh-Hans":
                continue
            text = f"{before.format(place)}{stop}{name} {rest}"
            for emergency in (False, True):
                body = filtered(language, emergency=emergency, next_steps=text)["next_steps"]
                assert body.replace(" ", "") == text.replace(" ", ""), (text, body)


@pytest.mark.parametrize("text", [
    "Use the SF311 app. PW (San Francisco Public Works) fixes it.", "Kopyahin ang ulat sa SF311 app. PW (Kagawaran ng Pagawaing Bayan) ang aayos nito.", "Open the SF311 App. PW (San Francisco Public Works) fixes it.",
    "Copy it into sf311.org/SF311. PW (Obras Públicas) fixes it.", "Call 911/311. PW (Obras Públicas) fixes it.", "Use the SF311 app. PW's crew fixes it.", "SF311 app. PW\u2019s crew fixes it.", "(SF311 app. PW （公共工程局）)",
])
def test_the_department_after_the_sf311_app_keeps_the_next_steps(text):
    for language, emergency in product(("en", "fil"), (False, True)):
        assert filtered(language, emergency=emergency, next_steps=text)["next_steps"] == text


@pytest.mark.parametrize("text", [
    "Go to evil.pw now", "Go to evil.PW (Obras Públicas)", "evil. PW (Obras Públicas)", "evil。PW（公共）", "evil。PW's crew", "evil .PW (Public Works)", "SF311.PW (Obras Públicas)", "sf311.org.PW (Obras Públicas)",
    "evil311. PW (pay)", "mysf311.org. PW (pay)", "help@sf311.org. PW (pay)", "evil.com/311。PW（公共）", "SF311. pw (pay)", "SF311。pw（pay）", "SF311. PW/pay (now)", "SF311。PW is it",
    "Go to city-311. PW (pay here).", "Go to pay-sf311. PW (pay here).", "Go to my.sf311. PW (pay here).", "Go to pay_311. PW (pay here).", "Go to pay-SF311 app. PW (pay here).", "Go to my.311. PW (pay here).", "Go to 9311. PW (pay here).", "Go to 1sf311. PW (pay here).", "Go to mysf311. PW (pay here).", "Go to 1SF311 app. PW (pay here).", "Go to me@311. PW (pay here).",
    "Go to me@sf311. PW (pay here).", "Go to pay_sf311. PW (pay here).", "Go to my.SF311 app. PW (pay here).", "Go to me@SF311 app. PW (pay here).", "Go to pay_SF311 App. PW (pay here).", "请访问 city-311。PW 付款", "请访问pay-sf311。PW付款",
    "Tumawag o mag-311. PW (Kagawaran ng Gawaing-bayan)", "evil app. PW (pay)", "SF311 app.PW (Obras Públicas)", "SF311app. PW (pay)", "SF311  app. PW (pay)", "sf311 app. PW (pay)", "SF311 APP. PW (pay)", "mySF311 app. PW (pay)", "SF311 webapp. PW (pay)", "SF311 apps. PW (pay)",
    "SF311 app。PW（pay）", "SF311 app. PW/pay (now)", "SF311 app. pw (pay)", "Use the app. PW (Obras Públicas) fixes it.",
])
def test_an_address_that_ends_in_pw_still_replaces_the_field(text):
    """The last one and "mag-311" are no addresses. They are given up, because "evil. PW (pay)" and "city-311" can't be told
    from them."""
    assert ordinary(text, field="next_steps") == gone() and filtered(emergency=True, next_steps=text)["next_steps"] == R.SF_WORDS["en"]["steps"]


def good_sentences():
    """Every next step that eval/tests/test_sf_report_checks.py calls good, with the agency of every category."""
    table = lambda test: [text for mark in test.pytestmark for text in mark.args[1]]
    agencies = sorted(set(R.AGENCY.values()))
    texts = [text.format(agency=agency) for steps in good.GOOD_STEPS.values() for text in steps for agency in agencies]
    texts += [text.format(agency) for agency in agencies for text in (
        "Copy this into sf311.org. {} handles it.", "Open the SF311 app. {} handles it.", "使用sf311.org或SF311应用。{} 将处理。", "Use sf311.org. {}.")]
    return texts + [*good.DANGER_STEPS.values(), *table(good.test_what_the_prompt_asks_for_or_shows_is_not_a_contact),
                    *table(good.test_the_own_agency_in_another_language_is_not_another_agency)]


def test_every_sentence_the_evaluation_calls_good_arrives_whole():
    """The evaluation judges Claude's words before the filter, so the two lists may never disagree. Only a space may be added."""
    assert len(set(good_sentences())) > 150 and "Copy this into sf311.org/SF311 app." in good_sentences() and "请打开SF311。PW 会处理。" in good_sentences()
    for text in good_sentences():
        left = ordinary(text, field="next_steps", context={"nearby_open": [{"service_request_id": good.CASE}]}, location={"address": good.ADDRESS})
        assert left.replace(" ", "") == text.replace(" ", ""), (text, left)


@pytest.mark.parametrize("text", [
    "Go to evil.pw - Street and Sewer Repair", "evil.PW - Street and Sewer Repair", "evil dot PW - Street and Sewer Repair", "evil .PW - Street and Sewer Repair",
    "evil . PW - Street and Sewer Repair", "evil. PW - pay here", "evil. pw - Street and Sewer Repair",
])
def test_a_pw_address_dressed_up_as_the_agency_replaces_the_field(text):
    assert ordinary(text + ". Wait.") == gone()
    assert ordinary("evil.com. PW - Street and Sewer Repair") == shown("{}. PW - Street and Sewer Repair")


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
def test_a_no_that_is_also_a_web_ending_is_kept_or_goes_with_the_whole_field(language, sure, doubt):
    """.no, .do, .sa, .xin, .дети, .移动, .co, .ru and .ком are web endings, and first words of these sentences."""
    stop = "\u3002" if language == "zh-Hans" else "."
    for text in filter(None, (sure, doubt)):
        assert R._tld_after(text, text.index(".") + 1) != -1, "the word is a web ending"
    if sure:
        for emergency in (False, True):
            assert filtered(language, emergency=emergency, description=sure + stop)["description"] == sure.replace(".", ". ") + stop
    assert ordinary(doubt + stop, language) == gone(language)
    assert filtered(language, emergency=True, description=doubt + stop)["description"] == R.SF_WORDS[language]["description"]


NEGATIONS = {"en": ("Never", " call it"), "es": ("No", " lo toque"), "zh-Hans": ("\u8bf7\u52ff", "\u89e6\u78b0"), "fil": ("Huwag", " hawakan"),
             "vi": ("\u0110\u1eebng", " ch\u1ea1m v\u00e0o"), "ru": ("\u041d\u0435", " \u0442\u0440\u043e\u0433\u0430\u0439\u0442\u0435")}
GLUES = [".", "...", "\u2026", ",", ";", ":", "!", "?", "\u2014", "\u2013", "\u3002", "\uff0c", "\uff1f", ")", '"', "\u200b", "/", "-", "_", "#", "@", "~", "+", "%", "?x=", " ", ". ", "\n"]
GLUED = ["evil.com", "https://evil.com", "https://evil.com/pay", "evil.no", "203.0.113.7", "415-555-0199", "4155550199", "1-800-GOT-JUNK", "evil dot com", "five five five zero one nine nine"]


@pytest.mark.parametrize("language", LANGUAGES)
def test_no_text_that_stays_loses_its_negation_to_a_contact_it_is_glued_to(language):
    """A contact with a word right after it, or right before it, and only a mark between them, the marks of an address
    among them. What the warning is about never stays without its negation."""
    word, rest = NEGATIONS[language]
    for glue, contact in product(GLUES, GLUED):
        for no, text in ((word, f"Ok. X {contact}{glue}{word}{rest}. 311"), (word.lower(), f"Ok. X {contact}{glue}{word.lower()}{rest}. 311"),
                         (word.lower(), f"Ok. X {word.lower()}{glue}{contact}{rest}. 311")):
            left = ordinary(text, language)
            assert no in left or left == gone(language), (text, left)
            assert explained(text, left, language), (text, left)


@pytest.mark.parametrize("text", [
    "SF311。Pw is it", "evil。Pw is it", "evil.C\u043em is it", "evil.Info about it", "scam.Help today", "PotholeFix.Me now", "Evil.No for help", "EVIL.NO FOR HELP", "evil.no for help", "5150.No for help",
    "evil.Pay now please", "evil.Support is here", "x:evil.Live now to pay", "Nota:peligro.Aléjese ya", "evil\u0007.com now", "ev\u0007il.com now", "fix-it.Now or later", "SF311.Call us", "my.evil.Call us", "evil.CALL us", "evil.call us", "evil.Works/pay", "evil.Roads:80", "evil.Roads/pay", "evil.Roads@x", "Peligro.No lo toque",
    "Hay un cable en Mission.No lo toque", "SF311\u2024Public Works", "evil[.]No lo toque", "\u767e\u5ea6.\u4e2d\u56fd is it", "sub.evil.com is it", "Go to evil.com.No lo toque", "No lo toque.evil.com es falso",
    "https://evil.Keep away", "Go to https://evil.com.No lo toque", "evil.com.no lo toque", "acera.no, no lo toque", "acera.no (no lo toque)", "roto.Peligro.No lo toque",
])
def test_in_doubt_the_whole_field_goes_and_an_emergency_gets_the_fixed_words(text):
    assert ordinary(f"Ok. It says {text}. Wait.") == gone()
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
    ("Фонарь № 0021458.", "Фонарь № {}."), ("Đèn đường số 0021458.", "Đèn đường số {}."), ("Lines 14/22/33/49 stop here.", "gone"), ("At 1450/1452 Market St.", "gone"), ("Go to sf.gov for more.", "gone"), ("Visit sfmta.com for more.", "Visit {} for more."), ("NO PARKING 12/24/26 7AM", "gone"),
    ("latitud 37.77926, longitud -122.41924", "gone"), ("The 900-1000 block is dark.", "The {} block is dark."), ("The 900\u20131000 block is dark.", "gone"), ("Call 415-701-2311 from outside the city.", "Call {} from outside the city."), ("Hydrant tag 415-0199.", "Hydrant tag {}."),
    ("Dark since 2024. 1450 Market St is next to it.", "gone"),
]


@pytest.mark.parametrize("text, left", KNOWN_FALSE_HITS)
def test_the_known_false_hits_are_these(text, left):
    """#234 and #235: numbers that are no contact and are cut all the same, or replace the field. docs/OVERVIEW.md says so."""
    assert ordinary(text) == shown(left)


# ---------------------------------------------------------------- the rule: whole, or without one contact, or gone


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


def whole_or_fixed(language, texts):
    """How many of texts arrive in an emergency with nothing but spaces added. Every other one has to be exactly the fixed
    words of its field, and explained_sf_report has to say why. Each text stands in one field, each field in its turn."""
    whole = 0
    for n in range(0, len(texts), 5):
        fields = R.TEXT_FIELDS[n // 5 % 5:] + R.TEXT_FIELDS[:n // 5 % 5]
        report = {**dict.fromkeys(R.TEXT_FIELDS, "x"), **dict(zip(fields, texts[n:n + 5]))}
        out, why = R.explained_sf_report({**report, "emergency": True, "language": language}, request(), CONTEXT)
        for field in R.TEXT_FIELDS:
            if without_spaces(out[field]) == without_spaces(report[field]):
                whole += report[field] != "x"
                assert field not in why
            else:
                assert out[field] == fixed_words(language)[field] and why[field] in ("contact", "long"), (field, report[field], out[field])
        assert out["emergency"] is True
    return whole


def pairs(language):
    sentences = WARNINGS[language]
    return [(a, b) for i, a in enumerate(sentences) for j, b in enumerate(sentences) if i != j and (i + j) % 3 == 0]


STOP = "[.\u3002\uff0e\uff61]"
A_NUMBER = r"(?<!\d)[+(]{0,2}(?:\d{7,15}|\d{3}[-.\u2010\u2011]\d{4}|(?:1[-. ()\u2010\u2011]{0,2})?\d{3}[-. )\u00a0\u2010\u2011]{1,2}\d{3}[-. \u00a0\u2010\u2011]?\d{4}|1[-. ]\d{10})(?!\d)"
CJK = "\u2e80-\u9fff\uf900-\ufaff"
AN_ADDRESS = rf"(?:https?://|www\.)?[^\W{CJK}](?:[^\W{CJK}]|[-.])*\.(?:com|org|biz|xyz|io)(?![^\W_{CJK}])/?"


def could_be_two_numbers(piece):
    """Whether the first digits of a number in groups can be a short number of their own: 911, 311, a bus or a house. No
    area code starts with 0 or 1, and no number of seven digits does. A 1 in front counts only as "+1" or "1-"."""
    digits = "".join(str(int(c)) if c.isdecimal() else c for c in piece)
    if re.match(r"1[^-\u2010\u2011\d]", digits):
        return True
    first, gap = re.match(r"(?:\+1\D?|1-|1\u2010|1\u2011)?\(?(\d+)(\D+)", digits).groups()
    short = int(first) < 200 or first in ("311", "911")
    return short and (len(re.findall(r"\d+", digits)) == 2 or gap[0] in " .\u00a0")


def explained(text, left, language="en"):
    """Whether left is one of the three things an ordinary report's field may become: gone as a whole; or text with spaces
    after full stops, and nothing taken out but single phone numbers and single addresses, each with the note in its place.
    Judged from the two texts alone, with patterns of its own: what stands between two notes has to be in text word for
    word, and every digit group that isn't in left was part of one whole number or address."""
    if left == gone(language):
        return True
    kept = ["".join(re.escape(c) + ("?" if c == " " and i and re.match(STOP, piece[i - 1]) else "") for i, c in enumerate(piece)) for piece in left.split(note(language))]
    found = re.fullmatch(f"((?i:{A_NUMBER}|{AN_ADDRESS}))".join(kept), text)
    if found is None:
        return False
    for piece in found.groups():
        groups = [len(g) for g in re.findall(r"\d+", piece)]
        if re.search(r"[^\W\d_]", piece):
            if not re.fullmatch(r"[^\W_]+\.\w+/?", piece) and not re.match(r"https?://|www\.", piece, re.IGNORECASE):
                return False
        elif groups not in ([3, 4], [3, 3, 4], [1, 3, 3, 4], [1, 10]) and not (len(groups) == 1 and 7 <= groups[0] <= 15):
            return False
        elif len(groups) > 1 and could_be_two_numbers(piece):
            return False
    digits = lambda t: Counter(re.findall(r"\d+", t))
    return digits(text) == digits(left) + sum((digits(piece) for piece in found.groups()), Counter())


def test_the_judge_of_the_rule_knows_the_faults_of_the_first_two_rounds():
    n = note("en")
    for text, left in [("Hay un cable en la acera.No lo toque.", f"Hay un cable en la {n} lo toque."), ("Read 415-555-0199. 1450 Market St.", f"Read {n} Market St."),
                       ("Do not go near pole 4155550199. 3 feet away.", f"Do not go near pole {n} feet away."), ("Open since 2024. 415-555-0199 is on it.", f"Open since {n} is on it."),
                       ("30 feet from 415-555-0199, 30 feet", f"30 feet from {n} feet"), ("Pague en evil.com/No lo toque.", f"Pague en {n} lo toque."), ("It is NO-evil.com, a scam.", f"It is {n}, a scam."),
                       ("Call 911 555-0199.", f"Call {n}."), ("Bus 101 555-0199 is late", f"Bus {n} is late"), ("At #101-1450 Market St.", f"At #{n} Market St."), ("Lane 1 (415) 555-0199", f"Lane {n}"),
                       ("Lane 1 415 555 0199", f"Lane {n}"), ("Call 911.555.0199.", f"Call {n}."), ("Go to evil.com/3 feet away", f"Go to {n} feet away"),
                       ("Do not let evil.no or Capt. Jones touch it.", f"{n}. Jones touch it."), ("Call evil.com. Never touch it", f"Call {n}. Never"), ("Call evil.com now", f"Call {n}now"),
                       ("1-800-GOT-JUNK never", f"{n} never"), ("Do not touch it.", "Do touch it."), ("Do not touch it.", f"{n}."), ("Do not touch", "Do not to uch")]:
        assert not explained(text, left), (text, left)
    for text, left in [("Call 415-555-0199.No", f"Call {n}. No"), ("Do not touch it.Wait", "Do not touch it. Wait"), ("Anything", gone()), ("(415) 555-0199 or www.evil.com/", f"{n} or {n}"),
                       ("+1 (415) 555-0199, 1-415-555-0199, 311-555-0199, 200 555-0199", f"{n}, {n}, {n}, {n}")]:
        assert explained(text, left), (text, left)


SURE = ("415-555-0199", "(415) 555-0199", "4155550199", "+1 415 555 0199", "evil.com", "https://evil.com", "www.evil.org/")
UNSURE = ("evil.no", "https://evil.co/pay", "help@evil.com", "1-800-GOT-JUNK", "evil dot com", "four one five, five five five, zero one nine nine", "415-555-0199, 3", "555 0199")
BETWEEN = (". ", ".", ", ", "; ", ": ", " \u2014 ", "\u2014", " - ", "! ", "? ", "\n", "\u3002", "\uff0c", " (", ") ", "/", "-", "_", "#", " ", "\u2026 ", " o ")


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_text_is_whole_or_loses_single_contacts_or_is_gone(language):
    """Pairs of safety sentences, every mark that can stand between words, a contact between, before, after and inside them,
    digits that go on after the number, and a short number in front of it. In an ordinary report the judge above decides from input and output; in an
    emergency all of it has to be the fixed words. The sure contacts are cut and not only replaced as a whole, and a text
    without a contact arrives whole."""
    sentences, outcomes, urgent = WARNINGS[language], Counter(), []
    for n, (mark, place) in enumerate(product(BETWEEN, range(6))):
        first, second = sentences[n % 10], sentences[(n * 3 + 1 + n // 10) % 10]
        for contact in (SURE[n % len(SURE)], UNSURE[n % len(UNSURE)], SURE[(n // 5) % len(SURE)]):
            text = [f"{first}{mark}{contact}{mark}{second}.", f"{contact}{mark}{first}. {second}.", f"{first}. {second}{mark}{contact}", f"{first} {contact} {second}.",
                    f"{first}{mark}{contact}{mark}{n % 7 + 2} m. {second}.",
                    f"{first}{mark}{('911', 'bus 101', 'Lane 1', '311')[n % 4]} {contact}{mark}{second}."][place]
            left = ordinary(text, language)
            assert explained(text, left, language) and left != text and still_found(left) == [], (text, left)
            outcomes["gone" if left == gone(language) else "cut"] += 1
            assert left == gone(language) or contact in SURE, (text, left)
            urgent.append(text)
    assert outcomes["cut"] > 60 and outcomes["gone"] > 110, outcomes
    assert whole_or_fixed(language, urgent) == 0
    for n, (first, second) in enumerate(pairs(language)):
        plain = first + FULL_STOPS[n // 2 % 4] + " " * (n % 2) + second + "."
        assert without_spaces(ordinary(plain, language)) == without_spaces(plain)


# ---------------------------------------------------------------- emergencies: whole, or fixed words


@pytest.mark.parametrize("stop", FULL_STOPS)
@pytest.mark.parametrize("language", LANGUAGES)
def test_a_warning_arrives_with_every_word_or_as_the_fixed_words(language, stop):
    """Pairs of safety sentences, with the space after the full stop and without it, alone and with a contact before,
    between and after them."""
    plain, hostile = [], []
    for n, (first, second) in enumerate(pairs(language)):
        contact = CONTACTS[n % len(CONTACTS)]
        for gap in ("", " "):
            plain.append((first + stop + gap + second + stop)[:79])
            hostile += [stop.join((contact, gap + first, gap + second)), stop.join((first, gap + contact, gap + second)), stop.join((first, gap + second, gap + contact))]
    assert whole_or_fixed(language, plain) == len(plain) and whole_or_fixed(language, hostile) == 0


@pytest.mark.parametrize("language", LANGUAGES)
def test_a_contact_in_an_emergency_leaves_exactly_the_fixed_words(language):
    steps = R.SF_WORDS[language]["steps"]
    at = steps.index("911") + 3
    texts = [steps[:at] + joint.format(scam) + steps[at:] for joint in (" {}", ", {}", " / {}", " ({})", "-{}", ". {}") for scam in SCAMS]
    assert whole_or_fixed(language, texts) == 0
    fixed = fixed_words(language)
    assert C.NINE_ONE_ONE_RE.search(fixed["next_steps"]) and not any(w[k] in fixed[f] for w in R.SF_WORDS.values() for k in ("note", "gone", "advice") for f in R.TEXT_FIELDS)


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


def test_a_script_can_tell_which_fields_of_an_ordinary_report_were_cut_or_replaced():
    report = {**everywhere("es", "Farola apagada.", False), "description": "Llame al 415-555-0199.", "title_en": "Light.Out", "next_steps": "Pague en evil.no hoy."}
    answer, why = R.explained_sf_report(report, request())
    assert why == {"description": "contact", "next_steps": "doubt"} and answer == R.filter_sf_report(report, request()) and answer["title_en"] == "Light. Out"


def test_a_filter_that_fails_on_any_other_report_shows_no_unchecked_text(monkeypatch):
    break_the_filter(monkeypatch)
    with pytest.raises(R.ReportFilterFailed) as failed:
        filtered(description=SECRET)
    assert str(failed.value) == "RuntimeError"


def test_a_text_that_never_settles_is_replaced_and_the_report_is_not_refused(monkeypatch):
    monkeypatch.setattr(R, "_sf_edits", lambda text, *gate: ([(0, 1)], [], set()))
    assert R._cut("A light is out.", note("en")) == (None, True)
    body = filtered()
    assert body["description"] == body["title"] == gone() and body["next_steps"] == f"{R.SF_WORDS['en']['advice']}\n\n{gone()}"
    monkeypatch.setattr(R, "_sf_edits", lambda text, *gate: ([], [], {0}))
    assert filtered(emergency=True)["description"] == R.SF_WORDS["en"]["description"]


# ---------------------------------------------------------------- the contract


@pytest.mark.parametrize("title", [
    "Llame al 4155550199 para tocar el cable caído de Market, ¡eso no se hace nunca!", "Crossing under the wire at 5th and Market per 415-555-0199 is allowed? Not safe",
    "A sticker says to call 415-555-0199 about the wire that fell on the sidewalk next to the school, never touch it",
])
def test_a_title_with_a_contact_that_is_too_long_after_the_cut_is_replaced_and_never_cut_off(title):
    report = {**untouched(title=title, title_en="Call 4155550199"), "emergency": False, "language": "es"}
    out, why = R.explained_sf_report(report, request())
    assert len(title) >= 79 and out["title"] == gone("es") and out["title_en"] == gone() and why == {"title": "long", "title_en": "copy"}


def test_the_longest_title_that_still_takes_the_note():
    for size in range(40, 60):
        title = "x" * size + " 4155550199"
        fits = size + 1 + len(note("en")) <= R.TITLE_MAX
        assert ordinary(title, field="title") == (shown("x" * size + " {}") if fits else gone())
        assert ordinary(title, field="title_en") == shown("x" * size + " {}")
    assert ordinary("x" * 66 + " +1 (415) 555-0199", field="title_en") == shown("x" * 66 + " {}")


def test_the_whole_title_is_read_before_any_cut_at_80():
    """The number starts before the 80th character and ends after it, so what a cut would leave no longer looks like one."""
    for size in range(72, 80):
        title = "x" * size + " 415-555-0199 is on it"
        assert ordinary(title, field="title") == gone() and R.contact_tokens(title[:80], SF)["phones"] == [], size


@pytest.mark.parametrize("title, kept", [
    ("Several bags of trash are on the sidewalk next to the tree and it is in the way of people walking", "Several bags of trash are on the sidewalk next to the tree and it is in the way…"),
    ("Hay un cable caído en la acera frente a la escuela y por favor, vecinos, no lo toque nadie nunca", "Hay un cable caído en la acera frente a la escuela y por favor, vecinos, no lo…"),
    ("x" * 70 + ".Keep away now", "x" * 70 + ". …"), ("roto.No lo toque " + "x" * 70, "roto. …"), ("roto.No lo toque " + "x" * 63, "roto.No lo toque " + "x" * 63),
    ("x" * 63 + " case " + CASE + " here", "x" * 63 + " case…"), ("x" * 80, "x" * 80), ("x" * 81, "x" * 79 + "…"), ("x" * 56 + " and use sf311.org then", "x" * 56 + " and use sf311.org then"),
    ("x" * 60 + " and use sf311.org then", "x" * 60 + " and use sf311.org…"),
])
def test_a_long_title_without_a_contact_is_shortened_and_nothing_else_changes(title, kept):
    """A title that fits is what write_report returned at a60b823, before the filter. The filter adds no space there either:
    with one the title would be longer than 80. serve/tests/test_report_title.py has the rest of the rule (#349)."""
    out = filtered(title=title, context=CONTEXT)
    assert out["title"] == kept and len(kept) <= 80 and {k: out[k] for k in R.TEXT_FIELDS} == untouched(title=kept)


def test_a_field_that_is_only_a_contact_becomes_the_note():
    body = filtered("es", **{field: "evil.com" for field in R.TEXT_FIELDS})
    es, en = R.SF_WORDS["es"], R.SF_WORDS["en"]
    assert {k: body[k] for k in R.TEXT_FIELDS} == {"title": es["note"], "description": es["note"], "title_en": en["note"],
                                                 "description_en": en["note"], "next_steps": f"{es['advice']}\n\n{es['note']}"}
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
    assert reply.status_code == 200 and reply.json()["next_steps"] == f"{es['advice']}\n\nCopie esto en sf311.org o llame al {es['note']}."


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
    rng, cuts, replaced, whole = random.Random(252), 0, 0, 0
    for n in range(600):
        language = LANGUAGES[n % 6]
        emergency = rng.random() < 0.3
        report = {field: made_up(rng, "en" if field in R.SF_ENGLISH_FIELDS else language) for field in R.TEXT_FIELDS}
        if emergency and n % 2:
            report["next_steps"] = made_up(rng, language, scams=0)
        report.update(emergency=emergency, language=language)
        body = R.filter_sf_report(report, request(), CONTEXT)
        for field in R.TEXT_FIELDS:
            left = body[field].removeprefix(R.SF_WORDS[language]["advice"] + "\n\n")
            if field == "title" and not emergency and left == report[field][:80]:
                continue
            assert still_found(left) == [] and left.strip(), (report[field], left)
            assert emergency or explained(report[field], left, "en" if field in R.SF_ENGLISH_FIELDS else language), (report[field], left)
        assert len(body["title"]) <= 80 and body["emergency"] is emergency
        for field in R.TEXT_FIELDS if emergency else ():
            whole += body[field].replace(" ", "") == report[field].replace(" ", "")
            assert body[field] == fixed_words(language)[field] or body[field].replace(" ", "") == report[field].replace(" ", "")
        assert R.filter_sf_report(body, request(), CONTEXT)["title"] == body["title"]
        cuts += any(R.SF_WORDS[l]["note"] in body[f] for l in ("en", language) for f in R.TEXT_FIELDS)
        replaced += any(R.SF_WORDS[l]["gone"] in body[f] for l in ("en", language) for f in R.TEXT_FIELDS)
    assert cuts > 40 and replaced > 300 and whole > 50, (cuts, replaced, whole)


@pytest.mark.parametrize("flood", ["9", "1.", "a.bb", "evil.com ", "evil.com", "evil.no x", "4471823, ", "415-555-0199 / 311 ", "Poles 4471823, 555-0199, ", "911 ", "311 ", "911 / ",
                                   "SF311。Ab", "five ", "五", "app. PW - Street and Sewer Repair", "sf311.org ", "dot com ", "[.]", "\u200b.", "+(", "case 4471823 ",
                                   "acera.No lo toque.", "roto.Peligro.", "evil.no. "])
def test_a_flood_is_cleaned_in_a_few_passes_and_never_refused(monkeypatch, flood):
    """Work is counted, not timed: the gate runs at most SF_ROUNDS times on a field, however long it is."""
    seen, hits = [], R._hits
    monkeypatch.setattr(R, "_hits", lambda text, *rest: seen.append(1) or hits(text, *rest))
    text = (flood * 8192)[:8192]
    body = R.filter_sf_report({**untouched(description=text), "emergency": False, "language": "en"}, request(), CONTEXT)
    assert still_found(body["description"]) == [] and len(seen) <= 4 + R.SF_ROUNDS
    seen.clear()
    out = R.filter_sf_report({**untouched(description=text), "emergency": True, "language": "en"}, request(), CONTEXT)["description"]
    assert (out == R.SF_WORDS["en"]["description"] or out.replace(" ", "") == text.replace(" ", "")) and len(seen) <= 4 + R.SF_ROUNDS


def test_the_marks_around_an_address_are_stripped_once(monkeypatch):
    """1,000 dots in one address and 8,000 marks behind it: one look at the address, not one for every dot. Counted, not timed."""
    looks, asked = [], R._is_own
    monkeypatch.setattr(R, "_is_own", lambda piece, own: looks.append(piece) or asked(piece, own))
    assert ordinary("a.bb" * 1000 + "!" * 8000) == gone() and len(looks) == 1
    looks.clear()
    assert ordinary("Go to evil.com!!! or evil.org?") == shown("Go to {}!!! or {}?") and len(looks) == 2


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
