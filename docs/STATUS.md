# Snap311 status

Milestone: V2, three-city coverage (San Francisco, Los Angeles, San Diego) and a redesign, started on Dec 17 2026 (`docs/DECISIONS.md`, 2026-12-17, V2 decisions). The app keeps the name Fixline (Dhruv, 2026-12-19: "Keep Fixline for V2"). The back end, the app's three-city gate (#210), the Premium native screens and the map privacy functions are merged. The map privacy functions are deployed (Dec 21), and v2.0 was tagged on `a23cfc7` on Dec 21. v2.0.1, v2.0.2 and v2.0.3 follow it: "Now", below, says what is in each and what was checked for it. The [releases page](https://github.com/dhruvsood12/snap311/releases) lists every version with its date and commit. Details of v2.0 are under "V2 milestone".

v1 milestone: M4 Test run, done on Dec 2 2026, with its outputs committed in #51 (M1 Stabilize: #1 to #3 on Oct 29, the self-test fix #4 on Nov 1 2026). The ViT-L experiment ended on Nov 30 with neither probe past its gate, so ens2 is the final model and the Nov 2 freeze holds (`docs/DECISIONS.md`, 2026-11-30). Dhruv ran the three ledgered test commands (`reports/TEST_LEDGER.md`) on Dec 2. Dhruv chose path B, with the Claude baseline, on Nov 3 (`docs/TEST_RUN.md`).

## Now (Dec 23 2026)
Checked on Dec 23 at 21:50 UTC with `git log`, `gh pr list` and `gh issue list`, when `main` was at `0e8bc3e`. The live map's pull request (#340), #342, #344, #347, #352, #364, #365, #368, #375 and #377 have merged since, and this page was changed again after them. The part on v2.0.2 is from Dec 28, when `main` was at `eaac827`, and the part on v2.0.3 from January 2, 2027. The numbers of open pull requests and issues are still from Dec 23, and anything here may have moved on. The part on what was checked for v2.0.1 was updated after the checks on the iPhone Simulator, the Android emulator, the live map and Dhruv's iPhone.

**What v2.0.3 is:** v2.0.2 with everything that merged after it, up to January 2, 2027 (`git log --first-parent --merges --oneline v2.0.2..v2.0.3`). Dhruv said yes to it that day ([decision](DECISIONS.md#2027-01-02)). `docs/RELEASE.md`, v2.0.3, says what is new, what was checked and what wasn't.
- **The 911 warnings and the 911 link** have five repairs: #339, #359, #379 with #360, #380 with #384, and #393. Each has its entry below, under "New in v2.0.3".
- **Two limits with 911 stay,** and Dhruv knew that when they said yes: a tap beside a resting finger can be lost (#361), and a late alert can come up in front of a call that is just starting (#383). v2.0.2 has both too. Both are under Known limitations.
- **No real phone has shown v2.0.3.** Parts of it were seen on simulated phones, and the rest only in tests.

**What v2.0.2 is:** v2.0.1 with two more pull requests, both merged on Dec 28 (`git log --first-parent --merges --oneline ddb6d0e..eaac827`), and one commit on top that sets the version number and updates these pages. Dhruv said yes to it on Dec 28 (`docs/DECISIONS.md`, 2026-12-28).
- **The rest of California** (#375, merged as `07cab6f`, for #263). v2.0.1 turns away every place outside San Francisco, Los Angeles and San Diego. v2.0.2 names the city or county there and gives the details to copy. What it does and where it has been seen is below, under the three-city gate (V2 milestone, Merged).
- **A size limit for photos** (#377, merged as `eaac827`). `/classify` refuses an image that would take far too much memory (Known limitations, security, below).
- **Nothing else is in it.** #339, #240 and the other fixes that were ready or planned on Dec 28 were left for January. So v2.0.2 has the known limits of v2.0.1 for the 911 warnings, #339, #360 and #379 among them. And from January 1, 2027 its check for open reports in Los Angeles is off, as in v2.0.1 ("One date", below).
- **What was seen on Dec 28 (UTC), by a Claude agent,** in test copies that can't call anyone or open anything outside the app:
  - **iPhone 17 Pro Simulator (iOS 26.3):** the app opened, at 11:53. From 12:02 to 12:19, Result was right in Oakland (with the button to its report page), Fresno (without one) and San Francisco (as before). A first try in Oakland had ended at 11:56 with "Preparing the photo took too long", on a very busy Mac (#346). On the repeat that step took about 3 seconds.
  - **Android emulator:** the app opened, at 12:22. From 13:40 to 13:45, Result was right in the same three places. This copy skips Google's question about location accuracy, so that question wasn't tried. Oakland had ended early four times before that. Each time the cause was the test script or its preparation, not the app.
  - **What answered** was a stand-in for the server. Every photo was a pothole at 0.97. San Francisco's "None", 4 days and 10 days came from the README's picture of Dec 24. None of that came from the model or from a city. The names and links for Oakland and Fresno came from the server's own code.
  - **Which code that was:** the copies were made from `3e58459`. The app's code there is the same as at `eaac827` (`git diff 3e584597 eaac827 -- mobile/src mobile/app.json mobile/package.json mobile/package-lock.json` is empty). v2.0.2's own build wasn't opened. Its app differs from that code only in the version number.
- **What has to pass before its tag,** on the commit that gets it: the full local suite, and one CI run on `main`, started by hand (`docs/RELEASE.md`, Pre-deploy and v2.0.2).

**What v2.0.1 is** (settled by the coordinator on Dec 23; Dhruv said yes to the tag on Dec 24, for when a short list of checks was done): the fixes merged since v2.0, plus the live map's write protection, the mark on its demo reports, and the check of San Francisco reports for web addresses and phone numbers (#252). Its milestone held four issues on Dec 23: #251, #306, #332 and #333. On Dec 24 #335 joined them, and #306 moved to "Later". On Dec 26 #252 joined too. Another 33 were in "Later" already, because they can wait. The release notes name the limits people should know (#240, #243, #252, #306 and #319).

- **The live map takes writes only from our server since Dec 24** (Live, below).
- **No report added in the app gets the name of the area near it yet.** Only San Francisco reports can be added to the map, and the test lookup for San Francisco's names was too slow (`docs/DECISIONS.md`, 2026-12-24). So someone who can't see the map still can't tell where a report on it is. #306 isn't in v2.0.1.
- **Merged since v2.0, and in v2.0.1:** 40 pull requests up to #365 (`git log --first-parent --merges --oneline v2.0..ed16090`), and the one with the result from Dhruv's iPhone (`9eb0183`). 33 of them go up to #330. After those came the live map's, #340, which contains #323, and then #342, #344, #347, #352, #364 and #365. #342 has four server fixes, #302, #315, #322 and #328, one fix on the map, #335, and the release documentation. What came after #342 and is in v2.0.1 changes only documentation, pictures, the script that draws the README's charts, the version number that About shows, and two fixes in the app, both of the late 911 alert: it could come up twice on Android, and a finger that was typing could press its buttons. The one exception is the server's new check of San Francisco reports for web addresses and phone numbers (#252). `docs/RELEASE.md`, Since v2.0, says what v2.0.1 has on top of v2.0.
- **New in v2.0.3: a few rare faults on our server no longer cost a 911 warning that Claude has given (#339).** What v2.0.2 does, and what can still go wrong, is under Known limitations.
- **New in v2.0.3: Los Angeles in January (#240).** On Dec 28 the iPhone Simulator showed a report found in the 2026 records with the new line under it, in a test copy with its date set to January 5 and a stand-in for the server. No phone has shown it. What it does is under "One date", below.
- **New in v2.0.3: a second late 911 warning is no longer lost behind the first (#379, #360).** Seen on both simulated phones on January 2, 2027 (`docs/RELEASE.md`, v2.0.3). No real phone has shown it. What v2.0.1 and v2.0.2 do, and what v2.0.3 does, is under Known limitations. The rule is in the [decision](DECISIONS.md#2026-12-28).
- **New in v2.0.3: on the iPhone, a late 911 warning is no longer lost if it lands just as you leave the app (#359).** No phone has shown it. In v2.0.1 and v2.0.2 the alert can get no place on the screen then, if the app is very busy at that moment. That warning is lost, and every later one stays silent until the app is started again. That's very rare. What v2.0.3 does instead is under Known limitations, and the rule is in the [decision](DECISIONS.md#2026-12-30).
- **New in v2.0.3: a tap on a 911 button that went out late, with a tap somewhere else, is repaired (#393), apart from rare cases.** No phone has shown it. A tap beside a thumb whose element has gone doesn't call late any more, and tapping again calls at once. An old press can still go out if two fingers land in the same instant or, on an iPhone, if the page changes under a finger just as it lands. That a tap can be lost beside a resting finger (#361) stays as it is. What v2.0.2 and earlier do is under Known limitations, and why this went ahead of #361 is in the [decision](DECISIONS.md#2026-12-30).
- **New in v2.0.3: the link *In danger? Call 911* stands in the bar at the top of Result, in every view (#380, #384).** No real phone has shown it. On December 29 and 30, two simulated iPhones (17 Pro and SE 3) and an Android emulator in two sizes did, in a test copy that can't call anyone. The [decision](DECISIONS.md#2026-12-28) has what they showed. What v2.0.1 and v2.0.2 do is under Known limitations, and why it stands there is in the same decision.
- **New in v2.0.3: the live map takes a report only from a place where Fixline writes one (#354).** Only tests have shown it. The app only ever added written reports, so this stops a script, and a resident shouldn't notice it. What v2.0.2 and earlier do, and what is left, is under Known limitations, security.
- **New in v2.0.3: the server ends its warm-up when it stops (#369) and closes an upload that has stopped arriving (#371).** Both issues stay open, and what is left of each is under the issues opened on Dec 28, below.
- **New in v2.0.3: seven small fixes in the app.** No real phone has shown them.
  - **Seen on January 2, 2027, in the iPhone Simulator and on an Android emulator,** up to the largest text size: the words of a button that is waiting for its check mark stand in the middle (#388), the area behind the tab bar has the color of its page (#345), and *Call 311* and its line in Los Angeles are centered (#334). On the iPhone Simulator, the newest open report reads "filed today" (#366). Within about 7 minutes of midnight it can be a day off.
  - **Only tests have shown these:** after the server says it can't write reports for a city yet, the app no longer offers to write the report (#242). A phone line is named in "Call ... to report it." (#261), which no city needs today. A copy of the app without a server no longer promises the live map (#329).
  - **Still open:** the half-second slide on a swipe back (#334), and what San Diego's check says when the city publishes nothing for days (#366).
- **New in v2.0.3: five small fixes in the server.** Only tests and tries on a Mac have shown them.
  - **#386:** the server keeps only the eight columns it uses of San Diego's public file, not the text residents typed to the city. A copy of the whole file from an earlier version is cut down or removed at the next start. Not checked with the city's real file.
  - **#326:** the answer to an upload over 11 MB (413) goes out at once, and the server reads the rest of the upload before it closes the connection, up to 44 MB more or about a minute. Apple's URLSession got the answer and its reason in 96 of 96 tries on a Mac; before, some got a lost connection instead. Not checked on an iPhone.
  - **#370:** `/classify` answers 400 to a location that isn't on the map, as `/context` and `/jurisdiction` do.
  - **#349:** a report title over 80 characters ends after a whole sentence, or after a word, always with "…", so that the cut shows. An emergency's title is never shortened: over 80, a resident gets the fixed words. Not checked with a real answer from Claude.
  - **#237:** tests hold the Spanish, Filipino and Vietnamese ID wording in the phone number filter.
- **Not in v2.0.1, but in v2.0.2:** the rest of California (#263) and the size limit for photos (#377), above.
- **The report writer still uses Claude Opus 5.5** (`MODEL` in `serve/claude_report.py`), in San Francisco only. An evaluation of it on Claude Opus 5.6 is registered (#295, `docs/DECISIONS.md`, 2026-12-23). It ran on Dec 24, from 06:57 to 07:07 UTC. There's no final result yet.
- **Open pull requests at 21:50 UTC, both drafts:**
  - #323: the server half of the live map's write protection (#251). Its commits are in the live map's pull request, #340, which has merged.
  - #310: `CLAUDE.md` names Claude Opus 5.6. It was to merge only if the report writer moved to that model. Closed without a merge on January 2, 2027.
- **Open issues at 21:50 UTC:** 50 (v2.0.1 follow-up issues, below).

**What was checked for v2.0.1 before its tag.** Dhruv said yes to the tag on Dec 24, for when a short list was done (`docs/DECISIONS.md`, 2026-12-24). That list is items 1 to 3, and item 4 came up after it:
1. **The live map,** with a look at the Map tab in the iPhone Simulator. All of it passed (Live, below).
2. **The late 911 alert on Android, with TalkBack.** The first check on the Android emulator, on Dec 24, found a fault: the first time the alert came up after the app was opened, it came twice, one on top of the other. #317 needed one more fix for that, `995df58`, made before the release. So this fault is in neither v2.0, which doesn't have the alert at all, nor v2.0.1. On the fixed app, from 14:39 to 14:47 UTC, the alert came once every time. That includes the row this item is about, when Android had paused the app at the moment the alert was asked for. *Close* is on the left and *Call 911* on the right. TalkBack read the Call 911 card's title when the card came (#305). The emulator was enough, because it runs the real TalkBack (the coordinator's ruling). See [part 5](evidence/v2/ios-911-2026-12-24/README.md#part-5-the-late-alert-and-talkback-on-android).
3. **VoiceOver on Dhruv's iPhone,** because the Simulator doesn't have it. On December 28, 2026, Dhruv reported this check as passed: VoiceOver reads the Call 911 card's title when the card comes (#305), in a test copy of the app that can't call anyone. When they did the check isn't recorded. The words they heard aren't written down, so this page doesn't say how much of the title was read. Their message also names "the iphone check" as passed, and doesn't say what that covered. On December 29, 2026, they added that they had tested several reports and checked the app with VoiceOver on two iPhones, in Expo Go, and that everything worked. See [part 6](evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone).
4. **The late 911 alert while someone is typing** (#317). On Dec 24, the iPhone Simulator showed a fault: at the largest text size, the alert's buttons came up where keys had been a moment before. With the fix, `b538ffb`, a press in the first 2.1 seconds doesn't count if the keyboard is open or the cursor is in a text field, and the alert comes again. Every row passed on the iPhone Simulator (December 24, 2026, 23:33 to 23:41, and December 25, 2026, 00:00 to 00:18 UTC) and on the Android emulator (December 25, 2026, 00:47 to 01:40 UTC), in Expo Go. A quick second press can reach the page before the alert is back (Known limitations). No built app and no real phone was tried. It was made before the release, so this fault is in neither v2.0, which doesn't have the alert at all, nor v2.0.1. See [part 7](evidence/v2/ios-911-2026-12-24/README.md#part-7-the-late-alert-while-someone-is-typing).

The commit that gets the tag also has to pass one CI run on `main`, started by hand, because CI doesn't run there after a merge (`docs/RELEASE.md`, Pre-deploy).

The iPhone Simulator has shown the rest of the 911 checks, all but the alert over the camera ([what was seen](evidence/v2/ios-911-2026-12-24/README.md)).

#332 has the steps of the checks on devices, and Release, below, has the results. Never tap *Call 911* or *In danger? Call 911* to test them: both call 911 for real.

**Never seen, and not needed for v2.0.1** (decided Dec 23 and 24): the late 911 alert over the camera, which the Simulator doesn't have, and the alert coming back after a call that couldn't start. No phone has shown either.

**One date:** from January 1, 2027 the Los Angeles check for existing reports covers less, until the city publishes its 2027 dataset and Fixline is updated to read it. On December 23, 2026 the city's catalog didn't have it ([the search](evidence/la-2027-catalogue-2026-12-23.md), #240). The 2026 one was added on January 13, 2026. If the city does the same again, that is about two weeks. In v2.0.2 and earlier, the check is off from January 1, and the app says that it couldn't check. In v2.0.3:
- **January 1 to 30:** the server looks in the 2026 records alone. An open report found there is shown with its date, and the app says that only those records were checked. If none is found, the app says "Duplicate check incomplete", never that there are none.
- **From January 31:** nothing filed in 2026 is within the 30 days the check looks back. The server no longer sends the city a check, and the app always says that the check is incomplete.
- **Once the 2027 id is in the pack,** everything works as before, without a code change (`serve/tests/test_la_adapter.py`). It goes in only once that dataset goes back to January 1 and its newest case is from 2027 and less than a day old (Next, item 7).

**Another date:** the live map's 7 demo reports disappear around January 22, 2027, by the 90-day limit (#343, in Later).

## V2 milestone (Dec 21 2026, `main` at `cb582f7`)
Checked against `origin/main` at `cb582f7`, `gh pr list` and `gh issue list` on Dec 21. V2 counts as done when it is merged, checked on the iOS Simulator and the Android emulator in SF, LA, SD, Fresno, a small city off the filing list and unincorporated East LA, with README and STATUS updated and a v2.0 release (`docs/DECISIONS.md`, 2026-12-17). v2.0 was tagged on Dec 21 on `a23cfc7`, the merge of #208, after this section was written; what has merged since is in `docs/RELEASE.md`, Since v2.0.

### Live
- The [releases page](https://github.com/dhruvsood12/snap311/releases) says which version is the latest. v2.0.2 is v2.0.1 with two more pull requests ("Now", above), v2.0.1 is `ddb6d0e`, v2.0 is `a23cfc7`, and v1.0 (`5cb644c`) was the San Francisco app. `geo-boundaries-v1` is a pre-release that holds the California boundary file.
- **Since Dec 24, 10:28:32 UTC, the live map runs the functions from `e9c4472` (#340).** It takes writes only from our server, which holds the map's key (#251). At the time of the checks below, the API for the phone ran `e9c4472` too, and the phone's server had that copy of the app ready, without #342. From 10:44 UTC both were at `a60b823`, with #342. The map's functions are the same in both. By 11:22 UTC no phone had loaded either copy. How the deploy went is in `docs/DECISIONS.md`, 2026-12-24.
- **Area names are on for San Diego only** (`MAP_AREA_CITIES` is `sd` on the server, seen in its log by 10:31:28 UTC). Nobody using the app gets a name on a new pin, because no San Diego report can be written.
- **The lead's six checks after the deploy all passed,** on Dec 24 (UTC):
  - 10:28:57: the map lists its 16 functions and gives its 7 reports, all 7 marked demo (#333);
  - 10:29:03: a write straight to the map was refused with a 403 (`map_writes_closed`), once with no key and once with a wrong one;
  - 10:31:43: a save through our server, sent twice, added one entry. It was a test entry in San Diego, and it got its area name, "Downtown San Diego";
  - 10:31:47: a +1 through our server, sent twice, counted once;
  - 10:31:59: the test entry was removed, and at 10:32:08 the map had its 7 demo reports and nothing else;
  - 10:32:09: a +1 on the removed entry got a 404.
- **The Map tab,** in the iPhone 17 Pro Simulator (iOS 26.3), on December 24, 2026, 10:41 to 10:42 UTC, by the coordinator session (Claude), at Dhruv's request, with the copy that the phone's server was serving then (`e9c4472`): the map loaded with "7 demo reports in 5 places". The Mission card said "These are demos. Fixline made them up to show how the map works.", and each of the other four said "This is a demo. Fixline made it up to show how the map works." No card had a +1, a +1 count, *Report it too* or anything about filing. Nothing was added. The same was seen at 10:48 UTC with `a60b823`, which has the key fix (#335): the key folded over the live map, too. No real phone has shown it yet.
- **The map's scheduled jobs:** both ran on schedule after the deploy, without an error. The lead read this in the map's own log, on Dec 24 (UTC):
  - 11:00:23: `reports:expireOld`, which runs daily and deletes reports older than 90 days;
  - 11:10:33: `mapWrites:expireRequests`, which runs hourly and deletes the records of writes older than a day. This was its first run seen since the deploy;
  - 11:12:19, after both: the map still had its 7 reports, all 7 marked demo.
  - **What this doesn't show:** the jobs deleting anything, because nothing on the map was old enough.
- Before that it ran #160's functions. They were first deployed on Dec 21: ready at 2026-12-21T09:17:42Z from `5637288` (`convex/` is identical to `043476e`), backfill at 09:18:05Z, `RETENTION_ENABLED` set at 09:18:21Z (`docs/V2-MUST-LAND.md`, row 17 still applies to the app's `jurisdiction` field).
  - **On Dec 23 the map moved to a new deployment,** because the old one's address had become public. The new address was never committed. It was set up from `d795d87` (`convex/` is unchanged since `5637288`), with `RETENTION_ENABLED` on. The 7 seeded demo rows came along: they matched the Dec 21 export before the move and again after the import, and the old deployment had no writes in between.
  - The old deployment was closed the same day at 07:26Z, and Dhruv deleted it later that day. A copy of the app whose settings still name it can't load the map.
- The API runs on this Mac, bound to 127.0.0.1, plus a keyless copy on the Wi-Fi address during a phone run. It isn't hosted publicly.

### Merged, and part of the app and API on `main`
- **The three-city gate (#210, `5637288`, titled the California gate).** In v2.0 and v2.0.1, the app covers three cities and opens San Francisco, Los Angeles and San Diego from `PLACE_CITIES` in `mobile/src/place.ts`. Outlines come from `scripts/build_city_outlines.py`. Geocoding names each match's city, typed text is used only after the resident confirms San Francisco, and Result and the place card name the city's own 311 service and the pack's request types. Device shots for Los Angeles and San Diego are pending (must-land rows 6 and 19).
  - **Since v2.0.2** (#375): the app takes a location anywhere in California. Outside the three cities it names the city or county and gives the details to copy, with no check for open reports and no written report. Twelve places also get a link to their report page. Dhruv said yes to the wordings it needed, the links among them, on December 28, 2026 (`docs/DECISIONS.md`). On December 24, 2026, those screens were seen in the iPhone Simulator, at `09b86c4` and `c582355`, and Oakland, Fresno and a failed lookup also on the Android emulator, at `c582355`. Result in Oakland and Fresno was seen again on both on December 28, 2026 ("Now", above). The test copy on Dhruv's iPhone (`6ed966c`) didn't have any of this. Nobody has written down whether the check on two real iPhones, reported December 29, 2026, included it.
- **`/report` resolves the jurisdiction (#207, `7efa268`).** A point outside San Francisco answers 503 `report_unavailable` with no Claude call unless its city is in `REPORT_V2_CITIES`, which is empty by default (rows 1 and 2).
- **Work-group pins on the Map (#203, `aa4b858`).** Rows 3, 7 and 13.
- **The map Key disclosure and unknown counts (#212, `0d35287`)**, **the San Diego curb split (#213, `76fe558`, row 21)** and **the v2 eval plan, option B, a seeded 119-row stratified subset (#201, `342129d`).**
- **The per-row eval report (#202, `800b788`).** Per-row status and an agreement floor computed for exactly the rows a run uses.
- Mobile follow-ups #209 (`00182f4`), test infra hardening 2b #206 (`58bc77b`), and photo-cache 2 #205 (`de5826b`).
- The Premium native redesign (Dhruv's variant P, 2026-12-17): #163 (`817dcd7`), #165 (`e5fc4fb`), #166 (`5baf3ae`), #169 (`6334995`), #173 (`9a38728`), #174 (`cde849b`) and #186 (`81d1cf2`), with the follow-ups #180 (`3af0654`), #182 (`c9b6746`), #185 (`f72c7da`), #192 (`d83f0ea`) and #193 (`dfa1b67`). It has run on two real iPhones (Dhruv, reported December 29, 2026; Next, item 2).
- API hardening: #172 (`684d158`), #189 (`8a3fd8d`), #183 (`ce84d15`), #188 (`fad497e`) and #196 (`6fc0c46`); the app deletes its photo files when the report flow ends (#194, `219a1c8`; #205).
- Test and tooling guards: #179 (`93d83ea`), #184 (`4bbcfef`), #191 (`8f913cc`), #195 (`4036332`), #175 (`ee2659f`), #187 (`e14fa30`) and #190 (`ca3de0d`).
- Dependabot bumps in `mobile/`: terser 5.51.4 (#198, `9978bd7`) and semver 6.3.2 (#199, `8a5b854`).
- Docs and evidence: #154 (`cd8a800`), the city spike and boundary build #155 (`16813fb`), the must-land list #164 (`db58fe8`), Dhruv's Dec 19 decisions #197 (`84afb9a`) and the v2 eval run plan #200 (`ebf93c8`).
- **The back end** (merged earlier; the app reaches it for the three cities, and since v2.0.2 for the rest of California too).
  - #161 (`5e22566`): the offline jurisdiction resolver, the packs, the adapters' base and `GET /jurisdiction`. #171 (`f1aca93`) fetches and checks the boundary asset in CI. Without the file, `/jurisdiction` answers 503, and `/context` answers as v1 only inside the app's v1 San Francisco box and asks no city about any other point (#303).
  - #156 (`8617ee6`): the contract freeze. `contracts/jurisdictions/ca_generic.json` is the server's filing fallback, which lists 105 places (47 cities and 58 counties, counted from the file). 49 have a filing contact (a link, phone or app) and 56 are named only. The app doesn't use it in v2.0 and v2.0.1. In v2.0.2 it links to 12 of those pages.
  - Los Angeles, on MyLA311 Cases 2026 (`2cy6-i7zn`): #157 (`d6eb4ab`), #168 (`d178937`) and #178 (`4061ef1`). 10 categories have the live check and fix time (fix time reads this year's dataset and `history_dataset`, `serve/cities/la.py`), 3 have the request type and link but no check, and 4 have no matching MyLA311 type (`contracts/jurisdictions/la.json`).
  - San Diego: the open check reads a daily copy of Get It Done data that the server keeps, and fix times come from a committed 12-month snapshot (`serve/cities/data/sd_fix_times.json`, loaded by `_load_fix_times` in `serve/cities/sd.py`): #158 (`73a72e8`), #167 (`cd7cf2b`) and #176 (`866b4e8`). 13 categories have the check and fix time, and 4 have no matching Get It Done type (`contracts/jurisdictions/sd.json`).
  - Per-city slots, read deadlines and redirect caps: #170 (`a8f5891`) and #181 (`9acc701`).

### Merged, not enabled
- **The v2 report prompt, off for every city.** #159 (`b35dd06`) and #177 (`bc77251`): contacts come only from the pack's `filing`, contacts in the note are redacted, and the deny-all `contact_tokens` check fails a v2 report closed with a 503, except an emergency's since #339. `REPORT_V2_CITIES` is empty by default. No city is listed until an evaluation has a final pass. The other condition, #339, was met after v2.0.2 (`docs/DECISIONS.md`, 2026-12-27).
- **Map privacy, deployed (Dec 21 2026).** #160 (`c14ccaa`): encampment reports never mapped, saved points rounded to about 100 m, a public projection, and a backfill that rounds and strips old rows. In the app, #169 sends `address: null`, `title_en: ''` and no `jurisdiction` in the save, and #193 rounds every public point.
  - Deployed from `5637288`: functions ready at 09:17:42Z, backfill at 09:18:05Z, `RETENTION_ENABLED` set to true at 09:18:21Z. The map hides entries older than 90 days, and the daily job deletes them within about a day after that.
  - The lead's read-only checks after the deploy: `listRecent` returned 7 and `clusters` 5, summing to 7. Both return public keys only (`authority_group`, `category`, `confirmations`, `day`, `jurisdiction`, `lat`, `lng`, `place`). The 7 stored rows have 0 with an address, 0 with `title_en`, 0 unrounded and 0 encampment.
  - #238 (merged, `c328976`) is the in-app policy swap, so the policy text describes the deployed functions.
  - Still open: the coarse place name on rows and pins (row 18, #306). The server, the map and the app can carry one, but no report added in the app has one yet. That now waits for a faster lookup or a longer limit, a new yes from Dhruv, and the sentence about it in the privacy policy (`docs/DECISIONS.md`, 2026-12-24).

### Also merged since the milestone began
- #260 (`cb582f7`): the v2.0 release polish (SD phone, no-check line, report promises, v2.0.0 and the Fixline name).
- #217 (`4575999`): records the eval result (FAIL). `REPORT_V2_CITIES` stays empty, and the report writer stays off for Los Angeles and San Diego.
- #259 (`c9027e1`): the city report eval result (FAIL), the committed `reports/city_report_eval.json` and its records file.
- #257 (`84ac76f`): the CJK dot-flood test fix (#239).
- #211 (`c645e6b`): serve hardening, follow-up 2.
- #204 (`4fddc13`): in-app Privacy and Terms, with contact through the repo's GitHub Issues page.
- #223 (`043476e`): the Map Key toggle stays put when a place card is open (fixes #218).
- #238 (`c328976`): the in-app policy's live map section, now describing the deployed #160 functions (must-land row 22; rows 9 and 10 for About and Welcome).

### The report-writer evaluation (Dec 21 2026)
- Run 1, on `claude-opus-5-5`: the pre-registered run on 119 validation photos completed 119 of 119 calls and cost $2.675332 (`reports/city_report_eval.json`: `n_called`, `spent_usd`). It failed two criteria: `department_matches_pack` (`n_department_like_terms` 21, `n_department_mismatch` 0) and `not_311_rate_ok` (`not_311_rate` 0.0545, 6 of 110, against 0.05). The other criteria passed, including 9 of 9 danger rows flagged (`danger_outcome_counts`) and category agreement of 89 of 110 (`category_agreement` 0.809).
- So v2.0 ships Los Angeles and San Diego routing, filing links and service names, and Claude writes reports in San Francisco only. `REPORT_V2_CITIES` stays empty. #258 is the diagnosis.
- Run 2, also on `claude-opus-5-5`, was pre-registered in #264 and recorded in #277. With a changed prompt and 119 new validation photos, it passed under the rules fixed before it ran (`reports/city_report_eval_run2.json`: `pass`, `pass_under.v2`). It fails under run 1's word check (`pass_under.v1`), which flags 8 Spanish answers that use "dirección" to mean "address" (`old_checker.rows`).
- Run 2 isn't final. Its rules need Dhruv's own read of every answer first (`docs/DECISIONS.md`, 2026-12-21, "The reader's rule, binding"), and that hasn't been done. So Los Angeles and San Diego reports are still off. On Dec 24 one more thing had to be fixed before they're turned on, #339. It was, in v2.0.3 (`docs/DECISIONS.md`, 2026-12-27). The full result is in `docs/DECISIONS.md`, 2026-12-23, and both runs are side by side in `docs/OVERVIEW.md`, The report-writer evaluation.

### Not in v2.0
- The launch splash. It waits for a real build of the app, because Expo Go on iPhone doesn't show a custom one (Dhruv, 2026-12-23: "Splash later, no CoC").
- Claude-written reports for Los Angeles and San Diego: run 1 of the evaluation failed two criteria, and run 2 passed after v2.0 was tagged but isn't final (above, #258).
- Retraining, a separate track.

### v2.0.1 follow-up issues
Checked on Dec 23 at 21:50 UTC (`gh issue list`). 50 were open.
- **In the v2.0.1 milestone, 4:** #251, #306, #332 and #333. On Dec 24 #306 moved to Later.
- **In the Later milestone, 33:** #214, #219, #220, #225, #226, #229 to #237, #240, #242 to #248, #252, #255, #258, #261, #263, #268, #269, #271, #281, #292 and #296. On Dec 26 #252 moved to v2.0.1.
- **In no milestone, 13, all opened on Dec 23:** #299, #301, #302, #307, #313, #315, #316, #319, #322, #326, #328, #329 and #331.
- **Fixed by #342, and closed on Dec 24 at 10:03:59 UTC:** #302, #315, #322, #328 and #335. What #322's check can't see, a plain GET to an `http` address, goes with #255.
- **Closed since 13:41 UTC:** #304 (#321), #317 (#325), #324 (#327) and #305 (#330). Later also #231, the totals line that an open key hid at large text. #318 had fixed it, on `main` since Dec 23. The app's tests hold it, and no device has shown it. #251 and #333 were closed on Dec 24, at 10:32:49 and 10:32:52 UTC, after the live map's six checks. #332 has the checks on devices. The last one that v2.0.1 needed was reported as passed on Dec 28 ("Now", above, item 3).
- **Ones that touch v2.0's wording:** #248 (the README's screens are v2.0's since #290; the Los Angeles one is retaken with #294's pictures), #252 (v2.0 doesn't check SF reports for contacts; v2.0.1 does, `docs/DECISIONS.md`, 2026-12-24) and #258 (the two failing eval criteria, diagnosed in #264). Fixed since: #222 (without the boundary file, `/context` sent LA and SD points to DataSF) in #303, and #241 (LA and SD offered Write my report, which failed after a photo upload) in #294.
- **Fixed, but not in v2.0.1 or v2.0.2:** #299. Six scripts that send requests to public sites now do it only with `--run`: `check_filing_links.py`, `build_boundaries.py`, `city_check_la.py`, `city_check_sd.py` and `city_context_stats.py` in `scripts/`, and `city_context_window.py` in `eval/`.
- **New in v2.0.3, two checks for developers:** `scripts/check_all.sh` compares the installed Python packages with the 58 exact versions in `serve/pinned/requirements.txt` and fails when they differ (#281). Those versions were in `serve/constraints.txt` until GitHub's dependency list showed, on January 2, 2027, that it doesn't read that file, so most Python packages couldn't raise an alert. GitHub reads the new file: on January 2, 2027, at 09:34 UTC, it raised an alert for Pillow (number 64, GHSA-rr9w-vmjp-9cg9, medium). It's the only open one, and stays open until a fix is out. The test of the evaluation's 119 validation photos checks their labels against the val split, and that every label and scenario pair is there (#220).
- **Opened on Dec 24, 22 issues** (`gh issue view`, Dec 25 at 00:22 UTC). #335 is in the v2.0.1 milestone and closed, and its fix was seen on the iPhone Simulator. #354 is closed by the pull request that also brings the shorter README, #339 by its own, and #360 by the one that fixes #379. The other 18 were still open and in Later on Dec 29 (`gh issue view` for each of the 22, at 10:20 UTC, before these pull requests: #335 closed, 21 open):
  - **Had to be fixed before Los Angeles and San Diego reports are turned on, and was, in v2.0.3:** #339.
  - **Closed without a person's read of the second run:** #341 (a person reads all committed evaluation records once). Dhruv had gone through the first run's 119 answers before the repository went public on December 31. Two agents and a script looked at the second run's and found nothing about a person. No person has read them, and Dhruv decided on January 2, 2027 to leave it at that ([decision](DECISIONS.md#2027-01-02)).
  - **Had to be done before that too, and was, in v2.0.3:** #354 (the map route took a point outside the three cities).
  - **The late 911 alert:** #350. #360 is fixed in v2.0.3, in the same pull request as #379, and so is #359.
  - **Typing an address:** #348, #355, #356, #357 and #358.
  - **The rest:** #334, #336, #337, #338, #343, #345, #346, #349, #351 and #353.
- **Opened on Dec 25,** both in Later and under Known limitations:
  - **#361:** if another finger is resting on the screen, a tap on a button can be lost. Dhruv decided on December 30 that the repository may go public with this as a known limit ([decision](DECISIONS.md#2026-12-30)), and it did on December 31. The repair goes on, and it comes before the app is hosted.
  - **#362:** with very large text and the phone sideways, the late 911 alert on an iPhone can hide its *Close* button.
- **Next look for Los Angeles's 2027 dataset:** December 31, then weekly (#240).
- **Opened on Dec 28, 10 issues:** #367, #369 to #374, #376, #378 and #379 (`gh issue list`, Dec 28 at 14:48 UTC: 75 open, 65 in Later and 10 in no milestone). Five of them, #370 to #374, come from an outside audit of `main` at `ed16090`, which made six findings that day. Each was checked by command before anything was filed:
  - **Finding 1, the image that is small on the wire and huge in memory:** confirmed, and fixed by #377, which is in v2.0.2 (Known limitations, security, below; `docs/DECISIONS.md`, 2026-12-28). What the fix leaves open is #374: 30 big uploads from one caller can make the others wait, and a PNG of tiny text chunks takes about a second to open.
  - **#370:** `/classify` answers 200 to a location that isn't on the globe, such as `lat=999` or `lat=nan`. Confirmed. It does no harm while the model doesn't use the location. Fixed in v2.0.3: such a location is a 400.
  - **#371:** the API never closes a stalled connection, and nothing limits how many there are. Confirmed with 400 local connections held for 20 s, with one correction to the audit: on a route with a limit, all but the caller's limit get a 429 at once. The issue says what a Cloudflare tunnel covers, and that nothing was run through one.
    - **One of its three boxes is done, in v2.0.3:** a request body of which nothing more arrives for 60 seconds gets a 408, and its connection is closed. An upload that keeps moving is never cut. Seen on Dec 28 on a real server with made-up answers and no key: 100 stalled uploads (70 to `/classify`, 25 to `/report`, 5 to `/map/save`) all got the 408 after 61.0 to 61.1 seconds and were closed. Beside them `/health` took at most 0.05 seconds, and an upload that sent one byte every 3 seconds for 72 seconds, and then the rest, got its answer. The same 100 on the code before were all still open after 75 seconds.
    - **Still open:** a cap on the number of connections, and a time limit for one that sends nothing or never finishes its headers. Both wait until hosting is decided. An upload that drips a byte every few seconds can still hold its connection (`serve/README.md`).
  - **#331, a comment, no new issue:** `npm audit --omit=dev` in `mobile/` reports 3 high, all from `domutils`. Confirmed. No upgrade inside the allowed versions fixes it. Fixed on January 2, 2027, with an override (Known limitations, security).
  - **#372:** 27 of the 29 files in `mobile/scripts/*.test.mjs` read source files as text: 1,390 pattern checks against 61 renders. Confirmed. The issue proposes which to replace first, starting with `a11y.test.mjs`.
  - **#373:** the repo has no ESLint, ruff or mypy. Confirmed. The issue proposes ruff first, then ESLint, then mypy on `serve/`.
  - **Not from the audit:**
    - **#367:** on the iPhone, the map draws pins and rings 8 to 11 points to the right of and below their place. v2.0.1 and v2.0.2 have it.
    - **#369,** in no milestone: a server test failed once on GitHub, when the API was stopped right after its start. It stays open, because the cause is likely and not proven: the thread that warms the city data was still running while Python shut down.
      - **Changed in v2.0.3:** a stop now ends the warm-up and waits for it, for at most 3 seconds. In 64 starts and stops on the Mac before the change, that thread was still there in 35 when Python began to shut down. In 64 after it, it was there in none. All 128 ended with 0, so the abort itself has still been seen only once, on GitHub.
      - **If it happens again,** the test now prints the end of the server's log, without anything private. Look for the line that starts with `Fatal Python error` and the list of threads under it. `_warm_city_cache` or `warm_cache` in that list speaks for this cause. A list without them speaks against it.
    - **#376:** right at the line of San Francisco, Los Angeles or San Diego, nobody is told that the city could be wrong.
    - **#378:** after *Close* on the map, a pin can still end off the map or in a cut-off ring in three rare cases. That is about the map after the fix for #336. The fix isn't in v2.0.2, so #378 isn't a limit of that release. v2.0.2 has #336 itself, as v2.0.1 does.
    - **#379:** a second 911 warning can be lost if it arrives just as the first late alert is being closed. v2.0.1 and v2.0.2 have it. Fixed in v2.0.3, and closed by that pull request together with #360 (Known limitations, below).
  - **Closed on Dec 28:** #332, at 11:53:34 UTC, and #263, at 12:45:26 UTC, with #375.
- **Opened later on Dec 28, both about the link *In danger? Call 911* on Result, and fixed together in v2.0.3:**
  - **#380:** three of its views had no link.
  - **#384:** the link at the end of a result could stand exactly where a button had been a moment before.

### Release
- v2.0 was tagged on Dec 21 on `a23cfc7`, after the release-candidate device pass (`docs/evidence/v2/rc-pass/README.md`) and the polish PR (#260). It covers three cities: San Francisco, Los Angeles and San Diego. The server's statewide filing fallback exists, but the app doesn't use it yet.
  - **Dec 28:** still true of v2.0, and of v2.0.1. v2.0.2 names the city or county across California. It shows the place's name and, for the twelve places whose page someone read, a link. The fallback's other links and its phone numbers stay on the server.
- Deploy the API with or before the 2.0.0 app. The app now needs the server's phone label, so a 2.0.0 app talking to an older API loses the Call button for any city with a phone, such as Los Angeles's Call 311 button.
- The app name is "Fixline" in v2.0, by Dhruv's choice, renamed in #260 (`cb582f7`). v1.0 shipped as Fixline SF.
- The README shows v2 screens: the demo since #286, and the hero and the other screenshots since #290 (Dec 23, #248). v2.0 itself shipped with v1 screenshots. Design built light and dark social previews (1280x640) from the new screens; they are not in the repo. Dhruv uploads the new social preview himself.
- Known limit of v2.0: a web address or phone number in a photo or note can appear in an SF report shown to the resident, because that release doesn't check SF reports for contacts. #252 fixed it in v2.0.1 (`docs/DECISIONS.md`, 2026-12-24). Los Angeles and San Diego reports have had their own check since they were built.
- #160 and #251 are deployed (above). Still open from #160: row 18, the coarse place name for map rows (#306). For San Francisco it waits for what is listed above, and for Los Angeles until its reports are turned on.
- **Done: the iPhone pictures of #294** (no Write my report button where the server can't write one, #241). A Claude agent took them in the Simulator in the night of Dec 23 to 24, in Los Angeles and San Diego, at `5f025f9` (#332). They aren't on the page linked below.
- **The 911 checks on devices for v2.0.1** (#304, #305, #317, #332).
  - **Seen on the iPhone Simulator** in the same night, at `5f025f9`, each on the first try ([part 1 of the page, with pictures](evidence/v2/ios-911-2026-12-24/README.md#part-1-the-911-warnings)): the Call 911 card when it arrives with the category list open, and after an app switch (#304); the alert after going back, when the app is opened again, after a swipe back in the card's first second and over the photo picker, with Call 911 as its main button (#317). A Claude agent ran them, with made-up answers from a local server in place of Claude.
  - **A fault found on Android and fixed,** on Dec 24 ([part 5](evidence/v2/ios-911-2026-12-24/README.md#part-5-the-late-alert-and-talkback-on-android)). At `6ed966c`, the first late alert after the app was opened came up twice, one on top of the other. After *Close*, the second was still there. React Native had reported "active" although nothing had changed, and the app took that for a return. `995df58` fixes it. It was made before the release, so this fault is in neither v2.0, which doesn't have the alert at all, nor v2.0.1. Two alerts can still come up in rarer cases (Known limitations).
  - **Seen on the Android emulator with that fix,** from 14:39 to 14:47 UTC: the alert once in all five rows, with *Close* and then *Call 911*. In one of them the answer came 0.67 s after Android had paused the app, and the alert was there on coming back. That Android drops an alert in a paused app is still known only from React Native's source, because nothing was run without the code that asks again. A Claude agent ran it, with made-up answers.
  - **A second fault of the same alert found and fixed** ([part 7](evidence/v2/ios-911-2026-12-24/README.md#part-7-the-late-alert-while-someone-is-typing)). On Dec 24, at `3d9567b`, the alert came up while someone was typing. At the largest text size on the iPhone Simulator, *Close* then stood where letters and the space bar had been a moment before, and *Call 911* where the word suggestions and the top row had been. A finger that is typing could close the warning unread, or start a call. On the Android emulator the buttons reached the word suggestions at that size, but no letter. `b538ffb` fixes it. The alert comes at once, as before. If someone was typing when the warning arrived, a press in the first 2.1 seconds doesn't count, and the alert comes again. That holds for *Close* as often as it's pressed early, and for *Call 911* only once. Once the alert is back, the next press on *Call 911* calls. After the 2.1 seconds, the first press on the alert counts. If nobody was typing, or the phone couldn't start the call, nothing is held back. That is how v2.0.1 and v2.0.2 work; v2.0.3 holds *Close* in two more cases (Known limitations). "Typing" means here that the keyboard is open or the cursor is in a text field, even if nobody has typed for a while. It was made before the release, so this fault is in neither v2.0, which doesn't have the alert at all, nor v2.0.1.
  - **Heard:** TalkBack on an Android emulator, and VoiceOver on Dhruv's iPhone, each read the Call 911 card's title when the card came ([part 5](evidence/v2/ios-911-2026-12-24/README.md#part-5-the-late-alert-and-talkback-on-android) and [part 6](evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone)). That title is now the only thing that reads the warning out (#305). Both ran on a test copy of the app that can't call anyone.
  - **When the phone's own late alert shows,** nobody has heard yet what TalkBack or VoiceOver says.
  - **Nobody has seen these two.** It was decided on Dec 23 and 24 that v2.0.1 doesn't need them. The release notes say that they're unseen.
    - **The alert over the camera.** The Simulator has no camera, so it needs a real phone. The same alert passed over the photo picker, which covers the app in the same way.
    - **The alert coming back after a call that couldn't start.** It was tested in code only. Only a real phone can show it, because the Simulator reports a failed call as a success. Trying it needs Dhruv's yes and a throwaway build with a harmless number, never 911.
- **Done: the iPhone check of #318's map pins and of the demo mark** (#332, #333). A Claude agent ran it on Dec 24, 03:55 to 04:17 UTC, at `4d2f086`, in the iPhone 17 Pro Simulator with iOS 26.3, with made-up places and, but for the tries that showed #335, the key closed ([part 2 of the page, with pictures](evidence/v2/ios-911-2026-12-24/README.md#part-2-the-map-pins-and-the-demo-places)). The app's map code there is the same as at `e263803`.
  - **The pins:** one in the middle, one near the edge and each of two close together opened their own card. A tap just above a pin opened nothing: the map took it.
  - **No bubble shows over a tapped pin.** In that session every tapped pin was behind its card, so nobody could see. In the next one a pin stayed in view above its card and was filmed three times: its ring and the card came in the same frame, and nothing else showed over it ([part 3](evidence/v2/ios-911-2026-12-24/README.md#part-3-the-key-fold-and-the-bubble)).
  - **The demo reports:** the cards had their words, for one report and for several, with no +1 and no *Report it too*. A real report 44 m away kept both, and its own pin. The totals and the list say demo.
  - **Two faults were seen.** #335: with the key open, a tapped pin hid the whole map behind its card. It's fixed (next item). #336 can wait: a place's own pin is usually hidden behind its card.
- **Done: the iPhone check of #335's fix** ([part 3](evidence/v2/ios-911-2026-12-24/README.md#part-3-the-key-fold-and-the-bubble), #332). A Claude agent ran it on Dec 24, 05:13 to 05:19 UTC, at `6ed966c`, in the same Simulator, with made-up places. The map's code in the app hasn't changed since.
  - The key folded when a card opened, the map stayed visible above the card, and the key was back after closing.
  - All pins move up at that moment, because the map gets taller. Design saw the film and accepts that for v2.0.1.
  - With a card open, the notice that the map isn't updating can now be seen. Only the app's tests show that.
- **Done: the spot check of the 911 card and the late alert** ([part 4](evidence/v2/ios-911-2026-12-24/README.md#part-4-the-request-headers-and-the-911-rows-again), #332). A Claude agent ran it on Dec 24, 06:13 to 06:16 UTC, at `6ed966c`, in the same Simulator, with made-up answers. Both rows passed on the first try: the list closed by itself and the whole card came on screen, and after going back to Report the late alert came with *Close* and *Call 911*.
- **Done: the header check for #322** ([part 4](evidence/v2/ios-911-2026-12-24/README.md#part-4-the-request-headers-and-the-911-rows-again), #332). A Claude agent ran it on Dec 24, 06:10 to 06:24 UTC, at `6ed966c`, in Expo Go on the iPhone Simulator and the Android emulator, not in a store build. The app sends neither `Origin` nor `Sec-Fetch-Site`, the two headers by which the API now refuses other websites. [serve/README.md](../serve/README.md) says for which requests that was seen.
- **Done: the live map's checks after its deploy** (#251): the lead's six and the look at the Map tab in the iPhone Simulator. They're under Live, above.
- Still open from earlier: Los Angeles's 2027 dataset, which the city hadn't published on Dec 23 (row 11; #240), and the phone run with written results (Next, item 2). Dhruv has used the app on two iPhones, with VoiceOver too, and it worked.

## Done (with evidence)
- New private repo `dhruvsood12/snap311` with all 15 branches, full history and the `val-logits` release (21 assets). Old repo `dhruvsood12/CalHacks` untouched.
- Merged to `main` on Oct 29, each followed by a green CI run on `main`:
  - #2 one-owner rules (`210f1f5`)
  - #3 Claude guardrails (`b4e268c`)
  - #1 all nine hackathon branches with history (`88f3edd`). `git log main` has 18 commits by Nirvaan and 13 by Krishang.
- On `main` (`88f3edd`), locally:
  - `verify_data.py`: 0 failures
  - `guard_repo.py`: checked 211 tracked files, 0 failures
  - `pytest eval/tests`: 28 passed. `pytest serve/tests`: 12 passed.
  - mobile and convex `npx tsc --noEmit`: exit 0, after `npm ci`
- Guard self-test: `.claude/hooks/selftest.sh` gives "149 passed, 0 failed" on `main` (`5a91d9d`), including a block that runs the merge guard's live CI check against a stub `gh`.
- Real model on MPS: `/health` reports `ens2-siglip2-dinov2-s13`, `/classify` returns 200, `/context` returns live DataSF data. See `docs/archive/AUDIT_2026-10-29.md` item 4.
- Weights in `artifacts/ens2-siglip2-dinov2-s13/` (gitignored). The member sha256 match the release.
- Parity of the served artifact (`eval/parity.py`, 340 pre-registered val images; tolerances fixed in the script before the first run, unchanged since). Served config, MPS float32 (`reports/parity_ens2-siglip2-dinov2-s13.json`): **FAIL on 1 of 4 checks**. The max ensemble probability difference is 0.02003 against a tolerance of 0.02. The other three pass:
  - member logits: max 0.19 and 0.13
  - ensemble top-1 agreement: 1.0
  - abstain agreement: 1.0

  The worst image already abstains in both. Latency 145.5 ms per image (median of 10), load 2.85 s, 1.83 GB MPS memory.
- Parity investigation (`eval/run_parity_diagnostics.sh`, `eval/pixel_probe.py`). Ruled out:
  - MPS: MPS against CPU float32 passes every check, with max difference 1e-5 (`reports/parity_..._vs-cpu-fp32.json`). CPU float32 against the release fails the same way (0.02004, `reports/parity_..._cpu.json`).
  - Pillow and JPEG decoding: Pillow 9.3 to 13.0 give identical model input pixels on all 340 images (`reports/pixel_probe.json`).
  - Ensemble combination: served path, calibration and spec all average member probabilities (code read).
  - Checkpoint: logits and weights come from the same `best.pt`.

  bf16 accounts for part of the gap: under bf16 on CPU, mean logit differences fall about 27-44% and images over 0.01 fall from 22 to 5 (`reports/parity_..._cpu_bf16.json`). No local bf16 reproduces training's CUDA kernels, though: the max rises to 0.0226 and one abstain decision flips. The rest is training hardware, which wasn't recorded (`ml/train.py` records versions from now on). Float32 stays the served precision: it is the only configuration with zero decision changes. **Accepted by Dhruv on Nov 1 2026, with the deviation documented** (`docs/DECISIONS.md`).
- API fixes (#6, `f685ff5`): a refusal that carries text is now `ReportRefused`; `/classify` runs off the event loop with a model lock; only an unreadable image is a 400 (classifier failures are 500); the `/report` rate limit trusts `cf-connecting-ip` only with `TRUST_CF_CONNECTING_IP=1`. Each fix has a test that failed first, and `serve/tests/test_model_classifier.py` runs the real model locally.
- Geo-prior beta sweep on val (`reports/geoprior_sweep_ens2-siglip2-dinov2-s13.json`, `eval/calibrate.py` on a copy of the artifact; the served `model_meta.json` is unchanged).
  - `calibrate.py` picks beta 0.5 by val macro-F1, but the paired cluster-bootstrap difference from beta 0 (`reports/geoprior_delta_ens2-siglip2-dinov2-s13.json`) is macro-F1 +0.0005 [-0.0047, +0.0064], top-3 -0.0054 [-0.0097, -0.0014], AURC +0.0009 [-0.0035, +0.0045].
  - beta 0.25 is flat on every metric, and beta 0.75 and above are worse on every metric.
  - So location gives no measurable gain on val. **Dhruv kept beta 0 on Nov 1 2026** (`docs/DECISIONS.md`); the served artifact is unchanged. `PLAN.md` was corrected in #11.
- Final model, paired against ens2 on val (`reports/ensemble_delta_ens2-siglip2-dinov2-s13.json`).
  - The greedy three-member and four-member ensembles don't improve macro-F1 measurably. The greedy three-member improves top-3 (+0.0087 [+0.0041, +0.0132]) but answers confidently less often (66.1% against 67.2% at the 0.90 rule).
  - Neither is servable from the release. **Dhruv kept ens2 on Nov 2 2026.**
- Flip test-time augmentation on all 4,252 val images (`reports/tta_delta_ens2-siglip2-dinov2-s13.json`): no metric moves measurably, and flip doubles inference. **Dhruv left it off on Nov 2 2026.**
  - The same run extends parity to all of val: local logits differ from the released ones by at most 0.39 and 0.22 per member (means 0.016 and 0.011), with top-1 agreement of 99.65% and 99.74%.

- Merged on Nov 2 2026, each after the full local suite, an independent review and green CI, then re-verified on `main`:
  - #10 Claude merges its own PRs (`5a91d9d`). Three review rounds found and closed guard holes. The Bash guard now allows one `dhruvsood12/snap311` merge per command, with a literal head SHA and live green CI.
  - #11 docs pass (`2f41e29`): the model card, `PLAN.md`, README, DEMO and `serve/README.md` match what was decided and measured. An independent agent fact-checked every changed line against the file it cites.
  - #13 STATUS and the sealed-row record (`abc0ad8`).
  - #12 app end to end (`82145a4`, the app session's): the app runs in the iOS Simulator against the real model, live DataSF context and the Convex map. It fixes two result-screen dead ends: when the report writer is down, it offers copy-details and the sf311.org link, and when none of the top 3 fits, it lists all 17 categories. Evidence is in the PR. Not tested: a physical phone, Android, the camera, and a real Claude report (no key).
  - #14 `nearby_checked` on `/context` (`df5e934`): an unchecked open-reports lookup (failure, timeout or a DataSF error object) is no longer an empty "none nearby". The app's wording for it ships with the design PR.
- Merged on Nov 2 and 3 2026, through the same checklist:
  - #15 `scripts/check_all.sh` (`4c468ed`) runs the local suite in parallel and is now step 1 of the merge checklist. #20 (`9859a69`) allows it without a prompt.
  - #16 a 15 s timeout on photo preparation (`5478816`).
  - #17 the Fixline design reskin (`2137e75`), including the app's wording for an unchecked open-reports lookup.
  - #19 `city_open_nearby` left out when the lookup was unchecked (`6aeeb04`). The Convex schema and functions are deployed to the dev deployment, and the live `clusters` query returns 5 places and 7 reports.
  - #21 the app is named Fixline in user-facing copy (`660d747`). The repo, project and API stay Snap311 (CLAUDE.md).
  - #22 `check_all.sh` runs on a detached `main` and reruns `npm ci` on a stale install (`ea5ac64`).
  - #24 the `/context` timeout test no longer depends on wall-clock time (`500353f`).
  - #23 area clusters on the map (`86f58a0`) and #26 "+1 this report" (`3a7a785`). The +1 was deployed to Convex and checked once in the simulator.
  - #25 faster CI (`5ee62fb`).
  - #27 a write limit for the whole deployment: 20 `reports:save` and 60 `reports:confirm` per minute (`2ba168e`). Tested with `convex-test` in CI and `check_all.sh`, and deployed. #28 is the app's wording when it hits (`6cd0cf2`).
  - #29 the pre-registered ViT-L experiment and its cost-capped RunPod runner (`0b3858d`).
- Merged on Nov 3 to 27 2026 (PT), through the same checklist:
  - #30 STATUS through #29 and the test hold (`6b6a3c7`). #31 DECISIONS wording: an unpulled pod is stopped, not deleted (`3bd9301`). #33 the pod's self-removal uses runpodctl v3 commands (`5ae9a48`).
  - #32 `/report` request bounds (`057321b`). It checks the request against its contract and caps the image at 7,000,000 base64 characters, all the other fields together at 8,000 characters of JSON and the body at 11 MiB. It rejects a latitude or longitude that is not a finite number in range, and a `chosen_label` outside the 17 categories. It limits reports to 5 per IP per 10 minutes, 30 per hour and 100 per day (`REPORT_LIMIT_*`, read on each request). An error names the field at fault but never echoes its value, and never passes on the upstream reply. Each check has a test that failed first.
  - #34 path B's val dev run (`1961d02`, `reports/claude_zeroshot_dev.json`).
  - #35 stage 1 of the ViT-L experiment runs on this Mac, not RunPod (`954b15d`, `docs/DECISIONS.md` 2026-11-27).
  - #37 Android location fallback (`ec95d52`) and #36 Android photo preparation (`bb00631`), the design session's. Both bugs were found on the Android 16 emulator (Pixel 7, Expo Go 58.0.5), and each fix was checked there before and after:
    - Declining Google's "Location Accuracy" dialog left the location unresolved. On Android only, the app now waits up to 10 s for a GPS fix without the dialog, then uses a last fix under 2 minutes old.
    - Every Identify failed at "Photo prepared", because expo-router decodes route params twice and Expo Go's cache folder is literally named `%40anonymous%2F…`. The app now retries the load once with `%` escaped.
    - The camera path was checked later, on Nov 30 on `ceb8438` (see below).
  - #38 the push guard checks only the `git push` part of a command (`9c88d07`). The guard self-test now has 181 cases.
  - #40 the photo reaches the result screen in memory (`mobile/src/handoff.ts`), with only a token in the route (`6f2c965`, the design session's). Before it, the result screen's thumbnails got the same double-decoded URI on Android Expo Go. The fix was checked A/B on the Android emulator with the same photo: the category header's thumbnail went from an empty square to the photo. The Identifying row's thumbnail was not captured. Rule from now on: never route a file URI, or anything that can contain `%`, through expo-router params.
  - #41 and #42 `scripts/check_all.sh` caches a PASS for an identical tree and environment, and always runs both `tsc` checks (`ceb8438`). A run that skipped the real-model tests is never reused, and `--no-cache` forces a fresh run.
- Merged on Nov 30 2026: #43, the ViT-L stage 1 outcome (`3ae2c07`, the run's session). Neither ViT-L probe clears its gate (`reports/probe_vitl_gate.json`):
  - SigLIP-L val macro-F1 0.73492 against 0.73566; DINOv2-L 0.70243 against 0.71503.
  - So ens2 is the final model, the Nov 2 freeze holds, nothing is fine-tuned and no GPU was rented (`docs/DECISIONS.md`, 2026-11-30).
  - The test's frozen-probe baseline stays the ViT-B `siglip2-square` probe, Dhruv's choice on Nov 30. `PLAN.md`, the model card and `docs/TEST_RUN.md` now name it instead of "best frozen probe".
- App checks on `ceb8438` (Nov 30, the design session's), after #36, #37 and #40:
  - iOS Simulator (iPhone 17 Pro), gallery photo: the real model returned "Damaged or missing traffic sign" at 0.92, routed to SFMTA, and the category header shows the photo.
  - Android emulator, camera path with the virtual scene: location resolved after declining the accuracy prompt, the photo was prepared and classified (abstain, then the picker), and the header thumbnail shows the camera photo.
- `/report` end to end with the real key, twice, one call each time, with Dhruv's OK. First on Nov 27 2026. A temporary instance on port 8010 loaded the key; the shared API on 8000 never does. The request was one val `sidewalk_defect` photo, classified by the real model at 0.80. It returned 200 in 18.8 s, valid against `contracts/report.response.schema.json`, with no key material in the response and live DataSF address and fix-time context. The 18.8 s was measured while the ViT-L features were extracting on the same machine. The second call, on Nov 30 2026 after the ViT-L run ended, re-timed it: the same photo returned 200 in **8.7 s**, contract-valid, with no key material in the response. Each time, the temporary instance was stopped and its config removed.
- On `main` (`0b3858d`), locally, with `scripts/check_all.sh`: verify_data 0 failures, guard 0 failures, self-test 149 passed, `.venv` pytest 68 passed with the real-model tests. The API on 127.0.0.1:8000 still runs `df5e934`'s serve code; since then only `serve/tests` and two new backbone entries in `ml/data.py` changed, neither of which affects the served model.
- M4 prep: `docs/TEST_RUN.md` has the exact commands for both paths. `.venv` (Python 3.12, torch 2.15.0, timm 1.0.30) is built in the main checkout. The val-only pre-flight passes (`reports/test_preflight.json`): `final_eval.py`'s parity check gives a max of 2.0e-7 against a limit of 1e-4, and the frozen probe agrees with its released val logits on top-1 for 99.4%.

- The one test run, Dec 2 2026 (PT). Dhruv ran the three ledgered commands, path B. The ledger rows were merged in #44 (`18aaa35`), and `git_sha` in every output is `18aaa35`.
  - Claude zero-shot ran first on the 20-id cost check, then on all 1,020 pre-registered ids. Every request ended with `end_turn`, none went unanswered, and the batch cost $2.32 (`reports/claude_baseline.json`: `n`, `n_no_answer`, `stop_reasons`, `cost_usd_batch`).
  - `eval/final_eval.py` ran on all 4,372 test images. Its val parity check gave a maximum difference of 1.7e-7 (`reports/final_eval.json: parity_check`).
    - Headline `without_geo_prior` (β = 0): top-1 0.780 [0.763, 0.793], macro-F1 0.778 [0.761, 0.788].
    - 1,020-image subset, top-1: model 0.798, Claude zero-shot 0.710, cascade 0.784, `siglip2-square` probe 0.728 (`reports/final_eval.json`: `without_geo_prior`, `subset_1020`).
    - `post_hoc` is false in `final_eval.json`, `claude_baseline.json` and `claude_baseline_first20.json`.
  - The outputs were committed byte for byte in #51 (`3f282ab`), per `docs/TEST_RUN.md` §5.
    - The six files were checked with `shasum -c` against the run's `SHA256SUMS`, in the branch and again after the pull into the main checkout.
    - The originals were moved, not deleted, to the gitignored `artifacts/final-eval-2026-12-02/originals/`.
  - The model card's §4.1 and §4.2 are filled from `reports/final_eval.json`. At the val threshold, test selective accuracy is 0.895 with a lower-95% bound of 0.885. The threshold was set on val to keep that bound at 0.90 or above (`without_geo_prior.selective`).
- Also merged on Dec 2 2026 (PT), through the checklist:
  - #45 About reads the test numbers from `reports/final_eval.json` (`80d1c89`, the design session's).
  - #46 the whole identify request reaches the result screen in memory (`01e0738`, the app session's).
  - #47 model card §5 lists the measured val confusions (`07b6078`).
  - #48 physical-phone runbook (`03baf45`).
  - #49 `/report` authenticates with `ANTHROPIC_API_KEY` only (`7aebf3e`).
    - Before it, the SDK could also pick up `ANTHROPIC_AUTH_TOKEN`, a profile or federation settings. So a server whose `/health` said `report_ready: false` could still spend.
    - Without the key, `/report` now answers 503 before it builds a client.
    - The API on 127.0.0.1:8000 was restarted on this code. `/health` reports `report_ready: false`, and a valid `/report` answered 503 in 0.04 s.
  - #52 the About screen shows the test numbers (`3250157`, the design session's). `mobile/src/accuracy.json` was generated by `npm run accuracy` and matches `reports/final_eval.json` field for field. The design session reports that the Simulator shows the same figures.
  - #53 the model card's test numbers and STATUS through #51 (`87fa7d6`).
  - #54 STATUS records #52 and #53 (`cb165fb`).
- Merged on Dec 2 and 3 2026 (PT), through the finish plan's quality bar (one merge at a time, each SHA sent to the coordinator session):
  - #55 body text scales to 200% without clipping, WCAG 1.4.4 (`47b8e95`). The tab bar, title bars, brand bar and button labels, including "Call 911", stopped at 150% (`CHROME_FONT_SCALE`) until #96 raised them to 200% (below). #56 text input borders meet 3:1 contrast, WCAG 1.4.11 (`74f4003`). Both are the design session's.
  - #50 the identify handoff tests (`8366619`, the app session's).
  - #57 the user docs match the app, with the README accuracy taken from `reports/final_eval.json` (`d868a26`, the coordinator's). The README and `mobile/README.md` now say that Android EXIF GPS is untested.
  - #60 screen readers announce status changes, WCAG 4.1.3 (`cf180c8`, the design session's). Classification, the report result, the 911 card, add-to-map, +1, the photo, the location and address matches are announced. `cd mobile && npm test` passed 28 of 28, and the iOS Simulator showed no layout change at the default size or AX5 (`docs/evidence/a11y/60-announcements/`).
  - #63 flags a GPS or photo fix outside San Francisco (`eacd79e`, the app session's). The screen shows "OUTSIDE SAN FRANCISCO", the address entry opens empty, and Identify waits. The check is in `mobile/src/place.ts`: the south edge is the county line at 37.708, the Marin Headlands are excluded, and typed addresses get the same check. Tests were written first and failed without the fix. Emulator before and after: `docs/evidence/android/outside-sf/`.
  - #64 the README and `mobile/README.md` describe the out-of-SF flag (`d823014`, the coordinator's).
  - #62 section titles are headings for screen readers, WCAG 1.3.1 (`ac50dda`, the design session's). "Identifying..." is a polite live region instead. A source test was written first and failed; `cd mobile && npm test` then passed 42 of 42. Screenshots at the default size and AX5: `docs/evidence/a11y/headings/`.
  - #61 the release docs (`862f34a`, the lead session's): `docs/RELEASE.md`, the security review evidence, and STATUS and DECISIONS through #64. check_all passed at its head, an independent fact-check approved after one fix, and CI was green.
  - #65 touch targets are at least 48, WCAG 2.5.8 (`50db239`, the design session's). This covers text links, secondary buttons, address rows, the cluster card's close handle, the Retake button and map pins. Source tests were written first and failed; `cd mobile && npm test` then passed 49 of 49. Before, after and AX5 screenshots: `docs/evidence/a11y/touch-targets/`.
  - #66 controls and images have a correct name, role and state, WCAG 4.1.2 (`5aea37d`, the design session's). It changes accessibility props only, with no visible change. Tests were written first and each failed before its change; `cd mobile && npm test` then passed 63 of 63. iOS Simulator screenshots: `docs/evidence/a11y/roles-labels/`.
  - Whole-code security review of `serve/` and `convex/`, by the `/security-review` method. It found nothing at confidence 8 or more (`docs/evidence/security-review-2026-12-03.md`). It raised two observations below that bar, and both are fixed:
    - #58 decodes uploads only as JPEG, PNG or WebP, so an EPS upload can't reach Ghostscript (`2b6a9c7`). Tests were written first: 3 failed without the fix. Live check: an EPS upload to `/classify` gets 400.
    - #59 makes `reports:save` refuse NaN and Infinity (`55fd097`). Tests were written first: 6 failed without the fix. The functions were pushed to the dev deployment, and `npx convex function-spec` lists the same 4 public and 2 internal functions as `convex/functions/*.ts`.
  - Left as they are, by design, for the demo deployment (`docs/DECISIONS.md`, 2026-12-03):
    - the Convex write limits are global per mutation;
    - `confirm` lets one caller add many +1s;
    - `city_open_nearby` has no upper bound. The #59 review rated this 4 of 10 as an exploit, so it's below the bar.
  - On Dec 3, the shared API on 127.0.0.1:8000 ran main `d868a26`, keyless, from the main checkout. It has the same `serve/` code as `ac50dda`.
    - `/health`: `ok`, `ens2-siglip2-dinov2-s13`, `report_ready: false`.
    - `/classify`: 200 for a JPEG (0.16 s warm), 400 for an EPS.
    - `/context`: 200, and 400 for an unknown label.
    - A keyless `/report`: 503.
  - `docs/RELEASE.md` is the release checklist, with evidence per line.
  - The Android pass (app session), on main `74f4003`.
    - Setup: emulator `fixline_pixel` (Pixel 7, Android 16, Expo Go 58.0.5), the shared keyless API and the dev Convex deployment.
    - Passed:
      - the language picker: 6 languages, and picking Español relabels the report row;
      - Identify: under a second. A low-confidence photo offers three choices, then routes with live context;
      - Back while classifying: the photo, GPS fix and language are kept;
      - the keyless report path: the "couldn't write the report" card, with Copy details and sf311.org;
      - Copy details: 127 characters (category, owning team, address and coordinates);
      - Open sf311.org: a VIEW intent that opens Chrome;
      - the map: 7 reports at 5 places, with the legend and a pin card.
      - Nothing was written to Convex.
    - A restart of the shared API cut one `/classify` mid-flight. The app kept its state, and Retry worked.
    - Reproduced: an out-of-SF GPS fix isn't flagged. A Mendocino fix showed "Photo and location ready". Fixed in #63 (`eacd79e`).
    - Not reproduced: the camera needing a second tap after the first permission grant. Four attempts on `74f4003` all opened on the first tap:
      - "While using the app";
      - "Only this time";
      - after clearing the camera app;
      - with "Don't keep activities" on.
      It was seen once, under heavy host load. No fix shipped. Dhruv watches for it on the phone run. Update, Dec 8: #101 adds a busy spinner (Done).
    - Found later, library-photo GPS (main `50db239`): Android's system photo picker strips a photo's GPS, even with `ACCESS_MEDIA_LOCATION` granted, so library photos use the phone's location. A Dolores Park EXIF photo picked with the phone in Mendocino showed "Your phone is outside San Francisco". #68 now says so on screen (see Known limitations).

- Merged on Dec 4 2026 (PT), through the same quality bar:
  - #67 map pins and area rings are named buttons, and focus moves to the cluster card when it opens and back to the map heading when it closes, WCAG 4.1.2 and 2.4.3 (`5fc4a05`, the design session's). Tests were written first; `cd mobile && npm test` then passed 72 of 72. Map screenshots at the default size and AX5: `docs/evidence/a11y/map-markers/`. Not tested:
    - whether TalkBack can reach the pins on Android (react-native-maps keeps the label only in a view tag there);
    - either focus move, at runtime;
    - the open card, because simulated touches didn't select a pin in the Simulator.
    The TalkBack pass below checked the first two on Android. The focus moves work, but the pins are unlabelled.
  - #68 says on screen when a picked photo's location couldn't be read (`d625bff`, the app session's).
    - In SF, a note reads "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location." Screen readers hear the same sentence.
    - Outside SF, the warning starts "This photo's location couldn't be read, and your phone is outside San Francisco."
    - Tests were written first and failed. `cd mobile && npm test` then passed 76 of 76, and check_all passed at `8fe4d36`.
    - Emulator before and after: `docs/evidence/android/library-gps/`.
  - #70 the README and `mobile/README.md` say that Android library photos use the phone's location (`fb114ce`, the coordinator's).
  - #71 on Android, the note and street address fields take their names from their visible labels, and the "Something else" option no longer has an empty segment, WCAG 1.3.1, 3.3.2 and 4.1.2 (`0f0d292`, the design session's).
    - Tests were written first and failed. `cd mobile && npm test` then passed 84 of 84, and check_all passed at `a6c4ae8`.
    - TalkBack now reads the note field as "… Edit box for NOTE · OPTIONAL", and "Something else" as "Something else, See all 17 categories. Button" (`docs/evidence/a11y/field-labels/`).
    - Not tested: VoiceOver. iOS keeps its existing `accessibilityLabel`.
  - #72 the Map tab has a List/Map toggle with a list of places, and Android pins are named, for the TalkBack blocker, WCAG 4.1.2 (`1920045`, the design session's).
    - Each list row is a button named like its pin and opens the same card. The map is hidden from screen readers while the list shows, and the switch is announced.
    - On Android, pins and area rings get a `title` and an empty callout, so TalkBack names them and Google Maps draws no info bubble. iOS is unchanged.
    - Pin and row names end with the agency in words, for example "Graffiti, 1 report, near 500 Castro St, Public Works". The legend now says "1 report".
    - Tests were written first and failed. `cd mobile && npm test` then passed 85 of 85, and check_all passed at `582b3fd`.
    - TalkBack read the pins and rows by name, and focus moved to the card and back (#72's description). Screenshots on Android and on the iOS Simulator at the default size and AX5: `docs/evidence/a11y/map-list/`.
    - Not tested: VoiceOver. Known gaps: at AX5, a card for a place with several reports is taller than the screen, so its title and Close are off-screen (fixed by #74). Closing a card returns focus to the map heading, not to the row that opened it.
  - #73 the "No location yet" note no longer says a photo "has no GPS data" when it can't know that (`0ca2c8f`, the app session's).
    - It names the photo only when a chosen library photo was tried: "This photo's location couldn't be read, and location access is off." For a camera photo, or "Use my location instead", it says "Location access is off." or "Your phone couldn't find its location."
    - Screen-reader announcements are unchanged.
    - Tests were written first and failed. `cd mobile && npm test` then passed 95 of 95, and check_all passed at `9c63baf`.
    - Emulator before and after, with location denied: `docs/evidence/android/no-location/`.
  - #75 `DEMO.md` quotes #73's new no-location wording (`57ac520`, the coordinator's, docs only).
  - #74 the map's place card fits the screen at AX5, with a visible Close, and secondary button borders reach 3:1, WCAG 1.4.4, 2.1.1 and 1.4.11 (`3915153`, the design session's, items B1, S1 and S2 of its review).
    - The card is capped at 60% of the map screen. A fixed header holds the counts, a 48x48 "Close" button and the agency title, and the rest scrolls. Android Back closes an open card, only while the Map tab is focused.
    - Secondary button borders go from 1.52:1 to 5.06:1, and a test fails below 3:1.
    - Tests were written first and failed. `cd mobile && npm test` then passed 98 of 98, and check_all passed at `347b791`.
    - iOS Simulator at the default size and AX5, and Android with TalkBack and Back: `docs/evidence/a11y/card-ax5/`.
    - Not tested: VoiceOver, and landscape (the app is portrait-locked). Known gaps: at AX5, the card's label column breaks "LOCATION" across two lines, and `closeCard` in `map.tsx` isn't memoised, so the card re-subscribes to Back on each map render (harmless; left for the final gate).
  - #76 when Claude flags a possible emergency, the result screen scrolls the 911 card into view and screen reader focus moves to its title, "This looks dangerous. Call 911.", WCAG 2.4.3 and 1.4.10 (`7e6fe1b`, the design session's, item S6).
    - The urgent announcement stays. The scroll offset is clamped to the scrollable range and runs only for emergencies.
    - Tests were written first and failed. `cd mobile && npm test` then passed 104 of 104, and check_all passed at `cdbdb24`.
    - It was exercised with the app's mock API, patched locally to return an emergency (the patch isn't in the PR): iOS Simulator at the default size and AX5, and TalkBack focus on Android (`docs/evidence/a11y/emergency-focus/`).
    - Not tested: VoiceOver, and a real Claude emergency report. The focus move may cut the urgent announcement short (Known accessibility gaps).
- The design session's final report and its fresh WCAG 2.1 AA review of main at `7e6fe1b` (Dec 4, `docs/evidence/a11y/design-final-2026-12-04/`). Every accessibility PR it lists is merged (#55, #60, #62, #65, #66, #67, #71, #72, #74, #76). #77, opened after it, was a draft for Dhruv; he decided to unlock orientation, and it merged as `988869b` (below). The review found one AA failure, the portrait lock (S5), and one Level A failure, the "Done" link's name (fixed by #80). The rest is under Known accessibility gaps.
- #79 pins `fastapi==0.162.0` and `starlette==1.10.0` and holds `opentelemetry-api>=1.45.2,<1.46` in `serve/requirements.txt` (`0b6afd3`, the lead's). CI's guards job had gone red on every PR: 33 serve tests failed once CI installed opentelemetry-api 1.46.0 (for example run 47397546254). The mechanism and the rule for lifting the pins are in `docs/DECISIONS.md`, 2026-12-04.
  - Reproduced first in throwaway venvs: 33 failed with opentelemetry-api 1.46.0 on fastapi 0.165.1 and on 0.162.0, and 42 passed with 1.45.2 on both. So pinning fastapi alone wouldn't have fixed it.
  - A fresh install of the new requirements passed 42 serve tests (1 skipped) and 50 eval tests. check_all passed at `68c9843`, an independent review and a scoped re-review approved it (`pip-audit` found no known vulnerabilities), and CI was green.
  - The shared API on 127.0.0.1:8000 was restarted on `0b6afd3`, keyless. `/health` shows `ens2-siglip2-dinov2-s13` with `report_ready: false`. `/classify` answered 200 in 1.03 s, an EPS upload 400, `/context` 200 in 0.79 s, and a valid `/report` 503 in 0.03 s.
- #80 the language list's "Done" link is named "Done, close the language list", so a voice command like "Tap Done" works, WCAG 2.5.3 Level A (`6b11504`, the app session's, a final-gate fix). The design session's review found it.
  - A parser-based guard in `mobile/scripts/a11y.test.mjs` checks the capture screen: every link or button there that overrides its name must start with its visible label. It failed before the fix, and the reviewer's mutations were rerun against it.
  - `cd mobile && npm test` passed 105 of 105, and check_all passed at `68a2f51`. An independent `/code-review high` and a re-review approved it.
  - Not tested: iOS Voice Control and Android Voice Access saying "Tap Done".
- #81 a location found for an older photo never replaces a newer one (`02c93a7`, the app session's, final-gate finding a). Before it, Retake while a location was still being found could let the older run finish last and overwrite the new photo's location, its note and its announcement, so the report went to the wrong place.
  - Each `locate()` run takes an id and drops its result if a newer run has started, the pattern the address entry already uses.
  - A parser-based guard in `mobile/scripts/place.test.mjs` failed on main and passes now, and the reviewer's mutants were rerun against it. `cd mobile && npm test` passed 105 of 105, and check_all passed at `6e2f8e4`. An independent `/code-review high` approved it.
  - On `fixline_pixel`, three back-to-back runs with the GPS moved between them each applied their own location. The overlap itself couldn't be reproduced on the emulator, so the guard test is the evidence for the race.
- #78 Result's loading and error states scroll, so Retry, Back to the photo and Cancel are reachable at AX5 (WCAG 1.4.4), and the address results' names start with their visible text (WCAG 2.5.3, Level A, found by the final gate) (`760c9a8`, the design session's).
  - Each state is its own keyed scroller, so one doesn't open at another's scroll offset. The found row is now named "‹address› · San Francisco. Use this address", and the not-found row "‹query› · not found in SF, send as text".
  - Guard tests fail on each regression the PR lists. `cd mobile && npm test` passed 109 of 109, and check_all passed at `29116c7` and `15e430d`. An independent review and a re-review found no blockers.
  - iOS Simulator before and after, at AX5 in portrait and in landscape: `docs/evidence/a11y/result-scroll/`.
  - Not tested: Android, and the address names read aloud (the unit tests pin the exact strings).
- #82 raises the floor to `python-multipart>=0.0.31` in `serve/requirements.txt` (`afb12e2`, the lead's). The final gate's delta review flagged CVE-2024-53981 below 0.0.18. OSV lists seven later advisories fixed in 0.0.22 to 0.0.31, and none for 0.0.31 or newer, so the floor is 0.0.31. The `.venv` has 0.0.33, so nothing running was exposed.
  - With a 0.0.30 constraint the requirements don't resolve. A fresh install passed 42 serve tests (1 skipped) and 50 eval tests, check_all passed at `f6e6746`, an independent review approved it (it reran the OSV queries and the tests at 0.0.31), and CI was green.
  - The shared API on 127.0.0.1:8000 was restarted on `afb12e2`, keyless. `/health` shows `ens2-siglip2-dinov2-s13` with `report_ready: false`. `/classify` answered 200 in 1.01 s, an EPS upload 400, `/context` 200 in 3.73 s, and a valid `/report` 503 in 0.05 s.
- #83 the Report screen's language Change/Done toggle is a button that reports whether the list is expanded, WCAG 4.1.2 (`8b2cad2`, the design session's, item S2 of the gate review). Before it, the toggle was announced as a link with no state.
  - Guard tests pin the role and the state, and the reviewer's own mutations failed them. `cd mobile && npm test` passed 111 of 111, check_all passed at `8962166`, and an independent review approved it.
  - iOS Simulator at the default size and AX5, open and closed: `docs/evidence/a11y/language-toggle/`.
  - Not tested: Android, VoiceOver and Accessibility Inspector. React Native's mapping is quoted in the PR.
- #84 Result's category picker and report each keep their own scroll position, and the "Show the English copy for the city" toggle is a button that reports whether it is expanded, WCAG 4.1.2 (`084872d`, the design session's, item S1 of the gate review, with the toggle in `980f011`).
  - `cd mobile && npm test` passed 113 of 113, and check_all passed at `362ed55`. Both of its commits had an independent review.
  - iOS Simulator screenshots: `docs/evidence/a11y/picker-scroll/`.
  - Not tested: Android and VoiceOver.
  - The reviews' notes, not fixed because the queue was frozen after #84: the English copy guard pins the toggle but not the block it shows, so inverting that condition would still pass; and the report card has no key, which is safe today because the report always returns to null before a new one arrives.
- The design session's combined TalkBack pass, at main `5fc4a05` (`docs/evidence/a11y/talkback-2026-12-04/`).
  - Setup: `fixline_pixel`, Android API 36, TalkBack 16.0. The spoken text is TalkBack's own text-to-speech strings, read from its VERBOSE log; no audio was recorded. Real TalkBack gestures were used.
  - Passed:
    - #60's announcements: "Photo added.", "Location found." and "Damaged sidewalk, 87 percent confident. Routed to SF Public Works."
    - #62's headings on the Report, Result, picker, Map and About screens.
    - #66's roles and labels: radio buttons with their checked state, the disabled Identify button, the confidence progress bar, and the +1 button.
    - #67's focus moves: onto the card title when a pin opens it, and back to "San Francisco, Heading" when it closes.
  - Blocker, WCAG 4.1.2 on Android: TalkBack reaches all 5 map pins but reads each as "Unlabelled". react-native-maps keeps the label only in a view tag there, and Expo Go can't take a native patch. The fix is a list alternative to the map, which also gives +1 a path off the map. Fixed by #72.
  - Moderate: the note field's only name is its placeholder. Fixed by #71.
  - Low:
    - the legend says "1 reports" (fixed by #72);
    - "Something else" has an empty segment in its label (fixed by #71);
    - the progress bar reads its value first;
    - some About text is split into extra stops (fixed by #146).
  - Not exercised:
    - the 911 card;
    - add-to-map and the failed +1, which would write to the live map;
    - address matches, which are announced on iOS only;
    - abstain;
    - VoiceOver.
- #85 the live map's copy of a report clips `title_en` and `address` to the 200 characters `reports:save` accepts, without splitting a character (`10190de`, the app session's, final-gate finding 7). Before it, a typed address over 200 characters that still geocoded in San Francisco made Add to map fail every time, Retry included. The full address still goes into the report and the copied details.
  - `mobile/src/mapText.ts` adds `clipForMap` and `MAP_TEXT_LIMIT = 200`. A test that parses `mapDraft` was written first and failed on `main`; `cd mobile && npm test` then passed 115 of 115, and check_all passed at `8c3204b`.
  - Not checked in the app, because that would write a test report to the live map.
  - Its review's notes on the parser-based guard: it checks only `mapDraft`'s first `return`, it matches spreads by their text, and any function named `clipForMap` satisfies it. A shorthand field fails it with a `TypeError` rather than a clear message.
- #86 the Map's place list reaches the tab bar instead of leaving a strip of live map under it, the hidden map takes no touches in list mode, and a place card says a GPS fix is "Phone's location when the report was made" rather than "Phone's GPS when the photo was taken" (`2835dc3`, the design session's, final-gate findings 3 and 6). The old wording was wrong for a chosen photo whose GPS couldn't be read (#68).
  - Each change has a guard test in `mobile/scripts/a11y.test.mjs` or `place.test.mjs` that failed on `main` before the fix. `cd mobile && npm test` passed 118 of 118, and check_all passed at `cf36e63`.
  - iOS Simulator screenshots, read only against the live map: `docs/evidence/map-list/`.
  - Not checked: Android (the tab bar pads the same inset there) and VoiceOver (no names, roles or order change).
  - In list mode with a card open, a tap in a gap no longer closes the card through the map; the card's Close button still does.
- #88 a keyless `/report` is always 503 and never touches the rate limit, the serve tests can't load a developer's key, and the upload error names WebP (`89219e8`, the lead's, final-gate findings 2, 8 and 15). Before it, a keyless server answered 503 five times and then 429, and the keyless calls used up the hourly and daily budgets a key would later need.
  - `serve/app.py` checks for a key after validating the body and before the limiter. `serve/tests/conftest.py` points `SNAP311_ENV` at a missing file and drops `ANTHROPIC_API_KEY` before any test imports the app, when pytest is given `serve/tests` as CI and check_all do.
  - Each test was written first and failed: the 6th keyless call got 429, and the key guard failed with a scratch key file. pytest passed 97, and check_all passed at `479b988`.
  - An independent review with a security pass found nothing at confidence 8 or more; its two nits are fixed in `d88818d`.
  - The API was restarted on `89219e8`: nine keyless `/report` calls in a row all returned 503.
- #87 `reports:save` caps every string argument and accepts only the 17 categories in `contracts/categories.json` (`b6e8db6`, the lead's, final-gate finding 4). Before it, only `title_en` and `address` were capped, so about 17 saves of about 1 MiB each could break the live map's query.
  - Caps: `title_en` and `address` 200 (unchanged, the same count as #85's `clipForMap`), `display_name` and `agency` 80, `language` 35, `model_label` and `submitted_label` 32, `model_version` 128. Each is well above the longest value the app sends today.
  - Tests written first: 18 failed before the fix. `cd convex && npm test` then passed 41 of 41, including all 17 categories with their real names and agencies, a 107-character default ensemble name, and the at-cap case in non-ASCII text. check_all passed at `1c4db34`.
  - An independent review with a security pass found nothing at confidence 8 or more. Its one low finding, a `model_version` cap of 64 that a default ensemble export would exceed, is fixed in `0ff42fb`. Left as nits: `model_label`, `submitted_label`, `display_name` and `agency` are length-capped free text, not checked against the contract.
  - Pushed to the dev deployment from a clean checkout of `main` at `b6e8db6`, with `npx convex dev --once`, on 2026-12-04 at 20:35 UTC ("Convex functions ready!"). The same refused call (an unknown category and a 201-character `title_en`) got "text field is too long" before the push and "unknown category" after it, so the new code is live; it wrote nothing, and `listRecent` shows no such row. `npx convex function-spec` lists the same six functions. The demo seed writes rows directly, and all its values fit the caps, so it was not rerun.
- Merged on Dec 4 2026 (PT), after the design session's review of `d028c46` (`docs/evidence/a11y/review-d028c46/report.md`):
  - #89 the tab bar's role reaches VoiceOver on iOS, WCAG 4.1.2 (`8c41e58`). Before it, React Native 0.88 mapped the `tab` and `tablist` roles to no iOS trait, so VoiceOver read a tab as "Selected, Report", with no role.
    - On iOS the bar is now a `tabbar` and each tab a `button`, and the current tab keeps `selected`. Android keeps `tab` inside a `tablist`. The visible tab bar doesn't change.
    - A source guard in `mobile/scripts/a11y.test.mjs` fails on main, and each of 7 mutations fails it. `cd mobile && npm test` passed 119 of 119, check_all passed at `f460784`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator at the default size and AX5: `docs/evidence/a11y/tab-role/`.
    - Not checked: VoiceOver's speech, including whether it adds "tab, 1 of 3"; Accessibility Inspector's traits, which need a macOS permission prompt that Dhruv would have to answer; and TalkBack, since Android's roles don't change.
  - #90 a selected button shows a check mark, not only a colour, WCAG 1.4.1 (`b3b5dd3`). Before it, `SecondaryButton` showed its selected state by colour alone. Against the unselected state, its text was 1.36:1, its border 2.15:1 and its fill 1.07:1. It is used by Same issue and Different, the report language chips, Copied, the place card's +1 once done, and "On the map · See it".
    - A selected button shows the `check` icon in place of its own, and at AX5 its label wraps beside the mark (`flexShrink: 1`).
    - A source guard fails on main, and each of 5 mutations fails it. `cd mobile && npm test` passed 120 of 120, check_all passed at `66e7070`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator, the duplicate choice before and after at the default size, and after at AX5: `docs/evidence/a11y/selected-mark/`.
    - Not checked: the language chips, Copied, +1 done and "On the map" on screen (the same component change), Android, VoiceOver and TalkBack (the name and state don't change).
  - #91 the duplicate check's result and its failure are announced, WCAG 4.1.3 (`c7857a2`). Before it, a screen reader user heard nothing when Result found open reports nearby or couldn't check.
    - The result reads, for example, "1 open report within 75 m. Say whether yours is the same issue." or "No open reports within 75 m." A failure reads "Duplicate check failed. Retry the check, or tick the box to file without it." Both go through the existing queued `announce()`, and the tick box never announces.
    - Tests were written first: against `d028c46`'s source, the three new tests failed. All 8 mutations are caught. `cd mobile && npm test` passed 123 of 123, check_all passed at `0b37b1d`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator at the default size and AX5, with the location at 2121 Mission St: `docs/evidence/a11y/duplicate-announce/`.
    - Not checked: VoiceOver's speech; the failure path on screen, because mock mode always returns a context, so only the tests cover it; and TalkBack. React Native 0.88 ignores `queue: true` on Android, so the duplicate check may cut off the classification (Known accessibility gaps; `docs/PHONE_RUN.md`, §4 step 13).
  - #92 the translated report and the language chips are tagged with their language, so VoiceOver can read them in that language's voice, WCAG 3.1.2 (`4184a62`). Before it, VoiceOver read a 中文 or Русский report, and the chips, with the device's voice.
    - The report's title, description and next steps, and the 911 card's body, carry `report.language`, and each chip carries its own tag. The tags are the app's existing ones in `mobile/src/languages.ts`: `en`, `es`, `zh-Hans`, `fil`, `vi` and `ru`. The English copy and the app's own text stay untagged.
    - Two source guards fail against `d028c46`'s source, and each of 9 mutations fails exactly one test. `cd mobile && npm test` passed 125 of 125, check_all passed at `172ea7f`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator at the default size and AX5, of the chips and a Spanish mock report: `docs/evidence/a11y/language-of-parts/`. The tag isn't visible, so these show only that the tagged views render as before.
    - Not checked: the voice VoiceOver uses, which needs an iPhone; and Android, where `accessibilityLanguage` has no effect in React Native 0.88. Language names inside English text, such as "Report in 中文", stayed untagged until #95 named them in English (below).
- The design session's fresh WCAG 2.1 AA review of main at `d028c46` (Dec 4, `docs/evidence/a11y/review-d028c46/report.md`, the reviewer's report copied byte for byte). A fresh subagent ran `design:accessibility-review` and read the `mobile/` source, with 33 iOS Simulator screenshots at the default size and AX5 (it opened 21). The screenshots aren't committed.
  - It counts 5 AA blockers. #89 to #92 fixed four of them, admitted by the coordinator as freeze exceptions (#89's and #90's descriptions). The fifth is the 1.5x cap on button, tab, title bar and brand bar text (1.4.4, S4). Dhruv approved 200%, and #96 fixed it (below).
  - It also finds that the portrait lock fails 1.3.4 (S5). Dhruv decided to unlock it, and #77 fixed it (below).
  - Its should-fix items and nits were listed under Known accessibility gaps. #103, the polish round (#105 to #111 and #113 to #116) and the delta gate's fixes (#117 to #119 and #121) fixed most of them; the rest are still there.
  - It couldn't verify, without a device: whether announcements survive the view swaps; whether the focus moves for the 911 card and the place card land; the map pins' labels under VoiceOver; the Android live region in the address entry; and the 911, error, translated-report and language-picker states, which have no screenshots.
- #77 the app follows the device orientation, WCAG 1.3.4 (`988869b`). Dhruv decided to unlock it: asked "Should Fixline stop being locked to portrait (WCAG 1.3.4, PR #77)?", he answered "Yes, unlock it" (#77's description). The portrait lock had come in with the first app commit (`cb8e836`).
  - `mobile/app.json` sets `"orientation": "default"`, and the Stack's `contentStyle` pads each screen by the left and right safe-area insets (`mobile/src/app/_layout.tsx`), so in landscape nothing runs under the Dynamic Island. The first version padded the whole stack, which would have stopped the edge swipe back in landscape on iOS 18 and earlier. #77 first listed that as suspected, the review rated it medium, and `6669d0c` moved the padding inside each screen.
  - Guards in `mobile/scripts/a11y.test.mjs` fail on the portrait lock, a Stack `orientation` option, an Info.plist orientation list, a root `SafeAreaView` around the stack, and a missing left padding. Each of the 5 mutations in #77's description fails exactly one test. `cd mobile && npm test` passed 127 of 127, check_all passed at `bd8e21f`, CI passed 3 of 3, and a review and a scoped re-review approved it with nits.
  - iOS Simulator, iPhone 17 Pro, mock mode: all four screens in landscape at the default size and AX5, and portrait again at the final head: `docs/evidence/a11y/orientation/`.
  - Not checked: Android in landscape, the camera and the system photo picker in landscape, the iOS 18 edge swipe on a device (the Simulator has iOS 26 only), and pin taps, which didn't register on the Simulator in either orientation (List mode works). These are in `docs/PHONE_RUN.md`, §4 step 15. Review nits left: the guards miss the iPhone-only `UISupportedInterfaceOrientations~iphone` key and an `orientation` option set inside a screen file, and pin grouping uses the window width, not the map's (`mobile/src/app/(tabs)/map.tsx:215`).
- The design session's final WCAG 2.1 AA review of main at `988869b`, after #89 to #92 and #77 (Dec 4, `docs/evidence/a11y/review-final-988869b/report.md`, the reviewer's report copied byte for byte). A fresh agent ran `design:accessibility-review` on the code in a detached worktree and opened 22 committed screenshots, which the report lists.
  - It verifies #89, #90, #91 and #77 as fixed, and #92 as fixed on iOS for the report text, the 911 card's body and the chips. Every text and UI colour pair passes contrast; the lowest is grey `#8D867B` on `#1E1C19` at 4.72:1.
  - It counts 3 AA blockers (Known accessibility gaps): the 1.5x cap on button, tab, title bar and brand bar text (1.4.4, S4, fixed since by #96); language names in their own script inside English text (3.1.2, fixed since by #95); and Android, where nothing carries a language tag (3.1.2, needs a dev build, Known limitations).
  - Its should-fix items and nits were listed under Known accessibility gaps. #103, the polish round (#105 to #111 and #113 to #116) and the delta gate's fixes (#117 to #119 and #121) fixed most of them; the rest are still there.
  - It couldn't verify, without a device: VoiceOver's speech (whether tabs get "tab, 1 of 3", which voice reads the `zh-Hans` and `fil` tags, whether queued announcements survive the view swaps, and whether the 911 focus move cuts off "Possible emergency"); where VoiceOver and TalkBack focus lands in each focus-loss case; whether VoiceOver reads the react-native-maps pins on iOS; TalkBack's order, since Android ignores `queue: true`; the iOS 18 edge swipe back in landscape; Android in landscape and at its largest font size, and the Android live region in the address entry; focus visibility for a keyboard, Switch Access and iOS Full Keyboard Access (2.4.7); the voice VoiceOver uses for the English UI when the device language isn't English (3.1.1); and Voice Control names. The phone run's §4 steps 13 to 15 cover all of these except the Android live region, focus visibility, the English voice on a non-English device and Voice Control names, with two limits: its focus check then named three of the focus-loss cases (choosing a report language, *Something else* and *Use this category*; it names six since the Dec 9 docs update), and the 911 check is in the paragraph after step 15, which needs a separately agreed keyed Claude report that comes back as an emergency (`docs/PHONE_RUN.md`).
- #95 English text names the report language in English, WCAG 3.1.2 (`7fbd397`). This fixes the final review's blocker 2. Before it, `languageName()` returned each language's own-script label, so the English voice read "Report in 中文" on Report, "Your report · 中文" on Result, Result's two "Claude … in 中文" hints, the "Your report is ready, in 中文." announcement and "report in 中文" on the Map card.
  - Each `LANGUAGES` entry in `mobile/src/languages.ts` gets an English `name`, matching `Intl.DisplayNames('en')`: English, Spanish, Simplified Chinese, Filipino, Vietnamese and Russian. `languageName()` returns it, and an unknown tag still falls back to the tag. The chips keep their native labels, tagged since #92, so a reader can still find their own language. No screen file changes.
  - A behaviour test and source guards in `mobile/scripts/a11y.test.mjs`; each of 9 mutations fails exactly one test. `cd mobile && npm test` passed 128 of 128, check_all passed at `7abef4e`, CI passed 3 of 3, and an independent review approved it.
  - iOS Simulator, mock mode, with 中文 chosen, at the default size, AX5 and in landscape: `docs/evidence/a11y/language-names/`. The older `docs/evidence/a11y/language-of-parts/` screenshots show the native names in English text, as they were at #92.
  - Not checked: VoiceOver and TalkBack speech, and Android, though `languageName()` has no platform branch. Two optional design nits from its review are under Known accessibility gaps.
- #96 button, tab, title bar and brand bar text grows to 200%, WCAG 1.4.4 (`e73d308`). This fixes the final review's blocker 1 (S4). Dhruv approved it: "Yes, go to 200%" (#96's description). Before it, `CHROME_FONT_SCALE = 1.5` stopped these labels at 150%, so 13 pt labels reached 19.5 pt where 200% needs 26 pt, and "Call 911" reached 24 pt where it needs 32 pt.
  - `CHROME_FONT_SCALE` is now 2 in `mobile/src/components/Text.tsx`, the same as body text. At 2x the title bar's title shrinks, with a 12 pt gap before the time (since #380 the time is on the first line of Result's page, not in the bar), and PrimaryButton labels wrap and centre. The language chips go three to a row below a font scale of 1.3, two from 1.3 and one from 1.75. The step counters "1 / 2" and "2 / 2" use no-break spaces, so a wrapped title never leaves "2" alone on a line.
  - Guards in `mobile/scripts/a11y.test.mjs` cover both caps, every `maxFontSizeMultiplier` in `mobile/src`, the title bar, the button labels, the chip widths and the step counters; each of 17 mutations fails exactly one test. `cd mobile && npm test` passed 132 of 132, check_all passed at the final head `e7860e7`, and CI passed 3 of 3. An independent review asked for two changes, the title bar overlap and a missing chip threshold, then approved them.
  - iOS Simulator, iPhone 17 Pro, 46 screenshots at the default size in portrait and at AX5 in portrait and landscape: `docs/evidence/a11y/chrome-text-200/`. At AX5 no title bar, brand bar or tab bar text is clipped or overlapping, and button and tab labels wrap only at spaces.
  - Not checked: VoiceOver and TalkBack, since no names, roles or reading order change; Android, whose font scale reaches 2x at its largest setting; and a place card opened from a pin, because pin taps don't register in the Simulator, so the card was opened from the list.
- #100 the secondary Copy button's name starts with "Copied" while it shows it, WCAG 2.5.3, Level A (`b30db5c`). This fixes the one Level A blocker in the design session's fresh accessibility review of `4768cc8` (`docs/evidence/a11y/review-4768cc8/report.md`, blocker 1). Before it, the button showed "COPIED" for 2.5 s while its name stayed "Copy details for the city", so "Tap Copied" in Voice Control found nothing. The final review had listed it as a should-fix. While copied, the name is now "Copied. Copy details for the city".
  - A guard in `mobile/scripts/a11y.test.mjs` parses `result.tsx` with TypeScript and checks both Copy buttons' names, copied and not. It failed on `38f51b3`, and each of 7 mutations fails exactly one test. check_all passed at `fab04e8`, and an independent review approved it.
  - iOS Simulator, mock mode, before and after the tap: `docs/evidence/a11y/copied-name/`.
  - Not checked: VoiceOver, Voice Control, the Accessibility Inspector, Android and TalkBack. The name comes from the test, which evaluates the shipped expression. #100's two Copy-button follow-ups were fixed later in #110: both buttons now read "Copied. <label>", and the secondary one no longer reports "selected".
- #101 Take photo and Choose photo show a spinner from the tap until the picker returns, and the other photo button is disabled meanwhile (`720406e`). Retake shows one while a picker it opened is opening. It may explain the camera second-tap sighting (Next, item 2), which is still not reproduced. Before it, the app showed nothing while Android brought up the permission dialog and then the camera, so a second tap hit the `picking` guard and was silently ignored (#101's description).
  - On `fixline_pixel` (Expo Go 58.0.5), logcat put those waits at up to 7.0 s before the permission dialog was drawn, under stress, and 0.35 to 1.8 s from Allow to the camera intent. The fix covers both. The camera app's own start, 2.3 s at low load and up to 12.8 s under stress, shows its own black window, which the app can't change.
  - The first tap opened the camera in all 10 runs without the fix (4 on Dec 3, 5 on Dec 8, 1 at low load), and in every run with the fix, which #101 doesn't count. No run showed a dropped launch.
  - Two tests in `mobile/scripts/place.test.mjs` failed first, and the photo-button test caught 7 of 7 mutations. check_all passed at `28e9aeb`, and a fresh `/code-review high` found no important finding.
  - Emulator screenshots before and after: `docs/evidence/android/camera-busy/`.
  - Not checked: a physical phone, iOS, and TalkBack reading the busy state. The screenshots didn't catch Retake's spinner when Take photo is picked from it, because the permission dialog and the camera covered the app almost at once (#101's description).
- Merged on Dec 8 2026 (PT): #103, and the first half of the polish round (#105 to #111). For the polish round, Dhruv asked for everything that didn't need him (`docs/DECISIONS.md`, 2026-12-08). The coordinator split the open accessibility gaps and gate nits by file owner: App took A1 to A3, and design took D1 to D5.
  - Each PR records a mutation check, `check_all.sh --no-cache` passing at its head, and at least one fresh review (its description). Each merged with green CI.
  - Each also records tests that failed first, except #103, which records guards and mutations only.
  - #105's check_all ran at `878c5d8`, one commit before its final merge of main.
  - #105 `npm run accuracy` never writes null over the app's numbers, and the accuracy test fails when `src/accuracy.json` is null while `reports/final_eval.json` exists (`c79fab3`, the App session's, final gate nit 11). `npm test` passed 139 of 139, and check_all passed at `878c5d8`.
  - #106 Result's parts read cleanly and fit large text (`fb6ca3e`, the App session's, A3).
    - The duplicate row reads "1 open report", and the duplicate check says "No open reports of this kind within 75 m." or "… Choose Same issue or Different." (#91's review nits).
    - The confidence bar is a fixed reading, not a progress bar, and pipeline steps include their time. The loading skeleton is hidden from screen readers, the title bar's clock shows whole seconds, and "Something else" shows a chevron instead of an empty radio circle.
    - From a font scale of 1.3 the evidence table's labels sit above their values, so "CONFIDENCE" and the "…" mark are whole at AX5.
    - `npm test` passed 147 of 147, and check_all passed at `eb9e2c5`. iOS Simulator: `docs/evidence/a11y/result-parts-polish/`. Not heard on a screen reader.
  - #103 tags the report-language text for TalkBack on Android (`92cdb36`, the design session's, WCAG 3.1.2). Dhruv chose to start it, then to merge it once touch worked again (`docs/DECISIONS.md`, 2026-12-08).
    - A local native module, `mobile/modules/locale-a11y`, adds `LocaleA11yView`, which wraps the language chips, the report's title, description and next steps, and the 911 card's body in a `LocaleSpan`. It exists only in a dev or store build. In Expo Go and on iOS the app keeps `accessibilityLanguage`.
    - TalkBack 16 on a dev build (`fixline_talkback`): each chip is read once with its role and state, by touch, swipe and keyboard. Reading the report by word or by character uses the report's language. A whole-item read still uses the window's locale on Android 14 and later, so the voice doesn't switch (`docs/evidence/a11y/android-lang/talkback-speech.md`; Known limitations).
    - `npm test` passed 151 of 151, 27 of 27 mutations were caught, and check_all passed at `d26ee6b`. Its review nits are under Known accessibility gaps.
  - #108 the Report tab keeps screen reader focus, speaks after it, and calls the phone's fix "Phone" (`cf5f2cc`, the App session's, A2).
    - Choosing a report language moves focus to the "Report in" row. The location Change opens the address field focused. Leaving the address entry focuses the location row. "Use my location instead" focuses "Finding the location…", then the location or the warning.
    - The photo chip reads "Phone" and Result "Phone location" instead of GPS (the #86 review's finding). The note field's hint gives the 500-character limit, and reaching it is announced once.
    - Speech waits 500 ms after a focus move, so the move doesn't cut it off.
    - TalkBack on `fixline_talkback` passed six flows (`docs/evidence/a11y/report-tab-focus/talkback.md`). `npm test` passed 160 of 160, and check_all passed at `7e2d8f8`.
    - Not checked: VoiceOver; an address resolving and "send as text" on TalkBack; and the language focus in a dev build, where a chip press comes through #103's overlay.
  - #107 `TextLink` is a button by default, and the brand bar is one "Fixline SF" heading (`5db0fe9`, the design session's, D1, WCAG 4.1.2 and 1.3.1). Retry check, both Change controls, "Use my location instead", Cancel and "Allow location in Settings" are now announced as buttons.
    - TalkBack read both Change controls, "Use my location instead" and Cancel as buttons, and the brand bar as "Fixline SF, Heading" (`docs/evidence/a11y/textlink-role/`). Retry check uses the same default, but mock mode can't make it appear, so it wasn't heard. `npm test` passed 162 after merging main, and check_all passed at `18ef197`.
    - On Android the brand bar adds one keyboard stop before Take photo. Not checked: VoiceOver.
  - #109 48 pt targets, wrapping at large text, and one lookup per Search (`f400174`, the design session's, D2).
    - The title bar's Back (24.0 pt tall before), the acknowledgement checkbox and the address input reach 48 pt. The address input takes at most 200 characters.
    - The address links and a fault card's head wrap at AX5. Search cancels the 700 ms delayed lookup, which fixes final gate nit 9.
    - `npm test` passed 168 of 168, 28 of 28 mutants were caught, and check_all passed at `887be43`. iOS Simulator: `docs/evidence/a11y/targets-reflow/`. Not checked: Android and screen readers (no focus or name changes).
  - #110 Result keeps screen reader focus across its view swaps (`cbacdc4`, the App session's, A1).
    - Each swap moves focus to the new view's heading after 250 ms. "Something else" focuses the first new category, and the categories are one radio group. A written report takes focus at its title.
    - Speech follows 500 ms after the focus move. "Writing your report" and the duplicate check's start are announced, and nothing is said once Result is gone.
    - "Identifying…" takes focus on Retry instead of being a live region (final gate nit 10). The 911 card scrolls into view once per report (final gate nit 12).
    - Both Copy buttons are named "Copied. <label>" while copied, and the secondary one no longer reports "selected".
    - TalkBack on a dev build with #103's module passed eight flows (`docs/evidence/a11y/result-focus/talkback.md`). `npm test` passed 177 of 177, and check_all passed at `37b0a0e`.
    - Not heard: Retry after a failed identification, the 911 card, a non-English report, and VoiceOver. Its review's follow-ups are under Known accessibility gaps.
  - #111 the map card follows its place, Close returns focus to its row, and the list shows the selection (`99a3e95`, the design session's, D3a).
    - An open card stays on the place the user opened when new reports regroup it (final gate finding 5). A place that leaves the map closes its card, moves focus to "San Francisco" and says so 500 ms later.
    - Close returns focus to the place's list row when the list shows it, and the card has `onAccessibilityEscape`. List rows carry `selected` in their state and show an accent bar and a check mark.
    - `mobile/scripts/map.test.mjs` runs 1000 random rounds of regroups. `npm test` passed 194 of 194, 37 of 37 mutants were caught, and check_all passed at `4b2acec`. TalkBack caught a crash on Close before the PR opened, and it is fixed (`docs/evidence/a11y/map-card-list/`).
    - Not checked: VoiceOver, and a real regroup on a device, which needs a new report on the live map.
- Merged on Dec 9 2026 (PT), with the same checks except where an entry says otherwise:
  - the rest of the polish round (#113 to #116);
  - #112's dependency update;
  - the delta gate's fixes (#117 to #119 and #121).
  - #113 the Map reads its heading before the pins, shows an offline state, says when it loads, and survives a failed query (`ec86050`, the design session's, D3b).
    - The map starts below the summary, so TalkBack reads "San Francisco", List and the legend first. Pins group by the map's measured size, not the window's.
    - After 8 s with no data and no socket, "Can't reach the live map" shows, with a heading. "Live map loaded. 7 reports at 5 places." is spoken once. A failed query shows "The live map couldn't load" with Try again instead of crashing the app.
    - TalkBack passed each check (`docs/evidence/a11y/map-status/notes.md`). The emulator was too slow for TalkBack's double-tap during the rerun at `c763e1e`, so the Map tab was opened with the app's own link (#113's description).
    - `npm test` passed 206 of 206, 40 of 41 mutants were caught (the survivor can't change what anyone hears), and check_all passed at `bc58064`.
    - Not checked: VoiceOver, a real server-side query error, and Android in landscape. Its follow-ups are under Known accessibility gaps.
  - #114 Add to map keeps focus, drops Retry after a refusal, and says what went wrong (`02cffda`, the design session's, D4).
    - One button changes in place, from "Add to map" to "Retry add to map" or "On the map · See it", so focus stays on it, and "Added to the live map." follows 500 ms later.
    - A refusal (a `ConvexError` other than the rate limit) removes Retry and focuses "The live map can't take this report. …". The rate limit and other failures keep Retry, each with its own message. This fixes the #85 review's note about Retry after a refusal.
    - After 1.5 s offline while saving, the button shows "No connection…".
    - TalkBack heard saved, failed, refused and busy (`docs/evidence/a11y/add-to-map/notes.md`). `npm test` passed 211 of 211, all 43 client and 4 server mutants were caught, and check_all passed at `31e6a8f`.
    - Nothing was written to the live map: every outcome was made in the app. Not checked: VoiceOver, a real refusal or rate limit from the deployment, and TalkBack on "No connection" and on a late outcome.
  - #112 the latest Expo SDK 58 and patched dependencies (`76a290d`, the lead's): expo 58.1.2, react-native 0.88.1, react-native-screens 4.31.0, react-native-safe-area-context 5.11.1, node-forge 1.4.4, ws 7.5.14 and 8.23.1, and cross-spawn 7.1.2.
    - `npm audit` in `mobile/` went from 1 critical, 5 high and 5 moderate to 0, 2 and 4 (Known limitations, security). `expo-doctor` passed 20 of 20 checks (#112's description).
    - Expo Go smoke runs at `0c52870` both passed with no JS errors (`docs/evidence/deps-112/`). On iOS (lead), the run used the iPhone 17 Pro Simulator with Metro's cache cleared. On Android (App), it used `fixline_pixel`, and the top insets match main.
    - check_all passed at `0c52870`, after main `02cffda` was merged in: 608 files, mobile 211 tests, convex 41 (#112's description). The last commit, `b85f930`, only adds the evidence files. It records no failing test or mutation check, since it changes no app source, only `mobile/package.json` and the lockfile.
    - Not verified: the native side of react-native 0.88.1 and react-native-safe-area-context 5.11.1, which Expo Go doesn't run, and the `locale-a11y` dev build on the new versions (Known limitations).
  - #115 large text fits the card labels, the pin badge and the icons, and Android pins sit on their point (`3e05776`, the design session's, D3c).
    - From a font scale of 1.3 the card's labels sit above their values, so "LOCATION" is whole at AX5. The rule moves to `mobile/src/textScale.ts`, shared with the evidence table.
    - The pin's count badge scales up to 2x. Android grows the marker box, to 96 pt at 2x. iOS keeps 48 pt and draws the badge past it. The check mark and button icons scale with their labels.
    - Every Android pin and area ring was drawn 24 dp north of its report, because react-native-maps anchors a marker at its bottom centre. Both now anchor at the centre.
    - `npm test` passed 219 of 219, 40 of 40 mutants were caught, and check_all passed at `f217a15`. Evidence: `docs/evidence/a11y/large-text-labels/`, taken on react-native 0.88.0, before #112 was merged in. Its follow-ups are under Known accessibility gaps.
  - #116 a first-open welcome (`9083088`, the design session's, D5), at Dhruv's request (`docs/DECISIONS.md`, 2026-12-09).
    - Three cards say what Fixline does, that it never files for you, and where the photo and location go. Skip is always there. It shows once (a `welcome-seen` file; if the file can't be read, it shows), and About's "How Fixline works" reopens it.
    - About's "It never stores your photo" became "It doesn't save your photo", followed by what is sent and to whom.
    - TalkBack: focus lands on card 1's heading, Next moves it to card 2's, and Back closes the welcome (`docs/evidence/a11y/welcome/`). `npm test` passed 237 of 237, 36 of 36 mutants were caught, and check_all passed at `c931841`.
    - Not checked: VoiceOver, including where first focus lands and the escape gesture, and a real fresh install. The Android Escape key doesn't close it, because React Native 0.88 needs a native flag that Expo Go can't set; Back does.
  - The delta gate over `b6e8db6..9083088`, on Dec 9.
    - `/code-review max` found 3 important findings and 11 nits (`docs/evidence/gate-b6e8db6-9083088/code-review.md`).
    - `/security-review` found nothing at confidence 8 or more. Its two notes on the privacy copy scored 4 and 6 (`docs/evidence/gate-b6e8db6-9083088/security-review.md`).
    - Fixed: important 1 and 3 in #117, and important 2 in #119 (below). Nit 7 is fixed in #118, nits 4, 5, 6, 8 and 11 in #121, and nits 9 and 10, the stale `docs/PHONE_RUN.md` and STATUS lines, in the Dec 9 docs update (#120). Nits 12 to 14 are under "Gate findings left open".
  - The final accessibility review of `9083088`, on Dec 9 (`docs/evidence/a11y/review-final-9083088/report.md`, the reviewer's report copied byte for byte). A fresh agent ran `design:accessibility-review` on the source and the committed screenshots. It found no WCAG 2.1 AA blocker.
    - Of its 11 items, 2, 4 and 5 are fixed in #119, and 3, 7 and 9 in #118. Item 11 was already fixed by #106 (#118's description). Items 8 and 10 are fixed in #121. Item 6 is recorded under Known accessibility gaps. Item 1, the pin colour, is fixed in #125 with a letter per agency. Dhruv kept the letters on Dec 17, and #151 made them clearer (Done).
    - It assumes VoiceOver behaves as the code intends: all the focus and speech evidence is TalkBack.
  - #117 Add to map can't add a report twice across the category picker, and "Also seen on" uses the San Francisco date (`7fb5544`, the App session's, gate important 1 and 3).
    - Result keeps each report's save outcome, so the button that comes back after the picker shows the real state, even mid-save while offline.
    - `sanFranciscoDate()` formats the date in America/Los_Angeles. Its fallbacks never use UTC.
    - `npm test` passed 242 of 242, 42 of 43 mutations were caught (the survivor is equivalent), and check_all passed at `82cbe01`.
    - Hermes probes on the Android emulator and the iOS Simulator, with the phone on Tokyo time, still wrote San Francisco's date (#117's description and its comment). The probe builds weren't committed.
    - Not checked: gate 1 on a device, which needs a save to the live map.
  - #119 focus after Retry check, Report it too and a ring zoom, the map at large text, and +1 (`12e4845`, the design session's, accessibility review items 2, 4 and 5, gate important 2).
    - Retry check moves focus to "Checking open city reports", then to the result row or back to Retry check.
    - "Report it too" focuses the Report screen's Fixline heading. A ring zoom focuses "San Francisco" and says "Zoomed in on N places."
    - With a card open, the Summary collapses to the heading and the toggle, and the card covers the map or list, when space is tight: at large text, or with under 72 pt showing.
    - "+1 added" survives a regroup, and the +1 goes on the report the user opened.
    - Android Back right after "Report it too" returns to the Map with the card open. Every other Back is as before.
    - `npm test` has 287 tests, 65 of 65 mutants were caught, and check_all passed at `7080b9e`. Its description doesn't record tests failing first. TalkBack heard the Report it too focus and the Back sequence (`docs/evidence/a11y/focus-landscape/notes.md`).
    - Not checked on a device: the ring zoom, Retry check on TalkBack, Android's largest font in landscape, and VoiceOver.
  - #118 Report focus follows a new photo, the location warning is said once, and Result's roles (`51c1b05`, the App session's, gate nit 7 and accessibility review items 3, 7, 9 and 11).
    - After the camera or library closes, focus goes to "Finding the location…", then the location line or the warning, and "Photo added." is spoken after it.
    - The warning focuses its heading ("Outside San Francisco" or "No location yet"), then speaks the note once.
    - The fault card's dead alert role is gone, and "Open sf311.org" is a link. The clipped "…" (item 11) was already fixed by #106 and is whole at AX5.
    - TalkBack passed library and camera (`docs/evidence/a11y/gate-a11y-nits/talkback.md`). With location access off, both lines are spoken, but focus stays on the top heading, because the permission controller's window makes TalkBack drop the move.
    - `npm test` passed 293 of 293 after merging #119, 30 of 30 mutations were caught, and check_all passed at `8f85f78`. Not checked: VoiceOver.
  - #121 the place card's rows, the welcome as the first screen, when the live map counts as unreachable, and where the data goes (`8c86333`, the design session's, accessibility review items 8 and 10, delta gate nits 4, 5, 6, 8 and 11).
    - Each card row is one screen reader stop, read as "Label: value", with times and distances spelled out, such as "41 days ago" and "within 75 meters". TalkBack read each row as one stop. Nothing changes on screen.
    - On first open, the tabs layout redirects to the welcome, so Report isn't spoken behind it. Closing it shows the tabs, which fade in. The welcome marks itself as opened when it mounts, so a cold deep link no longer shows it twice.
    - The Map counts as offline after 8 s without data, whatever the socket says. Its panel now reads "The map loads by itself once it can connect. If you're offline, check your internet connection."
    - Add to map's waiting note shows when a save stalls for 8 s, or 1.5 s after a connection the app had is lost. On a cold start that never connects, it waits 8 s. It now reads "Can't reach the live map yet. Keep Fixline open, and it's added once the connection is back." It no longer promises an offline save (gate nit 8).
    - Opening a card cancels a pending "place gone" focus and speech (gate nit 6).
    - The welcome's card 3 and About now say three more things (gate nit 11): the note goes along with the photo and the location; the phone's map service, Apple or Google, turns the location into an address; and Fixline's server asks DataSF for similar reports nearby.
    - `npm test` has 307 tests, 30 of 30 mutants were caught, and check_all passed at `87f61ec` (#121's description, which doesn't record tests failing first). Evidence: `docs/evidence/a11y/card-rows-welcome-wait/notes.md`.
    - Not checked on a device: VoiceOver, the 1.5 s note after a real connection drop or a stall on an open socket, and the tabs' fade.
- Merged on Dec 10 and 11 2026 (PT): the follow-up round F, #122 to #134, from main `a8d7679`. Dhruv's instruction for it, quoted as written: "you do all work loop and make other agents do" (`docs/DECISIONS.md`, 2026-12-10).
  - The coordinator routed the open follow-ups by file owner: the lead took F-L1 (#122) and this docs update, App F-A1 to F-A4, and design F-D1 to F-D4.
  - Each PR records a mutation check, `check_all.sh --no-cache` passing at its head, and at least one fresh review (its description). Each merged with green CI. #122, #124, #126, #128 and #129 also record tests that failed first, and #134 records that its welcome and map tests fail on the old code.
  - #122 the API holds every request to its 11 MB body limit while the body streams, and `/classify` reads at most 10 MB and one byte of an upload (`56311cd`, the lead's, F-L1). This fixes item 1 of "Known limitations, security".
    - Before it, the guard read only the `Content-Length` header, so a chunked upload skipped it, and `/classify` read the whole upload before its 10 MB check. In a scratch run on `main`'s code, `/report` and `/classify` each read all 52.4 MB of a 50 MB chunked upload.
    - `BodySizeLimit`, an ASGI middleware in `serve/app.py`, refuses a declared length over 11 MB, or one of more than 20 digits, before reading any of the body. Otherwise it counts the bytes as they arrive. Past 11 MB it stops reading and answers 413 `too_large` with `connection: close`. It never starts a second response, and it re-raises any error the limit didn't cause.
    - On scratch servers with the PR's code, the same upload was refused after about 13.2 MB on `/report` and 13.9 MB on `/classify`.
    - `pytest serve/tests` passed 56 with 1 skipped, 16 of 16 mutations were caught, and check_all passed at `ea65615`. A fresh review found nothing important. Two delta reviews followed, and their loop guard and exception-group check are in `ea65615`.
    - The shared API was restarted on `56311cd` (`docs/RELEASE.md`, Deploy).
  - #124 Result's focus moves wait for React to commit the new view, a report waits out the category picker, and the Report tab's speech follows its own focus move (`d197eac`, the App session's, F-A1 and F-A2, #110's, #118's and #108's follow-ups).
    - A report or a failure that arrives while the picker is open is held. It is said once the picker closes on the same category, and dropped if the category changes.
    - Focus and speech start from an effect after the commit, and a new move cancels the older one.
    - Cancel or "Use this category" on a 911 report leaves focus to the 911 card's own move, so focus moves once.
    - "Couldn't write the report" goes through the speech queue, and `say()` stops once Result has gone.
    - CopyButton says "Copied" on iOS only. TalkBack reads the button's new name, "Copied. Copy report", by itself.
    - On the Report tab, queued speech is tagged with its focus move, so an older move's timer can't say a newer warning before focus reaches its heading.
    - `npm test` passed 312 of 312, mutations were caught 24 of 24 on Result and 7 of 8 on the Report tab (the survivor is equivalent), and check_all passed at `ea3c022`. TalkBack passed three flows (`docs/evidence/a11y/result-followups/talkback.md`).
    - Not checked: the 911 flows, which mock mode can't produce, and VoiceOver.
  - #123 one focus helper, `moveFocus` in `mobile/src/components/ui.tsx`, built on React Native's `sendAccessibilityEvent(ref, 'focus')` in place of the deprecated `setAccessibilityFocus` (`76c6ac3`, the design session's, F-D2). It moves the welcome, the map, the place card, Add to map and the brand bar onto it, and #129 moves App's screens (below).
    - The review traced both calls to the same native operation on each platform, so nothing should sound different.
    - 317 tests pass, 9 of 9 mutations were caught, and check_all passed at `2c4b778`.
    - Not checked on a device: its TalkBack run was stopped when the host's load average reached 28 and the emulator stopped responding. The phone run checks it.
  - #125 each map pin and legend dot shows its agency's letter as well as its colour, WCAG 1.4.1 (`533cf72`, the design session's, F-D1, the `9083088` review's item 1).
    - The letters, D, M, P and O, were the coordinator's call under Dhruv's "you do all work" (`docs/DECISIONS.md`, 2026-12-10). Each is the first letter of the code the legend already shows (DPW, MTA, PUC, OTH). On Dec 17 Dhruv kept them and asked for the quirks to be fixed, and #151 changed P to U and O to H (Done).
    - They are dark asphalt, at 6.6:1 to 7.5:1 on the unchanged colours, and hidden from screen readers, which already hear the agency in words.
    - The dots grow with the text up to 2x. On Android a counted pin's box grows just enough to hold its badge. On iOS a selected counted pin no longer draws its ring over the count.
    - 327 tests pass, 20 of 20 mutations were caught, and check_all passed at `3555bf6`. iOS Simulator at the default size and AX5, and Android at font scale 2.0: `docs/evidence/a11y/pin-letters/`.
    - Not checked: VoiceOver, and a badge of 2 or more digits on Android, since the live map has no place with 10 reports. Kept after the review, and fixed in #151: "O" looks like a zero in this font, and "P" is SFPUC while the card calls DPW "Public Works".
  - #126 the duplicate check's two choices are a radio group, WCAG 1.3.1, and a newer Report focus move stops the older one's timer (`a73aa76`, the App session's, F-A3).
    - "Same issue · add mine" and "Different · file anyway" are radios with their checked state, inside a `radiogroup`.
    - The language chips' `radiogroup` had never reached Android, because Fabric flattens a View that has only layout styles. #126 kept it with `collapsable={false}`, and #128 took it out again (below).
    - On the Report tab, the focus and speech timers live in a ref that `focusNext()` clears. So an older move can't focus "Finding the location…" after a newer one has started, and its queued speech carries to the newer move.
    - `npm test` passed 330 of 330, 10 of 10 mutations were caught, and check_all passed at `f2dd020`. TalkBack passed five checks (`docs/evidence/a11y/duplicate-radiogroup/talkback.md`).
    - Not checked: VoiceOver. TalkBack reads each radio's state and role, but not "1 of 2". Google's Location Accuracy dialog can pause the app before "Finding the location…" takes focus, on `main` too, and focus then lands on the found location.
  - #127 the place card's +1 survives closing and reopening the card, a removed report offers no Retry, and a map tap moves focus (`df14895`, the design session's, F-D3a).
    - A +1, saved or still saving, is remembered for the app session (`mobile/src/plusOnes.ts`). A reopened card shows "+1 added" or follows the same request. The review found that a +1 still saving could otherwise be offered again.
    - `ConvexError('report not found')` shows "Report removed", with no Retry, and says "This report is no longer on the map."
    - With a card open, a direct tap on the map closes it and moves focus to the "San Francisco" header.
    - 341 tests pass, 15 of 15 mutations were caught, and check_all passed at `0e16bc8`. Evidence: `docs/evidence/a11y/card-followups/notes.md`.
    - On TalkBack a double tap on the Google Map view never reaches `onPress`, so TalkBack users still close the card with Close or Back. Not checked on a device: the +1 paths, which write to the live map, and VoiceOver.
  - #128 the language chips keep TalkBack focus on native builds again (`835e24e`, the App session's), a regression from #126.
    - In a dev build each chip is drawn with #103's `LocaleA11yView` overlay, which doesn't keep TalkBack's hover. With #126's kept `radiogroup`, TalkBack moved focus from the chip to the row, and a double tap selected nothing.
    - The row is a plain View again, the same native tree as before #126. The chips stay radios with their checked state, but aren't grouped (Known accessibility gaps).
    - `npm test` passed 341 of 341, 4 of 4 mutations were caught, and check_all passed at `6c96a81`. On the existing dev build, with only the JS from Metro and no new native build, TalkBack compared three versions of the row (`docs/evidence/a11y/language-group-focus/talkback.md`).
  - #129 the Report tab, Result and the 911 card move focus through `moveFocus` too (`8e0c2fb`, the App session's, F-A4). `mobile/scripts/focus.test.mjs` now fails if any file in `mobile/src` uses `setAccessibilityFocus` or `findNodeHandle`.
    - 8 tests failed before the change. `npm test` passed 341 of 341, 10 of 10 mutations were caught, and check_all passed at `f456349`.
    - TalkBack passed seven flows, in Expo Go and on the existing dev build with only the JS from Metro (#129's description).
    - Not checked: the 911 card's focus move, which mock mode can't produce, and VoiceOver.
  - #130 the live map says when it stops updating, Try again waits while offline, and a load on another tab is announced on return (`7d6177b`, the design session's, F-D3b, #113's follow-ups). The coordinator approved the copy.
    - When a loaded map has had no connection for 8 s, it shows "The live map isn't updating" and "Places shown may be out of date. They update by themselves once Fixline can connect." This is spoken once per drop, and focus doesn't move. Once the map has synced again, it says "The live map is updating again.", but only if the panel was shown.
    - Try again while offline shows "Still can't reach the live map. Fixline tries again by itself once it can connect." and retries once the map has synced.
    - Time without a connection counts only while the app is active, and "synced" waits for Convex's retry count to return to 0.
    - 350 tests pass, mutations were caught 9 of 9 and 13 of 13, and check_all passed at `ca2d727`. iOS Simulator against the live map, with the connection cut through a local relay: `docs/evidence/a11y/map-status-followups/notes.md`.
    - Not checked: the speech on a device, Try again while offline, and Android.
  - #131 area rings hold their count at large text, Android groups pins by its 2x box, and the ring's count is centred (`4015a8d`, the design session's, F-D3c, #115's follow-ups).
    - At default text a ring is unchanged. At large text it grows to hold its digits, and on Android its box grows with it. iOS keeps a 48 pt box.
    - On Android the grouping cell grows with the text, to 112 pt at 2x, so pins whose enlarged boxes would overlap group into a ring. iOS keeps 56 pt.
    - At AX5 on iOS the count sat 3.3 pt below the ring's centre. With its line height equal to its font size, it is 0.7 pt from the centre.
    - 357 tests pass, 7 of 7 mutations were caught, and check_all passed at `b0df418`. iOS Simulator at AX5 and Android at font scale 2.0: `docs/evidence/a11y/area-rings/notes.md`.
    - Not checked: counts of 10 or more (the live map has 7 reports), tapping a ring at 2x on Android, and screen readers on rings. Rings either side of a grouping cell's edge can still overlap, at 1x too (F-D3d, Known accessibility gaps).
  - #132 Add to map says "Saving…" while saving, drops a stale ", busy", and keeps its waiting note to a deadline (`75626d3`, the design session's, F-D4a, #114's and #121's follow-ups).
    - While saving, the button is named "Saving…".
    - `SecondaryButton` takes an optional `busy`, and Add to map passes `false`. So TalkBack shouldn't start "On the map · See it, busy" and cut it off; that mechanism comes from React Native's source and hasn't been heard.
    - The note shows 8 s after the save starts, or after 1.5 s of a socket that stays down, however the socket flaps, and never after the save has settled.
    - 357 tests pass, 11 of 11 mutations were caught, and check_all passed at `b36789a`.
    - Not checked on a device: the host's load stayed above 15 for over an hour, so on the coordinator's rule its TalkBack check went to the phone run. Its review's deferred items are under Known accessibility gaps.
  - #133 the welcome's minors, TalkBack's Expand and Collapse on `TextLink`, and the place card's +1 says "Saving…" (`0d72088`, the design session's, F-D4b, #116's and #121's follow-ups).
    - About's "How Fixline works" takes its name from `BRAND`, and a quick double tap opens one welcome.
    - The welcome's close latch lets go after 1 s, so a dropped `router.back()` can't leave Skip and Back doing nothing. The end-of-round gate found that this let a slow close navigate twice, and #134 took the release out again (below).
    - The store guard pins `seen: () => flag().exists`.
    - `TextLink` lists the Expand or Collapse action that applies, and runs its press when TalkBack's actions menu chooses it. This fixes the language toggle (#83) and the English copy toggle (#84).
    - The welcome is a card on first open and a full-screen modal only from About, which drops a development warning. Nothing looks different.
    - The card's +1 is named "Saving…" while saving and passes `busy={false}`. A card reopened just as its +1 settles no longer sticks at "Saving…", a race from #127.
    - 361 tests pass, mutations were caught 11 of 11 and 4 of 4, and check_all passed at `aa1f3ee`.
    - Not checked on a device, under the same host load. The phone run checks TalkBack's Expand and Collapse, a double tap on About's link, and the +1's "Saving…".
  - The end-of-round gate over `a8d7679..0d72088`, run by the App session on Dec 11 (`docs/evidence/gate-a8d7679-0d72088/code-review.md` and `security-review.md`, the reports copied byte for byte).
    - `/code-review high` found 2 important findings and 2 nits, all in the design lane.
    - `/security-review` found no finding. It cleared `BodySizeLimit`, the `/classify` read cap and the app's new error handling.
    - #134 (F-G1) fixed important 1, the welcome's close latch letting go mid-navigation, important 2, the map's load and offline news being postponed by each cluster update, and nit 4, a "+1 gone" result not remembered across a reopen.
    - Nit 3, a remounted Add to map restarting its waiting-note clock, was fixed later in #148 (`ea29141`, below).
  - #134 the welcome closes once, the map's news isn't postponed by updates, and a +1 on a removed report is remembered (`2ad1610`, the design session's, F-G1, the end-of-round gate's important 1 and 2 and nit 4).
    - The welcome's close guard now holds for as long as the welcome is mounted, with no timer. Under load, a second Skip used to find nothing to go back to and send a user who came from About to the Report tab. expo-router queues `router.back()` and in this app never drops it (#134's review traced it), so a close that stays latched is intended. This reverses #133's 1 s release.
    - The map's load and offline news effect no longer depends on `clusters`, and a ref gives its timer the latest places. So the news is spoken 500 ms after it applies, however often places update.
    - `plusOnes.ts` remembers a +1 that found its report gone, for the session, so a reopened card starts on "Report removed" and says nothing.
    - The new tests fail on the old code: the 1 s release, and the old effect deps, under which "loaded" never came during the stream. 363 tests pass, 8 of 8 mutations were caught plus the review's two, and check_all passed at `5bcb780`. A fresh review of `c6d091e` found nothing important, and its minors are fixed in `5bcb780`.
    - Not checked on a device: none of the three shows without a forced host load, a fast stream of places or a report deleted from the live map. The tests run the real effects and handlers.
- The UI refresh, Dec 11, in the developer-tool style Dhruv picked (`docs/DECISIONS.md`, 2026-12-11). Light and dark follow the phone, on the system font. Simulator evidence is in `docs/evidence/ui-refresh/notes.md`.
  - #139 (U-D1) the foundation: light and dark themes on system type (`d5e5038`).
  - #140 (U-D2) the screens: map chips, the card as a bottom sheet, the list, the address field, the welcome and About (`69a513e`).
  - #141 (U-A1) Report and Result in the same look (`7d35917`).
  - #142 plain punctuation instead of middle dots on the map, card, list, address field, Add to map and About (`c900e19`).
  - #143 the language chips re-flow when the text size changes while the app runs (`447ccbe`).
  - Not checked on a device, like everything else (Next, item 2).
- A real Claude report in the app, Dec 11. Dhruv approved up to 3 real `/report` calls ("Yes, up to 3"), all used by the App session. The first got a 401 for an invalid key, so nothing was generated or billed, and Dhruv replaced the key. The other two wrote reports, one before the UI refresh and one after it. The second was the v1 README's demo recording and report-card screenshot, which #286 and #290 replaced. The call-by-call log is in the App session's notes, outside the repo.
- v1.0 tagged on `5cb644c` (Dec 11), the merge of #145, and published as the latest release: https://github.com/dhruvsood12/snap311/releases/tag/v1.0.
  - #144 the README for visitors: light and dark hero and screenshots, a model demo gallery, the results charts and the demo recording (`973b2f2`, the lead's).
  - #145 the demo video in the README (`5cb644c`, the lead's).
- The final v1 accessibility round, Dec 12: gaps from Known accessibility gaps that needed no decision from Dhruv.
  - #147 the Report note says when its 500-character limit refuses a key, WCAG 3.3.1 (`c079c27`, the App session's).
    - A refused key used to be dropped with no sound. Now, 1.5 s after the last refused key, screen readers hear "Note is full at 500 characters. Delete some text to type more." Reaching the limit is still said at once. A refused key is any key but Backspace, at the limit, with nothing selected.
    - The wait comes from TalkBack: touching the next key flushes whatever is queued, so a line said at once, or 700 ms after the last key, was lost when keys came a second apart.
    - Nothing new is shown: the hint gives the limit, and the counter reads "500/500" in the full colour.
    - A paste that crosses the limit is cut to 500 and gets the "at the limit" line. The cases that still get no line are under Known accessibility gaps.
    - TalkBack on `fixline_pixel` and the iOS Simulator at `a14420e`, with the logs of the two earlier timings failing: `docs/evidence/a11y/note-limit/notes.md`. 17 of 17 mutations were caught, and check_all passed at `0959b2f`.
    - Not checked: VoiceOver. The phone run covers it (`docs/PHONE_RUN.md`, §4 step 13).
  - #148 Add to map keeps its save's clock, settled mark and note across the category picker (`ea29141`, the App session's, with `AddToMap.tsx` reviewed by the design session). It fixes the four Add to map items from #132's review, one of them the end-of-round gate's nit 3.
    - The picker unmounts Add to map, and each button kept its own save bookkeeping. Now each save has one run, `SaveRun` (`started`, `settled`, `noted`), kept in Result's per-report `MapSave`, and every button that shows the save reads it.
    - So a button that comes back after Change and Cancel counts the 8 s waiting note from the tap, not from its own mount (gate nit 3). It doesn't say a note that was already said. It stays quiet once the save has settled, even if the button that left settled it. Offline, it says the note as well as showing it.
    - It also fixes an older problem with the same cause, found by its review: a returning button said its saved, failed, busy or refused line at once, and the picker's focus move about 250 ms later cut it off. Those lines now go through Result's `say()`, after the picker's focus move. Separately, the waiting note on a returning button comes no sooner than 1.5 s after it mounts.
    - iOS Simulator and Android emulator, on the mock API with a fake save that wrote nothing to the live map: `docs/evidence/a11y/add-to-map-remount/notes.md`. On iOS the note came 8001 ms after the tap when the button came back 1473 ms in, and a save that landed while the picker was open was said 518 ms after the focus move. 20 of 20 mutations were caught, and check_all passed at `88c1209`.
    - Not checked: VoiceOver and TalkBack speech, and a real save. The phone run's Add to map steps cover both.
    - If the React Compiler is ever turned on, its immutability rule will flag the two writes to `SaveRun` (#148's description).
  - #146 About reads one stop per row with numbers as numbers, WCAG 1.3.1, and the address field says when it's full, WCAG 3.3.1 (`bb8c23a`, the design session's).
    - About: each numbered row is one element that reads "1. Reads your photo…" instead of "zero one" and then the sentence as a second stop. Each "What it does not do" row, each accuracy figure with its sentence, and the headline result with its 95% interval are one stop each.
    - The address field keeps its 200-character cap, the length the live map's copy of a report is clipped to. Its hint says "Up to 200 characters.", and reaching the cap says "Address is at the 200 character limit." and shows that line under the field. A refused key gets "Address is full at 200 characters. Delete some text to type more." 1.5 s after the last refused key, through #147's rule in `mobile/src/typingLimit.ts`, so the two fields behave alike.
    - The cases that still get no line, shared with the note, are under Known accessibility gaps.
    - iOS Simulator at `af6974e`, before the 1.5 s timer: each About row, the headline and each figure is one element, and the limit line shows under the field. The Simulator can't capture speech, so the spoken strings are pinned by tests (`docs/evidence/about-address-a11y/notes.md`).
    - Android emulator `fixline_pixel` at `c6b5466`: uiautomator lists each About row, the headline and each figure as one focusable element, and each row's content-desc reads its number as a number. With TalkBack on, in the address field, a refused burst at 200 gave one "full" line, requested 1.54 s after the last key and spoken to the end, and a refused key then Backspace to 199 gave none. The keys were typed with `adb shell input tap`, which makes no key-name echo, so the echo flush #147 measured on the note wasn't reproduced. check_all passed at `71ed103`.
    - Not checked: VoiceOver. The phone run covers it (`docs/PHONE_RUN.md`, §4 step 13).
    - TalkBack found one case it doesn't fix, under Known accessibility gaps.
- Dhruv's answers to Next, Dec 17, on the App session's question card (`docs/DECISIONS.md`, 2026-12-17).
  - Dependabot vulnerability alerts are on for `dhruvsood12/snap311`, turned on by the App session. `gh api -i repos/dhruvsood12/snap311/vulnerability-alerts` returns "HTTP/2.0 204 No Content" (Dec 17). The repo's dependency graph lists both PyPI and npm packages (`gh api repos/dhruvsood12/snap311/dependency-graph/sbom`), so the alerts cover both. Dependabot security updates stay off, and nothing else changed. Its first scan opened 11 alerts, all npm (Known limitations, security).
  - #150 deletes `describeFix` from `mobile/src/location.ts`, which nothing called (`e8354a5`, the App session's; Dhruv: "Delete it (Recommended)"). It also carried the only middle dot left in that file.
    - A new test in `mobile/scripts/place.test.mjs` fails when `location.ts` exports a function or constant that nothing else under `mobile/src`, and nothing inside `location.ts`, uses. It failed first on the old file with `describeFix`, and a mutation with an unused export failed it too.
    - It matches whole words and looks only at `export function`, `export async function` and `export const`, so a name mentioned in a comment or string counts as used (#150's description).
    - check_all passed at `e39b33d`. No device evidence: nothing a user sees changed.
  - #151 the pin letters are D, M, U and H, so none reads as a zero or as Public Works (`4f13873`, the design session's; Dhruv: "Keep, but fix the quirks").
    - P became U for SF Public Utilities, the name the card shows. O became H for the Healthy Streets Operation Center, the only "other" agency the 17 categories route to. Each letter appears in the code the legend shows next to it. W, Dhruv's example for water, was ruled out: SFPUC also gets the streetlight reports, so every streetlight pin would read W, and W is the widest capital, so it would crowd the dot and the count badge.
    - The colours, the legend codes and every accessibility label are unchanged, and the letters stay hidden from screen readers. U and H are narrower than M, so the dot and badge geometry doesn't move.
    - The tests failed first on D, M, P and O. They check that each letter is in its legend code, isn't a digit look-alike, and doesn't start a word in another agency's name. check_all passed at `e02a3f1`.
    - The README's map shots and hero were rebuilt in the same PR. iOS Simulator in light and dark, and the Android emulator in light only: `docs/evidence/a11y/pin-letters-uh/notes.md`. There is no Android dark shot, because the emulator was closed partway through the run. The notes record the settings that run left on `fixline_pixel`: night mode on and airplane mode off.
  - Four items are deferred past v1 (Deferred past v1).
  - #153 fixes Dependabot's critical `vite` alert and both high `ws` alerts (Dhruv: "Fix vite and ws"). The 8 medium alerts stay open (Known limitations, security; `docs/evidence/deps-vite-ws/notes.md`).

## In progress (other sessions, per the finish plan)
- V2: "Now", above, lists the open pull requests of Dec 23 and what was checked for v2.0.1 and v2.0.2.
- v1: nothing. #151 (`4f13873`) was the last code change of Dhruv's Dec 17 answers.

## Known limitations
- **In January, an open report shown in Los Angeles may already be closed** (#240). Until the 2027 dataset is in, the check relies on the 2026 records through January 30, and nobody has checked that the city keeps them up to date after New Year. There is one hint that it may not, from a single day: on December 17, 2026, 94,721 of the 1,740,712 cases in the 2025 dataset (5.4%) still had an open status, against 102,207 of 2,280,976 (4.5%) in the 2026 one (`docs/evidence/v2/la_mapping_check.json`: `status_counts_2025_dataset`, `status_counts_2026`; New, Workorder Created and In Progress). The app says that a report listed as open may already be closed.
- **Los Angeles reports from the afternoon of December 31 may be missing from both years' records** (#240). Measured on December 17, 2026: the 2025 dataset's newest case was filed on December 31, 2025, at 12:59:54, and the 2026 one starts on January 1, 2026, at 00:00:31 (`docs/evidence/v2/la_mapping_check.json`, `dataset_2025_note`). That is one year, not proof that it happens every year. If it does, then until January 30 Fixline can miss such a report, and say "None" once the 2027 dataset is in.
- **In v2.0, a 911 warning can be lost while Claude is writing the report (#304, #317).** If Claude answers "possible emergency" while the category list is open, after the category was changed or the open-reports check was retried, or after the resident went back, they may never see or hear it. Fixed since v2.0, and seen on the iPhone Simulator ([the page](evidence/v2/ios-911-2026-12-24/README.md)). On the Android emulator, only the late alert after going back was seen ([part 5](evidence/v2/ios-911-2026-12-24/README.md#part-5-the-late-alert-and-talkback-on-android)). No real phone has shown the fix. What can still lose one is in the entry on #317 below.
- **Fixline doesn't meet WCAG 2.1 AA.** The code review of 2026-12-23 found four blockers. They are under Known accessibility gaps.
- **A 911 warning can still be missed if Fixline isn't open when Claude answers** (#317). It never sends a push notification. From the code; only the first of these has been tried on a device:
  - **In the background, and the answer gets through:** the warning waits until the app is opened again. Then it is the Call 911 card, spoken once more, if that photo's result is still open, or the phone's own alert if it isn't (`mobile/src/lateWarning.ts`). The iPhone Simulator showed both ([rows 13 and 6](evidence/v2/ios-911-2026-12-24/README.md)), without a screen reader.
  - **In the background, and the phone pauses the app:** the request can fail or pass its 45 s limit (`REPORT_TIMEOUT_MS` in `mobile/src/api/http.ts`). The app then treats it as a report that failed, so nothing warns.
  - **Closed:** the answer is lost, and nothing shows when the app is opened again.
- **In v2.0.2 and earlier, a few rare faults on the server can lose Claude's emergency warning before it reaches the app** (#339). Claude says that a photo shows an emergency, but the server can't read the answer (half an emoji in a text, JSON that isn't exactly our format, no model name), or it fails right after the answer arrived (closing the connection, reading its own schema file). `/report` then answers 503. By the app's code, the resident sees *Couldn't write the report* with *Try again* and the link *In danger? Call 911*, but not the red card. v2.0 doesn't have that link. Each of these faults was tried on December 27, 2026, at `6ed269c`, with a made-up answer. None is known to have happened for real. Fixed in v2.0.3, for San Francisco now and for Los Angeles and San Diego once their reports are on ([DECISIONS](DECISIONS.md#2026-12-27)). Elsewhere in California no report is written, so no warning can come from one.
  - **What still loses the warning, on purpose,** because the server can't tell it from the text on a sign. None of these is known to have happened:
    - an answer that breaks off although Claude says it's finished, and one with words before or after its JSON;
    - an answer with two `emergency` flags, even if both say true. Before the fix, such an answer still gave the card if it was otherwise valid and the last flag said true;
    - an answer that isn't a valid report and whose flag has no text beside it, or isn't exactly the value `true`.
  - **And where there is no answer:** Claude declines the photo, the call fails, or Claude stops too early. All of these are still *Couldn't write the report* ([serve/README.md](../serve/README.md), Once Claude's answer says that the photo shows an emergency).
- **In v2.0.1 and v2.0.2, a second 911 warning can be lost if it arrives just as the first late alert is being closed** (#379). Two reports have to be on the way at once, Claude has to flag both as a possible emergency, and the person has to have left both pages. While the first warning is unanswered, those versions do nothing for the second, and closing the first alert ends both. Nothing brings the second one back. The first alert has the same words, but the person can't know that a second report is meant.
  - **How long that moment is:** about half a second on the iPhone Simulator and, by the reviewer's estimate, a few hundredths of a second on Android.
  - **On Android only, there's another way,** while two alerts are up for the first warning. That is very rare by itself (#360).
  - A reviewer found it with a model of both phones. No phone has shown it.
  - **Fixed in v2.0.3** ([the rule](DECISIONS.md#2026-12-28)): an answer counts only for the warnings that its alert stood for, and a later warning gets its own alert after the answer. What that means for people is the next entry.
- **In v2.0.3, two late 911 warnings can mean two alerts, one after the other** (#379). This is from the code, its tests and a model of both phones. On January 2, 2027, two simulated phones showed two alerts, one after the other, and the Android one also showed an early *Close* that didn't count (`docs/RELEASE.md`, v2.0.3). No real phone has shown any of it.
  - **What is new for the person:**
    - A second warning that arrives while the first alert is up comes up after the answer to it. It has words of its own, "Another possible emergency", so it doesn't look like the same alert again.
    - *Close* doesn't count for 2.1 seconds, so that a double tap can't close a warning unread. That holds on an alert that shows a warning for the first time within 2.1 seconds after a press, and on an alert that follows a call, also one that couldn't start.
    - After *Call 911* no alert gets in the way of the call. The next one comes when the person is back in the app, or once the app has stayed in front for 10 seconds.
  - **What it costs:**
    - Somebody with two dangerous reports sees two alerts, one after the other. If both are about the same thing, the second is more than they needed.
    - The same warning can come up twice: somebody presses *Call 911* within 2.1 seconds on an alert that shows it for the first time. The call goes out at once, and the warning comes again after it. That is the price of never holding the call back.
    - Somebody who comes back to the app with the cursor still in a field, and finds a new warning there, may have to press *Call 911* twice.
    - After a call, a finger that is already on its way when the next alert comes up can ask for a second call.
    - **On an iPhone,** whoever leaves the app with a warning unanswered finds one more alert on each return, and has to close each one: left once, two; left three times, four (#359). If anyone is in danger, press *Call 911* on the front one.
  - **A warning can still be closed unread,** on both phones: a warning lands in the instant somebody leaves the app while typing, and nobody sees its alert. When it comes up on return more than 2.1 seconds later, it isn't held for typing. A key can then open the phone app with 911 in it, or close the warning unread. On Android v2.0.1 has that too; on an iPhone it loses the warning instead.
  - **And with a double tap, on Android:** a new warning lands while the person is away, at any time. They come back, and a double tap falls into the very moment of coming back: the first tap closes the old alert, the second one the new alert.
  - **And on an iPhone** (#359):
    - **Two alerts are up:** a double tap on *Call 911* can ask for the call twice.
    - **A warning lands in the moment you pull down Notification Center or Control Center:** its alert lies behind it, unseen, and is there once it's gone. *Close* then counts at once, and the warning is gone after that. *In danger? Call 911* stays on the page. v2.0.2 does the same.
    - **If the iPhone never tells the app that you left it,** a warning whose alert got no place stays lost, and later ones stay silent, until the next time that it does. Nobody has seen an iPhone do this.
    - **A button is pressed within 0.3 seconds of leaving the app:** which one the app hears of first is unclear. The code takes the press in either order.
  - **The other rare cases** that are known and accepted are in the [decision](DECISIONS.md#2026-12-28).
- **In v2.0.1 and v2.0.2, three of Result's screens don't have the link *In danger? Call 911*:** "Identifying…", "Couldn't identify this photo" and the list of categories, "What is this?" (#380). One step back, the Report tab or the finished result has it. v2.0 has no such link anywhere. From the code, not looked at on a device. Fixed in v2.0.3: every view of Result has the link in the bar at the top.
- **In v2.0.2, a press on a button can land on *In danger? Call 911* at the end of the result,** and your phone opens its call screen (#384). If you didn't mean to call, leave that screen. If a call has already started, stay on the line and say it was a mistake.
  - **When:** the result is short enough to fit the screen, so the link stands where a button stood a moment before. That can happen when "Identifying…" changes to the result just as you press *Cancel*, and when *Use this category* or *Cancel* on the list of categories is pressed twice.
  - **Where, at normal text:** by calculation, on most phones held upright while the app looks up a place outside San Francisco, Los Angeles and San Diego, and on the biggest phones in San Francisco and Los Angeles too. On an iPhone 14, the link and *Cancel* are in exactly the same place then. At the largest text and sideways, the link is further down and out of sight.
  - **v2.0.1** has the link at the end of the result too. It wasn't worked out for that version. v2.0 has no such link.
  - **Nobody has seen it on a phone,** and nobody should try it. Fixed in v2.0.3: the link stands in the bar, where no button that changes the screen stands, and it doesn't move when the view changes.
- **If you turn the phone just as you press a button on the Result screen, *In danger? Call 911* can come up under your finger,** and your phone opens its call screen (#380). Turn the phone first, then press. If you didn't mean to call, leave that screen. If a call has already started, stay on the line and say it was a mistake. This is calculated from the app's own layout; no phone has shown it. It's about the place in the bar, which is new in v2.0.3, and wasn't worked out for v2.0.2.
- **On a small, old Android phone with the largest text and the keyboard open, a second quick tap on *Identify* can land on *In danger? Call 911*,** and your phone opens its call screen (#380). If you didn't mean to call, leave that screen. If a call has already started, stay on the line and say it was a mistake. This is worked out; no phone has shown it. It's about the new place in the bar too.
- **A late 911 alert can come up in front of a call that *In danger? Call 911* or the red card is just starting** (#383). The late alert only knows of the calls that start from its own *Call 911*. It doesn't take the other call back. If anyone is in danger and the call hasn't started, press *Call 911* on the alert. v2.0.1, v2.0.2 and v2.0.3 have this. In v2.0.3 the link stands in every view of Result, so it can happen in more places. No warning is lost by it. This is from the code; no phone has shown it.
- **The phone's own 911 alert can show although it needn't, in three rare cases** (#317). Someone who sees the alert again can't tell whether it's new. If anyone is in danger, call 911. Only if you know that nobody is, press *Close* again. The three cases are from the code, not tried on a device. On Android, pressing Close on it in the instant the app returns can leave a new one up. Also on Android, two alerts can still come up if Android rebuilds the screen just as the answer comes, or if another alert of the app is asked for while it's paused. Each of the two has its own *Close*. In v2.0.1 and v2.0.2, if the cursor was in a text field, an early press on the second one can bring up one more although the warning has been answered, until the 2.1 seconds are over (#360). v2.0.3 doesn't do that: a press on an alert that was left over asks for nothing. Two alerts could come up before the fix (`995df58`) too. And if the answer came while the app was away, and the resident picks another category within a second of returning, it shows when they leave the result.
- **If another finger is resting on the screen, a tap on a button can be lost,** *In danger? Call 911* included (#361). Lift all your fingers and tap again.
  - **On Android,** React Native 0.88.1 sends every later finger to the element under the first one, so the button is never told of the tap. On an emulator, with *Change*, on December 25, 2026, the tap was lost in 15 of 15 tries (16 taps). It didn't come when the fingers lifted, either.
  - **On an iPhone,** the tap counts only when the last finger lifts, and it's lost if the resting finger moves a little (by React Native's source, not tried in that order). The Simulator can only put both fingers down together. There, the tap was lost in 2 of 3 tries when the other finger moved, and it worked in 2 of 2 when it didn't.
  - **On a real iPhone,** nobody has tried it.
  - **For *In danger? Call 911* and for *Call 911* on the red card,** it follows from the code (`TextLink` and the app's own buttons). Nobody tried it, and nobody should.
  - **Not affected by this cause:** the map's pins and the late 911 alert, which is the phone's own window. Neither was tried with two fingers.
  - **It isn't new in v2.0.1 or v2.0.2:** v2.0 has the same version of React Native. The tries and the cause are in [part 8](evidence/v2/ios-911-2026-12-24/README.md#part-8-a-tap-while-another-finger-rests-on-the-screen).
  - **In v2.0.2 and earlier, on an iPhone, that tap can go out later, with the next tap somewhere else** (#393). It's fixed in v2.0.3, see below. If what lies under the resting finger leaves the page before the finger lifts, the app never hears of the lift. The tap still waits then, and the next clean tap anywhere sends it out: after a tap on *In danger? Call 911*, the phone opens its call screen or calls. If a call has started, stay on the line and say it was a mistake.
    - **Where in v2.0.2,** from the code. These are the places found, and there may be more:
      - ***Call 911* on the red card:** *Write my report* and the line "Claude is writing it in …" go away as the card comes. A finger that still rests there is enough. If the category was changed while Claude was writing, "Checking open city reports…" can go away too while the card is up.
      - **The link at the end of a result:** the same button and line go away when the report comes, and "Checking open city reports…" when the city answers.
      - **The link on Report:** "Finding the location…", and "Looking up …" after an address was sent with the keyboard's search key.
    - **The bar above Result,** where the link stands in v2.0.3 (#380): the page under it is swapped when the photo has been identified, which would have made this easier to happen. The repair covers it.
    - **Not seen on a phone.** It's read from the app's code and from React Native 0.88.1. Both orders, where the page changes before the tap and after it, were also tried with simulated fingers, on the app's own pages for all three 911 buttons. Nobody should try it with a 911 button.
    - **In v2.0.3,** a tap beside a thumb whose element has gone doesn't call late any more, and tapping again calls at once. An old press can still go out in two rare cases: two fingers land in the same instant or, on an iPhone, the page changes under a finger just as it lands ([decision](DECISIONS.md#2026-12-30)). A press on a 911 button goes out only if it belongs to a touch in which a finger landed on that button (`mobile/src/latePress.ts`). A key and a screen reader call as before. The fault and its repair were tried with simulated fingers only, on no phone. That one finger still presses every time was seen on both simulated phones on December 30, 2026, with a harmless button that uses the same code: 41 of 41 presses.
    - **What stays:** a tap beside a resting finger can still be lost, as described above. The repair for that is #361.
- **With one of the three largest text sizes and the phone sideways, a late 911 alert on an iPhone can hide its *Close* button.** Turn the phone upright. *Close* is right under *Call 911*. If only part of it shows, close the app and open it again. What you were typing is then gone (#362).
  - **From the fourth largest size down,** both buttons were in sight at every size that was tried.
  - **An alert that came sideways** keeps its low height after the phone is turned upright. At the largest size, only a strip of *Close* shows then.
  - **Seen** on December 25, 2026, on the iPhone Simulator ([part 7](evidence/v2/ios-911-2026-12-24/README.md#part-7-the-late-alert-while-someone-is-typing)). After the app was closed with the alert up and opened again, no alert came back within about 33 seconds. Whether a tap on the strip closes the alert isn't known yet.
  - **On the Android emulator,** everything was in sight at the largest size, upright and sideways.
  - **Upright, at the iPhone's largest text size, the end of the alert's text is out of sight** (#317). It ends with "call 911.", and that "911." shows only after scrolling inside the alert. *Call 911* stands right below it. Seen in the iPhone Simulator on December 24, 2026, on `main` at `3d9567b`.
    - **On the small iPhone SE 3** more is out of sight: everything from "dangerous." on.
    - **With v2.0.3's words for a later warning** (#359) it's everything from "anyone is in danger, call 911." on, and on the SE 3 from "about something you sent." on, because their title takes three lines. Both buttons and the title are whole in every case. Seen in the Simulator on December 30, 2026, with one alert and with two on top of each other, in a test copy that can't call anyone. Nobody tried there whether the text scrolls. On December 24 it did, with the first warning's words.
- **Someone who was typing when the late 911 alert comes may have to press again** (#317). In the first 2.1 seconds, a press on *Close* doesn't count, and neither does the first one on *Call 911*. The alert comes again each time. That's on purpose, because at the iPhone's largest text size its buttons come up over the keys. In v2.0.3 it also goes for a warning that came while the app was away, if the cursor is still in a field on return, and the time starts anew when a new warning comes up. *Call 911* is held at most once all the same. "Typing" means here that the keyboard is open or the cursor is in a text field, even if nobody has typed for a while. On the iPhone, a real *Call 911* then comes about a second later than before, plus the time to press again. That's worked out from the measured delays, not measured.
- **Between two late 911 alerts, a quick second press can reach the page** (#317). In v2.0.3 that also goes for the moment between the alerts for two warnings. While you're changing the address, it can pick the suggested address or *Use my location instead*. The report then has another location than before. It's on the card, and *Change* undoes it. No 911 button or link lies under *Close*.
  - **Seen once,** on the Android emulator, with 1 of 10 quick presses. It picked the suggested address.
  - **Without the fix,** someone who presses twice that quickly hits the page too, because there the first *Close* really closes the alert.
  - **On the iPhone Simulator,** in a trial before the fix was built, 3 of 141 quick taps reached the page. They fell on the words *Report in English*, and nothing happened. *Change* stands at the right end of that card.
  - **On *Call 911*:** Once the alert is back, the next press on *Call 911* always calls. On the iPhone that takes about a second. At the largest text size, with *Note* in use, *Identify* lies under *Call 911*, so a second press before that can open the result instead. The alert still comes, on top of the result. Once the result is there, coming back empties Report, so the photo and the note are gone. The place of *Identify* is read from a picture, and nobody has seen a press land on it there.
- **On the iPhone, Return pressed twice on a hardware keyboard can still call 911 from the late alert** (#317), because Return presses the alert's preferred button. If the cursor was in a text field, the first press is held back, but once the alert is back, the next one isn't. This comes from Apple's documentation and the code. Nobody has tried it.
- **The link *In danger? Call 911* can be out of sight while someone types on Report** (#356). Scrolling back to the top of the page brings it back. A separate view for typing an address comes later. Seen on `main` at `3d9567b`, on December 24, 2026, in the iPhone Simulator and on the Android emulator:
  - **Address, iPhone, phone outside the three cities:** out of sight at normal and at the largest text size, also after *Search*. At normal text, the iPhone moves the page up when the keyboard opens. At the largest, one has to scroll to the field before that.
  - **Address, iPhone, location known:** in sight, at both sizes.
  - **Address, Android, normal text size:** in sight, also after *Search*.
  - ***Note*, both phones, normal text size:** out of sight on the iPhone and almost all of it on Android, because the field is further down.
  - **While the iPhone has the page moved up,** *Retake* stands about where the link was: the link at 114 to 162 points from the top, *Retake* afterwards at 111 to 159, on the same side. Nobody tapped either one.
- **The keyboard can hide the answer to a typed address** (#356). The matches, or the sentence that says why there are none, come up under the field, and the app doesn't scroll to them. What helps: tap *Search* on the keyboard. That closes it, and the match comes into sight without scrolling. Both were seen on December 24, 2026, on the Android emulator and in the iPhone Simulator, on `main` at `3d9567b`, at normal text size.
- **Typing only a landmark can offer the wrong city, even first in the list** (#355). On December 24, 2026, in the iPhone Simulator, on `main` at `3d9567b`, "Lake Merritt" gave one match, in Los Angeles, although the lake is in Oakland. With the rest of California added (`c582355`), it still came before the one in Oakland. Typing "Lake Merritt, Oakland" gave only the right one. Each match names its city, but a match in the right city can still stand for another place (#358). What helps: type the street address instead, and check the city in the match before you pick it.
- **The address `202 C St, San Diego` isn't found on iPhone** (#357). It's the address of San Diego's City Hall, and it stands so close to the point that means only the city that the app turns it down. That was seen on December 24, 2026, in the iPhone Simulator, on `main` at `3d9567b`. The Android emulator found it.
- **On iPhone, preparing a photo can hang** (#346). On December 24, 2026, in the iPhone Simulator on an overloaded Mac, the app said "Preparing the photo took too long" in five tries, two of them with *Retry*. The limit was 15 seconds in four of them, and 180 in a test copy. A sixth try, in that copy, was with a photo that had worked an hour before. It was still going after 30 seconds, when the session was ended, so it isn't counted. The rest of the app kept working. On a calm Mac, the same two photos worked at the first try on the same day, with the app unchanged. The likely cause: the package that loads the photo and turns it upright does that at the system's lowest priority (`expo-image-manipulator` 58.0.16), and a small test outside the app showed that such work got no processor time on that Mac. Nobody has tried Fixline on an iPhone in Low Power Mode. Preparing a photo may hang there: Apple's archived energy guide says that such work is paused in that mode, without saying whether that holds for an app that is open.
- Android meets WCAG 3.1.2 (Language of Parts) only in a dev or store build, and only in part. React Native 0.88 implements `accessibilityLanguage` on iOS only.
  - #103 (`92cdb36`) adds a native view, `LocaleA11yView` in `mobile/modules/locale-a11y`. It wraps the report-language text in a `LocaleSpan`: the language chips, the report's title, description and next steps, and the 911 card's body. Even then, TalkBack on Android 14 and later reads a whole item in the window's locale. It uses the tag only when reading by word or by character (#103's description; `docs/evidence/a11y/android-lang/talkback-speech.md`).
  - Expo Go, the path users run today, doesn't include the module. `requireOptionalNativeModule('LocaleA11y')` returns null there, so `LocaleA11yView` is null and the app uses plain `Text` (`mobile/modules/locale-a11y/index.ts`). There, TalkBack users who pick es, zh, fil, vi or ru hear the translated report, the app's main output, in the device's voice with no language information.
  - The final accessibility review of `988869b` counted this as one of its 3 AA blockers (`docs/evidence/a11y/review-final-988869b/report.md`, blocker 3). Dhruv accepted it as a known limitation for this release (`docs/DECISIONS.md`, 2026-12-05), then chose to merge #103 once touch and the keyboard worked (2026-12-08).
- Android library photos use the phone's location, not the photo's own GPS.
  - The app session found this on `fixline_pixel` (Expo Go 58.0.5, main `50db239`). A JPEG with GPS EXIF at Dolores Park, picked from the library while the emulator's GPS was in Mendocino, got "Your phone is outside San Francisco", even with `ACCESS_MEDIA_LOCATION` granted (`docs/evidence/android/library-gps/`).
  - The cause is Android's system photo picker (expo-image-picker uses `PickVisualMedia`), which strips location. Reading the original needs a native `MediaStore.setRequireOriginal` call, and Expo Go can't make it.
  - #68 (`d625bff`) says so on screen, and #70 (`fb114ce`) says so in the README. The phone run checks whether a real phone's picker behaves the same (`docs/PHONE_RUN.md`, §4 step 4).
- The `locale-a11y` module hasn't been built on the SDK 58 versions from #112, expo-modules-core 58.2.1 and expo-modules-autolinking 58.1.0. The rebuild needs a Gradle download, which Dhruv deferred past v1 (Deferred past v1).
- Expo Go runs its own native code, so the native side of react-native 0.88.1 and react-native-safe-area-context 5.11.1 from #112 hasn't run anywhere yet. Only a dev or store build would run it (#112's description; Deferred past v1).
- `expo` 58.1.2's bundled list of module versions expects react-native 0.88.2, but `mobile/package.json` pins 0.88.1, the version Expo's online list gives for SDK 58 (#112's description). Moving to 0.88.2 is deferred past v1 (Deferred past v1).
  - So `EXPO_OFFLINE=1 npx expo install --check` fails on that one package, and Metro warns "1 package may need updating" when it starts.
  - **Check the late 911 alert again with every new React Native version** (#350). On Android, the alert loses no warning as long as only the creation of `AppState` sends a false "active", which holds in 0.88.1. The app asks again on return because Android drops an alert that is asked for while the app is paused. If a new version kept such an alert instead, it could come up twice, but it wouldn't be lost. The files to read are `ReactContext.java`, `AppStateModule.kt` and `DialogModule.kt`. On the iPhone, an alert gets no place on the screen while the app is in the background, and the app relies on hearing "background" and a return after that (#359). The files to read there are `RCTAlertController.mm`, and `RCTKeyWindow` in `RCTUtils.mm`. They decide where an iPhone alert gets its place on the screen, and the app now asks for an alert straight from the button of the one before it. After *Call 911* the app, from v2.0.3 on, also waits to hear "background", which says that the call is on (`AppStateModule.kt` and `RCTAppState.mm`). If that never came, the next alert would come after ten seconds in front.
  - **The 911 buttons lean on React Native's own touch code too** (#393, `mobile/src/latePress.ts`). `mobile/scripts/latepress.test.mjs` runs that code from the installed version. It turns red if one of the six files its made-up phones are built from has changed, or a line it looks for in `ReactNativeFeatureFlags.js`, `ReactFabric-prod.js`, `UIManagerBinding.cpp` or react-native-screens' `RNSScreen.mm`. Then read those files again, and compare `mobile/scripts/fingers.mjs` and `mobile/src/latePress.ts` with them. A new screen that an iPhone shows as a window of its own has to be marked, as the welcome opened from About is.
  - Both Expo Go smoke runs passed on 0.88.1 (`docs/evidence/deps-112/README.md`).
- Very fast injected typing into the address field can lose characters. #146's A/B typed a 210-character burst from the Simulator tool, 3 times on its branch and 3 times on `main` at `5cb644c`. In 4 of the 6 runs, characters were lost before the 200 cap: 77 and 69 of 210 on the branch, 51 and 70 on `main`. The other 2 runs reached the cap. So #146 didn't cause it. On the Android emulator, a fast `adb shell input text` burst on #146's branch landed 55 of 200. Both were injected input, and typing at human speed wasn't checked (#146's description; `docs/evidence/about-address-a11y/notes.md`).

## Known accessibility gaps
**The redesigned app, reviewed on 2026-12-23.** A fresh agent read the code of `main` at `eb78037` (`docs/evidence/a11y/review-2026-12-23/`). No simulator or phone was used. It found four WCAG 2.1 AA blockers, 12 things to fix and 12 minor ones. Contrast, target size, labels and most focus moves and announcements are sound in the code. The blockers:
- Without seeing the map, nobody can tell where a report added in the app is (1.1.1, 1.3.1): #306. The map can carry the name of the area near a report, but the lookup for San Francisco was too slow on Dec 24, and only San Francisco reports can be added (`docs/DECISIONS.md`, 2026-12-24).
- Map pins on iPhone have no name for VoiceOver (4.1.2, 1.1.1): #307. #318 gives each pin its name in the code. What VoiceOver says needs a real phone (#271).
- At 200% text in landscape, a place card's details and buttons can't be reached, and the list and the "couldn't load" screen lose content (1.4.4, 1.4.10): #307 and #219. #318 makes the room, by sums and app tests; no device has shown it. In landscape an open key still takes the whole screen at 200% until Hide key (#219).
- A translated report has no language mark on Android in Expo Go (3.1.2). Dhruv accepted this on 2026-12-05. It needs an Android build.

It also found that a 911 warning can be lost (#304), that there is no quick way to 911 until Claude flags a danger (#305), and smaller problems on Report and Result (its S3 to S5, S7 to S11 and M7). All of these are fixed on `main` since, by the tests only, except that the iPhone Simulator has shown the fix for #304 ([the page](evidence/v2/ios-911-2026-12-24/README.md)).

**The older list, below, was written for v1.**

Sources:
- The design session's reviews:
  - `7e6fe1b` (`docs/evidence/a11y/design-final-2026-12-04/`);
  - `d028c46` (`docs/evidence/a11y/review-d028c46/report.md`);
  - `988869b` (`docs/evidence/a11y/review-final-988869b/report.md`);
  - `4768cc8` (`docs/evidence/a11y/review-4768cc8/report.md`).
- The final review of `9083088` (`docs/evidence/a11y/review-final-9083088/report.md`), cited below as "the `9083088` review".
- The end-of-round gate over `a8d7679..0d72088` (`docs/evidence/gate-a8d7679-0d72088/code-review.md`).
- The PRs' own "Not tested" sections and their reviews.

#103, the polish round (#105 to #111 and #113 to #116) and the delta gate's fixes (#117 to #119 and #121) fixed most of what this list held on Dec 8. Round F (#123 to #134) fixed most of what it held on Dec 9. On Dec 12 the final v1 round (#146 to #148) fixed the note's and the address field's silently refused keys, About's digits and extra stops, and the four Add to map items. Each fix is under Done, and this list is what is left. Line numbers are on `2ad1610`.

This list was written for v1, and the screens have been redesigned since. The 2026-12-23 review covers the current screens. Where the two differ, go by the review.
- **Dhruv's check with VoiceOver on two iPhones passed** (reported December 29, 2026, [part 6](evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone)). Written down by name is only one thing, that it reads the Call 911 card's title. For the other announcements and the focus moves added since #60, the only written results are from TalkBack, or there are none. The `9083088` review assumes VoiceOver behaves as the code intends. It lists what it couldn't check:
  - where focus lands after the welcome's 250 ms delay and fade, and whether the escape gesture closes the welcome;
  - whether queued announcements survive screen changes;
  - how "expanded" and the radio values are spoken;
  - where focus lands after the photo picker closes;
  - whether VoiceOver reaches the react-native-maps pins, and where focus goes after a ring zoom.

  With an emergency report, the whole warning, "Possible emergency. This looks dangerous. Call 911.", is now the name of the title that takes focus, and nothing else is announced (#305). So it is heard only if the focus gets there. With TalkBack on the Android emulator, on Dec 24, it got there, and the title was read once and whole ([part 5](evidence/v2/ios-911-2026-12-24/README.md#part-5-the-late-alert-and-talkback-on-android)). TalkBack had put it there by itself, a tenth of a second before the app did, so that check doesn't show what the app's own move does alone. On December 28, 2026, Dhruv reported the check with VoiceOver on their iPhone as passed, without the words they heard ([part 6](evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone)). The phone run covers the rest (`docs/PHONE_RUN.md`, §4 step 13).
- **Colour (1.4.1):** no gap is known in the current map. Since #203 a pin shows its work group's symbol as well as its colour, and v1's agency letters are gone. The key, the List view and the place card use the same mark (`mobile/src/components/PinDot.tsx`), and the key names each group in words. The 2026-12-23 review measured it: every pin and ring passes on the map tiles it sampled.
- **Language chips (3.2.2, nit; the `9083088` review, item 6):** language chips are radios that commit and close on choice. Fix: make them buttons with a selected state once the Android language overlay passes selected (gate nit 12).
- **Focus (2.4.3), follow-ups:**
  - From #110's reviews (#124 fixed the rest):
    - "Identifying…" takes focus when Result opens (S7 of the Dec 23 review). Whether the phone's own focus on a new screen overrides it isn't tested.
    - `LangText` has no guard if a future Expo stops wrapping native views.
  - From #118:
    - A screen reader user who swipes onto the Note field or the language row without activating it hasn't "moved on", so a late location result can still take focus. React Native 0.88 has no accessibility-focus event, so the app can't tell (#124's description). A later candidate is one location row that changes in place, instead of "Finding the location…" followed by the location line.
    - With location access off, TalkBack drops the focus move to the warning, though both lines are spoken.
  - From #108: on iOS a location warning might be heard twice, once on focus and once queued. Since #118, focus goes to the warning's heading and the note is queued once, so it should be heard once (#124's description). VoiceOver hasn't checked it.
  - From #111 and #119:
    - On TalkBack a double tap on the Google Map view never reaches the map's `onPress`, so #127's focus move after a map tap is for direct taps only. TalkBack users close the card with Close or Back.
    - If a rotation or a text-size change turns on #119's cover mode while a pin has focus, nothing moves that focus.
    - A card that opens in cover mode may jump for one frame.
    - The Summary's height starts at 120 pt before it is measured, and stays stale after a rotation while it is collapsed.
    - The "Report it too" arrival note has no age limit. No current path leaves a stale one.
  - #103's review nits, none reachable today:
    - Holding Enter, pressing Tab and releasing selects the next chip.
    - Ctrl+Enter also selects.
    - A future `accessibilityLabel` on the view would be overwritten by `refresh()`.
- **The welcome, minors** (#133 fixed #116's deferred list, and #148 fixed the Add to map items that were listed here). Since #134 a close stays latched for as long as the welcome is mounted. That is intended, because expo-router queues `router.back()` and in this app never drops it (#134's review).
  - `shouldShow()` changes the gate's state during render, in a `useState` initializer. React 19's StrictMode keeps the first result, so this is safe today. If React ever threw that first render away, the welcome would skip that one launch (#121's deferred list).
  - On a first install, a cold deep link to a tab, such as the Map, lands on Report after the welcome, not on that tab. Nothing in the app links to tabs (#121's deferred list).
- **Announcements and status (4.1.3, 3.3.1):**
  - React Native 0.88 ignores `queue: true` on Android. #110 queues speech that arrives during a focus move behind it. Whether TalkBack cuts the classification off with the duplicate check on a phone isn't checked (`docs/PHONE_RUN.md`, §4 step 13).
  - Add to map: #114 noted that after the first "No connection", the note showed and hid on each socket drop. #121, #132 and #148 changed when the note shows, and this wasn't rechecked.
  - The note's and the address field's limits (#147's and #146's descriptions): no "full" line comes for a paste made at the limit, for keys on an Android hardware keyboard, for keys on iOS after a refused paste until the next real edit, for an emoji typed one character before the limit, or for a Gboard key while composing with the caret at 0, which is reported as Backspace. A key that lands while the line is playing cuts it off, and it gets the line again after its own pause.
  - The address field on TalkBack (#146's description): after reaching 200, a refused key straight after can lose its "Address is full…" line when Gboard has a composing word. TalkBack says "B replaced B. Maximum length reached" and re-reads the field. The limit line and TalkBack's own "Maximum length reached" are still heard, so it isn't a regression. The Report note uses the same mechanism and wasn't tested this way.
  - Add to map (#148's re-review, nit): an outcome queued just before the category picker reopens is spoken once, at the picker's heading, slightly late.
  - The place card's +1 (#127's deferred list): after a reseed while a card is open, its +1 can target the deleted report and read "Report removed" until the card is reopened.
  - The Map (#130's deferred list): with no Convex URL set there is no `ConvexProvider`, so the error screen's `useConvexConnectionState` would throw. That is reachable only if the empty state itself throws.
  - TalkBack's Expand and Collapse (#133): `TextLink`'s listed action replaces React Native's own, so its entry has an empty label. TalkBack should name a standard action by its id, but no device has confirmed the menu's wording.
- **Text size and layout (1.4.4, 1.4.10):**
  - The 911 card's button now comes straight after its title (#305). By the sums it fits on screen at 200% text on an iPhone SE 3, upright and on its side; on a 640 x 360 Android phone with a three-button bar, on its side, it needed a short scroll until the bar at the top got lower at large text (#380). Now it fits there too, by calculation. No device has checked it. The older pictures (`docs/evidence/a11y/chrome-text-200/ax5-l-911-card.jpg`, `ax5-l-911-call.jpg`) show the button below the description.
  - Language names no longer break inside a word at font scales up to 1.7 on phones 360 pt wide and up: the chips go two to a row, with no padding of their own (S9 of the Dec 23 review). That is from measured text widths in Apple's font, not from a screen. On a 320 pt phone a chosen name can still break from about 1.1x, and "Русский" also when it isn't chosen, from about 1.5x.
  - #96 doesn't add the Large Content Viewer that the `d028c46` review suggested for the tabs.
  - #115's follow-ups (#131 fixed the area rings' counts and the 2x grouping cell):
    - On iOS only the 48 pt marker view takes taps, so a tap on the part of the badge outside it goes to the map or a pin underneath. VoiceOver isn't affected.
    - The cause of the iOS pin drift for boxes over 48 pt isn't established.
  - **Pin boxes across a grouping cell's edge (F-D3d, design):** `groupIntoAreas` bins pins into square screen cells, 56 pt, or 56 pt times the text scale on Android since #131. Two pins either side of a cell's edge stay apart even when they are closer than one pin box, so their tap boxes overlap. This happens at the default text size on `main`, with a 48 pt box in a 56 pt cell.
    - The design session's sketch: after binning, join groups across each cell and its 8 neighbours (union-find) when any of their pins are within one `pinGeometry(count).box` on both axes, and keep the open pin out of every group. It costs O(n × 9).
    - It changes the counts people see, so it needs a design look first. Tests would cover pins 10 pt either side of an edge becoming one ring, pins farther apart than a box staying apart, and the open pin never grouping.
    - Dhruv deferred the merge pass past v1 (Deferred past v1).
  - The ring's count line height (#131's deferred list): iOS draws a line height below the font's natural height through a React Native path that a feature flag, off today, would change. A React Native or Expo upgrade could move the digit again, and the tests wouldn't notice.
  - Cosmetic:
    - At AX5 in portrait, the photo frame's corner marks touch Take photo and Choose photo.
    - iOS doesn't scale letter spacing with the text size.
    - The Map isn't edge to edge in landscape.
- **Structure and roles (1.3.1, 4.1.2):**
  - Grouping the language chips (1.3.1) waits on the `LocaleA11yView` overlay's hover handling (Design and Dhruv), which needs the Android dev build that Dhruv deferred past v1 (Deferred past v1). The chips are radios with their checked state, but aren't grouped (#128).
  - TalkBack reads the duplicate choices' state and role, but not "1 of 2" (#126).
  - The place card isn't modal. Since #119, a card in cover mode hides what it covers from screen readers; otherwise the pins behind it stay reachable.
  - Whether VoiceOver adds "tab, 1 of 3" to each tab isn't verified. The bar keeps its TabBar trait only because Fabric doesn't flatten it, and `collapsable={false}` would make that explicit (#89's review, nit).
- **Language of parts (3.1.2), lows:**
  - React Native builds a chip's state words, such as "radio button, unchecked", in the app language, and `accessibilityLanguage` applies to the label, value and hint. So a Русский chip may read those English words with a Russian voice. Not heard.
  - Adding `accessible` to FaultCard's outer View would group the 911 card and drop its body's tag, and the guards would still pass.
  - Mock mode tags its English mock text with the chosen language (the final review of `988869b`, nit).
  - From #95's review: the collapsed Report row shows only the English name, so a reader sees their own script only with the list open, and the zh-Hans chip says "中文", not "简体中文".
- **No visible focus style** for keyboard or Switch Access users (2.4.7, not checked). Screen readers draw their own.
- **Source guards from #89 to #92** (their reviews' nits). Each can miss a regression or fail on a harmless refactor:
  - #89: it still passes if someone adds `role="tab"` (the `role` prop overrides `accessibilityRole`), `aria-selected`, or `accessible` on the bar, and it fails wrongly if `accessibilityState` moves after `onPress`.
  - #90: it still passes with `size={0}` on the mark or with the mark moved into the loading branch, and it could slice the rendered row so that it fails if the mark leaves it.
  - #91: it misses a variable on the tick box, and it breaks if the count is extracted, the announce moves before `setContextState`, or the call spans lines. The capped test uses `(10, true)`, though the server never returns more than 5.
  - #92: it pins exactly six tags, so adding a seventh language fails it; it matches FaultCard's body line character for character; it needs `onPress` to be the Pressable's first prop; and it slices a 200-character window for the 911 card.

## Gate findings left open
Three gates fed this list:
- the final gate over `18aaa35..7e6fe1b`, run by the App session (`docs/evidence/final-gate-2026-12-04/report.md`);
- the delta gate over `b6e8db6..9083088` (`docs/evidence/gate-b6e8db6-9083088/code-review.md` and `security-review.md`);
- the end-of-round gate over `a8d7679..0d72088`, run by the App session (`docs/evidence/gate-a8d7679-0d72088/code-review.md` and `security-review.md`).

The coordinator recorded these rather than fixing them before release. The committed gate reports still list as found the findings fixed since.
- **Fixed from the final gate:**
  - finding 1, the font-scale cap, in #96;
  - finding 5, the open card vanishing on a regroup, in #111;
  - nit 9, the double lookup after Search, in #109;
  - nits 10 and 12, "Identifying…" and the 911 card's repeated scroll, in #110;
  - nit 11, the accuracy test, in #105;
  - nit 14, the split counts in `DEMO.md`, in #104;
  - the secondary Copy button's name, in #100.
- **Fixed from the PR reviews recorded here:**
  - #85's review: Retry after a refusal, in #114;
  - #86's review: the "GPS" and "Phone GPS" labels, in #108.
- **Fixed from the delta gate:**
  - important 1 and 3 in #117, and important 2 in #119;
  - nit 7 in #118;
  - nits 4, 5, 6, 8 and 11 in #121: when the map counts as unreachable, the waiting note's grace, the place-gone focus, the offline promise, and the data-use copy;
  - nits 9 and 10, the stale `docs/PHONE_RUN.md` and STATUS lines, in the Dec 9 docs update (#120).
- **Fixed from the end-of-round gate:** important 1 and 2 and nit 4 in #134 (F-G1, `2ad1610`), and nit 3 in #148 (`ea29141`).

Left open:
- From #85's review (design): the map shows a clipped address with no mark that it was cut. Since #109 the address field takes at most 200 characters, the map's limit (`MAP_TEXT_LIMIT` in `mobile/src/mapText.ts`), so the case #85 found, a typed address over 200 characters, can't be typed any more.
- From #86's re-review of `f52c351` (design), on the "hidden map takes no touches" guard in `mobile/scripts/a11y.test.mjs`:
  - it still passes with the prop commented out inside the tag, or with a later style that sets `pointerEvents: 'auto'`;
  - it cuts the tag at the first `>`, so a later prop with an arrow function would fail it on correct code;
  - it takes the first `accessibilityElementsHidden={list}` without checking there is only one, though the `MapView` check would still catch a wrong match.
- From #86's review (design): the guard for the place list's bottom edge checks only that `mobile/src/components/TabBar.tsx` contains the text `paddingBottom: insets.bottom`. It would still pass if the tab bar became `position: 'absolute'` or its padding became conditional, and the list would then end behind the home indicator.
- **Delta gate nits 12 to 14, with no caller today.** Each needs the Android dev build to check, and Dhruv deferred its Gradle download past v1 (Deferred past v1):
  - A language-tagged SecondaryButton gives the Android overlay only checked and disabled, so TalkBack would lose "selected" and "busy", and its spinner sits outside the hidden row (`mobile/src/components/ui.tsx`).
  - `LocaleA11yView` sends no click event after `ACTION_CLICK`, and `refresh()` sends no content-change event, so a tagged control that keeps focus wouldn't announce its new state (`LocaleA11yView.kt`). #103's review noted the same.
  - On Android, `LangText`'s layout styles land on the inner Text, not on the wrapper (`mobile/src/components/LangText.tsx`).
- **Server:** Gate important 1, a report saved twice, is fixed in the app (#117). Since Dec 24 the map also counts a repeat of the same save once (#251). It still takes a second, separate save of the same report.

## Known limitations, security (below the review bar)
- **v2.0.1 and earlier versions have this flaw, and v2.0.2 has the fix (#377):** a small made-up picture can push the photo server's memory up by hundreds of MB. A 13000 x 13000 gray PNG of 193,875 bytes took the real-model server to a 1,568 MB peak, and a 600 x 1 JPEG of 780 bytes added 348 MB (`docs/DECISIONS.md`, 2026-12-28). In v2.0.2, `/classify` refuses an image of more than 25 megapixels, or one whose long side is more than 20 times its short side, before decoding it, and decodes one upload at a time. Nobody hosts the API, so this matters before hosting.
  - What is left: #374 (above), stalled connections (#371, of which only a body that stops arriving is closed, and only from v2.0.3 on). A location off the globe on `/classify` (#370) is refused from v2.0.3 on.
- **In v2.0.2 and earlier, `/map/save` doesn't check where a point is** (#354). A script could add a made-up pin anywhere, within the limits (`SECURITY.md`, Not protected yet). The app can't, because it only adds a written report. v2.0.3 has the change for #354: the server takes a save only where `/report` would write a report, by the same function (`_report_decision` in `serve/app.py`), and answers 422 anywhere else.
  - What is left: a script can still add false pins in San Francisco, or just outside its line, because the map gets a rounded point. And nothing checks that a save's `jurisdiction` fits its place.
  - No entry loses its +1: `/map/confirm` carries no place.
  - Only tests have shown it, with stand-ins for the map and for Claude (`serve/tests/test_map_place.py`). No phone, no running server and not the live map.
- Fixed by #122 (`56311cd`): the body-size guard used to check only the `Content-Length` header, so a chunked upload skipped it, and `/classify` read the whole upload before its 10 MB check (Done, #122).
  - What is left: parsed JSON can take much more memory than its 11 MB body (`serve/README.md`). That is a memory denial-of-service risk only, the kind `/security-review` leaves out, and the API listens on 127.0.0.1.
- Dependabot's first scan, on Dec 17, opened 11 alerts, all in npm lockfiles and all transitive (`gh api 'repos/dhruvsood12/snap311/dependabot/alerts?state=open'`). #153 fixes three, at Dhruv's "Fix vite and ws": alert 2 (`vite`, critical) and alerts 1 and 5 (`ws`, high). The 8 medium are fixed too: `terser` in #198, `semver` in #199, and `css-what` and `minimatch` in #287, the last of them. So all 11 are fixed.
  - Five are the advisories below: `ws` in `convex/` and `mobile/` (high, fixed by #153), `minimatch` twice and `terser` (medium).
  - Six aren't in the Dec 8 audit below:
    - critical: `vite` in `convex/package-lock.json`, GHSA-p4f5-76q4-ffq7, a development-only dependency, fixed in 8.3.7. #153 moves it from 8.3.5 to 8.3.7;
    - medium: `css-what` in `mobile/package-lock.json`, three advisories (GHSA-2xp8-p559-r942, GHSA-4x64-245j-54h4, GHSA-9j36-46c5-8qff), fixed in 8.1.0;
    - medium: `semver` in `mobile/package-lock.json`, GHSA-rfgr-cjwv-66j6, in two copies, fixed in 6.3.2 and 7.8.6.
- **Dependabot on Dec 23, 20:35 UTC:** alert 12 (`plist`, #292) has been withdrawn by GitHub (`gh api repos/dhruvsood12/snap311/dependabot/alerts/12` answers 410). Six were open, 13 to 18, all opened that day for `domutils` 3.2.2 in `mobile/package-lock.json`: 2 high and 4 medium, fixed in 4.1.0 (#331). They are fixed since January 2, 2027, see the next point.
- **Dependabot on January 2, 2027, 07:00 UTC:** 51 alerts were open, 13 to 63, and all are for packages that other packages bring along: `node-forge`, `ws` (7 and 8), `minimatch`, `@isaacs/nonrecursive-glob-match` and `domutils`. 49 of them are in `mobile/package-lock.json`, two in `convex/package-lock.json`. Dhruv asked for all of them to be fixed, and the new lock files have no version with a known advisory: `npm audit` finds 0 in both folders, and the OSV database has nothing on any of the 632 npm packages in them.
  - **None of it was in the app on a phone.** The app's iOS and Android bundles, built with the old and the new packages on January 2, are the same byte for byte. The packages belong to the tools that build the app and serve it to a phone during development, and `domutils` to a part of the icon package that the app doesn't use.
  - **How:** `node-forge` 1.7.0 and `ws` 7.5.16 and 8.23.4 fit what the other packages ask for. `minimatch` 11.0.33 is an override, as before. `domutils` 4.1.2 comes with `css-select` 7.0.0, an override for `react-native-svg`, which asks for `css-select` 5 (#331). Only `react-native-svg/css` loads it, and the app doesn't use that.
  - **Python, checked with OSV the same day:** of the 58 versions now in `serve/pinned/requirements.txt`, only Pillow 13.0.0 has an advisory (GHSA-rr9w-vmjp-9cg9, medium, in `ImageMath`). It's the newest version, no fix is out, and nothing here uses `ImageMath`. `filelock`, on the Mac only, had 30 at 4.2.6. Since January 2, 2027 it is 4.3.3, which has none (#268, closed).
  - **Still open:** convex 1.48.0 has its own copy of an older `ws` in a Node-only file that nothing here loads (below). And a server that is already running keeps its old packages until they are installed again.
- `npm audit` in `mobile/` after #112 shows 0 critical, 2 high and 4 moderate. On main at `99a3e95` it showed 1 critical, 5 high and 5 moderate. The same counts hold with `--omit=dev`. After #153 on Dec 17, it shows 8 moderate and nothing higher, and `convex/` shows nothing (`docs/evidence/deps-vite-ws/notes.md`). The sub-items below describe the Dec 8 counts.
  - The 2 high on Dec 8 were one advisory, counted under `ws` and under `convex`: `ws` below 8.23.0 can run out of memory answering a flood of pings (GHSA-37g9-w4hg-h9qr).
    - convex 1.48.0 to 1.51.1 pin `ws` 8.21.0. 1.51.2 and 1.52.0, released since, pin 8.23.1.
    - Only the `convex` command-line tool loads that copy: in the convex package, only `dist/cli.bundle.cjs` and `dist/*/cli/lib/` import `ws`.
    - convex also builds its own copy of `ws` 8.21.0 into its Node-only client, `dist/*/browser/simple_client-node.js`. npm audit can't see that copy, and an override wouldn't change it. In 1.48.0 that copy lacks the fix, and in 1.51.2 it has it (`docs/evidence/deps-vite-ws/notes.md`).
    - The app imports `convex/react`, which uses React Native's own WebSocket and never imports that Node client.
    - On Dec 8 `convex/` had the same advisory: 2 high, or 3 counting its dev-only `convex-test`. After #153 it shows none.
    - Fixed in #153, at Dhruv's "Fix vite and ws": an npm `overrides` entry scoped to convex's copy moved it to 8.23.3 in both folders, 8.23.4 since January 2, 2027. It can't reach the copy built into convex's Node-only client, which neither the app nor the functions load. Bumping convex to 1.51.2 or later would fix that copy too, but it needs a Convex deploy, and from 1.50.0 a scheduled mutation that cancels itself throws.
  - The 4 moderate on Dec 8 were build tooling, and are fixed since:
    - `minimatch` 7.0.0 to 11.0.7 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) was counted again under `@expo/fingerprint` and `expo`, and npm's only fix for it was expo 52. #287 pinned it to 11.0.10 with an override, 11.0.33 since January 2, 2027.
    - `terser` below 5.51.3 (GHSA-6jpm-p5cq-9q44) is Metro's minifier. npm had an in-range fix for it, which #112's fixed scope didn't take. #198 moved it to 5.51.4.
  - The other 4 moderate counted on Dec 17 are `css-what`, `css-select`, `react-native-svg` and `semver`, from the `css-what` and `semver` advisories that Dependabot's first scan listed above. #287 and #199 fixed those.
- `pip-audit` isn't installed on this Mac (Dec 8), so `serve/requirements.txt` wasn't audited again in this round. The last audit was #79's review, which found no known vulnerabilities (Done, #79). CI doesn't audit Python dependencies either. On Dec 17 Dhruv chose Dependabot alerts (Done), not a `pip-audit` step in `.github/workflows/ci.yml`, so that stays open. The alerts only report: nothing updates the exact pins in `serve/requirements.txt` on its own, and the `opentelemetry-api<1.46` ceiling could hold another package back if it later needs 1.46 (`docs/DECISIONS.md`, 2026-12-04; the final gate's delta review).
- The delta gate's `/security-review` of `b6e8db6..9083088` found nothing at confidence 8 or more. It cleared the welcome's file store, the `/welcome` and `/result` routes, the `Linking` targets, the native module and the 155 new lockfile entries (`docs/evidence/gate-b6e8db6-9083088/security-review.md`). Its two notes on the privacy copy were delta gate nit 11, fixed in #121.
- The end-of-round `/security-review` of `a8d7679..0d72088` found no finding (`docs/evidence/gate-a8d7679-0d72088/security-review.md`). Below its bar: if the limit trips after a response has started, the client gets a cut-off response instead of a 413, a robustness issue rather than a security one.

## Next (needs Dhruv)
1. Look at the new live map on a real phone (the Map tab). This blocks nothing: the iPhone Simulator has shown it (V2 milestone, Live). The map's deploy, which was this item, is done. Its two questions are answered (`docs/DECISIONS.md`, 2026-12-24): Dhruv approved the privacy policy's new sentences as written, and San Francisco's area names were too slow to look up (#306, in Later).

   Added Dec 23, changed Dec 24.
2. A physical-phone run (`docs/PHONE_RUN.md`, from #48). It now covers VoiceOver throughout, the welcome, Retry check, a ring zoom, Add to map, and Android's largest font in landscape. Since round F it also covers the live map's "isn't updating" panel, and the TalkBack checks that host load stopped on the emulator (#123, #132 and #133). TalkBack's speech was checked on the emulator. On December 29, 2026, Dhruv reported that the app had worked on two real iPhones, with several reports and with VoiceOver ([part 6](evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone)). What is left is to write down the results of the single steps, and a real Android phone.
3. Decide whether the camera second-tap bug is closed.
   - It was seen once, under heavy host load, and the first tap opened the camera in all 10 runs on `fixline_pixel` before #101.
   - #101 (`720406e`) shows a spinner on Take photo, Choose photo and Retake until the picker returns. So the app no longer looks idle before the permission dialog, or between Allow and the camera.
   - Watch for it on the phone run.
4. Confirm that the key's Console workspace has a spend limit. It is the hard ceiling on Anthropic spend.
5. The user settings from the setup guide (B1). They change Claude Code's permission mode, so Claude doesn't apply them.
6. Optional: `/code-review ultra` on the final `main`. It runs in the cloud and is billed, so only Dhruv can start it.
7. Los Angeles's 2027 dataset (#240). Nothing for Dhruv to do unless the city publishes it somewhere its catalog doesn't show. A session looks on December 31, then weekly. Its id goes into `next_year_dataset` in `contracts/jurisdictions/la.json`, with the evidence (the data.lacity.org page), but not as soon as it appears. **Put the id in only once that dataset goes back to January 1 and its newest case is from 2027 and less than a day old. Until then last year's records do more.** From the moment the id is in, they no longer answer on their own.
   - **The newest case:** while the new dataset is empty, or its newest case is older or from December, there is no check at all, December's open cases disappear, and *Retry check* can't help (`_live_data_ok` in `serve/cities/la.py`).
   - **The first case:** if the dataset starts later, on January 10 for example, the app would say "None" when it finds nothing, although the cases from before are missing, and the server can't notice that. So the evidence needs both dates, as it has for the 2026 dataset (`docs/evidence/v2/la_mapping_check.json`, `oldest_createddate` and `newest_createddate`).
   - Until the id is in, the check reads the 2026 records alone through January 30, and asks nothing from January 31 (One date, above; `docs/V2-MUST-LAND.md`, row 11). Added Dec 18, reworded Dec 28.
   - **With that id, correct three texts in `contracts/`.** The pack gets a new version then anyway (`contracts/pack_versions.json`).
     - The notes in `contracts/jurisdictions/la.json`, and `next_year_dataset` in `contracts/jurisdiction.schema.json`: both say that the check answers "unchecked" for the whole year. The rule above, on when to put the id in, belongs beside `next_year_dataset` too.
     - `nearby_checked` in `contracts/context.response.schema.json`: false is described as "failed or timed out". It now also means that the check finished and found nothing, but had only last year's records.
8. CLAUDE.md lines Dhruv applies himself (decided 2026-12-21, public-readiness item 1). Claude edits CLAUDE.md only when Dhruv asks for it, as in #311, the draft #310 (closed without a merge) and `8415ba1` (three outdated lines, Dec 24).
   - The two CLAUDE.md lines (rule 10 "Fixline"; `--no-access-log --no-proxy-headers` on the serve command) were applied in 65486d1.
   - The rest of the governance proposal (`docs/proposals/claude-config-v2.md` and `.patch`) left the tree before the public flip and stays readable with `git show 3e27707:docs/proposals/claude-config-v2.patch` (and `.md`). Its parts are rule 7 for every city's 311, the Sessions entries and the 311-write-host hook. `git apply --check` on dbb3a95 showed none of it applied. The two applied lines were never in that patch.
9. Optional: for an inline video player in the README, upload `docs/media/demo.mp4` through GitHub's web editor (drag it into the README edit box). The upload inserts a `user-attachments` URL on its own line, which GitHub plays inline; keep the GIF above it for clients that don't play video. Only the web upload can create that URL; the GIF and the MP4 link work without it.
10. **Done on December 31, 2026: the repo is public,** and private vulnerability reporting has been on since that day. `SECURITY.md` names it as the route for private reports. One thing planned before that was only half done: a person reads all committed evaluation records once (#341). By then Dhruv had gone through the first run's answers. Two agents and a script looked at the second run's and found nothing about a person. No person has read them, and Dhruv decided on January 2, 2027 to leave it at that ([decision](DECISIONS.md#2027-01-02)). Two others are done. From v2.0.3 on, the map route takes a point only where `/report` would write a report (#354). And Dhruv decided on December 30 that the tap that can be lost while another finger rests on the screen (#361) may stay as a known limit for now ([decision](DECISIONS.md#2026-12-30)). Its repair comes before the app is hosted. Added Dec 23, changed Dec 31 and Jan 2.
11. The yes to the v2.0.1 tag, which was this item, came on Dec 24, and the yes to v2.0.2 on Dec 28. Dhruv reported the check that came with it, VoiceOver reading the Call 911 card's title on their iPhone, as passed on Dec 28 ("Now", above, item 3). The words they heard aren't written down. The phone run (item 2) still covers that.
12. The San Francisco evaluation on Claude Opus 5.6 (#295). It ran on Dec 24, from 06:57 to 07:07 UTC. There's no final result yet. Added Dec 23, updated Dec 24.

## Deferred past v1 (Dhruv, Dec 17)
Dhruv answered "Leave all out of v1 (Recommended)" for these four (`docs/DECISIONS.md`, 2026-12-17). They are deferred, not dropped.
- The Gradle download for an Android dev build on #112's SDK 58 versions. It is the only way to check the `locale-a11y` module (#103) and the native side of react-native 0.88.1 and react-native-safe-area-context 5.11.1 (Known limitations; `docs/PHONE_RUN.md`, §6). Delta gate nits 12 to 14 and grouping the language chips also wait on that build (Gate findings left open; Known accessibility gaps).
- A server-side duplicate refusal in `reports:save`. The app already prevents its own double save (#117), and a server fix needs a Convex deploy (Gate findings left open). Partly done since Dec 24: the map counts a repeat of the same save once (#251).
- react-native 0.88.2, the version expo 58.1.2's bundled list expects (Known limitations). Expo Go runs its own native code, so only the dev build above would check it.
- A merge pass for area rings that overlap at a grouping-cell edge. Zoomed out, places on either side of a cell edge can form two overlapping rings (`docs/evidence/ui-refresh/ios-ud2-rings-overlap.jpg`). `mobile/scripts/rings.test.mjs:94` asserts that such places stay apart, so a merge pass would reverse that decision (Known accessibility gaps, pin boxes across a grouping cell's edge).

## Blocked
- Nothing.
