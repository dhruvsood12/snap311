"""docs/PRIVACY.md says that the server keeps a note only while it answers. The contact check reads a note, an address and
Claude's answer word by word, and pydantic reads the answer's JSON: neither may keep a word once the report is out
(issue #328)."""
import functools
import gc
import hashlib
import json
import random

import pydantic_core
import pytest

from serve import claude_report as R
from serve.tests import test_report_wiring as wiring
from serve.tests.test_report_v2 import LA, SF, StubClient, report, request
from serve.tests.test_report_wiring import api, at, body, city, fresh_resolver, made, synthetic

STEPS = "Graffiti Removal requests go to OCB - Normal Cases."


def unusual_words():
    """Six made-up words, then four rare Chinese characters: the detection copy is made one character at a time, and one
    can be a whole word. Drawn again while something else in the process has one, such as the table of a library."""
    for _ in range(10):
        words = ["".join(random.choices("bdgklmnprvz", k=14)) for _ in range(6)]
        words += random.sample([chr(c) for c in range(0x3500, 0x4D00)], 4)
        if not holders(words):
            return words
    pytest.fail(f"can't judge a leak in this process: {holders(words)[:3]}")


def holders(words):
    """What holds a str or bytes with one of words in it, words itself left out, after a garbage collection. It walks the
    objects as test_area_name.holders() does for a point, and has the same blind spots."""
    gc.collect()

    def inside(objects):
        keys = [k for o in objects if issubclass(type(o), dict) for k in dict.keys(o)]
        return gc.get_referents(*objects) + keys

    def texts(objects):
        return [x if type(x) is str else x.decode("utf-8", "replace") for x in inside(objects) if type(x) in (str, bytes)]

    layer, seen, found = [o for o in gc.get_objects() if o is not words], set(), []
    while layer:
        inner = []
        for i in range(0, len(layer), 1000):
            batch = layer[i:i + 1000]
            text = "\n".join(texts(batch))
            if any(w in text for w in words):
                found += [f"a {type(o).__name__}: {o!r:.90}" for o in batch if any(w in t for t in texts([o]) for w in words)]
            for x in inside(batch):
                if type(x) in (dict, tuple) and not gc.is_tracked(x) and id(x) not in seen:
                    seen.add(id(x))
                    inner.append(x)
        layer = inner
    return found


def ask_for_a_report(api, made, words, answered):
    """One report through POST /report whose note, address and answer have the words in the places the check reads. When
    it isn't answered, building the client fails, so only the note and the address are read."""
    noted, after_a_dot, street, unit, step, near, *rare = words
    if answered:
        made.answer = report(next_steps=f"{STEPS} {step} {rare[2]}")
        made.answer.description = f"Paint on a wall near {near}{rare[3]}."
    lat, lng = at("la")
    r = api.post("/report", json=body(lat, lng, user_note=f"The {noted} lamp broke.{after_a_dot} saw it. {rare[0]}",
                                      location={"lat": lat, "lng": lng, "address": f"12 {street} St.{unit} {rare[1]}"}))
    made.answer = None
    assert r.status_code == (200 if answered else 503), r.text
    assert not answered or step in r.json()["next_steps"] and near in r.json()["description"]


@pytest.mark.parametrize("answered", [True, False], ids=["a report", "Claude fails"])
def test_no_word_of_a_note_an_address_or_an_answer_is_held_afterwards(api, synthetic, made, monkeypatch, answered):
    monkeypatch.setenv(R.V2_FLAG, "la")
    words = unusual_words()
    ask_for_a_report(api, made, words, answered)
    assert holders(words) == []


def ask_for_a_san_francisco_report(api, made, words, emergency, fails):
    """The words stand where filter_sf_report reads them one by one: after a full stop without a space, in the address and
    beside a number that is cut. With fails the filter breaks after it has read all of them."""
    noted, after_a_dot, street, unit, step, near, *rare = words
    made.answer = report(next_steps=f"Copy this into sf311.org.{step.title()} {rare[2]}", emergency=emergency)
    made.answer.description = f"Paint near {near}{rare[3]}.{after_a_dot} saw it."
    made.answer.title = f"Call 415-555-0199 {rare[1]}"
    lat, lng = at("sf")
    r = api.post("/report", json=body(lat, lng, user_note=f"The {noted} lamp broke. {rare[0]}",
                                      location={"lat": lat, "lng": lng, "address": f"12 {street} St.{unit} {rare[1]}"}))
    made.answer = None
    if fails:
        assert r.status_code == (200 if emergency else 503) and not any(w in r.text for w in words), r.text
    else:
        assert r.status_code == 200 and f"{rare[3]}. {after_a_dot} saw it." in r.json()["description"], r.text
        assert "415" not in r.json()["title"] and (rare[1] in r.json()["title"]) is not emergency, r.text


@pytest.mark.parametrize("fails", [False, True], ids=["the filter works", "the filter fails"])
@pytest.mark.parametrize("emergency", [False, True], ids=["an ordinary report", "an emergency"])
def test_no_word_of_a_san_francisco_report_is_held_afterwards(api, synthetic, made, monkeypatch, emergency, fails):
    """filter_sf_report reads the answer and the address word by word, and a report in San Francisco passes it only (#252)."""
    words, read, sentence_dots = unusual_words(), [], R._sentence_dots

    def breaks_at_last(text, hits):
        dots = sentence_dots(text, hits)
        read.append(R._label_key.cache_info().currsize)
        if len(read) == len(R.TEXT_FIELDS):
            raise RuntimeError("made up")
        return dots

    if fails:
        monkeypatch.setattr(R, "_sentence_dots", breaks_at_last)
    ask_for_a_san_francisco_report(api, made, words, emergency, fails)
    assert not fails or len(read) == len(R.TEXT_FIELDS) and read[-1], "the filter read words before it broke"
    assert holders(words) == []


def ask_for_an_emergency(api, made, words, place):
    """The words stand beside a contact and after a full stop without a space, where _emergency reads them one by one."""
    noted, after_a_dot, street, unit, step, near, *rare = words
    made.answer = report(next_steps=f"Call 911.{step.title()} {rare[2]}", emergency=True)
    made.answer.description = f"A wire near {near}{rare[3]}.{after_a_dot} saw it."
    made.answer.title = f"Call 415-555-0199 {rare[1]}"
    lat, lng = at(place)
    r = api.post("/report", json=body(lat, lng, user_note=f"The {noted} lamp broke. {rare[0]}",
                                      location={"lat": lat, "lng": lng, "address": f"12 {street} St.{unit} {rare[1]}"}))
    made.answer = None
    assert r.status_code == 200 and f"{rare[3]}. {after_a_dot} saw it." in r.json()["description"], r.text
    assert "415" not in r.text and rare[1] not in r.json()["title"], r.text


@pytest.mark.parametrize("rescued", [False, True], ids=["as usual", "after an error"])
@pytest.mark.parametrize("place", ["la", "sf"])
def test_no_word_of_an_emergency_is_held_afterwards(api, synthetic, made, monkeypatch, place, rescued):
    """An emergency outside San Francisco, and in either city one whose report ended in an error (#339), is read word by
    word by _emergency alone."""
    monkeypatch.setenv(R.V2_FLAG, "la")
    words, close = unusual_words(), wiring.Stub.close

    def closes_badly(client):
        close(client)
        raise OSError("made up")

    if rescued:
        monkeypatch.setattr(wiring.Stub, "close", closes_badly)
    ask_for_an_emergency(api, made, words, place)
    assert holders(words) == []


def test_holders_sees_a_word_wherever_it_could_be_kept():
    words = unusual_words()

    def in_a_cache(word):
        cache = functools.lru_cache(str.upper)
        cache(word)
        return cache

    planted = []
    for make in (in_a_cache, lambda word: {word: 1}, lambda word: ("x", (f"a {word} b", 2)), lambda word: {"x": word.encode()}):
        planted.append(make(words[0]))
        assert holders(words), f"holders() misses {planted}"
        planted.clear()
    assert holders(words) == []


def test_a_check_that_raises_keeps_nothing_either():
    @R._forgets
    def fails(text):
        assert not R._is_tld(text) and R._label_key.cache_info().currsize
        raise LookupError

    with pytest.raises(LookupError):
        fails("lamp")
    assert R._is_tld.cache_info().currsize == R._label_key.cache_info().currsize == 0


@pytest.mark.parametrize("place", [SF, LA], ids=["sf", "la"])
def test_a_short_text_of_the_answer_is_not_kept_by_the_json_reader(monkeypatch, place):
    """pydantic keeps every string under 64 characters that it reads from JSON, outside Python's own objects, where
    holders() can't look. A string it kept comes back as the same object when it reads the same text again."""
    monkeypatch.setenv(R.V2_FLAG, "la")
    made_up = iter(unusual_words())
    kept = pydantic_core.from_json(json.dumps(next(made_up)))
    assert pydantic_core.from_json(json.dumps(kept)) is kept, "this way of looking no longer works"
    answer = report(next_steps=STEPS)
    answer.title, answer.title_en = next(made_up), next(made_up)
    out = R.write_report(request(), client=StubClient(answer), jurisdiction=place)
    for field in ("title", "title_en", "description", "next_steps"):
        assert pydantic_core.from_json(json.dumps(out[field])) is not out[field], field


REPORT_SCHEMA_SHA256 = "9379d5c64e8647d0d90264ee3bfcbe6102387162e3410573f63ea90dc25c21c0"


def test_the_option_changes_nothing_that_claude_is_sent():
    """Report's schema, its docstring included, goes out with every report's request. The value was recorded from main's
    code at 0e8bc3e, before the option."""
    schema = json.dumps(R.Report.model_json_schema(), ensure_ascii=False)
    assert hashlib.sha256(schema.encode()).hexdigest() == REPORT_SCHEMA_SHA256
