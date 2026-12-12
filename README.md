<!-- BANNER: design's banner goes here, as light and dark versions through <picture>, once readme-assets/brand/ is ready. -->

<h1 align="center">Fixline SF</h1>

<p align="center"><b>Photograph a street problem in San Francisco. Fixline names it, finds the city agency that usually handles it, checks whether it's already reported, and writes the report in your language. You file it.</b></p>

<p align="center">
  <a href="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml"><img src="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12">
  <img src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white" alt="Expo SDK 58">
  <img src="https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black" alt="React Native 0.88">
  <img src="https://img.shields.io/badge/Claude-Opus%205.5-D97757?logo=anthropic&logoColor=white" alt="Claude Opus 5.5">
</p>

<!-- DEMO GIF: App's demo GIF goes here (docs/media/demo/), once readme-assets/demo/ is ready. -->

<!-- DEMO VIDEO: after this PR merges, Dhruv drags demo.mp4 into the GitHub web editor on the line below this comment, so GitHub plays it inline. -->

## What it does
- **Photo in, category out.** A fine-tuned SigLIP 2 + DINOv2 image ensemble names one of 17 street problems and the agency that usually handles it, or says it isn't sure and lets the resident pick.
- **Live city data.** It checks DataSF for open reports of the same kind within 75 m, and shows how long that kind of problem usually takes to fix.
- **Claude writes the report** in the resident's language (six languages) with an English copy for the city, gives a second opinion on the category, and flags danger with a Call 911 card.
- **You file it.** Fixline never files to SF 311; it hands you the report and a link to sf311.org.

## Headline numbers
| | Result | Source (`reports/final_eval.json`) |
|---|---|---|
| Top-1 accuracy on 4,372 sealed test photos | **78.0%** (95% CI 76.3% to 79.3%) | `without_geo_prior.top1`, `.ci95.top1` |
| Right when it answers on its own (68.6% of photos) | **89.5%** | `without_geo_prior.selective` |
| Against Claude zero-shot on the same 1,020 photos | **79.8%** vs 71.0% | `subset_1020.model.top1`, `subset_1020.claude_zeroshot.top1` |

> **No physical phone has been tested yet.** Everything so far ran in the iOS Simulator and on the Android emulator. See the [known limits](docs/OVERVIEW.md#known-limits).

The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code. Snap311 is the repository's name; the app is Fixline.

<p>
  <img src="docs/media/02-report.png" width="200" alt="The Report tab with a photo chosen, the location read as 400 Van Ness Ave from the phone, the report language set to English, and the Identify button ready.">
  <img src="docs/media/03-result.png" width="200" alt="A real result: the image model names Pothole or street pavement damage at 0.96 confidence and routes it to SF Public Works, live city data finds no open reports of this kind within 75 m and a typical fix time of about 4 days, and the five signals behind the route are listed above Write my report.">
  <img src="docs/media/04-map.png" width="200" alt="The live map of San Francisco with lettered pins colored by agency (D Public Works, M SFMTA, P SFPUC) and a legend counting 7 reports at 5 places.">
  <img src="docs/media/05-card.png" width="200" alt="A place card for a blocked sidewalk at City Hall, routed to SFMTA, with the issue, unit, reason, location and the +1 and Report it too actions.">
</p>

*iPhone 17 Pro Simulator. The Report screen ran on the app's mock API with a placeholder photo. The Result screen is real: a pothole photo from the validation split (DataSF 311 media), classified by the served model, with the nearby reports and fix time from live DataSF data for the Simulator's location; the API had no Claude key, so no report was written. The map and the place card read the live demo map, whose reports are seeded.*

## Model demo
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/model-gallery-dark.jpg">
  <img src="docs/media/model-gallery-light.jpg" alt="Six validation photos, each with the image model's top three guesses. Five are above the 0.78 floor, so the app goes ahead: Pothole or street pavement damage 0.96, Streetlight out or damaged 0.96, Graffiti 0.92, Public trash can problem 0.93, and Missing or damaged sewer vent cover 0.94. The sixth, a signal box sign with a tag written on it, reads as Damaged or missing traffic sign at 0.70 with Graffiti at 0.21, so the app asks the resident to choose.">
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

Each step in detail, and what Fixline sends where, is in [docs/OVERVIEW.md](docs/OVERVIEW.md#how-it-works). Fixline doesn't save the photo, and the live map never stores it.

## Quickstart
See the app in a minute, on mock data (no model, city data or Claude):
```bash
cd mobile && npm install
npx expo start
```
Press `i` for the iOS simulator, or scan the QR code with Expo Go. The app shows a **Mock data** badge in this mode.

To run all of it (the model API, live city data, Claude reports and the live map), follow [Run it](docs/OVERVIEW.md#run-it). The trained weights are in the [`val-logits` release](https://github.com/dhruvsood12/snap311/releases/tag/val-logits).

## Engineering
- **A sealed, pre-registered test.** Splits are frozen and leakage-audited (`scripts/verify_data.py`), and the test set was scored once, after every choice was fixed on validation.
- **Accessibility.** Reviewed against WCAG 2.1 AA; the last full review found no AA blocker in the source at `9083088` ([report](docs/evidence/a11y/review-final-9083088/report.md)). Screen reader focus and announcements were checked with TalkBack on the Android emulator. VoiceOver hasn't been checked on a device, and in Expo Go Android has no language tag on a translated report.
- **Security.** An automated security review of all of `serve/` and `convex/` found nothing at confidence 8 or more ([report](docs/evidence/security-review-2026-12-03.md)), and so did the security passes on later changes. Request bodies are capped at 11 MB even while they stream, and without a key `/report` answers 503 before it can spend anything ([serve/README.md](serve/README.md)).
- **Process.** Tests and guards run on every PR (`scripts/check_all.sh`, CI), and each change gets an independent review. The working rules are in [CLAUDE.md](CLAUDE.md), the record in [docs/STATUS.md](docs/STATUS.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

<details>
<summary><b>More screens</b></summary>
<p>
  <img src="docs/media/01-welcome.png" width="200" alt="Fixline's first welcome card, &quot;Snap a street problem&quot;, explaining that the app suggests the problem and the city department and writes a report in your language.">
  <img src="docs/media/06-about.png" width="200" alt="The About screen: what Fixline does in five steps, and what it does not do, such as filing for you.">
  <img src="docs/media/07-large-text-card.png" width="200" alt="The same place card at the largest accessibility text size, with each label stacked above its value and no text truncated; the card scrolls.">
</p>

*The first-open welcome and About (mock API), and the place card at the largest accessibility text size.*
</details>

<details>
<summary><b>What is real, what is mocked, and the known limits</b></summary>

- [What is real and what is mocked](docs/OVERVIEW.md#what-is-real-and-what-is-mocked)
- [Known limits](docs/OVERVIEW.md#known-limits): no physical phone tested; Android library photos use the phone's location; Android in Expo Go has no language tag on a translated report; the live map's save endpoint has no sign-in.
- [Who it is for](docs/OVERVIEW.md#who-it-is-for) and [the problem](docs/OVERVIEW.md#the-problem)
- [Repository layout](docs/OVERVIEW.md#repository)
</details>

## License
Code: [MIT](LICENSE). Data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). Not affiliated with the City and County of San Francisco.
