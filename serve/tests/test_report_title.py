"""A title over 80 characters never loses its end without a sign of it (issue #349): it ends after a whole sentence or
after a word, and an ellipsis stands there either way. Every title here is made up, and nothing touches the network."""
import json
import unicodedata

import pytest

from serve import claude_report as R
from serve.tests.test_report_contacts import LA, StubClient, answer, request

CONTEXT = json.loads((R.ROOT / "contracts" / "examples" / "context.response.json").read_text(encoding="utf-8"))
GATE = "A live wire hangs next to the school gate on 5th St. Children there may touch it, never"
SENTENCES = {
    "the issue's example": (GATE, "A live wire hangs next to the school gate on 5th St. …"),
    "two that fit": ("Deep pothole. It fills the right lane. Nobody in the neighborhood has ever seen a car drive around it",
                     "Deep pothole. It fills the right lane. …"),
    "the second ends too late": ("The light on the corner is out. People who walk home at night can't see the broken steps there. It's dark",
                                 "The light on the corner is out. …"),
    "a question": ("Is this pole safe? Its base is rusted through, and it leans over the crosswalk next to the school",
                   "Is this pole safe? …"),
    "a quotation mark after it": ('A sign says "Keep out." The fence behind it has fallen onto the sidewalk and blocks the whole path',
                                  'A sign says "Keep out." …'),
    "an abbreviation later": ("Broken bench. It stands in front of St. Mary's Hospital and has sharp metal edges on both of its sides",
                              "Broken bench. …"),
    "a decimal": ("Hole of 3.5 feet. It is next to the bus stop, and nobody has put a cone or a board on it since last week",
                  "Hole of 3.5 feet. …"),
    "es": ("Hay un cable suelto en la acera. ¡Cuidado! Los niños de la escuela de al lado pasan por aquí, no lo toquen nunca",
           "Hay un cable suelto en la acera. ¡Cuidado! …"),
    "fil": ("May malaking butas sa kalsada. Hindi ito nakikita sa gabi dahil sira ang ilaw ng poste sa tabi nito, kaya mag-ingat",
            "May malaking butas sa kalsada. …"),
    "vi": ("Có một cái hố sâu trên đường. Ban đêm không ai nhìn thấy nó vì đèn đường bên cạnh đã hỏng, nên đừng đi qua đây",
           "Có một cái hố sâu trên đường. …"),
    "ru": ("На тротуаре лежит провод. Рядом школа, и дети проходят здесь каждый день, поэтому ни в коем случае не трогайте его",
           "На тротуаре лежит провод. …"),
    "a whole warning behind it": ("Deep hole in the sidewalk. Do not walk here with a stroller or a wheelchair until the city has fixed it",
                                  "Deep hole in the sidewalk. …"),
    "a question whose answer is no": ("Is this wire safe to touch? No. Never touch it, and keep the children from the school next door away",
                                      "Is this wire safe to touch? …"),
    "zh-Hans": ("人行道上有一个很深的坑。" + "晚上路灯坏了所以行人看不见它" * 6 + "，请不要靠近", "人行道上有一个很深的坑。…"),
    "zh-Hans with a quotation mark": ("牌子上写着“危险！”" + "旁边的围栏倒在人行道上挡住了路" * 6, "牌子上写着“危险！”…"),
}
WORDS = {
    "no sentence": ("Large pile of trash bags, broken furniture and a mattress blocking the whole sidewalk near the school",
                    "Large pile of trash bags, broken furniture and a mattress blocking the whole…"),
    "a comma at the cut": ("Large pile of trash bags with broken furniture and an old mattress on the sidewalk, blocking the way",
                           "Large pile of trash bags with broken furniture and an old mattress on the…"),
    "only an abbreviation": ("Fallen branch in front of St. Mary's Hospital blocks the crosswalk and the ramp for people in wheelchairs",
                             "Fallen branch in front of St. Mary's Hospital blocks the crosswalk and the ramp…"),
    "the first letter of a name": ("Graffiti covers the wall of the J. Serra school next to the playground and the whole front of the gym",
                                   "Graffiti covers the wall of the J. Serra school next to the playground and the…"),
    "a list number": ("1. Broken lamp on the corner, 2 deep potholes in the right lane and one bench with no seat next to the stop",
                      "1. Broken lamp on the corner, 2 deep potholes in the right lane and one bench…"),
    "a small word after the full stop": ("Broken glass etc. on the sidewalk along the whole block from the bus stop to the corner of the park",
                                         "Broken glass etc. on the sidewalk along the whole block from the bus stop to…"),
    "a full stop inside a quotation": ("The sign on the fence reads “Danger. Keep out of the yard.” and has fallen on the sidewalk near the gate",
                                       "The sign on the fence reads “Danger. Keep out of the yard.” and has fallen on…"),
    "a full stop inside plain quotation marks": ('The sign on the fence says "Danger. Stay out of the lot" and has fallen on the sidewalk near the gate',
                                                 'The sign on the fence says "Danger. Stay out of the lot" and has fallen on the…'),
    "a station after a numbered street": ("Trash bags pile up in front of the 24th St. BART station and block the ramp for people in wheelchairs",
                                          "Trash bags pile up in front of the 24th St. BART station and block the ramp for…"),
    "es": ("Basura en la acera de la Av. Mission con colchones, muebles rotos y bolsas negras que bloquean todo el paso",
           "Basura en la acera de la Av. Mission con colchones, muebles rotos y bolsas…"),
    "ru": ("Большая куча мусора, сломанная мебель и старый матрас на тротуаре на ул. Мишен мешают пройти всем пешеходам",
           "Большая куча мусора, сломанная мебель и старый матрас на тротуаре на ул. Мишен…"),
    "zh-Hans": ("垃圾" * 50, "垃圾" * 39 + "垃…"),
    "a word in Chinese text": ("垃" * 74 + "Mission街的人行道上有很多垃圾", "垃" * 74 + "…"),
    "a number in Chinese text": ("垃" * 76 + "4521号灯杆旁边有很多垃圾", "垃" * 76 + "…"),
    "one long word": ("T" * 90, "T" * 79 + "…"),
}


def shown(title, language="en", **over):
    """The title a resident in San Francisco gets for this one, with the whole answer."""
    parsed = answer(title=title, title_en="Live wire", **over)
    return R.write_report(request(language), context=CONTEXT, client=StubClient(parsed))


@pytest.mark.parametrize("name", list(SENTENCES))
def test_a_long_title_ends_at_the_last_whole_sentence_that_fits_and_shows_that_more_followed(name):
    title, kept = SENTENCES[name]
    assert len(title) > R.TITLE_MAX >= len(kept) and title.startswith(kept[:-1].rstrip()) and kept.endswith("…")
    assert shown(title)["title"] == kept
    assert R.short_title(title) == kept


@pytest.mark.parametrize("name", list(WORDS))
def test_without_a_whole_sentence_it_ends_at_a_word_and_shows_the_cut(name):
    title, kept = WORDS[name]
    assert len(title) > R.TITLE_MAX >= len(kept)
    assert shown(title)["title"] == kept
    assert R.short_title(title) == kept


@pytest.mark.parametrize("title", ["", "  Two spaces first", "Deep pothole. It fills the", "T" * 80, "垃" * 80, "Hole near St.  ",
                                   "A live wire hangs next to the school gate on 5th St. Children there may touch i"])
def test_a_title_that_fits_stays_as_it_is(title):
    assert len(title) <= R.TITLE_MAX
    assert shown(title)["title"] == title
    assert R.short_title(title) == title


def test_a_title_of_80_characters_stays_although_it_lacks_a_space_after_a_full_stop():
    """The filter puts that space in, which would make 81."""
    title = "Hay un cable suelto en la acera.Nunca lo toque y avise a los vecinos de la calle"
    assert len(title) == R.TITLE_MAX
    assert shown(title)["title"] == title


@pytest.mark.parametrize("end, kept", [(77, "T" * 72 + " out. …"), (78, "T" * 73 + " out. …"), (79, "T" * 74 + " out…"), (80, "T" * 75 + "…")])
def test_a_sentence_that_leaves_no_room_for_the_ellipsis_is_cut_at_a_word(end, kept):
    sentence = "T" * (end - 5) + " out."
    assert len(sentence) == end and len(kept) <= R.TITLE_MAX
    assert R.short_title(sentence + " Never open them, there are needles inside") == kept


def test_only_blanks_at_the_end_are_no_cut():
    assert R.short_title("Deep pothole" + " " * 90) == "Deep pothole"


def test_a_sentence_is_found_where_the_space_after_a_full_stop_is_missing():
    title = "Hay un cable suelto en la acera.Nunca lo toque y avise a los vecinos de la calle que no pasen por aquí"
    assert shown(title)["title"] == "Hay un cable suelto en la acera. …"


def test_a_letter_keeps_its_marks():
    """An "e" with two marks, and a family of three joined by U+200D, stand across the place of the cut."""
    marked = "e\u0323\u0302"
    for at in range(76, 80):
        short = R.short_title("T" * at + marked + "T" * 20)
        assert len(short) <= R.TITLE_MAX and unicodedata.combining(("T" * at + marked + "T" * 20)[len(short) - 1]) == 0, at
    family = "\U0001f468\u200d\U0001f469\u200d\U0001f467"
    for at in range(74, 80):
        assert R.short_title("垃" * at + family + "圾" * 20) == "垃" * at + (family if at == 74 else "") + "…", at
        assert R.short_title("T" * at + family + "T" * 20) == "T" * at + (family if at == 74 else "") + "…", at
    assert R.short_title("垃" * 78 + "街\ufe00" + "圾" * 20) == "垃" * 78 + "…"
    assert R.short_title("e" + "\u0323" * 200) == "e" + "\u0323" * 78 + "…"


def test_the_ellipsis_never_stands_behind_a_comma_or_an_opening_bracket():
    for mark in (", ", " - ", " (", ": ", "; "):
        title = "Trash" + " bags" * 14 + mark + "furniture-and-other-things on the sidewalk"
        assert R.short_title(title) == "Trash" + " bags" * 14 + "…", mark
    for mark in ("，", "、", "（", "：", "“", "……"):
        title = "垃" * (79 - len(mark)) + mark + "圾" * 20
        assert R.short_title(title) == "垃" * (79 - len(mark)) + "…", mark


@pytest.mark.parametrize("city,jurisdiction", [("la", LA), ("la", None)])
def test_los_angeles_and_the_evaluations_draft_shorten_it_the_same_way(monkeypatch, city, jurisdiction):
    monkeypatch.setenv(R.V2_FLAG, city)
    for title, kept in (SENTENCES["the issue's example"], WORDS["no sentence"]):
        client = StubClient(answer(title=title))
        out = (R.write_report(request(), client=client, jurisdiction=LA) if jurisdiction else R.draft_report_v2(request(), None, LA, client=client))
        assert out["title"] == kept


def test_the_english_copy_and_the_rest_stay_whole():
    title = WORDS["no sentence"][0]
    parsed = answer(title=title, title_en=title)
    out = R.write_report(request(), context=CONTEXT, client=StubClient(parsed))
    assert out["title_en"] == title and out["next_steps"] == parsed.next_steps and out["description"] == parsed.description


def test_the_filter_reads_the_whole_title_before_it_is_shortened():
    """The number stands behind the 80 characters. The note goes in its place, the title is still too long, and the fixed
    words take it as before."""
    out = shown("Large pile of trash bags with broken furniture on the sidewalk. A sticker on the wall says to call 415-555-0199")
    assert out["title"] == out["title_en"] == "[text removed]" and out["next_steps"].startswith(R.SF_WORDS["en"]["advice"])
    assert "5550199" not in json.dumps(out).replace("-", "")


def test_a_shortened_title_passes_the_contact_check_itself():
    """In "4471823号路灯杆" the word behind the number says that it is a light pole's. Without it the number looks like a
    phone number, so nothing of the title is shown."""
    title = "人行道上有很多垃圾和破旧的家具" * 4 + "，就在小学校马路对面的4471823号路灯杆旁边，请派人来清理一下这个地方"
    short = R.short_title(title)
    assert short.endswith("4471823号…") and R.contact_tokens(title) == {"urls": [], "phones": []} and R.contact_tokens(short)["phones"]
    out, why = R.explained_sf_report({**answer(title=title).model_dump(mode="json"), "emergency": False}, request(), CONTEXT)
    assert out["title"] == "[text removed]" and why["title"] == "long"
