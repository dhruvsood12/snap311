# contracts/: what the app and the API agree on

The shapes of every message between the app and the API, the 17 categories, and one file per city. The API's answers are checked against these schemas in `serve/tests/test_contracts.py`, and CI checks every example against its schema. With no API address set, the app answers from `examples/` and the city files instead (`mobile/src/api/mock.ts`).

| File | Used by | Meaning |
|---|---|---|
| `categories.json` | the model, the API, the app and the map | 17 classes. **`index` = model output index.** Includes display name, primary agency, the SoQL filter that defines the class, and the real-world volume/prior. |
| `classify.response.schema.json` | API to app | `POST /classify` (multipart `image` + optional `lat`, `lng`) response: top-3 calibrated probabilities, `abstain`, `used_location`. The served model doesn't use the location, so `used_location` is false. Errors are FastAPI's `{detail}`, with no schema: 400 for a file that isn't a JPEG, PNG or WebP image or whose long side is more than 20 times its short side, 413 for more than 10 MB or more than 25 megapixels. A `lat` or `lng` that isn't a number, isn't finite or is off the map is a 400 `{error: "bad_request", detail}`, also when only one of them is sent; a valid one without the other is ignored. |
| `context.response.schema.json` | API to app | `GET /context?label&lat&lng`: **already reported?** (same-category open reports within 75 m, last 30 days) + **expected fix time** from the city's own history |
| `report.request.schema.json` | app to API | `POST /report` body: image (base64), the classification, language, location, note |
| `report.response.schema.json` | API to app | Claude's structured report: category check, text in the user's language + English, agency, next steps, `emergency` |
| `model_meta.schema.json` | training to API | Artifact metadata: class order, and per-member backbone and preprocessing (a mixed ensemble has different input sizes and normalization). `eval/calibrate.py` fills in the temperature and abstain threshold, on val. |
| `predictor.md` | training to evaluation | `val_logits.npz` format and the `ml/infer.py` `Predictor` interface |
| `health.response.schema.json` | the API, for whoever runs it | `GET /health`: `status`, `model_version`, `num_classes`, and optionally `report_ready`, `jurisdictions` (the ids of the packs that can answer) and `boundaries_version` |
| `jurisdiction.response.schema.json` | API to app | `GET /jurisdiction?lat&lng`: 200 `{id, kind, name, county, near_boundary, boundaries_version}` from the offline boundary file; 400 `{error: "bad_request", detail}` for a point off the map or a missing or non-numeric lat or lng; 503 `{error: "jurisdiction_unavailable", detail}` when the file is not loaded. No screen in the app calls it yet. |
| `work_groups.json` | the API, the app and the map | The 5 kind-of-work groups and the group of each of the 17 labels |
| `jurisdiction.schema.json` | the packs | The shape of a jurisdiction pack |
| `jurisdictions/*.json` | the API, and the app's mock mode | The packs: `sf`, `la`, `sd`, `ca_generic`, `caltrans` |
| `pack_versions.json` | tests | Each pack's `pack_version` and the hash of its content (see the rules for packs below) |
| `examples/*.json` | tests, CI and the app's mock mode | Valid examples. CI validates them against the schemas. |

`GET /health` → `{"status": "ok", "model_version": "<str>", "num_classes": 17}`, plus the optional fields in `health.response.schema.json`.

## Work groups (V2)

`work_groups.json` puts every label in one of five kind-of-work groups. The group belongs to the category, not to the city, so a pothole is `streets` everywhere. It replaces the per-city `authority_group` guesses in the P1 drafts under `docs/evidence/v2/drafts/`; the V2 head agent set it from the kind of work, and the city packs never override it.

| Group | Labels |
|---|---|
| `streets` | `pavement_defect`, `sidewalk_defect`, `curb_ramp_defect`, `sewer_vent_cover` |
| `traffic` | `traffic_sign`, `abandoned_vehicle`, `blocking_driveway`, `parked_on_sidewalk`, `blocked_sidewalk` |
| `water_sewer` | `sewer_flooding` |
| `cleanliness` | `garbage_debris`, `graffiti`, `illegal_posting`, `litter_receptacle` |
| `other` | `tree_issue`, `streetlight`, `encampment` |

## Jurisdiction packs (V2)

A pack is static JSON that says how one jurisdiction takes street-problem reports. Every value was read from an official page or measured from the jurisdiction's open data; the evidence is in `docs/evidence/v2/`. No pack holds a link that was not confirmed.

| Pack | `kind` | What it holds |
|---|---|---|
| `sf.json` | `adapter_city` | San Francisco. **Generated** by `scripts/build_sf_pack.py` from `categories.json` (`primary_agency`, `sf311_filter`), which stays the single source for SF departments. Never edit it by hand; run the script. |
| `la.json` | `adapter_city` | Los Angeles (MyLA311). 10 labels have the live check and fix time, 3 have the request type and link but no check, and 4 have no matching MyLA311 type (`not_handled`). |
| `sd.json` | `adapter_city` | San Diego (Get It Done). 13 labels have the live check and fix time, and 4 have no matching Get It Done type (`not_handled`). |
| `ca_generic.json` | `generic` | The rest of California: `places` lists cities and counties. A place whose `web` is null is shown by name only. `takes` says which of four kinds of problem its page named when someone read it, on `verified_on`; the app opens no link without it. A phone needs `phone_line`, what a city page that someone read says the line is for; three cities have one, and the app shows none of them. |
| `caltrans.json` | `state` | Caltrans Customer Service Requests for state highways, with the CHP contact under `related`. |

`caltrans` is never the answering jurisdiction in a response: a point on a state highway still resolves to its city or county, and Caltrans appears only as a filing overlay. A point outside California answers with `jurisdiction.id` `outside_ca` and kind `outside_ca`.

What a pack contains:
- `schema_version`, `pack_version` (bump it with every content change), `id` (the file name), `name`, `kind`.
- `channels`: `web`, `app_ios`, `app_android` (each `{name, url}` or null), `phone` (a list, the general line first, empty when none was confirmed), `hours`, `languages`. A phone line may carry `reports_for`: `"all"`, or a list of labels, for a line the official page gives for reporting those problems. A line without it (an urgent dispatch, police or relay line) is listed for the record and never offered as the filing phone, not even through a `not_handled` redirect.
- `emergency`: the number to call and any note from the source.
- `live_check`: the open dataset or daily file behind "already reported?" and fix time, with its field names and open statuses. null when there is none.
- `types`: per label, the jurisdiction's own `request_type` names, `department`, how the type is matched in the source, whether the `live_check` and `fix_time` are offered, and a `caveat`.
- `not_handled`: per label the jurisdiction's 311 has no type for, the `reason` shown to the resident, the evidence `detail`, and a `redirect` to the general channel.
- `last_verified` and `sources`.

Rules for packs:
- An `adapter_city` pack places each of the 17 labels in exactly one of `types` and `not_handled`.
- Every URL is https and its host is on the per-pack allowlist in `serve/tests/test_jurisdictions.py`. Adding a link means adding its host there in the same PR.
- Fix-time numbers are never stored in a pack. They are measured from the source when asked.

`pack_versions.json` records each pack's `pack_version` with the SHA-256 of its content, and `serve/tests/test_jurisdictions.py` fails when a pack no longer matches its entry. The hash is taken over the parsed JSON with keys sorted and no extra whitespace, so layout and key order don't change it. To change or add a pack:
1. Edit it and bump its `pack_version`. For `sf.json`, change `PACK_VERSION` in `scripts/build_sf_pack.py` and run the script. A new pack starts with its own `pack_version`; add its id to `PACK_IDS` in `serve/tests/test_jurisdictions.py`.
2. Update `pack_version` in the examples that quote the pack: `examples/context.response.la.json` and `examples/report.response.la.json` for `la`, `examples/context.response.ca_generic.json` for `ca_generic`.
3. Run `pytest serve/tests/test_jurisdictions.py`. The failure prints the entry to record. The other tests in that file say what else a new pack needs.
4. Paste that entry into `pack_versions.json`, over the pack's old line, or as a new line (with a comma after the line before it).

The test can't catch a new hash recorded under the old version, so a reviewer checks that both changed together.

## Response fields added for V2

`context.response.schema.json` and `report.response.schema.json` gain four optional properties, the same in both, and `/context` gains a fifth, `report_writer_on`. No request schema changed and every v1 response is still valid.
- `jurisdiction`: `{id, kind, name, county, near_boundary}`. `kind` is `adapter_city`, `ca_city`, `ca_unincorporated` or `outside_ca`.
- `request_type`: `{name, department, authority_group, live_check}`, or null when the jurisdiction has no type for the label. `authority_group` is the label's group in `work_groups.json`.
- `filing`: `{name, url, phone, app, verified_on}`, plus `phone_label` when there is a phone from a city pack, and `takes` when there is a link outside the city packs whose page someone read. `url` is null where no link was confirmed. For an `adapter_city`, `phone` is the first pack line whose `reports_for` covers the label (for a not-handled label, the redirect's line, only if `reports_for` covers the label too), and `phone_label` is that line's `label`, which the app shows next to the number. With no such line, `phone` is null and `phone_label` is absent. A `ca_generic` place gets its name, and `url` with `takes` only when someone read its page. Its `phone` and `app` are null, and so is a `url` nobody read, whatever the pack lists (#313).
- `pack_version`: the `pack_version` of the pack that answered.
- `report_writer_on` (`/context` only): whether the report writer is turned on for the point's city. It is always true in San Francisco and says nothing about the API key. A missing value is no answer, never a no.

**Rules**
- Labels are always the `label` strings from `categories.json` (snake_case). Display text comes from `display_name`.
- `prob` values are calibrated (temperature-scaled) and sorted descending. `abstain` = `top_k[0].prob < abstain_threshold`.
- No code may call a city's 311 write endpoint, `/report` included.
- **Changing anything here:** the same PR updates `examples/`, `mobile/src/api/types.ts` and `serve/tests/`, and CI has to pass ([CONTRIBUTING.md](../CONTRIBUTING.md#rules-that-will-trip-you-up)).
