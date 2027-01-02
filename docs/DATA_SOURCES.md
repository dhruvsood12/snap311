# Data sources

Fixline reads public open data published by California cities. It uses the data as published. No city endorses Fixline or checks what it shows.

This is draft text, not legal advice. A lawyer should review it before any app-store release.

The licence facts below were read from each city's own dataset page or catalog record on 2026-12-17, in the earlier draft round, and each URL was checked that day with `curl -sI -L --max-time 15`; its final status is in brackets. They were not re-checked in this round, which had no network access. Anything not confirmed on an official page is marked UNVERIFIED.

## Summary

| City | Dataset | Licence | Used by this version of the app |
|---|---|---|---|
| San Francisco | 311 Cases (DataSF) | Open Data Commons Public Domain Dedication and License (PDDL) 1.0 | Yes |
| Los Angeles | MyLA311 Cases 2026 | Creative Commons 1.0 Universal (CC0 1.0, Public Domain Dedication) | Yes |
| San Diego | Get It Done reports | Open Data Commons PDDL | Yes |
| Elsewhere | None | Not applicable | No city service is asked |

The app accepts locations in California: `placeFix` in `mobile/src/place.ts` takes a point in one of the three cities of `PLACE_CITIES` or inside its outline of the state, and `geocodeAddress` in `mobile/src/location.ts` keeps no result outside it. The server picks each point's city or county from the boundary file (`adapter_for` in `serve/context.py`), which was built from the Census Bureau's TIGER/Line places and counties (`scripts/build_boundaries.py`). Outside the three cities it asks no city.

Neither PDDL nor CC0 requires attribution. Fixline credits each city anyway, so people know where the data comes from. The About screen says "Data: DataSF 311 Cases, MyLA311 Cases and San Diego's Get It Done requests."

## San Francisco: 311 Cases (DataSF)

- **Dataset page:** https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6 [200]
- **API Fixline queries:** https://data.sf.gov/resource/vw6y-z8j6.json [200] (`OFFICIAL_API` in `serve/citydata.py`)
- **Catalog record:** https://data.sf.gov/api/views/vw6y-z8j6.json [200]. Its `license` field reads "Open Data Commons Public Domain Dedication and License", with a link to http://opendatacommons.org/licenses/pddl/1.0/.
- **Its attribution fields:** `attribution` "San Francisco 311", `attributionLink` http://www.sf311.org.
- **Licence text:** https://opendatacommons.org/licenses/pddl/1-0/ [200].
- **Terms of use:** https://sf.gov/reports/april-2017/datasf-terms-use [202, empty body to curl]. The content is UNVERIFIED. Search results describe a PDDL section, a no-warranty disclaimer and an indemnity.
- **What Fixline sends:** from its server, never from the phone. `nearby_open` sends the category's filter and `within_circle(point, lat, lng, 75)` with the point to 6 decimal places, to find open cases filed in the last 30 days. `nearest_address` sends `within_circle` with a 40 m radius, to find the nearest address in city records. Both are in `serve/citydata.py`. The User-Agent is `calhacks-snap311-context`, and the server's own app token is sent when one is set. The resident's photo, note and IP address are never sent.
- **When:** for each nearby check (`/context`), and again when the server writes a report (`report` in `serve/app.py` calls the San Francisco lookup for the report's point).
- **Area names for the live map, held back:** `serve/area_name.py` can find the name of the area near a map entry. `/map/save` calls it only for the cities `MAP_AREA_CITIES` turns on, none by default, and San Francisco stays off until the privacy policy describes it (`AREA_LOOKUP_DESCRIBED` in `serve/mapwrite.py`). It was also too slow when it was tried: on December 24, 2026 two test lookups took 2.01 s and 1.83 s, against a limit of 1.7 s ([decision](DECISIONS.md#2026-12-24)). Once it is on, the server will also send DataSF `within_circle` with the point rounded to 3 decimals, as the map stores it, first for the reports within 75 m and then for those within 300 m if fewer than five named ones are that close (the circles it asks for are 1 m wider, because DataSF may measure slightly differently). That is one or two queries for each save, within two seconds for both together. It asks only for `analysis_neighborhood` and the position of reports of every type, so the kind of problem is not in the query. Nothing about the point is kept after the answer.
- **Fix times:** computed from the dataset off the request path and cached on the server. A request never queries for them.

## Los Angeles: MyLA311

- **Dataset Fixline's server reads:** MyLA311 Cases 2026, https://data.lacity.org/d/2cy6-i7zn [200]. Its API is https://data.lacity.org/resource/2cy6-i7zn.json [200]. The pack (`contracts/jurisdictions/la.json`, `live_check`) names this dataset for both this year and history.
- **Earlier years:** the Socrata catalog lists yearly datasets for 2016 to 2025 with the same licence. Fixline doesn't read them.
- **Catalog record:** https://data.lacity.org/api/views/2cy6-i7zn.json [200]. Its `license` field reads "Creative Commons 1.0 Universal (Public Domain Dedication)", with a link to http://creativecommons.org/publicdomain/zero/1.0/legalcode.
- **Its attribution fields:** `attribution` "City of Los Angeles - Information Technology Agency", `attributionLink` https://myla311.lacity.gov.
- **Licence text:** https://creativecommons.org/publicdomain/zero/1.0/legalcode [200]. CC0 keeps trademark and patent rights with the City, so the MyLA311 name stays the City's.
- **Terms of use:** https://data.lacity.org/terms-of-use [200], dated May 2014. Data is provided "as is", and the City makes no warranty of its completeness or accuracy. Users may not misrepresent their affiliation with any person or entity.
- **What Fixline's server sends:** a box of about 75 m each way around the point, as `between` conditions on the latitude and longitude columns to 6 decimal places, plus the case type, status and date filters (`nearby_open` in `serve/cities/la.py`). The User-Agent is `snap311-la-context`, and the server's own app token is sent when one is set. The resident's photo, note and IP address are never sent.
- **When:** for each nearby check (`/context`) at a point the server places in Los Angeles. Reports are not written for Los Angeles yet, so `report` in `serve/app.py` answers not yet before any Los Angeles call.
- **Area names for the live map, held back:** off as in San Francisco, and once it is on, the same lookup with a box of about 75 m and then 300 m each way around the rounded point, and the column `locator_sr_neigborhood_council_1` (the city's spelling). It can take up to four queries for each save, because this year's dataset and last year's can each be tried at both distances. While the pack names one dataset for both, as it does now, it is one or two. The two-second limit covers all of them together. The kind of problem is not in the query, and nothing about the point is kept after the answer.

## San Diego: Get It Done

- **Dataset page:** "Reports of non-emergency problems submitted to Get It Done", https://data.sandiego.gov/datasets/get-it-done-reports/ [200].
- **Publisher:** Performance & Analytics, City of San Diego, updated daily, from the dataset page.
- **Licence:** the page's License link goes to https://opendefinition.org/licenses/odc-pddl/ [200], the Open Data Commons PDDL.
- **File Fixline's server downloads:** open requests, https://seshat.datasd.org/get_it_done_reports/get_it_done_requests_open_datasd.csv [200] (`live_check.file` in `contracts/jurisdictions/sd.json`). Fix times come from a file committed in the repo, `serve/cities/data/sd_fix_times.json`.
- **Terms of use:** https://data.sandiego.gov/help/guides/terms/ [200]. The data is "as is" and "subject to error". Users indemnify the City and have a duty to defend it.
- **Portal FAQ:** https://data.sandiego.gov/help/guides/faq/ [200] says there are no limits on use or redistribution of the data.
- **What Fixline sends:** nothing about the resident. The server downloads the whole file with a conditional GET (`_download` in `serve/cities/sd.py`, User-Agent `snap311-city-context`) and searches its own copy (`offline = True`; `context` reads the local index).
- **Area names for the live map:** `/map/save` calls `serve/area_name.py` for San Diego when `MAP_AREA_CITIES` turns it on, none by default. It reads the `comm_plan_name` column of the same file, so this sends nothing either.

## Training photos for Fixline's model

The model was trained on photos linked from San Francisco 311 Cases (`scripts/fetch_images.py` fetches them). The dataset is PDDL. Whether the PDDL also covers the photos residents attached to cases, which the dataset only links to, is UNVERIFIED and is a question for the lawyer's review.

## Where to file (destinations, not data)

These are links the app can open. Nothing is sent to them. Their names appear only as plain text (see `TRADEMARKS.md`).

| City | Destination | In this version of the app |
|---|---|---|
| San Francisco | SF311, https://sf311.org | Yes (`OpenSf311` in `mobile/src/app/result.tsx`) |
| Los Angeles | MyLA311, https://myla311.lacity.gov | Yes (`OpenFiling` in `mobile/src/app/result.tsx`, `CITY_SERVICES` in `mobile/src/cityService.ts`) |
| San Diego | Get It Done, https://www.sandiego.gov/get-it-done | Yes (`OpenFiling` in `mobile/src/app/result.tsx`, `CITY_SERVICES` in `mobile/src/cityService.ts`) |
| San Jose, Oakland, Rancho Cucamonga, Modesto, Moreno Valley, Ontario, Roseville, Hayward, Corona, Berkeley, and unincorporated San Joaquin and Sacramento counties | Each place's own report page, listed with `takes` in `contracts/jurisdictions/ca_generic.json` | Yes (`openReportPageLabel` in `mobile/src/filing.ts`) |
| Any other California city or county | None: the app shows the place's name | No |
| State highways | Caltrans Customer Service Request, https://csr.dot.ca.gov | No |

**The rule for a link outside the three cities:** someone opened the page, and the page itself names at least two kinds of street problem and offers a way to report online. The pack keeps the address the page ended on (`web`), the day it was read (`verified_on`) and which of four kinds it named (`takes`: pothole, streetlight, graffiti, dumping). A page may still turn down a kind it doesn't name, so the app never promises that it takes the resident's problem. When the category the resident picked isn't a kind the page named, the app asks them to check the page first (`pageNames` in `mobile/src/filing.ts`). `serve/tests/test_jurisdictions.py` fails for a new link or phone number without its record.

**To recheck:** pages move. Read these again before each release.
- **Last time: January 2, 2027, for v2.0.3,** each page opened once, nothing filled in. 11 of the 12 still name every kind that `takes` lists. Modesto's says "tagging" for graffiti. Hayward's couldn't be read: its address answered, but the page stayed at "Loading...", because the service behind it refused the browser. Whether it works for a resident isn't known. `verified_on` stays December 23, 2026, the day the records were written.
- **Garden Grove's** can be read after January 4, 2027: its page said on December 23, 2026 that the reporting system was off for the holidays, with offices back that day.
- **Riverside's** reporting address is http and refused to open on December 23, 2026, so it has no link until an https address works.

## Notes for the lawyer's review

- By downloading or using the data, the operator accepts San Diego's terms, and probably DataSF's, which include an indemnity. Is that acceptable for a solo operator?
- `serve/citydata.py` sends the User-Agent `calhacks-snap311-context`. A neutral one may be better.
