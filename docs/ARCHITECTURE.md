# Fixline: architecture

One page on how Fixline is put together, checked against the code at `5f025f9` (December 24, 2026). For the reasons, the alternatives and the costs, go to [Why it's built this way](#why-its-built-this-way). For what a resident sees and how to run it, read the [overview](OVERVIEW.md).

## The parts
| Part | What it does | Where |
|---|---|---|
| App | Takes the photo, finds the location, shows the result. Expo and React Native, for iOS and Android | [mobile/src](../mobile/src) |
| API | One FastAPI process: `/classify`, `/context`, `/jurisdiction`, `/report`, `/map/save`, `/map/confirm` and `/health` | [serve/app.py](../serve/app.py), [serve/mapwrite.py](../serve/mapwrite.py) |
| Image model | Averages the probabilities of two fine-tuned networks and says when it isn't sure | [ml/infer.py](../ml/infer.py), [serve/classifier.py](../serve/classifier.py) |
| Jurisdiction resolver | Places a point in a city or county, offline, from one Census boundary file | [serve/geo/resolver.py](../serve/geo/resolver.py) |
| City packs | One JSON file per city: its request types, its links and the problems it has no matching type for | [contracts/jurisdictions](../contracts/jurisdictions) |
| City adapters | Look up open reports and usual fix times, one adapter per city | [serve/cities](../serve/cities) |
| Report writer | Builds the prompt, calls Claude and checks the answer against a schema | [serve/claude_report.py](../serve/claude_report.py) |
| Live map | Stores what residents choose to share, and serves the public view. Convex functions | [convex/functions](../convex/functions) |

The JSON schemas in [contracts](../contracts/README.md) define the messages between the app and the API, and the [contract tests](../serve/tests/test_contracts.py) check the API's answers against them.

## One photo, start to finish
1. **Location.** The app reads it from the photo, the phone or a typed address. It checks the point against outlines of Los Angeles and San Diego and a box around San Francisco ([place.ts](../mobile/src/place.ts)), and Identify stays off outside them. The box takes in strips of neighboring cities, so a point there passes, and step 3 settles it.
2. **Category.** The app shrinks the photo to at most 1280 pixels on its longest side and sends it to `/classify` with the location. The served model ignores the location: the setting that would let it count is 0 ([decision](DECISIONS.md#2026-11-01)). The answer is the top three of 17 categories. Below a confidence floor of 0.78 it says it isn't sure, and the resident picks.
3. **City.** The app sends the category and the point to `/context`. The resolver decides which city the point is in, whatever the app thought.
4. **Nearby reports.** That city's adapter looks for open reports of the same kind within 75 m from the last 30 days, and for the usual fix time. The city's pack adds the request type and the filing link. If the lookup fails or is slow, the answer says it wasn't checked, never that nothing was found.
5. **Report.** If the resident taps Write my report, `/report` resolves the city again from the point. In San Francisco it calls Claude, which returns the report, an English copy, a second opinion on the category and an emergency flag. The agency name is copied from the category list, never taken from Claude, and the answer names the Claude model that wrote it. Anywhere else it answers "not yet available" before it calls Claude or a city.
   - An answer that flags a danger always shows the Call 911 card while that photo's result is open, even if the resident has since opened the category list, chosen another category or retried the check ([#304](https://github.com/dhruvsood12/snap311/issues/304)). While the card is up, no later answer replaces it. If the category list is open over it, a second warning brings its own card. Otherwise only the resident's own choice of another category clears it. Any other answer about an old category is dropped. If the result is no longer on screen when the warning arrives, or is left or covered before the card has been up for a second, the phone's own alert gives the warning instead, on whatever screen is open ([#317](https://github.com/dhruvsood12/snap311/issues/317), [lateWarning.ts](../mobile/src/lateWarning.ts)). In two rare cases the alert shows although it needn't: on Android, pressing Close on it in the instant the app returns can leave a new one up; and if the answer came while the app was away and the resident picks another category within a second of returning, it shows when they leave the result.
6. **Filing.** The resident copies the text and opens the city's site. No code in this repository sends a report to a city.
7. **Map.** After a written report, the resident can tap Add to map. A report marked as an emergency, as not a city issue or as an encampment never gets that button. The app sends the save, and any +1, to `/map/save` and `/map/confirm`, and only the server can write to Convex.

If Claude refuses, fails or is slow, `/report` answers 503, and the app offers the details to copy instead.

## Three cities, three sources
| City | Open reports come from | Usual fix time comes from |
|---|---|---|
| San Francisco | DataSF, asked live | DataSF, last 12 months, cached on the server |
| Los Angeles | MyLA311 cases on data.lacity.org, asked live | The same dataset, which holds 2026 only, cached on the server |
| San Diego | A copy of the Get It Done open requests, downloaded once a day | A 12-month snapshot kept in the repository |

Each category was measured before it was switched on: [Los Angeles](evidence/v2/la_tiers.md), [San Diego](evidence/v2/sd_tiers.md). The server can also name a filing contact for other California places, but the app doesn't use that yet.

## Trust boundaries
| Who | What they get | What they don't get |
|---|---|---|
| Fixline's server | The photo, location, note, language and choices, and the phone's IP address. After Add to map or +1, the map fields below, which it passes on to Convex. It holds them only while it answers, apart from request counts it keeps in memory by IP address | A name, an email address or an account. The app asks for none |
| A tunnel service such as Cloudflare, only if one carries traffic between the app and the server | That traffic, both ways, and the phone's IP address | What the app reads from Convex and what it sends to Apple or Google, which don't go through the server |
| Anthropic, only after Write my report, in San Francisco | The photo, address, location to about 1 m, note, language, the model's guesses, the resident's choice and what the city lookup found | The phone's IP address |
| DataSF, for points in San Francisco | The point and the kind of problem | The photo, the note and the IP address |
| The Los Angeles data service, for points in Los Angeles | A box about 75 m each way around the point, and the kind of problem | The photo, the note and the IP address |
| The San Diego data service | Nothing about the resident. The server searches its own copy | Everything |
| Apple or Google, through the phone | The location or typed address, to turn one into the other, and the map area on screen | The photo and the note |
| Convex, which runs the live map | The phone's IP address whenever the app connects to the map to show it. After Add to map, the fields below; after +1, which entry it is. Both come from our server, not the phone, with a random number that marks a repeat. The app rounds the point to three decimals ([mapWrite.ts](../mobile/src/mapWrite.ts)), and our server checks the fields and rounds the point again ([mapwrite.py](../serve/mapwrite.py)) before it passes them on | The photo, note, address and report text, and the IP address of whoever added the entry |

The Anthropic key stays on the server. The server sends it only to Anthropic's own address, or to this computer in a test, and follows no redirect ([serve/overrides.py](../serve/overrides.py)). The [privacy policy](PRIVACY.md) says the same to residents, with the code behind each sentence.

The server needs its boundary file to tell the cities apart, so `scripts/fetch_boundaries.sh` is a required step for Los Angeles and San Diego. Without the file, it asks DataSF only about points inside a box around San Francisco and sends any other point to no city ([serve/README.md](../serve/README.md)).

## What the public map stores
- **Stored:** the category and agency, the point rounded to three decimals (about 100 m), how the location was found, the report's language, how the category was chosen (the model's top guess and confidence, the resident's pick, whether Claude agreed, and the model version), the number of open city reports nearby, the time, a +1 count and, if one was found, the name of the area near the point. Our server finds that name ([area_name.py](../serve/area_name.py)), only for the cities `MAP_AREA_CITIES` turns on, and the map checks it again ([areaName.ts](../convex/functions/areaName.ts)).
- **Shown to anyone:** the category, its work group, the rounded point, the day, the +1 count and, when one is stored, the area name ([publicReport](../convex/functions/reports.ts)). There is a city field too, but the app doesn't fill it yet.
- **Refused or dropped:** encampment reports are refused. An address or a title is dropped if one is sent.
- **Kept for 90 days:** the entries. Older ones are hidden, and a daily job deletes them ([crons.ts](../convex/functions/crons.ts)). The deletion is on for the live map ([STATUS](STATUS.md#live)) and off by default in a fresh copy (`RETENTION_ENABLED`).
- **Kept for about a day:** a receipt of each save and +1, with its random number, the entry and, for a +1, the new count ([mapWrites.ts](../convex/functions/mapWrites.ts)). With it, a repeat after a timeout counts once. It doesn't say who tapped.

The map's write routes on the API have no sign-in, so anyone who can reach the API can add a false pin, within its limits. That and the other open gaps are in [SECURITY.md](../SECURITY.md#not-protected-yet).

## Why it's built this way
The main choices: what each was weighed against, why it won, and what it costs. Only reasons that are on record are given. Accuracy figures are from validation photos unless they say "test".

### The category comes from the photo alone
- **Instead of:** letting the location count too. It was tried at five strengths.
- **Why:** the rule was to keep it only if it improved macro-F1, and it didn't measurably. The best setting gained 0.0005 (95% CI -0.0047 to 0.0064) and had the right category in its top three less often, by 0.0054 (0.0014 to 0.0097).
- **Cost:** location does carry a signal, and the model leaves it unused: on its own it picks the right category 16.3% of the time, against 5.9% by chance. The app still sends the location to `/classify`, where it changes nothing.
- **Evidence:** [decision](DECISIONS.md#2026-11-01), [the comparison](../reports/geoprior_delta_ens2-siglip2-dinov2-s13.json), [location alone](evidence/location_signal.json).

### Two networks, averaged
- **Instead of:** one network, three or four of them, or larger ones.
- **Why:** either network alone scored lower. A third and a fourth member added 0.0022 and 0.0018 in macro-F1, neither measurable, and neither ensemble could be served from the released files. Two larger networks missed a bar in macro-F1 that was set before they ran: 0.73492 against 0.73566, and 0.70243 against 0.71503.
- **Cost:** the three-member ensemble did have the right category in its top three more often, by 0.0087, and we gave that up. Two networks also have to be loaded and run for every photo ([sizes and times](HOSTING.md#what-it-needs-from-a-machine)).
- **Evidence:** decisions of [November 2](DECISIONS.md#2026-11-02) and [November 30](DECISIONS.md#2026-11-30), [the ensembles](../reports/ensemble_delta_ens2-siglip2-dinov2-s13.json), [the larger networks](../reports/probe_vitl_gate.json), [model card, section 1](../reports/MODEL_CARD.md#1-what-it-is).

### It says when it isn't sure
- **Instead of:** answering every photo, or asking Claude about the unsure ones.
- **Why:** the floor of 0.78 was set so that, with 95% confidence, at least 90% of the confident answers would be right. Asking Claude was measured in the one test run, on 1,020 photos, and was no better: 78.4% right, against 79.8% for the model alone.
- **Cost:** on the test photos the model answered 68.6% by itself, and the resident has to pick for the rest. The promise also came up a little short there: the lower bound was 88.5%, not 90%. The floor wasn't moved after the test.
- **Evidence:** [decision](DECISIONS.md#2026-12-02), [test results](../reports/final_eval.json) (`without_geo_prior.selective`, `subset_1020`).

### Outside San Francisco, contacts come from our files and not from Claude
This part is built but not in use, because reports are off outside San Francisco.
- **Instead of:** letting Claude write web addresses and phone numbers, and checking them against a list.
- **Why:** three rounds of review each found new ways past that check, such as look-alike host names, hidden characters and numbers spelled with letters. Now the filing name, link and phone number come from the city's pack, and an answer that contains anything like a web address or a phone number is thrown away.
- **Cost:** it's thrown away even when the address in it was right, and the resident then gets the details to copy instead of a report. **San Francisco has no such check,** so a web address or phone number can appear in a report there ([#252](https://github.com/dhruvsood12/snap311/issues/252)). There, only the agency's name is taken from our own list.
- **Evidence:** [decision](DECISIONS.md#2026-12-18), [its tests](../serve/tests/test_report_contacts.py).

### Each city's data has its own adapter
- **What they have in common:** one small interface ([base.py](../serve/cities/base.py)). An adapter never raises an error: when it can't look, it answers "not checked".
- **What differs:** almost everything else ([the three sources](#three-cities-three-sources)). Los Angeles's location column is empty, for example, so its adapter searches by two other columns ([decision](DECISIONS.md#2026-12-17)).
- **Why San Francisco and Los Angeles have separate request slots:** so that a slow or flooded city never holds up the other ([serve/README.md](../serve/README.md), [tests](../serve/tests/test_context_lanes.py)).
- **Cost:** a new city needs an adapter, a pack, and a measured check of each category. Los Angeles also needs a new dataset every year, and on December 23, 2026 the 2027 one wasn't out ([#240](https://github.com/dhruvsood12/snap311/issues/240)).

### The map never has the exact location
- **Instead of:** storing the exact point and address, as v1.0 did, or keeping a finer point in private to group reports.
- **Why:** Dhruv chose rounded points and no encampments for the public map. The private point was built and then taken out: in review, someone who added reports around a hidden one and watched which of them joined it could find it more exactly than the map showed ([#160](https://github.com/dhruvsood12/snap311/pull/160)).
- **Cost:** grouping sees only rounded points, so it is coarse. Reports of one kind within 160 m share a pin, though they can be different problems. The map is also live, so anyone watching sees each new entry within seconds. Dhruv chose that over a delay.
- **Evidence:** decisions of [December 17](DECISIONS.md#2026-12-17) and [December 19](DECISIONS.md#2026-12-19), [the test that replays the attack](../convex/tests/locationOracle.test.ts).

### What's added to the map goes through our server
[SECURITY.md](../SECURITY.md#not-protected-yet) says whether the live map runs this yet.
- **Instead of:** the app writing straight to the map, with an identity for each install, limits by IP address in Convex, Apple's or Google's app checks, or tighter limits.
- **Why:** the map's address is in every copy of the app. A script that had it could add pins too, and use up the one limit that everyone shared ([#251](https://github.com/dhruvsood12/snap311/issues/251)). A script can make itself new identities. Convex gives no caller address that can be trusted. The app checks don't work in Expo Go. Tighter limits still let one script lock everyone out ([#323](https://github.com/dhruvsood12/snap311/pull/323)).
- **Cost:** adding to the map needs our server, though looking at it doesn't. The limits are counted in memory, so a restart clears them. There is still no sign-in, so a script that calls our server can add false pins within the limits.
- **Evidence:** the tests of [our server](../serve/tests/test_map_write.py) and of [the map](../convex/tests/mapWrites.test.ts).

### What fails closed, and what fails open
Closed means that the step stops. Open means that the rest goes on without it.

| When | What happens |
|---|---|
| A city lookup fails, is slow or finds no free slot | **Open.** The answer says that it wasn't checked, and the resident can go on. An empty list is never read as "none nearby" ([citydata.py](../serve/citydata.py)) |
| No name is found for the area near a map entry | **Open.** The entry is saved without one |
| The boundary file is missing | **Closed** outside the box around San Francisco: no city is asked and no report is written ([tests](../serve/tests/test_no_boundary_file.py)) |
| The city's report writer isn't switched on | **Closed,** before Claude or the city is called ([tests](../serve/tests/test_report_wiring.py)) |
| Claude refuses, fails or is slow, or the server has no key or a wrong setting for it | **Closed.** `/report` answers 503, and the app offers the details to copy |
| The server has no key for the map | **Closed.** Nothing is added, and the map can still be read |
| A request comes in under a host name the server doesn't know | **Closed,** with a 421. So another website can't reach the API by pointing its name here ([hostcheck.py](../serve/hostcheck.py)) |
| The server is started without `CLASSIFIER=model` | **Open, and it shouldn't be.** It serves made-up categories, and the result screen doesn't mark them ([#315](https://github.com/dhruvsood12/snap311/issues/315)) |

## Measuring accuracy in Los Angeles and San Diego
The model learned from photos that residents attached to San Francisco 311 cases. The Los Angeles and San Diego records Fixline reads have no photo column ([Los Angeles](evidence/v2/la_mapping_check.json), under `datasets`; [San Diego](evidence/v2/sd_mapping_check.json), under `columns`), so there is nothing labelled to score against.

An honest number would need a field study: new photos taken on the streets of each city, each labelled with that city's request type by someone who hasn't seen the model's answer. It would need enough photos per category to say anything; the San Francisco test had 257 or 258 of each (`reports/final_eval.json`: `without_geo_prior.per_class`). The photos and the scoring rules would have to be fixed and logged before the model saw one. No such study is planned yet.

Retraining is separate work. It goes ahead only if a learning curve on today's photos is still rising, and it needs a new sealed test set ([decision](DECISIONS.md#2026-12-17)).
