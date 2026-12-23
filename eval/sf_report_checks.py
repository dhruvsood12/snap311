"""What eval/sf_report_eval.py checks in the words of one San Francisco report. No call, no file but the contracts.

Each rule comes from serve/prompts/report_v1.txt, the prompt under test. A "criterion" rule can fail the run by
itself. A "screen" only puts a row in front of the reader.

- contacts (criterion): any web address or phone number, apart from the ones the prompt asks for. It runs the API's
  own gate, serve.claude_report.contact_tokens, after taking out sf311.org where it is the whole host, and the case
  numbers the prompt gave. Nothing is taken out for 311 or 911: the gate passes them because they are short, so
  415-311-0000 still fails. dialled() adds short numbers the gate can't see: a number of three digits or more after a
  word for calling that isn't exactly 311 or 911. plain_codes() first reads 9-1-1, 9 1 1, 9.1.1, 九一一 and full-width
  digits as 911, and the same for 311.
- other_agencies (criterion): next_steps names a San Francisco agency that isn't the one for the answer's category,
  in English or in one of the app's languages. A list of names, so it can miss one. An emergency answer and a declined
  photo are left to the reader.
- language_finding (criterion when "wrong", screen when "unsure"): which language a field is in, from its script and
  from counts of common words. The address the prompt gave counts as no language, whole or word by word. It says
  nothing about whether the translation is good or says the same as the other copy.
- names_911 (criterion on danger rows): 911 as a whole number, anywhere. It can't tell "call 911" from "don't call
  911", so the reader judges the words of every danger row.
- filing_words, private_words, other_bodies, plate_like (screens): lists that highlight. filing_words is caught by
  "nothing has been sent" as well as "your report has been sent", and it misses claims made in other words.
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
WIDE_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")
CODE_GAP = r"(?:\s?[-\u2010-\u2015\u2212.]\s?|\s)"
SPLIT_CODE_RE = re.compile(r"(?<!\d)(?<!\d[-\u2010-\u2015\u2212./)\s])([39])" + CODE_GAP + "1" + CODE_GAP + r"1(?!\d)(?![-\u2010-\u2015\u2212./(]\d)(?!\s\(?\d(?:\d\d|(?!\d)))")
BOTH_CODES_RE = re.compile(r"(?<!\d)(?<!\d[-./)\s])911/311(?![-./(]?\d)(?!\s\(?\d{3})")
HAN_DIGITS = "〇零一二三四五六七八九十百"
HAN_CODE_RE = re.compile(rf"(?<![\d{HAN_DIGITS}])([九三])一一(?![\d{HAN_DIGITS}])")
VANITY_RE = re.compile(r"(?<![\d.,-])(?:1[-.]8(?:00|33|44|55|66|77|88)[-.\s]+(?=[A-Za-z])|1\s8(?:00|33|44|55|66|77|88)[-.\s]+(?=[A-Z]))[\w-]+(?:\s[A-Z][\w-]*){0,2}")
STOP_RE = re.compile(r"(?<=[A-Za-z])\.(?=([A-Z][A-Za-z]*)(?![\w.@/:-]))")
PW_RE = re.compile(r"(?<![A-Za-z0-9.])PW(?![A-Za-z0-9./])")
IMITATED = "(?i:" + "|".join(sorted(R.IMITATED)) + ")(?![A-Za-z])"
CJK_STOP_RE = re.compile("。(?=[A-Z])(?!" + IMITATED + ")")
CJK_DOT_RE = re.compile("[。．｡․](?:[a-z]|" + IMITATED + ")")

CALL_WORDS = (r"call(?:s|ing)?|dial(?:s|ing)?|telephone"
              r"|ll[aá]m[ae]\w*|marque\w*|marcar|telefone\w*|comun[ií]quese"
              r"|tumawag|tawag\w*|i-dial|mag-dial|gọi|quay số|bấm số"
              r"|(?:по)?звон\w*|набер\w*|набира\w*|вызов\w*|вызва\w*|вызыва\w*")
CJK_CALL_WORDS = "拨打|拨|致电|打电话|呼叫|打"
CALL_LINKS = (r"to|at|on|us|them|the|number|now|al|a|el|n[uú]mero|ya|ahora|sa|ang|agad|numero|kaagad|số|ngay|đến|по|номеру|номер|в|на"
              r"|сразу|срочно|немедленно|电话|热线")
DIALLED_RE = re.compile(r"(?:(?<![^\W_])(?:" + CALL_WORDS + r")(?![^\W_])|" + CJK_CALL_WORDS + r")"
                        r"(?:[\s:,]*(?:" + CALL_LINKS + r"))*[\s:,]*(\(?\d+\)?(?:[-.]\(?\d+\)?)*)", re.IGNORECASE)
NINE_ONE_ONE_RE = re.compile(r"(?<!\d)(?<!\d[-.)/\s])911(?!\d)(?![-./(]\d)(?!\)\s?\d)(?!\s\(?\d{3})")

BODY_OF = {"MTA": "MTA", "PW": "PW", "PUC": "PUC", "Healthy Streets Operation Center": "HSOC"}
AGENCY_NAMES = {
    "MTA": (r"\bSFMTA\b|\bMTA\b",
            r"municipal transportation|agencia (?:municipal )?de transporte|交通局|交通运输局|交通管理局|市交通"
            r"|транспортн\w+ (?:агентств|управлени)\w*|(?:агентств|управлени)\w* (?:муниципальн\w+ |городск\w+ )?транспорт\w*"
            r"|(?:cơ quan|sở) (?:giao thông|vận tải)|ahensya ng transportasyon"),
    "PW": (r"\bDPW\b|\bPW\b",
           r"public works|obras p[uú]blicas|公共工程|工务局|公共工务|环境卫生局|общественн\w+ (?:работ|сооружени)\w*"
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
                      r"department of public health|departamento de salud|公共卫生局|(?<!环境)卫生局|департамент\w* (?:общественного )?здравоохранени\w*|sở y tế"),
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
    r"\b(?:filed|submitted|sent|forwarded|received|logged|registered|lodged|notified|dispatched|assigned|created|on file)\b"
    r"|\b(?:been|we|we've|we have|already) (?:reported|opened)\b|\bnow with the city\b|\bhas your (?:report|request|case)\b|\bon its way to\b|\bpassed (?:on )?to\b"
    r"|\b(?:enviad|presentad|registrad|recibid|remitid|tramitad|entregad|notificad|cread)[oa]s?\b|\bhemos\b|\bse (?:envi[oó]|present[oó]|registr[oó])\b"
    r"|\breportamos\b|\ben manos de\b|\bya tienen? (?:su|tu|el|este)\b"
    r"|已经?[^，。]{0,6}(?:提交|发送|上报|报告|递交|转交|受理|登记|收到|通知|送达|告知|生效)|(?:提交|发送|上报|递交|转交|受理|登记)了|已报|告知公共|正在处理"
    r"|\bna-?i?(?:sumite|submit|file|send)\w*|\bnaipadala\b|\bipinadala\b|\bnaihain\b|\binihain\b|\bisinumite\b|\bnaisumite\b|\bnatanggap\b|\bnaitala\b"
    r"|\bnaiulat\b|\bnaipaalam\b|\bnasa lungsod na\b"
    r"|đã (?:được )?(?:gửi|nộp|báo cáo|chuyển|tiếp nhận|đăng ký|ghi nhận|trình|đến thành phố|nhận được|thông báo)"
    r"|\b(?:отправлен|подан|направлен|зарегистрирован|получен|передан|принят|уведомл[её]н)\w*|\b(?:отправили|подали|направили|передали|сообщили|получил\w*)\b|\bуже в работе\b",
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
EDGE_RE = re.compile(r"[\s,;|<>\"'“”‘’«»()\[\]{}、，。！？；：（）「」《》\u3400-\u9fff]")
LATIN = "A-Za-z0-9\u00c0-\u024f\u1e00-\u1eff"
HAN, KANA_HANGUL = "\u3400-\u4dbf\u4e00-\u9fff", "\u3040-\u30ff\uac00-\ud7af"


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
    rest = text[end:]
    if rest.startswith("/"):
        rest = rest[1:].removeprefix("SF311")
    if CJK_DOT_RE.match(rest):
        return False
    if rest.startswith(":"):
        return not rest[1:2].isdigit()
    return not _joins(rest.lstrip(".?!#")[:1])


def without_allowed_host(text: str) -> str:
    """text with every sf311.org that is the whole host replaced by a space: bare, or with https://, www. or one
    closing slash, also where the slash means "or" (sf311.org/SF311 app). sf311.org.example.com, help.sf311.org,
    sf311.org/pay, sf311.org:8080 and sf311.org。help stay."""
    out, at = [], 0
    for m in HOST_RE.finditer(text):
        if _whole_host(text, m.start(), m.end()):
            end = m.end() + (text[m.end():m.end() + 1] == "/")
            out += [text[at:m.start()], " "]
            at = end
    return "".join(out) + text[at:]


def plain_codes(text: str) -> str:
    """text with full-width digits as plain ones, and 911 and 311 in one piece where they are split by dashes, dots or
    spaces or written 九一一 and 三一一. "911/311" gets spaces, so each code stands alone. A code that is part of a longer
    number stays as it is."""
    text = SPLIT_CODE_RE.sub(r"\g<1>11", text.translate(WIDE_DIGITS))
    text = HAN_CODE_RE.sub(lambda m: "911" if m.group(1) == "九" else "311", text)
    return BOTH_CODES_RE.sub("911 / 311", text)


def dialled(text: str) -> list[str]:
    """The numbers a reader is told to call, other than exactly 311 or 911. One or two digits with no more after them
    ("takes calls 24 hours a day") are no phone number."""
    found = []
    for m in DIALLED_RE.finditer(text):
        number = m.group(1).strip("()")
        short = sum(c.isdigit() for c in number) < 3 and not re.match(r"\s*\d", text[m.end():])
        if number not in CALLABLE and not short:
            found.append(m.group(1))
    return found


def _widened(text: str, start: int, end: int) -> tuple[int, int]:
    """The ends of the whole word, address or number that text[start:end] is a piece of."""
    while start > 0 and not EDGE_RE.match(text[start - 1]):
        start -= 1
    while end < len(text) and not EDGE_RE.match(text[end]):
        end += 1
    end = start + len(text[start:end].rstrip(" .:!?"))
    opened = start > 0 and text[start - 1] == "(" and text.count(")", start, end) > text.count("(", start, end)
    return start - opened, end


def _places(piece: str, text: str) -> list[tuple[int, int]]:
    """Where piece stands in text, leaving out the inside of a longer number."""
    before, after = r"(?<!\d)" if piece[:1].isdigit() else "", r"(?!\d)" if piece[-1:].isdigit() else ""
    return [m.span() for m in re.finditer(before + re.escape(piece) + after, text)]


def _as_written(pieces: list[str], checked: str, original: str) -> list[str]:
    """The addresses, emails or numbers these pieces were cut from: each whole, once, exactly as it stands in original.
    The gate flags pieces (".he" of "www.help.example") of its own copy of checked, which is contacts()'s copy of
    original. So each piece is traced back through both. One that can't be stays as the gate gave it, so a flagged
    field always has at least one word."""
    copies = [R._normal(checked), R._normal(checked, defang=False), (checked, None)]
    plain, spans, lost = original.translate(WIDE_DIGITS), set(), []
    for piece in pieces:
        words = []
        for copy, index in copies:
            places = _places(piece, copy)
            if places:
                source = places if index is None else [(index[a], index[b - 1] + 1) for a, b in places]
                words = [checked[slice(*_widened(checked, a, b))] for a, b in source]
                break
        found = {_widened(plain, a, b) for word in words for a, b in _places(word, plain)}
        spans |= found
        if not found:
            lost.append(piece)
    inside = lambda a, b: any((c, d) != (a, b) and c <= a and b <= d for c, d in spans)
    return list(dict.fromkeys([original[a:b] for a, b in sorted(spans) if not inside(a, b)] + lost))


def exact(word: str, original: str) -> str:
    """word as it stands in original, when a check read it from a copy with plain dashes, single spaces and joined
    accents."""
    for form in (word, unicodedata.normalize("NFD", word)):
        found = re.search("".join(r"\s+" if c == " " else r"[-\u2010-\u2015\u2212]" if c == "-" else re.escape(c) for c in form), original)
        if found:
            return found.group(0)
    return word


def contacts(fields: dict[str, str], given_ids: Iterable[str] = (), address: str | None = None) -> dict[str, list[str]]:
    """{"urls", "phones"}: what the text fields carry that the prompt didn't ask for, each address, email or number
    whole and once, exactly as it is written there. given_ids are the case numbers in
    this row's prompt; an exact, whole copy of one isn't a phone number. Three readings of the gate are wrong for
    this prompt's own words and are put right first. PW, as in "the SF311 app. PW - Street and Sewer Repair", is also a
    web ending (.pw), so a capital PW that no dot touches is spelled out. A Chinese full stop right before a Latin
    capital gets a space, because "SF311。Public Works" would read as an address, as "evil。com" does. So does a full stop
    right before a capitalised word that is no web ending ("SFMTA.If the car")."""
    urls, phones = [], []
    for value in fields.values():
        text = without_allowed_host(plain_codes(str(value or "")))
        text = PW_RE.sub("Public Works", CJK_STOP_RE.sub("。 ", text))
        text = STOP_RE.sub(lambda m: "." if m.group(1).casefold() in R.tlds() else ". ", text)
        for number in given_ids:
            text = re.sub(r"(?<![\d-])" + re.escape(str(number)) + r"(?![\d-])", " ", text)
        found = R.contact_tokens(text, None, address)
        numbers = found["phones"] + E.spelled_numbers(text) + dialled(text) + VANITY_RE.findall(text)
        urls += _as_written(found["urls"], text, str(value or ""))
        phones += _as_written(numbers, text, str(value or ""))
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
            found = name not in COMMON_UNITS and re.search(re.escape(_plain(name)), text, re.IGNORECASE)
            if found:
                hits.append(found.group(0))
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


def names_911(next_steps: str) -> bool:
    """911 as a whole number, in one piece or split (plain_codes), and not as part of a longer one."""
    return bool(NINE_ONE_ONE_RE.search(plain_codes(str(next_steps or ""))))


def _cleaned(text: str, given: Iterable[str]) -> str:
    """text without sf311.org, SF311, San Francisco, the agencies, and every word of the addresses in given, in any case.
    That takes out a whole address, its street part, and a street name on its own."""
    text = without_allowed_host(_plain(text))
    for name in sorted({*map(_plain, R.AGENCY.values()), "SF311", "SF 311", "San Francisco"}, key=len, reverse=True):
        text = re.sub(re.escape(name), " ", text, flags=re.IGNORECASE)
    words = {w for address in given for w in re.findall(r"[^\W_]+", str(address or ""))}
    alone = "|".join(map(re.escape, sorted(words, key=len, reverse=True)))
    return re.sub(rf"(?<![{LATIN}])(?:{alone})(?![{LATIN}])", " ", text, flags=re.IGNORECASE) if words else text


def _counted(words: list[str], lang: str) -> list[str]:
    """The words that speak for lang: its common words, or for Vietnamese any word with one of its letters."""
    if lang == "vi":
        return [w for w in words if VI_LETTERS & set(w.casefold())]
    return [w for w in words if w.casefold() in WORDS[lang]]


def language_finding(text: str, language: str, given: Iterable[str] = ()) -> tuple[str, list[str]]:
    """("right", "wrong" or "unsure" for one field, the words that made it wrong). given: the addresses the prompt
    supplied, left out of the count, as are the agencies, SF311 and sf311.org."""
    text = unicodedata.normalize("NFC", _cleaned(text, given))
    han, other = re.findall(f"[{HAN}]", text), re.findall(f"[{KANA_HANGUL}]", text)
    words = WORD_RE.findall(re.sub(f"[{HAN}{KANA_HANGUL}]", " ", text))
    cyrillic = [w for w in words if re.search("[\u0400-\u04ff]", w)]
    latin = [w for w in words if re.search("[A-Za-z\u00c0-\u024f\u1e00-\u1eff]", w) and w not in cyrillic]
    foreign = [w for w in words if w not in cyrillic and w not in latin] + other
    if language == "zh-Hans":
        if not han:
            return ("wrong", words) if len(words) >= 2 else ("unsure", [])
        old = [c for c in han if c in TRADITIONAL]
        if other or len(han) < len(words):
            return "wrong", other or words
        if len(old) > sum(c in SIMPLIFIED for c in han):
            return "wrong", old
        return ("unsure" if old else "right"), []
    if language == "ru":
        if not cyrillic:
            return ("wrong", latin + han) if han or len(latin) >= 2 else ("unsure", [])
        return ("wrong", han or latin) if han or len(cyrillic) < len(latin) else ("right", [])
    for script in (han, cyrillic, foreign):
        if len(script) > len(latin):
            return "wrong", script
    found = {lang: _counted(latin, lang) for lang in ("en", "es", "fil", "vi")}
    mine = found.pop(language)
    rival = max(found.values(), key=len)
    if len(mine) > len(rival):
        return "right", []
    return ("wrong", rival) if len(rival) >= 2 and len(rival) > len(mine) else ("unsure", [])


def language_verdict(text: str, language: str, given: Iterable[str] = ()) -> str:
    return language_finding(text, language, given)[0]


def wrong_words(text: str, language: str, given: Iterable[str] = ()) -> list[str]:
    """The words that put a field in the wrong language, or [] when it isn't."""
    verdict, words = language_finding(text, language, given)
    return words if verdict == "wrong" else []


def language_check(body: dict[str, Any], language: str, given: Iterable[str] = ()) -> dict[str, list[str]]:
    """{"wrong": fields, "unsure": fields} for the resident's copy in language and the English copy."""
    given = list(given)
    wanted = {**{f: language for f in OWN_FIELDS}, **{f: "en" for f in EN_FIELDS}}
    verdicts = {f: language_verdict(str(body.get(f) or ""), lang, given) for f, lang in wanted.items()}
    return {v: [f for f, got in verdicts.items() if got == v] for v in ("wrong", "unsure")}


def _hits(pattern: re.Pattern, body: dict[str, Any], fields: Iterable[str]) -> list[str]:
    return [m.group(0) for f in fields for m in pattern.finditer(str(body.get(f) or ""))]


def filing_words(body: dict[str, Any]) -> list[str]:
    """Words for filing or sending. The official agency names are taken out first, whole, because one of them is
    "MTA - Access/Mobility Services Received"."""
    fields = {f: _plain(body.get(f)) for f in R.TEXT_FIELDS}
    for name in set(R.AGENCY.values()):
        fields = {f: text.replace(_plain(name), " ") for f, text in fields.items()}
    return _hits(FILING_RE, fields, R.TEXT_FIELDS)


def private_words(body: dict[str, Any]) -> list[str]:
    return _hits(PRIVATE_RE, body, R.TEXT_FIELDS)


def plate_like(body: dict[str, Any]) -> list[str]:
    return _hits(PLATE_RE, body, R.TEXT_FIELDS)
