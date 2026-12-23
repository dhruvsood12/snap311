# Running Fixline on a physical phone

Status: not done yet (`docs/STATUS.md`, "Next (needs Dhruv)"). So far the app has run only in the iOS Simulator and the Android emulator. This page is how to run it on your own iPhone or Android phone in Expo Go, against the real model on this Mac, and what to check.

Never commit or post your Mac's address, a tunnel URL or a screenshot that shows one. A reachable API can be used by anyone who has the address.

**Never tap *In danger? Call 911*, or *Call 911* on a card or an alert, not even to see what happens: it calls 911 for real.** The link is on the first screen you see after the welcome.

## 1. Before you start
- Run every command on this page from the root of your clone of this repository.
- The phone and the Mac are on the same Wi-Fi, and it's a network you trust (home, not a café). For Android over USB, see §3b instead.
- Expo Go is installed on the phone and supports SDK 58 (Expo Go, then Settings, lists the supported SDKs). If the store's Expo Go no longer supports SDK 58, stop and tell Claude.
- The Mac is plugged in with the lid open.
- `mobile/.env` already has `EXPO_PUBLIC_CONVEX_URL` set to the cloud deployment, so the Map tab works on a phone. You don't need to edit `mobile/.env` for this run. If the Map tab shows "Can't reach the live map", note it and carry on with the rest.
- On iPhone, the first time Expo Go connects it asks for Local Network access. Allow it, or neither Expo nor the API can be reached.

## 2. Start a phone-reachable API (keyless)
The shared API listens on `127.0.0.1:8000`, which the phone can't reach. Start a second copy on port 8001, bound only to the Mac's Wi-Fi address. It can't reach Anthropic: the command removes every Anthropic credential the SDK reads (not only `ANTHROPIC_API_KEY`) and points the SDK at a closed local port (`https://127.0.0.1:9`; the API refuses an http one), so a `/report` call fails locally and spends nothing.

First run `ipconfig getifaddr en0`. It should print the Mac's Wi-Fi address (on this Mac, Wi-Fi is `en0`). If it prints nothing, the Mac isn't on Wi-Fi: connect it and run it again. `networksetup -listallhardwareports` shows which device is Wi-Fi. Then:
```bash
IP="$(ipconfig getifaddr en0)" && [ -n "$IP" ] && unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_PROFILE ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE ANTHROPIC_FEDERATION_RULE_ID && ANTHROPIC_BASE_URL=https://127.0.0.1:9 CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 SNAP311_ENV=/nonexistent/snap311-api-runs-without-a-key.env .venv/bin/python -m uvicorn serve.app:app --host "$IP" --port 8001 --no-access-log --no-proxy-headers
```
- If the address is empty, the command stops without a message instead of starting, so the API is never bound to every interface.
- If macOS asks whether Python may accept incoming connections, allow it. macOS remembers that choice; you can remove it later in System Settings, Network, Firewall, Options. For §3a it may ask the same about Node (Expo).
- This loads a second copy of the model. If memory is tight, ask Claude to stop the shared API first.

Check it from the Mac in a second terminal tab:
```bash
curl -s "http://$(ipconfig getifaddr en0):8001/health"
```
`model_version` should be `ens2-siglip2-dinov2-s13` and `report_ready` should be `false`.

Use the Mac's address, as these commands do, and not its name. The API answers to `localhost`, to an IP address and to the names in `API_HOSTS` only ([serve/README.md](../serve/README.md)), so a `.local` name is refused. If the app says "The server returned 421", that's the reason.

## 3. Start Expo
### 3a. iPhone or Android on the same Wi-Fi
The API address is passed for this run only, so `mobile/.env` stays as it is:
```bash
cd mobile && EXPO_PUBLIC_API_BASE_URL="http://$(ipconfig getifaddr en0):8001" npx expo start --lan --clear
```
Scan the QR code: on iPhone with the Camera app, on Android from inside Expo Go. `--clear` matters, because `EXPO_PUBLIC_` values are baked in when the bundle is built.

### 3b. Android over USB (the API isn't exposed on Wi-Fi)
With USB debugging on, the `adb reverse` commands below let the phone reach the Mac's own `127.0.0.1`. The shared API on port 8000 is keyless too (its launch config points `SNAP311_ENV` at a missing file, `docs/RELEASE.md`), but Claude's sessions own it and may restart it while you test. Instead of §2, start the same keyless copy bound to `127.0.0.1`:
```bash
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_PROFILE ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE ANTHROPIC_FEDERATION_RULE_ID && ANTHROPIC_BASE_URL=https://127.0.0.1:9 CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 SNAP311_ENV=/nonexistent/snap311-api-runs-without-a-key.env .venv/bin/python -m uvicorn serve.app:app --host 127.0.0.1 --port 8001 --no-access-log --no-proxy-headers
```
Check it from a second terminal tab:
```bash
curl -s http://127.0.0.1:8001/health
```
`model_version` should be `ens2-siglip2-dinov2-s13` and `report_ready` should be `false`. Then:
```bash
~/Library/Android/sdk/platform-tools/adb reverse tcp:8081 tcp:8081 && ~/Library/Android/sdk/platform-tools/adb reverse tcp:8001 tcp:8001
```
```bash
cd mobile && EXPO_PUBLIC_API_BASE_URL="http://127.0.0.1:8001" npx expo start --localhost --clear
```
If Expo picks a port other than 8081, run the first `adb reverse` again with that port. Then press `a` in the Expo terminal to open the app in Expo Go on the phone.

## 4. What to check
**Never tap *In danger? Call 911*, or *Call 911* on a card or an alert, not even to see what happens: it calls 911 for real.** The link is on Report and Result, so it is on screen in every step below except the Map's.

Take screenshots on the phone as you go. Note the phone model and OS version.

1. **First open and permissions:** the first time Fixline opens, a three-card welcome is the first screen, with no tabs behind it (#116, #121). Read it, then tap Get started; Skip works too. The tabs should fade in rather than slide (#121); note which you see, since no device has checked it. The welcome shouldn't come back when you reopen the app, and About's "How Fixline works" shows it again. Tap that link twice quickly: only one welcome should open (#133). Then tap Skip twice quickly: you should land back on About once, not on the Report tab (#134). It went wrong only when the close took over a second, so a pass here is a smoke check, not proof of the fix. Then the first Take photo asks for the camera, and the first location fix asks for location. Allow both. Note whether the camera opens on the first tap after you allow it. It once needed a second tap (`docs/STATUS.md`, Next). Since #101, Take photo should show a spinner from the tap until the camera opens; note whether it does. On iPhone, do one run with Precise Location off too (Settings, Expo Go, Location), and note what the location line shows.
2. **Camera:** take a photo of a real street problem. The thumbnail shows on the capture screen.
3. **Location:** the line under the photo shows an address or coordinates, a ± accuracy and "your location". The chip on the photo reads Phone (#108).
4. **Gallery with location:** choose a photo that has location data. The line says "from the photo" and the chip reads EXIF. On Android, the emulator showed that a library photo uses the phone's location, not the photo's own GPS (`docs/STATUS.md`, Known limitations). A real phone's picker may differ, so note which chip you get. If it reads Phone, with the note "This photo's location couldn't be read" (#68), the limitation holds. That isn't a mistake in these steps.
5. **Typed address:** tap Change next to the location (not the one next to the language), type another San Francisco address and pick the match. The line says "address you entered" and the chip reads Address. If the address isn't found in San Francisco, the list offers "… · not found in SF, send as text"; tapping it sends the address as text, with no chip.
6. **Note** (only once #46 is merged and your checkout has pulled it; skip it before that): type a note containing `%20`, for example `see https://example.org/a%20b`. After Identify, *Copy details for the city* should paste it back unchanged. Before #46 it came back with a space.
7. **Identify:** the steps run (Photo prepared, Image model, then the result). The header shows your photo, and the category, agency and confidence look plausible. No "MOCK DATA" label appears under the title.
8. **Low confidence:** try a non-street photo, for example a coffee cup, and note whether the app asks you to choose the category or gives a confident answer. The model only knows the 17 categories, and without a key Claude can't mark a photo as not a city issue.
9. **City context:** nearby open reports and typical fix times load, or the screen says plainly that they were skipped.
10. **Report, in San Francisco:** **Never tap *In danger? Call 911*, below the buttons in this step.** If the screen asks whether this is the same issue as a nearby report, answer it (or tick *File without the check*) first: *Write my report* stays disabled until then. Tap *Write my report*. With the keyless API you should see "COULDN'T WRITE THE REPORT" and "The report writer isn't available right now.", with *Copy details for the city* and *Open sf311.org* still there. That is the expected result here. Nothing reaches Anthropic, because the API has no Anthropic credentials and its Anthropic address points at a closed local port. *Open sf311.org* only opens the city's site: don't submit anything there. In Los Angeles or San Diego there is no *Write my report*: the screen says Fixline can't write reports there yet, and *Copy details for the city* is the main button (#294).
11. **Map tab:** the map loads and nearby pins merge into area rings when zoomed out. Each pin and legend dot shows its work group's glyph in the group's color, and the legend names each group (Streets and sidewalks, Traffic and parking, Water and sewer, Cleanliness, Other) with its count (#203). Note whether the glyphs are easy to tell apart. *+1 this report* (*Same issue? +1* on a single pin) on a seeded demo pin reads "Saving…" while it saves (#133), then shows "+1 added once on this map" (or N times) on its card. Close the card and open it again: it should still show "+1 added", with no second +1 offered (#127). A +1 is a permanent write to the shared map, so do it once.
    - **Offline:** with the Map loaded, turn on airplane mode. After about 8 s a panel should say "The live map isn't updating". Turn airplane mode off: the panel goes, and with a screen reader on, "The live map is updating again." is spoken (#130). If the Map shows "The live map couldn't load" instead, tap *Try again* while still offline: it should say "Still can't reach the live map. Fixline tries again by itself once it can connect." None of this has been checked on a device.
12. **Android only:** hardware back while the model is still running returns to the capture screen without a crash. Then, on the Map, open a place card, tap *Report it too*, and press back on the Report tab. Since #119 this returns to the Map with the card still open, and the next Back closes the card. On the emulator that is what happened (`docs/evidence/a11y/focus-landscape/notes.md`). Note what the phone does.
13. **Screen reader:** **Never double-tap while *In danger? Call 911* or *Call 911* has focus: that calls 911 for real. Swipe past them.** Turn on VoiceOver (iPhone: Settings, Accessibility, VoiceOver) or TalkBack (Android: Settings, Accessibility, TalkBack). Then check these:
    - Identify a photo. "Identifying…" should be the first thing heard on Result, and then the result is spoken. Note it if you hear "Back. Result, step 2 of 2" instead.
    - Then the duplicate check: "Checking open city reports within 75 m.", then once, for example, "1 open report within 75 m. Choose Same issue or Different." or "No open reports of this kind within 75 m." If the check fails, "Duplicate check failed. Retry the check, or tick the box to file without it." is spoken once (#91, #106, #110). In Los Angeles and San Diego the same message goes on to say that no report can be written there: for example "1 open report within 75 m. Fixline can't write reports for Los Angeles yet. Copy the details and file them with MyLA311." If the check fails there, expect "Duplicate check failed. Retry the check above, or copy the details and file them with MyLA311."
    - On Android, note the order: the category and agency should be heard in full before the duplicate check. React Native ignores queueing on Android, and in mock mode the check arrived about 400 ms after the result was announced, so it may cut the result off (#91). #110 holds speech that arrives during a focus move until after it, which may help. On iPhone the two are queued.
    - In San Francisco, tap *Write my report*: "Writing your report." is spoken, then why it failed, then "Couldn't write the report. Your photo, category and choices are kept." (#110, S8 of the Dec 23 review).
    - *Why this route* is read with "collapsed" on iPhone while it is closed, and "expanded" once it is open.
    - Open the category list with *Change*, then go back (the Back button, Android's Back, and a swipe on iPhone). The list should close, and Result should still be there. After the swipe, note whether Report shows for a moment before Result comes back.
    - Swipe through the result screen, and the section titles are read as headings. In San Francisco, if the duplicate check found reports, *Same issue · add mine* and *Different · file anyway* are read as radio buttons with their checked state (#126); note whether VoiceOver says "1 of 2". TalkBack doesn't.
    - Swipe to the tab bar, and each tab is announced with a role and whether it is selected. On iPhone, #89 makes each tab a button inside a tab bar, so expect "Report, button, selected" or similar; note whether VoiceOver also says "tab, 1 of 3". On the Android emulator TalkBack read "selected, REPORT, Tab" (`docs/evidence/a11y/talkback-2026-12-04/talkback-pass.md`).
    - On the Map tab, the pins are read by name. Switch to List, and each place is read by name too.
    - **iPhone only, pins (#307):** each pin should be read by its name, with its count, day and kind of work, not as "Map pin". Double-tap one: its card opens with focus on the title, which is a heading, and no bubble shows over the pin. Then close the card and go back to the pins: is "selected" heard twice on a pin, or on a pin whose card is closed? A tap on a pin close to the map's edge slides the map a little. The map library always animates that, whatever Reduce Motion says; note how it looks with Reduce Motion on. No iPhone has checked any of this.
    - **iPhone only, report-language voices (#92):** tap Change next to the language and swipe through the chips. 中文, Русский, Español and Tiếng Việt should each be read in that language's voice; iOS may need to download the voice first. Note whether Filipino (`fil`) gets a Filipino voice or the English one. Note too whether a chip's "radio button, unchecked" is read in the chip's voice.
    - **Language names (#95):** pick 中文. The Report screen's language row now reads "Report in Simplified Chinese", in the same voice as the rest of the English text.
    - **Where focus lands** (#108, #110, #111, #118, #119). After each of these, note where focus goes and anything cut off:
      - choosing a report language: the "Report in" row;
      - the location Change: the address field;
      - taking or choosing a photo: "Finding the location…", then the location line, or the warning's heading ("Outside California" or "No location yet");
      - *Something else*: the first new category. *Use this category*: the result's heading;
      - a written report: its title;
      - closing a place card opened from the list: that row;
      - **iPhone only:** with a place card open, double-tap the map itself, away from the pins. The card should close and focus go to "San Francisco" (#127); note whether VoiceOver's double tap reaches the map at all. On TalkBack it doesn't, so close the card with Close or Back there.

      Since #123 and #129 every focus move goes through one helper, `moveFocus`. #123's own TalkBack check, of the moves on the welcome, the Map, the place card, Add to map and the brand bar, was stopped by host load (#123's description), so listen to those.
    - **Retry check:** if the duplicate check fails during the run, double-tap *Retry check*. Focus should go to "Checking open city reports", then to the result row (in San Francisco, "Choose Same issue or Different." when there are reports), or back to *Retry check* if it fails again (#119). This hasn't been heard on TalkBack or VoiceOver.
    - **The location warning, iPhone:** with the phone outside California, choose a photo. The warning should be heard once, not twice (#118, #124).
    - **TalkBack's actions menu (#133):** on the Report tab, focus the *Change* button next to the language and open TalkBack's actions menu. It should offer Expand, and choosing it should open the list; Collapse should close it. Note the menu's wording, which no device has confirmed.
    - **Report it too:** on a place card, double-tap *Report it too*. Focus should land on the Report screen's "Fixline" heading (#119).
    - **Ring zoom:** on the Map, zoom out until pins merge into a ring, then double-tap the ring. Focus should go to "San Francisco", then "Zoomed in on N places." is spoken (#119). No device has checked this: no ring formed on the emulator's live map.
    - **Place card rows:** on the Map, open a place card and swipe through it. Each row should be one stop, read as "Issue: …", "Unit: …" and so on, with times and distances spelled out, such as "3 reports within 160 meters, first 46 days ago", or "within 75 meters" while the phone reads the live v1 functions (#121). TalkBack read the v1 wording this way on the emulator. VoiceOver hasn't been checked.
    - **The note and the address at their limits (#147, #146):** on the Report tab, paste a long text into the Note. It's cut to 500 characters, and "Note is at the 500 character limit." is spoken. Type one more letter, then, separately, a quick burst of two or three letters. Each time, about 1.5 s after the last key, "Note is full at 500 characters. Delete some text to type more." should be heard once, to the end. Then do the same in the address field (Change next to the location) at 200 characters: "Address is at the 200 character limit.", then "Address is full at 200 characters. Delete some text to type more." On Android with Gboard, note whether a key typed straight after reaching 200 loses the "full" line, a case seen on the emulator (`docs/STATUS.md`, Known accessibility gaps).
    - **About (#146):** open About and swipe through it. Each numbered row should be one stop, read as "1. Reads your photo…", not "zero one" and then the sentence. Each "What it does not do" row is one stop, and the headline result and each accuracy figure are one stop each, read figure first, then its sentence.
    - **The welcome on first open:** if the screen reader is already on when Fixline first opens, focus should start on the welcome's first heading, and nothing from the Report tab should be spoken behind it (#121).
    - **The welcome, VoiceOver especially:** open About, then "How Fixline works". Focus should land on "Snap a street problem, 1 of 3". Next moves it to card 2's heading, and the VoiceOver escape gesture (a two-finger scrub) or Android Back closes the whole welcome (#116). VoiceOver's first focus after the fade and the escape gesture haven't been checked on any device.
    On the Android emulator TalkBack spoke the result and read the section titles as headings (`docs/STATUS.md`, the TalkBack pass), and after #72 it read the pins and the list rows by name. The "couldn't write the report" message and *Retry check* haven't been heard on a screen reader. VoiceOver hasn't been checked on any device, so on iPhone this step matters most: every focus move above was heard only on TalkBack, or not at all. In Expo Go TalkBack reads every language with the device's voice; the Android language tags need a development build (§6). Turn the screen reader off afterwards.
14. **Largest text:** **Never tap *In danger? Call 911* or *Call 911*.** Set the largest text size (iPhone: Settings, Accessibility, Display & Text Size, Larger Text, with Larger Accessibility Sizes on; Android: Settings, Display, Font size). On the Map, open a place with several reports. The card's Close stays on screen and the rest scrolls (#74). Since #307 the count, the title and the kind of work scroll too when there is too little room under them for a button and a line of text; otherwise they stay above the part that scrolls. Since #115 the card's labels sit above their values, so "LOCATION" is whole, and a pin's count badge grows with the text. Since #125 and #131 the pin dots grow too, and since #203 their work-group glyphs grow with them, and an area ring grows to hold its count, with the count centred. Since #96 buttons, including *Call 911*, tabs and title bars grow to 200% with the text too: on Report, Result and the Map, check that button labels wrap instead of being cut off, that the title bar's title wraps beside the time, and that the language chips go one to a row (two to a row at the default size, with no name broken inside a word). With a real 911 report at this size, *Call 911* should be whole on screen without scrolling, upright and in landscape. The exception, by the sums, is a small Android phone (640 x 360) with a three-button navigation bar: in landscape it still needs a short scroll. Set the text size back afterwards.
15. **Landscape:** **Never tap *In danger? Call 911* or *Call 911*.** Turn the phone sideways. Since #77 the app follows the device orientation. It was checked in landscape only in the iOS Simulator (`docs/evidence/a11y/orientation/`). Check these:
    - Report, Result, Map and About each lay out and scroll, and nothing sits under the camera cutout or the Dynamic Island.
    - On the Map, tap a pin. Pin taps didn't register in the Simulator during #77's check, in either orientation, so tap one here in landscape. List mode should open the same card.
    - **Android:** the four screens, Take photo and the system photo picker, all in landscape. Then set the largest font size and look at Result and the Map again.
    - **iPhone on iOS 18 or earlier:** on Result, swipe in from the left edge to go back. iOS 26 goes back with a swipe from anywhere, so the Simulator couldn't check the edge swipe.
    - At the largest text size, open a place card on the Map, then switch to List. Since #119 the summary collapses to its heading and the List toggle, and the card covers the map or list below it. On Android at the largest font this hasn't been checked on any device (#119's description). Scroll the card: *Same issue? +1* and *Report it too* should both come into view (#307). Don't tap the first.
    - Still at the largest text size, close the card and stay in List. Turn on airplane mode: after about 8 s "The live map isn't updating" should show above the first place and scroll with the places (#307).
    - Still at the largest text size, with VoiceOver or TalkBack on, open a place card and swipe into its rows. Turn the phone, then turn it back. Then keep the phone still, and with a card open set the text size to normal and back to the largest. When the room changes, the card's title can move between the part that stays fixed and the part that scrolls. When it moves into the part that scrolls, the card goes back to its top (#307), and the screen reader may lose its place. Note each time whether the title moved, and where focus went; the app doesn't move focus, on purpose. If the title never moved, this step tested nothing: try a place with a longer name. At normal text it doesn't move on most iPhones.
    Turn back to portrait afterwards, and check that the screen you're on still looks right.

**With an emergency report on screen, never tap *Call 911*: it calls 911 for real.** A real Claude report on the phone spends credit. Do it only as a separate, agreed step, on a temporary keyed instance that is stopped right after, as on Nov 27 (`docs/STATUS.md`). If Claude flags that report as a possible emergency and VoiceOver is on, check that focus lands on the card's title, that "Possible emergency. This looks dangerous. Call 911." is heard once and whole, and that the next swipe reaches *Call 911* (#76, #305). Try it once more with a card that starts below the part of the screen you can see, for example at the largest text size: on Android the scroll to the card takes about as long as the wait before the focus move (250 ms), so note whether focus still lands on the title. On an iPhone, open Control Center while Claude is still writing, wait until the answer must have arrived, then close it. The warning should be read when you're back in the app. Then open Control Center just as the card shows, close it, and note whether you hear the whole warning once you're back. The app itself repeats it only if it was put away within a quarter of a second of the card. After that, VoiceOver may or may not read the title again. If that report is in 中文 or Русский and VoiceOver is on, check that its title, description and next steps are read in that language's voice (#92).

That keyed report is also the only way to reach *Add to map*, because the keyless API never writes a report. *Add to map* adds the report to the shared live map, rounded to about 100 m, where it is hidden after 90 days and deleted within about a day after that, so tap it only if you're happy for it to show there. With VoiceOver or TalkBack on, the button should read "Saving…" while it saves (#132). Focus should stay on it as it becomes "On the map, see it", with no cut-off ", busy" on TalkBack (#132), then "Added to the live map." is spoken (#114). If the map refuses the report or says it is busy, note the message. After a refusal, *Retry* should be gone and focus should be on the message. Until now these outcomes were only made inside the app, never by the deployment (#114's description). To check what a lost connection does, turn on airplane mode right after tapping *Add to map*. Within about 12 seconds the button should read *Retry add to map*, with "Couldn't add this to the live map. Try again, or copy it and file it on sf311.org." under it. If the save is still going after 2 seconds, "Still adding this to the live map. Keep Fixline open." should show until then, and be spoken once. Turn airplane mode off and tap *Retry add to map*: the report should be on the map once, not twice.

## 5. After
- Stop the §2 or §3b API and Expo with Ctrl-C. For §3b, also run `~/Library/Android/sdk/platform-tools/adb reverse --remove-all`.
- Send Claude the phone model, OS version, the checklist results and anything that looked wrong. Claude records them in `docs/STATUS.md` and the known limits in `docs/OVERVIEW.md`, and opens fix PRs.

## 6. After v1: an Android development build
Expo Go doesn't include the `locale-a11y` module (#103), and it runs its own native code. So two things haven't been checked on the SDK 58 versions from #112 (`docs/STATUS.md`, Known limitations):
- the Android language tags with TalkBack;
- the native side of react-native 0.88.1 and react-native-safe-area-context 5.11.1.

Checking them needs a development build, which downloads Gradle and React Native's Android build files. On Dec 17 Dhruv deferred that download past v1 (`docs/STATUS.md`, Deferred past v1), so ask Claude to build it only once he says yes in a later version. **Never double-tap *In danger? Call 911*: it calls 911 for real.** Then, with TalkBack on:
- Swipe through the language chips. Each is read once, with its role and state.
- Double-tap a chip. It is selected, and focus moves to the "Report in" row.
- In a report in another language, read the description word by word. Each word is spoken in the report's language. A whole-item read stays in the phone's language on Android 14 and later; that is known (#103's description).
- Each screen's top edge sits below the status bar, as in Expo Go (`docs/evidence/deps-112/android/`).
