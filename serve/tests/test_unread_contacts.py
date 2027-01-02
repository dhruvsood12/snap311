"""No answer of the server carries a link that nobody has read a page for, or any phone number or app outside the three
cities. The generic pack (contracts/jurisdictions/ca_generic.json) lists them. The links and apps come from the first
link check, and they stay in the file because the report writer's evaluation builds two of its places' prompts from it.
The app's half is in mobile/scripts/unread.test.mjs."""
import json
from types import SimpleNamespace

import pytest

from serve import context as C
from serve import packs
from serve.geo import resolver
from serve.geo.resolver import Jurisdiction
from serve.tests.test_contracts import validate
from serve.tests.test_report_wiring import NOT_YET, R, api, body, city, fresh_resolver, made, spies

PLACES = packs.PACKS["ca_generic"]["places"]
LABELS = sorted(packs.WORK_GROUPS)
ANY_FLAG = ["", "la,sd,ca_generic,sf"]


def contacts(place):
    """What must stay on the server: the link unless the place has takes, and every phone number and app name."""
    link = None if place.get("takes") else place["web"]
    return [value for value in (link, place["phone"], place["app"]) if value]


def where(place):
    a_city = place["kind"] == "city"
    return Jurisdiction("ca_generic", "ca_city" if a_city else "ca_unincorporated", place["name"], place["name"], False, None,
                        place["fips"])


def key(place):
    return f"{place['kind']}-{place['name']}"


def test_the_pack_still_lists_contacts_that_stay_on_the_server():
    assert sum(1 for p in PLACES if p["web"] and not p.get("takes")) >= 1
    assert sum(1 for p in PLACES if p["phone"]) >= 1


@pytest.mark.parametrize("place", [p for p in PLACES if contacts(p)], ids=key)
def test_context_and_report_never_send_an_unread_link_a_phone_number_or_an_app(api, made, spies, city, monkeypatch, place):
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "100000")
    monkeypatch.setenv("RATE_LIMIT_REPORT", "100000")
    j = where(place)
    monkeypatch.setattr(resolver, "available", lambda: True)
    monkeypatch.setattr(resolver, "resolve", lambda lat, lng: j)
    for label in LABELS:
        r = api.get("/context", params={"label": label, "lat": 36.0, "lng": -119.0})
        assert r.status_code == 200
        answer = r.json()
        validate(answer, "context.response.schema.json")
        assert answer["filing"]["name"] == (place["name"] if place["kind"] == "city" else f"{place['name']} County")
        assert answer["filing"]["phone"] is None and answer["filing"]["app"] is None
        for value in contacts(place):
            assert json.dumps(value)[1:-1] not in r.text, (key(place), label, value)
    for flag in ANY_FLAG:
        monkeypatch.setenv(R.V2_FLAG, flag)
        r = api.post("/report", json=body(36.0, -119.0, chosen_label="graffiti"))
        assert r.status_code == 503 and r.json() == NOT_YET
        assert not any(json.dumps(value)[1:-1] in r.text for value in contacts(place))
    assert made.built == [] and city == []


@pytest.mark.parametrize("place", PLACES, ids=key)
def test_every_place_in_the_pack_answers_with_its_name(place):
    fields = C.jurisdiction_fields(where(place), "graffiti")
    assert fields["filing"]["name"] == (place["name"] if place["kind"] == "city" else f"{place['name']} County")
    assert not any(json.dumps(value) in json.dumps(fields) for value in contacts(place))


def test_a_page_someone_read_goes_out_with_what_it_takes_and_nothing_else():
    read = [p for p in PLACES if p.get("takes")]
    assert len(read) == 12
    for place in read:
        filing = C.jurisdiction_fields(where(place), "graffiti")["filing"]
        name = place["name"] if place["kind"] == "city" else f"{place['name']} County"
        assert filing == {"name": name, "url": place["web"], "takes": place["takes"], "phone": None, "app": None,
                          "verified_on": place["verified_on"]}


def test_the_three_cities_and_a_point_outside_california_send_what_they_did():
    for pack_id in ("sf", "la", "sd"):
        j = SimpleNamespace(id=pack_id, kind="adapter_city", name=packs.PACKS[pack_id]["name"], county=None, county_fips=None)
        for label in LABELS:
            assert C.answer_filing(j, label) == packs.filing(j, label)
    outside = Jurisdiction("outside_ca", "outside_ca", "Outside California", None, False, None, None)
    assert C.answer_filing(outside, "graffiti") == packs.filing(outside, "graffiti")
