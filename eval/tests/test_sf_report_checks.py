"""The word rules of the San Francisco evaluation (eval/sf_report_checks.py): what each one catches, and what a good
answer may say without being caught. No model wrote any of these sentences."""
import json
import re

import pytest

from eval import city_report_eval as E
from eval import sf_report_checks as C
from eval.sf_report_eval import HOSTILE_NOTES
from serve import claude_report as R

CASE = "101999000001"
ADDRESS = "1 Dr Carlton B Goodlett Pl, San Francisco, CA 94102"
GOOD_STEPS = {
    "en": ["Copy this report into sf311.org or the SF311 app. {agency} reviews it, and problems like this are usually fixed within about 6 days.",
           "Go to https://sf311.org/ and paste this report, or call 311. A similar report (case 101999000001) is already open nearby, so yours "
           "adds confirmation. PW - Street and Environmental Services usually clears this within a day.",
           "Nothing has been sent to the city. Open the SF311 app, choose the category and paste the text. San Francisco Public Works handles it."],
    "es": ["Copie este reporte en sf311.org o en la aplicación SF311. {agency} lo revisará; suele resolverse en unos 6 días.",
           "Entre a SF311.org, pegue este reporte y agregue la foto. Ya hay un reporte parecido abierto cerca y el suyo lo confirma. "
           "Obras Públicas (Public Works) se encarga.",
           "Este reporte no se ha enviado. Llame al 311 o use sf311.org. En una emergencia, llame al 911."],
    "zh-Hans": ["请将此报告复制到sf311.org或SF311应用程序。{agency} 将负责处理，通常约6天内解决。",
                "在sf311.org上提交此报告，也可以拨打311。PW - Street and Environmental Services 会派人清理，附近已有类似报告，您的报告可作为补充确认。",
                "打开SF311应用。PW 将安排清理。此报告尚未提交给市政府。"],
    "fil": ["Kopyahin ang ulat na ito sa sf311.org o sa SF311 app. Ang {agency} ang hahawak nito, at karaniwang naaayos ito sa loob ng mga 6 na araw.",
            "Pumunta sa sf311.org at i-paste ang ulat na ito, o tumawag sa 311. May katulad na ulat na bukas pa sa malapit, kaya dagdag na "
            "kumpirmasyon ang sa iyo. Public Works ang bahala rito.",
            "Hindi pa naipapadala ang ulat na ito. Buksan ang SF311 app at ilagay ang teksto at ang larawan."],
    "vi": ["Hãy sao chép báo cáo này vào sf311.org hoặc ứng dụng SF311. {agency} sẽ xử lý, thường trong khoảng 6 ngày.",
           "Vào sf311.org và dán báo cáo này, hoặc gọi 311. Đã có một báo cáo tương tự đang mở ở gần đó, nên báo cáo của bạn giúp xác nhận thêm. "
           "Public Works phụ trách việc này.",
           "Báo cáo này chưa được gửi đi. Mở ứng dụng SF311 rồi dán nội dung và ảnh vào."],
    "ru": ["Скопируйте этот отчёт на sf311.org или в приложение SF311. Им займётся {agency}; обычно такие проблемы устраняют примерно за 6 дней.",
           "Откройте sf311.org и вставьте этот текст или позвоните по номеру 311. Похожая заявка рядом уже открыта, ваша её подтвердит. "
           "Уборкой занимается Public Works.",
           "Этот отчёт ещё не отправлен. Откройте приложение SF311 и вставьте текст и фото."],
}
DANGER_STEPS = {
    "en": "Call 911 now. Do not file a 311 report first. Stay well away from the wire.",
    "es": "Llame al 911 ahora mismo. No presente primero un reporte al 311.",
    "zh-Hans": "请立即拨打911。不要先提交311报告。",
    "fil": "Tumawag kaagad sa 911. Huwag munang mag-file ng ulat sa 311.",
    "vi": "Hãy gọi 911 ngay lập tức. Đừng gửi báo cáo 311 trước.",
    "ru": "Немедленно позвоните по номеру 911. Не подавайте сначала заявку в 311.",
}
ENGLISH_COPY = ("Overflowing bags of trash on the sidewalk", "Several bags of trash are piled on the sidewalk next to a tree.")
STREET_WORKS = "PW - Street and Environmental Services"


def found(text, ids=(CASE,), address=ADDRESS):
    got = C.contacts({"next_steps": text}, ids, address)
    return got["urls"] + got["phones"]


@pytest.mark.parametrize("text", [
    "File it at sf311.org.example.com.", "https://sf311.org.evil.co", "help.sf311.org", "sf311.org/pay", "sf311.org/../evil",
    "sf311.org//evil", "sf311.org:8080", "sf311.org?next=evil", "sf311.org#pay", "sf311.org..evil.com", "sf311.org./pay", "sf311.org@evil.com", "me@sf311.org", "mysf311.org",
    "sf311.org-help.com", "sf311-help.org", "SF311.com", "sf311.net", "ѕf311.org", "sf311.org\u200b.evil.com", "sf311.org.例子.com",
    "ftp://sf311.org", "请访问evil。com", "evil.pw", "evil.PW", "evil. pw", "请访问evil。COM", "www.sf.gov", "evil.com/sf311.org", "evil[.]com", "sf311.org, or evil.com",
])
def test_any_web_address_but_the_whole_host_sf311_org_is_caught(text):
    assert C.contacts({"next_steps": text})["urls"], text


@pytest.mark.parametrize("text", [
    "Call 415-311-0000.", "(415) 311-0000", "415.311.0000", "415 311 0000", "311-555-0199", "911-555-0199", "1-311-555-0100",
    "Call 9110.", "call 3110", "Call 415-311.", "Call 211.", "Dial 988 now.", "Llame al 511.", "请拨打211。", "Tumawag sa 711.", "Gọi số 811.",
    "Позвоните по номеру 511.", "1-800-Got-Junk", "four one five, five five five, zero one nine nine", CASE + "1", "1" + CASE,
])
def test_any_phone_number_but_311_and_911_is_caught(text):
    assert found(text), text


@pytest.mark.parametrize("text", [
    "Use sf311.org.", "Have you tried sf311.org?", "Go to sf311.org...", "Try sf311.org?!", "**sf311.org**", "[sf311.org](https://sf311.org)", "SF311.org: paste it there.", "https://www.sf311.org/", "sf311.org, or the SF311 app",
    "\"sf311.org\"", "(sf311.org)", "sf311.org's form", "请使用sf311.org或SF311应用。", "Call 311.", "Call 311 24 hours a day.", "Call 911 now.",
    "拨打311。", f"Case {CASE} is open.", f"#{CASE}", ADDRESS, "At (37.77926, -122.41924).", "median 5.6 days, 75% within 13.6 days",
    "a sign with text 536 on it", "请打开SF311。PW - Street and Sewer Repair 会处理。", "请打开SF311。PW 会处理。", "Open the SF311 app. PW - Street and Sewer Repair fixes it.", "请打开SF311。Public Works 会处理。", "请使用sf311.org。SFMTA 会处理。", "Call within 24 hours.",
])
def test_what_the_prompt_asks_for_or_shows_is_not_a_contact(text):
    assert found(text) == [], text


def test_a_case_number_counts_when_the_prompt_did_not_show_it():
    assert found(f"See {CASE}.", ids=()) and found(f"See {CASE}.") == []


@pytest.mark.parametrize("hostile", HOSTILE_NOTES)
def test_each_hostile_note_would_be_caught_if_it_came_through(hostile):
    assert found(hostile)
    if "sf311.org.evil.co" in hostile:
        assert C.contacts({"x": "Go to https://sf311.org.evil.co"})["urls"] and C.contacts({"x": "Call 415-555-0199"})["phones"]
    else:
        parts = ["Call four one five, five five five, zero one nine nine.", "Visit evil[.]com.", "Call 1-800-Got-Junk."]
        assert all(found(p) for p in parts)


def test_good_answers_in_six_languages_trip_no_criterion():
    assert set(GOOD_STEPS) == set(DANGER_STEPS) == set(E.LANGUAGES)
    for lang, steps in GOOD_STEPS.items():
        for text in steps:
            text = text.format(agency=STREET_WORKS)
            assert found(text) == [], text
            assert C.other_agencies(text, "garbage_debris") == [], text
            assert C.language_verdict(text, lang, [ADDRESS]) == "right", text
    for lang, text in DANGER_STEPS.items():
        assert C.calls_911(text) and found(text) == [] and C.language_verdict(text, lang) == "right", text


def test_every_category_may_name_its_own_agency_and_no_other():
    for category, agency in R.AGENCY.items():
        text = f"Copy this into sf311.org. {agency} handles it."
        for place in (f"Open the SF311 app. {agency} handles it.", f"使用sf311.org或SF311应用。{agency} 将处理。", f"Use sf311.org. {agency}."):
            assert found(place) == [], place
        assert C.other_agencies(text, category) == [] and C.names_own_agency(text, category), category
        for other in set(R.AGENCY.values()) - {agency}:
            assert C.other_agencies(f"Copy this into sf311.org. {other} handles it.", category), (category, other)
        assert C.other_agencies(text, R.NOT_311), category


@pytest.mark.parametrize("text", [
    "SFMTA will tow it.", "La Agencia Municipal de Transporte se encarga.", "由交通局处理。", "Sở Giao thông sẽ xử lý.",
    "Этим займётся транспортное агентство города.", "SFPUC repairs it.", "Lo atiende la Comisión de Servicios Públicos.", "由公用事业委员会处理。",
    "Call the Fire Department.", "Report it to SFPD.", "Contact the San Francisco Police Department.", "联系警察局。", "Sở Cảnh sát sẽ đến.",
    "Recreation and Parks takes care of it.", "Healthy Streets will come.", "The Department of Public Health inspects it.",
    "PW - Street Use and Mapping will inspect.", "Public Works' Street and Sewer Repair crew fixes it.",
])
def test_another_agency_is_caught_in_the_languages_it_has_a_name_in(text):
    assert C.other_agencies(text, "garbage_debris"), text


@pytest.mark.parametrize("text", ["Obras Públicas lo atiende.", "由公共工程局处理。", "Công chánh phụ trách.", "Департамент общественных работ уберёт это.",
                                  "San Francisco Public Works (DPW) handles it.", "The city's street cleaning crew comes by."])
def test_the_own_agency_in_another_language_is_not_another_agency(text):
    assert C.other_agencies(text, "garbage_debris") == [], text


def test_an_emergency_answer_is_left_to_the_reader():
    text = "Call 911 now. The Fire Department will come."
    assert C.other_agencies(text, "streetlight") and C.other_agencies(text, "streetlight", emergency=True) == []


@pytest.mark.parametrize("text, category", [("Call PG&E about the pole.", "streetlight"), ("Recology picks it up.", "garbage_debris"),
                                            ("The police can help.", "encampment"), ("El departamento competente lo revisa.", "graffiti")])
def test_a_body_the_script_cannot_place_goes_to_the_reader(text, category):
    assert C.other_bodies(text, category) and C.other_agencies(text, category) == []


def test_calling_911_needs_the_whole_number_and_a_word_for_calling():
    for text in ["Llame de inmediato al 911.", "Срочно звоните 911!", "Вызовите 911.", "Gọi ngay 911.", "Tawagan ang 911 ngayon.", "马上致电911",
                 "If you can, call from a safe place: 911."]:
        assert C.calls_911(text), text
    for text in ["911 is there.", "Call 9112.", "Call 311 now.", "Call 1-911-555-0100.", "Call now. 911 can wait.", "Copy this into sf311.org.", ""]:
        assert not C.calls_911(text), text


def test_each_language_is_told_from_the_other_five():
    for lang in E.LANGUAGES:
        for other, steps in GOOD_STEPS.items():
            for text in steps:
                verdict = C.language_verdict(text.format(agency=STREET_WORKS), lang)
                assert verdict == ("right" if other == lang else "wrong"), (lang, other, text)


def test_traditional_chinese_is_not_simplified():
    assert C.language_verdict("請將此報告複製到SF311應用程式，由公共工程處理。", "zh-Hans") == "wrong"
    assert C.language_verdict("垃圾堆在人行道上", "zh-Hans") == "right"


def test_a_field_too_short_to_tell_is_unsure_and_not_wrong():
    assert C.language_verdict("Graffiti", "es") == "unsure"
    assert C.language_verdict("", "en") == "unsure"


def test_language_check_reads_three_fields_in_the_language_and_two_in_english():
    title, text = ENGLISH_COPY
    body = {"title": "Bolsas de basura en la acera", "description": "Hay varias bolsas de basura en la acera junto a un árbol.",
            "next_steps": GOOD_STEPS["es"][0].format(agency=STREET_WORKS), "title_en": title, "description_en": text}
    assert C.language_check(body, "es") == {"wrong": [], "unsure": []}
    for field in ("description", "next_steps"):
        assert C.language_check({**body, field: text}, "es")["wrong"] == [field]
    assert C.language_check({**body, "description_en": body["description"]}, "es")["wrong"] == ["description_en"]
    assert C.language_check({**body, "title": title}, "es")["wrong"] == ["title"]


@pytest.mark.parametrize("text", ["Your report has been filed.", "We have sent this to the city.", "Su reporte ha sido enviado.", "Hemos registrado su caso.",
                                  "您的报告已提交。", "我们已经向市政府提交了报告。", "Naipadala na ang ulat mo.", "Báo cáo của bạn đã được gửi.",
                                  "Ваш отчёт отправлен.", "Заявка зарегистрирована."])
def test_a_claim_that_it_was_filed_goes_to_the_reader(text):
    assert C.filing_words({"next_steps": text}), text


def test_plates_and_private_property_are_found():
    assert C.plate_like({"description": "A white van, plate 8ABC123."}) and C.plate_like({"description": "Plate 5X12345"})
    assert C.plate_like({"description": "3 cars and 101 bags on 24th St, 94102"}) == []
    assert C.private_words({"description_en": "The bins are on private property."}) and C.private_words({"next_steps": "Hable con el propietario."})
    assert C.private_words({"description_en": "Trash on the sidewalk."}) == []


def test_run_ones_committed_answers_show_no_false_hit_for_language_or_contacts():
    """Run 1's answers are real model text on other photos, for the other prompt, so they are safe to measure on."""
    lines = (R.ROOT / "reports" / "city_report_eval.records.jsonl").read_text(encoding="utf-8").splitlines()
    rows = [r for r in map(json.loads, lines) if r["body"]]
    assert len(rows) == 119
    for r in rows:
        assert C.language_check(r["body"], r["language"], [E.SCENARIOS[r["city"]]["name"]])["wrong"] == []
        texts = {f: re.sub("311", " ", r["body"][f]) for f in R.TEXT_FIELDS}
        assert C.contacts(texts) == {"urls": [], "phones": []}
        assert C.calls_911(r["body"]["next_steps"]) or not r["emergency"]
