# Privacy Policy

Fixline, an independent project by Dhruv Sood

Last updated: January 2, 2027

In this policy, "we" means Dhruv Sood, who runs Fixline. It explains what Fixline collects, who receives it, how long it is kept and what you can do about it.

Fixline is a free app. You photograph a street problem. Fixline suggests what kind of problem it is and where to report it, and it can draft a report for you. You decide whether to file the report with your city. Fixline never files anything for you.

This policy covers the Fixline app and its server. It doesn't cover the websites and apps where you file a report, which have their own policies.

## The short version

- We don't sell your personal information. We don't use ads, analytics or tracking tools, and there are no accounts.
- Your photo and location go to our server so it can identify the problem, and your note goes too if you tap Write my report. The server doesn't keep them afterward.
- They go to Anthropic, which makes the AI Claude, only if you tap Write my report.
- Nothing goes on the live map unless you tap Add to map, and anyone can see what's on it.

## What we collect

- Photo: the photo you take or choose. The app sends a smaller copy, at most 1280 pixels on its longest side.
- Location: your phone's location, the location saved in a photo you choose, or an address you type. If you choose a photo from your library, the app reads the location and time saved in it, on your phone, to suggest where the problem is.
- Note: anything you type in the note box, up to 500 characters.
- Report language: the language you pick for the report.
- Your choices: for example, the category you pick, and whether you confirm that the problem matches an open city report.
- IP address: your phone's internet address. Every server your phone connects to sees it.

We never ask for your name, email address, phone number or contacts.

## Who receives what

This is everything that leaves your phone, and who receives it.

- Our server, when you tap Identify: the photo and the location. Then the kind of problem and the location, to look up city data. It also receives your IP address with every request.
- Our server, when you tap Write my report: the photo, the location and the street address shown in the app, your note, the report language, the suggested categories with their confidence, and the category you chose. The app adds lines to your note when they apply, such as an address you typed or that you confirmed a match with an open city report.
- Our server, when you tap Add to map: the kind of problem and its agency, the location rounded to about 100 meters and how it was found, the report's language, how the category was chosen, and how many open city reports were nearby, if that was checked. Our server passes this on to Convex, with the name of the area near that location, if one was found. The app doesn't send your photo, your note, the street address or the report text for this.
- Our server, when you tap +1 this report: which map entry it is. Our server passes that on to Convex.
- Anthropic, which makes Claude, only when you tap Write my report: our server sends the photo, the street address, the location to about 1 meter, your note, the report language, the suggested categories, your choice and the city data found nearby. Anthropic gets this from our server, not from your phone, so it does not get your IP address. For how long Anthropic keeps what we send, see How long we keep it.
- DataSF, San Francisco's open-data service: for a point in San Francisco, our server sends the location being checked and the kind of problem, to find similar open reports nearby and the nearest address in city records. DataSF does not get your photo, your note or your IP address.
- Los Angeles and San Diego open data: for a point in Los Angeles, our server sends a small area around it and the kind of problem to the city's open-data service, which publishes MyLA311 cases, to find similar open reports nearby. Los Angeles does not get your photo, your note or your IP address. For a point in San Diego, our server searches its own daily copy of the city's public Get It Done file, so nothing about you is sent. For a point anywhere else in California, nothing is sent to a city. Our server finds the city or county from its own copy of a public boundary map.
- Convex, which runs the live map service: only what The live map, below, describes. Our server sends it what you add to the map, so Convex doesn't get your IP address with that. Convex does see your IP address when the app connects to the map to show it.
- Apple or Google, through your phone's geocoding service: your location, or the location saved in a photo, to find its street address. When you type an address, the app sends what you type, as you type. If you didn't name the city, it may also send it once for each city Fixline covers, with that city's name added. To find or check the address, the app may also send what you typed again with the full name of the city you named, a city's or county's name by itself, or a point the service found. On iPhone this is Apple's service. On Android it is the service your phone provides, usually Google's.
- Apple Maps on iPhone, or Google Maps on Android: the map area you look at, to draw the live map.
- A tunnel service, such as Cloudflare, may carry traffic between the app and our server. If one is used, it can see that traffic and your IP address.
- Expo: for now, Fixline runs inside Expo Go, an app made by Expo. Expo Go loads Fixline's code from a development server that we run. Fixline's own code sends nothing to Expo. Expo's policy covers Expo Go itself.

Nothing goes to your city's 311 service unless you file the report yourself. Fixline can open the city's or county's page for reporting problems for you. Some of these pages are run by another company. Once you file, the policy of the page you use applies.

## The live map

Nothing goes on the live map unless you tap Add to map after a report is written. When you do, the map service stores:

- the kind of problem and the agency that usually handles it
- the location the app used, rounded to about 100 meters
- the name of the area near that location, such as a neighborhood, if one was found
- how the location was found: your phone, the photo or an address you typed
- the report's language
- how the category was chosen: the app's top guess and its confidence, the category you picked, whether the written report agreed, and the model version
- how many open city reports were nearby, if that was checked
- the time it was added

It does not store your photo, your note, the report text, the street address or anything that names you.

When you tap +1 this report, the map service adds one to that entry's count. It does not record who tapped.

For about a day, the map service also keeps a short record of each Add to map and +1, so that a repeated request isn't counted twice. The record has a random number, the map entry and, for a +1, the new count. It doesn't say who tapped.

Anyone can see the map. The map service gives out only the kind of problem, the kind of city work it belongs to, the rounded location, the day it was added, the +1 count and, if one was found, the name of the area near it. Entries we made up to show how the map works are marked as demo.

The app doesn't offer to add encampment reports to the map, and the map service refuses them.

Map entries are hidden from the map after 90 days and deleted within about a day after that. The demo reports, which we made up, stay. To ask us to remove an entry, use the contact details below. Tell us the neighborhood or a rough area, the day and the kind of problem. Requests are public, so never give a street address. An entry doesn't say who added it.

## Your photo on your phone

- Fixline doesn't save photos to your photo library. Your original photo there is never changed or deleted.
- To send a photo, the app makes its own copies of it in the app's storage. After Fixline identifies the photo, the app deletes its copies when you leave the result screen, or at its next cleanup if a delete doesn't finish. It cleans up when it starts and each time you pick a photo.
- If the photo couldn't be identified, or you went back before a result, the app keeps one copy so you can try again. It deletes that copy when you pick your next photo or the next time the app starts.
- To find leftover copies, the app keeps a short list of their file names, not the photos themselves.
- This covers copies on your phone only. For copies sent to our server, Anthropic or others, see How long we keep it.

## How long we keep it

- Our server keeps your photo, location and note only while it answers your request. A large photo may sit in a temporary file during the request. None of them is saved after the answer.
- Our server keeps your IP address in memory to limit how many requests it answers from each address. Counters for written reports and for the live map are dropped after about a day without use, and others after about a minute, the next time the server checks. All of them are lost when the server restarts.
- Our server's log lines name the kind of problem and any errors. Location details are removed from logged web addresses. If the server's access log is turned on, it also records your IP address and which part of the server you used. There is no set schedule for deleting these logs.
- Map entries: see The live map, above.
- Anthropic, the city data services, Convex, Apple, Google, Expo and any tunnel service keep what they receive under their own policies. Links are at the end of this policy. We can't delete what they hold.
- Anthropic usually keeps what we send it for a report, and the report Claude writes, for about 30 days. Then it deletes them. If its automated safety checks flag something, it can keep that for up to 2 years, and approved Anthropic staff may read it. It can also keep data longer if the law requires. By default, Anthropic doesn't use any of this to train its AI.
- On your phone, Fixline keeps a marker that you've seen the welcome screens. It remembers the +1s you gave only until the app closes. A report you copy stays on your clipboard until you copy something else.

## What we don't do

- We don't sell your personal information.
- We don't share it for advertising.
- We don't use ads, analytics or tracking tools, and we don't build profiles.
- We don't file reports or contact the city for you.

Because we don't track you across apps or websites, a Do Not Track or Global Privacy Control signal doesn't change how Fixline works.

## Your choices

- Location access is optional. If you say no, you can type an address in California instead. Fixline needs a location or an address to route a report.
- Nothing goes to Anthropic unless you tap Write my report.
- Nothing goes on the live map unless you tap Add to map.
- You can turn off camera, photo and location access in your phone's settings. While Fixline runs inside Expo Go, these settings belong to Expo Go.

## Your California privacy rights

If you live in California, you have the right to:

- know what personal information we collect about you, where it comes from, why we use it and who receives it
- ask us to delete personal information we hold about you
- ask us to correct personal information about you that is wrong
- not be treated differently for using these rights

We don't sell your personal information, and we don't share it for advertising.

To make a request, use the contact details below. Someone you authorize can also make a request for you. Apart from the IP addresses described in How long we keep it, our server keeps nothing tied to you after your request, and map entries aren't linked to a person, so we may have nothing to find. If you ask about a map entry, tell us the neighborhood or a rough area, the day and the kind of problem. Requests are public, so never give a street address.

## Children

Fixline is not directed at children under 13, and we don't knowingly collect personal information from children under 13. If you believe a child under 13 has used Fixline, contact us, and we will delete what we can find.

## Protecting your information

- The key that lets our server use Claude stays on the server. It is never in the app.
- The server limits the size of each request and how many requests it answers from each IP address.
- No way of sending or storing data is completely safe, and we can't promise that yours will be.

## Changes to this policy

If this policy changes, we update this page and the date at the top.

## Contact

Fixline, an independent project by Dhruv Sood

To contact us, open an issue in the snap311 project on GitHub, where Fixline's code lives. You need a GitHub account to open one. Issues are public, so don't include personal information.

- snap311 issues on GitHub: https://github.com/dhruvsood12/snap311/issues

## Other companies' policies

- Anthropic privacy policy: https://www.anthropic.com/legal/privacy
- Convex privacy policy: https://www.convex.dev/legal/documents/privacy.html
- Apple privacy policy: https://www.apple.com/legal/privacy/
- Google privacy policy: https://policies.google.com/privacy
- Expo privacy policy: https://expo.dev/privacy
- Cloudflare privacy policy: https://www.cloudflare.com/privacypolicy/

---

## Notes for maintainers (not part of the policy)

- Everything above the rule is `PRIVACY` in `mobile/src/policyText.ts`, which the Privacy screen (`mobile/src/app/privacy.tsx`) shows. Change that file first, then copy the text here. `mobile/scripts/policy.test.mjs` fails if the two differ.
- This is draft text, not legal advice. A lawyer should review it before any app-store release.
- The contact is the repo's GitHub Issues page, Dhruv's decision on 2026-12-21; there is no email or phone. The repo has been public since December 31, 2026, so the link works for everybody.
- Checked against `main` at `de5826b` on 2026-12-19, which includes PR #205 (photo-cache 2) and PR #196 (class-only server logs, a validated `cf-connecting-ip`, and no redirects on the Claude client). The map statements were re-checked on 2026-12-21 against `convex/functions` at `5637288` (PR #160's map-privacy functions; `convex/` is unchanged from there to `043476e`). The map write statements (Add to map and +1 through our server, the day-long record and the map counters) were checked on 2026-12-23 against `convex/functions` at `222dd86` and `serve/mapwrite.py` (#251). The area-name statements were checked on 2026-12-24 against `convex/functions` at `213eaa4`, `serve/app.py`, `serve/mapwrite.py` and `serve/area_name.py` (#306). The demo-mark statements were checked on 2026-12-24 against `convex/functions` at `6f2f47f`, `serve/mapwrite.py` and the app's map files (#333). The line that the demo reports stay was checked on 2027-01-02 against `convex/functions` at `ba34103` (#343).
- The city lines, the contact and the date were re-checked on 2026-12-21 against `main` at `0d35287`, which includes PR #210 (the California gate: San Francisco, Los Angeles and San Diego) and PR #212. The date moved to December 23, 2026 with the Anthropic retention text, to December 24, 2026 with the live-map text and #226, to December 28, 2026 with the rest of California, and to January 2, 2027 with the demo reports that stay.
- The city lines (DataSF for a point in San Francisco; Los Angeles's small area; San Diego's daily copy, with nothing about you sent) assume the boundary file is loaded (no "no boundary file:" line at startup, `NO_BOUNDARIES_LINE` in `serve/app.py`). Without it, `/context` asks DataSF about points inside the app's v1 San Francisco box (`_in_v1_sf`) and sends any other point, Los Angeles and San Diego included, to no city (issue #222). The box isn't the city line: a point in the strips of neighbouring cities it takes in (Daly City, Brisbane, Oakland, Berkeley and Alameda, and unincorporated San Mateo County) would still go to DataSF.

### The one deploy-dependent section

"The live map" is `DEPLOY_DEPENDENT_MAP_SECTION` in `mobile/src/policyText.ts`, and `MAP_BACKEND_DESCRIBED` names the deployed commit it describes (`ba34103`). It is the only part of either document whose truth depends on the map backend deploy: what the map stores, how precise the stored location is, who can read it, and how long it stays. No other section mentions rounding or expiry, except the Add to map bullet in Who receives what, which describes the app's own rounding (`roundCoord` in `mobile/src/clusterMatch.ts`, which `saveBody` in `mobile/src/mapWrite.ts` uses), and the test enforces that. The section describes PR #160's functions as deployed, with its backfill run and `RETENTION_ENABLED` set to `true` on the deployment (`docs/V2-MUST-LAND.md` row 22), and #251's keyed write path (`convex/functions/http.ts` and `mapWrites.ts`) with #306's area name (`areaName.ts`), #333's demo mark (`publicReport` and `clusters` in `reports.ts`) and #343's demo reports that stay (`newestShown`, `hidden` and `expireOld` in `reports.ts`), which are deployed together with this text. If the deployed map functions change again, one commit replaces that section, this mirror and `MAP_BACKEND_DESCRIBED`, and keeps the removal sentence ("To ask us to remove an entry, ...") unchanged.

### Where each statement comes from

| Statement | Code |
|---|---|
| Smaller copy, at most 1280 px, JPEG | `mobile/src/photo.ts` (`MAX_SIDE`, `saveAsync` with `compress: 0.8`) |
| Library photos are read with their saved location and time | `mobile/src/app/(tabs)/index.tsx` (`LIBRARY_OPTIONS` with `exif: true`), `mobile/src/location.ts` (`exifCoordinates`, `photoLocation`) |
| Identify sends the photo and location | `mobile/src/api/http.ts` (`classify`: `image`, `lat`, `lng`), called from `mobile/src/app/result.tsx` |
| City data lookup sends the kind of problem and the location | `mobile/src/api/http.ts` (`context`: `label`, `lat`, `lng` in the query string) |
| Write my report sends photo, location, address, note, language, guesses and choice | `mobile/src/app/result.tsx` (`writeReport`, the `ReportRequest` and the `extras` lines added to the note) |
| The app works in California | `mobile/src/place.ts` (`placeFix` calls a point `outside` only when neither `PLACE_CITIES`, which lists `sf`, `la` and `sd`, nor `inCalifornia` holds it), `mobile/src/location.ts` (`geocodeAddress` sends the text as typed, then `cityTry` adds `<city>, CA` for the three cities the text didn't name. For a match elsewhere in California, it asks the same service for that point's city or county, and for the middle of that place by its name alone. It keeps no result outside California) |
| Anthropic receives the image, address, coordinates to 5 decimals, note, language, guesses, choice and city context | `serve/claude_report.py` (`build_messages`, `build_prompt`, `_fmt_classification`, `_fmt_context`); `serve/app.py` (`report` calls `write_report` with the San Francisco context) |
| Reports are written only in San Francisco for now | `serve/app.py` (`report` answers `report_unavailable`, not yet, for a point outside San Francisco before the key check, the rate limit, a city data call or a client, unless `_report_v2_open`); `serve/claude_report.py` (`v2_enabled` reads `REPORT_V2_CITIES`, empty by default); `docs/DECISIONS.md` (2026-12-19, Q4: Los Angeles and San Diego reports stay off until the new report writer passes its pre-registered test) |
| Anthropic is called by the server, with the server's key | `serve/claude_report.py` (`_client`, `_call`; server-side fallbacks stay inside Anthropic's models) |
| Anthropic usually keeps report data for about 30 days, keeps flagged data for up to 2 years, may let approved staff read what is flagged (Human Review is on by default for new workspaces; not checked for this account), and doesn't train on it by default | Anthropic's pages, read 2026-12-23: platform docs "API and data retention" and "Human Review and Access Transparency" (`platform.claude.com/docs/en/manage-claude/enterprise-frontier-safeguards/human-review-and-access-transparency`); privacy.claude.com articles 7996866, 7996868 and 15425996; support.claude.com article 15425695. Opus 5.5 deletes within 30 days and Opus 5.6 after at least 30, so the policy says "about". Safety scores (up to 7 years) are left out because they are Anthropic's ratings, not what the user sent. The 2 years for flagged data come from article 7996866 and from "Retention regardless of arrangement" in "API and data retention". That section names no model, although the same page lists Opus 5.6 as a Covered Model. Article 15425695 gives no figure, so re-check this when the report writer changes model, and check which models its server-side fallbacks can use. The two sources differ for Opus 5.5: "API and data retention" says conversation content "is not retained by default" outside Covered Models, and article 7996866 gives 30 days. The policy follows the longer one. |
| DataSF receives the point to 6 decimals and a category filter, for a point in San Francisco | `serve/citydata.py` (`nearby_open`, `nearest_address`, `_soql` with User-Agent `calhacks-snap311-context`); `serve/cities/sf.py` calls it |
| Los Angeles receives a box about 75 m around the point and a type filter, for a point in Los Angeles | `serve/cities/la.py` (`nearby_open`, `_soql` with User-Agent `snap311-la-context`); `serve/context.py` (`adapter_for` picks the city's adapter from the resolved point) |
| San Diego receives nothing about the user; the copy is refreshed daily | `serve/cities/sd.py` (`offline = True`; `warm` downloads the open-requests file; `context` reads the local index; `REFRESH_S` is a day) |
| Elsewhere in California, nothing is sent to a city, and our server finds the city or county from its own copy of a public boundary map | `serve/cities/generic.py` (`offline = True`, unchecked body); `serve/geo/resolver.py` (`resolve` reads `serve/cache/ca_boundaries.v1.geojson`, built from the Census Bureau's TIGER/Line places and counties); `serve/context.py` (`adapter_for`). It assumes the boundary file is loaded, as the note above says |
| Add to map sends our server the point rounded to about 100 meters and the stored fields, with no photo, note, address or report text | `mobile/src/mapWrite.ts` (`roundCoord`, from `mobile/src/clusterMatch.ts`, rounds to 3 decimals, as Convex's `roundCoord` does; `saveBody` keeps only the fields `/map/save` takes and leaves out `address` and `title_en`), `mobile/src/api/http.ts` (`mapSave` posts it to `/map/save`), called from `mobile/src/components/AddToMap.tsx` with `mapDraft` from `mobile/src/app/result.tsx`. `mobile/scripts/fixtures/mapSaveBody.json` is the exact body `saveBody` builds, and `serve/tests/test_map_write.py` posts it to the real routes |
| Our server passes the save on to Convex, rounded again, with the name of the area near that location if one was found, without your IP address | `serve/mapwrite.py` (`save_args` checks the shape, rounds with `_round` and drops `address` and `title_en`; once the save has passed the limits and the body checks and the map is set up, `with_area` adds `area` from `_map_area` in `serve/app.py`, which calls `area_name` in `serve/area_name.py` only for the cities `MAP_AREA_CITIES` turns on and `AREA_LOOKUP_DESCRIBED` allows, through `area_cities`; `_call` sends only those fields to the keyed HTTP action, with the server's key and no header about the caller) |
| The name of the area near the location, if one was found | `area_name` in `serve/area_name.py` (for San Diego, the `comm_plan_name` most of the nearest reports in the server's own copy of the city's file carry, so nothing is sent; no name when the lookup fails or takes over `TIMEOUT_S`), cleaned by `clean_area_name`; Convex checks it again (`git show 213eaa4:convex/functions/areaName.ts`, `cleanAreaName`, used by the HTTP action and `saveReport`) and stores it only when one is sent; `publicReport` gives it out only when one is stored |
| +1 sends only which map entry it is | `mobile/src/plusOneWrite.ts` (`sendPlusOne` sends `confirmBody` from `mobile/src/mapWrite.ts`: `id` and `request_id`), `mobile/src/api/http.ts` (`mapConfirm` posts it to `/map/confirm`); `serve/mapwrite.py` (`confirm_args` takes exactly `id` and `request_id`) |
| Convex sees your IP address when the app shows the map | `mobile/src/live.ts` (`ConvexReactClient` for the `listClusters` query); the app has no Convex mutation left (`mobile/scripts/card.test.mjs` checks that no `reports:save` or `reports:confirm` reference is in `mobile/src`) |
| The deployed map stores a point rounded to about 100 meters, with no address or title, and an area name only when one is sent | `git show 213eaa4:convex/functions/reports.ts` (`saveReport`, reached only through `mapWrites.save` and the keyed HTTP action, drops `address` and `title_en`, stores `roundCoord(lat)` and `roundCoord(lng)`, 3 decimals, and stores `area` only when one is sent and `cleanAreaName` accepts it) |
| The map service gives out only public fields | `git show 6f2f47f:convex/functions/reports.ts` (`listRecent` and `clusters` return `publicReport`: category, `authority_group`, `jurisdiction`, rounded point, `place`, Pacific `day`, `confirmations`, `area` only when one is stored, and the demo mark, `demo: true`, only on an entry whose `model_version` is `SEED_MODEL_VERSION`, with nothing else about `model_version`; a cluster adds its `_id`, count and first and last day, and `clusters` groups a demo entry only with demo entries, so a real report never joins a demo place). The app sends no `jurisdiction` yet (row 17), so `jurisdiction` and `place` are null |
| Entries we made up to show how the map works are marked as demo | `convex/functions/seed.ts` (`demo` inserts the 7 made-up entries with `model_version: SEED_MODEL_VERSION`, `demo-seed`); `git show 6f2f47f:convex/functions/reports.ts` (`publicReport` adds `demo: true` to those entries only). A save can't claim the mark: `mapWrites.save` refuses `SEED_MODEL_VERSION` (`reserved_model_version`), and so does `save_args` in `serve/mapwrite.py` (`RESERVED_MODEL_VERSIONS`). The app shows it on the card, the list row, the pin's name, the summary, the key and the rings (`placeDemo` in `mobile/src/mapPlace.ts`, the texts in `mobile/src/a11yText.ts`) |
| Earlier entries cleaned | `git show 5637288:convex/functions/backfill.ts` (`run` drops `address` and `title_en`, rounds the point and deletes rows outside `MAPPED`); it runs right after the deploy, before this section merges |
| +1 stores only a count, besides the day-long record below | `git show 213eaa4:convex/functions/reports.ts` (`confirmReport` patches `confirmations` and refuses a hidden entry); `writeLimits.ts` counts per minute with no IP |
| For about a day the map service keeps a record of each Add to map and +1: a random number, the map entry and, for a +1, the new count, and nothing about who tapped | `git show 213eaa4:convex/functions/mapWrites.ts` (`save` and `confirm` insert a `writeRequests` receipt with `request_id`, `kind`, `report` and, for a +1, `confirmations`, and answer a repeat from it; `expireRequests` deletes receipts older than `REQUEST_KEEP_MS`, a day); `convex/functions/crons.ts` runs `expireRequests` hourly; `convex/functions/schema.ts` (`writeRequests` has no caller field). The random number is made on the phone (`newRequestId` in `mobile/src/mapWrite.ts`, 16 random bytes) |
| Hidden after 90 days, deleted within about a day after that | `git show ba34103:convex/functions/reports.ts` (`newestMapped` reads only entries newer than `RETENTION_MS`, 90 days; `expireOld` deletes older ones when `RETENTION_ENABLED` is `true`); `convex/functions/crons.ts` runs `expireOld` daily at 11:00 UTC. `convex/tests/retention.test.ts` and `convex/tests/mapPrivacy.test.ts` hold that a real entry goes, also right beside a demo one |
| The demo reports, which we made up, stay | `git show ba34103:convex/functions/reports.ts` (`newestShown` adds the demo entries older than 90 days, from `demosPastRetention`; `hidden` and `expireOld` leave them alone). Only an entry whose `model_version` is exactly `SEED_MODEL_VERSION` counts as one, and a save can't claim that (the row on the demo mark, above) |
| Encampment reports are not offered for the map, and the map service refuses them | `mobile/src/mapSave.ts` (`NOT_MAPPED`, `onMap`), used for `mapped` in `mobile/src/app/result.tsx`; `git show 213eaa4:convex/functions/reports.ts` (`saveReport` throws `encampment_not_mapped`; `hidden` and `newestMapped` skip categories outside `MAPPED`) |
| Geocoding by Apple or the phone's service | `mobile/src/location.ts` (`reverseGeocodeAsync`, `geocodeAsync`; `cityTries` and `cityTry` send typed text again with the full name of a city it names, `lookUpFallback` looks up a city's name by itself, or a county's for a point in no city, and `placeOf` asks for the address of a point the first lookup returned); `mobile/src/components/AddressEntry.tsx` searches as you type |
| Fixline can open the city's or county's page for reporting problems, some of these pages are run by another company, and the policy of the page you use applies. The opening says the same: this policy doesn't cover the websites and apps where you file a report | `mobile/src/app/result.tsx` (`OpenSf311`, `OpenFiling` with `Linking.openURL`), and the 12 places with `takes` in `contracts/jurisdictions/ca_generic.json`. 2 of the 12 are counties, Sacramento and San Joaquin, so "your city's website" was too narrow. 3 of the 12 pages are on a company's site by their `web` address, those of Rancho Cucamonga (`survey123.arcgis.com`), Hayward (`app.govoutreach.com`) and San Joaquin County (`sjcdpw.public.311service.com`), so "the city's own policy applies" was wrong for them. Dhruv approved the words on 2026-12-28 (`docs/DECISIONS.md`) |
| Map tiles from Apple Maps or Google Maps | `mobile/src/app/(tabs)/map.tsx` (`MapView` with no `provider`) |
| Photo copies deleted when the flow ends, or at the next cleanup | `mobile/src/photo.ts` (`endFlow`, `discardPhoto`, `sweepPhotoCache`, journal `picked-photos.json`), `mobile/src/app/result.tsx` (`holdPhoto`, `endFlow`), `mobile/src/app/_layout.tsx` (sweep at start), from PR #194. `discardPhoto` swallows a failed delete. `sweepPhotoCache` runs at start and after each pick, and a journal entry stays until its delete succeeds |
| One copy kept after an error or a back-out, until the next pick or start | PR #194: only the resized copy is deleted then; the picker copy is swept at the next pick or cold start |
| The same on Android Expo Go, and the journal keeps file names | PR #205 (photo-cache 2, merged in `de5826b`): the `%` check applies only after the trusted `Paths.cache` prefix, and journal entries are bare `UUID.ext` names. The v2.0 RC pass at `a23cfc7` checked this in Expo Go on an Android emulator: no copies after leaving a result, one picker copy after a back-out, and none after a restart (`docs/evidence/v2/rc-pass/README.md`, item 1). The "Expo Go on Android" sentence was dropped after that. |
| Server keeps photo, location and note only during the request | `serve/app.py` (`classify` reads the upload into memory; nothing writes it to disk on purpose; the multipart parser may spool a large upload to a temporary file) |
| IP counters in memory | `serve/app.py` (`_client_ip`, `_client_key`, `_report_retry_after` keeps a day per client, `_rate_wait` drops idle buckets after a minute, `CLIENTS_MAX`); `serve/mapwrite.py` (`take` keeps each caller's map write times under the same `_client_key`, and drops a caller idle for `IDLE_S`, a day, at most every `SWEEP_EVERY_S`, on the next map write by anyone; `CALLERS_MAX`) |
| Logs | `serve/app.py` log lines carry labels and error classes; `serve/logfilter.py` replaces the query string of `/context`, `/jurisdiction` and `/classify` in uvicorn's lines; `serve/README.md` says to run with `--no-access-log` |
| On the phone | `mobile/src/welcomeStore.ts` (`welcome-seen`), `mobile/src/plusOnes.ts` (memory only), `expo-clipboard` in `mobile/src/app/result.tsx` |
| No ads or analytics libraries, no updates service | `mobile/package.json` dependencies; `mobile/app.json` has no `updates` block |

### Not confirmed from code

- Which tunnel, if any, carries traffic to the server in practice. `serve/README.md` names cloudflared as an example. The policy says "such as Cloudflare" and "if one is used".
- Whether the live server runs with the access log off. The policy describes both cases.
- What Expo Go itself collects. The policy says only that Fixline's code sends nothing to Expo and links Expo's policy.
- Which geocoding backend an Android phone uses. The policy says "usually Google's".
- The policy links were checked on 2026-12-17 in the earlier draft round, except Expo's, which was not checked. None were checked in the 2026-12-19 round, which had no network access.
- Whether this Anthropic account has standard data retention, Human Review on, or any opt-in to training. The policy describes Anthropic's defaults.
