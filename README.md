# Fixline SF

**Photograph a street problem in San Francisco. Fixline finds where it is, names the problem and the city agency that usually handles it, checks whether it is already reported nearby and how long it typically takes to fix, and writes the report in your language with an English copy for the city. You file it. Fixline never files for you.**

Snap311 is the project and repository name; the app is called Fixline. The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code.

<p>
  <img src="docs/media/02-report.png" width="200" alt="The Report tab with a photo chosen, the location read as 400 Van Ness Ave from the phone, the report language set to English, and the Identify button ready.">
  <img src="docs/media/03-result.png" width="200" alt="A real result: the image model names Pothole or street pavement damage at 0.96 confidence and routes it to SF Public Works, live city data finds no open reports of this kind within 75 m and a typical fix time of about 4 days, and the five signals behind the route are listed above Write my report.">
  <img src="docs/media/04-map.png" width="200" alt="The live map of San Francisco with lettered pins colored by agency (D Public Works, M SFMTA, P SFPUC) and a legend counting 7 reports at 5 places.">
  <img src="docs/media/05-card.png" width="200" alt="A place card for a blocked sidewalk at City Hall, routed to SFMTA, with the issue, unit, reason, location and the +1 and Report it too actions.">
</p>

*iPhone 17 Pro Simulator. The Report screen ran on the app's mock API with a placeholder photo. The Result screen is real: a pothole photo from the validation split (DataSF 311 media), classified by the served model, with the nearby reports and fix time from live DataSF data for the Simulator's location; the API had no Claude key, so no report was written. The map and the place card read the live demo map, whose reports are seeded.*

## Highlights
- **A trained model, measured honestly.** A fine-tuned SigLIP 2 + DINOv2 ensemble names one of 17 categories ([contracts/categories.json](contracts/categories.json)). On the sealed test set (n = 4,372) it gets 78.0% top-1 (95% CI 76.3% to 79.3%) and 91.8% top-3 (`reports/final_eval.json`, `without_geo_prior`).
- **It knows when it isn't sure.** It answers on its own for 68.6% of photos and is right on 89.5% of those; for the rest it says it isn't sure and the resident picks (`without_geo_prior.selective`).
- **A sealed, pre-registered test.** Every model, threshold and calibration choice was frozen on the validation split first. The model was then scored on the sealed test set once; that run and the Claude zero-shot runs were each logged in [reports/TEST_LEDGER.md](reports/TEST_LEDGER.md) before they ran.
- **Claude where it adds the most.** On the same 1,020 test photos the model beat Claude zero-shot on picking the category, so the model picks and Claude writes the report, gives a second opinion and flags danger (below).
- **City data.** The duplicate check queries DataSF's 311 data live; typical fix times come from the same data, computed over the last 12 months and cached for a day (`serve/citydata.py`).
- **Accessibility.** The app was reviewed against WCAG 2.1 AA. The last full review found no AA blocker in the source at `9083088` ([docs/evidence/a11y/review-final-9083088/report.md](docs/evidence/a11y/review-final-9083088/report.md)), though in Expo Go Android has no language tag on a translated report (Known limits). Screen reader focus and announcements were checked with TalkBack on the Android emulator; VoiceOver hasn't been checked on a device yet ([docs/STATUS.md](docs/STATUS.md)).
- **Security-reviewed backend.** An automated security review of all of `serve/` and `convex/` on Dec 3 found nothing at confidence 8 or more ([docs/evidence/security-review-2026-12-03.md](docs/evidence/security-review-2026-12-03.md)), and so did the security passes on later changes ([docs/STATUS.md](docs/STATUS.md)). Request bodies are capped at 11 MB even while they stream, and without a key `/report` answers 503 before it can spend anything ([serve/README.md](serve/README.md)).

## How it works
```mermaid
flowchart LR
  App["Fixline app<br/>(Expo React Native)"] -->|photo| Classify["/classify<br/>SigLIP 2 + DINOv2 ensemble"]
  App -->|category and location| Context["/context<br/>DataSF 311 data"]
  App -->|photo, category, language| Report["/report<br/>Claude"]
  App <-->|live query, add to map, +1| Convex["Convex live map"]
  App -.->|link only| SF311["sf311.org<br/>(the resident files)"]
  subgraph API["FastAPI (serve/)"]
    Classify
    Context
    Report
  end
```

| Step | What the resident sees | Where it comes from |
|---|---|---|
| Photo | Camera or library | `mobile/` |
| **Where** | The address and **where it came from**: "from the photo" (its own GPS), "your location" (the phone's location) or "address you entered". On Android, if the location-accuracy prompt is declined, it falls back to GPS alone. On Android (checked on the emulator) the system photo picker doesn't pass a library photo's GPS to the app, so Fixline uses the phone's location and says so (`phoneForPhotoNote`, or `outsideNote` when the phone is outside San Francisco, in `mobile/src/place.ts`). A photo or phone location outside San Francisco is flagged ("Outside San Francisco"), and Identify waits until the resident enters an address or a new location inside San Francisco is found | Photo EXIF, `expo-location`, and geocoding; every fix is checked against San Francisco (`inSanFrancisco` in `mobile/src/place.ts`) |
| **What** | The top category with its confidence and the agency that usually handles it; *Change* opens the top 3 with their confidence. Below the confidence threshold it says the model isn't sure, and the resident picks from the top 3 or from all 17 categories (*Something else*; `contracts/categories.json`) | Vision model trained on SF 311 photos (`ml/`), served by `serve/` |
| **Already reported?** | Open same-type city reports within 75 m from the last 30 days (*Same issue · add mine* or *Different · file anyway*), plus the typical fix time. If the lookup fails, it says so and offers *Retry check* or filing without the check | DataSF 311 data (`serve/citydata.py`: `RADIUS_M`, `NEARBY_DAYS`) |
| **Report** | Title, description and next steps in the chosen language, an English copy, **Copy report** (*Copy English report for the city* when the language isn't English) and *Open sf311.org*. If the report writer is down, *Copy details for the city* and *Open sf311.org* stay available. Immediate danger shows **Call 911** instead | Claude (`claude-opus-5-5`) with structured output (`serve/claude_report.py`) |
| **Live map** | Each added report as a pin colored by agency and marked with its letter (D, M, P or O, as in the legend); same-type reports within 75 m grouped with a count. Zoomed out, nearby pins merge into a ring with the total; tap it to zoom in. *+1 this report* (*Same issue? +1* on a single pin) adds a count that stays on this map and does not reach the city. Tap a pin for the agency and **why**: usual agency for the category, model pick or resident pick, whether Claude agreed, and where the location came from | Convex live queries (`convex/functions/`; 75 m is `DUPLICATE_RADIUS_M` in `reports.ts`) |

## Who it is for
San Francisco residents who want to report a street problem but would rather not work through 311's category menus in English. SF311's own app files in five languages: English, Traditional Chinese, Spanish, Filipino and Vietnamese ([docs/WHY.md](docs/WHY.md) §1). Fixline lets the resident pick the report language (English, Español, 中文, Filipino, Tiếng Việt, Русский). Claude writes the report in that language and always adds an English copy for city staff.

This framing comes from SF311's published language coverage and the city's own 311 data. We have not run user interviews or partnered with community organizations.

## The problem
Reporting a pothole, a broken streetlight or a dumped mattress means picking the right type from dozens of 311 categories, placing a pin, and guessing whether someone already reported it. In the city's own data for June 15–29, 2025, **44.4% of 28,431 new reports had an earlier same-type report, still open, within 50 m, filed in the previous 14 days** (`docs/evidence/city_context_stats.json` → `overall`). SF311 shows a recent-requests list, but no duplicate warning before you file and no typical fix time ([docs/WHY.md](docs/WHY.md)).

## Why Claude is central
- **Language access:** Claude writes the report in the resident's language and in English from the photo, the category, the location and the note. Without it there is no written report, only the category, agency and location in English, plus the resident's note, to copy.
- **A second opinion:** Claude sees the photo and the classifier's top 3. It confirms or changes the category, can answer `not_a_311_issue`, and the map records whether it agreed.
- **Safety:** Claude flags immediate danger (downed wire, gas, fire, injury), and the app then shows Call 911 instead of a filing flow.
- **Measured, not assumed:** on the same pre-registered 1,020 sealed test photos, the fine-tuned model got 79.8% top-1 (95% CI 77.0% to 82.4%) and Claude zero-shot 71.0% (68.2% to 74.1%). Sending only the photos the model was unsure about to Claude gave 78.4%, no better than the model alone. So the model picks the category, and Claude writes the report and gives a second opinion (`reports/final_eval.json`: `subset_1020.model.top1`, `subset_1020.claude_zeroshot.top1`, `subset_1020.cascade_model_then_claude_on_abstain.top1`, each with its `ci95.top1`).

To suggest the problem and write the report, Fixline sends the photo, the location and any note to its server and to Claude. The phone's map service, Apple or Google, turns the location into an address (`mobile/src/location.ts`), and the server asks DataSF, the city's open data, for similar open reports nearby (`serve/citydata.py`). Fixline doesn't save the photo. The live map stores the category, agency, location, the report's language, an English title and how each decision was made. **It never stores the photo.**

## Results
**Accuracy** on the sealed test set, pre-registered in `reports/TEST_LEDGER.md` (`reports/final_eval.json`, headline `without_geo_prior`, n = 4,372): top-1 78.0% (95% CI 76.3% to 79.3%), top-3 91.8%, macro-F1 0.778. The app answers on its own for 68.6% of photos and is right on 89.5% of those; for the rest it says it isn't sure and the resident picks (`without_geo_prior.top1`, `.ci95.top1`, `.top3`, `.macro_f1`, `.selective.coverage`, `.selective.selective_accuracy`).

The model card is [reports/MODEL_CARD.md](reports/MODEL_CARD.md), and every decision behind it, with its validation evidence, is in [docs/DECISIONS.md](docs/DECISIONS.md).

## More screens
<p>
  <img src="docs/media/01-welcome.png" width="200" alt="Fixline's first welcome card, &quot;Snap a street problem&quot;, explaining that the app suggests the problem and the city department and writes a report in your language.">
  <img src="docs/media/06-about.png" width="200" alt="The About screen: what Fixline does in five steps, and what it does not do, such as filing for you.">
  <img src="docs/media/07-large-text-card.png" width="200" alt="The same place card at the largest accessibility text size, with each label stacked above its value and no text truncated; the card scrolls.">
</p>

*The first-open welcome and About (mock API), and the place card at the largest accessibility text size.*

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
Put the Convex URL in `mobile/.env` as `EXPO_PUBLIC_CONVEX_URL`, and the API URL as `EXPO_PUBLIC_API_BASE_URL`. Without an API URL the app runs on the contract examples and shows a **Mock data · no model or Claude call** badge; it never switches to mock data on its own. Scan the QR code with Expo Go, or press `i` for the iOS simulator. If the phone can't reach your Mac over the local network, use `npx expo start --tunnel`.

**API (model, city data, Claude):** FastAPI in `serve/` ([serve/README.md](serve/README.md)).
- **Model:** download the `val-logits` release and rename the three served files into `artifacts/ens2-siglip2-dinov2-s13/` as `member_0.pt`, `member_1.pt` and `model_meta.json` (exact names in [CONTRIBUTING.md](CONTRIBUTING.md)).
- **Claude reports:** put `ANTHROPIC_API_KEY` in the repo-root `.env`. `/report` allows 5 reports per IP per 10 minutes, and 30 per hour and 100 per day in all (`REPORT_LIMIT_*` in `serve/app.py`).
- **Run** from the repo root (`MODEL_ARTIFACT_DIR` is relative to it):
```bash
CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000
```
`GET /health` reports `model_version` (`stub` without `CLASSIFIER=model`) and `report_ready` (whether a key is set). The server binds `127.0.0.1`, so the iOS simulator reaches it at `http://127.0.0.1:8000`, and the Android emulator does after `adb reverse tcp:8000 tcp:8000`. For a physical phone on the same Wi-Fi, follow [docs/PHONE_RUN.md](docs/PHONE_RUN.md). Behind a Cloudflare tunnel, set `TRUST_CF_CONNECTING_IP=1` ([serve/README.md](serve/README.md)).

## What is real and what is mocked
| Part | Status |
|---|---|
| App flow, location provenance, timeouts and retries | Real; checked in the iOS Simulator against the real model. On the Android 16 emulator, location, photo handling and the camera path are checked (`docs/STATUS.md`) |
| Live map, duplicate clustering, audit fields | Real, on a Convex cloud deployment |
| Map data in the demo | **Seeded**: 7 reports (`convex/functions/seed.ts`) marked `model_version: demo-seed`, shown as "Seeded demo report" on the pin card |
| Classifier | Trained in `ml/`. The live API serves the ensemble `ens2-siglip2-dinov2-s13` (from `/health`); without a model loaded the API serves a **stub** (`model_version: stub`) |
| Duplicate check and fix times | DataSF queries in `serve/citydata.py`. Fix times may come from a cached evidence file |
| Claude report | `serve/claude_report.py`. A schema-valid Spanish report was produced in the app during the hackathon. Since then `/report` has been called directly with the real key twice, on Nov 27 and 30 2026, and both replies were contract-valid (`docs/STATUS.md`); the current app has not yet shown a real Claude report. In mock mode the report is a labelled placeholder ("Mock data: no Claude call was made"), and map rows are marked `mock` |
| Screenshots in this README | Report, the welcome and About ran on the mock API. Result ran against the served model and live DataSF data, without a Claude key. The map and both place cards, including the large-text one, read the seeded live map |
| Filing to SF 311 | Never. The app links to sf311.org; a person decides |

## Known limits
- Checked in Expo Go on the iOS Simulator (iPhone 17 Pro) against the real model. On the Android 16 emulator (Pixel 7), location, photo handling and the camera path are checked, the camera only with the emulator's virtual scene (`docs/STATUS.md`). On Android a library photo's own GPS isn't read: the photo picker doesn't pass it to the app, so Fixline uses the phone's location and says so; change the location if the photo was taken elsewhere (`docs/evidence/android/library-gps/`). **No physical phone has been tested.**
- Add to map appears only after a report is written. If the report writer is down, the resident can try again, or use *Copy details for the city* and *Open sf311.org*.
- The live map needs internet. If the connection drops after it has loaded, the Map says after 8 s that it isn't updating (`OFFLINE_AFTER_MS` in `mobile/src/mapStatus.ts`). The Convex save endpoint has no sign-in. The whole deployment accepts 20 saves and 60 +1s a minute (`LIMITS` in `convex/functions/writeLimits.ts`); past that the app says the map is busy. That is fine for a demo, not for production.
- The map loads the latest 500 reports, and pins group only with the same category within 75 m (`MAX_LIST`, `DUPLICATE_RADIUS_M` in `convex/functions/reports.ts`); the zoomed-out area rings count every category.
- Typed addresses are placed on the map only inside San Francisco. One that can't be placed is sent as text, so there is no open-reports check and no add to map.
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
Process: [CLAUDE.md](CLAUDE.md) (the working rules), [CONTRIBUTING.md](CONTRIBUTING.md), [docs/STATUS.md](docs/STATUS.md), [docs/DECISIONS.md](docs/DECISIONS.md), [docs/RELEASE.md](docs/RELEASE.md). Kept for the record: the hackathon's demo script ([DEMO.md](DEMO.md)), and in [docs/archive/](docs/archive/README.md) the original plan, the team roles and the Devpost draft.

## License
Code: [MIT](LICENSE). Data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). Not affiliated with the City and County of San Francisco.
