<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png">
    <img src="docs/media/hero-light.png" alt="Fixline. Photograph a street problem. Fixline works out where to report it. Where it can, it writes the report in your language. You decide what gets sent. Beside the words are results on three iPhones, for Los Angeles, San Francisco and San Diego.">
  </picture>
</h1>

<p align="center"><b>Fixline is a phone app for reporting street problems in California. Take a photo, and Fixline names the problem and works out where to report it. In San Francisco, Los Angeles and San Diego, it also checks whether someone already has. In San Francisco, Claude writes the report in your language. You file it. Fixline never does.</b></p>

<p align="center">
  <a href="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml"><img src="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center">
  The image model names the right category for <b>78.0%</b> of 4,372 test photos. <a href="#headline-numbers">The test was run once</a>.<br>
  Could Claude do that job after seeing two example photos of each kind? On 1,020 of the test photos, picked beforehand, Claude Opus 5.5 got 71.0% and the model 79.8%. The model already had that job and keeps it, and Claude writes the report.<br>
  Written reports for Los Angeles and San Diego failed their first evaluation, and <a href="#engineering-highlights">are still switched off</a>. San Francisco's are on, and <a href="#limits">nobody has measured them yet</a>.
</p>

<p align="center"><sub>Built with React Native (Expo), FastAPI, PyTorch, Claude and Convex. By Dhruv Sood with Claude Code, from a Cal Hacks 13.0 project with two teammates (<a href="#credits">credits</a>).<br>In the picture above, the photos are from San Francisco, and the Los Angeles and San Diego locations were set in the Simulator.</sub></p>

<p align="center">
  <img src="docs/media/demo.gif" width="280" alt="A 25-second screen recording of the Fixline v2.0 app in dark mode, San Francisco, in the iPhone Simulator. It opens with a pothole photo from the validation split already chosen, and the location reads 400 Van Ness Ave, the Simulator's location at City Hall. The model names Pothole or street pavement damage at 0.97 and routes it to SF Public Works, Street and Sewer Repair. The live check finds no open reports within 75 m and a typical fix of about 4 days. Claude writes the report, Pothole opening through old asphalt patch, and the cross-check reads Agree. The recording ends on the map's summary card, 7 reports in 5 places, with the map itself cropped out.">
  <img src="docs/media/09-report-written-dark.png" width="280" alt="The written report from the same recording. Under Your report in English, the title is Pothole opening through old asphalt patch. The text says a pothole has opened in the middle of a previously patched area of the street pavement, leaving a dark hole in the road surface, at 400 Van Ness Ave, San Francisco. It says nothing is sent to the city automatically, and is marked Written by Claude (AI). Below are Copy report and Open sf311.org, then the line We never file for you.">
</p>

<p align="center"><sub>The moving image is the v2.0 app, also as a <a href="docs/media/demo.mp4">60 fps video</a>. The still is the report from the same recording. Both show the served model, live San Francisco data and one real Claude report. Waits are cut or sped up, the map is cropped, and its 7 reports are demo data (<a href="docs/OVERVIEW.md#what-is-real-and-what-is-mocked">details</a>).</sub></p>

## What it does
- **Names the problem.** An image model picks one of 17 kinds of street problem from the photo alone. When it isn't sure (confidence below 0.78), it says so and asks you to choose.
- **Works out where to report it.** In San Francisco, that is the agency that usually handles the problem. In Los Angeles and San Diego, it is the city's 311 service and the request type to pick there. Elsewhere in California, it is the name of the city or county. That last part is new in v2.0.2. v2.0.1 covers only the three cities.
- **Checks whether it's already reported,** in San Francisco, Los Angeles and San Diego. It looks in the city's open data for reports of the same kind within 75 m, and shows how long that kind of problem usually takes to fix.
- **Writes the report, in San Francisco only.** Claude writes it in one of six languages with an English copy for the city, gives a second opinion on the category, and shows a Call 911 card when it flags a danger.
- **Leaves filing to you.** You get the report, or the details to copy, and a link where Fixline has one: in those three cities, and in a few other places whose reporting page someone has read.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/01-report-dark.png">
    <img src="docs/media/01-report-light.png" width="170" alt="The Report tab with a photo of a pothole chosen, and the link In danger? Call 911 beside the title. A chip on the photo reads Phone 37.7793, −122.4193. The location is 400 Van Ness Ave, ±5 m, your location, with a note that the photo's own location couldn't be read, so the phone's was used. The report language is English.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/02-result-sf-dark.png">
    <img src="docs/media/02-result-sf-light.png" width="170" alt="The result in San Francisco: Pothole or street pavement damage at 0.97 confidence, routed to SF Public Works, Street and Sewer Repair. There are no open reports of the same kind within 75 m, and this is usually fixed in about 4 days, most within 10.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/03-result-la-dark.png">
    <img src="docs/media/03-result-la-light.png" width="170" alt="The result in Los Angeles: Graffiti at 0.92 confidence, at 200 N Spring St. MyLA311 lists this as Graffiti Removal. There are no open reports of the same kind within 75 m, and this is usually fixed in about 1 day, most within 2.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/04-result-sd-dark.png">
    <img src="docs/media/04-result-sd-light.png" width="170" alt="The result in San Diego: Public trash can problem at 0.92 confidence, at 202 C St. Get It Done lists this as Trash/Recycling Collection / Street Litter Container. There are no open reports of the same kind within 75 m, and this is usually fixed in about 9 days, most within 21.">
  </picture>
</p>

*Fixline on the iPhone 17 Pro Simulator in Expo Go, on December 24, 2026, in your light or dark theme. All the photos are San Francisco validation photos; for the Los Angeles and San Diego screens, the Simulator's location was set to that city's City Hall. The category comes from the served model, and nearby reports and fix times come from each city's open data. The three result screens are cropped above the main button. The model's accuracy hasn't been measured outside San Francisco.*

<details>
<summary><b>More screens</b></summary>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/05-welcome-dark.png">
    <img src="docs/media/05-welcome-light.png" width="170" alt="The first of three welcome cards, Snap a street problem. Take or choose a photo of something broken on the street, and Fixline suggests what kind of problem it is and where to report it. Where it can, it also writes a report in your language. A Next button is at the bottom.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/06-result-california-dark.png">
    <img src="docs/media/06-result-california-light.png" width="170" alt="The result in Oakland: Pothole or street pavement damage at 0.97 confidence, at 1 Frank H Ogawa Plaza. Fixline doesn't know Oakland's own category names, can't check for open reports there and can't write reports for Oakland yet. The buttons are Copy details for the city and Open Oakland's report page.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/07-large-text-dark.png">
    <img src="docs/media/07-large-text-light.png" width="170" alt="The San Francisco result at the largest accessibility text size. The address moves below the photo, the category wraps onto four lines, and no text is cut off.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/08-map-card-dark.png">
    <img src="docs/media/08-map-card-light.png" width="360" alt="The live map's summary card for San Francisco, without the map. It reads 7 demo reports in 5 places. The key is open and says that demo reports are made up to show how the map works. It counts Streets and sidewalks 3, Traffic and parking 2, Water and sewer 0, Cleanliness 1, Other 1. A note says the number on a pin is the reports within 160 m, and a ring groups nearby places.">
  </picture>
</p>

*The first welcome card, the result in Oakland, the San Francisco result at the largest accessibility text size, and the live map's summary card, all on the iPhone 17 Pro Simulator, on December 23 to 25, 2026. The Oakland screen shows what is new in v2.0.2. Its photo is a San Francisco validation photo, and the Simulator's location was set to Oakland's City Hall. The map's 7 reports are made up, as the card says.*
</details>

## Headline numbers
| On San Francisco test photos | Result |
|---|---|
| Right on the first guess (top-1), on all 4,372 | **78.0%** (95% CI 76.3% to 79.3%) |
| Right when it is sure enough to answer, which is on 68.6% of them | **89.5%** |
| Against Claude Opus 5.5 with two example photos per category and no training, on 1,020 of them chosen beforehand | **79.8%** vs 71.0% |

Every choice was fixed on separate validation photos first, and the test was then run once. These numbers are for San Francisco only: accuracy anywhere else [hasn't been measured](#limits).

"Right" means the model matched the category the resident filed under. Those labels aren't perfect: in an [audit of 170 validation photos](reports/MODEL_CARD.md#2-data), done by a teammate with Claude viewing each photo once, 83.5% were right or defensible. The test has about 257 photos of each category. Weighted to the real mix of San Francisco reports, top-1 is 75.1%.

<sub>The audit's two figures are from [`reports/label_audit.json`](reports/label_audit.json): `overall.n` and `overall.label_defensible_rate`. Every other figure here is from [`reports/final_eval.json`](reports/final_eval.json): `top1`, `ci95.top1`, `n`, `selective.selective_accuracy`, `selective.coverage`, `prior_weighted_top1` and `per_class.*.support` under `without_geo_prior`, and `n`, `model.top1` and `claude_zeroshot.top1` under `subset_1020`.</sub>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/charts/top1-vs-claude-dark.svg">
  <img src="docs/media/charts/top1-vs-claude-light.svg" alt="Top-1 accuracy on the 1,020 pre-registered test photos with 95% confidence intervals: the Fixline model 79.8%, Fixline with Claude Opus 5.5 on unsure photos 78.4%, a simple classifier on frozen SigLIP 2 72.8%, and Claude Opus 5.5 with two example photos per category 71.0%, against a chance level of 5.9%.">
</picture>

*Claude got the category definitions and two example photos per category, and no training on the task. The simple classifier uses SigLIP 2's image features as they are, without fine-tuning. More charts are in [docs/OVERVIEW.md](docs/OVERVIEW.md#results), and the full account is in the [model card](reports/MODEL_CARD.md).*

<details>
<summary><b>What the model says about six photos</b></summary>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/model-gallery-dark.jpg">
  <img src="docs/media/model-gallery-light.jpg" width="640" alt="Six validation photos, each with the image model's top three guesses. Five are above the 0.78 floor, so the app goes ahead: Pothole or street pavement damage 0.97, Streetlight out or damaged 0.97, Graffiti 0.92, Public trash can problem 0.93, and Missing or damaged sewer vent cover 0.94. The sixth, an accessible pedestrian signal sign with a tag written on the pole beside it, reads as Damaged or missing traffic sign at 0.70 with Graffiti at 0.21, so the app asks the resident to choose.">
</picture>

Six San Francisco validation photos, never the test set, sent to the served model with no location. They were picked by hand to show how the app behaves, so they say nothing about how often it is right. The 0.78 floor is `abstain_threshold` in `reports/final_eval.json`.
</details>

## Engineering highlights
### Measuring it honestly
- **A test set scored once.** The [ledger](reports/TEST_LEDGER.md) lists every test run, each [written down before it ran](docs/DECISIONS.md#2026-12-02). [CI fails](scripts/guard_repo.py) if code outside the evaluation and data scripts names the test files. One slip, a single row shown to a review agent, is [on record](docs/DECISIONS.md#2026-11-02).
- **A failed evaluation kept a feature off.** Before Claude may write reports for cities outside San Francisco, it has to pass 11 rules, set before the first run. That run [missed two of them](reports/city_report_eval.json), so the feature stayed off. The [second run](reports/city_report_eval_run2.json) passed its automatic checks, with a changed prompt, new photos and a revised word check, all written down beforehand. With the first run's word check, it would have failed. The feature is still off, and [several things have to happen first](docs/DECISIONS.md#2026-12-24). One is that a person reads every answer. San Francisco's own reports weren't tested in either run ([Limits](#limits)). [Both runs, side by side](docs/OVERVIEW.md#the-report-writer-evaluation).
- **A near miss stayed a miss.** A larger model fell short of a bar set beforehand [by less than 0.001](reports/probe_vitl_gate.json), and it was [dropped](docs/DECISIONS.md#2026-11-30).

### Building it safely
- **Only the server can write to the public map, and the map stores very little.** The app [rounds each location](mobile/src/mapWrite.ts) to about 100 m before sending it for the map, which has no field for a photo and drops any address. The server holds the write key and [limits how much each network can add](serve/mapwrite.py). Entries are hidden after 90 days, and a daily job then deletes them. Tests cover [what is stored and shown](convex/tests/mapPrivacy.test.ts), [the 90 days](convex/tests/retention.test.ts) and [the writes](serve/tests/test_map_write.py). There is no sign-in, so someone could still add false pins [within those limits](SECURITY.md#not-protected-yet).
- **The Anthropic key has one destination.** An [allowlist](serve/overrides.py) lets the server send it only to Anthropic's address, or to this computer in a test. A [guard](serve/tests/netguard.py) is built to fail any Python test that tries to connect off the machine.
- **Accessibility is reviewed, and the gaps are listed.** Fixline doesn't meet WCAG 2.1 AA today. On December 23, a fresh agent [read the redesigned app's code](docs/evidence/a11y/review-2026-12-23/README.md) and found four blockers, and a way for a 911 warning to be lost. The lost warning has been fixed since. The iPhone Simulator has shown the fix, and an Android emulator one part of it: the alert that comes when the resident has already gone back. A warning can still be missed if the app is closed or in the background, and in a few rare cases while it's open. Two of the blockers have been fixed in the code, but no phone has confirmed that. The other two are [still open](docs/STATUS.md#known-accessibility-gaps).
- **Reviewers that didn't write the code.** Claude Code sessions build Fixline, and the [merge checklist](CONTRIBUTING.md#merge-checklist-every-pr-before-merging) has a fresh agent review each pull request before it merges. Those reviews run outside GitHub, so the pull request pages don't show them. One review found a prompt change that the planned evaluation couldn't have measured, and [it was taken out](docs/DECISIONS.md#2026-12-21) before the run.

[Why Fixline works this way](docs/WHY.md) goes through the main choices, what was tried instead and the numbers behind each.

## How it works
```mermaid
flowchart TD
  accTitle: How a photo becomes a report
  accDescr: The resident takes or picks a photo. The image model names the problem, or says it isn't sure and the resident picks. Fixline works out which city or county it is in. In San Francisco, Los Angeles and San Diego, it looks up the city's open reports. In San Francisco, Claude writes the report. In Los Angeles and San Diego, the app gives the request type, the filing link and details to copy. Anywhere else in California, it gives the name of the city or county and details to copy. Everywhere, the resident files it. A San Francisco report can also go on the public map, only if the resident adds it, with a rounded location and no photo.
  Photo["Resident takes or picks a photo"] --> Model["Image model<br/>names 1 of 17 problems,<br/>or says it isn't sure and the resident picks"]
  Model --> City["Finds the city or county<br/>from the location"]
  City --> SF["San Francisco<br/>open reports from DataSF"]
  City --> LA["Los Angeles<br/>open reports from MyLA311"]
  City --> SD["San Diego<br/>open reports from a daily Get It Done file"]
  City --> Rest["Anywhere else in California<br/>the city's or county's name<br/>and details to copy"]
  SF --> Claude["Claude writes the report<br/>and gives a second opinion"]
  LA --> Details["Request type, filing link<br/>and details to copy"]
  SD --> Details
  Claude --> File["The resident files it<br/>with the city or county"]
  Details --> File
  Rest --> File
  Claude -.->|"only if the resident taps Add to map"| Map["Public live map<br/>rounded location, no photo"]
```

What it does with your report, location and photo:
- Fixline never files a report or calls a city's filing system. It opens a link, and a person decides.
- Location never changes the model's answer. It finds the city, the nearby reports and the address, and it goes in the report.
- The server keeps the photo only while it answers, and the map never gets it. A written report also sends the photo to Anthropic, which usually keeps it for about 30 days ([privacy policy](docs/PRIVACY.md)).

| City | Open reports nearby and usual fix time | Written report | You file with |
|---|---|---|---|
| San Francisco | All 17 kinds of problem | Yes | SF311 |
| Los Angeles | 10 of 17. For 3 more you get the request type and link, but no check. MyLA311 has no matching type for the other 4. [Less from January 1, 2027](#limits) | Off | MyLA311 |
| San Diego | 13 of 17. Get It Done has no matching type for the other 4 | Off | Get It Done |
| Anywhere else in California | Not checked | Off | The city or county Fixline names |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) follows one photo through the code and lists what leaves the phone, what reaches Anthropic and what the public map stores.

## Limits
- **It has run on two real iPhones, but the single steps weren't written down.** Dhruv tested several reports there in Expo Go and checked the app with VoiceOver, and reported on December 29, 2026 that everything worked. The full check with written results, of v2.0, ran in the iOS Simulator and on an Android emulator. Fixline hasn't been tried on a real Android phone. [docs/STATUS.md](docs/STATUS.md) lists what has been checked and where.
- **For the rest of California, the only recorded checks are from the iPhone Simulator and an Android emulator.** Nobody has written down whether the check on the two iPhones included it. These screens are new in v2.0.2. There, Fixline names the city or county and, in 12 places, links to a report page. It doesn't check for existing reports or write one.
- **Accuracy is known for San Francisco only.** The 311 records Fixline reads for Los Angeles and San Diego come without photos, so there are no labelled photos to score the model on, and any number would be a guess. Here is [what measuring it would take](docs/ARCHITECTURE.md#measuring-accuracy-in-los-angeles-and-san-diego).
- **Nobody has measured how good the written reports are.** They're switched on in San Francisco only, where Claude Opus 5.5 writes them. An evaluation with Claude Opus 5.6 ran on December 24, 2026, and there's no final result yet.
- **The model hasn't been retrained since v1.** It was trained on San Francisco photos. Retraining is [a separate track](docs/DECISIONS.md#2026-12-17) with its own conditions. The weakest category is damaged curbs and curb ramps, with an F1 score of 0.52.
- **The 0.78 confidence bar fell a little short.** It was set so that, with 95% confidence, at least 90% of the confident answers would be right. On the test photos that lower bound was 88.5%, and the bar [wasn't moved afterward](docs/DECISIONS.md#2026-12-02).
- **A scam on a sign can still get into a San Francisco report.** Fixline cuts the web addresses and phone numbers it recognizes before the resident reads the report, but a short text code or an unusual spelling can get through. It sometimes cuts a pole number too, or the whole title or description, and leaves a note in its place. If an emergency report has a number or link in it, fixed safety words replace the whole description ([#252](https://github.com/dhruvsood12/snap311/issues/252)). Releases before v2.0.1 don't have this filter. [SECURITY.md](SECURITY.md) lists what else isn't protected yet.
- **From January 1, 2027, the Los Angeles check covers less.** The city puts each year's cases in a new dataset, and the 2027 one wasn't out on December 23. Until it is, and Fixline is updated to read it ([#240](https://github.com/dhruvsood12/snap311/issues/240)), the check looks in the 2026 records only, and only until January 30. The app shows an open report it finds there, with a line saying that newer ones may be missing. If it finds none, it says that the check is incomplete, not that there are none. v2.0.2 and earlier don't have this: there, the check is off from January 1.
- **It isn't a hosted service.** There is no app store build and no public API. The app runs from source in Expo Go, and the API runs on your own computer.

[docs/OVERVIEW.md](docs/OVERVIEW.md#known-limits) has more of them, and says [what is real and what is mocked](docs/OVERVIEW.md#what-is-real-and-what-is-mocked).

<sub>The two figures here are from [`reports/final_eval.json`](reports/final_eval.json), under `without_geo_prior`: `per_class.curb_ramp_defect.f1` and `selective.selective_accuracy_lower95`.</sub>

## Run it
See the app with mock answers and no model, city lookups or Claude. You need Node 22, the version CI uses:
```bash
cd mobile && npm install
npx expo start
```
Press `i` for the iOS Simulator, or scan the QR code with Expo Go. A real iPhone also needs [a free Expo account](docs/PHONE_RUN.md#1-before-you-start). The app shows a **Mock data** badge in this mode.

To run all of it, with the model, live city lookups, Claude and the map, follow [Run it](docs/OVERVIEW.md#run-it) in the overview. For your own phone, use [docs/PHONE_RUN.md](docs/PHONE_RUN.md). What changed in each version is under [Releases](https://github.com/dhruvsood12/snap311/releases).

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

The decisions are dated in [docs/DECISIONS.md](docs/DECISIONS.md), and [docs/STATUS.md](docs/STATUS.md) is the running record. To contribute, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits
The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code. Snap311 is the repository's name; the app is Fixline.

## License
Code: [MIT](LICENSE). Training data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). City data read at run time: DataSF, [MyLA311 Cases 2026](https://data.lacity.org/d/2cy6-i7zn) and [Get It Done reports](https://data.sandiego.gov/datasets/get-it-done-reports/). Boundaries: US Census TIGER/Line. Not affiliated with the City and County of San Francisco, the City of Los Angeles or the City of San Diego.
