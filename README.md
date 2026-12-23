<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png">
  <img src="docs/media/hero-light.png" alt="The Fixline wordmark with the lines Photograph a street problem, Fixline works out who usually handles it, Where it can, it writes the report in your language, and You decide what gets sent, beside three iPhone screens: a pothole result routed to SF Public Works in front, its written report on the left and the San Francisco live map on the right. These screens are from Fixline v1 (December 2026), before the v2.0 redesign.">
</picture>

<p align="center"><b>Fixline is a phone app for reporting street problems in San Francisco, Los Angeles and San Diego. Take a photo, and Fixline names the problem, works out where to report it and checks whether someone already has. In San Francisco, Claude also writes the report in your language. You file it.</b></p>

<p align="center">
  <a href="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml"><img src="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center">
  The image model names the right category for <b>78.0%</b> of 4,372 test photos. On 1,020 of them it beat Claude Opus 5.5, 79.8% to 71.0%. <a href="#headline-numbers">The test was run once</a>.<br>
  A feature that failed its evaluation <a href="#engineering-highlights">is still switched off</a>.<br>
  Fixline never files anything with a city. <a href="#how-it-works">You do</a>.
</p>

<p align="center">
  <img src="docs/media/demo.gif" width="280" alt="A 25-second screen recording of the Fixline v2.0 app in dark mode, San Francisco, in the iPhone Simulator. It opens with a pothole photo from the validation split already chosen, and the location reads 400 Van Ness Ave, the Simulator's location at City Hall. The model names Pothole or street pavement damage at 0.97 and routes it to SF Public Works, Street and Sewer Repair. The live check finds no open reports within 75 m and a typical fix of about 4 days. Claude writes the report, Pothole opening through old asphalt patch, and the cross-check reads Agree. The recording ends on the map's summary card, 7 reports in 5 places, with the map itself cropped out.">
  <img src="docs/media/08-report-card-dark.png" width="280" alt="The v1 end of the result after Claude wrote the report, in dark mode. The Why this route panel shows the cross-check as Agree (Claude: pothole or street pavement damage). Under Your report in English, the report is titled Pothole opening through patched asphalt: a pothole has opened in the middle of an older asphalt patch, with broken pavement at its edges, near 400 Van Ness Ave. A line says the report hasn't been sent and names Public Works, Street and Sewer Repair, usually fixed within about 4 days. Buttons: Copy report, Add to map and Open sf311.org, then We never file for you.">
</p>

<p align="center"><sub>Left: the v2.0 app, also as a <a href="docs/media/demo.mp4">60 fps video</a>. Right: a written report, from v1. Both show the served model, live San Francisco data and one real Claude report. Edited in the recording: the photo picker, one scroll and idle waits are cut, the wait for Claude plays at 4x, and the map is cropped to its summary card.</sub></p>

## What it does
- **Names the problem.** An image model picks one of 17 kinds of street problem from the photo alone. When it isn't sure, it says so and asks you to choose.
- **Works out where to report it.** In San Francisco, that is the agency that usually handles the problem. In Los Angeles and San Diego, it is the city's 311 service and the request type to pick there.
- **Checks whether it's already reported.** It looks in the city's open data for reports of the same kind within 75 m, and shows how long that kind of problem usually takes to fix.
- **Writes the report, in San Francisco only.** Claude writes it in one of six languages with an English copy for the city, gives a second opinion on the category, and shows a Call 911 card when it flags a danger.
- **Leaves filing to you.** You get the report, or the details to copy, and a link to the city's service.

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
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/04-map-dark.png">
    <img src="docs/media/04-map-light.png" width="200" alt="The v1 live map of San Francisco with lettered pins colored by agency. The header reads 7 reports in 5 places, with DPW 4, MTA 2, PUC 1 and OTH 0, and explains that the number on a pin counts reports within 75 m, the v1 grouping (the map now groups within 160 m).">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/05-card-dark.png">
    <img src="docs/media/05-card-light.png" width="200" alt="A v1 place card at City Hall: 1 report, 48 days ago, routed to SFMTA. Issue Blocked sidewalk 0.72, the unit, why it went there (the usual agency for this category in SF's own 311 history, the model's top pick, and Claude agreed), the location from the photo's own GPS at 1 Dr Carlton B Goodlett Pl, and a seeded demo report in Filipino. Buttons for Same issue? +1 and Report it too, with a note that +1 counts on this map only.">
  </picture>
</p>

*Screens from v1, before the v2.0 redesign ([#248](https://github.com/dhruvsood12/snap311/issues/248)), on the iPhone 17 Pro Simulator in Expo Go, in your light or dark theme. The photo is a San Francisco validation photo, the category comes from the served model, and the nearby reports and fix time come from the city's open data. The map's reports are seeded for the demo.*

<details>
<summary><b>More screens</b></summary>
<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/01-welcome-dark.png">
    <img src="docs/media/01-welcome-light.png" width="200" alt="Fixline's first v1 welcome card, Snap a street problem, 1 of 3. It explains that you take or choose a photo of something broken on the street, and Fixline suggests the kind of problem and the city department that usually handles it, then writes a report in your language. A Next button sits at the bottom.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/06-about-dark.png">
    <img src="docs/media/06-about-light.png" width="200" alt="The v1 About screen: Photograph a street problem. Fixline works out who usually handles it. A How Fixline works link, then five numbered things it does and a list of what it does not do, such as filing for you or handling emergencies.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/07-large-text-card-dark.png">
    <img src="docs/media/07-large-text-card-light.png" width="200" alt="The same v1 City Hall card at the largest accessibility text size. Each label sits above its value (Issue, Unit, Why), and nothing is cut off.">
  </picture>
</p>

*Also from v1: the welcome, About, and the place card at the largest accessibility text size.*
</details>

## Headline numbers
| San Francisco photos | Result | Source in [`reports/final_eval.json`](reports/final_eval.json) |
|---|---|---|
| Right on the first guess (top-1), on 4,372 test photos | **78.0%** (95% CI 76.3% to 79.3%) | `without_geo_prior.top1`, `.ci95.top1`, `.n` |
| Right when it is sure enough to answer, which is 68.6% of photos | **89.5%** | `without_geo_prior.selective.selective_accuracy`, `.selective.coverage` |
| Against Claude Opus 5.5 with two example photos per category and no training, on the same 1,020 photos | **79.8%** vs 71.0% | `subset_1020.model.top1`, `subset_1020.claude_zeroshot.top1` |

Every choice was fixed on separate validation photos first, and the test was then run once. These numbers are for San Francisco only: accuracy in Los Angeles and San Diego [hasn't been measured](#limits).

"Right" means the model matched the category the resident filed under. Those labels aren't perfect: in an [audit of 170 validation photos](reports/MODEL_CARD.md#2-data), 83.5% were right or defensible. The test has about 257 photos of each category. Weighted to the real mix of San Francisco reports, top-1 is 75.1% (`without_geo_prior.prior_weighted_top1`).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/charts/top1-vs-claude-dark.svg">
  <img src="docs/media/charts/top1-vs-claude-light.svg" alt="Top-1 accuracy on the 1,020 pre-registered test photos with 95% confidence intervals: the Fixline model 79.8%, the model with Claude Opus 5.5 on unsure photos 78.4%, the frozen ViT-B probe 72.8%, and Claude Opus 5.5 with two example photos per category 71.0%, against a chance level of 5.9%.">
</picture>

*"Claude" in this chart is Claude Opus 5.5. The chart's label says zero-shot, but Claude got the category definitions and two example photos per category. It had no training on the task. The frozen probe is a simple classifier on top of SigLIP 2 without fine-tuning. More charts are in [docs/OVERVIEW.md](docs/OVERVIEW.md#results), and the full account is in the [model card](reports/MODEL_CARD.md).*

<details>
<summary><b>What the model says about six photos</b></summary>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/model-gallery-dark.jpg">
  <img src="docs/media/model-gallery-light.jpg" width="640" alt="Six validation photos, each with the image model's top three guesses. Five are above the 0.78 floor, so the app goes ahead: Pothole or street pavement damage 0.97, Streetlight out or damaged 0.97, Graffiti 0.92, Public trash can problem 0.93, and Missing or damaged sewer vent cover 0.94. The sixth, an accessible pedestrian signal sign with a tag written on the pole beside it, reads as Damaged or missing traffic sign at 0.70 with Graffiti at 0.21, so the app asks the resident to choose.">
</picture>

Six San Francisco validation photos, never the test set, sent to the served model with no location. They were picked by hand to show how the app behaves, so they say nothing about how often it is right. The 0.78 floor is `abstain_threshold` in `reports/final_eval.json`.
</details>

## Engineering highlights
- **A test set scored once.** The [ledger](reports/TEST_LEDGER.md) lists every test run, each [written down before it ran](docs/DECISIONS.md#2026-12-02). [CI fails](scripts/guard_repo.py) if code outside the evaluation and data scripts names the test files. One slip, a single row shown to a review agent, is [on record](docs/DECISIONS.md#2026-11-02).
- **A failed evaluation kept a feature off.** The report writer for cities outside San Francisco had 11 pass criteria set before any call, and [run 1 missed two](reports/city_report_eval.json). [Run 2](reports/city_report_eval_run2.json), with a changed prompt and new photos, passed under rules fixed before it ran, and still fails run 1's word check. Those rules also ask a person to read every answer, which hasn't been done, so the feature stays off. [Both runs, side by side](docs/OVERVIEW.md#the-report-writer-evaluation).
- **The fine-tuned model beat Claude at naming the problem, so it does that job.** That was against Claude Opus 5.5, on the same 1,020 test photos. Sending Claude only the photos the model was unsure about did [no better than the model alone](reports/MODEL_CARD.md#42-baselines-on-the-same-pre-registered-1020-image-test-subset--final_evaljson-subset_1020). So Claude writes the report and gives a second opinion instead.
- **A near miss stayed a miss.** A larger model needed a validation score of 0.73566 to go further and got [0.73492](reports/probe_vitl_gate.json). It was [dropped](docs/DECISIONS.md#2026-11-30), because the bar had been set first.
- **The public map stores very little.** The map service [rounds each location](convex/functions/reports.ts) to about 100 m before storing it, has no field for a photo and drops any address. It hides entries after 90 days, and a daily job deletes them. That deletion is on for the live map and off by default in a fresh copy (`RETENTION_ENABLED`). Tests cover [what is stored and shown](convex/tests/mapPrivacy.test.ts) and [the 90 days](convex/tests/retention.test.ts). Saving to the map needs no sign-in, which is [still open](SECURITY.md#not-protected-yet).
- **Python tests can't reach the network, and the server's API key has one destination.** A [guard](serve/tests/netguard.py) fails any Python test that tries to connect off the machine. On the server, an [allowlist](serve/overrides.py) lets the Anthropic key go only to Anthropic's address, or to this computer in a test.
- **Accessibility is reviewed, and the gaps are listed.** The last full [review against WCAG 2.1 AA](docs/evidence/a11y/review-final-9083088/report.md), on December 9, found no blocker in the source and five things to fix. The screens have been redesigned since and haven't had another full review. [Known gaps](docs/STATUS.md#known-accessibility-gaps). Reports can be written in [six languages](mobile/src/languages.ts).
- **Reviewers that didn't write the code.** Claude Code sessions build Fixline, and the [merge checklist](CONTRIBUTING.md#merge-checklist-every-pr-before-merging) has a fresh agent review each pull request before it merges. Those reviews run outside GitHub, so the pull request pages don't show them. One review found a prompt change that the planned evaluation couldn't have measured, and [it was taken out](docs/DECISIONS.md#2026-12-21) before the run.

## How it works
```mermaid
flowchart TD
  Photo["Resident takes or picks a photo"] --> Model["Image model<br/>names 1 of 17 problems,<br/>or says it isn't sure and the resident picks"]
  Model --> Resolver["Jurisdiction resolver<br/>works out which city the point is in"]
  Resolver --> SF["San Francisco adapter<br/>reads DataSF"]
  Resolver --> LA["Los Angeles adapter<br/>reads MyLA311 cases"]
  Resolver --> SD["San Diego adapter<br/>reads a daily Get It Done file"]
  SF --> Claude["Claude writes the report<br/>and gives a second opinion"]
  LA --> Details["Request type, filing link<br/>and details to copy"]
  SD --> Details
  Claude --> File["The resident files it<br/>with the city's 311 service"]
  Details --> File
  Claude -.->|"only if the resident taps Add to map"| Map["Public live map<br/>rounded location, no photo"]
```

What never happens:
- Fixline never files a report or calls a city's filing system. It opens a link, and a person decides.
- Location never changes the model's answer. It finds the city, the nearby reports and the address, and it goes in the report.
- The server keeps the photo only while it answers, and the map never gets it.

| City | Open reports nearby and usual fix time | Written report | You file with |
|---|---|---|---|
| San Francisco | All 17 kinds of problem | Yes | SF311 |
| Los Angeles | 10 of 17. For 3 more you get the request type and link, but no check. MyLA311 has no matching type for the other 4 | Off | MyLA311 |
| San Diego | 13 of 17. Get It Done has no matching type for the other 4 | Off | Get It Done |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) follows one photo through the code and lists what leaves the phone, what reaches Anthropic and what the public map stores.

## Limits
- **No physical phone has been tested.** Everything so far ran in the iOS Simulator and on an Android emulator, and nobody has checked it with VoiceOver on a device.
- **Accuracy is known for San Francisco only.** The 311 records Fixline reads for Los Angeles and San Diego come without photos, so there are no labelled photos to score the model on, and any number would be a guess. Here is [what measuring it would take](docs/ARCHITECTURE.md#measuring-accuracy-in-los-angeles-and-san-diego).
- **The model hasn't been retrained for v2.0.** It is v1's model, trained on San Francisco photos. Retraining is [a separate track](docs/DECISIONS.md#2026-12-17) with its own conditions. The weakest category is damaged curbs and curb ramps (F1 0.52, `without_geo_prior.per_class.curb_ramp_defect.f1`).
- **The confidence floor fell a little short.** It was set so that, with 95% confidence, at least 90% of its confident answers would be right. On the test photos that lower bound was 88.5% (`without_geo_prior.selective.selective_accuracy_lower95`), and the floor [wasn't changed afterward](docs/DECISIONS.md#2026-12-02).
- **Los Angeles and San Diego still show a button that can't work.** The app offers Write my report there, uploads the photo, and only then says it can't ([#241](https://github.com/dhruvsood12/snap311/issues/241)).
- **San Francisco reports aren't filtered for contacts.** A web address or phone number in the photo or note can turn up in the report shown to the resident ([#252](https://github.com/dhruvsood12/snap311/issues/252)). [SECURITY.md](SECURITY.md) lists what else isn't protected yet.
- **The Los Angeles check needs an update by January 1, 2027.** The city puts each year's cases in a new dataset, and Fixline doesn't have the 2027 one yet ([#240](https://github.com/dhruvsood12/snap311/issues/240)).
- **It isn't a hosted service.** There is no app store build and no public API. The app runs from source in Expo Go, and the API runs on your own computer.

[docs/OVERVIEW.md](docs/OVERVIEW.md#known-limits) has the full list, and says [what is real and what is mocked](docs/OVERVIEW.md#what-is-real-and-what-is-mocked).

## Run it
See the app with mock answers and no model, city lookups or Claude. You need Node 22, the version CI uses:
```bash
cd mobile && npm install
npx expo start
```
Press `i` for the iOS Simulator, or scan the QR code with Expo Go. The app shows a **Mock data** badge in this mode.

To run all of it, with the model, live city lookups, Claude and the map, follow [Run it](docs/OVERVIEW.md#run-it) in the overview. For your own phone, use [docs/PHONE_RUN.md](docs/PHONE_RUN.md). The latest release is [v2.0](https://github.com/dhruvsood12/snap311/releases/tag/v2.0) (December 21, 2026).

## What it's built with
| Part | Built with | Where |
|---|---|---|
| App | Expo SDK 58, React Native 0.88, TypeScript | [mobile/](mobile/README.md) |
| API | Python 3.12, FastAPI | [serve/](serve/README.md) |
| Image model | SigLIP 2 and DINOv2, fine-tuned in PyTorch, with their probabilities averaged | [ml/](ml), [model card](reports/MODEL_CARD.md) |
| Report writer | Claude Opus 5.5 (`claude-opus-5-5`) through the `anthropic` Python SDK, with structured output | [serve/claude_report.py](serve/claude_report.py) |
| Live map | Convex | [convex/](convex) |
| Evaluation | Metrics, calibration, the test evaluation and the report-writer evaluation | [eval/](eval), [reports/](reports/README.md) |
| City sources | DataSF, MyLA311, San Diego's Get It Done, US Census boundaries | [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) |

Every decision is dated in [docs/DECISIONS.md](docs/DECISIONS.md), and [docs/STATUS.md](docs/STATUS.md) is the running record. To contribute, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits
The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code. Snap311 is the repository's name; the app is Fixline. V2 keeps the name Fixline ([DECISIONS, 2026-12-19](docs/DECISIONS.md#2026-12-19)).

## License
Code: [MIT](LICENSE). Training data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). City data read at run time: DataSF, [MyLA311 Cases 2026](https://data.lacity.org/d/2cy6-i7zn) and [Get It Done reports](https://data.sandiego.gov/datasets/get-it-done-reports/). Boundaries: US Census TIGER/Line. Not affiliated with the City and County of San Francisco, the City of Los Angeles or the City of San Diego.
