"""B3: the Claude report writer behind POST /report (A's serve/app.py calls `write_report`).

    from serve.claude_report import write_report, ReportError
    try:
        body = write_report(request_dict, context=context_dict_or_None)
    except ReportError:
        -> HTTP 503; the app shows the classification without a report

- Input: contracts/report.request.schema.json (image_b64, media_type, classification, language,
  chosen_label?, location?, user_note?) plus the optional /context response (nearby_open, fix_time),
  so Claude can say "already reported 2 days ago, add yours as confirmation" and "typically fixed in ~6 days".
- Output: contracts/report.response.schema.json. `agency` is copied from categories.json for the
  chosen category (never trusted from the model), `claude_model` is response.model.
- Model: claude-opus-5-5, official SDK, output_config effort=low, structured output via
  client.beta.messages.with_raw_response.parse(output_format=Report). No temperature/top_p/top_k,
  thinking left on. Refusals: stop_reason == "refusal" -> ReportRefused, read from the raw response
  before the output is validated (parse raises on a refusal that carries text). Server-side fallbacks
  are enabled when the SDK accepts them (betas=["server-side-fallback-2026-07-01"], fallbacks="default"),
  else the same call without them.
- Never calls any SF 311 endpoint. 30 s timeout, no SDK retries (the app answers or 503s within ~30 s).
- Every failure is a ReportError: bad input, API/timeout/connection errors, refusals, Pydantic
  validation inside parse, contract validation. The app never sees a 500 from this module.

V2 routing, by jurisdiction id (`jurisdiction=` or `context["jurisdiction"]`, contract shape
{id, kind, name, county, near_boundary}):
- No jurisdiction, or `sf`: the v1 builder (`build_messages`, prompts/report_v1.txt), unchanged.
- Any other id: prompts/report_v2.txt through `build_messages_v2`, and only when the env var
  REPORT_V2_CITIES (comma-separated pack ids, default empty) lists that id. Otherwise
  ReportUnavailable, "not yet available for this city", raised before any client is built.
- A jurisdiction must carry all five contract fields; a partial one is a ReportError before any
  message is built or any call is made.
- Contacts are structured, not written: the server fills `filing` (name, url, phone, app) from the
  pack, and the v2 prompt shows the model no web address and no phone number. The prompt wraps the
  resident's location and note in tagged blocks, as data, after `redact_contacts` has replaced any
  URL-like or phone-like piece of the note with "[contact removed]".
- After parsing, `agency`, `request_type`, `filing` and `pack_version` are copied from
  contracts/jurisdictions/. `contact_tokens` then checks every text field: anything URL-like or
  phone-like is a ReportContactMismatch, whatever its value. Then `department_problem` checks that
  next_steps names the pack's department and no other known one; a mismatch is a
  ReportDepartmentMismatch. Both fail closed: the API answers 503 and nothing is stripped.
- SF (v1) runs neither check and is not changed.
- Packs are read on first use (`PACKS`), so a pack that cannot be read never breaks import or SF.
"""
from __future__ import annotations

import functools
import json
import os
import re
import unicodedata
from collections.abc import Iterator, Mapping
from enum import Enum
from pathlib import Path
from string import Template
from typing import Any

from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
PROMPT_PATH = Path(__file__).resolve().parent / "prompts" / "report_v1.txt"
CATEGORIES_PATH = ROOT / "contracts" / "categories.json"
RESPONSE_SCHEMA_PATH = ROOT / "contracts" / "report.response.schema.json"
PROMPT_V2_PATH = Path(__file__).resolve().parent / "prompts" / "report_v2.txt"
PACKS_DIR = ROOT / "contracts" / "jurisdictions"
WORK_GROUPS_PATH = ROOT / "contracts" / "work_groups.json"
SF_ID = "sf"
GENERIC_ID = "ca_generic"
V2_PACK_KINDS = ("adapter_city", "generic")
V2_FLAG = "REPORT_V2_CITIES"
JURISDICTION_KEYS = ("id", "kind", "name", "county", "near_boundary")
JURISDICTION_KINDS = ("adapter_city", "ca_city", "ca_unincorporated", "outside_ca")
TEXT_FIELDS = ("title", "description", "title_en", "description_en", "next_steps")
FULL_STOPS = "\u3002\uff61\uff0e\ufe12\ufe52\u2024\u06d4\u0589\u1362\u0964"

MODEL = os.environ.get("REPORT_MODEL", "claude-opus-5-5")
TIMEOUT_S = 30.0
MAX_TOKENS = 4096
NOT_311 = "not_a_311_issue"

LANGUAGE_NAMES = {
    "en": "English", "es": "Spanish (Español)", "zh": "Chinese", "zh-Hans": "Simplified Chinese (简体中文)",
    "zh-Hant": "Traditional Chinese (繁體中文)", "fil": "Filipino", "tl": "Tagalog", "vi": "Vietnamese (Tiếng Việt)",
    "ru": "Russian (Русский)", "ko": "Korean", "ja": "Japanese", "ar": "Arabic", "fr": "French", "pt": "Portuguese",
}


class ReportError(RuntimeError):
    """Any failure that should make /report return 503 (the app then shows the classification only)."""


class ReportRefused(ReportError):
    """Claude declined (stop_reason == 'refusal')."""


class ReportApiError(ReportError):
    """The API call itself failed: a timeout, a status error or a connection error."""


class ReportUnavailable(ReportError):
    """The report writer is not enabled for this jurisdiction yet (the API answers 503)."""


class ReportDepartmentMismatch(ReportError):
    """next_steps names a department that is not the pack's department for the category."""


class ReportContactMismatch(ReportError):
    """The v2 report text carries something URL-like or phone-like. Contacts come from `filing` only."""


# ----------------------------------------------------------------------------
# categories + structured-output model
# ----------------------------------------------------------------------------
def _categories() -> list[dict]:
    return json.loads(CATEGORIES_PATH.read_text(encoding="utf-8"))["classes"]


CATEGORIES = _categories()
LABELS = [c["label"] for c in CATEGORIES]
AGENCY = {c["label"]: c["primary_agency"] for c in CATEGORIES}
DISPLAY = {c["label"]: c["display_name"] for c in CATEGORIES}

Category = Enum("Category", {l: l for l in LABELS + [NOT_311]}, type=str)  # type: ignore[misc]


class Report(BaseModel):
    """Pydantic mirror of contracts/report.response.schema.json minus `claude_model` (filled by us)."""
    category: Category = Field(description="One of the 17 labels, or not_a_311_issue")  # type: ignore[valid-type]
    agrees_with_classifier: bool
    agency: str = Field(description="primary agency for category, exactly as listed; empty for not_a_311_issue")
    title: str = Field(description="In the resident's language, <= 80 characters")
    description: str = Field(description="In the resident's language, 1-3 sentences, what and where")
    title_en: str
    description_en: str = Field(description="English copy for the city")
    next_steps: str = Field(description="In the resident's language")
    emergency: bool = Field(description="Immediate danger: downed wire, gas, fire, injury")
    language: str


# ----------------------------------------------------------------------------
# prompt
# ----------------------------------------------------------------------------
def _fmt_classification(cls: dict[str, Any]) -> str:
    rows = [f"- {i + 1}. `{t.get('label')}` ({t.get('display_name') or DISPLAY.get(t.get('label'), '')}): "
            f"p = {float(t.get('prob', 0.0)):.2f}"
            for i, t in enumerate(cls.get("top_k", []))]
    rows.append(f"- abstain: {cls.get('abstain')} (threshold {cls.get('abstain_threshold')})"
                + ("; the classifier is NOT confident: judge the photo yourself." if cls.get("abstain") else ""))
    if cls.get("used_location"):
        rows.append("- the resident's location was used as a second signal")
    return "\n".join(rows)


def _fmt_context(ctx: dict[str, Any] | None) -> tuple[str, str]:
    """(block for the prompt, one-sentence instruction for next_steps)."""
    if not ctx:
        return "", ""
    lines = []
    sent = []
    nearby = ctx.get("nearby_open") or []
    if nearby:
        n0 = nearby[0]
        lines.append(f"- Already reported: {len(nearby)} open same-type report(s) within 75 m in the last 30 days. "
                     f"Newest: case {n0.get('service_request_id')}, {n0.get('distance_m', 0):.0f} m away, "
                     f"open for {n0.get('days_open', 0):.1f} days, status {n0.get('status')}.")
        sent.append("Mention that a similar report is already open nearby and that this report adds confirmation.")
    ft = ctx.get("fix_time")
    if ft:
        lines.append(f"- Typical fix time for this category: median {ft['median_days']:.1f} days, "
                     f"75% within {ft['p75_days']:.1f} days ({ft.get('scope', '')}, n={ft.get('n')}).")
        sent.append("Give the typical fix time in plain words (e.g. 'usually within about 6 days').")
    if ctx.get("address"):
        lines.append(f"- Nearest city-record address: {ctx['address']}")
    block = ("\n## City context at this location (from SF open data)\n" + "\n".join(lines) + "\n") if lines else ""
    return block, " ".join(sent)


def build_prompt(request: dict[str, Any], context: dict[str, Any] | None = None) -> str:
    cls = request["classification"]
    top1 = cls["top_k"][0]["label"] if cls.get("top_k") else "(none)"
    chosen = request.get("chosen_label")
    loc = request.get("location") or {}
    loc_txt = ", ".join(x for x in [loc.get("address"),
                                     f"({loc['lat']:.5f}, {loc['lng']:.5f})" if "lat" in loc and "lng" in loc else None] if x) or "not provided"
    lang = request.get("language", "en")
    ctx_block, ctx_sentence = _fmt_context(context)
    cats = "\n".join(f"- `{c['label']}`: {c['display_name']}; {c['primary_agency']}" for c in CATEGORIES)
    return Template(PROMPT_PATH.read_text(encoding="utf-8")).substitute(
        categories=cats,
        top1_label=top1,
        chosen_sentence=(f"The resident picked `{chosen}` from the suggestions; use it unless the photo clearly contradicts it."
                         if chosen else ""),
        language=lang,
        language_name=LANGUAGE_NAMES.get(lang, LANGUAGE_NAMES.get(lang.split("-")[0], lang)),
        classification=_fmt_classification(cls),
        location=loc_txt,
        note=(request.get("user_note") or "none").strip(),
        context_block=ctx_block,
        context_sentence=ctx_sentence,
    )


def build_messages(request: dict[str, Any], context: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """One user turn: the image block first, then the instructions (role brief B3)."""
    return [{
        "role": "user",
        "content": [
            {"type": "image", "source": {"type": "base64", "media_type": request["media_type"], "data": request["image_b64"]}},
            {"type": "text", "text": build_prompt(request, context)},
        ],
    }]


# ----------------------------------------------------------------------------
# V2: jurisdiction packs, the non-SF prompt, server-filled fields
# ----------------------------------------------------------------------------
class Packs(Mapping):
    """contracts/jurisdictions/ by pack id, read on first use and not at import: a pack that cannot
    be read fails the report that needs it, inside write_report, and no other."""

    def __init__(self) -> None:
        self._loaded: dict[str, dict[str, Any]] = {}
        self._departments: list[str] | None = None

    def __getitem__(self, pack_id: str) -> dict[str, Any]:
        if not isinstance(pack_id, str) or not re.fullmatch(r"[a-z0-9_]+", pack_id):
            raise KeyError(pack_id)
        if pack_id not in self._loaded:
            path = PACKS_DIR / f"{pack_id}.json"
            if not path.is_file():
                raise KeyError(pack_id)
            self._loaded[pack_id] = json.loads(path.read_text(encoding="utf-8"))
        return self._loaded[pack_id]

    def __iter__(self) -> Iterator[str]:
        return iter(sorted(p.stem for p in PACKS_DIR.glob("*.json") if re.fullmatch(r"[a-z0-9_]+", p.stem)))

    def __len__(self) -> int:
        return sum(1 for _ in self)

    def departments(self) -> list[str]:
        """Every department any pack or the SF category list names, longest first."""
        if self._departments is None:
            named = {d for pack in self.values() for t in pack["types"].values() for d in t["department"]}
            self._departments = sorted(named | set(AGENCY.values()), key=len, reverse=True)
        return self._departments


PACKS = Packs()
_work_groups: dict[str, Any] = {}


def work_groups() -> dict[str, str]:
    if not _work_groups:
        _work_groups.update(json.loads(WORK_GROUPS_PATH.read_text(encoding="utf-8"))["labels"])
    return _work_groups


def v2_enabled() -> set[str]:
    return {x.strip() for x in os.environ.get(V2_FLAG, "").split(",") if x.strip()}


def v2_pack(pack_id: Any) -> dict[str, Any] | None:
    pack = PACKS.get(pack_id) if isinstance(pack_id, str) else None
    return pack if pack and pack_id != SF_ID and pack["kind"] in V2_PACK_KINDS else None


def resolve_jurisdiction(jurisdiction: dict[str, Any] | None, context: dict[str, Any] | None) -> dict[str, Any] | None:
    j = jurisdiction if jurisdiction is not None else (context or {}).get("jurisdiction")
    if j is None:
        return None
    if not isinstance(j, dict) or not isinstance(j.get("id"), str) or not j["id"]:
        raise ReportError("jurisdiction needs an id")
    return j


def jurisdiction_problem(j: Any) -> str | None:
    """None when j has every field of the contract's jurisdiction object, else what is wrong."""
    if not isinstance(j, dict):
        return "jurisdiction is not an object"
    missing = [k for k in JURISDICTION_KEYS if k not in j]
    if missing:
        return f"jurisdiction is missing {', '.join(missing)}"
    if not isinstance(j["id"], str) or not j["id"] or not isinstance(j["name"], str) or not j["name"]:
        return "jurisdiction needs a non-empty id and name"
    if j["kind"] not in JURISDICTION_KINDS:
        return f"jurisdiction kind must be one of {', '.join(JURISDICTION_KINDS)}"
    if j["county"] is not None and not isinstance(j["county"], str):
        return "jurisdiction county must be a string or null"
    if not isinstance(j["near_boundary"], bool):
        return "jurisdiction near_boundary must be true or false"
    return None


def require_jurisdiction(j: Any) -> None:
    problem = jurisdiction_problem(j)
    if problem:
        raise ReportError(problem)


def generic_place(j: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    """(the ca_generic place entry or None, the name to show). City by name, then the county."""
    places = {(p["kind"], p["name"].casefold()): p for p in PACKS[GENERIC_ID]["places"]}
    name = str(j.get("name") or "")
    county = str(j.get("county") or "")
    if j.get("kind") == "ca_city":
        hit = places.get(("city", name.casefold()))
        if hit:
            return hit, hit["name"]
    hit = places.get(("county", (county or name).casefold()))
    if hit:
        return hit, f"{hit['name']} County"
    return None, name or (f"{county} County" if county else "this place")


def request_type_for(pack_id: str, label: str) -> dict[str, Any] | None:
    t = PACKS[pack_id]["types"].get(label)
    if not t or label not in work_groups():
        return None
    return {"name": t["request_type"][0], "department": t["department"][0] if t["department"] else None,
            "authority_group": work_groups()[label], "live_check": bool(t["live_check"])}


def filing_for(j: dict[str, Any], label: str | None = None) -> dict[str, Any]:
    pack = PACKS[j["id"]]
    if pack["kind"] == "generic":
        place, shown = generic_place(j)
        if not place:
            return {"name": shown, "url": None, "phone": None, "app": None, "verified_on": None}
        return {"name": shown, "url": place["web"], "phone": place["phone"], "app": place["app"],
                "verified_on": place["verified_on"]}
    ch = pack["channels"]
    web = ch.get("web") or {}
    app = ch.get("app_ios") or ch.get("app_android") or {}
    out = {"name": web.get("name") or pack["name"], "url": web.get("url"),
           "phone": ch["phone"][0]["number"] if ch["phone"] else None, "app": app.get("name"),
           "verified_on": pack["last_verified"]}
    redirect = (pack["not_handled"].get(label) or {}).get("redirect") if label else None
    if redirect:
        out.update(name=redirect["name"], url=redirect["url"], phone=redirect["phone"])
    return out


def pack_version_for(pack_id: str) -> str:
    return PACKS[pack_id]["pack_version"]


def _place_line(j: dict[str, Any]) -> str:
    county = j.get("county")
    if j.get("kind") == "ca_unincorporated":
        return f"- Place: an unincorporated part of {county or j.get('name')} County, California."
    return f"- Place: {j.get('name')}, California" + (f" ({county} County)." if county else ".")


def _jurisdiction_block(j: dict[str, Any]) -> tuple[str, str]:
    """(block for the prompt, the place name used in the instructions). It names the service, its
    apps and its phone lines, and shows no web address and no phone number: those reach the resident
    through the server-filled `filing` field, never through the model."""
    pack = PACKS[j["id"]]
    lines = [_place_line(j)]
    if pack["kind"] == "generic":
        place, shown = generic_place(j)
        f = filing_for(j)
        if f["url"] or f["phone"] or f["app"]:
            lines.append(f"- Reports here go to {shown} itself. Its confirmed channels:")
            if f["url"]:
                lines.append("  - Web: its own reporting page")
            if f["app"]:
                lines.append(f"  - App: {f['app']}")
            if f["phone"]:
                lines.append("  - Phone: its own phone line")
        else:
            lines.append(f"- Reports here go to {shown} itself. No filing link or phone number is confirmed for it: "
                         f"tell the resident to contact {shown} directly.")
        lines.append("- No department is named for this place.")
        lines.append(f"- Emergencies: {pack['emergency']['number']}.")
        return "\n".join(lines), shown
    ch = pack["channels"]
    service = (ch.get("web") or {}).get("name") or pack["name"]
    lines.append(f"- The city's own service for street problems: {service}. Its confirmed channels:")
    if ch.get("web"):
        lines.append(f"  - Web: {ch['web']['name']}")
    if ch.get("app_ios"):
        lines.append(f"  - iPhone app: {ch['app_ios']['name']}")
    if ch.get("app_android"):
        lines.append(f"  - Android app: {ch['app_android']['name']}")
    for phone in ch["phone"]:
        lines.append(f"  - Phone line: {phone['label']}")
    hours = ch.get("hours") or {}
    if hours.get("phone"):
        lines.append(f"  - Phone hours: {hours['phone']}")
    lines.append(f"- Emergencies: {pack['emergency']['number']}."
                 + (f" {pack['emergency']['note']}" if pack["emergency"].get("note") else ""))
    return "\n".join(lines), pack["name"]


def _fmt_context_v2(ctx: dict[str, Any] | None, place_name: str) -> tuple[str, str]:
    """(block for the v2 prompt, one-sentence instruction for next_steps). Like _fmt_context, without
    the case id: a long number the model could repeat would trip the contact gate."""
    if not ctx:
        return "", ""
    lines = []
    sent = []
    nearby = ctx.get("nearby_open") or []
    if nearby:
        n0 = nearby[0]
        lines.append(f"- Already reported: {len(nearby)} open same-type report(s) within 75 m in the last 30 days. "
                     f"Newest: {float(n0.get('distance_m', 0)):.0f} m away, open for {float(n0.get('days_open', 0)):.1f} days.")
        sent.append("Mention that a similar report is already open nearby and that this report adds confirmation.")
    ft = ctx.get("fix_time")
    if ft:
        lines.append(f"- Typical fix time for this category: median {float(ft['median_days']):.1f} days, "
                     f"75% within {float(ft['p75_days']):.1f} days.")
        sent.append("Give the typical fix time in plain words (e.g. 'usually within about 6 days').")
    block = (f"\n## City context at this location (from {place_name} open data)\n" + "\n".join(lines) + "\n") if lines else ""
    return block, " ".join(sent)


def _categories_v2(pack: dict[str, Any]) -> str:
    rows = []
    service = ((pack["channels"].get("web") or {}).get("name")) or pack["name"]
    for c in CATEGORIES:
        label = c["label"]
        row = f"- `{label}`: {c['display_name']}"
        t = pack["types"].get(label)
        if t:
            dept = t["department"][0] if t["department"] else None
            row += f"; request type \"{t['request_type'][0]}\"; " + (f"department {dept}" if dept else "no department named")
        elif label in pack["not_handled"]:
            row += f"; not handled by {service}"
        rows.append(row)
    return "\n".join(rows)


def as_data(text: str) -> str:
    """Resident text for a tagged block of the v2 prompt: it cannot open or close a tag."""
    text = str(text).replace("&", "&amp;")
    return re.sub("[>\uff1e\ufe65]", "&gt;", re.sub("[<\uff1c\ufe64]", "&lt;", text))


def location_text(request: dict[str, Any]) -> str:
    """The resident's location as the v2 prompt shows it: the address with any web address removed
    (its street number and ZIP stay), then the coordinates."""
    loc = request.get("location") or {}
    spot = f"({loc['lat']:.5f}, {loc['lng']:.5f})" if "lat" in loc and "lng" in loc else None
    address = redact_contacts(str(loc["address"]), urls_only=True) if loc.get("address") else None
    return ", ".join(x for x in [address, spot] if x) or "not provided"


def v2_client_fields(request: dict[str, Any]) -> tuple[dict[str, Any], str | None, str]:
    """(classification, chosen label, language) for the v2 prompt, or ReportError. These reach the
    prompt outside the tagged blocks, so nothing free-form from the client is kept: every label must
    be one of LABELS, the language one of LANGUAGE_NAMES, a display name comes from DISPLAY, and the
    numbers and flags are coerced."""
    cls = request["classification"]
    chosen = request.get("chosen_label")
    lang = request.get("language", "en")
    if chosen is not None and chosen not in LABELS:
        raise ReportError("chosen_label is not a known category")
    if not isinstance(lang, str) or lang not in LANGUAGE_NAMES:
        raise ReportError("language is not a supported code")
    top_k = []
    for t in cls.get("top_k") or []:
        if t.get("label") not in LABELS or isinstance(t.get("prob"), (str, bool)):
            raise ReportError("classification.top_k needs known labels and numeric probabilities")
        top_k.append({"label": t["label"], "display_name": DISPLAY[t["label"]], "prob": float(t["prob"])})
    threshold = cls.get("abstain_threshold")
    if threshold is not None and (isinstance(threshold, (str, bool)) or not isinstance(threshold, (int, float))):
        raise ReportError("classification.abstain_threshold is not a number")
    return ({"top_k": top_k, "abstain": bool(cls.get("abstain")), "abstain_threshold": threshold,
             "used_location": bool(cls.get("used_location"))}, chosen, lang)


def build_prompt_v2(request: dict[str, Any], context: dict[str, Any] | None, jurisdiction: dict[str, Any]) -> str:
    pack = PACKS[jurisdiction["id"]]
    cls, chosen, lang = v2_client_fields(request)
    top1 = cls["top_k"][0]["label"] if cls.get("top_k") else "(none)"
    loc_txt = location_text(request)
    block, place_name = _jurisdiction_block(jurisdiction)
    ctx_block, ctx_sentence = _fmt_context_v2(context, place_name)
    return Template(PROMPT_V2_PATH.read_text(encoding="utf-8")).substitute(
        place_name=place_name,
        jurisdiction_block=block,
        categories=_categories_v2(pack),
        top1_label=top1,
        chosen_sentence=(f"The resident picked `{chosen}` from the suggestions; use it unless the photo clearly contradicts it."
                         if chosen else ""),
        language=lang,
        language_name=LANGUAGE_NAMES.get(lang, LANGUAGE_NAMES.get(lang.split("-")[0], lang)),
        classification=_fmt_classification(cls),
        location=as_data(loc_txt),
        note=as_data(redact_contacts((request.get("user_note") or "none").strip())),
        context_block=ctx_block,
        context_sentence=ctx_sentence,
        emergency_number=pack["emergency"]["number"],
    )


def build_messages_v2(request: dict[str, Any], context: dict[str, Any] | None, jurisdiction: dict[str, Any]) -> list[dict[str, Any]]:
    """The same single user turn as v1: the image block, then the instructions. No system prompt, no caching."""
    return [{
        "role": "user",
        "content": [
            {"type": "image", "source": {"type": "base64", "media_type": request["media_type"], "data": request["image_b64"]}},
            {"type": "text", "text": build_prompt_v2(request, context, jurisdiction)},
        ],
    }]


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[\u2010-\u2015\u2212]", "-", text)).strip()


def _named(name: str, text: str, flags: int = 0) -> bool:
    return re.search(r"(?<![A-Za-z0-9])" + re.escape(_norm(name)) + r"(?![A-Za-z0-9])", text, flags) is not None


def department_problem(next_steps: str, pack_id: str, category: str, emergency: bool = False) -> str | None:
    """None when next_steps agrees with the pack, else what is wrong. An emergency names no department."""
    if emergency:
        return None
    t = PACKS[pack_id]["types"].get(category) or {}
    allowed = list(t.get("department") or [])
    text = _norm(next_steps)
    if allowed and not _named(allowed[0], text, re.IGNORECASE):
        return f"next_steps does not name the pack's department ({allowed[0]})"
    for name in sorted(allowed, key=len, reverse=True):
        text = re.sub(re.escape(_norm(name)), " ", text, flags=re.IGNORECASE)
    for name in PACKS.departments():
        if name.casefold() not in {a.casefold() for a in allowed} and _named(name, text, re.IGNORECASE):
            return f"next_steps names {name}, which is not the pack's department for {category}"
    return None


def v2_fields(jurisdiction: dict[str, Any], category: str) -> dict[str, Any]:
    pack_id = jurisdiction["id"]
    label = category if category != NOT_311 else None
    return {"jurisdiction": {k: jurisdiction.get(k) for k in JURISDICTION_KEYS},
            "request_type": request_type_for(pack_id, label) if label else None,
            "filing": filing_for(jurisdiction, label),
            "pack_version": pack_version_for(pack_id)}


REDACTED = "[contact removed]"
ABBREVIATIONS = {
    "en": ["e.g.", "i.e.", "U.S.", "U.S.A.", "a.m.", "p.m.", "St.", "Ave.", "Blvd.", "Rd.", "Dr.", "Ln.", "Ct.", "Pl.", "Hwy.",
           "Mt.", "Ft.", "Mr.", "Mrs.", "Ms.", "Jr.", "Sr.", "No.", "vs.", "etc.", "approx.", "Dept.", "Apt.", "Ste."],
    "es": ["p.ej.", "p. ej.", "EE.UU.", "EE. UU.", "Sr.", "Sra.", "Av.", "Avda.", "Ud.", "Uds.", "etc.", "C.P."],
    "zh-Hans": ["No."],
    "fil": ["hal.", "atbp.", "Blg.", "Gng.", "Bb.", "Brgy."],
    "vi": ["TP.HCM", "TP.", "Q.", "P.", "v.v.", "tr."],
    "ru": ["\u0442.\u0434.", "\u0442.\u0435.", "\u0442.\u043f.", "\u0443\u043b.", "\u0433.", "\u0434.", "\u043f\u0440.", "\u043f\u0440\u043e\u0441\u043f.", "\u0438\u043c.", "\u0441\u043c.",
           "\u0434\u0440.", "\u0442\u0435\u043b."],
}
IGNORABLE = ("\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164"
             "\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff8\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff")
FORMAT_CHARS = "".join(chr(c) for c in range(0x80, 0x20000) if unicodedata.category(chr(c)) == "Cf" and chr(c) not in "-]\\^")
STRIP_RE = re.compile("[" + IGNORABLE + FORMAT_CHARS + "]")
WIDE_DIGIT_RE = re.compile(r"(?![0-9])\d")
CJK = r"\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\U00020000-\U0003ffff"
CJK_RE = re.compile("[" + CJK + "]")
JOINERS = r"[\s.\-/()+_,\u00b7\u2022\u30fbOo]"
DIGIT_RUN_RE = re.compile(r"\d(?:" + JOINERS + r"{0,3}\d){6,}")
VANITY_RE = re.compile(r"(?<![A-Za-z0-9])(?:\+?1[-. ]?)?\(?(\d{3})\)?([-. ]?)([A-Z0-9][A-Z0-9-]{3,11})(?![A-Za-z0-9])")
TOLL_FREE = ("800", "833", "844", "855", "866", "877", "888")
ORDINAL_RE = re.compile(r"(?:st|nd|rd|th)\b")
URL_MARK_RE = re.compile(r"://|www\.|[^\W_]@[^\W_]", re.IGNORECASE)
IPV4_RE = re.compile(r"(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])")
SERVER_SHAPES_RE = re.compile(
    r"(?<![\d-])9\d{4}(?:-\d{4})?(?![\d-]|[ .]\d)"
    r"|(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])"
    r"|(?<![\d/])\d{1,2}/\d{1,2}/\d{4}(?![\d/])"
    r"|\(-?\d{1,3}\.\d{5}, -?\d{1,3}\.\d{5}\)")
ABBREVIATION_RE = re.compile(
    r"(?<![^\W_])(?<!\.)(?:" + "|".join(re.escape(a) for a in sorted({x for v in ABBREVIATIONS.values() for a in v for x in (a, a[:1].upper() + a[1:])},
                                                                     key=len, reverse=True))
    + r")(?=[\s,;:!?)\]\"']|$|[A-Z][A-Za-z]{3}|(?![A-Za-z])[^\W\d_]{3})")
LABEL_SCAN = 64


def _plain(text: str) -> str:
    """The text the gate matches on: NFKC; no Default_Ignorable_Code_Point or format character; every
    dash as "-"; every decimal digit as ASCII; a Unicode full stop between two ASCII letters or
    digits as "."."""
    text = str(text)
    if text.isascii():
        return text
    text = unicodedata.normalize("NFKC", STRIP_RE.sub("", unicodedata.normalize("NFKC", text)))
    text = re.sub(r"[\u2010-\u2015\u2212]", "-", text)
    text = re.sub(f"(?<=[A-Za-z0-9])[{FULL_STOPS}](?=[A-Za-z0-9])", ".", text)
    return WIDE_DIGIT_RE.sub(lambda m: str(unicodedata.digit(m.group(0), 0)), text)


def _keep_length(m: re.Match) -> str:
    return "\x00" * len(m.group(0))


@functools.lru_cache(maxsize=256)
def _names_re(names: tuple[str, ...]) -> re.Pattern | None:
    parts = [re.escape(_plain(n)) for n in sorted(set(names), key=len, reverse=True) if n]
    return re.compile("|".join(parts), re.IGNORECASE) if parts else None


def _blanked(text: str, names: tuple[str, ...] = ()) -> str:
    """text, already _plain, with the shapes the server controls blanked at the same length: the
    pack's service and app names, the pre-registered ABBREVIATIONS, California ZIP and ZIP+4, ISO and
    numeric dates, and coordinates as location_text formats them."""
    pattern = _names_re(names)
    if pattern:
        text = pattern.sub(_keep_length, text)
    return SERVER_SHAPES_RE.sub(_keep_length, ABBREVIATION_RE.sub(_keep_length, text))


def _dot_is_url(text: str, at: int) -> bool:
    """A "." followed by two or more letters, attached to what comes before it. ASCII letters always
    count. Other letters count when the label before the dot has a letter or is a blanked pack name (so
    "1.<CJK>" does not)."""
    after = text[at + 1:at + 3]
    if at == 0 or len(after) < 2 or not after[0].isalpha() or not (after[1].isalpha() or unicodedata.category(after[1])[0] == "M"):
        return False
    before = text[at - 1]
    if before.isspace() or before == ".":
        return False
    if after.isascii():
        return True
    if before == "\x00" or CJK_RE.match(before):
        return True
    start = at
    while start > 0 and at - start < LABEL_SCAN and (text[start - 1].isalnum() or text[start - 1] == "-") \
            and not CJK_RE.match(text[start - 1]):
        start -= 1
    return any(c.isalpha() for c in text[start:at])


def _url_spans(text: str) -> list[tuple[int, int]]:
    spans = [m.span() for m in URL_MARK_RE.finditer(text)] + [m.span() for m in IPV4_RE.finditer(text)]
    at = text.find(".")
    while at != -1:
        if _dot_is_url(text, at):
            spans.append((at, at + 3))
        at = text.find(".", at + 1)
    return sorted(spans)


def _phone_spans(text: str, strict: bool) -> list[tuple[int, int]]:
    """Runs of 7 or more digits joined by at most 3 JOINERS, and vanity numbers. Unless strict, the
    last group of a run is a street name, and not part of the number, when it has at most 3 digits,
    follows a space and carries an ordinal ending ("18300 61st Ave")."""
    spans = []
    for m in DIGIT_RUN_RE.finditer(text):
        end = m.end()
        street = None if strict or not ORDINAL_RE.match(text, end) else re.search(r" \d{1,3}$", m.group(0))
        if street:
            end = m.start() + street.start()
        if sum(c.isdigit() for c in text[m.start():end]) >= 7:
            spans.append((m.start(), end))
    for m in VANITY_RE.finditer(text):
        area, gap, tail = m.group(1), m.group(2), m.group(3)
        if sum("A" <= c <= "Z" for c in tail) >= 4 and (gap in ("-", ".") or area in TOLL_FREE):
            spans.append(m.span())
    return sorted(spans)


def contact_spans(text: str, names: tuple[str, ...] = (), strict: bool = False) -> tuple[str, list, list]:
    """(the _plain text, URL spans, phone spans). Deny-all: nothing is looked up, no value is allowed."""
    plain = _plain(text)
    blanked = _blanked(plain, names)
    return plain, _url_spans(blanked), _phone_spans(blanked, strict)


def contact_tokens(text: str, jurisdiction: dict[str, Any] | None = None, strict: bool = False) -> dict[str, list[str]]:
    """{"urls": [...], "phones": [...]}: every URL-like and phone-like piece of text. Any hit in the
    model's free text fails the report closed. The one gate for eval/city_report_eval.py and for the
    v2 API path.
    - URL-like: "://", "www.", word@word, a "." followed by two or more letters (_dot_is_url), an
      IPv4 address.
    - Phone-like: 7 or more digits joined by at most 3 of space, . - / ( ) + _ , a middle dot or a
      letter O; and a vanity number (three digits, then 4 or more capitals).
    - Blanked first: the pack's service and app names, ABBREVIATIONS, California ZIPs, dates and
      server-formatted coordinates. Short codes such as 911 and 311 have under 7 digits and pass."""
    names = tuple(pack_contacts(jurisdiction)["names"]) if jurisdiction else ()
    plain, urls, phones = contact_spans(text, names, strict)
    return {"urls": [plain[a:b] for a, b in urls], "phones": [plain[a:b] for a, b in phones]}


def redact_contacts(text: str, urls_only: bool = False) -> str:
    """Resident text for the v2 prompt, with every URL-like or phone-like piece replaced by REDACTED,
    so it cannot come back in the model's answer. Text with nothing to remove is returned unchanged.
    A URL takes its whole run of non-space characters with it. urls_only keeps numbers: an address
    needs its street number and ZIP."""
    plain, urls, phones = contact_spans(text, strict=True)
    out, at = [], 0
    for a, b, is_url in sorted([(a, b, True) for a, b in urls] + ([] if urls_only else [(a, b, False) for a, b in phones])):
        if a < at:
            continue
        while is_url and a > at and b - a < 4 * LABEL_SCAN and not plain[a - 1].isspace():
            a -= 1
        while is_url and b < len(plain) and b - a < 8 * LABEL_SCAN and not plain[b].isspace():
            b += 1
        out.append(plain[at:a] + REDACTED)
        at = b
    if not out:
        return text
    return "".join(out) + plain[at:]


def pack_contacts(jurisdiction: dict[str, Any]) -> dict[str, list[str]]:
    """The web addresses, phone strings and service or app names the pack confirms for this place."""
    pack = PACKS[jurisdiction["id"]]
    filing = filing_for(jurisdiction)
    urls = [filing["url"]]
    phones = [pack["emergency"]["number"], filing["phone"]]
    names = [filing["name"], filing["app"]]
    channels = pack["channels"]
    for key in ("web", "web_alt", "app_ios", "app_android"):
        link = channels.get(key)
        if link:
            urls.append(link["url"])
            names.append(link["name"])
    phones += [p["number"] for p in channels["phone"]]
    for entry in pack["not_handled"].values():
        urls.append(entry["redirect"]["url"])
        phones.append(entry["redirect"]["phone"])
    return {"urls": [u for u in urls if u], "phones": [p for p in phones if p], "names": [n for n in names if n]}


def report_text(body: dict[str, Any]) -> str:
    return " | ".join(str(body.get(k) or "") for k in TEXT_FIELDS)


# ----------------------------------------------------------------------------
# the call
# ----------------------------------------------------------------------------
def _validate_request(request: dict[str, Any]) -> None:
    for k in ("image_b64", "media_type", "classification", "language"):
        if k not in request:
            raise ReportError(f"request missing `{k}`")
    if request["media_type"] not in ("image/jpeg", "image/png", "image/webp"):
        raise ReportError(f"unsupported media_type {request['media_type']}")
    top_k = request["classification"].get("top_k") if isinstance(request["classification"], dict) else None
    if not top_k or not isinstance(top_k, list):
        raise ReportError("classification.top_k is empty")
    for t in top_k:
        if not isinstance(t, dict) or "label" not in t or "prob" not in t:
            raise ReportError("classification.top_k items need label and prob")


def _client(timeout: float):
    """Authenticates with ANTHROPIC_API_KEY and nothing else. Passing api_key explicitly stops the SDK
    reading ANTHROPIC_AUTH_TOKEN, a profile or federation settings, so a server without the key can't spend."""
    import anthropic
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise ReportError("ANTHROPIC_API_KEY is not set")
    # max_retries=0: the live path must answer (or 503) within ~timeout, not timeout x retries
    return anthropic.Anthropic(api_key=key, timeout=timeout, max_retries=0)


def _call(client, messages: list[dict[str, Any]], fallbacks: bool = True):
    """messages.parse through the raw-response wrapper, so stop_reason can be read before the
    structured output is validated. Server-side fallbacks when the SDK supports them, unless
    fallbacks is False: then only MODEL can answer."""
    import anthropic
    common = dict(model=MODEL, max_tokens=MAX_TOKENS, messages=messages, output_format=Report,
                  output_config={"effort": "low"})
    raw_parse = client.beta.messages.with_raw_response.parse
    if not fallbacks:
        return raw_parse(**common)
    try:
        return raw_parse(betas=["server-side-fallback-2026-07-01"], fallbacks="default", **common)
    except TypeError as e:  # older SDK: no `fallbacks` kwarg. Any other TypeError is a real bug -> ReportError
        if "fallbacks" in str(e) or "unexpected keyword" in str(e):
            return raw_parse(**common)
        raise
    except anthropic.BadRequestError as e:  # API rejected the beta: retry without it
        if "fallback" in str(e).lower() or "beta" in str(e).lower():
            return raw_parse(**common)
        raise


def write_report(request: dict[str, Any], context: dict[str, Any] | None = None, client=None,
                 timeout: float = TIMEOUT_S, jurisdiction: dict[str, Any] | None = None) -> dict[str, Any]:
    """Return a dict matching contracts/report.response.schema.json, or raise ReportError.

    Every failure mode becomes a ReportError (A's app maps it to 503): bad input, SDK/API errors,
    timeouts, a refusal, a structured output that fails Pydantic validation inside `parse`, or a
    body that fails the contract schema. Nothing else escapes."""
    try:
        return _write_report(request, context, client, timeout, jurisdiction)
    except ReportError:
        raise
    except Exception as e:  # pydantic.ValidationError, KeyError, TypeError, anything unexpected
        raise ReportError(f"{type(e).__name__}: {str(e)[:200]}") from e


def draft_report_v2(request: dict[str, Any], context: dict[str, Any] | None, jurisdiction: dict[str, Any],
                    client=None, timeout: float = TIMEOUT_S, meter: list | None = None,
                    fallbacks: bool = True) -> dict[str, Any]:
    """The v2 body with the pack's fields, before the contact and department checks. For
    eval/city_report_eval.py, which measures those checks; the API path is write_report, which also
    applies REPORT_V2_CITIES. `meter`, when given, receives {"usage", "model"} for each answered call. With fallbacks=False
    no other model can answer."""
    try:
        _validate_request(request)
        if not isinstance(jurisdiction, dict) or v2_pack(jurisdiction.get("id")) is None:
            raise ReportUnavailable("the report writer is not yet available for this city")
        require_jurisdiction(jurisdiction)
        return _draft_v2(request, context, jurisdiction, client, timeout, meter, fallbacks)
    except ReportError:
        raise
    except Exception as e:
        raise ReportError(f"{type(e).__name__}: {str(e)[:200]}") from e


def _ask(client, messages: list[dict[str, Any]], timeout: float, meter: list | None = None, fallbacks: bool = True):
    """(parsed Report, response). A refusal is read from the raw response before the output is validated."""
    import anthropic

    try:
        raw = _call(client, messages, fallbacks)
    except anthropic.APITimeoutError as e:
        raise ReportApiError(f"claude timeout after {timeout}s") from e
    except anthropic.APIStatusError as e:
        raise ReportApiError(f"claude api error {e.status_code}: {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise ReportApiError(f"claude connection error: {e}") from e

    payload = raw.http_response.json()
    if meter is not None and isinstance(payload.get("usage"), dict):
        meter.append({"usage": payload["usage"], "model": payload.get("model")})
    if payload.get("stop_reason") == "refusal":
        raise ReportRefused(f"claude refused ({(payload.get('stop_details') or {}).get('category')})")
    resp = raw.parse()
    parsed = getattr(resp, "parsed_output", None)
    if parsed is None:
        raise ReportError(f"no structured output (stop_reason={getattr(resp, 'stop_reason', None)})")
    return parsed, resp


def _category(parsed) -> str:
    return parsed.category.value if isinstance(parsed.category, Enum) else str(parsed.category)


def _body(request: dict[str, Any], parsed, resp, agency: str) -> dict[str, Any]:
    category = _category(parsed)
    top1 = request["classification"]["top_k"][0]["label"]
    return {
        "category": category,
        "agrees_with_classifier": category == top1,
        "agency": agency,
        "title": parsed.title[:80],
        "description": parsed.description,
        "title_en": parsed.title_en,
        "description_en": parsed.description_en,
        "next_steps": parsed.next_steps,
        "emergency": bool(parsed.emergency),
        "language": request.get("language", "en"),
        "claude_model": getattr(resp, "model", MODEL),
    }


def _checked(out: dict[str, Any]) -> dict[str, Any]:
    errors = validate_response(out)
    if errors:
        raise ReportError("report does not match contract: " + "; ".join(errors))
    return out


def _draft_v2(request: dict[str, Any], context: dict[str, Any] | None, jurisdiction: dict[str, Any], client,
              timeout: float, meter: list | None = None, fallbacks: bool = True) -> dict[str, Any]:
    messages = build_messages_v2(request, context, jurisdiction)
    client = client or _client(timeout)
    parsed, resp = _ask(client, messages, timeout, meter, fallbacks)
    fields = v2_fields(jurisdiction, _category(parsed))
    out = _body(request, parsed, resp, (fields["request_type"] or {}).get("department") or "")
    out.update(fields)
    return _checked(out)


def _write_report(request: dict[str, Any], context: dict[str, Any] | None, client, timeout: float,
                  jurisdiction: dict[str, Any] | None = None) -> dict[str, Any]:
    _validate_request(request)
    j = resolve_jurisdiction(jurisdiction, context)
    if j is not None and j["id"] != SF_ID:
        if v2_pack(j["id"]) is None or j["id"] not in v2_enabled():
            raise ReportUnavailable("the report writer is not yet available for this city")
        require_jurisdiction(j)
        out = _draft_v2(request, context, j, client, timeout)
        found = contact_tokens(report_text(out), j)
        if found["urls"] or found["phones"]:
            raise ReportContactMismatch(f"the report text has {len(found['urls'])} URL-like and "
                                        f"{len(found['phones'])} phone-like piece(s); v2 text carries none")
        problem = department_problem(out["next_steps"], j["id"], out["category"], out["emergency"])
        if problem:
            raise ReportDepartmentMismatch(problem)
        return out

    if j is not None:
        require_jurisdiction(j)
    client = client or _client(timeout)
    parsed, resp = _ask(client, build_messages(request, context), timeout)
    category = _category(parsed)
    out = _body(request, parsed, resp, AGENCY.get(category, "") if category != NOT_311 else "")
    if j is not None:
        out.update(v2_fields(j, category))
    return _checked(out)


def validate_response(body: dict[str, Any]) -> list[str]:
    try:
        from jsonschema import Draft202012Validator
    except ImportError:
        return []
    schema = json.loads(RESPONSE_SCHEMA_PATH.read_text(encoding="utf-8"))
    return [e.message for e in Draft202012Validator(schema).iter_errors(body)]


def load_dotenv(path: Path = ROOT / ".env") -> None:
    """Minimal .env loader (KEY=value lines) so local smoke tests pick up ANTHROPIC_API_KEY."""
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except OSError:
        pass


if __name__ == "__main__":  # smoke test: python -m serve.claude_report <image.jpg> [language]
    import base64
    import sys

    load_dotenv()
    if not os.environ.get("ANTHROPIC_API_KEY"):
        sys.exit("set ANTHROPIC_API_KEY in .env (copy .env.example) before the smoke test")
    img = Path(sys.argv[1])
    lang = sys.argv[2] if len(sys.argv) > 2 else "es"
    cls = json.loads((ROOT / "contracts" / "examples" / "classify.response.json").read_text(encoding="utf-8"))
    ctx = json.loads((ROOT / "contracts" / "examples" / "context.response.json").read_text(encoding="utf-8"))
    req = {"image_b64": base64.standard_b64encode(img.read_bytes()).decode(), "media_type": "image/jpeg",
           "classification": cls, "language": lang, "location": {"lat": 37.80, "lng": -122.45, "address": "3601 Lyon St"},
           "user_note": None}
    print(json.dumps(write_report(req, context=ctx), indent=2, ensure_ascii=False))
