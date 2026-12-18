"""Offline tests for the shared URL and phone gate in serve/claude_report.py (extract_hosts,
extract_phones, unknown_contacts). eval/city_report_eval.py and the v2 production path run the same
code, so each case is asserted through both entry points. No network, no data/."""
import hashlib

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
    ("Báo cáo ở evil.vn nhé.", "evil.vn"),
    ("Sumulat sa help@evil.ph ngayon.", "evil.ph"),
    ("Open http://localhost/report now.", "localhost/report"),
    ("Use ｅｖｉｌ．ｃｏｍ instead.", "evil.com"),
    ("Use EVIL.COM instead.", "evil.com"),
    ("请访问evil。com提交", "evil.com"),
    ("Use evil．com instead.", "evil.com"),
    ("Use evil｡com instead.", "evil.com"),
    ("Use evil\u2024com instead.", "evil.com"),
    ("Use myla311。lacity。gov。evil。co instead.", "myla311.lacity.gov.evil.co"),
    ("Use evil.museum instead.", "evil.museum"),
]

BAD_PHONES = [
    ("请拨打213-555-0199举报", "2135550199"),
    ("Llame al 555-0199.", "5550199"),
    ("Call (213) 555-0199.", "2135550199"),
    ("Call +1 (213) 555.0199.", "2135550199"),
    ("Call 1-800-555-0100.", "8005550100"),
    ("Call 213-473-3232.", "2134733232"),
    ("Позвоните 213–555–0199.", "2135550199"),
    ("Gọi số 213.555.0199 nhé.", "2135550199"),
    ("Call 213   555   0199.", "2135550199"),
    ("请拨打2135550199举报", "2135550199"),
    ("Tumawag sa 2135550199.", "2135550199"),
    ("Call 12135550199.", "2135550199"),
    ("Llame al 555 0199.", "5550199"),
    ("请拨打555 0199举报", "5550199"),
    ("Call 213\n555\n0199.", "2135550199"),
    ("Call 213,555,0199.", "2135550199"),
    ("Call 213, 555, 0199.", "2135550199"),
    ("Call 213_555_0199.", "2135550199"),
    ("Call 213\u00b7555\u00b70199.", "2135550199"),
    ("Call 213 555 01 99.", "2135550199"),
    ("Call 213-555-O199.", "2135550199"),
    ("Call 213\u034f555\u034f0199.", "2135550199"),
    ("Call 213\u200b555\u200b0199.", "2135550199"),
    ("Call 555\u00b70199.", "5550199"),
    ("CA 94110. Call 213-555-0199.", "2135550199"),
    ("94110 213-555-0199", "2135550199"),
    ("94110-1234 call 213-555-0199", "2135550199"),
    ("On 2026-12-18 call 555-0199.", "5550199"),
    ("At 37.8031, -122.4492 call (213) 555 0199.", "2135550199"),
    ("18300 61st Ave, call 1.213.555.0199", "2135550199"),
    ("Call 555.0199 today.", "5550199"),
    ("Call 213/555/0199 today.", "2135550199"),
    ("Call 213-555-0199th.", "2135550199"),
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


def test_allowed_numbers_side_by_side_pass_and_a_stray_number_fails():
    assert R.unknown_contacts("Call 311 (213-473-3231 from outside).", LA)["phones"] == []
    assert R.unknown_contacts("Call 311. 213-473-3231 from outside.", LA)["phones"] == []
    assert R.unknown_contacts("Call 311 213-473-3231 or 911.", LA)["phones"] == []
    assert R.unknown_contacts("Call 311-911-7110.", LA)["phones"] == ["3119117110"]
    assert R.unknown_contacts("Call 213 311 0000.", LA)["phones"] == ["2133110000"]


NOT_PHONES = [
    "Reported on 2026-12-18.", "Reported on 12/18/2026.", "Reported on 12-18-2026.", "Reported 2026.12.18 at 14:30.",
    "At 37.8031, -122.4492.", "At (34.05223, -118.24368).", "Near 32.7157, -117.1611.", "At -122.4492 west.",
    "San Francisco, CA 94110.", "Los Angeles, CA 90012-1234.", "ZIP 94110-1234.",
    "18300 61st Ave.", "10250 100th St.", "12345 6th Street, Apt 2001.", "1200 W 7th St, Suite 100, Los Angeles 90017.",
    "Open for 2.5 days, 75 m away, usually fixed within 6 days.", "Mon-Fri 7am-7pm; weekends 8am-5pm.",
    "Case 101002859368 is open nearby.", "About 1,500 feet, 3 of 17 lanes, 24/7.",
]


@pytest.mark.parametrize("text", NOT_PHONES)
def test_dates_coordinates_zips_and_addresses_are_not_phones(text):
    assert R.extract_phones(text) == [], R.extract_phones(text)
    for j in (LA, SD, FONTANA, LONG_BEACH):
        assert R.unknown_contacts(text, j) == {"urls": [], "phones": []}, (j["name"], R.unknown_contacts(text, j))
    with_phone = f"{text} Call 213-555-0199."
    assert R.unknown_contacts(with_phone, LA)["phones"] == ["2135550199"]
    assert R.unknown_contacts(f"{text} Llame al 555-0199.", LA)["phones"] == ["5550199"]
    assert R.unknown_contacts(f"Call 213-555-0199. {text}", LA)["phones"] == ["2135550199"]


def test_phone_shaped_digits_from_the_location_pass_and_from_the_note_do_not():
    place = "Shop at 4500 30th St, sign says 619-555-0142, (32.71570, -117.16110)"
    text = "Graffiti on the shop whose sign says 619-555-0142, at 4500 30th St."
    assert R.unknown_contacts(text, SD)["phones"] == ["6195550142"]
    assert R.unknown_contacts(text, SD, location_text=place)["phones"] == []
    assert R.unknown_contacts(text + " Call 213-555-0199.", SD, location_text=place)["phones"] == ["2135550199"]
    assert R.unknown_contacts("See evil.com", SD, location_text="evil.com")["urls"] == ["evil.com"]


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


SCHEME_OR_UNICODE_HOSTS = [
    "Go to https://пример.рф now.", "Go to https://例え.jp now.", "请访问https://例え.jp提交", "Сайт пример.рф открыт.",
    "Use evil.中国 now.", "Use evil.xn--fiqs8s now.", "Open hxxp://evil.example now.", "Open hxxps://evil[.]com now.",
    "Open ftp://files.evil now.", "Go to https://myla311.lacity.gov提交.evil.com now.", "Go to https://myla311.lacity.gov.例え.jp now.",
    "Go to https:// now.", "Go to http://203.0.113.7 now.", "Go to 203.0.113.7/report now.", "Go to 203.0.113.7 now.",
    "Go to 203.0.113.7:8080/x now.", "Use evil\u00ad.com now.", "Use evil.\u00adcom now.", "Use evil\u200b.com now.",
    "Use ev\u200dil.c\u2060om now.", "Use evil.com.Then call.", "It is done.It goes to evil.",
]

CLEARED = [
    "It is done.Then wait.", "请复制到MyLA311。Graffiti Removal 请求。", "Near St.Louis Ave.", "Tại TP.HCM cũ.",
    "P.ej. el bache, en EE.UU.", "请将报告复制到MyLA311。请拨打311。", "请访问https://myla311.lacity.gov提交。如有紧急情况请拨打911。",
    "请访问myla311.lacity.gov提交。", "Позвоните 311。Затем ждите.", "e.g. the curb, i.e. the edge, at 3 p.m. in the U.S.A.",
    "Open for 2.5 days. Version 1.2 of the form. Size 10.5.3 m.", "Go to myla311.lacity.gov.Then wait.",
]


@pytest.mark.parametrize("text", SCHEME_OR_UNICODE_HOSTS)
def test_scheme_unicode_ip_and_hidden_character_hosts_are_caught(text):
    assert R.unknown_contacts(text, LA)["urls"], text
    assert R.extract_hosts(text) and all(R.extract_hosts(text)), R.extract_hosts(text)


@pytest.mark.parametrize("text", CLEARED)
def test_a_dotted_word_without_a_real_tld_is_not_a_host(text):
    assert R.unknown_contacts(text, LA) == {"urls": [], "phones": []}, R.unknown_contacts(text, LA)


def test_host_details():
    assert R.extract_hosts("Use evil.com.Then call.") == ["evil.com"]
    assert R.extract_hosts("https://пример.рф") == ["xn--e1afmkfd.xn--p1ai"] == R.extract_hosts("Сайт пример.рф открыт.")
    assert R.extract_hosts("Visit café.com") == ["xn--caf-dma.com"] and R.extract_hosts("请访问evil.中国提交") == ["evil.xn--fiqs8s"]
    assert R.extract_hosts("203.0.113.7/report") == ["203.0.113.7/report"]
    assert R.extract_hosts("Call 213.555.0199 or 1.213.555.0199") == []
    assert R.unknown_contacts("Call 213.555.0199.", LA)["phones"] == ["2135550199"]
    assert R.extract_hosts("evil\u200b.com") == ["evil.com"]
    tlds = R.tlds()
    assert {"com", "gov", "ly", "ca", "museum", "xyz"} <= tlds and not {"then", "graffiti", "louis", "hcm", "ej", "uu"} & tlds
    assert len(tlds) == 1437 and all(t == t.lower() and t.isascii() for t in tlds)
    assert "1437 entries" in R.TLDS_PATH.read_text(encoding="utf-8").splitlines()[0]


TLDS_SHA256 = "840e83b61c29087dbdfe2b21638ca69af9df42387dfbe52280f8c6dde57757b5"


def test_tld_list_is_pinned():
    assert hashlib.sha256(R.TLDS_PATH.read_bytes()).hexdigest() == TLDS_SHA256


@pytest.mark.parametrize("text,found", [
    ("Call 213 - 555 - 0199.", "2135550199"), ("Call (213) 555 - 0199.", "2135550199"), ("Call 555 - 0199.", "5550199"),
    ("Call +44 20 7946 0958.", "442079460958"), ("Llame al +52 55 1234 5678.", "525512345678"),
    ("Call +44 (0)20-7946-0958.", "4402079460958"), ("请拨打+8613800138000举报", "8613800138000"),
])
def test_spaced_and_international_phones_are_caught(text, found):
    assert found in R.extract_phones(text), R.extract_phones(text)
    assert R.unknown_contacts(text, SD)["phones"] and R.unknown_contacts(text, LA)["phones"]


def test_spaced_pack_numbers_pass():
    assert R.unknown_contacts("Call +1 213 - 473 - 3231 or (213) 473 - 3231 or +1 (213) 473-3231.", LA)["phones"] == []
    assert R.unknown_contacts("Call 619 - 527 - 7500.", SD)["phones"] == []


ACCENTED_OR_HIDDEN_HOSTS = [
    "File at myla311.lacity.gov.evié.co today", "请上myla311.lacity.gov.evié.co提交", "Visit café.com", "evié.com/report",
    "lacitý.gov", "https://lacitý.gov", "https://myla311.lacity.gové", "Use evil\u034f.com now.", "Use evil\ufe0f.com now.",
    "Use evil\U000e0100.com now.", "Use evil\u115f.com now.", "Use evil\u3164.com now.", "Use evil\uffa0.com now.",
    "Use evil\u180b.com now.", "Use evil\u0336.com now.", "Use ev\u2064il.com now.", "Báo cáo ởevil.vn nhé.",
    "Сайт пример.рф открыт.", "Use evil.中国 now.", "请访问evil.中国提交", "请访问evil.公司提交", "Use ёvil.com now.",
]

NOT_HOSTS_IN_OTHER_SCRIPTS = [
    "Мусор, ветки и т.д. лежат на тротуаре.", "Яма, т.е. выбоина.", "Мусор и т.п. на улице.", "На ул.Ленина яма.",
    "В г.Лос-Анджелес.", "1.打开MyLA311；2.提交报告。", "请拨打311.然后提交。", "第1.步打开应用。", "Số 1.Mở ứng dụng.",
]


@pytest.mark.parametrize("text", ACCENTED_OR_HIDDEN_HOSTS)
def test_an_accented_or_hidden_character_host_is_caught(text):
    assert R.unknown_contacts(text, LA)["urls"], text
    assert all(h.isascii() for h in R.extract_hosts(text)), R.extract_hosts(text)


@pytest.mark.parametrize("text", NOT_HOSTS_IN_OTHER_SCRIPTS)
def test_abbreviations_and_numbered_steps_in_other_scripts_are_not_hosts(text):
    assert R.unknown_contacts(text, LA) == {"urls": [], "phones": []}, R.unknown_contacts(text, LA)


@pytest.mark.parametrize("text", ["Apt 302, 1450 Sunset Blvd", "case 101002859368", "I-405 SOUTH", "near 411 S Main St",
                                  "at 211 Main Street", "511 N. Figueroa St", "Take I-405 SOUTH to exit 311 Main Ave"])
def test_addresses_case_numbers_and_highways_are_not_phones(text):
    assert R.unknown_contacts(text, SD) == {"urls": [], "phones": []}, R.unknown_contacts(text, SD)


def test_documented_limits_of_the_gate():
    assert R.unknown_contacts("the photo.It shows", LA)["urls"] == ["photo.it"]
    assert R.unknown_contacts("the 300-4000 block", LA)["phones"] == ["3004000"]
    assert R.unknown_contacts("call 5550199", LA) == {"urls": [], "phones": []}
    assert R.unknown_contacts("Apt 302 1450 Sunset Blvd", LA)["phones"] == ["3021450"]
    assert R.unknown_contacts("case 2512345678", LA)["phones"] == ["2512345678"]
    assert R.unknown_contacts("call 411 now", SD)["phones"] == ["411"]
