<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png">
  <img src="docs/media/hero-light.png" alt="The Fixline wordmark with the lines Photograph a street problem, Fixline works out who usually handles it, Where it can, it writes the report in your language, and You decide what gets sent, beside three iPhone screens: a pothole result routed to SF Public Works in front, its written report on the left and the San Francisco live map on the right. These screens are from Fixline v1 (December 2026), before the v2.0 redesign.">
</picture>

<p align="center"><i>Screens from v1, before the v2.0 redesign.</i></p>

<p align="center"><b>Fixline names the problem in a street photo, finds the agency that usually handles it in San Francisco, or names the city's 311 service and request type in Los Angeles and San Diego, checks whether it's already reported, and, in San Francisco, writes the report in your language. You file it.</b></p>

<p align="center">
  <a href="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml"><img src="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12">
  <img src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white" alt="Expo SDK 58">
  <img src="https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black" alt="React Native 0.88">
  <img src="https://img.shields.io/badge/Claude-Opus%205.5-D97757?logo=anthropic&logoColor=white" alt="Claude Opus 5.5">
</p>

<p align="center">
  <img src="docs/media/demo.gif" width="280" alt="A 28-second screen recording of the Fixline v2.0 app in dark mode, San Francisco, in the iPhone Simulator. A pothole photo from the validation split is chosen, and the location reads 400 Van Ness Ave from the phone. The model names Pothole or street pavement damage at 0.97 and routes it to SF Public Works, Street and Sewer Repair. The live check finds no open reports within 75 m and a typical fix of about 4 days. Claude writes the report, Pothole opening through old asphalt patch, and the cross-check reads Agree. The recording ends on the map's summary card, 7 reports in 5 places, with the map itself cropped out.">
</p>

<p align="center"><sub>Watch it as a 60 fps video (<a href="docs/media/demo.mp4">docs/media/demo.mp4</a>). Real: the served model, live DataSF data and one real Claude report. Edited: the photo picker is cut, the wait for Claude's report plays at 4x, and the map is cropped to its summary card.</sub></p>

<p align="center"><i>The served model, live DataSF data and one real Claude report, recorded in the iOS Simulator with the v1 app. The photo picker is cut, and some waits play faster.</i></p>

https://github.com/user-attachments/assets/d6d9042e-17c9-4b95-b225-9d1b0d87c532

## What it does
- **Photo in, category out.** A fine-tuned SigLIP 2 + DINOv2 image ensemble names one of 17 street problems from the pixels alone, and the agency that usually handles it, or says it isn't sure and lets the resident pick. Location never enters the prediction ([DECISIONS, 2026-11-01](docs/DECISIONS.md#2026-11-01)).
- **Live city data.** It checks DataSF for open reports of the same kind within 75 m, and shows how long that kind of problem usually takes to fix.
- **In San Francisco, Claude writes the report** in the resident's language (six languages) with an English copy for the city, gives a second opinion on the category, and flags danger with a Call 911 card. In Los Angeles and San Diego, v2.0 gives the route, the filing link and the details to copy, and the app says it can't write a report there yet, after you tap Write my report, which it still offers (#241) ([Cities and routing](#cities-and-routing)).
- **You file it.** Fixline never files to a city's 311; it hands you the report and a link to that city's service.
- **Three cities.** San Francisco, Los Angeles and San Diego are first-class, and the app accepts locations in those three cities only. The server also has a filing fallback for other California places, but the app doesn't use it yet ([Cities and routing](#cities-and-routing)).

## Headline numbers
| | Result | Source (`reports/final_eval.json`) |
|---|---|---|
| Top-1 accuracy on 4,372 sealed test photos | **78.0%** (95% CI 76.3% to 79.3%) | `without_geo_prior.top1`, `.ci95.top1`, `.n` |
| Right when it answers on its own (68.6% of photos) | **89.5%** | `without_geo_prior.selective` |
| Against Claude zero-shot on the same 1,020 photos | **79.8%** vs 71.0% | `subset_1020.model.top1`, `subset_1020.claude_zeroshot.top1` |

These are San Francisco numbers. The model was trained on SF 311 photos and scored once on a sealed SF test set. Accuracy is not measured in Los Angeles or San Diego: no file in `reports/` scores the model on photos from either city.

> **No physical phone has been tested yet.** Everything so far ran in the iOS Simulator and on the Android emulator. See the [known limits](docs/OVERVIEW.md#known-limits).

The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code. Snap311 is the repository's name; the app is Fixline. V2 keeps the name Fixline ([DECISIONS, 2026-12-19](docs/DECISIONS.md#2026-12-19)).

<p align="center"><i>Screens from v1, before the v2.0 redesign.</i></p>

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/02-report-dark.png">
    <img src="docs/media/02-report-light.png" width="200" alt="The v1 Report tab with a pothole photo chosen. A chip on the photo reads Phone 37.7793, −122.4192. The location shows as 400 Van Ness Ave, ±5 m, your location, with a note that the photo's own location couldn't be read, so the phone's was used. The report language is English, and an optional note field follows.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/03-result-dark.png">
    <img src="docs/media/03-result-light.png" width="200" alt="The v1 result for the pothole photo: Pothole or street pavement damage at 0.97 confidence, routed to SF Public Works. It shows 0 open reports within 75 m and a typical fix of about 4 days (most within 10 days, District 5, last 12 months). The Why this route panel lists the category, confidence 0.97 above the 0.78 floor, a pending Claude cross-check, no override and the phone location, above Write my report.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/08-report-card-dark.png">
    <img src="docs/media/08-report-card-light.png" width="200" alt="The v1 end of the result after Claude wrote the report. The Why this route panel shows the cross-check as Agree (Claude: pothole or street pavement damage). Under Your report in English, the report is titled Pothole opening through patched asphalt: a pothole has opened in the middle of an older asphalt patch, with broken pavement at its edges, near 400 Van Ness Ave. A line says the report hasn't been sent and names Public Works, Street and Sewer Repair, usually fixed within about 4 days. Buttons: Copy report, Add to map and Open sf311.org, then We never file for you.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/04-map-dark.png">
    <img src="docs/media/04-map-light.png" width="200" alt="The v1 live map of San Francisco with lettered pins colored by agency. The header reads 7 reports in 5 places, with DPW 4, MTA 2, PUC 1 and OTH 0, and explains that the number on a pin counts reports within 75 m, the v1 grouping (the map now groups within 160 m).">
  </picture>
</p>

*v1 screens.  iPhone 17 Pro Simulator in Expo Go, in the phone's light or dark theme to match yours. The Result screen is real: a pothole photo from the validation split (DataSF 311 media), classified by the served model on a local API, with the nearby reports and fix time from live DataSF data for the Simulator's location at City Hall. That API had no Claude key, so its cross-check reads Pending. The written report is from the demo recording, where Claude wrote it in one real call and agreed with the category. The map reads the live demo map, whose reports are seeded.*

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

## Cities and routing
| Place | What the app does | Where the resident files |
|---|---|---|
| San Francisco | Open-report check and typical fix time from DataSF, for all 17 categories. Claude writes the report. | SF311 (sf311.org) |
| Los Angeles | Open-report check from MyLA311 Cases 2026, and fix time from that dataset plus the history dataset, for 10 of the 17 categories. 3 get a filing link only, and 4 aren't handled by LA's 311. No written report yet. | MyLA311, under the request types listed in [la.json](contracts/jurisdictions/la.json) |
| San Diego | Open-report check from a daily copy of Get It Done data that the server keeps, and fix times from a committed 12-month snapshot (`serve/cities/data/sd_fix_times.json`), for 13 categories. 4 aren't handled. | Get It Done, under the request types listed in [sd.json](contracts/jurisdictions/sd.json) |
| Other California (server only) | The server has a fallback that returns a filing contact for 49 of the 105 listed places (47 cities and 58 counties), and the place's name alone for the other 56. The app doesn't use it yet. | The place's own link ([ca_generic.json](contracts/jurisdictions/ca_generic.json)) |

How a report is routed:
- **The place decides.** The app reads the photo's GPS, the phone's location or a typed address, and checks it against the outlines of the three cities in `PLACE_CITIES` ([mobile/src/place.ts](mobile/src/place.ts)). The server's own resolver, built from Census boundaries, has the final word.
- **Each city has a pack.** A pack in [contracts/jurisdictions/](contracts/jurisdictions/) maps the 17 categories to that city's request types, names the channels and says which categories the city doesn't handle. [LA tiers](docs/evidence/v2/la_tiers.md) and [SD tiers](docs/evidence/v2/sd_tiers.md) show the measured result for each category.
- **The card names the city's own service.** For Los Angeles and San Diego, the Result card says which 311 service to use and lists the pack's request types for the category, verbatim. If the pack has no match, it says so and asks the resident to pick the closest one.
- **Claude writes reports in San Francisco only.** `/report` resolves the city from the point. A point outside San Francisco answers 503 with no Claude call unless that city is in `REPORT_V2_CITIES`, which is empty. The pre-registered evaluation of the Los Angeles and San Diego report writer failed two criteria, so both cities stay off ([results](#what-the-report-evaluation-found)). In those cities the app gives the route, the filing link and the details to copy, and says it can't write a report there yet after you tap Write my report, which it still offers (#241).
- **Fixline never files.** It produces the report and a link. The resident files it.

## What the report evaluation found
The pre-registered evaluation of the non-San Francisco report writer ran on Dec 21 2026 on 119 validation photos, all 119 calls completed, and cost $2.675332. It missed two pre-set limits: 21 reports contained a department-like term, with 0 department mismatches, and `not_311` was the answer for 6 of 110 photos (0.0545) against a limit of 0.05. The other criteria passed, including 9 of 9 danger rows flagged and category agreement of 89 of 110 (0.809). The numbers are in [reports/city_report_eval.json](reports/city_report_eval.json), and the diagnosis is #258. Claude-written reports therefore stay off for Los Angeles and San Diego in v2.0. Nothing in it measures San Francisco reports, which use the v1 path.

## How it works
```mermaid
flowchart LR
  App["Fixline app<br/>(Expo React Native)"] -->|photo| Classify["/classify<br/>SigLIP 2 + DINOv2 ensemble"]
  App -->|category and location| Context["/context"]
  App -->|photo, category, language| Report["/report<br/>Claude"]
  App <-->|live query, add to map, +1| Convex["Convex live map"]
  App -.->|link only| SF311["City 311 service<br/>(the resident files)"]
  Context --> Resolver["Jurisdiction resolver<br/>(offline, California boundaries)"]
  Resolver --> SF["San Francisco<br/>DataSF, live"]
  Resolver --> LA["Los Angeles<br/>MyLA311, live"]
  Resolver --> SD["San Diego<br/>daily Get It Done copy"]
  Resolver -.-> CA["Other California places<br/>(server only, not used by the app)<br/>filing link only"]
  subgraph API["FastAPI (serve/)"]
    Classify
    Context
    Report
    Resolver
  end
```

1. **Photo.** The resident takes or picks a photo. The app reads where it was taken (the photo's GPS, the phone's location or a typed address) and checks that it is in San Francisco, Los Angeles or San Diego.
2. **Category.** `/classify` runs the image model on the pixels alone and returns its top 3 categories. Below a confidence floor fixed on validation, the app says it isn't sure and the resident picks.
3. **City data.** `/context` resolves the point to a jurisdiction, then asks that city's data for open reports of the same kind within 75 m and the typical fix time.
4. **Report.** `/report` sends the photo, category, location, address and note to Claude, which writes the report in the chosen language with an English copy, gives a second opinion on the category and flags danger.
5. **Filing and the map.** The resident copies the report and files it with the city's 311 service. They can also add it to the live map, which stores no photo.

The dotted line is the server's filing fallback for other California places, which the app doesn't use yet. Each step in detail, and what Fixline sends where, is in [docs/OVERVIEW.md](docs/OVERVIEW.md#how-it-works). Fixline doesn't save the photo, and the live map never stores it.

## What V2 adds
V2 started on Dec 17 2026 with two goals: cover more of California than San Francisco, and redesign the app. v2.0 covers three cities ([DECISIONS, 2026-12-17](docs/DECISIONS.md#2026-12-17)). Everything below is merged on `main`. The PR numbers are the record in [docs/STATUS.md](docs/STATUS.md).

- **Jurisdiction resolver** (#161). An offline lookup, written with the Python standard library, that places a point in San Francisco, Los Angeles or San Diego, another California city, an unincorporated county area, or outside California. Its boundary file is built from US Census TIGER/Line places and counties by `scripts/build_boundaries.py`, published as the `geo-boundaries-v1` release asset, and loaded only if its sha256 matches. `GET /jurisdiction` returns the answer, and `/context` uses it to pick the city's data source ([serve/geo/resolver.py](serve/geo/resolver.py)).
- **Los Angeles and San Diego adapters** (#157, #168, #178 for Los Angeles; #158, #167, #176 for San Diego). Los Angeles reads the MyLA311 Cases 2026 dataset on data.lacity.org, which updates daily. San Diego reads a daily copy of Get It Done open data that the server keeps, so no location leaves the server for this check.
- **A server-side filing fallback** (#156, #161). For any other California address, the server returns where to file, from [ca_generic.json](contracts/jurisdictions/ca_generic.json). A place it doesn't list is shown by name only. The app doesn't use it yet.
- **Three-city gate** (#210, titled the California gate). The app covers three cities. It opens San Francisco, Los Angeles and San Diego from one list, with outlines built from the boundary file by `scripts/build_city_outlines.py`. Typed addresses are placed by their own city name, and text the geocoder can't place is used only after the resident confirms it is in San Francisco, so it can't reach the San Francisco report writer as a Los Angeles or San Diego report. Result and the place card name the city's own 311 service and the pack's request types.
- **`/report` resolves the city** (#207). A point outside San Francisco answers 503 with no Claude call and no budget spent, unless that city is listed in `REPORT_V2_CITIES`, which is empty by default.
- **A report prompt for other cities** (#159, #177). Outside SF, filing contacts come from the city's pack and are never written by the model. Web addresses and phone numbers in the resident's note are removed before the prompt is built, the prompt shows the model none, and a deny-all check turns any report text that looks like one into a 503. San Francisco keeps the v1 prompt.
- **Premium native redesign** (#163, #165, #166, #169, #174, #186). Report, Result, Map, About and the welcome were rebuilt in a style based on Apple's iOS 26 design kit, with light and dark themes, a raspberry accent and a new cone app icon.
- **Work-group pins** (#203). Map pins, the legend, the list and the place card use the Result card's five work-group colours, each with its own symbol, so one report never wears two colour codes.
- **A per-row report for the evaluation** (#202). The v2 report evaluation writes a status for every row and computes its agreement floor for exactly the rows it runs.
- **Map privacy.** The app sends no address or report title with a save to the map, shows every public point rounded to about 100 m (#169, #186, #193). The map service (#160, deployed on Dec 21 2026) rounds saved points, keeps encampment reports off the public map, returns only the fields the map needs, hides entries after 90 days and deletes them within about a day after that, and a one-time backfill cleaned earlier entries to the same shape.
- **Security hardening.**
  - Per-client rate limits on `/classify`, `/context` and `/jurisdiction` (#172), and a per-client share of the daily `/report` budget (#189).
  - Coordinates stay out of the access log (#183), and every documented API start uses `--no-access-log` (#188) except the one in CLAUDE.md, which waits for Dhruv.
  - City data calls run in per-city slots, with read deadlines and a cap on redirects (#170, #181).
  - The Anthropic client connects only to api.anthropic.com or a loopback address (#196), and follows no redirect (`serve/claude_report.py`).
  - The app deletes its photo files when the report flow ends, or at its next cleanup (#194, #205, #209). The v2.0 release-candidate pass checked this in Expo Go on an Android emulator ([docs/evidence/v2/rc-pass/README.md](docs/evidence/v2/rc-pass/README.md), item 1).
  - Python tests run under a guard that refuses any connection off the machine (#179, #184, #191).

## Privacy
- **The photo.** Fixline doesn't save it. The server reads it to classify it and, for a report, sends it to Claude. The app deletes its own photo files when the report flow ends, or at its next cleanup. The live map never stores a photo.
- **The location.** It goes to the server for the address check, the nearby-report check and the report. The phone's map service, Apple or Google, turns it into an address. Coordinates stay out of the server's access log.
- **The live map.** Adding a report to the map is your choice. The save carries the category, agency, the exact point, the report's language and how each decision was made, with no address and no report title. The map service rounds the point to about 100 m before storing it and gives out only the fields the map needs. Encampment reports are not mapped. The map hides entries older than 90 days, and the map service deletes them within about a day after that. A one-time backfill cleaned earlier entries to the same shape. The in-app privacy policy was brought into line with this by #238 ([docs/V2-MUST-LAND.md](docs/V2-MUST-LAND.md), rows 9, 10 and 22).
- **The boundary file.** Los Angeles and San Diego routing needs the `geo-boundaries-v1` file on the server (`scripts/fetch_boundaries.sh`). Without it, `/context` answers as v1 and sends LA and SD points to DataSF (issue #222), so the policy's city lines would not be true. Operators must have the file in place.
- **Claude.** A report call sends the photo, category, location, address and note to the Anthropic API. In cities outside San Francisco, web addresses and phone numbers in the note are removed first.

The full account of what is sent where is the privacy paragraph in [docs/OVERVIEW.md](docs/OVERVIEW.md#how-it-works).

## Not in v2.0
- **The launch splash.** Planned for v2.0.1.
- **Claude-written reports for Los Angeles and San Diego.** The pre-registered evaluation failed two criteria ([results](#what-the-report-evaluation-found); #258). Both cities get the route, the filing link and the details to copy, and the app says it can't write a report there yet after you tap Write my report, which it still offers (#241).
- **Retraining the model.** A separate track. The model is the v1 model.
- **Accuracy numbers for Los Angeles and San Diego.** Not measured in either city.
- **Other California cities in the app.** The server has a fallback for them; the app doesn't use it yet.
- **A hosted API.** The API runs on a Mac, bound to 127.0.0.1, plus a keyless copy on the Wi-Fi address during a phone run.

## Status
`main` holds V2, which covers San Francisco, Los Angeles and San Diego. v1.0 is the latest tagged release until v2.0 is tagged. The full record is [docs/STATUS.md](docs/STATUS.md).

**Live**
- [v1.0](https://github.com/dhruvsood12/snap311/releases/tag/v1.0), the San Francisco app, tagged on Dec 11 2026.
- The live map on a Convex cloud deployment, running the #160 privacy functions since Dec 21 2026, with seeded demo reports.
- There is no public hosted API. The model API runs on a Mac, bound to 127.0.0.1, plus a keyless copy on the Mac's Wi-Fi address during a phone run.

**On `main`**
- The app, the resolver, the Los Angeles and San Diego adapters and the server-side filing fallback, as listed in [What V2 adds](#what-v2-adds).
- The v2 report prompt, off for every city. Its pre-registered evaluation failed two criteria.
- The map privacy functions (#160), deployed on Dec 21 2026 and live.

**Still to do**
- A fix for the two failed criteria and a new pre-registered run, before Claude writes reports in Los Angeles or San Diego (#258).
- A device pass on iOS and Android in each city, and on a physical phone. VoiceOver hasn't been checked on a device.
- Screenshots and a demo in the v2.0 look (#248). The images above are from v1.
- The 2027 Los Angeles dataset id, which is needed from Jan 1 2027 ([V2-MUST-LAND](docs/V2-MUST-LAND.md), row 11).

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
2. Optional, for the jurisdiction resolver: `scripts/fetch_boundaries.sh` downloads the boundary file from the `geo-boundaries-v1` release into `serve/cache/`. Without it, `/context` answers as in v1 and `/jurisdiction` answers 503.
3. Optional, for Claude reports: put `ANTHROPIC_API_KEY` in the repo-root `.env`. Without it, `/report` answers 503 and the app offers the copy-details card instead.
4. Start the API from the repo root:
   ```bash
   CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers
   ```
5. For the live map, run `npx convex dev` in `convex/` (and `npm run seed` there for the 7 demo reports).
6. Set `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_CONVEX_URL` in `mobile/.env`, then start Expo as above.

To run it on your own phone in Expo Go, follow [docs/PHONE_RUN.md](docs/PHONE_RUN.md).

Deploy the API with or before the 2.0.0 app. The app now needs the server's phone label, so a 2.0.0 app talking to an older API loses the Call button for any city with a phone, such as Los Angeles's Call 311 button.

## Engineering
- **A sealed, pre-registered test.** Splits are frozen and leakage-audited (`scripts/verify_data.py`), and the test set was scored once, after every choice was fixed on validation.
- **Accessibility.** Reviewed against WCAG 2.1 AA; the last full review, of v1 at `9083088`, found no AA blocker in the source ([report](docs/evidence/a11y/review-final-9083088/report.md)). The V2 screens came after that review. Screen reader focus and announcements were checked with TalkBack on the Android emulator. VoiceOver hasn't been checked on a device, and in Expo Go Android has no language tag on a translated report.
- **Security.** An automated security review of all of `serve/` and `convex/` found nothing at confidence 8 or more ([report](docs/evidence/security-review-2026-12-03.md)), and so did the security passes at the two later v1 gates. Request bodies are capped at 11 MB even while they stream, and without a key `/report` answers 503 before it can spend anything ([serve/README.md](serve/README.md)). V2's hardening is listed under [What V2 adds](#what-v2-adds).
- **Process.** Tests and guards run on every PR (`scripts/check_all.sh`, CI), and each change gets an independent review. The working rules are in [CLAUDE.md](CLAUDE.md), the record in [docs/STATUS.md](docs/STATUS.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

<details>
<summary><b>More screens</b></summary>
<p align="center"><i>Screens from v1, before the v2.0 redesign.</i></p>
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

*v1 screens: the welcome card, opened from About's How Fixline works, then About, a place card on the live demo map (its reports are seeded), and the same card at the largest accessibility text size.*
</details>

<details>
<summary><b>What is real, what is mocked, and the known limits</b></summary>

- [What is real and what is mocked](docs/OVERVIEW.md#what-is-real-and-what-is-mocked)
- [Known limits](docs/OVERVIEW.md#known-limits): San Francisco reports still use the v1 report path, which has no contact gate, so a web address or phone number in a photo or note can appear in a San Francisco report shown to the resident (Los Angeles and San Diego reports have the gate; #252); no physical phone tested; Android library photos use the phone's location; Android in Expo Go has no language tag on a translated report; the live map's save endpoint has no sign-in.
- [Who it is for](docs/OVERVIEW.md#who-it-is-for) and [the problem](docs/OVERVIEW.md#the-problem)
- [Repository layout](docs/OVERVIEW.md#repository)
</details>

## License
Code: [MIT](LICENSE). Training data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). City data read at run time: DataSF, [MyLA311 Cases 2026](https://data.lacity.org/d/2cy6-i7zn) and [Get It Done reports](https://data.sandiego.gov/datasets/get-it-done-reports/). Boundaries: US Census TIGER/Line. Not affiliated with the City and County of San Francisco, the City of Los Angeles or the City of San Diego.
