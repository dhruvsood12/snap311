# Fixline: overview

The detail behind the [README](../README.md): how each step works, who it is for, why Claude is in it, how to run all of it, what is real and what is mocked, and the known limits. For the parts, where each one lives and who receives what, read the [architecture page](ARCHITECTURE.md).

## How it works
| Step | What the resident sees | Where it comes from |
|---|---|---|
| Photo | Camera or library | [mobile/](../mobile) |
| **Where** | The address, and where it came from: the photo, the phone or an address they typed. In California outside San Francisco, Los Angeles and San Diego, a note says that Fixline only names the problem and the city or county there. Outside California, the app says so and waits for a place inside the state. On Android, as seen on the emulator, the system photo picker removes a library photo's location, so Fixline uses the phone's and says so | The photo's own location data, the phone's location, or an address search. The server checks the place again |
| **What** | The top category, its confidence and who usually handles it. *Change* opens the top three. When the model isn't sure, the resident picks from those or from all 17 | The image model, from the photo alone. [Location never changes the category](WHY.md#why-location-never-changes-the-answer) |
| **Already reported?** | Open reports of the same kind within 75 m from the last 30 days, and the usual time to a fix. Where Fixline can write the report, the resident says whether theirs is the same issue. If the check can't be completed, the app says so and usually offers to retry. Outside the three cities nothing is checked, and the app says that too | DataSF in San Francisco, MyLA311 cases in Los Angeles, and a daily copy of the Get It Done file in San Diego |
| **Report** | In San Francisco, a title, a description and next steps in the chosen language, an English copy, *Copy report* and a link to sf311.org. If Claude flags a danger, **Call 911** shows instead. In Los Angeles and San Diego, or when the report writer is down, the details to copy and the city's filing link. Anywhere else in California, the name of the city or county, the details to copy and, for 12 places, a link to a report page that someone has read | Claude Opus 5.5, with [its answer checked against a schema](../serve/claude_report.py) |
| **Live map** | Each added report as a pin, colored and marked by kind of city work. Reports of the same kind within 160 m share a pin with a count, and zoomed out, nearby pins merge into a ring. A tap shows the agency and why, and the day (not for a demo report). Only the demo reports can name the area they're near. For people who can't see the map, a new report's place isn't told in words yet ([#306](https://github.com/dhruvsood12/snap311/issues/306)). *+1* adds a count that stays on this map and never reaches the city. The 7 demo reports say on their card that they are made up, and have no *+1*. Encampment reports never appear | The reports residents chose to add and the 7 demo reports, each rounded to about 100 m, kept in [Convex](../convex/functions) |

## Who it is for
Residents of San Francisco, Los Angeles and San Diego who want to report a street problem but would rather not work through 311's category menus in English. Elsewhere in California, Fixline names the problem and the city or county to tell, and stops there. SF311's own app files in five languages: English, Traditional Chinese, Spanish, Filipino and Vietnamese ([why Fixline works this way](WHY.md#what-it-adds-to-the-city-apps)). In Fixline, the resident picks English, Spanish, Simplified Chinese, Filipino, Vietnamese or Russian. Claude writes the report in that language and always adds an English copy for city staff.

This framing comes from SF311's published language coverage and the city's own 311 data. We have not run user interviews or partnered with community organizations.

## The problem
Reporting a pothole, a broken streetlight or a dumped mattress means picking the right type from dozens of 311 categories, placing a pin, and guessing whether someone already reported it. In the city's own data for June 15 to 28, 2025, **44.4% of 28,431 new reports had an earlier report of the same kind within 50 m, filed in the 14 days before and still open** (`docs/evidence/city_context_stats.json` → `overall`). For November 1 to 14, 2025, it was 36.8% of 26,225 (`reports/city_context_stats_2025-11-01.json` → `overall`). When we read the SF311 app's [FAQ](https://www.sf.gov/sf311-mobile-app-frequently-asked-questions) and its [App Store listing](https://apps.apple.com/us/app/sf311/id666635420) on October 24, 2026, they mentioned a list of recent requests, but no duplicate warning before you file and no typical fix time ([why Fixline works this way](WHY.md#what-it-adds-to-the-city-apps)).

## Why Claude is central
- **Language access:** Claude writes the report in the resident's language and in English from the photo, the category, the location and the note. Without it there is no written report, only the category, agency and location in English, plus the resident's note, to copy.
- **A second opinion:** Claude sees the photo and the classifier's top 3. It confirms or changes the category, can answer `not_a_311_issue`, and the map records whether it agreed.
- **Safety:** Claude flags immediate danger (downed wire, gas, fire, injury), and the app then shows Call 911 instead of a filing flow. Report and Result also have a link, *In danger? Call 911*, that doesn't wait for Claude (#305). From v2.0.3 on, it stands in the bar at the top of every view of Result (#380).
- **Not for naming the problem:** the trained model [does that better](WHY.md#why-a-trained-model-names-the-problem-and-claude-doesnt), so it kept that job.

Fixline sends the photo, the location, the address and any note to its server, and to Claude for the report. The image model judges the photo's pixels alone; the location is used for the address, the nearby-report check, the report and, if the resident adds it, the live map. The phone's map service, Apple or Google, turns the location into an address (`mobile/src/location.ts`), and the server asks the city's open data, DataSF in San Francisco or MyLA311 in Los Angeles, for similar open reports nearby (`serve/cities/`); San Diego's check reads a daily copy the server keeps, so no location leaves for it. Fixline doesn't save the photo. Anthropic usually keeps what a report sends it, the photo included, for about 30 days, and longer in some cases ([privacy policy](PRIVACY.md)). The live map stores the category, agency, the location rounded to about 100 m, the report's language, how each decision was made and, if one was found, the name of the area near it, with no address and none of the report's text. Entries are hidden after 90 days and deleted within about a day after that, except for the made-up demo reports, which stay. **It never stores the photo.**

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

Every number in the charts here and in the README is from `reports/final_eval.json`. [eval/readme_charts.py](../eval/readme_charts.py) draws them.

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

So Los Angeles and San Diego reports are still off. Before either can go on, there also has to be a pass in a third run, which is on hold ([what it needs](DECISIONS.md#2026-12-24)). It also needed a fix so that a check can't throw away an emergency warning. v2.0.3 has it ([decision](DECISIONS.md#2026-12-27), #339).

Neither run measures San Francisco reports, which use an older prompt. Nobody has measured those yet ([README, Limits](../README.md#limits)).

## Run it
**Live map backend (Convex)**
```bash
cd convex && npm install
npx convex login
npx convex dev
```
`npx convex dev` creates or selects a deployment, pushes the functions and prints the URL. Leave it running.

In another terminal, from the repo root:
```bash
cd convex && npm run seed
```
On a new deployment, turn on deletion too, in that terminal, which is in `convex/` now. The map hides entries after 90 days either way, but deletes them only when `RETENTION_ENABLED` is `true`. The demo reports stay.
```bash
npx convex env set RETENTION_ENABLED true
```
This loads 7 demo reports, including a 3-report duplicate cluster on Mission St (`convex/functions/seed.ts`). Pass `-- '{"lat":..,"lng":..,"address":"..","category":"pavement_defect"}'` to move the cluster and set its category. It is safe to re-run and replaces only seed and rehearsal rows. `npm run seed:clear` removes the rehearsal rows and keeps the 7 demo reports.

**App (Expo, runs in Expo Go)**
```bash
cd mobile && npm install
npx expo start
```
Put the Convex URL in `mobile/.env` as `EXPO_PUBLIC_CONVEX_URL`, and the API URL as `EXPO_PUBLIC_API_BASE_URL`. Without an API URL the app runs on the contract examples and shows a **Mock data: no model or Claude call** badge; it never switches to mock data on its own. Scan the QR code with Expo Go, or press `i` for the iOS simulator. On a real iPhone, sign in to the same Expo account in Expo Go and on the Mac first ([why](PHONE_RUN.md#1-before-you-start)). If the phone can't reach your Mac over the local network, use `npx expo start --tunnel`.

**API (model, city data, Claude):** FastAPI in `serve/` ([serve/README.md](../serve/README.md)).
- **Python packages:** you need Python 3.12. From the repo root:
  ```bash
  python3.12 -m venv .venv && source .venv/bin/activate
  pip install uv==0.13.7
  uv pip install -c serve/pinned/requirements.txt -r serve/requirements.txt -r ml/requirements.txt
  ```
  `ml/requirements.txt` is only for the real model. The file after `-c` doesn't fix the versions of `torch`, `torchvision`, `timm` and `tqdm`.
- **Model:** download the three served files from the `val-logits` release into `artifacts/ens2-siglip2-dinov2-s13/` and rename them to `member_0.pt`, `member_1.pt` and `model_meta.json` ([the commands](../CONTRIBUTING.md#download-the-model-weights)).
- **Anywhere outside San Francisco:** run `scripts/fetch_boundaries.sh` once. It needs the GitHub command line tool, `gh`, signed in. It downloads the boundary file from the `geo-boundaries-v1` release into `serve/cache/`. Without it, `/jurisdiction` answers 503, and `/context` has no city data for Los Angeles or San Diego, can't name any other place, and asks no city about their points.
- **Claude reports:** put `ANTHROPIC_API_KEY` in the repo-root `.env`. `/report` allows 5 reports per IP per 10 minutes, and 30 per hour and 100 per day in all (`REPORT_LIMIT_*` in `serve/app.py`). One IP can use at most a third of each total.
- **Adding to the map:** the API and your Convex deployment need the same key, `MAP_WRITE_KEY`, and the API also needs the deployment's address, `MAP_CONVEX_URL` ([how to set them](../mobile/README.md#live-map-convex)). Without them the map still shows, but nothing can be added.
- **Network settings:** the Claude client reads none from the environment. It ignores `HTTPS_PROXY`, `ALL_PROXY`, the macOS system proxy, `SSL_CERT_FILE` and `SSL_CERT_DIR`, connects straight to the Anthropic API and checks its certificate against the system trust store, because the key, the photo, the address and the note go wherever that connection goes. On a network that reaches the internet only through a proxy, `/report` answers 503 (`_client` in `serve/claude_report.py`). The city data calls do use a proxy from the environment (`serve/citydata.py`, `serve/cities/`).
- **Run** from the repo root (`MODEL_ARTIFACT_DIR` is relative to it):
```bash
CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers
```
The API doesn't start unless `CLASSIFIER` is `model` or `stub`. `stub` needs no model and makes its answers up, so it's for development only. `GET /health` reports `model_version` (`stub` for the stub) and `report_ready`: whether `ANTHROPIC_API_KEY` is set and `ANTHROPIC_BASE_URL` is unset or a value `serve/overrides.py` allows (https on `api.anthropic.com`, or on `127.0.0.1` or `::1` for a test, with no path, query or fragment), and `REPORT_EFFORT` is unset or one of `low`, `medium`, `high`, `xhigh` and `max`. The server binds `127.0.0.1`, so the iOS simulator reaches it at `http://127.0.0.1:8000`, and the Android emulator does after `adb reverse tcp:8000 tcp:8000`. For a physical phone on the same Wi-Fi, follow [docs/PHONE_RUN.md](PHONE_RUN.md). Behind a Cloudflare tunnel, drop `--no-proxy-headers`, set `TRUST_CF_CONNECTING_IP=1` and put the tunnel's name in `API_HOSTS` ([serve/README.md](../serve/README.md)).

The API isn't hosted anywhere. [docs/HOSTING.md](HOSTING.md) says where it could run, and what would have to change first.

## What is real and what is mocked
| Part | Status |
|---|---|
| App flow, location provenance, timeouts and retries | Real; checked in the iOS Simulator against the real model. On the Android 16 emulator, v2.0 was checked in all three cities ([release check](evidence/v2/rc-pass/README.md)), and the camera only with the emulator's made-up scene |
| Live map, duplicate clustering, audit fields | Real, on a Convex cloud deployment |
| Map data in the demo | **Seeded**: 7 made-up reports (`convex/functions/seed.ts`), stored with `model_version: demo-seed`. The map calls them demo reports, and each one's card says Fixline made it up to show how the map works |
| Classifier | Trained in `ml/`. With `CLASSIFIER=model`, the live API serves the ensemble `ens2-siglip2-dinov2-s13` (from `/health`). With `CLASSIFIER=stub` it makes its answers up (`model_version: stub`). With neither, it doesn't start |
| Duplicate check and fix times | Real: DataSF (`serve/citydata.py`), MyLA311 (`serve/cities/la.py`) and a daily Get It Done copy (`serve/cities/sd.py`). Fix times are cached, and San Diego's come from a committed file |
| Claude report | `serve/claude_report.py`. A schema-valid Spanish report was produced in the app during the hackathon. Since then `/report` has been called directly with the real key twice, on Nov 27 and 30 2026, and both replies were contract-valid. On Dec 11 2026 the app in the iOS Simulator showed a real Claude report twice, before and after the UI refresh; the second was the v1 README demo (`docs/STATUS.md`). On Dec 21 2026 the v2.0 app in the iOS Simulator showed one more, the current README demo (#286). In mock mode the report is a labelled placeholder ("Mock data: no Claude call was made"), and nothing can be added to the map |
| Model demo in the README | Real: six validation photos sent as pixels, with no location, to the served ensemble's `POST /classify`. Hand-picked to show both outcomes, so not a measure of accuracy |
| Demo recording in the README | Real: the served model, live DataSF data and one real Claude report, in the iOS Simulator on v2.0, in dark mode. Edited: the photo picker, one scroll and idle waits are cut, the wait for the report plays at 4x, and the map is cropped to its summary card. Nothing was added to the map. Three things look different in the app since: the map's card says *7 demo reports*, the bar at the top of the result says *Result*, with *Step 2 of 2* as the first line of the page, and Report and Result have the link *In danger? Call 911* |
| Screenshots in the README | Real: taken on Dec 24 2026 in the iOS Simulator, in light and dark, from `main` at `a60b823`. The welcome card is from Dec 23, at `c683603`, and hasn't changed since. The photos are San Francisco validation photos. The results come from the served model on a local API and each city's open data. For Los Angeles and San Diego, the Simulator's location was set to that city's City Hall. The four phone screens in the first row under *Screens* are cropped at the same height, which leaves out the button below each result: *Write my report* in San Francisco, *Copy details for the city* in Los Angeles and San Diego. The written report is a still from the v2.0 demo recording. The map's summary card is from the live map on Dec 24 2026, after that day's update, with the app at `e9c4472`. It shows the 7 demo reports. The Oakland screen in the row below shows what is new in v2.0.2. It's from the California branch at `c582355`, taken a few hours later the same way, with the location set to Oakland's City Hall. It isn't cropped. The pictures of a result are from before #380. Since then, *In danger? Call 911* stands in the bar at the top, and *Step 2 of 2* and the time are on the page |
| Filing to SF 311 | Never. The app links to sf311.org; a person decides |

## Known limits
- Checked in Expo Go, on the iOS Simulator (iPhone 17 Pro) against the real model, and on an Android 16 emulator. The release check of v2.0 covered all three cities on both ([results](evidence/v2/rc-pass/README.md)). Only some of the changes since have been seen running, and the rest were tested in code and reviewed (`docs/RELEASE.md`, Since v2.0, v2.0.2 and v2.0.3). The camera was checked only on the emulator, with its virtual scene (`docs/STATUS.md`). On Android a library photo's own GPS isn't read: the photo picker doesn't pass it to the app, so Fixline uses the phone's location and says so; change the location if the photo was taken elsewhere (`docs/evidence/android/library-gps/`). **It has run on two real iPhones:** on December 29, 2026, Dhruv reported that several reports and a check with VoiceOver had worked there, in Expo Go. The single steps weren't written down ([what is known](evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone)). Fixline hasn't been tried on a real Android phone.
- Nobody has tried Fixline on an iPhone in Low Power Mode. Preparing a photo may hang there ([STATUS](STATUS.md#known-limitations)).
- Add to map appears only after a report is written. If the report writer is down, the resident can try again, or use *Copy details for the city* and *Open sf311.org*.
- The live map needs internet. If the connection drops after it has loaded, the Map says after 8 s that it isn't updating (`OFFLINE_AFTER_MS` in `mobile/src/mapStatus.ts`). Add to map and +1 go through the API's `/map/save` and `/map/confirm`, which have no sign-in. The API limits each network and all callers together (`serve/mapwrite.py`), and the whole deployment accepts 20 saves and 60 +1s a minute (`LIMITS` in `convex/functions/writeLimits.ts`); past a limit the app says the map is busy or that too many came from your network. That is fine for a demo, not for production.
- The map loads the newest 500 reports: first those from the last 90 days, then older demo reports, which stay. A pin groups reports of the same category within 160 m, never a demo report with a real one (`MAX_LIST`, `RETENTION_MS`, `DUPLICATE_RADIUS_M` in `convex/functions/reports.ts`). The zoomed-out area rings count every category, demo and real together.
- Typed addresses are placed only inside California, and each match shows its city. A city's or county's name alone is refused, because it would put the problem at that place's middle. Text the geocoder can't place is used only after the resident confirms it is in San Francisco, and then there is no open-reports check and no add to map.
- **Fixline takes a location anywhere in California since v2.0.2.** v2.0.1 covers only three cities: San Francisco, Los Angeles and San Diego. Outside the three cities, it names the city or county and gives the details to copy. It doesn't check for open reports there, never writes a report, and shows no phone number or app name (#313). It opens a place's report page only where someone read that page on December 23, 2026 and found that it names at least two kinds of street problem: the 12 places with `takes` in `contracts/jurisdictions/ca_generic.json`. 11 of them still did on January 2, 2027, and the twelfth, Hayward's, didn't load then. Only each opening page was read, not the form behind it. No answer carries the other contacts in that file. These screens were seen in the iOS Simulator and on an Android emulator. Nobody has written down whether the check on two real iPhones included them.
- Fixline doesn't tell state highways and freeways apart from local streets. Caltrans usually looks after those.
- Claude writes reports in San Francisco only. The report writer for other cities failed run 1 of its pre-registered evaluation and passed run 2, but run 2's result isn't final, and more has to happen before it can write there ([both runs](#the-report-writer-evaluation); #258). So Los Angeles and San Diego get the route, the filing link and the details to copy. The app says so there, and offers the details to copy instead. Nobody has measured how good San Francisco's reports are.
- Accuracy is measured in San Francisco only. The Los Angeles and San Diego records Fixline reads have no photos to score the model on ([what measuring it would take](ARCHITECTURE.md#measuring-accuracy-in-los-angeles-and-san-diego)).
- From January 1, 2027, the Los Angeles check covers less. The city puts each year's cases in a new dataset, and the 2027 one wasn't in its catalog on December 23, 2026. The 2026 one was added on January 13. If the city does the same again, that is about two weeks ([the search](evidence/la-2027-catalogue-2026-12-23.md), #240). Until the 2027 one is out and Fixline is updated to read it:
  - Through January 30, the check looks in the 2026 records only. The app shows an open report found there, with its date and a line saying that newer reports may be missing and that this one may already be closed. If nothing is found, it says "Duplicate check incomplete", never that there are none.
  - From January 31, nothing filed in 2026 is within the 30 days the check looks back, so it asks nothing and always says that it's incomplete.
  - v2.0.2 and earlier don't have this. There, the check is off from January 1, and the app says that it couldn't check.
- In a San Francisco report, web addresses and phone numbers other than sf311.org, 311 and 911 are cut before the resident reads it, because a sign in the photo or the note could carry a scam (#252). "[number or link removed]" stands in their place. Where the filter can't tell a contact from a word, the whole title, the description or the next steps give way to "[text removed]", so that a "no" isn't cut out of a text that stays. A title or description and its English copy are replaced together. A sentence at the start of the next steps says that something was removed, and *Copy report* copies the two notes but not that sentence. Releases before v2.0.1 don't have this filter, so there a contact on a sign or in the note can reach the resident. What the filter can't recognize is in [SECURITY.md](../SECURITY.md#not-protected-yet).
  - It also cuts some numbers and addresses that are no scam: a block range that looks like a phone number ("900-1000 block"), San Francisco's own number for callers from outside the city (415-701-2311), sfmta.com, a number of seven digits or more after a word the filter doesn't know ("Hydrant tag 415-0199"), a later number in some lists of poles (#234), and a ten-digit parcel, ticket or meter number (#235). After a word for "streetlight" it keeps the number only in English and Chinese.
  - Some harmless texts are replaced as a whole. The likeliest first: sf.gov, "PW" with the department's name in another language after a sentence that doesn't end in 311, SF311, sf311.org or "SF311 app" ("Copie este reporte hoy. PW (Obras Públicas) lo revisa.") or that has a hyphen in front of 311 ("mag-311. PW (Kagawaran ng Gawaing-bayan)"), two house numbers with a slash ("1450/1452 Market St"), bus lines with slashes ("14/22/33/49"), dates with a short year ("12/24/26 7AM") or with the day first ("24/12-26/12"), coordinates with words in another language than English ("latitud 37.77926, longitud -122.41924"), a block range with a long dash, and a year at the end of a sentence with a house number right after it.
  - None of this happened in the 220 saved answers it was tried on (`docs/DECISIONS.md`, 2026-12-24).
  - In an emergency nothing is cut out of the description. If it has a number or link in it, or the filter fails, fixed words that say to stay away from the danger replace all of it. A missing space after a full stop can look like a web address and cause that too. The same words stand in for a description that is blank or can't be shown for another reason, such as half an emoji in it. In v2.0.2 and earlier, half an emoji loses the whole warning, and a blank description leaves the card without a text (#339).
  - The fixed sentences are in six languages. No speaker has read the five that aren't English.
- **A tap can be lost while another finger rests on the screen,** *In danger? Call 911* included (#361). Lift all your fingers and tap again. In v2.0.2 and earlier, on an iPhone, the tap can also count later: if what was under the resting finger has gone from the page, the next tap somewhere else can start the call (#393). In v2.0.3 that is repaired, apart from rare cases, and tapping again calls at once. No phone has shown either. What was tried is in [STATUS](STATUS.md#known-limitations).
- **A 911 warning can still be missed.** If Fixline is closed or in the background when Claude answers, the warning may come late or not at all ([STATUS](STATUS.md#known-limitations), #317). In rare cases, one can also be lost while the app is open: if Claude's answer is broken in a way that the server can't tell from the text on a sign. In v2.0.2 and earlier, a few more faults on the server lose one too (#339). In v2.0.1 and v2.0.2, a second one can also be lost if it arrives just as the alert for another one is being closed (#379).
- **Right at a city's border, Fixline can get the city wrong,** in two ways:
  - The server answers San Francisco, Los Angeles or San Diego for a point up to about 15 m outside that city's line ([the resolver's snap](../serve/README.md)). So someone in Daly City a few meters from the line is still told San Francisco once the server answers (#319).
  - Until the server answers, the app goes by its own outlines. San Francisco's is exact. Those of Los Angeles and San Diego are simplified with a 50 m tolerance (`TOLERANCE_M` in `scripts/build_city_outlines.py`). So up to about that far outside either city, in El Segundo or National City for example, the app can name the city, and it keeps doing so if the lookup fails. And some blocks inside the two cities count as outside (#243). There the app names the city only once the server has answered.
  - That is how it has worked since v2.0.2. v2.0.1 differs in two points. Its app uses a box around San Francisco that takes in strips of neighboring cities (#319), and it turns away the blocks of #243, because it covers only the three cities.
- Fixline doesn't meet the accessibility standard WCAG 2.1 AA. The gaps are in [STATUS](STATUS.md#known-accessibility-gaps).
- On Android in Expo Go, the translated report has no language tag, because React Native 0.88 implements `accessibilityLanguage` on iOS only. So TalkBack reads a report in Spanish, Simplified Chinese, Filipino, Vietnamese or Russian in the device's voice.
  - A development build adds a native view that tags the report text and the language chips (#103), with touch and the keyboard working.
  - Even there, TalkBack on Android 14 and later reads a whole item in the phone's language. It uses the tag only when reading by word or by character.
  - The gap is accepted as a known limitation for this release (`docs/STATUS.md`, Known limitations; `docs/DECISIONS.md`, 2026-12-05 and 2026-12-08).
- Encampment reports are framed as outreach requests. Encampment photos in the training data show people. None of them appears in anything we share (`reports/MODEL_CARD.md`, section 5).

## More
Most folders are in the [README's table](../README.md#what-its-built-with), and how the parts fit together is in [docs/ARCHITECTURE.md](ARCHITECTURE.md). The rest: `contracts/` has the message schemas and the city packs, `data/` the frozen photo lists (the photos aren't in git), and `scripts/` the data tools and checks. Process: [CLAUDE.md](../CLAUDE.md) (the working rules), [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md), [docs/STATUS.md](STATUS.md), [docs/DECISIONS.md](DECISIONS.md), [docs/RELEASE.md](RELEASE.md). Kept for the record: the hackathon's demo script ([DEMO.md](../DEMO.md)), and in [docs/archive/](archive/README.md) the original plan, the team roles and the Devpost draft.
