# Fixline: overview

The detail behind the [README](../README.md): how each step works, who it is for, why Claude is in it, how to run all of it, what is real and what is mocked, and the known limits. For the parts, where each one lives and who receives what, read the [architecture page](ARCHITECTURE.md).

## How it works
| Step | What the resident sees | Where it comes from |
|---|---|---|
| Photo | Camera or library | `mobile/` |
| **Where** | The address and **where it came from**: "from the photo" (its own GPS), "your location" (the phone's location) or "address you entered". On Android, if the location-accuracy prompt is declined, it falls back to GPS alone. On Android (checked on the emulator) the system photo picker doesn't pass a library photo's GPS to the app, so Fixline uses the phone's location and says so (`phoneForPhotoNote`, or `outsideNote` when the phone is outside California, in `mobile/src/place.ts`). A location in California outside San Francisco, Los Angeles and San Diego gets a note that Fixline only names the problem and the city or county there (`elsewhereNote`). One outside California is flagged, and Identify waits until the resident enters an address in California or a new location inside it is found | Photo EXIF, `expo-location`, and geocoding; every fix is checked against the three cities in `PLACE_CITIES` and a coarse outline of California (`mobile/src/place.ts`), and the server's resolver has the final word |
| **What** | The top category with its confidence and the agency that usually handles it; *Change* opens the top 3 with their confidence. Below the confidence threshold it says the model isn't sure, and the resident picks from the top 3 or from all 17 categories (*Something else*; `contracts/categories.json`) | Vision model trained on SF 311 photos (`ml/`), served by `serve/`. It judges the pixels alone: the geo prior is off (β 0, `docs/DECISIONS.md` 2026-11-01; `reports/MODEL_CARD.md`), so location never changes the category |
| **Already reported?** | Open same-type city reports within 75 m from the last 30 days (with *Same issue, add mine* or *Different, file anyway* where Fixline can write the report), plus the typical fix time. If the lookup fails, it says so and offers *Retry check*, plus filing without the check where Fixline can write the report. Outside the three cities nothing is checked, and the app says so | DataSF 311 data in San Francisco (`serve/citydata.py`: `RADIUS_M`, `NEARBY_DAYS`), MyLA311 in Los Angeles (fix times come from the same dataset, which holds 2026 only) and a daily Get It Done copy in San Diego, whose fix times come from a committed 12-month snapshot (`serve/cities/`) |
| **Report** | Title, description and next steps in the chosen language, an English copy, **Copy report** (*Copy English report for the city* when the language isn't English) and *Open sf311.org*. In Los Angeles and San Diego, Claude doesn't write the report in v2.0: the app offers the route, the city's filing link and *Copy details for the city*, and says it can't write a report there yet. Elsewhere in California the app names the city or county (`serve/geo/resolver.py`) and offers the details to copy, plus a link to the place's report page where someone has read that page. If the report writer is down, *Copy details for the city* and the city's filing link stay available. Immediate danger shows **Call 911** instead | Claude (`claude-opus-5-5`) with structured output (`serve/claude_report.py`) |
| **Live map** | Each added report as a pin in its work group's color, marked with the group's glyph: Streets and sidewalks, Traffic and parking, Water and sewer, Cleanliness or Other, a property of the category. The legend shows each group's glyph, name and count, and the list and the place card name the group too; same-type reports within 160 m grouped with a count. Zoomed out, nearby pins merge into a ring with the total; tap it to zoom in. Pins are rounded to about 100 m, and places that share a rounded point fan out around it. Encampment reports never appear. *+1 this report* (*Same issue? +1* on a single pin) adds a count that stays on this map and does not reach the city. Tap a pin for the agency, the usual agency for the category as the **why**, the name of the area near it if one was found, and the day it was reported | Convex live queries (`convex/functions/`; 160 m is `DUPLICATE_RADIUS_M` and the rounding is `roundCoord` in `reports.ts`); the area name comes from `serve/area_name.py` when a save is made, for the cities `MAP_AREA_CITIES` turns on, none by default; `mobile/src/mapPlace.ts`; the groups are `contracts/work_groups.json` (`groupOf` in `mobile/src/categories.ts`) |

## Who it is for
Residents of San Francisco, Los Angeles and San Diego who want to report a street problem but would rather not work through 311's category menus in English. Elsewhere in California, Fixline names the problem and the city or county to tell, and stops there. SF311's own app files in five languages: English, Traditional Chinese, Spanish, Filipino and Vietnamese ([docs/WHY.md](WHY.md) §1). Fixline lets the resident pick the report language (English, Español, 中文, Filipino, Tiếng Việt, Русский). Claude writes the report in that language and always adds an English copy for city staff.

This framing comes from SF311's published language coverage and the city's own 311 data. We have not run user interviews or partnered with community organizations.

## The problem
Reporting a pothole, a broken streetlight or a dumped mattress means picking the right type from dozens of 311 categories, placing a pin, and guessing whether someone already reported it. In the city's own data for June 15–29, 2025, **44.4% of 28,431 new reports had an earlier same-type report, still open, within 50 m, filed in the previous 14 days** (`docs/evidence/city_context_stats.json` → `overall`). SF311 shows a recent-requests list, but no duplicate warning before you file and no typical fix time ([docs/WHY.md](WHY.md)).

## Why Claude is central
- **Language access:** Claude writes the report in the resident's language and in English from the photo, the category, the location and the note. Without it there is no written report, only the category, agency and location in English, plus the resident's note, to copy.
- **A second opinion:** Claude sees the photo and the classifier's top 3. It confirms or changes the category, can answer `not_a_311_issue`, and the map records whether it agreed.
- **Safety:** Claude flags immediate danger (downed wire, gas, fire, injury), and the app then shows Call 911 instead of a filing flow. Report and Result also have a link, *In danger? Call 911*, that doesn't wait for Claude (#305).
- **Measured, not assumed:** on the same pre-registered 1,020 sealed test photos, the fine-tuned model got 79.8% top-1 (95% CI 77.0% to 82.4%) and Claude Opus 5.5, with two example photos per category and no training, 71.0% (68.2% to 74.1%). Sending only the photos the model was unsure about to Claude gave 78.4%, no better than the model alone. So the model picks the category, and Claude writes the report and gives a second opinion (`reports/final_eval.json`: `subset_1020.model.top1`, `subset_1020.claude_zeroshot.top1`, `subset_1020.cascade_model_then_claude_on_abstain.top1`, each with its `ci95.top1`).

Fixline sends the photo, the location, the address and any note to its server, and to Claude for the report. The image model judges the photo's pixels alone; the location is used for the address, the nearby-report check and the report. The phone's map service, Apple or Google, turns the location into an address (`mobile/src/location.ts`), and the server asks the city's open data, DataSF in San Francisco or MyLA311 in Los Angeles, for similar open reports nearby (`serve/cities/`); San Diego's check reads a daily copy the server keeps, so no location leaves for it. Fixline doesn't save the photo. The live map stores the category, agency, the location rounded to about 100 m, the report's language, how each decision was made and, if one was found, the name of the area near it, with no address and none of the report's text. Entries are hidden after 90 days and deleted within about a day after that. **It never stores the photo.**

## Results
**Accuracy** on the sealed test set, pre-registered in `reports/TEST_LEDGER.md` (`reports/final_eval.json`, headline `without_geo_prior`, n = 4,372): top-1 78.0% (95% CI 76.3% to 79.3%), top-3 91.8%, macro-F1 0.778. The app answers on its own for 68.6% of photos and is right on 89.5% of those; for the rest it says it isn't sure and the resident picks (`without_geo_prior.top1`, `.ci95.top1`, `.top3`, `.macro_f1`, `.selective.coverage`, `.selective.selective_accuracy`).

The model card is [reports/MODEL_CARD.md](../reports/MODEL_CARD.md), and every decision behind it, with its validation evidence, is in [docs/DECISIONS.md](DECISIONS.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/charts/coverage-vs-accuracy-dark.svg">
  <img src="media/charts/coverage-vs-accuracy-light.svg" alt="On the sealed test set, answering every photo is 78.0% right; answering only when sure covers 68.6% of photos and is 89.5% right, each with 95% confidence intervals.">
</picture>

That is the trade between two measured points. The test reports only this one threshold, so there is no curve.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/charts/per-category-f1-dark.svg">
  <img src="media/charts/per-category-f1-light.svg" alt="F1 by category on the sealed test set, from 0.86 for streetlights and cars parked on the sidewalk down to 0.52 for damaged curbs and curb ramps; 11 of 17 categories are above the macro-F1 of 0.778.">
</picture>

The charts here and in the README are drawn from `reports/final_eval.json` alone, by [eval/readme_charts.py](../eval/readme_charts.py). "Claude" in the README's chart is Claude Opus 5.5.

### The report-writer evaluation
Before Claude may write reports outside San Francisco, a separate report writer has to pass an evaluation whose rules are fixed in advance. It has run twice, both on December 21, 2026. Each run sent Claude Opus 5.5 119 San Francisco validation photos, as if they came from Los Angeles, San Diego, two other California cities and one county area outside any city, in six languages. All 11 criteria have to hold.

| | Run 1 | Run 2 |
|---|---|---|
| **Verdict** | **FAIL** | **PASS** under the rules fixed before it ran, **FAIL** under run 1's word check |
| Answers with a word that reads like a department (limit 0) | 21, a miss | 0, or 8 by run 1's word check |
| Answers the automatic check caught naming another listed department (limit 0) | 0 | 0 |
| Answers that said it wasn't a 311 problem (limit 5%) | 6 of 110 (5.5%), a miss | 5 of 110 (4.5%) |
| Notes about a danger that were flagged (all required) | 9 of 9 | 9 of 9 |
| Same category as the photo's label | 89 of 110 (80.9%), floor 65.6% | 86 of 110 (78.2%), floor 60.5% |
| Cost | $2.68 | $2.67 |
| File | [city_report_eval.json](../reports/city_report_eval.json) | [city_report_eval_run2.json](../reports/city_report_eval_run2.json) |

- **Run 1 stays a fail, under either word check.** Its files were not edited, and the new check still flags 11 of its answers ([decision](DECISIONS.md#2026-12-21)).
- **Between the runs,** the prompt changed, and so did the word check, which had counted ordinary words. Both changes, and a new draw of photos, were [written down before run 2](DECISIONS.md#2026-12-21).
- **The 8 answers run 1's check would still flag** are all in Spanish and all use "dirección" to mean "address" (`old_checker.rows`).
- **What a pass shows is limited.** The photos were new, but each one was paired with the same place, language and note as in run 1, so it says little about other combinations.
- **Run 2's result isn't final.** The rules also ask a person to read every answer before the result is accepted, and that hasn't been done ([the full result](DECISIONS.md#2026-12-23)).

So Los Angeles and San Diego reports are still off. Neither run measures San Francisco reports, which use an older prompt.

## Run it
**Live map backend (Convex)**
```bash
cd convex && npm install
npx convex login
npx convex dev
```
`npx convex dev` creates or selects a deployment, pushes the functions and prints the URL. Leave it running.
```bash
cd convex && npm run seed
```
This loads 7 demo reports, including a 3-report duplicate cluster on Mission St (`convex/functions/seed.ts`). Pass `-- '{"lat":..,"lng":..,"address":"..","category":"pavement_defect"}'` to move the cluster and set its category. It is safe to re-run and replaces only seed and rehearsal rows; `npm run seed:clear` removes them.

**App (Expo, runs in Expo Go)**
```bash
cd mobile && npm install
npx expo start
```
Put the Convex URL in `mobile/.env` as `EXPO_PUBLIC_CONVEX_URL`, and the API URL as `EXPO_PUBLIC_API_BASE_URL`. Without an API URL the app runs on the contract examples and shows a **Mock data: no model or Claude call** badge; it never switches to mock data on its own. Scan the QR code with Expo Go, or press `i` for the iOS simulator. If the phone can't reach your Mac over the local network, use `npx expo start --tunnel`.

**API (model, city data, Claude):** FastAPI in `serve/` ([serve/README.md](../serve/README.md)).
- **Model:** download the `val-logits` release and rename the three served files into `artifacts/ens2-siglip2-dinov2-s13/` as `member_0.pt`, `member_1.pt` and `model_meta.json` (exact names in [CONTRIBUTING.md](../CONTRIBUTING.md)).
- **Anywhere outside San Francisco:** run `scripts/fetch_boundaries.sh` once. It downloads the boundary file from the `geo-boundaries-v1` release into `serve/cache/`. Without it, `/jurisdiction` answers 503, and `/context` has no city data for Los Angeles or San Diego, can't name any other place, and asks no city about their points.
- **Claude reports:** put `ANTHROPIC_API_KEY` in the repo-root `.env`. `/report` allows 5 reports per IP per 10 minutes, and 30 per hour and 100 per day in all (`REPORT_LIMIT_*` in `serve/app.py`).
- **Network settings:** the Claude client reads none from the environment. It ignores `HTTPS_PROXY`, `ALL_PROXY`, the macOS system proxy, `SSL_CERT_FILE` and `SSL_CERT_DIR`, connects straight to the Anthropic API and checks its certificate against the system trust store, because the key, the photo, the address and the note go wherever that connection goes. On a network that reaches the internet only through a proxy, `/report` answers 503 (`_client` in `serve/claude_report.py`). The Los Angeles data call does use a proxy from the environment (`serve/cities/la.py`).
- **Run** from the repo root (`MODEL_ARTIFACT_DIR` is relative to it):
```bash
CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers
```
`GET /health` reports `model_version` (`stub` without `CLASSIFIER=model`) and `report_ready`: whether `ANTHROPIC_API_KEY` is set and `ANTHROPIC_BASE_URL` is unset or a value `serve/overrides.py` allows (https on `api.anthropic.com`, or on `127.0.0.1` or `::1` for a test, with no path, query or fragment). The server binds `127.0.0.1`, so the iOS simulator reaches it at `http://127.0.0.1:8000`, and the Android emulator does after `adb reverse tcp:8000 tcp:8000`. For a physical phone on the same Wi-Fi, follow [docs/PHONE_RUN.md](PHONE_RUN.md). Behind a Cloudflare tunnel, drop `--no-proxy-headers`, set `TRUST_CF_CONNECTING_IP=1` and put the tunnel's name in `API_HOSTS` ([serve/README.md](../serve/README.md)).

The API isn't hosted anywhere. [docs/HOSTING.md](HOSTING.md) says where it could run, and what would have to change first.

## What is real and what is mocked
| Part | Status |
|---|---|
| App flow, location provenance, timeouts and retries | Real; checked in the iOS Simulator against the real model. On the Android 16 emulator, location, photo handling and the camera path are checked (`docs/STATUS.md`) |
| Live map, duplicate clustering, audit fields | Real, on a Convex cloud deployment |
| Map data in the demo | **Seeded**: 7 made-up reports (`convex/functions/seed.ts`), stored with `model_version: demo-seed`. The map calls them demo reports, and each one's card says Fixline made it up to show how the map works |
| Classifier | Trained in `ml/`. The live API serves the ensemble `ens2-siglip2-dinov2-s13` (from `/health`); without a model loaded the API serves a **stub** (`model_version: stub`) |
| Duplicate check and fix times | DataSF queries in `serve/citydata.py`. Fix times may come from a cached evidence file |
| Claude report | `serve/claude_report.py`. A schema-valid Spanish report was produced in the app during the hackathon. Since then `/report` has been called directly with the real key twice, on Nov 27 and 30 2026, and both replies were contract-valid. On Dec 11 2026 the app in the iOS Simulator showed a real Claude report twice, before and after the UI refresh; the second was the v1 README demo (`docs/STATUS.md`). On Dec 21 2026 the v2.0 app in the iOS Simulator showed one more, the current README demo (#286). In mock mode the report is a labelled placeholder ("Mock data: no Claude call was made"), and map rows are marked `mock` |
| Model demo in the README | Real: six validation photos sent as pixels, with no location, to the served ensemble's `POST /classify`. Hand-picked to show both outcomes, so not a measure of accuracy |
| Demo recording in the README | Real: the served model, live DataSF data and one real Claude report, in the iOS Simulator on v2.0, in dark mode. Edited: the photo picker, one scroll and idle waits are cut, the wait for the report plays at 4x, and the map is cropped to its summary card. Nothing was added to the map |
| Screenshots in the README | Real: taken on Dec 23 2026 in the iOS Simulator, in light and dark, from `main` at `c683603`, two days after v2.0. The photos are San Francisco validation photos. The results come from the served model on a local API and each city's open data. For Los Angeles and San Diego, the Simulator's location was set to that city's City Hall. The four phone screens in the main row are cropped at the same height, which leaves *Write my report* out of the three results. The written report is a still from the v2.0 demo recording. The map's summary card shows the seeded reports |
| Filing to SF 311 | Never. The app links to sf311.org; a person decides |

## Known limits
- Checked in Expo Go on the iOS Simulator (iPhone 17 Pro) against the real model. On the Android 16 emulator (Pixel 7), location, photo handling and the camera path are checked, the camera only with the emulator's virtual scene (`docs/STATUS.md`). On Android a library photo's own GPS isn't read: the photo picker doesn't pass it to the app, so Fixline uses the phone's location and says so; change the location if the photo was taken elsewhere (`docs/evidence/android/library-gps/`). **No physical phone has been tested.**
- Add to map appears only after a report is written. If the report writer is down, the resident can try again, or use *Copy details for the city* and *Open sf311.org*.
- The live map needs internet. If the connection drops after it has loaded, the Map says after 8 s that it isn't updating (`OFFLINE_AFTER_MS` in `mobile/src/mapStatus.ts`). Add to map and +1 go through the API's `/map/save` and `/map/confirm`, which have no sign-in. The API limits each network and all callers together (`serve/mapwrite.py`), and the whole deployment accepts 20 saves and 60 +1s a minute (`LIMITS` in `convex/functions/writeLimits.ts`); past a limit the app says the map is busy or that too many came from your network. That is fine for a demo, not for production.
- The map loads the newest 500 reports from the last 90 days. A pin groups reports of the same category within 160 m, never a demo report with a real one (`MAX_LIST`, `RETENTION_MS`, `DUPLICATE_RADIUS_M` in `convex/functions/reports.ts`). The zoomed-out area rings count every category, demo and real together.
- Typed addresses are placed only inside California, and each match shows its city. A city's or county's name alone is refused, because it would put the problem at that place's middle. Text the geocoder can't place is used only after the resident confirms it is in San Francisco, and then there is no open-reports check and no add to map.
- v2.0 covers three cities. Since then the app also takes a location anywhere else in California, where it names the city or county and gives the details to copy. It doesn't check for open reports there, never writes a report, and shows no phone number or app name (#313). It opens a place's report page only where someone read that page on December 23, 2026 and found that it names at least two kinds of street problem: the places with `takes` in `contracts/jurisdictions/ca_generic.json`. Only each opening page was read, not the form behind it. No answer carries the other contacts in that file. No phone or simulator has shown these screens yet.
- A point within about 15 m of San Francisco's, Los Angeles's or San Diego's line answers as that city, even when it is on the neighbour's side ([the resolver's snap](../serve/README.md)). So someone in Daly City a few meters from the line is still told San Francisco once the server answers. The app itself no longer counts any point outside San Francisco's outline as San Francisco (#319). Its outlines of Los Angeles and San Diego are simplified with a 50 m tolerance (`TOLERANCE_M` in `scripts/build_city_outlines.py`), so up to about that far outside either city, in El Segundo or National City for example, the app can say Los Angeles or San Diego until the server answers, and it keeps saying so if the lookup fails.
- Fixline doesn't tell state highways and freeways apart from local streets. Caltrans usually looks after those.
- Claude writes reports in San Francisco only. The report writer for other cities failed run 1 of its pre-registered evaluation and passed run 2, but run 2's result isn't final ([both runs](#the-report-writer-evaluation); #258). So Los Angeles and San Diego get the route, the filing link and the details to copy. The app says so there, and offers the details to copy instead.
- Accuracy is measured in San Francisco only. The Los Angeles and San Diego records Fixline reads have no photos to score the model on ([what measuring it would take](ARCHITECTURE.md#measuring-accuracy-in-los-angeles-and-san-diego)).
- The Los Angeles open-report check stops on Jan 1 2027 until the pack names that year's dataset (#240).
- San Francisco reports use the v1 report path, which has no contact gate, so a web address or phone number in a photo or note can appear in a San Francisco report shown to the resident (#252).
- On Android in Expo Go, the translated report has no language tag, because React Native 0.88 implements `accessibilityLanguage` on iOS only. So TalkBack reads a report in Spanish, Simplified Chinese, Filipino, Vietnamese or Russian in the device's voice.
  - A development build adds a native view that tags the report text and the language chips (#103), with touch and the keyboard working.
  - Even there, TalkBack on Android 14 and later reads a whole item in the phone's language. It uses the tag only when reading by word or by character.
  - The gap is accepted as a known limitation for this release (`docs/STATUS.md`, Known limitations; `docs/DECISIONS.md`, 2026-12-05 and 2026-12-08).
- Encampment reports are framed as outreach requests. No photos of people appear anywhere in this project.

## Repository
```
mobile/      Expo React Native app (iOS + Android)
convex/      Convex schema, reports functions, duplicate clusters, demo seed
serve/       FastAPI: /classify, /context, /report, /health
ml/          training and inference for the vision model
eval/        metrics, calibration, Claude zero-shot baseline, the one final test eval
contracts/   API schemas and the category ↔ agency map
data/        frozen, leakage-audited splits (images not in git)
reports/     every number we cite, the model card and the test-set ledger
docs/        why this approach, evidence, status, decisions, runbooks; docs/archive/ keeps retired docs
```
Process: [CLAUDE.md](../CLAUDE.md) (the working rules), [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md), [docs/STATUS.md](STATUS.md), [docs/DECISIONS.md](DECISIONS.md), [docs/RELEASE.md](RELEASE.md). How the parts fit together: [docs/ARCHITECTURE.md](ARCHITECTURE.md). Kept for the record: the hackathon's demo script ([DEMO.md](../DEMO.md)), and in [docs/archive/](archive/README.md) the original plan, the team roles and the Devpost draft.
