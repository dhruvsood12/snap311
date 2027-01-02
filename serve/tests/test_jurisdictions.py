"""The jurisdiction packs in contracts/jurisdictions/ follow contracts/jurisdiction.schema.json, cover the 17
labels, link only to https pages on known official hosts, and the V2 response fields stay optional."""
import hashlib
import importlib.util
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from jsonschema import Draft202012Validator

from serve.tests import test_contracts

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "contracts"
EXAMPLES = CONTRACTS / "examples"
PACK_DIR = CONTRACTS / "jurisdictions"
PACK_VERSIONS = CONTRACTS / "pack_versions.json"
PACK_IDS = ["sf", "la", "sd", "ca_generic", "caltrans"]
ADAPTER_IDS = ["sf", "la", "sd"]
GROUPS = {"streets", "traffic", "water_sewer", "cleanliness", "other"}
STORES = {"apps.apple.com", "itunes.apple.com", "play.google.com"}
ALLOWED_HOSTS = {
    "sf": {"sf311.org", "data.sf.gov"},
    "la": {"myla311.lacity.gov", "lacity.gov", "data.lacity.org"} | STORES,
    "sd": {"www.sandiego.gov", "getitdone.sandiego.gov", "data.sandiego.gov", "seshat.datasd.org"} | STORES,
    "caltrans": {"csr.dot.ca.gov", "www.chp.ca.gov"},
    "ca_generic": {
        "dof.ca.gov", "311.sanjoseca.gov", "iframe.publicstuff.com", "www.cityofsacramento.gov", "www.oaklandca.gov",
        "www.riversideca.gov", "www.cityofirvine.gov", "santa-ana.gov", "santaclarita.gov", "www.sanbernardino.gov",
        "www.modestogov.com", "www.fontana311.org", "moval.org", "report.ontarioca.gov",
        "ggcity.org", "www.roseville.ca.gov", "www.salinas.gov", "www.coronaca.gov",
        "escondidoca.citysourced.com", "aca-prod.accela.com", "www.cityofpasadena.net", "seeclickfix.com",
        "survey123.arcgis.com", "app.govoutreach.com", "sjcdpw.public.311service.com",
        "berkeleyca.gov", "www.alamedacountyca.gov", "alpinecountyca.gov", "www.countyofcolusaca.gov",
        "www.co.del-norte.ca.us", "humboldtgov.org", "publicworks.imperialcounty.org", "www.inyocounty.us",
        "lacounty.gov", "mariposacounty.gov", "monocounty.ca.gov", "myoceservices.ocgov.com", "plumascounty.us",
        "rivco.gov", "sacdot.saccounty.gov", "dpw.sbcounty.gov", "www.sandiegocounty.gov", "www.sf.gov",
        "www.smcgov.org", "sierracounty.ca.gov", "www.siskiyoucounty.gov", "www.solanocounty.gov",
        "sonomacounty.gov", "yuba.org",
    },
}
NOT_HANDLED = {
    "sf": set(),
    "la": {"abandoned_vehicle", "blocking_driveway", "parked_on_sidewalk", "sewer_vent_cover"},
    "sd": {"blocked_sidewalk", "illegal_posting", "sewer_flooding", "sewer_vent_cover"},
}
LA_LINK_ONLY = {"encampment", "sidewalk_defect", "curb_ramp_defect"}
FOUR_PROBLEMS = {"pothole", "streetlight", "graffiti", "dumping"}
NEW_EXAMPLES = {
    "context.response.la.json": "context.response.schema.json",
    "context.response.ca_generic.json": "context.response.schema.json",
    "report.response.la.json": "report.response.schema.json",
    "health.response.json": "health.response.schema.json",
}
OLD_EXAMPLES = {
    "context.response.json": "context.response.schema.json",
    "report.response.json": "report.response.schema.json",
}
V2_FIELDS = ["jurisdiction", "request_type", "filing", "pack_version"]
client = test_contracts.client


def load(path):
    return json.loads(Path(path).read_text())


def pack(pack_id):
    return load(PACK_DIR / f"{pack_id}.json")


def schema_errors(doc, schema_name):
    return [e.message for e in Draft202012Validator(load(CONTRACTS / schema_name)).iter_errors(doc)]


def strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for value in node.values():
            yield from strings(value)
    elif isinstance(node, list):
        for value in node:
            yield from strings(value)


def urls(node):
    for text in strings(node):
        yield from re.findall(r"[a-z][a-z0-9+.-]*://[^\s,;)]+", text)


def builder():
    spec = importlib.util.spec_from_file_location("build_sf_pack", ROOT / "scripts" / "build_sf_pack.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


CLASSES = load(CONTRACTS / "categories.json")["classes"]
LABELS = {c["label"] for c in CLASSES}


def test_the_pack_folder_holds_exactly_the_known_packs():
    assert sorted(p.stem for p in PACK_DIR.glob("*.json")) == sorted(PACK_IDS)
    assert set(ALLOWED_HOSTS) == set(PACK_IDS)


@pytest.mark.parametrize("pack_id", PACK_IDS)
def test_pack_follows_the_schema(pack_id):
    doc = pack(pack_id)
    assert schema_errors(doc, "jurisdiction.schema.json") == []
    assert doc["id"] == pack_id


def test_the_pack_schema_is_a_valid_schema_and_refuses_unknown_fields():
    Draft202012Validator.check_schema(load(CONTRACTS / "jurisdiction.schema.json"))
    assert schema_errors({**pack("la"), "extra": 1}, "jurisdiction.schema.json")
    http = pack("la")
    http["channels"]["web"]["url"] = "http://myla311.lacity.gov"
    assert schema_errors(http, "jurisdiction.schema.json")
    assert schema_errors({**pack("caltrans"), "types": pack("la")["types"]}, "jurisdiction.schema.json")


@pytest.mark.parametrize("pack_id", ADAPTER_IDS)
def test_adapter_pack_places_every_label_exactly_once(pack_id):
    doc = pack(pack_id)
    assert doc["kind"] == "adapter_city"
    handled, refused = set(doc["types"]), set(doc["not_handled"])
    assert handled | refused == LABELS
    assert handled & refused == set()
    assert refused == NOT_HANDLED[pack_id]


@pytest.mark.parametrize("pack_id", ADAPTER_IDS)
def test_a_label_the_city_does_not_handle_points_to_its_general_channel(pack_id):
    doc = pack(pack_id)
    for label, entry in doc["not_handled"].items():
        assert entry["reason"] == "Not handled by this city's 311", label
        assert entry["redirect"]["url"] == doc["channels"]["web"]["url"], label
        numbers = {p["number"] for p in doc["channels"]["phone"]}
        assert entry["redirect"]["phone"] is None or entry["redirect"]["phone"] in numbers, label


def test_the_accepted_tiers_are_what_the_packs_say():
    la, sd = pack("la"), pack("sd")
    full_la = {label for label, t in la["types"].items() if t["live_check"] and t["fix_time"]}
    link_only_la = {label for label, t in la["types"].items() if not t["live_check"] and not t["fix_time"]}
    assert len(full_la) == 10 and link_only_la == LA_LINK_ONLY
    assert full_la | link_only_la == set(la["types"])
    assert len(sd["types"]) == 13 and all(t["live_check"] and t["fix_time"] for t in sd["types"].values())


def test_san_diego_lists_one_request_type_per_match_entry_read_from_the_evidence():
    evidence = load(ROOT / "docs" / "evidence" / "v2" / "sd_mapping_check.json")["per_label"]
    for label, entry in pack("sd")["types"].items():
        assert entry["match"] == evidence[label]["mapped"], label
        assert len(entry["request_type"]) == len(entry["match"]), label
        for name, m in zip(entry["request_type"], entry["match"]):
            if m["detail"] is not None:
                assert name == f"{m['service_name']} / {m['detail']}", label
            elif m["detail_prefix"] is not None:
                assert name == f"{m['service_name']} / {m['detail_prefix']} *", label
            else:
                assert name in (m["service_name"], f"{m['service_name']} (all details)"), label


def test_san_diego_curb_ramp_defect_names_each_get_it_done_detail_on_its_own_row_21():
    entry = pack("sd")["types"]["curb_ramp_defect"]
    assert entry["request_type"] == ["Pavement Maintenance / DAMAGED CURB",
                                     "Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE",
                                     "Sidewalk Repair Issue / Curb Maintenance"]
    assert [(m["service_name"], m["detail"], m["detail_prefix"]) for m in entry["match"]] == [
        ("Pavement Maintenance", "DAMAGED CURB", None),
        ("Pavement Maintenance", "CONCRETE CURB RAMPS REPAIR ISSUE", None),
        ("Sidewalk Repair Issue", "Curb Maintenance", None)]
    assert (entry["department"], entry["live_check"], entry["fix_time"]) == ([], True, True)


@pytest.mark.parametrize("pack_id", ["ca_generic", "caltrans"])
def test_a_pack_without_an_adapter_names_no_types(pack_id):
    doc = pack(pack_id)
    assert doc["live_check"] is None and doc["types"] == {} and doc["not_handled"] == {}


def test_generic_places_have_a_link_only_where_one_was_confirmed():
    places = pack("ca_generic")["places"]
    names = [(p["kind"], p["name"]) for p in places]
    assert len(names) == len(set(names))
    assert sum(1 for p in places if p["kind"] == "county") == 58
    for p in places:
        if p["web"] is None:
            assert (p["phone"], p["app"], p["verified_on"], p["verification"]) == (None, None, None, None), p["name"]
        else:
            assert p["verification"] in ("page_read", "curl_ok", "read_from_official_page") and p["verified_on"], p["name"]
        assert (p["fips"] is not None) == (p["kind"] == "county"), p["name"]
    assert not any(p["name"] in ("San Francisco", "Los Angeles", "San Diego") for p in places if p["kind"] == "city")


UNREAD_LINKS = {
    ("city", name) for name in ("Escondido", "Fontana", "Fresno", "Garden Grove", "Irvine", "Pasadena", "Riverside", "Sacramento",
                                "Salinas", "San Bernardino", "Santa Ana", "Santa Clarita", "Torrance", "Vallejo", "Victorville")
} | {
    ("county", name) for name in ("Alameda", "Alpine", "Colusa", "Del Norte", "Humboldt", "Imperial", "Inyo", "Los Angeles",
                                  "Mariposa", "Mono", "Orange", "Plumas", "Riverside", "San Bernardino", "San Diego", "San Francisco",
                                  "San Mateo", "Sierra", "Siskiyou", "Solano", "Sonoma", "Yuba")
}
READ_PHONES = {("city", "Pasadena"): "626-744-7311", ("city", "Sacramento"): "311; (916) 808-5011 if outside city limits",
               ("city", "San Bernardino"): "909-998-2000"}


def test_a_link_needs_its_record_and_only_the_ones_from_before_the_rule_lack_it():
    """The app opens a link only with takes: a page someone read, which names at least two of the four kinds of problem
    and offers a way to report online. UNREAD_LINKS is what the pack held before the rule. It may only shrink: a new
    link needs takes."""
    places = pack("ca_generic")["places"]
    read = {(p["kind"], p["name"]): p for p in places if p.get("takes")}
    assert len(read) == 12
    for key, p in read.items():
        assert p["web"].startswith("https://") and p["verified_on"] == "2026-12-23" and p["verification"] == "page_read", key
        assert len(set(p["takes"])) >= 2 and set(p["takes"]) <= FOUR_PROBLEMS, key
        assert p["phone"] is None, key
    assert {(p["kind"], p["name"]) for p in places if p["web"] and not p.get("takes")} == UNREAD_LINKS


def test_every_phone_number_says_what_its_line_is_for_and_names_the_page_that_says_so():
    """A number stays only if a city page that someone read says that the line takes street reports (#313). A new one
    goes into READ_PHONES with its page in the place's note. Santa Clarita's was the Sheriff's."""
    places = pack("ca_generic")["places"]
    assert {(p["kind"], p["name"]): p["phone"] for p in places if p["phone"] is not None} == READ_PHONES
    for p in places:
        assert ("phone_line" in p) == (p["phone"] is not None), p["name"]
        if p["phone"] is not None:
            assert "pothole" in p["phone_line"] and re.search(r"phone line read on \d{4}-\d{2}-\d{2} at https://", p["note"]), p["name"]


@pytest.mark.parametrize("why, change", [
    ("a page that named one kind of problem", {"takes": ["graffiti"]}),
    ("a kind of problem that is not one of the four", {"takes": ["graffiti", "noise"]}),
    ("a record with no link", {"web": None}),
    ("a record with no day it was read", {"verified_on": None}),
    ("a record of a link that only answered a check", {"verification": "curl_ok"}),
    ("an http link", {"web": "http://crmweb.riversideca.gov/"}),
    ("a line with no number", {"phone_line": "Police non-emergency"}),
    ("a number that doesn't say what it is for", {"phone": "510-555-0100"}),
    ("a number with an empty line", {"phone": "510-555-0100", "phone_line": ""}),
    ("a number with a blank line", {"phone": "510-555-0100", "phone_line": "  "}),
])
def test_the_pack_schema_refuses_a_thin_record(why, change):
    doc = pack("ca_generic")
    oakland = next(p for p in doc["places"] if p["name"] == "Oakland")
    assert schema_errors(doc, "jurisdiction.schema.json") == []
    oakland.update(change)
    assert schema_errors(doc, "jurisdiction.schema.json"), why


def test_the_pack_schema_takes_a_number_that_says_what_its_line_is_for():
    doc = pack("ca_generic")
    next(p for p in doc["places"] if p["name"] == "Oakland").update({"phone": "510-555-0100", "phone_line": "311, for potholes"})
    assert schema_errors(doc, "jurisdiction.schema.json") == []


def test_the_pack_schema_refuses_page_read_without_what_the_page_takes():
    doc = pack("ca_generic")
    del next(p for p in doc["places"] if p["name"] == "Oakland")["takes"]
    assert schema_errors(doc, "jurisdiction.schema.json")


@pytest.mark.parametrize("pack_id", PACK_IDS)
def test_every_url_is_https_on_an_allowed_host(pack_id):
    found = list(urls(pack(pack_id)))
    assert found
    for url in found:
        assert url.startswith("https://"), url
        assert urlsplit(url).hostname in ALLOWED_HOSTS[pack_id], url


@pytest.mark.parametrize("pack_id", PACK_IDS)
def test_pack_text_has_no_em_dash_and_no_unverified_marker(pack_id):
    text = (PACK_DIR / f"{pack_id}.json").read_text()
    assert chr(0x2014) not in text and "UNVERIFIED" not in text


def test_work_groups_cover_the_17_labels_with_the_five_groups():
    groups = load(CONTRACTS / "work_groups.json")
    assert len(LABELS) == 17
    assert set(groups["labels"]) == LABELS
    assert {g["id"] for g in groups["groups"]} == GROUPS
    assert set(groups["labels"].values()) == GROUPS


def test_sf_pack_is_what_the_builder_writes():
    module = builder()
    assert (PACK_DIR / "sf.json").read_text() == module.render()
    assert pack("sf") == module.build()


def test_sf_pack_agrees_with_categories():
    types = pack("sf")["types"]
    assert set(types) == LABELS
    for c in CLASSES:
        entry = types[c["label"]]
        assert entry["department"] == [c["primary_agency"]], c["label"]
        assert entry["match"] == c["sf311_filter"], c["label"]
        for name in entry["request_type"]:
            for part in name.split(" / "):
                assert f"'{part}'" in c["sf311_filter"], (c["label"], part)


@pytest.mark.parametrize("example,schema_name", sorted(NEW_EXAMPLES.items()))
def test_new_examples_follow_their_schemas(example, schema_name):
    assert schema_errors(load(EXAMPLES / example), schema_name) == []


@pytest.mark.parametrize("example,schema_name", sorted(OLD_EXAMPLES.items()))
def test_v1_examples_still_follow_their_schemas_without_the_new_fields(example, schema_name):
    doc = load(EXAMPLES / example)
    assert not set(V2_FIELDS) & set(doc)
    assert schema_errors(doc, schema_name) == []


@pytest.mark.parametrize("schema_name", ["context.response.schema.json", "report.response.schema.json"])
def test_the_new_response_fields_are_optional_and_the_same_in_both_schemas(schema_name):
    schema = load(CONTRACTS / schema_name)
    assert not set(V2_FIELDS) & set(schema["required"])
    other = load(CONTRACTS / "context.response.schema.json")
    for field in V2_FIELDS:
        assert schema["properties"][field] == other["properties"][field], field
    assert set(schema["properties"]["request_type"]["properties"]["authority_group"]["enum"]) == GROUPS


def test_request_schemas_did_not_gain_the_new_fields():
    request = load(CONTRACTS / "report.request.schema.json")
    assert not set(V2_FIELDS) & set(request["properties"])


def test_examples_quote_their_pack():
    la, groups = pack("la"), load(CONTRACTS / "work_groups.json")["labels"]
    for name in ("context.response.la.json", "report.response.la.json"):
        doc = load(EXAMPLES / name)
        label = doc.get("label") or doc["category"]
        entry = la["types"][label]
        assert doc["jurisdiction"]["id"] == "la" and doc["pack_version"] == la["pack_version"]
        assert doc["request_type"]["name"] in entry["request_type"]
        assert doc["request_type"]["department"] in entry["department"]
        assert doc["request_type"]["authority_group"] == groups[label]
        assert doc["request_type"]["live_check"] is entry["live_check"]
        assert doc["filing"]["url"] == la["channels"]["web"]["url"]
    generic = load(EXAMPLES / "context.response.ca_generic.json")
    place = next(p for p in pack("ca_generic")["places"] if p["name"] == generic["jurisdiction"]["name"])
    assert generic["request_type"] is None
    assert generic["pack_version"] == pack("ca_generic")["pack_version"]
    assert generic["filing"] == {"name": place["name"], "url": None, "phone": None, "app": None, "verified_on": None}
    assert set(load(EXAMPLES / "health.response.json")["jurisdictions"]) == set(PACK_IDS)


def test_health_today_follows_the_health_schema(client):
    assert schema_errors(client.get("/health").json(), "health.response.schema.json") == []


def content_hash(doc):
    canonical = json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def test_the_version_table_lists_exactly_the_packs():
    assert sorted(load(PACK_VERSIONS)) == sorted(PACK_IDS)


def version_problem(pack_id, doc, table):
    now = {"pack_version": doc["pack_version"], "sha256": content_hash(doc)}
    was = table.get(pack_id)
    if was == now:
        return None
    if was is not None and was["pack_version"] == now["pack_version"]:
        return (f"{pack_id}.json changed but its pack_version is still {now['pack_version']}. Bump pack_version first, "
                "then run this again for the entry to record.")
    return f"Record this in contracts/pack_versions.json: {json.dumps({pack_id: now})[1:-1]}"


@pytest.mark.parametrize("pack_id", PACK_IDS)
def test_a_pack_matches_its_recorded_version_and_content(pack_id):
    problem = version_problem(pack_id, pack(pack_id), load(PACK_VERSIONS))
    if problem:
        pytest.fail(problem, pytrace=False)


def recorded(doc):
    return {"pack_version": doc["pack_version"], "sha256": content_hash(doc)}


def test_changed_content_under_the_same_version_asks_for_a_bump_and_offers_no_entry():
    doc = pack("sd")
    table = {"sd": recorded(doc)}
    assert version_problem("sd", doc, table) is None
    changed = dict(doc, name=doc["name"] + " changed")
    problem = version_problem("sd", changed, table)
    assert "bump pack_version" in problem.lower()
    assert content_hash(changed) not in problem and "sha256" not in problem


@pytest.mark.parametrize("table", [{}, {"sd": {"pack_version": "0.9.0", "sha256": "0" * 64}}],
                         ids=["new-pack", "bumped"])
def test_a_new_or_bumped_pack_is_told_exactly_what_to_paste(table):
    doc = pack("sd")
    problem = version_problem("sd", doc, table)
    assert problem is not None
    entry = problem.split(": ", 1)[1]
    assert entry.startswith('"sd": {') and entry.endswith("}") and not entry.endswith("}}")
    assert json.loads("{" + entry + "}") == {"sd": recorded(doc)}


def test_the_content_hash_ignores_layout_and_key_order_and_sees_every_value():
    doc = pack("sd")
    reordered = json.loads(json.dumps(dict(reversed(list(doc.items()))), indent=8))
    assert content_hash(reordered) == content_hash(doc)
    changed = json.loads(json.dumps(doc))
    changed["channels"]["phone"][0]["number"] += "0"
    assert content_hash(changed) != content_hash(doc)


def unknown_reports_for(doc):
    bad = []
    for line in doc["channels"]["phone"]:
        marked = line.get("reports_for", "all")
        if marked != "all" and not (isinstance(marked, list) and set(marked) <= LABELS):
            bad.append((line["label"], marked))
    return bad


@pytest.mark.parametrize("pack_id", PACK_IDS)
def test_reports_for_names_only_real_labels(pack_id):
    assert unknown_reports_for(pack(pack_id)) == []


@pytest.mark.parametrize("marked,ok", [
    ("all", True), (["tree_issue", "graffiti"], True), (["tree_isue"], False), (["tree_issue", "all"], False),
    ("tree_issue", False), ("some", False), (None, False)])
def test_the_reports_for_check_refuses_anything_but_all_or_real_labels(marked, ok):
    doc = {"channels": {"phone": [{"label": "Line", "number": "1", "reports_for": marked}]}}
    assert (unknown_reports_for(doc) == []) is ok
