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
- Model: claude-opus-5-5 (REPORT_MODEL sets another), official SDK, structured output via
  client.beta.messages.with_raw_response.parse(output_format=Report). No temperature/top_p/top_k,
  thinking left on. Server-side fallbacks are enabled when the SDK accepts them
  (betas=["server-side-fallback-2026-07-01"], fallbacks="default"), else the same call without them.
- Effort: output_config effort comes from REPORT_EFFORT, one of low, medium, high, xhigh or max, default low
  (unset or empty). Any other value is a ReportEffortRefused before a client is built or a call is made. The API
  checks it too (effort_ok): /health says report_ready false and /report answers 503 before the report budget.
- stop_reason is read from the raw response before the output is validated. "refusal" -> ReportRefused. Only
  "end_turn" is parsed: any other value is a ReportError that names it, or says "unexpected" for one not in
  STOP_REASONS, even when the text would parse. max_tokens is a
  ReportMaxTokens, schema_enforcement_failed a ReportSchemaNotEnforced and every other one a ReportStopReason,
  so the API's log tells them apart. A rejected answer is not retried, and its usage is metered first.
- The report is the last text block (answer_text), never an earlier one, which can hold unfinished JSON. The SDK's own
  parse() is not used on the reply: it validates every text block and returns the first. A last block that is missing or
  is not a Report is a ReportUnreadable with a fixed reason, and no error or log line holds the text.
- Never calls any SF 311 endpoint. 30 s timeout, no SDK retries (the app answers or 503s within ~30 s).
- ANTHROPIC_BASE_URL is taken only as https on api.anthropic.com or on 127.0.0.1 or ::1, with no path, query or
  fragment (serve/overrides.py). Any other value is a ReportError before a client is built, and the app treats the
  writer as not configured. The client never follows a redirect, so a 307 or 308 can't send the request body (photo,
  address, note) anywhere else; a redirect is an API error. A client this module builds is closed once its call
  returns.
- The client reads no network setting from the environment: no proxy (HTTPS_PROXY, ALL_PROXY or the macOS system
  proxy) and no SSL_CERT_FILE or SSL_CERT_DIR, so neither can route the key and the request through another host or
  decide which certificate is trusted (docs/DECISIONS.md, 2026-12-19). The SDK's default HTTP client gets its own
  transport with trust_env=False (_transport): given one, it never reads the environment's proxies, which it would
  otherwise mount itself, whatever trust_env says, and a proxy value it can't parse (socks5://, ftp://) can't break
  the client. Its OpenTelemetry spans are off (open_telemetry=False) when the
  installed SDK takes that option, and the SDK_LOGGERS are held at WARNING, so ANTHROPIC_LOG=debug can't log a request.
- Every failure is a ReportError: bad input, API/timeout/connection errors, refusals, an answer that is not a
  Report, contract validation. The app never sees a 500 from this module.
- Once an end_turn answer says that a photo shows an emergency, no check and no error after that turns it down, in any
  city (issue #339): write_report's one catch around all of it sends a report all the same (_rescued). A text that can't
  be shown gives way to the fixed words (_emergency). That is for the API only. An evaluation measures Claude's answers
  without it (write_report).
- What isn't rescued: a refusal, any stop_reason but end_turn, a call that failed, and an answer that doesn't say it in
  one whole JSON object with a single `emergency`, the value true, beside at least one text (_emergency_said). So an
  answer that breaks off although it stopped with end_turn, or has words after its JSON, loses the warning. That is on
  purpose: a reader that forgives broken JSON can't tell it from the text on a sign.
- A valid report needs no rescue and isn't held to that. pydantic reads "true", "yes" and 1 as true, so each of them
  gives the card, as before.
- An answer with two `emergency` flags at the top level is an error in every city, whatever they say.
- The contract, RESPONSE_SCHEMA, is read once, when this module is imported. A missing or broken file stops the start.

V2 routing, by jurisdiction id (`jurisdiction=` or `context["jurisdiction"]`, contract shape
{id, kind, name, county, near_boundary}):
- No jurisdiction, or `sf`: the v1 builder (`build_messages`, prompts/report_v1.txt), unchanged.
- Any other id: prompts/report_v2.txt through `build_messages_v2`, and only when the env var
  REPORT_V2_CITIES (comma-separated pack ids, default empty) lists that id. Otherwise
  ReportUnavailable, "not yet available for this city", raised before any client is built.
- A jurisdiction must carry all five contract fields; a partial one is a ReportError before any
  message is built or any call is made.
- Contacts are structured, not written: the server fills `filing` (name, url, phone, app) through
  serve.packs.filing, the implementation /context also uses, and the v2 prompt shows the model no web
  address and no phone number. The prompt says the app shows only what `filing` has.
- Resident text goes into tagged blocks, as data. `redact_contacts` first cuts any URL-like or
  phone-like piece out of the note and leaves "[contact removed]"; the rest of the note is passed on
  as written, with a space added after a dot that ends a sentence. Whether a dot ends a sentence or
  joins a web address is judged against the committed IANA root zone list (`tlds`). The address keeps
  its street number, unit and ZIP (`sanitized_address`).
- After parsing, `agency`, `request_type`, `filing` and `pack_version` are copied from the pack.
  `contact_tokens` then checks every text field: anything URL-like or phone-like is a
  ReportContactMismatch, whatever its value, including a web address with a spoken or bracketed dot
  or "at" ("evil dot com", "help [at] evil") and a phone number in number words ("five five five
  ..."); only an exact echo of an address-shaped run of the sanitized address is exempt.
  Then `department_problem` checks that next_steps names the pack's department and no other known
  one; a mismatch is a ReportDepartmentMismatch. Both fail closed: the API answers 503 and nothing is
  stripped. For the API an emergency goes through neither: there each field is whole or it is fixed words, as in
  San Francisco, and no contact is allowed.
- SF (v1) runs neither check and never refuses a contact. `filter_sf_report` cuts from its text what `contact_tokens`
  finds, except San Francisco's own address, and leaves a note. It never cuts into an emergency: there a field is
  whole or it is fixed words. The request to Claude is v1's, unchanged.
- This module keeps no word of a request or an answer once the report is out (issue #328). The four functions that read
  such text word by word, redact_contacts, contact_tokens, explained_sf_report and _emergency, empty their caches when they end
  (_forgets). Report has cache_strings=False, without which pydantic keeps each string under 64 characters that it
  reads, such as a title. Report's docstring is part of what Claude is sent, so that note is here.
- Packs are read on first use (`PACKS`), so a pack that cannot be read never breaks import or SF.
"""
from __future__ import annotations

import contextlib
import functools
import hashlib
import importlib
import inspect
import json
import logging
import os
import re
import unicodedata
from collections.abc import Iterator, Mapping
from enum import Enum
from pathlib import Path
from string import Template
from types import SimpleNamespace
from typing import Any, NamedTuple

from pydantic import BaseModel, ConfigDict, Field

from serve import overrides

ROOT = Path(__file__).resolve().parent.parent
PROMPT_PATH = Path(__file__).resolve().parent / "prompts" / "report_v1.txt"
CATEGORIES_PATH = ROOT / "contracts" / "categories.json"
RESPONSE_SCHEMA_PATH = ROOT / "contracts" / "report.response.schema.json"
PROMPT_V2_PATH = Path(__file__).resolve().parent / "prompts" / "report_v2.txt"
PACKS_DIR = ROOT / "contracts" / "jurisdictions"
WORK_GROUPS_PATH = ROOT / "contracts" / "work_groups.json"
TLDS_PATH = Path(__file__).resolve().parent / "iana_tlds.txt"
TLDS_SHA256 = "b47f1cb8be2818a6cc60d7c65f52625530eb5054ca3f2502dd594f149c8e24f8"
TLDS_MIN = 1000
SPECIAL_USE = frozenset({"onion", "local", "test", "localhost", "invalid", "example"})
IMITATED = frozenset({"com", "net", "org", "info", "biz", "gov", "edu"})
CONFUSABLES = str.maketrans({
    "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y", "\u0445": "x", "\u043a": "k",
    "\u043c": "m", "\u0456": "i", "\u0458": "j", "\u0455": "s", "\u04bb": "h", "\u0501": "d", "\u051b": "q", "\u051d": "w",
    "\u0410": "A", "\u0412": "B", "\u0415": "E", "\u041a": "K", "\u041c": "M", "\u041d": "H", "\u041e": "O", "\u0420": "P",
    "\u0421": "C", "\u0422": "T", "\u0425": "X", "\u0423": "Y", "\u0406": "I", "\u0408": "J", "\u0405": "S",
    "\u03b1": "a", "\u03b5": "e", "\u03b9": "i", "\u03ba": "k", "\u03bd": "v", "\u03bf": "o", "\u03c1": "p", "\u03c5": "u",
    "\u03c7": "x", "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0396": "Z", "\u0397": "H", "\u0399": "I", "\u039a": "K",
    "\u039c": "M", "\u039d": "N", "\u039f": "O", "\u03a1": "P", "\u03a4": "T", "\u03a5": "Y", "\u03a7": "X"})
SF_ID = "sf"
GENERIC_ID = "ca_generic"
V2_PACK_KINDS = ("adapter_city", "generic")
V2_FLAG = "REPORT_V2_CITIES"
JURISDICTION_KEYS = ("id", "kind", "name", "county", "near_boundary")
JURISDICTION_KINDS = ("adapter_city", "ca_city", "ca_unincorporated", "outside_ca")
TEXT_FIELDS = ("title", "description", "title_en", "description_en", "next_steps")
SDK_LOGGERS = ("anthropic", "httpx", "httpx2")
UNKNOWN_MODEL = "unknown"

log = logging.getLogger("snap311")

MODEL = os.environ.get("REPORT_MODEL", "claude-opus-5-5")
EFFORTS = ("low", "medium", "high", "xhigh", "max")
EFFORT = os.environ.get("REPORT_EFFORT") or "low"
STOP_REASONS = ("end_turn", "max_tokens", "stop_sequence", "tool_use", "pause_turn", "refusal",
                "model_context_window_exceeded", "schema_enforcement_failed")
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


class ReportFilterFailed(ReportError):
    """The contact filter failed on a San Francisco report that isn't an emergency, so its text is not shown."""


class ReportEffortRefused(ReportError):
    """REPORT_EFFORT is not one of EFFORTS."""


class ReportMaxTokens(ReportError):
    """The answer stopped at MAX_TOKENS (stop_reason == 'max_tokens')."""


class ReportSchemaNotEnforced(ReportError):
    """The API could not hold the answer to the schema (stop_reason == 'schema_enforcement_failed')."""


class ReportStopReason(ReportError):
    """Any other stop_reason that is not end_turn."""


class ReportUnreadable(ReportError):
    """The answer reached end_turn, but its last text block is missing or is not a Report."""


class ReportTwoFlags(ReportUnreadable):
    """The answer has more than one `emergency` at the top level, so it may have cost a real warning. The class of its own
    is for the log: serve/app.py has a fixed reason for each."""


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


def _response_schema() -> dict[str, Any]:
    """contracts/report.response.schema.json, which every answer is checked against. Read once, when this module is
    imported, which the API does at startup: a file that is missing or broken stops the start with a RuntimeError that
    names it, and never costs an answer that Claude has already written."""
    from jsonschema import Draft202012Validator
    try:
        schema = json.loads(RESPONSE_SCHEMA_PATH.read_text(encoding="utf-8"))
        if not isinstance(schema, dict):
            raise TypeError
        Draft202012Validator.check_schema(schema)
    except Exception as e:
        raise RuntimeError(f"contracts/report.response.schema.json is missing or broken: {type(e).__name__}") from e
    return schema


RESPONSE_SCHEMA = _response_schema()


class Report(BaseModel):
    """Pydantic mirror of contracts/report.response.schema.json minus `claude_model` (filled by us)."""
    model_config = ConfigDict(cache_strings=False)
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


def request_type_for(pack_id: str, label: str) -> dict[str, Any] | None:
    from serve import packs
    return packs.request_type(pack_id, label)


def filing_for(j: dict[str, Any], label: str | None = None) -> dict[str, Any]:
    """Where the resident files: serve.packs.filing, the one implementation /context also uses. A city
    that the generic pack does not list, or lists without a link, gets its name only: a city resident
    is never sent to the county's page."""
    from serve import packs
    place = SimpleNamespace(id=j["id"], kind=j.get("kind"), name=j.get("name"), county=j.get("county"),
                            county_fips=j.get("county_fips"))
    return packs.filing(place, label)


def pack_version_for(pack_id: str) -> str:
    from serve import packs
    return packs.pack_version(pack_id)


def _filing_sentence(j: dict[str, Any]) -> str:
    """What the prompt may say the app shows under the report: only what every filing this request
    can end with has. The category is not known yet, and a not-handled category gets a narrower filing
    (no app in Los Angeles, a link only in San Diego). A phone line is never promised: the app decides
    whether a call button fits the report, and the writer is told to send nobody to a phone."""
    general = filing_for(j)
    possible = [general] + [filing_for(j, label) for label in LABELS]
    shown = [word for key, word in (("url", "link"), ("app", "app")) if all(f.get(key) for f in possible)]
    if not shown:
        return (f"Only the name {general['name']} is confirmed for this place: tell the resident to contact {general['name']} "
                "directly, and promise no link, no phone line and no app.")
    listed = shown[0] if len(shown) == 1 else ", ".join(shown[:-1]) + " and " + shown[-1]
    return (f"The app shows the {listed} for {general['name']} under the report, so point the resident to "
            '"the filing details shown below the report".')


def _place_line(j: dict[str, Any]) -> str:
    county = j.get("county")
    if j.get("kind") == "ca_unincorporated":
        return f"- Place: an unincorporated part of {county or j.get('name')} County, California."
    return f"- Place: {j.get('name')}, California" + (f" ({county} County)." if county else ".")


def _jurisdiction_block(j: dict[str, Any]) -> tuple[str, str]:
    """(block for the prompt, the place name used in the instructions). It names the service and its
    apps, and shows no web address, no phone line and no phone number: contacts reach the resident
    through the server-filled `filing` field, never through the model. Phone lines are left out so the
    writer cannot send a resident to a line the app does not offer for the report."""
    pack = PACKS[j["id"]]
    lines = [_place_line(j)]
    if pack["kind"] == "generic":
        f = filing_for(j)
        shown = f["name"]
        if f["url"] or f["app"]:
            lines.append(f"- Reports here go to {shown} itself. Its confirmed channels:")
            if f["url"]:
                lines.append("  - Web: its own reporting page")
            if f["app"]:
                lines.append(f"  - App: {f['app']}")
        else:
            lines.append(f"- Reports here go to {shown} itself. No filing link or app is confirmed for it: "
                         f"tell the resident to contact {shown} directly.")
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
            row += f"; request type \"{t['request_type'][0]}\"" + (f"; department {dept}" if dept else "")
        elif label in pack["not_handled"]:
            row += f"; not handled by {service}"
        rows.append(row)
    return "\n".join(rows)


def as_data(text: str) -> str:
    """Resident text for a tagged block of the v2 prompt: it cannot open or close a tag."""
    text = str(text).replace("&", "&amp;")
    return re.sub("[>\uff1e\ufe65]", "&gt;", re.sub("[<\uff1c\ufe64]", "&lt;", text))


def location_text(request: dict[str, Any]) -> str:
    """The resident's location as the v2 prompt shows it: the sanitized address, then the coordinates."""
    loc = request.get("location") or {}
    spot = f"({loc['lat']:.5f}, {loc['lng']:.5f})" if "lat" in loc and "lng" in loc else None
    return ", ".join(x for x in [sanitized_address(request), spot] if x) or "not provided"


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
        filing_sentence=_filing_sentence(jurisdiction),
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
IGNORABLE_RANGES = [(0xad, 0xad), (0x34f, 0x34f), (0x61c, 0x61c), (0x115f, 0x1160), (0x17b4, 0x17b5), (0x180b, 0x180f),
                    (0x200b, 0x200f), (0x202a, 0x202e), (0x2060, 0x206f), (0x3164, 0x3164), (0xfe00, 0xfe0f), (0xfeff, 0xfeff),
                    (0xffa0, 0xffa0), (0xfff0, 0xfff8), (0x1bca0, 0x1bca3), (0x1d173, 0x1d17a), (0xe0000, 0xe0fff)]
IGNORABLE = frozenset(chr(c) for lo, hi in IGNORABLE_RANGES for c in range(lo, hi + 1))
BLANK_LOOKING = frozenset(chr(c) for c in (0x2800, 0xfffc, 0xfffd, 0x3000, 0x1680, 0x2422, 0x2423))
DOT_NAME_RE = re.compile(r"\b(?:DOT|FULL STOP|BULLET|SPOT)\b|\bPOINT$")
DOT_SHAPED = frozenset(chr(c) for c in (0xa4f8, 0x16eb))
DASHES = frozenset(chr(c) for c in (0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xfe58, 0xfe63, 0xff0d))
SENTENCE_STOPS = "".join(chr(c) for c in (0x3002, 0x6d4, 0x589, 0x1362, 0x964))
DROPPED = ("Cf", "Mn", "Me", "Cc")
DEFANGED_DOT = r"(?!\(\s?DOT\s?\))[\[({]\s?(?:\.|[dD][oO][tT])\s?[\])}]"
ASCII_ODD_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|" + DEFANGED_DOT)
DEFANGED_DOT_RE = re.compile(DEFANGED_DOT)
SENTENCE_STOP_RE = re.compile("(?<=[A-Za-z0-9])[" + SENTENCE_STOPS + "]")
CJK = (r"\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff"
       r"\uf900-\ufaff\U00020000-\U0003ffff")
CJK_RE = re.compile("[" + CJK + "]")
THAI = r"\u0e00-\u0e7f"
THAI_RE = re.compile("[" + THAI + "]")
UNSPACED_RE = re.compile("[" + CJK + THAI + "]")
JOINERS = r"[\s.\-/()+_,Oo:|;]"
DIGIT_RUN_RE = re.compile(r"\d(?:" + JOINERS + r"{0,3}\d){6,}")
VANITY_RE = re.compile(r"(?<![^\W_])(\+?1[-. ]?)?\(?(\d{3})\)?([-. ]?)((?:\d{3}[-. ]?)?)([^\W\d_](?:[^\W_]|-){2,13})(?![^\W_])")
TOLL_FREE = ("800", "833", "844", "855", "866", "877", "888")
MEASURE_RE = re.compile(r"(?:year|month|week|day|hour|minute|second|foot|feet|ft|inch|yard|mile|meter|metre|metro|kilometer"
                        r"|kilometre|\u043c\u0435\u0442\u0440\u043e\u0432|acre|square|pound|lb|ton|gallon|liter|litre|volt|watt"
                        r"|kilowatt|amp|horsepower|page|word|seat|room|bed|home|unit|person|people|student|member|strong|degree"
                        r"|story|storey|block|series|plus|something)s?(?![^\W\d_])", re.IGNORECASE)
STREET_AFTER_RE = re.compile(r"[ \t]+(?:ST|STREET|AVE?|AVENUE|BLVD|BOULEVARD|RD|ROAD|DR|DRIVE|LN|LANE|CT|COURT|PL|PLACE|WAY"
                             r"|HWY|HIGHWAY|PKWY|PARKWAY|TER|TERRACE|CIR|CIRCLE)\b")
ORDINAL_RE = re.compile(r"(?:st|nd|rd|th)\b")
URL_MARK_RE = re.compile(r"://|www\.|[^\W_]@[^\W_]", re.IGNORECASE)
IPV4_RE = re.compile(r"(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])")
URL_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~:/?#[]@!$&*+=%")
SERVER_SHAPES_RE = re.compile(
    r"(?=[\d(\-$\u20ac\u00a3\u00a5NSLl\u5317\u5357])(?:(?<![\d-])9\d{4}(?:-\d{4})?(?![\d-]|[ .]\d)"
    r"|(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])"
    r"|(?<![\d/])\d{1,2}/\d{1,2}/\d{4}(?![\d/])"
    r"|\(-?\d{1,3}\.\d{5}, -?\d{1,3}\.\d{5}\)"
    r"|(?<![\d.])(?:-?\d{1,2}\.\d{3,8}\s{0,3},\s{0,3}-?\d{1,3}|-?\d{1,3}\.\d{3,8}\s{0,3},\s{0,3}-?\d{1,2})\.\d{3,8}"
    r"(?!\d|\.\d)"
    r"|(?<![^\W_])(?i:lat(?:itude)?)\s{0,3}[:=]?\s{0,3}-?(?:90|[0-8]?\d)\.\d{1,8}\s{0,3}[,;]?\s{0,3}"
    r"(?:(?i:and|y)\s{1,3})?(?i:lng|lon(?:g(?:itude)?)?)\s{0,3}[:=]?\s{0,3}-?(?:180|1[0-7]\d|\d{1,2})\.\d{1,8}(?!\d|\.\d)"
    r"|(?<![\d.,])(?:\u5317\u7eac|\u5357\u7eac|(?<![^\W_])[NS]\s?)?-?(?:90|[0-8]?\d)[.,]\d{3,8}(?:\s?\u00b0|\u5ea6)?"
    r"(?:\s?[NS](?![^\W_]))?(?:\s{0,3}[,;/\u3001]\s{0,3}|\s{1,3})(?:(?i:and|y|va|\u0438)\s{1,3})?"
    r"(?:\u4e1c\u7ecf|\u897f\u7ecf|(?<![^\W_])[EW]\s?)?-?(?:180|1[0-7]\d|\d{1,2})[.,]\d{3,8}(?:\s?\u00b0|\u5ea6)?"
    r"(?:\s?[EW](?![^\W_]))?(?!\d|[.,]\d)"
    r"|(?<!\d)(?<!\d\.)\d{1,2}\.\d{1,2}\.(?:19|20)\d{2}(?!\d|\.\d)"
    r"|(?<![\d-])[0-3]?\d-[0-3]?\d-(?:19|20)\d{2}(?![\d-])"
    r"|(?<![\d/])(?:19|20)\d{2}/[01]?\d/[0-3]?\d(?![\d/])"
    r"|(?<!\d)(?<!\d\.)(?:19|20)\d{2}\.[01]?\d\.[0-3]?\d(?!\d|\.\d)"
    r"|[$\u20ac\u00a3\u00a5]\s?\d[\d,]*(?:\.\d+)?"
    r"|(?<![\d,.])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,]))")
CLOCK_RE = re.compile(r"(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?![\d:])")
PHONE_PREFIX_RE = re.compile(r"(?<![\d:])(\d+(?:[-./ ()]{1,3}\d+)+)[-./ ()]{1,3}$")
PHONE_PREFIX_DIGITS = 6
PHONE_PREFIX_SCAN = 32
ABBREVIATION_RE = re.compile(
    r"(?<![^\W_])(?<!\.)(?:" + "|".join(re.escape(a) for a in sorted(
        {x for v in ABBREVIATIONS.values() for a in v for x in (a, a[:1].upper() + a[1:])}, key=len, reverse=True))
    + r")(?=[\s,;:!?)\]\"']|$|[A-Z][A-Za-z]{3}|(?![A-Za-z])[^\W\d_]{3})")
LABEL_SCAN = 64
JOIN_DOTS = frozenset("." + SENTENCE_STOPS + chr(0xff61) + chr(0xff0e))
LONG_NUMBER = 10
PATH_AHEAD_RE = re.compile(r"[^\s/:" + CJK + THAI + r"]{0,%d}[/:]" % (8 * LABEL_SCAN))
PATH_MARK_RE = re.compile("[/:]")
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
ANY_TLD_DOTS = ("dot",)
LISTED_DOTS = ("point", "ponto", "punto", "tuldok", "cham", "\u0442\u043e\u0447\u043a\u0430")
CJK_DOTS = tuple(dict.fromkeys(form for word in ("\u70b9", "\u9ede", "\u30c9\u30c3\u30c8") for form in (
    word, "".join(c for c in unicodedata.normalize("NFKD", word) if not unicodedata.combining(c)))))
KOREAN_DOT_COM = tuple(unicodedata.normalize("NFKD", word) for word in ("\ub2f7\ucef4", "\ub2f7\ub137"))
WORD_TLDS = frozenset(
    "at is in to so my no me as be am pm us st by it on or an do go he we up es de la se si sa na ng ba vi va".split())
SPACED_TLDS = frozenset(
    "com net org gov edu info biz io xyz vip tk gq pw cc ws uk ru cn eu asia mobi "
    "xn--p1ai xn--p1acf xn--fiqs8s xn--fiqz9s xn--55qx5d xn--io0a7i xn--j1aef".split())
SPOKEN_LABEL_STOPS = frozenset(("the", "el", "a", "an"))
SPOKEN_ENDINGS = {"\u043a\u043e\u043c": "com", "\u0440\u0443": "ru", "\u043e\u0440\u0433": "org",
                  "\u0438\u043d\u0444\u043e": "info", "\u0431\u0438\u0437": "biz"}
SPOKEN_ENDING_MAX = max(map(len, SPOKEN_ENDINGS), default=0)
BARE_DOT_ENDINGS = frozenset(("online", "site", "shop", "store"))
HOST_LETTERS = 2
BOUNDARY_MARKS = frozenset(".,;:!?)]}/\"'")
LIST_GAP_RE = re.compile(r"\s*[,;|:]\s*")
PHONE_SHAPES = ((3, 3, 4), (1, 3, 3, 4))
PHONE_GROUP_MIN = 7
DIGIT_RE = re.compile(r"\d")
ID_GAP_STOPS = (r"call|calls|dial|text|phone|telephone|tel|hotline|line|office|worker|contact|reach|at|or"
                r"|llame|llamar|llama|marque|al|goi|tumawag|tawagan"
                r"|\u0437\u0432\u043e\u043d\u0438\u0442\u0435|\u043f\u043e\u0437\u0432\u043e\u043d\u0438\u0442\u0435|\u043f\u043e")
ID_WORD = (r"(?:(?!(?:" + ID_GAP_STOPS + r")(?![^\W_]))[^\W\d_](?:[^\W\d_]|&(?=[^\W\d_])){0,19}|\x00{1,40})")
ID_GAP = r"(?:\s{1,3}" + ID_WORD + r"){0,3}"
ID_NAME_WORD = r"(?:\x00{1,40}|[^\W\d_]{1,8}&[^\W\d_]{1,8})(?![^\W_])"
ID_NAME_GAP = r"(?:\s{1,3}" + ID_WORD + r"){0,2}\s{1,3}" + ID_NAME_WORD + r"(?:\s{1,3}" + ID_WORD + r")?"
ID_ZH_SEP = r"[\u548c\u3001\u53ca\u4e0e]"


def _id_branch(tag: str, pre: str, nouns: str, markers: str, copulas: str, conj: str) -> str:
    return (r"(?P<pre_" + tag + ">" + pre + r")?(?P<noun_" + tag + ">" + nouns + r")(?:(?P<gap_" + tag + ">" + ID_GAP
            + r")\s{1,3}\(?(?P<marker_" + tag + ">" + markers + r")(?![^\W\d_])|(?P<name_" + tag + ">" + ID_NAME_GAP
            + r"))?(?:\s{1,3}(?:" + copulas
            + r")(?![^\W_]))?\s{0,3}(?:(?P<hash_" + tag + r">#)|:)?\s{0,3}(?P<run_" + tag + r">\d[\d-]*)"
            + r"(?P<more_" + tag + r">(?:\s{0,3}(?:,|&|(?:" + conj + r")(?=\s))\s{0,3}(?:(?:" + conj
            + r")\s{1,3})?(?:#\s{0,3})?\d[\d-]*){0,5})")


ID_RE = re.compile(r"(?=[^\W_])(?:(?<![^\W_])(?:" + "|".join((
    _id_branch("en", r"(?!)", r"poles?|cases?|service\s{1,3}requests?|sr|requests?|tickets?|parcels?|apn|ain|hydrants?"
               r"|meters?|street\s{0,3}lights?|lights?|lamp\s{0,3}posts?|signals?|tags?|permits?|lots?|reports?",
               r"numbers?|nos?\.?|#|ids?", r"is|was|are|were|reads|says|shows", r"and"),
    _id_branch("es", r"numero\s{1,3}de\s{1,3}", r"postes?|casos?|solicitud(?:es)?|folios?|parcelas?|hidrantes?|medidor(?:es)?|lotes?|reportes?",
               r"numeros?|nos?\.?|n\.o|#", r"es|era", r"y"),
    _id_branch("fil", r"numero\s{1,3}ng\s{1,3}", r"kaso|poste|lote|report", r"numero|numerong|bilang|blg\.?|#", r"ay|na", r"at"),
    _id_branch("vi", r"so\s{1,3}", r"cot(?:\s{1,3}(?:\u0111en|\u0111ien))?|ma\s{1,3}ho\s{1,3}so|ho\s{1,3}so"
               r"|tru\s{1,3}cuu\s{1,3}hoa|tru\s{1,3}nuoc|\u0111ong\s{1,3}ho(?:\s{1,3}nuoc)?|yeu\s{1,3}cau|lo\s{1,3}\u0111at"
               r"|thua\s{1,3}\u0111at|bao\s{1,3}cao", r"so|#", r"la", r"va"),
    _id_branch("ru", r"\u043d\u043e\u043c\u0435\u0440\s{1,3}",
               r"\u0441\u0442\u043e\u043b\u0431[\u0430-\u044f]{0,3}|\u0437\u0430\u044f\u0432\u043a[\u0430-\u044f]{0,3}"
               r"|\u0433\u0438\u0434\u0440\u0430\u043d\u0442[\u0430-\u044f]{0,3}|\u0441\u0447\u0435\u0442\u0447\u0438\u043a[\u0430-\u044f]{0,3}"
               r"|\u043e\u043f\u043e\u0440[\u0430-\u044f]{0,3}|\u043e\u0431\u0440\u0430\u0449\u0435\u043d\u0438[\u0430-\u044f]{0,3}"
               r"|\u0443\u0447\u0430\u0441\u0442[\u0430-\u044f]{0,3}",
               r"no\.?|\u043d\u043e\u043c\u0435\u0440|#", r"(?!)", r"\u0438"))) + r")"
    r"|(?P<noun_zh>\u7f16\u53f7|\u5de5\u5355\u53f7?|\u5355\u53f7|\u670d\u52a1\u8bf7\u6c42(?:\u7f16\u53f7|\u53f7)?|\u8bf7\u6c42\u7f16\u53f7"
    r"|\u6848\u4ef6(?:\u7f16\u53f7|\u53f7)?|(?:\u6d88\u9632\u6813|\u6c34\u8868|\u7535\u8868|\u8def\u706f\u6746?|\u7535\u7ebf\u6746|\u706f\u6746"
    r"|\u8bf7\u6c42|\u62a5\u544a|\u5730\u5757|\u5b97\u5730)"
    r"(?:\u7f16\u53f7|\u53f7)?|\u8868\u53f7)(?:\u4e3a|\u662f)?\s{0,3}(?:(?P<hash_zh>#)|:)?\s{0,3}(?P<run_zh>\d[\d-]*)"
    r"(?P<more_zh>(?:" + ID_ZH_SEP + r"\d[\d-]*){0,5})"
    r"|(?<![\d-])(?P<run_zp>\d[\d-]*)(?P<noun_zp>\u53f7)(?P<more_zp>(?:" + ID_ZH_SEP + r"\d[\d-]*\u53f7){0,5})"
    r"(?=\u8def\u706f\u6746|\u8def\u706f|\u706f\u6746|\u7535\u7ebf\u6746|\u7535\u6746|\u6746|\u6c34\u8868|\u7535\u8868"
    r"|\u6d88\u9632\u6813|\u4e95\u76d6|\u5de5\u5355|\u5730\u5757|\u5b97\u5730))", re.IGNORECASE)
ID_TAGS = ("en", "es", "fil", "vi", "ru", "zh", "zp")
ID_PHONE_RE = re.compile(r"(?:(?:1[-.\s]?)?\d{3}[-.\s]\d{3}[-.\s]|\d{3}[-.\s])\d{4}(?![-.]?\d)")
ID_PHONE_RU_RE = re.compile(r"(?:(?:[78][-.\s]?)?\d{3}[-.\s])?\d{3}[-.\s]\d{2}[-.\s]\d{2}(?![-.]?\d)")
ID_BARE_PHONE_RE = re.compile(r"1?\d{10}")
ID_PIECE_RE = re.compile(r"\d[\d-]*")
ID_PLURAL_MARKERS = frozenset(("numbers", "nos", "nos.", "numeros", "ids"))
ID_PLURAL_ENDINGS = ("s", "\u044b", "\u0438", "\u044f")
ID_CONJUNCTION_RE = re.compile(r"[^\W\d_]|&")
REPORT_TEXT_SEPARATOR = " \u00a6 "
ACRONYM_DOT = "(DOT)"
PHONE_GROUP_RE = re.compile(r"(?<!\d)\d{3}[-./_](?=[^\W_])")
LABEL_END = r"(?<=[^\W_]|\x00)"
SPOKEN_DOT_RE = re.compile(
    LABEL_END + r"(?:\s*[\[({<]\s*(?P<bracket>\.|" + "|".join(ANY_TLD_DOTS + LISTED_DOTS) + r")\s*[\])}>]\s*"
    r"|\s+(?P<word>" + "|".join(ANY_TLD_DOTS + LISTED_DOTS) + r")\s+"
    r"|(?P<spaced>\s+[.\u3002]\s*|\.\s+)"
    r"|(?P<hyphen>-dot-)"
    r"|\s*(?P<cjk>" + "|".join(CJK_DOTS) + r")\s*)(?=[^\W_])", re.IGNORECASE)
KOREAN_DOT_RE = re.compile(LABEL_END + r"\s*(?:" + "|".join(KOREAN_DOT_COM) + ")")
SPOKEN_AT_RE = re.compile(LABEL_END + r"(?:\s*[\[({<]\s*at\s*[\])}>]\s*|\s+arroba\s+)(?=[^\W_]|\x00)", re.IGNORECASE)
SPELLED_ZEROS = ("zero", "nought", "cero", "sero", "kh\u00f4ng", "linh", "l\u1ebb", "\u043d\u043e\u043b\u044c", "\u043d\u0443\u043b\u044c")
SPELLED_UNITS = (
    "zero nought one two three four five six seven eight nine "
    "cero uno dos tres cuatro cinco seis siete ocho nueve "
    "sero isa dalawa tatlo apat lima anim pito walo siyam kuwatro kwatro singko sais siyete otso nuwebe "
    "dalawang tatlong limang pitong walong labing "
    "\u043d\u043e\u043b\u044c \u043d\u0443\u043b\u044c \u043e\u0434\u0438\u043d \u043e\u0434\u043d\u0430 \u043e\u0434\u043d\u043e \u0434\u0432\u0430 \u0434\u0432\u0435 \u0442\u0440\u0438 \u0447\u0435\u0442\u044b\u0440\u0435 \u043f\u044f\u0442\u044c \u0448\u0435\u0441\u0442\u044c \u0441\u0435\u043c\u044c \u0432\u043e\u0441\u0435\u043c\u044c \u0434\u0435\u0432\u044f\u0442\u044c").split()
SPELLED_VI_UNITS = ("kh\u00f4ng linh l\u1ebb m\u1ed9t m\u1ed1t hai ba b\u1ed1n t\u01b0 n\u0103m l\u0103m s\u00e1u b\u1ea3y b\u1ea9y t\u00e1m "
                    "ch\u00edn m\u01b0\u1eddi").split()
SPELLED_VI_SILENT = "m\u01b0\u01a1i tr\u0103m".split()
SPELLED_HUNDREDS = (
    "ciento doscientos doscientas trescientos trescientas cuatrocientos cuatrocientas quinientos quinientas "
    "seiscientos seiscientas setecientos setecientas ochocientos ochocientas novecientos novecientas "
    "\u0441\u0442\u043e \u0434\u0432\u0435\u0441\u0442\u0438 \u0442\u0440\u0438\u0441\u0442\u0430 \u0447\u0435\u0442\u044b\u0440\u0435\u0441\u0442\u0430 \u043f\u044f\u0442\u044c\u0441\u043e\u0442 \u0448\u0435\u0441\u0442\u044c\u0441\u043e\u0442 \u0441\u0435\u043c\u044c\u0441\u043e\u0442 \u0432\u043e\u0441\u0435\u043c\u044c\u0441\u043e\u0442 \u0434\u0435\u0432\u044f\u0442\u044c\u0441\u043e\u0442").split()
SPELLED_WEAK = ("o", "oh")
SPELLED_PAIRS = (
    "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen hundred daan raan sampu "
    "labingisa labindalawa labintatlo labingapat labinlima labinganim labimpito labingwalo labinsiyam "
    "diez once doce trece catorce quince dieciseis diecis\u00e9is diecisiete dieciocho diecinueve "
    "veintiuno veintidos veintid\u00f3s veintitres veintitr\u00e9s veinticuatro veinticinco veintiseis veintis\u00e9is "
    "veintisiete veintiocho veintinueve "
    "\u0434\u0435\u0441\u044f\u0442\u044c \u043e\u0434\u0438\u043d\u043d\u0430\u0434\u0446\u0430\u0442\u044c "
    "\u0434\u0432\u0435\u043d\u0430\u0434\u0446\u0430\u0442\u044c \u0442\u0440\u0438\u043d\u0430\u0434\u0446\u0430\u0442\u044c "
    "\u0447\u0435\u0442\u044b\u0440\u043d\u0430\u0434\u0446\u0430\u0442\u044c "
    "\u043f\u044f\u0442\u043d\u0430\u0434\u0446\u0430\u0442\u044c \u0448\u0435\u0441\u0442\u043d\u0430\u0434\u0446\u0430\u0442\u044c "
    "\u0441\u0435\u043c\u043d\u0430\u0434\u0446\u0430\u0442\u044c \u0432\u043e\u0441\u0435\u043c\u043d\u0430\u0434\u0446\u0430\u0442\u044c "
    "\u0434\u0435\u0432\u044f\u0442\u043d\u0430\u0434\u0446\u0430\u0442\u044c").split()
SPELLED_TENS = (
    "twenty thirty forty fifty sixty seventy eighty ninety "
    "veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa "
    "dalawampu tatlumpu apatnapu limampu animnapu pitumpu walumpu siyamnapu "
    "\u0434\u0432\u0430\u0434\u0446\u0430\u0442\u044c \u0442\u0440\u0438\u0434\u0446\u0430\u0442\u044c "
    "\u0441\u043e\u0440\u043e\u043a \u043f\u044f\u0442\u044c\u0434\u0435\u0441\u044f\u0442 "
    "\u0448\u0435\u0441\u0442\u044c\u0434\u0435\u0441\u044f\u0442 \u0441\u0435\u043c\u044c\u0434\u0435\u0441\u044f\u0442 "
    "\u0432\u043e\u0441\u0435\u043c\u044c\u0434\u0435\u0441\u044f\u0442 \u0434\u0435\u0432\u044f\u043d\u043e\u0441\u0442\u043e").split()
SPELLED_TIMES = {"double": 1, "triple": 2, "cien": 3}
SPELLED_JOINS = ("and", "y", "t")
SPELLED_CJK = ("\u3007\u96f6\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5e7a"
               "\u58f9\u8d30\u53c1\u8086\u4f0d\u9646\u67d2\u634c\u7396\u8cb3\u53c3\u9678")
SPELLED_STRIPPED = {**dict.fromkeys(SPELLED_UNITS + list(SPELLED_WEAK) + SPELLED_HUNDREDS, 1),
                    **dict.fromkeys(SPELLED_PAIRS + SPELLED_TENS, 2), **SPELLED_TIMES, **dict.fromkeys(SPELLED_JOINS, 0)}
SPELLED_WEIGHTS = {**SPELLED_STRIPPED, **dict.fromkeys(SPELLED_VI_UNITS, 1), **dict.fromkeys(SPELLED_VI_SILENT, 0)}
SPELLED_STRIP_SKIP = frozenset(("o", "ten"))
SPELLED_VI = frozenset(SPELLED_VI_UNITS + SPELLED_VI_SILENT)
SPELLED_YEARS_WORD = "n\u0103m"
YEAR_RE = re.compile(r"(?<!\d)(?:19|20)\d{2}(?!\d)")
SPELLED_TOKEN_RE = re.compile(r"\d|[" + SPELLED_CJK + r"]|[^\W\d_" + SPELLED_CJK + r"]+")
SPELLED_GAP_RE = re.compile(r"[\s.\-/,_()\u3001'\u2019]{0,3}")
SPELLED_LIST_MARKS = frozenset(",\u3001")
VI_JOIN_RE = re.compile(r"[-./_]+")
SPELLED_MIN = 7
SPELLED_WORDS_MIN = 3
ADDRESS_GAP_RE = re.compile(r"[ ,]+")
HOUSE_RANGE_RE = re.compile(r"\d{4,6} ?- ?\d{4,6}")
HALF_HOUSE_RE = re.compile(r"(?<=\d)[ -]1/2$")


def _forgets(check):
    """check, with the caches its text goes through emptied when it returns or raises, so no word or character of a note,
    an address or an answer stays in them. They only have to help within one text, where a flood repeats itself. A check
    that runs at the same time in another thread may lose its entries early, and empties what it adds later itself."""
    @functools.wraps(check)
    def forgetful(*args, **kwargs):
        try:
            return check(*args, **kwargs)
        finally:
            for cached in (_dot_like, _number_word, _is_tld, _label_key):
                cached.cache_clear()
    return forgetful


@functools.lru_cache(maxsize=4096)
def _dot_like(c: str) -> bool:
    """Whether c, one character of _normal's copy, stands for a dot. By its Unicode name, read up to any
    " WITH ": punctuation or a symbol whose name has DOT, FULL STOP, BULLET or SPOT, or ends in POINT
    (MIDDLE DOT, VAI FULL STOP, Z NOTATION SPOT, RING POINT); a letter whose name ends in DOT and is not
    a syllable (LATIN LETTER SINOLOGICAL DOT, not YI SYLLABLE DOT); and DOT_SHAPED, whose names do not
    say so (LISU LETTER TONE MYA TI, RUNIC SINGLE PUNCTUATION). A sentence stop is not one: _normal
    reads it apart."""
    if c in DOT_SHAPED:
        return True
    if c in SENTENCE_STOPS:
        return False
    kind = unicodedata.category(c)
    head = unicodedata.name(c, "").split(" WITH ")[0]
    if kind[0] == "L":
        return head.endswith(" DOT") and " SYLLABLE " not in head
    return kind[0] in "PS" and DOT_NAME_RE.search(head) is not None


def _normal(text: str, defang: bool = True) -> tuple[str, list[int] | None]:
    """(a copy of text to detect on, for each of its characters the index of its source character in
    text; None when the copy is text itself). The copy is NFKD with every Default_Ignorable_Code_Point,
    format character, combining mark and control character dropped; a blank-looking character as a
    space; a dot look-alike (_dot_like), and "[.]", "(.)", "{.}" or "(dot)", as "."; a sentence stop
    (SENTENCE_STOPS: the ideographic, Arabic, Armenian and Ethiopic full stops and the Devanagari danda)
    as "." only where _stop_as_dot says so; every dash as "-"; every digit as ASCII. The text itself is
    never changed. With defang=False the defanged forms stay as written, for _spoken_url_spans, which
    reads the space and brackets around them."""
    text = str(text)
    if text.isascii() and not (ASCII_ODD_RE if defang else CONTROL_RE).search(text):
        return text, None
    chars, index = [], []
    for at, c in enumerate(text):
        if c < "\x80":
            if c >= " " and c != "\x7f" or c in "\n\t\r":
                chars.append(c)
                index.append(at)
            continue
        for d in unicodedata.normalize("NFKD", c):
            kind = unicodedata.category(d)
            if d in IGNORABLE or kind in DROPPED:
                continue
            if d in BLANK_LOOKING:
                d = " "
            elif _dot_like(d):
                d = "."
            elif d in DASHES:
                d = "-"
            elif kind == "Nd" and d > "\x7f":
                d = str(unicodedata.digit(d))
            elif kind in ("No", "Nl") and unicodedata.digit(d, None) is not None:
                d = str(unicodedata.digit(d))
            chars.append(d)
            index.append(at)
    copy = SENTENCE_STOP_RE.sub(_stop_as_dot, "".join(chars))
    if not defang or not DEFANGED_DOT_RE.search(copy):
        return copy, index
    out, kept, at = [], [], 0
    for m in DEFANGED_DOT_RE.finditer(copy):
        out.append(copy[at:m.start()] + ".")
        kept.extend(index[at:m.start()] + [index[m.start()]])
        at = m.end()
    return "".join(out) + copy[at:], kept + index[at:]


def _stop_as_dot(m: re.Match) -> str:
    """"." for a sentence stop right after an ASCII letter or digit when an ASCII letter or digit
    follows it, or when the label before it has an ASCII letter and a top-level domain follows it that
    no more CJK or Thai text follows ("baidu。中国"); otherwise the stop itself, so a sentence that ends
    in one stays a sentence ("Get It Done。政府部门会处理。")."""
    text, end = m.string, m.end()
    if end < len(text) and text[end].isascii() and text[end].isalnum():
        return "."
    start = m.start()
    while start > 0 and m.start() - start < LABEL_SCAN and text[start - 1].isascii() and (
            text[start - 1].isalnum() or text[start - 1] == "-"):
        start -= 1
    if not any(c.isalpha() for c in text[start:m.start()]):
        return m.group(0)
    tld = _tld_after(text, end)
    return "." if tld != -1 and not (tld < len(text) and UNSPACED_RE.match(text[tld])) else m.group(0)


def _keep_length(m: re.Match) -> str:
    return "\x00" * len(m.group(0))


@functools.lru_cache(maxsize=256)
def _names_re(names: tuple[str, ...]) -> re.Pattern | None:
    parts = [re.escape(_normal(n)[0]) for n in sorted(set(names), key=len, reverse=True) if n]
    return re.compile("|".join(parts), re.IGNORECASE) if parts else None


def _blanked(copy: str, names: tuple[str, ...] = (), note: bool = False) -> str:
    """The detection copy with the shapes the server controls blanked at the same length: the pack's
    service and app names, the pre-registered ABBREVIATIONS, California ZIP and ZIP+4, ISO and
    numeric dates, coordinates as location_text formats them, signed decimal pairs with 3 or more
    decimals and one side of 2 or fewer whole digits ("34.0522, -118.2437", not "555.0199, 555.0198"), a
    labelled latitude and longitude in range ("Lat 34.0522 lon -118.2437"), a latitude and longitude in
    range written with degrees, hemisphere letters, "and", a space or a decimal comma ("34.0522 N, 118.2437
    W", "北纬34.0522°，西经118.2437°", "34,05220, -118,24370"), dotted, dashed and year-first dates, money
    and numbers grouped in thousands, an ID after an ID label (_ids: "Pole number 1234567", "Case
    24-00123456"), and valid clock times (_clock: "8:00-17:00" is no phone number now that ":" joins
    digits). note=True is for resident text (redact_contacts): there a 10-digit run after an ID label
    is never an ID."""
    pattern = _names_re(names)
    if pattern:
        copy = pattern.sub(_keep_length, copy)
    if DIGIT_RE.search(copy) is None:
        return ABBREVIATION_RE.sub(_keep_length, copy)
    copy = ABBREVIATION_RE.sub(_keep_length, ID_RE.sub(functools.partial(_ids, note=note), copy))
    return CLOCK_RE.sub(_clock, SERVER_SHAPES_RE.sub(_keep_length, copy))


def _ids(m: re.Match, note: bool) -> str:
    """An ID label with the digit run after it blanked: the run is the ID (a pole, streetlight, signal, case,
    service request, report, ticket, permit, parcel, lot, hydrant or meter number), not a phone number. The label
    is an ID noun (ID_RE, one branch per language group), optionally with a number marker after it ("number", "no.",
    "#", "ID", "número", "số", "№", "bilang"), with up to 3 words between the noun and the marker ("poste de luz
    número", "Cột đèn số", "poste ng ilaw na numero", "Счётчик воды №"), or with no marker when those words hold a
    pack name (blanked) or an "&" acronym (ID_NAME_GAP: "El poste de SDG&E 2287731", "Заявку MyLA311
    1-3215574408"), and a copula after it ("The parcel number is", "lote na");
    Russian nouns take their case endings, and Chinese reads "编号为4471823" and "4471823号路灯杆". IDs listed
    after the first are blanked too, after a conjunction ("and", "y", "at", "và", "и", "和", "、") or, after a plural
    noun or marker, a comma ("Poles 4471823, 4471824", "Case nos. 24-00187342 and 24-00187343"); "Pole 4521,
    5550199" keeps the phone number. Every space is bounded, so a run of spaces after a label costs linear time;
    no gap word is a call word ("call", "hotline", "office", "at", "llame").
    A run stays, for the phone check, when it starts like a phone number (ID_PHONE_RE: 213-555-0199, 1-213-555-0199,
    555-0199, dotted or spaced; after a Russian label also ID_PHONE_RU_RE: 555-01-99, 213-555-01-99), and when it
    is an unformatted 10 digits, or 11 starting with 1 (ID_BARE_PHONE_RE), unless an explicit number marker comes
    between the noun and the run with no word in between ("Case number 2135550199"; "Just in case: 2135550199" and
    "Case 2135550199" fail closed); a later item of a list never inherits that marker ("Pole number 4521 and
    2135550199" fails closed). With note=True such a run always stays. A run where a vanity number starts
    (VANITY_RE, _is_vanity) stays too ("Poles 1-800-FIX-POLE"; "pole 7734412-S" is an ID). A marker
    may touch the digits ("No.12345678", "№12345678", "số12345678"). The labels are written as the detection copy
    reads them, without marks ("cot", "ma ho so", "numero"; "\u2116" reads "No")."""
    tag = next(t for t in ID_TAGS if m.group("run_" + t) is not None)
    groups = {key.rsplit("_", 1)[0]: value for key, value in m.groupdict().items() if key.endswith("_" + tag)}
    a, b = m.span("run_" + tag)
    noun = groups["noun"]
    if tag in ("zh", "zp"):
        marker = "\u53f7" in noun or bool(groups.get("hash"))
        gap = False
    else:
        marker = bool(groups.get("marker") or groups.get("pre") or groups.get("hash"))
        gap = bool(groups.get("gap") or groups.get("name"))
    pieces = [(a, b)]
    if groups.get("more"):
        plural = (tag == "zh" or noun.casefold().endswith(ID_PLURAL_ENDINGS)
                  or (groups.get("marker") or "").casefold() in ID_PLURAL_MARKERS)
        end = b
        for x in ID_PIECE_RE.finditer(m.string, m.start("more_" + tag), m.end("more_" + tag)):
            if not (plural or ID_CONJUNCTION_RE.search(m.string, end, x.start())):
                break
            pieces.append(x.span())
            end = x.end()
    out = list(m.group(0))
    for x, y in pieces:
        if ID_PHONE_RE.match(m.string, x) or (tag == "ru" and ID_PHONE_RU_RE.match(m.string, x)):
            continue
        vanity = VANITY_RE.match(m.string, x)
        if vanity is not None and _is_vanity(vanity):
            continue
        if ID_BARE_PHONE_RE.fullmatch(m.string, x, y) and (note or gap or not marker or x != a):
            continue
        out[x - m.start():y - m.start()] = "\x00" * (y - x)
    return "".join(out)


def _clock(m: re.Match) -> str:
    """A clock time (hour 0 to 23, minutes 00 to 59) blanked, unless a phone-shaped prefix comes right before it:
    two or more digit groups of PHONE_PREFIX_DIGITS or more digits in all, joined by "-", ".", "/", a space or
    parentheses, then such a joiner ("213-555-01:59", "(213) 555-01:59"). Then it is the end of a number and stays
    for the phone check. A single number or another clock before it is no such prefix ("Dec 19, 7:30", "Unit 4,
    10:30-11:45", "6:05 6:35"): a clock's minutes never start a group."""
    before = PHONE_PREFIX_RE.search(m.string, max(0, m.start() - PHONE_PREFIX_SCAN), m.start())
    if before and sum(c.isdigit() for c in before.group(1)) >= PHONE_PREFIX_DIGITS:
        return m.group(0)
    return _keep_length(m)


def _dot_is_url(text: str, at: int) -> bool:
    """A "." followed by two or more letters, attached to what comes before it. ASCII letters always
    count. Other letters count when the label before the dot has a letter or is a blanked pack name, or
    when it has two or more digits and a top-level domain follows ("12306.中国", "전화1588.한국"). A
    label of one digit is a list number, so "1.<CJK>" does not count."""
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
    label = text[start:at]
    if any(c.isalpha() for c in label):
        return True
    tld = _tld_after(text, at + 1) if sum(c.isdigit() for c in label) > 1 else -1
    return tld != -1 and not (tld < len(text) and UNSPACED_RE.match(text[tld]))


def _url_spans(text: str) -> list[tuple[int, int, bool]]:
    """(start, end, whether it is only a dot between two words) for every URL-like piece."""
    spans = [m.span() + (False,) for m in URL_MARK_RE.finditer(text)] + [m.span() + (False,) for m in IPV4_RE.finditer(text)]
    at = text.find(".")
    while at != -1:
        if _dot_is_url(text, at):
            spans.append((at, at + 3, True))
        at = text.find(".", at + 1)
    return sorted(spans)


def _is_vanity(m: re.Match) -> bool:
    """Three digits, perhaps three more, then letters where a phone number has its last digits:
    1-800-FLOWERS, 1-800-Got-Junk, 555-HELP, (213) 555 HELP. After a country code and a toll-free
    prefix the letters may be in any case ("1-800-flowers"), and so after a toll-free prefix joined by
    "-" or "." or followed by an exchange ("800-flowers", "888-got-junk"), unless the first word is a
    measure (MEASURE_RE: "800-year-old", "800-gallon", "855-unit"). Otherwise they need a capital. With a capital, in any case after a toll-free prefix that is joined on;
    in capitals of any script otherwise. Digits set apart by spaces alone and
    followed by a street type in capitals (STREET_AFTER_RE) are an address: "Unit 213 555 MAIN ST"."""
    country, area, gap, exchange, tail = m.groups()
    letters = [c for c in tail if c.isalpha()]
    if len(letters) < 4:
        return False
    if country and area in TOLL_FREE:
        return True
    if area in TOLL_FREE and (exchange or gap in ("-", ".")) and not MEASURE_RE.match(tail):
        return True
    if not any(c.isupper() for c in letters):
        return False
    if not re.search(r"[^\d ]", m.string[m.start():m.start(5)]) and STREET_AFTER_RE.match(m.string, m.end()):
        return False
    capitals = all(c.isupper() for c in letters)
    if exchange or area not in TOLL_FREE:
        return capitals and bool(exchange or gap in ("-", "."))
    return capitals or bool(country) or gap != " "


def _phone_spans(text: str) -> list[tuple[int, int, bool]]:
    """(start, end, whether it is a vanity number) for runs of 7 or more digits joined by at most 3
    JOINERS, and for vanity numbers. The last group of a run is a street name, and not part of the
    number, when it has at most 3 digits, follows a space and carries an ordinal ending ("18300 61st
    Ave")."""
    spans = []
    for m in DIGIT_RUN_RE.finditer(text):
        end = m.end()
        street = re.search(r" \d{1,3}$", m.group(0)) if ORDINAL_RE.match(text, end) else None
        if street:
            end = m.start() + street.start()
        run = text[m.start():end]
        if sum(c.isdigit() for c in run) >= 7 and _phone_shaped(run, text[m.start() - 1:m.start()] == "+"):
            spans.append((m.start(), end, False))
    spans += [m.span() + (True,) for m in VANITY_RE.finditer(text) if _is_vanity(m)]
    return sorted(spans)


def _phone_shaped(run: str, plus: bool = False) -> bool:
    """Whether a run of 7 or more digits can be a phone number. A house-number range is not ("1400-1500", "12000 -
    12400": two groups of 4 to 6 digits joined by one "-", spaced or not), nor a house number with a half
    (HALF_HOUSE_RE: "14501 1/2", "14501-1/2"), whose "1/2" is dropped before the rest is judged. Nor is a list, a run whose groups are all joined by "," ";" "|" or ":"
    ("1450, 1452", "101, 102, 103", "Suite 300, 1200", "10; 20; 30; 40"), unless its groups have a phone shape
    (PHONE_SHAPES: 3-3-4, 1-3-3-4), one group has PHONE_GROUP_MIN or more digits ("311, 2135550199"), or a "+"
    comes before it ("213, 555, 0199" is a phone number)."""
    half = HALF_HOUSE_RE.search(run)
    if half:
        run = run[:half.start()]
        if sum(c.isdigit() for c in run) < 7:
            return False
    if HOUSE_RANGE_RE.fullmatch(run):
        return False
    gaps = re.split(r"\d+", run)[1:-1]
    groups = re.findall(r"\d+", run)
    if plus or not gaps or not all(LIST_GAP_RE.fullmatch(gap) for gap in gaps):
        return True
    return any(len(group) >= PHONE_GROUP_MIN for group in groups) or tuple(map(len, groups)) in PHONE_SHAPES


def _address_shaped(run: str) -> bool:
    """Whether a digit run of the address reads as an address and not a phone number: no group of 7 or
    more digits, and its groups joined only by spaces and commas ("Apt 302, 1450", "Units 101, 102, 103",
    "302 1450") or by one "-" after a group of 1 or 2 digits, a building-unit number ("Apt 3-302,
    1450"); or exactly two groups of 4 to 6 digits joined by one "-", a house-number range
    ("1450-1452"). A final " 1/2" or "-1/2" is a half house number and is dropped first ("14501 1/2").
    "555-0199 4", "555.0199", "5550199" and "555O0199" are not."""
    half = HALF_HOUSE_RE.search(run)
    if half:
        run = run[:half.start()]
    groups = re.findall(r"\d+", run)
    if any(len(group) >= SPELLED_MIN for group in groups):
        return False
    gaps = re.split(r"\d+", run)[1:-1]
    unit_dash = [gap == "-" and len(group) <= 2 for group, gap in zip(groups, gaps)]
    return (all(ADDRESS_GAP_RE.fullmatch(gap) or dash for gap, dash in zip(gaps, unit_dash))
            or HOUSE_RANGE_RE.fullmatch(run) is not None)


def _address_runs(address: str, names: tuple[str, ...] = ()) -> frozenset[str]:
    """The digit runs of the sanitized address, found once and the way contact_tokens finds them in the
    text, that are _address_shaped. A run in the text that is exactly one of these echoes the address.
    A vanity number never does, nor a phone-shaped run the client typed into the address."""
    blank = _blanked(_normal(address)[0], names)
    return frozenset(blank[a:b] for a, b, vanity in _phone_spans(blank) if not vanity and _address_shaped(blank[a:b]))


def _imitates(label: str) -> bool:
    """Whether label, with Cyrillic and Greek look-alikes read as Latin and every mark dropped, is one of
    the IMITATED endings ("com", "сом", "cöm")."""
    bare = "".join(c for c in unicodedata.normalize("NFKD", _label_key(label.translate(CONFUSABLES)))
                   if not unicodedata.combining(c))
    return bare in IMITATED


def _tld_key(label: str) -> str:
    """A top-level domain label as SPACED_TLDS and WORD_TLDS list it: case folded, and in its IDNA
    (xn--) form when it is not ASCII; empty when IDNA cannot encode it."""
    key = _label_key(label)
    if key.isascii():
        return key
    try:
        return key.encode("idna").decode("ascii")
    except UnicodeError:
        return ""


def _label_before(raw: str, at: int) -> str:
    """The letters and digits right before raw[at], read back to the first other character."""
    start = at
    while start > 0 and at - start < LABEL_SCAN and (raw[start - 1].isalnum() or raw[start - 1] == "\x00"):
        start -= 1
    return raw[start:at]


def _starts_sentence(raw: str, start: int, end: int, broken: bool) -> bool:
    """Whether raw[start:end], the ending after a one-sided spaced dot, reads as the first word of a sentence.
    broken is the sentence-break shape, a "." then a space ("gone. Info"): there a capitalised word, Titlecase or
    all capitals, counts when a space and a letter, ", " or ": " follows ("Done. EU rules", "gone. Info, if any",
    "gone. Info: none"). In the other shape, a space then "." ("evil .Net"), only a Titlecase word before a space
    and a letter, or before ": ", counts. A lowercase ending never starts a sentence."""
    letters = [c for c in raw[start:end] if c.isalpha()]
    if not letters or not letters[0].isupper() or end + 1 >= len(raw):
        return False
    titlecase = all(c.islower() for c in letters[1:])
    if not (titlecase or (broken and all(c.isupper() for c in letters))):
        return False
    if raw[end].isspace() and raw[end + 1].isalpha():
        return True
    return raw[end + 1].isspace() and (raw[end] == ":" or (broken and raw[end] == ","))


def _spoken_url_spans(raw: str, text: str | None = None, index: list[int] | None = None) -> list[tuple[int, int]]:
    """(start, end) for every web address written with a spoken, bracketed or spaced dot, or an e-mail
    address with a bracketed or spoken "at", in raw, _normal's copy with the defanged forms kept. text
    and index are the source and _normal's map, so an ending is judged as written ("có" is no "co"). The
    label before it may be a blanked pack name ("MyLA311 dot org"). Case never matters unless said.
    - "evil [dot] us", "evil (.) de": a bracketed "." or "dot", with any space around it, before any
      top-level domain (_tld_after). The capital acronym "(DOT)" is read as a capital "DOT", below.
    - "evil dot com", "bit dot ly", "evil dot io now": the word "dot" with space on both sides, before
      one of SPACED_TLDS or a two-letter ASCII country ending that is not a common word (WORD_TLDS);
      before one of BARE_DOT_ENDINGS only at a boundary (the end of the text, punctuation, "/" or
      "slash"), so "a dot online map" and "the polka dot shop on Main" pass.
    - A capital "DOT", or "(DOT)", before a lowercase word takes SPACED_TLDS, and an ASCII country
      ending or one of BARE_DOT_ENDINGS only at a boundary: "evil DOT ca" fails closed, "Report it to DOT
      today", "LA DOT tv van" and "Caltrans (DOT) co workers" pass.
    - "evil . com", "evil .com", "evil. com", "evil 。com", "evil-dot-com": a "." with space on one
      side or both, and "evil point com", "evil punto com", "evil tuldok com", "evil chấm com", "evil
      точка com", "百度点com", "evil ドット com": only before one of SPACED_TLDS or an imitated ending
      ("сом"). A one-sided dot before a word that starts a sentence (_starts_sentence) passes.
    - "evil точка ком", "точка ру", "точка инфо": a Russian ending spelled in Cyrillic (SPOKEN_ENDINGS).
    - "evil닷컴", "evil 닷넷": Korean for ".com" and ".net".
    - "help [at] evil", "help (at) evil", "ayuda arroba evil": an "at" in brackets, or "arroba".
    An ending that is not ASCII must be a top-level domain as written. A dot after "the", "el", "a" or
    "an" (SPOKEN_LABEL_STOPS) names no host. A CJK ending is a host only after a label with HOST_LETTERS
    ASCII letters, or at a boundary ("请访问evil点中国提交" and "百度点中国" fail closed, "事发地点中国城附近",
    "下午两点公司3名工人" and "A1点公司门口" pass), and after a CJK label "点 Info" with a space before a
    capitalised ending is a tap on a button, not a host. Every look-ahead is bounded (LABEL_SCAN,
    SPOKEN_ENDING_MAX, _tld_after), so a flood of dots stays linear."""
    def written(a: int, b: int) -> str:
        if text is None or a >= b:
            return raw[a:b]
        if index is None:
            return text[a:b]
        return text[index[a]:index[b - 1] + 1]

    spans = []
    for m in SPOKEN_DOT_RE.finditer(raw):
        spoken = re.match(r"[^\W\d_]+", raw[m.end():m.end() + SPOKEN_ENDING_MAX + 1])
        translit = bool(spoken) and _label_key(spoken.group(0)) in SPOKEN_ENDINGS
        if translit:
            ending, tld = spoken.group(0), m.end() + len(spoken.group(0))
            key = SPOKEN_ENDINGS[_label_key(ending)]
        else:
            tld = _tld_after(raw, m.end())
            if tld == -1:
                continue
            ending = re.match(r"[^\W\d_]*", raw[m.end():tld]).group(0)
            key = _tld_key(ending)
        source = written(m.end(), m.end() + len(ending))
        ascii_ending = source.isascii()
        if not translit and not ascii_ending and not _is_tld(source):
            continue
        word = (m.group("bracket") or m.group("word") or "").casefold()
        spaced = m.group("spaced")
        listed = key in SPACED_TLDS or _imitates(ending)
        listed_only = (spaced is not None or m.group("cjk") is not None or m.group("hyphen") is not None
                       or word in LISTED_DOTS)
        if listed_only and not listed:
            continue
        bracketed = m.group("bracket") is not None and word in ("dot", ".")
        acronym = bracketed and m.group(0).strip() == ACRONYM_DOT
        capital = acronym or (m.group("word") == "DOT")
        after = raw[tld:tld + 1]
        boundary = (not after or after in BOUNDARY_MARKS or raw.startswith(" slash", tld)
                    or (after.isspace() and not raw[tld + 1:tld + 2].isalpha()))
        country = len(key) == 2 and key.isascii() and ascii_ending and key not in WORD_TLDS
        extra = key in BARE_DOT_ENDINGS and ascii_ending
        if capital and ending[:1].islower():
            if not (listed or ((country or extra) and boundary)):
                continue
        elif not listed_only and not bracketed and not (listed or country or (extra and boundary)):
            continue
        if not listed_only and not bracketed and key in WORD_TLDS:
            continue
        if spaced is not None and not (spaced[0].isspace() and spaced[-1].isspace()) and _starts_sentence(
                raw, m.end(), tld, spaced[-1].isspace()):
            continue
        label = _label_before(raw, m.start())
        if _label_key(label) in SPOKEN_LABEL_STOPS:
            continue
        host = sum(c.isascii() and c.isalpha() for c in re.search(r"[A-Za-z0-9]*$", label).group(0))
        if host < HOST_LETTERS:
            if UNSPACED_RE.match(raw[m.end()]) and after and (after.isalnum() or UNSPACED_RE.match(after)):
                continue
            if (m.group("cjk") is not None and m.group(0)[-1].isspace() and not ending.islower()
                    and (not label or not label[-1].isascii())):
                continue
        spans.append((m.start() - len(label), tld))
    spans += [(m.start() - len(_label_before(raw, m.start())), m.end()) for m in KOREAN_DOT_RE.finditer(raw)]
    spans += [(m.start() - 1, m.end() + 1) for m in SPOKEN_AT_RE.finditer(raw)]
    return sorted(spans)


@functools.lru_cache(maxsize=4096)
def _number_word(source: str, stripped: str) -> tuple[str, int] | None:
    """(the key, the weight) of a number word, or None. source is the word as written, stripped its detection copy
    (marks dropped). The word is looked up with its marks first (_label_key), so Vietnamese reads as written: "năm",
    "sáu" and "không" are numbers, "sâu", "sau", "từ" and the "ổ" of "ổ gà" are not. Only then, and never for a
    Vietnamese word, "o" or "ten" (which a mark-stripped "ổ" or "tên" would match), the mark-stripped copy, so a
    number word with a stray mark still counts ("fïve")."""
    key = _label_key(source)
    if key in SPELLED_WEIGHTS:
        return key, SPELLED_WEIGHTS[key]
    loose = stripped.casefold()
    if loose in SPELLED_STRIPPED and loose not in SPELLED_STRIP_SKIP:
        return loose, SPELLED_STRIPPED[loose]
    return None


def _spelled_spans(copy: str, text: str | None = None, index: list[int] | None = None) -> list[tuple[int, int]]:
    """(start, end) for every phone number written out in words, wholly or in part: a run of number
    words, CJK numerals and digits, each joined to the next by at most 3 of space, . - / , _ ( ) or
    "、", that stands for SPELLED_MIN or more digits and has at least one number word.
    - Each digit and CJK numeral counts 1; a unit word ("five", "cinco", "lima", "năm", "пять") 1; a
      teen or "hundred" 2; a tens word 2, and a unit word right after it, joined by "-", a space or
      "and"/"y", adds nothing ("fifty-five" and "cincuenta y cinco" are 2); "double" adds 1 and
      "triple" 2.
    - "o" and "oh" count 1 but are not enough on their own, so "2023 o 2024" is no phone number.
    - "and" and "y" join two number words and count nothing; they never start or end a run.
    - Hundreds words count 1 ("doscientos", "пятьсот"; "cien" 3), and so does a Vietnamese unit
      ("năm", "lăm", "mười"); "mươi" and "trăm" count nothing, the digits around them do.
    - A year (a 4-digit group from 1900 to 2099) ends a run and counts nothing, so "Trong năm 2025, ba
      bốn lần" and "Entre 2023 y 2024, dos veces" pass.
    - Digits and number words that only a comma joins are two runs ("Potholes at 300-400, two of them",
      "En la cuadra 1600, tres, cuatro o cinco"), and Vietnamese words join digits only through "-",
      ".", "/" or "_" ("Cột đèn số 82731 hai ba năm nay"). A run whose parts only commas join is a
      counting list ("One, two, three, four, five, six, seven bags"). A final "năm" after another number
      word reads as years and counts nothing ("mười hai năm nay").
    - Filipino tens join their unit with "'t" ("limampu't lima"), as "y" and "and" do.
    - Digits may not carry a run: it needs SPELLED_WORDS_MIN number words, words that stand for at
      least as many digits as its digits do, or a group of 3 digits joined to the next by "-", ".", "/"
      or "_" as a phone number writes it (PHONE_GROUP_RE: "555-one-199", "555/one/199", "213-555 one
      0199"). A space or ":" after the group is not enough ("555 one 199" passes). So a year and a
      word or two pass ("Từ tháng 12 năm 2024", "Desde 2023, dos o tres veces", "Since 12/2024, two of 6
      lights"), and "555 zero one nine nine" fails.
    Words are read as written (_number_word): text and index are the source and _normal's map, and
    without them the detection copy stands for the source."""
    spans: list[tuple[int, int]] = []
    run: dict[str, Any] = {}
    years = {at for m in YEAR_RE.finditer(copy) for at in range(m.start(), m.end())}

    def source(a: int, b: int) -> str:
        if text is None:
            return copy[a:b]
        if index is None:
            return text[a:b]
        return text[index[a]:index[b - 1] + 1]

    def flush() -> None:
        weight = run.get("weight", 0) - run.get("tail", 0)
        if (run and weight >= SPELLED_MIN and run["words"] and not (run["list"] and run["count"] > 1)
                and (run["words"] >= SPELLED_WORDS_MIN or weight - run["digits"] >= run["digits"]
                     or PHONE_GROUP_RE.search(copy[run["start"]:run["end"]]))):
            spans.append((run["start"], run["end"]))
        run.clear()

    for m in SPELLED_TOKEN_RE.finditer(copy):
        token = m.group(0)
        number = token.isdigit() or token in SPELLED_CJK
        found = None if number else _number_word(source(m.start(), m.end()), token)
        key = token if number else (found[0] if found else token.casefold())
        value = (None if m.start() in years else 1) if number else (found[1] if found else None)
        gap = copy[run["pos"]:m.start()] if run else ""
        joins = key in SPELLED_JOINS
        kind = "digit" if token.isdigit() else ("vi" if key in SPELLED_VI else "word")
        crossing = bool(run) and not joins and run["kind"] != kind and "digit" in (kind, run["kind"]) and (
            any(c in SPELLED_LIST_MARKS for c in gap) or ("vi" in (kind, run["kind"]) and not VI_JOIN_RE.fullmatch(gap)))
        if (value is None or not run or not SPELLED_GAP_RE.fullmatch(gap) or (joins and run["last"] in SPELLED_JOINS)
                or crossing):
            flush()
            if value is None or joins:
                continue
            run.update(start=m.start(), end=m.end(), pos=m.end(), weight=0, words=0, digits=0, last="", real="",
                       kind=kind, tail=0, list=True, count=0)
        elif not (gap == "" and kind == "digit" and run["kind"] == "digit") and gap.strip() not in SPELLED_LIST_MARKS:
            run["list"] = False
        if (key in SPELLED_UNITS and key not in SPELLED_ZEROS and run["real"] in SPELLED_TENS
                and (run["last"] in SPELLED_JOINS or gap in ("-", " "))):
            value = 0
        run["weight"] += value
        run["digits"] += token.isdigit()
        run["words"] += not token.isdigit() and key not in SPELLED_WEAK and not joins
        run["pos"] = m.end()
        if not joins:
            run["tail"] = int(key == SPELLED_YEARS_WORD and bool(run["real"]) and run["kind"] != "digit")
            run["count"] += not (kind == "digit" and run["kind"] == "digit" and gap == "")
            run["end"], run["real"], run["kind"] = m.end(), key, kind
        run["last"] = key
    flush()
    return spans


PHONE_KINDS = ("digits", "vanity", "words")


class Hit(NamedTuple):
    """One piece the gate finds: its words on the detection copy, where it stands in the text itself, and what it is: a
    "mark" of a web address, a "dot" between two words (then start is that dot), an address "spoken" in words, or one of
    PHONE_KINDS, a number in digits, one like 1-800-FLOWERS, or one in words."""
    piece: str
    start: int
    end: int
    kind: str


def _hits(text: str, names: tuple[str, ...] = (), address: str | None = None) -> list[Hit]:
    """Every URL-like piece of text, then every phone-like one: the one detection behind contact_tokens, which refuses
    another city's report, and filter_sf_report, which cuts a San Francisco one. The rules are contact_tokens'. A
    character the detection copy drops counts as part of the piece before it."""
    normal, index = _normal(text)
    copy = _blanked(normal, names)
    loose, loose_index = _normal(text, defang=False)
    raw = _blanked(loose, names)
    echoes = _address_runs(address, names) if address else frozenset()

    def hit(source: str, places: list[int] | None, a: int, b: int, kind: str) -> Hit:
        if places is None:
            return Hit(source[a:b], a, b, kind)
        end = places[b] if b < len(places) else len(text)
        return Hit(source[a:b], places[a], max(end, places[b - 1] + 1), kind)

    return ([hit(copy, index, a, b, "dot" if only_dot else "mark") for a, b, only_dot in _url_spans(copy)]
            + [hit(raw, loose_index, a, b, "spoken") for a, b in _spoken_url_spans(raw, text, loose_index)]
            + [hit(copy, index, a, b, "vanity" if vanity else "digits") for a, b, vanity in _phone_spans(copy) if copy[a:b] not in echoes]
            + [hit(copy, index, a, b, "words") for a, b in _spelled_spans(copy, text, index)])


@_forgets
def contact_tokens(text: str, jurisdiction: dict[str, Any] | None = None, address: str | None = None) -> dict[str, list[str]]:
    """{"urls": [...], "phones": [...]}: every URL-like and phone-like piece of text. Any hit in the
    model's free text fails another city's report closed, and is cut from a San Francisco one
    (filter_sf_report). The one gate for eval/city_report_eval.py and for the API. Deny-all: nothing is
    looked up.
    - Detected on _normal's copy of the text.
    - URL-like: "://", "www.", word@word, a "." followed by two or more letters (_dot_is_url), an
      IPv4 address.
    - Phone-like: 7 or more digits joined by at most 3 of space, line break, . - / ( ) + _ , or a
      letter O; and a vanity number (_is_vanity).
    - Blanked first (_blanked): the pack's service and app names, ABBREVIATIONS, California ZIPs, dates,
      coordinates, money, and an ID after an ID label (_ids). Short codes such as 911 and 311 have under
      7 digits and pass.
    - Spoken and bracketed: a web address written with "dot", a bracketed dot or a spaced "." before a
      top-level domain, or with another app language's word for dot before an imitated ending, and an
      "at" in brackets or "arroba" (_spoken_url_spans); a phone number written out in number words of
      the app languages or CJK numerals (_spelled_spans).
    - `address`, the sanitized address of the request (sanitized_address), exempts a digit run that is
      exactly one of the address's own runs that reads as an address (_address_runs, found once per
      call): "Apt 302, 1450 W Sunset Blvd". It exempts no vanity number, no phone-shaped run ("555-0199
      4"), nothing spelled out and nothing URL-like."""
    hits = _hits(str(text), tuple(pack_contacts(jurisdiction)["names"]) if jurisdiction else (), address)
    return {"urls": [hit.piece for hit in hits if hit.kind not in PHONE_KINDS],
            "phones": [hit.piece for hit in hits if hit.kind in PHONE_KINDS]}


@functools.lru_cache(maxsize=1)
def tlds() -> frozenset[str]:
    """Every top-level domain in the IANA root zone list committed at TLDS_PATH, in lower case as
    listed (an internationalised one in its xn-- form: "xn--fiqs8s" for 中国), and the special-use names
    of RFC 6761 and RFC 7686 (SPECIAL_USE). Read when this module is imported, which the API does at
    startup. It raises RuntimeError unless the file reads, its sha256 is TLDS_SHA256, it has IANA's
    "# Version" line and it lists at least TLDS_MIN names: the TLD rule is never silently off."""
    try:
        raw = TLDS_PATH.read_bytes()
    except OSError as e:
        raise RuntimeError(f"the TLD list cannot be read: {e}") from e
    if hashlib.sha256(raw).hexdigest() != TLDS_SHA256:
        raise RuntimeError("the TLD list does not match TLDS_SHA256")
    lines = [line.strip() for line in raw.decode("ascii").splitlines()]
    if not any(line.startswith("# Version ") for line in lines):
        raise RuntimeError("the TLD list has no IANA version line")
    names = {line.lower() for line in lines if line and not line.startswith("#")}
    if len(names) < TLDS_MIN:
        raise RuntimeError(f"the TLD list has {len(names)} names, fewer than {TLDS_MIN}")
    return frozenset(names | SPECIAL_USE)


tlds()


@functools.lru_cache(maxsize=4096)
def _is_tld(label: str) -> bool:
    """Whether label is a top-level domain. As _label_key gives it, it must be in tlds: as it stands
    when it is ASCII, otherwise among the decoded internationalised ones (_unicode_tlds). Case never
    matters ("CoM", "中国"). A label that only imitates one also counts: with Cyrillic and Greek
    look-alikes read as Latin (CONFUSABLES) and every mark dropped, it is one of the most imitated
    endings (IMITATED: "сом", "ćom", "cöm"). Only those, so "dây", "có" and "со" stay words."""
    key = _label_key(label)
    if key.isascii():
        if key in tlds():
            return True
    elif key in _unicode_tlds():
        return True
    if all(ord(c) >= LATIN_GREEK_CYRILLIC_END for c in key):
        return False
    return _imitates(label)


LATIN_GREEK_CYRILLIC_END = 0x530


@functools.lru_cache(maxsize=1)
def _unicode_tlds() -> frozenset[str]:
    """Every internationalised top-level domain of tlds, decoded from its xn-- form once and keyed as _label_key keys
    a label, so a look-up needs no IDNA encoding (which a flood of distinct CJK prefixes would pay for each time)."""
    return frozenset(_label_key(name[4:].encode("ascii").decode("punycode")) for name in tlds() if name.startswith("xn--"))


def _sentence_word(text: str, start: int, end: int) -> bool:
    """Whether the top-level domain text[start:end] reads as the first word of a sentence: Titlecase,
    then a space and a small letter ("gas.Fire near the pole", "газом.Дети рядом")."""
    letters = [c for c in text[start:end] if c.isalpha()]
    return (letters[0].isupper() and all(c.islower() for c in letters[1:])
            and end + 1 < len(text) and text[end].isspace() and text[end + 1].islower())


@functools.lru_cache(maxsize=1)
def _longest_unspaced_tld() -> int:
    """The length of the longest top-level domain written in CJK or Thai: the bound of the prefix search
    in _tld_after."""
    decoded = (name[4:].encode("ascii").decode("punycode") for name in tlds() if name.startswith("xn--"))
    return max((len(t) for t in decoded if UNSPACED_RE.match(t)), default=0)


@functools.lru_cache(maxsize=4096)
def _label_key(label: str) -> str:
    """A label as a domain name compares it: ignorable and format characters dropped, NFKC, case folded.
    Marks stay, so "dây" is not "day". NFKC here uses the current Unicode tables, so a compatibility
    letter newer than IDNA's Unicode 3.2 still folds ("ᵢₜ" is "it")."""
    kept = "".join(c for c in label if c not in IGNORABLE and unicodedata.category(c) != "Cf")
    return unicodedata.normalize("NFKC", kept).casefold()


def _tld_after(text: str, start: int) -> int:
    """Where the top-level domain that starts at text[start] ends in text, or -1 when the label there is
    not one (tlds). Ignorable characters before it are skipped.
    - CJK (Hangul included) and Thai put no space between words, so the longest leading piece that is
      a TLD counts: "中国" in "中国提交".
    - Elsewhere the label runs to the first character that is not a letter, digit, mark or "-", or is
      CJK or Thai. It counts when it is a TLD, or its letters before any digit or "-" are: "com" in
      "com-now"."""
    while start < len(text) and (text[start] in IGNORABLE or unicodedata.category(text[start]) == "Cf"):
        start += 1
    if start == len(text):
        return -1
    if UNSPACED_RE.match(text[start]):
        end = start
        while end < len(text) and end - start < 2 * _longest_unspaced_tld() and (
                UNSPACED_RE.match(text[end]) or unicodedata.category(text[end])[0] == "M"):
            end += 1
        return next((stop for stop in range(end, start, -1) if _is_tld(text[start:stop])), -1)
    end, letters = start, None
    while end < len(text) and end - start < LABEL_SCAN:
        c = text[end]
        kind = unicodedata.category(c)
        if UNSPACED_RE.match(c) or not (c.isalnum() or c == "-" or kind[0] == "M" or kind == "Cf" or c in IGNORABLE):
            break
        if letters is None and (c == "-" or (c.isalnum() and not c.isalpha())):
            letters = end
        end += 1
    whole = _is_tld(text[start:end])
    return end if whole or _is_tld(text[start:end if letters is None else letters]) else -1


def _ends_sentence(blank: str, a: int, tld: bool) -> bool:
    """Whether the plain dot at blank[a] ends a sentence rather than joins a web address.
    - Whatever the case after it: no when a top-level domain follows the dot (tld, from _tld_after,
      which ignores case: "evil.CoM", "gas.live"; a Titlecase one before a space and a small letter is
      a sentence's first word instead, _sentence_word: "gas.Fire near") or a "/" or ":" follows before
      the next space ("Evil.Com:8080"). That look-ahead stops at CJK (Hangul included) and Thai text.
    - Otherwise yes after a small or caseless letter, or after a capital and then a small letter
      (Titlecase: "gas.Wires"); no after other capitals ("FIXLA.ROADS")."""
    if tld or PATH_AHEAD_RE.match(blank, a + 1):
        return False
    return not blank[a + 1].isupper() or blank[a + 2].islower()


@_forgets
def redact_contacts(text: str, address: bool = False) -> str:
    """Resident text for the v2 prompt with every URL-like or phone-like piece replaced by REDACTED, so
    it cannot come back in the model's answer. The pieces are found on _normal's copy and cut out of
    the text itself, which is otherwise returned as written; the one change is a space after a dot that
    ends a sentence.
    - A URL takes the URL characters around it, and stops at a space, at CJK or Thai text and at any
      other character. Thai counts as URL characters only before a Thai top-level domain.
    - A plain "." or sentence stop (JOIN_DOTS) that _ends_sentence judges a sentence end is not a URL
      the resident wrote: it gets a space after it and every word stays ("gas.wires" becomes "gas.
      wires", "gas.Wires" becomes "gas. Wires"). Otherwise it is cut as a URL.
    - When a top-level domain decided that cut and the piece has no "/" or ":", the label before the
      first dot stays and the cut starts there, after a space: "gas.It is strong" becomes "gas [contact
      removed] is strong", "evil.co.uk" becomes "evil [contact removed]". A piece with "/" or ":", or
      whose first label has a digit, is cut whole ("fixla.roads/report", "Evil.Com:8080",
      "800-flowers.com"), as is any other URL-like piece.
    - A defanged dot ("[.]", "(.)", "{.}", "(dot)", "[dot]") or a dot look-alike (_dot_like) is always
      cut as a URL.
    - Of two pieces that start at the same place, the longer is cut ("1-800-555-help", not "1-800-555").
      A web address that starts where the last cut ended joins that cut ("1-800-got-junk.com").
    - address=True is for the address field: of the digit runs, only one of LONG_NUMBER or more digits
      (a final "1/2" of a house number not counted), or one with "+" or parentheses, is removed, so a street
      number, unit and ZIP stay. A vanity
      number is always removed."""
    copy, index = _normal(text)
    blank = _blanked(copy, note=True)
    source = (lambda i: index[i]) if index is not None else (lambda i: i)
    spans = [(a, b, "dot" if only_dot else "url") for a, b, only_dot in _url_spans(blank)]
    spans += [(a, b, "vanity" if vanity else "phone") for a, b, vanity in _phone_spans(blank)]
    out, done, at, last = [], 0, 0, -1
    for a, b, kind in sorted(spans, key=lambda span: (span[0], -span[1])):
        if a < done:
            continue
        thai, tld = False, -1
        if kind == "phone":
            run = blank[a:b]
            half = HALF_HOUSE_RE.search(run)
            whole = run[:half.start()] if half else run
            if address and sum(c.isdigit() for c in whole) < LONG_NUMBER and not any(c in "+()" for c in run):
                continue
        elif kind == "dot" and text[source(a)] in JOIN_DOTS:
            tld = _tld_after(text, source(a) + 1)
            if _ends_sentence(blank, a, tld != -1 and not _sentence_word(text, source(a) + 1, tld)):
                out.append(text[at:source(a) + 1] + " ")
                at, done = source(a) + 1, a + 1
                continue
            while tld != -1 and b < len(blank) and source(b) < tld:
                b += 1
            thai = tld != -1 and THAI_RE.match(text[tld - 1]) is not None
        if kind in ("url", "dot"):
            dot = a
            while a > done and b - a < 4 * LABEL_SCAN and _in_url(text[source(a - 1)], thai):
                a -= 1
            while b < len(blank) and b - a < 8 * LABEL_SCAN and _in_url(text[source(b)]):
                b += 1
            if a == last:
                at, done, last = source(b - 1) + 1, b, b
                continue
            if tld != -1 and not PATH_MARK_RE.search(blank, a, b) and not any(c.isdigit() for c in blank[a:dot]):
                out.append(text[at:source(dot)] + " " + REDACTED)
                at, done, last = source(b - 1) + 1, b, b
                continue
        out.append(text[at:source(a)] + REDACTED)
        at, done, last = source(b - 1) + 1, b, b
    if not out:
        return text
    return "".join(out) + text[at:]


def _in_url(c: str, thai: bool = False) -> bool:
    """Whether c can be part of a web address being cut: a URL character, or a letter or digit outside
    CJK and Thai. A Thai character counts only when thai is set, before a Thai top-level domain."""
    if THAI_RE.match(c):
        return thai
    return c in URL_CHARS or (c > "\x7f" and c.isalnum() and not CJK_RE.match(c))


def sanitized_address(request: dict[str, Any]) -> str | None:
    """The request's typed address as the v2 prompt shows it and as the gate may see it echoed: no
    URL, no number of LONG_NUMBER or more digits, none with "+" or parentheses."""
    address = (request.get("location") or {}).get("address")
    return redact_contacts(str(address), address=True) if address else None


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
    """Every text field in one string for the eval, joined by REPORT_TEXT_SEPARATOR, which joins no digits, words or
    web address (a "|" would join "pole 4521" in one field to "300 feet" in the next)."""
    return REPORT_TEXT_SEPARATOR.join(str(body.get(k) or "") for k in TEXT_FIELDS)


# ----------------------------------------------------------------------------
# San Francisco: contacts are cut from the answer, never refused
# ----------------------------------------------------------------------------
SF_WORDS = {
    "en": {
        "note": "[number or link removed]",
        "gone": "[text removed]",
        "advice": "Fixline removed part of this report, because it may have had a scam number or link in it. If the city needs "
                  "something that's missing, such as what's broken or the number on a light pole, add it when you file.",
        "title": "Emergency: call 911",
        "description": "Stay away from the danger. The details of this report aren't shown.",
        "steps": "Call 911 now. Do not file a 311 report first.",
        "steps_elsewhere": "Call 911 now. Do not file a report first."},
    "es": {
        "note": "[número o enlace eliminado]",
        "gone": "[texto eliminado]",
        "advice": "Fixline quitó una parte de este reporte, porque podía tener un número o un enlace de una estafa. Si la ciudad "
                  "necesita algo que falta, como qué está roto o el número de un poste de luz, agréguelo cuando presente el reporte.",
        "title": "Emergencia: llame al 911",
        "description": "Esto parece peligroso. Llame al 911 ahora mismo. Aléjese del peligro. Los detalles de este reporte no se "
                       "muestran.",
        "steps": "Llame al 911 ahora mismo. No presente primero un reporte al 311 de la ciudad.",
        "steps_elsewhere": "Llame al 911 ahora mismo. No presente primero un reporte."},
    "zh-Hans": {
        "note": "[号码或链接已删除]",
        "gone": "[文字已删除]",
        "advice": "Fixline 删除了本报告的一部分，因为其中可能有诈骗号码或链接。"
                  "如果市政府需要缺少的内容，例如什么东西坏了，或灯杆上的编号，请在提交时补上。",
        "title": "紧急情况：请拨打911",
        "description": "这看起来很危险。请立即拨打911。请远离危险。本报告的详细内容没有显示。",
        "steps": "请立即拨打911。不要先提交311报告。",
        "steps_elsewhere": "请立即拨打911。不要先提交报告。"},
    "fil": {
        "note": "[inalis ang numero o link]",
        "gone": "[inalis ang text]",
        "advice": "Inalis ng Fixline ang isang bahagi ng ulat na ito, dahil maaaring may numero o link ito ng scam. Kung may kulang na "
                  "kailangan ng lungsod, gaya ng kung ano ang sira o ang numero sa poste ng ilaw, idagdag ito kapag isinumite mo ang ulat.",
        "title": "Emergency: tumawag sa 911",
        "description": "Mukhang mapanganib ito. Tumawag kaagad sa 911. Lumayo sa panganib. Hindi ipinapakita ang mga detalye ng "
                       "ulat na ito.",
        "steps": "Tumawag kaagad sa 911. Huwag munang mag-file ng ulat sa 311 ng lungsod.",
        "steps_elsewhere": "Tumawag kaagad sa 911. Huwag munang mag-file ng ulat."},
    "vi": {
        "note": "[đã xóa số hoặc liên kết]",
        "gone": "[đã xóa văn bản]",
        "advice": "Fixline đã xóa một phần của báo cáo này, vì phần đó có thể có số hoặc liên kết lừa đảo. Nếu thành phố cần điều gì "
                  "còn thiếu, chẳng hạn cái gì bị hỏng hoặc con số trên cột đèn, hãy ghi thêm khi bạn nộp báo cáo.",
        "title": "Khẩn cấp: hãy gọi 911",
        "description": "Tình huống này có vẻ nguy hiểm. Hãy gọi 911 ngay lập tức. Hãy tránh xa nguy hiểm. Chi tiết của báo cáo này "
                       "không được hiển thị.",
        "steps": "Hãy gọi 911 ngay lập tức. Đừng gửi báo cáo 311 trước.",
        "steps_elsewhere": "Hãy gọi 911 ngay lập tức. Đừng gửi báo cáo trước."},
    "ru": {
        "note": "[номер или ссылка удалены]",
        "gone": "[текст удалён]",
        "advice": "Fixline убрал часть этого отчёта, потому что в ней могли быть номер или ссылка мошенников. Если городу нужно то, чего "
                  "не хватает, например что сломано или номер на фонарном столбе, впишите это при подаче.",
        "title": "Экстренный случай: звоните 911",
        "description": "Похоже, это опасно. Немедленно позвоните по номеру 911. Держитесь подальше от опасности. Подробности этого "
                       "отчёта не показаны.",
        "steps": "Немедленно позвоните по номеру 911. Не подавайте сначала заявку в службу 311 вашего города.",
        "steps_elsewhere": "Немедленно позвоните по номеру 911. Не подавайте сначала заявку."},
}
SF_LANGUAGES = {"zh": "zh-Hans", "tl": "fil"}
SF_ENGLISH_FIELDS = ("title_en", "description_en")
SF_PAIRS = (("title", "title_en"), ("description", "description_en"), ("next_steps",))
SF_ROUNDS = 8
TITLE_MAX = 80
CITY_CODES = ("311", "911")
APART_RE = re.compile(r"[,;|:/\u3001\u3002]|\.\s")
CODE_COMMA_RE = re.compile(r"(?<![\d,.])([39]11)[,\uff0c](?=\d)")
OR_RE = re.compile(r"\s[oO]\s")
GLUED_CODE_RE = re.compile(r"(?<!\d)(?<!\d[-. ])[39]11\.\d|\d\.[39]11(?!\d)(?![-. ]\d)")
MONTH_DAY = r"(?:0?[1-9]|1[0-2])/(?:0?[1-9]|[12]\d|3[01])(?!\d)"
DAY = r"(?:0?[1-9]|[12]\d|3[01])"
DATES_RE = re.compile(MONTH_DAY + r"(?:\s?[-,;&]\s?" + MONTH_DAY + r")+(?:,?\s(?:\d{1,2}|20\d\d))?"
                      + "|" + DAY + r"\s?-\s?" + DAY + r",?\s20\d\d"
                      + "|" + DAY + r"\.(?:0?[1-9]|1[0-2])\s?-\s?" + DAY + r"\.(?:0?[1-9]|1[0-2])")
AGENCY_RE = re.compile("|".join(re.escape(name).replace(r"\ \-\ ", r"\s{1,2}[-\u2010-\u2015]\s{1,2}").replace(r"\ ", r"\s{1,2}")
                                for name in sorted(set(AGENCY.values()), key=len, reverse=True)))
AGENCY_AFTER_STOP_RE = re.compile(r"(?<=\S)\.\s{1,3}(?P<agency>PW \(Public Works\)|" + AGENCY_RE.pattern + ")")
PW_AFTER_STOP_RE = re.compile(r"(?:(?<=(?<![A-Za-z\d.@_-])311)|(?<=(?<![A-Za-z\d.@_-])(?i:sf311))|(?<=(?<![A-Za-z\d.@/_-])(?i:sf311\.org))|(?<=[" + CJK + r"])|(?<=(?<![A-Za-z\d.@_-])SF311 [Aa]pp)(?=\.))"
                              r"(?:\.\s{1,3}(?=PW(?:\s?[(\uff08]|['\u2019]s\b))|[" + SENTENCE_STOPS + r"]\s{0,3}(?=PW(?:\s?[(\uff08" + CJK + r"]|['\u2019]s\b)))(?P<agency>PW)")
NEXT_WORD_RE = re.compile(r"[^\W\d_][\w-]*(?![\w@/-]|:[\d/])")
ENDING_RE = re.compile(r"[^\W\d_]+(?=\s\w)")
SITE_ENDINGS = SPACED_TLDS | BARE_DOT_ENDINGS | {"app", "claims", "click", "help", "link", "pay", "support", "website"}
SURE_ADDRESS_RE = re.compile(r"(?:[a-z\d]+|(?:https?://(?:www\.)?|www\.)[a-z\d-]+(?:\.[a-z\d-]+)*)\.(?:com|org|biz|xyz|io)/?",
                             re.ASCII | re.IGNORECASE)
GAP = r"[-. \u00a0\u2010\u2011]"
ONE_NUMBER_RE = re.compile(r"\+?\d{7,15}|\+1" + GAP + r"\d{10}|(?![39]11)[2-9]\d{2}[-.\u2010\u2011]\d{4}"
                           r"|(?:\+1" + GAP + r"?|1[-\u2010\u2011])?(?:(?!(?:[39]11|[01]\d{2})[ .\u00a0])\d{3}" + GAP + r"\d{3}" + GAP + r"\d{4}"
                           r"|\(\d{3}\)" + GAP + r"?\d{3}" + GAP + r"?\d{4})")
ABBREVIATED = frozenset(a.casefold() for listed in ABBREVIATIONS.values() for a in listed)
TITLE_ABBREVIATIONS = sorted({*ABBREVIATED, "pkwy.", "ter.", "cir.", "sq.", "bldg.", "fl.", "nos.", "co.", "inc.", "sta.", "sto.", "dra.",
                              "n\u00fam.", "aprox."}, key=len, reverse=True)
NO_SENTENCE_END_RE = re.compile(r"(?<![^\W_])(?:(?:[^\W\d_]\.)+|" + "|".join(map(re.escape, TITLE_ABBREVIATIONS)) + r")(?=\s)", re.IGNORECASE)
NUMBERED_STREET_RE = re.compile(r"\d(?:st|nd|rd|th)\s(?:St|Ave|Blvd|Rd|Dr|Ln|Ct|Pl)\.(?=\s)")
SENTENCE_END_RE = re.compile("(?:[.!?]+[\"'\u201d\u2019\u00bb)\\]]*(?=\\s)|[\u3002\uff01\uff1f\uff61]+[\"'\u201d\u2019\u300d\u300f\uff09)]*)")
TITLE_TRIMMED = " \t\n\r.,;:([{-\u2013\u2014\u00bf\u00a1\u00ab\u201c\u2018\uff0c\u3001\uff1b\uff1a\uff08\u300c\u300e\u2026"
TITLE_PAIRS = ("()", "[]", "\uff08\uff09", "\u201c\u201d", "\u00ab\u00bb", "\u300c\u300d", "\u300e\u300f")
ELLIPSIS = "\u2026"
ZWJ = "\u200d"


def _sf_words(language: Any) -> dict[str, str]:
    """The fixed words in the report's language; English for a language the app doesn't offer."""
    tag = str(language or "")
    base = tag.split("-")[0].lower()
    return SF_WORDS.get(tag) or SF_WORDS.get(SF_LANGUAGES.get(base, base)) or SF_WORDS["en"]


def _sf_own() -> tuple[tuple[str, ...], frozenset[str]]:
    """(San Francisco's service names, its contacts), from contracts/jurisdictions/sf.json and nothing else. A web
    address is allowed as the pack has it, with https, http or no scheme, with or without "www.", and with one closing
    slash. A number is allowed only digit for digit. Both are empty when the pack can't be read: then every contact is
    cut."""
    try:
        listed = pack_contacts({"id": SF_ID})
    except Exception:
        return (), frozenset()
    hosts = {url.lower().partition("://")[2] for url in listed["urls"]}
    urls = {scheme + www + host + slash for host in hosts for scheme in ("", "http://", "https://") for www in ("", "www.")
            for slash in ("", "/")}
    return tuple(listed["names"]), frozenset(urls | set(listed["phones"]))


def _url_reach(text: str, stops: frozenset[int] = frozenset()) -> tuple[list[int], list[int]]:
    """(for each place in text the start of the unbroken web address characters before it, the end of those after
    it). A mark or an invisible character inside an address, and a dot look-alike, are part of it; a dot in stops ends
    a sentence and is not."""
    def joins(c: str) -> bool:
        return _in_url(c) or CONTROL_RE.match(c) is not None or (
            c > "\x7f" and (c in IGNORABLE or _dot_like(c) or unicodedata.category(c) in DROPPED))

    back, ahead = list(range(len(text) + 1)), list(range(len(text) + 1))
    for at, c in enumerate(text):
        if at not in stops and joins(c):
            back[at + 1] = back[at]
    for at in range(len(text) - 1, -1, -1):
        if back[at + 1] <= at:
            ahead[at] = ahead[at + 1]
    return back, ahead


def _is_own(piece: str, own: frozenset[str]) -> bool:
    """Whether piece is one of San Francisco's contacts, or its web address with "/SF311" behind it, where the slash means
    "or" ("Copy this into sf311.org/SF311 app"). eval/sf_report_checks.py takes that one path too, and no other."""
    host = piece.removesuffix("/SF311")
    return piece.isascii() and host.lower() in own and (host == piece or not host.endswith("/"))


def _one_number(piece: str) -> bool:
    """Whether piece is exactly one phone number in digits, in a grouping that a phone number can have (ONE_NUMBER_RE). Not
    when a short number can stand in front of it: 911, 311 or one that starts with 0 or 1 and a space or a full stop ("911
    555-0199", "bus 101 555-0199"), or a 1 without "+" or a hyphen ("Lane 1 (415) 555-0199"). A number of seven digits in
    two groups starts with 2 to 9 ("#101-1450 Market St" is an address)."""
    return ONE_NUMBER_RE.fullmatch("".join(str(unicodedata.decimal(c, c)) for c in piece)) is not None


def _plain_word(before: str) -> bool:
    """Whether what stands right before a dot is an ordinary word and no name of a site: small letters only, a list
    number, an abbreviation ("p.m"), or nothing, as after a bracket or CJK text."""
    word = unicodedata.normalize("NFC", before.strip("*_~"))
    return (not word or (word.isalpha() and word.islower()) or (word.isdigit() and len(word) <= 2)
            or word.casefold() + "." in ABBREVIATED)


def _new_sentence(text: str, dot: int, before: str, ends: set[int]) -> bool:
    """Whether the dot at text[dot] surely ends a sentence and only lacks the space after it. ends has the later dots
    that do. In doubt, no.
    - "acera.Nunca lo toque", "SFMTA.If the car", "SF311。Public Works", "人行道上.请勿触碰": yes when the next word is no web ending
      in any case, so no browser can open it. After a Chinese full stop, an agency's full name is such a word too, and so
      is a bare PW before a bracket or Chinese text (PW_AFTER_STOP_RE).
    - "chispas.No se acerque", "away.Call 911", "down.Do NOT touch": a web ending (.no, .call, .do) is a word only when it
      is written like the first one of a sentence, more text follows, and a _plain_word stands before the dot. So
      "acera.no lo", "Evil.No for help" and "PotholeFix.Me now" are in doubt.
    - So is an ending in SITE_ENDINGS, or a look-alike of .com and the like: "evil.Com now", "scam.Help today"."""
    if text[dot] not in JOIN_DOTS or any(c in before for c in "/:@"):
        return False
    if text[dot] in SENTENCE_STOPS and (AGENCY_RE.match(text, dot + 1) or PW_AFTER_STOP_RE.match(text, dot)):
        return True
    if _tld_after(text, dot + 1) == -1:
        word = NEXT_WORD_RE.match(text, dot + 1)
        return bool(UNSPACED_RE.match(text, dot + 1)) or word is not None and (
            text[word.end():word.end() + 1] != "." or word.end() in ends or not text[word.end() + 1:word.end() + 2].isalnum())
    word = ENDING_RE.match(text, dot + 1)
    return (word is not None and word.group(0).istitle() and _plain_word(before)
            and _tld_key(word.group(0)) not in SITE_ENDINGS and not _imitates(word.group(0)))


def _sentence_dots(text: str, hits: list[Hit]) -> set[int]:
    """Every dot among hits that _new_sentence says ends a sentence, read from the last to the first, so that a row of
    short sentences without spaces is read as one ("roto.Aléjese.Nunca lo toque")."""
    dots = [hit.start for hit in hits if hit.kind == "dot"]
    back = _url_reach(text)[0] if dots else []
    ends: set[int] = set()
    for dot in reversed(dots):
        if _new_sentence(text, dot, text[back[dot]:dot], ends):
            ends.add(dot)
    return ends


def _plain_char(c: str) -> str:
    """c as its plain digit, dash or full-width twin's ASCII character, always one character."""
    form = "-" if c in DASHES else unicodedata.normalize("NFKD", c)
    return str(unicodedata.digit(c, form if len(form) == 1 else c))


def _numbers_in(run: str, case: str = "") -> list[tuple[int, int]]:
    """Where the phone numbers in a phone-like run of digits start and end. Every code that stands apart is left out, that
    is a whole 311 or 911, or case, the number of the open report that the server gave the writer: "911, 415-555-0199",
    "311 o 415-701-2311", "101999000001, 22 m". So is what is no phone number without them ("911 911 911", "911.
    1450"), and dates without a year (DATES_RE: "12/24-12/26, 7"). A code stands apart when a comma, semicolon, colon,
    slash, bar, "o" or the end of a sentence comes between, or a space with a number of 10 digits or more on the other
    side. In "911-555-0199" and "(911) 555-0199" it is part of the number. The whole run comes back when that can't be
    told: an "o" that may be a word or a zero ("5 o 6 5550199"), or a full stop without a space between a code and a number
    ("911.415-555-0199"). Two numbers in one run come back as one: whether that is one number, _one_number says."""
    plain = "".join(_plain_char(c) for c in run)
    if DATES_RE.fullmatch(plain):
        return []
    parts, at = [], 0
    for m in [*OR_RE.finditer(plain), None]:
        end = m.start() if m else len(plain)
        parts.append((at, end))
        at = m.end() if m else end
    if GLUED_CODE_RE.search(plain) or (len(parts) > 1 and any(
            plain[a:b] not in CITY_CODES and sum(c.isdigit() for c in plain[a:b]) < SPELLED_MIN for a, b in parts)):
        return [(0, len(run))]
    return [(a + start, a + end) for a, b in parts for start, end in _apart_from_codes(plain[a:b], case)]


def _apart_from_codes(plain: str, case: str = "") -> list[tuple[int, int]]:
    items: list[tuple[int, int, int, bool]] = []
    for m in re.finditer(r"\d+", plain):
        a, b, digits, code = m.start(), m.end(), len(m.group(0)), m.group(0) in (*CITY_CODES, case)
        if items and not code and not items[-1][3]:
            a, digits = items[-1][0], digits + items.pop()[2]
        items.append((a, b, digits, code))
    joined: list[tuple[int, int, int, bool]] = []
    for item in items:
        while joined:
            before, gap = joined[-1], plain[joined[-1][1]:item[0]]
            long = max(before[2], item[2]) >= LONG_NUMBER or (before[3] and item[3])
            if (before[3] or item[3]) and (APART_RE.search(gap) or (long and re.search(r"\s", gap))):
                break
            joined.pop()
            item = (before[0], item[1], before[2] + item[2], False)
        joined.append(item)
    return [(a if n else 0, b if n < len(joined) - 1 else len(plain)) for n, (a, b, digits, code) in enumerate(joined)
            if not code and digits >= SPELLED_MIN]


def _sf_edits(text: str, names: tuple[str, ...], own: frozenset[str], address: str | None,
              case: str) -> tuple[list[tuple[int, int]], list[tuple[int, int]], set[int]]:
    """(the contacts, the places in doubt, the dots that only lack a space after them). Every hit of the gate is one of
    the three, except an exact contact of San Francisco (own), the case number the server gave the writer, dates and bare
    311 and 911 (_numbers_in), a dot between CJK words that ends no sentence and starts no web ending ("马丁·路德"), and
    "app. PW - Street and Sewer Repair" or "SF311. PW (Obras Públicas)", where the gate reads the agency's PW as the web
    ending .pw.
    A contact is a piece that can hold nothing of the sentence around it:
    - exactly one phone number in digits (_one_number), or
    - one web address (SURE_ADDRESS_RE): one name in ASCII letters, or any after http://, https:// or www., with an ending
      that is no word in a language of the app and nothing after it.
    All else is in doubt, because a word or another number of the sentence could be in it: "evil.no", "toque.evil.com",
    "NO-evil.com", "no@evil.com", "https://evil.com/no", "1-800-GOT-JUNK\u2014never", "4155550199. 3 feet", anything in words.
    The gate gets a ";" for a comma right after 311 or 911, or it would read "911,555-0199" as an amount and find nothing."""
    hits = _hits(CODE_COMMA_RE.sub(r"\1;", text), names, address)
    ends = _sentence_dots(text, hits)
    back, ahead = _url_reach(text, frozenset(ends)) if any(hit.kind not in PHONE_KINDS for hit in hits) else ([], [])
    agencies = [m.span("agency") + (m.start(),) for form in (AGENCY_AFTER_STOP_RE, PW_AFTER_STOP_RE) for m in form.finditer(text)]
    contacts, doubts, seen = [], [], set()
    for hit in hits:
        a, b = hit.start, hit.end
        if hit.kind == "digits":
            for start, end in _numbers_in(text[a:b], case):
                x, y = a + start, a + end
                if _is_own(text[x:y], own):
                    continue
                while text[x - 1:x] == "+" or (text[x - 1:x] == "(" and text.count(")", x, y) > text.count("(", x, y)):
                    x -= 1
                (contacts if _one_number(text[x:y]) else doubts).append((x, y))
            continue
        if hit.kind in ("vanity", "words") or (hit.kind == "spoken" and not any(a <= stop and start < b <= end for start, end, stop in agencies)):
            doubts.append((a, b))
            continue
        if hit.kind == "spoken" or a in ends:
            continue
        if (hit.kind == "dot" and UNSPACED_RE.match(text, a + 1) and UNSPACED_RE.match(text[a - 1:a])
                and _tld_after(text, a + 1) == -1):
            continue
        a, b = back[a], ahead[b]
        if (a, b) in seen:
            continue
        seen.add((a, b))
        while b > hit.end and text[b - 1] in ".:?![]*_\uff0e\uff61":
            b -= 1
        while a < hit.start and text[a] in "[*_":
            a += 1
        if not _is_own(text[a:b], own):
            (contacts if SURE_ADDRESS_RE.fullmatch(text, a, b) else doubts).append((a, b))
    return contacts, doubts, ends


def _spaced(text: str, places: list[int]) -> str:
    """text with one space put in at each place, and nothing else changed."""
    starts = [0, *sorted(set(places))]
    return " ".join(text[a:b] for a, b in zip(starts, [*starts[1:], len(text)]))


def _whole(text: str, *gate: Any) -> str | None:
    """text itself, with the spaces that are missing after full stops put in (_spaced, the only thing done to it here),
    or None when anything in it is a contact or in doubt."""
    for _ in range(SF_ROUNDS):
        contacts, doubts, ends = _sf_edits(text, *gate)
        if contacts or doubts:
            return None
        if not ends:
            return text
        text = _spaced(text, [dot + 1 for dot in ends])
    return None


def _cut(text: str, note: str, *gate: Any) -> tuple[str | None, bool]:
    """(text with note in the place of each contact and the missing spaces put in, whether a contact was cut), or None
    for the text when anything in it is in doubt: then nothing of it stays. It looks again until the gate has nothing
    left, because a cut can take the label away from an ID later in a list. A text that still isn't clean after SF_ROUNDS
    counts as in doubt."""
    cut = False
    for _ in range(SF_ROUNDS):
        contacts, doubts, ends = _sf_edits(text, *gate)
        if doubts:
            return None, True
        if not (contacts or ends):
            return text, cut
        cut, out, at = cut or bool(contacts), [], 0
        for a, b, put in sorted([(a, b, note) for a, b in contacts] + [(dot + 1, dot + 1, " ") for dot in ends], key=lambda e: (e[0], -e[1])):
            if a < at < b:
                return None, True
            if b > at or a == b == at:
                out.append(text[at:a] + put)
                at = b
        text = "".join(out) + text[at:]
    return None, True


def _sentence_ends(text: str) -> list[int]:
    """Where a whole sentence of text surely ends, in the app's six languages. Not after an abbreviation or one letter
    ("St. Mary's", "J. Serra"), before a word in small letters, before the first word ("1. Lamp"), or inside a quotation or
    brackets. "5th St." ends one when the next word is written like the first of a sentence (_sentence_word)."""
    unsure = {m.end() for m in NO_SENTENCE_END_RE.finditer(text)}
    for m in NUMBERED_STREET_RE.finditer(text):
        word = ENDING_RE.match(text, m.end() + 1)
        if word is not None and _sentence_word(text, word.start(), word.end()):
            unsure.discard(m.end())
    return [end for end in (m.end() for m in SENTENCE_END_RE.finditer(text))
            if end not in unsure and not text[end:].lstrip()[:1].islower() and any(c.isalpha() for c in text[:end])
            and text.count('"', 0, end) % 2 == 0 and all(text.count(a, 0, end) <= text.count(b, 0, end) for a, b in TITLE_PAIRS)]


def _joined(text: str, at: int) -> bool:
    """Whether text[at] is drawn as one character with what stands before it: a mark, a skin tone, a part of an emoji."""
    return unicodedata.category(text[at]) in ("Mn", "Mc", "Me", "Sk") or ZWJ in text[at - 1:at + 1]


def _word_ends(text: str) -> list[int]:
    """Where text can be cut without cutting a word: before a blank, and on both sides of a Chinese character."""
    return [at for at in range(1, len(text)) if text[at].isspace()
            or (CJK_RE.match(text[at - 1]) or CJK_RE.match(text[at])) and not _joined(text, at)]


def short_title(title: str) -> str:
    """title itself when it has at most TITLE_MAX characters, else its beginning, in at most TITLE_MAX. A cut in the middle
    of a sentence could take a "never" along and still look whole (issue #349). So it ends after the last whole sentence that
    fits (_sentence_ends), else after a word, and always with an ellipsis, which shows that something is missing: what
    followed can be a whole warning. A word is cut only when no other word stands before the place. Never for an emergency:
    _emergency puts the fixed words in place of a title that is too long, and an evaluation gets it whole (_body)."""
    if len(title) <= TITLE_MAX:
        return title
    title = title.rstrip()
    if len(title) <= TITLE_MAX:
        return title
    title = title[:2 * TITLE_MAX]
    marked = [title[:end] + (" " if title[end].isspace() else "") + ELLIPSIS for end in _sentence_ends(title) if end < TITLE_MAX]
    sentences = [text for text in marked if len(text) <= TITLE_MAX]
    if sentences:
        return sentences[-1]
    words = [title[:at].rstrip(TITLE_TRIMMED) for at in _word_ends(title) if at < TITLE_MAX]
    letters = [title[:TITLE_MAX - 1], *(title[:at] for at in range(1, TITLE_MAX) if not _joined(title, at))]
    return (next(filter(None, reversed(words)), "") or letters[-1]) + ELLIPSIS


def filter_sf_report(report: dict[str, Any], request: dict[str, Any],
                     context: dict[str, Any] | None = None) -> dict[str, Any]:
    """A San Francisco report without web addresses and phone numbers in its TEXT_FIELDS, as a new dict. report is the
    answer as Claude wrote it, with its whole title; request and context are what build_prompt got. This is the one
    function the API and an evaluation call. A contact is never a reason to refuse, `emergency` never changes, and what
    counts as a contact is what contact_tokens finds (_sf_edits has the exceptions).

    - An emergency: nothing is ever cut out of a warning, because what is left could say the opposite. Each field is
      whole, with at most a missing space put in after a full stop, or it is SF_WORDS' fixed words (_emergency).
    - Any other report: a text field has three outcomes and no fourth. It is whole, with at most missing spaces put in; or
      each contact in it is cut by itself and SF_WORDS' note stands there; or, when anything in it is in doubt, SF_WORDS'
      "gone" takes the place of all of it. So no word is lost from a text that stays, except from a title over TITLE_MAX
      (short_title). A field and its English copy are
      replaced together (SF_PAIRS), since the resident reads one and files the other. After any of this next_steps starts
      with a sentence that says so, right under the marks it explains. It stands there because the app shows next_steps
      and never copies it, so it isn't filed as part of the report.
    - If the filter itself fails, an emergency gets the fixed words. Any other report is a ReportFilterFailed then, so the
      API answers 503 and the app offers another try and the details to copy: unchecked text is never shown."""
    return explained_sf_report(report, request, context)[0]


@_forgets
def explained_sf_report(report: dict[str, Any], request: dict[str, Any],
                        context: dict[str, Any] | None = None) -> tuple[dict[str, Any], dict[str, str]]:
    """(filter_sf_report's answer, why each text field that lost words did). In an emergency each of these fields has the
    fixed words: "contact" for a contact or what could be one, "unreadable" for one that is no string or holds what
    UTF-8 can't encode, "failed" when the filter raised, "long" for a title over TITLE_MAX. In any other report
    "contact" is a contact cut by itself, and the field is replaced as a whole for "doubt", for "long", a title that
    is over TITLE_MAX with the note in it, or that looks like a contact once short_title has shortened it, and for "copy", when its copy in the other language was. For an evaluation: the
    resident, the API and the contract see the answer only."""
    if report["emergency"]:
        return _emergency(report, request, context)
    try:
        return _cleaned(report, request, context)
    except Exception as e:
        raise ReportFilterFailed(type(e).__name__) from e


def _sf_gate(request: dict[str, Any], context: dict[str, Any] | None, city: dict[str, Any] | None = None) -> tuple[Any, ...]:
    """What _sf_edits needs beside the text, the same for every field of one report. For an emergency in another city
    (city, its jurisdiction) that is the pack's service names and nothing that is allowed: that city's prompt shows Claude
    no contact and no case number."""
    if city is not None:
        return tuple(pack_contacts(city)["names"]), frozenset(), sanitized_address(request), ""
    nearby = (context or {}).get("nearby_open") or [{}]
    return (*_sf_own(), sanitized_address(request), str(nearby[0].get("service_request_id") or ""))


def _utf8(text: Any) -> bool:
    """Whether text is a string that an answer can carry. Half an emoji, a lone surrogate, is one that UTF-8 can't
    encode."""
    try:
        text.encode()
    except (AttributeError, UnicodeEncodeError):
        return False
    return True


def _fixed_words(language: Any, city: dict[str, Any] | None = None) -> dict[str, str]:
    """The fixed words of an emergency for each of TEXT_FIELDS. They name no city and no agency. Only San Francisco's
    steps name 311, because not every city has one."""
    own, english = _sf_words(language), SF_WORDS["en"]
    return {"title": own["title"], "description": own["description"], "next_steps": own["steps" if city is None else "steps_elsewhere"],
            "title_en": english["title"], "description_en": english["description"]}


def _for_the_card(report: dict[str, Any]) -> dict[str, Any]:
    """report, with None for a blank description if it is an emergency, so that _emergency puts the fixed words there: the
    app's red card shows no other text of it. Only the API's reports go through this (write_report)."""
    text = report["description"]
    blank = report["emergency"] and isinstance(text, str) and not text.strip()
    return {**report, "description": None} if blank else report


@_forgets
def _emergency(report: dict[str, Any], request: dict[str, Any], context: dict[str, Any] | None,
               city: dict[str, Any] | None = None) -> tuple[dict[str, Any], dict[str, str]]:
    """An emergency's report, and why a field got the fixed words, in San Francisco or in another city (_sf_gate). Each
    text field is _whole's answer, which only ever adds spaces, or the fixed words: the last line is the only one that
    writes a field. A title over TITLE_MAX gets the fixed words too, since cutting its end off could change a warning. So
    does a text that an answer can't carry (_utf8). The app shows only the description of an emergency, so the fixed one
    says everything in the report's language. A log line names the fields that got fixed words and why, except a title
    that is only too long, and holds nothing of the text."""
    fixed = _fixed_words(report.get("language"), city)
    try:
        gate = _sf_gate(request, context, city)
        whole = {field: _whole(report[field], *gate) if _utf8(report[field]) else None for field in TEXT_FIELDS}
        why = {field: "contact" if _utf8(report[field]) else "unreadable" for field in TEXT_FIELDS if whole[field] is None}
        for reason, cause in (("contact", "a contact"), ("unreadable", "text that can't be shown")):
            fields = [field for field in why if why[field] == reason]
            if fields:
                log.warning("an emergency report was sent with fixed words because of %s in: %s", cause, ", ".join(fields))
        if len(whole["title"] or "") > TITLE_MAX:
            why["title"] = "long"
    except Exception as e:
        whole, why = {}, dict.fromkeys(TEXT_FIELDS, "failed")
        log.warning("the contact filter failed on an emergency report, which was sent with fixed words: %s", type(e).__name__)
    return {**report, **{field: fixed[field] if field in why else whole[field] for field in TEXT_FIELDS}}, why


def _cleaned(report: dict[str, Any], request: dict[str, Any],
             context: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, str]]:
    gate, words = _sf_gate(request, context), _sf_words(report.get("language"))
    said = {field: SF_WORDS["en"] if field in SF_ENGLISH_FIELDS else words for field in TEXT_FIELDS}
    out, why = dict(report), {}
    for field in TEXT_FIELDS:
        out[field], cut = _cut(str(report[field]), said[field]["note"], *gate)
        if cut:
            why[field] = "contact" if out[field] is not None else "doubt"
    if len(out["title"] or "") > TITLE_MAX:
        title = str(report["title"])
        out["title"] = None if "title" in why else title if len(title) <= TITLE_MAX else _whole(short_title(out["title"]), *gate)
        if out["title"] is None:
            why["title"] = "long"
    for pair in SF_PAIRS:
        if any(out[field] is None for field in pair):
            for field in pair:
                why[field] = why.get(field, "copy") if out[field] is None else "copy"
                out[field] = said[field]["gone"]
    if why:
        out["next_steps"] = words["advice"] + "\n\n" + out["next_steps"]
    return out, why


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


def _sdk_takes(sdk, name: str) -> bool:
    """Whether the SDK client class names the keyword argument name in its signature."""
    try:
        return name in inspect.signature(sdk).parameters
    except (TypeError, ValueError):
        return False


def _transport(anthropic):
    """An HTTPTransport of the HTTP library the SDK's DefaultHttpxClient is built on (httpx2 for anthropic 2.x, httpx
    before), with trust_env=False: TLS checks against the system trust store, never SSL_CERT_FILE or SSL_CERT_DIR."""
    base = next((kind for kind in anthropic.DefaultHttpxClient.__mro__ if kind.__name__ == "Client"), None)
    if base is None:
        raise ReportError("the SDK's HTTP client is not one this module knows")
    return importlib.import_module(base.__module__.partition(".")[0]).HTTPTransport(trust_env=False)


def _client(timeout: float):
    """Authenticates with ANTHROPIC_API_KEY and nothing else. Passing api_key explicitly stops the SDK
    reading ANTHROPIC_AUTH_TOKEN, a profile or federation settings, so a server without the key can't spend.
    The base URL is serve.overrides.anthropic_base_url(), passed explicitly too, so the SDK never picks one of its
    own. A refused ANTHROPIC_BASE_URL is a ReportError before the key is read or a client is built. The HTTP client
    is the SDK's own default with follow_redirects=False, so no redirect is followed, trust_env=False, and its own
    _transport, so no proxy or CA bundle comes from the environment: without a transport the SDK's default client
    mounts the environment's proxies on its own (anthropic 2.3.0, _DefaultHttpxClient). max_retries=0, so the live path
    answers or fails within about timeout. open_telemetry=False only when the SDK's signature names it (2.3.0 and
    2.17.0 do). The SDK_LOGGERS are set to WARNING after the import, which is when the SDK applies ANTHROPIC_LOG."""
    import anthropic
    for name in SDK_LOGGERS:
        logging.getLogger(name).setLevel(logging.WARNING)
    base_url = overrides.anthropic_base_url()
    if base_url is None:
        raise ReportError("ANTHROPIC_BASE_URL is refused")
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise ReportError("ANTHROPIC_API_KEY is not set")
    options = {"open_telemetry": False} if _sdk_takes(anthropic.Anthropic, "open_telemetry") else {}
    return anthropic.Anthropic(api_key=key, base_url=base_url, timeout=timeout, max_retries=0,
                               http_client=anthropic.DefaultHttpxClient(follow_redirects=False, trust_env=False,
                                                                        transport=_transport(anthropic)),
                               **options)


def effort_ok() -> bool:
    """True when EFFORT is one the API takes. serve/app.py asks before it calls the writer ready."""
    return EFFORT in EFFORTS


@contextlib.contextmanager
def _owned(client, timeout: float):
    """client when the caller passed one, else a client from _client(timeout), closed when the block ends. A
    REPORT_EFFORT outside EFFORTS is a ReportEffortRefused first, so no client is built and no call is made."""
    if not effort_ok():
        raise ReportEffortRefused(f"REPORT_EFFORT is refused: it must be one of {', '.join(EFFORTS)}")
    if client is not None:
        yield client
        return
    made = _client(timeout)
    try:
        yield made
    finally:
        made.close()


def _call(client, messages: list[dict[str, Any]], fallbacks: bool = True):
    """messages.parse through the raw-response wrapper, so stop_reason can be read before the
    structured output is validated. Server-side fallbacks when the SDK supports them, unless
    fallbacks is False: then only MODEL can answer."""
    import anthropic
    common = dict(model=MODEL, max_tokens=MAX_TOKENS, messages=messages, output_format=Report,
                  output_config={"effort": EFFORT})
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


def _emergency_said(payload: dict[str, Any]) -> dict[str, Any] | None:
    """What Claude wrote, by field, when its own answer says that this is an emergency, else None. The answer is the last
    text of an end_turn reply that isn't blank, and it says so when all of this holds:
    - it is one whole JSON object (_pairs);
    - its one `emergency` is the value true, not "true" and not 1;
    - at least one of TEXT_FIELDS is a string that isn't blank. It may be one that can't be shown. A bare flag could be
      what a sign says."""
    with contextlib.suppress(Exception):
        pairs = _pairs([t for t in _texts(payload) if isinstance(t, str) and t.strip()][-1])
        said = dict(pairs)
        if not _two_flags(pairs) and said["emergency"] is True and any(
                isinstance(said.get(field), str) and said[field].strip() for field in TEXT_FIELDS):
            return said
    return None


def _rescued(payload: dict[str, Any], request: dict[str, Any], context: dict[str, Any] | None,
             jurisdiction: dict[str, Any] | None) -> dict[str, Any] | None:
    """The report of an emergency that ended in an error after Claude's reply, payload, had arrived, or None when the reply
    says no emergency (_emergency_said). No check of this module may keep an emergency from the resident (issue #339), so
    once the answer says it, this one turns nothing down:
    - Each text is whole or the fixed words (_emergency), and what isn't Claude's text comes from our own files as in any
      answer.
    - A category that isn't ours becomes NOT_311: the app knows it, and it names no department that Claude didn't name.
      The app shows neither for an emergency. A model's name that can't be sent becomes UNKNOWN_MODEL.
    - If anything fails in here too, the answer is made of constants, and all its texts are the fixed words."""
    said = _emergency_said(payload)
    if said is None:
        return None
    j = resolve_jurisdiction(jurisdiction, context)
    city = None if j is None or j["id"] == SF_ID else j
    language = request.get("language", "en") if _utf8(request.get("language", "en")) else "en"
    plain = {"category": NOT_311, "agrees_with_classifier": False, "agency": "", **_fixed_words(language, city),
             "emergency": True, "language": language, "claude_model": UNKNOWN_MODEL}
    with contextlib.suppress(Exception):
        category = said.get("category") if said.get("category") in LABELS else NOT_311
        fields = v2_fields(j, category) if j is not None else {}
        out = {**plain, "category": category, "agrees_with_classifier": category == request["classification"]["top_k"][0]["label"],
               "agency": AGENCY.get(category, "") if city is None else (fields["request_type"] or {}).get("department") or "",
               "claude_model": payload["model"] if _utf8(payload.get("model")) else UNKNOWN_MODEL,
               **{field: said.get(field) for field in TEXT_FIELDS}}
        return _checked({**_emergency(_for_the_card(out), request, context, city)[0], **fields})
    return plain


def write_report(request: dict[str, Any], context: dict[str, Any] | None = None, client=None,
                 timeout: float = TIMEOUT_S, jurisdiction: dict[str, Any] | None = None, meter: list | None = None,
                 fallbacks: bool = True) -> dict[str, Any]:
    """Return a dict matching contracts/report.response.schema.json, or raise ReportError.

    `meter` and `fallbacks` are for eval/sf_report_eval.py and mean what they mean in draft_report_v2. The API passes
    neither, and then nothing is metered and the request keeps its server-side fallbacks.

    An evaluation and a resident don't get the same for every answer. An evaluation passes a meter, and measures Claude's
    answers without the rescue: an answer that isn't a whole report is an error there, and a blank text stays blank. It
    has to count those. The API passes no meter, and has the rescue, because a resident has to get the warning. So an
    evaluation's numbers don't say how often a resident gets an error or fixed words.

    Every failure mode becomes a ReportError (A's app maps it to 503): bad input, SDK/API errors,
    timeouts, a refusal, an answer whose last text block is not a Report, or a
    body that fails the contract schema. Nothing else escapes. A wrapped exception's text never reaches the
    ReportError: it carries the class, or fixed text and an API status code, since a validation error echoes the
    model's output and an API or connection error can carry request details.

    The rescue, without a meter: once Claude's answer says that it is an emergency (_emergency_said), whatever fails after
    that gives a report all the same (_rescued). A log line then names the error's class. A blank description of an
    emergency gets the fixed words (_for_the_card), and outside San Francisco each of its texts is whole or fixed words
    instead of an error over a contact (_emergency)."""
    heard: list[dict[str, Any]] | None = [] if meter is None else None
    try:
        return _write_report(request, context, client, timeout, jurisdiction, meter, fallbacks, heard)
    except Exception as e:  # pydantic.ValidationError, KeyError, TypeError, anything unexpected
        rescued = _rescued(heard[0], request, context, jurisdiction) if heard else None
        if rescued is None:
            if isinstance(e, ReportError):
                raise
            raise ReportError(type(e).__name__) from e
        with contextlib.suppress(Exception):
            log.warning("an emergency was sent although its report failed: %s", type(e).__name__)
        return rescued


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
        raise ReportError(type(e).__name__) from e


def _texts(payload: dict[str, Any]) -> list[Any]:
    """What the text blocks of an end_turn answer hold, in order. None of it when the answer stopped for any other
    reason."""
    if payload.get("stop_reason") != "end_turn":
        return []
    return [b.get("text") for b in payload.get("content") or [] if isinstance(b, dict) and b.get("type") == "text"]


def answer_text(payload: dict[str, Any]) -> str | None:
    """The text a report is read from, given a reply's JSON: the last text block of an end_turn answer. None when the
    answer stopped for any other reason or that block has no text. An evaluation that reads a reply itself should read
    it here, so it judges the text the resident gets."""
    texts = _texts(payload)
    return texts[-1] if texts and isinstance(texts[-1], str) else None


def _pairs(text: str) -> tuple[tuple[str, Any], ...]:
    """The top-level fields of the JSON object that text is, as (name, value) pairs in the order Claude wrote them, so a
    name that is there twice is in it twice. Empty unless text parses as a whole and is an object: a word before or after
    it, or an object that breaks off, gives nothing, and only white space may stand around it. A bare line break inside a
    string is allowed. An object inside becomes pairs too, as the value of its field, so its names are never at the top."""
    with contextlib.suppress(ValueError, RecursionError):
        read = json.loads(text, strict=False, object_pairs_hook=tuple)
        if isinstance(read, tuple):
            return read
    return ()


def _two_flags(pairs: tuple[tuple[str, Any], ...]) -> bool:
    """Whether `emergency` is there more than once at the top level. Then nobody can tell which one Claude meant: a
    quotation mark that it left unescaped can let the words of a sign become a field."""
    return sum(name == "emergency" for name, _ in pairs) > 1


def _read_report(payload: dict[str, Any]) -> Report:
    """The Report in answer_text(payload), or a ReportUnreadable with a fixed reason. It is raised after the validation
    error is dropped, not from it, because that error repeats the text. An answer with two `emergency` flags is refused,
    whatever they say, although pydantic would take the last one."""
    text = answer_text(payload)
    if text is None:
        raise ReportUnreadable("no structured output (no text block)")
    if _two_flags(_pairs(text)):
        raise ReportTwoFlags("no structured output (two emergency flags)")
    with contextlib.suppress(ValueError):
        return Report.model_validate_json(text)
    raise ReportUnreadable("no structured output (the last text block is not a report)")


def _ask(client, messages: list[dict[str, Any]], timeout: float, meter: list | None = None, fallbacks: bool = True,
         heard: list | None = None):
    """(parsed Report, the reply's JSON). stop_reason is read before the output is validated: a
    refusal is a ReportRefused, and anything but end_turn is a ReportError. The model and its usage, None when
    the answer has none, are metered before either. heard, which only a report for the API has (write_report), gets the
    reply's JSON as soon as it is there, so it can still be rescued when something fails after that."""
    import anthropic

    try:
        raw = _call(client, messages, fallbacks)
    except anthropic.APITimeoutError as e:
        raise ReportApiError(f"claude timeout after {timeout}s") from e
    except anthropic.APIStatusError as e:
        raise ReportApiError(f"claude api error {e.status_code}") from e
    except anthropic.APIConnectionError as e:
        raise ReportApiError("claude connection error") from e

    payload = raw.http_response.json()
    if heard is not None:
        heard.append(payload)
    if meter is not None:
        usage = payload.get("usage")
        meter.append({"usage": usage if isinstance(usage, dict) else None, "model": payload.get("model")})
    if payload.get("stop_reason") == "refusal":
        raise ReportRefused(f"claude refused ({(payload.get('stop_details') or {}).get('category')})")
    stop = payload.get("stop_reason")
    if stop != "end_turn":
        kind = (ReportMaxTokens if stop == "max_tokens" else
                ReportSchemaNotEnforced if stop == "schema_enforcement_failed" else ReportStopReason)
        raise kind(f"no structured output (stop_reason={stop if stop in STOP_REASONS else 'unexpected'})")
    return _read_report(payload), payload


def _category(parsed) -> str:
    return parsed.category.value if isinstance(parsed.category, Enum) else str(parsed.category)


def _body(request: dict[str, Any], parsed, resp, agency: str) -> dict[str, Any]:
    category = _category(parsed)
    top1 = request["classification"]["top_k"][0]["label"]
    return {
        "category": category,
        "agrees_with_classifier": category == top1,
        "agency": agency,
        "title": parsed.title if parsed.emergency else short_title(parsed.title),
        "description": parsed.description,
        "title_en": parsed.title_en,
        "description_en": parsed.description_en,
        "next_steps": parsed.next_steps,
        "emergency": bool(parsed.emergency),
        "language": request.get("language", "en"),
        "claude_model": resp.get("model"),
    }


def _checked(out: dict[str, Any]) -> dict[str, Any]:
    """out, once it matches the contract and UTF-8 can encode it. The reply's JSON can hold a lone surrogate, in the
    model's name for one, and the API would answer 500 when it encoded that. The error is raised after the encoding error
    is dropped, not from it, because that one holds the text."""
    errors = validate_response(out)
    if errors:
        raise ReportError("report does not match contract: " + "; ".join(errors))
    with contextlib.suppress(UnicodeEncodeError):
        json.dumps(out, ensure_ascii=False).encode()
        return out
    raise ReportError("the report has text that UTF-8 cannot encode")


def _draft_v2(request: dict[str, Any], context: dict[str, Any] | None, jurisdiction: dict[str, Any], client,
              timeout: float, meter: list | None = None, fallbacks: bool = True, heard: list | None = None) -> dict[str, Any]:
    messages = build_messages_v2(request, context, jurisdiction)
    with _owned(client, timeout) as owned:
        parsed, resp = _ask(owned, messages, timeout, meter, fallbacks, heard)
    fields = v2_fields(jurisdiction, _category(parsed))
    out = _body(request, parsed, resp, (fields["request_type"] or {}).get("department") or "")
    out.update(fields)
    return _checked(out)


def _write_report(request: dict[str, Any], context: dict[str, Any] | None, client, timeout: float,
                  jurisdiction: dict[str, Any] | None = None, meter: list | None = None,
                  fallbacks: bool = True, heard: list | None = None) -> dict[str, Any]:
    _validate_request(request)
    j = resolve_jurisdiction(jurisdiction, context)
    if j is not None and j["id"] != SF_ID:
        if v2_pack(j["id"]) is None or j["id"] not in v2_enabled():
            raise ReportUnavailable("the report writer is not yet available for this city")
        require_jurisdiction(j)
        out = _draft_v2(request, context, j, client, timeout, meter, fallbacks, heard)
        if heard is not None and out["emergency"]:
            return _emergency(_for_the_card(out), request, context, j)[0]
        address = sanitized_address(request)
        found = [contact_tokens(str(out.get(k) or ""), j, address) for k in TEXT_FIELDS]
        urls, phones = sum(len(f["urls"]) for f in found), sum(len(f["phones"]) for f in found)
        if urls or phones:
            raise ReportContactMismatch(f"the report text has {urls} URL-like and {phones} phone-like piece(s); "
                                        "v2 text carries none")
        problem = department_problem(out["next_steps"], j["id"], out["category"], out["emergency"])
        if problem:
            raise ReportDepartmentMismatch(problem)
        return out

    if j is not None:
        require_jurisdiction(j)
    with _owned(client, timeout) as owned:
        parsed, resp = _ask(owned, build_messages(request, context), timeout, meter, fallbacks, heard)
    category = _category(parsed)
    out = _body(request, parsed, resp, AGENCY.get(category, "") if category != NOT_311 else "")
    out = {**out, "title": parsed.title}
    out = filter_sf_report(out if heard is None else _for_the_card(out), request, context)
    if j is not None:
        out.update(v2_fields(j, category))
    return _checked(out)


def validate_response(body: dict[str, Any]) -> list[str]:
    """What in body doesn't match RESPONSE_SCHEMA, or an empty list."""
    from jsonschema import Draft202012Validator
    return [e.message for e in Draft202012Validator(RESPONSE_SCHEMA).iter_errors(body)]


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
