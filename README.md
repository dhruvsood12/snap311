<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png">
    <img src="docs/media/hero-light.png" alt="Fixline. Photograph a street problem. Fixline works out where to report it. Where it can, it writes the report in your language. You decide what gets sent. Beside the words are results on three iPhones, for Los Angeles, San Francisco and San Diego.">
  </picture>
</h1>

<p align="center"><b>A trained image model names the problem, live city data shows whether it's already reported, and Claude writes the report. A person always files it.</b></p>

<p align="center">All of that works in San Francisco. Los Angeles and San Diego get it without the written report. In the rest of California, Fixline names the city or county to tell.</p>

<p align="center">
  <a href="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml"><img src="https://github.com/dhruvsood12/snap311/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center">
  <img src="docs/media/demo.gif" width="280" alt="A 25-second screen recording of the Fixline v2.0 app in dark mode, San Francisco, in the iPhone Simulator. It opens with a pothole photo from the validation split already chosen, and the location reads 400 Van Ness Ave, the Simulator's location at City Hall. The model names Pothole or street pavement damage at 0.97 and routes it to SF Public Works, Street and Sewer Repair. The live check finds no open reports within 75 m and a typical fix of about 4 days. Claude writes the report, Pothole opening through old asphalt patch, and the cross-check reads Agree. The recording ends on the map's summary card, 7 reports in 5 places, with the map itself cropped out.">
  <img src="docs/media/09-report-written-dark.png" width="280" alt="The written report from the same recording. Under Your report in English, the title is Pothole opening through old asphalt patch. The text says a pothole has opened in the middle of a previously patched area of the street pavement, leaving a dark hole in the road surface, at 400 Van Ness Ave, San Francisco. It says nothing is sent to the city automatically, and is marked Written by Claude (AI). Below are Copy report and Open sf311.org, then the line We never file for you.">
</p>

<p align="center"><sub>One real run of v2.0 in the iPhone Simulator: the served model, live San Francisco data and one Claude report. Also as a <a href="docs/media/demo.mp4">60 fps video</a>. Waits are cut or sped up, the map is cropped, and its 7 reports are demo data (<a href="docs/OVERVIEW.md#what-is-real-and-what-is-mocked">details</a>).<br>In the picture at the top, all photos are from San Francisco, and the Los Angeles and San Diego locations were set in the Simulator.</sub></p>

## Headline numbers
| 78.0% | 79.8% vs 71.0% | 89.5% | 9,000+ |
|:-:|:-:|:-:|:-:|
| right on the first guess among 17 kinds of problem: 4,372 San Francisco test photos, scored once | the trained model against Claude Opus 5.5 with two example photos per kind, on the same 1,020 photos | right when the model is sure enough to answer, on 68.6% of the photos. Otherwise it asks | automated tests |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/charts/top1-vs-claude-dark.svg">
  <img src="docs/media/charts/top1-vs-claude-light.svg" alt="Top-1 accuracy on the 1,020 pre-registered test photos with 95% confidence intervals: the Fixline model 79.8%, Fixline with Claude Opus 5.5 on unsure photos 78.4%, a simple classifier on frozen SigLIP 2 72.8%, and Claude Opus 5.5 with two example photos per category 71.0%, against a chance level of 5.9%.">
</picture>

<sub>78.0% has a 95% interval of 76.3% to 79.3%, and is 75.1% when weighted to San Francisco's real mix of reports. "Right" means the category the resident filed under: in an [audit of 170 validation photos](reports/MODEL_CARD.md#2-data) (one look each, by one person with Claude), 83.5% of those labels were right or defensible. Claude Opus 5.5 ran with one prompt at low effort, with example photos at 448 px, and the prompt wasn't tuned, so a stronger setup may score higher. Sources: [`final_eval.json`](reports/final_eval.json), [`label_audit.json`](reports/label_audit.json), [model card](reports/MODEL_CARD.md). Tests on December 30, 2026: 7,190 in Python, 1,383 for the app, 513 for the map.</sub>

## Decisions worth reading
- **Claude doesn't get the job a trained model does better.** Asking Claude about the photos the model is unsure of was the obvious design. It didn't raise the score: 78.4% against 79.8%. The report has no paired difference between the two. So the model names the problem, and Claude does what the model can't: write the report, give a second opinion and flag danger. [Why it works this way](docs/WHY.md)
- **A failed evaluation kept a feature off.** Before Claude may write for cities outside San Francisco, it has to pass 11 rules set before the first run. That run [missed two](reports/city_report_eval.json). The [second](reports/city_report_eval_run2.json) passed its automatic checks with a revised word check, written down beforehand. Under the first one, it would have failed. The feature is still off: among other things, a person has to read every answer, and a third run has to pass. [Both runs, side by side](docs/OVERVIEW.md#the-report-writer-evaluation)
- **The test set was scored once.** Every test run is in a [ledger](reports/TEST_LEDGER.md), written down before it ran, and [CI fails](scripts/guard_repo.py) if code outside the evaluation and data scripts names the test files. Photos were split by place, to keep one pothole from being in both training and test. One slip, a single row shown to a review agent, is [on record](docs/DECISIONS.md#2026-11-02).
- **A 911 warning that arrives late has its own rules.** If you've already left the report, the phone shows an alert. The rule is that no warning gets lost and nobody who wants to call is held back, except once, for 2.1 seconds, while a keyboard is open. A reviewer ran taps, alerts and app switches through a model of both phones and found a lost warning that no phone had shown. That one is [fixed](docs/DECISIONS.md#2026-12-28).
- **A street sign can attack the report.** Claude reads the photo, so a scam's phone number on a sign could end up in a report for the city. The server cuts the links and numbers it recognizes, and [SECURITY.md](SECURITY.md) says what still gets through.
- **The public map stores very little.** The phone [rounds each location](mobile/src/mapWrite.ts) to about 100 m, there's no field for a photo, only the server can write, it takes a pin [only where Fixline writes reports](serve/mapwrite.py), and entries are [hidden after 90 days](convex/tests/retention.test.ts) and then deleted (the made-up demo reports stay). There's no sign-in, so a script can still [add false pins there](SECURITY.md#not-protected-yet).
- **Agents write the code, and other agents try to break it.** Dhruv decides on the model, the test set, spending and [everything public](docs/DECISIONS.md#2026-11-02). Claude Code builds under [written rules](CLAUDE.md), and the [merge checklist](CONTRIBUTING.md#merge-checklist-every-pr-before-merging) has a fresh agent review every pull request before it merges.

## How it works
```mermaid
flowchart LR
  accTitle: How a photo becomes a report
  accDescr: The resident takes or picks a photo. The image model names one of 17 problems, or says it isn't sure and the resident picks. Fixline finds the city or county from the location. In San Francisco, Los Angeles and San Diego, it looks up open reports nearby. In San Francisco, Claude writes the report. Elsewhere, the app gives details to copy. The resident files it.
  Model["<b>Photo in</b><br/>SigLIP 2 + DINOv2 name<br/>1 of 17 problems,<br/>or ask the resident"] --> City["<b>Where is it?</b><br/>city or county,<br/>from Census boundaries"]
  City -->|"San Francisco, LA, San Diego"| Check["<b>Reported already?</b><br/>open reports nearby,<br/>from city data"]
  Check -->|"San Francisco"| Claude["<b>Claude writes</b><br/>the report, and gives<br/>a second opinion"]
  Check -->|"LA, San Diego"| Details["<b>Details to copy</b><br/>and where to file"]
  City -->|"rest of California"| Details
  Claude --> File["<b>A person files it</b>"]
  Details --> File
```

| | Open reports nearby | Written report | You file with |
|---|---|---|---|
| **San Francisco** | all 17 kinds | in one of six languages | SF311 |
| **Los Angeles** | 10 of 17 ([less from January 1](#limits)) | off | MyLA311 |
| **San Diego** | 13 of 17 | off | Get It Done |
| **Rest of California** | not checked | off | the city or county Fixline names |

Location never changes the model's answer. The server keeps a photo only while it answers. For a written report, the photo also goes to Anthropic, which usually keeps it for about 30 days ([privacy policy](docs/PRIVACY.md)). [ARCHITECTURE.md](docs/ARCHITECTURE.md) follows one photo through the code.

<details>
<summary><b>Screens, in light and dark</b></summary>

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

*The iPhone 17 Pro Simulator, December 23 to 25, 2026. All photos are San Francisco validation photos. For the other cities, the Simulator's location was set to that city's City Hall. The map's 7 reports are made up, as the card says.*
</details>

<details>
<summary><b>What the model says about six photos</b></summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/model-gallery-dark.jpg">
  <img src="docs/media/model-gallery-light.jpg" width="640" alt="Six validation photos, each with the image model's top three guesses. Five are above the 0.78 floor, so the app goes ahead: Pothole or street pavement damage 0.97, Streetlight out or damaged 0.97, Graffiti 0.92, Public trash can problem 0.93, and Missing or damaged sewer vent cover 0.94. The sixth, an accessible pedestrian signal sign with a tag written on the pole beside it, reads as Damaged or missing traffic sign at 0.70 with Graffiti at 0.21, so the app asks the resident to choose.">
</picture>

*Six San Francisco validation photos, never the test set, picked by hand to show how the app behaves. They say nothing about how often it is right. Below 0.78, the app asks the resident to choose.*
</details>

## What it's built with
| Part | Built with | Where |
|---|---|---|
| App | React Native 0.88, Expo SDK 58, TypeScript | [mobile/](mobile/README.md) |
| API | Python 3.12, FastAPI | [serve/](serve/README.md) |
| Image model | SigLIP 2 and DINOv2, fine-tuned in PyTorch, probabilities averaged | [ml/](ml) |
| Report writer | Claude Opus 5.5 with structured output | [serve/claude_report.py](serve/claude_report.py) |
| Live map | Convex | [convex/](convex) |
| Evaluation | metrics, calibration, both report-writer runs | [eval/](eval), [reports/](reports/README.md) |

## Limits
- **Accuracy is known for San Francisco only.** The records Fixline reads for Los Angeles and San Diego have no photos to score it on ([what measuring it would take](docs/ARCHITECTURE.md#measuring-accuracy-in-los-angeles-and-san-diego)).
- **Nobody has measured how good San Francisco's written reports are.** Claude Opus 5.5 writes them, and the evaluation above covered other cities.
- **The model is still the first version.** Its weakest category, damaged curbs and curb ramps, has an F1 score of 0.52. The confidence bar aimed for a lower bound of 90% right and got 88.5%, and [it wasn't moved afterward](docs/DECISIONS.md#2026-12-02).
- **Fixline can miss a danger.** Only San Francisco has an automatic 911 warning, and only after you tap *Write my report*. Even that one can be missed, above all if the app is closed or in the background when Claude answers ([known limitations](docs/STATUS.md#known-limitations)). In v2.0.1 and v2.0.2, a second one can also be lost if it arrives just as the first is being closed ([#379](https://github.com/dhruvsood12/snap311/issues/379)). Fixline isn't an emergency service.
- **A tap can be lost while another finger rests on the screen,** *Call 911* included. Lift all your fingers and tap again ([#361](https://github.com/dhruvsood12/snap311/issues/361)). In v2.0.2 and earlier, on an iPhone, the tap can also count later: if what was under the resting finger has gone from the page, your next tap somewhere else can start the call ([#393](https://github.com/dhruvsood12/snap311/issues/393)). In v2.0.3 that is repaired, apart from rare cases, and tapping again calls at once. No phone has shown either.
- **From January 1, 2027, Los Angeles is checked less.** The city starts a new dataset each year. Until Fixline can read the 2027 one, it looks in the 2026 records only, through January 30, and says that the check is incomplete ([#240](https://github.com/dhruvsood12/snap311/issues/240)). In v2.0.2 and earlier, the check is off from January 1.
- **A scam on a sign can still get through** if the filter doesn't recognize it, and the filter sometimes cuts a harmless number ([what gets through](SECURITY.md#not-protected-yet)).
- **It doesn't meet WCAG 2.1 AA yet.** The open gaps are [listed](docs/STATUS.md#known-accessibility-gaps).
- **It runs from source.** There's no hosted service and no app store build.
- **A pilot needs more.** [docs/HOSTING.md](docs/HOSTING.md#before-going-public) lists what has to be settled before hosting, and the privacy text is a draft that a lawyer should review before any app-store release.

[All known limits](docs/OVERVIEW.md#known-limits), and [what is real and what is mocked](docs/OVERVIEW.md#what-is-real-and-what-is-mocked).

## Run it
With mock answers, no keys and no model. You need Node 22:
```bash
cd mobile && npm install
npx expo start
```
Press `i` for the iOS Simulator, or scan the QR code with Expo Go. A real iPhone also needs [a free Expo account](docs/PHONE_RUN.md#1-before-you-start). For the real model, live city data, Claude and the map, follow [Run it](docs/OVERVIEW.md#run-it) in the overview.

## Credits
The first version was built at Cal Hacks 13.0 (October 2026) with Nirvaan Somany (model training and the first inference API) and Krishang Khandelwal (evaluation, calibration, city data and the first Claude report writer). Everything since the hackathon is Dhruv Sood's work, built with Claude Code. Snap311 is the repository's name; the app is Fixline.

## License
Code: [MIT](LICENSE). Training data: [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6). City data read at run time: DataSF, [MyLA311 Cases 2026](https://data.lacity.org/d/2cy6-i7zn) and [Get It Done reports](https://data.sandiego.gov/datasets/get-it-done-reports/). Boundaries: US Census TIGER/Line. Not affiliated with the City and County of San Francisco, the City of Los Angeles or the City of San Diego.
