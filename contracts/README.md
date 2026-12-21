# contracts/: the interfaces between A, B and C (frozen at G1, 20:00 PT)

Everyone builds against these from the start. A's stub API and C's in-app `MockAPI` (bundled `examples/`) return exactly these shapes, and B develops on synthetic logits. Nobody waits on anybody.

| File | Between | Meaning |
|---|---|---|
| `categories.json` | everyone | 17 classes. **`index` = model output index.** Includes display name, primary agency, the SoQL filter that defines the class, and the real-world volume/prior. |
| `classify.response.schema.json` | A (API) → C | `POST /classify` (multipart `image` + optional `lat`, `lng`) response: top-3 calibrated probabilities (geo-prior applied when location is sent), `abstain`, `used_location` |
| `context.response.schema.json` | B (`serve/citydata.py`) → C | `GET /context?label&lat&lng`: **already reported?** (same-category open reports within 75 m, last 30 days) + **expected fix time** from the city's own history |
| `report.request.schema.json` | C → A (API) → B's report writer | `POST /report` body: image (base64), the classification, language, location, note |
| `report.response.schema.json` | B's report writer → A (API) → C | Claude's structured report: category check, text in the user's language + English, agency, next steps, `emergency` |
| `model_meta.schema.json` | A → B | Artifact metadata: class order, and per-member backbone and preprocessing (a mixed ensemble has different input sizes and normalization). Temperature and abstain threshold are filled in by B on val. |
| `predictor.md` | A → B | `val_logits.npz` format and the `ml/infer.py` `Predictor` interface: how B evaluates A's models without sharing a session |
| `health.response.schema.json` | A (API) → C | `GET /health`: `status`, `model_version`, `num_classes`, and optionally `report_ready`, `jurisdictions` (the ids of the packs that can answer) and `boundaries_version` |
| `jurisdiction.response.schema.json` | A (API) → C | `GET /jurisdiction?lat&lng`: 200 `{id, kind, name, county, near_boundary, boundaries_version}` from the offline boundary file; 400 `{error: "bad_request", detail}` for a point off the map or a missing or non-numeric lat or lng; 503 `{error: "jurisdiction_unavailable", detail}` when the file is not loaded. Contract amendment 1 of 2 after the P2 freeze |
| `work_groups.json` | everyone | The 5 kind-of-work groups and the group of each of the 17 labels |
| `jurisdiction.schema.json` | everyone | The shape of a jurisdiction pack |
| `jurisdictions/*.json` | everyone | The packs: `sf`, `la`, `sd`, `ca_generic`, `caltrans` |
| `examples/*.json` | everyone | Valid examples. CI validates them against the schemas. |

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
| `la.json` | `adapter_city` | Los Angeles (MyLA311). 10 labels have the live check and fix time, 3 have a filing link only, 4 are not handled. |
| `sd.json` | `adapter_city` | San Diego (Get It Done). 13 labels have the live check and fix time, 4 are not handled. |
| `ca_generic.json` | `generic` | The rest of California: `places` lists cities and counties. A place whose `web` is null is shown by name only. |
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

## Response fields added for V2

`context.response.schema.json` and `report.response.schema.json` gain four optional properties, the same in both. No request schema changed and every v1 response is still valid.
- `jurisdiction`: `{id, kind, name, county, near_boundary}`. `kind` is `adapter_city`, `ca_city`, `ca_unincorporated` or `outside_ca`.
- `request_type`: `{name, department, authority_group, live_check}`, or null when the jurisdiction has no type for the label. `authority_group` is the label's group in `work_groups.json`.
- `filing`: `{name, url, phone, app, verified_on}`, plus `phone_label` when there is a phone from a city pack. `url` is null where no link was confirmed. For an `adapter_city`, `phone` is the first pack line whose `reports_for` covers the label (for a not-handled label, the redirect's line, only if `reports_for` covers the label too), and `phone_label` is that line's `label`, which the app shows next to the number. With no such line, `phone` is null and `phone_label` is absent. A `ca_generic` place's phone has no label, so the app offers no call for it.
- `pack_version`: the `pack_version` of the pack that answered.

**Rules**
- Labels are always the `label` strings from `categories.json` (snake_case). Display text comes from `display_name`.
- `prob` values are calibrated (temperature-scaled) and sorted descending. `abstain` = `top_k[0].prob < abstain_threshold`.
- `/report` must never call any SF 311 write endpoint.
- **Changing anything here:** a `shared` PR, a 👍 from all three, examples updated, and CI green.
