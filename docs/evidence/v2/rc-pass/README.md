# v2.0 release-candidate device pass (RC a23cfc7)

**Result: PASS.** Item 1, the Android photo-cache check, was the only tag blocker, and it passed. Every screen-reader item is NOT RUN (listed below). None of them blocks the tag.

Run on 2026-12-21 by the lead session, against commit `a23cfc7d5d4083f703ae61791e48ceb0cf04bd3a` (#208's merge), with these checklists:
- design's Android checklist, `rc-pass-design-checklist.md`, sha256 `8d0598c0`;
- V2's `rc-device-checklist.md`, items 0 to 22;
- row 12;
- Civic's six places.

## Setup
- Fresh worktree at the RC commit, with `npm ci --offline` in `mobile/`.
- The California boundary file was copied from an earlier checkout and checked against its sha256 (`944c67588b1f…`). Nothing was downloaded.
- The API ran without a key on 127.0.0.1:8003, with `--no-access-log`. Metro ran on 8092 with `--localhost`.
- The bundle points at the live map deployment and at that API. Both were checked in the shell.
- One device at a time, under the device lock, with the load under 15 on two reads before each start:
  - iOS from 11:38Z to 11:56Z.
  - Android from 11:58Z to 12:23Z.
- The live map was read only: no +1, no saves, no reports submitted.
- No real filing link was followed through to a city service.

## Pre-checks (blockers)
- **0. Boundary file: PASS.** The API startup log has no `no boundary file:` line, and `/health` reports `"boundaries_version":"geo-boundaries-v1"`.
- **0b. Deployed map functions: PASS.**
  - The live deployment's function list matches the RC's exports: `backfill:run`, `reports:{clusters, confirm, countExpired, expireOld, listRecent, save}`, `seed:{clear, demo}`.
  - `git diff 5637288 a23cfc7 -- convex/` is empty.
  - `MAP_BACKEND_DESCRIBED` is `'5637288'`, the commit deployed on 2026-12-21.

## The crops
These show live totals from the deployed map at the capture time. They are cropped inside the summary card's border, and full captures were deleted.

| File | Shows | Captured (UTC) |
|---|---|---|
| `android-map-key-closed-200.png` | Design 2a. 360x640 dp, text 200%: the header, "7 reports in 5 places" and "Show key"; no chips | 2026-12-21T12:14:49Z |
| `android-map-key-open-200-top.png` | Design 2b. After Show key: "Hide key" at the top and the chips. The gap above the tab bar was checked on the device and is outside the crop | 2026-12-21T12:15:15Z |
| `android-map-key-open-200-end.png` | Design 2b. Scrolled to the end inside the card: "Hide key" still at the top, and the radius note in full | 2026-12-21T12:15Z |
| `android-map-legend-light-100.png` | Design 3. Default size and text, key open, light theme | 2026-12-21T12:13:59Z |
| `android-map-legend-dark-100.png` | Design 3. The same in the dark theme | 2026-12-21T12:14:20Z |

## Results
| Item | iOS (iPhone 17 Pro sim, iOS 26.3) | Android (AVD fixline_talkback, API 36) |
|---|---|---|
| 1. Photo cache, the **blocker** | n/a | **PASS** (below) |
| Six places: SF, LA, SD | PASS | PASS |
| Six places: Fresno, Calistoga, East LA (out of coverage) | PASS | PASS |
| Row 12: typed LA and SD addresses | PASS | PASS |
| 2a, 2b: Map key at 200%, 360x640 | n/a | PASS (crops) |
| 2c: ring "N+" | n/a | No unknown count on live data. The largest ring, "5", has its digit inside the circle with space on both sides |
| 3: legend, light and dark | n/a | PASS (crops) |
| 4a, 10: Privacy and Terms from About, Back returns | PASS | PASS |
| 5 and 6: "not yet" line in LA and SD | PASS (text) | PASS (text) |
| 8: Android geocoder rows | n/a | PASS. The emulator geocoder returned "200 N Spring St, Los Angeles, Los Angeles. Use this address" and "321 Broadway, San Diego, San Diego. Use this address" |
| 9: Map opening frame | Partial: opened on San Francisco with the last known position in East LA, which matches "else SF". The LA case was not shown | not run |
| 11: contact link | Role Link, label "snap311 issues on GitHub". The hint isn't visible in the Simulator's tree | screen reader not run |
| 14: #238 copy (About, Welcome card 3, Privacy map section) | PASS | not repeated (same bundle) |
| 15: post-deploy map | PASS | PASS (crops) |
| 19: "Claude writes the report, where Fixline can" | PASS at AX5 | PASS at 200%, 360 dp |
| 20: LA Call row, SD no Call | PASS | PASS |
| 21: no-check line in LA | PASS | PASS |
| 22: "Fixline" brand bar, v2.0.0 | PASS | PASS |
| Screen readers: iOS 6; Android 2d, 4b, 5 focus, 6, 7 | NOT RUN | NOT RUN |

### Item 1, Android Expo Go photo cache (blocker): PASS
Counts are image files under Expo Go's `ImagePicker/` and `ImageManipulator/` folders for this app, listed as root. They are file names and counts only.
- **Baseline:** after the RC build first started, there were 0 files. The 27 older files from earlier builds (19 picked copies and 8 resized JPEGs) were gone by then.
- **1a. Pick, Identify, wait for the result, go back.** On the Result screen there was 1 picked copy and 1 resized JPEG. After going back there were 0. **PASS.**
- **1b. Pick, start Identify, back out while it's identifying.** 1 picked copy stays, which is allowed, and 0 resized JPEGs. **PASS.**
- **1c. Force-stop Expo Go, reopen the app, list again.** 0 files. **PASS.**

Per design's checklist, #204's Android cache bullet can now be dropped (must-land row 20).

### Six places (both platforms)
| Place | Result |
|---|---|
| San Francisco (City Hall, phone location) | Routed to SF Public Works. Open check and fix time shown. Hint "Claude writes it in English...". "Open sf311.org" |
| Los Angeles (City Hall, phone location) | Routed to Los Angeles, with the MyLA311 request type quoted. "Where Fixline can, Claude writes it..." "Open MyLA311". "Call 311" with "Inside Los Angeles" under it, read as one element, "Call 311, Inside Los Angeles". No sf311 |
| San Diego (City Hall, phone location) | Routed to San Diego, with the Get It Done request type quoted. Open check, and fix time from the 12-month snapshot. "Where Fixline can". "Open Get It Done". No Call button. No sf311 |
| Fresno, Calistoga, East LA (phone location) | "Outside Fixline's cities". Identify disabled with "Needs a location in San Francisco, Los Angeles or San Diego." No San Francisco routing and no Write my report path |

Server check, text only (`/jurisdiction` and `/context`):
- Fresno resolves to the generic pack with its own link, phone and app.
- Calistoga, which isn't among the pack's 105 places, gets its name only.
- East LA resolves as unincorporated Los Angeles County, with filing "Los Angeles County".
- No answer outside San Francisco mentions sf311.

### Not run, for v2.0.1
- **Screen-reader items:** iOS VoiceOver (item 6), and Android TalkBack (design 2d and 4b, item 5's focus, items 6 and 7).
  - The Simulator has no VoiceOver.
  - On the headless emulator, TalkBack ran, but taps and swipes sent through adb skip touch exploration, and Alt+arrow key navigation didn't move focus.
  - These need a person with a screen reader. The README already lists VoiceOver on a device as still to do.
- **Item 9's LA case and item 13:** not checked.
- **Items 16 to 18 (README re-shoot):** not gates, per the coordinator's ruling. Not taken.

### Notes (not findings)
- Android showed Google's "Location Accuracy" prompt on each pick. It was declined each time, and the app fell back to GPS as documented.
- On iOS, the Simulator's geocoder found nothing for "202 C St, San Diego". "321 Broadway, San Diego" worked.
- Restored at the end:
  - **iOS:** light theme, text size large, simulated location cleared, Simulator shut down.
  - **Android:** night mode off, size and density reset, text 1.0, TalkBack and its speech display off, Expo Go's Tools button back on, the sample photo removed, emulator shut down.
  - The device lock was released.
