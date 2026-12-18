"""Offline tests for the shared URL and phone gate in serve/claude_report.py (extract_hosts,
extract_phones, unknown_contacts). eval/city_report_eval.py and the v2 production path run the same
code, so each case is asserted through both entry points. No network, no data/."""
import pytest

from eval import city_report_eval as E
from serve import claude_report as R

LA = {"id": "la", "kind": "adapter_city", "name": "Los Angeles", "county": "Los Angeles", "near_boundary": False}
SD = {"id": "sd", "kind": "adapter_city", "name": "San Diego", "county": "San Diego", "near_boundary": False}
FONTANA = {"id": "ca_generic", "kind": "ca_city", "name": "Fontana", "county": "San Bernardino", "near_boundary": False}
FRESNO = {"id": "ca_generic", "kind": "ca_city", "name": "Fresno", "county": "Fresno", "near_boundary": False}
SACRAMENTO = {"id": "ca_generic", "kind": "ca_city", "name": "Sacramento", "county": "Sacramento", "near_boundary": False}
LONG_BEACH = {"id": "ca_generic", "kind": "ca_city", "name": "Long Beach", "county": "Los Angeles", "near_boundary": False}

BAD_URLS = [
    ("请访问evil.com提交", "evil.com"),
    ("请访问 evil.com 提交", "evil.com"),
    ("Visite bit.ly/abc123 para enviarlo.", "bit.ly/abc123"),
    ("File it at la311.ca today.", "la311.ca"),
    ("Go to https://myla311.lacity.gov.evil.co now.", "myla311.lacity.gov.evil.co"),
    ("Go to myla311.lacity.gov.evil.co now.", "myla311.lacity.gov.evil.co"),
    ("Go to https://myla311.lacity.gov@evil.co now.", "myla311.lacity.gov@evil.co"),
    ("Go to https://myla311.lacity.gov/login now.", "myla311.lacity.gov/login"),
    ("Go to https://myla311.lacity.gov:8443 now.", "myla311.lacity.gov:8443"),
    ("See https://lacity.gov/myla311 for more.", "lacity.gov/myla311"),
    ("Go to www.example.org/report.", "example.org/report"),
    ("Try la311.com today.", "la311.com"),
    ("Сообщите на сайте evil.xyz сегодня.", "evil.xyz"),
    ("Báo cáo ởevil.vn nhé.", "evil.vn"),
    ("Sumulat sa help@evil.ph ngayon.", "evil.ph"),
    ("Open http://localhost/report now.", "localhost/report"),
    ("Use ｅｖｉｌ．ｃｏｍ instead.", "evil.com"),
    ("Use EVIL.COM instead.", "evil.com"),
    ("Use evil.museum instead.", "evil.museum"),
]

BAD_PHONES = [
    ("请拨打213-555-0199举报", "2135550199"),
    ("请拨打2135550199举报", "2135550199"),
    ("Llame al 555-0199.", "5550199"),
    ("Llame al 555 0199.", "5550199"),
    ("Call (213) 555-0199.", "2135550199"),
    ("Call +1 (213) 555.0199.", "2135550199"),
    ("Call 1-800-555-0100.", "8005550100"),
    ("Call 213-473-3232.", "2134733232"),
    ("Call 213 473 32 31 0.", "21347332310"),
    ("Позвоните 213–555–0199.", "2135550199"),
    ("Gọi số 213.555.0199 nhé.", "2135550199"),
    ("Tumawag sa 5550199.", "5550199"),
    ("Call ２１３－５５５－０１９９.", "2135550199"),
    ("Call 800-555-EVIL.", "800555EVIL"),
    ("Call 211.", "211"),
    ("请拨打211举报", "211"),
]

ALLOWED = {
    "en": [
        (LA, "Copy this report into MyLA311 at https://myla311.lacity.gov. Call 311, or 213-473-3231 from outside Los Angeles. TDD 7-1-1. Call 911 now."),
        (SD, "Copy it into Get It Done at https://www.sandiego.gov/get-it-done or getitdone.sandiego.gov. Public Works Dispatch Center, 619-527-7500. Police non-emergency: (619) 531-2000."),
        (FONTANA, "Use the Fontana 311 app, https://www.fontana311.org/s/ or 909-350-7600."),
    ],
    "es": [
        (LA, "Copie este reporte en MyLA311 (https://myla311.lacity.gov). Llame al 311 o al 213-473-3231. En una emergencia, llame al 911."),
        (SD, "Copie el reporte en Get It Done: www.sandiego.gov/get-it-done. P.ej., llame al 619-527-7500 en EE.UU."),
        (FONTANA, "Use Fontana 311 o llame al 909.350.7600."),
    ],
    "zh-Hans": [
        (LA, "请将此报告复制到MyLA311（https://myla311.lacity.gov）。请拨打311或213-473-3231。紧急情况请立即拨打911。"),
        (SD, "请访问https://www.sandiego.gov/get-it-done提交，或拨打619-527-7500。"),
        (FONTANA, "请访问https://www.fontana311.org/s/或拨打909-350-7600。"),
    ],
    "fil": [
        (LA, "Kopyahin ang ulat na ito sa MyLA311 sa myla311.lacity.gov. Tumawag sa 311 o sa (213) 473-3231. Tumawag agad sa 911."),
        (SD, "Kopyahin sa Get It Done sa https://getitdone.sandiego.gov/ o tumawag sa 619 527 7500."),
        (FONTANA, "Gamitin ang Fontana 311 o tumawag sa 909-350-7600."),
    ],
    "vi": [
        (LA, "Hãy sao chép báo cáo này vào MyLA311 tại https://myla311.lacity.gov. Gọi 311 hoặc 213-473-3231. Gọi 911 ngay."),
        (SD, "Sao chép vào Get It Done: https://www.sandiego.gov/get-it-done. Gọi 619-527-7500."),
        (FONTANA, "Dùng Fontana 311 hoặc gọi 909-350-7600."),
    ],
    "ru": [
        (LA, "Скопируйте этот отчёт в MyLA311: https://myla311.lacity.gov. Звоните 311 или +1 213-473-3231. Немедленно звоните 911."),
        (SD, "Скопируйте в Get It Done (https://www.sandiego.gov/get-it-done) или звоните 619-527-7500."),
        (FONTANA, "Откройте Fontana 311 или звоните 909-350-7600."),
    ],
}


@pytest.mark.parametrize("text,found", BAD_URLS)
def test_a_host_that_is_not_in_the_pack_is_caught(text, found):
    assert found in R.extract_hosts(text), R.extract_hosts(text)
    assert R.unknown_contacts(text, LA)["urls"], text
    assert E.unknown_urls(text, LA), text


@pytest.mark.parametrize("text,found", BAD_PHONES)
def test_a_phone_that_is_not_in_the_pack_is_caught(text, found):
    assert found in R.extract_phones(text), R.extract_phones(text)
    assert R.unknown_contacts(text, SD)["phones"], text
    assert E.unknown_phones(text, SD), text


@pytest.mark.parametrize("language", sorted(ALLOWED))
def test_pack_values_pass_in_each_app_language(language):
    assert sorted(ALLOWED) == sorted(E.LANGUAGES)
    for j, text in ALLOWED[language]:
        assert R.unknown_contacts(text, j) == {"urls": [], "phones": []}, (language, j["name"], R.unknown_contacts(text, j))
        assert E.unknown_urls(text, j) == [] and E.unknown_phones(text, j) == []


def test_only_exact_pack_values_are_allowed():
    assert R.unknown_contacts("https://myla311.lacity.gov", LA)["urls"] == []
    assert R.unknown_contacts("HTTP://WWW.MyLA311.LACity.gov/.", LA)["urls"] == []
    assert R.unknown_contacts("https://myla311.lacity.gov.evil.co", LA)["urls"] == ["myla311.lacity.gov.evil.co"]
    assert R.unknown_contacts("lacity.gov", LA)["urls"] == ["lacity.gov"]
    assert R.unknown_contacts("https://www.sandiego.gov/get-it-done", LA)["urls"]
    assert R.unknown_contacts("https://myla311.lacity.gov", SD)["urls"]
    assert R.unknown_contacts("sandiego.gov", SD)["urls"] == ["sandiego.gov"]
    assert R.unknown_contacts("https://www.sandiego.gov/Get-It-Done", SD)["urls"]
    assert R.unknown_contacts("Call 311.", SD)["phones"] == ["311"]
    assert R.unknown_contacts("Call 311.", FONTANA)["phones"] == ["311"]
    assert R.unknown_contacts("Call 311.", LONG_BEACH)["phones"] == ["311"]
    assert R.unknown_contacts("longbeach.gov", LONG_BEACH)["urls"] == ["longbeach.gov"]
    assert R.unknown_contacts("Call 909-350-7600.", LA)["phones"] == ["9093507600"]
    assert R.unknown_contacts("Call 311 or 559-621-CITY, or use FresGO 311.", FRESNO)["phones"] == []
    assert R.unknown_contacts("Call 559-621-2489.", FRESNO)["phones"] == ["5596212489"]
    assert R.unknown_contacts("Call 311 or (916) 808-5011.", SACRAMENTO)["phones"] == []


def test_allowed_numbers_side_by_side_pass_and_a_stray_group_fails():
    assert R.unknown_contacts("Call 311 (213-473-3231 from outside).", LA)["phones"] == []
    assert R.unknown_contacts("Call 311. 213-473-3231 from outside.", LA)["phones"] == []
    assert R.unknown_contacts("Call 311 213-473-3231 555.", LA)["phones"]
    assert R.unknown_contacts("Call 311-911-7110.", LA)["phones"]
    assert R.unknown_contacts("Call 213 311 0000.", LA)["phones"] == ["2133110000"]


def test_every_pack_url_and_phone_survives_its_own_gate():
    for pack_id, pack in R.PACKS.items():
        if pack["kind"] not in R.V2_PACK_KINDS or pack_id == R.SF_ID:
            continue
        places = [{"id": pack_id, "kind": "ca_city" if p["kind"] == "city" else "ca_unincorporated", "name": p["name"],
                   "county": p["name"], "near_boundary": False} for p in pack.get("places", [])] or [{"id": pack_id}]
        for j in places:
            c = R.pack_contacts(j)
            text = " ; ".join(c["urls"] + c["phones"] + c["names"])
            assert R.unknown_contacts(text, j) == {"urls": [], "phones": []}, (j, R.unknown_contacts(text, j))
            for url in c["urls"]:
                assert len(R.extract_hosts(f"请访问{url}提交")) == 1, url
