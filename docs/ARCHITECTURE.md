# Fixline: architecture

How Fixline is put together, checked against the code at `e263803` (December 24, 2026), and at `aedb58a` for the last two rows of [What fails closed](#what-fails-closed-and-what-fails-open). Places outside San Francisco, Los Angeles and San Diego are in v2.0.2 and not in v2.0.1, and what this page says about them was checked at `3661b0c`. The row about an emergency in that table came with [#339](https://github.com/dhruvsood12/snap311/issues/339), in v2.0.3. The reasons and the costs are under [Why it's built this way](#why-its-built-this-way). What a resident sees and how to run it are in the [overview](OVERVIEW.md).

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

```mermaid
flowchart TD
  accTitle: What runs where, and what is sent
  accDescr: The app on the phone sends the photo and location to the image model on Fixline's server, the category and location to the part that finds the city and its data, and, after Write my report, the report's details to the report writer. The server sends the location and the kind of problem to San Francisco's or Los Angeles's open data, and, in San Francisco only, the photo, location, address and note to Claude. Only after Add to map or +1 does the app send anything for the public live map. It goes to the server, which passes it on, with the location rounded and never the photo. The app reads the map's pins and counts straight from Convex.
  subgraph phone["The phone"]
    App["App<br/>React Native"]
  end
  subgraph server["Fixline's server"]
    Model["Image model<br/>names the problem"]
    Router["Resolver, packs, adapters<br/>find the city and its data"]
    Writer["Report writer<br/>checks Claude's answer"]
    Saves["Map saves<br/>rounds and limits them"]
  end
  subgraph outside["Outside services"]
    Data["City open data<br/>San Francisco, Los Angeles"]
    Claude["Claude<br/>San Francisco only"]
    Convex["Public live map<br/>Convex"]
  end
  App -->|"photo, location"| Model
  App -->|"category, location"| Router
  App -->|"after Write my report"| Writer
  Router -->|"location, kind of problem"| Data
  Writer -->|"photo, location, note"| Claude
  App -.->|"after Add to map or +1,<br/>never the photo"| Saves
  Saves -.-> Convex
  Convex -.->|"pins and counts"| App
```

The arrows name the main things sent. The picture leaves out San Diego's open data, which the server downloads once a day without sending anything about a resident, and Apple or Google, which turn a location into an address. [Trust boundaries](#trust-boundaries) has the full list.

The JSON schemas in [contracts](../contracts/README.md) define the messages between the app and the API, and the [contract tests](../serve/tests/test_contracts.py) check the API's answers against them.

## One photo, start to finish
1. **Location.** It comes from the photo, the phone or a typed address. The app checks it against its own outlines of San Francisco, Los Angeles and San Diego and a rough one of California ([place.ts](../mobile/src/place.ts)). Any point in California can go on. Outside the state, Identify stays off.
2. **Category.** The app sends the photo, shrunk to at most 1280 pixels on its longest side, to `/classify`, with the location, which the model ignores. The answer is the top three of 17 categories. Below a confidence floor of 0.78 it says it isn't sure, and the resident picks.
3. **City.** The app sends the category and the point to `/context`. The resolver decides which city or county the point is in, whatever the app thought. Until it answers, the app goes by its own outlines: it names San Francisco, Los Angeles or San Diego for a point inside that city's outline, and anywhere else it says that it's finding the place. If no answer comes, a point inside one of the three keeps its city, and the app says that the check failed. Anywhere else, it says that it couldn't find the city or county. Both offer another try. An address that couldn't be placed on the map skips this step. It counts as San Francisco, because the resident has confirmed that it is there. Right at a city's line, the app or the resolver can still be wrong ([known limits](OVERVIEW.md#known-limits)).
4. **Nearby reports.** In San Francisco, Los Angeles and San Diego, that city's adapter looks for open reports nearby and for the usual fix time, and its pack adds the request type and the filing link. Anywhere else in California, no city is asked. The answer has the name of the city or county, and the app shows it with the details to copy and, for 12 places, a link to a report page that someone has read.
5. **Report.** `/report` resolves the city again from the point. In San Francisco it calls Claude, which returns the report, an English copy, a second opinion on the category and an emergency flag. The agency name is copied from the category list, never taken from Claude, and the answer names the Claude model that wrote it. Before the answer leaves the server, the filter (`filter_sf_report`) takes out every web address and phone number it finds in the text, except sf311.org, 311 and 911, and leaves a note. Where it can't tell a contact from a word, "[text removed]" replaces the whole title, description or next steps. In an emergency nothing is cut: a text with a contact in it is replaced as a whole by fixed words. Anywhere else it answers "not yet available" before it calls Claude or a city.
   - An answer that flags a danger always shows the Call 911 card while that photo's result is open, even if the resident has since opened the category list, chosen another category or retried the check ([#304](https://github.com/dhruvsood12/snap311/issues/304)). If the result isn't on screen when the warning arrives, the phone's own alert gives it instead ([lateWarning.ts](../mobile/src/lateWarning.ts)). A warning can still be missed if Fixline is closed or in the background, and in a few rare cases while it's open ([STATUS](STATUS.md#known-limitations)).
6. **Filing.** The resident copies the text and files it with the city or county. In San Francisco, Los Angeles and San Diego, the app links to the city's site. In 12 other places, it links to a report page. No code in this repository sends a report to a city.
7. **Map.** Add to map comes after a written report, but never for an emergency, an encampment or something that isn't a city issue. The save, and any +1, goes to `/map/save` or `/map/confirm`, and only the server can write to Convex. The server takes a save only where `/report` would write a report, by the same function (`_report_decision` in [app.py](../serve/app.py)). v2.0.2 and earlier don't have that check ([#354](https://github.com/dhruvsood12/snap311/issues/354)).

## Three cities, three sources
| City | Open reports come from | Usual fix time comes from |
|---|---|---|
| San Francisco | DataSF, asked live | DataSF, last 12 months, cached on the server |
| Los Angeles | MyLA311 cases on data.lacity.org, asked live | The same dataset, which holds 2026 only, cached on the server |
| San Diego | A copy of the Get It Done open requests, downloaded once a day | A 12-month snapshot kept in the repository |

Each category was measured before it was switched on: [Los Angeles](evidence/v2/la_tiers.md), [San Diego](evidence/v2/sd_tiers.md).

Anywhere else in California there is no source, so nothing is looked up. One more pack lists links for some of those places, and a phone number for three. The server sends a link only when someone has read the page and written down which problems it names (`takes` in [ca_generic.json](../contracts/jurisdictions/ca_generic.json)). The other links stay on the server, because nobody has written down what each one is for. So do the phone numbers, which the app doesn't show (`answer_filing` in [context.py](../serve/context.py)).

## Trust boundaries
| Who | What they get | What they don't get |
|---|---|---|
| Fixline's server | The photo, location, note, language and choices, and the phone's IP address. After Add to map or +1, the map fields below, which it passes on to Convex. It holds them only while it answers, apart from request counts it keeps in memory by IP address | A name, an email address or an account. The app asks for none |
| A tunnel service such as Cloudflare, only if one carries traffic between the app and the server | That traffic, both ways, and the phone's IP address | What the app reads from Convex and what it sends to Apple or Google, which don't go through the server |
| Anthropic, only after Write my report, in San Francisco | The photo, address, location to about 1 m, note, language, the model's guesses, the resident's choice and what the city lookup found | The phone's IP address |
| DataSF, for points in San Francisco | The point and the kind of problem | The photo, the note and the IP address |
| The Los Angeles data service, for points in Los Angeles | A box about 75 m each way around the point, and the kind of problem | The photo, the note and the IP address |
| The San Diego data service | Nothing about the resident. The server searches its own copy | Everything |
| Any other city or county in California | Nothing. The server finds its name in its own copy of a public boundary map | Everything |
| Apple or Google, through the phone | The location or typed address, to turn one into the other, and the map area on screen | The photo and the note |
| Convex, which runs the live map | The phone's IP address whenever the app connects to the map to show it. After Add to map, the fields below; after +1, which entry it is. Both come from our server, not the phone, with a random number that marks a repeat. The app rounds the point to three decimals ([mapWrite.ts](../mobile/src/mapWrite.ts)), and our server checks the fields and rounds the point again ([mapwrite.py](../serve/mapwrite.py)) before it passes them on | The photo, note, address and report text, and the IP address of whoever added the entry |

The Anthropic key stays on the server. The server sends it only to Anthropic's own address, or to this computer in a test, and follows no redirect ([serve/overrides.py](../serve/overrides.py)). The [privacy policy](PRIVACY.md) says the same to residents, with the code behind each sentence.

## What the public map stores
The live map has run this since December 24, 2026.

- **Stored:** the category and agency, the point rounded to three decimals (about 100 m), how the location was found, the report's language, how the category was chosen (the model's top guess and confidence, the resident's pick, whether Claude agreed, and the model version), the number of open city reports nearby, the time, a +1 count and, if one was found, the name of the area near the point. Our server finds that name ([area_name.py](../serve/area_name.py)), only for the cities `MAP_AREA_CITIES` turns on, and the map checks it again ([areaName.ts](../convex/functions/areaName.ts)). Only San Diego can be turned on today, and only San Francisco reports can be added to the map, so no report added in the app has a name yet ([#306](https://github.com/dhruvsood12/snap311/issues/306)).
- **Shown to anyone:** the category, its work group, the rounded point, the day, the +1 count, a demo mark on an entry we made up and, when one is stored, the area name ([publicReport](../convex/functions/reports.ts)). There is a city field too, but the app doesn't fill it yet.
- **Refused or dropped:** encampment reports are refused, and so are a save that claims to be one of our demos and, from v2.0.3 on, one from a place where no report can be written. An address or a title is dropped if one is sent.
- **Kept for 90 days:** the entries. Older ones are hidden, and a daily job deletes them ([crons.ts](../convex/functions/crons.ts)). The demo reports, which we made up, stay ([#343](https://github.com/dhruvsood12/snap311/issues/343)). The deletion is on for the live map ([STATUS](STATUS.md#live)) and off by default in a fresh copy (`RETENTION_ENABLED`).
- **Kept for about a day:** a receipt of each save and +1, with its random number, the entry and, for a +1, the new count ([mapWrites.ts](../convex/functions/mapWrites.ts)). With it, a repeat after a timeout counts once. It doesn't say who tapped.

## Why it's built this way
Each choice, what it was weighed against, and what it costs. Only reasons that are on record are given. Accuracy figures are from validation photos unless they say "test".

### The category comes from the photo alone
- **Instead of:** letting the location count too.
- **Why:** at its best, that gained [0.0005 in macro-F1](../reports/geoprior_delta_ens2-siglip2-dinov2-s13.json) (95% CI -0.0047 to 0.0064), which isn't measurable ([decision](DECISIONS.md#2026-11-01)).
- **Cost:** [location alone](evidence/location_signal.json) is right 16.3% of the time, against 5.9% by chance. That goes unused.

### Two networks, averaged
- **Instead of:** one, [three or four](../reports/ensemble_delta_ens2-siglip2-dinov2-s13.json), or [larger ones](../reports/probe_vitl_gate.json).
- **Why:** one scored lower. Three and four gained 0.0022 and 0.0018 in macro-F1, which isn't measurable ([decision](DECISIONS.md#2026-11-02)). Two larger ones, first tried without fine-tuning, had to beat their smaller versions by 0.02, a bar set beforehand. The closer one missed it by 0.00075, so neither was fine-tuned ([decision](DECISIONS.md#2026-11-30)).
- **Cost:** three had the right category in their top three more often, by 0.0087.

### It says when it isn't sure
- **Instead of:** answering every photo.
- **Why:** a confident wrong answer can send a report to the wrong place. The floor of 0.78 was set on validation photos so that, with 95% confidence, at least 90% of the confident answers would be right ([model card, section 4](../reports/MODEL_CARD.md#4-evaluation-protocol)).
- **Cost:** on the [test photos](../reports/final_eval.json) it answered 68.6% by itself, and that lower bound was 88.5%, not 90%.
- **Checked later:** on 1,020 of them, asking Claude about the unsure ones scored 78.4%, against 79.8% for the model alone. Nothing was changed because of it.

### Outside San Francisco, contacts come from our files and not from Claude
This part is built but not in use, because reports are off outside San Francisco.
- **Instead of:** letting Claude write web addresses and phone numbers, and checking them against a list.
- **Why:** three rounds of review each found new ways past that check, such as look-alike host names and hidden characters. Now contacts come from the city's pack, and an answer with anything like a web address or a phone number is thrown away, unless it warns of an emergency.
- **Cost:** it's thrown away even when the address was right, and the resident gets the details to copy instead of a report. **A San Francisco report is never thrown away over a contact:** the contact is cut, except sf311.org, 311 and 911. Where Fixline can't tell a contact from a word, "[text removed]" replaces the whole title, description or next steps. An emergency gets fixed words instead, there and in Los Angeles and San Diego ([#252](https://github.com/dhruvsood12/snap311/issues/252), [#339](https://github.com/dhruvsood12/snap311/issues/339)). Releases before v2.0.1 have no such filter for San Francisco.
- **Evidence:** [decision](DECISIONS.md#2026-12-18), [its tests](../serve/tests/test_report_contacts.py).

### Each city's data has its own adapter
No alternative is on record.
- **What differs:** the sources ([table](#three-cities-three-sources)). Los Angeles's location column is empty, for example, so its adapter searches by two other columns ([decision](DECISIONS.md#2026-12-17)). San Francisco and Los Angeles also have their own request slots, so that a slow or flooded city never holds up the other ([tests](../serve/tests/test_context_lanes.py)).
- **Cost:** a new city needs an adapter, a pack and a measured check of each category. Los Angeles also needs a new dataset every year, and on December 23, 2026 the 2027 one wasn't out ([#240](https://github.com/dhruvsood12/snap311/issues/240)). Until Fixline has it, the check reads last year's records through January 30, asks nothing from January 31, and never says that nothing is open ([decision](DECISIONS.md#2026-12-27)). v2.0.2 and earlier don't have this.

### The map never has the exact location
- **Instead of:** storing the exact point and address, as v1.0 did, or keeping a finer point in private to group reports.
- **Why:** Dhruv chose rounded points for the public map. The private point was built, then taken out: by adding reports around a hidden one and watching which joined it, a reviewer could find it more exactly than the map showed ([commit](https://github.com/dhruvsood12/snap311/commit/9e56adc9c1ce5124a8ced6f6ad8534fc480ffaf0)).
- **Cost:** residents' reports of one kind within 160 m share a pin, though they can be different problems. The map is also live, so anyone watching sees each new entry within seconds. Dhruv chose that over a delay.
- **Evidence:** decisions of [December 17](DECISIONS.md#2026-12-17) and [December 19](DECISIONS.md#2026-12-19), [the test that replays the attack](../convex/tests/locationOracle.test.ts).

### What's added to the map goes through our server
- **Why:** the map's address is in every copy of the app. Until December 24, 2026, that was enough to write to the map, so a script could add false pins and use up the one limit that everyone shared.
- **Cost:** adding to the map needs our server. Its limits are in memory, so a restart clears them. Many callers together can still use them up for everyone. There is no sign-in, so a script can add false pins within them, though from v2.0.3 on only where a report can be written. The other open gaps are in [SECURITY.md](../SECURITY.md#not-protected-yet).
- **The alternatives, and the rest:** [decision](DECISIONS.md#the-maps-writes-go-through-our-server), [tests](../serve/tests/test_map_write.py).

### What fails closed, and what fails open
Closed means that the step stops. Open means that the rest goes on without it.

| When | What happens |
|---|---|
| A city lookup fails, is slow or finds no free slot | **Open.** The answer says that it wasn't checked, so its empty list is never read as "none nearby", and the resident can go on ([citydata.py](../serve/citydata.py)) |
| No name is found for the area near a map entry | **Open.** The entry is saved without one |
| The boundary file is missing (`scripts/fetch_boundaries.sh` gets it) | **Closed** outside the box around San Francisco: no city is asked, no report is written and nothing is added to the map ([tests](../serve/tests/test_no_boundary_file.py), [the map's](../serve/tests/test_map_place.py)). **Open** inside it: DataSF is still asked, and the server still writes a report or adds to the map if it's asked to, for the strips of neighboring cities in it too. The app drops such an answer for a point outside San Francisco's outline, and offers no report there |
| The city's report writer isn't switched on | **Closed,** before Claude or the city is called ([tests](../serve/tests/test_report_wiring.py)) |
| Claude refuses, fails or is slow, or the server has no key or a wrong setting for it | **Closed.** `/report` answers 503, and the app offers the details to copy |
| Claude's answer is whole and warns of an emergency, and a check or anything else on the server fails after it | **Open.** `/report` sends the warning all the same, with fixed words for each text that can't be shown ([tests](../serve/tests/test_report_emergency.py)). v2.0.2 and earlier: **closed** |
| The server has no key for the map | **Closed.** Nothing is added, and the map can still be read |
| A request comes in under a host name the server doesn't know | **Closed,** with a 421. So another website can't reach the API by pointing its name here ([hostcheck.py](../serve/hostcheck.py)) |
| A browser says that another website sent the request | **Closed,** with a 403 before anything runs ([tests](../serve/tests/test_other_site.py)). **Open** for `/context` and `/jurisdiction` on an `http` address other than the computer's own, where a browser doesn't say so |
| The server is started without a valid `CLASSIFIER` setting | **Closed.** It doesn't start, and one line names the setting and its two values ([tests](../serve/tests/test_classifier_setting.py)). `CLASSIFIER=stub`, for development and tests, serves made-up categories, and the result screen doesn't mark them |

## Measuring accuracy in Los Angeles and San Diego
The model learned from photos that residents attached to San Francisco 311 cases. The Los Angeles and San Diego records Fixline reads have no photo column ([Los Angeles](evidence/v2/la_mapping_check.json), under `datasets`; [San Diego](evidence/v2/sd_mapping_check.json), under `columns`), so there is nothing labelled to score against.

An honest number would need a field study: new photos taken on the streets of each city, each labelled with that city's request type by someone who hasn't seen the model's answer. It would need enough photos per category to say anything; the San Francisco test had 257 or 258 of each (`reports/final_eval.json`: `without_geo_prior.per_class`). The photos and the scoring rules would have to be fixed and logged before the model saw one. No such study is planned yet.

Retraining is separate work. It goes ahead only if a learning curve on today's photos is still rising, and it needs a new sealed test set ([decision](DECISIONS.md#2026-12-17)).
