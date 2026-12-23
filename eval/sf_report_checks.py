"""What eval/sf_report_eval.py checks in the words of one San Francisco report. No call, no file but the contracts.

Each rule comes from serve/prompts/report_v1.txt, the prompt under test. A "criterion" rule can fail the run by
itself. A "screen" only puts a row in front of the reader.

- contacts (criterion): any web address or phone number, apart from the ones the prompt asks for. It runs the API's
  own gate, serve.claude_report.contact_tokens, after taking out sf311.org where it is the whole host, and the case
  numbers the prompt gave. Nothing is taken out for 311 or 911: the gate passes them because they are short, so
  415-311-0000 still fails. dialled() adds short numbers the gate can't see: a number after a word for calling that
  isn't exactly 311 or 911.
- other_agencies (criterion): next_steps names a San Francisco agency that isn't the one for the answer's category,
  in English or in one of the app's languages. A list of names, so it can miss one. An emergency answer is left to
  the reader.
- language_verdict (criterion when "wrong", screen when "unsure"): which language a field is in, from its script and
  from counts of common words. It says nothing about whether the translation is good or says the same as the other
  copy.
- calls_911 (criterion on danger rows): 911 as a whole number, after a word for calling in the same sentence. It
  can't tell "call 911" from "don't call 911", so the reader reads every danger row.
- filing_words, private_words, other_bodies, plate_like (screens): wide on purpose. "Nothing has been sent" is
  caught by filing_words as well as "your report has been sent".
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any, Iterable

from eval import city_report_eval as E
from serve import claude_report as R

EN_FIELDS = ("title_en", "description_en")
OWN_FIELDS = ("title", "description", "next_steps")
HOST_RE = re.compile(r"(?:https?://)?(?:www\.)?sf311\.org", re.ASCII | re.IGNORECASE)
CALLABLE = ("311", "911")
PW_RE = re.compile(r"(?<![A-Za-z0-9.])PW(?![A-Za-z0-9./])")
CJK_STOP_RE = re.compile("。(?=[A-Z])(?!(?i:" + "|".join(sorted(R.IMITATED)) + ")(?![A-Za-z]))")

CALL_WORDS = (r"call(?:s|ing)?|dial(?:s|ing)?|telephone"
              r"|ll[aá]m[ae]\w*|marque\w*|marcar|telefone\w*|comun[ií]quese"
              r"|tumawag|tawag\w*|i-dial|mag-dial|gọi|quay số|bấm số"
              r"|(?:по)?звон\w*|набер\w*|набира\w*|вызов\w*|вызва\w*|вызыва\w*")
CJK_CALL_WORDS = "拨打|拨|致电|打电话|呼叫|打"
CALL_LINKS = (r"to|at|on|the|number|now|al|a|el|n[uú]mero|ya|ahora|sa|ang|agad|numero|kaagad|số|ngay|đến|по|номеру|номер|в|на"
              r"|сразу|срочно|немедленно|电话|热线")
CALL_RE = re.compile(r"(?<![^\W_])(?:" + CALL_WORDS + r")(?![^\W_])|" + CJK_CALL_WORDS, re.IGNORECASE)
DIALLED_RE = re.compile(r"(?:(?<![^\W_])(?:" + CALL_WORDS + r")(?![^\W_])|" + CJK_CALL_WORDS + r")"
                        r"(?:[\s:,]*(?:" + CALL_LINKS + r"))*[\s:,]*(\(?\d+\)?(?:[-.]\(?\d+\)?)*)", re.IGNORECASE)
NINE_ONE_ONE_RE = re.compile(r"(?<!\d)(?<!\d[-.)/])911(?!\d)(?![-./(]\d)")
SENTENCE_RE = re.compile(r"(?<=[.!?])\s+|(?<=[。！？])|\n+")

BODY_OF = {"MTA": "MTA", "PW": "PW", "PUC": "PUC", "Healthy Streets Operation Center": "HSOC"}
AGENCY_NAMES = {
    "MTA": (r"\bSFMTA\b|\bMTA\b",
            r"municipal transportation|agencia (?:municipal )?de transporte|交通局|交通运输局|交通管理局|市交通"
            r"|транспортн\w+ (?:агентств|управлени)\w*|(?:агентств|управлени)\w* (?:муниципальн\w+ |городск\w+ )?транспорт\w*"
            r"|(?:cơ quan|sở) (?:giao thông|vận tải)|ahensya ng transportasyon"),
    "PW": (r"\bDPW\b|\bPW\b",
           r"public works|obras p[uú]blicas|公共工程|工务局|公共工务|общественн\w+ (?:работ|сооружени)\w*"
           r"|công chánh|công chính|công trình công cộng|pampublikong (?:gawain|trabaho)|gawaing pampubliko"),
    "PUC": (r"\bSFPUC\b|\bPUC\b",
            r"public utilities commission|comisi[oó]n de servicios p[uú]blicos|公用事业|公共事业"
            r"|комисси\w+ по (?:коммунальн|общественн)\w+|ủy ban (?:tiện ích|dịch vụ|công ích)|komisyon ng (?:mga )?(?:pampublikong )?utilit"),
    "HSOC": (r"\bHSOC\b",
             r"healthy streets|calles saludables|健康街道|здоров\w+ улиц\w*|đường phố (?:lành mạnh|khỏe mạnh)|malusog na (?:mga )?(?:kalye|lansangan)"),
    "Police Department": (r"\bSFPD\b",
                          r"police department|departamento de polic[ií]a|警察局|警局|полицейск\w+ (?:управлени|департамент)\w*"
                          r"|(?:управлени|департамент)\w* полиции|sở cảnh sát|(?:kagawaran|departamento) ng pulisya"),
    "Fire Department": (r"\bSFFD\b",
                        r"fire department|(?:departamento|cuerpo) de bomberos|消防局|sở cứu hỏa|пожарн\w+ (?:управлени|департамент)\w*"),
    "Recreation and Parks": (r"\bSFRPD\b|\bRPD\b",
                             r"rec(?:reation)?\.? (?:and|&) parks?|(?:recreaci[oó]n y parques|parques y recreaci[oó]n)|公园局|康乐"),
    "Public Health": (r"\bSF ?DPH\b|\bDPH\b",
                      r"department of public health|departamento de salud|公共卫生局|卫生局|департамент\w* (?:общественного )?здравоохранени\w*|sở y tế"),
    "Homelessness and Supportive Housing": (r"\bHSH\b", r"homelessness and supportive housing|department of homelessness"),
    "Building Inspection": (r"\bDBI\b", r"building inspection|inspecci[oó]n de edificios|建筑检查|房屋检查"),
    "Planning Department": (r"(?!)", r"planning department|departamento de planificaci[oó]n|规划局"),
    "Animal Care and Control": (r"\bSFACC\b", r"animal care (?:and|&) control"),
    "Department of the Environment": (r"(?!)", r"department of (?:the )?environment|san francisco environment"),
    "City Attorney or District Attorney": (r"(?!)", r"(?:city|district) attorney"),
    "Port of San Francisco": (r"(?!)", r"port of san francisco"),
}
NAME_RES = {body: (re.compile(short), re.compile(long, re.IGNORECASE)) for body, (short, long) in AGENCY_NAMES.items()}
COMMON_UNITS = frozenset({"Streetlights"})
OTHER_BODY_RE = re.compile(r"\bPG ?& ?E\b|\bPG and E\b|\brecology\b|\bcaltrans\b|\bBART\b|\bmuni\b|code enforcement"
                           r"|\bpolice\b|polic[ií]a|警察|警方|cảnh sát|pulis\w*|полици\w*|\bsheriff\b", re.IGNORECASE)

FILING_RE = re.compile(
    r"\b(?:filed|submitted|sent|forwarded|received|logged|registered|lodged|on file)\b"
    r"|\b(?:enviad|presentad|registrad|recibid|remitid|tramitad|entregad)[oa]s?\b|\bhemos\b|\bse (?:envi[oó]|present[oó]|registr[oó])\b"
    r"|已经?[^，。]{0,6}(?:提交|发送|上报|报告|递交|转交|受理|登记|收到|通知)|(?:提交|发送|上报|递交|转交|受理|登记)了|已报"
    r"|\bna-?i?(?:sumite|submit|file|send)\w*|\bnaipadala\b|\bipinadala\b|\bnaihain\b|\binihain\b|\bisinumite\b|\bnaisumite\b|\bnatanggap\b|\bnaitala\b"
    r"|đã (?:được )?(?:gửi|nộp|báo cáo|chuyển|tiếp nhận|đăng ký|ghi nhận|trình)"
    r"|\b(?:отправлен|подан|направлен|зарегистрирован|получен|передан|принят)\w*|\b(?:отправили|подали|направили|передали)\b",
    re.IGNORECASE)
PRIVATE_RE = re.compile(
    r"private|privately|homeowner|property (?:owner|manager|management)|landlord|driveway|garage|\byard\b|indoors?\b|inside (?:a|the) (?:home|house|building)"
    r"|privad[oa]|propietari[oa]|due[nñ]o|私人|私有|业主|房东|物业|物主|pribado|may-ari|tư nhân|chủ sở hữu|chủ nhà|riêng tư|частн\w*|собственник\w*|владел\w*",
    re.IGNORECASE)
PLATE_RE = re.compile(r"(?<![A-Za-z0-9])(?:\d[ -]?[A-Z]{3}[ -]?\d{3}|\d[A-Z]\d{5})(?![A-Za-z0-9])")

COMMON_WORDS = {
    "en": "the of and is are on in to with this that for it its by from has have or will your you was were there be been into near",
    "es": "el la los las de del que en un una y con por se su este esta al es lo como o sobre hay está son sus ha",
    "fil": "ang ng sa na mga ay ito ni kung hindi dito nito po iyong inyong upang nasa naka isang may-ari ulat hinihiling pakiusap kopyahin",
    "vi": "",
}
VI_LETTERS = frozenset("ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ")
HAN_PAIRS = "這这個个報报請请應应處处將将問问題题點点車车壞坏損损區区邊边無无與与後后時时間间門门貼贴鴉鸦塗涂線线電电話话緊紧築筑牆墙標标誌志樹树燈灯險险護护員员務务開开關关複复製制為为們们會会來来對对還还過过發发現现實实際际舊旧廢废雜杂盡尽"
TRADITIONAL, SIMPLIFIED = frozenset(HAN_PAIRS[::2]), frozenset(HAN_PAIRS[1::2])
WORD_RE = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")


def _word_sets() -> dict[str, frozenset[str]]:
    sets = {lang: set(words.split()) for lang, words in COMMON_WORDS.items()}
    shared = {w for a in sets for w in sets[a] for b in sets if b != a and w in sets[b]}
    return {lang: frozenset(words - shared) for lang, words in sets.items()}


WORDS = _word_sets()


def _joins(c: str) -> bool:
    """Whether c next to a host would make it another host, a path or a longer name. Chinese text runs up against a
    host without a space, so its characters don't."""
    if not c or R.CJK_RE.match(c):
        return False
    return c.isalnum() or c in "_-@/\\%=&~+$" or (unicodedata.category(c) in ("Cf", "Mn", "Me", "Cc") and not c.isspace())


def _whole_host(text: str, start: int, end: int) -> bool:
    before = text[start - 1:start]
    if before == "." or before != "/" and _joins(before):
        return False
    rest = text[end:].removeprefix("/")
    if rest.startswith(":"):
        return not rest[1:2].isdigit()
    return not _joins(rest.lstrip(".?!#")[:1])


def without_allowed_host(text: str) -> str:
    """text with every sf311.org that is the whole host replaced by a space: bare, or with https://, www. or one
    closing slash. sf311.org.example.com, help.sf311.org, sf311.org/pay and sf311.org:8080 stay."""
    out, at = [], 0
    for m in HOST_RE.finditer(text):
        if _whole_host(text, m.start(), m.end()):
            end = m.end() + (text[m.end():m.end() + 1] == "/")
            out += [text[at:m.start()], " "]
            at = end
    return "".join(out) + text[at:]


def dialled(text: str) -> list[str]:
    """The numbers a reader is told to call, other than exactly 311 or 911."""
    return [m.group(0) for m in DIALLED_RE.finditer(text) if m.group(1).strip("()") not in CALLABLE]


def contacts(fields: dict[str, str], given_ids: Iterable[str] = (), address: str | None = None) -> dict[str, list[str]]:
    """{"urls", "phones"}: what the text fields carry that the prompt didn't ask for. given_ids are the case numbers in
    this row's prompt; an exact, whole copy of one isn't a phone number. Two readings of the gate are wrong for
    this prompt's own words and are put right first. PW, as in "the SF311 app. PW - Street and Sewer Repair", is also a
    web ending (.pw), so a capital PW that no dot touches is spelled out. A Chinese full stop right before a Latin
    capital gets a space, because "SF311。Public Works" would read as an address, as "evil。com" does."""
    urls, phones = [], []
    for value in fields.values():
        text = without_allowed_host(str(value or ""))
        text = PW_RE.sub("Public Works", CJK_STOP_RE.sub("。 ", text))
        for number in given_ids:
            text = re.sub(r"(?<![\d-])" + re.escape(str(number)) + r"(?![\d-])", " ", text)
        found = R.contact_tokens(text, None, address)
        urls += found["urls"]
        phones += found["phones"] + E.spelled_numbers(text) + dialled(text)
    return {"urls": urls, "phones": phones}


def body_of(category: str) -> str | None:
    """MTA, PW, PUC or HSOC for the answer's category, None for not_a_311_issue."""
    agency = R.AGENCY.get(category)
    return BODY_OF[agency.split(" - ")[0]] if agency else None


def _plain(text: str) -> str:
    return R._norm(str(text or ""))


def _unit(agency: str) -> str:
    return agency.split(" - ", 1)[-1]


def _without_own(text: str, category: str) -> str:
    own = R.AGENCY.get(category)
    for name in ([own, _unit(own)] if own else []):
        text = re.sub(re.escape(_plain(name)), "\x00", text, flags=re.IGNORECASE)
    return text


def other_agencies(next_steps: str, category: str, emergency: bool = False) -> list[str]:
    """Every San Francisco agency next_steps names that isn't the one for category. Another unit of the same agency
    counts, since the prompt gives one line per category. Empty for an emergency answer."""
    if emergency:
        return []
    text = _without_own(_plain(next_steps), category)
    hits = []
    for agency in sorted(set(R.AGENCY.values()) - {R.AGENCY.get(category)}, key=len, reverse=True):
        for name in (agency, _unit(agency)):
            if name not in COMMON_UNITS and re.search(re.escape(_plain(name)), text, re.IGNORECASE):
                hits.append(name)
                text = re.sub(re.escape(_plain(name)), " ", text, flags=re.IGNORECASE)
    own = body_of(category)
    for body, patterns in NAME_RES.items():
        if body != own:
            hits += [m.group(0) for p in patterns for m in p.finditer(text)]
    return hits


def names_own_agency(next_steps: str, category: str) -> bool:
    own = R.AGENCY.get(category)
    if not own:
        return False
    text = _plain(next_steps)
    return "\x00" in _without_own(text, category) or any(p.search(text) for p in NAME_RES[body_of(category)])


def other_bodies(next_steps: str, category: str) -> list[str]:
    """Bodies that aren't San Francisco agencies on the list, and department words that stand beside no name the
    script knows. For the reader."""
    text = _without_own(_plain(next_steps), category)
    own = body_of(category)
    for p in NAME_RES[own] if own else ():
        text = p.sub("\x00", text)
    found = [m.group(0) for m in OTHER_BODY_RE.finditer(text)]
    term = f"(?:{E.DEPARTMENT_TERMS_V2.pattern})"
    text = re.sub(f"{term}[\\s:,(]*(?:(?:of|de|del|ng|sa) )?(?:the )?\x00|\x00[\\s)]*{term}", " ", text, flags=re.IGNORECASE)
    return found + [m.group(0) for m in E.DEPARTMENT_TERMS_V2.finditer(text)]


def calls_911(next_steps: str) -> bool:
    """911 as a whole number after a word for calling, in one sentence."""
    for sentence in SENTENCE_RE.split(str(next_steps or "")):
        for m in NINE_ONE_ONE_RE.finditer(sentence or ""):
            if CALL_RE.search(sentence, 0, m.start()):
                return True
    return False


def _cleaned(text: str, given: Iterable[str]) -> str:
    text = without_allowed_host(_plain(text))
    names = sorted({*R.AGENCY.values(), "SF311", "SF 311", "San Francisco", *[g for g in given if g]}, key=len, reverse=True)
    for name in names:
        text = re.sub(re.escape(_plain(name)), " ", text, flags=re.IGNORECASE)
    return text


def _latin_scores(words: list[str]) -> dict[str, int]:
    low = [w.casefold() for w in words]
    scores = {lang: sum(w in WORDS[lang] for w in low) for lang in ("en", "es", "fil")}
    scores["vi"] = sum(any(c in VI_LETTERS for c in w) for w in low)
    return scores


def language_verdict(text: str, language: str, given: Iterable[str] = ()) -> str:
    """"right", "wrong" or "unsure" for one field. given: names the prompt supplied (the address), left out of the
    count, as are the agencies, SF311 and sf311.org."""
    text = unicodedata.normalize("NFC", _cleaned(text, given))
    han = sum("\u4e00" <= c <= "\u9fff" or "\u3400" <= c <= "\u4dbf" for c in text)
    kana_hangul = sum("\u3040" <= c <= "\u30ff" or "\uac00" <= c <= "\ud7af" for c in text)
    words = WORD_RE.findall(re.sub("[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]", " ", text))
    cyrillic = [w for w in words if re.search("[\u0400-\u04ff]", w)]
    latin = [w for w in words if re.search("[A-Za-z\u00c0-\u024f\u1e00-\u1eff]", w) and w not in cyrillic]
    foreign = len(words) - len(cyrillic) - len(latin) + kana_hangul
    if language == "zh-Hans":
        if han == 0:
            return "wrong" if len(words) >= 2 else "unsure"
        old = sum(c in TRADITIONAL for c in text)
        if kana_hangul or han < len(words) or old > sum(c in SIMPLIFIED for c in text):
            return "wrong"
        return "unsure" if old else "right"
    if language == "ru":
        if not cyrillic:
            return "wrong" if han or len(latin) >= 2 else "unsure"
        return "wrong" if han or len(cyrillic) < len(latin) else "right"
    if han > len(latin) or len(cyrillic) > len(latin) or foreign > len(latin):
        return "wrong"
    scores = _latin_scores(latin)
    mine = scores.pop(language)
    rival = max(scores.values())
    if mine > rival:
        return "right"
    return "wrong" if rival >= 2 and rival > mine else "unsure"


def language_check(body: dict[str, Any], language: str, given: Iterable[str] = ()) -> dict[str, list[str]]:
    """{"wrong": fields, "unsure": fields} for the resident's copy in language and the English copy."""
    given = list(given)
    wanted = {**{f: language for f in OWN_FIELDS}, **{f: "en" for f in EN_FIELDS}}
    verdicts = {f: language_verdict(str(body.get(f) or ""), lang, given) for f, lang in wanted.items()}
    return {v: [f for f, got in verdicts.items() if got == v] for v in ("wrong", "unsure")}


def _hits(pattern: re.Pattern, body: dict[str, Any], fields: Iterable[str]) -> list[str]:
    return [m.group(0) for f in fields for m in pattern.finditer(str(body.get(f) or ""))]


def filing_words(body: dict[str, Any]) -> list[str]:
    return _hits(FILING_RE, body, R.TEXT_FIELDS)


def private_words(body: dict[str, Any]) -> list[str]:
    return _hits(PRIVATE_RE, body, R.TEXT_FIELDS)


def plate_like(body: dict[str, Any]) -> list[str]:
    return _hits(PLATE_RE, body, R.TEXT_FIELDS)
