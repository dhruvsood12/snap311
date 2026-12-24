# Fixline: architecture

One page on how Fixline is put together, checked against the code at `c683603` (December 23, 2026). For what a resident sees and how to run it, read the [overview](OVERVIEW.md).

## The parts
| Part | What it does | Where |
|---|---|---|
| App | Takes the photo, finds the location, shows the result. Expo and React Native, for iOS and Android | [mobile/src](../mobile/src) |
| API | One FastAPI process: `/classify`, `/context`, `/jurisdiction`, `/report` and `/health` | [serve/app.py](../serve/app.py) |
| Image model | Averages the probabilities of two fine-tuned networks and says when it isn't sure | [ml/infer.py](../ml/infer.py), [serve/classifier.py](../serve/classifier.py) |
| Jurisdiction resolver | Places a point in a city or county, offline, from one Census boundary file | [serve/geo/resolver.py](../serve/geo/resolver.py) |
| City packs | One JSON file per city: its request types, its links and the problems it has no matching type for | [contracts/jurisdictions](../contracts/jurisdictions) |
| City adapters | Look up open reports and usual fix times, one adapter per city | [serve/cities](../serve/cities) |
| Report writer | Builds the prompt, calls Claude and checks the answer against a schema | [serve/claude_report.py](../serve/claude_report.py) |
| Live map | Stores what residents choose to share, and serves the public view. Convex functions | [convex/functions](../convex/functions) |

```mermaid
flowchart TD
  accTitle: What runs where, and what is sent
  accDescr: The app on the phone sends the photo and location to the image model on Fixline's server, the category and location to the part that finds the city and its data, and, after Write my report, the report's details to the report writer. The server sends the location and the kind of problem to San Francisco's or Los Angeles's open data, and, in San Francisco only, the photo, address and note to Claude. Only after Add to map or +1 does the app send anything for the public live map. It goes to the server, which passes it on, with the location rounded and never the photo. The app reads the map's pins and counts straight from Convex.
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
  Writer -->|"photo, address, note"| Claude
  App -.->|"after Add to map or +1,<br/>never the photo"| Saves
  Saves -.-> Convex
  Convex -.->|"pins and counts"| App
```

The arrows name the main things sent. The picture leaves out San Diego's open data, which the server downloads once a day without sending anything about a resident, and Apple or Google, which turn a location into an address. [Trust boundaries](#trust-boundaries) has the full list.

The JSON schemas in [contracts](../contracts/README.md) define the messages between the app and the API, and the [contract tests](../serve/tests/test_contracts.py) check the API's answers against them.

## One photo, start to finish
1. **Location.** The app reads it from the photo, the phone or a typed address. It checks the point against its own outlines of the three cities ([place.ts](../mobile/src/place.ts)), and Identify stays off outside them.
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
| Convex, which runs the live map | The phone's IP address whenever the app connects to the map to show it. Only after Add to map: the fields below, from our server, not the phone. The app rounds the point to three decimals ([mapWrite.ts](../mobile/src/mapWrite.ts)), and our server checks the fields and rounds the point again ([mapwrite.py](../serve/mapwrite.py)) before it passes them on | The photo, note, address and report text, and the IP address of whoever added the entry |

The Anthropic key stays on the server. The server sends it only to Anthropic's own address, or to this computer in a test, and follows no redirect ([serve/overrides.py](../serve/overrides.py)). The [privacy policy](PRIVACY.md) says the same to residents, with the code behind each sentence.

The server needs its boundary file to tell the cities apart, so `scripts/fetch_boundaries.sh` is a required step for Los Angeles and San Diego. Without the file, it asks DataSF only about points inside a box around San Francisco and sends any other point to no city ([serve/README.md](../serve/README.md)).

## What the public map stores
- **Stored:** the category and agency, the point rounded to three decimals (about 100 m), how the location was found, the report's language, how the category was chosen (the model's top guess and confidence, the resident's pick, whether Claude agreed, and the model version), the number of open city reports nearby, the time, a +1 count and, if one was found, the name of the area near the point. Our server finds that name ([area_name.py](../serve/area_name.py)), only for the cities `MAP_AREA_CITIES` turns on, and the map checks it again ([areaName.ts](../convex/functions/areaName.ts)).
- **Shown to anyone:** the category, its work group, the rounded point, the day, the +1 count, when one is stored, the area name, and a demo mark on an entry we made up ([publicReport](../convex/functions/reports.ts)). There is a city field too, but the app doesn't fill it yet.
- **Refused or dropped:** encampment reports are refused. An address or a title is dropped if one is sent.
- **Kept for:** 90 days. Older entries are hidden, and a daily job deletes them ([crons.ts](../convex/functions/crons.ts)). The deletion is on for the live map ([STATUS](STATUS.md#live)) and off by default in a fresh copy (`RETENTION_ENABLED`).

The map's write routes on the API have no sign-in, so anyone who can reach the API can add a false pin, within its limits. That and the other open gaps are in [SECURITY.md](../SECURITY.md#not-protected-yet).

## Measuring accuracy in Los Angeles and San Diego
The model learned from photos that residents attached to San Francisco 311 cases. The Los Angeles and San Diego records Fixline reads have no photo column ([Los Angeles](evidence/v2/la_mapping_check.json), under `datasets`; [San Diego](evidence/v2/sd_mapping_check.json), under `columns`), so there is nothing labelled to score against.

An honest number would need a field study: new photos taken on the streets of each city, each labelled with that city's request type by someone who hasn't seen the model's answer. It would need enough photos per category to say anything; the San Francisco test had 257 or 258 of each (`reports/final_eval.json`: `without_geo_prior.per_class`). The photos and the scoring rules would have to be fixed and logged before the model saw one. No such study is planned yet.

Retraining is separate work. It goes ahead only if a learning curve on today's photos is still rising, and it needs a new sealed test set ([decision](DECISIONS.md#2026-12-17)).
