<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png">
  <img src="docs/media/hero-light.png" alt="Fixline SF. Photograph a street problem. Fixline works out who usually handles it. It writes the report in your language. You decide what gets sent. Beside the text, three iPhone screens: the Report tab with a pothole photo, the result naming Pothole or street pavement damage at 0.97 and routing it to SF Public Works, and the live map of San Francisco.">
</picture>

<p align="center"><b>Fixline names the problem in a street photo, finds the San Francisco agency that usually handles it, checks whether it's already reported, and writes the report in your language. You file it.</b></p>

<p align="center">
  <a href="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml"><img src="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12">
  <img src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white" alt="Expo SDK 58">
  <img src="https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black" alt="React Native 0.88">
  <img src="https://img.shields.io/badge/Claude-Opus%205.5-D97757?logo=anthropic&logoColor=white" alt="Claude Opus 5.5">
</p>

<p align="center">
  <img src="docs/media/demo.gif" width="280" alt="A 33-second screen recording of Fixline in the iPhone Simulator. A pothole photo from the validation split is chosen, and the location reads 400 Van Ness Ave from the phone. The model names Pothole or street pavement damage at 0.97 and routes it to SF Public Works. The live check finds 0 open reports within 75 m and a typical fix of about 4 days. Claude writes the report, Pothole opening through patched asphalt, and the cross-check turns to Agree. The recording ends on the read-only map, 7 reports in 5 places.">
</p>

<p align="center"><i>The served model, live DataSF data and one real Claude report, recorded in the iOS Simulator with the v1.0 app. The photo picker is cut, and some waits play faster.</i></p>

https://github.com/user-attachments/assets/d6d9042e-17c9-4b95-b225-9d1b0d87c532

## What it does
- **Photo in, category out.** A fine-tuned SigLIP 2 + DINOv2 image ensemble names one of 17 street problems from the pixels alone, and the agency that usually handles it, or says it isn't sure and lets the resident pick. Location never enters the prediction ([DECISIONS, 2026-11-01](docs/DECISIONS.md#2026-11-01)).
- **Live city data.** It checks DataSF for open reports of the same kind within 75 m, and shows how long that kind of problem usually takes to fix.
- **Claude writes the report** in the resident's language (six languages) with an English copy for the city, gives a second opinion on the category, and flags danger with a Call 911 card.
- **You file it.** Fixline never files to SF 311; it hands you the report and a link to sf311.org.
- **San Francisco today. The rest of California is built but not switched on.** On the server, V2 adds Los Angeles, San Diego and a filing fallback for every other California address. The app still accepts San Francisco locations only ([What V2 adds](#what-v2-adds)).

## Headline numbers
| | Result | Source (`reports/final_eval.json`) |
|---|---|---|
| Top-1 accuracy on 4,372 sealed test photos | **78.0%** (95% CI 76.3% to 79.3%) | `without_geo_prior.top1`, `.ci95.top1`, `.n` |
| Right when it answers on its own (68.6% of photos) | **89.5%** | `without_geo_prior.selective` |
| Against Claude zero-shot on the same 1,020 photos | **79.8%** vs 71.0% | `subset_1020.model.top1`, `subset_1020.claude_zeroshot.top1` |

These are San Francisco numbers. The model was trained on SF 311 photos and scored once on a sealed SF test set. No file in `reports/` measures it on Los Angeles or San Diego photos.

> **No physical phone has been tested yet.** Everything so far ran in the iOS Simulator and on the Android emulator. See the [known limits](docs/OVERVIEW.md#known-limits).

The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code. Snap311 is the repository's name; the app is Fixline.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/02-report-dark.png">
    <img src="docs/media/02-report-light.png" width="200" alt="The Report tab with a pothole photo chosen. A chip on the photo reads Phone 37.7793, −122.4192. The location shows as 400 Van Ness Ave, ±5 m, your location, with a note that the photo's own location couldn't be read, so the phone's was used. The report language is English, and an optional note field follows.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/03-result-dark.png">
    <img src="docs/media/03-result-light.png" width="200" alt="The result for the pothole photo: Pothole or street pavement damage at 0.97 confidence, routed to SF Public Works. It shows 0 open reports within 75 m and a typical fix of about 4 days (most within 10 days, District 5, last 12 months). The Why this route panel lists the category, confidence 0.97 above the 0.78 floor, a pending Claude cross-check, no override and the phone location, above Write my report.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/08-report-card-dark.png">
    <img src="docs/media/08-report-card-light.png" width="200" alt="The end of the result after Claude wrote the report. The Why this route panel shows the cross-check as Agree (Claude: pothole or street pavement damage). Under Your report in English, the report is titled Pothole opening through patched asphalt: a pothole has opened in the middle of an older asphalt patch, with broken pavement at its edges, near 400 Van Ness Ave. A line says the report hasn't been sent and names Public Works, Street and Sewer Repair, usually fixed within about 4 days. Buttons: Copy report, Add to map and Open sf311.org, then We never file for you.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/04-map-dark.png">
    <img src="docs/media/04-map-light.png" width="200" alt="The live map of San Francisco with lettered pins colored by agency. The header reads 7 reports in 5 places, with DPW 4, MTA 2, PUC 1 and OTH 0, and explains that the number on a pin counts reports within 75 m, the v1 grouping (the map now groups within 160 m).">
  </picture>
</p>

*v1.0 screens, from before the V2 redesign. iPhone 17 Pro Simulator in Expo Go, in the phone's light or dark theme to match yours. The Result screen is real: a pothole photo from the validation split (DataSF 311 media), classified by the served model on a local API, with the nearby reports and fix time from live DataSF data for the Simulator's location at City Hall. That API had no Claude key, so its cross-check reads Pending. The written report is from the demo recording, where Claude wrote it in one real call and agreed with the category. The map reads the live demo map, whose reports are seeded.*

## Model demo
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/model-gallery-dark.jpg">
  <img src="docs/media/model-gallery-light.jpg" alt="Six validation photos, each with the image model's top three guesses. Five are above the 0.78 floor, so the app goes ahead: Pothole or street pavement damage 0.97, Streetlight out or damaged 0.97, Graffiti 0.92, Public trash can problem 0.93, and Missing or damaged sewer vent cover 0.94. The sixth, an accessible pedestrian signal sign with a tag written on the pole beside it, reads as Damaged or missing traffic sign at 0.70 with Graffiti at 0.21, so the app asks the resident to choose.">
</picture>

Six SF 311 photos from the validation split, never the sealed test set, sent to the served model as pixels only, with no location. They were picked by hand to show how the app behaves, so they say nothing about how often it is right; that is in [Headline numbers](#headline-numbers). The 0.78 floor is `abstain_threshold` in `reports/final_eval.json`.

## Results
Every model, threshold and calibration choice was frozen on the validation split before the sealed test set was scored, once. The run and the Claude zero-shot runs were each logged in [reports/TEST_LEDGER.md](reports/TEST_LEDGER.md) before they ran.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/charts/top1-vs-claude-dark.svg">
  <img src="docs/media/charts/top1-vs-claude-light.svg" alt="Top-1 accuracy on the 1,020 pre-registered test photos with 95% confidence intervals: the Fixline model 79.8%, the model with Claude on unsure photos 78.4%, the frozen ViT-B probe 72.8%, and Claude zero-shot 71.0%, against a chance level of 5.9%.">
</picture>

The trained model beats Claude zero-shot at picking the category, so the model picks and Claude writes the report.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/charts/coverage-vs-accuracy-dark.svg">
  <img src="docs/media/charts/coverage-vs-accuracy-light.svg" alt="On the sealed test set, answering every photo is 78.0% right; answering only when sure covers 68.6% of photos and is 89.5% right, each with 95% confidence intervals.">
</picture>

When it isn't sure, it says so and the resident picks. That is the trade between these two measured points; the test reports only this one threshold, so there is no curve.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/charts/per-category-f1-dark.svg">
  <img src="docs/media/charts/per-category-f1-light.svg" alt="F1 by category on the sealed test set, from 0.86 for streetlights and cars parked on the sidewalk down to 0.52 for damaged curbs and curb ramps; 11 of 17 categories are above the macro-F1 of 0.778.">
</picture>

The charts come from `reports/final_eval.json` only, made by [eval/readme_charts.py](eval/readme_charts.py). The model card is [reports/MODEL_CARD.md](reports/MODEL_CARD.md), and every decision behind it is in [docs/DECISIONS.md](docs/DECISIONS.md).

## How it works
```mermaid
flowchart LR
  App["Fixline app<br/>(Expo React Native)"] -->|photo| Classify["/classify<br/>SigLIP 2 + DINOv2 ensemble"]
  App -->|category and location| Context["/context"]
  App -->|photo, category, language| Report["/report<br/>Claude"]
  App <-->|live query, add to map, +1| Convex["Convex live map"]
  App -.->|link only| SF311["sf311.org<br/>(the resident files)"]
  Context --> Resolver["Jurisdiction resolver<br/>(offline, California boundaries)"]
  Resolver --> SF["San Francisco<br/>DataSF, live"]
  Resolver -.-> LA["Los Angeles<br/>MyLA311, live"]
  Resolver -.-> SD["San Diego<br/>daily Get It Done copy"]
  Resolver -.-> CA["Other California places<br/>filing link only"]
  subgraph API["FastAPI (serve/)"]
    Classify
    Context
    Report
    Resolver
  end
```

1. **Photo.** The resident takes or picks a photo. The app reads where it was taken (the photo's GPS, the phone's location or a typed address) and checks that it is in San Francisco.
2. **Category.** `/classify` runs the image model on the pixels alone and returns its top 3 categories. Below a confidence floor fixed on validation, the app says it isn't sure and the resident picks.
3. **City data.** `/context` resolves the point to a jurisdiction, then asks that city's data for open reports of the same kind within 75 m and the typical fix time.
4. **Report.** `/report` sends the photo, category, location, address and note to Claude, which writes the report in the chosen language with an English copy, gives a second opinion on the category and flags danger.
5. **Filing and the map.** The resident copies the report and files it on sf311.org. They can also add it to the live map, which stores no photo.

Dotted lines are merged on `main` but not yet reachable from the app, which accepts San Francisco locations only. Each step in detail, and what Fixline sends where, is in [docs/OVERVIEW.md](docs/OVERVIEW.md#how-it-works). Fixline doesn't save the photo, and the live map never stores it.

## What V2 adds
V2 started on Dec 17 2026 with two goals: cover California, not only San Francisco, and redesign the app ([DECISIONS, 2026-12-17](docs/DECISIONS.md#2026-12-17)). Everything below is merged on `main`. The California pieces are built but not yet enabled: the app still accepts San Francisco locations only (`PLACE_CITIES` in [mobile/src/place.ts](mobile/src/place.ts)), and [Status](#status) lists what has to land first.

- **Jurisdiction resolver** (#161). An offline lookup, written with the Python standard library, that places a point in San Francisco, Los Angeles or San Diego, another California city, an unincorporated county area, or outside California. Its boundary file is built from US Census TIGER/Line places and counties by `scripts/build_boundaries.py`, published as the `geo-boundaries-v1` release asset, and loaded only if its sha256 matches. `GET /jurisdiction` returns the answer, and `/context` uses it to pick the city's data source ([serve/geo/resolver.py](serve/geo/resolver.py)).
- **Los Angeles adapter** (#157, #168, #178). Reads the MyLA311 Cases 2026 dataset on data.lacity.org, which updates daily. Of the 17 categories, 10 get the open-report check and the typical fix time, 3 get a filing link only, and 4 aren't handled by LA's 311 ([la.json](contracts/jurisdictions/la.json), [la_tiers.md](docs/evidence/v2/la_tiers.md)).
- **San Diego adapter** (#158, #167, #176). Reads a daily copy of the city's Get It Done open data that the server keeps, so no location leaves the server for this check. 13 categories get the check and the fix time, and 4 aren't handled ([sd.json](contracts/jurisdictions/sd.json), [sd_tiers.md](docs/evidence/v2/sd_tiers.md)).
- **Statewide filing fallback** (#156, #161). For any other California address, the server returns where to file. [ca_generic.json](contracts/jurisdictions/ca_generic.json) lists filing links for 105 California cities and counties, and a place it doesn't list is shown by name only.
- **A report prompt for other cities** (#159, #177). Outside SF, filing contacts come from the city's pack and are never written by the model. Web addresses and phone numbers in the resident's note are removed before the prompt is built, the prompt shows the model none, and a deny-all check turns any report text that looks like one into a 503. San Francisco keeps the v1 prompt. The v2 prompt is off for every city (`REPORT_V2_CITIES` is empty by default) until it passes a pre-registered test on validation photos, which hasn't run yet ([run plan](docs/evidence/v2/eval-run-plan.md)).
- **Premium native redesign** (#163, #165, #166, #169, #174, #186). Report, Result, Map, About and the welcome were rebuilt in a style based on Apple's iOS 26 design kit, with light and dark themes, a raspberry accent and a new cone app icon. For a non-SF report, Result shows the city's own filing name, link and phone when the server returns them.
- **Map privacy** (#160 on the server; #169, #186 and #193 in the app). The new Convex functions keep encampment reports off the public map, round saved points to about 100 m, return only the fields the map needs, can expire rows after 90 days, and include a one-time backfill that rounds and strips old rows. In the app, a save to the map no longer carries the address or the report's title, and the Map reads both the current rows and the new shape. The server side is merged but **not deployed**: the live map still runs the v1 functions.
- **Security hardening.**
  - Per-client rate limits on `/classify`, `/context` and `/jurisdiction` (#172). By default one client can use at most a third of the hourly and the daily `/report` budgets (`serve/app.py`; #189 added the daily share).
  - Coordinates stay out of the access log, and every documented API start uses `--no-access-log` (#183, #188).
  - City data calls run in per-city slots, with read deadlines and a cap on redirects (#170, #181).
  - The Anthropic client connects only to api.anthropic.com or a loopback address (#196), and follows no redirect (`serve/claude_report.py`).
  - The app deletes its photo files when the report flow ends (#194, #205).
  - Python tests run under a guard that refuses any connection off the machine (#179, #184, #191).

## Status
V2 is in progress on `main`. v1.0 is still the latest release. The full record is [docs/STATUS.md](docs/STATUS.md).

**Live**
- [v1.0](https://github.com/dhruvsood12/snap311/releases/tag/v1.0), the San Francisco app, tagged on Dec 11 2026.
- The live map on a Convex cloud deployment, running the v1 functions, with seeded demo reports.
- There is no public hosted API. The model API runs on a Mac, bound to 127.0.0.1.

**Merged, not yet enabled or deployed**
- The California back end: the resolver, the Los Angeles and San Diego adapters and the statewide fallback. With the boundary file present, `/context` and `/jurisdiction` answer for any California point, but the app sends San Francisco points only.
- The v2 report prompt, off for every city.
- The map privacy functions (#160). They deploy only after a phone build that reads the new shape, a data export, a dry-run backfill count and a sign-off ([V2-MUST-LAND](docs/V2-MUST-LAND.md), row 10). The 90-day expiry stays off until then (row 9).

**Pending**
- `/report` resolving the city, so that a Los Angeles or San Diego report answers 503 with no Claude call until that city is enabled (#207, open).
- Work-group colours and marks on the Map's pins and legend, so the Map and the Result card use one colour scheme (#203, open).
- In-app Privacy and Terms screens (#204, open).
- The pre-registered test of the v2 report prompt on validation photos. The run plan is merged; no run has happened (#201 and #202, open).
- A coarse place name on map rows and pins, from the rounded point on the server, before the privacy functions deploy (row 18).
- Opening the California gate in the app, after the items above, with Los Angeles and San Diego device checks (rows 6, 12 and 19).
- A physical-phone run, and VoiceOver on a device.
- The v2.0 release.

## Tech stack
| Part | Built with |
|---|---|
| App | Expo SDK 58, React Native 0.88, React 19, TypeScript, expo-router, react-native-maps |
| Live map | Convex live queries and mutations, tested with convex-test |
| API | Python 3.12, FastAPI, uvicorn |
| Image model | PyTorch and timm: fine-tuned SigLIP 2 and DINOv2, with their probabilities averaged |
| Report writer | Claude Opus 5.5 (`claude-opus-5-5`) through the `anthropic` Python SDK, with structured output |
| City data | DataSF 311 (San Francisco), MyLA311 on data.lacity.org (Los Angeles), Get It Done open data (San Diego) |
| Boundaries | US Census TIGER/Line places and counties, simplified into one GeoJSON release asset |
| CI | GitHub Actions and `scripts/check_all.sh` |

## Quickstart
See the app in a minute, on mock data (no model, city data or Claude):
```bash
cd mobile && npm install
npx expo start
```
Press `i` for the iOS simulator, or scan the QR code with Expo Go. The app shows a **Mock data** badge in this mode.

To run all of it (the model API, live city data, Claude reports and the live map), follow [Run it](docs/OVERVIEW.md#run-it). In short:
1. Put the trained weights from the [`val-logits` release](https://github.com/dhruvsood12/snap311/releases/tag/val-logits) in `artifacts/ens2-siglip2-dinov2-s13/`, under the names in [CONTRIBUTING.md](CONTRIBUTING.md).
2. Optional, for the California resolver: `scripts/fetch_boundaries.sh` downloads the boundary file from the `geo-boundaries-v1` release into `serve/cache/`. Without it, `/context` answers as in v1 and `/jurisdiction` answers 503.
3. Optional, for Claude reports: put `ANTHROPIC_API_KEY` in the repo-root `.env`. Without it, `/report` answers 503 and the app offers the copy-details card instead.
4. Start the API from the repo root:
   ```bash
   CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers
   ```
5. For the live map, run `npx convex dev` in `convex/` (and `npm run seed` there for the 7 demo reports).
6. Set `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_CONVEX_URL` in `mobile/.env`, then start Expo as above.

To run it on your own phone in Expo Go, follow [docs/PHONE_RUN.md](docs/PHONE_RUN.md).

## Engineering
- **A sealed, pre-registered test.** Splits are frozen and leakage-audited (`scripts/verify_data.py`), and the test set was scored once, after every choice was fixed on validation.
- **Accessibility.** Reviewed against WCAG 2.1 AA; the last full review, of v1 at `9083088`, found no AA blocker in the source ([report](docs/evidence/a11y/review-final-9083088/report.md)). The V2 screens came after that review. Screen reader focus and announcements were checked with TalkBack on the Android emulator. VoiceOver hasn't been checked on a device, and in Expo Go Android has no language tag on a translated report.
- **Security.** An automated security review of all of `serve/` and `convex/` found nothing at confidence 8 or more ([report](docs/evidence/security-review-2026-12-03.md)), and so did the security passes at the two later v1 gates. Request bodies are capped at 11 MB even while they stream, and without a key `/report` answers 503 before it can spend anything ([serve/README.md](serve/README.md)). V2's hardening is listed under [What V2 adds](#what-v2-adds).
- **Process.** Tests and guards run on every PR (`scripts/check_all.sh`, CI), and each change gets an independent review. The working rules are in [CLAUDE.md](CLAUDE.md), the record in [docs/STATUS.md](docs/STATUS.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

<details>
<summary><b>More screens</b></summary>
<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/01-welcome-dark.png">
    <img src="docs/media/01-welcome-light.png" width="200" alt="Fixline's first welcome card, Snap a street problem, 1 of 3. It explains that you take or choose a photo of something broken on the street, and Fixline suggests the kind of problem and the city department that usually handles it, then writes a report in your language. A Next button sits at the bottom.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/06-about-dark.png">
    <img src="docs/media/06-about-light.png" width="200" alt="The About screen: Photograph a street problem. Fixline works out who usually handles it. A How Fixline works link, then five numbered things it does and a list of what it does not do, such as filing for you or handling emergencies.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/05-card-dark.png">
    <img src="docs/media/05-card-light.png" width="200" alt="A place card at City Hall: 1 report, 48 days ago, routed to SFMTA. Issue Blocked sidewalk 0.72, the unit, why it went there (the usual agency for this category in SF's own 311 history, the model's top pick, and Claude agreed), the location from the photo's own GPS at 1 Dr Carlton B Goodlett Pl, and a seeded demo report in Filipino. Buttons for Same issue? +1 and Report it too, with a note that +1 counts on this map only.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/07-large-text-card-dark.png">
    <img src="docs/media/07-large-text-card-light.png" width="200" alt="The same City Hall card at the largest accessibility text size. Each label sits above its value (Issue, Unit, Why), and nothing is cut off.">
  </picture>
</p>

*v1.0 screens: the welcome card, opened from About's How Fixline works, then About, a place card on the live demo map (its reports are seeded), and the same card at the largest accessibility text size.*
</details>

<details>
<summary><b>What is real, what is mocked, and the known limits</b></summary>

- [What is real and what is mocked](docs/OVERVIEW.md#what-is-real-and-what-is-mocked)
- [Known limits](docs/OVERVIEW.md#known-limits): no physical phone tested; the app accepts San Francisco locations only; Android library photos use the phone's location; Android in Expo Go has no language tag on a translated report; the live map's save endpoint has no sign-in.
- [Who it is for](docs/OVERVIEW.md#who-it-is-for) and [the problem](docs/OVERVIEW.md#the-problem)
- [Repository layout](docs/OVERVIEW.md#repository)
</details>

## License
Code: [MIT](LICENSE). Training data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). City data read at run time: DataSF, [MyLA311 Cases 2026](https://data.lacity.org/d/2cy6-i7zn) and [Get It Done reports](https://data.sandiego.gov/datasets/get-it-done-reports/). Boundaries: US Census TIGER/Line. Not affiliated with the City and County of San Francisco, the City of Los Angeles or the City of San Diego.
